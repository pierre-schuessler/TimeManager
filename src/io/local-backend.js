// localStorage backend: sections under `time-manager:v2:<section>` keys.
// Legacy v1 bare keys (`timeScales`, `tasks`, `agenda`, `statistics`) are
// read transparently when no v2 key exists yet, and removed on wipe (or
// per-day when agenda days are saved under the v2 key).

import { dayKeyForDate, slotKeyForIso } from "../core/agenda.js";
import { normalizeScales, normalizeTasks } from "../core/tasks.js";
import { pruneLeadingZeroStats } from "../core/stats.js";
import { normalizeTheme } from "../core/theme.js";
import { normalizeEvent, normalizeEvents } from "../core/events.js";
import {
  THEME_STORAGE_KEY,
  LEGACY_THEME_STORAGE_KEY,
  decodeStoredTheme,
  saveTheme,
} from "./theme.js";

export const V2_PREFIX = "time-manager:v2:";
export const SECTIONS = ["timeScales", "tasks", "agenda", "events", "statistics", "theme", "objectives", "settings"];

const keyFor = (section) =>
  section === "theme" ? THEME_STORAGE_KEY : `${V2_PREFIX}${section}`;

function parseJson(text) {
  if (text === null || text === undefined) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Persisted-copy rules: strip transient subtask deleteTimeout handles. */
export function cleanTask(task) {
  const copy = JSON.parse(JSON.stringify(task ?? {}));
  const subtasks = {};
  for (const sub of Object.values(copy.subtasks || {})) {
    const pendingDelete = Boolean(sub.deleteTimeout);
    delete sub.deleteTimeout;
    sub.done = pendingDelete ? false : !!sub.done;
    subtasks[sub.id] = sub;
  }
  copy.subtasks = subtasks;
  copy.running = !!copy.running;
  return copy;
}

export function cleanTasks(tasks) {
  const out = {};
  for (const [id, task] of Object.entries(tasks || {})) {
    const cleaned = cleanTask(task);
    out[cleaned.id || id] = cleaned;
  }
  return out;
}

/** Drop slots with no busy flag and no recorded work. */
export function pruneDayNode(dayNode) {
  const out = {};
  for (const [slot, value] of Object.entries(dayNode || {})) {
    if (!value || typeof value !== "object") continue;
    const hasWork = value.tasksWorked && Object.keys(value.tasksWorked).length > 0;
    if (value.busy || hasWork) {
      const { iso, ...rest } = value;
      out[slot] = rest;
    }
  }
  return out;
}

/** Turn a legacy flat agenda ({iso: slot}) into a nested v2 tree. */
export function legacyFlatToTree(flat) {
  const tree = {};
  for (const [iso, value] of Object.entries(flat || {})) {
    if (!value || typeof value !== "object") continue;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) continue;
    const [y, mo, da] = dayKeyForDate(d).split("/");
    const slot = slotKeyForIso(iso);
    const { iso: _drop, ...rest } = value;
    tree[y] = tree[y] || {};
    tree[y][mo] = tree[y][mo] || {};
    tree[y][mo][da] = tree[y][mo][da] || {};
    tree[y][mo][da][slot] = rest;
  }
  return tree;
}

function mergeAgendaTrees(base, override) {
  const out = {};
  for (const source of [base, override]) {
    for (const [y, months] of Object.entries(source || {})) {
      if (!months || typeof months !== "object") continue;
      out[y] = out[y] || {};
      for (const [mo, days] of Object.entries(months)) {
        if (!days || typeof days !== "object") continue;
        out[y][mo] = out[y][mo] || {};
        for (const [da, dayNode] of Object.entries(days)) {
          if (!dayNode || typeof dayNode !== "object") continue;
          out[y][mo][da] = { ...(out[y][mo][da] || {}), ...dayNode };
        }
      }
    }
  }
  return out;
}

/** True for a legacy flat-agenda key (an ISO timestamp at the agenda root). */
export function isLegacyAgendaKey(key) {
  return typeof key === "string" && key.includes("T") && !Number.isNaN(new Date(key).getTime());
}

/**
 * Convert any legacy flat agenda entries (`{ iso: slot }`, possibly mixed with
 * new `{ YYYY: { MM: { DD: ... } } }` branches) into the day-partitioned tree.
 * New-format entries win if the same slot appears in both shapes.
 */
