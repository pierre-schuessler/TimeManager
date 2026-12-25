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

  Object.entries(agendaData || {}).forEach(([key, block]) => {
    if (block && block.busy) {
      // Flat maps carry the slot's ISO instant as the KEY (see
      // flattenAgendaDays); legacy v1 blocks also embed it as `block.iso`.
      // Accept either — requiring `block.iso` made every normally-loaded
      // busy slot invisible here, so workable time was always the raw span.
      const blockStartMs = new Date(block.iso || key).getTime();
      const blockEndMs = blockStartMs + slotDurationMs;
      if (blockEndMs > startMs && blockStartMs < endMs) {
        busyTimeMs += Math.min(endMs, blockEndMs) - Math.max(startMs, blockStartMs);
      }
    }
  });
  return Math.max(0, rawTimeMs - busyTimeMs);
}

export function simulateWorkAllocation({ tasks, timeScales, agendaData = {}, horizonMs = null, onlyScaleId = null, nowMs = Date.now(), getElapsed = null }) {
  const allJobs = [];
  let maxCycleEndMs = nowMs;

  // Precompute the sorted scales and their relevant cycles once per call;
  // cycle dates and day keys do not depend on the task.
  const scales = Object.values(timeScales || {})
    .filter((s) => !onlyScaleId || s.id === onlyScaleId)
    .sort((a, b) => Number(a.duration) - Number(b.duration));
  const scalePlans = [];
  for (const scale of scales) {
    const cycleDurationDays = Number(scale.duration) || 0;
    const scaleStartMs = new Date(scale.start).getTime();
    if (!Number.isFinite(scaleStartMs) || cycleDurationDays <= 0) continue;

    let cycleStartDate = new Date(scaleStartMs);
    while (getCalendarDurationEnd(cycleStartDate, cycleDurationDays) <= nowMs) {
      cycleStartDate = addCalendarDays(cycleStartDate, cycleDurationDays);
    }

    const cycles = [];
    while (cycleStartDate.getTime() < (Number.isFinite(horizonMs) ? horizonMs : Infinity)) {
      const cycleEndMs = getCalendarDurationEnd(cycleStartDate, cycleDurationDays);
      const dayKeys = [];
      let d = new Date(cycleStartDate);
      while (d.getTime() < cycleEndMs) {
        dayKeys.push(getLocalYYYYMMDD(d));
        d = addCalendarDays(d, 1);
      }
      const lastDayKey = getLocalYYYYMMDD(addCalendarDays(new Date(cycleEndMs), -1));
      cycles.push({
        cycleStartMs: cycleStartDate.getTime(),
        cycleEndMs,
        dayKeys,
        lastDayKey,
      });
      cycleStartDate = addCalendarDays(cycleStartDate, cycleDurationDays);
      if (!Number.isFinite(horizonMs)) break;
    }
    scalePlans.push({ scale, cycles });
  }

  for (const task of Object.values(tasks || {})) {
    const allocByDate = {};
    for (const { scale, cycles } of scalePlans) {
      const goal = getProgressGoal(task, scale.id) * 1000;
      for (let ci = 0; ci < cycles.length; ci += 1) {
        const cycle = cycles[ci];
        if (cycle.cycleEndMs > maxCycleEndMs) maxCycleEndMs = cycle.cycleEndMs;
        const elapsedSeconds = ci === 0
          ? (getElapsed ? getElapsed(task, scale.id) : getProgressElapsed(task, scale.id))
          : 0;
        const req = Math.max(0, goal - elapsedSeconds * 1000);

        let covered = 0;
        const dayKeys = cycle.dayKeys;
        for (let k = 0; k < dayKeys.length; k += 1) covered += allocByDate[dayKeys[k]] || 0;

        const deficit = req - covered;
        if (deficit > 0) {
          allocByDate[cycle.lastDayKey] = (allocByDate[cycle.lastDayKey] || 0) + deficit;
          allJobs.push({
            taskId: task.id,
            scaleId: scale.id,
            scaleName: scale.name,
            cycleStartMs: cycle.cycleStartMs,
            cycleEndMs: cycle.cycleEndMs,
            amountMs: deficit,
          });
        }
      }
    }
  }

  const markers = [];
  let pendingCompletedJobs = [];
  const requiredSlotMs = new Map();
  const requiredWorkTodayByTask = new Map();
  let timeMarker = maxCycleEndMs;
  let requiredWorkTodayMs = 0;
  const endOfTodayMs = new Date(new Date(nowMs).setHours(23, 59, 59, 999)).getTime();
  const startOfTodayMs = getCalendarDayStart(new Date(nowMs)).getTime();

  // Group jobs by deadline once. Activation order matches the legacy scan:
  // latest-created job first among jobs that share a deadline. A binary
  // min-heap keeps allocation O(log jobs) instead of sorting every slot.
  const jobEntries = [];
  const jobsByDeadline = new Map();
  for (let i = 0; i < allJobs.length; i += 1) {
    const job = allJobs[i];
    const entry = { job, index: i, activated: false };
    jobEntries.push(entry);
    let bucket = jobsByDeadline.get(job.cycleEndMs);
    if (!bucket) {
      bucket = [];
      jobsByDeadline.set(job.cycleEndMs, bucket);
    }
    bucket.push(entry);
  }
  const deadlinesDesc = [...jobsByDeadline.keys()].sort((a, b) => b - a);
  let deadlinePointer = 0;

  const heap = [];
  const heapLess = (a, b) => {
    if (a.job.cycleEndMs !== b.job.cycleEndMs) return a.job.cycleEndMs < b.job.cycleEndMs;
    return a.index > b.index;
  };
  const heapPush = (entry) => {
    heap.push(entry);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!heapLess(heap[i], heap[parent])) break;
      const tmp = heap[i];
      heap[i] = heap[parent];
      heap[parent] = tmp;
      i = parent;
    }
  };
  const heapPop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < heap.length && heapLess(heap[left], heap[smallest])) smallest = left;
        if (right < heap.length && heapLess(heap[right], heap[smallest])) smallest = right;
        if (smallest === i) break;
        const tmp = heap[i];
        heap[i] = heap[smallest];
        heap[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  };

  // Busy slots are looked up by slot start timestamp instead of formatting
  // an ISO string per slot. Only canonical ISO keys could ever equal the
  // lookup key the legacy loop built.
  const busySlotStarts = new Set();
  for (const [iso, block] of Object.entries(agendaData || {})) {
    if (!block || !block.busy) continue;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(iso)) {
      const ms = new Date(iso).getTime();
      if (Number.isFinite(ms)) busySlotStarts.add(ms);
    }
  }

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
    const inToday = slotStartTime >= startOfTodayMs && slotEndTime <= endOfTodayMs;

    while (deadlinePointer < deadlinesDesc.length && deadlinesDesc[deadlinePointer] >= slotEndTime) {
      for (const entry of jobsByDeadline.get(deadlinesDesc[deadlinePointer])) {
        entry.activated = true;
        heapPush(entry);
      }
      deadlinePointer += 1;
    }

    const isBusy = busySlotStarts.has(slotStartTime);

    if (!isBusy) {
      let C = timeInThisSlot;
      const limitBefore = C;
      while (C > 0 && heap.length > 0) {
        const primaryJob = heap[0].job;
        const alloc = Math.min(C, primaryJob.amountMs);
        primaryJob.amountMs -= alloc;
        C -= alloc;

        if (inToday) {
          requiredWorkTodayMs += alloc;
          requiredWorkTodayByTask.set(
            primaryJob.taskId,
            (requiredWorkTodayByTask.get(primaryJob.taskId) || 0) + alloc,
          );
        }

        if (primaryJob.amountMs <= 0) {
          heapPop();
          pendingCompletedJobs.push(primaryJob);
        }
      }

      const allocatedInSlot = limitBefore - C;
      if (allocatedInSlot > 0) {
        const currentSlotIso = new Date(slotStartTime).toISOString().slice(0, 19) + "Z";
        requiredSlotMs.set(currentSlotIso, allocatedInSlot);
      }

      if (C > 0 && pendingCompletedJobs.length > 0) {
        const limitTimeMs = slotEndTime - allocatedInSlot;
        for (const job of pendingCompletedJobs) {
          markers.push({
            limitTimeMs,
            scaleName: job.scaleName,
            cycleEndMs: job.cycleEndMs,
            impossible: false,
          });
        }
        pendingCompletedJobs = [];
      }
    }
    timeMarker -= timeInThisSlot;
  }

  if (pendingCompletedJobs.length > 0) {
    for (const job of pendingCompletedJobs) {
      markers.push({
        limitTimeMs: nowMs,
        scaleName: job.scaleName,
        cycleEndMs: job.cycleEndMs,
        impossible: false,
      });
    }
  }

  const overflowJobs = [];
  // Unactivated jobs keep creation order; still-active heap jobs come after
  // them ordered by the legacy (deadline ascending, reverse creation) rule.
  const remainingJobs = jobEntries
    .filter((entry) => !entry.activated && entry.job.amountMs > 0)
    .map((entry) => entry.job);
  const remainingActiveEntries = heap.filter((entry) => entry.job.amountMs > 0);
  remainingActiveEntries.sort(heapLess);
  const remainingAll = remainingJobs.concat(remainingActiveEntries.map((entry) => entry.job));

  const taskOverflows = {};
  for (const job of remainingAll) {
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
  const workable = getWorkableTimeBetween(nowMs, end, agendaData);
  // For a single scale the simulation schedules one job per task for the
  // current cycle (elapsed counts only there and nothing can cover it yet),
  // and free time is workable capacity minus the sum of those deficits.
  if (!(Number(scale.duration) > 0)) return workable;
  let required = 0;
  for (const task of Object.values(tasks || {})) {
    const goal = getProgressGoal(task, scale.id) * 1000;
    const elapsedSeconds = getElapsed ? getElapsed(task, scale.id) : getProgressElapsed(task, scale.id);
    const deficit = goal - elapsedSeconds * 1000;
    if (deficit > 0) required += deficit;
  }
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
