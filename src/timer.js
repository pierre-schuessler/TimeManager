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
import {
  normalizeFocusPlan,
  startFocusSession,
  advanceFocusSession,
  workMsBetween,
  phaseRemainingSec,
} from "./core/focus.js";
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
// Active focus plan for the current session (src/core/focus.js shape, plus
// taskId). Null for open-ended sessions. Persisted on the task as
// `focusPlan` + `focusStartedAt` so a reload can rebuild it deterministically;
// break intervals are re-derived from those two fields, never written per tick.
let sessionFocus = null;

// Optional UI hook (registered by the focus UI): fired whenever a planned
// block starts — a work block beginning on `taskId`, or a rest block
// beginning (`phase: "break"`, `taskId` is the task that was just running).
// `prevTaskId` is the previous block's task (null for the first block).
let focusBlockChangeHandler = null;

export function onFocusBlockChange(handler) {
  focusBlockChangeHandler = typeof handler === "function" ? handler : null;
}

function notifyFocusBlockStart({ taskId, phase, prevTaskId }) {
  try {
    focusBlockChangeHandler?.({ taskId, phase, prevTaskId });
  } catch (error) {
    console.error("focus block change handler failed:", error);
  }
}

const DEFAULT_TIME = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 };

function clearSessionState() {
  sessionGeneration += 1;
  sessionTaskId = null;
  sessionAnchor = null;
  sessionStaged = {};
  sessionDirtyDays = new Set();
  sessionFocus = null;
}

/**
 * Snapshot of the active planned session for the focus bar UI, or null for
 * open-ended sessions. `remainingSec` counts down the current phase.
 */
/**
 * Is `task` actively WORKING right now (its `.active` highlight)? A task
 * stays `running` through a plan's rest phase so the plan can resume,
 * but during the rest it isn't working — no highlight. Open-ended
 * sessions (no plan) keep the plain running check.
 */
export function isActivelyWorking(task) {
  if (!task?.running) return false;
  if (!sessionFocus || !isTimerSessionActive()) return true;
  return sessionFocus.phase !== "break" && sessionFocus.taskId === task.id;
}

export function getActiveFocus() {
  if (!sessionFocus || !isTimerSessionActive()) return null;
  const task = tasksMap()[sessionFocus.taskId];
  if (!task) return null;
  const block = sessionFocus.blocks[sessionFocus.idx];
  return {
    taskId: sessionFocus.taskId,
    taskName: task.name,
    phase: sessionFocus.phase,
    idx: sessionFocus.idx,
    totalBlocks: sessionFocus.blocks.length,
    blocks: sessionFocus.blocks.map((b) => (b.break
      ? { break: true, taskId: null, taskName: "Break", workSec: b.workSec }
      : {
          taskId: b.taskId,
          taskName: tasksMap()[b.taskId]?.name || b.taskId,
          workSec: b.workSec,
        })),
    workSec: block?.workSec || 0,
    remainingSec: phaseRemainingSec(sessionFocus, Date.now()),
    endsAt: sessionFocus.phaseEndsAt,
  };
}

/** Milliseconds of break time inside [fromMs, toMs] (0 when no breaks). */
function breakMsWithin(fromMs, toMs, breaks = []) {
  let total = 0;
  for (const b of breaks || []) {
    const from = Math.max(fromMs, Number(b.from) || 0);
    const to = Math.min(toMs, Number(b.to) || 0);
    if (to > from) total += to - from;
  }
  return total;
}

/** Work-only sub-intervals of [fromMs, toMs] with focus breaks removed. */
function workSegments(fromMs, toMs, breaks = []) {
  const segments = [];
  let cursor = fromMs;
  const sorted = [...(breaks || [])]
    .map((b) => ({ from: Number(b.from) || 0, to: Number(b.to) || 0 }))
    .filter((b) => b.to > b.from)
    .sort((a, b) => a.from - b.from);
  for (const b of sorted) {
    if (b.to <= fromMs || b.from >= toMs) continue;
    if (b.from > cursor) segments.push([cursor, Math.min(b.from, toMs)]);
    cursor = Math.max(cursor, Math.min(b.to, toMs));
  }
  if (cursor < toMs) segments.push([cursor, toMs]);
  return segments.filter(([a, b]) => b > a);
}

