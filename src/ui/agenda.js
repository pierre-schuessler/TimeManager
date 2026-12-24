// Agenda grid: day columns over 96 quarter-hour rows, busy/work drag
// modes, day shifting, and the current-time line. Storage is day-
// partitioned through the store hub (agendaDays), never a flat map.

import { app, tasksMap, scalesMap, statisticsMap, sortedTasks } from "./context.js";
import { escapeHtml } from "../core/tasks.js";
import {
  addCalendarDays,
  getCalendarDayStart,
  getCalendarDurationEnd,
  getLocalYYYYMMDD,
  getSafeIsoString,
} from "../core/dates.js";
import { formatDuration, formatDurationInput, readDurationInput, attachDurationInputGuards } from "../core/duration.js";
import {
  dayKeyForDate,
  slotKeyForIso,
  flattenAgendaDays,
  simulateWorkAllocation,
} from "../core/agenda.js";
import { isRealProgressStat } from "../core/stats.js";
import { layoutDayEvents, subtaskDueEvents, SUBTASK_DUE_EVENT_PREFIX } from "../core/events.js";
import {
  attachDateInput,
  attachTimeField,
  combineDateAndTime,
  dateInputHtml,
  formatDateDDMMYYYY,
  formatTimeHHMM,
  parseDateInput,
  readTimeSelector,
  timeFieldHtml,
} from "./inputs.js";
import { showModal, closeModal, Tooltip } from "./modal.js";
import { updateTimeScalesRender } from "./scales.js";
import { getAgendaMinDays, getAgendaWeekStart } from "./theme.js";

const SLOT_SECONDS = 15 * 60;
const EVENT_ZONE_START = 0.5;
const EVENT_ZONE_COMPACT = `${EVENT_ZONE_START * 100}%`;
const EVENT_BAR_WIDTH = 14;
const EVENT_DAY_BAR_HEIGHT = 20;
const EVENT_DAY_BAR_GAP = 2;

function earliestScaleStartMs() {
  const starts = Object.values(scalesMap()).map((s) => new Date(s.start).getTime()).filter(Number.isFinite);
  return starts.length ? Math.min(...starts) : Date.now();
}

function visibleDayKeys() {
  const longest = Object.values(scalesMap()).reduce((max, s) => Math.max(max, Number(s.duration) || 0), 0);
  const dayCount = Math.max(getAgendaMinDays(), longest || 1);
  const baseDate = addCalendarDays(getCalendarDayStart(new Date(earliestScaleStartMs())), app.agendaOffsetDays || 0);
  const keys = [];
  for (let j = 0; j < dayCount; j++) keys.push(dayKeyForDate(addCalendarDays(baseDate, j)));
  return { baseDate, keys };
}

async function ensureVisibleDays(keys) {
  if (!app.store) return;
  await Promise.all(keys.map((key) => app.store.ensureAgendaDay(key)));
}

function flatLoadedAgenda() {
  const days = app.store?.getState?.()?.agendaDays;
  return days ? flattenAgendaDays(days) : {};
}

function loadedEvents() {
  return app.store?.getState?.()?.events || {};
}

// Stored events plus virtual full-day entries for subtask deadlines. Returns
// the merged map for layout and a lookup from event id to the parent task so
// clicks can open the focused task instead of the event editor.
function agendaDisplayEvents() {
  const stored = loadedEvents();
  const events = { ...stored };
  const dueTaskByEventId = {};
  for (const [id, event] of Object.entries(subtaskDueEvents(tasksMap()))) {
    let finalId = id;
    let suffix = 1;
    while (Object.prototype.hasOwnProperty.call(stored, finalId)) finalId = `${id}#${suffix++}`;
    events[finalId] = finalId === id ? event : { ...event, id: finalId };
    dueTaskByEventId[finalId] = event.taskId;
  }
  return { events, dueTaskByEventId };
}

const getCellBgStyles = (busy, totalSecondsWorked, requiredMs = 0, compactLeft = false) => {
  const hasWork = totalSecondsWorked > 0;
  const percent = hasWork ? Math.min(1, totalSecondsWorked / 900) : 0;
  const requiredPercent = Math.min(100, Math.max(0, (requiredMs / 900000) * 100));
  const greenColor = `rgb(76, 255, 80)`;
  const requiredColor = `hsla(30, 100%, 50%, 0.51)`;
  // When a calendar event overlays the cell, keep busy/work visuals in the
  // left half so they stay readable beside (not under) the opaque event block.
  const area = (layer) => (compactLeft ? `${layer} left top / ${EVENT_ZONE_COMPACT} 100% no-repeat` : layer);
  const requiredBackground = requiredPercent > 0
    ? area(`linear-gradient(to top, ${requiredColor} 0%, ${requiredColor} ${requiredPercent}%, transparent ${requiredPercent}%, transparent 100%)`)
    : "";
  if (busy && hasWork) {
    const workPercentage = percent * 100;
    const sidePercentage = (100 - workPercentage) / 2;
    const stripes = area(`repeating-linear-gradient(45deg, rgba(240, 128, 128, 0.8) 0px, rgba(240, 128, 128, 0.8) 8px, transparent 8px, transparent 16px)`);
    const workLayer = area(`linear-gradient(90deg, lightcoral 0%, lightcoral ${sidePercentage}%, ${greenColor} ${sidePercentage}%, ${greenColor} ${sidePercentage + workPercentage}%, lightcoral ${sidePercentage + workPercentage}%, lightcoral 100%)`);
    return {
      background: `${stripes}, ${workLayer}`,
      backgroundColor: "",
    };
  }
  if (busy) {
    if (compactLeft) {
      return {
        background: area("linear-gradient(90deg, lightcoral 0%, lightcoral 100%)"),
        backgroundColor: "transparent",
      };
    }
    return { background: "", backgroundColor: "lightcoral" };
  }
  if (hasWork) {
    const workBackground = area(`linear-gradient(90deg, transparent 0%, transparent calc(50% - ${percent * 50}%), ${greenColor} calc(50% - ${percent * 50}%), ${greenColor} calc(50% + ${percent * 50}%), transparent calc(50% + ${percent * 50}%), transparent 100%)`);
    return { background: requiredBackground ? `${requiredBackground}, ${workBackground}` : workBackground, backgroundColor: "transparent" };
  }
  return { background: requiredBackground, backgroundColor: "transparent" };
};

function getPastRequiredSlots(agendaData, overflowJobs) {
  const nowMs = Date.now();
  const pastRequiredSlotMs = new Map();
  if (!overflowJobs || overflowJobs.length === 0) return pastRequiredSlotMs;
  let activeJobs = overflowJobs.map((job) => ({ ...job }));
  let timeMarker = nowMs;
  const earliestCycleStart = Math.min(...activeJobs.map((j) => j.cycleStartMs));
  while (timeMarker > earliestCycleStart && activeJobs.length > 0) {
    const markerDate = new Date(timeMarker);
    const minutes = Math.floor(markerDate.getMinutes() / 15) * 15;
    const slotStart = new Date(markerDate.getFullYear(), markerDate.getMonth(), markerDate.getDate(), markerDate.getHours(), minutes, 0, 0);
    const slotStartTime = slotStart.getTime();
    if (timeMarker === slotStartTime) { timeMarker -= 1; continue; }
    const slotEndTime = timeMarker;
    const timeInThisSlot = slotEndTime - Math.max(slotStartTime, earliestCycleStart);
    activeJobs = activeJobs.filter((job) => job.cycleStartMs < slotEndTime);
    if (activeJobs.length === 0) break;
    const currentSlotIso = getSafeIsoString(slotStart);
    const agendaItem = agendaData[currentSlotIso];
    const isBusy = agendaItem ? agendaItem.busy : false;
    let workedInSlotMs = 0;
    if (agendaItem && agendaItem.tasksWorked) {
      workedInSlotMs = Object.values(agendaItem.tasksWorked).reduce((sum, val) => sum + val, 0) * 1000;
    }
    if (!isBusy) {
      let capacity = Math.max(0, timeInThisSlot - workedInSlotMs);
      let allocatedInSlot = 0;
      while (capacity > 0 && activeJobs.length > 0) {
        const primaryJob = activeJobs[0];
        const alloc = Math.min(capacity, primaryJob.amountMs);
        primaryJob.amountMs -= alloc;
        capacity -= alloc;
        allocatedInSlot += alloc;
        activeJobs = activeJobs.filter((j) => j.amountMs > 0);
      }
      if (allocatedInSlot > 0) pastRequiredSlotMs.set(currentSlotIso, allocatedInSlot);
    }
    timeMarker -= timeInThisSlot;
  }
  return pastRequiredSlotMs;
}

