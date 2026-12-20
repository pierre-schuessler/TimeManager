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

/* ------------------------------------------------- shared harness helpers */

const q = (root, sel) => root.querySelector(sel);
const qa = (root, sel) => [...root.querySelectorAll(sel)];
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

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

/* Shared fake-browser harness used by the UI/E2E layers. */
const { createApp } = await import('./harness.mjs');
const { createFakeStorage } = await import('./harness.mjs');
const { createFakeFirebaseSdk } = await import('./fake-firebase.mjs');

/* =================================================================== */
/*  LAYER 1 - completeness: all files, all functions, clear boundaries */
/* =================================================================== */

__layer('__LAYER__ LAYER 1 - COMPLETENESS (files & functions)');

// --- every planned file exists ---
const V2_FILES = [
  'index.html', 'style.css', 'timerWorker.js', 'service-worker.js',
  'manifest.webmanifest', 'offline.html', 'ding.mp3', 'ring.mp3', 'README.md',
  'icons/time-manager-192.png', 'icons/time-manager-512.png', 'icons/apple-touch-icon.png',
  'icons/time-manager-logo.svg',
  'src/main.js', 'src/timer.js', 'src/audio.js', 'src/progress-morph.js',
  'src/core/duration.js', 'src/core/dates.js', 'src/core/tasks.js',
  'src/core/stats.js', 'src/core/agenda.js', 'src/core/timer-math.js',
  'src/core/sha256.js', 'src/debug-config.js',
  'src/ui/modal.js', 'src/ui/header.js', 'src/ui/auth-modals.js',
  'src/ui/tasks.js', 'src/ui/focused.js', 'src/ui/scales.js',
  'src/ui/agenda.js', 'src/ui/statistics.js', 'src/ui/help.js',
  'src/ui/debug.js',
  'src/io/firebase.js', 'src/io/auth.js', 'src/io/store.js',
  'src/io/local-backend.js', 'src/io/firebase-backend.js',
  'ARCHITECTURE.md',
];

check('all application files exist on disk (current + planned src/)', () => {
  for (const rel of V2_FILES) ok(existsSync(P(rel)), rel + ' must exist');
});

