/**
 * Time Manager v2 — the complete test suite for the modular refactor, in ONE file.
 *
 * SPEC-FIRST: this suite defines the v2 API in ARCHITECTURE.md. It is expected to
 * fail until the production code is migrated to src/. Every future module is
 * loaded lazily inside its own test, so a missing module is a readable ✗
 * ("src/core/duration.js does not exist yet") rather than a crash — and the
 * suite stays runnable (and mostly red) from day one.
 *
 * Run it with:
 *   node tests/v2/all-tests.mjs            (or: npm run test:v2)
 *   node tests/v2/all-tests.mjs --no-color (plain output for logs/CI)
 *
 * Every test prints a green check / red cross. Exit code 1 if anything fails.
 *
 * Layers, run in order:
 *   1. completeness - every planned file exists, parses, is reachable, and the
 *                     boundaries hold (only io/firebase.js imports the CDN;
 *                     ui/core/timer never touch storage or Firebase directly;
 *                     index.html has no inline onclick handlers).
 *   2. core math & logic - the pure helpers from v1, now as real modules:
 *                     durations, dates, alerts, stats, subtask normalization,
 *                     timer baselines, workable-time, morph helpers, workers.
 *   3. io: store, backends & auth - the state hub (cache, lazy sections,
 *                     day-partitioned agenda), both backends behind it, and
 *                     separate login/signup with migrate-and-wipe semantics.
 *   4. ui rendering - the app booted in the fake browser: header auth states,
 *                     static assets, boot/loading, statistics/help/details.
 *   5. e2e journeys - full user flows of v2: task/subtask/scale CRUD, timer
 *                     ticks, agenda drags writing day nodes, focused view,
 *                     signup migration, login/logout, persistence & reloads.
 *
 * The fake browser has no layout engine, real audio or network, so pixels,
 * sound output and live Firebase transport are out of scope.
 *
 * No production file is modified. Dependencies: none (Node >= 20.11).
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';
import { createHash } from 'node:crypto';

import { registerTests } from './test-body.mjs';

register(new URL('./firebase-cdn-loader.mjs', import.meta.url).href);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const useColor = !process.argv.includes('--no-color') && process.env.NO_COLOR === undefined;
const paint = (code, text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);

/* ------------------------------------------------------------- shared runner */

const _tests = [];
let _currentSection = 'setup';
function __section(name) { _currentSection = name; }
function __layer(name) { _currentSection = name; _tests.push({ section: name, name: null, fn: null }); }
function test(section, name, fn) { _tests.push({ section, name, fn }); }
function check(name, fn) { _tests.push({ section: _currentSection, name, fn }); }

function eq(actual, expected, what = 'value') {
  if (!Object.is(actual, expected)) {
    throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
function deepEq(actual, expected, what = 'value') {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`);
}
function ok(value, what = 'condition') {
  if (!value) throw new Error(`${what}: expected truthy, got ${JSON.stringify(value)}`);
}
function includes(text, needle, what = 'text') {
  if (!String(text).includes(needle)) {
    throw new Error(`${what}: expected to include ${JSON.stringify(needle)}`);
  }
}

const P = (rel) => path.join(ROOT, rel);
const readText = (rel) => readFileSync(P(rel), 'utf8');
const readBytes = (rel) => readFileSync(path.isAbsolute(rel) ? rel : P(rel));

// The shared harness boots index.html -> src/main.js into the fake browser.
let _suiteToken = 0;
async function importFresh(rel) {
  const url = pathToFileURL(P(rel)).href + `?suite=${++_suiteToken}`;
  return import(url);
}

/** Import a planned v2 module, failing with a readable message while it is missing. */
async function v2mod(rel, exportName) {
  if (!existsSync(P(rel))) throw new Error(`${rel} does not exist yet — v2 module pending`);
  const mod = await importFresh(rel);
  if (exportName && typeof mod[exportName] !== 'function' && mod[exportName] === undefined) {
    throw new Error(`${rel} must export ${exportName}(), found: ${Object.keys(mod).join(', ') || '(no exports)'}`);
  }
  return mod;
}

function parseAsModule(source, filename) {
  const stripped = source
    .replace(/^import[\s\S]*?from\s+["'][^"']+["'];?/gm, '')
    .replace(/^import\s+["'][^"']+["'];?/gm, '')
    .replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, '')
    .replace(/^export\s+default\s+/gm, 'void ')
    .replace(/^export\s*\{[\s\S]*?\}\s*;?/gm, '')
    .replace(/import\.meta\.url/g, '"./index.html"');
  new vm.Script(stripped, { filename });
}

// Shared fake-browser harness used by the UI/E2E layers.
const { createApp, createFakeStorage, flushMicrotasks } = await import('./harness.mjs');
const { createFakeFirebaseSdk } = await import('./fake-firebase.mjs');

await registerTests({
  _tests, __section, __layer, test, check, eq, deepEq, ok, includes,
  readText, readBytes, existsSync, P, importFresh, v2mod, createHash,
  assert, parseAsModule, createApp, createFakeStorage, createFakeFirebaseSdk,
  path, vm, flushMicrotasks,
});

/* ------------------------------------------------------------- run all */

console.log(paint('1', 'Time Manager v2 - complete test suite (spec-first, modular refactor)'));
console.log(paint('2', '1 completeness   2 core math & logic   3 io: store/backends/auth   4 ui rendering   5 e2e journeys'));
console.log(paint('2', 'Not covered (needs a real browser/network): layout & pixels, audio output, live Firebase transport'));
console.log('');

const _started = Date.now();
let _passed = 0;
let _failed = 0;
let _section = null;
const _failures = [];

for (const { section, name, fn } of _tests) {
  if (fn === null) {
    _section = section;
    console.log('\n' + paint('35;1', section.slice('__LAYER__ '.length)));
    console.log(paint('35', '='.repeat(60)));
    continue;
  }
  if (section !== _section) {
    _section = section;
    if (section.startsWith('__LAYER__ ')) {
      console.log('\n' + paint('35;1', section.slice('__LAYER__ '.length)));
      console.log(paint('35', '='.repeat(60)));
    } else {
      console.log(`\n${paint('36;1', section)}`);
      console.log(paint('36', '-'.repeat(Math.min(60, section.length + 2))));
    }
  }
  try {
    await fn();
    _passed += 1;
    console.log(`  ${paint('32', String.fromCharCode(0x2713))} ${name}`);
  } catch (error) {
    _failed += 1;
    _failures.push(`${section}: ${name}`);
    console.log(`  ${paint('31', String.fromCharCode(0x2717))} ${paint('31', name)}`);
    const detail = String(error?.stack || error).split('\n').slice(0, 4).join('\n      ');
    console.log(paint('31', `      ${detail}`));
  }
}

const _total = _passed + _failed;
const _ms = Date.now() - _started;
console.log('');
if (_failed === 0) {
  console.log(paint('32;1', `${String.fromCharCode(0x2713)} All ${_total} tests passed (${_ms}ms)`));
} else {
  console.log(paint('31;1', `${String.fromCharCode(0x2717)} ${_failed} of ${_total} tests failed (${_passed} passed, ${_ms}ms)`));
  for (const f of _failures) console.log(paint('31', `  ${String.fromCharCode(0x2717)} ${f}`));
}
process.exit(_failed === 0 ? 0 : 1);