function updateCurrentTimeLine(agendaData = null) {
  const container = document.getElementById("root-agenda");
  const table = document.getElementById("agenda-table");
  if (!container || !table) return;
  // Background refreshes (the 1s line interval, etc.) must keep an active
  // brush preview visible instead of repainting from stored agenda data.
  const flat = agendaData || app.previewAgenda || flatLoadedAgenda();

  let line = document.getElementById("current-time-line");
  if (!line) {
    line = document.createElement("div");
    line.id = "current-time-line";
    line.title = "Current time";
    line.setAttribute("aria-label", "Current time line");
    line.style.position = "absolute";
    line.style.height = "2px";
    line.style.backgroundColor = "#ff4d4d";
    line.style.pointerEvents = "auto";
    line.style.zIndex = "50";
    line.style.cursor = "help";
    line.innerHTML = '<div style="width: 8px; height: 8px; background: #ff4d4d; border-radius: 50%; position: absolute; top: -3px; left: -4px;"></div>';
    container.style.position = "relative";
    container.appendChild(line);
  }

  const now = new Date();
  const todayStr = now.toDateString();
  const slotIndex = now.getHours() * 4 + Math.floor(now.getMinutes() / 15);
  const row = table.rows?.[slotIndex + 1];
  if (row) {
    const percentDown = (now.getMinutes() % 15) / 15;
    const exactY = table.offsetTop + row.offsetTop + (row.offsetHeight * percentDown);
    let targetCell = null;
    for (let i = 1; i < row.cells.length; i++) {
      const cellIso = row.cells[i].dataset.iso;
      if (cellIso && new Date(cellIso).toDateString() === todayStr) { targetCell = row.cells[i]; break; }
    }
    if (targetCell) {
      line.style.display = "block";
      line.style.top = exactY + "px";
      line.style.left = (table.offsetLeft + targetCell.offsetLeft) + "px";
      line.style.width = targetCell.offsetWidth + "px";
    } else {
      line.style.display = "none";
    }
  } else {
    line.style.display = "none";
  }

  const firstAgendaCell = table.querySelector?.("[data-iso]");
  if (!firstAgendaCell) return;
  const agendaStartDate = getCalendarDayStart(new Date(firstAgendaCell.dataset.iso));
  const agendaDaysCount = table.querySelectorAll(".agenda-date-header").length;
  const agendaEndMs = getCalendarDurationEnd(agendaStartDate, agendaDaysCount);

  const simResult = simulateWorkAllocation({ tasks: tasksMap(), timeScales: scalesMap(), agendaData: flat, horizonMs: agendaEndMs });
  const pastResult = getPastRequiredSlots(flat, simResult.overflowJobs);
  pastResult.forEach((val, key) => simResult.requiredSlotMs.set(key, val));
  app.currentRequiredSlots = simResult.requiredSlotMs;

  container.querySelectorAll(".agenda-cell").forEach((cell) => {
    const iso = cell.dataset.iso;
    const item = flat[iso];
    const busy = item ? item.busy : false;
    const totalSecondsWorked = item?.tasksWorked
      ? Object.values(item.tasksWorked).reduce((sum, v) => sum + v, 0)
      : 0;
    const bg = getCellBgStyles(
      busy,
      totalSecondsWorked,
      simResult.requiredSlotMs.get(iso) || 0,
      cell.dataset.eventCovered === "1",
    );
    if (cell.style.background !== bg.background) cell.style.background = bg.background;
    if (cell.style.backgroundColor !== bg.backgroundColor) cell.style.backgroundColor = bg.backgroundColor;
  });

  // Free-time limit lines (visual only).
  const renderedLineKeys = new Set();
  const markersByDate = {};
  simResult.markers.forEach((marker) => {
    const dateKey = getLocalYYYYMMDD(new Date(marker.limitTimeMs));
    if (!markersByDate[dateKey]) {
      markersByDate[dateKey] = {
        limitTimeMs: marker.limitTimeMs,
        scaleNames: new Set([marker.scaleName]),
        cycleEndDates: new Set([getLocalYYYYMMDD(new Date(marker.cycleEndMs))]),
        impossible: marker.impossible,
      };
    } else {
      const current = markersByDate[dateKey];
      current.limitTimeMs = Math.min(current.limitTimeMs, marker.limitTimeMs);
      current.scaleNames.add(marker.scaleName);
      current.cycleEndDates.add(getLocalYYYYMMDD(new Date(marker.cycleEndMs)));
      current.impossible = current.impossible || marker.impossible;
    }
  });

  const renderLine = (names, zeroTimeMs, endDates, impossible) => {
    if (!zeroTimeMs || zeroTimeMs < agendaStartDate.getTime() || zeroTimeMs >= agendaEndMs) return;
    const zRow = table.rows?.[new Date(zeroTimeMs).getHours() * 4 + Math.floor(new Date(zeroTimeMs).getMinutes() / 15) + 1];
    if (!zRow) return;
    const percentDown = (new Date(zeroTimeMs).getMinutes() % 15) / 15;
    const exactY = table.offsetTop + zRow.offsetTop + (zRow.offsetHeight * percentDown);
    const zeroDateStr = new Date(zeroTimeMs).toDateString();
    const targetCell = [...zRow.cells].slice(1).find((cell) => {
      const cellIso = cell.dataset.iso;
      return cellIso && new Date(cellIso).toDateString() === zeroDateStr;
    });
    if (!targetCell) return;
    const d = new Date(zeroTimeMs);
    const lineKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    renderedLineKeys.add(lineKey);
    let zeroLine = container.querySelector(`[data-free-time-key="${lineKey}"]`);
    if (!zeroLine) {
      zeroLine = document.createElement("div");
      zeroLine.className = "zero-free-time-line";
      zeroLine.dataset.freeTimeKey = lineKey;
      zeroLine.style.position = "absolute";
      zeroLine.style.height = "2px";
      zeroLine.style.backgroundColor = "#ff9800";
      zeroLine.style.pointerEvents = "auto";
      zeroLine.style.zIndex = "49";
      zeroLine.style.cursor = "help";
      container.appendChild(zeroLine);
    }
    zeroLine.dataset.scaleNames = names.join("|");
    zeroLine.dataset.deadlineDates = endDates.join("|");
    zeroLine.dataset.limitTimeMs = String(zeroTimeMs);
    zeroLine.classList.toggle("impossible-free-time-line", impossible);
    zeroLine.dataset.impossible = String(impossible);
    const scaleLabel = names.join(" and ");
    const deadlineLabel = endDates.join(", ");
    zeroLine.title = impossible
      ? `Impossible combined free-time limit for ${scaleLabel}. Required work will not fit before the applicable deadline${endDates.length > 1 ? "s" : ""} (${deadlineLabel}).`
      : `Combined free-time limit for ${scaleLabel} — start working here to reach the goals by ${deadlineLabel}.`;
    zeroLine.setAttribute("aria-label", impossible
      ? `Impossible combined free-time limit for ${scaleLabel}`
      : `Combined free-time limit for ${scaleLabel}`);
    zeroLine.style.top = exactY + "px";
    zeroLine.style.left = (table.offsetLeft + targetCell.offsetLeft) + "px";
    zeroLine.style.width = targetCell.offsetWidth + "px";
  };

  Object.values(markersByDate).forEach((marker) => {
    renderLine(
      [...marker.scaleNames],
      marker.limitTimeMs,
      [...marker.cycleEndDates].map((date) => new Date(date).toLocaleDateString("en-GB")),
      marker.impossible,
    );
  });
  container.querySelectorAll(".zero-free-time-line").forEach((el) => {
    if (!renderedLineKeys.has(el.dataset.freeTimeKey)) el.remove();
  });
  positionAgendaEvents();
}

