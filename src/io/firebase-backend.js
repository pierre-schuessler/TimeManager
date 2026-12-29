// Firebase RTDB backend: sections under `users/{uid}/...`, agenda by day
// node at `users/{uid}/agenda/{YYYY}/{MM}/{DD}/{HH:MM}`, theme at
// `users/{uid}/settings/theme`. Legacy flat agenda maps found in the
// database are migrated (and immediately rewritten day-partitioned) when the
// first day is read.

import { cleanTask, cleanTasks, pruneDayNode, migrateAgendaValue, isLegacyAgendaKey } from "./local-backend.js";
import { normalizeTheme } from "../core/theme.js";
import { normalizeEvent, normalizeEvents, eventDayKeys, eventIndexTree } from "../core/events.js";

/**
 * Accept either the real SDK bag from io/firebase.js ({auth, db, ...}) or a
 * raw modular SDK ({initializeApp, getAuth, getDatabase, ref, ...}) such as
 * the test fake, and return a uniform bag.
 */
export function normalizeSdk(rawSdk) {
  if (!rawSdk) throw new Error("firebase backend requires an sdk");
  if (rawSdk.auth && rawSdk.db && typeof rawSdk.ref === "function") return rawSdk;
  if (typeof rawSdk.initializeApp === "function" && typeof rawSdk.getDatabase === "function") {
    const app = rawSdk.initializeApp({});
    return {
      ...rawSdk,
      app,
      auth: rawSdk.getAuth(app),
      db: rawSdk.getDatabase(app),
    };
  }
  // Fake SDKs passed by tests expose auth/database directly.
  return {
    ...rawSdk,
    auth: rawSdk.auth || null,
    db: rawSdk.db || rawSdk.database || null,
  };
}

export function agendaToTree(value) {
  return migrateAgendaValue(value).tree;
}

