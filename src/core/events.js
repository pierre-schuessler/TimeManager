// Agenda events (calendar entries) and multi-day day-column layout.
// An event is an absolute time range with an optional task/subtask link.
// Events are planning/visual overlays: busy slots and logged work still
// drive availability and progress calculations.

import {
  addCalendarDays,
  dayKeyForDate,
  getCalendarDayStart,
  getSafeIsoString,
} from "./dates.js";

function cleanId(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

export function normalizeEvent(raw, fallbackId = null) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const id = cleanId(raw.id) || cleanId(fallbackId);
  if (!id) return null;

  const start = new Date(raw.start);
  const end = new Date(raw.end);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return null;
  if (end.getTime() <= start.getTime()) return null;

  const title = typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : "Untitled event";
  const taskId = cleanId(raw.taskId);
  const subtaskId = taskId ? cleanId(raw.subtaskId) : null;
  const notes = typeof raw.notes === "string" ? raw.notes : "";

  const event = {
    id,
    title,
    start: getSafeIsoString(start),
    end: getSafeIsoString(end),
    taskId,
    subtaskId,
    notes,
  };
  if (raw.allDay === true) event.allDay = true;
  if (typeof raw.createdAt === "string" && raw.createdAt) event.createdAt = raw.createdAt;
  if (typeof raw.updatedAt === "string" && raw.updatedAt) event.updatedAt = raw.updatedAt;
  return event;
}

export function normalizeEvents(events) {
  const out = {};
  if (!events || typeof events !== "object" || Array.isArray(events)) return out;
  for (const [key, value] of Object.entries(events)) {
    const normalized = normalizeEvent(value, key);
    if (normalized) out[normalized.id] = normalized;
  }
  return out;
}

/**
 * Local calendar day keys (`YYYY/MM/DD`) overlapped by an event. The loop
 * advances by local day starts while they are strictly before the exclusive
 * end, so a timed event ends on the day it touches and an all-day event
 * stored as [midnight, next midnight) only occupies its start day.
 */
export function eventDayKeys(event) {
  const normalized = normalizeEvent(event);
  if (!normalized) return [];
  const endMs = new Date(normalized.end).getTime();
  const keys = [];
  let day = getCalendarDayStart(new Date(normalized.start));
  for (let guard = 0; guard < 100000 && day.getTime() < endMs; guard += 1) {
    keys.push(dayKeyForDate(day));
    day = addCalendarDays(day, 1);
  }
  return keys;
}

/**
 * Build the complete per-day event index tree for a map of events:
 * `{ YYYY: { MM: { DD: { eventId: true } } } }`.
 */
export function eventIndexTree(events) {
  const tree = {};
  const normalized = normalizeEvents(events);
  for (const event of Object.values(normalized)) {
    for (const key of eventDayKeys(event)) {
      const [y, mo, da] = key.split("/");
      tree[y] = tree[y] || {};
      tree[y][mo] = tree[y][mo] || {};
      tree[y][mo][da] = tree[y][mo][da] || {};
      tree[y][mo][da][event.id] = true;
    }
  }
  return tree;
}

export const SUBTASK_DUE_EVENT_PREFIX = "subtask-due:";

/**
 * Build virtual full-day calendar entries for every subtask that has a
 * deadline. Deadlines are stored as UTC midnight for the chosen local date,
 * so the date parts are read back in UTC and placed at local midnight. These
 * entries are derived at render time and never persisted as events.
 */