check('every file the service worker precaches exists on disk', () => {
  const listed = [...readText('service-worker.js').matchAll(/['"](\.[^'"]+)['"]/g)].map((m) => m[1]);
  const shellFiles = listed.filter((e) => e !== './' && !e.startsWith('time-manager'));
  ok(shellFiles.length >= 8, 'precache list found (' + shellFiles.length + ')');
  for (const entry of shellFiles) {
    // v2 precaches src/** — entries that do not exist yet are the migration's job.
    const missing = !existsSync(P(entry.replace(/^\.\//, '')));
    if (missing) throw new Error(entry + ' must exist');
  }
});

check('manifest.webmanifest is valid JSON with icons at their declared sizes', () => {
  const manifest = JSON.parse(readText('manifest.webmanifest'));
  for (const icon of manifest.icons) {
    const f = P(icon.src.replace(/^\.\//, ''));
    ok(existsSync(f), icon.src + ' must exist');
    const buf = readFileSync(f);
    eq(buf.readUInt32BE(16) + 'x' + buf.readUInt32BE(20), icon.sizes, icon.src + ' dimensions');
  }
});

// --- every planned source file parses as an ES module ---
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

for (const rel of V2_FILES.filter((f) => f.endsWith('.js'))) {
  check(`${rel} parses as a module`, () => {
    ok(existsSync(P(rel)), rel + ' must exist first');
    parseAsModule(readText(rel), rel);
  });
}

check('style.css has balanced braces', () => {
  const cssSrc = readText('style.css');
  let depth = 0;
  for (let i = 0; i < cssSrc.length; i += 1) {
    const c = cssSrc[i];
    if (c === '/' && cssSrc[i + 1] === '*') { i = cssSrc.indexOf('*/', i + 2) + 1; continue; }
    if (c === '{') depth += 1;
    if (c === '}') { depth -= 1; if (depth < 0) throw new Error('unmatched closing brace'); }
  }
  eq(depth, 0, 'unclosed CSS blocks');
});

// --- boundaries: the whole point of the refactor ---
check('only src/io/firebase.js imports Firebase from the CDN', () => {
  const offenders = [];
  for (const rel of V2_FILES.filter((f) => f.startsWith('src/') && f.endsWith('.js'))) {
    const src = readText(rel);
    if (/from\s+["']https:\/\/www\.gstatic\.com\/firebasejs\//.test(src) && rel !== 'src/io/firebase.js') {
      offenders.push(rel);
    }
  }
  deepEq(offenders, [], 'CDN importers');
  includes(readText('src/io/firebase.js'), 'firebasejs/12.16.0/firebase-app.js', 'firebase.js app import');
  includes(readText('src/io/firebase.js'), 'firebasejs/12.16.0/firebase-auth.js', 'firebase.js auth import');
  includes(readText('src/io/firebase.js'), 'firebasejs/12.16.0/firebase-database.js', 'firebase.js database import');
});

check('only src/io/* touches localStorage (ui/, core/, timer.js stay storage-free)', () => {
  const offenders = [];
  for (const rel of V2_FILES.filter((f) => f.startsWith('src/') && f.endsWith('.js'))) {
    if (rel.startsWith('src/io/')) continue;
    if (/localStorage\s*\./.test(readText(rel))) offenders.push(rel);
  }
  deepEq(offenders, [], 'localStorage users outside io/');
});

check('ui/ and core/ never import io backends directly (they go through the store)', () => {
  for (const rel of V2_FILES.filter((f) => f.startsWith('src/ui/') || f.startsWith('src/core/'))) {
    const src = readText(rel);
    ok(!/from\s+["'].*(local-backend|firebase-backend|firebase\.js)["']/.test(src),
      rel + ' must not import a backend');
  }
});

check('src/io/store.js is the only store hub (no separate backend-interface file)', () => {
  eq(existsSync(P('src/io/backend.js')), false, 'backend.js must not exist — store.js IS the interface');
  ok(existsSync(P('src/io/store.js')), 'store.js must exist');
});

check('index.html loads src/main.js and has no inline onclick handlers', () => {
  const html = readText('index.html');
  includes(html, '<script type="module" src="src/main.js">', 'index.html entry point');
  eq(/onclick\s*=/.test(html), false, 'no inline onclick attributes');
  eq(/src="script\.js"/.test(html), false, 'old script.js entry gone');
});

check('index.html has no Migrate button (signup replaces it)', () => {
  const html = readText('index.html');
  eq(html.includes('btn-migrate'), false, 'btn-migrate must be gone');
  eq(html.includes('migrate'), false, 'no Migrate UI anywhere in the shell');
});

check('every planned module is reachable (imported by something, or the entry point)', () => {
  const allSrc = V2_FILES.filter((f) => f.endsWith('.js'))
    .map((rel) => readText(rel)).join('\n');
  for (const rel of V2_FILES.filter((f) => f.startsWith('src/') && f.endsWith('.js'))) {
    if (rel === 'src/main.js') continue; // entry point, loaded by index.html
    const base = path.basename(rel);
    ok(allSrc.split(base).length - 1 >= 1, rel + ' is imported somewhere');
  }
});

// --- audio assets ---
for (const file of ['ding.mp3', 'ring.mp3']) {
  check(`${file} is a non-trivial MP3`, () => {
    const buf = readFileSync(P(file));
    ok(buf.length > 10000, `${file} size`);
    const isId3 = buf.subarray(0, 3).toString() === 'ID3';
    const isFrameSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    ok(isId3 || isFrameSync, `${file} header`);
  });
}

/* =================================================================== */
/*  LAYER 2 - core math & logic (pure modules, no DOM, no storage)     */
/* =================================================================== */

__layer('__LAYER__ LAYER 2 - MATH & LOGIC (core modules)');

__section('core/duration');

check('formatDuration formats milliseconds as HH:MM:SS(:DD)', async () => {
  const { formatDuration } = await v2mod('src/core/duration.js', 'formatDuration');
  for (const [ms, expected] of [
    [0, '00:00:00'], [999, '00:00:00'], [61000, '00:01:01'],
    [3661000, '01:01:01'], [90061000, '01:01:01:01'], [-1500, '-00:00:01'],
  ]) eq(formatDuration(ms), expected, `formatDuration(${ms})`);
});

check('formatDurationInput formats seconds as human input', async () => {
  const { formatDurationInput } = await v2mod('src/core/duration.js', 'formatDurationInput');
  for (const [secs, expected] of [
    [0, '0s'], [45, '45s'], [90, '1min 30s'], [3600, '1h'],
    [3661, '1h 1min 1s'], [7200, '2h'], [-5, '0s'], [90.9, '1min 30s'],
  ]) eq(formatDurationInput(secs), expected, `formatDurationInput(${secs})`);
});

check('parseDurationInput parses human input to seconds (null when invalid)', async () => {
  const { parseDurationInput } = await v2mod('src/core/duration.js', 'parseDurationInput');
  for (const [input, expected] of [
    ['', 0], [null, 0], ['45', 2700], ['45s', 45], ['45m', 2700], ['45min', 2700],
    ['1h', 3600], ['1h 30min', 5400], ['1h30min15s', 5415], ['1h 15', 4500],
    ['2min 30', 150], ['1h 2min 30s', 3750], ['  1h   5min  ', 3900],
  ]) eq(parseDurationInput(input), expected, `parseDurationInput(${JSON.stringify(input)})`);
  for (const input of ['abc', '1x', '1h 30s 45', '999999999999999999999s']) {
    eq(parseDurationInput(input), null, `parseDurationInput(${JSON.stringify(input)}) === null`);
  }
});

check('duration input round-trips and prefix/validity checks behave', async () => {
  const d = await v2mod('src/core/duration.js', 'formatDurationInput');
  for (const secs of [0, 45, 2700, 5415, 90061]) {
    eq(d.parseDurationInput(d.formatDurationInput(secs)), secs, `round-trip ${secs}s`);
  }
  for (const [input, expected] of [['', true], ['1', true], ['1h ', true], ['min', true], ['abc', false], ['1h abc', false]]) {
    eq(d.isDurationInputPrefix(input), expected, `isDurationInputPrefix(${JSON.stringify(input)})`);
  }
  eq(d.isValidDurationInput('1h 30min'), true);
  eq(d.isValidDurationInput('abc'), false);
});

__section('core/dates');

check('getSafeIsoString drops milliseconds and ends with Z', async () => {
  const { getSafeIsoString } = await v2mod('src/core/dates.js', 'getSafeIsoString');
  eq(getSafeIsoString(new Date('2026-01-02T03:04:05.999Z')), '2026-01-02T03:04:05Z');
});

check('getLocalYYYYMMDD uses the local calendar day', async () => {
  const { getLocalYYYYMMDD } = await v2mod('src/core/dates.js', 'getLocalYYYYMMDD');
  eq(getLocalYYYYMMDD(new Date(2024, 0, 5, 12, 0)), '2024-01-05');
  eq(getLocalYYYYMMDD(new Date(2024, 11, 31, 23, 59)), '2024-12-31');
});

check('addCalendarDays rolls over month ends', async () => {
  const { addCalendarDays } = await v2mod('src/core/dates.js', 'addCalendarDays');
  const d = addCalendarDays(new Date(2026, 0, 31, 10), 1);
  eq([d.getFullYear(), d.getMonth(), d.getDate()].join('-'), '2026-1-1');
});

check('getCalendarDayStart zeroes the time of day', async () => {
  const { getCalendarDayStart } = await v2mod('src/core/dates.js', 'getCalendarDayStart');
  const d = getCalendarDayStart(new Date(2026, 5, 15, 17, 45, 30, 500));
  eq([d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()].join(','), '0,0,0,0');
});

check('getCalendarDurationEnd adds whole calendar days (junk-safe)', async () => {
  const { getCalendarDurationEnd } = await v2mod('src/core/dates.js', 'getCalendarDurationEnd');
  eq(getCalendarDurationEnd(new Date(2026, 0, 1, 12), 7), new Date(2026, 0, 8, 12).getTime());
  eq(getCalendarDurationEnd(new Date(2026, 0, 1, 12), 'junk'), new Date(2026, 0, 1, 12).getTime());
});

__section('core/stats & countdown text');

check('formatGiveUpCountdown formats ms as a human countdown', async () => {
  const { formatGiveUpCountdown } = await v2mod('src/core/stats.js', 'formatGiveUpCountdown');
  for (const [ms, expected] of [
    [0, '0s'], [-5000, '0s'], [500, '1s'], [60000, '1m 0s'],
    [3600000, '1h 0m 0s'], [5400000, '1h 30m 0s'],
    [86400000, '1d 0h 0m 0s'], [90061000, '1d 1h 1m 1s'],
  ]) eq(formatGiveUpCountdown(ms), expected, `formatGiveUpCountdown(${ms})`);
});

check('formatAlertMinutes formats minutes compactly', async () => {
  const { formatAlertMinutes } = await v2mod('src/core/stats.js', 'formatAlertMinutes');
  for (const [mins, expected] of [
    [0, '0m'], [-5, '0m'], [45, '45m'], [59.6, '1h'], [60, '1h'],
    [61, '1h 01m'], [120, '2h'], [1440, '1d'], [1500, '1d 1h'], [2940, '2d 1h'],
  ]) eq(formatAlertMinutes(mins), expected, `formatAlertMinutes(${mins})`);
});

check('isRealProgressStat / getStatTotalWork classify and total correctly', async () => {
  const s = await v2mod('src/core/stats.js', 'isRealProgressStat');
  for (const [label, stat, expected] of [
    ['null', null, false], ['a string', 'x', false], ['empty object', {}, true],
    ['"User Gave Up"', { name: 'User Gave Up' }, false], ['a normal stat', { name: 'Daily' }, true],
  ]) eq(s.isRealProgressStat(stat), expected, `isRealProgressStat(${label})`);
  for (const [label, stat, expected] of [
    ['empty stat', {}, 0],
    ['sums task elapsed', { tasks: [{ elapsed: 60 }, { elapsed: 30 }] }, 90],
    ['rawElapsed takes precedence', { tasks: [{ elapsed: 10, rawElapsed: 5 }] }, 5],
    ['negative work is clamped', { tasks: [{ rawElapsed: -5 }] }, 0],
    ['timeWorked wins when larger', { timeWorked: 500, tasks: [{ elapsed: 10 }] }, 500],
  ]) eq(s.getStatTotalWork(stat), expected, `getStatTotalWork: ${label}`);
});

__section('core/agenda');

check('buildTimeAlert: plenty / exactly enough / short / nothing fits', async () => {
  const { buildTimeAlert } = await v2mod('src/core/agenda.js', 'buildTimeAlert');
  let alert = buildTimeAlert(3600000, 1800000);
  eq(alert.title, '30m free time left', 'plenty title');
  includes(alert.bodyHtml, '30m of work to do');
  includes(alert.bodyHtml, '30m free');
  eq(buildTimeAlert(3600000, 3600000).title, 'No free time left', 'exact title');
  alert = buildTimeAlert(1800000, 3600000);
  eq(alert.title, "You're 30m short today", 'short title');
  includes(alert.bodyHtml, '30m will fit');
  includes(alert.bodyHtml, 'width:50%');
  alert = buildTimeAlert(0, 3600000);
  eq(alert.title, "You're 1h short today", 'none title');
  includes(alert.bodyHtml, 'Nothing will fit');
  eq(buildTimeAlert(59999, 60001).title, "You're 2m short today", 'sub-minute rounding');
});

check('getWorkableTimeBetween subtracts busy 15-minute slots (flat-map input)', async () => {
  const { getWorkableTimeBetween } = await v2mod('src/core/agenda.js', 'getWorkableTimeBetween');
  const dayStart = new Date(2026, 0, 1, 0, 0).getTime();
  const busyAt = (offsetMs) => ({ busy: true, iso: new Date(dayStart + offsetMs).toISOString() });
  eq(getWorkableTimeBetween(dayStart, dayStart + 3600000, {}), 3600000, 'no busy blocks');
  eq(getWorkableTimeBetween(dayStart, dayStart + 3600000, { a: busyAt(0) }), 2700000, 'one busy slot');
  eq(getWorkableTimeBetween(dayStart + 900000, dayStart + 3600000, { a: busyAt(0) }), 2700000, 'partial overlap');
  const agenda = {
    idle: { busy: false, iso: new Date(dayStart).toISOString() },
    later: busyAt(7200000),
    noIso: { busy: true },
  };
  eq(getWorkableTimeBetween(dayStart, dayStart + 3600000, agenda), 3600000, 'outside/idle ignored');
  eq(getWorkableTimeBetween(dayStart, dayStart, {}), 0, 'empty span');
  eq(getWorkableTimeBetween(dayStart + 10, dayStart, {}), 0, 'reversed span');
});

check('agenda day/slot helpers round-trip ISO <-> YYYY/MM/DD/HH:MM', async () => {
  const a = await v2mod('src/core/agenda.js', 'slotKeyForIso');
  // local-time slot key for a known local instant, and back
  const d = new Date(2026, 2, 10, 8, 15, 0, 0);
  const key = a.slotKeyForIso(d.toISOString());
  eq(key, '08:15', 'local slot key');
  eq(a.dayKeyForDate(d), '2026/03/10', 'day key');
  eq(a.agendaPathForIso(d.toISOString()), 'agenda/2026/03/10/08:15', 'full path');
  const back = a.isoForSlot('2026/03/10', '08:15');
  eq(new Date(back).getTime(), d.getTime(), 'round-trip instant');
});

check('flattenAgendaDay / nestAgenda convert between day node and slot map', async () => {
  const a = await v2mod('src/core/agenda.js', 'nestAgenda');
  const dayNode = { '08:00': { busy: true }, '08:15': { busy: false, tasksWorked: { t1: 480 } } };
  const nested = a.nestAgendaDay('2026/03/10', dayNode);
  deepEq(nested, { '2026-03-10T08:00:00': dayNode['08:00'], '2026-03-10T08:15:00': dayNode['08:15'] });
  deepEq(a.flattenAgendaDay(nested), dayNode);
});

__section('core/tasks');

check('normalizeSubtasks(null/undefined/garbage) === {}', async () => {
  const { normalizeSubtasks } = await v2mod('src/core/tasks.js', 'normalizeSubtasks');
  deepEq(normalizeSubtasks(null), {});
  deepEq(normalizeSubtasks(undefined), {});
  deepEq(normalizeSubtasks('junk'), {});
});

check('normalizeSubtasks turns an array into an id map and resets done flags', async () => {
  const { normalizeSubtasks } = await v2mod('src/core/tasks.js', 'normalizeSubtasks');
  const out = normalizeSubtasks([
    { name: 'a', done: true, deleteAt: 123 },
    { name: 'b' },
    null,
  ]);
  deepEq(Object.keys(out), ['0', '1'], 'keys');
  eq(out['0'].done, false, 'done reset');
  eq('deleteAt' in out['0'], false, 'deleteAt removed');
  eq(out['0'].id, '0', 'id assigned');
});

check('normalizeSubtasks keeps an existing subtask id over the map key', async () => {
  const { normalizeSubtasks } = await v2mod('src/core/tasks.js', 'normalizeSubtasks');
  const out = normalizeSubtasks({ key1: { id: 'real', name: 'a', deleteTimeout: 9 } });
  deepEq(Object.keys(out), ['real'], 'keys');
  eq('deleteTimeout' in out.real, false, 'deleteTimeout removed');
});

check('escapeHtml escapes all five HTML-special characters', async () => {
  const { escapeHtml } = await v2mod('src/core/tasks.js', 'escapeHtml');
  eq(escapeHtml(`<a href="x">'&'`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;');
  eq(escapeHtml(null), '');
  eq(escapeHtml(undefined), '');
  eq(escapeHtml(42), '42');
});

__section('core/timer-math');

check('getTimerBaseline returns a deep copy of recorded times', async () => {
  const { getTimerBaseline } = await v2mod('src/core/timer-math.js', 'getTimerBaseline');
  const task = { times: { s1: { elapsed: 100 } } };
  const base = getTimerBaseline(task);
  deepEq(base, { s1: { elapsed: 100 } });
  base.s1.elapsed = 0;
  eq(task.times.s1.elapsed, 100, 'original untouched');
});

check('getTimerBaseline prefers an existing timerBaseline', async () => {
  const { getTimerBaseline } = await v2mod('src/core/timer-math.js', 'getTimerBaseline');
  const task = { times: { s1: { elapsed: 999 } }, timerBaseline: { s1: { elapsed: 50 } } };
  eq(getTimerBaseline(task).s1.elapsed, 50);
});

check('getTimerBaseline subtracts the already-recorded running session', async () => {
  const { getTimerBaseline } = await v2mod('src/core/timer-math.js', 'getTimerBaseline');
  const task = {
    times: { s1: { elapsed: 1000 } }, running: true,
    startedAt: 1000000, lastTimerUpdateAt: 1060000,
  };
  eq(getTimerBaseline(task).s1.elapsed, 940);
  const before = { ...task, lastTimerUpdateAt: 999000 };
  eq(getTimerBaseline(before).s1.elapsed, 1000, 'session recorded before start ignored');
});

check('getAgendaRecordedAt prefers the stored value, then falls back sanely', async () => {
  const { getAgendaRecordedAt } = await v2mod('src/core/timer-math.js', 'getAgendaRecordedAt');
  eq(getAgendaRecordedAt({ agendaRecordedAt: 42 }, 100), 42);
  eq(getAgendaRecordedAt({ lastTimerUpdateAt: 150 }, 100), 150);
  eq(getAgendaRecordedAt({ lastTimerUpdateAt: 50 }, 100), 100);
  eq(getAgendaRecordedAt({}, 100), 100);
});

__section('progress-morph');

check('ease() pins 0 and 1, clamps, and is monotonic', async () => {
  const m = await v2mod('src/progress-morph.js', 'ease');
  eq(m.ease(0), 0);
  eq(m.ease(1), 1);
  eq(m.ease(0.5), 0.5);
  eq(m.ease(-3), 0, 'clamp low');
  eq(m.ease(7), 1, 'clamp high');
  let prev = -Infinity;
  for (let v = 0; v <= 1.001; v += 0.1) {
    const cur = m.ease(Math.min(v, 1));
    ok(cur >= prev, `ease monotonic at ${v.toFixed(1)}`);
    prev = cur;
  }
});

check('group keys are namespaced by task / time scale; registries start empty', async () => {
  const m = await v2mod('src/progress-morph.js', 'taskProgressGroupKey');
  eq(m.taskProgressGroupKey('abc'), 'task:abc');
  eq(m.timeScaleProgressGroupKey('abc'), 'time-scale:abc');
  ok(m.expandedProgressGroups instanceof Set, 'expandedProgressGroups is a Set');
  ok(m.hoverOnlyProgressGroups instanceof Set, 'hoverOnlyProgressGroups is a Set');
  eq(m.expandedProgressGroups.size, 0);
});

__section('workers');

function loadTimerWorker() {
  const messages = [];
  const intervals = new Map();
  const cleared = [];
  let nextId = 1;
  const sandbox = {
    self: { onmessage: null, postMessage: (msg) => messages.push(msg) },
    setInterval: (cb, ms) => { const id = nextId++; intervals.set(id, { cb, ms }); return id; },
    clearInterval: (id) => { cleared.push(id); intervals.delete(id); },
  };
  vm.createContext(sandbox);
  new vm.Script(readText('timerWorker.js')).runInContext(sandbox);
  return { sandbox, messages, intervals, cleared };
}

check('timerWorker "start" ticks every 1000ms', () => {
  const w = loadTimerWorker();
  w.sandbox.self.onmessage({ data: 'start' });
  eq(w.intervals.size, 1, 'active intervals');
  const [{ cb, ms }] = [...w.intervals.values()];
  eq(ms, 1000, 'interval');
  cb(); cb();
  deepEq(w.messages, ['tick', 'tick'], 'messages');
});

check('timerWorker restart replaces the interval; "stop" clears it', () => {
  const w = loadTimerWorker();
  w.sandbox.self.onmessage({ data: 'start' });
  w.sandbox.self.onmessage({ data: 'start' });
  eq(w.intervals.size, 1, 'one interval after restart');
  eq(w.cleared.length, 2, 'clearInterval calls');
  eq(w.cleared[1], 1, 'first interval id cleared');
  w.sandbox.self.onmessage({ data: 'stop' });
  eq(w.intervals.size, 0, 'no intervals after stop');
  w.sandbox.self.onmessage({ data: 'bogus' });
  eq(w.intervals.size, 0, 'unknown messages ignored');
});

__section('service-worker');

function loadServiceWorker(fetchImpl) {
  const handlers = {};
  const stores = new Map();
  const deleted = [];
  const calls = { skipWaiting: 0, claim: 0, added: null };
  const cacheFor = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      addAll: async (urls) => {
        calls.added = [...urls];
        for (const u of urls) store.set(new URL(u, 'https://example.com/').href, `cached:${u}`);
      },
    };
  };
  const sandbox = {
    URL,
    fetch: fetchImpl,
    caches: {
      open: cacheFor,
      keys: async () => [...stores.keys(), 'time-manager-shell-v0', 'unrelated-v9'],
      delete: async (name) => { deleted.push(name); stores.delete(name); return true; },
      match: async (req) => {
        const url = typeof req === 'string' ? req : req.url;
        for (const store of stores.values()) if (store.has(url)) return store.get(url);
        return undefined;
      },
    },
    self: {
      addEventListener: (type, cb) => { handlers[type] = cb; },
      location: { origin: 'https://example.com' },
      registration: { scope: 'https://example.com/' },
      skipWaiting: () => { calls.skipWaiting += 1; },
      clients: { claim: () => { calls.claim += 1; } },
    },
  };
  vm.createContext(sandbox);
  new vm.Script(`${readText('service-worker.js')}\n;globalThis.__probe = { CACHE_NAME, APP_SHELL, OFFLINE_URL };`)
    .runInContext(sandbox);
  return { sandbox, handlers, stores, deleted, calls, probe: sandbox.__probe };
}

const swNetwork = () => Promise.resolve('network-response');
const swOffline = () => Promise.reject(new Error('network down'));

check('SW precaches the v2 shell (src/ modules, no old script.js)', async () => {
  const sw = loadServiceWorker(swNetwork);
  let waited = null;
  sw.handlers.install({ waitUntil: (p) => { waited = p; } });
  await waited;
  deepEq(sw.calls.added, sw.probe.APP_SHELL, 'cached urls');
  eq(sw.calls.skipWaiting, 1, 'skipWaiting');
  for (const entry of sw.probe.APP_SHELL) {
    ok(!entry.includes('script.js'), `shell must not precache retired script.js (${entry})`);
  }
  for (const entry of ['./src/main.js', './src/io/store.js', './src/io/firebase-backend.js', './timerWorker.js']) {
    ok(sw.probe.APP_SHELL.includes(entry), `shell includes ${entry}`);
  }
});

check('SW activate deletes only outdated shell caches and claims clients', async () => {
  const sw = loadServiceWorker(swNetwork);
  let waited = null;
  sw.handlers.activate({ waitUntil: (p) => { waited = p; } });
  await waited;
  includes(sw.deleted.join(','), 'time-manager-shell-v0', 'old cache deleted');
  eq(sw.deleted.includes('unrelated-v9'), false, 'unrelated cache kept');
  eq(sw.deleted.includes(sw.probe.CACHE_NAME), false, 'current cache kept');
  eq(sw.calls.claim, 1, 'claim calls');
});

async function swFetch(sw, request) {
  const event = {
    request,
    responded: null,
    respondWith(p) { this.responded = p; },
  };
  sw.handlers.fetch(event);
  return event;
}

check('SW fetch is network-first with cache + offline-navigation fallbacks', async () => {
  const sw = loadServiceWorker(swNetwork);
  const req = { method: 'GET', url: 'https://example.com/style.css', mode: '' };
  eq(await (await swFetch(sw, req)).responded, 'network-response');
  const post = await swFetch(sw, { method: 'POST', url: 'https://example.com/', mode: '' });
  eq(post.responded, null, 'POST untouched');
  const cross = await swFetch(sw, { method: 'GET', url: 'https://cdn.example.net/x.js', mode: '' });
  eq(cross.responded, null, 'cross-origin untouched');

  const off = loadServiceWorker(swOffline);
  let waited = null;
  off.handlers.install({ waitUntil: (p) => { waited = p; } });
  await waited;
  eq(await (await swFetch(off, req)).responded, 'cached:./style.css', 'cache fallback');
  const nav = { method: 'GET', url: 'https://example.com/deep/page', mode: 'navigate' };
  eq(await (await swFetch(off, nav)).responded, 'cached:./offline.html', 'offline page fallback');
});

__section('core/sha256');

check('sha256Hex matches standard vectors, multi-block input, and Unicode', async () => {
  const { sha256Hex } = await v2mod('src/core/sha256.js', 'sha256Hex');
  eq(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'empty string');
  eq(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'abc');
  for (const input of ['hello world', 'a'.repeat(1000), 'café ☕ 日本語', 'pierre@schussler.eu']) {
    const expected = createHash('sha256').update(input).digest('hex');
    eq(sha256Hex(input), expected, `sha256Hex(${JSON.stringify(input.slice(0, 20))})`);
  }
});

__section('debug allowlist');

check('debug allowlist normalizes emails and contains only the two allowed accounts', async () => {
  const { isDebugEmailAllowed, hashEmail } = await v2mod('src/ui/debug.js', 'isDebugEmailAllowed');
  const { DEBUG_EMAIL_HASHES } = await v2mod('src/debug-config.js', 'DEBUG_EMAIL_HASHES');
  const hash = (email) => createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
  deepEq(
    [...DEBUG_EMAIL_HASHES].sort(),
    [hash('pierre@schussler.eu'), hash('test@test.test')].sort(),
    'allowlist hashes',
  );
  ok(isDebugEmailAllowed('pierre@schussler.eu'), 'pierre allowed');
  ok(isDebugEmailAllowed('  PIERRE@Schussler.EU  '), 'normalized email allowed');
  ok(isDebugEmailAllowed('test@test.test'), 'test account allowed');
  eq(isDebugEmailAllowed('r@example.com'), false, 'other accounts denied');
  eq(isDebugEmailAllowed(''), false, 'empty email denied');
  eq(isDebugEmailAllowed(null), false, 'missing email denied');
  eq(isDebugEmailAllowed('pierre@schussler.eu', []), false, 'empty allowlist denies everyone');
  eq(hashEmail(' Pierre@Schussler.EU '), hash('pierre@schussler.eu'), 'hashEmail normalizes');
});

/* =================================================================== */
/*  LAYER 3 - io: store hub, backends, auth                            */
/* =================================================================== */
// The store contract (ARCHITECTURE.md): the hub owns the cache and picks the
// backend from the session. These tests drive it with the fake Firebase SDK
// (via the v1 shim) and a fake storage, exactly as production will.

__layer('__LAYER__ LAYER 3 - IO: STORE, BACKENDS & AUTH');

const NOW = new Date(2026, 2, 10, 10, 0, 0).getTime(); // harness default clock

function mkTask(id, name, elapsed = 0, goal = 3600, extra = {}) {
  return {
    id, name, isHabit: false, sessionDuration: 1800, order: 0, running: false,
    times: { s1: { elapsed, goal, sessions: 0, targetSessions: 1 } },
    subtasks: {},
    ...extra,
  };
}

function dailyScale() {
  const midnight = new Date(NOW); midnight.setHours(0, 0, 0, 0);
  return { s1: { id: 's1', name: 'Daily', duration: 1, start: midnight.toISOString() } };
}

/** Create a store wired to a fresh fake storage + fake Firebase SDK. */
async function makeStore({ storage = {}, firebase = {} } = {}) {
  const storeMod = await v2mod('src/io/store.js', 'createStore');
  const sdkMod = null; // placeholder replaced below by real wiring
  const fakeStorage = createFakeStorage(storage);
  const sdk = createFakeFirebaseSdk({ ...firebase, nowMs: () => NOW });
  const store = storeMod.createStore({ storage: fakeStorage, sdk });
  return { store, sdk, storage: fakeStorage };
}

__section('store hub');

check('store exposes the hub API (cache reads, lazy ensures, saves, subscribers)', async () => {
  const { store } = await makeStore();
  for (const name of ['getState', 'getTask', 'getSection', 'ensureSection',
    'ensureAgendaDay', 'ensureAgendaRange', 'saveAll', 'saveTask', 'saveSubtask',
    'saveAgendaDays', 'stageAgendaDays', 'saveTaskAndAgendaDays', 'activate',
    'onChange', 'migrateAndWipe', 'syncStatus']) {
    eq(typeof store[name], 'function', `store.${name}`);
  }
});

check('signed-out store loads tasks+timeScales eagerly, statistics/agenda stay unloaded', async () => {
  const seed = {
    'time-manager:v2:timeScales': JSON.stringify(dailyScale()),
    'time-manager:v2:tasks': JSON.stringify({ t1: mkTask('t1', 'Local', 60) }),
    'time-manager:v2:statistics': JSON.stringify({ s: { id: 's', name: 'Daily' } }),
    'time-manager:v2:agenda': JSON.stringify({ '2026': { '03': { '09': { '08:00': { busy: true } } } } }),
  };
  const { store } = await makeStore({ storage: seed });
  await store.activate(null); // signed out
  const state = store.getState();
  ok(state.tasks?.t1, 'tasks loaded eagerly');
  ok(state.timeScales?.s1, 'timeScales loaded eagerly');
  eq(store.getSection('statistics'), null, 'statistics not loaded at boot');
  eq(store.getSection('agenda'), null, 'agenda not loaded at boot');
  const stats = await store.ensureSection('statistics');
  ok(stats?.s, 'statistics load on demand');
  ok(store.getSection('statistics')?.s, 'statistics now cached');
});

check('store persists signed-out writes to the localStorage v2 keys only', async () => {
  const { store, storage } = await makeStore();
  await store.activate(null);
  await store.saveTask(mkTask('t1', 'Saved', 120));
  await store.settle?.();
  const tasks = storage.json('time-manager:v2:tasks');
  ok(tasks?.t1, 'task written under v2 key');
  eq(tasks.t1.name, 'Saved');
  eq(storage.getItem('tasks'), null, 'legacy bare keys untouched');
  eq(store.getTask('t1')?.name, 'Saved', 'cache updated first');
});

check('store clean-snapshot rules strip transient fields before persisting', async () => {
  const { store, storage } = await makeStore();
  await store.activate(null);
  const task = mkTask('t1', 'T', 0, 3600, {
    subtasks: { 'sub-1': { id: 'sub-1', name: 'S', done: true, deleteTimeout: 999 } },
  });
  await store.saveTask(task);
  const saved = storage.json('time-manager:v2:tasks')?.t1;
  eq(saved.subtasks['sub-1'].deleteTimeout, undefined, 'deleteTimeout stripped');
  eq(saved.subtasks['sub-1'].done, false, 'pending-deletion subtask persists as not done');
});

check('store.ensureAgendaRange loads only the requested days (day-partitioned)', async () => {
  const agendaDay = (slot) => ({ [slot]: { busy: true } });
  const seed = {
    'time-manager:v2:agenda': JSON.stringify({
      '2026': { '03': { '09': agendaDay('08:00'), '10': agendaDay('09:00'), '11': agendaDay('10:00') } },
    }),
  };
  const { store } = await makeStore({ storage: seed });
  await store.activate(null);
  const range = await store.ensureAgendaRange('2026-03-09', '2026-03-10');
  ok(range['2026/03/09']?.['08:00']?.busy, 'Mar 9 loaded');
  ok(range['2026/03/10']?.['09:00']?.busy, 'Mar 10 loaded');
  eq(range['2026/03/11'], undefined, 'Mar 11 NOT loaded by a Mar 9–10 request');
  eq(store.getSection('agenda'), null, 'whole agenda section still unloaded');
});

check('store.saveAgendaDays writes only the touched day nodes', async () => {
  const { store, storage } = await makeStore();
  await store.activate(null);
  await store.saveAgendaDays({ '2026/03/10': { '08:15': { busy: false, tasksWorked: { t1: 480 } } } });
  const agenda = storage.json('time-manager:v2:agenda');
  eq(agenda?.['2026']?.['03']?.['10']?.['08:15']?.tasksWorked?.t1, 480, 'day node written');
});

check('store.stageAgendaDays updates the cache only; saveTaskAndAgendaDays writes task + days together', async () => {
  const { store, storage } = await makeStore();
  await store.activate(null);
  let notified = 0;
  store.onChange(() => { notified += 1; });
  const dayMap = { '2026/03/10': { '08:15': { busy: false, tasksWorked: { t1: 45 } } } };
  store.stageAgendaDays(dayMap);
  eq(store.getState().agendaDays?.['2026/03/10']?.['08:15']?.tasksWorked?.t1, 45, 'cache updated');
  ok(notified >= 1, 'subscribers notified for the live UI');
  deepEq(storage.toObject(), {}, 'staging writes nothing to localStorage');
  await store.saveTaskAndAgendaDays(mkTask('t1', 'Combined', 90), dayMap);
  eq(storage.json('time-manager:v2:tasks')?.t1?.name, 'Combined', 'task written');
  eq(
    storage.json('time-manager:v2:agenda')?.['2026']?.['03']?.['10']?.['08:15']?.tasksWorked?.t1,
    45,
    'touched agenda day written with the task',
  );
});

check('signed-in store activation immediately rewrites legacy Firebase data to the new structure', async () => {
  const legacyIso = new Date(2026, 2, 9, 8, 0).toISOString().split('.')[0] + 'Z';
  const { store, sdk } = await makeStore({
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: {
        users: {
          u9: {
            timeScales: { s1: { name: 'Daily', duration: 1, start: dailyScale().s1.start } },
            tasks: {
              old1: {
                name: 'Legacy cloud',
                times: { s1: { elapsed: 600, goal: 1800 } },
                subtasks: [{ id: 'sub-a', name: 'Sub', done: false }, { name: 'Second' }],
              },
            },
            statistics: {
              zero: { id: 'zero', scaleId: 's1', name: 'Daily', start: '2026-03-01T00:00:00.000Z', goal: 100, timeWorked: 0, tasks: [] },
              work: { id: 'work', scaleId: 's1', name: 'Daily', start: '2026-03-02T00:00:00.000Z', goal: 100, timeWorked: 100, tasks: [{ elapsed: 100, goal: 3600 }] },
            },
            agenda: { [legacyIso]: { iso: legacyIso, busy: true, tasksWorked: { old1: 900 } } },
          },
        },
      },
    },
  });
  await store.activate({ uid: 'u9', email: 'r@example.com' });
  // The legacy flat agenda is only read (and migrated) when a day is needed.
  await store.ensureAgendaDay('2026/03/09');
  for (let i = 0; i < 4; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await store.settle();
  }
  const user = sdk.data.users.u9;
  eq(user.timeScales.s1.id, 's1', 'scale id added and persisted');
  eq(user.tasks.old1.id, 'old1', 'task id added');
  eq(user.tasks.old1.isHabit, false, 'isHabit default persisted');
  eq(user.tasks.old1.sessionDuration, 1800, 'sessionDuration default persisted');
  eq(user.tasks.old1.times.s1.sessions, 0, 'times sessions default persisted');
  eq(user.tasks.old1.times.s1.targetSessions, 1, 'times targetSessions default persisted');
  ok(!Array.isArray(user.tasks.old1.subtasks), 'subtasks persisted as a map');
  ok(user.tasks.old1.subtasks['sub-a'], 'existing subtask kept');
  ok(user.tasks.old1.subtasks['1'], 'subtask without an id normalized');
  eq(user.agenda[legacyIso], undefined, 'legacy ISO agenda key removed');
  ok(user.agenda?.['2026']?.['03']?.['09']?.['08:00']?.busy, 'agenda persisted day-partitioned');
  eq(user.agenda?.['2026']?.['03']?.['09']?.['08:00']?.tasksWorked?.old1, 900, 'worked seconds kept');
  eq(user.statistics.zero, undefined, 'leading zero statistic pruned in Firebase');
  ok(user.statistics.work, 'worked statistic kept');
  eq(store.getTask('old1')?.name, 'Legacy cloud', 'store cache has the migrated task');
});

check('signed-in store watches only sections, and day listeners only for watched agenda days', async () => {
  const agenda = {
    '2026': {
      '03': {
        '09': { '08:00': { busy: true } },
        '10': { '09:00': { busy: true } },
      },
    },
  };
  const { store, sdk } = await makeStore({
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: {}, statistics: {}, agenda } } },
    },
  });
  await store.activate({ uid: 'u9', email: 'r@example.com' });
  for (let i = 0; i < 4; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await store.settle();
  }
  deepEq(
    sdk.listenerPaths,
    ['users/u9/statistics', 'users/u9/tasks', 'users/u9/timeScales'],
    'only section listeners at activation',
  );
  ok(!sdk.calls.onValue.some((c) => c.path === 'users/u9' || c.path === 'users/u9/agenda'),
    'never listens to the whole user or agenda subtree');
  ok(!sdk.calls.getDetails.some((c) => !c.isQuery && (c.path === 'users/u9' || c.path === 'users/u9/agenda')),
    'never reads the whole user or agenda subtree');
  eq(sdk.calls.query.length, 0, 'no legacy agenda peek before any day is needed');

  store.watchAgendaDays(['2026/03/10']);
  deepEq(
    sdk.listenerPaths,
    ['users/u9/agenda/2026/03/10', 'users/u9/statistics', 'users/u9/tasks', 'users/u9/timeScales'],
    'visible day watched',
  );
  store.watchAgendaDays(['2026/03/11']);
  deepEq(
    sdk.listenerPaths,
    ['users/u9/agenda/2026/03/11', 'users/u9/statistics', 'users/u9/tasks', 'users/u9/timeScales'],
    'old day unsubscribed, new day watched',
  );
  store.watchAgendaDays([]);
  deepEq(
    sdk.listenerPaths,
    ['users/u9/statistics', 'users/u9/tasks', 'users/u9/timeScales'],
    'no day listeners for an empty window',
  );
  await store.activate(null);
  deepEq(sdk.listenerPaths, [], 'logout stops every listener');
});

check('re-activating a session resets watchers without leaking old agenda day listeners', async () => {
  const user = { uid: 'u9', email: 'r@example.com' };
  const { store, sdk } = await makeStore({
    firebase: {
      user,
      data: {
        users: {
          u9: {
            timeScales: dailyScale(),
            tasks: {},
            statistics: {},
            agenda: { '2026': { '03': { '10': { '09:00': { busy: true } } } } },
          },
        },
      },
    },
  });
  const flush = async () => {
    for (let i = 0; i < 4; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await store.settle();
    }
  };
  await store.activate(user);
  await flush();
  store.watchAgendaDays(['2026/03/10']);
  store.watchAgendaDays(['2026/03/10']);
  deepEq(
    sdk.listenerPaths.filter((p) => p.includes('/agenda/')),
    ['users/u9/agenda/2026/03/10'],
    'watching the same day twice keeps a single listener',
  );
  await store.activate(null);
  deepEq(sdk.listenerPaths, [], 'logout clears every listener');
  await store.activate(user);
  await flush();
  deepEq(
    sdk.listenerPaths,
    ['users/u9/statistics', 'users/u9/tasks', 'users/u9/timeScales'],
    're-login watches sections only, with no stale day listener',
  );
});

check('store.onChange fires on local writes and on remote (Firebase) updates', async () => {
  const { store, sdk } = await makeStore({
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: { rt1: mkTask('rt1', 'Remote', 5) } } } },
    },
  });
  await store.activate({ uid: 'u9', email: 'r@example.com' });
  let fired = 0;
  store.onChange(() => { fired += 1; });
  await store.saveTask(mkTask('t2', 'Cloud'));
  ok(fired >= 1, 'onChange fired for a local save');
  fired = 0;
  sdk.replaceData({ users: { u9: { timeScales: dailyScale(), tasks: { rt1: { ...mkTask('rt1', 'Remote', 5), name: 'Renamed remotely' } } } } });
  await new Promise((r) => setTimeout(r, 0));
  await store.settle?.();
  ok(fired >= 1, 'onChange fired for a remote update');
  eq(store.getTask('rt1')?.name, 'Renamed remotely', 'cache reflects remote rename');
});

