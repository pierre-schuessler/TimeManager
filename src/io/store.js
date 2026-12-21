// State hub (ARCHITECTURE.md): owns the in-memory cache, picks the backend
// from the session (signed-in -> Firebase `users/{uid}`, signed-out ->
// localStorage), loads sections/agenda days lazily on cache miss, and
// notifies subscribers on local writes and remote snapshots.
//
// State shape: { tasks, timeScales, statistics, theme, agendaDays }
//   - tasks/timeScales/statistics: section maps (statistics is null until loaded)
//   - theme: normalized { color, style, padding } preference
//   - agendaDays: null until the first day is ensured; then
//     { "YYYY/MM/DD": { "HH:MM": slot } }
// getSection('agenda') additionally exposes a per-day view (null while the
// whole section has never been loaded AND no day was ensured).

import {
  normalizeTasks,
  normalizeScales,
  tasksNeedNormalization,
  scalesNeedNormalization,
} from "../core/tasks.js";
import { pruneLeadingZeroStats } from "../core/stats.js";
import { dashKey, slashKey } from "../core/dates.js";
import { normalizeTheme, DEFAULT_THEME } from "../core/theme.js";
import { decodeTheme } from "./theme.js";
import { createLocalBackend, cleanTask, cleanTasks, migrateAgendaValue } from "./local-backend.js";
import { createFirebaseBackend, normalizeSdk } from "./firebase-backend.js";

const SECTIONS = ["timeScales", "tasks", "statistics", "theme"];

function defaultTimeScales() {
  const id = crypto.randomUUID();
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  return { [id]: { id, name: "Daily", duration: 1, start: midnight.toISOString() } };
}

