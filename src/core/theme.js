// App appearance definitions. A theme is a set of independent choices:
//   colour  - one of six palettes (grey, dark-blue, paper-orange, ocean-blue,
//             forest-green, plum)
//   styling - one of five roundness steps (square, crisp, soft, round, rounded)
//   padding - a 70-130% density scale that drives every padding, margin and gap
// Pure data + tiny helpers so the picker, persistence and tests share one source
// of truth. No DOM, storage or network access here.

export const DEFAULT_PALETTE = "grey";
export const DEFAULT_STYLE = "rounded";
export const PADDING_MIN = 70;
export const PADDING_MAX = 130;
export const PADDING_STEP = 5;
export const DEFAULT_PADDING = 100;
export const DEFAULT_AGENDA_MIN_DAYS = 3;
export const AGENDA_MIN_DAYS_MIN = 3;
export const AGENDA_MIN_DAYS_MAX = 14;
export const AGENDA_MIN_DAYS_OPTIONS = Object.freeze(
  Array.from(
    { length: AGENDA_MIN_DAYS_MAX - AGENDA_MIN_DAYS_MIN + 1 },
    (_, index) => AGENDA_MIN_DAYS_MIN + index
  )
);

// Day values follow Date#getDay(): 0 = Sunday ... 6 = Saturday. Monday
// remains the default to match the date picker's existing week layout.
export const DEFAULT_AGENDA_WEEK_START = 1;
export const AGENDA_WEEK_START_OPTIONS = Object.freeze([
  Object.freeze({ value: 1, name: "Monday" }),
  Object.freeze({ value: 2, name: "Tuesday" }),
  Object.freeze({ value: 3, name: "Wednesday" }),
  Object.freeze({ value: 4, name: "Thursday" }),
  Object.freeze({ value: 5, name: "Friday" }),
  Object.freeze({ value: 6, name: "Saturday" }),
  Object.freeze({ value: 0, name: "Sunday" }),
]);

const AGENDA_WEEK_START_ALIASES = Object.freeze({
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
});

export const PALETTES = Object.freeze([
  Object.freeze({
    id: "grey",
    name: "Grey",
    scheme: "light",
    themeColor: "#e9ebef",
    swatches: Object.freeze(["#e9ebef", "#ffffff", "#2563eb"]),
  }),
  Object.freeze({
    id: "dark-blue",
    name: "Dark blue",
    scheme: "dark",
    themeColor: "#0f172a",
    swatches: Object.freeze(["#0f172a", "#1e293b", "#60a5fa"]),
  }),
  Object.freeze({
    id: "paper-orange",
    name: "Paper orange",
    scheme: "light",
    themeColor: "#efe6d7",
    swatches: Object.freeze(["#efe6d7", "#fffdf8", "#b4532a"]),
  }),
  Object.freeze({
    id: "ocean-blue",
    name: "Ocean blue",
    scheme: "light",
    themeColor: "#dff3f4",
    swatches: Object.freeze(["#dff3f4", "#ffffff", "#0891b2"]),
  }),
  Object.freeze({
    id: "forest-green",
    name: "Forest green",
    scheme: "light",
    themeColor: "#e3efe6",
    swatches: Object.freeze(["#e3efe6", "#ffffff", "#15803d"]),
  }),
  Object.freeze({
    id: "plum",
    name: "Plum",
    scheme: "light",
    themeColor: "#f1e7f3",
    swatches: Object.freeze(["#f1e7f3", "#ffffff", "#7e22ce"]),
  }),
]);

// Ordered from completely square to very rounded. The styling slider maps
// each stop directly to one entry in this list.
export const STYLES = Object.freeze([
  Object.freeze({
    id: "square",
    name: "Square",
  }),
  Object.freeze({
    id: "crisp",
    name: "Crisp",
  }),
  Object.freeze({
    id: "soft",
    name: "Soft",
  }),
  Object.freeze({
    id: "round",
    name: "Round",
  }),
  Object.freeze({
    id: "rounded",
    name: "Rounded",
  }),
]);

const STYLE_ALIASES = Object.freeze({
  square: "square",
  crisp: "crisp",
  soft: "soft",
  round: "round",
  rounded: "rounded",
  minimal: "soft",
  ocean: "rounded",
  paper: "square",
});

// Legacy single-theme ids are folded into the closest pair on first load.
export const LEGACY_THEME_MAP = Object.freeze({
  refined: Object.freeze({ color: "grey", style: "rounded" }),
  original: Object.freeze({ color: "grey", style: "rounded" }),
  midnight: Object.freeze({ color: "dark-blue", style: "rounded" }),
  paper: Object.freeze({ color: "paper-orange", style: "square" }),
  ocean: Object.freeze({ color: "ocean-blue", style: "rounded" }),
});

const PALETTE_ALIASES = Object.freeze({
  refined: "grey",
  original: "grey",
  midnight: "dark-blue",
  paper: "paper-orange",
  ocean: "ocean-blue",
  "paper-orange": "paper-orange",
  "ocean-blue": "ocean-blue",
  "dark-blue": "dark-blue",
  "forest-green": "forest-green",
  forest: "forest-green",
  plum: "plum",
  grey: "grey",
});