check('store.migrateAndWipe moves the local snapshot to Firebase, then wipes local', async () => {
  const local = {
    'time-manager:v2:timeScales': JSON.stringify(dailyScale()),
    'time-manager:v2:tasks': JSON.stringify({ t1: mkTask('t1', 'Local gem', 720) }),
    'time-manager:v2:agenda': JSON.stringify({ '2026': { '03': { '10': { '08:00': { busy: true } } } } }),
    'time-manager:v2:statistics': JSON.stringify({}),
  };
  const { store, sdk, storage } = await makeStore({ storage: local });
  await store.activate(null);
  await store.migrateAndWipe({ uid: 'um' });
  const user = sdk.data.users?.um;
  eq(user?.tasks?.t1?.name, 'Local gem', 'task migrated');
  eq(user?.tasks?.t1?.times?.s1?.elapsed, 720, 'elapsed migrated');
  ok(user?.agenda?.['2026']?.['03']?.['10']?.['08:00']?.busy, 'agenda migrated day-partitioned');
  eq(storage.getItem('time-manager:v2:tasks'), null, 'local tasks wiped after migration');
  eq(storage.getItem('time-manager:v2:timeScales'), null, 'local scales wiped after migration');
  eq(store.getTask('t1')?.name, 'Local gem', 'cache still holds migrated state');
});

check('store.migrateAndWipe keeps local data when the Firebase write fails', async () => {
  const local = {
    'time-manager:v2:timeScales': JSON.stringify(dailyScale()),
    'time-manager:v2:tasks': JSON.stringify({ t1: mkTask('t1', 'Stay', 10) }),
  };
  const { store, sdk, storage } = await makeStore({ storage: local });
  await store.activate(null);
  sdk.interceptors.write = () => { throw new Error('offline write'); };
  let threw = false;
  try { await store.migrateAndWipe({ uid: 'um' }); } catch { threw = true; }
  eq(threw, true, 'migration failure surfaces to the caller');
  ok(storage.json('time-manager:v2:tasks')?.t1, 'local data preserved on failure');
  // A failed migration leaves the store signed-out/local:
  await store.saveTask(mkTask('t2', 'Still local'));
  ok(storage.json('time-manager:v2:tasks')?.t2, 'writes still go to local after failed migration');
});

__section('backends');

check('local backend reads/writes the v2 keys and can snapshot+wipe', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'createLocalBackend');
  const storage = createFakeStorage({
    'time-manager:v2:tasks': JSON.stringify({ t1: mkTask('t1', 'L') }),
  });
  const backend = mod.createLocalBackend({ storage });
  deepEq(Object.keys(await backend.loadSection('tasks')), ['t1'], 'loadSection(tasks)');
  await backend.saveTask(mkTask('t2', 'L2'));
  ok(storage.json('time-manager:v2:tasks')?.t2, 'saveTask persists');
  const snap = await backend.snapshot();
  ok(snap.tasks?.t1 && snap.tasks?.t2, 'snapshot covers tasks');
  await backend.wipe();
  eq(storage.getItem('time-manager:v2:tasks'), null, 'wipe removes tasks');
  eq(storage.getItem('time-manager:v2:timeScales'), null, 'wipe removes scales');
});

check('firebase backend reads/writes users/{uid} sections and day nodes', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: { users: { u9: { timeScales: dailyScale(), tasks: { rt1: mkTask('rt1', 'Remote', 5) } } } },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  const tasks = await backend.loadSection('tasks');
  ok(tasks?.rt1, 'loadSection(tasks) reads users/u9/tasks');
  ok(sdk.calls.get.some((p) => p === 'users/u9/tasks'), 'reads only the tasks path, not the whole user node');
  await backend.saveTask(mkTask('ct1', 'Cloud'));
  ok(Object.values(sdk.data.users.u9.tasks).some((t) => t.name === 'Cloud'), 'saveTask writes users/u9/tasks');
  await backend.saveAgendaDays({ '2026/03/10': { '08:00': { busy: true } } });
  eq(sdk.data.users.u9.agenda?.['2026']?.['03']?.['10']?.['08:00']?.busy, true, 'day node at agenda/2026/03/10');
  const day = await backend.loadAgendaDay('2026/03/10');
  eq(day?.['08:00']?.busy, true, 'loadAgendaDay round-trips');
});

check('firebase backend migrates the legacy flat agenda to day-partitioned shape and rewrites it', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const legacyIso = new Date(2026, 2, 9, 8, 0).toISOString().split('.')[0] + 'Z';
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: { users: { u9: { timeScales: dailyScale(), tasks: {}, agenda: { [legacyIso]: { iso: legacyIso, busy: true, tasksWorked: { t1: 900 } } } } } },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  const day = await backend.loadAgendaDay('2026/03/09');
  eq(day?.['08:00']?.busy, true, 'legacy busy slot visible under its day');
  eq(day?.['08:00']?.tasksWorked?.t1, 900, 'legacy worked seconds preserved');
  const stored = sdk.data.users.u9.agenda;
  eq(stored[legacyIso], undefined, 'old ISO-keyed entry removed from Firebase');
  ok(stored?.['2026']?.['03']?.['09']?.['08:00']?.busy, 'day-partitioned slot written');
  eq(stored?.['2026']?.['03']?.['09']?.['08:00']?.tasksWorked?.t1, 900, 'worked seconds written');
  ok(sdk.calls.set.some((call) => call.path === 'users/u9/agenda'), 'rewrote the agenda node');
});

check('firebase backend loadAgendaDay of a missing day only peeks one key, never the whole agenda', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: { users: { u9: { agenda: { '2026': { '03': { '09': { '08:00': { busy: true } } } } } } } },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  const day = await backend.loadAgendaDay('2026/03/10');
  deepEq(day, {}, 'missing day reads as empty');
  const peek = sdk.calls.getDetails.find((c) => c.isQuery && c.path === 'users/u9/agenda');
  ok(peek, 'one-key peek used');
  ok(peek.modifiers.some((m) => m.__fakeModifier === 'limitToFirst' && m.limit === 1), 'limited to one key');
  ok(!sdk.calls.getDetails.some((c) => !c.isQuery && c.path === 'users/u9/agenda'), 'whole agenda not read');
});

check('firebase backend detects legacy entries in a mixed root where a year branch sorts first', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const legacyDay8 = new Date(2026, 2, 8, 8, 15).toISOString().split('.')[0] + 'Z';
  const legacySameDay = new Date(2026, 2, 9, 8, 15).toISOString().split('.')[0] + 'Z';
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: {
      users: {
        u9: {
          agenda: {
            '2026': {
              '03': {
                '09': { '08:00': { busy: true, tasksWorked: { t1: 999 } } },
                '10': { '09:00': { busy: true, tasksWorked: {} } },
              },
            },
            [legacyDay8]: { iso: legacyDay8, busy: true, tasksWorked: {} },
            [legacySameDay]: { iso: legacySameDay, busy: false, tasksWorked: { t1: 60 } },
          },
        },
      },
    },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  // Day 8 only exists in the legacy flat map, so the year branch sorts first.
  const day = await backend.loadAgendaDay('2026/03/08');
  eq(day?.['08:15']?.busy, true, 'legacy-only day recovered');
  const stored = sdk.data.users.u9.agenda;
  eq(stored[legacyDay8], undefined, 'legacy day-8 ISO key migrated away');
  eq(stored[legacySameDay], undefined, 'legacy day-9 ISO key migrated away');
  ok(stored?.['2026']?.['03']?.['08']?.['08:15']?.busy, 'legacy day stored under its day');
  eq(stored?.['2026']?.['03']?.['10']?.['09:00']?.busy, true, 'other nested day kept');
  deepEq(stored?.['2026']?.['03']?.['09']?.['08:00'], { busy: true, tasksWorked: { t1: 999 } },
    'nested slot preserved unchanged');
  eq(stored?.['2026']?.['03']?.['09']?.['08:15']?.tasksWorked?.t1, 60,
    'legacy slot merged onto the same nested day');
});