export function migrateAgendaValue(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { tree: {}, migrated: false };
  }
  const nested = {};
  const legacy = {};
  for (const [key, slot] of Object.entries(value)) {
    if (isLegacyAgendaKey(key)) legacy[key] = slot;
    else nested[key] = slot;
  }
  if (Object.keys(legacy).length === 0) return { tree: value, migrated: false };
  return { tree: mergeAgendaTrees(legacyFlatToTree(legacy), nested), migrated: true };
}

function treeDay(tree, dayKey) {
  const [y, mo, da] = String(dayKey).split("/");
  return tree?.[y]?.[mo]?.[da] || null;
}

export function createLocalBackend({ storage } = {}) {
  const store = storage || (typeof localStorage !== "undefined" ? localStorage : null);
  if (!store) throw new Error("createLocalBackend requires a storage object");

  const readV2 = (section) => parseJson(store.getItem(keyFor(section)));
  const readLegacy = (section) => parseJson(store.getItem(section));

  function writeSection(section, data) {
    store.setItem(keyFor(section), JSON.stringify(data));
  }

  function migrateLegacySection(section) {
    const legacy = readLegacy(section);
    if (legacy === null || legacy === undefined) return null;
    let migrated;
    if (section === "agenda") {
      migrated = migrateAgendaValue(legacy).tree;
    } else if (section === "tasks") {
      // Make sure scales are migrated first so tasks get times for every scale.
      const rawScales = readV2("timeScales") ?? migrateLegacySection("timeScales") ?? {};
      migrated = cleanTasks(normalizeTasks(legacy, normalizeScales(rawScales)));
    } else if (section === "timeScales") {
      migrated = normalizeScales(legacy);
    } else if (section === "statistics") {
      migrated = legacy && typeof legacy === "object" ? legacy : {};
      if (migrated && typeof migrated === "object") pruneLeadingZeroStats(migrated);
    } else {
      migrated = legacy ?? {};
    }
    writeSection(section, migrated);
    // Old-format key is only removed after the v2 write succeeds.
    store.removeItem(section);
    return migrated;
  }

  function readSectionRaw(section) {
    const v2 = readV2(section);
    if (v2 !== null && v2 !== undefined) return v2;
    return migrateLegacySection(section);
  }

  function agendaTree() {
    const v2 = readV2("agenda");
    if (v2 !== null && v2 !== undefined) {
      if (typeof v2 !== "object" || Array.isArray(v2)) return {};
      const { tree, migrated } = migrateAgendaValue(v2);
      if (migrated) writeSection("agenda", tree);
      return tree;
    }
    const legacy = readLegacy("agenda");
    if (legacy === null || legacy === undefined) return {};
    const migratedTree = migrateLegacySection("agenda");
    return migratedTree && typeof migratedTree === "object" ? migratedTree : {};
  }

  // Theme lives under `time-manager:settings:theme` rather than a v2 section
  // key. Older builds used `time-manager:theme`; valid values found there move
  // across on first load. Legacy formats are rewritten once; unknown or
  // invalid raw values are returned as {} and left untouched.
  function readThemeSection() {
    let currentRaw = null;
    let legacyRaw = null;
    try {
      currentRaw = store.getItem(THEME_STORAGE_KEY);
      if (currentRaw === null || currentRaw === undefined) {
        legacyRaw = store.getItem(LEGACY_THEME_STORAGE_KEY);
      }
    } catch {
      return {};
    }
    const fromLegacyKey = currentRaw === null || currentRaw === undefined;
    const decoded = decodeStoredTheme(fromLegacyKey ? legacyRaw : currentRaw);
    if (!decoded.valid) return {};
    if (decoded.legacy || fromLegacyKey) saveTheme(decoded.theme, store);
    return { ...decoded.theme };
  }

  async function loadSection(section) {
    if (section === "agenda") return agendaTree();
    if (section === "theme") return readThemeSection();
    if (section === "events") return normalizeEvents(readSectionRaw("events"));
    const data = readSectionRaw(section);
    if (section === "tasks" && data) return cleanTasksPreserveIds(data);
    return data ?? {};
  }

  // Reading tasks should not alter done/deleteTimeout semantics beyond what
  // the store normalizer does; just return the stored map as-is.
  function cleanTasksPreserveIds(data) {
    return data && typeof data === "object" ? data : {};
  }

  async function saveSection(section, data) {
    if (section === "agenda") {
      writeSection("agenda", data || {});
      return;
    }
    if (section === "tasks") {
      writeSection("tasks", cleanTasks(data || {}));
      return;
    }
    if (section === "events") {
      writeSection("events", normalizeEvents(data || {}));
      return;
    }
    if (section === "theme") {
      saveTheme(normalizeTheme(data), store);
      return;
    }
    writeSection(section, data ?? {});
  }

  async function saveAll(data = {}) {
    for (const section of SECTIONS) {
      if (section in data && data[section] !== undefined) {
        await saveSection(section, data[section]);
      }
    }
  }

  async function saveTask(task) {
    if (!task?.id) return;
    const tasks = (await loadSection("tasks")) || {};
    tasks[task.id] = cleanTask(task);
    writeSection("tasks", tasks);
  }

  async function saveSubtask(taskId, subtask) {
    if (!taskId || !subtask?.id) return;
    const tasks = (await loadSection("tasks")) || {};
    const task = tasks[taskId];
    if (!task) return;
    const clean = { ...subtask };
    const pendingDelete = Boolean(clean.deleteTimeout);
    delete clean.deleteTimeout;
    clean.done = pendingDelete ? false : !!clean.done;
    task.subtasks = task.subtasks || {};
    task.subtasks[subtask.id] = clean;
    tasks[taskId] = task;
    writeSection("tasks", tasks);
  }

  async function loadAgendaDay(dayKey) {
    const tree = agendaTree();
    return treeDay(tree, dayKey) || {};
  }

  function writeAgendaDays(dayMap) {
    const tree = agendaTree();
    for (const [dayKey, dayNode] of Object.entries(dayMap || {})) {
      const [y, mo, da] = String(dayKey).split("/");
      const pruned = pruneDayNode(dayNode);
      tree[y] = tree[y] || {};
      tree[y][mo] = tree[y][mo] || {};
      if (Object.keys(pruned).length) tree[y][mo][da] = pruned;
      else delete tree[y][mo][da];
    }
    writeSection("agenda", tree);
    // Write-then-delete: legacy flat slots for the saved days are removed
    // now that the v2 day nodes exist.
    const legacy = readLegacy("agenda");
    if (legacy && typeof legacy === "object") {
      const remaining = {};
      for (const [iso, value] of Object.entries(legacy)) {
        const day = dayKeyForDate(new Date(iso));
        if (!(day in (dayMap || {}))) remaining[iso] = value;
      }
      if (Object.keys(remaining).length) store.setItem("agenda", JSON.stringify(remaining));
      else store.removeItem("agenda");
    }
  }

  async function saveAgendaDays(dayMap) {
    writeAgendaDays(dayMap);
  }

  async function saveTaskAndAgendaDays(task, dayMap) {
    if (task?.id) {
      const tasks = (await loadSection("tasks")) || {};
      tasks[task.id] = cleanTask(task);
      writeSection("tasks", tasks);
    }
    if (dayMap && Object.keys(dayMap).length) writeAgendaDays(dayMap);
  }

  async function saveEvent(event) {
    const normalized = normalizeEvent(event);
    if (!normalized) return;
    const events = normalizeEvents(readSectionRaw("events"));
    events[normalized.id] = normalized;
    writeSection("events", events);
  }

  async function deleteEvent(id) {
    if (!id) return;
    const events = normalizeEvents(readSectionRaw("events"));
    if (!(id in events)) return;
    delete events[id];
    writeSection("events", events);
  }

  async function ensureEventIndex() {
    // Local storage keeps one events blob; there is no day index to migrate.
    return false;
  }

  function watchSection() {
    // Same-tab local writes flow through the store cache; nothing to watch.
    return () => {};
  }

  function watchEventDay() {
    // Same-tab local writes flow through the store cache; nothing to watch.
    return () => {};
  }

  function watchEvent() {
    // Same-tab local writes flow through the store cache; nothing to watch.
    return () => {};
  }

  function watchAgendaDay() {
    // Same-tab local writes flow through the store cache; nothing to watch.
    return () => {};
  }

  async function snapshot() {
    return {
      timeScales: (await loadSection("timeScales")) || {},
      tasks: (await loadSection("tasks")) || {},
      statistics: (await loadSection("statistics")) || {},
      agenda: agendaTree(),
      events: normalizeEvents(readSectionRaw("events")),
      theme: readThemeSection(),
      objectives: (await loadSection("objectives")) || {},
      settings: (await loadSection("settings")) || {},
    };
  }

  async function wipe() {
    for (const section of SECTIONS) {
      store.removeItem(keyFor(section));
      store.removeItem(section); // legacy bare keys go too
    }
    store.removeItem(LEGACY_THEME_STORAGE_KEY);
    store.removeItem("time-manager:objectives"); // pre-section objectives key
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
