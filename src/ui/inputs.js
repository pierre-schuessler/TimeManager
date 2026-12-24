// Shared date/time form controls:
// - dates are shown and edited as DD/MM/YYYY text fields with a calendar popover
// - clock times use explicit 24-hour hour + minute selectors

import { escapeHtml } from "../core/tasks.js";
import { app } from "./context.js";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
// Indexed by Date#getDay() (0 = Sunday), then rotated to the chosen week start.
const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function agendaWeekStart() {
  const value = Number(app.agendaWeekStart);
  return Number.isInteger(value) && value >= 0 && value <= 6 ? value : 1;
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

export function formatDateDDMMYYYY(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(d.getTime())) return "";
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/**
 * Parse a calendar day from DD/MM/YYYY (also tolerates D/M/YYYY, dash/dot
 * separators, YYYY-MM-DD, and 8 digits DDMMYYYY) into local midnight.
 */
export function parseDateInput(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  let day;
  let month;
  let year;
  let match = raw.match(/^(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{4})$/);
  if (match) {
    day = Number(match[1]);
    month = Number(match[2]);
    year = Number(match[3]);
  } else if ((match = raw.match(/^(\d{4})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{1,2})$/))) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
  } else if ((match = raw.match(/^(\d{2})(\d{2})(\d{4})$/))) {
    day = Number(match[1]);
    month = Number(match[2]);
    year = Number(match[3]);
  } else {
    return null;
  }
  const date = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

export function readDateInput(inputOrId) {
  const input = typeof inputOrId === "string"
    ? document.getElementById(inputOrId)
    : inputOrId;
  return parseDateInput(input?.value || "");
}

function dateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function dateFromKey(key) {
  const match = String(key ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

function todayLocalDate() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
}

function calendarHtml(viewYear, viewMonth, selectedDate) {
  const today = todayLocalDate();
  const todayKey = dateKey(today);
  const selectedKey = selectedDate ? dateKey(selectedDate) : "";
  const firstOfMonth = new Date(viewYear, viewMonth, 1, 0, 0, 0, 0);
  const weekStart = agendaWeekStart();
  const leadingDays = (firstOfMonth.getDay() - weekStart + 7) % 7;
  const gridStart = new Date(viewYear, viewMonth, 1 - leadingDays, 0, 0, 0, 0);
  const weekdayNames = Array.from(
    { length: 7 },
    (_, index) => WEEKDAY_NAMES[(weekStart + index) % 7],
  );

  const days = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i, 0, 0, 0, 0);
    const key = dateKey(d);
    const classes = ["date-picker-day"];
    if (d.getMonth() !== viewMonth) classes.push("other-month");
    if (key === todayKey) classes.push("today");
    if (key === selectedKey) classes.push("selected");
    const focusable = key === (selectedKey || todayKey) ? "0" : "-1";
    days.push(
      `<button type="button" class="${classes.join(" ")}" data-date="${key}" tabindex="${focusable}" aria-label="${escapeHtml(formatDateDDMMYYYY(d))}" aria-pressed="${key === selectedKey}">${d.getDate()}</button>`,
    );
  }

  const minYear = Math.min(1900, viewYear, today.getFullYear(), selectedDate ? selectedDate.getFullYear() : viewYear);
  const maxYear = Math.max(2100, viewYear, today.getFullYear(), selectedDate ? selectedDate.getFullYear() : viewYear);
  const yearOptions = [];
  for (let year = minYear; year <= maxYear; year += 1) {
    yearOptions.push(`<option value="${year}"${year === viewYear ? " selected" : ""}>${year}</option>`);
  }
  const monthOptions = MONTH_NAMES.map((name, index) =>
    `<option value="${index}"${index === viewMonth ? " selected" : ""}>${name}</option>`).join("");
  const navLabel = `${MONTH_NAMES[viewMonth]} ${viewYear}`;

  return `<div class="date-picker-header">` +
      `<button type="button" class="date-picker-nav" data-date-nav="-1" aria-label="Previous month">‹</button>` +
      `<div class="date-picker-title">` +
        `<select class="date-picker-month" data-date-month aria-label="Month">${monthOptions}</select>` +
        `<select class="date-picker-year" data-date-year aria-label="Year">${yearOptions.join("")}</select>` +
      `</div>` +
      `<button type="button" class="date-picker-nav" data-date-nav="1" aria-label="Next month">›</button>` +
    `</div>` +
    `<div class="date-picker-weekdays" aria-hidden="true">${weekdayNames.map((name) => `<span>${name}</span>`).join("")}</div>` +
    `<div class="date-picker-grid" role="grid" aria-label="${escapeHtml(navLabel)}">${days.join("")}</div>` +
    `<div class="date-picker-footer">` +
      `<button type="button" class="date-picker-today" data-date-today>Today</button>` +
    `</div>`;
}