check('firebase backend loadSection("agenda") persists the converted tree immediately', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const legacyIso = new Date(2026, 2, 9, 8, 0).toISOString().split('.')[0] + 'Z';
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: { users: { u9: { agenda: { [legacyIso]: { iso: legacyIso, busy: true } } } } },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  const tree = await backend.loadSection('agenda');
  ok(tree?.['2026']?.['03']?.['09']?.['08:00']?.busy, 'returns the converted tree');
  const stored = sdk.data.users.u9.agenda;
  eq(stored[legacyIso], undefined, 'old ISO key removed');
  ok(stored?.['2026']?.['03']?.['09']?.['08:00']?.busy, 'new tree persisted');
});

check('legacy flat agenda entries merge with nested day nodes (new format wins)', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'migrateAgendaValue');
  const legacyIso = new Date(2026, 2, 9, 8, 0).toISOString().split('.')[0] + 'Z';
  const legacyIso2 = new Date(2026, 2, 9, 8, 15).toISOString().split('.')[0] + 'Z';
  const value = {
    [legacyIso]: { busy: false, tasksWorked: { t1: 60 } },
    [legacyIso2]: { busy: true, tasksWorked: {} },
    '2026': { '03': { '09': { '08:00': { busy: true, tasksWorked: { t1: 999 } } } } },
  };
  const { tree, migrated } = mod.migrateAgendaValue(value);
  eq(migrated, true, 'legacy entries detected');
  eq(tree[legacyIso], undefined, 'old ISO key gone');
  eq(tree['2026']['03']['09']['08:00'].busy, true, 'nested entry wins collision');
  eq(tree['2026']['03']['09']['08:00'].tasksWorked.t1, 999, 'nested value kept');
  eq(tree['2026']['03']['09']['08:15'].busy, true, 'legacy-only slot merged');
  const plain = { '2026': { '03': { '09': { '08:00': { busy: true } } } } };
  const result = mod.migrateAgendaValue(plain);
  eq(result.migrated, false, 'new-format tree untouched');
  deepEq(result.tree, plain, 'tree returned as-is');
});

check('pruneDayNode keeps only busy or worked slots and strips transient iso', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'pruneDayNode');
  const pruned = mod.pruneDayNode({
    '08:00': { busy: true, iso: 'legacy' },
    '08:15': { busy: false, tasksWorked: { t1: 60 } },
    '08:30': { busy: false, tasksWorked: {} },
    '08:45': null,
    '09:00': 'junk',
  });
  deepEq(pruned, {
    '08:00': { busy: true },
    '08:15': { busy: false, tasksWorked: { t1: 60 } },
  }, 'only data-bearing slots kept');
  eq(pruned['08:00'].iso, undefined, 'transient iso stripped');
});

check('firebase backend saveAgendaDays prunes empty slots and removes empty day nodes', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: { users: { u9: { agenda: { '2026': { '03': { '09': { '08:00': { busy: true } } } } } } } },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  await backend.saveAgendaDays({
    '2026/03/09': { '08:00': { busy: false, tasksWorked: {} }, '08:15': { busy: true, iso: 'legacy' } },
  });
  deepEq(sdk.data.users.u9.agenda['2026']['03']['09'], { '08:15': { busy: true } },
    'empty slots pruned and iso stripped');
  await backend.saveAgendaDays({
    '2026/03/09': { '08:15': { busy: false, tasksWorked: {} } },
  });
  eq(sdk.data.users.u9.agenda?.['2026']?.['03']?.['09'], undefined, 'empty day node removed');
  ok(sdk.calls.set.some((call) => call.path === 'users/u9/agenda/2026/03/09' && call.value === null),
    'empty day deleted with null');
});

check('firebase backend saveTaskAndAgendaDays writes task + days in one multi-path update', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: { users: { u9: { agenda: { '2026': { '03': { '09': { '08:00': { busy: true } } } } } } } },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  const setsBefore = sdk.calls.set.length;
  const updatesBefore = sdk.calls.update.length;
  await backend.saveTaskAndAgendaDays(mkTask('t1', 'Combined', 120), {
    '2026/03/10': { '08:15': { busy: false, tasksWorked: { t1: 30 } }, '08:30': { busy: false, tasksWorked: {} } },
    '2026/03/09': { '08:00': { busy: false, tasksWorked: {} } },
  });
  eq(sdk.calls.update.length - updatesBefore, 1, 'exactly one update call');
  eq(sdk.calls.set.length - setsBefore, 0, 'no separate set calls');
  const call = sdk.calls.update.at(-1);
  eq(call.path, 'users/u9', 'update rooted at the user node');
  deepEq(Object.keys(call.updates).sort(), ['agenda/2026/03/09', 'agenda/2026/03/10', 'tasks/t1'],
    'one update carries the task and both touched days');
  eq(call.updates['agenda/2026/03/09'], null, 'empty day node removed with null');
  deepEq(call.updates['agenda/2026/03/10'], { '08:15': { busy: false, tasksWorked: { t1: 30 } } },
    'slots pruned before writing');
  eq(sdk.data.users.u9.tasks.t1.name, 'Combined', 'task stored');
  eq(sdk.data.users.u9.agenda?.['2026']?.['03']?.['09'], undefined, 'empty day removed');
  eq(sdk.data.users.u9.agenda?.['2026']?.['03']?.['10']?.['08:15']?.tasksWorked?.t1, 30, 'day work stored');
});

check('firebase backend without query helpers never falls back to reading the whole agenda', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: { users: { u9: { agenda: { '2026': { '03': { '09': { '08:00': { busy: true } } } } } } } },
    nowMs: () => NOW,
  });
  delete sdk.query;
  delete sdk.orderByKey;
  delete sdk.limitToFirst;
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  const day = await backend.loadAgendaDay('2026/03/10');
  deepEq(day, {}, 'missing day reads as empty');
  ok(!sdk.calls.getDetails.some((c) => c.path === 'users/u9/agenda'), 'whole agenda not read');
});

check('both backends expose the same store-facing operations', async () => {
  const local = await v2mod('src/io/local-backend.js', 'createLocalBackend');
  const remote = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const localBackend = local.createLocalBackend({ storage: createFakeStorage() });
  const remoteBackend = remote.createFirebaseBackend({
    sdk: createFakeFirebaseSdk({ user: { uid: 'u', email: 'e@x.test' }, nowMs: () => NOW }),
    uid: 'u',
  });
  const ops = ['loadSection', 'saveSection', 'saveAll', 'saveTask', 'saveSubtask',
    'loadAgendaDay', 'saveAgendaDays', 'saveTaskAndAgendaDays', 'watchSection',
    'watchAgendaDay', 'snapshot', 'wipe'];
  for (const op of ops) {
    eq(typeof localBackend[op], 'function', `local.${op}`);
    eq(typeof remoteBackend[op], 'function', `firebase.${op}`);
  }
});

__section('auth');

check('auth service exposes signUp / logIn / logOut / onSession', async () => {
  const auth = await v2mod('src/io/auth.js', 'createAuthService');
  const svc = auth.createAuthService({ sdk: createFakeFirebaseSdk({ nowMs: () => NOW }) });
  for (const name of ['signUp', 'logIn', 'logOut', 'onSession', 'currentUser']) {
    eq(typeof svc[name], 'function', `auth.${name}`);
  }
});

check('logIn signs in an existing account and NEVER creates one', async () => {
  const auth = await v2mod('src/io/auth.js', 'createAuthService');
  const sdk = createFakeFirebaseSdk({
    accounts: { 'a@example.com': { password: 'secret123', uid: 'u1' } },
    nowMs: () => NOW,
  });
  const svc = auth.createAuthService({ sdk });
  const user = await svc.logIn('a@example.com', 'secret123');
  eq(user.uid, 'u1');
  eq(sdk.calls.signIn.length, 1, 'one sign-in attempt');
  eq(sdk.calls.signUp.length, 0, 'no account created by logIn');
});

check('logIn with an unknown email errors with a "no account" code and creates nothing', async () => {
  const auth = await v2mod('src/io/auth.js', 'createAuthService');
  const sdk = createFakeFirebaseSdk({ nowMs: () => NOW });
  const svc = auth.createAuthService({ sdk });
  let caught = null;
  try { await svc.logIn('nobody@example.com', 'secret123'); } catch (e) { caught = e; }
  ok(caught, 'unknown email rejects');
  ok(['auth/user-not-found', 'auth/invalid-credential'].includes(caught.code),
    `code carries the no-account case (got ${caught.code})`);
  eq(sdk.calls.signUp.length, 0, 'logIn must not auto-register');
  eq(sdk.accounts.length, 0, 'no account was created');
});

check('logIn with a wrong password does not sign in', async () => {
  const auth = await v2mod('src/io/auth.js', 'createAuthService');
  const sdk = createFakeFirebaseSdk({
    accounts: { 'a@example.com': { password: 'secret123', uid: 'u1' } },
    nowMs: () => NOW,
  });
  const svc = auth.createAuthService({ sdk });
  let caught = null;
  try { await svc.logIn('a@example.com', 'wrong-password'); } catch (e) { caught = e; }
  ok(caught, 'wrong password rejects');
  eq(svc.currentUser(), null, 'still signed out');
});

check('signUp creates the account (and only signUp does)', async () => {
  const auth = await v2mod('src/io/auth.js', 'createAuthService');
  const sdk = createFakeFirebaseSdk({ nowMs: () => NOW });
  const svc = auth.createAuthService({ sdk });
  const user = await svc.signUp('new@example.com', 'secret123');
  ok(user?.uid, 'uid returned');
  eq(sdk.calls.signUp.length, 1, 'account creation recorded');
  ok(sdk.accounts.some((a) => a.email === 'new@example.com'), 'account exists');
  eq(svc.currentUser()?.email, 'new@example.com', 'signed in after signup');
});

check('logOut signs out and notifies session listeners', async () => {
  const auth = await v2mod('src/io/auth.js', 'createAuthService');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u1', email: 'a@example.com' },
    nowMs: () => NOW,
  });
  const svc = auth.createAuthService({ sdk });
  await new Promise((r) => setTimeout(r, 0));
  const seen = [];
  const off = svc.onSession((u) => seen.push(u));
  await svc.logOut();
  off?.();
  eq(sdk.calls.signOut.length, 1, 'sign-out recorded');
  eq(svc.currentUser(), null, 'signed out');
  ok(seen.some((u) => u === null), 'session listener saw signed-out');
});

check('auth error messages map Firebase codes to friendly text', async () => {
  const auth = await v2mod('src/io/auth.js', 'authErrorMessage');
  ok(auth.authErrorMessage, 'authErrorMessage exported');
  const notFound = auth.authErrorMessage({ code: 'auth/user-not-found' });
  includes(notFound.toLowerCase(), 'no account', 'user-not-found explains signup path');
  const wrongPw = auth.authErrorMessage({ code: 'auth/invalid-credential' });
  ok(wrongPw.length > 0 && wrongPw !== notFound, 'invalid-credential has its own message');
});

__section('io/firebase stats');

check('firebase wrapper counts calls, active listeners, snapshot events, and can reset', async () => {
  const { withFirebaseSdk } = await import('./firebase-sdk-shim.mjs');
  const fake = createFakeFirebaseSdk({
    data: { users: { u1: { tasks: { t1: { name: 'A' } } } } },
    nowMs: () => NOW,
  });
  await withFirebaseSdk(fake, async () => {
    const fb = await v2mod('src/io/firebase.js', 'initFirebase');
    const sdk = fb.initFirebase();
    const noticed = [];
    const off = fb.subscribeFirebaseStats((snapshot) => noticed.push(snapshot));
    const tasksRef = sdk.ref(sdk.db, 'users/u1/tasks');
    await sdk.get(tasksRef);
    const leafRef = sdk.child(tasksRef, 't1');
    await sdk.set(leafRef, { name: 'B' });
    await sdk.update(tasksRef, { t2: { name: 'C' } });

    let snapshots = 0;
    const stop = sdk.onValue(tasksRef, () => { snapshots += 1; });
    await sdk.update(tasksRef, { t3: { name: 'D' } });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const stats = fb.getFirebaseStats();
    eq(stats.get, 1, 'get calls');
    eq(stats.set, 1, 'set calls');
    eq(stats.update, 2, 'update calls');
    eq(stats.onValue, 1, 'onValue subscriptions');
    eq(stats.activeListeners, 1, 'active listeners');
    eq(stats.events, snapshots, 'snapshot events match callbacks');
    ok(stats.events >= 2, 'initial + update snapshots counted');
    deepEq(stats.operations.map((entry) => entry.op), ['get', 'set', 'update', 'onValue', 'update'], 'recent ops');
    eq(stats.operations[0].path, 'users/u1/tasks', 'get path');
    eq(stats.operations[1].path, 'users/u1/tasks/t1', 'set path');
    ok(noticed.length >= 5, 'stats listeners notified');

    stop();
    stop();
    eq(fb.getFirebaseStats().activeListeners, 0, 'unsubscribe is idempotent');
    fb.resetFirebaseStats();
    const reset = fb.getFirebaseStats();
    eq(reset.get, 0, 'reset get');
    eq(reset.set, 0, 'reset set');
    eq(reset.update, 0, 'reset update');
    eq(reset.onValue, 0, 'reset onValue');
    eq(reset.events, 0, 'reset events');
    eq(reset.activeListeners, 0, 'active listeners kept accurate');
    deepEq(reset.operations, [], 'reset operations');
    off();
  });
});

/* =================================================================== */
/*  LAYER 4 - UI rendering & interaction (app booted, views only)      */
/* =================================================================== */

__layer('__LAYER__ LAYER 4 - UI RENDERING & INTERACTION');

async function withApp(options, fn) {
  const harness = await createApp({ ...options, entry: 'src/main.js' });
  try { return await fn(harness); } finally { await harness.cleanup(); }
}

function click(el, target = el) {
  el.dispatchEvent({
    type: 'click', target, currentTarget: el, bubbles: true,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this._stopped = true; },
  });
}

function dragAgenda(h, fromCell, toCell) {
  const table = h.document.getElementById('agenda-table');
  const fire = (root, type, target) => root.dispatchEvent({
    type, target, currentTarget: root, bubbles: true,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this._stopped = true; },
  });
  fire(table, 'mousedown', fromCell);
  fire(table, 'mouseover', toCell);
  fire(h.document, 'mouseup', h.document.body);
}

function localIso(h, hour, minute = 0) {
  const d = new Date(NOW);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString().split('.')[0] + 'Z';
}

function seedLocal({ tasks = {}, statistics = {}, scales } = {}) {
  return {
    timeScales: scales ?? dailyScale(),
    tasks, statistics, agenda: {},
  };
}

__section('ui / boot rendering');

test('ui / boot rendering', 'signed-out boot shows "Save progress" + "Log in", Daily scale, hidden loader', async () => {
  await withApp({}, async (h) => {
    const doc = h.document;
    eq(doc.getElementById('loading-overlay').classList.contains('hidden'), true, 'loader hidden');
    const signup = doc.getElementById('btn-signup');
    ok(signup, 'signup button exists');
    includes(signup.textContent.toLowerCase(), 'save progress', 'signup label');
    includes(signup.textContent.toLowerCase(), 'save', 'signup promises saving progress');
    const login = doc.getElementById('btn-open-login');
    ok(login, 'login button exists');
    eq(login.textContent, 'Log in');
    eq(doc.getElementById('btn-migrate'), null, 'no Migrate button in v2');
    eq(doc.getElementById('btn-logout'), null, 'no logout button while signed out');
    const scales = qa(doc, '.time-scale[data-scale-id]');
    eq(scales.length, 1);
    eq(scales[0].querySelector('h3').textContent, 'Daily');
    assert.ok(doc.getElementById('root-tasks').textContent.includes('+ New Task'));
    eq(qa(doc, '.agenda-cell').length, 96, 'one day x 96 quarter-hour slots');
  });
});

test('ui / boot rendering', 'signed-in boot shows the account email + Log out, hides Sign up', async () => {
  await withApp({
    firebase: { user: { uid: 'u9', email: 'r@example.com' }, data: { users: { u9: { timeScales: dailyScale(), tasks: { rt1: mkTask('rt1', 'Remote task', 1800) } } } } },
  }, async (h) => {
    const doc = h.document;
    eq(doc.getElementById('btn-signup'), null, 'no signup button while signed in');
    const profileButton = doc.getElementById('btn-profile');
    ok(profileButton, 'profile icon button exists');
    const menu = doc.getElementById('profile-menu');
    ok(menu, 'profile menu exists');
    eq(menu.classList.contains('open'), false, 'profile menu starts closed');
    const logout = doc.getElementById('btn-logout');
    ok(logout, 'logout button exists in menu');
    includes(logout.textContent.toLowerCase(), 'log out');
    const email = doc.getElementById('signed-in-email');
    ok(email, 'account email in menu');
    eq(email.textContent, 'r@example.com');
    click(profileButton);
    eq(menu.classList.contains('open'), true, 'clicking profile icon opens menu');
    eq(profileButton.getAttribute('aria-expanded'), 'true');
    click(profileButton);
    eq(menu.classList.contains('open'), false, 'clicking again closes menu');
    ok(doc.getElementById('btn-open-login'), 'login button still in DOM (hidden only)');
    assert.ok(qa(doc, '#task-list-container > .task[data-task-id]').some((c) => c.dataset.taskId === 'rt1'),
      'remote task rendered');
  });
});

