// Timer engine: owns the worker, tick handling, session start/stop,
// catch-up agenda crediting, and the scale-done (cycle rollover) check.
// All persistence goes through the store hub; all rendering through app.render.

import { app, tasksMap, scalesMap, statisticsMap } from "./ui/context.js";
import { getTimerBaseline, getAgendaRecordedAt } from "./core/timer-math.js";
import { getSafeIsoString } from "./core/dates.js";
import {
  getProgressElapsed,
  getProgressGoal,
} from "./core/tasks.js";
import {
  getTimeScaleStreak,
  hasRecordedScaleWork,
  isRealProgressStat,
} from "./core/stats.js";
import { getCalendarDurationEnd } from "./core/dates.js";
import { flattenAgendaDay, isoForSlot, slotKeyForIso, dayKeyForDate } from "./core/agenda.js";
import { ding } from "./audio.js";

let worker = null;

// Running-session bookkeeping. Work is only persisted when a task starts and
// when it stops; ticks and resume update these in-memory values and the agenda
// cache so the UI stays live without any backend writes.
let sessionTaskId = null;
let sessionAnchor = null;
let sessionStaged = {};
let sessionDirtyDays = new Set();
let sessionGeneration = 0;

const DEFAULT_TIME = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 };

function clearSessionState() {
  sessionGeneration += 1;
  sessionTaskId = null;
  sessionAnchor = null;
  sessionStaged = {};
  sessionDirtyDays = new Set();
}

function renderTimerViews() {
  app.render.updateTasks?.();
  app.render.updateTimeScales?.();
  app.render.tasks?.();
  app.render.focused?.();
}

export function initTimer() {
  worker = new window.Worker(new URL("../timerWorker.js", import.meta.url));
  worker.onmessage = (e) => {
    if (e.data === "tick") handleTick();
  };
  return worker;
}

export function getTimerWorker() {
  return worker;
}

function runningTask() {
  return Object.values(tasksMap()).find((t) => t.running === true) || null;
}

/** True when a local timer session is active (optionally for a specific task). */
export function isTimerSessionActive(task = null) {
  if (sessionTaskId == null || app.startTime == null) return false;
  return task ? task.id === sessionTaskId : true;
}

/**
 * Walk backwards from `toMs` to `fromMs` and return the work as
 * `{ dayKey: { slot: seconds } }` without touching storage.
 */
function allocateWork(taskId, fromMs, toMs) {
  const out = {};
  if (!taskId || !(toMs > fromMs)) return out;
  let timeMarker = toMs;
  let remaining = toMs - fromMs;
  while (remaining > 0) {
    const markerDate = new Date(timeMarker);
    const minutes = Math.floor(markerDate.getMinutes() / 15) * 15;
    const slotStart = new Date(markerDate.getFullYear(), markerDate.getMonth(), markerDate.getDate(), markerDate.getHours(), minutes, 0, 0);
    const slotStartTime = slotStart.getTime();
    if (timeMarker === slotStartTime) {
      timeMarker -= 1;
      continue;
    }
    const inSlot = Math.min(remaining, timeMarker - slotStartTime);
    const dayKey = dayKeyForDate(slotStart);
    const slot = slotKeyForIso(slotStart.toISOString());
    out[dayKey] = out[dayKey] || {};
    out[dayKey][slot] = (out[dayKey][slot] || 0) + inSlot / 1000;
    timeMarker -= inSlot;
    remaining -= inSlot;
  }
  return out;
}

function addWorkToNode(node, slot, taskId, seconds) {
  if (!(seconds > 0)) return;
  const existing = node[slot] || {};
  const tasksWorked = { ...(existing.tasksWorked || {}) };
  tasksWorked[taskId] = (Number(tasksWorked[taskId]) || 0) + seconds;
  node[slot] = { ...existing, tasksWorked };
}

function subtractWorkFromNode(node, slot, taskId, seconds) {
  const existing = node[slot];
  if (!existing) return;
  const tasksWorked = { ...(existing.tasksWorked || {}) };
  const remaining = (Number(tasksWorked[taskId]) || 0) - seconds;
  if (remaining > 1e-6) tasksWorked[taskId] = remaining;
  else delete tasksWorked[taskId];
  const next = { ...existing };
  if (Object.keys(tasksWorked).length) next.tasksWorked = tasksWorked;
  else delete next.tasksWorked;
  if (!next.busy && Object.keys(tasksWorked).length === 0) delete node[slot];
  else node[slot] = next;
}

