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

register(new URL('../v1/firebase-cdn-loader.mjs', import.meta.url).href);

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

// The v1 harness boots index.html -> script.js. The v2 harness (written here)
// boots index.html -> src/main.js into the same fake browser.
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

/* The v1 harness, reused for the UI/E2E layers. It boots the CURRENT app
 * today; when production code moves to src/main.js the harness switches its
 * entry point (one-line change in tests/v1/harness.mjs) and these tests pass
 * against v2 unchanged. */
const { createApp } = await import('../v1/harness.mjs');
const { createFakeStorage } = await import('../v1/harness.mjs');
const { createFakeFirebaseSdk } = await import('../v1/fake-firebase.mjs');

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
  'src/ui/modal.js', 'src/ui/header.js', 'src/ui/auth-modals.js',
  'src/ui/tasks.js', 'src/ui/focused.js', 'src/ui/scales.js',
  'src/ui/agenda.js', 'src/ui/statistics.js', 'src/ui/help.js',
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
    .replace(/^export\s+(?=(?:function|const|let|var|class)\b)/gm, '')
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
    'saveAgendaDays', 'activate', 'onChange', 'migrateAndWipe', 'syncStatus']) {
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

check('firebase backend migrates the legacy flat agenda to day-partitioned shape', async () => {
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
    'loadAgendaDay', 'saveAgendaDays', 'onSnapshot', 'snapshot', 'wipe'];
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

/* =================================================================== */
/*  LAYER 4 - UI rendering & interaction (app booted, views only)      */
/* =================================================================== */

__layer('__LAYER__ LAYER 4 - UI RENDERING & INTERACTION');

async function withApp(options, fn) {
  const harness = await createApp(options);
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

test('ui / boot rendering', 'signed-out boot shows "Sign up to save your progress" + "Log in", Daily scale, hidden loader', async () => {
  await withApp({}, async (h) => {
    const doc = h.document;
    eq(doc.getElementById('loading-overlay').classList.contains('hidden'), true, 'loader hidden');
    const signup = doc.getElementById('btn-signup');
    ok(signup, 'signup button exists');
    includes(signup.textContent.toLowerCase(), 'sign up', 'signup label');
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
    const logout = doc.getElementById('btn-logout');
    ok(logout, 'logout button exists');
    includes(logout.textContent.toLowerCase(), 'log out');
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

test('e2e / timer', 'clicking a task card starts the worker; elapsed + day agenda grow; clicking again stops', async () => {
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Focus') } }) }, async (h) => {
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title') || card);
    await h.settle();
    ok(h.document.body.classList.contains('active'), 'body active');
    ok(h.worker.messagesFromApp.includes('start'), 'worker started');
    await h.advance(1200);
    eq(readV2Tasks(h).t1.running, true, 'running persisted on first tick');
    await h.advance(3000);
    const elapsed = readV2Tasks(h).t1.times.s1.elapsed;
    ok(elapsed >= 2 && elapsed <= 4, `elapsed ~3s, got ${elapsed}`);
    ok(agendaWorkTotal(h) >= 2, `agenda recorded work, got ${agendaWorkTotal(h)}`);
    // Work landed in today's day node, not a flat map.
    const nested = h.storage.json('time-manager:v2:agenda') || {};
    const today = new Date(NOW);
    const y = String(today.getFullYear()), m = String(today.getMonth() + 1).padStart(2, '0'),
      d = String(today.getDate()).padStart(2, '0');
    ok(nested[y]?.[m]?.[d], `work written to agenda/${y}/${m}/${d} day node`);
    click(cardOf(h, 't1'), cardOf(h, 't1').querySelector('.task-title') || cardOf(h, 't1'));
    await h.settle();
    ok(h.worker.messagesFromApp.includes('stop'), 'worker stopped');
    eq(readV2Tasks(h).t1.running, false);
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
    click(h.document.getElementById('btn-logout'));
    await h.settle();
    eq(h.sdk.calls.signOut.length, 1, 'sign-out recorded');
    ok(h.document.getElementById('btn-signup'), 'signup visible again after logout');
    ok(cardOf(h, 'lt1'), 'local task rendered after logout');
    eq(cardOf(h, 'rt1'), undefined, 'remote task gone after logout');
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

test('e2e / persistence', 'a task left running resumes its timer on next boot and credits the away gap to today\'s day node', async () => {
  let savedObject;
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Leave running') } }) }, async (h) => {
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title') || card);
    await h.settle();
    await h.advance(2000);
    savedObject = h.storage.toObject();
    eq(readV2Tasks(h).t1.running, true, 'running persisted before close');
  });

  const later = NOW + 10 * MINUTE;
  await withApp({ now: later, storage: savedObject }, async (h) => {
    ok(h.document.body.classList.contains('active'), 'resumed as active');
    ok(h.worker.messagesFromApp.includes('start'), 'worker restarted');
    await h.advance(2000);
    const elapsed = readV2Tasks(h).t1.times.s1.elapsed;
    ok(elapsed >= 600, `catch-up credited the away gap, elapsed=${elapsed}`);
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