test('ui / boot rendering', 'boots without navigator.serviceWorker and does not throw', async () => {
  await withApp({ serviceWorker: false }, async (h) => {
    eq(h.swRegistrations.length, 0);
    ok(h.document.getElementById('root-time-scales').innerHTML.includes('Daily'));
    ok(h.document.getElementById('loading-overlay').classList.contains('hidden'));
  });
});

test('ui / boot rendering', 'registers the service worker once at /service-worker.js', async () => {
  await withApp({}, async (h) => {
    eq(h.swRegistrations.length, 1);
    ok(h.swRegistrations[0].pathname.endsWith('/service-worker.js'), h.swRegistrations[0].pathname);
  });
});

__section('ui / static files');

test('ui / static files', 'index.html loads src/main.js, style.css, manifest; ids unique; no inline handlers', () => {
  const html = readText('index.html');
  assert.match(html, /<script type="module" src="src\/main\.js"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="style\.css">/);
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest">/);
  eq(/onclick\s*=/.test(html), false, 'v2 uses real listeners, not inline handlers');
  for (const rel of ['style.css', 'src/main.js', 'src/progress-morph.js', 'manifest.webmanifest', 'offline.html', 'timerWorker.js']) {
    eq(existsSync(P(rel)), true, rel + ' must exist');
  }
  for (const id of [
    'root-time-scales', 'root-tasks', 'root-agenda', 'focused-task-root', 'modal',
    'modal-title', 'modal-body', 'modal-cancel', 'btn-submit', 'btn-open-login',
    'btn-signup', 'btn-help', 'btn-give-up', 'btn-reset', 'toggle-details-button',
    'loading-overlay',
  ]) assert.ok(html.includes(`id="${id}"`), `index.html must contain #${id}`);
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  eq(new Set(ids).size, ids.length, 'index.html ids must be unique');
});

test('ui / static files', 'PWA metadata, icons, audio and offline page stay consistent', () => {
  const manifest = JSON.parse(readText('manifest.webmanifest'));
  eq(manifest.name, 'Time Manager');
  eq(manifest.display, 'standalone');
  eq(manifest.start_url, './');
  for (const icon of manifest.icons) {
    const file = P(icon.src.replace(/^\.\//, ''));
    eq(existsSync(file), true, icon.src + ' must exist');
    const bytes = readFileSync(file);
    eq(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, icon.sizes, icon.src + ' dimensions');
  }
  for (const rel of ['ding.mp3', 'ring.mp3']) {
    const bytes = readFileSync(P(rel));
    ok(bytes.length > 1000, rel + ' non-empty');
    eq(bytes[0], 0xff, rel + ' MP3 sync byte');
  }
  const offline = readText('offline.html');
  assert.match(offline, /location\.reload\(\)/);
});

__section('ui / debug panel');

test('ui / debug panel', 'only allowlisted accounts see the live Firebase stats panel; reset and close work', async () => {
  await withApp({}, async (h) => {
    eq(h.document.getElementById('debug-panel'), null, 'signed-out boot has no debug panel');
  });
  await withApp({
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: {} } } },
    },
  }, async (h) => {
    eq(h.document.getElementById('debug-panel'), null, 'non-allowlisted account has no debug panel');
  });
  await withApp({
    firebase: {
      user: { uid: 'u9', email: '  Test@TEST.Test  ' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: { t1: mkTask('t1', 'Remote') } } } },
    },
  }, async (h) => {
    const doc = h.document;
    const panel = doc.getElementById('debug-panel');
    ok(panel, 'allowlisted normalized email shows the debug panel');
    includes(panel.textContent, 'Firebase debug');
    includes(panel.textContent, 'get:');
    includes(panel.textContent, 'onValue:');
    includes(panel.textContent, 'snapshot events:');
    includes(panel.textContent, 'users/u9/tasks');
    ok(/get: [1-9]\d*/.test(panel.textContent), 'boot reads counted');

    click(panel.querySelector('#debug-reset'));
    await h.settle(2);
    const resetPanel = doc.getElementById('debug-panel');
    ok(resetPanel, 'reset keeps the panel open');
    includes(resetPanel.textContent, 'get: 0');
    includes(resetPanel.textContent, 'set: 0');
    includes(resetPanel.textContent, 'update: 0');
    includes(resetPanel.textContent, 'onValue: 0');
    includes(resetPanel.textContent, 'snapshot events: 0');
    includes(resetPanel.textContent, 'none');

    click(resetPanel.querySelector('#debug-close'));
    await h.settle(1);
    eq(doc.getElementById('debug-panel'), null, 'Close removes the panel');
  });
});

test('ui / debug panel', 'the debug panel disappears when an allowlisted account logs out', async () => {
  await withApp({
    firebase: {
      user: { uid: 'u9', email: 'pierre@schussler.eu' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: {} } } },
    },
  }, async (h) => {
    ok(h.document.getElementById('debug-panel'), 'panel visible while allowlisted account is signed in');
    click(h.document.getElementById('btn-profile'));
    click(h.document.getElementById('btn-logout'));
    await h.settle();
    eq(h.document.getElementById('debug-panel'), null, 'panel removed on logout');
  });
});

__section('ui / rendering');

test('ui / rendering', 'Help button opens the help modal; submit and Cancel/backdrop close it', async () => {
  await withApp({}, async (h) => {
    click(h.document.getElementById('btn-help'));
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'How to use the tracker');
    ok(h.document.getElementById('modal').classList.contains('active'));
    ok(h.document.getElementById('modal-body').textContent.includes('Setting Your Timeframes'));
    click(h.document.getElementById('btn-submit'));
    await h.settle(2);
    eq(h.document.getElementById('modal').classList.contains('active'), false, 'submit closes');
    click(h.document.getElementById('btn-help'));
    await h.settle(2);
    click(h.document.getElementById('modal-cancel'));
    eq(h.document.getElementById('modal').classList.contains('active'), false, 'Cancel closes');
  });
});

test('ui / rendering', 'scale statistics modal shows totals, per-task rows and the ongoing preview', async () => {
  const stats = {
    old1: {
      id: 'old1', scaleId: 's1', name: 'Daily', start: '2026-03-09T00:00:00.000Z',
      goal: 3600, timeWorked: 1800, tasks: [{ id: 't1', name: 'Essay', elapsed: 1800, goal: 3600 }],
    },
  };
  const task = mkTask('t1', 'Essay', 600);
  await withApp({ storage: seedLocal({ tasks: { t1: task }, statistics: stats }) }, async (h) => {
    const scaleCard = qa(h.document, '.time-scale[data-scale-id]')[0];
    const statsBtn = scaleCard.querySelector('[data-action="statistics"], .btn-statistics');
    ok(statsBtn, 'statistics button on the scale card');
    click(statsBtn);
    await h.settle(4);
    eq(h.document.getElementById('modal-title').textContent, 'Statistics for Daily');
    const body = h.document.getElementById('modal-body');
    ok(body.textContent.includes('Essay'), 'task row present');
    ok(body.textContent.includes('Work by task'), 'per-task breakdown');
    ok(body.textContent.includes('Best streak'), 'summary cards');
    ok(body.textContent.includes('00:40:00'), 'totals include current-cycle work');
  });
});

test('ui / rendering', 'statistics modal embeds its styles, hides Cancel, and charts a selected task', async () => {
  const stats = {
    old1: {
      id: 'old1', scaleId: 's1', name: 'Daily', start: '2026-03-09T00:00:00.000Z',
      goal: 3600, timeWorked: 1800, tasks: [{ id: 't1', name: 'Essay', elapsed: 1800, goal: 3600 }],
    },
    old2: {
      id: 'old2', scaleId: 's1', name: 'Daily', start: '2026-03-10T00:00:00.000Z',
      goal: 3600, timeWorked: 1200, tasks: [{ id: 't1', name: 'Essay', elapsed: 1200, goal: 3600 }],
    },
  };
  const task = mkTask('t1', 'Essay', 600);
  await withApp({ storage: seedLocal({ tasks: { t1: task }, statistics: stats }) }, async (h) => {
    const doc = h.document;
    click(qa(doc, '.time-scale[data-scale-id]')[0].querySelector('[data-action="statistics"], .btn-statistics'));
    await h.settle(4);
    const body = doc.getElementById('modal-body');
    ok(body.innerHTML.includes('.stats-summary'), 'embedded stats styles');
    ok(body.textContent.includes('All time'), 'summary cards');
    ok(qa(body, '.heatmap-square.time-scale').length >= 1, 'heatmap squares');
    eq(doc.getElementById('modal-cancel').style.display, 'none', 'Cancel hidden in stats modal');
    click(qa(body, '.task-stat-row')[0]);
    await h.settle(2);
    ok(body.querySelector('svg.task-history-chart'), 'task history chart rendered');
    eq(qa(body, '.task-stat-row.selected').length, 1, 'selected task highlighted');
    click(doc.getElementById('btn-submit'));
    await h.settle(2);
    eq(doc.getElementById('modal').classList.contains('active'), false, 'Close closes');
    eq(doc.getElementById('modal-cancel').style.display, '', 'Cancel restored after close');
  });
});

test('ui / rendering', 'completing a scale animates the streak overlay (ring + flame badge)', async () => {
  const task = mkTask('t1', 'Almost done', 3595, 3600);
  await withApp({ storage: seedLocal({ tasks: { t1: task } }) }, async (h) => {
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title') || card);
    await h.settle();
    await h.advance(6500);
    const overlay = h.document.querySelector('.streak-overlay');
    ok(overlay, 'overlay created');
    ok(overlay.classList.contains('active'), 'overlay shown');
    ok(overlay.querySelector('.progress-ring .ring-fill'), 'ring fill present');
    ok(overlay.querySelector('.streak-anim-badge .streak-anim-number'), 'flame badge present');
    includes(overlay.textContent, 'Complete!', 'completion title');
    await h.advance(5600);
    eq(overlay.classList.contains('active'), false, 'overlay auto-hides');
  });
});

test('ui / rendering', 'timer ticks update progress in place without rebuilding task DOM', async () => {
  const task = mkTask('t1', 'Steady', 0, 3600);
  await withApp({ storage: seedLocal({ tasks: { t1: task } }) }, async (h) => {
    const initialCard = cardOf(h, 't1');
    click(initialCard, initialCard.querySelector('.task-title'));
    await h.settle();
    const card = cardOf(h, 't1');
    const bar = card.querySelector('.task-progress-bar');
    await h.advance(2200);
    await h.settle();
    ok(cardOf(h, 't1') === card, 'task card element is preserved across ticks');
    ok(card.querySelector('.task-progress-bar') === bar, 'progress indicator element is preserved across ticks');
    ok(Number(bar.dataset.progress) > 0, 'progress updated in place');
  });
});

test('ui / rendering', 'free time stays constant while a task is running between timer ticks', async () => {
  const task = mkTask('t1', 'Focus', 0, 3600);
  await withApp({ storage: seedLocal({ tasks: { t1: task } }) }, async (h) => {
    const initialCard = cardOf(h, 't1');
    click(initialCard, initialCard.querySelector('.task-title'));
    await h.settle();
    const freeSummary = () => h.document.querySelector(
      '.time-scale[data-scale-id="s1"] [data-progress-label="Free time used"] .time-scale-progress-remaining',
    )?.textContent;
    await h.advance(1000);
    await h.settle();
    const atTick = freeSummary();
    ok(atTick, 'free time summary rendered');
    // Simulate the 1s scale refresh firing slightly after the timer tick.
    await h.advance(959);
    h.clock.now = h.clock.now + 40;
    await h.advance(0);
    eq(freeSummary(), atTick, 'free time does not dip between ticks');
    await h.advance(1);
    await h.settle();
    eq(freeSummary(), atTick, 'free time stays constant after the next tick');
  });
});

test('ui / rendering', 'Firebase timer ticks patch progress in place and issue no backend writes', async () => {
  const task = mkTask('t1', 'Cloud steady', 0, 3600);
  await withApp({
    now: NOW,
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: { t1: task } } } },
    },
  }, async (h) => {
    await h.settle(4);
    const setsBeforeStart = h.sdk.calls.set.length;
    const updatesBeforeStart = h.sdk.calls.update.length;
    const initialCard = cardOf(h, 't1');
    click(initialCard, initialCard.querySelector('.task-title'));
    await h.settle();
    eq(h.sdk.calls.set.length - setsBeforeStart, 1, 'start performs the single task write');
    const setsAfterStart = h.sdk.calls.set.length;
    const updatesAfterStart = h.sdk.calls.update.length;
    const card = cardOf(h, 't1');
    const bar = card.querySelector('.task-progress-bar');
    await h.advance(2200);
    await h.settle();
    eq(h.sdk.calls.set.length, setsAfterStart, 'ticks issue no set writes');
    eq(h.sdk.calls.update.length, updatesAfterStart, 'ticks issue no update writes');
    ok(cardOf(h, 't1') === card, 'timer ticks keep the task card element');
    ok(card.querySelector('.task-progress-bar') === bar, 'timer ticks keep the progress indicator element');
    ok(Number(bar.dataset.progress) > 0, 'tick progress applied in place');
    eq(h.sdk.data.users.u9.tasks.t1.times.s1.elapsed, 0, 'stored elapsed stays at baseline during the run');
  });
});

test('ui / rendering', 'Show Details expands the pace blocks and flips the button label', async () => {
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'T', 600) } }) }, async (h) => {
    const btn = h.document.getElementById('toggle-details-button');
    eq(btn.textContent, 'Show Details');
    click(btn);
    await h.advance(1200);
    await h.settle();
    eq(btn.textContent, 'Hide Details');
    ok(qa(h.document, '.time-scale-progress-block.detail').length > 0, 'detail blocks present');
  });
});

test('ui / rendering', 'a recent give-up lockout shows at boot and expires after seven days', async () => {
  const start = new Date(NOW - DAY).toISOString();
  const storage = {
    timeScales: dailyScale(), tasks: {}, agenda: {},
    statistics: { g1: { id: 'g1', scaleId: null, name: 'User Gave Up', timeWorked: 0, goal: 0, duration: 0, start, tasks: [] } },
  };
  await withApp({ now: NOW, storage }, async (h) => {
    const doc = h.document;
    await h.advance(16);
    const overlay = doc.getElementById('give-up-lockout-overlay');
    ok(overlay, 'lockout overlay exists');
    ok(overlay.classList.contains('visible'));
    ok(doc.querySelector('main').classList.contains('give-up-locked'));
    eq(doc.getElementById('btn-give-up').disabled, true);
    h.clock.jump(6 * DAY);
    await h.advance(SECOND + 400);
    await h.settle(3);
    eq(doc.querySelector('main').classList.contains('give-up-locked'), false, 'lockout expired');
    eq(doc.getElementById('give-up-lockout-overlay'), null);
  });
});

/* =================================================================== */
/*  LAYER 5 - end-to-end journeys (full user flows of v2)              */
/* =================================================================== */

__layer('__LAYER__ LAYER 5 - END-TO-END JOURNEYS');

const taskCards = (h) => qa(h.document, '#task-list-container > .task[data-task-id]');
const cardOf = (h, id) => taskCards(h).find((c) => c.dataset.taskId === id);

/** Create a task through the '+ New Task' modal, like a user. */
async function uiCreateTask(h, { name = 'Study', isHabit = false, sessionDuration, scales = {} } = {}) {
  const doc = h.document;
  const newTaskCard = qa(doc, '#task-list-container > .task').find((el) => el.textContent.includes('+ New Task'));
  ok(newTaskCard, '+ New Task card present');
  click(newTaskCard);
  await h.settle(2);
  const scaleIds = qa(doc, '.time-scale[data-scale-id]').map((el) => el.dataset.scaleId);
  doc.getElementById('modal-taskName').value = name;
  doc.getElementById('modal-isHabit').checked = isHabit;
  if (isHabit) {
    if (sessionDuration !== undefined) doc.getElementById('modal-session-duration').value = sessionDuration;
    for (const id of scaleIds) {
      const v = scales[id] || {};
      doc.getElementById(`modal-completed-${id}`).value = String(v.sessions ?? 0);
      doc.getElementById(`modal-target-${id}`).value = String(v.targetSessions ?? 1);
      if (v.elapsed !== undefined) doc.getElementById(`modal-elapsed-${id}`).value = v.elapsed;
    }
  } else {
    for (const id of scaleIds) {
      const v = scales[id] || {};
      if (v.elapsed !== undefined) doc.getElementById(`modal-task-${id}-elapsed`).value = v.elapsed;
      if (v.goal !== undefined) doc.getElementById(`modal-task-${id}-goal`).value = v.goal;
    }
  }
  click(doc.getElementById('btn-submit'));
  await h.settle();
  // v2 signed-out storage lives under namespaced keys; accept either for the lookup.
  const tasks = h.storage.json('time-manager:v2:tasks') || h.storage.json('tasks') || {};
  const created = Object.values(tasks).find((t) => t.name === name);
  return { task: created, id: created?.id, scaleId: scaleIds[0] };
}

function readV2Tasks(h) {
  return h.storage.json('time-manager:v2:tasks') || {};
}

function agendaWorkTotal(h) {
  const flat = h.storage.json('agenda') || {};
  const nested = h.storage.json('time-manager:v2:agenda') || {};
  const sumTasksWorked = (slots) => Object.values(slots || {})
    .reduce((s, slot) => s + Object.values(slot?.tasksWorked || {}).reduce((a, b) => a + b, 0), 0);
  let total = sumTasksWorked(flat);
  for (const year of Object.values(nested)) {
    for (const month of Object.values(year)) {
      for (const day of Object.values(month)) {
        total += sumTasksWorked(day);
      }
    }
  }
  return total;
}