/** Add an interval's work to the in-memory agenda cache only (no writes). */
async function stageWorkInto(taskId, fromMs, toMs, staged, dirtyDays) {
  if (!taskId || !(toMs > fromMs)) return;
  const increments = allocateWork(taskId, fromMs, toMs);
  const dayMap = {};
  for (const [dayKey, slots] of Object.entries(increments)) {
    await app.store.ensureAgendaDay(dayKey);
    // Read the latest cache entry after awaiting so overlapping ticks add to
    // each other's staged work instead of overwriting it with a stale clone.
    const existing = app.store.getState().agendaDays?.[dayKey] || {};
    const node = JSON.parse(JSON.stringify(existing));
    for (const [slot, seconds] of Object.entries(slots)) {
      addWorkToNode(node, slot, taskId, seconds);
      if (!staged[dayKey]) staged[dayKey] = {};
      staged[dayKey][slot] = (staged[dayKey][slot] || 0) + seconds;
      dirtyDays.add(dayKey);
    }
    dayMap[dayKey] = node;
  }
  if (Object.keys(dayMap).length) app.store.stageAgendaDays(dayMap);
}

async function stageWork(taskId, fromMs, toMs) {
  return stageWorkInto(taskId, fromMs, toMs, sessionStaged, sessionDirtyDays);
}

/**
 * In-memory catch-up for a running task: stages the gap since the last tick
 * without persisting. The real write happens once, on stop.
 */
export async function catchUpAgenda() {
  const task = runningTask();
  if (!task || !isTimerSessionActive(task)) return;
  const generation = sessionGeneration;
  const now = Date.now();
  let lastRecorded = Number(app.lastTime);
  if (!Number.isFinite(lastRecorded)) lastRecorded = Number(app.startTime) || now;
  lastRecorded = Math.max(Number(app.startTime) || now, Math.min(now, lastRecorded));
  await stageWork(task.id, lastRecorded, now);
  // A stop (or a new session) during the await above must not let this stale
  // catch-up resurrect `lastTime` for a session that no longer exists.
  if (generation !== sessionGeneration || !isTimerSessionActive(task)) return;
  app.lastTime = now;
}

function scaleTotals(scaleId, tasks) {
  return Object.values(tasks).reduce(
    (acc, t) => {
      acc.elapsed += Math.min(getProgressElapsed(t, scaleId), Number(t.times?.[scaleId]?.goal) || 0);
      acc.goal += Number(t.times?.[scaleId]?.goal) || 0;
      return acc;
    },
    { elapsed: 0, goal: 0 },
  );
}

function streakIncreaseAnimation(scaleId) {
  const scale = scalesMap()[scaleId];
  if (!scale) return;

  const totals = Object.values(tasksMap()).reduce((acc, t) => {
    acc.elapsed += Math.min(getProgressElapsed(t, scaleId), Number(t.times?.[scaleId]?.goal) || 0);
    acc.goal += Number(t.times?.[scaleId]?.goal) || 0;
    return acc;
  }, { elapsed: 0, goal: 0 });

  const taskPercentage = totals.goal > 0 ? (totals.elapsed / totals.goal) * 100 : 100;
  const newStreak = getTimeScaleStreak(scaleId, statisticsMap()) + (taskPercentage >= 100 ? 1 : 0);
  const oldStreak = Math.max(0, newStreak - 1);

  const overlay = document.createElement("div");
  overlay.className = "streak-overlay";

  const content = document.createElement("div");
  content.className = "streak-content";

  const title = document.createElement("h2");
  title.className = "streak-scale-name";
  title.innerText = `${scale.name} Complete!`;

  const ringContainer = document.createElement("div");
  ringContainer.className = "streak-ring-container";

  ringContainer.innerHTML = `
    <svg class="progress-ring" width="300" height="300">
      <circle class="ring-bg" cx="150" cy="150" r="130" stroke-width="12" fill="transparent"/>
      <circle class="ring-fill" cx="150" cy="150" r="130" stroke-width="12" fill="transparent"/>
    </svg>
    <div class="streak-anim-badge${oldStreak === 0 ? " streak-anim-inactive" : ""}">
      <svg class="streak-anim-svg" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 24C17.5228 24 22 19.5228 22 14C22 8 15 2 13 0C13 0 13.5 3 12 5C10.5 7 2 9 2 15C2 19.9706 6.47715 24 12 24Z"/>
      </svg>
      <span class="streak-anim-number">${oldStreak}</span>
    </div>
  `;

  const text = document.createElement("div");
  text.className = "streak-text";
  text.innerText = "Streak Increased!";

  content.appendChild(title);
  content.appendChild(ringContainer);
  content.appendChild(text);
  overlay.appendChild(content);
  document.body.appendChild(overlay);

  void overlay.offsetWidth;
  overlay.classList.add("active");

  const ringFill = ringContainer.querySelector(".ring-fill");
  const badge = ringContainer.querySelector(".streak-anim-badge");
  const numberEl = ringContainer.querySelector(".streak-anim-number");

  setTimeout(() => {
    if (ringFill) ringFill.style.strokeDashoffset = "0";
  }, 300);

  setTimeout(() => {
    if (numberEl) numberEl.innerText = newStreak;
    if (badge) {
      badge.classList.add("streak-bump");
      badge.classList.add("completed");
    }
  }, 1800);

  setTimeout(() => {
    overlay.classList.remove("active");
  }, 5000);
}

