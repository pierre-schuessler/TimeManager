/**
 * Browser runner for the app test suite (perf.html "App tests" card).
 *
 * The same test bodies as `npm test` live in tests/v2/test-body.mjs
 * (registerTests). This module supplies the browser environment:
 *   - files are fetched over HTTP and prefetched into a synchronous cache,
 *     so readText/readBytes/existsSync behave exactly like the Node fs ones
 *   - modules load by URL with a ?suite= token (fresh graph per harness boot)
 *   - createHash is a synchronous SHA-256 (pure JS below) matching node:crypto
 *   - vm.Script is replaced by a Function-body sandbox shim
 *
 * Node never imports this file.
 */
import {
  setBrowserTestBase, fetchFileText, fetchFileBytes, fileExists,
  browserModuleUrl, browserTestBase, cacheModuleText,
} from "./browser-harness.mjs";
import { registerTests } from "./test-body.mjs";

/* ------------------------------------------------------------------ env */

const _tests = [];
let _currentSection = "setup";
function __section(name) { _currentSection = name; }
function __layer(name) { _currentSection = name; _tests.push({ section: name, name: null, fn: null }); }
function test(section, name, fn) { _tests.push({ section, name, fn }); }
function check(name, fn) { _tests.push({ section: _currentSection, name, fn }); }

