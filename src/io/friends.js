// Friends service (io layer): the only module that reads/writes friends data
// in Firebase RTDB. UI and core never touch Firebase or localStorage.
//
// Data model:
//   users/{uid}/profile              { friendCode, createdAt, updatedAt }
//   users/{uid}/settings/displayName string
//   friendCodes/{code}               { uid }                  (code -> uid index)
//   users/{uid}/friends/{fuid}       { since, code }          (mutual entries)
//
// Friends read each other's tasks, timeScales, statistics and display name
// directly with scoped listeners only while the Profile/friends panel is
// open. Adding/removing a friend writes both users' friend entries in one
// root multi-path update when the SDK supports it (falling back to separate
// sets otherwise).

import { normalizeSdk } from "./firebase-backend.js";
import {
  normalizeFriendCode,
  generateFriendCode,
  normalizeFriendProfile,
  normalizeFriendList,
  buildFriendView,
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

const FRIEND_DATA_PATHS = [
  { key: "displayName", path: (uid) => `users/${uid}/settings/displayName` },
  { key: "tasks", path: (uid) => `users/${uid}/tasks` },
  { key: "scales", path: (uid) => `users/${uid}/timeScales` },
  { key: "statistics", path: (uid) => `users/${uid}/statistics` },
];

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

function snapshotValue(snap) {
  return snap && typeof snap.val === "function" ? snap.val() : null;
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function createFriendsService({
  sdk: rawSdk,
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
  let currentActivation = null;

  const state = {
    uid: null,
    email: "",
    status: "signed-out", // signed-out | loading | ready | error
    profile: null,
    friends: {}, // uid -> { since, code }
    friendData: {}, // uid -> derived friend view | null
    friendErrors: {}, // uid -> message
    panelOpen: false,
    error: null,
    listError: null,
  };
  const friendUnsubs = new Map(); // friendUid -> unsubscribe[]
  const friendRaw = new Map(); // friendUid -> partial raw remote data
  let emitScheduled = false;

  function emit() {
    if (subscribers.size === 0) return;
    // Coalesce bursts (e.g. several friend listeners firing together) into a
    // single subscriber notification with one state snapshot.
    if (emitScheduled) return;
    emitScheduled = true;
    Promise.resolve().then(() => {
      emitScheduled = false;
      if (subscribers.size === 0) return;
      const snapshot = getState();
      for (const listener of [...subscribers]) {
        try {
          listener(snapshot);
        } catch (error) {
          console.error("friends listener failed:", error);
        }
      }
    });
  }

  function getState() {
    const friends = Object.entries(state.friends)
      .map(([uid, entry]) => ({
        uid,
        since: entry.since || "",
        data: state.friendData[uid] || null,
        error: state.friendErrors[uid] || "",
      }))
      .sort((a, b) => {
        const an = a.data?.displayName || a.uid;
        const bn = b.data?.displayName || b.uid;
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
    stopAllFriendListeners();
    friendRaw.clear();
  }

  function stopAllFriendListeners() {
    for (const unsubs of friendUnsubs.values()) {
      for (const unsubscribe of unsubs) {
        try { if (typeof unsubscribe === "function") unsubscribe(); } catch {}
      }
    }
    friendUnsubs.clear();
  }

  function clearInitiatedState() {
    state.uid = null;
    state.email = "";
    state.status = "signed-out";
    state.profile = null;
    state.friends = {};
    state.friendData = {};
    state.friendErrors = {};
    state.error = null;
    state.listError = null;
  }

  async function allocateCode(uid, token) {
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
      const candidate = normalizeFriendCode(
        typeof generateCode === "function" ? generateCode() : generateFriendCode(),
      );
      if (!candidate) continue;
      const indexValue = await getValue(`friendCodes/${candidate}`);
      if (token !== seq) return null;
      const ownerUid = indexValue && typeof indexValue === "object" ? indexValue.uid : null;
      if (!ownerUid || ownerUid === uid) return candidate;
    }
    throw new Error("could not allocate a unique friend code");
  }

  async function ensureProfile(uid, email, token) {
    const nowIso = new Date().toISOString();
    // These two reads are independent; issue them together.
    const [profileRaw, settingsNameRaw] = await Promise.all([
      getValue(`users/${uid}/profile`),
      getValue(`users/${uid}/settings/displayName`),
    ]);
    if (token !== seq) return;

    const settingsName = sanitizeDisplayName(settingsNameRaw, "");
    const legacyName = isRecord(profileRaw) ? sanitizeDisplayName(profileRaw.displayName, "") : "";
    const fallbackName = defaultDisplayName(email);
    let profile = normalizeFriendProfile(profileRaw, settingsName || legacyName || fallbackName);
    let profileNeedsWrite = false;
    let nameNeedsWrite = false;
    let displayName = settingsName;

    if (!profile) {
      const code = await allocateCode(uid, token);
      if (token !== seq || !code) return;
      profile = {
        friendCode: code,
        displayName: settingsName || fallbackName,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      profileNeedsWrite = true;
      if (!settingsName) {
        displayName = profile.displayName;
        nameNeedsWrite = true;
      }
      if (token !== seq) return;
      await setValue(`users/${uid}/profile`, canonicalProfile(profile));
      if (token !== seq) return;
      await setValue(`friendCodes/${profile.friendCode}`, { uid });
      if (token !== seq) return;
    } else {
      profileNeedsWrite = Object.prototype.hasOwnProperty.call(profileRaw, "displayName");
      if (!displayName) {
        displayName = legacyName || fallbackName;
        profile = { ...profile, displayName };
        nameNeedsWrite = true;
      }

      const indexValue = await getValue(`friendCodes/${profile.friendCode}`);
      if (token !== seq) return;
      const ownerUid = indexValue && typeof indexValue === "object" ? indexValue.uid : null;
      if (!ownerUid) {
        await setValue(`friendCodes/${profile.friendCode}`, { uid });
        if (token !== seq) return;
      } else if (ownerUid !== uid) {
        // Someone else owns this code in the index: mint a fresh one.
        const code = await allocateCode(uid, token);
        if (token !== seq || !code) return;
        profile = { ...profile, friendCode: code, updatedAt: nowIso };
        profileNeedsWrite = true;
        await setValue(`users/${uid}/profile`, canonicalProfile(profile));
        if (token !== seq) return;
        profileNeedsWrite = false;
        await setValue(`friendCodes/${code}`, { uid });
        if (token !== seq) return;
      }

      if (profileNeedsWrite) {
        await setValue(`users/${uid}/profile`, canonicalProfile(profile));
        if (token !== seq) return;
      }
    }

    if (nameNeedsWrite) {
      await setValue(`users/${uid}/settings/displayName`, displayName);
      if (token !== seq) return;
    }

    if (token !== seq) return;
    state.profile = { ...profile, displayName };
  }

  function canonicalProfile(profile) {
    return {
      friendCode: profile.friendCode,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    };
  }

  function handleFriendList(raw) {
    const nextList = normalizeFriendList(raw);
    const prevIds = Object.keys(state.friends);
    const nextIds = Object.keys(nextList);
    state.friends = nextList;

    // Drop cached data/listeners for removed friends.
    for (const uid of Object.keys(state.friendData)) {
      if (!nextList[uid]) delete state.friendData[uid];
    }
    for (const uid of Object.keys(state.friendErrors)) {
      if (!nextList[uid]) delete state.friendErrors[uid];
    }
    for (const friendUid of [...friendUnsubs.keys()]) {
      if (!nextList[friendUid]) stopFriendData(friendUid);
    }
    for (const friendUid of [...friendRaw.keys()]) {
      if (!nextList[friendUid]) friendRaw.delete(friendUid);
    }

    const changed = prevIds.length !== nextIds.length || prevIds.some((id) => !nextList[id]);
    if (changed && state.panelOpen) {
      // Newly added friends while the panel is open get live listeners.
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

  function ensureFriendRaw(friendUid) {
    let raw = friendRaw.get(friendUid);
    if (!raw) {
      raw = { displayName: "", tasks: {}, scales: {}, statistics: {} };
      friendRaw.set(friendUid, raw);
    }
    return raw;
  }

  function applyFriendField(friendUid, key, value) {
    const raw = ensureFriendRaw(friendUid);
    if (key === "displayName") raw.displayName = typeof value === "string" ? value : "";
    else if (key === "tasks") raw.tasks = isRecord(value) ? value : {};
    else if (key === "scales") raw.scales = isRecord(value) ? value : {};
    else if (key === "statistics") raw.statistics = isRecord(value) ? value : {};
    state.friendData[friendUid] = buildFriendView({
      displayName: raw.displayName,
      tasks: raw.tasks,
      scales: raw.scales,
      statistics: raw.statistics,
    });
    delete state.friendErrors[friendUid];
  }

  function handleFriendError(friendUid, error) {
    if (!state.friends[friendUid]) return;
    state.friendErrors[friendUid] = friendErrorMessage(classifyError(error));
    emit();
  }

  function subscribeFriendData(friendUid, token) {
    if (!friendUid || friendUnsubs.has(friendUid)) return;
    const unsubs = [];
    friendUnsubs.set(friendUid, unsubs);
    const hasLive = typeof sdk.onValue === "function";
    for (const spec of FRIEND_DATA_PATHS) {
      const path = spec.path(friendUid);
      if (hasLive) {
        try {
          const unsubscribe = sdk.onValue(
            dbRef(path),
            (snap) => {
              if (token !== seq || !state.friends[friendUid]) return;
              applyFriendField(friendUid, spec.key, snapshotValue(snap));
              emit();
            },
            (error) => {
              if (token !== seq) return;
              handleFriendError(friendUid, error);
            },
          );
          if (typeof unsubscribe === "function") unsubs.push(unsubscribe);
        } catch (error) {
          handleFriendError(friendUid, error);
        }
      } else {
        getValue(path)
          .then((value) => {
            if (token !== seq || !state.friends[friendUid]) return;
            applyFriendField(friendUid, spec.key, value);
            emit();
          })
          .catch((error) => {
            if (token !== seq) return;
            handleFriendError(friendUid, error);
          });
      }
    }
  }

  function stopFriendData(friendUid) {
    const unsubs = friendUnsubs.get(friendUid);
    if (unsubs) {
      for (const unsubscribe of unsubs) {
        try { if (typeof unsubscribe === "function") unsubscribe(); } catch {}
      }
    }
    friendUnsubs.delete(friendUid);
  }

  function syncFriendListeners(token) {
    if (token !== seq || !state.uid) return;
    if (!state.panelOpen) {
      stopAllFriendListeners();
      return;
    }
    for (const friendUid of Object.keys(state.friends)) {
      subscribeFriendData(friendUid, token);
    }
    for (const friendUid of [...friendUnsubs.keys()]) {
      if (!state.friends[friendUid]) stopFriendData(friendUid);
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
    return {
      ok: true,
      friend: { uid: friendUid, since, data: state.friendData[friendUid] || null },
    };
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

    stopFriendData(uid);
    friendRaw.delete(uid);
    if (state.friends[uid]) {
      const nextFriends = { ...state.friends };
      delete nextFriends[uid];
      state.friends = nextFriends;
      delete state.friendData[uid];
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
    try {
      await setValue(`users/${uid}/settings/displayName`, name);
    } catch (error) {
      const reason = classifyError(error);
      return { ok: false, error: reason, message: friendErrorMessage(reason) };
    }
    if (token !== seq) return { ok: false, error: "failed", message: friendErrorMessage("failed") };
    const nextProfile = { ...state.profile, displayName: name };
    state.profile = nextProfile;
    emit();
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
  };
}