function attachAgendaSlotTooltipHandlers() {
  document.querySelectorAll(".agenda-cell").forEach((cell) => {
    Tooltip.bind(cell, (el) => {
      const iso = el.dataset.iso;
      const item = flatLoadedAgenda()[iso] || { tasksWorked: {} };
      const worked = Object.entries(item.tasksWorked || {}).sort((a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0));
      const total = worked.reduce((sum, [, s]) => sum + (Number(s) || 0), 0);
      if (total <= 0) return null;
      const slotLabel = new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
      const rows = worked.map(([taskId, seconds]) => {
        const task = tasksMap()[taskId];
        const pct = Math.min(100, ((Number(seconds) || 0) / SLOT_SECONDS) * 100);
        return `
          <div class="tt-task-row" style="margin-bottom: 2px;">
            <span style="font-weight: 500; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(task ? task.name : "Unknown job")}</span>
            <span style="color: #666;">${formatDuration((Number(seconds) || 0) * 1000)} · ${pct.toFixed(1)}%</span>
          </div>
          <div class="tt-progress-bar" style="margin: 0 0 10px 0;">
            <div class="tt-progress-fill" style="width: ${pct}%; background-color: hsl(${(pct / 100) * 120}, 100%, 45%);"></div>
          </div>`;
      }).join("");
      const totalPct = Math.min(100, (total / SLOT_SECONDS) * 100);
      return `
        <div style="font-weight: bold; font-size: 1.05em; margin-bottom: 8px; border-bottom: 1px solid #eee; padding-bottom: 6px;">${slotLabel}</div>
        <div class="tt-task-row" style="font-weight: bold; margin-bottom: 8px;">
          <span>Work done</span>
          <span>${formatDuration(total * 1000)} · ${totalPct.toFixed(1)}%</span>
        </div>
        <div class="tt-progress-bar" style="margin-bottom: 12px; height: 10px;">
          <div class="tt-progress-fill" style="width: ${totalPct}%; background-color: hsl(${(totalPct / 100) * 120}, 100%, 45%);"></div>
        </div>
        ${rows}`;
    });
  });
}

function isSameCalendarDay(a, b) {
  return a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
}

function formatEventRange(startMs, endMs) {
  const start = new Date(startMs);
  const end = new Date(endMs);
  const dateOptions = { weekday: "short", day: "2-digit", month: "short", year: "numeric" };
  const timeOptions = { hour: "2-digit", minute: "2-digit" };
  const startDate = start.toLocaleDateString("en-GB", dateOptions);
  const startTime = start.toLocaleTimeString("en-GB", timeOptions);
  const endTime = end.toLocaleTimeString("en-GB", timeOptions);
  if (start.toDateString() === end.toDateString()) {
    return `${startDate}, ${startTime} – ${endTime}`;
  }
  const endDate = end.toLocaleDateString("en-GB", dateOptions);
  return `${startDate}, ${startTime} → ${endDate}, ${endTime}`;
}

function eventSegmentMeta(segment, dayStartMs) {
  const dayEndMs = addCalendarDays(new Date(dayStartMs), 1).getTime();
  const timeOptions = { hour: "2-digit", minute: "2-digit" };
  const startLabel = segment.continuesBefore || segment.startMs <= dayStartMs
    ? "00:00"
    : new Date(segment.startMs).toLocaleTimeString("en-GB", timeOptions);
  const endLabel = segment.continuesAfter || segment.endMs >= dayEndMs
    ? "24:00"
    : new Date(segment.endMs).toLocaleTimeString("en-GB", timeOptions);
  const event = segment.event;
  const isDeadlineEntry = typeof event.id === "string" && event.id.startsWith(SUBTASK_DUE_EVENT_PREFIX);
  const parts = [event.allDay === true
    ? (isDeadlineEntry ? "" : "All day")
    : `${segment.continuesBefore ? "← " : ""}${startLabel}–${endLabel}${segment.continuesAfter ? " →" : ""}`].filter(Boolean);
  const task = event.taskId ? tasksMap()[event.taskId] : null;
  if (task) {
    const subtask = event.subtaskId ? task.subtasks?.[event.subtaskId] : null;
    parts.push(subtask ? `${task.name} › ${subtask.name}` : task.name);
  }
  return parts.join(" · ");
}

function formatTooltipWhen(startMs, endMs, allDay, isDeadline = false) {
  const start = new Date(startMs);
  const end = new Date(endMs);
  const dateOptions = { weekday: "short", day: "2-digit", month: "short", year: "numeric" };
  const timeOptions = { hour: "2-digit", minute: "2-digit" };
  const startDate = start.toLocaleDateString("en-GB", dateOptions);
  if (allDay) {
    const lastDay = addCalendarDays(end, -1);
    const dates = isSameCalendarDay(start, lastDay)
      ? startDate
      : `${startDate} → ${lastDay.toLocaleDateString("en-GB", dateOptions)}`;
    return isDeadline ? dates : `All day · ${dates}`;
  }
  const startTime = start.toLocaleTimeString("en-GB", timeOptions);
  const endTime = end.toLocaleTimeString("en-GB", timeOptions);
  if (isSameCalendarDay(start, end)) {
    return `${startDate}, ${startTime} – ${endTime}`;
  }
  const endDate = end.toLocaleDateString("en-GB", dateOptions);
  return `${startDate}, ${startTime} → ${endDate}, ${endTime}`;
}

function buildEventTooltip(event) {
  const task = event.taskId ? tasksMap()[event.taskId] : null;
  const subtask = task?.subtasks?.[event.subtaskId] || null;
  const startMs = new Date(event.start).getTime();
  const endMs = new Date(event.end).getTime();
  const allDay = event.allDay === true;
  const isDeadline = typeof event.id === "string" && event.id.startsWith(SUBTASK_DUE_EVENT_PREFIX);
  const displayEnd = allDay ? addCalendarDays(new Date(endMs), -1) : new Date(endMs);
  const oneDay = isSameCalendarDay(new Date(startMs), displayEnd);
  const parts = [
    `<div class="tt-event-title">${escapeHtml(event.title)}</div>`,
    `<div class="tt-event-row tt-event-when">${escapeHtml(formatTooltipWhen(startMs, endMs, allDay, isDeadline))}</div>`,
  ];
  if (!oneDay) {
    parts.push(`<div class="tt-event-row tt-event-duration">${escapeHtml(formatDuration(endMs - startMs))}</div>`);
  }
  if (task) {
    const taskLabel = subtask ? `${task.name} › ${subtask.name}` : task.name;
    parts.push(`<div class="tt-event-row tt-event-task">${escapeHtml(taskLabel)}</div>`);
  }
  if (typeof event.notes === "string" && event.notes.trim()) {
    const notes = escapeHtml(event.notes).replace(/\n/g, "<br>");
    parts.push(`<div class="tt-event-notes">${notes}</div>`);
  }
  return parts.join("");
}

function yForDayMinute(table, minute) {
  const clamped = Math.max(0, Math.min(1440, minute));
  const slotIndex = Math.min(95, Math.floor(clamped / 15));
  const row = table.rows?.[slotIndex + 1];
  if (!row) return 0;
  const fraction = (clamped - slotIndex * 15) / 15;
  return (table.offsetTop || 0) + (row.offsetTop || 0) + (row.offsetHeight || 0) * fraction;
}

function positionAgendaEvents() {
  const table = document.getElementById("agenda-table");
  const layer = document.getElementById("agenda-events-layer");
  if (!table || !layer) return;
  const buttons = layer.querySelectorAll(".agenda-event");
  if (!buttons.length) return;
  const firstDataRow = table.rows?.[1];
  const tableLeft = table.offsetLeft || 0;
  buttons.forEach((button) => {
    const dayIndex = Number(button.dataset.dayIndex);
    const dayCell = firstDataRow?.cells?.[dayIndex + 1];
    if (!dayCell) return;
    const dayStartMs = Number(button.dataset.dayStartMs);
    const startMs = Number(button.dataset.startMs);
    const endMs = Number(button.dataset.endMs);
    if (![dayStartMs, startMs, endMs].every(Number.isFinite)) return;
    const lane = Math.max(0, Number(button.dataset.lane) || 0);
    const laneCount = Math.max(1, Number(button.dataset.laneCount) || 1);
    const isAllDay = button.classList.contains("agenda-event--allday");
    const isBar = button.classList.contains("agenda-event--bar");
    const dayLeft = tableLeft + (dayCell.offsetLeft || 0);
    const dayWidth = dayCell.offsetWidth || 0;
    if (isAllDay) {
      const top = yForDayMinute(table, 0) + 1 + lane * (EVENT_DAY_BAR_HEIGHT + EVENT_DAY_BAR_GAP);
      button.style.left = `${dayLeft + 2}px`;
      button.style.width = `${Math.max(0, dayWidth - 4)}px`;
      button.style.top = `${top}px`;
      button.style.height = `${EVENT_DAY_BAR_HEIGHT}px`;
      return;
    }
    const zoneLeft = dayLeft + dayWidth * EVENT_ZONE_START;
    const zoneWidth = dayWidth * (1 - EVENT_ZONE_START);
    const fullLeft = zoneLeft + 1;
    const fullWidth = Math.max(0, zoneWidth - 2);
    const top = yForDayMinute(table, (startMs - dayStartMs) / 60000);
    const bottom = yForDayMinute(table, (endMs - dayStartMs) / 60000);
    if (isBar) {
      const barWidth = Math.min(EVENT_BAR_WIDTH, laneCount > 0 ? zoneWidth / laneCount : zoneWidth);
      button.style.left = `${zoneLeft + lane * barWidth + 1}px`;
      button.style.width = `${Math.max(2, barWidth - 2)}px`;
      button.style.setProperty("--event-expand-left", `${fullLeft}px`);
      button.style.setProperty("--event-expand-width", `${fullWidth}px`);
    } else {
      button.style.left = `${fullLeft}px`;
      button.style.width = `${fullWidth}px`;
    }
    button.style.top = `${top + 1}px`;
    button.style.height = `${Math.max(0, bottom - top - 2)}px`;
  });
}