function streakLostAnimation(scaleId, lostStreak) {
  const scale = scalesMap()[scaleId];
  if (!scale) return;

  const overlay = document.createElement("div");
  overlay.className = "streak-overlay";
  overlay.style.backgroundColor = "rgba(20, 20, 20, 0.95)";

  const content = document.createElement("div");
  content.className = "streak-content";

  const title = document.createElement("h2");
  title.className = "streak-scale-name";
  title.innerText = `${scale.name} missed`;
  title.style.color = "#ff6b6b";

  const ringContainer = document.createElement("div");
  ringContainer.className = "streak-ring-container";

  ringContainer.innerHTML = `
    <svg class="progress-ring" width="300" height="300">
      <circle class="ring-bg" cx="150" cy="150" r="130" stroke-width="12" fill="transparent"/>
      <circle class="ring-fill" cx="150" cy="150" r="130" stroke-width="12" fill="transparent" style="stroke: #ff6b6b; stroke-dashoffset: 0; transition: stroke-dashoffset 1.5s ease-in-out;"/>
    </svg>
    <div class="streak-anim-badge" style="color: #ff6b6b; transition: all 0.5s ease;">
      <svg class="streak-anim-svg" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 24C17.5228 24 22 19.5228 22 14C22 8 15 2 13 0C13 0 13.5 3 12 5C10.5 7 2 9 2 15C2 19.9706 6.47715 24 12 24Z"/>
      </svg>
      <span class="streak-anim-number" style="transition: opacity 0.3s;">${lostStreak}</span>
    </div>
  `;

  content.appendChild(title);
  content.appendChild(ringContainer);
  if (lostStreak > 0) {
    const text = document.createElement("div");
    text.className = "streak-text";
    text.innerText = "Streak Lost";
    text.style.color = "#ff6b6b";
    content.appendChild(text);
  }

  overlay.appendChild(content);
  document.body.appendChild(overlay);

  void overlay.offsetWidth;
  overlay.classList.add("active");

  const ringFill = ringContainer.querySelector(".ring-fill");
  const badge = ringContainer.querySelector(".streak-anim-badge");
  const numberEl = ringContainer.querySelector(".streak-anim-number");

  setTimeout(() => {
    if (ringFill) ringFill.style.strokeDashoffset = String(130 * 2 * Math.PI);
  }, 300);

  setTimeout(() => {
    if (numberEl) numberEl.innerText = "0";
    if (badge) {
      badge.style.transform = "scale(0.85)";
      badge.style.opacity = "0.6";
    }
  }, 1800);

  setTimeout(() => {
    overlay.classList.remove("active");
    setTimeout(() => overlay.remove(), 400);
  }, 5000);
}

/**
 * Recompute a running task's elapsed from its session baseline and the time
 * since `startTime`, mutating only in-memory state. Returns completion flags
 * used for sounds/animations.
 */