export function createStore({ storage = null, sdk = null } = {}) {
  const local = createLocalBackend({ storage: storage || undefined });
  let firebaseSdk = null;
  if (sdk) {
    try {
      firebaseSdk = normalizeSdk(sdk);
    } catch {
      firebaseSdk = null;
    }
  }

  let backend = local;
  let session = null;
  let queue = Promise.resolve();
  let pending = [];
  let remoteGeneration = 0;
  const sectionUnsubs = new Map();
  const agendaDayUnsubs = new Map();

  const cache = {
    tasks: null,
    timeScales: null,
    statistics: null,
    theme: null,
    agendaDays: null,
    agendaLoaded: false,
  };
  const listeners = new Set();

  function enqueue(operation) {
    const run = queue.then(operation, operation);
    queue = run.then(
      () => {},
      () => {},
    );
    pending.push(run);
    run.then(
      () => { pending = pending.filter((p) => p !== run); },
      () => { pending = pending.filter((p) => p !== run); },
    );
    return run;
  }

  async function settle() {
    while (pending.length) {
      const batch = [...pending];
      await Promise.allSettled(batch);
    }
  }

  function notify(meta = { source: "local" }) {
    const state = getState();
    for (const listener of [...listeners]) {
      try {
        listener(state, meta);
      } catch (error) {
        console.error("store listener failed:", error);
      }
    }
  }

  function readCacheSection(section) {
    if (section === "agenda") return cache.agendaLoaded ? cache.agendaDays : null;
    return cache[section];
  }

  async function loadSectionIntoCache(section) {
    if (section === "agenda") {
      const tree = await backend.loadSection("agenda");
      const days = {};
      for (const [y, months] of Object.entries(tree || {})) {
        for (const [mo, monthDays] of Object.entries(months || {})) {
          for (const [da, dayNode] of Object.entries(monthDays || {})) {
            days[`${y}/${mo}/${da}`] = dayNode;
          }
        }
      }
      cache.agendaDays = days;
      cache.agendaLoaded = true;
      return days;
    }
    const value = (await backend.loadSection(section)) || {};
    if (section === "timeScales") {
      cache.timeScales = normalizeScales(value);
      const hadStoredScales = Object.keys(cache.timeScales).length > 0;
      if (!hadStoredScales) cache.timeScales = defaultTimeScales();
      // Remember whether the scales exist in storage yet: the in-memory
      // default Daily scale must not be written until the first real save.
      cache.timeScalesPersisted = hadStoredScales;
    } else if (section === "tasks") {
      cache.tasks = normalizeTasks(value, cache.timeScales);
    } else if (section === "statistics") {
      cache.statistics = value && typeof value === "object" ? value : {};
      pruneLeadingZeroStats(cache.statistics);
    } else if (section === "theme") {
      const decoded = decodeTheme(value);
      cache.theme = decoded.valid ? decoded.theme : DEFAULT_THEME;
    }
    return cache[section];
  }

  function getState() {
    return {
      tasks: cache.tasks,
      timeScales: cache.timeScales,
      statistics: cache.statistics,
      theme: cache.theme,
      agenda: cache.agendaLoaded ? cache.agendaDays : null,
      agendaDays: cache.agendaDays,
    };
  }

  function getTask(id) {
    return cache.tasks?.[id] || null;
  }

  function getSection(section) {
    if (section === "agenda") return cache.agendaLoaded ? cache.agendaDays : null;
    return cache[section] ?? null;
  }

  async function ensureSection(section) {
    if (section !== "agenda" && !SECTIONS.includes(section)) return null;
    const cached = readCacheSection(section);
    if (cached !== null && cached !== undefined) return cached;
    return enqueue(async () => {
      const again = readCacheSection(section);
      if (again !== null && again !== undefined) return again;
      return loadSectionIntoCache(section);
    });
  }

  async function ensureAgendaDay(dayKey) {
    const key = slashKey(dayKey);
    if (cache.agendaDays && key in cache.agendaDays) return cache.agendaDays[key];
    return enqueue(async () => {
      if (cache.agendaDays && key in cache.agendaDays) return cache.agendaDays[key];
      const day = (await backend.loadAgendaDay(key)) || {};
      if (!cache.agendaDays) cache.agendaDays = {};
      cache.agendaDays[key] = day;
      return day;
    });
  }

  async function ensureAgendaRange(fromDash, toDash) {
    const from = new Date(`${fromDash}T00:00:00`);
    const to = new Date(`${toDash}T00:00:00`);
    const result = {};
    const missing = [];
    for (let d = new Date(from); d.getTime() <= to.getTime(); d.setDate(d.getDate() + 1)) {
      const key = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
      if (cache.agendaDays && key in cache.agendaDays) result[key] = cache.agendaDays[key];
      else missing.push(key);
    }
    if (missing.length) {
      await enqueue(async () => {
        if (!cache.agendaDays) cache.agendaDays = {};
        for (const key of missing) {
          if (key in cache.agendaDays) continue;
          cache.agendaDays[key] = (await backend.loadAgendaDay(key)) || {};
        }
      });
      for (const key of missing) result[key] = cache.agendaDays[key];
    }
    return result;
  }

  function stopRemote() {
    remoteGeneration += 1;
    for (const subscriptions of [sectionUnsubs, agendaDayUnsubs]) {
      for (const unsubscribe of subscriptions.values()) {
        try {
          if (typeof unsubscribe === "function") unsubscribe();
        } catch {}
      }
      subscriptions.clear();
    }
  }

  function tasksStructureEqual(prevTasks, nextTasks) {
    const prevIds = Object.keys(prevTasks || {}).sort();
    const nextIds = Object.keys(nextTasks || {}).sort();
    if (prevIds.length !== nextIds.length || prevIds.some((id, i) => id !== nextIds[i])) return false;
    for (const id of prevIds) {
      const a = prevTasks[id] || {};
      const b = nextTasks[id] || {};
      if (String(a.name ?? "") !== String(b.name ?? "")) return false;
      if (Boolean(a.isHabit) !== Boolean(b.isHabit)) return false;
      if (Number(a.sessionDuration ?? 1800) !== Number(b.sessionDuration ?? 1800)) return false;
      if ((Number(a.order) || 0) !== (Number(b.order) || 0)) return false;
      if (JSON.stringify(a.subtasks || {}) !== JSON.stringify(b.subtasks || {})) return false;
      const aTimes = a.times || {};
      const bTimes = b.times || {};
      const aKeys = Object.keys(aTimes).sort();
      const bKeys = Object.keys(bTimes).sort();
      if (aKeys.length !== bKeys.length || aKeys.some((key, i) => key !== bKeys[i])) return false;
      for (const key of aKeys) {
        const at = aTimes[key] || {};
        const bt = bTimes[key] || {};
        if (Number(at.goal) !== Number(bt.goal)) return false;
        if (Number(at.targetSessions ?? 1) !== Number(bt.targetSessions ?? 1)) return false;
      }
    }
    return true;
  }

  function scalesStructureEqual(prevScales, nextScales) {
    const prevIds = Object.keys(prevScales || {}).sort();
    const nextIds = Object.keys(nextScales || {}).sort();
    if (prevIds.length !== nextIds.length || prevIds.some((id, i) => id !== nextIds[i])) return false;
    for (const id of prevIds) {
      const a = prevScales[id] || {};
      const b = nextScales[id] || {};
      if (String(a.name ?? "") !== String(b.name ?? "")) return false;
      if (Number(a.duration) !== Number(b.duration)) return false;
      if (String(a.start ?? "") !== String(b.start ?? "")) return false;
    }
    return true;
  }

  async function persistMigratedSections(migratedSections) {
    if (!backend || Object.keys(migratedSections).length === 0) return;
    try {
      if (typeof backend.saveAll === "function") await backend.saveAll(migratedSections);
      else {
        for (const [section, data] of Object.entries(migratedSections)) {
          await backend.saveSection(section, data);
        }
      }
    } catch (error) {
      console.error("store legacy remote migration failed:", error);
    }
  }

  async function applyRemoteSection(section, value) {
    if (!session) return;
    const prevTasks = cache.tasks || {};
    const prevScales = cache.timeScales || {};
    const migratedSections = {};

    if (section === "timeScales") {
      const raw = value && typeof value === "object" && !Array.isArray(value) ? value : null;
      if (raw) {
        const incomingScales = normalizeScales(raw);
        if (Object.keys(incomingScales).length) cache.timeScales = incomingScales;
        if (Object.keys(incomingScales).length && scalesNeedNormalization(raw)) {
          migratedSections.timeScales = cache.timeScales;
        }
      }
      if (!cache.timeScales || Object.keys(cache.timeScales).length === 0) {
        cache.timeScales = defaultTimeScales();
      }
    } else if (section === "tasks") {
      const raw = value && typeof value === "object" && !Array.isArray(value) ? value : {};
      const incomingTasks = normalizeTasks(raw, cache.timeScales);
      if (value && typeof value === "object" && tasksNeedNormalization(raw, cache.timeScales)) {
        migratedSections.tasks = cleanTasks(incomingTasks);
      }
      // Preserve pending subtask deletions across remote echoes.
      for (const [taskId, task] of Object.entries(incomingTasks)) {
        const existing = cache.tasks?.[taskId];
        if (!existing) continue;
        for (const [subId, sub] of Object.entries(existing.subtasks || {})) {
          if (sub.deleteTimeout && task.subtasks[subId]) {
            task.subtasks[subId].deleteTimeout = sub.deleteTimeout;
            task.subtasks[subId].done = true;
          }
        }
      }
      cache.tasks = incomingTasks;
    } else if (section === "statistics") {
      if (value && typeof value === "object" && !Array.isArray(value)) {
        const nextStats = JSON.parse(JSON.stringify(value));
        const pruned = pruneLeadingZeroStats(nextStats);
        cache.statistics = nextStats;
        if (pruned) migratedSections.statistics = nextStats;
      } else if (cache.statistics !== null) {
        cache.statistics = {};
      }
    } else if (section === "theme") {
      const decoded = decodeTheme(value);
      if (decoded.valid) {
        cache.theme = decoded.theme;
        if (decoded.legacy) migratedSections.theme = decoded.theme;
      } else {
        cache.theme = DEFAULT_THEME;
      }
    }

    await persistMigratedSections(migratedSections);

    notify({
      source: "remote",
      structural: {
        tasks: section === "tasks" ? !tasksStructureEqual(prevTasks, cache.tasks) : false,
        timeScales: section === "timeScales" ? !scalesStructureEqual(prevScales, cache.timeScales) : false,
      },
    });
  }

  async function applyAgendaDaySnapshot(dayKey, value) {
    if (!session) return;
    const key = slashKey(dayKey);
    if (!cache.agendaDays) cache.agendaDays = {};
    cache.agendaDays[key] = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    notify({ source: "remote", structural: { tasks: false, timeScales: false } });
  }

  function startRemote() {
    stopRemote();
    if (!session || !firebaseSdk || typeof backend.watchSection !== "function") return;
    const generation = remoteGeneration;
    for (const section of SECTIONS) {
      const unsubscribe = backend.watchSection(section, (value) => {
        if (generation !== remoteGeneration || !session) return;
        enqueue(async () => {
          if (generation !== remoteGeneration || !session) return;
          await applyRemoteSection(section, value);
        }).catch((error) => console.error("store remote apply failed:", error));
      });
      if (typeof unsubscribe === "function") sectionUnsubs.set(section, unsubscribe);
    }
  }

  /**
   * Keep live listeners only on the agenda days the UI currently needs
   * (the visible window). Days outside the window are not watched or read.
   */
  function watchAgendaDays(dayKeys) {
    const keys = [...new Set((dayKeys || []).map((key) => slashKey(key)))];
    for (const [key, unsubscribe] of [...agendaDayUnsubs.entries()]) {
      if (keys.includes(key)) continue;
      try {
        if (typeof unsubscribe === "function") unsubscribe();
      } catch {}
      agendaDayUnsubs.delete(key);
    }
    if (!session || !firebaseSdk || typeof backend.watchAgendaDay !== "function") return;
    const generation = remoteGeneration;
    for (const key of keys) {
      if (agendaDayUnsubs.has(key)) continue;
      const unsubscribe = backend.watchAgendaDay(key, (value) => {
        if (generation !== remoteGeneration || !session) return;
        enqueue(async () => {
          if (generation !== remoteGeneration || !session) return;
          await applyAgendaDaySnapshot(key, value);
        }).catch((error) => console.error("store agenda day apply failed:", error));
      });
      if (typeof unsubscribe === "function") agendaDayUnsubs.set(key, unsubscribe);
    }
  }

  async function activate(nextSession) {
    return enqueue(async () => {
      stopRemote();
      session = nextSession ? { uid: nextSession.uid, email: nextSession.email } : null;
      backend = session && firebaseSdk
        ? createFirebaseBackend({ sdk: firebaseSdk, uid: session.uid })
        : local;
      cache.tasks = null;
      cache.timeScales = null;
      cache.statistics = null;
      cache.theme = null;
      cache.agendaDays = null;
      cache.agendaLoaded = false;
      await loadSectionIntoCache("timeScales");
      await loadSectionIntoCache("tasks");
      await loadSectionIntoCache("theme");
      if (session) startRemote();
      notify({ source: "session" });
    });
  }

  async function syncStatus() {
    return session ? "firebase" : "local";
  }

  function onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  async function saveAll(data = {}) {
    // Update cache first (clean copies), then persist through the backend.
    if (data.timeScales !== undefined) cache.timeScales = normalizeScales(data.timeScales);
    if (data.tasks !== undefined) cache.tasks = normalizeTasks(data.tasks, cache.timeScales);
    if (data.statistics !== undefined) cache.statistics = data.statistics;
    if (data.theme !== undefined) cache.theme = normalizeTheme(data.theme);
    if (data.agenda !== undefined && data.agenda && typeof data.agenda === "object") {
      const days = {};
      for (const [y, months] of Object.entries(data.agenda)) {
        for (const [mo, monthDays] of Object.entries(months || {})) {
          for (const [da, dayNode] of Object.entries(monthDays || {})) {
            days[`${y}/${mo}/${da}`] = dayNode;
          }
        }
      }
      cache.agendaDays = days;
    }
    await enqueue(async () => {
      const payload = {};
      if (data.timeScales !== undefined) payload.timeScales = cache.timeScales;
      else if (!cache.timeScalesPersisted && cache.timeScales) payload.timeScales = cache.timeScales;
      if (data.tasks !== undefined) payload.tasks = cleanTasks(cache.tasks || {});
      if (data.statistics !== undefined) payload.statistics = cache.statistics;
      if (data.theme !== undefined) payload.theme = cache.theme;
      if (data.agendaDays !== undefined) payload.agenda = data.agendaDays;
      await backend.saveAll(payload);
      if (payload.timeScales !== undefined) cache.timeScalesPersisted = true;
    });
    notify();
  }

  /**
   * Persist the appearance preference to the active backend: localStorage
   * while signed out (written synchronously so the UI reads it immediately)
   * and Firebase `users/{uid}/settings/theme` while signed in.
   */
  function saveTheme(value) {
    const theme = normalizeTheme(value);
    cache.theme = theme;
    if (!session) {
      // The local backend's theme branch writes synchronously before returning.
      const write = local.saveSection("theme", theme);
      notify();
      return write;
    }
    const write = enqueue(() => backend.saveSection("theme", theme));
    notify();
    return write;
  }

  async function saveTask(task) {
    if (!task?.id) return;
    if (!cache.tasks) cache.tasks = {};
    cache.tasks[task.id] = task;
    const cleaned = cleanTask(task);
    await enqueue(async () => {
      if (!cache.timeScalesPersisted && cache.timeScales) {
        await backend.saveSection("timeScales", cache.timeScales);
        cache.timeScalesPersisted = true;
      }
      await backend.saveTask(cleaned);
    });
    notify();
  }

  async function saveSubtask(taskId, subtask) {
    const task = cache.tasks?.[taskId];
    if (!task || !subtask?.id) return;
    task.subtasks = task.subtasks || {};
    task.subtasks[subtask.id] = subtask;
    const cleaned = { ...subtask };
    const pendingDelete = Boolean(cleaned.deleteTimeout);
    delete cleaned.deleteTimeout;
    cleaned.done = pendingDelete ? false : !!cleaned.done;
    await enqueue(() => backend.saveSubtask(taskId, cleaned));
    notify();
  }

  async function saveAgendaDays(dayMap) {
    if (!cache.agendaDays) cache.agendaDays = {};
    for (const [key, dayNode] of Object.entries(dayMap || {})) {
      cache.agendaDays[slashKey(key)] = dayNode;
    }
    await enqueue(() => backend.saveAgendaDays(dayMap));
    notify();
  }

  /**
   * Update the in-memory agenda cache without persisting anything. Used by
   * the running timer to keep the UI live; the real write happens once when
   * the task is stopped.
   */
  function stageAgendaDays(dayMap) {
    if (!dayMap || Object.keys(dayMap).length === 0) return;
    if (!cache.agendaDays) cache.agendaDays = {};
    for (const [key, dayNode] of Object.entries(dayMap)) {
      cache.agendaDays[slashKey(key)] = dayNode;
    }
    // Staging is in-memory only (timer ticks); it is not a persisted local
    // write, so listeners can tell it apart from real saves.
    notify({ source: "stage" });
  }

  /** Persist a task together with its touched agenda days in one backend call. */
  async function saveTaskAndAgendaDays(task, dayMap) {
    const hasTask = Boolean(task?.id);
    const hasDays = Boolean(dayMap && Object.keys(dayMap).length);
    if (!hasTask && !hasDays) return;
    if (hasTask) {
      if (!cache.tasks) cache.tasks = {};
      cache.tasks[task.id] = task;
    }
    if (hasDays) {
      if (!cache.agendaDays) cache.agendaDays = {};
      for (const [key, dayNode] of Object.entries(dayMap)) {
        cache.agendaDays[slashKey(key)] = dayNode;
      }
    }
    const cleaned = hasTask ? cleanTask(task) : null;
    const days = hasDays ? dayMap : null;
    await enqueue(async () => {
      if (!cache.timeScalesPersisted && cache.timeScales) {
        await backend.saveSection("timeScales", cache.timeScales);
        cache.timeScalesPersisted = true;
      }
      if (typeof backend.saveTaskAndAgendaDays === "function") {
        await backend.saveTaskAndAgendaDays(cleaned, days);
      } else {
        if (cleaned) await backend.saveTask(cleaned);
        if (days) await backend.saveAgendaDays(days);
      }
    });
    notify();
  }

  const treeForDays = (days) => {
    const tree = {};
    for (const [dayKey, dayNode] of Object.entries(days || {})) {
      const [y, mo, da] = String(dayKey).split("/");
      tree[y] = tree[y] || {};
      tree[y][mo] = tree[y][mo] || {};
      tree[y][mo][da] = dayNode;
    }
    return tree;
  };

  /**
   * Migrate the local snapshot into Firebase for `user`, then wipe local.
   * Throws (and leaves everything local/signed-out) when the write fails.
   */
  async function migrateAndWipe(user) {
    if (!user?.uid) throw new Error("migrateAndWipe requires a user with a uid");
    if (!firebaseSdk) throw new Error("no Firebase SDK configured");
    return enqueue(async () => {
      const snapshot = await local.snapshot();
      const remote = createFirebaseBackend({ sdk: firebaseSdk, uid: user.uid });
      const payload = {
        timeScales: normalizeScales(snapshot.timeScales),
        tasks: cleanTasks(snapshot.tasks || {}),
        statistics: snapshot.statistics || {},
        agenda: treeForDays(snapshot.agendaDays || unnestTree(snapshot.agenda)),
        theme: normalizeTheme(snapshot.theme),
      };
      if (Object.keys(payload.timeScales).length === 0) payload.timeScales = defaultTimeScales();
      // Normalize tasks against the migrated scales before writing.
      payload.tasks = normalizeTasks(payload.tasks, payload.timeScales);
      payload.tasks = cleanTasks(payload.tasks);
      await remote.saveAll(payload); // throws before wipe on failure
      await local.wipe();
      // Switch to the Firebase backend, keeping the migrated cache warm.
      stopRemote();
      session = { uid: user.uid, email: user.email };
      backend = remote;
      cache.timeScales = payload.timeScales;
      cache.tasks = normalizeTasks(payload.tasks, payload.timeScales);
      cache.statistics = payload.statistics;
      cache.theme = payload.theme;
      cache.timeScalesPersisted = true;
      cache.agendaDays = unnestTree(payload.agenda);
      cache.agendaLoaded = true;
      startRemote();
      notify({ source: "migrate" });
      return payload;
    });
  }

  function unnestTree(tree) {
    const days = {};
    for (const [y, months] of Object.entries(tree || {})) {
      for (const [mo, monthDays] of Object.entries(months || {})) {
        for (const [da, dayNode] of Object.entries(monthDays || {})) {
          days[`${y}/${mo}/${da}`] = dayNode;
        }
      }
    }
    return days;
  }

  return {
    getState,
    getTask,
    getSection,
    ensureSection,
    ensureAgendaDay,
    ensureAgendaRange,
    saveAll,
    saveTheme,
    saveTask,
    saveSubtask,
    saveAgendaDays,
    stageAgendaDays,
    saveTaskAndAgendaDays,
    watchAgendaDays,
    activate,
    onChange,
    migrateAndWipe,
    syncStatus,
    settle,
  };
}