function renderAgendaEvents(dayLayouts, dueTaskByEventId = {}) {
  const container = document.getElementById("root-agenda");
  if (!container) return;
  let layer = document.getElementById("agenda-events-layer");
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "agenda-events-layer";
    container.appendChild(layer);
  }
  layer.innerHTML = "";
  dayLayouts.forEach(({ dayIndex, dayStartMs, segments }) => {
    const multipleEvents = segments.filter((segment) => segment.event.allDay !== true).length > 1;
    segments.forEach((segment) => {
      const { event } = segment;
      const isAllDay = event.allDay === true;
      const button = document.createElement("button");
      button.type = "button";
      const classes = ["agenda-event"];
      if (isAllDay) classes.push("agenda-event--allday");
      else if (multipleEvents) classes.push("agenda-event--bar");
      if (segment.continuesBefore) classes.push("continues-before");
      if (segment.continuesAfter) classes.push("continues-after");
      if (!isAllDay && segment.endMs - segment.startMs < 30 * 60 * 1000) classes.push("agenda-event-short");
      const dueTaskId = dueTaskByEventId[event.id];
      if (dueTaskId) classes.push("agenda-event--due");
      button.className = classes.join(" ");
      button.dataset.eventId = event.id;
      if (dueTaskId) button.dataset.dueTaskId = dueTaskId;
      button.dataset.allDay = isAllDay ? "1" : "0";
      button.dataset.eventBar = !isAllDay && multipleEvents ? "1" : "0";
      button.dataset.dayIndex = String(dayIndex);
      button.dataset.dayStartMs = String(dayStartMs);
      button.dataset.startMs = String(segment.startMs);
      button.dataset.endMs = String(segment.endMs);
      button.dataset.lane = String(segment.lane || 0);
      button.dataset.laneCount = String(segment.laneCount || 1);
      const meta = eventSegmentMeta(segment, dayStartMs);
      button.innerHTML = `<span class="agenda-event-title">${escapeHtml(event.title)}</span><span class="agenda-event-meta">${escapeHtml(meta)}</span>`;
      const startMs = new Date(event.start).getTime();
      const endMs = new Date(event.end).getTime();
      button.setAttribute(
        "aria-label",
        `${event.title}, ${formatEventRange(startMs, endMs)}`,
      );
      layer.appendChild(button);
      Tooltip.bind(button, () => buildEventTooltip(event));
    });
  });
  positionAgendaEvents();
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => positionAgendaEvents());
  }
}

function eventTaskPickerHtml(tasks, selectedTaskId) {
  if (!tasks.length) return `<div class="event-picker-empty">No tasks yet</div>`;
  return tasks.map((task) => {
    const selected = task.id === selectedTaskId;
    return `<button type="button" class="event-picker-item${selected ? " selected" : ""}" data-task-id="${escapeHtml(task.id)}" role="option" aria-selected="${selected}">${escapeHtml(task.name || "Untitled task")}</button>`;
  }).join("");
}

function eventSubtaskPickerHtml(task, selectedSubtaskId) {
  if (!task) return `<div class="event-picker-empty">Choose a task first</div>`;
  const subtasks = Object.values(task.subtasks || {});
  if (!subtasks.length) return `<div class="event-picker-empty">No subtasks</div>`;
  const selectedId = subtasks.some((sub) => sub.id === selectedSubtaskId) ? selectedSubtaskId : "";
  return subtasks.map((sub) => {
    const selected = sub.id === selectedId;
    return `<button type="button" class="event-picker-item${selected ? " selected" : ""}" data-subtask-id="${escapeHtml(sub.id)}" role="option" aria-selected="${selected}">${escapeHtml(sub.name || "Untitled subtask")}</button>`;
  }).join("");
}