export function subtaskDueEvents(tasks) {
  const out = {};
  if (!tasks || typeof tasks !== "object") return out;
  for (const task of Object.values(tasks)) {
    if (!task || typeof task !== "object") continue;
    const taskId = cleanId(task.id);
    if (!taskId) continue;
    const subtasks = task.subtasks && typeof task.subtasks === "object" ? task.subtasks : {};
    for (const [key, subtask] of Object.entries(subtasks)) {
      if (!subtask || typeof subtask !== "object" || !subtask.deadline) continue;
      const subtaskId = cleanId(subtask.id) || cleanId(key);
      if (!subtaskId) continue;
      const due = new Date(subtask.deadline);
      if (!Number.isFinite(due.getTime())) continue;
      const start = new Date(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate(), 0, 0, 0, 0);
      const end = addCalendarDays(start, 1);
      const title = typeof subtask.name === "string" && subtask.name.trim()
        ? subtask.name.trim()
        : "Untitled subtask";
      const event = normalizeEvent({
        id: `${SUBTASK_DUE_EVENT_PREFIX}${taskId}:${subtaskId}`,
        title,
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: true,
        taskId,
        subtaskId,
      });
      if (event) out[event.id] = event;
    }
  }
  return out;
}

/** Overlap of one event with the local calendar day starting at `dayStartMs`. */
export function eventSegmentForDay(event, dayStartMs) {
  const normalized = normalizeEvent(event);
  if (!normalized) return null;
  const dayEndMs = addCalendarDays(new Date(dayStartMs), 1).getTime();
  const startMs = new Date(normalized.start).getTime();
  const endMs = new Date(normalized.end).getTime();
  const segStart = Math.max(startMs, dayStartMs);
  const segEnd = Math.min(endMs, dayEndMs);
  if (segEnd <= segStart) return null;
  return {
    event: normalized,
    startMs: segStart,
    endMs: segEnd,
    continuesBefore: startMs < dayStartMs,
    continuesAfter: endMs > dayEndMs,
  };
}

function assignEventLanes(segments) {
  segments.sort((a, b) =>
    a.startMs - b.startMs ||
    b.endMs - a.endMs ||
    a.event.title.localeCompare(b.event.title) ||
    a.event.id.localeCompare(b.event.id));

  const clusters = [];
  let current = null;
  for (const seg of segments) {
    if (!current || seg.startMs >= current.maxEnd) {
      current = { items: [], laneEnds: [], maxEnd: seg.endMs };
      clusters.push(current);
    }
    let lane = current.laneEnds.findIndex((end) => end <= seg.startMs);
    if (lane === -1) {
      lane = current.laneEnds.length;
      current.laneEnds.push(seg.endMs);
    } else {
      current.laneEnds[lane] = seg.endMs;
    }
    seg.lane = lane;
    current.items.push(seg);
    if (seg.endMs > current.maxEnd) current.maxEnd = seg.endMs;
  }

  for (const cluster of clusters) {
    const laneCount = Math.max(1, cluster.laneEnds.length);
    for (const seg of cluster.items) seg.laneCount = laneCount;
  }
}

/**
 * Split every event overlapping a local day into per-day segments and assign
 * non-overlapping lanes so concurrent events sit side by side. Segments in
 * the same overlap cluster share the cluster's lane count. Full-day entries
 * are laid out in their own group: they render as top-of-day bars stacked by
 * lane and must not shrink timed events into lanes.
 */
export function layoutDayEvents(events, dayStartMs) {
  const dayEndMs = addCalendarDays(new Date(dayStartMs), 1).getTime();
  const allDaySegments = [];
  const timedSegments = [];
  for (const event of Object.values(events || {})) {
    const normalized = normalizeEvent(event);
    if (!normalized) continue;
    const startMs = new Date(normalized.start).getTime();
    const endMs = new Date(normalized.end).getTime();
    const segStart = Math.max(startMs, dayStartMs);
    const segEnd = Math.min(endMs, dayEndMs);
    if (segEnd <= segStart) continue;
    const segment = {
      event: normalized,
      startMs: segStart,
      endMs: segEnd,
      continuesBefore: startMs < dayStartMs,
      continuesAfter: endMs > dayEndMs,
    };
    if (normalized.allDay === true) allDaySegments.push(segment);
    else timedSegments.push(segment);
  }

  assignEventLanes(allDaySegments);
  assignEventLanes(timedSegments);
  return [...allDaySegments, ...timedSegments];
}