function applySessionElapsed(task, baseline, elapsedTime) {
  const scales = Object.values(scalesMap());
  const wasAllCompleted = scales.every(
    (scale) => getProgressElapsed(task, scale.id) >= (task.times?.[scale.id]?.goal || 0),
  );

  const prevScaleCompletion = {};
  scales.forEach((scale) => {
    const totals = scaleTotals(scale.id, tasksMap());
    prevScaleCompletion[scale.id] = totals.goal > 0 && totals.elapsed >= totals.goal;
  });

  let anyCrossed = false;
  task.times = task.times || {};
  const base = baseline || {};
  scales.forEach((scale) => {
    if (!base[scale.id]) base[scale.id] = { ...DEFAULT_TIME };
    if (!task.times[scale.id]) task.times[scale.id] = { ...DEFAULT_TIME };
    const newElapsed = Math.round((Number(base[scale.id].elapsed) || 0) + elapsedTime);
    const projectedElapsed = task.isHabit
      ? Math.max(
          (Number(task.times[scale.id].sessions) || 0) * (Number(task.sessionDuration) || 0),
          Math.min(
            newElapsed,
            ((Number(task.times[scale.id].sessions) || 0) + 1) * (Number(task.sessionDuration) || 0) - 1,
          ),
        )
      : newElapsed;
    if (
      getProgressElapsed(task, scale.id) < (task.times[scale.id].goal || 0) &&
      projectedElapsed >= (task.times[scale.id].goal || 0)
    ) {
      anyCrossed = true;
    }
    task.times[scale.id].elapsed = newElapsed;
  });

  const isAllCompleted = scales.every(
    (scale) => getProgressElapsed(task, scale.id) >= (task.times?.[scale.id]?.goal || 0),
  );

  let scaleFinished = null;
  scales.forEach((scale) => {
    const totals = scaleTotals(scale.id, tasksMap());
    const isCompleted = totals.goal > 0 && totals.elapsed >= totals.goal;
    if (isCompleted && !prevScaleCompletion[scale.id]) scaleFinished = scale.id;
  });

  return { wasAllCompleted, anyCrossed, isAllCompleted, scaleFinished };
}

async function handleTick() {
  const task = runningTask();
  if (!task) {
    worker?.postMessage("stop");
    return;
  }
  if (!isTimerSessionActive(task)) {
    worker?.postMessage("stop");
    return;
  }
  const generation = sessionGeneration;

  const now = Date.now();
  const elapsedTime = app.startTime ? Math.max(0, now - app.startTime) / 1000 : 0;

  const recordedAt = Number(app.lastTime);
  const safeLast = Number.isFinite(recordedAt) && app.startTime
    ? Math.max(app.startTime, Math.min(now, recordedAt))
    : app.startTime || now;
  app.deltaTime = now - safeLast;
  app.lastTime = now;

  // Ticks only update the in-memory agenda cache and task progress; nothing
  // is written to localStorage/Firebase until the task stops.
  await stageWork(task.id, safeLast, now);

  // Stopping a task (or switching to another) while this tick was awaiting
  // agenda staging ends the session this tick belonged to. `stopTask` detaches
  // the session synchronously and bumps the generation, so a stale tick must
  // not recompute elapsed here: `app.startCounters` is gone (or belongs to a
  // newer session) and `applySessionElapsed` would overwrite the stopped
  // task's totals with baseline-less values — wiping today's work from every
  // time scale while the agenda, committed from the session anchor, survives.
  if (generation !== sessionGeneration || !isTimerSessionActive(task) || runningTask() !== task) {
    return;
  }

  const { wasAllCompleted, anyCrossed, isAllCompleted, scaleFinished } =
    applySessionElapsed(task, app.startCounters, elapsedTime);

  if (anyCrossed) ding(1);
  if (isAllCompleted && !wasAllCompleted) ding(2);
  if (scaleFinished) {
    ding(3);
    streakIncreaseAnimation(scaleFinished);
  }

  app.render.updateTasks?.();
  app.render.updateTimeScales?.();
  app.render.updateAgenda?.();
}

async function buildFinalAgendaDays(taskId, anchor, now, staged, dirtyDays) {
  const full = allocateWork(taskId, anchor, now);
  const dayKeys = new Set([...(dirtyDays || []), ...Object.keys(full)]);
  const dayMap = {};
  for (const dayKey of dayKeys) {
    await app.store.ensureAgendaDay(dayKey);
    const cached = app.store.getState().agendaDays?.[dayKey] || {};
    const node = JSON.parse(JSON.stringify(cached));
    const stagedSlots = staged?.[dayKey] || {};
    for (const [slot, seconds] of Object.entries(stagedSlots)) {
      subtractWorkFromNode(node, slot, taskId, seconds);
    }
    for (const [slot, seconds] of Object.entries(full[dayKey] || {})) {
      addWorkToNode(node, slot, taskId, seconds);
    }
    dayMap[dayKey] = node;
  }
  return dayMap;
}

function snapshotTaskTimerFields(task) {
  return {
    running: Boolean(task.running),
    hasStartedAt: Object.prototype.hasOwnProperty.call(task, "startedAt"),
    startedAt: task.startedAt,
    hasLastTimerUpdateAt: Object.prototype.hasOwnProperty.call(task, "lastTimerUpdateAt"),
    lastTimerUpdateAt: task.lastTimerUpdateAt,
    hasAgendaRecordedAt: Object.prototype.hasOwnProperty.call(task, "agendaRecordedAt"),
    agendaRecordedAt: task.agendaRecordedAt,
    hasTimerBaseline: Object.prototype.hasOwnProperty.call(task, "timerBaseline"),
    timerBaseline: task.timerBaseline,
  };
}