function openEventModal(existing = null, prefill = null) {
  const now = new Date();
  const defaultStart = new Date(now);
  defaultStart.setSeconds(0, 0);
  defaultStart.setMinutes(Math.ceil(defaultStart.getMinutes() / 30) * 30, 0, 0);
  const rawStart = existing ? new Date(existing.start) : prefill?.start ? new Date(prefill.start) : defaultStart;
  const startDate = Number.isFinite(rawStart.getTime()) ? rawStart : defaultStart;
  const rawEnd = existing ? new Date(existing.end) : prefill?.end ? new Date(prefill.end) : new Date(startDate.getTime() + 60 * 60 * 1000);
  const endDate = Number.isFinite(rawEnd.getTime()) ? rawEnd : new Date(startDate.getTime() + 60 * 60 * 1000);
  const allDay = existing?.allDay === true || prefill?.allDay === true;
  // Full-day events store an exclusive next-midnight end; the modal shows the
  // inclusive last day instead.
  const endDisplayDate = allDay ? addCalendarDays(endDate, -1) : endDate;
  const multiDay = allDay
    ? !isSameCalendarDay(startDate, endDisplayDate)
    : !isSameCalendarDay(startDate, endDate);
  const startTimeDisplay = allDay ? "00:00" : formatTimeHHMM(startDate);
  const endTimeDisplay = allDay ? "23:59" : formatTimeHHMM(endDate);

  const tasks = sortedTasks();
  let selectedTaskId = existing?.taskId && tasksMap()[existing.taskId] ? existing.taskId : "";
  let selectedSubtaskId = selectedTaskId && existing?.subtaskId && tasksMap()[selectedTaskId]?.subtasks?.[existing.subtaskId]
    ? existing.subtaskId
    : "";
  const initialTask = selectedTaskId ? tasksMap()[selectedTaskId] : null;

  const bodyHtml = `
    <div class="form-group">
      <label for="event-title">Title <span style="color:red">*</span></label>
      <input type="text" id="event-title" value="${escapeHtml(existing?.title || "")}" placeholder="e.g. Dentist appointment">
    </div>
    <div class="form-group event-schedule-group">
      <div class="event-schedule-toggles" role="group" aria-label="Event options">
        <div class="event-full-day-group">
          <button type="button" class="event-toggle-btn${allDay ? " selected" : ""}" id="event-full-day" aria-pressed="${allDay}">Full day</button>
        </div>
        <div class="event-multiday-group">
          <button type="button" class="event-toggle-btn${multiDay ? " selected" : ""}" id="event-multiday" aria-pressed="${multiDay}">Ends on another day</button>
        </div>
      </div>
      <div class="event-date-row${multiDay || allDay ? " event-date-row--range" : ""}">
        <div class="event-start-date-field">
          <label for="event-start-date"><span class="event-start-date-label">${multiDay || allDay ? "Start date" : "Date"}</span> <span style="color:red">*</span></label>
          ${dateInputHtml({ id: "event-start-date", date: startDate, ariaLabel: "Start date (DD/MM/YYYY)" })}
        </div>
        <div class="event-end-date-field" id="event-end-date-field"${multiDay || allDay ? "" : ' aria-hidden="true" inert'}>
          <label for="event-end-date">End date <span style="color:red">*</span></label>
          ${dateInputHtml({ id: "event-end-date", date: endDisplayDate, ariaLabel: "End date (DD/MM/YYYY)" })}
        </div>
      </div>
    </div>
    <div class="form-group event-time-group">
      <div class="event-time-row">
        ${timeFieldHtml({ id: "event-start-time", value: startTimeDisplay, label: "Start time" })}
        <div class="event-time-bridge">
          <span class="event-time-bridge-line" aria-hidden="true"></span>
          <div class="event-duration-preview" id="event-duration-preview" aria-live="polite"></div>
          <span class="event-time-bridge-line" aria-hidden="true"></span>
        </div>
        ${timeFieldHtml({ id: "event-end-time", value: endTimeDisplay, label: "End time" })}
      </div>
    </div>
    <div class="form-group event-link-group">
      <div class="event-link-picker">
        <div class="event-picker-column">
          <span class="event-picker-heading">Task <span class="event-optional">(optional)</span></span>
          <div class="event-picker-list" id="event-task-list" role="listbox" aria-label="Link to task">${eventTaskPickerHtml(tasks, selectedTaskId)}</div>
        </div>
        <div class="event-picker-column">
          <span class="event-picker-heading event-picker-heading--spacer" aria-hidden="true">&nbsp;</span>
          <div class="event-picker-list" id="event-subtask-list" role="listbox" aria-label="Link to subtask">${eventSubtaskPickerHtml(initialTask, selectedSubtaskId)}</div>
        </div>
      </div>
    </div>
    <div class="form-group">
      <label for="event-notes">Notes</label>
      <textarea id="event-notes" rows="3" placeholder="Optional details">${escapeHtml(existing?.notes || "")}</textarea>
    </div>
    <div class="form-group event-warning" id="event-warning-field" style="display:none;">
      <p style="color: red; margin: 0;" id="event-warning"></p>
    </div>`;

  const extraButtonsHtml = existing
    ? `<button type="button" class="btn btn-danger" id="delete-button" style="margin-right: 5px;">Delete</button>`
    : "";

  showModal({
    title: existing ? "Edit Event" : "New Event",
    bodyHtml,
    submitLabel: existing ? "Save Changes" : "Create Event",
    extraButtonsHtml,
    onSubmit: async () => {
      const warn = (message) => {
        const warning = document.getElementById("event-warning");
        const field = document.getElementById("event-warning-field");
        if (warning) warning.innerText = message;
        if (field) field.style.display = "block";
      };
      const title = (document.getElementById("event-title")?.value || "").trim();
      if (!title) { warn("Please enter a title."); return; }
      const startDateValue = document.getElementById("event-start-date")?.value || "";
      const fullDay = document.getElementById("event-full-day")?.getAttribute("aria-pressed") === "true";
      const holdsAnotherDay = document.getElementById("event-multiday")?.getAttribute("aria-pressed") === "true";
      const endDateValue = fullDay || holdsAnotherDay
        ? (document.getElementById("event-end-date")?.value || "")
        : startDateValue;
      let startDateObj;
      let endDateObj;
      if (fullDay) {
        const startDay = parseDateInput(startDateValue);
        const endDay = parseDateInput(endDateValue);
        if (!startDay || !endDay) {
          warn("Please enter valid dates (DD/MM/YYYY).");
          return;
        }
        if (endDay.getTime() < startDay.getTime()) {
          warn("End date must be on or after the start date.");
          return;
        }
        startDateObj = startDay;
        endDateObj = addCalendarDays(endDay, 1);
      } else {
        const startTimeValue = readTimeSelector("event-start-time");
        const endTimeValue = readTimeSelector("event-end-time");
        startDateObj = combineDateAndTime(parseDateInput(startDateValue), startTimeValue);
        endDateObj = combineDateAndTime(parseDateInput(endDateValue), endTimeValue);
        if (!startDateObj || !endDateObj) {
          warn("Please enter valid dates (DD/MM/YYYY) and times.");
          return;
        }
        if (endDateObj.getTime() <= startDateObj.getTime()) {
          warn("End time must be after the start time.");
          return;
        }
      }
      const task = selectedTaskId ? tasksMap()[selectedTaskId] : null;
      const taskId = task ? task.id : null;
      const subtaskId = taskId && selectedSubtaskId && task.subtasks?.[selectedSubtaskId] ? selectedSubtaskId : null;
      const notes = document.getElementById("event-notes")?.value || "";
      const timestamp = getSafeIsoString(new Date());
      const event = {
        id: existing?.id || crypto.randomUUID(),
        title,
        start: getSafeIsoString(startDateObj),
        end: getSafeIsoString(endDateObj),
        taskId,
        subtaskId,
        notes,
        createdAt: existing?.createdAt || timestamp,
        updatedAt: timestamp,
      };
      if (fullDay) event.allDay = true;
      await app.store.saveEvent(event);
      closeModal("modal");
      await renderAgenda();
    },
    onOpen: () => {
      const taskList = document.getElementById("event-task-list");
      const subtaskList = document.getElementById("event-subtask-list");
      const renderTaskPicker = () => {
        if (taskList) taskList.innerHTML = eventTaskPickerHtml(tasks, selectedTaskId);
      };
      const renderSubtaskPicker = () => {
        if (!subtaskList) return;
        const task = selectedTaskId ? tasksMap()[selectedTaskId] : null;
        subtaskList.innerHTML = eventSubtaskPickerHtml(task, selectedSubtaskId);
      };
      taskList?.addEventListener("click", (event) => {
        const item = event.target?.closest?.(".event-picker-item");
        if (!item) return;
        const nextTaskId = item.dataset.taskId || "";
        if (nextTaskId === selectedTaskId) {
          selectedTaskId = "";
          selectedSubtaskId = "";
        } else {
          if (nextTaskId !== selectedTaskId) selectedSubtaskId = "";
          selectedTaskId = nextTaskId;
        }
        renderTaskPicker();
        renderSubtaskPicker();
      });
      subtaskList?.addEventListener("click", (event) => {
        const item = event.target?.closest?.(".event-picker-item");
        if (!item) return;
        const task = selectedTaskId ? tasksMap()[selectedTaskId] : null;
        const nextSubtaskId = item.dataset.subtaskId || "";
        if (nextSubtaskId && nextSubtaskId === selectedSubtaskId) {
          selectedSubtaskId = "";
        } else {
          selectedSubtaskId = nextSubtaskId && task?.subtasks?.[nextSubtaskId] ? nextSubtaskId : "";
        }
        renderSubtaskPicker();
      });

      attachTimeField("event-start-time");
      attachTimeField("event-end-time");

      const startDateInput = document.getElementById("event-start-date");
      const endDateInput = document.getElementById("event-end-date");
      const multiDayButton = document.getElementById("event-multiday");
      const fullDayButton = document.getElementById("event-full-day");
      const endDateField = document.getElementById("event-end-date-field");
      const multiDayGroup = document.querySelector(".event-multiday-group");
      const timeGroup = document.querySelector(".event-time-group");
      const dateRow = document.querySelector(".event-date-row");
      const startDateLabel = document.querySelector(".event-start-date-label");
      attachDateInput(startDateInput);
      attachDateInput(endDateInput);
      const isPressed = (button) => button?.getAttribute?.("aria-pressed") === "true";
      const setPressed = (button, pressed) => {
        if (!button) return;
        button.setAttribute("aria-pressed", pressed ? "true" : "false");
        button.classList.toggle("selected", pressed);
      };
      const syncScheduleFields = () => {
        const fullDay = isPressed(fullDayButton);
        const showEndDate = fullDay || isPressed(multiDayButton);
        if (startDateLabel) startDateLabel.textContent = showEndDate ? "Start date" : "Date";
        if (endDateField) {
          endDateField.setAttribute("aria-hidden", showEndDate ? "false" : "true");
          if (showEndDate) endDateField.removeAttribute("inert");
          else endDateField.setAttribute("inert", "");
        }
        if (multiDayGroup) multiDayGroup.style.display = fullDay ? "none" : "";
        if (timeGroup) timeGroup.style.display = fullDay ? "none" : "";
        dateRow?.classList.toggle("event-date-row--range", showEndDate);
      };
      let lastStartDateValue = startDateInput?.value || "";
      fullDayButton?.addEventListener("click", () => {
        const fullDay = !isPressed(fullDayButton);
        setPressed(fullDayButton, fullDay);
        const start = parseDateInput(startDateInput?.value || "");
        const end = parseDateInput(endDateInput?.value || "");
        if (fullDay) {
          if (start && (!end || end.getTime() < start.getTime())) {
            if (endDateInput) endDateInput.value = formatDateDDMMYYYY(start);
          }
        } else if (isPressed(multiDayButton)) {
          if (start && (!end || end.getTime() <= start.getTime())) {
            if (endDateInput) endDateInput.value = formatDateDDMMYYYY(addCalendarDays(start, 1));
          }
        }
        syncScheduleFields();
        updateDurationPreview();
      });
      multiDayButton?.addEventListener("click", () => {
        const multiDay = !isPressed(multiDayButton);
        setPressed(multiDayButton, multiDay);
        syncScheduleFields();
        const start = parseDateInput(startDateInput?.value || "");
        if (multiDay) {
          const end = parseDateInput(endDateInput?.value || "");
          if (start && (!end || end.getTime() <= start.getTime())) {
            if (endDateInput) endDateInput.value = formatDateDDMMYYYY(addCalendarDays(start, 1));
          }
        } else if (start && endDateInput) {
          endDateInput.value = formatDateDDMMYYYY(start);
        }
        updateDurationPreview();
      });
      startDateInput?.addEventListener("change", () => {
        const start = parseDateInput(startDateInput.value);
        const previousStart = parseDateInput(lastStartDateValue);
        const end = parseDateInput(endDateInput?.value || "");
        if (isPressed(fullDayButton)) {
          if (start && end && previousStart && end.getTime() === previousStart.getTime()) {
            endDateInput.value = formatDateDDMMYYYY(start);
          } else if (start && (!end || end.getTime() < start.getTime())) {
            endDateInput.value = formatDateDDMMYYYY(start);
          }
        } else if (!isPressed(multiDayButton)) {
          if (start && endDateInput) endDateInput.value = formatDateDDMMYYYY(start);
        }
        lastStartDateValue = startDateInput.value;
      });
      syncScheduleFields();

      const durationPreview = document.getElementById("event-duration-preview");
      const updateDurationPreview = () => {
        if (!durationPreview) return;
        if (isPressed(fullDayButton)) {
          durationPreview.textContent = "";
          durationPreview.removeAttribute("aria-label");
          return;
        }
        const start = combineDateAndTime(
          parseDateInput(startDateInput?.value || ""),
          readTimeSelector("event-start-time"),
        );
        const endDayValue = isPressed(multiDayButton)
          ? (endDateInput?.value || "")
          : (startDateInput?.value || "");
        const end = combineDateAndTime(
          parseDateInput(endDayValue),
          readTimeSelector("event-end-time"),
        );
        if (!start || !end || end.getTime() <= start.getTime()) {
          durationPreview.textContent = "";
          durationPreview.removeAttribute("aria-label");
          return;
        }
        const seconds = Math.round((end.getTime() - start.getTime()) / 1000);
        const label = formatDurationInput(seconds);
        durationPreview.textContent = label;
        durationPreview.setAttribute("aria-label", `Duration: ${label}`);
      };
      [startDateInput, endDateInput].forEach((control) => {
        control?.addEventListener("change", updateDurationPreview);
      });
      [document.querySelector('[data-time-field="event-start-time"]'),
        document.querySelector('[data-time-field="event-end-time"]')].forEach((field) => {
        field?.addEventListener("change", updateDurationPreview);
      });
      updateDurationPreview();

      document.getElementById("delete-button")?.addEventListener("click", async () => {
        if (!existing) return;
        if (!confirm(`Delete "${existing.title}"?`)) return;
        await app.store.deleteEvent(existing.id);
        closeModal("modal");
        await renderAgenda();
      });
    },
  });
}

