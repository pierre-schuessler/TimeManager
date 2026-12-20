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

/** Spread `deltaMs` of work for `taskId` backwards into the day-partitioned agenda. */
async function creditAgendaWork(taskId, fromMs, toMs) {
  if (!taskId || !(toMs > fromMs)) return;
  const days = {};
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
    days[dayKey] = days[dayKey] || {};
    const existing = (await app.store.ensureAgendaDay(dayKey)) || {};
    const slotValue = { ...(existing[slot] || {}), tasksWorked: { ...((existing[slot] || {}).tasksWorked || {}) } };
    slotValue.tasksWorked[taskId] = (slotValue.tasksWorked[taskId] || 0) + inSlot / 1000;
    days[dayKey][slot] = slotValue;
    timeMarker -= inSlot;
    remaining -= inSlot;
  }
  await app.store.saveAgendaDays(days);
}

export async function catchUpAgenda() {
  const task = runningTask();
  if (!task || !app.startTime) return;
  const now = Date.now();
  let lastRecorded = Number(app.lastTime);
  if (!Number.isFinite(lastRecorded)) lastRecorded = app.startTime;
  lastRecorded = Math.max(app.startTime, Math.min(now, lastRecorded));
  await creditAgendaWork(task.id, lastRecorded, now);
  app.lastTime = now;
  task.agendaRecordedAt = now;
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

async function handleTick() {
  const task = runningTask();
  if (!task) {
    worker?.postMessage("stop");
    return;
  }

  const now = Date.now();
  const elapsedTime = app.startTime ? (now - app.startTime) / 1000 : 0;
  task.lastTimerUpdateAt = now;
  task.agendaRecordedAt = now;

  const recordedAt = Number(app.lastTime);
  const safeLast = Number.isFinite(recordedAt) && app.startTime
    ? Math.max(app.startTime, Math.min(now, recordedAt))
    : app.startTime || now;
  app.deltaTime = now - safeLast;
  app.lastTime = now;

  await creditAgendaWork(task.id, safeLast, now);

  // Repaint changed agenda cells (best effort; full render is cheap enough
  // but keep the tick light by only re-rendering tasks + the timeline).
  app.render.updateTasks?.();

  const wasAllCompleted = Object.values(scalesMap()).every(
    (scale) => getProgressElapsed(task, scale.id) >= (task.times?.[scale.id]?.goal || 0),
  );

  const prevScaleCompletion = {};
  Object.values(scalesMap()).forEach((scale) => {
    const totals = scaleTotals(scale.id, tasksMap());
    prevScaleCompletion[scale.id] = totals.goal > 0 && totals.elapsed >= totals.goal;
  });

  let anyCrossed = false;
  Object.values(scalesMap()).forEach((scale) => {
    if (!app.startCounters) app.startCounters = JSON.parse(JSON.stringify(task.times || {}));
    if (!app.startCounters[scale.id]) {
      app.startCounters[scale.id] = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 };
    }
    if (!task.times[scale.id]) {
      task.times[scale.id] = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 };
    }
    const newElapsed = Math.round((Number(app.startCounters[scale.id].elapsed) || 0) + elapsedTime);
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

  const isAllCompleted = Object.values(scalesMap()).every(
    (scale) => getProgressElapsed(task, scale.id) >= (task.times?.[scale.id]?.goal || 0),
  );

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
  app.render.updateTasks?.();
  app.render.updateTimeScales?.();
}

export async function startTask(task, { creditCatchUpFrom = null } = {}) {
  // Stop any other running task first.
  for (const other of Object.values(tasksMap())) {
    if (other.running && other.id !== task.id) {
      other.running = false;
      await app.store.saveTask(other);
    }
  }

  task.running = true;
  const now = Date.now();
  const signedIn = !!app.auth?.currentUser?.();
  if (!signedIn) task.timerBaseline = JSON.parse(JSON.stringify(task.times || {}));
  if (signedIn && app.store.syncStatus) {
    try {
      task.startedAt = now;
    } catch {}
  }
  task.startedAt = task.startedAt || now;
  if (signedIn) {
    task.startedAt = now;
    task.lastTimerUpdateAt = now;
    task.agendaRecordedAt = now;
  } else {
    task.startedAt = now;
    task.lastTimerUpdateAt = now;
    task.agendaRecordedAt = now;
  }

  app.startTime = now;
  app.lastTime = creditCatchUpFrom ?? now;
  app.startCounters = getTimerBaseline(task);
  document.body.classList.add("active");
  worker?.postMessage("start");
  await app.store.saveTask(task);
}

export async function stopTask(task) {
  if (!task) return;
  worker?.postMessage("stop");
  task.running = false;
  const now = Date.now();
  task.lastTimerUpdateAt = task.lastTimerUpdateAt || now;
  task.agendaRecordedAt = task.agendaRecordedAt || task.lastTimerUpdateAt || now;
  document.body.classList.remove("active");
  await app.store.saveTask(task);
}

/** Card/focused-button timer toggle: start this task, or stop it if running. */
export async function toggleTask(id) {
  const task = tasksMap()[id];
  if (!task) return;
  const wasRunning = !!task.running;
  checkTimeScaleDone();
  if (wasRunning) {
    await stopTask(task);
  } else {
    await startTask(task);
  }
  app.render.updateTasks?.();
  app.render.updateTimeScales?.();
  app.render.tasks?.();
  app.render.focused?.();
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
    if (!app.auth?.currentUser?.()) {
      runningTaskAfterCheck.timerBaseline = JSON.parse(JSON.stringify(runningTaskAfterCheck.times));
    }
    app.startCounters = getTimerBaseline(runningTaskAfterCheck);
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

/** Resume a running task found at boot (credits the away gap). */
export async function resumeRunningTask(task) {
  if (!task) return;
  const sessionStart = Number(task.startedAt) || Date.now();
  app.startTime = sessionStart;
  app.startCounters = getTimerBaseline(task);
  const recordedAt = getAgendaRecordedAt(task, sessionStart);
  app.lastTime = recordedAt;
  document.body.classList.add("active");
  worker?.postMessage("start");
  await catchUpAgenda();
  await app.store.saveTask(task);
}

export function resetTimerSession() {
  app.startTime = undefined;
  app.startCounters = null;
  app.lastTime = undefined;
  document.body.classList.remove("active");
  worker?.postMessage("stop");
}

export { flattenAgendaDay, isoForSlot };