function restoreTaskTimerFields(task, previous) {
  task.running = previous.running;
  if (previous.hasStartedAt) task.startedAt = previous.startedAt;
  else delete task.startedAt;
  if (previous.hasLastTimerUpdateAt) task.lastTimerUpdateAt = previous.lastTimerUpdateAt;
  else delete task.lastTimerUpdateAt;
  if (previous.hasAgendaRecordedAt) task.agendaRecordedAt = previous.agendaRecordedAt;
  else delete task.agendaRecordedAt;
  if (previous.hasTimerBaseline) task.timerBaseline = previous.timerBaseline;
  else delete task.timerBaseline;
}

export async function startTask(task, { creditCatchUpFrom = null } = {}) {
  if (!task) return;
  // Starting a task that is already running (a double-click, or the focused
  // view re-clicking Start while a start is still in flight) must not run the
  // start path a second time: it would recapture the baseline from the live,
  // partially-counted times and silently drop the session's progress so far.
  if (task.running) return;
  // Stop any other running task first so its session is committed. stopTask
  // updates state and rendering synchronously, so the new task can activate
  // immediately while the previous stop write persists in the background.
  const stopping = [];
  for (const other of Object.values(tasksMap())) {
    if (other.running && other.id !== task.id) {
      stopping.push(stopTask(other));
    }
  }

  const previous = snapshotTaskTimerFields(task);
  const now = Date.now();
  // Re-check after stopping other tasks: stopping one can only clear its own
  // session, never start this one, but an awaited parallel start (remote
  // snapshot resume) may have activated this task in the meantime.
  if (task.running) return;
  task.running = true;
  task.startedAt = now;
  task.lastTimerUpdateAt = now;
  task.agendaRecordedAt = now;
  // Persist the pre-session baseline so elapsed and agenda can be recomputed
  // exactly when the task stops (or after a reload resumes it).
  const baseline = JSON.parse(JSON.stringify(task.times || {}));
  task.timerBaseline = JSON.parse(JSON.stringify(baseline));
  const anchor = creditCatchUpFrom != null && Number.isFinite(Number(creditCatchUpFrom))
    ? Number(creditCatchUpFrom)
    : now;

  const generation = ++sessionGeneration;
  sessionTaskId = task.id;
  sessionAnchor = anchor;
  sessionStaged = {};
  sessionDirtyDays = new Set();
  app.startTime = now;
  app.lastTime = anchor;
  app.startCounters = JSON.parse(JSON.stringify(baseline));
  document.body.classList.add("active");
  worker?.postMessage("start");
  // Show the running timer immediately instead of waiting for the server
  // acknowledgement; the write below still persists the exact same state.
  renderTimerViews();

  try {
    if (stopping.length) await Promise.all(stopping);
    // Single start write: the task only (no agenda work yet).
    await app.store.saveTask(task);
  } catch (error) {
    console.error("start task failed:", error);
    // Only roll back if this start is still the active session; a later stop
    // or another task start may already have replaced it.
    if (sessionGeneration === generation && sessionTaskId === task.id) {
      restoreTaskTimerFields(task, previous);
      clearSessionState();
      app.startTime = undefined;
      app.startCounters = null;
      app.lastTime = undefined;
      app.deltaTime = 0;
      worker?.postMessage("stop");
      document.body.classList.toggle("active", Boolean(runningTask()));
      renderTimerViews();
    }
  }
}