export function updateAgendaRender(agendaData = null) {
  updateCurrentTimeLine(agendaData);
}

export async function renderAgenda() {
  const container = document.getElementById("root-agenda");
  if (!container) return;
  const { baseDate, keys } = visibleDayKeys();
  // Subscribe to only the agenda days currently visible; older/newer days
  // are not watched and not read until the window shifts onto them. Watching
  // before ensuring lets the first listener snapshots satisfy the ensure
  // without duplicate one-shot reads.
  app.store?.watchAgendaDays?.(keys);
  // Scope event listeners to the visible days while signed in; signed-out
  // keeps the lazy whole-map load through ensureSection("events").
  const eventsReady = app.store?.watchEventDays
    ? app.store.watchEventDays(keys)
    : (app.store?.ensureSection ? app.store.ensureSection("events") : Promise.resolve());
  await Promise.all([
    ensureVisibleDays(keys),
    eventsReady,
  ]);
  const days = app.store?.getState?.()?.agendaDays || {};
  const flat = flattenAgendaDays(days);
  const { events, dueTaskByEventId } = agendaDisplayEvents();
  const weekStart = getAgendaWeekStart();
  const dayLayouts = keys.map((key, dayIndex) => {
    const dayDate = addCalendarDays(baseDate, dayIndex);
    dayDate.setHours(0, 0, 0, 0);
    const dayStartMs = dayDate.getTime();
    // Only an interior boundary gets the heavier line: the first visible
    // column has no previous day beside it.
    const startsWeek = dayIndex > 0 && dayDate.getDay() === weekStart;
    return { dayIndex, dayStartMs, startsWeek, segments: layoutDayEvents(events, dayStartMs) };
  });

  const headerCells = ['<th class="agenda-top-left-empty"></th>'];
  keys.forEach((key, j) => {
    const d = addCalendarDays(baseDate, j);
    const startsWeek = dayLayouts[j]?.startsWeek;
    headerCells.push(`<th class="agenda-date-header${startsWeek ? " agenda-week-start" : ""}"${startsWeek ? ' data-week-start="1"' : ""}>${d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" })}</th>`);
  });

  let rowsHtml = `<tr>${headerCells.join("")}</tr>`;
  for (let i = 0; i < 96; i++) {
    const isFullHour = i % 4 === 0;
    const timeLabel = new Date(0, 0, 0, Math.floor(i / 4), (i % 4) * 15).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    const rowCells = [`<td class="agenda-time-label ${isFullHour ? "agenda-time-label-full-hour" : ""}">${isFullHour ? timeLabel : ""}</td>`];
    keys.forEach((key, j) => {
      const slotDate = addCalendarDays(baseDate, j);
      slotDate.setMinutes((i % 4) * 15);
      slotDate.setHours(Math.floor(i / 4));
      const isoString = getSafeIsoString(slotDate);
      const item = flat[isoString];
      const busy = item ? !!item.busy : false;
      const totalSecondsWorked = item?.tasksWorked
        ? Object.values(item.tasksWorked).reduce((sum, v) => sum + v, 0)
        : 0;
      const requiredMs = app.currentRequiredSlots?.get?.(isoString) || 0;
      const slotStartMs = slotDate.getTime();
      const slotEndMs = slotStartMs + SLOT_SECONDS * 1000;
      const covered = dayLayouts[j].segments.some((segment) => segment.event.allDay !== true
        && segment.startMs < slotEndMs && segment.endMs > slotStartMs);
      const bg = getCellBgStyles(busy, totalSecondsWorked, requiredMs, covered);
      const inlineStyle = bg.background ? `background: ${bg.background};` : `background-color: ${bg.backgroundColor};`;
      const startsWeek = dayLayouts[j]?.startsWeek;
      rowCells.push(`<td class="agenda-cell${covered ? " event-covered" : ""}${startsWeek ? " agenda-week-start" : ""}" data-day="${j}" data-time="${i}" data-iso="${isoString}"${covered ? ' data-event-covered="1"' : ""}${startsWeek ? ' data-week-start="1"' : ""} style="border-top: ${isFullHour ? "3" : "1"}px solid black; ${inlineStyle}"></td>`);
    });
    rowsHtml += `<tr>${rowCells.join("")}</tr>`;
  }

  if (!document.getElementById("agenda-controls")) {
    container.innerHTML = `
      <div id="agenda-controls" style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; flex-wrap: wrap; gap: 8px;">
        <h3 style="margin: 0;">Agenda</h3>
        <div style="display: flex; gap: 5px; flex-wrap: wrap;">
          <button type="button" id="btn-new-event" class="btn btn-secondary btn-sm" data-action="new-event" style="padding: 2px 10px;">+ New event</button>
          <button type="button" id="btn-mode-busy" class="btn btn-secondary btn-sm" data-action="mode-busy" style="padding: 2px 10px;">Busy</button>
          <button type="button" id="btn-mode-work" class="btn btn-secondary btn-sm" data-action="mode-work" style="padding: 2px 10px;">Work</button>
        </div>
        <div style="display: flex; gap: 5px;">
          <button type="button" class="btn btn-secondary btn-sm" data-action="shift-prev" style="padding: 2px 10px;">←</button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="shift-reset" style="padding: 2px 10px;">Reset</button>
          <button type="button" class="btn btn-secondary btn-sm btn-shift-next" data-action="shift-next" style="padding: 2px 10px;">→</button>
        </div>
      </div>
      <div id="agenda-table-wrapper"></div>`;
  }
  const busyBtn = document.getElementById("btn-mode-busy");
  if (busyBtn) {
    busyBtn.classList.toggle("btn-primary", app.agendaMode === "busy");
    busyBtn.classList.toggle("btn-secondary", app.agendaMode !== "busy");
    if (!busyBtn.dataset.tooltipBound) {
      busyBtn.dataset.tooltipBound = "1";
      Tooltip.bind(busyBtn, `<div style="font-weight: bold; font-size: 1.05em; margin-bottom: 6px; border-bottom: 1px solid #eee; padding-bottom: 4px;">Busy Mode</div><p style="margin: 0; font-size: 0.9em; line-height: 1.4; color: #444;">Click and drag over slots to block out sleep, commitments, or unavailable hours. These are subtracted from your available workable time.</p>`);
    }
  }
  const workBtn = document.getElementById("btn-mode-work");
  if (workBtn) {
    workBtn.classList.toggle("btn-primary", app.agendaMode === "work");
    workBtn.classList.toggle("btn-secondary", app.agendaMode !== "work");
    if (!workBtn.dataset.tooltipBound) {
      workBtn.dataset.tooltipBound = "1";
      Tooltip.bind(workBtn, `<div style="font-weight: bold; font-size: 1.05em; margin-bottom: 6px; border-bottom: 1px solid #eee; padding-bottom: 4px;">Work Mode</div><p style="margin: 0; font-size: 0.9em; line-height: 1.4; color: #444;">Click and drag over slots to retroactively add or remove logged work for any task, adjusting both elapsed progress and the visual agenda.</p>`);
    }
  }
  const newEventBtn = document.getElementById("btn-new-event");
  if (newEventBtn && !newEventBtn.dataset.tooltipBound) {
    newEventBtn.dataset.tooltipBound = "1";
    Tooltip.bind(newEventBtn, `<div style="font-weight: bold; font-size: 1.05em; margin-bottom: 6px; border-bottom: 1px solid #eee; padding-bottom: 4px;">New Event</div><p style="margin: 0; font-size: 0.9em; line-height: 1.4; color: #444;">Plan an event ahead of time. Events can span multiple days and optionally link to a task and subtask.</p>`);
  }
  const tableWrapper = document.getElementById("agenda-table-wrapper");
  if (tableWrapper) {
    tableWrapper.innerHTML = `<table id="agenda-table" style="user-select: none;">${rowsHtml}</table>`;
  }

  renderAgendaEvents(dayLayouts, dueTaskByEventId);
  buildAgendaSelector();
  attachAgendaSlotTooltipHandlers();
  updateCurrentTimeLine();
  if (!app._agendaLineInterval) {
    app._agendaLineInterval = setInterval(() => updateCurrentTimeLine(), 1000);
  }
}

