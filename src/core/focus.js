// Pure focus-plan math. A plan is an ordered list of blocks; each block is
// either work ({ taskId, workSec }) or a break ({ break: true, workSec }).
// E.g. 25m work on A, 5m break, 40m work on B.
//   { blocks: [{ taskId: 'a', workSec: 1500 }, { break: true, workSec: 300 },
//              { taskId: 'b', workSec: 2400 }] }
// Legacy shapes are still accepted and converted: { breakSec, blocks }
// (work blocks with global breaks between them), { kind: 'single', ... },
// { kind: 'pomodoro', workSec, breakSec, rounds }.
// No DOM, storage, or timers — timer.js owns execution and task switching.

const MIN_WORK_SEC = 60;
const MAX_BLOCK_SEC = 24 * 3600;
const MAX_BLOCKS = 24;

function validSec(v) {
  const s = Math.round(Number(v));
  return Number.isFinite(s) && s >= MIN_WORK_SEC && s <= MAX_BLOCK_SEC ? s : null;
}

function cleanBlock(b, fallbackTaskId) {
  if (!b || typeof b !== "object") return null;
  if (b.break === true) {
    const workSec = validSec(b.workSec);
    return workSec === null ? null : { break: true, workSec };
  }
  const taskId = b.taskId || fallbackTaskId;
  const workSec = validSec(b.workSec);
  if (!taskId || workSec === null) return null;
  return { taskId: String(taskId), workSec };
}

/**
 * Validate/normalize raw values into { blocks }. Returns null when invalid:
 * 1–24 blocks, at least one work block; work blocks need a taskId; every
 * block 1min–24h. `fallbackTaskId` supplies the task for legacy plans.
 */
export function normalizeFocusPlan(raw = {}, fallbackTaskId = null) {
  if (!raw || typeof raw !== "object") return null;

  if (Array.isArray(raw.blocks)) {
    const blocks = [];
    for (const b of raw.blocks) {
      const cleaned = cleanBlock(b ?? {}, fallbackTaskId);
      if (!cleaned) return null;
      blocks.push(cleaned);
    }
    if (!blocks.length || blocks.length > MAX_BLOCKS) return null;
    if (!blocks.some((b) => !b.break)) return null;

    // Legacy global breakSec: materialize breaks between work blocks.
    const breakSec = Math.round(Number(raw.breakSec ?? 0));
    if (!Number.isFinite(breakSec) || breakSec < 0 || breakSec > MAX_BLOCK_SEC) return null;
    const hasBreakBlocks = blocks.some((b) => b.break);
    if (breakSec > 0 && !hasBreakBlocks && breakSec >= MIN_WORK_SEC) {
      const out = [];
      blocks.forEach((b, i) => {
        if (i > 0) out.push({ break: true, workSec: breakSec });
        out.push(b);
      });
      if (out.length > MAX_BLOCKS) return null;
      return { blocks: out };
    }
    return { blocks };
  }

  // Legacy shapes.
  const taskId = raw.taskId || fallbackTaskId;
  if (!taskId) return null;
  const workSec = validSec(raw.workSec);
  if (workSec === null) return null;
  if (raw.kind !== "pomodoro") return { blocks: [{ taskId: String(taskId), workSec }] };
  const breakSec = Math.round(Number(raw.breakSec));
  const rounds = Math.round(Number(raw.rounds));
  if (!Number.isFinite(breakSec) || breakSec < MIN_WORK_SEC || breakSec > MAX_BLOCK_SEC) return null;
  if (!Number.isFinite(rounds) || rounds < 2 || rounds > 12) return null;
  const blocks = [];
  for (let i = 0; i < rounds; i += 1) {
    if (i > 0) blocks.push({ break: true, workSec: breakSec });
    blocks.push({ taskId: String(taskId), workSec });
  }
  return { blocks };
}

/** Total wall-clock seconds including break blocks. */
export function planTotalSeconds(plan) {
  return (plan?.blocks || []).reduce((s, b) => s + (b.workSec || 0), 0);
}

/** Total credited work seconds (break blocks excluded). */
export function planWorkSeconds(plan) {
  return (plan?.blocks || []).filter((b) => !b.break).reduce((s, b) => s + b.workSec, 0);
}

/**
 * Create live session state for `blockIndex` starting at `nowMs`.
 * `breaks` holds completed/current break intervals so elapsed and agenda
 * credit never count break time for the outgoing task.
 */