export async function stopTask(task) {
  if (!task) return;
  const active = isTimerSessionActive(task);
  if (!task.running && !active) return;
  worker?.postMessage("stop");

  const now = Date.now();
  let baseline;
  let sessionStart;
  let anchor;
  let staged;
  let dirtyDays;
  let lastRecorded;

  if (active) {
    baseline = app.startCounters || getTimerBaseline(task);
    sessionStart = Number(app.startTime) || now;
    anchor = sessionAnchor != null ? sessionAnchor : getAgendaRecordedAt(task, sessionStart);
    lastRecorded = Number(app.lastTime);
    if (!Number.isFinite(lastRecorded)) lastRecorded = sessionStart;
    lastRecorded = Math.max(sessionStart, Math.min(now, lastRecorded));
    app.lastTime = now;
    staged = sessionStaged;
    dirtyDays = sessionDirtyDays;
  } else {
    sessionStart = Number(task.startedAt) || now;
    baseline = getTimerBaseline(task);
    anchor = getAgendaRecordedAt(task, sessionStart);
    staged = {};
    dirtyDays = new Set();
  }

  // Compute the full session elapsed from the baseline and session start.
  const elapsedTime = Math.max(0, now - sessionStart) / 1000;
  applySessionElapsed(task, baseline, elapsedTime);
  task.running = false;
  task.lastTimerUpdateAt = now;
  task.agendaRecordedAt = now;
  delete task.timerBaseline;

  if (active) {
    // Detach the finished session synchronously so a task started immediately
    // afterwards gets fresh session state while this stop persists.
    clearSessionState();
    app.startTime = undefined;
    app.startCounters = null;
    app.lastTime = undefined;
    app.deltaTime = 0;
  }
  const stillRunning = Object.values(tasksMap()).some((t) => t !== task && t.running);
  if (!stillRunning) document.body.classList.remove("active");
  // Reflect the stopped state immediately; persistence continues below.
  renderTimerViews();

  try {
    if (active) {
      await stageWorkInto(task.id, lastRecorded, now, staged, dirtyDays);
    }
    // Rebuild the touched agenda day nodes from the cache (base + full session
    // allocation, without the temporarily staged tick credits).
    const dayMap = await buildFinalAgendaDays(
      task.id,
      anchor,
      now,
      staged,
      dirtyDays,
    );
    // Single stop write: final task totals + final agenda day nodes together.
    await app.store.saveTaskAndAgendaDays(task, dayMap);
  } catch (error) {
    console.error("stop task failed:", error);
  }
}

// In-flight toggle guard: start/stop commit asynchronously, so a second
// toggle landing while the first is still committing would toggle AGAIN off
// the stale `running` flag and restart (or double-stop) the task with a fresh
// baseline captured from half-committed times. One toggle per task at a time.
let togglingTaskId = null;

/**
 * Card/focused-button timer toggle: start this task, or stop it if running.
 * The re-entrancy guard below (`togglingTaskId`) is what stops a rapid
 * second click — e.g. a focused-view Start click landing while the first
 * start is still committing — from toggling the task a second time off its
 * stale state and recapturing the baseline mid-session.
 */
export async function toggleTask(id) {
  const task = tasksMap()[id];
  if (!task || togglingTaskId === id) return;
  togglingTaskId = id;
  try {
    const wasRunning = !!task.running;
    checkTimeScaleDone();
    // `checkTimeScaleDone` can flip flags/start a rollover without touching
    // this task's running state, so re-read from the live task object.
    if (task.running) {
      await stopTask(task);
    } else {
      await startTask(task);
    }
  } finally {
    if (togglingTaskId === id) togglingTaskId = null;
    renderTimerViews();
  }
}

export async function snapSession(taskId) {
  const task = tasksMap()[taskId];
  if (!task || !task.isHabit) return;

  const wasAllCompleted = Object.values(scalesMap()).every(
    (scale) => getProgressElapsed(task, scale.id) >= (task.times?.[scale.id]?.goal || 0),
  );
  const prevScaleCompletion = {};
  Object.values(scalesMap()).forEach((scale) => {
    const totals = scaleTotals(scale.id, tasksMap());
    prevScaleCompletion[scale.id] = totals.goal > 0 && totals.elapsed >= totals.goal;
  });

  let anyCrossed = false;
  let isAllCompleted = true;
  Object.values(scalesMap()).forEach((scale) => {
    const time = task.times?.[scale.id];
    if (!time) return;
    const before = getProgressElapsed(task, scale.id);
    const goal = Number(time.goal) || 0;
    time.sessions = (Number(time.sessions) || 0) + 1;
    const after = getProgressElapsed(task, scale.id);
    if (before < goal && after >= goal) anyCrossed = true;
    if (after < goal) isAllCompleted = false;
  });

  let scaleFinished = null;
  Object.values(scalesMap()).forEach((scale) => {
    const totals = scaleTotals(scale.id, tasksMap());
    const isCompleted = totals.goal > 0 && totals.elapsed >= totals.goal;
    if (isCompleted && !prevScaleCompletion[scale.id]) scaleFinished = scale.id;
  });

  if (anyCrossed) ding(1);
  if (isAllCompleted && !wasAllCompleted) ding(2);
  if (scaleFinished) {
    ding(3);
    streakIncreaseAnimation(scaleFinished);
  }

  await app.store.saveTask(task);
  app.render.tasks?.();
  app.render.agenda?.();
  app.render.updateTimeScales?.();
}