export function shiftAgenda(direction) {
  if (direction === "reset") app.agendaOffsetDays = 0;
  else app.agendaOffsetDays = (app.agendaOffsetDays || 0) + direction;
  renderAgenda();
}

export function setAgendaMode(mode) {
  app.agendaMode = mode;
  renderAgenda();
}

function getDataFromCell(cell) {
  const day = parseInt(cell.dataset.day, 10);
  const time = parseInt(cell.dataset.time, 10);
  const iso = cell.dataset.iso;
  const d = new Date(iso);
  const item = (app.store?.getState?.()?.agendaDays?.[dayKeyForDate(d)] || {})[slotKeyForIso(iso)];
  return { day, time, iso, busy: item ? !!item.busy : false };
}

const isInBox = (target, side1, side2) =>
  target.day >= Math.min(side1.day, side2.day) && target.day <= Math.max(side1.day, side2.day) &&
  target.time >= Math.min(side1.time, side2.time) && target.time <= Math.max(side1.time, side2.time);

function getWorkEditCapacity(taskId, isos, add) {
  const flat = flatLoadedAgenda();
  return isos.reduce((total, iso) => {
    const slot = flat[iso];
    const taskWork = Math.max(0, Number(slot?.tasksWorked?.[taskId]) || 0);
    if (!add) return total + taskWork;
    const totalWork = Object.values(slot?.tasksWorked || {}).reduce(
      (sum, seconds) => sum + Math.max(0, Number(seconds) || 0), 0);
    return total + Math.max(0, SLOT_SECONDS - totalWork);
  }, 0);
}

async function applyWorkEdit(taskId, isos, add, deltaSec, agendaOnly = false) {
  const task = tasksMap()[taskId];
  if (!task || !isos.length || !(deltaSec > 0)) return;
  const sign = add ? 1 : -1;
  const flat = flatLoadedAgenda();
  const capacities = isos.map((iso) => {
    const slot = flat[iso];
    if (!add) return Math.max(0, Number(slot?.tasksWorked?.[taskId]) || 0);
    const total = Object.values(slot?.tasksWorked || {}).reduce(
      (sum, seconds) => sum + Math.max(0, Number(seconds) || 0), 0);
    return Math.max(0, SLOT_SECONDS - total);
  });
  const allocations = capacities.map(() => 0);
  let remaining = deltaSec;
  let activeIndices = capacities.map((c, i) => (c > 0 ? i : -1)).filter((i) => i >= 0);
  while (remaining > 0 && activeIndices.length) {
    const share = remaining / activeIndices.length;
    let allocated = 0;
    for (const index of activeIndices) {
      const amount = Math.min(share, capacities[index] - allocations[index]);
      allocations[index] += amount;
      allocated += amount;
    }
    remaining -= allocated;
    activeIndices = activeIndices.filter((i) => capacities[i] - allocations[i] > 0);
  }

  const edits = isos.map((iso, index) => ({ iso, amount: allocations[index] })).filter((e) => e.amount > 0);
  const byDay = {};
  const ensureDay = async (dayKey) => {
    if (!byDay[dayKey]) {
      const existing = (await app.store.ensureAgendaDay(dayKey)) || {};
      byDay[dayKey] = JSON.parse(JSON.stringify(existing));
    }
    return byDay[dayKey];
  };

  // eslint-disable-next-line no-await-in-loop
  for (const { iso, amount } of edits) {
    const d = new Date(iso);
    const dayKey = dayKeyForDate(d);
    const slot = slotKeyForIso(iso);
    // eslint-disable-next-line no-await-in-loop
    const dayNode = await ensureDay(dayKey);
    const value = { ...(dayNode[slot] || {}), tasksWorked: { ...((dayNode[slot] || {}).tasksWorked || {}) } };
    const current = Math.max(0, Number(value.tasksWorked[taskId]) || 0);
    value.tasksWorked[taskId] = add ? current + amount : current - amount;
    // Strip zero entries so pruned day nodes stay clean.
    if (value.tasksWorked[taskId] <= 0) delete value.tasksWorked[taskId];
    dayNode[slot] = value;
  }

  if (!agendaOnly) {
    const statistics = statisticsMap();
    const realStats = statistics ? Object.values(statistics).filter(isRealProgressStat) : [];
    const statDelta = new Map();
    for (const { iso, amount } of edits) {
      const t = new Date(iso).getTime();
      for (const scale of Object.values(scalesMap())) {
        const start = new Date(scale.start).getTime();
        if (t >= start && t < getCalendarDurationEnd(scale.start, scale.duration)) {
          if (task.times?.[scale.id]) {
            task.times[scale.id].elapsed = Math.max(0, Math.round((Number(task.times[scale.id].elapsed) || 0) + sign * amount));
          }
        }
      }
      for (const stat of realStats) {
        const start = new Date(stat.start).getTime();
        if (stat.duration && t >= start && t < getCalendarDurationEnd(stat.start, stat.duration)) {
          statDelta.set(stat, (statDelta.get(stat) || 0) + sign * amount);
        }
      }
    }
    statDelta.forEach((delta, stat) => {
      const entry = (stat.tasks || []).find((x) => x.id === taskId);
      if (!entry) return;
      const raw = entry.rawElapsed !== undefined ? Number(entry.rawElapsed) : Number(entry.elapsed) || 0;
      entry.rawElapsed = Math.max(0, Math.round(raw + delta));
      if (!entry.isHabit) entry.elapsed = Math.max(0, Math.round((Number(entry.elapsed) || 0) + delta));
    });
    if (realStats.length && statDelta.size) {
      await app.store.saveAll({ statistics });
    }
  }

  await app.store.saveAgendaDays(byDay);
  if (!agendaOnly) await app.store.saveTask(task);
}

