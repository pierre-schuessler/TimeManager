// Friends service (io layer): the only module that reads/writes friends data
// in Firebase RTDB. UI and core never touch Firebase or localStorage.
//
// Data model:
//   users/{uid}/profile        { friendCode, displayName, createdAt, updatedAt }
//   friendCodes/{code}         { uid }                       (code -> uid index)
//   users/{uid}/public         public progress snapshot (see core/friends.js)
//   users/{uid}/friends/{fuid} { since, code }               (mutual entries)
//
// All reads/listeners are scoped to those paths. Adding/removing a friend
// writes both users' friend entries in one root multi-path update when the
// SDK supports it (falling back to separate sets otherwise).

import { normalizeSdk } from "./firebase-backend.js";
import {
  normalizeFriendCode,
  generateFriendCode,
  buildFriendPublicSnapshot,
  normalizeFriendPublic,
  normalizeFriendProfile,
  normalizeFriendList,
  sanitizeDisplayName,
  defaultDisplayName,
} from "../core/friends.js";

const MAX_CODE_ATTEMPTS = 5;

const ERROR_MESSAGES = {
  invalid: "That code doesn't look right. Friend codes are 8 characters, like ABCD-2345 or a QR code.",
  self: "That's your own friend code. Share it with a friend instead.",
  "not-found": "No account uses that friend code. Check the code and try again.",
  already: "You're already friends with this person.",
  "signed-out": "Sign in to connect with friends.",
  "display-name": "Enter a display name up to 32 characters.",
  permission: "Firebase rules blocked this request. Check the database rules for friends.",
  "not-supported": "This browser or device can't do that.",
  failed: "Something went wrong. Check your connection and try again.",
};

export function friendErrorMessage(errorOrCode) {
  const raw = typeof errorOrCode === "string" ? errorOrCode : errorOrCode?.code || "";
  const text = String(raw || errorOrCode?.message || "").toLowerCase();
  if (ERROR_MESSAGES[raw]) return ERROR_MESSAGES[raw];
  if (text.includes("permission_denied") || text.includes("permission denied")) {
    return ERROR_MESSAGES.permission;
  }
  if (text.includes("network") || text.includes("offline") || text.includes("unavailable")) {
    return "Network problem reaching Firebase. Check your connection and try again.";
  }
  return ERROR_MESSAGES.failed;
}

function classifyError(error) {
  const text = `${error?.code || ""} ${error?.message || ""}`.toLowerCase();
  if (text.includes("permission_denied") || text.includes("permission denied")) return "permission";
  return "failed";
}

function fingerprintPublic(raw) {
  const normalized = normalizeFriendPublic(raw);
  if (!normalized) return "null";
  const { updatedAt: _ignored, ...content } = normalized;
  return JSON.stringify(content);
}

function snapshotValue(snap) {
  return snap && typeof snap.val === "function" ? snap.val() : null;
}