/**
 * Cycle rollover: for every expired scale cycle, snapshot a statistic
 * (when there is recorded work), advance the scale start, and reset
 * per-task elapsed/sessions (the running task carries over its session).
 * Returns true when anything changed.
 */
export function checkTimeScaleDone() {
  let somethingChanged = false;
  const nowMs = Date.now();
  const lostScales = [];
  let runningTaskAfterCheck = null;

  const statistics = app.store.getState().statistics;
  if (!statistics) return false;
  const tasks = tasksMap();
  const running = Object.values(tasks).find((t) => t.running) || null;

  const getRunningTaskElapsed = (task, scale, cycleStartMs, cycleEndMs, isFirstCycle) => {
    if (task.isHabit) {
      return isFirstCycle ? getProgressElapsed(task, scale.id) : 0;
    }
    if (task !== running || !app.startTime) {
      return isFirstCycle ? Number(task.times?.[scale.id]?.elapsed) || 0 : 0;
    }
    if (!isFirstCycle) return 0;
    const sessionStartMs = Number(app.startTime);
    const sessionBaseline = Number(app.startCounters?.[scale.id]?.elapsed) || 0;
    const baselineBelongsToCycle = sessionStartMs < cycleEndMs;
    const sessionWorked = Math.max(
      0,
      Math.min(nowMs, cycleEndMs) - Math.max(sessionStartMs, cycleStartMs),
    ) / 1000;
    return (baselineBelongsToCycle ? sessionBaseline : 0) + sessionWorked;
  };

  const getRunningTaskRawElapsed = (task, scale, cycleStartMs, cycleEndMs, isFirstCycle) => {
    if (task !== running || !app.startTime) {
      return isFirstCycle ? Number(task.times?.[scale.id]?.elapsed) || 0 : 0;
    }
    if (!isFirstCycle) return 0;
    const sessionStartMs = Number(app.startTime);
    const sessionBaseline = Number(app.startCounters?.[scale.id]?.elapsed) || 0;
    const baselineBelongsToCycle = sessionStartMs < cycleEndMs;
    const sessionWorked = Math.max(
      0,
      Math.min(nowMs, cycleEndMs) - Math.max(sessionStartMs, cycleStartMs),
    ) / 1000;
    return (baselineBelongsToCycle ? sessionBaseline : 0) + sessionWorked;
  };

  Object.values(scalesMap()).forEach((scale) => {
    let scaleStartMs = new Date(scale.start).getTime();
    let scaleEndMs = getCalendarDurationEnd(new Date(scaleStartMs), scale.duration);

    if (scaleEndMs > nowMs) return;
    somethingChanged = true;
    let isFirstMissedCycle = true;
    let missedThisCheck = false;
    const streakBeforeMiss = getTimeScaleStreak(scale.id, statistics);
    let completedRunningTaskElapsed = 0;

    while (scaleEndMs <= nowMs) {
      const cycleEndMs = scaleEndMs;
      const totals = Object.values(tasks).reduce(
        (acc, task) => {
          acc.elapsed += getRunningTaskElapsed(task, scale, scaleStartMs, cycleEndMs, isFirstMissedCycle);
          acc.goal += getProgressGoal(task, scale.id);
          return acc;
        },
        { elapsed: 0, goal: 0 },
      );

      if (running && !running.isHabit) {
        completedRunningTaskElapsed += getRunningTaskElapsed(running, scale, scaleStartMs, cycleEndMs, isFirstMissedCycle);
      }

      if (totals.goal > 0 && totals.elapsed < totals.goal) missedThisCheck = true;

      if (totals.elapsed > 0 || hasRecordedScaleWork(scale.id, statistics)) {
        const statId = crypto.randomUUID();
        statistics[statId] = {
          id: statId,
          scaleId: scale.id,
          name: scale.name,
          timeWorked: totals.elapsed,
          goal: totals.goal,
          duration: scale.duration,
          start: new Date(scaleStartMs).toISOString(),
          tasks: Object.entries(tasks).map(([taskId, task]) => ({
            id: task.id || taskId,
            name: task.name,
            isHabit: task.isHabit,
            sessions: task.times?.[scale.id]?.sessions || 0,
            targetSessions: task.times?.[scale.id]?.targetSessions || 0,
            elapsed: Math.round(getRunningTaskElapsed(task, scale, scaleStartMs, cycleEndMs, isFirstMissedCycle)),
            rawElapsed: Math.round(getRunningTaskRawElapsed(task, scale, scaleStartMs, cycleEndMs, isFirstMissedCycle)),
            goal: Math.round(task.times?.[scale.id]?.goal || 0),
          })),
        };
      }

      scaleStartMs = cycleEndMs;
      scaleEndMs = getCalendarDurationEnd(new Date(scaleStartMs), scale.duration);
      isFirstMissedCycle = false;
    }

    const runningTaskCarryover = running && !running.isHabit
      ? (() => {
          const sessionBaseline = Number(app.startCounters?.[scale.id]?.elapsed) || 0;
          const currentElapsed = sessionBaseline + Math.max(0, nowMs - Number(app.startTime)) / 1000;
          return Math.max(0, currentElapsed - completedRunningTaskElapsed);
        })()
      : 0;

    if (missedThisCheck) lostScales.push({ id: scale.id, lostStreak: streakBeforeMiss });

    scale.start = new Date(scaleStartMs).toISOString();

    Object.values(tasks).forEach((task) => {
      if (task.times && task.times[scale.id]) {
        const carryover = task === running
          ? (task.isHabit ? 0 : runningTaskCarryover)
          : 0;
        task.times[scale.id].elapsed = carryover;
        task.times[scale.id].sessions = 0;
      }
      if (task.running) runningTaskAfterCheck = task;
    });
  });

  if (runningTaskAfterCheck) {
    app.startTime = Date.now();
    runningTaskAfterCheck.startedAt = app.startTime;
    runningTaskAfterCheck.lastTimerUpdateAt = app.startTime;
    // Always refresh the persisted baseline after a rollover, for every
    // account type; the agenda session anchor stays at the original start.
    runningTaskAfterCheck.timerBaseline = JSON.parse(JSON.stringify(runningTaskAfterCheck.times || {}));
    app.startCounters = JSON.parse(JSON.stringify(runningTaskAfterCheck.timerBaseline));
  }

  if (somethingChanged) {
    (async () => {
      await app.store.saveAll({ timeScales: scalesMap(), tasks, statistics });
      app.render.tasks?.();
      app.render.timeScales?.();
      app.render.agenda?.();
    })().catch((error) => console.error("checkTimeScaleDone persist failed:", error));
  }

  lostScales.forEach((scaleData, index) => {
    setTimeout(() => streakLostAnimation(scaleData.id, scaleData.lostStreak), index * 5500);
  });

  return somethingChanged;
}