export const DEFAULT_THEME = Object.freeze({
  color: DEFAULT_PALETTE,
  style: DEFAULT_STYLE,
  padding: DEFAULT_PADDING,
});

function cleanKey(value) {
  return String(value ?? "").trim().toLowerCase();
}

function cleanNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function freezeTheme(color, style, padding) {
  return Object.freeze({ color, style, padding });
}

export function isPaletteId(id) {
  return PALETTES.some((palette) => palette.id === id);
}

export function isStyleId(id) {
  return STYLES.some((style) => style.id === id);
}

export function normalizePalette(id) {
  const value = cleanKey(id);
  if (Object.prototype.hasOwnProperty.call(PALETTE_ALIASES, value)) {
    return PALETTE_ALIASES[value];
  }
  return DEFAULT_PALETTE;
}

export function normalizeStyle(id) {
  const value = cleanKey(id);
  if (Object.prototype.hasOwnProperty.call(STYLE_ALIASES, value)) {
    return STYLE_ALIASES[value];
  }
  return DEFAULT_STYLE;
}

export function normalizePadding(value) {
  const parsed = cleanNumber(value);
  if (parsed === null) return DEFAULT_PADDING;
  const clamped = Math.min(PADDING_MAX, Math.max(PADDING_MIN, parsed));
  const steps = Math.round((clamped - PADDING_MIN) / PADDING_STEP);
  return PADDING_MIN + steps * PADDING_STEP;
}

export function normalizeAgendaMinDays(value) {
  const parsed = cleanNumber(value);
  if (parsed === null) return DEFAULT_AGENDA_MIN_DAYS;
  return Math.min(AGENDA_MIN_DAYS_MAX, Math.max(AGENDA_MIN_DAYS_MIN, Math.round(parsed)));
}

export function normalizeAgendaWeekStart(value) {
  if (typeof value === "string") {
    const key = cleanKey(value);
    if (Object.prototype.hasOwnProperty.call(AGENDA_WEEK_START_ALIASES, key)) {
      return AGENDA_WEEK_START_ALIASES[key];
    }
  }
  const parsed = cleanNumber(value);
  if (parsed === null) return DEFAULT_AGENDA_WEEK_START;
  const rounded = Math.round(parsed);
  if (rounded < 0 || rounded > 6) return DEFAULT_AGENDA_WEEK_START;
  return rounded;
}

export function agendaWeekStartName(value) {
  const normalized = normalizeAgendaWeekStart(value);
  return AGENDA_WEEK_START_OPTIONS.find((option) => option.value === normalized)?.name
    || "Monday";
}

export function normalizeTheme(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const color = value.color ?? value.palette ?? value.colour;
    const style = value.style ?? value.styling;
    const padding = value.padding ?? value.density;
    if (color !== undefined || style !== undefined || padding !== undefined) {
      return freezeTheme(
        normalizePalette(color),
        normalizeStyle(style),
        normalizePadding(padding)
      );
    }
    return DEFAULT_THEME;
  }
  const raw = cleanKey(value);
  if (Object.prototype.hasOwnProperty.call(LEGACY_THEME_MAP, raw)) {
    const mapped = LEGACY_THEME_MAP[raw];
    return freezeTheme(mapped.color, mapped.style, DEFAULT_PADDING);
  }
  return DEFAULT_THEME;
}

export function getPalette(id) {
  const normalized = normalizePalette(id);
  return PALETTES.find((palette) => palette.id === normalized) || PALETTES[0];
}

export function getStyle(id) {
  const normalized = normalizeStyle(id);
  return STYLES.find((style) => style.id === normalized) || STYLES[0];
}

export function getTheme(value) {
  const theme = normalizeTheme(value);
  return Object.freeze({
    color: theme.color,
    style: theme.style,
    padding: theme.padding,
    palette: getPalette(theme.color),
    styling: getStyle(theme.style),
  });
}

export function paletteIndex(id) {
  return PALETTES.findIndex((palette) => palette.id === normalizePalette(id));
}

export function styleIndex(id) {
  return STYLES.findIndex((style) => style.id === normalizeStyle(id));
}

function wrapIndex(index, count, step) {
  const offset = Number.isFinite(Number(step)) ? Math.trunc(Number(step)) : 1;
  return ((index + offset) % count + count) % count;
}

export function nextPalette(id, step = 1) {
  const index = paletteIndex(id);
  return PALETTES[wrapIndex(index, PALETTES.length, step)].id;
}

export function nextStyle(id, step = 1) {
  const index = styleIndex(id);
  return STYLES[wrapIndex(index, STYLES.length, step)].id;
}

export function themesEqual(a, b) {
  const left = normalizeTheme(a);
  const right = normalizeTheme(b);
  return (
    left.color === right.color &&
    left.style === right.style &&
    left.padding === right.padding
  );
}
