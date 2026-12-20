// Pure calendar/date helpers (ported from the v1 monolith).

export function getSafeIsoString(date) {
  return new Date(date).toISOString().split(".")[0] + "Z";
}

export function getLocalYYYYMMDD(date) {
  const d = new Date(date);
  const tzOffset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - tzOffset).toISOString().split("T")[0];
}

export function addCalendarDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

export function getCalendarDayStart(date) {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  return result;
}

export function getCalendarDurationEnd(start, durationDays) {
  return addCalendarDays(new Date(start), Number(durationDays) || 0).getTime();
}

// Day keys are `YYYY/MM/DD` built from *local* time pieces, and agenda
// day nodes use the same shape in storage.
export function dayKeyForDate(date) {
  const d = new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}/${m}/${day}`;
}

export function dashKeyForDate(date) {
  return dayKeyForDate(date).replaceAll("/", "-");
}

export function dateForDayKey(dayKey) {
  const parts = String(dayKey).split(/[/-]/).map(Number);
  return new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
}

export function slashKey(dashOrSlash) {
  return String(dashOrSlash).replaceAll("-", "/");
}

export function dashKey(slashOrDash) {
  return String(slashOrDash).replaceAll("/", "-");
}