__section('e2e / boot');

test('e2e / boot', 'empty storage boots to Daily scale, empty agenda grid, hidden loader — and writes nothing', async () => {
  await withApp({}, async (h) => {
    const doc = h.document;
    eq(doc.getElementById('loading-overlay').classList.contains('hidden'), true);
    eq(qa(doc, '.time-scale[data-scale-id]').length, 1);
    eq(taskCards(h).length, 0);
    eq(qa(doc, '.agenda-cell').length, 96);
    deepEq(h.storage.toObject(), {}, 'boot alone writes nothing');
  });
});

test('e2e / boot', 'legacy v1 local data loads without migration prompt and is normalized', async () => {
  const nowMidnight = new Date(2026, 2, 10, 0, 0, 0).toISOString();
  const storage = {
    timeScales: { s1: { id: 's1', name: 'Daily', duration: 1, start: nowMidnight } },
    tasks: {
      t1: {
        name: 'Legacy Task',
        times: { s1: { elapsed: 600, goal: 1800 } },
        subtasks: [{ id: 'sub-a', name: 'Array subtask', done: true }, { name: 'No id', done: false }],
      },
    },
    agenda: {
      '2026-03-10T09:00:00.123Z': { iso: '2026-03-10T09:00:00.123Z', busy: true, tasksWorked: {} },
      '2026-03-10T09:15:00Z': { iso: '2026-03-10T09:15:00Z', busy: false, tasksWorked: { t1: 300 } },
    },
    statistics: {
      old1: { id: 'old1', scaleId: 's1', name: 'Daily', start: '2026-03-01T00:00:00.000Z', goal: 100, timeWorked: 0, tasks: [{ elapsed: 0, goal: 3600 }] },
      work: { id: 'work', scaleId: 's1', name: 'Daily', start: '2026-03-03T00:00:00.000Z', goal: 100, timeWorked: 100, tasks: [{ elapsed: 100, goal: 3600 }] },
    },
  };
  await withApp({ now: NOW, storage }, async (h) => {
    const card = cardOf(h, 't1');
    ok(card, 'legacy task rendered');
    eq(card.querySelector('.task-title').textContent, 'Legacy Task');
    ok(card.querySelector('.task-progress-percent').textContent.includes('33.3%'));
    // Legacy agenda slots are visible in today's grid.
    const cells = qa(h.document, '.agenda-cell');
    ok(cells.some((c) => c.dataset.iso === '2026-03-10T09:00:00Z'), 'legacy busy slot in grid');
    // Loading the old format immediately rewrites everything under the v2 keys.
    for (const key of ['timeScales', 'tasks', 'agenda', 'statistics']) {
      eq(h.storage.getItem(key), null, `legacy "${key}" key removed after migration`);
    }
    const v2Scales = h.storage.json('time-manager:v2:timeScales');
    eq(v2Scales?.s1?.id, 's1', 'scales normalized under v2 key');
    const v2Tasks = h.storage.json('time-manager:v2:tasks');
    eq(v2Tasks?.t1?.id, 't1', 'task id normalized');
    eq(v2Tasks?.t1?.isHabit, false, 'task isHabit defaulted');
    eq(v2Tasks?.t1?.sessionDuration, 1800, 'task sessionDuration defaulted');
    eq(v2Tasks?.t1?.times?.s1?.sessions, 0, 'times sessions defaulted');
    ok(v2Tasks?.t1?.subtasks?.['sub-a'], 'subtask array converted to map');
    ok(v2Tasks?.t1?.subtasks?.['1'], 'subtask without id normalized');
    const v2Stats = h.storage.json('time-manager:v2:statistics');
    eq(v2Stats?.old1, undefined, 'leading zero statistic pruned');
    ok(v2Stats?.work, 'worked statistic retained');
    const v2Agenda = h.storage.json('time-manager:v2:agenda');
    const legacyDate = new Date('2026-03-10T09:00:00.123Z');
    const y = String(legacyDate.getFullYear());
    const mo = String(legacyDate.getMonth() + 1).padStart(2, '0');
    const da = String(legacyDate.getDate()).padStart(2, '0');
    const slot = `${String(legacyDate.getHours()).padStart(2, '0')}:${String(legacyDate.getMinutes()).padStart(2, '0')}`;
    ok(v2Agenda?.[y]?.[mo]?.[da]?.[slot]?.busy, 'legacy agenda converted to day tree');
  });
});

test('e2e / boot', 'signed-in boot with a legacy flat Firebase agenda rewrites it immediately', async () => {
  const legacyIso = new Date(2026, 2, 9, 8, 0).toISOString().split('.')[0] + 'Z';
  const legacyTask = {
    name: 'Legacy cloud',
    times: { s1: { elapsed: 300, goal: 1800 } },
    subtasks: [{ name: 'Array subtask' }],
  };
  await withApp({
    now: NOW,
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: {
        users: {
          u9: {
            timeScales: { s1: { name: 'Daily', duration: 1, start: dailyScale().s1.start } },
            tasks: { lt1: legacyTask },
            agenda: { [legacyIso]: { iso: legacyIso, busy: true, tasksWorked: { lt1: 300 } } },
          },
        },
      },
    },
  }, async (h) => {
    await h.settle(4);
    const user = h.sdk.data.users.u9;
    eq(user.agenda[legacyIso], undefined, 'old ISO agenda key removed from Firebase');
    ok(user.agenda?.['2026']?.['03']?.['09']?.['08:00']?.busy, 'agenda rewritten day-partitioned');
    eq(user.agenda?.['2026']?.['03']?.['09']?.['08:00']?.tasksWorked?.lt1, 300, 'worked seconds kept');
    eq(user.tasks.lt1.id, 'lt1', 'legacy task shape normalized in Firebase');
    eq(user.tasks.lt1.isHabit, false, 'legacy task isHabit defaulted in Firebase');
    ok(!Array.isArray(user.tasks.lt1.subtasks), 'legacy subtasks stored as map in Firebase');
    eq(user.timeScales.s1.id, 's1', 'scale id persisted in Firebase');
    ok(cardOf(h, 'lt1'), 'legacy task still renders');
  });
});

test('e2e / boot', 'mixed legacy+nested Firebase agenda survives boot and a timer start/stop without losing days', async () => {
  const isoAt = (day, hour) => new Date(2026, 2, day, hour, 0).toISOString().split('.')[0] + 'Z';
  const legacyDay8 = isoAt(8, 8);
  const legacyDay9 = isoAt(9, 8);
  await withApp({
    now: NOW,
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: {
        users: {
          u9: {
            timeScales: dailyScale(),
            tasks: { t1: mkTask('t1', 'Mixed test', 1080, 3600) },
            statistics: {},
            agenda: {
              '2026': { '03': { '10': { '10:30': { busy: true, tasksWorked: {} } } } },
              [legacyDay8]: { iso: legacyDay8, busy: true, tasksWorked: {} },
              [legacyDay9]: { iso: legacyDay9, busy: false, tasksWorked: { t1: 900 } },
            },
          },
        },
      },
    },
  }, async (h) => {
    await h.settle(6);
    // Viewing a legacy-only day (day 8) triggers migration of the mixed root.
    click(h.document.querySelector('[data-action="shift-prev"]'));
    await h.settle(4);
    click(h.document.querySelector('[data-action="shift-prev"]'));
    await h.settle(6);
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title') || card);
    await h.settle(4);
    await h.advance(1200);
    await h.settle(2);
    await h.advance(3000);
    await h.settle(2);
    const running = cardOf(h, 't1');
    click(running, running.querySelector('.task-title') || running);
    await h.settle(4);
    const stored = h.sdk.data.users.u9.agenda;
    eq(stored[legacyDay8], undefined, 'old day-8 ISO key migrated');
    eq(stored[legacyDay9], undefined, 'old day-9 ISO key migrated');
    eq(stored?.['2026']?.['03']?.['08']?.['08:00']?.busy, true, 'day 8 busy slot preserved');
    eq(stored?.['2026']?.['03']?.['09']?.['08:00']?.tasksWorked?.t1, 900, 'day 9 worked time preserved');
    eq(stored?.['2026']?.['03']?.['10']?.['10:30']?.busy, true, 'existing day 10 slot preserved');
    ok(stored?.['2026']?.['03']?.['10']?.['10:00']?.tasksWorked?.t1 > 0, 'stopped timer work stored on day 10');
  });
});

test('e2e / boot', 'signed-in boot reads and listens to only the visible agenda day (new-format data)', async () => {
  await withApp({
    now: NOW,
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: {
        users: {
          u9: {
            timeScales: dailyScale(),
            tasks: { t1: mkTask('t1', 'T') },
            statistics: {},
            agenda: {
              '2026': {
                '03': {
                  '09': { '08:00': { busy: true } },
                  '10': { '09:00': { busy: true } },
                  '11': { '10:00': { busy: true } },
                },
              },
            },
          },
        },
      },
    },
  }, async (h) => {
    await h.settle(4);
    const paths = h.sdk.listenerPaths;
    ok(paths.includes('users/u9/agenda/2026/03/10'), 'visible day listened to');
    ok(!paths.some((p) => p === 'users/u9' || p === 'users/u9/agenda'), 'whole user/agenda not listened to');
    ok(!paths.includes('users/u9/agenda/2026/03/09'), 'earlier day not listened to');
    ok(!paths.includes('users/u9/agenda/2026/03/11'), 'later day not listened to');

    const reads = h.sdk.calls.getDetails;
    ok(reads.some((c) => !c.isQuery && c.path === 'users/u9/agenda/2026/03/10'), 'visible day read once');
    ok(!reads.some((c) => !c.isQuery && (c.path === 'users/u9' || c.path === 'users/u9/agenda')),
      'whole user/agenda never read');
    ok(!reads.some((c) => c.path === 'users/u9/agenda/2026/03/09' || c.path === 'users/u9/agenda/2026/03/11'),
      'non-visible days never read');
    ok(!reads.some((c) => c.isQuery), 'existing day node needs no legacy key peek');
    const cell = qa(h.document, '.agenda-cell').find((c) => c.dataset.iso === localIso(h, 9, 0));
    eq(cell?.style.backgroundColor, 'lightcoral', 'visible day data rendered');
  });
});

test('e2e / boot', 'shifting the agenda window moves live day listeners onto the newly visible day', async () => {
  await withApp({
    now: NOW,
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: {
        users: {
          u9: {
            timeScales: dailyScale(),
            tasks: { t1: mkTask('t1', 'T') },
            statistics: {},
            agenda: {
              '2026': {
                '03': {
                  '10': { '09:00': { busy: true } },
                  '11': { '10:00': { busy: true } },
                },
              },
            },
          },
        },
      },
    },
  }, async (h) => {
    await h.settle(4);
    ok(h.sdk.listenerPaths.includes('users/u9/agenda/2026/03/10'), 'today watched initially');
    click(h.document.querySelector('[data-action="shift-next"]'));
    await h.settle(4);
    const paths = h.sdk.listenerPaths;
    ok(paths.includes('users/u9/agenda/2026/03/11'), 'newly visible day watched');
    ok(!paths.includes('users/u9/agenda/2026/03/10'), 'day that left the window unwatched');
    ok(h.sdk.calls.get.includes('users/u9/agenda/2026/03/11'), 'newly visible day read');
    const nextDay = new Date(NOW);
    nextDay.setDate(nextDay.getDate() + 1);
    nextDay.setHours(10, 0, 0, 0);
    const nextIso = nextDay.toISOString().split('.')[0] + 'Z';
    const cell = qa(h.document, '.agenda-cell').find((c) => c.dataset.iso === nextIso && c.dataset.day === '0');
    ok(cell, 'shifted grid shows the next day');
    click(h.document.querySelector('[data-action="shift-prev"]'));
    await h.settle(4);
    const back = h.sdk.listenerPaths;
    ok(back.includes('users/u9/agenda/2026/03/10'), 'returning day watched again');
    ok(!back.includes('users/u9/agenda/2026/03/11'), 'left day unwatched again');
  });
});

test('e2e / boot', 'a remote update to the visible agenda day repaints the grid', async () => {
  const baseData = (busy) => ({
    users: {
      u9: {
        timeScales: dailyScale(),
        tasks: { t1: mkTask('t1', 'T') },
        statistics: {},
        agenda: {
          '2026': { '03': { '10': busy ? { '08:00': { busy: true } } : {} } },
        },
      },
    },
  });
  await withApp({
    now: NOW,
    firebase: { user: { uid: 'u9', email: 'r@example.com' }, data: baseData(false) },
  }, async (h) => {
    await h.settle(4);
    const findCell = () => qa(h.document, '.agenda-cell').find((c) => c.dataset.iso === localIso(h, 8, 0));
    eq(findCell()?.style.backgroundColor, 'transparent', 'slot starts not busy');
    h.sdk.replaceData(baseData(true));
    await h.settle(4);
    eq(findCell()?.style.backgroundColor, 'lightcoral', 'remote busy update painted on the visible day');
  });
});

test('e2e / boot', 'a remote task start activates the local timer and background without writes; remote stop clears both', async () => {
  const cloudTask = mkTask('t1', 'Cloud task');
  const baseData = (running) => ({
    users: {
      u9: {
        timeScales: dailyScale(),
        tasks: {
          t1: {
            ...cloudTask,
            running,
            startedAt: NOW,
            lastTimerUpdateAt: NOW,
            agendaRecordedAt: NOW,
            ...(running ? { timerBaseline: JSON.parse(JSON.stringify(cloudTask.times)) } : {}),
          },
        },
        statistics: {},
      },
    },
  });
  await withApp({
    now: NOW,
    firebase: { user: { uid: 'u9', email: 'r@example.com' }, data: baseData(false) },
  }, async (h) => {
    await h.settle(4);
    eq(h.document.body.classList.contains('active'), false, 'page background idle initially');
    const setsBefore = h.sdk.calls.set.length;
    const updatesBefore = h.sdk.calls.update.length;
    h.sdk.replaceData(baseData(true));
    await h.settle(4);
    ok(h.document.body.classList.contains('active'), 'page background turns green on remote start');
    ok(cardOf(h, 't1')?.classList.contains('active'), 'task card turns green too');
    eq(h.worker.messagesFromApp.at(-1), 'start', 'local timer starts for the remote running task');
    await h.advance(2000);
    await h.settle();
    eq(h.sdk.calls.set.length, setsBefore, 'remote start/resume performs no set writes');
    eq(h.sdk.calls.update.length, updatesBefore, 'remote start/resume performs no update writes');
    ok(Number(cardOf(h, 't1')?.querySelector('.task-progress-bar')?.dataset.progress) > 0,
      'resumed timer progress is live in memory');
    h.sdk.replaceData(baseData(false));
    await h.settle(4);
    eq(h.document.body.classList.contains('active'), false, 'page background clears on remote stop');
    eq(cardOf(h, 't1')?.classList.contains('active'), false, 'task card clears too');
    eq(h.worker.messagesFromApp.at(-1), 'stop', 'local timer stops when the remote task stops');
    eq(h.sdk.calls.set.length, setsBefore, 'remote stop reset performs no set writes');
    eq(h.sdk.calls.update.length, updatesBefore, 'remote stop reset performs no update writes');
    eq(h.sdk.data.users.u9.tasks.t1.times.s1.elapsed, 0, 'remote stop did not persist local elapsed');
  });
});

__section('e2e / tasks');

test('e2e / tasks', 'creating a standard task via the modal persists under v2 keys and renders its card', async () => {
  await withApp({}, async (h) => {
    const { task } = await uiCreateTask(h, { name: 'Read book' });
    ok(task, 'task created');
    const stored = readV2Tasks(h)[task.id];
    eq(stored.name, 'Read book');
    eq(stored.isHabit, false);
    eq(stored.sessionDuration, 1800);
    const scaleId = Object.keys(stored.times)[0];
    deepEq(
      { elapsed: stored.times[scaleId].elapsed, goal: stored.times[scaleId].goal },
      { elapsed: 0, goal: 3600 },
    );
    const card = cardOf(h, task.id);
    ok(card, 'card rendered');
    eq(card.querySelector('.task-title').textContent, 'Read book');
    ok(card.querySelector('.task-progress-percent').textContent.includes('0.0%'));
    eq(h.document.getElementById('modal').classList.contains('active'), false, 'modal closed');
  });
});

test('e2e / tasks', 'creating a habit task stores sessions, target and computed goal', async () => {
  await withApp({}, async (h) => {
    const { task, scaleId } = await uiCreateTask(h, {
      name: 'Gym', isHabit: true, sessionDuration: '30min', scales: {},
    });
    const stored = readV2Tasks(h)[task.id];
    eq(stored.isHabit, true);
    eq(stored.sessionDuration, 1800);
    eq(stored.times[scaleId].goal, 1800, 'goal = targetSessions x sessionDuration');
    ok(cardOf(h, task.id).querySelector('.btn-snap'), 'habit card shows +1 button');
  });
});

test('e2e / tasks', 'submitting an empty task name alerts and stores nothing', async () => {
  await withApp({}, async (h) => {
    click(qa(h.document, '#task-list-container > .task').find((el) => el.textContent.includes('+ New Task')));
    await h.settle(2);
    h.document.getElementById('modal-taskName').value = '';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    ok(h.alertMessages.some((m) => m.includes('Invalid input')), h.alertMessages.join('|'));
    deepEq(readV2Tasks(h), {}, 'nothing persisted');
  });
});