export function createFirebaseBackend({ sdk: rawSdk, uid } = {}) {
  const sdk = normalizeSdk(rawSdk);
  if (!uid) throw new Error("createFirebaseBackend requires a uid");
  const base = `users/${uid}`;
  const refFor = (path) => sdk.ref(sdk.db, path);
  // Appearance preferences live under the user's settings node. The synced
  // app-settings section (seen-promo flags) must use its own sibling leaf
  // (`settings/app`) — writing the whole `settings` node would wipe
  // `settings/theme` and the events-indexed flag.
  const sectionPath = (section) =>
    section === "theme" ? `${base}/settings/theme`
    : section === "settings" ? `${base}/settings/app`
    : `${base}/${section}`;
  const sectionUpdateKey = (section) =>
    section === "theme" ? "settings/theme"
    : section === "settings" ? "settings/app"
    : section;
  const EVENT_INDEX_FLAG = "settings/eventsIndexed";
  const eventIndexPath = (dayKey, id) => `eventDays/${dayKey}/${id}`;

  /**
   * Apply a set of paths relative to `users/{uid}` in one atomic write.
   * `sdk.update` keeps multi-path changes (canonical event + day index +
   * deletions) all-or-nothing; minimal SDKs without update fall back to
   * sequential sets.
   */
  async function writeUpdates(updates) {
    const keys = Object.keys(updates);
    if (keys.length === 0) return;
    if (typeof sdk.update === "function") {
      await sdk.update(refFor(base), updates);
      return;
    }
    for (const key of keys) {
      await sdk.set(refFor(`${base}/${key}`), updates[key]);
    }
  }

  function buildEventUpdates(events) {
    const normalized = normalizeEvents(events);
    const tree = eventIndexTree(normalized);
    return {
      events: normalized,
      eventDays: Object.keys(tree).length ? tree : null,
      [EVENT_INDEX_FLAG]: true,
    };
  }

  async function readEvent(id) {
    if (!id) return null;
    const snap = await sdk.get(refFor(`${base}/events/${id}`));
    const value = typeof snap?.val === "function" ? snap.val() : null;
    return normalizeEvent(value, id);
  }

  /**
   * One-time (idempotent) migration from the legacy whole-events layout to
   * the per-day index. Reads the full old events node once, then writes the
   * complete index tree and marker together in one atomic update.
   */
  async function ensureEventIndex() {
    const markerSnap = await sdk.get(refFor(`${base}/${EVENT_INDEX_FLAG}`));
    const marker = typeof markerSnap?.val === "function" ? markerSnap.val() : null;
    if (marker === true) return false;
    const eventsSnap = await sdk.get(refFor(`${base}/events`));
    const raw = typeof eventsSnap?.val === "function" ? eventsSnap.val() : null;
    const normalized = normalizeEvents(raw);
    const tree = eventIndexTree(normalized);
    await writeUpdates({
      eventDays: Object.keys(tree).length ? tree : null,
      [EVENT_INDEX_FLAG]: true,
    });
    return true;
  }

  // Whether the database may still hold a legacy flat agenda is checked once
  // with a one-child key peek (no full agenda download) before any day is
  // reported as empty.
  let legacyAgendaCheck = null;

  function canPeekAgendaKeys() {
    return typeof sdk.query === "function" &&
      typeof sdk.orderByKey === "function" &&
      typeof sdk.limitToFirst === "function";
  }

  function canRangePeekAgendaKeys() {
    return canPeekAgendaKeys() && typeof sdk.startAt === "function";
  }

  function peekFirstAgendaKey(startAfter) {
    const modifiers = [sdk.orderByKey()];
    if (startAfter) modifiers.push(sdk.startAt(startAfter));
    modifiers.push(sdk.limitToFirst(1));
    return sdk
      .get(sdk.query(refFor(`${base}/agenda`), ...modifiers))
      .then((snap) => {
        const peek = typeof snap?.val === "function" ? snap.val() : null;
        if (!peek || typeof peek !== "object" || Array.isArray(peek)) return null;
        return Object.keys(peek)[0] ?? null;
      });
  }

  function hasLegacyAgenda() {
    if (!legacyAgendaCheck) {
      legacyAgendaCheck = (async () => {
        if (!canPeekAgendaKeys()) return false;
        if (!canRangePeekAgendaKeys()) {
          const firstKey = await peekFirstAgendaKey(null);
          return isLegacyAgendaKey(firstKey);
        }
        // Root agenda keys are either legacy ISO timestamps or v2 year
        // branches (`YYYY`). A year key sorts before its ISO descendants, so
        // peek in order and jump past each year branch until a legacy key is
        // found. This keeps reads to one key at a time and never downloads
        // the whole agenda.
        let cursor = null;
        for (let attempt = 0; attempt < 64; attempt += 1) {
          const key = await peekFirstAgendaKey(cursor);
          if (!key) return false;
          if (isLegacyAgendaKey(key)) return true;
          if (/^\d{4}$/.test(key)) {
            cursor = `${key}-`;
            continue;
          }
          return false;
        }
        return false;
      })().catch((error) => {
        console.error("Firebase legacy agenda check failed:", error);
        return false;
      });
    }
    return legacyAgendaCheck;
  }

  async function loadSection(section) {
    const snap = await sdk.get(refFor(sectionPath(section)));
    const value = typeof snap?.val === "function" ? snap.val() : null;
    if (section === "agenda") {
      const { tree, migrated } = migrateAgendaValue(value);
      // Old flat agenda maps are converted and immediately persisted in the
      // day-partitioned layout; this also removes the old ISO-keyed entries.
      if (migrated) await sdk.set(refFor(`${base}/agenda`), tree);
      legacyAgendaCheck = Promise.resolve(false);
      return tree;
    }
    if (section === "events") return normalizeEvents(value);
    return value ?? {};
  }

  async function saveSection(section, data) {
    let payload = data ?? {};
    if (section === "events") {
      // Full replacement: canonical events, the complete day index, and the
      // migration marker land together atomically.
      await writeUpdates(buildEventUpdates(payload));
      return;
    }
    if (section === "tasks") payload = cleanTasks(payload);
    if (section === "agenda") {
      payload = agendaToTree(payload);
      legacyAgendaCheck = Promise.resolve(false);
    }
    if (section === "theme") payload = normalizeTheme(payload);
    await sdk.set(refFor(sectionPath(section)), payload);
  }

  async function saveAll(data = {}) {
    const updates = {};
    for (const section of ["timeScales", "tasks", "statistics", "agenda", "events", "theme", "objectives", "settings"]) {
      if (section in data && data[section] !== undefined) {
        if (section === "events") {
          Object.assign(updates, buildEventUpdates(data[section]));
          continue;
        }
        let payload = data[section] ?? {};
        if (section === "tasks") payload = cleanTasks(payload);
        if (section === "agenda") payload = agendaToTree(payload);
        if (section === "theme") payload = normalizeTheme(payload);
        updates[sectionUpdateKey(section)] = payload;
      }
    }
    const keys = Object.keys(updates);
    if (keys.length === 0) return;
    if (keys.length === 1) {
      await sdk.set(refFor(`${base}/${keys[0]}`), updates[keys[0]]);
      return;
    }
    if (typeof sdk.update === "function") {
      // Atomic multi-section write: emits one snapshot with every migrated
      // section already in the new structure.
      await sdk.update(refFor(base), updates);
      return;
    }
    for (const section of keys) {
      await sdk.set(refFor(`${base}/${section}`), updates[section]);
    }
  }

  async function saveTask(task) {
    if (!task?.id) return;
    await sdk.set(refFor(`${base}/tasks/${task.id}`), cleanTask(task));
  }

  async function saveSubtask(taskId, subtask) {
    if (!taskId || !subtask?.id) return;
    const clean = { ...subtask };
    const pendingDelete = Boolean(clean.deleteTimeout);
    delete clean.deleteTimeout;
    clean.done = pendingDelete ? false : !!clean.done;
    await sdk.set(refFor(`${base}/tasks/${taskId}/subtasks/${subtask.id}`), clean);
  }

  async function saveEvent(event, previousEvent = undefined) {
    const normalized = normalizeEvent(event);
    if (!normalized) return;
    // Use the cached previous event when supplied; otherwise read the
    // canonical node so moved events always clean up their old day entries.
    let previous = normalizeEvent(previousEvent, normalized.id);
    if (!previous) previous = await readEvent(normalized.id);
    const oldKeys = previous ? eventDayKeys(previous) : [];
    const newKeys = eventDayKeys(normalized);
    const newKeySet = new Set(newKeys);
    const updates = {
      [`events/${normalized.id}`]: normalized,
    };
    for (const key of oldKeys) {
      if (!newKeySet.has(key)) updates[eventIndexPath(key, normalized.id)] = null;
    }
    for (const key of newKeys) {
      updates[eventIndexPath(key, normalized.id)] = true;
    }
    // One atomic multi-path update: canonical event plus every added/removed
    // day entry (including old-day cleanup) commit together.
    await writeUpdates(updates);
  }

  async function deleteEvent(id, previousEvent = undefined) {
    if (!id) return;
    let previous = normalizeEvent(previousEvent, id);
    if (!previous) previous = await readEvent(id);
    // Nothing known to remove: avoid a pointless write.
    if (!previous && !previousEvent) return;
    const oldKeys = previous ? eventDayKeys(previous) : [];
    const updates = {
      [`events/${id}`]: null,
    };
    for (const key of oldKeys) {
      updates[eventIndexPath(key, id)] = null;
    }
    await writeUpdates(updates);
  }

  function isDayNode(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const keys = Object.keys(value);
    return keys.length === 0 || keys.every((k) => /^\d{2}:\d{2}$/.test(k));
  }

  async function recoverLegacyAgendaDay(dayKey) {
    // No day node: only touch the rest of the agenda if a legacy flat map
    // exists, in which case it is converted and rewritten immediately.
    if (await hasLegacyAgenda()) {
      const whole = await loadSection("agenda");
      const [y, mo, da] = String(dayKey).split("/");
      return whole?.[y]?.[mo]?.[da] || {};
    }
    return {};
  }

  async function loadAgendaDay(dayKey) {
    const dayPath = `${base}/agenda/${dayKey}`;
    const snap = await sdk.get(refFor(dayPath));
    const value = typeof snap?.val === "function" ? snap.val() : null;
    if (isDayNode(value)) return value;
    return recoverLegacyAgendaDay(dayKey);
  }

  async function saveAgendaDays(dayMap) {
    const updates = {};
    for (const [dayKey, dayNode] of Object.entries(dayMap || {})) {
      const pruned = pruneDayNode(dayNode);
      // Remove the day node entirely when its last slot is cleared.
      updates[`agenda/${dayKey}`] = Object.keys(pruned).length ? pruned : null;
    }
    const keys = Object.keys(updates);
    if (keys.length === 0) return;
    if (keys.length === 1) {
      const key = keys[0];
      await sdk.set(refFor(`${base}/${key}`), updates[key]);
      return;
    }
    if (typeof sdk.update === "function") {
      // One atomic multi-path write for all touched days.
      await sdk.update(refFor(base), updates);
      return;
    }
    for (const key of keys) {
      await sdk.set(refFor(`${base}/${key}`), updates[key]);
    }
  }

  /**
   * Persist a task and every agenda day it touched in a single multi-path
   * write under `users/{uid}` (one update call).
   */
  async function saveTaskAndAgendaDays(task, dayMap) {
    const updates = {};
    if (task?.id) updates[`tasks/${task.id}`] = cleanTask(task);
    for (const [dayKey, dayNode] of Object.entries(dayMap || {})) {
      const pruned = pruneDayNode(dayNode);
      updates[`agenda/${dayKey}`] = Object.keys(pruned).length ? pruned : null;
    }
    const keys = Object.keys(updates);
    if (keys.length === 0) return;
    if (typeof sdk.update === "function") {
      await sdk.update(refFor(base), updates);
      return;
    }
    for (const key of keys) {
      await sdk.set(refFor(`${base}/${key}`), updates[key]);
    }
  }

  function watchSection(section, callback, options = {}) {
    if (typeof sdk.onValue !== "function") return () => {};
    const unsubscribe = sdk.onValue(
      refFor(sectionPath(section)),
      (snap) => {
        const value = typeof snap?.val === "function" ? snap.val() : null;
        callback(value);
      },
      (error) => {
        console.error("Firebase listener error:", error);
        if (typeof options.onError === "function") options.onError(error);
      },
    );
    return typeof unsubscribe === "function" ? unsubscribe : () => {};
  }

  function watchEventDay(dayKey, callback, options = {}) {
    if (typeof sdk.onValue !== "function") return () => {};
    const cleanKey = String(dayKey ?? "").split("/").map((part) => part.trim()).filter(Boolean).join("/");
    const unsubscribe = sdk.onValue(
      refFor(`${base}/eventDays/${cleanKey}`),
      (snap) => {
        const value = typeof snap?.val === "function" ? snap.val() : null;
        callback(value && typeof value === "object" && !Array.isArray(value) ? value : {});
      },
      (error) => {
        console.error("Firebase listener error:", error);
        if (typeof options.onError === "function") options.onError(error);
      },
    );
    return typeof unsubscribe === "function" ? unsubscribe : () => {};
  }

  function watchEvent(id, callback, options = {}) {
    if (!id || typeof sdk.onValue !== "function") return () => {};
    const unsubscribe = sdk.onValue(
      refFor(`${base}/events/${id}`),
      (snap) => {
        const value = typeof snap?.val === "function" ? snap.val() : null;
        callback(value ?? null);
      },
      (error) => {
        console.error("Firebase listener error:", error);
        if (typeof options.onError === "function") options.onError(error);
      },
    );
    return typeof unsubscribe === "function" ? unsubscribe : () => {};
  }

  function watchAgendaDay(dayKey, callback, options = {}) {
    if (typeof sdk.onValue !== "function") return () => {};
    let unsubscribed = false;
    let initial = true;
    let unsubscribe = () => {};
    unsubscribe = sdk.onValue(
      refFor(`${base}/agenda/${dayKey}`),
      (snap) => {
        const value = typeof snap?.val === "function" ? snap.val() : null;
        if (!initial) {
          callback(value && typeof value === "object" && !Array.isArray(value) ? value : {});
          return;
        }
        initial = false;
        if (isDayNode(value)) {
          callback(value);
          return;
        }
        // Missing or legacy-shaped day node: recover from the legacy flat map
        // (if any) before reporting the day; ignore the result when the
        // listener was unsubscribed while recovery was in flight.
        recoverLegacyAgendaDay(dayKey)
          .then((day) => {
            if (unsubscribed) return;
            callback(day && typeof day === "object" && !Array.isArray(day) ? day : {});
          })
          .catch((error) => {
            console.error("Firebase legacy agenda recovery failed:", error);
            if (unsubscribed) return;
            callback({});
          });
      },
      (error) => {
        console.error("Firebase listener error:", error);
        if (typeof options.onError === "function") options.onError(error);
      },
    );
    return () => {
      unsubscribed = true;
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }

  async function snapshot() {
    return {
      timeScales: (await loadSection("timeScales")) || {},
      tasks: (await loadSection("tasks")) || {},
      statistics: (await loadSection("statistics")) || {},
      agenda: await loadSection("agenda"),
      events: (await loadSection("events")) || {},
      theme: (await loadSection("theme")) || {},
      objectives: (await loadSection("objectives")) || {},
      settings: (await loadSection("settings")) || {},
    };
  }

  async function wipe() {
    await sdk.set(refFor(base), null);
  }

  return {
    loadSection,
    saveSection,
    saveAll,
    saveTask,
    saveSubtask,
    loadAgendaDay,
    saveAgendaDays,
    saveTaskAndAgendaDays,
    saveEvent,
    deleteEvent,
    ensureEventIndex,
    watchSection,
    watchEventDay,
    watchEvent,
    watchAgendaDay,
    snapshot,
    wipe,
  };
}