/**
 * Resume a running task found at boot or via a remote start. Everything is
 * staged in memory (including the away gap) — nothing is persisted here; the
 * full elapsed and agenda commitment happen on stop.
 */
export async function resumeRunningTask(task) {
  if (!task) return;
  // Boot/session handling can announce the same session more than once.
  // Never re-derive the baseline from task.times after this session already
  // updated them in memory.
  if (isTimerSessionActive(task)) return;
  const sessionStart = Number(task.startedAt) || Date.now();
  const anchor = getAgendaRecordedAt(task, sessionStart);
  const baseline = getTimerBaseline(task);
  sessionTaskId = task.id;
  sessionAnchor = anchor;
  sessionStaged = {};
  sessionDirtyDays = new Set();
  app.startTime = sessionStart;
  app.startCounters = baseline;
  app.lastTime = anchor;
  document.body.classList.add("active");

  const now = Date.now();
  const elapsedTime = Math.max(0, now - sessionStart) / 1000;
  applySessionElapsed(task, baseline, elapsedTime);
  worker?.postMessage("start");
  await catchUpAgenda();
}

export function resetTimerSession() {
  clearSessionState();
  app.startTime = undefined;
  app.startCounters = null;
  app.lastTime = undefined;
  app.deltaTime = 0;
  document.body.classList.remove("active");
  worker?.postMessage("stop");
}

/**
 * Reset a running task's session baseline after its recorded times were
 * changed externally (scale added, reset all work time). With
 * `resetAgendaAnchor`, future agenda staging starts from now while any work
 * already staged in the cache is kept as base work and still written on stop.
 */
export function resetRunningTimerBaseline(task, { resetAgendaAnchor = false } = {}) {
  if (!task) return;
  const now = Date.now();
  task.startedAt = now;
  task.lastTimerUpdateAt = now;
  task.timerBaseline = JSON.parse(JSON.stringify(task.times || {}));
  app.startTime = now;
  app.startCounters = JSON.parse(JSON.stringify(task.times || {}));
  if (resetAgendaAnchor) {
    task.agendaRecordedAt = now;
    app.lastTime = now;
    if (sessionTaskId === task.id) {
      sessionAnchor = now;
      sessionStaged = {};
    }
  }
}

export { flattenAgendaDay, isoForSlot };