test('e2e / tasks', 'editing a task renames it and updates elapsed/goal per scale', async () => {
  const storage = seedLocal({ tasks: { t1: mkTask('t1', 'Old name', 600) } });
  await withApp({ storage }, async (h) => {
    const editBtn = cardOf(h, 't1').querySelector('[data-action="edit"], .btn-edit');
    if (editBtn) click(editBtn);
    else throw new Error('edit button not found on task card');
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Edit Task');
    h.document.getElementById('modal-taskName').value = 'New name';
    h.document.getElementById('modal-task-s1-elapsed').value = '20min';
    h.document.getElementById('modal-task-s1-goal').value = '2h';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    const stored = readV2Tasks(h).t1;
    eq(stored.name, 'New name');
    deepEq(
      { elapsed: stored.times.s1.elapsed, goal: stored.times.s1.goal },
      { elapsed: 1200, goal: 7200 },
    );
    ok(cardOf(h, 't1').textContent.includes('New name'), 're-rendered');
  });
});

test('e2e / tasks', 'deleting a task from its edit modal removes it (declined confirm keeps it)', async () => {
  const storage = seedLocal({ tasks: { t1: mkTask('t1', 'Keep me'), t2: mkTask('t2', 'Delete me') } });
  await withApp({ storage }, async (h) => {
    h.controls.confirm = () => false;
    const editBtn = cardOf(h, 't2').querySelector('[data-action="edit"], .btn-edit');
    click(editBtn);
    await h.settle(2);
    click(h.document.getElementById('delete-button'));
    await h.settle();
    ok(readV2Tasks(h).t2, 'declined delete keeps task');
  });
});

test('e2e / tasks', 'task names are HTML-escaped in the list (no script injection)', async () => {
  const evil = '<script>alert(1)</script><b>x</b>';
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', evil) } }) }, async (h) => {
    const card = cardOf(h, 't1');
    eq(card.querySelector('.task-title').textContent, evil);
    eq(qa(h.document, '#root-tasks script').length, 0);
    eq(qa(h.document, '#root-tasks b').length, 0);
  });
});

__section('e2e / subtasks');

test('e2e / subtasks', 'creating a subtask via its modal stores name/description/deadline and renders in focused view', async () => {
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Parent') } }) }, async (h) => {
    const newSub = qa(h.document, '#task-list-container > .task[data-task-id] .task')
      .find((el) => el.textContent.includes('+ New subtask'));
    ok(newSub, '+ New subtask offered on the card');
    click(newSub);
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Create Subtask');
    h.document.getElementById('modal-subtaskName').value = 'Chapter 4';
    h.document.getElementById('modal-subtaskDescription').value = 'Read carefully';
    h.document.getElementById('modal-subtaskDeadline').value = '2026-03-20';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    const subs = Object.values(readV2Tasks(h).t1.subtasks);
    eq(subs.length, 1);
    eq(subs[0].name, 'Chapter 4');
    eq(subs[0].description, 'Read carefully');
    assert.match(subs[0].deadline, /^2026-03-20T/);
    eq(subs[0].done, false);
    const openBtn = cardOf(h, 't1').querySelector('.open-task-button');
    click(openBtn);
    await h.settle();
    ok(q(h.document, '#focused-task-root').textContent.includes('Chapter 4'), 'rendered in focused view');
  });
});

__section('e2e / time scales');

test('e2e / time scales', 'adding a scale backfills every task with a default entry', async () => {
  const habit = mkTask('t2', 'Habit', 0, 1800, { isHabit: true, sessionDuration: 1800 });
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Std'), t2: habit } }) }, async (h) => {
    const addCard = qa(h.document, '#time-scale-list-container > .time-scale')
      .find((el) => el.textContent.includes('+ New Time Scale'));
    click(addCard);
    await h.settle();
    eq(qa(h.document, '.time-scale[data-scale-id]').length, 2);
    const stored = readV2Tasks(h);
    const newScaleIds = Object.keys(stored.t1.times).filter((id) => id !== 's1');
    eq(newScaleIds.length, 1);
    const id = newScaleIds[0];
    deepEq(stored.t1.times[id], { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 });
    eq(stored.t2.times[id].goal, 1800, 'habit goal = targetSessions x sessionDuration');
  });
});

test('e2e / time scales', 'editing a scale renames it, changes duration/start and persists', async () => {
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'T') } }) }, async (h) => {
    const editBtn = qa(h.document, '.time-scale[data-scale-id]')[0]
      .querySelector('[data-action="edit"], .btn-edit');
    ok(editBtn, 'edit button on scale card');
    click(editBtn);
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Edit Time Scale');
    h.document.getElementById('modal-timeScaleName').value = 'Weekly';
    h.document.getElementById('modal-timeScaleDuration').value = '7';
    h.document.getElementById('modal-timeScaleStart').value = '2026-03-09';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    const stored = h.storage.json('time-manager:v2:timeScales') || h.storage.json('timeScales');
    eq(stored.s1.name, 'Weekly');
    eq(stored.s1.duration, 7);
    ok(['2026-03-09T', '2026-03-08T'].some((p) => stored.s1.start.startsWith(p)), stored.s1.start);
    ok(qa(h.document, '.time-scale[data-scale-id]')[0].textContent.includes('Weekly'));
  });
});

test('e2e / time scales', 'deleting a scale removes it and strips its times from every task', async () => {
  const midnight = new Date(NOW); midnight.setHours(0, 0, 0, 0);
  const scales = {
    s1: { id: 's1', name: 'Daily', duration: 1, start: midnight.toISOString() },
    s2: { id: 's2', name: 'Weekly', duration: 7, start: midnight.toISOString() },
  };
  const task = mkTask('t1', 'T');
  task.times.s2 = { elapsed: 5, goal: 9999, sessions: 0, targetSessions: 1 };
  await withApp({ storage: seedLocal({ scales, tasks: { t1: task } }) }, async (h) => {
    eq(qa(h.document, '.time-scale[data-scale-id]').length, 2);
    // Delete via the edit modal's Delete button (user path), falling back to the card button.
    const delBtn = qa(h.document, '.time-scale[data-scale-id="s2"] [data-action="edit"], .time-scale[data-scale-id="s2"] .btn-edit')[0];
    click(delBtn);
    await h.settle(2);
    click(h.document.getElementById('delete-button'));
    await h.settle();
    const storedScales = h.storage.json('time-manager:v2:timeScales') || h.storage.json('timeScales');
    eq(storedScales.s2, undefined, 'scale removed');
    eq(readV2Tasks(h).t1.times.s2, undefined, 'times stripped');
    eq(qa(h.document, '.time-scale[data-scale-id]').length, 1);
  });
});

__section('e2e / timer');

test('e2e / timer', 'clicking a task card persists one start write, keeps ticks in memory, and commits totals on stop', async () => {
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Focus') } }) }, async (h) => {
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title') || card);
    await h.settle();
    ok(h.document.body.classList.contains('active'), 'body active');
    ok(h.worker.messagesFromApp.includes('start'), 'worker started');
    const startedTask = readV2Tasks(h).t1;
    eq(startedTask.running, true, 'running persisted at start');
    ok(Number.isFinite(startedTask.startedAt), 'start time persisted at start');
    ok(startedTask.timerBaseline, 'pre-session baseline persisted at start');
    eq(startedTask.times.s1.elapsed, 0, 'start write leaves elapsed at baseline');
    eq(agendaWorkTotal(h), 0, 'start write records no agenda work');
    const startSnapshot = JSON.stringify(readV2Tasks(h));
    const agendaSnapshot = JSON.stringify(h.storage.json('time-manager:v2:agenda') || {});
    await h.advance(1200);
    await h.settle();
    ok(Number(cardOf(h, 't1').querySelector('.task-progress-bar')?.dataset.progress) > 0,
      'live progress updates while running');
    await h.advance(3000);
    await h.settle();
    eq(JSON.stringify(readV2Tasks(h)), startSnapshot, 'ticks do not rewrite the task');
    eq(JSON.stringify(h.storage.json('time-manager:v2:agenda') || {}), agendaSnapshot,
      'ticks do not write the agenda');
    ok(readV2Tasks(h).t1.times.s1.elapsed === 0, 'stored elapsed stays at baseline until stop');
    eq(agendaWorkTotal(h), 0, 'stored agenda stays empty until stop');
    click(cardOf(h, 't1'), cardOf(h, 't1').querySelector('.task-title') || cardOf(h, 't1'));
    await h.settle();
    ok(h.worker.messagesFromApp.includes('stop'), 'worker stopped');
    const stopped = readV2Tasks(h).t1;
    eq(stopped.running, false, 'stopped persisted');
    eq(stopped.timerBaseline, undefined, 'baseline cleared on stop');
    ok(stopped.times.s1.elapsed >= 3 && stopped.times.s1.elapsed <= 5,
      `elapsed ~4s committed at stop, got ${stopped.times.s1.elapsed}`);
    ok(agendaWorkTotal(h) >= 3 && agendaWorkTotal(h) <= 5,
      `agenda committed at stop, got ${agendaWorkTotal(h)}`);
    // Work landed in today's day node, not a flat map.
    const nested = h.storage.json('time-manager:v2:agenda') || {};
    const today = new Date(NOW);
    const y = String(today.getFullYear()), m = String(today.getMonth() + 1).padStart(2, '0'),
      d = String(today.getDate()).padStart(2, '0');
    ok(nested[y]?.[m]?.[d], `work written to agenda/${y}/${m}/${d} day node`);
  });
});

test('e2e / timer', 'signed-in timer performs exactly one start write, zero tick writes, and one combined stop write', async () => {
  const task = mkTask('t1', 'Cloud focus', 0, 3600);
  await withApp({
    now: NOW,
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: {
        users: {
          u9: { timeScales: dailyScale(), tasks: { t1: task }, statistics: {}, agenda: {} },
        },
      },
    },
  }, async (h) => {
    await h.settle(4);
    const startSets = h.sdk.calls.set.length;
    const startUpdates = h.sdk.calls.update.length;
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title'));
    await h.settle();
    eq(h.sdk.calls.set.length - startSets, 1, 'one set write at start');
    eq(h.sdk.calls.update.length - startUpdates, 0, 'no update at start');
    const startCall = h.sdk.calls.set.at(-1);
    eq(startCall.path, 'users/u9/tasks/t1', 'start write targets the task');
    eq(startCall.value.running, true, 'start persists running');
    ok(Number.isFinite(startCall.value.startedAt), 'start persists the start time');
    ok(startCall.value.timerBaseline, 'start persists the baseline');
    eq(startCall.value.times.s1.elapsed, 0, 'start does not change elapsed');
    const setsAfterStart = h.sdk.calls.set.length;
    const updatesAfterStart = h.sdk.calls.update.length;
    await h.advance(1200);
    await h.settle();
    await h.advance(2800);
    await h.settle();
    eq(h.sdk.calls.set.length, setsAfterStart, 'ticks issue no set writes');
    eq(h.sdk.calls.update.length, updatesAfterStart, 'ticks issue no update writes');
    eq(h.sdk.data.users.u9.tasks.t1.times.s1.elapsed, 0, 'stored elapsed untouched during the run');
    deepEq(h.sdk.data.users.u9.agenda || {}, {}, 'no agenda work stored during the run');
    ok(Number(cardOf(h, 't1').querySelector('.task-progress-bar')?.dataset.progress) > 0,
      'live progress shown while running');
    click(cardOf(h, 't1'), cardOf(h, 't1').querySelector('.task-title'));
    await h.settle();
    eq(h.sdk.calls.set.length, setsAfterStart, 'stop issues no set write');
    eq(h.sdk.calls.update.length - updatesAfterStart, 1, 'exactly one update write at stop');
    const stopCall = h.sdk.calls.update.at(-1);
    eq(stopCall.path, 'users/u9', 'stop write is one multi-path update under the user');
    const today = new Date(NOW);
    const y = String(today.getFullYear());
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const d = String(today.getDate()).padStart(2, '0');
    deepEq(Object.keys(stopCall.updates).sort(), [`agenda/${y}/${m}/${d}`, 'tasks/t1'],
      'stop update carries the task and the touched day node');
    const saved = h.sdk.data.users.u9.tasks.t1;
    eq(saved.running, false, 'stop persisted running=false');
    eq(saved.timerBaseline, undefined, 'baseline removed on stop');
    ok(saved.times.s1.elapsed >= 3 && saved.times.s1.elapsed <= 5,
      `full elapsed ~4s written at stop, got ${saved.times.s1.elapsed}`);
    const dayNode = h.sdk.data.users.u9.agenda?.[y]?.[m]?.[d] || {};
    const work = Object.values(dayNode)
      .reduce((sum, slot) => sum + Object.values(slot?.tasksWorked || {}).reduce((a, b) => a + b, 0), 0);
    ok(work >= 3 && work <= 5, `full agenda work ~4s written at stop, got ${work}`);
  });
});

test('e2e / timer', 'habit +1 (snapSession) increments sessions and renders progress', async () => {
  const habit = mkTask('t1', 'Pushups', 0, 1800, { isHabit: true, sessionDuration: 1800 });
  habit.times.s1 = { elapsed: 0, goal: 1800, sessions: 0, targetSessions: 2 };
  await withApp({ storage: seedLocal({ tasks: { t1: habit } }) }, async (h) => {
    const snap = cardOf(h, 't1').querySelector('.btn-snap');
    ok(snap, 'snap button on habit card');
    click(snap);
    await h.settle();
    eq(readV2Tasks(h).t1.times.s1.sessions, 1, 'session counted');
    ok(cardOf(h, 't1').textContent.includes('1 / 2'), 'progress label updated');
  });
});

__section('e2e / agenda');

test('e2e / agenda', 'dragging in Busy mode persists the slots under agenda/YYYY/MM/DD day nodes', async () => {
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'T') } }) }, async (h) => {
    const cells = qa(h.document, '.agenda-cell');
    const from = cells.find((c) => c.dataset.iso === localIso(h, 10, 0));
    const to = cells.find((c) => c.dataset.iso === localIso(h, 10, 15));
    ok(from && to, 'slots found');
    dragAgenda(h, from, to);
    await h.settle();
    const nested = h.storage.json('time-manager:v2:agenda') || {};
    const day = nested['2026']?.['03']?.['10'];
    eq(day?.['10:00']?.busy, true, '10:00 busy in day node');
    eq(day?.['10:15']?.busy, true, '10:15 busy in day node');
    const after = qa(h.document, '.agenda-cell').find((c) => c.dataset.iso === from.dataset.iso);
    eq(after.style.backgroundColor, 'lightcoral');
  });
});

test('e2e / agenda', 'Work mode drag opens the work-edit modal; applying credits elapsed + agenda work', async () => {
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Worked', 0, 7200) } }) }, async (h) => {
    const workBtn = h.document.getElementById('btn-mode-work');
    click(workBtn);
    await h.settle();
    ok(workBtn.classList.contains('btn-primary'));
    const cells = qa(h.document, '.agenda-cell');
    const from = cells.find((c) => c.dataset.iso === localIso(h, 8, 0));
    const to = cells.find((c) => c.dataset.iso === localIso(h, 8, 15));
    dragAgenda(h, from, to);
    await h.settle(4);
    eq(h.document.getElementById('modal-title').textContent, 'Edit work (2 slots)');
    h.document.getElementById('work-edit-duration').value = '15min';
    eq(h.document.getElementById('work-edit-task').value, 't1');
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    eq(readV2Tasks(h).t1.times.s1.elapsed, 900, '15min credited');
    eq(agendaWorkTotal(h), 900, 'agenda work recorded (day-partitioned)');
    eq(h.document.getElementById('modal').classList.contains('active'), false);
  });
});

test('e2e / agenda', 'shiftAgenda(±1/reset) moves the visible day window', async () => {
  await withApp({ storage: seedLocal({}) }, async (h) => {
    const headers = () => qa(h.document, '.agenda-date-header').map((el) => el.textContent);
    const before = headers();
    const next = qa(h.document, '.btn-shift-next, [data-action="shift-next"]')[0]
      || [...h.document.querySelectorAll('button')].find((b) => b.textContent.trim() === '→');
    click(next);
    await h.settle(2);
    assert.notDeepEqual(headers(), before);
    const reset = [...h.document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Reset');
    click(reset);
    await h.settle(2);
    assert.deepEqual(headers(), before);
  });
});

__section('e2e / focused view');

test('e2e / focused view', 'opening a task shows name, progress and Start timer; close returns to the list', async () => {
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Deep work', 900) } }) }, async (h) => {
    const openBtn = cardOf(h, 't1').querySelector('.open-task-button');
    ok(openBtn, 'open button on card');
    click(openBtn);
    await h.settle();
    const root = h.document.getElementById('focused-task-root');
    ok(root.classList.contains('active'), 'focused root active');
    eq(q(root, '.focused-task-name').textContent, 'Deep work');
    eq(q(root, '[data-task-action="timer"]').textContent, 'Start timer');
    click(q(root, '[data-task-action="timer"]'));
    await h.settle();
    await h.advance(1200);
    eq(readV2Tasks(h).t1.running, true, 'timer running from focused view');
    eq(q(root, '[data-task-action="timer"]').textContent, 'Stop timer');
  });
});

__section('e2e / auth (separate login & signup)');