/**
 * Skip the current break block: trim its recorded interval to now, commit
 * the outgoing task at the break start, and start the next work block's
 * task. No-op outside a break phase.
 */
export async function skipFocusBreak() {
  if (!sessionFocus || sessionFocus.phase !== "break" || !isTimerSessionActive()) return;
  const now = Date.now();
  const outgoing = runningTask();
  if (!outgoing) return;
  const breaks = [...(sessionFocus.breaks || [])];
  const open = breaks[breaks.length - 1];
  const breakStart = open?.from ?? now;
  if (open && open.from < now) breaks[breaks.length - 1] = { from: open.from, to: now };
  const nextIdx = sessionFocus.blocks.findIndex((b, i) => i > sessionFocus.idx && !b.break);
  const nextBlock = nextIdx >= 0 ? sessionFocus.blocks[nextIdx] : null;
  const plan = { blocks: sessionFocus.blocks };
  sessionFocus = { ...sessionFocus, breaks };
  // Commit the outgoing block exactly at the break start, then start the
  // next work block now (its phase clock starts at `now`, not the old boundary).
  await stopTask(outgoing, { stopAt: breakStart, keepFocusPlan: true });
  if (!nextBlock) return;
  const nextTask = tasksMap()[nextBlock.taskId];
  if (!nextTask || nextTask.running) return;
  await startTask(nextTask, { focusPlan: plan, focusState: { idx: nextIdx, breaks, startedAt: now } });
  notifyFocusBlockStart({ taskId: nextBlock.taskId, phase: "work", prevTaskId: outgoing.id });
}

/**
 * End the current work block early and move to the IMMEDIATELY next block
 * (idx + 1) — which may be a rest. Skip advances one block, exactly like
 * a natural boundary landing early; it never jumps over a rest. If there
 * is no next block this ends the plan. No-op outside a work phase.
 *
 * When the next block is a rest, the plan stays in its break phase with
 * the outgoing task still running (its time simply isn't credited during
 * the rest — the same state a natural boundary produces) and the rest
 * interval starts now. The schedule shifts to `now`, persisted via
 * focusStartedAt so a reload replays the same shifted timeline.
 * (The bar's "Stop" button is stopTask without keepFocusPlan, which
 * cancels the whole plan — this one keeps it going.)
 */
export async function skipFocusBlock() {
  if (!sessionFocus || sessionFocus.phase !== "work" || !isTimerSessionActive()) return;
  const now = Date.now();
  const outgoing = runningTask();
  if (!outgoing) return;
  const breaks = [...(sessionFocus.breaks || [])];
  const plan = { blocks: sessionFocus.blocks };
  const nextIdx = sessionFocus.idx + 1;
  const nextBlock = nextIdx < sessionFocus.blocks.length ? sessionFocus.blocks[nextIdx] : null;
  if (!nextBlock) {
    await stopTask(outgoing, { stopAt: now, keepFocusPlan: true });
    // Last block: the stop above already cleared session state but kept the
    // plan on the task. Clear it now so the plan doesn't resume on reload.
    delete outgoing.focusPlan;
    delete outgoing.focusStartedAt;
    await app.store.saveTask(outgoing).catch(() => {});
    renderTimerViews();
    return;
  }
  if (nextBlock.break) {
    // Enter the rest now: keep the outgoing task (and its live session)
    // running, move the phase, and shift the whole schedule so `now` is
    // the rest's start. breaks gain the rest interval [now, now+rest].
    sessionFocus = {
      ...sessionFocus,
      idx: nextIdx,
      phase: "break",
      taskId: outgoing.id,
      phaseStartMs: now,
      phaseEndsAt: now + nextBlock.workSec * 1000,
      breaks: [...breaks, { from: now, to: now + nextBlock.workSec * 1000 }],
    };
    outgoing.focusStartedAt = now;
    await app.store.saveTask(outgoing).catch(() => {});
    // Notify first (the UI may start closing the previous task's view for
    // the rest), then refresh ONLY the lightweight views. A full
    // renderTimerViews() here would rebuild the focused view's content
    // while its close animation is flying — the animation measured the
    // old elements, so the morph breaks completely.
    notifyFocusBlockStart({ taskId: outgoing.id, phase: "break", prevTaskId: outgoing.id });
    app.render.updateTasks?.();
    app.render.updateTimeScales?.();
    app.render.updateFocusBar?.();
    return;
  }
  await stopTask(outgoing, { stopAt: now, keepFocusPlan: true });
  const nextTask = tasksMap()[nextBlock.taskId];
  if (!nextTask || nextTask.running) return;
  await startTask(nextTask, { focusPlan: plan, focusState: { idx: nextIdx, breaks, startedAt: now } });
  notifyFocusBlockStart({ taskId: nextBlock.taskId, phase: "work", prevTaskId: outgoing.id });
}

