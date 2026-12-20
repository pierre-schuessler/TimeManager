// Pure friends helpers: friend codes, QR payloads, public progress snapshot
// building, remote-shape sanitizing and activity formatting.
// No DOM, no storage, no Firebase - safe for core/ui/io consumers.

import { getProgressElapsed, getProgressGoal, escapeHtml } from "./tasks.js";
import { getStatTotalWork, isRealProgressStat, getTimeScaleStreak } from "./stats.js";
import { getSafeIsoString } from "./dates.js";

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

function finiteOrNull(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function safeKey(value) {
  return String(value ?? "").replace(/[.#$/[\]]/g, "_").slice(0, 64);
}

/**
 * Build the public snapshot other users see under `users/{uid}/public`.
 * Contains the display name, current working status, per-scale progress,
 * per-task-per-scale breakdown and a compact statistics summary.
 */
export function buildFriendPublicSnapshot({
  profile = {},
  tasks = {},
  scales = {},
  statistics = {},
  now = Date.now(),
} = {}) {
  const updatedAt = typeof now === "number" ? getSafeIsoString(new Date(now)) : String(now);
  const scaleList = Object.values(scales || {}).filter((scale) => scale && scale.id);
  const taskList = Object.values(tasks || {}).filter((task) => task && task.id);
  const runningTask = taskList.find((task) => task.running) || null;

  const publicScales = {};
  for (const scale of scaleList) {
    const sid = safeKey(scale.id);
    if (!sid) continue;
    let elapsed = 0;
    let goal = 0;
    for (const task of taskList) {
      const time = task.times?.[scale.id];
      if (!time) continue;
      const taskGoal = Math.max(0, Number(getProgressGoal(task, scale.id)) || 0);
      const taskElapsed = Math.max(0, Number(getProgressElapsed(task, scale.id)) || 0);
      goal += taskGoal;
      elapsed += Math.min(taskElapsed, taskGoal);
    }
    let streak = 0;
    try {
      streak = Number(getTimeScaleStreak(scale.id, statistics)) || 0;
    } catch {
      streak = 0;
    }
    publicScales[sid] = {
      id: sid,
      name: sanitizeDisplayName(scale.name, "Scale"),
      duration: Math.max(0, Number(scale.duration) || 0),
      elapsed: toSeconds(elapsed),
      goal: toSeconds(goal),
      percent: goal > 0 ? clampPercent((elapsed / goal) * 100) : 100,
      streak,
    };
  }

  const publicTasks = {};
  for (const task of taskList) {
    const tid = safeKey(task.id);
    if (!tid) continue;
    const taskScales = {};
    for (const scale of scaleList) {
      const time = task.times?.[scale.id];
      if (!time) continue;
      const sid = safeKey(scale.id);
      if (!sid) continue;
      const taskGoal = Math.max(0, Number(getProgressGoal(task, scale.id)) || 0);
      const taskElapsed = Math.max(0, Number(getProgressElapsed(task, scale.id)) || 0);
      taskScales[sid] = {
        elapsed: toSeconds(taskElapsed),
        goal: toSeconds(taskGoal),
        sessions: toSeconds(time.sessions),
        targetSessions: toSeconds(time.targetSessions ?? 1),
        percent: taskGoal > 0 ? clampPercent((Math.min(taskElapsed, taskGoal) / taskGoal) * 100) : 100,
        done: taskGoal > 0 && taskElapsed >= taskGoal,
      };
    }
    publicTasks[tid] = {
      id: tid,
      name: sanitizeDisplayName(task.name, "Task"),
      isHabit: Boolean(task.isHabit),
      running: Boolean(task.running),
      scales: taskScales,
    };
  }

  const statsList = Object.values(statistics || {}).filter(isRealProgressStat);
  const totalWork = toSeconds(statsList.reduce((sum, stat) => sum + getStatTotalWork(stat), 0));
  const bestStreak = scaleList.reduce((best, scale) => {
    const streak = publicScales[safeKey(scale.id)]?.streak || 0;
    return Math.max(best, streak);
  }, 0);
  const finishedTasks = taskList.filter((task) => {
    return scaleList.some((scale) => {
      const time = task.times?.[scale.id];
      if (!time) return false;
      const goal = Math.max(0, Number(getProgressGoal(task, scale.id)) || 0);
      return goal > 0 && getProgressElapsed(task, scale.id) >= goal;
    });
  }).length;

  let currentTask = null;
  if (runningTask) {
    const primaryScale = scaleList[0] ? scaleList[0].id : null;
    currentTask = {
      name: sanitizeDisplayName(runningTask.name, "Task"),
      elapsed: primaryScale ? toSeconds(getProgressElapsed(runningTask, primaryScale)) : 0,
      goal: primaryScale ? toSeconds(getProgressGoal(runningTask, primaryScale)) : 0,
    };
  }

  return {
    displayName: sanitizeDisplayName(profile?.displayName, "Friend"),
    updatedAt,
    working: Boolean(runningTask),
    currentTask,
    scales: publicScales,
    tasks: publicTasks,
    statistics: {
      totalWork,
      finishedTasks,
      finishedCycles: statsList.length,
      bestStreak,
    },
  };
}

function sanitizeScale(raw, key) {
  if (!raw || typeof raw !== "object") return null;
  const id = safeKey(raw.id || key);
  if (!id) return null;
  const elapsed = toSeconds(raw.elapsed);
  const goal = toSeconds(raw.goal);
  return {
    id,
    name: sanitizeDisplayName(raw.name, "Scale"),
    duration: Math.max(0, Number(raw.duration) || 0),
    elapsed,
    goal,
    percent: raw.percent !== undefined ? clampPercent(raw.percent) : goal > 0 ? clampPercent((elapsed / goal) * 100) : 100,
    streak: toSeconds(raw.streak),
  };
}

function sanitizeTask(raw, key) {
  if (!raw || typeof raw !== "object") return null;
  const id = safeKey(raw.id || key);
  if (!id) return null;
  const scales = {};
  for (const [scaleKey, scaleRaw] of Object.entries(raw.scales || {})) {
    const sid = safeKey(scaleKey);
    if (!sid || !scaleRaw || typeof scaleRaw !== "object") continue;
    const elapsed = toSeconds(scaleRaw.elapsed);
    const goal = toSeconds(scaleRaw.goal);
    scales[sid] = {
      elapsed,
      goal,
      sessions: toSeconds(scaleRaw.sessions),
      targetSessions: toSeconds(scaleRaw.targetSessions ?? 1),
      percent: scaleRaw.percent !== undefined ? clampPercent(scaleRaw.percent) : goal > 0 ? clampPercent((elapsed / goal) * 100) : 100,
      done: Boolean(scaleRaw.done),
    };
  }
  return {
    id,
    name: sanitizeDisplayName(raw.name, "Task"),
    isHabit: Boolean(raw.isHabit),
    running: Boolean(raw.running),
    scales,
  };
}

/**
 * Defensive sanitizer for remote `users/{friendUid}/public` data. Unknown
 * fields are dropped and every string is bounded so a friend's data can
 * never inject markup or giant values into the panel.
 */
export function normalizeFriendPublic(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const scales = {};
  for (const [key, scaleRaw] of Object.entries(raw.scales || {})) {
    const scale = sanitizeScale(scaleRaw, key);
    if (scale) scales[scale.id] = scale;
  }
  const tasks = {};
  for (const [key, taskRaw] of Object.entries(raw.tasks || {})) {
    const task = sanitizeTask(taskRaw, key);
    if (task) tasks[task.id] = task;
  }
  const rawCurrent = raw.currentTask && typeof raw.currentTask === "object" ? raw.currentTask : null;
  const currentTask = rawCurrent
    ? {
        name: sanitizeDisplayName(rawCurrent.name, "Task"),
        elapsed: toSeconds(rawCurrent.elapsed),
        goal: toSeconds(rawCurrent.goal),
      }
    : null;
  const statsRaw = raw.statistics && typeof raw.statistics === "object" ? raw.statistics : {};
  return {
    displayName: sanitizeDisplayName(raw.displayName, "Friend"),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt.slice(0, 40) : "",
    working: Boolean(raw.working),
    currentTask,
    scales,
    tasks,
    statistics: {
      totalWork: toSeconds(statsRaw.totalWork),
      finishedTasks: toSeconds(statsRaw.finishedTasks),
      finishedCycles: toSeconds(statsRaw.finishedCycles),
      bestStreak: toSeconds(statsRaw.bestStreak),
    },
  };
}

/** Sanitize own profile read from `users/{uid}/profile`. */
export function normalizeFriendProfile(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const code = normalizeFriendCode(raw.friendCode);
  if (!code) return null;
  return {
    friendCode: code,
    displayName: sanitizeDisplayName(raw.displayName, "Friend"),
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
    out[id] = {
      uid: id,
      since: typeof since === "string" ? since.slice(0, 40) : "",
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
 * Summarize what a friend is doing right now. Works on both sanitized and
 * raw public snapshots and never throws on missing data.
 */
export function describeFriendStatus(publicData, now = Date.now()) {
  if (!publicData || typeof publicData !== "object") {
    return { working: false, label: "No progress shared yet", updatedLabel: "" };
  }
  const working = Boolean(publicData.working);
  const taskName = publicData.currentTask?.name
    ? sanitizeDisplayName(publicData.currentTask.name, "a task")
    : "";
  let label;
  if (working) label = taskName ? `Working on ${taskName}` : "Working now";
  else label = "Not working right now";
  const updatedLabel = publicData.updatedAt ? `Updated ${formatRelativeTime(publicData.updatedAt, now)}` : "";
  return { working, label, updatedLabel };
}

/** Best (highest) streak among a friend's scales, or 0. */
export function getFriendBestStreak(publicData) {
  const scales = publicData?.scales || {};
  return Object.values(scales).reduce((best, scale) => Math.max(best, Number(scale?.streak) || 0), 0);
}

export { escapeHtml };