export function createFriendsService({
  sdk: rawSdk,
  getPublicSnapshot = null,
  generateCode = generateFriendCode,
} = {}) {
  if (!rawSdk) throw new Error("createFriendsService requires an sdk");
  const sdk = normalizeSdk(rawSdk);
  const dbRef = (path) => sdk.ref(sdk.db, path);

  const subscribers = new Set();
  let seq = 0;
  let activeUid = null;
  let activeEmail = "";
  let ownFriendsUnsub = null;
  let lastPublicFingerprint = null;
  let publishInFlight = null;
  let currentActivation = null;

  const state = {
    uid: null,
    email: "",
    status: "signed-out", // signed-out | loading | ready | error
    profile: null,
    friends: {}, // uid -> { since, code }
    friendPublics: {}, // uid -> normalized public snapshot | null
    friendErrors: {}, // uid -> message
    panelOpen: false,
    error: null,
    listError: null,
  };
  const friendUnsubs = new Map(); // friendUid -> unsubscribe

  function emit() {
    if (subscribers.size === 0) return;
    const snapshot = getState();
    for (const listener of [...subscribers]) {
      try {
        listener(snapshot);
      } catch (error) {
        console.error("friends listener failed:", error);
      }
    }
  }

  function getState() {
    const friends = Object.entries(state.friends)
      .map(([uid, entry]) => ({
        uid,
        since: entry.since || "",
        public: state.friendPublics[uid] || null,
        error: state.friendErrors[uid] || "",
      }))
      .sort((a, b) => {
        const an = a.public?.displayName || a.uid;
        const bn = b.public?.displayName || b.uid;
        return an.localeCompare(bn) || a.uid.localeCompare(b.uid);
      });
    return {
      uid: state.uid,
      email: state.email,
      status: state.status,
      profile: state.profile ? { ...state.profile } : null,
      friends,
      panelOpen: state.panelOpen,
      error: state.error,
      listError: state.listError,
    };
  }

  async function getValue(path) {
    const snap = await sdk.get(dbRef(path));
    return snapshotValue(snap);
  }

  async function setValue(path, value) {
    await sdk.set(dbRef(path), value);
  }

  async function writePaths(updates) {
    const entries = Object.entries(updates);
    if (entries.length === 0) return;
    if (typeof sdk.update === "function") {
      try {
        await sdk.update(dbRef(""), updates);
        return;
      } catch (error) {
        // Without a root-update capable SDK (or when a mock rejects root
        // updates) fall back to per-path writes. Real permission failures
        // surface again on the first set and are reported to the caller.
        if (!entries.length) throw error;
        for (const [path, value] of entries) await setValue(path, value);
        return;
      }
    }
    for (const [path, value] of entries) await setValue(path, value);
  }

  function stopAllListeners() {
    if (typeof ownFriendsUnsub === "function") {
      try { ownFriendsUnsub(); } catch {}
    }
    ownFriendsUnsub = null;
    for (const unsubscribe of friendUnsubs.values()) {
      try { if (typeof unsubscribe === "function") unsubscribe(); } catch {}
    }
    friendUnsubs.clear();
  }

  function clearInitiatedState() {
    state.uid = null;
    state.email = "";
    state.status = "signed-out";
    state.profile = null;
    state.friends = {};
    state.friendPublics = {};
    state.friendErrors = {};
    state.error = null;
    state.listError = null;
    lastPublicFingerprint = null;
    publishInFlight = null;
  }

  function buildOwnSnapshot() {
    if (!state.profile) return null;
    let base = {};
    try {
      base = typeof getPublicSnapshot === "function" ? getPublicSnapshot() || {} : {};
    } catch (error) {
      console.error("friends public snapshot source failed:", error);
      base = {};
    }
    return buildFriendPublicSnapshot({
      profile: state.profile,
      tasks: base.tasks || {},
      scales: base.scales || {},
      statistics: base.statistics || {},
      now: Date.now(),
    });
  }

  async function writePublicNow(uid, token) {
    if (token !== seq || !uid || !state.profile) return false;
    const snapshot = buildOwnSnapshot();
    if (!snapshot) return false;
    const fingerprint = fingerprintPublic(snapshot);
    // Skip when the content is unchanged, or when the exact same snapshot is
    // already being written (a local save and its remote echo can both fire
    // before the first write resolves).
    if (fingerprint === lastPublicFingerprint || fingerprint === publishInFlight) return false;
    publishInFlight = fingerprint;
    try {
      await setValue(`users/${uid}/public`, snapshot);
      if (token === seq) lastPublicFingerprint = fingerprint;
      return true;
    } finally {
      if (publishInFlight === fingerprint) publishInFlight = null;
    }
  }

  async function allocateCode(uid, token) {
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
      const candidate = normalizeFriendCode(
        typeof generateCode === "function" ? generateCode() : generateFriendCode(),
      );
      if (!candidate) continue;
      let indexValue;
      try {
        indexValue = await getValue(`friendCodes/${candidate}`);
      } catch (error) {
        // If reading the index fails with permission errors, surface it.
        throw error;
      }
      if (token !== seq) return null;
      const ownerUid = indexValue && typeof indexValue === "object" ? indexValue.uid : null;
      if (!ownerUid || ownerUid === uid) return candidate;
    }
    throw new Error("could not allocate a unique friend code");
  }

  async function ensureProfile(uid, email, token) {
    const nowIso = new Date().toISOString();
    const profileRaw = await getValue(`users/${uid}/profile`);
    if (token !== seq) return;

    let profile = normalizeFriendProfile(profileRaw);
    let indexNeedsWrite = false;

    if (!profile) {
      const code = await allocateCode(uid, token);
      if (token !== seq || !code) return;
      profile = {
        friendCode: code,
        displayName: defaultDisplayName(email),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await setValue(`users/${uid}/profile`, profile);
      if (token !== seq) return;
      await setValue(`friendCodes/${code}`, { uid });
    } else {
      const indexValue = await getValue(`friendCodes/${profile.friendCode}`);
      if (token !== seq) return;
      const ownerUid = indexValue && typeof indexValue === "object" ? indexValue.uid : null;
      if (!ownerUid) {
        indexNeedsWrite = true;
      } else if (ownerUid !== uid) {
        // Someone else owns this code in the index: mint a fresh one.
        const code = await allocateCode(uid, token);
        if (token !== seq || !code) return;
        profile = { ...profile, friendCode: code, updatedAt: nowIso };
        await setValue(`users/${uid}/profile`, profile);
        if (token !== seq) return;
        await setValue(`friendCodes/${code}`, { uid });
      }
      if (indexNeedsWrite) {
        await setValue(`friendCodes/${profile.friendCode}`, { uid });
        if (token !== seq) return;
      }
    }

    if (token !== seq) return;
    state.profile = profile;

    // Ensure the public snapshot exists; existing ones are kept as-is until
    // the next real local change.
    const publicRaw = await getValue(`users/${uid}/public`);
    if (token !== seq) return;
    if (publicRaw && typeof publicRaw === "object") {
      lastPublicFingerprint = fingerprintPublic(publicRaw);
    } else {
      lastPublicFingerprint = null;
      await writePublicNow(uid, token);
    }
  }

  function handleFriendList(raw) {
    const nextList = normalizeFriendList(raw);
    const prevIds = Object.keys(state.friends);
    const nextIds = Object.keys(nextList);
    state.friends = nextList;

    // Drop cached public data/listeners for removed friends.
    for (const uid of Object.keys(state.friendPublics)) {
      if (!nextList[uid]) delete state.friendPublics[uid];
    }
    for (const uid of Object.keys(state.friendErrors)) {
      if (!nextList[uid]) delete state.friendErrors[uid];
    }
    for (const [uid, unsubscribe] of [...friendUnsubs.entries()]) {
      if (nextList[uid]) continue;
      try { if (typeof unsubscribe === "function") unsubscribe(); } catch {}
      friendUnsubs.delete(uid);
    }

    const changed = prevIds.length !== nextIds.length || prevIds.some((id) => !nextList[id]);
    if (changed && state.panelOpen) {
      // Newly added friends while the panel is open get a live listener.
      syncFriendListeners(seq);
    }
    emit();
  }

  function startOwnFriendsListener(uid, token) {
    if (typeof sdk.onValue !== "function") {
      // No live listener support: read the list once so the panel still works.
      getValue(`users/${uid}/friends`)
        .then((value) => {
          if (token !== seq) return;
          handleFriendList(value);
        })
        .catch((error) => {
          if (token !== seq) return;
          state.listError = friendErrorMessage(classifyError(error));
          emit();
        });
      return;
    }
    try {
      const unsubscribe = sdk.onValue(
        dbRef(`users/${uid}/friends`),
        (snap) => {
          if (token !== seq) return;
          handleFriendList(snapshotValue(snap));
        },
        (error) => {
          if (token !== seq) return;
          state.listError = friendErrorMessage(classifyError(error));
          emit();
        },
      );
      if (typeof unsubscribe === "function") ownFriendsUnsub = unsubscribe;
    } catch (error) {
      state.listError = friendErrorMessage(classifyError(error));
      emit();
    }
  }

  function subscribeFriendPublic(friendUid, token) {
    if (!friendUid || friendUnsubs.has(friendUid)) return;
    if (typeof sdk.onValue !== "function") return;
    const path = `users/${friendUid}/public`;
    try {
      const unsubscribe = sdk.onValue(
        dbRef(path),
        (snap) => {
          if (token !== seq || !state.friends[friendUid]) return;
          state.friendPublics[friendUid] = normalizeFriendPublic(snapshotValue(snap));
          delete state.friendErrors[friendUid];
          emit();
        },
        (error) => {
          if (token !== seq || !state.friends[friendUid]) return;
          state.friendErrors[friendUid] = friendErrorMessage(classifyError(error));
          emit();
        },
      );
      if (typeof unsubscribe === "function") friendUnsubs.set(friendUid, unsubscribe);
    } catch (error) {
      state.friendErrors[friendUid] = friendErrorMessage(classifyError(error));
      emit();
    }
  }

  function stopFriendPublic(friendUid) {
    const unsubscribe = friendUnsubs.get(friendUid);
    if (typeof unsubscribe === "function") {
      try { unsubscribe(); } catch {}
    }
    friendUnsubs.delete(friendUid);
  }

  function syncFriendListeners(token) {
    if (token !== seq || !state.uid) return;
    if (!state.panelOpen) {
      for (const friendUid of [...friendUnsubs.keys()]) stopFriendPublic(friendUid);
      return;
    }
    for (const friendUid of Object.keys(state.friends)) {
      subscribeFriendPublic(friendUid, token);
    }
    for (const friendUid of [...friendUnsubs.keys()]) {
      if (!state.friends[friendUid]) stopFriendPublic(friendUid);
    }
  }

  async function activate(session) {
    const nextUid = session?.uid || null;
    if (nextUid && nextUid === activeUid) {
      if (currentActivation) return currentActivation;
      if (state.status === "ready" || state.status === "loading") return;
    }

    seq += 1;
    const token = seq;
    stopAllListeners();
    activeUid = nextUid;
    activeEmail = nextUid ? session?.email || "" : "";
    const panelWasOpen = state.panelOpen;
    clearInitiatedState();
    state.panelOpen = panelWasOpen && Boolean(nextUid);

    if (!nextUid) {
      currentActivation = null;
      emit();
      return;
    }

    state.uid = nextUid;
    state.email = activeEmail;
    state.status = "loading";
    emit();

    const run = (async () => {
      startOwnFriendsListener(nextUid, token);
      try {
        await ensureProfile(nextUid, activeEmail, token);
      } catch (error) {
        if (token !== seq) return;
        console.error("friends profile setup failed:", error);
        state.status = "error";
        state.error = friendErrorMessage(classifyError(error));
        emit();
        return;
      }
      if (token !== seq) return;
      state.status = "ready";
      emit();
      syncFriendListeners(token);
    })();

    currentActivation = run;
    try {
      await run;
    } finally {
      if (currentActivation === run) currentActivation = null;
    }
  }

  function subscribe(listener) {
    if (typeof listener !== "function") return () => {};
    subscribers.add(listener);
    return () => subscribers.delete(listener);
  }

  function setPanelOpen(open) {
    const next = Boolean(open) && Boolean(activeUid);
    if (state.panelOpen === next) return;
    state.panelOpen = next;
    syncFriendListeners(seq);
    emit();
  }

  async function publishPublic() {
    const uid = activeUid;
    if (!uid || !state.profile) return { ok: false, error: "signed-out", message: friendErrorMessage("signed-out") };
    try {
      await writePublicNow(uid, seq);
      return { ok: true };
    } catch (error) {
      console.error("friends public publish failed:", error);
      const code = classifyError(error);
      return { ok: false, error: code, message: friendErrorMessage(code) };
    }
  }

  /**
   * Called after local/remote store changes. Publishes only when the user has
   * at least one friend or the friends panel is open, so users who never use
   * friends keep the exact original write pattern.
   */
  async function publishPublicIfNeeded() {
    if (!activeUid || !state.profile) return { ok: false, error: "signed-out" };
    const hasFriends = Object.keys(state.friends).length > 0;
    if (!hasFriends && !state.panelOpen) return { ok: false, error: "skipped" };
    return publishPublic();
  }

  async function addFriend(input) {
    if (!activeUid || !state.profile) {
      return { ok: false, error: "signed-out", message: friendErrorMessage("signed-out") };
    }
    const ownUid = activeUid;
    const token = seq;
    const code = normalizeFriendCode(input);
    if (!code) return { ok: false, error: "invalid", message: friendErrorMessage("invalid") };
    if (state.profile.friendCode && code === state.profile.friendCode) {
      return { ok: false, error: "self", message: friendErrorMessage("self") };
    }
    if (state.friends && Object.values(state.friends).some((entry) => entry.code === code)) {
      return { ok: false, error: "already", message: friendErrorMessage("already") };
    }

    let indexValue;
    try {
      indexValue = await getValue(`friendCodes/${code}`);
    } catch (error) {
      const reason = classifyError(error);
      return { ok: false, error: reason, message: friendErrorMessage(reason) };
    }
    if (token !== seq) return { ok: false, error: "failed", message: friendErrorMessage("failed") };
    const friendUid = indexValue && typeof indexValue === "object" ? String(indexValue.uid || "") : "";
    if (!friendUid) return { ok: false, error: "not-found", message: friendErrorMessage("not-found") };
    if (friendUid === ownUid) return { ok: false, error: "self", message: friendErrorMessage("self") };
    if (state.friends[friendUid]) {
      return { ok: false, error: "already", message: friendErrorMessage("already") };
    }

    const since = new Date().toISOString();
    const ownEntry = { since, code };
    const theirEntry = { since, code: state.profile.friendCode };
    const updates = {
      [`users/${ownUid}/friends/${friendUid}`]: ownEntry,
      [`users/${friendUid}/friends/${ownUid}`]: theirEntry,
    };
    try {
      await writePaths(updates);
    } catch (error) {
      const reason = classifyError(error);
      return { ok: false, error: reason, message: friendErrorMessage(reason) };
    }
    if (token !== seq) return { ok: false, error: "failed", message: friendErrorMessage("failed") };

    if (!state.friends[friendUid]) {
      state.friends = { ...state.friends, [friendUid]: ownEntry };
      if (state.panelOpen) syncFriendListeners(token);
      emit();
    }
    return { ok: true, friend: { uid: friendUid, since, public: state.friendPublics[friendUid] || null } };
  }

  async function removeFriend(friendUid) {
    if (!activeUid || !state.profile) {
      return { ok: false, error: "signed-out", message: friendErrorMessage("signed-out") };
    }
    const uid = String(friendUid || "");
    if (!uid) return { ok: false, error: "failed", message: friendErrorMessage("failed") };
    const token = seq;
    const updates = {
      [`users/${activeUid}/friends/${uid}`]: null,
      [`users/${uid}/friends/${activeUid}`]: null,
    };
    try {
      await writePaths(updates);
    } catch (error) {
      const reason = classifyError(error);
      return { ok: false, error: reason, message: friendErrorMessage(reason) };
    }
    if (token !== seq) return { ok: false, error: "failed", message: friendErrorMessage("failed") };

    stopFriendPublic(uid);
    if (state.friends[uid]) {
      const nextFriends = { ...state.friends };
      delete nextFriends[uid];
      state.friends = nextFriends;
      delete state.friendPublics[uid];
      delete state.friendErrors[uid];
      emit();
    }
    return { ok: true };
  }

  async function updateDisplayName(rawName) {
    const name = sanitizeDisplayName(rawName, "");
    if (!name) return { ok: false, error: "display-name", message: friendErrorMessage("display-name") };
    if (!activeUid || !state.profile) {
      return { ok: false, error: "signed-out", message: friendErrorMessage("signed-out") };
    }
    const uid = activeUid;
    const token = seq;
    const updatedAt = new Date().toISOString();
    const nextProfile = { ...state.profile, displayName: name, updatedAt };
    try {
      if (typeof sdk.update === "function") {
        try {
          await sdk.update(dbRef(`users/${uid}/profile`), { displayName: name, updatedAt });
        } catch {
          await setValue(`users/${uid}/profile`, nextProfile);
        }
      } else {
        await setValue(`users/${uid}/profile`, nextProfile);
      }
    } catch (error) {
      const reason = classifyError(error);
      return { ok: false, error: reason, message: friendErrorMessage(reason) };
    }
    if (token !== seq) return { ok: false, error: "failed", message: friendErrorMessage("failed") };
    state.profile = nextProfile;
    emit();
    await publishPublic();
    return { ok: true, profile: { ...nextProfile } };
  }

  return {
    activate,
    getState,
    subscribe,
    setPanelOpen,
    addFriend,
    removeFriend,
    updateDisplayName,
    publishPublic,
    publishPublicIfNeeded,
  };
}