export function dateInputHtml({ id, date = null, value = "", ariaLabel = "", placeholder = "DD/MM/YYYY" }) {
  const display = date ? formatDateDDMMYYYY(date) : String(value ?? "");
  const safeId = escapeHtml(id);
  const label = ariaLabel ? ` aria-label="${escapeHtml(ariaLabel)}"` : "";
  const triggerLabel = ariaLabel ? `Choose ${ariaLabel} from calendar` : "Choose date from calendar";
  return `<div class="date-field" data-date-field="${safeId}">` +
    `<div class="date-field-control">` +
      `<input type="text" class="date-input" id="${safeId}" value="${escapeHtml(display)}" placeholder="${escapeHtml(placeholder)}" inputmode="numeric" autocomplete="off" maxlength="10"${label}>` +
      `<button type="button" class="date-picker-trigger" data-date-trigger="${safeId}" aria-label="${escapeHtml(triggerLabel)}" aria-haspopup="dialog" aria-expanded="false" aria-controls="${safeId}-calendar">` +
        `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><rect x="3.5" y="4.5" width="17" height="16" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"></rect><path d="M7.5 2.5v4M16.5 2.5v4M3.5 9.5h17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path></svg>` +
      `</button>` +
    `</div>` +
    `<div class="date-picker-popover" id="${safeId}-calendar" data-date-popover="${safeId}" role="dialog" aria-label="${escapeHtml(triggerLabel)}" hidden></div>` +
  `</div>`;
}

const attachedDateInputs = new WeakSet();
let datePickerGlobalBound = false;

function closeDatePopover(field) {
  if (!field) return;
  const popover = field.querySelector("[data-date-popover]");
  const trigger = field.querySelector("[data-date-trigger]");
  if (!popover) return;
  popover.classList.remove("open");
  popover.setAttribute("hidden", "");
  trigger?.setAttribute("aria-expanded", "false");
}

function closeAllDatePopovers(exceptPopover = null) {
  document.querySelectorAll(".date-picker-popover.open").forEach((popover) => {
    if (popover === exceptPopover) return;
    closeDatePopover(popover.closest?.("[data-date-field]"));
  });
}

function closeTimePopover(field) {
  if (!field) return;
  const popover = field.querySelector("[data-time-popover]");
  const trigger = field.querySelector("[data-time-trigger]");
  if (!popover) return;
  popover.classList.remove("open");
  popover.setAttribute("hidden", "");
  trigger?.setAttribute("aria-expanded", "false");
}

function closeAllTimePopovers(exceptPopover = null) {
  document.querySelectorAll(".time-picker-popover.open").forEach((popover) => {
    if (popover === exceptPopover) return;
    closeTimePopover(popover.closest?.("[data-time-field]"));
  });
}

function targetInsideField(target, field) {
  if (!target || !field) return false;
  if (typeof field.contains === "function") return field.contains(target);
  let node = target;
  while (node) {
    if (node === field) return true;
    node = node.parentNode || node.parentElement || null;
  }
  return false;
}

function clickWasInsideField(event, field) {
  if (!event || !field) return false;
  const path = typeof event.composedPath === "function" ? event.composedPath() : null;
  if (Array.isArray(path) && path.length) return path.includes(field);
  return targetInsideField(event.target, field);
}

function emitDateChange(input) {
  try {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  } catch {
    // Minimal DOM shims may reject native Event targets; use a plain event object.
  }
  input.dispatchEvent({ type: "change", bubbles: true });
}

