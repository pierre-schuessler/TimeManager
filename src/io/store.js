// State hub (ARCHITECTURE.md): owns the in-memory cache, picks the backend
// from the session (signed-in -> Firebase `users/{uid}`, signed-out ->
// localStorage), loads sections/agenda days lazily on cache miss, and
// notifies subscribers on local writes and remote snapshots.
//
// State shape: { tasks, timeScales, statistics, theme, objectives, settings, agendaDays }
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
import { normalizeEvent, normalizeEvents } from "../core/events.js";
import { decodeTheme } from "./theme.js";
import { createLocalBackend, cleanTask, cleanTasks, migrateAgendaValue } from "./local-backend.js";
import { createFirebaseBackend, normalizeSdk } from "./firebase-backend.js";
import { normalizeObjectives } from "../core/objectives.js";
import { normalizeSettings } from "../core/settings.js";
import { readLegacyObjectives, clearLegacyObjectives } from "./objectives.js";

const SECTIONS = ["timeScales", "tasks", "statistics", "theme", "events", "objectives", "settings"];
// Events are loaded through the visible-day index rather than a whole-section
// listener, so the eager boot listeners cover only the remaining sections.
const REMOTE_SECTIONS = ["timeScales", "tasks", "statistics", "theme", "objectives", "settings"];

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
  // Visible-window event scoping: day-index listeners feed a union of event
  // ids, and detail listeners exist only for those visible ids.
  const eventDayUnsubs = new Map();
  const eventDetailUnsubs = new Map();
  const watchedEventDays = new Set();
  const eventDayIndexIds = new Map();
  // Remote listener callbacks are coalesced into one microtask flush so a
  // multi-path write (or several listeners firing together) triggers a single
  // cache update and one subscriber notification.
  let pendingRemoteSections = new Map();
  let pendingAgendaDayUpdates = new Map();
  let pendingEventDayUpdates = new Map();
  let pendingEventDetailUpdates = new Map();
  let remoteFlushScheduled = false;
  // Watched agenda days / event day indexes / visible event details awaiting
  // their first listener snapshot: key -> { promise, resolve }.
  const agendaDayPending = new Map();
  const eventDayPending = new Map();
  const eventDetailPending = new Map();
  // Serializes visible-window event watcher changes so overlapping renders
  // cannot race subscription setup and teardown.
  let eventWatchChain = Promise.resolve();

  const cache = {
    tasks: null,
    timeScales: null,
    statistics: null,
    theme: null,
    events: null,
    objectives: null,
    settings: null,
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
    } else if (section === "events") {
      cache.events = normalizeEvents(value);
    } else if (section === "objectives") {
      // Merge under anything already cached (a mutation may have seeded the
      // cache while this load was in flight) instead of replacing it.
      const pendingLocal = cache.objectives && Object.keys(cache.objectives).length
        ? cache.objectives
        : null;
      cache.objectives = normalizeObjectives({ ...normalizeObjectives(value), ...(pendingLocal || {}) });
      // One-time adoption: objectives saved before they were a synced section
      // live under the legacy localStorage key; move them into the section
      // (and drop the legacy key) so nothing is lost on upgrade.
      if (Object.keys(cache.objectives).length === 0) {
        const legacy = readLegacyObjectives();
        if (Object.keys(legacy).length) {
          cache.objectives = legacy;
          queueMicrotask(() => {
            enqueue(async () => {
              await backend.saveSection("objectives", cache.objectives || {});
              clearLegacyObjectives();
            }).catch((error) => console.error("objectives legacy adoption failed:", error));
          });
        }
      }
    } else if (section === "settings") {
      // Merge under anything already cached (a save racing this load must
      // win): loaded flags first, session-seeded flags on top.
      const loadedSettings = normalizeSettings(value);
      const pendingLocal = cache.settings ? normalizeSettings(cache.settings) : null;
      cache.settings = pendingLocal
        ? { seenPromos: { ...loadedSettings.seenPromos, ...pendingLocal.seenPromos } }
        : loadedSettings;
    }
    return cache[section];
  }

  function getState() {
    return {
      tasks: cache.tasks,
      timeScales: cache.timeScales,
      statistics: cache.statistics,
      theme: cache.theme,
      events: cache.events,
      objectives: cache.objectives,
      settings: cache.settings,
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
    // A watched day resolves from its listener's first snapshot; wait for it
    // instead of issuing a duplicate one-shot read.
    const pendingSnapshot = agendaDayPending.get(key);
    if (pendingSnapshot) {
      try { await pendingSnapshot.promise; } catch {}
      if (cache.agendaDays && key in cache.agendaDays) return cache.agendaDays[key];
    }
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
      const pendingSnapshots = [];
      for (const key of missing) {
        const entry = agendaDayPending.get(key);
        if (entry) pendingSnapshots.push(entry.promise.catch(() => {}));
      }
      if (pendingSnapshots.length) await Promise.all(pendingSnapshots);
      const stillMissing = missing.filter((key) => !(cache.agendaDays && key in cache.agendaDays));
      if (stillMissing.length) {
        await enqueue(async () => {
          if (!cache.agendaDays) cache.agendaDays = {};
          for (const key of stillMissing) {
            if (key in cache.agendaDays) continue;
            cache.agendaDays[key] = (await backend.loadAgendaDay(key)) || {};
          }
        });
      }
      for (const key of missing) result[key] = cache.agendaDays[key];
    }
    return result;
  }

  function resolveAgendaDayPending(key) {
    const entry = agendaDayPending.get(key);
    if (!entry) return;
    agendaDayPending.delete(key);
    entry.resolve();
  }

  function resolveAllAgendaPending() {
    for (const entry of agendaDayPending.values()) entry.resolve();
    agendaDayPending.clear();
  }

  function resolveEventDayPending(key) {
    const entry = eventDayPending.get(key);
    if (!entry) return;
    eventDayPending.delete(key);
    entry.resolve();
  }

  function resolveEventDetailPending(id) {
    const entry = eventDetailPending.get(id);
    if (!entry) return;
    eventDetailPending.delete(id);
    entry.resolve();
  }

  function resolveAllEventPending() {
    for (const entry of eventDayPending.values()) entry.resolve();
    eventDayPending.clear();
    for (const entry of eventDetailPending.values()) entry.resolve();
    eventDetailPending.clear();
  }

  function stopRemote() {
    remoteGeneration += 1;
    for (const subscriptions of [sectionUnsubs, agendaDayUnsubs, eventDayUnsubs, eventDetailUnsubs]) {
      for (const unsubscribe of subscriptions.values()) {
        try {
          if (typeof unsubscribe === "function") unsubscribe();
        } catch {}
      }
      subscriptions.clear();
    }
    watchedEventDays.clear();
    eventDayIndexIds.clear();
    pendingRemoteSections = new Map();
    pendingAgendaDayUpdates = new Map();
    pendingEventDayUpdates = new Map();
    pendingEventDetailUpdates = new Map();
    remoteFlushScheduled = false;
    resolveAllAgendaPending();
    resolveAllEventPending();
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

  function eventsEqual(prevEvents, nextEvents) {
    const prevIds = Object.keys(prevEvents || {}).sort();
    const nextIds = Object.keys(nextEvents || {}).sort();
    if (prevIds.length !== nextIds.length || prevIds.some((id, i) => id !== nextIds[i])) return false;
    for (const id of prevIds) {
      const a = prevEvents[id] || {};
      const b = nextEvents[id] || {};
      for (const key of ["title", "start", "end", "taskId", "subtaskId", "notes", "createdAt", "updatedAt", "allDay"]) {
        if (String(a[key] ?? "") !== String(b[key] ?? "")) return false;
      }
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
      if (migratedSections.objectives !== undefined) clearLegacyObjectives();
    } catch (error) {
      console.error("store legacy remote migration failed:", error);
    }
  }

  function applySectionValue(section, value, migratedSections, options = {}) {
    const initial = Boolean(options.initial);
    if (section === "timeScales") {
      const raw = value && typeof value === "object" && !Array.isArray(value) ? value : null;
      if (raw) {
        const incomingScales = normalizeScales(raw);
        if (Object.keys(incomingScales).length) {
          cache.timeScales = incomingScales;
          if (initial) cache.timeScalesPersisted = true;
          if (scalesNeedNormalization(raw)) migratedSections.timeScales = cache.timeScales;
        }
      }
      if (!cache.timeScales || Object.keys(cache.timeScales).length === 0) {
        cache.timeScales = defaultTimeScales();
        if (initial) cache.timeScalesPersisted = false;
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
      } else if (initial || cache.statistics !== null) {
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
    } else if (section === "events") {
      cache.events = normalizeEvents(value);
    } else if (section === "objectives") {
      // Merge under anything already cached (a mutation may have seeded the
      // cache this session) instead of replacing it — same guard as the
      // lazy load path.
      const pendingLocal = cache.objectives && Object.keys(cache.objectives).length
        ? cache.objectives
        : null;
      cache.objectives = normalizeObjectives({ ...normalizeObjectives(value), ...(pendingLocal || {}) });
      // Same one-time legacy adoption as the lazy load path. Only fires when
      // the section is genuinely empty everywhere (not mid-session), and the
      // legacy key is cleared once the migrated write lands.
      if (!pendingLocal && Object.keys(cache.objectives).length === 0) {
        const legacy = readLegacyObjectives();
        if (Object.keys(legacy).length) {
          cache.objectives = legacy;
          migratedSections.objectives = cache.objectives;
        }
      }
    } else if (section === "settings") {
      // Same merge guard as the lazy load: remote flags first, anything a
      // session save already seeded on top (a seen promo must never un-see).
      const incoming = normalizeSettings(value);
      const pendingLocal = cache.settings ? normalizeSettings(cache.settings) : null;
      cache.settings = pendingLocal
        ? { seenPromos: { ...incoming.seenPromos, ...pendingLocal.seenPromos } }
        : incoming;
    }
  }

  function eventIdSetFromIndex(value) {
    const ids = new Set();
    if (!value || typeof value !== "object" || Array.isArray(value)) return ids;
    for (const [id, flag] of Object.entries(value)) {
      if (id && flag) ids.add(id);
    }
    return ids;
  }

  function watchedEventIds() {
    const ids = new Set();
    for (const key of watchedEventDays) {
      const dayIds = eventDayIndexIds.get(key);
      if (!dayIds) continue;
      for (const id of dayIds) ids.add(id);
    }
    return ids;
  }

  /**
   * Add detail listeners for ids that entered the visible window and tear
   * down listeners/cache entries for ids that left it. With `awaitInitial`,
   * new detail listeners get a pending entry whose promise resolves after the
   * first snapshot so callers can render loaded events without waiting on a
   * separate flush.
   */
  function reconcileEventDetails(generation, { awaitInitial = false } = {}) {
    const promises = [];
    if (generation !== remoteGeneration || !session) return promises;
    if (!cache.events) cache.events = {};
    const visibleIds = watchedEventIds();
    for (const [id, unsubscribe] of [...eventDetailUnsubs.entries()]) {
      if (visibleIds.has(id)) continue;
      try {
        if (typeof unsubscribe === "function") unsubscribe();
      } catch {}
      eventDetailUnsubs.delete(id);
      resolveEventDetailPending(id);
      if (cache.events && id in cache.events) delete cache.events[id];
    }
    for (const id of visibleIds) {
      if (eventDetailUnsubs.has(id)) continue;
      let entry = null;
      if (awaitInitial) {
        entry = { promise: null, resolve: null };
        entry.promise = new Promise((resolve) => {
          entry.resolve = resolve;
        });
        eventDetailPending.set(id, entry);
        promises.push(entry.promise);
      }
      let initial = true;
      const unsubscribe = backend.watchEvent(
        id,
        (value) => {
          if (generation !== remoteGeneration || !session) return;
          const normalized = normalizeEvent(value, id);
          if (initial) {
            initial = false;
            if (!watchedEventIds().has(id)) {
              resolveEventDetailPending(id);
              return;
            }
            // Every detail snapshot, including the first, goes through the
            // remote flush so cache mutation, structural diffing, and pending
            // resolution happen together.
          }
          pendingEventDetailUpdates.set(id, normalized || null);
          scheduleRemoteFlush();
        },
        {
          onError: () => {
            resolveEventDetailPending(id);
          },
        },
      );
      if (typeof unsubscribe === "function") eventDetailUnsubs.set(id, unsubscribe);
    }
    return promises;
  }

  async function applyRemoteChanges(sections, days, eventDays = new Map(), eventDetails = new Map()) {
    if (!session) return;
    const prevTasks = cache.tasks || {};
    const prevScales = cache.timeScales || {};
    // Event visibility changes mutate the cache map in place, so snapshot it
    // before removals/additions or structural comparison sees the new state.
    const prevEvents = { ...(cache.events || {}) };
    const migratedSections = {};
    // Apply in dependency order: tasks normalization needs the scales.
    if (sections.size) {
      for (const section of ["timeScales", "tasks", "statistics", "theme", "events", "objectives", "settings"]) {
        if (!sections.has(section)) continue;
        applySectionValue(section, sections.get(section), migratedSections);
      }
    }
    if (days.size) {
      if (!cache.agendaDays) cache.agendaDays = {};
      for (const [key, value] of days) {
        cache.agendaDays[key] = value && typeof value === "object" && !Array.isArray(value) ? value : {};
      }
    }
    if (eventDays.size) {
      for (const [key, ids] of eventDays) {
        if (watchedEventDays.has(key)) eventDayIndexIds.set(key, ids);
      }
      // New/removed ids update detail listeners; newly added listeners fetch
      // their first snapshot through the normal remote flush path.
      reconcileEventDetails(remoteGeneration);
    }
    if (eventDetails.size) {
      if (!cache.events) cache.events = {};
      const visibleIds = watchedEventIds();
      for (const [id, value] of eventDetails) {
        if (visibleIds.has(id)) {
          if (value) cache.events[id] = value;
          else delete cache.events[id];
        }
        resolveEventDetailPending(id);
      }
    }
    if (Object.keys(migratedSections).length) await persistMigratedSections(migratedSections);
    if (!session) return;
    const eventsTouched = sections.has("events") || eventDays.size > 0 || eventDetails.size > 0;
    notify({
      source: "remote",
      structural: {
        tasks: sections.has("tasks") ? !tasksStructureEqual(prevTasks, cache.tasks) : false,
        timeScales: sections.has("timeScales") ? !scalesStructureEqual(prevScales, cache.timeScales) : false,
        events: eventsTouched ? !eventsEqual(prevEvents, cache.events) : false,
      },
    });
  }

  function scheduleRemoteFlush() {
    if (remoteFlushScheduled) return;
    remoteFlushScheduled = true;
    Promise.resolve().then(() => {
      remoteFlushScheduled = false;
      if (
        pendingRemoteSections.size === 0 &&
        pendingAgendaDayUpdates.size === 0 &&
        pendingEventDayUpdates.size === 0 &&
        pendingEventDetailUpdates.size === 0
      ) return;
      const generation = remoteGeneration;
      enqueue(async () => {
        if (generation !== remoteGeneration || !session) return;
        const sections = pendingRemoteSections;
        const days = pendingAgendaDayUpdates;
        const eventDays = pendingEventDayUpdates;
        const eventDetails = pendingEventDetailUpdates;
        pendingRemoteSections = new Map();
        pendingAgendaDayUpdates = new Map();
        pendingEventDayUpdates = new Map();
        pendingEventDetailUpdates = new Map();
        if (sections.size === 0 && days.size === 0 && eventDays.size === 0 && eventDetails.size === 0) return;
        await applyRemoteChanges(sections, days, eventDays, eventDetails);
      }).catch((error) => console.error("store remote apply failed:", error));
    });
  }

  /**
   * Register live section listeners. With `captureInitial`, the first payload
   * per section resolves that section's `captures[section].promise` instead of
   * being queued as a remote update (used by signed-in activation).
   */
  function startRemote(options = {}) {
    stopRemote();
    if (!session || !firebaseSdk || typeof backend.watchSection !== "function") return { captures: null };
    const generation = remoteGeneration;
    const captureInitial = Boolean(options.captureInitial);
    let captures = null;
    if (captureInitial) {
      captures = {};
      for (const section of REMOTE_SECTIONS) {
        const cap = { done: false, value: undefined };
        cap.promise = new Promise((resolve) => {
          cap.resolve = () => resolve(cap.value);
        });
        captures[section] = cap;
      }
    }
    for (const section of REMOTE_SECTIONS) {
      let initial = captureInitial;
      const unsubscribe = backend.watchSection(
        section,
        (value) => {
          if (generation !== remoteGeneration || !session) return;
          if (initial) {
            initial = false;
            const cap = captures[section];
            cap.value = value;
            cap.done = true;
            cap.resolve();
            return;
          }
          pendingRemoteSections.set(section, value);
          scheduleRemoteFlush();
        },
        {
          onError: () => {
            const cap = captures?.[section];
            if (cap && !cap.done) {
              cap.done = true;
              cap.value = undefined;
              cap.resolve();
            }
          },
        },
      );
      if (typeof unsubscribe === "function") sectionUnsubs.set(section, unsubscribe);
    }
    return { captures };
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
      resolveAgendaDayPending(key);
    }
    if (!session || !firebaseSdk || typeof backend.watchAgendaDay !== "function") return;
    const generation = remoteGeneration;
    for (const key of keys) {
      if (agendaDayUnsubs.has(key)) continue;
      const entry = { promise: null, resolve: null };
      entry.promise = new Promise((resolve) => {
        entry.resolve = resolve;
      });
      agendaDayPending.set(key, entry);
      let initial = true;
      const unsubscribe = backend.watchAgendaDay(
        key,
        (value) => {
          if (generation !== remoteGeneration || !session) return;
          const dayValue = value && typeof value === "object" && !Array.isArray(value) ? value : {};
          if (initial) {
            initial = false;
            if (!cache.agendaDays) cache.agendaDays = {};
            cache.agendaDays[key] = dayValue;
            const pendingEntry = agendaDayPending.get(key);
            if (pendingEntry) {
              agendaDayPending.delete(key);
              pendingEntry.resolve();
            } else {
              // The wait was already released (e.g. listener error or an
              // unsubscribe/re-watch): apply as a normal remote day update.
              pendingAgendaDayUpdates.set(key, dayValue);
              scheduleRemoteFlush();
            }
            return;
          }
          pendingAgendaDayUpdates.set(key, dayValue);
          scheduleRemoteFlush();
        },
        {
          onError: () => {
            resolveAgendaDayPending(key);
          },
        },
      );
      if (typeof unsubscribe === "function") agendaDayUnsubs.set(key, unsubscribe);
    }
  }

  async function watchEventDaysNow(keys) {
    const canWatchEvents = Boolean(
      session && firebaseSdk &&
      typeof firebaseSdk.onValue === "function" &&
      typeof backend.watchEventDay === "function" &&
      typeof backend.watchEvent === "function",
    );
    if (!canWatchEvents) {
      // Signed out (or a backend without live listeners): keep the lazy
      // whole-map load path.
      return ensureSection("events");
    }
    const generation = remoteGeneration;
    const keySet = new Set(keys);
    // Detach day listeners whose day left the visible window.
    for (const key of [...watchedEventDays]) {
      if (keySet.has(key)) continue;
      const unsubscribe = eventDayUnsubs.get(key);
      try {
        if (typeof unsubscribe === "function") unsubscribe();
      } catch {}
      eventDayUnsubs.delete(key);
      watchedEventDays.delete(key);
      eventDayIndexIds.delete(key);
      resolveEventDayPending(key);
    }
    const waitPromises = [];
    for (const key of keys) {
      if (watchedEventDays.has(key)) continue;
      watchedEventDays.add(key);
      eventDayIndexIds.set(key, new Set());
      const entry = { promise: null, resolve: null };
      entry.promise = new Promise((resolve) => {
        entry.resolve = resolve;
      });
      eventDayPending.set(key, entry);
      waitPromises.push(entry.promise);
      let initial = true;
      const unsubscribe = backend.watchEventDay(
        key,
        (value) => {
          if (generation !== remoteGeneration || !session) return;
          const ids = eventIdSetFromIndex(value);
          if (initial) {
            initial = false;
            if (watchedEventDays.has(key)) eventDayIndexIds.set(key, ids);
            if (eventDayPending.has(key)) {
              resolveEventDayPending(key);
              return;
            }
            pendingEventDayUpdates.set(key, ids);
            scheduleRemoteFlush();
            return;
          }
          pendingEventDayUpdates.set(key, ids);
          scheduleRemoteFlush();
        },
        {
          onError: () => {
            resolveEventDayPending(key);
          },
        },
      );
      if (typeof unsubscribe === "function") eventDayUnsubs.set(key, unsubscribe);
    }
    if (waitPromises.length) await Promise.all(waitPromises);
    if (generation !== remoteGeneration || !session) return;
    // Subscribe to details only for ids in the visible day indexes and wait
    // for their first snapshots so the caller can render loaded events.
    const detailPromises = reconcileEventDetails(generation, { awaitInitial: true });
    if (detailPromises.length) await Promise.all(detailPromises);
  }

  /**
   * Keep live event listeners scoped to the visible agenda window: one small
   * day-index listener per visible day plus detail listeners for the union of
   * visible event ids. Days and events outside the window are unwatched and
   * evicted from the cache.
   */
  function watchEventDays(dayKeys) {
    const keys = [...new Set((dayKeys || []).map((key) => slashKey(key)))];
    const run = () => watchEventDaysNow(keys);
    const result = eventWatchChain.then(run, run);
    eventWatchChain = result.then(() => {}, () => {});
    return result;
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
      cache.events = null;
      cache.objectives = null;
      cache.settings = null;
      cache.timeScalesPersisted = false;
      cache.agendaDays = null;
      cache.agendaLoaded = false;
      const canWatch = Boolean(
        session && firebaseSdk &&
        typeof firebaseSdk.onValue === "function" &&
        typeof backend.watchSection === "function",
      );
      if (canWatch) {
        // Use the listeners' first snapshots as the initial load: no
        // duplicate `get` reads for the same sections.
        const { captures } = startRemote({ captureInitial: true });
        const values = await Promise.all(REMOTE_SECTIONS.map((section) => captures[section].promise));
        const migratedSections = {};
        REMOTE_SECTIONS.forEach((section, index) => {
          applySectionValue(section, values[index], migratedSections, { initial: true });
        });
        await persistMigratedSections(migratedSections);
        if (!session) return;
        // One-time idempotent migration builds the day index from legacy
        // events before visible-day listeners replace the whole-events watch.
        try {
          if (typeof backend.ensureEventIndex === "function") await backend.ensureEventIndex();
        } catch (error) {
          console.error("store event index migration failed:", error);
        }
        if (!session) return;
        cache.events = {};
        notify({ source: "session" });
        return;
      }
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
    if (data.events !== undefined) cache.events = normalizeEvents(data.events);
    if (data.objectives !== undefined) cache.objectives = normalizeObjectives(data.objectives);
    if (data.settings !== undefined) cache.settings = normalizeSettings(data.settings);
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
      if (data.events !== undefined) payload.events = cache.events;
      if (data.objectives !== undefined) payload.objectives = cache.objectives;
      if (data.settings !== undefined) payload.settings = cache.settings;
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

  /**
   * Persist the synced settings section (app-level flags such as seen
   * promos). Cache updates synchronously so callers can read the merged
   * values back immediately; if the section had not loaded yet, the queued
   * write first loads it and merges the save onto the loaded flags, so a
   * save racing the lazy load can never drop stored flags.
   */
  async function saveSettings(value) {
    const wasUnloaded = cache.settings === null || cache.settings === undefined;
    const base = wasUnloaded ? normalizeSettings({}) : normalizeSettings(cache.settings);
    const next = normalizeSettings({ seenPromos: { ...base.seenPromos, ...normalizeSettings(value).seenPromos } });
    cache.settings = next;
    await enqueue(async () => {
      if (wasUnloaded) {
        const loaded = normalizeSettings((await backend.loadSection("settings")) || {});
        cache.settings = normalizeSettings({
          seenPromos: { ...loaded.seenPromos, ...cache.settings.seenPromos },
        });
      }
      await backend.saveSection("settings", cache.settings);
    });
    notify();
    return cache.settings;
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

  async function saveEvent(event) {
    const normalized = normalizeEvent(event);
    if (!normalized) return;
    const scopedSignedIn = Boolean(session && firebaseSdk);
    if (cache.events === null || cache.events === undefined) {
      if (scopedSignedIn) cache.events = {};
      else await ensureSection("events");
    }
    if (!cache.events) cache.events = {};
    // Pass the cached previous event so Firebase can atomically remove old
    // day-index entries when the event moves (or was never visible before).
    const previous = cache.events[normalized.id] || null;
    cache.events[normalized.id] = normalized;
    await enqueue(() => backend.saveEvent(normalized, previous || undefined));
    notify();
  }

  async function deleteEvent(id) {
    if (!id) return;
    const scopedSignedIn = Boolean(session && firebaseSdk);
    if (cache.events === null || cache.events === undefined) {
      if (scopedSignedIn) cache.events = {};
      else await ensureSection("events");
    }
    const previous = cache.events?.[id] || null;
    if (cache.events) delete cache.events[id];
    await enqueue(() => backend.deleteEvent(id, previous || undefined));
    notify();
  }

  /**
   * Persist one objective. The whole section is normalized as a set (dangling
   * nested edges dropped, cycles broken) before writing, exactly like the
   * old local-only store did. Works identically offline (local backend) and
   * signed-in (Firebase `users/{uid}/objectives`).
   *
   * The cache is updated synchronously so callers can read the normalized
   * copy back immediately; if the section had not loaded yet, the queued
   * write first loads it and merges this mutation onto the loaded map, so a
   * save racing the lazy load can never clobber stored objectives.
   */
  async function saveObjective(objective) {
    if (!objective?.id) return null;
    const wasUnloaded = cache.objectives === null || cache.objectives === undefined;
    const candidate = normalizeObjectives({ ...(cache.objectives || {}), [objective.id]: objective });
    const normalized = candidate[objective.id];
    if (!normalized) return null;
    cache.objectives = candidate;
    await enqueue(async () => {
      if (wasUnloaded) {
        const loaded = normalizeObjectives((await backend.loadSection("objectives")) || {});
        let base = loaded;
        if (Object.keys(base).length === 0) {
          const legacy = readLegacyObjectives();
          if (Object.keys(legacy).length) base = legacy;
        }
        cache.objectives = normalizeObjectives({ ...base, ...cache.objectives });
      }
      await backend.saveSection("objectives", cache.objectives);
    });
    notify();
    return normalized;
  }

  /** Persist a whole objectives map (used by load-time pruning). */
  async function saveObjectives(objectives) {
    const wasUnloaded = cache.objectives === null || cache.objectives === undefined;
    const normalized = normalizeObjectives(objectives || {});
    cache.objectives = normalized;
    await enqueue(async () => {
      if (wasUnloaded) {
        // Same load-merge guard as saveObjective: never let a whole-map
        // write derived from an empty cache clobber stored objectives.
        const loaded = normalizeObjectives((await backend.loadSection("objectives")) || {});
        let base = loaded;
        if (Object.keys(base).length === 0) {
          const legacy = readLegacyObjectives();
          if (Object.keys(legacy).length) base = legacy;
        }
        cache.objectives = normalizeObjectives({ ...base, ...cache.objectives });
      }
      await backend.saveSection("objectives", cache.objectives);
    });
    notify();
    return normalized;
  }

  async function deleteObjective(id) {
    if (!id) return;
    const wasUnloaded = cache.objectives === null || cache.objectives === undefined;
    const next = { ...(cache.objectives || {}) };
    delete next[id];
    for (const objective of Object.values(next)) {
      objective.subObjectives = (objective.subObjectives || []).filter((subId) => subId !== id);
    }
    cache.objectives = normalizeObjectives(next);
    await enqueue(async () => {
      if (wasUnloaded) {
        const loaded = normalizeObjectives((await backend.loadSection("objectives")) || {});
        delete loaded[id];
        for (const objective of Object.values(loaded)) {
          objective.subObjectives = (objective.subObjectives || []).filter((subId) => subId !== id);
        }
        cache.objectives = normalizeObjectives({ ...loaded, ...cache.objectives });
      }
      await backend.saveSection("objectives", cache.objectives);
    });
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
      const legacyObjectives = readLegacyObjectives();
      const payload = {
        timeScales: normalizeScales(snapshot.timeScales),
        tasks: cleanTasks(snapshot.tasks || {}),
        statistics: snapshot.statistics || {},
        agenda: treeForDays(snapshot.agendaDays || unnestTree(snapshot.agenda)),
        events: normalizeEvents(snapshot.events),
        theme: normalizeTheme(snapshot.theme),
        objectives: normalizeObjectives(
          Object.keys(snapshot.objectives || {}).length ? snapshot.objectives : legacyObjectives,
        ),
        settings: normalizeSettings(snapshot.settings),
      };
      if (Object.keys(payload.timeScales).length === 0) payload.timeScales = defaultTimeScales();
      // Normalize tasks against the migrated scales before writing.
      payload.tasks = normalizeTasks(payload.tasks, payload.timeScales);
      payload.tasks = cleanTasks(payload.tasks);
      await remote.saveAll(payload); // throws before wipe on failure
      await local.wipe();
      clearLegacyObjectives();
      // Switch to the Firebase backend, keeping the migrated cache warm.
      stopRemote();
      session = { uid: user.uid, email: user.email };
      backend = remote;
      cache.timeScales = payload.timeScales;
      cache.tasks = normalizeTasks(payload.tasks, payload.timeScales);
      cache.statistics = payload.statistics;
      cache.theme = payload.theme;
      cache.events = normalizeEvents(payload.events);
      cache.objectives = payload.objectives;
      cache.settings = payload.settings;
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
    saveSettings,
    saveTask,
    saveSubtask,
    saveAgendaDays,
    saveEvent,
    deleteEvent,
    saveObjective,
    saveObjectives,
    deleteObjective,
    stageAgendaDays,
    saveTaskAndAgendaDays,
    watchAgendaDays,
    watchEventDays,
    activate,
    onChange,
    migrateAndWipe,
    syncStatus,
    settle,
  };
}