function openWorkEditModal(isos) {
  isos = [...isos].sort();
  const tasks = sortedTasks();
  if (!tasks.length) { alert("Create a task first."); return; }
  const def = isos.length * SLOT_SECONDS;

  showModal({
    title: `Edit work (${isos.length} slot${isos.length > 1 ? "s" : ""})`,
    bodyHtml: `
      <div class="form-group">
        <label>Task</label>
        <select id="work-edit-task">
          ${tasks.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}${t.running ? " (running)" : ""}</option>`).join("")}
        </select>
      </div>
      <div class="form-group">
        <label><input type="radio" name="work-edit-action" value="add" checked> I worked on this task during these slots</label>
        <label><input type="radio" name="work-edit-action" value="remove"> I did NOT work on this task during these slots</label>
      </div>
      <div class="form-group">
        <label>Amount of work to add / remove</label>
        <input type="text" class="duration-input" id="work-edit-duration" value="${formatDurationInput(def)}" placeholder="e.g. 1h 30min" aria-label="Amount of work">
        <small class="duration-input-help">Use h, min, and s as needed (e.g. 1h 30min 15s). Bare numbers mean minutes, or seconds after minutes.</small>
        <p style="font-size: 0.85em; color: #666; margin: 6px 0 0;">
          This amount updates the task's elapsed time and the agenda. Enable the option below to leave task times unchanged.
        </p>
        <p id="work-edit-available" style="font-size: 0.85em; color: #777; margin: 6px 0 0;"></p>
        <label style="display: flex; align-items: center; gap: 6px; margin-top: 10px; font-size: 0.85em; color: #777;">
          <input type="checkbox" id="work-edit-agenda-only">
          Only update the agenda (leave task times unchanged)
        </label>
      </div>
      <div class="form-group" id="warning-field-modal" style="display:none;">
        <p style="color: red;" id="warning-modal"></p>
      </div>`,
    submitLabel: "Apply",
    onSubmit: async () => {
      const taskId = document.getElementById("work-edit-task").value;
      const add = document.querySelector('input[name="work-edit-action"]:checked').value === "add";
      const delta = readDurationInput(document.getElementById("work-edit-duration"));
      if (delta === null) return;
      const agendaOnly = document.getElementById("work-edit-agenda-only").checked;
      const warn = (msg) => {
        const warning = document.getElementById("warning-modal");
        const field = document.getElementById("warning-field-modal");
        if (warning) warning.innerText = msg;
        if (field) field.style.display = "block";
      };
      if (tasksMap()[taskId]?.running) { warn("Please stop this task before editing its work."); return; }
      if (delta <= 0) { warn("Please enter an amount greater than zero."); return; }
      const available = getWorkEditCapacity(taskId, isos, add);
      if (delta > available) {
        warn(`You can only ${add ? "add" : "remove"} up to ${formatDuration(available * 1000)} for this task in the selected slots.`);
        return;
      }
      await applyWorkEdit(taskId, isos, add, delta, agendaOnly);
      closeModal("modal");
      app.render.tasks?.();
      app.render.timeScales?.();
      // Repaint the grid/cards in place so mounted agenda events do not flicker.
      updateCurrentTimeLine();
    },
    onOpen: () => {
      attachDurationInputGuards(document.getElementById("modal-body"));
      const updateAvailableWork = () => {
        const taskId = document.getElementById("work-edit-task")?.value;
        const checked = document.querySelector('input[name="work-edit-action"]:checked');
        const add = checked ? checked.value === "add" : true;
        const available = getWorkEditCapacity(taskId, isos, add);
        const el = document.getElementById("work-edit-available");
        if (el) {
          el.innerText = `Maximum ${add ? "available to add" : "work to remove"} for this task: ${formatDuration(available * 1000)}`;
        }
      };
      document.getElementById("work-edit-task")?.addEventListener("change", updateAvailableWork);
      document.querySelectorAll('input[name="work-edit-action"]').forEach((input) => {
        input.addEventListener("change", updateAvailableWork);
      });
      updateAvailableWork();
    },
  });
}

function buildAgendaSelector() {
  const table = document.getElementById("agenda-table");
  if (!table) return;
  let startCellData = null;
  let currentHoverData = null;
  app.previewAgenda = null;
  app.isEditingAgenda = false;

  const drawWorkSelection = (start, current) => {
    document.querySelectorAll(".agenda-cell").forEach((cell) => {
      const inBox = start && current && isInBox(getDataFromCell(cell), start, current);
      cell.style.boxShadow = inBox ? "inset 0 0 0 2px #1976d2" : "";
    });
  };

  const showPreview = () => {
    const flat = flatLoadedAgenda();
    const preview = { ...flat };
    document.querySelectorAll(".agenda-cell").forEach((cell) => {
      const cellData = getDataFromCell(cell);
      if (startCellData && currentHoverData && isInBox(cellData, startCellData, currentHoverData)) {
        if (!startCellData.busy) {
          preview[cellData.iso] = { ...(preview[cellData.iso] || {}), iso: cellData.iso, busy: true, tasksWorked: (preview[cellData.iso] || {}).tasksWorked || {} };
        } else if (preview[cellData.iso]) {
          preview[cellData.iso] = { ...preview[cellData.iso], busy: false };
        }
      }
    });
    app.previewAgenda = preview;
    updateCurrentTimeLine(preview);
    updateTimeScalesRender(preview);
  };

  table.addEventListener("mousedown", (event) => {
    if (event.target.tagName === "TD" && event.target.classList.contains("agenda-cell")) {
      startCellData = getDataFromCell(event.target);
      currentHoverData = startCellData;
      app.isEditingAgenda = true;
      table.classList.add("agenda-dragging");
      if (app.agendaMode === "work") drawWorkSelection(startCellData, currentHoverData);
      else showPreview();
    }
  });

  table.addEventListener("mouseover", (event) => {
    if (startCellData && event.target.tagName === "TD" && event.target.classList.contains("agenda-cell")) {
      currentHoverData = getDataFromCell(event.target);
      if (app.agendaMode === "work") drawWorkSelection(startCellData, currentHoverData);
      else showPreview();
    }
  });

  if (app._agendaMouseUpHandler) document.removeEventListener("mouseup", app._agendaMouseUpHandler);
  app._agendaMouseUpHandler = async () => {
    if (!startCellData || !currentHoverData) {
      table.classList.remove("agenda-dragging");
      return;
    }
    if (app.agendaMode === "work") {
      const isos = [];
      document.querySelectorAll(".agenda-cell").forEach((cell) => {
        const cellData = getDataFromCell(cell);
        if (isInBox(cellData, startCellData, currentHoverData)) isos.push(cellData.iso);
      });
      const from = startCellData;
      startCellData = null;
      currentHoverData = null;
      app.isEditingAgenda = false;
      table.classList.remove("agenda-dragging");
      drawWorkSelection(null, null);
      void from;
      openWorkEditModal(isos);
      return;
    }
    const start = startCellData;
    const current = currentHoverData;
    startCellData = null;
    currentHoverData = null;
    app.isEditingAgenda = false;
    table.classList.remove("agenda-dragging");
    app.previewAgenda = null;

    const byDay = {};
    const ensureDay = async (dayKey) => {
      if (!byDay[dayKey]) {
        const existing = (await app.store.ensureAgendaDay(dayKey)) || {};
        byDay[dayKey] = JSON.parse(JSON.stringify(existing));
      }
      return byDay[dayKey];
    };
    // eslint-disable-next-line no-await-in-loop
    for (const cell of [...document.querySelectorAll(".agenda-cell")]) {
      const cellData = getDataFromCell(cell);
      if (!isInBox(cellData, start, current)) continue;
      const d = new Date(cellData.iso);
      const dayKey = dayKeyForDate(d);
      const slot = slotKeyForIso(cellData.iso);
      // eslint-disable-next-line no-await-in-loop
      const dayNode = await ensureDay(dayKey);
      const value = { ...(dayNode[slot] || {}), tasksWorked: { ...((dayNode[slot] || {}).tasksWorked || {}) } };
      value.busy = !start.busy ? true : false;
      dayNode[slot] = value;
    }
    await app.store.saveAgendaDays(byDay);
    // Repaint cells, limit lines and event positions without rebuilding the
    // grid or remounting agenda-event buttons (which makes them flicker).
    updateCurrentTimeLine();
    updateTimeScalesRender();
  };
  document.addEventListener("mouseup", app._agendaMouseUpHandler);
}

export function initAgenda() {
  const container = document.getElementById("root-agenda");
  container?.addEventListener("click", (event) => {
    const eventEl = event.target.closest?.(".agenda-event");
    if (eventEl) {
      const dueTaskId = eventEl.dataset.dueTaskId;
      if (dueTaskId) {
        app.actions.openFocusedTask?.(dueTaskId);
        return;
      }
      const existing = loadedEvents()[eventEl.dataset.eventId];
      if (existing) openEventModal(existing);
      return;
    }
    const actionEl = event.target.closest?.("[data-action]");
    const action = actionEl?.dataset?.action;
    if (action === "new-event") openEventModal();
    else if (action === "mode-busy") setAgendaMode("busy");
    else if (action === "mode-work") setAgendaMode("work");
    else if (action === "shift-prev") shiftAgenda(-1);
    else if (action === "shift-next") shiftAgenda(1);
    else if (action === "shift-reset") shiftAgenda("reset");
  });
  if (!app._agendaEventsListenersBound) {
    app._agendaEventsListenersBound = true;
    container?.addEventListener("transitionend", (event) => {
      if (!event || !event.propertyName || event.propertyName === "height") positionAgendaEvents();
    }, true);
  }
  if (!app._agendaResizeListenerBound && typeof window !== "undefined" && typeof window.addEventListener === "function") {
    app._agendaResizeListenerBound = true;
    window.addEventListener("resize", () => positionAgendaEvents());
  }
}

export { flattenAgendaDays };