function bindDatePickerGlobals() {
  if (datePickerGlobalBound) return;
  datePickerGlobalBound = true;
  let pressTarget = null;
  document.addEventListener("pointerdown", (event) => {
    pressTarget = event?.target ?? null;
  }, true);
  document.addEventListener("click", (event) => {
    const openPopovers = document.querySelectorAll(".date-picker-popover.open");
    const startedInside = pressTarget;
    pressTarget = null;
    if (!openPopovers.length) return;
    openPopovers.forEach((popover) => {
      const field = popover.closest?.("[data-date-field]");
      if (!field) return;
      if (clickWasInsideField(event, field)) return;
      // Pressing inside the field and releasing outside should not dismiss it.
      if (startedInside && targetInsideField(startedInside, field)) return;
      closeDatePopover(field);
    });
  });
  document.addEventListener("keydown", (event) => {
    if (event?.key !== "Escape") return;
    const openPopovers = document.querySelectorAll(".date-picker-popover.open");
    if (!openPopovers.length) return;
    const field = openPopovers[0].closest?.("[data-date-field]");
    closeDatePopover(field);
    field?.querySelector?.("[data-date-trigger]")?.focus?.();
  });
}

let timePickerGlobalBound = false;
function bindTimePickerGlobals() {
  if (timePickerGlobalBound) return;
  timePickerGlobalBound = true;
  let pressTarget = null;
  document.addEventListener("pointerdown", (event) => {
    pressTarget = event?.target ?? null;
  }, true);
  document.addEventListener("click", (event) => {
    const openPopovers = document.querySelectorAll(".time-picker-popover.open");
    const startedInside = pressTarget;
    pressTarget = null;
    if (!openPopovers.length) return;
    openPopovers.forEach((popover) => {
      const field = popover.closest?.("[data-time-field]");
      if (!field) return;
      if (clickWasInsideField(event, field)) return;
      // Dragging the hand or pressing a control and releasing outside should
      // leave the picker open instead of counting as an outside click.
      if (startedInside && targetInsideField(startedInside, field)) return;
      closeTimePopover(field);
    });
  });
  document.addEventListener("keydown", (event) => {
    if (event?.key !== "Escape") return;
    const openPopovers = document.querySelectorAll(".time-picker-popover.open");
    if (!openPopovers.length) return;
    const field = openPopovers[0].closest?.("[data-time-field]");
    closeTimePopover(field);
    field?.querySelector?.("[data-time-trigger]")?.focus?.();
  });
}

/**
 * Wire a rendered date field: normalize typed DD/MM/YYYY values on blur/change
 * and drive the calendar popover (navigation, day choice, Today, keyboard).
 */
