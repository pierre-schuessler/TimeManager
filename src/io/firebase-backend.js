// Firebase RTDB backend: sections under `users/{uid}/...`, agenda by day
// node at `users/{uid}/agenda/{YYYY}/{MM}/{DD}/{HH:MM}`, theme at
// `users/{uid}/settings/theme`. Legacy flat agenda maps found in the
// database are migrated (and immediately rewritten day-partitioned) when the
// first day is read.

import { cleanTask, cleanTasks, pruneDayNode, migrateAgendaValue, isLegacyAgendaKey } from "./local-backend.js";
import { normalizeTheme } from "../core/theme.js";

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
  // Appearance preferences live under the user's settings node.
  const sectionPath = (section) =>
    section === "theme" ? `${base}/settings/theme` : `${base}/${section}`;
  const sectionUpdateKey = (section) =>
    section === "theme" ? "settings/theme" : section;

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
    return value ?? {};
  }

  async function saveSection(section, data) {
    let payload = data ?? {};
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
    for (const section of ["timeScales", "tasks", "statistics", "agenda", "theme"]) {
      if (section in data && data[section] !== undefined) {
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

  async function loadAgendaDay(dayKey) {
    const dayPath = `${base}/agenda/${dayKey}`;
    const snap = await sdk.get(refFor(dayPath));
    const value = typeof snap?.val === "function" ? snap.val() : null;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      // A day node: keys are HH:MM slots.
      const keys = Object.keys(value);
      if (keys.length === 0 || keys.every((k) => /^\d{2}:\d{2}$/.test(k))) return value;
    }
    // No day node: only touch the rest of the agenda if a legacy flat map
    // exists, in which case it is converted and rewritten immediately.
    if (await hasLegacyAgenda()) {
      const whole = await loadSection("agenda");
      const [y, mo, da] = String(dayKey).split("/");
      return whole?.[y]?.[mo]?.[da] || {};
    }
    return {};
  }

  async function saveAgendaDays(dayMap) {
    for (const [dayKey, dayNode] of Object.entries(dayMap || {})) {
      const pruned = pruneDayNode(dayNode);
      // Remove the day node entirely when its last slot is cleared.
      await sdk.set(refFor(`${base}/agenda/${dayKey}`), Object.keys(pruned).length ? pruned : null);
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

  function watchSection(section, callback) {
    if (typeof sdk.onValue !== "function") return () => {};
    const unsubscribe = sdk.onValue(
      refFor(sectionPath(section)),
      (snap) => {
        const value = typeof snap?.val === "function" ? snap.val() : null;
        callback(value);
      },
      (error) => console.error("Firebase listener error:", error),
    );
    return typeof unsubscribe === "function" ? unsubscribe : () => {};
  }

  function watchAgendaDay(dayKey, callback) {
    if (typeof sdk.onValue !== "function") return () => {};
    const unsubscribe = sdk.onValue(
      refFor(`${base}/agenda/${dayKey}`),
      (snap) => {
        const value = typeof snap?.val === "function" ? snap.val() : null;
        callback(value && typeof value === "object" && !Array.isArray(value) ? value : {});
      },
      (error) => console.error("Firebase listener error:", error),
    );
    return typeof unsubscribe === "function" ? unsubscribe : () => {};
  }

  async function snapshot() {
    return {
      timeScales: (await loadSection("timeScales")) || {},
      tasks: (await loadSection("tasks")) || {},
      statistics: (await loadSection("statistics")) || {},
      agenda: await loadSection("agenda"),
      theme: (await loadSection("theme")) || {},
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
    watchSection,
    watchAgendaDay,
    snapshot,
    wipe,
  };
}
