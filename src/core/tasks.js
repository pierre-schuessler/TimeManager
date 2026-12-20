// Pure task/subtask helpers (ported from the v1 monolith).

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

export function normalizeSubtasks(rawSubtasks) {
  if (!rawSubtasks) return {};
  const normalize = (subtask, id) => {
    if (!subtask || typeof subtask !== "object") return null;
    const normalized = { ...subtask, id: subtask.id || id };
    delete normalized.deleteAt;
    delete normalized.deleteTimeout;
    if (normalized.done) normalized.done = false;
    return normalized;
  };

  if (Array.isArray(rawSubtasks)) {
    const map = {};
    rawSubtasks.forEach((sub, idx) => {
      const normalized = normalize(sub, String(idx));
      if (normalized) map[normalized.id] = normalized;
    });
    return map;
  }
  if (typeof rawSubtasks === "object") {
    const map = {};
    Object.entries(rawSubtasks).forEach(([id, sub]) => {
      const normalized = normalize(sub, id);
      if (normalized) map[normalized.id] = normalized;
    });
    return map;
  }
  return {};
}

export function getHabitProgress(task, scaleId) {
  const time = task.times?.[scaleId] || {};
  const sessionDuration = Number(task.sessionDuration) || 0;
  const completedSessions = Number(time.sessions) || 0;
  const targetSessions = Number(time.targetSessions) || 0;
  const elapsed = Number(time.elapsed) || 0;
  const minimumElapsed = completedSessions * sessionDuration;
  const nextSessionLimit = Math.max(0, (completedSessions + 1) * sessionDuration - 1);
  const progressElapsed = Math.max(minimumElapsed, Math.min(elapsed, nextSessionLimit));
  const progressGoal = targetSessions * sessionDuration;

  return progressGoal > 0 ? Math.min(100, (progressElapsed / progressGoal) * 100) : 0;
}

export function getProgressGoal(task, scaleId) {
  const time = task.times?.[scaleId];
  return task.isHabit
    ? (Number(time?.targetSessions) || 0) * (Number(task.sessionDuration) || 0)
    : Number(time?.goal) || 0;
}

export function getProgressElapsed(task, scaleId) {
  const time = task.times?.[scaleId];
  const goal = getProgressGoal(task, scaleId);
  return Math.round(task.isHabit ? (getHabitProgress(task, scaleId) / 100) * goal : Number(time?.elapsed) || 0);
}

/** Normalize a task map to the current shape (fill defaults, subtask map, per-scale times). */
export function normalizeTasks(rawTasks, scales) {
  const tasks = {};
  for (const [id, raw] of Object.entries(rawTasks || {})) {
    const task = { ...(raw || {}) };
    task.id = task.id || id;
    task.isHabit = task.isHabit ?? false;
    task.sessionDuration = task.sessionDuration ?? 1800;
    task.times = task.times || {};
    task.running = !!task.running;
    task.subtasks = normalizeSubtasks(task.subtasks);
    for (const scale of Object.values(scales || {})) {
      if (!task.times[scale.id]) {
        task.times[scale.id] = { elapsed: 0, goal: task.isHabit ? (task.sessionDuration || 1800) : 3600, sessions: 0, targetSessions: 1 };
      }
      task.times[scale.id].sessions = task.times[scale.id].sessions ?? 0;
      task.times[scale.id].targetSessions = task.times[scale.id].targetSessions ?? 1;
    }
    tasks[task.id] = task;
  }
  return tasks;
}

/** Normalize a time-scale map so every entry carries its map key as its id. */
export function normalizeScales(raw) {
  const scales = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const [id, scale] of Object.entries(scales)) {
    if (!scale || typeof scale !== "object") continue;
    out[scale.id || id] = { ...scale, id: scale.id || id };
  }
  return out;
}

/**
 * True when a stored scale map is still in the legacy shape (entries missing
 * their own `id`, or stored under a different key than their `id`).
 */
export function scalesNeedNormalization(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  return Object.entries(raw).some(
    ([id, scale]) => !scale || typeof scale !== "object" || !scale.id || scale.id !== id,
  );
}

/**
 * True when a stored task map still uses the legacy shape: missing id or
 * default fields, array subtasks, transient subtask fields, or missing
 * per-scale time entries/fields.
 */
export function tasksNeedNormalization(rawTasks, scales) {
  if (!rawTasks || typeof rawTasks !== "object" || Array.isArray(rawTasks)) return false;
  for (const task of Object.values(rawTasks)) {
    if (!task || typeof task !== "object") return true;
    if (!task.id) return true;
    if (task.isHabit === undefined) return true;
    if (task.sessionDuration === undefined) return true;
    if (task.running === undefined) return true;
    if (!task.times || typeof task.times !== "object" || Array.isArray(task.times)) return true;
    if (Array.isArray(task.subtasks)) return true;
    if (task.subtasks !== undefined && (typeof task.subtasks !== "object" || task.subtasks === null)) return true;
    for (const sub of Object.values(task.subtasks || {})) {
      if (!sub || typeof sub !== "object") return true;
      if (!sub.id) return true;
      if ("deleteAt" in sub || "deleteTimeout" in sub) return true;
    }
    for (const scale of Object.values(scales || {})) {
      const time = task.times[scale.id];
      if (!time || typeof time !== "object") return true;
      if (time.sessions === undefined || time.targetSessions === undefined) return true;
    }
  }
  return false;
}

export function sortTasks(tasks) {
  return Object.values(tasks || {}).sort(
    (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0),
  );
}

export function defaultTimesForTask(task, scaleIds) {
  const times = {};
  for (const scaleId of scaleIds) {
    times[scaleId] = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 };
    if (task.isHabit) {
      times[scaleId].goal = times[scaleId].targetSessions * (Number(task.sessionDuration) || 1800);
    }
  }
  return times;
}
