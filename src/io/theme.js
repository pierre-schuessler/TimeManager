// Theme preference persistence. Kept in io/ so ui/ and core/ stay storage-free.
// Stored under time-manager:settings:theme as
// {"color":"grey","style":"rounded","padding":100}; older plain-string
// theme ids, old styling ids (ocean/paper) and pairs without a padding value are
// still read and are reported as legacy so the caller can migrate them once.

import {
  DEFAULT_AGENDA_MIN_DAYS,
  DEFAULT_AGENDA_WEEK_START,
  DEFAULT_THEME,
  LEGACY_THEME_MAP,
  isPaletteId,
  isStyleId,
  normalizeAgendaMinDays,
  normalizeAgendaWeekStart,
  normalizeTheme,
} from "../core/theme.js";

export const THEME_STORAGE_KEY = "time-manager:settings:theme";
// Older builds stored the theme directly under time-manager:theme; values
// found there are still read and move to THEME_STORAGE_KEY on first load.
export const LEGACY_THEME_STORAGE_KEY = "time-manager:theme";
export const AGENDA_SETTINGS_STORAGE_KEY = "time-manager:settings:agenda";

function defaultStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function hasLegacyId(value) {
  return Object.prototype.hasOwnProperty.call(LEGACY_THEME_MAP, value);
}

const LEGACY_PALETTE_ALIASES = new Set(["refined", "original", "midnight", "paper", "ocean"]);
const LEGACY_STYLE_IDS = new Set(["ocean", "paper"]);

function cleanKey(value) {
  return String(value ?? "").trim().toLowerCase();
}

/**
 * Decode a raw stored value without writing anything.
 * Returns { theme, legacy, valid }:
 *   legacy - value was an older plain-string theme id that should be rewritten
 *   valid  - value was a recognised pair or legacy id
 */
export function decodeStoredTheme(raw) {
  if (raw == null) return { theme: DEFAULT_THEME, legacy: false, valid: false };
  const text = String(raw).trim();
  if (!text) return { theme: DEFAULT_THEME, legacy: false, valid: false };

  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const hasPair =
          "color" in parsed ||
          "palette" in parsed ||
          "colour" in parsed ||
          "style" in parsed ||
          "styling" in parsed;
        const hasPadding = "padding" in parsed || "density" in parsed;
        if (hasPair || hasPadding) {
          const rawColor = parsed.color ?? parsed.palette ?? parsed.colour;
          const rawStyle = parsed.style ?? parsed.styling;
          const rawColorKey = cleanKey(rawColor);
          const rawStyleKey = cleanKey(rawStyle);
          const knownPair =
            (rawColor === undefined || isPaletteId(rawColorKey)) &&
            (rawStyle === undefined || isStyleId(rawStyleKey));
          const legacy =
            LEGACY_PALETTE_ALIASES.has(rawColorKey) ||
            LEGACY_STYLE_IDS.has(rawStyleKey) ||
            (!hasPadding && knownPair);
          return { theme: normalizeTheme(parsed), legacy, valid: true };
        }
      }
    } catch {
      // fall through to legacy handling
    }
  }

  const key = text.toLowerCase();
  if (hasLegacyId(key)) {
    return { theme: normalizeTheme(key), legacy: true, valid: true };
  }
  return { theme: DEFAULT_THEME, legacy: false, valid: false };
}

/**
 * Decode a theme value from either local storage text or a Firebase object.
 * Missing/null/invalid values return the default theme with valid=false so
 * callers can leave unknown stored data untouched.
 */
export function decodeTheme(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    try {
      return decodeStoredTheme(JSON.stringify(value));
    } catch {
      return { theme: DEFAULT_THEME, legacy: false, valid: false };
    }
  }
  return decodeStoredTheme(value);
}

export function readStoredTheme(storage = defaultStorage()) {
  try {
    const current = storage?.getItem(THEME_STORAGE_KEY);
    if (current !== null && current !== undefined) return decodeStoredTheme(current);
    return decodeStoredTheme(storage?.getItem(LEGACY_THEME_STORAGE_KEY));
  } catch {
    return { theme: DEFAULT_THEME, legacy: false, valid: false };
  }
}

export function getStoredTheme(storage = defaultStorage()) {
  return readStoredTheme(storage).theme;
}

export function saveTheme(value, storage = defaultStorage()) {
  const theme = normalizeTheme(value);
  try {
    storage?.setItem(
      THEME_STORAGE_KEY,
      JSON.stringify({
        color: theme.color,
        style: theme.style,
        padding: theme.padding,
      })
    );
    storage?.removeItem?.(LEGACY_THEME_STORAGE_KEY);
  } catch {
    // Private mode / full storage: the look still applies for this session.
  }
  return theme;
}

function readAgendaSettings(storage) {
  const settings = {
    minDays: DEFAULT_AGENDA_MIN_DAYS,
    weekStart: DEFAULT_AGENDA_WEEK_START,
  };
  try {
    const raw = storage?.getItem(AGENDA_SETTINGS_STORAGE_KEY);
    if (raw === null || raw === undefined || raw === "") return settings;
    const text = String(raw).trim();
    if (text.startsWith("{")) {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        settings.minDays = normalizeAgendaMinDays(parsed.minDays ?? parsed.agendaMinDays);
        settings.weekStart = normalizeAgendaWeekStart(
          parsed.weekStart ?? parsed.startOfWeek ?? parsed.agendaWeekStart
        );
      }
      return settings;
    }
    settings.minDays = normalizeAgendaMinDays(text);
    return settings;
  } catch {
    return settings;
  }
}

function writeAgendaSettings(settings, storage) {
  try {
    storage?.setItem(
      AGENDA_SETTINGS_STORAGE_KEY,
      JSON.stringify({ minDays: settings.minDays, weekStart: settings.weekStart })
    );
  } catch {
    // Private mode / full storage: the setting still applies for this session.
  }
}

export function readStoredAgendaMinDays(storage = defaultStorage()) {
  return readAgendaSettings(storage).minDays;
}

export function readStoredAgendaWeekStart(storage = defaultStorage()) {
  return readAgendaSettings(storage).weekStart;
}

export function saveAgendaMinDays(value, storage = defaultStorage()) {
  const settings = readAgendaSettings(storage);
  settings.minDays = normalizeAgendaMinDays(value);
  writeAgendaSettings(settings, storage);
  return settings.minDays;
}

export function saveAgendaWeekStart(value, storage = defaultStorage()) {
  const settings = readAgendaSettings(storage);
  settings.weekStart = normalizeAgendaWeekStart(value);
  writeAgendaSettings(settings, storage);
  return settings.weekStart;
}