export function attachDateInput(input) {
  if (!input || attachedDateInputs.has(input)) return;
  attachedDateInputs.add(input);
  bindDatePickerGlobals();
  const field = input.closest?.("[data-date-field]") || null;
  const popover = field?.querySelector?.("[data-date-popover]") || null;
  const trigger = field?.querySelector?.("[data-date-trigger]") || null;
  let viewYear = new Date().getFullYear();
  let viewMonth = new Date().getMonth();

  const normalize = () => {
    if (!String(input.value || "").trim()) return;
    const parsed = parseDateInput(input.value);
    if (!parsed) return;
    const formatted = formatDateDDMMYYYY(parsed);
    if (formatted !== input.value) input.value = formatted;
  };

  const selectedDate = () => parseDateInput(input.value);

  const render = () => {
    if (!popover) return;
    popover.innerHTML = calendarHtml(viewYear, viewMonth, selectedDate());
  };

  const syncViewTo = (date) => {
    if (!date) return;
    viewYear = date.getFullYear();
    viewMonth = date.getMonth();
  };

  const close = () => closeDatePopover(field);

  const open = () => {
    if (!popover) return;
    closeAllDatePopovers(popover);
    closeAllTimePopovers();
    normalize();
    syncViewTo(selectedDate() || todayLocalDate());
    render();
    popover.removeAttribute("hidden");
    popover.classList.add("open");
    trigger?.setAttribute("aria-expanded", "true");
    popover.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };

  const moveView = (deltaMonths) => {
    const targetMonth = new Date(viewYear, viewMonth + deltaMonths, 1, 0, 0, 0, 0);
    viewYear = targetMonth.getFullYear();
    viewMonth = targetMonth.getMonth();
    render();
  };

  const chooseDate = (date) => {
    if (!date) return;
    input.value = formatDateDDMMYYYY(date);
    syncViewTo(date);
    close();
    emitDateChange(input);
  };

  input.addEventListener("blur", normalize);
  input.addEventListener("change", () => {
    normalize();
    if (!popover?.classList.contains("open")) return;
    syncViewTo(selectedDate());
    render();
  });
  input.addEventListener("input", () => {
    if (!popover?.classList.contains("open")) return;
    const parsed = selectedDate();
    if (!parsed) return;
    syncViewTo(parsed);
    render();
  });

  input.addEventListener("click", () => {
    if (!popover || popover.classList.contains("open")) return;
    open();
  });

  trigger?.addEventListener("click", (event) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    if (popover?.classList.contains("open")) close();
    else open();
  });

  popover?.addEventListener("click", (event) => {
    // Re-rendering replaces the clicked control before the event bubbles;
    // stopping here prevents the document handler from treating it as outside.
    event?.stopPropagation?.();
    const target = event.target;
    const nav = target?.closest?.("[data-date-nav]");
    if (nav) {
      moveView(Number(nav.dataset.dateNav) || 0);
      return;
    }
    if (target?.closest?.("[data-date-today]")) {
      chooseDate(todayLocalDate());
      return;
    }
    const day = target?.closest?.("[data-date]");
    if (day) {
      const date = dateFromKey(day.dataset.date);
      if (date) chooseDate(date);
    }
  });

  popover?.addEventListener("change", (event) => {
    const target = event.target;
    if (target?.matches?.("[data-date-month]")) {
      const month = Number(target.value);
      if (Number.isInteger(month) && month >= 0 && month <= 11) {
        viewMonth = month;
        render();
      }
      return;
    }
    if (target?.matches?.("[data-date-year]")) {
      const year = Number(target.value);
      if (Number.isInteger(year)) {
        viewYear = year;
        render();
      }
    }
  });

  const focusCalendarDay = (date) => {
    if (!popover || !date) return;
    popover.querySelector(`[data-date="${dateKey(date)}"]`)?.focus?.();
  };

  const handleKeydown = (event) => {
    if (!popover) return;
    const key = event?.key;
    const isOpen = popover.classList.contains("open");
    if (key === "Escape") {
      if (!isOpen) return;
      event.preventDefault?.();
      event.stopPropagation?.();
      close();
      trigger?.focus?.();
      return;
    }
    if (!isOpen) {
      if (key === "ArrowDown" && (event?.target === input || event?.target === trigger)) {
        event.preventDefault?.();
        open();
        focusCalendarDay(selectedDate() || todayLocalDate());
      }
      return;
    }
    const day = event?.target?.closest?.("[data-date]");
    if (!day) return;
    const current = dateFromKey(day.dataset.date);
    if (!current) return;
    const deltas = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (key in deltas) {
      event.preventDefault?.();
      const next = new Date(current.getFullYear(), current.getMonth(), current.getDate() + deltas[key], 0, 0, 0, 0);
      if (next.getMonth() !== viewMonth || next.getFullYear() !== viewYear) {
        viewYear = next.getFullYear();
        viewMonth = next.getMonth();
        render();
      }
      focusCalendarDay(next);
      return;
    }
    if (key === "PageUp" || key === "PageDown") {
      event.preventDefault?.();
      const targetMonth = new Date(current.getFullYear(), current.getMonth() + (key === "PageUp" ? -1 : 1), 1, 0, 0, 0, 0);
      const maxDay = new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 0, 0, 0, 0, 0).getDate();
      const next = new Date(targetMonth.getFullYear(), targetMonth.getMonth(), Math.min(current.getDate(), maxDay), 0, 0, 0, 0);
      viewYear = next.getFullYear();
      viewMonth = next.getMonth();
      render();
      focusCalendarDay(next);
    }
  };
  (field || input).addEventListener("keydown", handleKeydown);
}

export function parseTimeHHMM(value) {
  const match = String(value ?? "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return { hours, minutes };
}

export function formatTimeHHMM(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(d.getTime())) return "00:00";
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function combineDateAndTime(date, timeStr) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return null;
  const time = parseTimeHHMM(timeStr);
  if (!time) return null;
  const result = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    time.hours,
    time.minutes,
    0,
    0,
  );
  if (
    result.getFullYear() !== date.getFullYear() ||
    result.getMonth() !== date.getMonth() ||
    result.getDate() !== date.getDate() ||
    result.getHours() !== time.hours ||
    result.getMinutes() !== time.minutes
  ) {
    return null;
  }
  return result;
}

