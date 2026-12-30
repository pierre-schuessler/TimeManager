/**
 * Deterministic clock, timer queue and animation-frame scheduler used by the
 * legacy-current-code test suite. No production file knows about it.
 */
/** Real setTimeout pinned at module load (tests swap the global for the fake clock). */
const _realSetTimeout = globalThis.setTimeout;

export function createFakeClock({ now = Date.UTC(2026, 2, 10, 10, 0, 0), reducedMotion = true } = {}) {
  const RealDate = Date;
  const origin = now;
  let current = now;
  let nextId = 1;
  let sequence = 0;
  const timers = new Map();

  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(current);
      else super(...args);
    }
    static now() {
      return current;
    }
  }

  function schedule(type, fn, delay, args, interval) {
    const id = nextId++;
    const due = current + Math.max(0, Number(delay) || 0);
    timers.set(id, {
      id,
      type,
      fn,
      args,
      due,
      interval: type === 'interval' ? Math.max(1, Number(delay) || 0) : null,
      seq: sequence++,
    });
    return id;
  }

  function clear(id) {
    timers.delete(Number(id));
  }

  function nextTimerUpTo(limit) {
    let best = null;
    for (const timer of timers.values()) {
      if (timer.due > limit) continue;
      if (
        !best ||
        timer.due < best.due ||
        (timer.due === best.due && timer.seq < best.seq)
      ) {
        best = timer;
      }
    }
    return best;
  }

  function runDueUpTo(limit) {
    let guard = 0;
    while (true) {
      const timer = nextTimerUpTo(limit);
      if (!timer) break;
      if (++guard > 200000) {
        throw new Error('FakeClock: too many timer iterations (possible infinite loop)');
      }
      current = Math.max(current, timer.due);
      if (timer.type === 'interval') {
        timer.due += timer.interval;
        timer.seq = sequence++;
      } else {
        timers.delete(timer.id);
      }
      timer.fn(...timer.args);
    }
  }

  function advance(ms) {
    const target = current + Math.max(0, Number(ms) || 0);
    runDueUpTo(target);
    current = Math.max(current, target);
    return current;
  }

  function pendingCount() {
    return timers.size;
  }

  /** Jump the clock without replaying every missed interval; pending timers keep their offsets. */
  function jump(ms) {
    const delta = Math.max(0, Number(ms) || 0);
    current += delta;
    for (const timer of timers.values()) timer.due += delta;
    return current;
  }

  const clock = {
    Date: FakeDate,
    reducedMotion,
    get now() {
      return current;
    },
    set now(value) {
      current = value;
    },
    setDate(...args) {
      current = new RealDate(...args).getTime();
    },
    advance,
    jump,
    async tick(ms) {
      advance(ms);
      await flushMicrotasks();
    },
    performanceNow() {
      return current - origin;
    },
    setTimeout(fn, delay = 0, ...args) {
      return schedule('timeout', fn, delay, args, null);
    },
    clearTimeout(id) {
      clear(id);
    },
    setInterval(fn, delay = 0, ...args) {
      return schedule('interval', fn, delay, args, delay);
    },
    clearInterval(id) {
      clear(id);
    },
    requestAnimationFrame(fn) {
      return schedule('timeout', () => fn(current - origin), 16, [], null);
    },
    cancelAnimationFrame(id) {
      clear(id);
    },
    pendingCount,
    clearAll() {
      timers.clear();
    },
  };
  return clock;
}

export async function flushMicrotasks(turns = 8) {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
  // setImmediate exists in Node but NOT in Web Workers, and a bare
  // reference throws ReferenceError there — which would freeze every
  // harness settle() in the worker-based browser runner. Fall back to a
  // macrotask via a REAL setTimeout captured at module load (tests swap
  // the global for the fake clock while running).
  const si = globalThis.setImmediate;
  if (typeof si === 'function') {
    await new Promise((resolve) => si(resolve));
  } else {
    await new Promise((resolve) => _realSetTimeout(resolve, 0));
  }
  for (let i = 0; i < 4; i += 1) {
    await Promise.resolve();
  }
}
