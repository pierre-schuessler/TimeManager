// Pure agenda logic (ported from the v1 monolith).
// Agenda input shapes:
//   - flat map: { [isoString]: { iso, busy, tasksWorked } }        (v1 / legacy)
//   - day node: { "HH:MM": { busy, tasksWorked } }                  (v2 storage)
//   - day map:  { "YYYY/MM/DD": dayNode }                           (store cache)
// The simulation functions take tasks/scales + a flat agenda map, exactly
// like v1, so the UI can flatten the days it has loaded before simulating.

import {
  addCalendarDays,
  getCalendarDayStart,
  getCalendarDurationEnd,
  getLocalYYYYMMDD,
  getSafeIsoString,
} from "./dates.js";
import { formatAlertMinutes } from "./stats.js";
import { getProgressElapsed, getProgressGoal } from "./tasks.js";

export { getSafeIsoString, getLocalYYYYMMDD };

const pad2 = (n) => String(n).padStart(2, "0");

/** Local `HH:MM` slot key for an ISO instant. */
export function slotKeyForIso(iso) {
  const d = new Date(iso);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Local `YYYY/MM/DD` day key for a date (Date object or ISO string). */
export function dayKeyForDate(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`;
}

/** `agenda/2026/03/10/08:15` path for an ISO instant. */
export function agendaPathForIso(iso) {
  return `agenda/${dayKeyForDate(new Date(iso))}/${slotKeyForIso(iso)}`;
}

/** ISO instant (no milliseconds, Z-suffixed) for a day key + slot key. */
export function isoForSlot(dayKey, slotKey) {
  const [y, mo, da] = String(dayKey).split("/").map(Number);
  const [hh, mm] = String(slotKey).split(":").map(Number);
  return getSafeIsoString(new Date(y, (mo || 1) - 1, da || 1, hh || 0, mm || 0, 0, 0));
}

export function dayKeyParts(dayKey) {
  const [y, mo, da] = String(dayKey).split("/").map(Number);
  return { year: y, month: mo, day: da };
}

export function slotStartTimeMs(dayKey, slotKey) {
  const { year, month, day } = dayKeyParts(dayKey);
  const [hh, mm] = String(slotKey).split(":").map(Number);
  return new Date(year, (month || 1) - 1, day || 1, hh || 0, mm || 0, 0, 0).getTime();
}

/**
 * Convert one day node (`{"08:00": {...}, ...}`) into flat-slot entries
 * keyed by naive *local* ISO strings (`2026-03-10T08:00:00`).
 */
export function nestAgendaDay(dayKey, dayNode) {
  const flat = {};
  const dash = String(dayKey).replaceAll("/", "-");
  for (const [slot, value] of Object.entries(dayNode || {})) {
    flat[`${dash}T${slot}:00`] = value;
  }
  return flat;
}

/** Alias kept for callers that probe the older name. */
export const nestAgenda = nestAgendaDay;

/** Inverse of nestAgendaDay: flat local-ISO slot map -> day node. */
export function flattenAgendaDay(flatMap) {
  const dayNode = {};
  for (const [iso, value] of Object.entries(flatMap || {})) {
    const slot = String(iso).split("T")[1]?.slice(0, 5);
    if (slot) dayNode[slot] = value;
  }
  return dayNode;
}

/** Flatten a whole `{ dayKey: dayNode }` map into `{ [isoWithZ]: slot }`. */
export function flattenAgendaDays(dayMap) {
  const flat = {};
  for (const [dayKey, dayNode] of Object.entries(dayMap || {})) {
    for (const [slot, value] of Object.entries(dayNode || {})) {
      flat[isoForSlot(dayKey, slot)] = { ...(value || {}) };
    }
  }
  return flat;
}

/** Flatten a nested v2 agenda tree (`{YYYY:{MM:{DD:{slot:val}}}}`) to `{ dayKey: dayNode }`. */
export function unnestAgendaTree(tree) {
  const days = {};
  for (const [y, months] of Object.entries(tree || {})) {
    if (!months || typeof months !== "object") continue;
    for (const [mo, monthDays] of Object.entries(months)) {
      if (!monthDays || typeof monthDays !== "object") continue;
      for (const [da, dayNode] of Object.entries(monthDays)) {
        if (dayNode && typeof dayNode === "object") days[`${y}/${mo}/${da}`] = dayNode;
      }
    }
  }
  return days;
}

/** Nest a `{ dayKey: dayNode }` map into the storage tree shape. */
export function nestAgendaTree(dayMap) {
  const tree = {};
  for (const [dayKey, dayNode] of Object.entries(dayMap || {})) {
    const [y, mo, da] = String(dayKey).split("/");
    tree[y] = tree[y] || {};
    tree[y][mo] = tree[y][mo] || {};
    tree[y][mo][da] = dayNode;
  }
  return tree;
}

export function getWorkableTimeBetween(startMs, endMs, agendaData) {
  if (endMs <= startMs) return 0;
  const rawTimeMs = endMs - startMs;
  const slotDurationMs = 15 * 60 * 1000;
  let busyTimeMs = 0;

  Object.values(agendaData || {}).forEach((block) => {
    if (block && block.busy && block.iso) {
      const blockStartMs = new Date(block.iso).getTime();
      const blockEndMs = blockStartMs + slotDurationMs;
      if (blockEndMs > startMs && blockStartMs < endMs) {
        busyTimeMs += Math.min(endMs, blockEndMs) - Math.max(startMs, blockStartMs);
      }
    }
  });
  return Math.max(0, rawTimeMs - busyTimeMs);
}

export function simulateWorkAllocation({ tasks, timeScales, agendaData = {}, horizonMs = null, onlyScaleId = null, nowMs = Date.now(), getElapsed = null }) {
  let allJobs = [];
  let maxCycleEndMs = nowMs;

  Object.values(tasks || {}).forEach((task) => {
    const scales = Object.values(timeScales || {})
      .filter((s) => !onlyScaleId || s.id === onlyScaleId)
      .sort((a, b) => Number(a.duration) - Number(b.duration));
    const allocByDate = {};

    scales.forEach((scale) => {
      const scaleStartMs = new Date(scale.start).getTime();
      const cycleDurationDays = Number(scale.duration) || 0;
      if (!Number.isFinite(scaleStartMs) || cycleDurationDays <= 0) return;

      let cycleStartDate = new Date(scaleStartMs);
      while (getCalendarDurationEnd(cycleStartDate, cycleDurationDays) <= nowMs) {
        cycleStartDate = addCalendarDays(cycleStartDate, cycleDurationDays);
      }

      let isCurrentCycle = true;
      while (cycleStartDate.getTime() < (Number.isFinite(horizonMs) ? horizonMs : Infinity)) {
        const cycleEndMs = getCalendarDurationEnd(cycleStartDate, cycleDurationDays);
        if (cycleEndMs > maxCycleEndMs) maxCycleEndMs = cycleEndMs;

        const goal = getProgressGoal(task, scale.id) * 1000;
        const elapsedSeconds = isCurrentCycle
          ? (getElapsed ? getElapsed(task, scale.id) : getProgressElapsed(task, scale.id))
          : 0;
        const elapsed = elapsedSeconds * 1000;
        const req = Math.max(0, goal - elapsed);

        let covered = 0;
        let d = new Date(cycleStartDate);
        while (d.getTime() < cycleEndMs) {
          const dStr = getLocalYYYYMMDD(d);
          covered += allocByDate[dStr] || 0;
          d = addCalendarDays(d, 1);
        }

        const deficit = req - covered;
        if (deficit > 0) {
          const lastDay = addCalendarDays(new Date(cycleEndMs), -1);
          const lastDayStr = getLocalYYYYMMDD(lastDay);
          allocByDate[lastDayStr] = (allocByDate[lastDayStr] || 0) + deficit;

          allJobs.push({
            taskId: task.id,
            scaleId: scale.id,
            scaleName: scale.name,
            cycleStartMs: cycleStartDate.getTime(),
            cycleEndMs,
            amountMs: deficit,
          });
        }

        cycleStartDate = addCalendarDays(cycleStartDate, cycleDurationDays);
        isCurrentCycle = false;
        if (!Number.isFinite(horizonMs)) break;
      }
    });
  });

  let activeJobs = [];
  let markers = [];
  let pendingCompletedJobs = [];
  const requiredSlotMs = new Map();
  const requiredWorkTodayByTask = new Map();
  let timeMarker = maxCycleEndMs;
  let requiredWorkTodayMs = 0;
  const endOfTodayMs = new Date(new Date(nowMs).setHours(23, 59, 59, 999)).getTime();
  const startOfTodayMs = getCalendarDayStart(new Date(nowMs)).getTime();

  while (timeMarker > nowMs) {
    const markerDate = new Date(timeMarker);
    const minutes = Math.floor(markerDate.getMinutes() / 15) * 15;
    const slotStart = new Date(markerDate.getFullYear(), markerDate.getMonth(), markerDate.getDate(), markerDate.getHours(), minutes, 0, 0);
    const slotStartTime = slotStart.getTime();

    if (timeMarker === slotStartTime) {
      timeMarker -= 1;
      continue;
    }

    const slotEndTime = timeMarker;
    const timeInThisSlot = slotEndTime - Math.max(slotStartTime, nowMs);

    for (let i = allJobs.length - 1; i >= 0; i--) {
      if (allJobs[i].cycleEndMs >= slotEndTime) {
        activeJobs.push(allJobs[i]);
        allJobs.splice(i, 1);
      }
    }

    const currentSlotIso = getSafeIsoString(slotStart);
    const isBusy = agendaData[currentSlotIso]?.busy;

    if (!isBusy) {
      let C = timeInThisSlot;
      while (C > 0 && activeJobs.length > 0) {
        activeJobs.sort((a, b) => a.cycleEndMs - b.cycleEndMs);

        const primaryJob = activeJobs[0];
        const alloc = Math.min(C, primaryJob.amountMs);

        primaryJob.amountMs -= alloc;

        C -= alloc;

        if (slotStartTime >= startOfTodayMs && slotEndTime <= endOfTodayMs) {
          requiredWorkTodayMs += alloc;
          requiredWorkTodayByTask.set(
            primaryJob.taskId,
            (requiredWorkTodayByTask.get(primaryJob.taskId) || 0) + alloc,
          );
        }

        const newlyCompleted = activeJobs.filter((j) => j.amountMs <= 0);
        newlyCompleted.forEach((job) => pendingCompletedJobs.push(job));

        activeJobs = activeJobs.filter((j) => j.amountMs > 0);
      }

      const allocatedInSlot = timeInThisSlot - C;
      if (allocatedInSlot > 0) {
        requiredSlotMs.set(currentSlotIso, allocatedInSlot);
      }

      if (C > 0 && pendingCompletedJobs.length > 0) {
        const limitTimeMs = slotEndTime - (timeInThisSlot - C);
        pendingCompletedJobs.forEach((job) => {
          markers.push({
            limitTimeMs,
            scaleName: job.scaleName,
            cycleEndMs: job.cycleEndMs,
            impossible: false,
          });
        });
        pendingCompletedJobs = [];
      }
    }
    timeMarker -= timeInThisSlot;
  }

  if (pendingCompletedJobs.length > 0) {
    pendingCompletedJobs.forEach((job) => {
      markers.push({
        limitTimeMs: nowMs,
        scaleName: job.scaleName,
        cycleEndMs: job.cycleEndMs,
        impossible: false,
      });
    });
  }

  const overflowJobs = [];
  const remainingJobs = allJobs.concat(activeJobs).filter((j) => j.amountMs > 0);

  const taskOverflows = {};
  for (const job of remainingJobs) {
    markers.push({
      limitTimeMs: nowMs,
      scaleName: job.scaleName,
      cycleEndMs: job.cycleEndMs,
      impossible: true,
    });

    if (!taskOverflows[job.taskId] || job.amountMs > taskOverflows[job.taskId]) {
      taskOverflows[job.taskId] = job.amountMs;
    }
    overflowJobs.push(job);
  }

  Object.entries(taskOverflows).forEach(([taskId, amount]) => {
    requiredWorkTodayMs += amount;
    requiredWorkTodayByTask.set(taskId, (requiredWorkTodayByTask.get(taskId) || 0) + amount);
  });

  return { markers, requiredWorkTodayMs, requiredWorkTodayByTask, requiredSlotMs, overflowJobs };
}

export function getScaleFreeTimeMs(scale, { tasks, timeScales, agendaData = {}, nowMs = Date.now(), getElapsed = null }) {
  const end = getCalendarDurationEnd(scale.start, scale.duration);
  if (end <= nowMs) return 0;

  const sim = simulateWorkAllocation({ tasks, timeScales, agendaData, horizonMs: null, onlyScaleId: scale.id, nowMs, getElapsed });

  let required = 0;
  sim.requiredSlotMs.forEach((ms) => { required += ms; });

  const overflowByTask = {};
  sim.overflowJobs.forEach((j) => {
    overflowByTask[j.taskId] = Math.max(overflowByTask[j.taskId] || 0, j.amountMs);
  });
  required += Object.values(overflowByTask).reduce((a, b) => a + b, 0);

  const workable = getWorkableTimeBetween(nowMs, end, agendaData);
  return workable - required;
}

export function buildTimeAlert(availableMs, requiredMs) {
  const availableMin = Math.floor(Math.max(0, availableMs) / 60000);
  const requiredMin = Math.ceil(Math.max(0, requiredMs) / 60000);
  const isShort = requiredMin > availableMin;
  const fmt = formatAlertMinutes;

  if (isShort) {
    const fitPct = requiredMin > 0 ? (availableMin / requiredMin) * 100 : 0;
    const shortMin = requiredMin - availableMin;
    const top = availableMin > 0
      ? `<div class="ta-group" style="width:${fitPct}%">
           <span class="ta-label ta-green">${fmt(availableMin)} will fit</span>
           <span class="ta-bracket ta-bracket-top"></span>
         </div>`
      : `<span class="ta-label ta-red">Nothing will fit</span>`;
    return {
      title: `You're ${fmt(shortMin)} short today`,
      bodyHtml: `
        <div class="ta-chart" role="img"
          aria-label="${fmt(availableMin)} of ${fmt(requiredMin)} of work will fit in the time left today">
          <div class="ta-row">${top}</div>
          <div class="ta-bar ta-bar-short"><div class="ta-fill" style="width:${fitPct}%"></div></div>
          <div class="ta-row">
            <div class="ta-group" style="width:100%">
              <span class="ta-bracket ta-bracket-bottom"></span>
              <span class="ta-label">${fmt(requiredMin)} of work left</span>
            </div>
          </div>
        </div>`,
    };
  }

  const spareMin = availableMin - requiredMin;
  const workPct = availableMin > 0 ? (requiredMin / availableMin) * 100 : 0;
  const sparePct = 100 - workPct;
  const bottom = spareMin > 0
    ? `<div class="ta-group ta-group-end" style="width:${sparePct}%">
         <span class="ta-bracket ta-bracket-bottom"></span>
         <span class="ta-label">${fmt(spareMin)} free</span>
       </div>`
    : "";
  return {
    title: spareMin > 0 ? `${fmt(spareMin)} free time left` : "No free time left",
    bodyHtml: `
      <div class="ta-chart" role="img"
        aria-label="${fmt(requiredMin)} of work to do, ${fmt(spareMin)} of free time left">
        <div class="ta-row">
          <div class="ta-group" style="width:${workPct}%">
            <span class="ta-label ta-green">${fmt(requiredMin)} of work to do</span>
            <span class="ta-bracket ta-bracket-top"></span>
          </div>
        </div>
        <div class="ta-bar"><div class="ta-fill" style="width:${workPct}%"></div></div>
        <div class="ta-row">${bottom}</div>
      </div>`,
  };
}