function minuteOptions(selectedMinute) {
  const values = new Set();
  for (let minute = 0; minute < 60; minute += 1) values.add(pad2(minute));
  if (/^\d{2}$/.test(selectedMinute) && Number(selectedMinute) < 60) {
    values.add(selectedMinute);
  }
  return [...values].sort((a, b) => Number(a) - Number(b));
}

/** 24-hour hour + minute selects sharing one base id (`${id}-hour`, `${id}-minute`). */
export function timeSelectorHtml({ id, value = "00:00", label = "Time" }) {
  const parsed = parseTimeHHMM(value) || { hours: 0, minutes: 0 };
  const hour = pad2(parsed.hours);
  const minute = pad2(parsed.minutes);
  const hourOptions = Array.from({ length: 24 }, (_, index) => pad2(index))
    .map((h) => `<option value="${h}"${h === hour ? " selected" : ""}>${h}</option>`)
    .join("");
  const minuteHtml = minuteOptions(minute)
    .map((m) => `<option value="${m}"${m === minute ? " selected" : ""}>${m}</option>`)
    .join("");
  const safeLabel = escapeHtml(label);
  const safeId = escapeHtml(id);
  return `<span class="time-selector" data-time-selector="${safeId}">` +
    `<select id="${safeId}-hour" class="time-hour time-native-select" aria-label="${safeLabel} hour (24-hour)">${hourOptions}</select>` +
    `<select id="${safeId}-minute" class="time-minute time-native-select" aria-label="${safeLabel} minute">${minuteHtml}</select>` +
    `<button type="button" class="time-picker-trigger" data-time-trigger="${safeId}" aria-label="Choose ${safeLabel} (24-hour)" aria-haspopup="dialog" aria-expanded="false" aria-controls="${safeId}-timepicker">` +
      `<span class="time-picker-value" data-time-value>${hour}:${minute}</span>` +
      `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"></circle><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path></svg>` +
    `</button>` +
    `</span>`;
}

function dialPosition(index, total, radiusPercent) {
  const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
  const x = 50 + Math.cos(angle) * radiusPercent;
  const y = 50 + Math.sin(angle) * radiusPercent;
  return `left:${x.toFixed(2)}%;top:${y.toFixed(2)}%`;
}

function pointerCoords(event) {
  const touch = event?.touches?.[0] || event?.changedTouches?.[0];
  const rawX = event?.clientX ?? touch?.clientX;
  const rawY = event?.clientY ?? touch?.clientY;
  return {
    x: Number.isFinite(Number(rawX)) ? Number(rawX) : 0,
    y: Number.isFinite(Number(rawY)) ? Number(rawY) : 0,
  };
}

function dialPointFromEvent(event, rect) {
  const { x, y } = pointerCoords(event);
  const centerX = (rect.left ?? rect.x ?? 0) + rect.width / 2;
  const centerY = (rect.top ?? rect.y ?? 0) + rect.height / 2;
  const dx = x - centerX;
  const dy = y - centerY;
  const half = Math.min(rect.width, rect.height) / 2 || 1;
  const radiusFraction = Math.hypot(dx, dy) / half;
  let degrees = Math.atan2(dx, -dy) * (180 / Math.PI);
  if (degrees < 0) degrees += 360;
  return { degrees, radiusFraction };
}