/** Stage agenda work for [fromMs, toMs], skipping any focus-break spans. */
async function stageWorkSpan(taskId, fromMs, toMs) {
  if (!sessionFocus || !(sessionFocus.breaks?.length)) {
    return stageWork(taskId, fromMs, toMs);
  }
  for (const [a, b] of workSegments(fromMs, toMs, sessionFocus.breaks)) {
    await stageWork(taskId, a, b);
  }
}

function renderTimerViews() {
  app.render.updateTasks?.();
  app.render.updateTimeScales?.();
  app.render.tasks?.();
  app.render.focused?.();
  app.render.updateFocusBar?.();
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
  await stageWorkSpan(task.id, lastRecorded, now);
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

  // Planned sessions: advance the phase schedule before crediting anything,
  // so a tick landing after a boundary never credits work-phase time beyond
  // it. A block switch commits the outgoing task at the boundary and starts
  // the next block's task; finish stops at the exact final boundary.
  let effectiveNow = now;
  let finishAtBoundary = false;
  let switched = false;
  let switchTask = null;
  let switchBoundary = null;
  let enteringBreak = false;
  if (sessionFocus) {
    const result = advanceFocusSession(sessionFocus, now);
    if (result.finished) {
      effectiveNow = result.boundaryMs;
      finishAtBoundary = true;
    } else if (result.switched) {
      // Work crossed into the next block (possibly after one or more breaks,
      // if the device slept): credit this task only up to the switch point,
      // then hand over. `boundaryMs` is the LAST boundary crossed; earlier
      // blocks elapsed while away are credited by catch-up on resume.
      switched = true;
      switchBoundary = result.boundaryMs;
      effectiveNow = switchBoundary;
      switchTask = tasksMap()[sessionFocus.taskId] || null;
    } else if (result.enteredBreak) {
      enteringBreak = true;
      effectiveNow = sessionFocus.breaks[sessionFocus.breaks.length - 1]?.from ?? now;
    }
  }

  const elapsedTime = app.startTime
    ? Math.max(
        0,
        workMsBetween(app.startTime, effectiveNow, sessionFocus?.breaks) / 1000,
      )
    : 0;

  const recordedAt = Number(app.lastTime);
  const safeLast = Number.isFinite(recordedAt) && app.startTime
    ? Math.max(app.startTime, Math.min(effectiveNow, recordedAt))
    : app.startTime || effectiveNow;
  app.deltaTime = effectiveNow - safeLast;
  app.lastTime = effectiveNow;

  // Ticks only update the in-memory agenda cache and task progress; nothing
  // is written to localStorage/Firebase until the task stops.
  await stageWorkSpan(task.id, safeLast, effectiveNow);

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

  if (finishAtBoundary) {
    ding(2);
    await stopTask(task, { stopAt: effectiveNow });
    app.render.updateTasks?.();
    app.render.updateTimeScales?.();
    app.render.updateAgenda?.();
    app.render.updateFocusBar?.();
    return;
  }

  if (switched) {
    // Block boundary: commit this task at the boundary, start the next
    // block's task from there. The plan rides along via focusState.
    ding(1);
    const plan = { blocks: sessionFocus.blocks };
    const nextIdx = sessionFocus.idx;
    const nextTaskId = switchTask?.id;
    const breaksSoFar = [...(sessionFocus.breaks || [])];
    // Trim a just-finished break interval to the switch boundary so the
    // outgoing task never gets credited break time.
    if (breaksSoFar.length) {
      const last = breaksSoFar[breaksSoFar.length - 1];
      if (last.to > switchBoundary) breaksSoFar[breaksSoFar.length - 1] = { from: last.from, to: switchBoundary };
    }
    await stopTask(task, { stopAt: switchBoundary, keepFocusPlan: true });
    const nextTask = nextTaskId ? tasksMap()[nextTaskId] : null;
    if (nextTask && !nextTask.running) {
      await startTask(nextTask, {
        focusPlan: plan,
        focusState: { idx: nextIdx, breaks: breaksSoFar, startedAt: switchBoundary },
      });
    }
    // A new work block just started: let the UI follow it (open that task's
    // view). Fired here rather than in startTask so a plain manual start
    // (and the failure rollback path) never triggers it.
    notifyFocusBlockStart({ taskId: nextTaskId, phase: "work", prevTaskId: task.id });
    app.render.updateTasks?.();
    app.render.updateTimeScales?.();
    app.render.updateAgenda?.();
    app.render.updateFocusBar?.();
    return;
  }

  if (enteringBreak) {
    ding(1);
    // A rest block just began: the UI closes the running task's view if it
    // is still showing the task from the block that just ended.
    notifyFocusBlockStart({ taskId: task?.id ?? null, phase: "break", prevTaskId: task?.id ?? null });
  }

  app.render.updateTasks?.();
  app.render.updateTimeScales?.();
  app.render.updateAgenda?.();
  app.render.updateFocusBar?.();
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

/** Like buildFinalAgendaDays, but the full allocation skips break spans. */
async function buildFinalAgendaDaysFromSegments(taskId, anchor, now, breaks, staged, dirtyDays) {
  const full = {};
  for (const [a, b] of workSegments(anchor, now, breaks)) {
    const alloc = allocateWork(taskId, a, b);
    for (const [dayKey, slots] of Object.entries(alloc)) {
      full[dayKey] = full[dayKey] || {};
      for (const [slot, seconds] of Object.entries(slots)) {
        full[dayKey][slot] = (full[dayKey][slot] || 0) + seconds;
      }
    }
  }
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
    hasFocusPlan: Object.prototype.hasOwnProperty.call(task, "focusPlan"),
    focusPlan: task.focusPlan,
    hasFocusStartedAt: Object.prototype.hasOwnProperty.call(task, "focusStartedAt"),
    focusStartedAt: task.focusStartedAt,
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
  if (previous.hasFocusPlan) task.focusPlan = previous.focusPlan;
  else delete task.focusPlan;
  if (previous.hasFocusStartedAt) task.focusStartedAt = previous.focusStartedAt;
  else delete task.focusStartedAt;
}

export async function startTask(task, { creditCatchUpFrom = null, focusPlan = null, focusState = null } = {}) {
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
  // Mid-plan handover: the incoming block starts at the boundary the previous
  // block ended on, which may be earlier than this tick (device slept, or a
  // late tick). Starting the clock/anchor at `now` would drop that span.
  const focusStartMs = focusState?.startedAt != null && Number.isFinite(Number(focusState.startedAt))
    ? Number(focusState.startedAt)
    : null;
  const sessionNow = focusStartMs ?? now;
  // Re-check after stopping other tasks: stopping one can only clear its own
  // session, never start this one, but an awaited parallel start (remote
  // snapshot resume) may have activated this task in the meantime.
  if (task.running) return;
  task.running = true;
  task.startedAt = sessionNow;
  task.lastTimerUpdateAt = sessionNow;
  task.agendaRecordedAt = sessionNow;
  // Persist the pre-session baseline so elapsed and agenda can be recomputed
  // exactly when the task stops (or after a reload resumes it).
  const baseline = JSON.parse(JSON.stringify(task.times || {}));
  task.timerBaseline = JSON.parse(JSON.stringify(baseline));
  const anchor = creditCatchUpFrom != null && Number.isFinite(Number(creditCatchUpFrom))
    ? Number(creditCatchUpFrom)
    : sessionNow;

  // Optional planned focus session: an ordered list of task blocks with
  // breaks between them. Persisted on the task in the same start write so a
  // reload rebuilds the schedule; cleared on stop. Invalid plans start
  // open-ended. `focusState` carries idx/breaks when resuming mid-plan.
  let plan = focusPlan ? normalizeFocusPlan(focusPlan, task.id) : null;
  let focusSession = null;
  if (plan) {
    // The started task must be the block the session begins on.
    const startIdx = focusState?.idx ?? plan.blocks.findIndex((b) => b.taskId === task.id);
    const idx = startIdx >= 0 ? startIdx : 0;
    if (plan.blocks[idx]?.taskId !== task.id) plan = null;
    else {
      focusSession = startFocusSession(plan, focusStartMs ?? now, idx);
      if (focusSession && focusState?.breaks) focusSession.breaks = focusState.breaks;
    }
  }
  if (focusSession) {
    task.focusPlan = plan;
    task.focusStartedAt = focusStartMs ?? now;
  } else {
    delete task.focusPlan;
    delete task.focusStartedAt;
  }

  const generation = ++sessionGeneration;
  sessionTaskId = task.id;
  sessionAnchor = anchor;
  sessionStaged = {};
  sessionDirtyDays = new Set();
  sessionFocus = focusSession;
  app.startTime = sessionNow;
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

export async function stopTask(task, { stopAt = null, keepFocusPlan = false } = {}) {
  if (!task) return;
  const active = isTimerSessionActive(task);
  if (!task.running && !active) return;
  worker?.postMessage("stop");

  const now = stopAt != null && Number.isFinite(Number(stopAt)) ? Number(stopAt) : Date.now();
  // Capture breaks before clearSessionState() wipes the focus session:
  // elapsed and the final agenda commit must exclude break spans. The
  // live session is this task's session (isTimerSessionActive just
  // confirmed it) — its breaks count even when sessionFocus.taskId has
  // already advanced to the NEXT block's task: a boundary handover runs
  // advanceFocusSession first, which flips taskId to the incoming task,
  // and gating on taskId equality here would drop the rest interval and
  // credit the outgoing task with break time.
  const stopBreaks = sessionFocus && active
    ? (sessionFocus.breaks || [])
    : [];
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

  // Compute the full session elapsed from the baseline and session start,
  // minus any focus breaks spent inside the session. A stopped task (or a
  // session resumed remotely without a live sessionFocus) has no breaks to
  // subtract — workMsBetween with an empty list is just the span.
  const elapsedTime = Math.max(0, (now - sessionStart) - breakMsWithin(sessionStart, now, stopBreaks)) / 1000;
  applySessionElapsed(task, baseline, elapsedTime);
  task.running = false;
  task.lastTimerUpdateAt = now;
  task.agendaRecordedAt = now;
  delete task.timerBaseline;
  if (!keepFocusPlan) {
    delete task.focusPlan;
    delete task.focusStartedAt;
  }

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
      for (const [a, b] of (stopBreaks.length
        ? workSegments(lastRecorded, now, stopBreaks)
        : [[lastRecorded, now]])) {
        await stageWorkInto(task.id, a, b, staged, dirtyDays);
      }
    }
    // Rebuild the touched agenda day nodes from the cache (base + full session
    // allocation, without the temporarily staged tick credits).
    const dayMap = stopBreaks.length
      ? await buildFinalAgendaDaysFromSegments(task.id, anchor, now, stopBreaks, staged, dirtyDays)
      : await buildFinalAgendaDays(task.id, anchor, now, staged, dirtyDays);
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
//
// A press that lands DURING an in-flight toggle is QUEUED, not dropped:
// silently ignoring it made buttons feel dead ("sometimes doesn't work —
// press again"), because the user's deliberate second click vanished.
let togglingTaskId = null;
let queuedToggle = null; // { id, focusPlan } — latest press wins

/**
 * Card/focused-button timer toggle: start this task, or stop it if running.
 * The re-entrancy guard below (`togglingTaskId`) serializes toggles; a
 * press during an in-flight one is queued and applied right after it
 * settles, instead of being lost.
 */
export async function toggleTask(id, { focusPlan = null } = {}) {
  const task = tasksMap()[id];
  if (!task) return;
  if (togglingTaskId === id) {
    queuedToggle = { id, focusPlan };
    return;
  }
  togglingTaskId = id;
  try {
    let pendingPlan = focusPlan;
    do {
      queuedToggle = null;
      const current = tasksMap()[id];
      if (!current) break;
      checkTimeScaleDone();
      // `checkTimeScaleDone` can flip flags/start a rollover without touching
      // this task's running state, so re-read from the live task object.
      if (current.running) {
        await stopTask(current);
        pendingPlan = null;
      } else {
        await startTask(current, { focusPlan: pendingPlan });
        pendingPlan = null;
      }
      // A press queued while we were committing replays once, now that
      // `running` reflects reality — with ITS OWN focusPlan.
      if (queuedToggle) pendingPlan = queuedToggle.focusPlan;
    } while (queuedToggle);
  } finally {
    if (togglingTaskId === id) togglingTaskId = null;
    queuedToggle = null;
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

  // Rebuild any planned focus session from its persisted start + plan, then
  // fast-forward through phases that elapsed while away. The resumed task is
  // a work block; replay the plan from that block up to `now` so break
  // intervals are re-derived exactly. `taskId` stays the block we resume on —
  // the next tick commits it at the correct boundary.
  let focus = null;
  let effectiveNow = Date.now();
  const savedPlan = task.focusPlan ? normalizeFocusPlan(task.focusPlan, task.id) : null;
  const focusStart = Number(task.focusStartedAt);
  if (savedPlan && Number.isFinite(focusStart)) {
    let startIdx = savedPlan.blocks.findIndex((b) => !b.break && b.taskId === task.id);
    // If several work blocks share this task, pick the one whose window
    // contains `now`; fall back to the first match.
    if (startIdx >= 0) {
      const windowStart = (i) => focusStart + savedPlan.blocks.slice(0, i).reduce((s, b) => s + b.workSec * 1000, 0);
      const nowWindow = savedPlan.blocks.findIndex((b, i) =>
        !b.break && b.taskId === task.id
        && effectiveNow >= windowStart(i)
        && effectiveNow < windowStart(i) + b.workSec * 1000);
      if (nowWindow >= 0) startIdx = nowWindow;
    }
    if (startIdx >= 0) {
      const resumedTaskId = savedPlan.blocks[startIdx].taskId;
      focus = startFocusSession(savedPlan, focusStart, startIdx);
      const result = advanceFocusSession(focus, effectiveNow);
      if (result.finished) effectiveNow = result.boundaryMs;
      focus.taskId = resumedTaskId;
    }
  }

  sessionTaskId = task.id;
  sessionAnchor = anchor;
  sessionStaged = {};
  sessionDirtyDays = new Set();
  sessionFocus = focus;
  app.startTime = sessionStart;
  app.startCounters = baseline;
  app.lastTime = anchor;
  document.body.classList.add("active");

  const elapsedTime = Math.max(0, workMsBetween(sessionStart, effectiveNow, focus?.breaks)) / 1000;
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