test('e2e / auth', 'Sign up migrates local data to Firebase, wipes local, and signs in', async () => {
  const local = seedLocal({ tasks: { t1: mkTask('t1', 'Local gem', 720) } });
  await withApp({
    storage: local,
  }, async (h) => {
    click(h.document.getElementById('btn-signup'));
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Sign up');
    h.document.getElementById('email-input').value = 'new@example.com';
    h.document.getElementById('password-input').value = 'secret123';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    eq(h.sdk.calls.signUp.length, 1, 'account created');
    eq(h.sdk.calls.signIn.length, 0, 'signup does not go through signIn');
    const uid = h.sdk.accounts.find((a) => a.email === 'new@example.com')?.uid;
    ok(uid, 'uid assigned');
    const user = h.sdk.data.users?.[uid];
    eq(user?.tasks?.t1?.name, 'Local gem', 'task migrated');
    eq(user?.tasks?.t1?.times?.s1?.elapsed, 720, 'elapsed migrated');
    eq(h.storage.getItem('time-manager:v2:tasks'), null, 'local wiped after signup');
    eq(h.storage.getItem('tasks'), null, 'legacy local key also gone/never used');
    eq(h.document.getElementById('btn-signup'), null, 'signup button gone once signed in');
    ok(cardOf(h, 't1'), 'migrated task still rendered');
  });
});

test('e2e / auth', 'Log in never creates an account: unknown email shows guidance and stays signed out', async () => {
  await withApp({}, async (h) => {
    click(h.document.getElementById('btn-open-login'));
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Log in');
    h.document.getElementById('email-input').value = 'nobody@example.com';
    h.document.getElementById('password-input').value = 'secret123';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    eq(h.sdk.calls.signUp.length, 0, 'login must not auto-register');
    eq(h.sdk.accounts.length, 0, 'no account created');
    ok(h.document.getElementById('btn-signup'), 'still signed out');
    const body = h.document.getElementById('modal-body').textContent.toLowerCase();
    ok(body.includes('no account') || body.includes('sign up'), 'guidance toward Sign up shown');
    const switchBtn = h.document.getElementById('auth-switch-btn');
    ok(switchBtn, 'button to switch to Sign up shown');
    includes(switchBtn.textContent.toLowerCase(), 'sign up', 'switch button names the Sign up flow');
    click(switchBtn);
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Sign up', 'switched to the Sign up modal');
    eq(h.document.getElementById('email-input').value, 'nobody@example.com', 'typed email preserved');
    eq(h.document.getElementById('auth-switch-btn'), null, 'switch button cleared in the new modal');
  });
});

test('e2e / auth', 'switching from Log in to Sign up lets the user create the account with the preserved email', async () => {
  await withApp({}, async (h) => {
    click(h.document.getElementById('btn-open-login'));
    await h.settle(2);
    h.document.getElementById('email-input').value = 'fresh@example.com';
    h.document.getElementById('password-input').value = 'secret123';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    click(h.document.getElementById('auth-switch-btn'));
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Sign up');
    eq(h.document.getElementById('email-input').value, 'fresh@example.com', 'email carried over');
    h.document.getElementById('password-input').value = 'secret123';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    eq(h.sdk.accounts.length, 1, 'account created after switching');
    eq(h.document.getElementById('modal').classList.contains('active'), false, 'modal closed');
    ok(h.document.getElementById('btn-logout'), 'signed in after switching and signing up');
  });
});

test('e2e / auth', 'signing up with an existing email offers a button to switch to Log in', async () => {
  await withApp({
    firebase: { accounts: { 'a@example.com': { password: 'secret123', uid: 'u1' } } },
  }, async (h) => {
    click(h.document.getElementById('btn-signup'));
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Sign up');
    h.document.getElementById('email-input').value = 'a@example.com';
    h.document.getElementById('password-input').value = 'secret123';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    ok(h.document.getElementById('btn-signup'), 'still signed out after duplicate signup');
    const switchBtn = h.document.getElementById('auth-switch-btn');
    ok(switchBtn, 'button to switch to Log in shown');
    includes(switchBtn.textContent.toLowerCase(), 'log in', 'switch button names the Log in flow');
    click(switchBtn);
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Log in', 'switched to the Log in modal');
    eq(h.document.getElementById('email-input').value, 'a@example.com', 'typed email preserved');
    eq(h.document.getElementById('auth-switch-btn'), null, 'no stale switch button');
    h.document.getElementById('password-input').value = 'secret123';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    ok(h.document.getElementById('btn-logout'), 'logged in after switching to Log in');
  });
});

test('e2e / auth', 'Log in with correct credentials flips the header; wrong password does not', async () => {
  await withApp({
    firebase: { accounts: { 'a@example.com': { password: 'secret123', uid: 'u1' } } },
  }, async (h) => {
    click(h.document.getElementById('btn-open-login'));
    await h.settle(2);
    h.document.getElementById('email-input').value = 'a@example.com';
    h.document.getElementById('password-input').value = 'wrong-password';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    ok(h.document.getElementById('btn-signup'), 'wrong password: still signed out');
    eq(h.sdk.calls.signUp.length, 0, 'no account created on failed login');

    h.document.getElementById('password-input').value = 'secret123';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    eq(h.sdk.calls.signIn.length, 2, 'second attempt recorded');
    eq(h.document.getElementById('btn-signup'), null, 'signed in: signup gone');
    ok(h.document.getElementById('btn-logout'), 'logout shown');
    eq(h.document.getElementById('modal').classList.contains('active'), false, 'modal closed');
  });
});

test('e2e / auth', 'logging in does NOT migrate or delete local data', async () => {
  const local = seedLocal({ tasks: { t1: mkTask('t1', 'Keep local', 60) } });
  await withApp({
    storage: local,
    firebase: {
      accounts: { 'a@example.com': { password: 'secret123', uid: 'u1' } },
      data: { users: { u1: { timeScales: dailyScale(), tasks: { rt1: mkTask('rt1', 'Remote') } } } },
    },
  }, async (h) => {
    click(h.document.getElementById('btn-open-login'));
    await h.settle(2);
    h.document.getElementById('email-input').value = 'a@example.com';
    h.document.getElementById('password-input').value = 'secret123';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    ok(cardOf(h, 'rt1'), 'remote task rendered after login');
    eq(h.sdk.data.users.u1.tasks.t1, undefined, 'login did not push local tasks up');
    const localTasks = h.storage.json('time-manager:v2:tasks') || h.storage.json('tasks') || {};
    ok(Object.values(localTasks).some((t) => t.name === 'Keep local'), 'local data preserved after login');
  });
});

test('e2e / auth', 'Log out signs out, returns to local data, and records the sign-out', async () => {
  await withApp({
    storage: seedLocal({ tasks: { lt1: mkTask('lt1', 'Local only') } }),
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: { rt1: mkTask('rt1', 'Remote only') } } } },
    },
  }, async (h) => {
    ok(cardOf(h, 'rt1'), 'booted signed-in shows remote');
    click(h.document.getElementById('btn-profile'));
    eq(h.document.getElementById('profile-menu').classList.contains('open'), true, 'profile menu open');
    click(h.document.getElementById('btn-logout'));
    await h.settle();
    eq(h.document.getElementById('profile-menu'), null, 'profile menu removed after logout');
    eq(h.sdk.calls.signOut.length, 1, 'sign-out recorded');
    ok(h.document.getElementById('btn-signup'), 'signup visible again after logout');
    ok(cardOf(h, 'lt1'), 'local task rendered after logout');
    eq(cardOf(h, 'rt1'), undefined, 'remote task gone after logout');
    deepEq(h.sdk.listenerPaths, [], 'all Firebase listeners stopped after logout');
  });
});

test('e2e / auth', 'while signed in, writes go to Firebase only; remote edits re-render live', async () => {
  await withApp({
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: {} } } },
    },
  }, async (h) => {
    const { task } = await uiCreateTask(h, { name: 'Cloud task' });
    await h.settle();
    const fbTasks = h.sdk.data.users?.u9?.tasks || {};
    ok(Object.values(fbTasks).some((t) => t.name === 'Cloud task'),
      'task saved to Firebase: ' + JSON.stringify(fbTasks));
    eq(h.storage.json('time-manager:v2:tasks'), null, 'signed-in saves skip localStorage');
    const [tid, cloudTask] = Object.entries(fbTasks)[0];
    h.sdk.replaceData({
      users: {
        u9: {
          timeScales: dailyScale(),
          tasks: { [tid]: { ...cloudTask, name: 'Renamed remotely' } },
        },
      },
    });
    await h.settle();
    ok(cardOf(h, tid)?.textContent.includes('Renamed remotely'), 'live re-render from remote update');
  });
});

test('e2e / auth', 'failed signup migration leaves the user signed out with local data intact', async () => {
  await withApp({
    storage: seedLocal({ tasks: { t1: mkTask('t1', 'Do not lose me', 30) } }),
  }, async (h) => {
    h.sdk.interceptors.write = () => { throw new Error('network down'); };
    click(h.document.getElementById('btn-signup'));
    await h.settle(2);
    h.document.getElementById('email-input').value = 'new@example.com';
    h.document.getElementById('password-input').value = 'secret123';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    const localTasks = h.storage.json('time-manager:v2:tasks') || h.storage.json('tasks') || {};
    ok(Object.values(localTasks).some((t) => t.name === 'Do not lose me'),
      'local data preserved when migration fails');
    ok(h.document.getElementById('btn-signup'), 'still signed out after failed signup');
  });
});

__section('e2e / reset & give up');

test('e2e / reset', 'Reset from the header modal zeroes progress, restarts scales today and persists', async () => {
  const oldStart = new Date(NOW - 5 * DAY).toISOString();
  const scales = { s1: { id: 's1', name: 'Daily', duration: 1, start: oldStart } };
  const task = mkTask('t1', 'Essay', 600);
  task.times.s1.sessions = 3;
  await withApp({ now: NOW, storage: seedLocal({ scales, tasks: { t1: task } }) }, async (h) => {
    click(h.document.getElementById('btn-reset'));
    await h.settle(2);
    ok(h.document.getElementById('modal').classList.contains('active'), 'reset modal opened');
    includes(h.document.getElementById('modal-title').textContent, 'Reset', 'reset modal title');
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    const storedTasks = readV2Tasks(h);
    eq(storedTasks.t1.times.s1.elapsed, 0, 'elapsed zeroed');
    eq(storedTasks.t1.times.s1.sessions, 0, 'sessions zeroed');
    const storedScales = h.storage.json('time-manager:v2:timeScales') || h.storage.json('timeScales');
    const start = new Date(storedScales.s1.start);
    const today = new Date(NOW);
    eq(new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime(),
      new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime(),
      'scale restarted today');
    eq(h.document.getElementById('modal').classList.contains('active'), false, 'modal closed');
  });
});

test('e2e / give up', 'Give up requires typing "I give up", records the event and locks the app', async () => {
  await withApp({ now: NOW, storage: seedLocal({}) }, async (h) => {
    click(h.document.getElementById('btn-give-up'));
    await h.settle(3);
    eq(h.document.getElementById('modal-title').textContent, 'Give up?');
    ok(h.document.getElementById('give-up-confirmation'), 'confirmation field present');
    h.document.getElementById('give-up-confirmation').value = 'nope';
    click(h.document.getElementById('btn-give-up-bell'));
    await h.settle(3);
    const statsBefore = h.storage.json('time-manager:v2:statistics');
    ok(!statsBefore || !Object.values(statsBefore).some((s) => s.name === 'User Gave Up'), 'wrong text does nothing');
    h.document.getElementById('give-up-confirmation').value = 'i give up';
    click(h.document.getElementById('btn-give-up-bell'));
    await h.settle(4);
    const stats = h.storage.json('time-manager:v2:statistics') || {};
    ok(Object.values(stats).some((s) => s.name === 'User Gave Up'), 'give-up event persisted');
    ok(h.document.getElementById('give-up-lockout-overlay'), 'lockout overlay shown');
    eq(h.document.getElementById('btn-give-up').disabled, true, 'give-up button disabled');
    eq(h.document.getElementById('modal').classList.contains('active'), false, 'modal closed');
  });
});

__section('e2e / persistence & reloads');

test('e2e / persistence', 'data saved locally in one session reloads identically (v2 keys) in the next', async () => {
  let savedObject;
  await withApp({}, async (h) => {
    const { id } = await uiCreateTask(h, { name: 'Persist me' });
    const newSub = qa(h.document, '#task-list-container > .task[data-task-id] .task')
      .find((el) => el.textContent.includes('+ New subtask'));
    click(newSub);
    await h.settle(2);
    h.document.getElementById('modal-subtaskName').value = 'Survivor subtask';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    const card = cardOf(h, id);
    click(card, card.querySelector('.task-title') || card);
    await h.settle();
    await h.advance(2000);
    click(cardOf(h, id), cardOf(h, id).querySelector('.task-title') || cardOf(h, id));
    await h.settle();
    savedObject = h.storage.toObject();
    ok(savedObject['time-manager:v2:tasks'] && savedObject['time-manager:v2:timeScales'],
      'v2 keys written');
  });

  await withApp({ storage: savedObject }, async (h) => {
    const tasks = readV2Tasks(h);
    const task = Object.values(tasks).find((t) => t.name === 'Persist me');
    ok(task, 'task present after reload');
    ok(cardOf(h, task.id), 'task rendered after reload');
    ok(Object.values(task.subtasks).some((s) => s.name === 'Survivor subtask'), 'subtask persisted');
    const anyScaleElapsed = Object.values(task.times).reduce((s, t) => s + (t.elapsed || 0), 0);
    ok(anyScaleElapsed >= 1, `elapsed survived (${anyScaleElapsed})`);
    eq(task.running, false);
  });
});

test('e2e / persistence', 'a task left running resumes in memory on next boot and commits the away gap only on stop', async () => {
  let savedObject;
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Leave running') } }) }, async (h) => {
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title') || card);
    await h.settle();
    await h.advance(2000);
    savedObject = h.storage.toObject();
    eq(readV2Tasks(h).t1.running, true, 'running persisted at start');
    ok(Number.isFinite(readV2Tasks(h).t1.startedAt), 'start time persisted before close');
    eq(readV2Tasks(h).t1.times.s1.elapsed, 0, 'elapsed not persisted while running');
    eq(agendaWorkTotal(h), 0, 'agenda not persisted while running');
  });

  const later = NOW + 10 * MINUTE;
  await withApp({ now: later, storage: savedObject }, async (h) => {
    ok(h.document.body.classList.contains('active'), 'resumed as active');
    ok(h.worker.messagesFromApp.includes('start'), 'worker restarted');
    const bootStorage = JSON.stringify(h.storage.toObject());
    await h.advance(2000);
    await h.settle();
    eq(JSON.stringify(h.storage.toObject()), bootStorage, 'resuming and ticking write nothing to storage');
    eq(readV2Tasks(h).t1.times.s1.elapsed, 0, 'stored elapsed still baseline before stop');
    eq(agendaWorkTotal(h), 0, 'stored agenda still empty before stop');
    ok(Number(cardOf(h, 't1').querySelector('.task-progress-bar')?.dataset.progress) > 0,
      'away gap included in live progress while resumed');
    click(cardOf(h, 't1'), cardOf(h, 't1').querySelector('.task-title'));
    await h.settle();
    const stopped = readV2Tasks(h).t1;
    eq(stopped.running, false, 'stopped persisted');
    eq(stopped.timerBaseline, undefined, 'baseline removed on stop');
    ok(stopped.times.s1.elapsed >= 600 && stopped.times.s1.elapsed <= 620,
      `full elapsed including away gap committed on stop, got ${stopped.times.s1.elapsed}`);
    ok(agendaWorkTotal(h) >= 600 && agendaWorkTotal(h) <= 620,
      `full agenda including away gap committed on stop, got ${agendaWorkTotal(h)}`);
  });
});

test('e2e / persistence', 'stopping a legacy running task credits only the unrecorded agenda gap (no double count)', async () => {
  const startedAt = NOW - 10 * MINUTE;
  const recordedAt = NOW - 4 * MINUTE;
  const legacyRunning = {
    ...mkTask('t1', 'Legacy running', 360, 3600),
    running: true,
    startedAt,
    lastTimerUpdateAt: recordedAt,
    agendaRecordedAt: recordedAt,
  };
  // No timerBaseline: the pre-session baseline is reconstructed by subtracting
  // the already-persisted 6 minutes from the stored elapsed.
  const storage = {
    'time-manager:v2:timeScales': JSON.stringify(dailyScale()),
    'time-manager:v2:tasks': JSON.stringify({ t1: legacyRunning }),
    'time-manager:v2:agenda': JSON.stringify({
      '2026': { '03': { '10': { '09:45': { busy: false, tasksWorked: { t1: 360 } } } } },
    }),
    'time-manager:v2:statistics': JSON.stringify({}),
  };
  await withApp({ now: NOW, storage }, async (h) => {
    ok(h.document.body.classList.contains('active'), 'legacy running task resumed as active');
    const bootStorage = JSON.stringify(h.storage.toObject());
    await h.advance(1000);
    await h.settle();
    eq(JSON.stringify(h.storage.toObject()), bootStorage, 'legacy resume/tick writes nothing');
    click(cardOf(h, 't1'), cardOf(h, 't1').querySelector('.task-title'));
    await h.settle();
    const stopped = readV2Tasks(h).t1;
    eq(stopped.running, false, 'legacy task stopped');
    eq(stopped.timerBaseline, undefined, 'no baseline left behind');
    ok(stopped.times.s1.elapsed >= 600 && stopped.times.s1.elapsed <= 603,
      `legacy elapsed includes full session, got ${stopped.times.s1.elapsed}`);
    ok(agendaWorkTotal(h) >= 600 && agendaWorkTotal(h) <= 603,
      `legacy agenda keeps prior 360s and adds only the 4min gap, got ${agendaWorkTotal(h)}`);
  });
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