function timePickerPopoverHtml({ id, label, value = "00:00" }) {
  const parsed = parseTimeHHMM(value) || { hours: 0, minutes: 0 };
  const hour = pad2(parsed.hours);
  const minute = pad2(parsed.minutes);
  const safeId = escapeHtml(id);
  const safeLabel = escapeHtml(label);
  const hours = Array.from({ length: 24 }, (_, index) => {
    const h = pad2(index);
    const selected = h === hour;
    const inner = index >= 12;
    const classes = ["time-picker-option", "time-picker-option--hour"];
    if (inner) classes.push("time-picker-option--inner");
    if (selected) classes.push("selected");
    const position = dialPosition(index % 12, 12, inner ? 25 : 40);
    return `<button type="button" class="${classes.join(" ")}" style="${position}" data-time-hour="${h}" aria-label="Hour ${h}" aria-pressed="${selected}">${h}</button>`;
  }).join("");
  const minutes = Array.from({ length: 60 }, (_, index) => {
    const m = pad2(index);
    const selected = m === minute;
    const major = index % 5 === 0;
    const classes = ["time-picker-option", "time-picker-option--minute"];
    if (!major) classes.push("time-picker-option--tick");
    if (selected) classes.push("selected");
    const position = dialPosition(index, 60, 40);
    return `<button type="button" class="${classes.join(" ")}" style="${position}" data-time-minute="${m}" aria-label="Minute ${m}" aria-pressed="${selected}">${major ? m : ""}</button>`;
  }).join("");
  return `<div class="time-picker-popover" id="${safeId}-timepicker" data-time-popover="${safeId}" role="dialog" aria-label="Choose ${safeLabel} (24-hour)" hidden>` +
    `<div class="time-picker-header">` +
      `<button type="button" class="time-picker-part selected" data-time-mode="hours" aria-label="Choose ${safeLabel} hour" aria-pressed="true"><span data-time-display="hours">${hour}</span></button>` +
      `<span class="time-picker-colon" aria-hidden="true">:</span>` +
      `<button type="button" class="time-picker-part" data-time-mode="minutes" aria-label="Choose ${safeLabel} minute" aria-pressed="false"><span data-time-display="minutes">${minute}</span></button>` +
    `</div>` +
    `<div class="time-picker-panel time-picker-panel--hours active" data-time-panel="hours" role="group" aria-label="${safeLabel} hours">` +
      `<div class="time-picker-dial time-picker-dial--hours" data-time-dial="hours">` +
        `<span class="time-picker-hand" data-time-hand="hours" aria-hidden="true"></span>` +
        `<span class="time-picker-center" aria-hidden="true"></span>` +
        hours +
      `</div>` +
    `</div>` +
    `<div class="time-picker-panel time-picker-panel--minutes" data-time-panel="minutes" role="group" aria-label="${safeLabel} minutes" hidden>` +
      `<div class="time-picker-dial time-picker-dial--minutes" data-time-dial="minutes">` +
        `<span class="time-picker-hand" data-time-hand="minutes" aria-hidden="true"></span>` +
        `<span class="time-picker-center" aria-hidden="true"></span>` +
        minutes +
      `</div>` +
    `</div>` +
    `<div class="time-picker-footer">` +
      `<button type="button" class="time-picker-action" data-time-now>Now</button>` +
      `<button type="button" class="time-picker-action time-picker-done" data-time-done>Done</button>` +
    `</div>` +
  `</div>`;
}

/**
 * Full-width interactive time field: a caption above a 24-hour selector.
 * Start and end fields stack in the event modal at equal width.
 */
export function timeFieldHtml({ id, value = "00:00", label = "Time" }) {
  const safeLabel = escapeHtml(label);
  const safeId = escapeHtml(id);
  return `<div class="time-field" data-time-field="${safeId}">` +
    `<span class="time-field-caption">${safeLabel}</span>` +
    timeSelectorHtml({ id, value, label }) +
    timePickerPopoverHtml({ id, label, value }) +
    `</div>`;
}

const attachedTimeFields = new WeakSet();

