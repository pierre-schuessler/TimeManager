// Pure friends helpers: friend codes, QR payloads, friend-view derivation
// from a friend's own tasks/scales/statistics, remote-shape sanitizing and
// activity formatting.
// No DOM, no storage, no Firebase - safe for core/ui/io consumers.

import { getProgressElapsed, getProgressGoal, escapeHtml } from "./tasks.js";
import { getStatTotalWork, isRealProgressStat, getTimeScaleStreak } from "./stats.js";

export const FRIEND_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const FRIEND_CODE_LENGTH = 8;
export const FRIEND_QR_PREFIX = "timemanager://friend/";
export const MAX_DISPLAY_NAME_LENGTH = 32;

const CODE_RE = new RegExp(`^[${FRIEND_CODE_ALPHABET}]{${FRIEND_CODE_LENGTH}}$`);

/** Extract the raw code candidate from a typed code, QR payload or URL. */
function extractFriendCodeText(input) {
  let text = String(input ?? "").trim();
  if (!text) return "";
  const prefixAt = text.toLowerCase().indexOf(FRIEND_QR_PREFIX);
  if (prefixAt !== -1) text = text.slice(prefixAt + FRIEND_QR_PREFIX.length);
  const paramMatch = text.match(/[?&]friend=([^&#\s]+)/i);
  if (paramMatch) {
    try {
      text = decodeURIComponent(paramMatch[1]);
    } catch {
      text = paramMatch[1];
    }
  }
  return text;
}

/**
 * Normalize any accepted friend-code input (raw, formatted, QR payload or
 * link with ?friend=) into the canonical 8-character uppercase code.
 * Returns null when the input is not a valid code.
 */
export function normalizeFriendCode(input) {
  const text = extractFriendCodeText(input)
    .replace(/[\s-]+/g, "")
    .toUpperCase();
  if (!CODE_RE.test(text)) return null;
  return text;
}

export function isValidFriendCode(input) {
  return normalizeFriendCode(input) !== null;
}

/** Display as XXXX-XXXX; invalid input is returned trimmed/uppercased. */
export function formatFriendCode(code) {
  const normalized = normalizeFriendCode(code);
  if (!normalized) return String(code ?? "").trim().toUpperCase();
  return `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
}

function defaultRandomBytes(length) {
  const bytes = new Uint8Array(length);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

/**
 * Generate a random friend code. `randomBytes(length)` can be injected for
 * deterministic tests; otherwise crypto.getRandomValues is used.
 * Uses rejection sampling so every alphabet symbol is equally likely.
 */
export function generateFriendCode(randomBytes = defaultRandomBytes) {
  const alphabet = FRIEND_CODE_ALPHABET;
  const limit = Math.floor(256 / alphabet.length) * alphabet.length;
  let code = "";
  let guard = 0;
  while (code.length < FRIEND_CODE_LENGTH) {
    guard += 1;
    if (guard > 64) return code.padEnd(FRIEND_CODE_LENGTH, alphabet[0]);
    const bytes = randomBytes(FRIEND_CODE_LENGTH * 2);
    for (let i = 0; i < bytes.length && code.length < FRIEND_CODE_LENGTH; i += 1) {
      const byte = bytes[i] % 256;
      if (byte < limit) code += alphabet[byte % alphabet.length];
    }
  }
  return code;
}

/**
 * Payload encoded into the QR code. With a base URL (the app's location) it
 * is the shareable invite link `...?friend=CODE`; without one it falls back
 * to the app-less `timemanager://friend/CODE` form. Both parse identically.
 */
export function buildFriendQrPayload(code, baseOrigin = null) {
  const normalized = normalizeFriendCode(code);
  if (!normalized) throw new Error("buildFriendQrPayload requires a valid friend code");
  if (baseOrigin) return buildFriendInviteUrl(normalized, baseOrigin);
  return `${FRIEND_QR_PREFIX}${normalized}`;
}

export function parseFriendPayload(raw) {
  return normalizeFriendCode(raw);
}

/**
 * Build a shareable link that opens the app with `?friend=CODE`, so opening
 * it can add the friend automatically. `base` can be the app's origin or a
 * full page URL; any existing query/hash is kept except a stale `friend`.
 */
export function buildFriendInviteUrl(code, base = "https://time-manager.test/") {
  const normalized = normalizeFriendCode(code);
  if (!normalized) return "";
  try {
    const url = new URL(String(base || "https://time-manager.test/"));
    url.searchParams.set("friend", normalized);
    url.hash = "";
    return url.toString();
  } catch {
    const cleaned = String(base || "https://time-manager.test/").replace(/[?#].*$/, "").replace(/\/?$/, "/");
    return `${cleaned}?friend=${normalized}`;
  }
}

/** Sanitize a display name: single-line, trimmed, max 32 chars. */
export function sanitizeDisplayName(name, fallback = "Friend") {
  const cleaned = String(name ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_DISPLAY_NAME_LENGTH)
    .trim();
  return cleaned || fallback;
}

export function defaultDisplayName(email) {
  const local = String(email ?? "").split("@")[0] || "";
  return sanitizeDisplayName(local, "Me");
}

function clampPercent(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}

function toSeconds(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function safeKey(value) {
  return String(value ?? "").replace(/[.#$/[\]]/g, "_").slice(0, 64);
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function collectScaleEntries(scales) {
  const entries = [];
  if (!isRecord(scales)) return entries;
  for (const [key, raw] of Object.entries(scales)) {
    if (!isRecord(raw)) continue;
    const sourceId = String(raw.id || key || "");
    const id = safeKey(sourceId);
    if (!id) continue;
    entries.push({ raw, sourceId, id });
  }
  return entries;
}

function collectTaskEntries(tasks) {
  const entries = [];
  if (!isRecord(tasks)) return entries;
  for (const [key, raw] of Object.entries(tasks)) {
    if (!isRecord(raw)) continue;
    const id = safeKey(raw.id || key);
    if (!id) continue;
    entries.push({ raw, id });
  }
  return entries;
}

function latestIso(candidates) {
  let best = "";
  let bestTime = -Infinity;
  for (const value of candidates) {
    if (typeof value !== "string" || !value) continue;
    const time = Date.parse(value);
    if (Number.isFinite(time) && time > bestTime) {
      bestTime = time;
      best = value.slice(0, 40);
    }
  }
  return best;
}

/**
 * Derive the read-only view of a friend directly from their own data:
 * `settings/displayName`, `tasks`, `timeScales` and `statistics`.
 * Works on untrusted remote values: unknown fields are dropped, strings are
 * bounded, and malformed entries are ignored.
 */
export function buildFriendView({
  displayName = "Friend",
  tasks = {},
  scales = {},
  statistics = {},
  updatedAt = "",
} = {}) {
  const scaleEntries = collectScaleEntries(scales);
  const taskEntries = collectTaskEntries(tasks);
  const runningTask = taskEntries.find((task) => Boolean(task.raw.running))?.raw || null;

  const viewScales = {};
  for (const scale of scaleEntries) {
    let elapsed = 0;
    let goal = 0;
    for (const task of taskEntries) {
      const time = task.raw.times?.[scale.sourceId];
      if (!time) continue;
      const taskGoal = Math.max(0, Number(getProgressGoal(task.raw, scale.sourceId)) || 0);
      const taskElapsed = Math.max(0, Number(getProgressElapsed(task.raw, scale.sourceId)) || 0);
      goal += taskGoal;
      elapsed += Math.min(taskElapsed, taskGoal);
    }
    let streak = 0;
    try {
      streak = Number(getTimeScaleStreak(scale.sourceId, statistics)) || 0;
    } catch {
      streak = 0;
    }
    viewScales[scale.id] = {
      id: scale.id,
      name: sanitizeDisplayName(scale.raw.name, "Scale"),
      duration: Math.max(0, Number(scale.raw.duration) || 0),
      elapsed: toSeconds(elapsed),
      goal: toSeconds(goal),
      percent: goal > 0 ? clampPercent((elapsed / goal) * 100) : 100,
      streak,
    };
  }

  const viewTasks = {};
  for (const { raw: task, id: tid } of taskEntries) {
    const taskScales = {};
    for (const scale of scaleEntries) {
      const time = task.times?.[scale.sourceId];
      if (!time) continue;
      const taskGoal = Math.max(0, Number(getProgressGoal(task, scale.sourceId)) || 0);
      const taskElapsed = Math.max(0, Number(getProgressElapsed(task, scale.sourceId)) || 0);
      taskScales[scale.id] = {
        elapsed: toSeconds(taskElapsed),
        goal: toSeconds(taskGoal),
        sessions: toSeconds(time.sessions),
        targetSessions: toSeconds(time.targetSessions ?? 1),
        percent: taskGoal > 0 ? clampPercent((Math.min(taskElapsed, taskGoal) / taskGoal) * 100) : 100,
        done: taskGoal > 0 && taskElapsed >= taskGoal,
      };
    }
    viewTasks[tid] = {
      id: tid,
      name: sanitizeDisplayName(task.name, "Task"),
      isHabit: Boolean(task.isHabit),
      running: Boolean(task.running),
      scales: taskScales,
    };
  }

  const statsList = (isRecord(statistics) ? Object.values(statistics) : []).filter(isRealProgressStat);
  const totalWork = toSeconds(statsList.reduce((sum, stat) => sum + getStatTotalWork(stat), 0));
  const bestStreak = scaleEntries.reduce((best, scale) => {
    return Math.max(best, viewScales[scale.id]?.streak || 0);
  }, 0);
  const finishedTasks = taskEntries.filter(({ raw: task }) => {
    return scaleEntries.some((scale) => {
      const time = task.times?.[scale.sourceId];
      if (!time) return false;
      const goal = Math.max(0, Number(getProgressGoal(task, scale.sourceId)) || 0);
      return goal > 0 && getProgressElapsed(task, scale.sourceId) >= goal;
    });
  }).length;

  let currentTask = null;
  if (runningTask) {
    const primaryScale = scaleEntries[0] ? scaleEntries[0].sourceId : null;
    currentTask = {
      name: sanitizeDisplayName(runningTask.name, "Task"),
      elapsed: primaryScale ? toSeconds(getProgressElapsed(runningTask, primaryScale)) : 0,
      goal: primaryScale ? toSeconds(getProgressGoal(runningTask, primaryScale)) : 0,
    };
  }

  const dateCandidates = [];
  if (isRecord(tasks)) {
    for (const task of Object.values(tasks)) {
      if (!isRecord(task)) continue;
      dateCandidates.push(task.lastTimerUpdateAt, task.startedAt);
    }
  }
  for (const stat of statsList) dateCandidates.push(stat.end);

  return {
    displayName: sanitizeDisplayName(displayName, "Friend"),
    updatedAt: typeof updatedAt === "string" && updatedAt
      ? updatedAt.slice(0, 40)
      : latestIso(dateCandidates),
    working: Boolean(runningTask),
    currentTask,
    scales: viewScales,
    tasks: viewTasks,
    statistics: {
      totalWork,
      finishedTasks,
      finishedCycles: statsList.length,
      bestStreak,
    },
  };
}

/**
 * Sanitize own profile read from `users/{uid}/profile`. The display name is
 * stored separately under `settings/displayName`; a legacy profile name is
 * still accepted here so activation can migrate it.
 */
export function normalizeFriendProfile(raw, displayNameOverride) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const code = normalizeFriendCode(raw.friendCode);
  if (!code) return null;
  const displayNameSource = displayNameOverride !== undefined ? displayNameOverride : raw.displayName;
  return {
    friendCode: code,
    displayName: sanitizeDisplayName(displayNameSource, "Friend"),
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt.slice(0, 40) : "",
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt.slice(0, 40) : "",
  };
}

/** Normalize own friend list `users/{uid}/friends` into a uid -> entry map. */
export function normalizeFriendList(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [uid, entry] of Object.entries(raw)) {
    const id = safeKey(uid);
    if (!id) continue;
    const since = entry && typeof entry === "object" ? entry.since : "";
    const code = normalizeFriendCode(entry && typeof entry === "object" ? entry.code : "");
    out[id] = {
      uid: id,
      since: typeof since === "string" ? since.slice(0, 40) : "",
      ...(code ? { code } : {}),
    };
  }
  return out;
}

/** Human readable relative time such as "just now" or "5 min ago". */
export function formatRelativeTime(timestamp, now = Date.now()) {
  const then = typeof timestamp === "number" ? timestamp : new Date(timestamp).getTime();
  if (!Number.isFinite(then)) return "";
  const diff = Math.max(0, Number(now) - then);
  if (diff < 45 * 1000) return "just now";
  const minutes = Math.floor(diff / 60000);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

/**
 * Summarize what a friend is doing right now. Works on a derived friend view
 * and never throws on missing data.
 */
export function describeFriendStatus(friendData, now = Date.now()) {
  if (!friendData || typeof friendData !== "object") {
    return { working: false, label: "No progress available yet", updatedLabel: "" };
  }
  const working = Boolean(friendData.working);
  const taskName = friendData.currentTask?.name
    ? sanitizeDisplayName(friendData.currentTask.name, "a task")
    : "";
  let label;
  if (working) label = taskName ? `Working on ${taskName}` : "Working now";
  else label = "Not working right now";
  const updatedLabel = friendData.updatedAt ? `Updated ${formatRelativeTime(friendData.updatedAt, now)}` : "";
  return { working, label, updatedLabel };
}

/** Best (highest) streak among a friend's scales, or 0. */
export function getFriendBestStreak(friendData) {
  const scales = friendData?.scales || {};
  return Object.values(scales).reduce((best, scale) => Math.max(best, Number(scale?.streak) || 0), 0);
}

export { escapeHtml };