export function startFocusSession(plan, nowMs, blockIndex = 0) {
  const fallbackTaskId = plan?.blocks?.[blockIndex]?.taskId || null;
  const normalized = normalizeFocusPlan(plan, fallbackTaskId);
  if (!normalized || !Number.isFinite(nowMs)) return null;
  const idx = Math.max(0, Math.min(blockIndex, normalized.blocks.length - 1));
  const block = normalized.blocks[idx];
  return {
    ...normalized,
    idx,
    phase: block.break ? "break" : "work",
    taskId: block.break ? (normalized.blocks[idx - 1]?.taskId || null) : block.taskId,
    phaseStartMs: nowMs,
    phaseEndsAt: nowMs + block.workSec * 1000,
    breaks: block.break ? [{ from: nowMs, to: nowMs + block.workSec * 1000 }] : [],
  };
}

/**
 * Advance past any phases that ended by `nowMs` (mutates session).
 * Returns { finished, boundaryMs, enteredBreak, switched } where `switched`
 * means a work block boundary was crossed and the caller must commit the
 * outgoing task and start the incoming one at `boundaryMs`.
 */
export function advanceFocusSession(session, nowMs) {
  const out = { finished: false, boundaryMs: null, enteredBreak: false, switched: false };
  if (!session || !Number.isFinite(nowMs)) return { session, ...out };
  let guard = 0;
  while (nowMs >= session.phaseEndsAt && guard++ < 64) {
    const boundary = session.phaseEndsAt;
    out.boundaryMs = boundary;
    if (session.idx >= session.blocks.length - 1) {
      return { session, ...out, finished: true, boundaryMs: boundary };
    }
    session.idx += 1;
    const block = session.blocks[session.idx];
    session.phaseStartMs = boundary;
    session.phaseEndsAt = boundary + block.workSec * 1000;
    if (block.break) {
      session.phase = "break";
      session.breaks = [...(session.breaks || []), { from: boundary, to: session.phaseEndsAt }];
      out.enteredBreak = true;
    } else {
      session.phase = "work";
      session.taskId = block.taskId;
      out.switched = true;
    }
    continue;
  }
  return { session, ...out };
}

/** Milliseconds of work-phase time within [fromMs, toMs] given breaks. */
export function workMsBetween(fromMs, toMs, breaks = []) {
  let span = Math.max(0, toMs - fromMs);
  for (const b of breaks || []) {
    const from = Math.max(fromMs, Number(b.from) || 0);
    const to = Math.min(toMs, Number(b.to) || 0);
    if (to > from) span -= to - from;
  }
  return Math.max(0, span);
}

/** Seconds remaining in the current phase (never negative). */
export function phaseRemainingSec(session, nowMs) {
  if (!session || !Number.isFinite(session.phaseEndsAt)) return 0;
  return Math.max(0, Math.ceil((session.phaseEndsAt - nowMs) / 1000));
}

/** "18:42" style label. */
export function formatRemaining(totalSec) {
  const s = Math.max(0, Math.round(Number(totalSec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

/** Short human duration for planner labels: "25m", "1h 10m", "1h". */
export function formatMinutes(totalSec) {
  const mins = Math.round((Number(totalSec) || 0) / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

const SLOT_MS = 15 * 60 * 1000;

/**
 * Next busy agenda block relevant to a plan starting at `nowMs` lasting
 * `planSec` seconds. `busyStartsMs` is a list of busy-slot start instants
 * (15-min agenda slots). Returns null when nothing busy clashes — i.e. the
 * next busy block starts at or after `nowMs + planSec`. Otherwise returns
 * { startsAtMs, inSec, runningNow } where `inSec` is how far from now the
 * block starts (0 when already running).
 */
export function nextBusyClash(busyStartsMs, nowMs, planSec) {
  if (!Number.isFinite(nowMs) || !Number.isFinite(planSec) || planSec <= 0) return null;
  const planEnd = nowMs + planSec * 1000;
  let earliest = null;
  for (const start of busyStartsMs || []) {
    const s = Number(start);
    if (!Number.isFinite(s)) continue;
    // A busy slot clashes when its span [s, s+SLOT) overlaps the plan window.
    if (s >= planEnd) continue;
    if (s + SLOT_MS <= nowMs) continue;
    if (earliest === null || s < earliest) earliest = s;
  }
  if (earliest === null) return null;
  return {
    startsAtMs: earliest,
    inSec: Math.max(0, Math.round((earliest - nowMs) / 1000)),
    runningNow: earliest <= nowMs,
  };
}