/** Wire the visual picker and trigger label for a `timeFieldHtml`. */
export function attachTimeField(fieldOrId) {
  const field = typeof fieldOrId === "string"
    ? document.querySelector(`[data-time-field="${fieldOrId}"]`)
    : fieldOrId;
  if (!field || attachedTimeFields.has(field)) return;
  attachedTimeFields.add(field);
  const fieldId = field.dataset?.timeField;
  if (!fieldId) return;
  bindTimePickerGlobals();
  const popover = field.querySelector?.("[data-time-popover]") || null;
  const trigger = field.querySelector?.("[data-time-trigger]") || null;
  const hourSelect = document.getElementById(`${fieldId}-hour`);
  const minuteSelect = document.getElementById(`${fieldId}-minute`);
  let mode = "hours";

  const currentTime = () => parseTimeHHMM(readTimeSelector(fieldId) || "00:00") || { hours: 0, minutes: 0 };

  const syncDisplay = () => {
    const time = currentTime();
    const hour = pad2(time.hours);
    const minute = pad2(time.minutes);
    field.querySelectorAll?.("[data-time-value]").forEach((el) => {
      el.textContent = `${hour}:${minute}`;
    });
    popover?.querySelectorAll?.("[data-time-display='hours']").forEach((el) => {
      el.textContent = hour;
    });
    popover?.querySelectorAll?.("[data-time-display='minutes']").forEach((el) => {
      el.textContent = minute;
    });
    popover?.querySelectorAll?.("[data-time-hour]").forEach((btn) => {
      const selected = btn.dataset.timeHour === hour;
      if (selected) btn.classList.add("selected");
      else btn.classList.remove("selected");
      btn.setAttribute("aria-pressed", String(selected));
    });
    popover?.querySelectorAll?.("[data-time-minute]").forEach((btn) => {
      const selected = btn.dataset.timeMinute === minute;
      if (selected) btn.classList.add("selected");
      else btn.classList.remove("selected");
      btn.setAttribute("aria-pressed", String(selected));
    });
    const hourHand = popover?.querySelector?.("[data-time-hand='hours']");
    hourHand?.style?.setProperty?.("--hand-angle", `${(time.hours % 12) * 30}deg`);
    hourHand?.style?.setProperty?.("--hand-length", `${time.hours < 12 ? 40 : 25}%`);
    const minuteHand = popover?.querySelector?.("[data-time-hand='minutes']");
    minuteHand?.style?.setProperty?.("--hand-angle", `${time.minutes * 6}deg`);
    minuteHand?.style?.setProperty?.("--hand-length", "40%");
  };

  const setMode = (next) => {
    mode = next === "minutes" ? "minutes" : "hours";
    if (!popover) return;
    popover.querySelectorAll?.("[data-time-panel]").forEach((panel) => {
      const active = panel.dataset.timePanel === mode;
      if (active) {
        panel.classList.add("active");
        panel.removeAttribute("hidden");
      } else {
        panel.classList.remove("active");
        panel.setAttribute("hidden", "");
      }
    });
    popover.querySelectorAll?.("[data-time-mode]").forEach((btn) => {
      const active = btn.dataset.timeMode === mode;
      if (active) btn.classList.add("selected");
      else btn.classList.remove("selected");
      btn.setAttribute("aria-pressed", String(active));
    });
  };

  let dragState = null;
  let suppressDialClick = false;
  // Radial dead band between the two 24-hour rings: drag far enough toward
  // the outer or inner ring to switch, without flickering at the boundary.
  const SWITCH_TO_OUTER_RADIUS = 0.72;
  const SWITCH_TO_INNER_RADIUS = 0.58;

  const updateDialFromPointer = (dial, event, dialMode, ring) => {
    const rect = dial?.getBoundingClientRect?.();
    if (!rect || !rect.width || !rect.height) return;
    const point = dialPointFromEvent(event, rect);
    if (point.radiusFraction < 0.16) return;
    if (dialMode === "minutes") {
      const nextMinute = pad2(Math.round(point.degrees / 6) % 60);
      if (!minuteSelect || minuteSelect.value === nextMinute) return;
      minuteSelect.value = nextMinute;
      syncDisplay();
      emitDateChange(minuteSelect);
      return;
    }
    let activeRing = ring;
    if (activeRing === "inner") {
      if (point.radiusFraction >= SWITCH_TO_OUTER_RADIUS) activeRing = "outer";
    } else if (activeRing === "outer") {
      if (point.radiusFraction <= SWITCH_TO_INNER_RADIUS) activeRing = "inner";
    } else {
      activeRing = point.radiusFraction < 0.65 ? "inner" : "outer";
    }
    if (dragState && dragState.mode === "hours") dragState.ring = activeRing;
    const slot = Math.round(point.degrees / 30) % 12;
    const inner = activeRing === "inner";
    const nextHour = pad2((inner ? 12 : 0) + slot);
    if (!hourSelect || hourSelect.value === nextHour) return;
    hourSelect.value = nextHour;
    syncDisplay();
    emitDateChange(hourSelect);
  };

  const finishDialDrag = () => {
    if (!dragState) return;
    const { dial, mode: dragMode, moved } = dragState;
    dragState = null;
    dial?.classList?.remove("dragging");
    document.removeEventListener("pointermove", handleDialPointerMove);
    document.removeEventListener("pointerup", finishDialDrag);
    document.removeEventListener("pointercancel", finishDialDrag);
    if (!moved) return;
    suppressDialClick = true;
    if (dragMode === "hours") {
      setMode("minutes");
      const minutesPanel = popover?.querySelector?.('[data-time-panel="minutes"]');
      minutesPanel?.querySelector?.(".time-picker-option.selected")?.focus?.();
    }
    setTimeout(() => {
      suppressDialClick = false;
    }, 0);
  };

  const handleDialPointerMove = (event) => {
    if (!dragState) return;
    const { x, y } = pointerCoords(event);
    if (!dragState.moved && Math.hypot(x - dragState.startX, y - dragState.startY) >= 3) {
      dragState.moved = true;
    }
    updateDialFromPointer(dragState.dial, event, dragState.mode, dragState.ring);
  };

  const dials = field.querySelectorAll?.("[data-time-dial]") || [];
  dials.forEach((dial) => {
    dial.addEventListener("click", (event) => {
      if (!suppressDialClick) return;
      suppressDialClick = false;
      event?.preventDefault?.();
      event?.stopPropagation?.();
    }, true);
    dial.addEventListener("pointerdown", (event) => {
      if (typeof event?.button === "number" && event.button !== 0 && event.pointerType !== "touch") return;
      const dialMode = dial.dataset?.timeDial === "minutes" ? "minutes" : "hours";
      const rect = dial.getBoundingClientRect?.();
      let ring = null;
      if (dialMode === "hours") {
        if (rect && rect.width && rect.height) {
          const point = dialPointFromEvent(event, rect);
          ring = point.radiusFraction < 0.16
            ? null
            : (point.radiusFraction < 0.65 ? "inner" : "outer");
        } else {
          ring = currentTime().hours < 12 ? "outer" : "inner";
        }
      }
      suppressDialClick = false;
      const { x, y } = pointerCoords(event);
      dragState = { dial, mode: dialMode, ring, moved: false, startX: x, startY: y };
      dial.classList?.add("dragging");
      document.addEventListener("pointermove", handleDialPointerMove);
      document.addEventListener("pointerup", finishDialDrag);
      document.addEventListener("pointercancel", finishDialDrag);
      if (rect && rect.width && rect.height) {
        updateDialFromPointer(dial, event, dialMode, ring);
      }
    });
  });

  const close = () => closeTimePopover(field);
  const open = () => {
    if (!popover) return;
    closeAllDatePopovers();
    closeAllTimePopovers(popover);
    syncDisplay();
    setMode("hours");
    popover.removeAttribute("hidden");
    popover.classList.add("open");
    trigger?.setAttribute("aria-expanded", "true");
    popover.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };

  hourSelect?.addEventListener("change", syncDisplay);
  minuteSelect?.addEventListener("change", syncDisplay);

  trigger?.addEventListener("click", (event) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    if (popover?.classList.contains("open")) close();
    else open();
  });

  popover?.addEventListener("click", (event) => {
    event?.stopPropagation?.();
    const target = event.target;
    const modeButton = target?.closest?.("[data-time-mode]");
    if (modeButton) {
      setMode(modeButton.dataset.timeMode);
      return;
    }
    const hourButton = target?.closest?.("[data-time-hour]");
    if (hourButton) {
      if (hourSelect) hourSelect.value = hourButton.dataset.timeHour;
      syncDisplay();
      if (hourSelect) emitDateChange(hourSelect);
      setMode("minutes");
      const minutesPanel = popover.querySelector?.('[data-time-panel="minutes"]');
      minutesPanel?.querySelector?.(".time-picker-option.selected")?.focus?.();
      return;
    }
    const minuteButton = target?.closest?.("[data-time-minute]");
    if (minuteButton) {
      if (minuteSelect) minuteSelect.value = minuteButton.dataset.timeMinute;
      syncDisplay();
      if (minuteSelect) emitDateChange(minuteSelect);
      close();
      return;
    }
    if (target?.closest?.("[data-time-now]")) {
      const now = new Date();
      if (hourSelect) hourSelect.value = pad2(now.getHours());
      if (minuteSelect) minuteSelect.value = pad2(now.getMinutes());
      syncDisplay();
      if (minuteSelect) emitDateChange(minuteSelect);
      else if (hourSelect) emitDateChange(hourSelect);
      close();
      return;
    }
    if (target?.closest?.("[data-time-done]")) {
      close();
      trigger?.focus?.();
    }
  });

  syncDisplay();
  setMode(mode);
}

export function readTimeSelector(id) {
  const hour = document.getElementById(`${id}-hour`)?.value;
  const minute = document.getElementById(`${id}-minute`)?.value;
  if (hour === undefined || minute === undefined) return null;
  const h = Number(hour);
  const m = Number(minute);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return `${pad2(h)}:${pad2(m)}`;
}