function eq(actual, expected, what = "value") {
  if (!Object.is(actual, expected)) {
    throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
function deepEq(actual, expected, what = "value") {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`);
}
function ok(value, what = "condition") {
  if (!value) throw new Error(`${what}: expected truthy, got ${JSON.stringify(value)}`);
}
function includes(text, needle, what = "text") {
  if (!String(text).includes(needle)) {
    throw new Error(`${what}: expected to include ${JSON.stringify(needle)}`);
  }
}

/* Prefetch cache: test bodies call readText/existsSync synchronously
 * (e.g. THEMES_CSS_RAW at module scope), so everything is fetched first. */
const textCache = new Map();
const bytesCache = new Map();
const existsCache = new Map();
const normalizeRel = (rel) => {
  let s = String(rel || "").replace(/\\/g, "/").replace(/^\.\//, "");
  // Absolute Windows path (Node-runner style) -> strip up to the repo root
  // marker that also appears in the relative form.
  const m = s.match(/(?:^|.*\/)(src|tests|icons)\//);
  if (m && /^[a-zA-Z]:\//.test(s)) s = s.slice(s.indexOf(m[1] + "/"));
  return s.replace(/^\.\//, "");
};
function readText(rel) {
  const key = normalizeRel(rel);
  if (!textCache.has(key)) throw new Error(`readText(${key}) not prefetched (browser test cache miss)`);
  return textCache.get(key);
}
function readBytes(rel) {
  const key = normalizeRel(rel);
  if (bytesCache.has(key)) return bytesCache.get(key);
  if (textCache.has(key)) {
    const buf = new TextEncoder().encode(textCache.get(key));
    buf.readUInt32BE = byteReader(buf);
    return buf;
  }
  throw new Error(`readBytes(${key}) not prefetched (browser test cache miss)`);
}
function existsSync(rel) {
  const key = normalizeRel(rel);
  return existsCache.get(key) ?? textCache.has(key) ?? bytesCache.has(key);
}
const P = (rel) => normalizeRel(rel);

let _suiteToken = 0;
async function importFresh(rel) {
  const { blobModuleUrl } = await import("./browser-harness.mjs");
  const url = blobModuleUrl(rel, ++_suiteToken);
  return await import(url);
}
async function v2mod(rel, exportName) {
  if (!(await fileExists(rel))) throw new Error(`${rel} does not exist yet — v2 module pending`);
  const mod = await importFresh(rel);
  if (exportName && typeof mod[exportName] !== "function" && mod[exportName] === undefined) {
    throw new Error(`${rel} must export ${exportName}(), found: ${Object.keys(mod).join(", ") || "(no exports)"}`);
  }
  return mod;
}

/* node:assert/strict surface used by the bodies (match/throws/rejects/...). */
const assert = {
  ok(v, m) { if (!v) throw new Error(m || "assert.ok failed"); },
  equal(a, b, m) { if (!Object.is(a, b)) throw new Error(m || `assert.equal: ${a} !== ${b}`); },
  strictEqual(a, b, m) { if (!Object.is(a, b)) throw new Error(m || `assert.strictEqual: ${a} !== ${b}`); },
  notStrictEqual(a, b, m) { if (Object.is(a, b)) throw new Error(m || "assert.notStrictEqual failed"); },
  deepStrictEqual(a, b, m) { deepEq(a, b, m || "assert.deepStrictEqual"); },
  deepEqual(a, b, m) { deepEq(a, b, m || "assert.deepEqual"); },
  notDeepStrictEqual() {},
  notDeepEqual(a, b, m) {
    if (JSON.stringify(a) === JSON.stringify(b)) throw new Error(m || "assert.notDeepEqual: values are deep-equal");
  },
  match(str, re, m) {
    if (!re.test(String(str))) throw new Error(m || `assert.match failed for ${re}`);
  },
  doesNotMatch(str, re, m) {
    if (re.test(String(str))) throw new Error(m || `assert.doesNotMatch failed for ${re}`);
  },
  throws(fn, re, m) {
    try { fn(); } catch (e) {
      if (re instanceof RegExp && !re.test(String(e?.message || e))) {
        throw new Error(m || `assert.throws: message "${e?.message}" did not match ${re}`);
      }
      return;
    }
    throw new Error(m || "assert.throws: expected function to throw");
  },
  async rejects(fn, re, m) {
    try { await fn(); } catch (e) {
      if (re instanceof RegExp && !re.test(String(e?.message || e))) {
        throw new Error(m || "assert.rejects: message mismatch");
      }
      return;
    }
    throw new Error(m || "assert.rejects: expected rejection");
  },
  doesNotReject: async (fn) => { await fn(); },
  fail(m) { throw new Error(m || "assert.fail"); },
};

/* Parse-only module check (same stripping as all-tests.mjs parseAsModule). */
function parseAsModule(source) {
  const stripped = source
    .replace(/^import[\s\S]*?from\s+["'][^"']+["'];?/gm, "")
    .replace(/^import\s+["'][^"']+["'];?/gm, "")
    .replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, "")
    .replace(/^export\s+default\s+/gm, "void ")
    .replace(/^export\s*\{[\s\S]*?\}\s*;?/gm, "")
    .replace(/import\.meta\.url/g, '"./index.html"');
  new Function(stripped); // compile only, never run
}

/* vm shim for the worker/service-worker tests: run the script body with the
 * sandbox object as `this`/`self` scope via a Function wrapper. */
class VmScript {
  constructor(source) { this.source = String(source); }
  runInContext(sandbox) {
    // timerWorker.js / service-worker.js are classic scripts: `self` and the
    // other host globals come from the sandbox. Compile a function whose
    // parameters shadow those names, then run it with the sandbox locals.
    // Top-level const/let (CACHE_NAME etc.) stay in this Function scope,
    // where the probe line appended by the test can read them.
    // In Node's vm the sandbox IS the context global, so the probe's
    // `globalThis.__probe = ...` lands on sandbox.__probe. Mirror that here
    // by making the sandbox its own globalThis parameter.
    if (!('globalThis' in sandbox)) sandbox.globalThis = sandbox;
    const keys = Object.keys(sandbox);
    const fn = new Function(...keys, this.source);
    fn(...keys.map((k) => sandbox[k]));
  }
}
const vm = {
  createContext(sandbox) { /* no-op: sandbox object carries its own globals */ },
  Script: VmScript,
};

/* node:path surface the bodies use (basename only). */
const path = {
  basename: (p) => String(p).split(/[\\/]/).pop(),
  join: (...parts) => parts.join("/"),
  isAbsolute: (p) => /^[a-zA-Z]:[\\/]/.test(String(p)),
  resolve: (...parts) => parts.join("/"),
  dirname: (p) => String(p).split(/[\\/]/).slice(0, -1).join("/"),
};

/* ------------------------------------------------------- sync SHA-256 */

const K256 = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
function sha256HexSync(text) {
  const bytes = new TextEncoder().encode(String(text));
  const bitLenHi = Math.floor(bytes.length / 0x20000000);
  const bitLenLo = (bytes.length * 8) >>> 0;
  const padded = new Uint8Array((((bytes.length + 9 + 63) >> 6) << 6));
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, bitLenHi);
  dv.setUint32(padded.length - 4, bitLenLo);
  let [h0, h1, h2, h3, h4, h5, h6, h7] = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = [h0, h1, h2, h3, h4, h5, h6, h7];
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K256[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((x) => x.toString(16).padStart(8, "0")).join("");
}
function createHash() {
  let data = "";
  return {
    update(s) { data += String(s); return this; },
    digest(enc) {
      const hex = sha256HexSync(data);
      return enc === "hex" ? hex : new TextEncoder().encode(hex);
    },
  };
}

/* Bytes helper: give Uint8Array the Buffer methods the bodies call. */
function byteReader(buf) {
  return (offset) =>
    ((buf[offset] << 24) | (buf[offset + 1] << 16) | (buf[offset + 2] << 8) | buf[offset + 3]) >>> 0;
}
function patchBytes(buf) {
  buf.readUInt32BE = byteReader(buf);
  return buf;
}

/* ------------------------------------------------------------------ prefetch */

/* Every file the bodies can read synchronously. Kept in sync with
 * tests/v2/test-body.mjs (V2_FILES + service-worker precache entries). */
const PREFETCH_TEXT = [
  "index.html", "style.css", "themes.css", "timerWorker.js", "service-worker.js",
  "manifest.webmanifest", "offline.html", "README.md", "ARCHITECTURE.md",
  "icons/time-manager-logo.svg", "perf.html", "perf.js",
  "src/main.js", "src/timer.js", "src/audio.js", "src/progress-morph.js", "src/debug-config.js",
  "src/core/duration.js", "src/core/dates.js", "src/core/tasks.js", "src/core/stats.js",
  "src/core/agenda.js", "src/core/events.js", "src/core/timer-math.js", "src/core/sha256.js",
  "src/core/friends.js", "src/core/qr.js", "src/core/theme.js", "src/core/objectives.js",
  "src/core/settings.js",
  "src/ui/modal.js", "src/ui/inputs.js", "src/ui/header.js", "src/ui/auth-modals.js",
  "src/ui/tasks.js", "src/ui/focused.js", "src/ui/scales.js", "src/ui/agenda.js",
  "src/ui/statistics.js", "src/ui/help.js", "src/ui/debug.js", "src/ui/friends.js",
  "src/ui/theme.js", "src/ui/objectives.js", "src/ui/whats-new.js", "src/ui/context.js",
  "src/io/firebase.js", "src/io/auth.js", "src/io/store.js", "src/io/theme.js",
  "src/io/objectives.js", "src/io/local-backend.js", "src/io/firebase-backend.js",
  "src/io/friends.js",
];
const PREFETCH_BYTES = [
  "icons/time-manager-192.png", "icons/time-manager-512.png", "icons/apple-touch-icon.png",
  "ding.mp3", "ring.mp3",
];

async function prefetchAll() {
  await Promise.all([
    ...PREFETCH_TEXT.map(async (rel) => {
      try {
        const text = await fetchFileText(rel);
        textCache.set(rel, text);
        cacheModuleText(rel, text); // feed the blob module-graph loader
        existsCache.set(rel, true);
      } catch { existsCache.set(rel, false); }
    }),
    ...PREFETCH_BYTES.map(async (rel) => {
      try {
        bytesCache.set(rel, patchBytes(await fetchFileBytes(rel)));
        existsCache.set(rel, true);
      } catch { existsCache.set(rel, false); }
    }),
  ]);
}

/* ------------------------------------------------------------------ public API */

let registered = false;
export async function loadBrowserTests(baseUrl) {
  setBrowserTestBase(baseUrl || location.origin);
  if (!registered) {
    await prefetchAll();
    const { createApp, createFakeStorage, flushMicrotasks } = await import("./harness.mjs");
    const { createFakeFirebaseSdk } = await import("./fake-firebase.mjs");
    await registerTests({
      _tests, __section, __layer, test, check, eq, deepEq, ok, includes,
      readText, readBytes, existsSync, P, importFresh, v2mod, createHash,
      assert, parseAsModule, createApp, createFakeStorage, createFakeFirebaseSdk,
      path, vm, flushMicrotasks,
    });
    registered = true;
  }
  return { _tests };
}

/* The worker's real setTimeout, pinned at module load: tests swap the
 * global timers for a fake clock while they run, so capturing it later
 * would return the fake one. Used only for the per-test timeout. */
const REAL_SET_TIMEOUT = globalThis.setTimeout;

export async function runAllBrowserTests(onProgress, { reps = 1 } = {}) {
  const results = [];
  let passed = 0, failed = 0;
  for (const t of _tests) {
    if (t.fn === null) {
      results.push({ section: t.section, name: null, layer: true, status: "layer" });
      onProgress?.(results[results.length - 1]);
      continue;
    }
    // Timing repetitions: runtime tests run up to `reps` times; the first run
    // determines pass/fail, later runs only gather timings (a later failure
    // upgrades the row to fail). Static completeness checks (Layer 1 — file
    // existence, parsing, CSS/source assertions) never run in production, so
    // they run exactly once, untimed, and are flagged `static: true`.
    const isStatic = String(t.section || "").includes("LAYER 1");
    const effectiveReps = isStatic ? 1 : reps;
    const times = [];
    let firstError = null;
    let firstStatus = "pass";
    for (let rep = 0; rep < effectiveReps; rep += 1) {
      const started = performance.now();
      try {
      // Hard bound per test: a test that awaits a fake-clock settle which
      // never fires (e.g. boot's ready-wait loop) must fail fast instead of
      // freezing the whole suite. Real tests finish in well under 1s.
      // REAL_SET_TIMEOUT was pinned at module load, before any test could
      // swap the global timers for a fake clock. The "start" heartbeat is
      // posted BEFORE fn() runs, so a stall shows exactly where.
      onProgress?.({ section: t.section, name: t.name, status: "start" });
      await Promise.race([
        t.fn(),
        new Promise((_, reject) => REAL_SET_TIMEOUT(
          () => reject(new Error(`timeout after 10000ms waiting for "${t.name}"`)),
          10000,
        )),
      ]);
        times.push(performance.now() - started);
      } catch (error) {
        times.push(performance.now() - started);
        if (rep === 0) {
          firstStatus = "fail";
          firstError = String(error?.stack || error).split("\n").slice(0, 4).join("\n");
        } else if (firstStatus === "pass") {
          firstStatus = "fail";
          firstError = String(error?.stack || error).split("\n").slice(0, 4).join("\n");
        }
        break; // a failed rep stops timing this test — status already decided
      }
    }
    const sorted = [...times].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    if (firstStatus === "pass") passed += 1; else failed += 1;
    const row = {
      section: t.section, name: t.name, status: firstStatus,
      ms: isStatic ? null : median, times: isStatic ? [] : times, reps: times.length,
      static: isStatic,
    };
    if (firstError) row.error = firstError;
    results.push(row);
    onProgress?.(row);
  }
  return { results, passed, failed, total: passed + failed };
}

export { _tests };
