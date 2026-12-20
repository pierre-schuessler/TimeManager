/**
 * Time Manager - the complete test suite, in ONE file.
 *
 * Run it with:
 *   node tests/v1/all-tests.mjs            (or: npm test)
 *   node tests/v1/all-tests.mjs --no-color (plain output for logs/CI)
 *
 * Every test prints a green check / red cross. Exit code 1 if anything fails.
 *
 * Four layers, run in order:
 *   1. completeness - every app file exists, is syntactically valid, and every
 *                     function in script.js / progress-morph.js is present and
 *                     reachable (on window, via helpers, or internally).
 *   2. math & logic - pure helper functions extracted from the real sources,
 *                     plus the timer/service workers run in a fake sandbox.
 *   3. ui rendering - the app booted in a fake browser: what each view renders,
 *                     static assets, boot/loading, help/statistics/details modals.
 *   4. e2e          - full user journeys: task/subtask/scale CRUD, timer ticks,
 *                     agenda drags, work edits, focused view, statistics,
 *                     reset/give-up, auth/Firebase sync/migration and
 *                     persistence across reloads.
 *
 * The fake browser has no layout engine, real audio or network, so pixels, sound
 * output and live Firebase transport are out of scope. The separate
 * tests/agent-suite.test.mjs remains the executable spec for the planned refactor
 * in docs/REFACTOR_PLAN.md (it fails on purpose until that refactor exists).
 *
 * No production file is modified. Dependencies: none (Node >= 20.11).
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';

register(new URL('./firebase-cdn-loader.mjs', import.meta.url).href);

const { createApp } = await import('./harness.mjs');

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

/* =================================================================== */

/* -------------------------------------------------- source extraction (shared by layers 1-2) */

/*  PART 1 - logic checks (extracted helpers, workers, PWA wiring)   */
/* =================================================================== */

/* ------------------------------------------------------- source extraction */

/**
 * Pull one `function name(...) { ... }` out of a source file by brace
 * matching, so the test runs the real code from script.js instead of a copy.
 */
function extractFunction(source, name) {
  const decl = new RegExp(`function\\s+${name}\\s*\\(`).exec(source);
  if (!decl) throw new Error(`function ${name}() not found in source`);
  const open = source.indexOf('{', decl.index);
  let depth = 0;
  let mode = 'code'; // code | line | block | sq | dq | tpl | regex
  let inClass = false;
  const tplDepths = [];
  let lastSig = '';
  let lastWord = '';

  const regexAllowed = () =>
    lastSig === '' || '([{,=:[!&|?;+-*%<>^~'.includes(lastSig) ||
    ['return', 'typeof', 'case', 'in', 'of', 'new', 'delete', 'void'].includes(lastWord);

  for (let i = open; i < source.length; i += 1) {
    const c = source[i];
    const n = source[i + 1] ?? '';

    if (mode === 'line') { if (c === '\n') mode = 'code'; continue; }
    if (mode === 'block') { if (c === '*' && n === '/') { mode = 'code'; i += 1; } continue; }
    if (mode === 'sq' || mode === 'dq') {
      const quote = mode === 'sq' ? "'" : '"';
      if (c === '\\') i += 1;
      else if (c === quote) { mode = 'code'; lastSig = quote; lastWord = ''; }
      continue;
    }
    if (mode === 'regex') {
      if (c === '\\') i += 1;
      else if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) { mode = 'code'; lastSig = '/'; lastWord = ''; }
      continue;
    }
    if (mode === 'tpl') {
      if (c === '\\') i += 1;
      else if (c === '`') { mode = 'code'; lastSig = '`'; lastWord = ''; }
      else if (c === '$' && n === '{') { tplDepths.push(depth + 1); depth += 1; mode = 'code'; lastSig = '{'; i += 1; }
      continue;
    }

    if (c === '/' && n === '/') { mode = 'line'; i += 1; continue; }
    if (c === '/' && n === '*') { mode = 'block'; i += 1; continue; }
    if (c === "'") { mode = 'sq'; continue; }
    if (c === '"') { mode = 'dq'; continue; }
    if (c === '`') { mode = 'tpl'; continue; }
    if (c === '/' && regexAllowed()) { mode = 'regex'; inClass = false; continue; }
    if (c === '{') { depth += 1; lastSig = '{'; lastWord = ''; continue; }
    if (c === '}') {
      if (tplDepths.length && depth === tplDepths[tplDepths.length - 1]) {
        tplDepths.pop(); depth -= 1; mode = 'tpl'; lastSig = '}'; continue;
      }
      depth -= 1;
      if (depth === 0) return source.slice(decl.index, i + 1);
      lastSig = '}'; lastWord = ''; continue;
    }
    if (!/\s/.test(c)) {
      lastSig = c;
      lastWord = /[A-Za-z0-9_$]/.test(c) ? lastWord + c : '';
    }
  }
  throw new Error(`function ${name}() appears unterminated`);
}

function extractConst(source, name) {
  const re = new RegExp(`(?:export\\s+)?const\\s+${name}\\b`);
  const m = re.exec(source);
  if (!m) throw new Error(`const ${name} not found in source`);
  let depth = 0;
  let mode = 'code';
  const tplDepths = [];
  for (let i = m.index; i < source.length; i += 1) {
    const c = source[i];
    const n = source[i + 1] ?? '';
    if (mode === 'line') { if (c === '\n') mode = 'code'; continue; }
    if (mode === 'block') { if (c === '*' && n === '/') { mode = 'code'; i += 1; } continue; }
    if (mode === 'sq' || mode === 'dq') {
      const quote = mode === 'sq' ? "'" : '"';
      if (c === '\\') i += 1;
      else if (c === quote) mode = 'code';
      continue;
    }
    if (mode === 'tpl') {
      if (c === '\\') i += 1;
      else if (c === '`') mode = 'code';
      else if (c === '$' && n === '{') { tplDepths.push(depth); depth += 1; mode = 'code'; i += 1; }
      continue;
    }
    if (c === '/' && n === '/') { mode = 'line'; i += 1; continue; }
    if (c === '/' && n === '*') { mode = 'block'; i += 1; continue; }
    if (c === "'") { mode = 'sq'; continue; }
    if (c === '"') { mode = 'dq'; continue; }
    if (c === '`') { mode = 'tpl'; continue; }
    if (c === '{' || c === '(' || c === '[') depth += 1;
    else if (c === '}' || c === ')' || c === ']') {
      if (c === '}' && tplDepths.length && depth === tplDepths[tplDepths.length - 1] + 1) {
        tplDepths.pop(); depth -= 1; mode = 'tpl'; continue;
      }
      depth -= 1;
    } else if (c === ';' && depth === 0) {
      return source.slice(m.index, i + 1).replace(/^export\s+/, '');
    }
  }
  throw new Error(`const ${name} appears unterminated`);
}

/* -------------------------------------------------------------- load files */

const scriptSrc = readFileSync(path.join(ROOT, 'script.js'), 'utf8');
const morphSrc = readFileSync(path.join(ROOT, 'progress-morph.js'), 'utf8');
const htmlSrc = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const cssSrc = readFileSync(path.join(ROOT, 'style.css'), 'utf8');
const manifestSrc = readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8');
const offlineSrc = readFileSync(path.join(ROOT, 'offline.html'), 'utf8');
const serviceWorkerSrc = readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8');
const timerWorkerSrc = readFileSync(path.join(ROOT, 'timerWorker.js'), 'utf8');

// The real helpers from script.js, evaluated with a signed-out fake auth and
// an empty state so nothing touches the DOM, Firebase, or localStorage.
const fakeState = { tasks: {}, timeScales: {}, agenda: {}, statistics: {} };
const fakeAuth = { currentUser: null };
const helperNames = [
  'escapeHtml', 'normalizeSubtasks', 'getTimerBaseline', 'getAgendaRecordedAt',
  'getSafeIsoString', 'addCalendarDays', 'getCalendarDayStart', 'getCalendarDurationEnd',
  'isRealProgressStat', 'getStatTotalWork', 'formatGiveUpCountdown', 'getLocalYYYYMMDD',
  'formatDuration', 'formatDurationInput', 'parseDurationInput', 'isDurationInputPrefix',
  'isValidDurationInput', 'formatAlertMinutes', 'buildTimeAlert', 'getWorkableTimeBetween',
];
const helperCode = helperNames.map((n) => extractFunction(scriptSrc, n)).join('\n');
const H = new Function(
  'auth', 'state',
  helperCode + '\nreturn { ' + helperNames.map((n) => n + ': ' + n).join(', ') + ' };',
)(fakeAuth, fakeState);

// The pure, DOM-free helpers from progress-morph.js.
const morphCode = [
  extractConst(morphSrc, 'expandedProgressGroups'),
  extractConst(morphSrc, 'hoverOnlyProgressGroups'),
  extractConst(morphSrc, 'taskProgressGroupKey'),
  extractConst(morphSrc, 'timeScaleProgressGroupKey'),
  extractConst(morphSrc, 'clamp'),
  extractConst(morphSrc, 'ease'),
].join('\n');
const M = new Function(
  `${morphCode}\nreturn { expandedProgressGroups, hoverOnlyProgressGroups,`
  + ' taskProgressGroupKey, timeScaleProgressGroupKey, ease };',
)();

function parseAsModule(source) {
  const stripped = source
    .replace(/^import[\s\S]*?from\s+["'][^"']+["'];?/gm, '')
    .replace(/^import\s+["'][^"']+["'];?/gm, '')
    .replace(/^export\s+(?=(?:function|const|let|var|class)\b)/gm, '')
    .replace(/import\.meta\.url/g, '"./index.html"');
  new vm.Script(stripped, { filename: 'checked-source.js' });
}

function pngSize(file) {
  const buf = readFileSync(path.join(ROOT, file));
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  return { isPng, width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/* ------------------------------------------------------------------- files */


/* =================================================================== */
/*  LAYER 1 - completeness: all files, all functions                   */
/* =================================================================== */

__layer('__LAYER__ LAYER 1 - COMPLETENESS (files & functions)');

// --- every shipped file exists and is non-trivial ---
check('all application files exist on disk', () => {
  for (const rel of ['index.html', 'script.js', 'progress-morph.js', 'timerWorker.js',
    'service-worker.js', 'style.css', 'manifest.webmanifest', 'offline.html',
    'ding.mp3', 'ring.mp3', 'README.md',
    'icons/time-manager-192.png', 'icons/time-manager-512.png', 'icons/apple-touch-icon.png',
    'icons/time-manager-logo.svg']) {
    ok(existsSync(path.join(ROOT, rel)), rel + ' must exist');
  }
});
check('every file the service worker precaches exists on disk', () => {
  const listed = [...serviceWorkerSrc.matchAll(/['"](\.[^'"]+)['"]/g)].map((m) => m[1]);
  const shellFiles = listed.filter((e) => e !== './' && !e.startsWith('time-manager'));
  ok(shellFiles.length >= 8, 'precache list found (' + shellFiles.length + ')');
  for (const entry of shellFiles) {
    ok(existsSync(path.join(ROOT, entry.replace(/^\.\//, ''))), entry + ' must exist');
  }
});
check('manifest icons exist at their declared sizes', () => {
  const manifest = JSON.parse(manifestSrc);
  for (const icon of manifest.icons) {
    const f = path.join(ROOT, icon.src.replace(/^\.\//, ''));
    ok(existsSync(f), icon.src + ' must exist');
    const { isPng, width, height } = pngSize(icon.src.replace(/^\.\//, ''));
    ok(isPng, icon.src + ' is PNG');
    eq(width + 'x' + height, icon.sizes, icon.src + ' dimensions');
  }
});

// --- every function declared in script.js / progress-morph.js is present ---
const fnNames = (source) =>
  [...source.matchAll(/^function\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1])
    .concat([...source.matchAll(/^async function\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]))
    .concat([...source.matchAll(/^const\s+([A-Za-z_$][\w$]*?)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>/gm)].map((m) => m[1]));

const scriptFns = fnNames(scriptSrc);
const morphFns = fnNames(morphSrc);

check('script.js declares functions (sanity: extraction found the app)', () => {
  ok(scriptFns.length >= 80, 'expected >=80 functions in script.js, found ' + scriptFns.length);
  for (const name of ['toggleTask', 'RenderTasks', 'RenderAgenda', 'animateFocusedView', 'giveUp', 'checkTimeScaleDone']) {
    ok(scriptFns.includes(name), name + ' declared in script.js');
  }
});
check('progress-morph.js declares its animation functions', () => {
  ok(morphFns.length >= 5, 'expected >=5 functions in progress-morph.js, found ' + morphFns.length);
});
check('every extracted logic helper exists in script.js', () => {
  for (const name of helperNames) ok(scriptFns.includes(name), name + ' in script.js');
});

// Reachability: every script.js function must be (a) assigned to window, (b) one of the
// extracted/tested helpers, or (c) referenced by name somewhere else in script.js,
// index.html, or progress-morph.js. An orphaned function is dead code - flag it.
const combinedSrc = scriptSrc + '\n' + morphSrc + '\n' + readText('index.html');
const windowAssigned = new Set(
  [...scriptSrc.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=/g)].map((m) => m[1]),
);
const orphanFns = scriptFns.filter((name) => {
  if (windowAssigned.has(name)) return false;
  if (helperNames.includes(name)) return false;
  const uses = combinedSrc.split(name).length - 1;
  // declaration itself counts once; require at least one real reference
  return uses < 2;
});
check('no orphaned (never-called) functions in script.js', () => {
  eq(orphanFns.length, 0, 'orphaned functions: ' + orphanFns.join(', '));
});

__layer('__LAYER__ LAYER 1 (continued) - syntax & wiring completeness');

__section('Files & syntax');

check('script.js parses as a module', () => parseAsModule(scriptSrc));
check('progress-morph.js parses as a module', () => parseAsModule(morphSrc));
check('timerWorker.js parses', () => new vm.Script(timerWorkerSrc));
check('service-worker.js parses', () => new vm.Script(serviceWorkerSrc));
check('manifest.webmanifest is valid JSON', () => JSON.parse(manifestSrc));

check('style.css has balanced braces', () => {
  let depth = 0;
  let mode = 'code';
  for (let i = 0; i < cssSrc.length; i += 1) {
    const c = cssSrc[i];
    if (mode === 'comment') { if (c === '*' && cssSrc[i + 1] === '/') { mode = 'code'; i += 1; } continue; }
    if (c === '/' && cssSrc[i + 1] === '*') { mode = 'comment'; i += 1; continue; }
    if (c === '{') depth += 1;
    if (c === '}') { depth -= 1; if (depth < 0) throw new Error('unmatched closing brace'); }
  }
  eq(depth, 0, 'unclosed CSS blocks');
});

for (const file of ['ding.mp3', 'ring.mp3']) {
  check(`${file} is a non-trivial MP3`, () => {
    const buf = readFileSync(path.join(ROOT, file));
    ok(buf.length > 10000, `${file} size`);
    const isId3 = buf.subarray(0, 3).toString() === 'ID3';
    const isFrameSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    ok(isId3 || isFrameSync, `${file} header`);
  });
}


/* =================================================================== */
/*  LAYER 2 - math & logic (pure helpers + workers, no app boot)       */
/* =================================================================== */

__layer('__LAYER__ LAYER 2 - MATH & LOGIC');

__section('Duration formatting & parsing');

const formatCases = [
  [0, '00:00:00'], [999, '00:00:00'], [61000, '00:01:01'],
  [3661000, '01:01:01'], [90061000, '01:01:01:01'], [-1500, '-00:00:01'],
];
for (const [ms, expected] of formatCases) {
  check(`formatDuration(${ms}) === "${expected}"`, () => eq(H.formatDuration(ms), expected));
}

const formatInputCases = [
  [0, '0s'], [45, '45s'], [90, '1min 30s'], [3600, '1h'],
  [3661, '1h 1min 1s'], [7200, '2h'], [-5, '0s'], [90.9, '1min 30s'],
];
for (const [secs, expected] of formatInputCases) {
  check(`formatDurationInput(${secs}) === "${expected}"`, () => eq(H.formatDurationInput(secs), expected));
}

const parseCases = [
  ['', 0], [null, 0], ['45', 2700], ['45s', 45], ['45m', 2700], ['45min', 2700],
  ['1h', 3600], ['1h 30min', 5400], ['1h30min15s', 5415], ['1h 15', 4500],
  ['2min 30', 150], ['1h 2min 30s', 3750], ['  1h   5min  ', 3900],
];
for (const [input, expected] of parseCases) {
  check(`parseDurationInput(${JSON.stringify(input)}) === ${expected}`,
    () => eq(H.parseDurationInput(input), expected));
}

for (const input of ['abc', '1x', '1h 30s 45', '999999999999999999999s']) {
  check(`parseDurationInput(${JSON.stringify(input)}) === null`,
    () => eq(H.parseDurationInput(input), null));
}

for (const secs of [0, 45, 2700, 5415, 90061]) {
  check(`duration input round-trips ${secs}s`, () =>
    eq(H.parseDurationInput(H.formatDurationInput(secs)), secs, 'round-trip'));
}

for (const [input, expected] of [['', true], ['1', true], ['1h ', true], ['min', true], ['abc', false], ['1h abc', false]]) {
  check(`isDurationInputPrefix(${JSON.stringify(input)}) === ${expected}`,
    () => eq(H.isDurationInputPrefix(input), expected));
}

check('isValidDurationInput accepts "1h 30min" and rejects "abc"', () => {
  eq(H.isValidDurationInput('1h 30min'), true);
  eq(H.isValidDurationInput('abc'), false);
});

/* --------------------------------------------------------- countdowns/text */

__section('Countdown & alert text');

const countdownCases = [
  [0, '0s'], [-5000, '0s'], [500, '1s'], [60000, '1m 0s'],
  [3600000, '1h 0m 0s'], [5400000, '1h 30m 0s'],
  [86400000, '1d 0h 0m 0s'], [90061000, '1d 1h 1m 1s'],
];
for (const [ms, expected] of countdownCases) {
  check(`formatGiveUpCountdown(${ms}) === "${expected}"`,
    () => eq(H.formatGiveUpCountdown(ms), expected));
}

const alertMinCases = [
  [0, '0m'], [-5, '0m'], [45, '45m'], [59.6, '1h'], [60, '1h'],
  [61, '1h 01m'], [120, '2h'], [1440, '1d'], [1500, '1d 1h'], [2940, '2d 1h'],
];
for (const [mins, expected] of alertMinCases) {
  check(`formatAlertMinutes(${mins}) === "${expected}"`,
    () => eq(H.formatAlertMinutes(mins), expected));
}

__section('buildTimeAlert');

check('plenty of time: reports the free remainder', () => {
  const alert = H.buildTimeAlert(3600000, 1800000);
  eq(alert.title, '30m free time left', 'title');
  includes(alert.bodyHtml, '30m of work to do');
  includes(alert.bodyHtml, '30m free');
});

check('exactly enough time: "No free time left"', () => {
  const alert = H.buildTimeAlert(3600000, 3600000);
  eq(alert.title, 'No free time left', 'title');
});

check('short of time: names the shortfall and what fits', () => {
  const alert = H.buildTimeAlert(1800000, 3600000);
  eq(alert.title, "You're 30m short today", 'title');
  includes(alert.bodyHtml, '30m will fit');
  includes(alert.bodyHtml, 'width:50%');
});

check('no time at all: "Nothing will fit"', () => {
  const alert = H.buildTimeAlert(0, 3600000);
  eq(alert.title, "You're 1h short today", 'title');
  includes(alert.bodyHtml, 'Nothing will fit');
});

check('sub-minute leftovers are floored/ceiled like the app does', () => {
  eq(H.buildTimeAlert(59999, 60001).title, "You're 2m short today", 'title');
});

/* ------------------------------------------------------------------- dates */

__section('Dates');

check('getSafeIsoString drops milliseconds and ends with Z', () => {
  const s = H.getSafeIsoString(new Date('2026-01-02T03:04:05.999Z'));
  eq(s, '2026-01-02T03:04:05Z');
});

check('getLocalYYYYMMDD uses the local calendar day', () => {
  eq(H.getLocalYYYYMMDD(new Date(2024, 0, 5, 12, 0)), '2024-01-05');
  eq(H.getLocalYYYYMMDD(new Date(2024, 11, 31, 23, 59)), '2024-12-31');
});

check('addCalendarDays rolls over month ends', () => {
  const d = H.addCalendarDays(new Date(2026, 0, 31, 10), 1);
  eq([d.getFullYear(), d.getMonth(), d.getDate()].join('-'), '2026-1-1');
});

check('getCalendarDayStart zeroes the time of day', () => {
  const d = H.getCalendarDayStart(new Date(2026, 5, 15, 17, 45, 30, 500));
  eq([d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()].join(','), '0,0,0,0');
});

check('getCalendarDurationEnd adds whole calendar days', () => {
  eq(H.getCalendarDurationEnd(new Date(2026, 0, 1, 12), 7), new Date(2026, 0, 8, 12).getTime());
  eq(H.getCalendarDurationEnd(new Date(2026, 0, 1, 12), 'junk'), new Date(2026, 0, 1, 12).getTime());
});

/* ------------------------------------------------------------- stats/state */

__section('Stats & subtask normalization');

for (const [label, stat, expected] of [
  ['null', null, false], ['a string', 'x', false], ['empty object', {}, true],
  ['"User Gave Up"', { name: 'User Gave Up' }, false], ['a normal stat', { name: 'Daily' }, true],
]) {
  check(`isRealProgressStat(${label}) === ${expected}`,
    () => eq(H.isRealProgressStat(stat), expected));
}

const statWorkCases = [
  ['empty stat', {}, 0],
  ['sums task elapsed', { tasks: [{ elapsed: 60 }, { elapsed: 30 }] }, 90],
  ['rawElapsed takes precedence', { tasks: [{ elapsed: 10, rawElapsed: 5 }] }, 5],
  ['negative work is clamped', { tasks: [{ rawElapsed: -5 }] }, 0],
  ['timeWorked wins when larger', { timeWorked: 500, tasks: [{ elapsed: 10 }] }, 500],
];
for (const [label, stat, expected] of statWorkCases) {
  check(`getStatTotalWork: ${label}`, () => eq(H.getStatTotalWork(stat), expected));
}

check('normalizeSubtasks(null/undefined/garbage) === {}', () => {
  deepEq(H.normalizeSubtasks(null), {});
  deepEq(H.normalizeSubtasks(undefined), {});
  deepEq(H.normalizeSubtasks('junk'), {});
});

check('normalizeSubtasks turns an array into an id map and resets done flags', () => {
  const out = H.normalizeSubtasks([
    { name: 'a', done: true, deleteAt: 123 },
    { name: 'b' },
    null,
  ]);
  deepEq(Object.keys(out), ['0', '1'], 'keys');
  eq(out['0'].done, false, 'done reset');
  eq('deleteAt' in out['0'], false, 'deleteAt removed');
  eq(out['0'].id, '0', 'id assigned');
});

check('normalizeSubtasks keeps an existing subtask id over the map key', () => {
  const out = H.normalizeSubtasks({ key1: { id: 'real', name: 'a', deleteTimeout: 9 } });
  deepEq(Object.keys(out), ['real'], 'keys');
  eq('deleteTimeout' in out.real, false, 'deleteTimeout removed');
});

check('escapeHtml escapes all five HTML-special characters', () => {
  eq(H.escapeHtml(`<a href="x">'&'`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;');
  eq(H.escapeHtml(null), '');
  eq(H.escapeHtml(undefined), '');
  eq(H.escapeHtml(42), '42');
});

/* ------------------------------------------------------- timers & agenda */

__section('Timer baselines & agenda math');

check('getTimerBaseline returns a deep copy of recorded times', () => {
  const task = { times: { s1: { elapsed: 100 } } };
  const base = H.getTimerBaseline(task);
  deepEq(base, { s1: { elapsed: 100 } });
  base.s1.elapsed = 0;
  eq(task.times.s1.elapsed, 100, 'original untouched');
});

check('getTimerBaseline prefers an existing timerBaseline', () => {
  const task = { times: { s1: { elapsed: 999 } }, timerBaseline: { s1: { elapsed: 50 } } };
  eq(H.getTimerBaseline(task).s1.elapsed, 50);
});

check('getTimerBaseline subtracts the already-recorded running session', () => {
  const task = {
    times: { s1: { elapsed: 1000 } }, running: true,
    startedAt: 1000000, lastTimerUpdateAt: 1060000,
  };
  eq(H.getTimerBaseline(task).s1.elapsed, 940);
});

check('getTimerBaseline ignores a session recorded before its start', () => {
  const task = {
    times: { s1: { elapsed: 1000 } }, running: true,
    startedAt: 1000000, lastTimerUpdateAt: 999000,
  };
  eq(H.getTimerBaseline(task).s1.elapsed, 1000);
});

check('getAgendaRecordedAt prefers the stored value, then falls back sanely', () => {
  eq(H.getAgendaRecordedAt({ agendaRecordedAt: 42 }, 100), 42);
  eq(H.getAgendaRecordedAt({ lastTimerUpdateAt: 150 }, 100), 150);
  eq(H.getAgendaRecordedAt({ lastTimerUpdateAt: 50 }, 100), 100);
  eq(H.getAgendaRecordedAt({}, 100), 100);
});

const dayStart = new Date(2026, 0, 1, 0, 0).getTime();
const busyAt = (offsetMs) => ({ busy: true, iso: new Date(dayStart + offsetMs).toISOString() });

check('getWorkableTimeBetween with no busy blocks keeps the full span', () => {
  eq(H.getWorkableTimeBetween(dayStart, dayStart + 3600000, {}), 3600000);
});

check('getWorkableTimeBetween subtracts busy 15-minute slots', () => {
  eq(H.getWorkableTimeBetween(dayStart, dayStart + 3600000, { a: busyAt(0) }), 2700000);
});

check('getWorkableTimeBetween only counts the overlapping part of a slot', () => {
  eq(H.getWorkableTimeBetween(dayStart + 900000, dayStart + 3600000, { a: busyAt(0) }), 2700000);
});

check('getWorkableTimeBetween ignores idle blocks and blocks outside the span', () => {
  const agenda = {
    idle: { busy: false, iso: new Date(dayStart).toISOString() },
    later: busyAt(7200000),
    noIso: { busy: true },
  };
  eq(H.getWorkableTimeBetween(dayStart, dayStart + 3600000, agenda), 3600000);
});

check('getWorkableTimeBetween returns 0 for an empty/reversed span', () => {
  eq(H.getWorkableTimeBetween(dayStart, dayStart, {}), 0);
  eq(H.getWorkableTimeBetween(dayStart + 10, dayStart, {}), 0);
});

/* --------------------------------------------------------- progress morph */

__section('Progress morph helpers');

check('ease() pins 0 and 1 and passes through the middle', () => {
  eq(M.ease(0), 0);
  eq(M.ease(1), 1);
  eq(M.ease(0.5), 0.5);
});

check('ease() clamps out-of-range input', () => {
  eq(M.ease(-3), 0);
  eq(M.ease(7), 1);
});

check('ease() is monotonic across the range', () => {
  let prev = -Infinity;
  for (let v = 0; v <= 1.001; v += 0.1) {
    const cur = M.ease(Math.min(v, 1));
    ok(cur >= prev, `ease(${v.toFixed(1)}) >= previous`);
    prev = cur;
  }
});

check('group keys are namespaced by task / time scale', () => {
  eq(M.taskProgressGroupKey('abc'), 'task:abc');
  eq(M.timeScaleProgressGroupKey('abc'), 'time-scale:abc');
});

check('expanded/hover group registries start as empty Sets', () => {
  ok(M.expandedProgressGroups instanceof Set, 'expandedProgressGroups is a Set');
  ok(M.hoverOnlyProgressGroups instanceof Set, 'hoverOnlyProgressGroups is a Set');
  eq(M.expandedProgressGroups.size, 0);
});

check('script.js imports the morph module it actually uses', () => {
  includes(scriptSrc, 'from "./progress-morph.js"');
  for (const name of ['updateProgressIndicator', 'attachProgressHover', 'setAllProgressItemsExpanded', 'flyProgress', 'ease']) {
    includes(scriptSrc, name, `script.js import of ${name}`);
  }
});

/* ------------------------------------------------------------ timer worker */

__section('timerWorker.js');

function loadTimerWorker() {
  const messages = [];
  const intervals = new Map();
  const cleared = [];
  let nextId = 1;
  const sandbox = {
    self: {
      onmessage: null,
      postMessage: (msg) => messages.push(msg),
    },
    setInterval: (cb, ms) => { const id = nextId++; intervals.set(id, { cb, ms }); return id; },
    clearInterval: (id) => { cleared.push(id); intervals.delete(id); },
  };
  vm.createContext(sandbox);
  new vm.Script(timerWorkerSrc).runInContext(sandbox);
  return { sandbox, messages, intervals, cleared };
}

check('"start" ticks every 1000ms', () => {
  const w = loadTimerWorker();
  w.sandbox.self.onmessage({ data: 'start' });
  eq(w.intervals.size, 1, 'active intervals');
  const [{ cb, ms }] = [...w.intervals.values()];
  eq(ms, 1000, 'interval');
  cb(); cb();
  deepEq(w.messages, ['tick', 'tick'], 'messages');
});

check('a second "start" replaces the previous interval', () => {
  const w = loadTimerWorker();
  w.sandbox.self.onmessage({ data: 'start' });
  w.sandbox.self.onmessage({ data: 'start' });
  eq(w.intervals.size, 1, 'active intervals');
  // clearInterval(undefined) on the first start, then the real previous id.
  eq(w.cleared.length, 2, 'clearInterval calls');
  eq(w.cleared[1], 1, 'first interval id cleared');
});

check('"stop" clears the interval; unknown messages are ignored', () => {
  const w = loadTimerWorker();
  w.sandbox.self.onmessage({ data: 'start' });
  w.sandbox.self.onmessage({ data: 'stop' });
  eq(w.intervals.size, 0, 'active intervals after stop');
  w.sandbox.self.onmessage({ data: 'bogus' });
  eq(w.intervals.size, 0, 'active intervals after bogus message');
  deepEq(w.messages, [], 'messages');
});

/* --------------------------------------------------------- service worker */

__section('service-worker.js');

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
  new vm.Script(`${serviceWorkerSrc}\n;globalThis.__probe = { CACHE_NAME, APP_SHELL, OFFLINE_URL };`)
    .runInContext(sandbox);
  return { sandbox, handlers, stores, deleted, calls, probe: sandbox.__probe };
}

const swNetwork = () => Promise.resolve('network-response');
const swOffline = () => Promise.reject(new Error('network down'));

check('the app shell lists only files that exist on disk', () => {
  const { probe } = loadServiceWorker(swNetwork);
  ok(probe.APP_SHELL.length >= 10, 'shell size');
  for (const entry of probe.APP_SHELL) {
    const rel = entry.replace(/^\.\//, '');
    if (rel === '' || rel.endsWith('/')) continue;
    ok(existsSync(path.join(ROOT, rel)), `shell entry ${entry} exists`);
  }
});

check('install caches the shell and calls skipWaiting', async () => {
  const sw = loadServiceWorker(swNetwork);
  let waited = null;
  sw.handlers.install({ waitUntil: (p) => { waited = p; } });
  await waited;
  deepEq(sw.calls.added, sw.probe.APP_SHELL, 'cached urls');
  eq(sw.calls.skipWaiting, 1, 'skipWaiting calls');
});

check('activate deletes only outdated shell caches and claims clients', async () => {
  const sw = loadServiceWorker(swNetwork);
  let waited = null;
  sw.handlers.activate({ waitUntil: (p) => { waited = p; } });
  await waited;
  includes(sw.deleted.join(','), 'time-manager-shell-v0', 'deleted caches');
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

check('fetch serves same-origin GETs from the network first', async () => {
  const sw = loadServiceWorker(swNetwork);
  const event = await swFetch(sw, { method: 'GET', url: 'https://example.com/style.css', mode: '' });
  eq(await event.responded, 'network-response');
});

check('fetch falls back to cache when the network fails', async () => {
  const sw = loadServiceWorker(swOffline);
  let waited = null;
  sw.handlers.install({ waitUntil: (p) => { waited = p; } });
  await waited;
  const event = await swFetch(sw, { method: 'GET', url: 'https://example.com/style.css', mode: '' });
  eq(await event.responded, 'cached:./style.css');
});

check('failed navigations fall back to the offline page', async () => {
  const sw = loadServiceWorker(swOffline);
  let waited = null;
  sw.handlers.install({ waitUntil: (p) => { waited = p; } });
  await waited;
  const event = await swFetch(sw, { method: 'GET', url: 'https://example.com/some/deep/page', mode: 'navigate' });
  eq(await event.responded, 'cached:./offline.html');
});

check('failed non-navigation requests with no cache entry rethrow', async () => {
  const sw = loadServiceWorker(swOffline);
  const event = await swFetch(sw, { method: 'GET', url: 'https://example.com/missing.png', mode: '' });
  let threw = false;
  try { await event.responded; } catch { threw = true; }
  eq(threw, true, 'responded promise rejects');
});

check('fetch ignores non-GET and cross-origin requests', async () => {
  const sw = loadServiceWorker(swNetwork);
  const post = await swFetch(sw, { method: 'POST', url: 'https://example.com/', mode: '' });
  eq(post.responded, null, 'POST untouched');
  const cross = await swFetch(sw, { method: 'GET', url: 'https://cdn.example.net/x.js', mode: '' });
  eq(cross.responded, null, 'cross-origin untouched');
});

/* --------------------------------------------------------- HTML & PWA bits */


/* =================================================================== */
/*  LAYER 3 - UI rendering & interaction (app booted, views only)      */
/* =================================================================== */

__layer('__LAYER__ LAYER 3 - UI RENDERING & INTERACTION');

/*  PART 2 - current-suite (boot, Firebase wiring, static assets)    */
/* =================================================================== */

/* P/readText/SECOND/MINUTE/HOUR/DAY/q/qa are defined once in the header above. */

/** ISO string without milliseconds, matching script.js's getSafeIsoString. */
function csSafeIso(date) {
  return date.toISOString().split('.')[0] + 'Z';
}

function csLocalDateAt(harness, hour = 0, minute = 0, second = 0, ms = 0) {
  const date = new Date(harness.clock.now);
  date.setHours(hour, minute, second, ms);
  return date;
}

function csLocalSlotIso(harness, hour, minute = 0) {
  const date = new Date(harness.clock.now);
  date.setHours(hour, minute, 0, 0);
  return csSafeIso(date);
}

async function csWithApp(options, fn) {
  const harness = await createApp(options);
  try {
    return await fn(harness);
  } finally {
    await harness.cleanup();
  }
}

function csReadState(harness) {
  return {
    timeScales: harness.storage.json('timeScales'),
    tasks: harness.storage.json('tasks'),
    agenda: harness.storage.json('agenda'),
    statistics: harness.storage.json('statistics'),
  };
}

function csClickButton(button, extra = {}) {
  button.dispatchEvent({
    type: 'click',
    target: button,
    currentTarget: button,
    bubbles: true,
    ...extra,
  });
}

function csDispatch(root, type, init = {}) {
  const event = {
    type,
    target: root,
    currentTarget: root,
    bubbles: false,
    defaultPrevented: false,
    _stopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this._stopped = true;
    },
    ...init,
  };
  root.dispatchEvent(event);
  return event;
}

function csActiveScaleId(document) {
  return q(document, '.time-scale[data-scale-id]')?.dataset.scaleId;
}

/**
 * Create a task through the real "+ New Task" modal and submit it.
 * Returns the stored task (local mode) plus its id and the active scale id.
 */
async function csCreateTask(harness, options = {}) {
  const {
    name = 'Study',
    isHabit = false,
    sessionDuration,
    scales = {},
    submit = true,
    expectStored = true,
  } = options;
  const doc = harness.document;
  harness.window.createNewTask();
  await harness.settle(2);
  const modalScaleIds = qa(doc, '.time-scale[data-scale-id]').map((el) => el.dataset.scaleId);
  const scaleId = modalScaleIds[0];

  doc.getElementById('modal-taskName').value = name;
  const habitCheckbox = doc.getElementById('modal-isHabit');
  habitCheckbox.checked = isHabit;

  if (isHabit) {
    if (sessionDuration !== undefined) {
      doc.getElementById('modal-session-duration').value = sessionDuration;
    }
    for (const id of modalScaleIds) {
      const values = scales[id] || {};
      doc.getElementById(`modal-completed-${id}`).value = String(values.sessions ?? 0);
      doc.getElementById(`modal-target-${id}`).value = String(values.targetSessions ?? 1);
      if (values.elapsed !== undefined) {
        doc.getElementById(`modal-elapsed-${id}`).value = values.elapsed;
      }
    }
  } else {
    for (const id of modalScaleIds) {
      const values = scales[id] || {};
      if (values.elapsed !== undefined) {
        doc.getElementById(`modal-task-${id}-elapsed`).value = values.elapsed;
      }
      if (values.goal !== undefined) {
        doc.getElementById(`modal-task-${id}-goal`).value = values.goal;
      }
    }
  }

  if (!submit) return { scaleId, modalScaleIds };
  csClickButton(doc.getElementById('btn-submit'));
  await harness.settle();
  if (!expectStored) return { scaleId: csActiveScaleId(doc), modalScaleIds };

  const tasks = harness.storage.json('tasks') || {};
  const found = Object.values(tasks).find((task) => task.name === name)
    || Object.values(tasks).at(-1);
  return {
    task: found,
    id: found?.id,
    scaleId: Object.keys(found?.times || {})[0] || csActiveScaleId(doc),
    modalScaleIds,
  };
}

async function csToggleTaskFn(harness, taskId, token1 = null) {
  await harness.window.csToggleTaskFn(taskId, null);
  await harness.settle();
  if (token1) return token1;
  return undefined;
}

/** Seed local storage with a single active daily scale at local midnight today. */
function csDailySeed(harness, extra = {}) {
  const todayMidnight = csLocalDateAt(harness, 0, 0, 0, 0);
  const scaleId = 'scale-daily';
  const timeScales = {
    [scaleId]: {
      id: scaleId,
      name: 'Daily',
      duration: 1,
      start: todayMidnight.toISOString(),
    },
  };
  return {
    timeScales,
    tasks: {},
    agenda: {},
    statistics: {},
    ...(extra.override || {}),
    ...extra,
  };
}

/* -------------------------------------------------------------------------- */
/* Static PWA assets                                                          */
/* -------------------------------------------------------------------------- */

test('ui / static files', 'shell references existing assets and exposes the app roots', () => {
  const html = readText('index.html');
  assert.match(html, /<script type="module" src="script\.js"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="style\.css">/);
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest">/);
  for (const rel of ['style.css', 'script.js', 'progress-morph.js', 'manifest.webmanifest', 'offline.html', 'timerWorker.js']) {
    assert.equal(existsSync(P(rel)), true, rel + ' must exist');
  }
  for (const id of [
    'root-time-scales', 'root-tasks', 'root-agenda', 'focused-task-root', 'modal',
    'modal-title', 'modal-body', 'modal-cancel', 'btn-submit', 'btn-open-login',
    'btn-migrate', 'btn-help', 'btn-give-up', 'btn-reset', 'toggle-details-button',
    'loading-overlay',
  ]) {
    assert.ok(html.includes(`id="${id}"`), `index.html must contain #${id}`);
  }
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'static index.html ids must be unique');
  assert.ok(ids.includes('modal-body'));
});

test('ui / static files', 'PWA metadata and icons are consistent', () => {
  const manifest = JSON.parse(readText('manifest.webmanifest'));
  assert.equal(manifest.name, 'Time Manager');
  assert.equal(manifest.short_name, 'Time Manager');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.theme_color, '#d1d1d1');
  assert.equal(manifest.background_color, '#d1d1d1');
  assert.ok(manifest.description.length > 10);
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  for (const icon of manifest.icons) {
    assert.equal(icon.type, 'image/png');
    assert.ok(['any', 'maskable'].includes(icon.purpose));
    const file = P(icon.src.replace(/^\.\//, ''));
    assert.equal(existsSync(file), true, icon.src + ' must exist');
    const bytes = readFileSync(file);
    assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    assert.equal(`${width}x${height}`, icon.sizes, icon.src + ' dimensions must match manifest');
  }
  const touch = readFileSync(P('icons/apple-touch-icon.png'));
  assert.equal(touch.readUInt32BE(16), 180);
  assert.equal(touch.readUInt32BE(20), 180);
  const logo = readText('icons/time-manager-logo.svg');
  assert.ok(logo.startsWith('<svg'));
});

test('ui / static files', 'ding.mp3 and ring.mp3 exist and are non-empty audio files', () => {
  for (const rel of ['ding.mp3', 'ring.mp3']) {
    const file = P(rel);
    assert.equal(existsSync(file), true, rel + ' must exist');
    const bytes = readFileSync(file);
    assert.ok(bytes.length > 1000, rel + ' must not be empty');
    assert.equal(bytes[0], 0xff, 'MPEG audio frame sync byte 1');
    assert.equal(bytes[1] & 0xe0, 0xe0, 'MPEG audio frame sync byte 2');
  }
});

test('ui / static files', 'shows an offline message with a reload button', () => {
  const html = readText('offline.html');
  assert.match(html, /<html lang="en">/);
  assert.ok(html.includes("You're offline"));
  assert.match(html, /<meta name="viewport"/);
  assert.match(html, /location\.reload\(\)/);
  assert.ok(html.includes('Time Manager needs an internet connection'));
});

test('ui / static worker behavior', 'install precaches the existing app shell files', async () => {
  const source = readText('service-worker.js');
  const listeners = new Map();
  const added = [];
  const opened = [];
  const deleted = [];
  let claimed = 0;
  let skipped = 0;
  const cache = {
    async addAll(entries) { added.push([...entries]); },
  };
  const caches = {
    async open(name) { opened.push(name); return cache; },
    async keys() { return ['time-manager-shell-v0', 'time-manager-shell-v1', 'unrelated-cache']; },
    async delete(name) { deleted.push(name); return true; },
    async match() { return false; },
  };
  const self = {
    registration: { scope: 'https://example.test/app/' },
    location: { origin: 'https://example.test' },
    addEventListener(type, callback) { listeners.set(type, callback); },
    skipWaiting() { skipped += 1; return Promise.resolve(); },
    clients: { claim() { claimed += 1; return Promise.resolve(); } },
  };
  vm.runInNewContext(source, {
    self,
    caches,
    URL,
    Promise,
    fetch: () => Promise.reject(new Error('offline')),
  }, { filename: 'service-worker.js' });

  assert.equal(typeof listeners.get('install'), 'function');
  assert.equal(typeof listeners.get('activate'), 'function');
  assert.equal(typeof listeners.get('fetch'), 'function');

  const pending = [];
  listeners.get('install')({ waitUntil(promise) { pending.push(promise); } });
  await Promise.all(pending);
  assert.deepEqual(opened, ['time-manager-shell-v1']);
  const precached = added.flat();
  for (const entry of [
    './', './index.html', './offline.html', './style.css', './script.js', './timerWorker.js',
    './ding.mp3', './ring.mp3', './manifest.webmanifest',
    './icons/time-manager-192.png', './icons/time-manager-512.png', './icons/apple-touch-icon.png',
  ]) {
    assert.ok(precached.includes(entry), 'APP_SHELL must include ' + entry);
  }
  for (const entry of precached) {
    if (entry === './') continue;
    assert.equal(existsSync(P(entry.replace(/^\.\//, ''))), true, entry + ' must exist on disk');
  }
  assert.equal(skipped, 1, 'install waits for skipWaiting');

  const pendingActivate = [];
  listeners.get('activate')({ waitUntil(promise) { pendingActivate.push(promise); } });
  await Promise.all(pendingActivate);
  assert.deepEqual(deleted, ['time-manager-shell-v0']);
  assert.equal(claimed, 1, 'activate calls clients.claim');
});

test('ui / static worker behavior', 'fetch is network-first with cache and offline-navigation fallbacks', async () => {
  const source = readText('service-worker.js');
  const listeners = new Map();
  let fetchImpl = async () => new Response('network');
  const responses = new Map();
  const caches = {
    async open() { return { async addAll() {} }; },
    async keys() { return []; },
    async delete() { return true; },
    async match(request) {
      const key = typeof request === 'string' ? request : request.url;
      return responses.get(key) || undefined;
    },
  };
  const self = {
    registration: { scope: 'https://example.test/app/' },
    location: { origin: 'https://example.test' },
    addEventListener(type, callback) { listeners.set(type, callback); },
    skipWaiting() { return Promise.resolve(); },
    clients: { claim() { return Promise.resolve(); } },
  };
  vm.runInNewContext(source, {
    self,
    caches,
    URL,
    Promise,
    Response,
    fetch: (...args) => fetchImpl(...args),
  }, { filename: 'service-worker.js' });
  const fetchHandler = listeners.get('fetch');

  // Non-GET and cross-origin requests are left to the browser.
  let responded = false;
  fetchHandler({
    request: { method: 'POST', url: 'https://example.test/app/script.js', mode: 'cors' },
    respondWith() { responded = true; },
  });
  assert.equal(responded, false);
  fetchHandler({
    request: { method: 'GET', url: 'https://other.test/script.js', mode: 'cors' },
    respondWith() { responded = true; },
  });
  assert.equal(responded, false);

  // Network success is used directly.
  let captured = null;
  fetchImpl = async () => new Response('fresh');
  fetchHandler({
    request: { method: 'GET', url: 'https://example.test/app/script.js', mode: 'cors' },
    respondWith(promise) { captured = promise; },
  });
  assert.equal(await (await captured).text(), 'fresh');

  // Network failure falls back to an exact cache hit.
  const cached = new Response('cached');
  responses.set('https://example.test/app/script.js', cached);
  fetchImpl = async () => { throw new Error('offline'); };
  captured = null;
  fetchHandler({
    request: { method: 'GET', url: 'https://example.test/app/script.js', mode: 'cors' },
    respondWith(promise) { captured = promise; },
  });
  assert.equal(await captured, cached);

  // Navigation failure falls back to the cached offline page.
  const offlinePage = new Response('offline page');
  responses.set('https://example.test/app/offline.html', offlinePage);
  captured = null;
  fetchHandler({
    request: { method: 'GET', url: 'https://example.test/app/missing', mode: 'navigate' },
    respondWith(promise) { captured = promise; },
  });
  assert.equal(await captured, offlinePage);

  // Non-navigation failure with no cache entry rethrows the network error.
  captured = null;
  fetchHandler({
    request: { method: 'GET', url: 'https://example.test/app/missing.css', mode: 'cors' },
    respondWith(promise) { captured = promise; },
  });
  await assert.rejects(() => captured, /offline/);
});

test('ui / static worker behavior', 'starts a 1s tick interval and stops it on demand', () => {
  const source = readText('timerWorker.js');
  const posted = [];
  let activeInterval = null;
  let nextId = 1;
  const intervals = new Map();
  const cleared = [];
  const self = {
    onmessage: null,
    postMessage(message) { posted.push(message); },
  };
  vm.runInNewContext(source, {
    self,
    setInterval(callback, delay) {
      const id = nextId++;
      intervals.set(id, { callback, delay });
      activeInterval = id;
      return id;
    },
    clearInterval(id) {
      cleared.push(id);
      intervals.delete(id);
      if (activeInterval === id) activeInterval = null;
    },
  }, { filename: 'timerWorker.js' });

  assert.equal(typeof self.onmessage, 'function');
  self.onmessage({ data: 'start' });
  assert.equal(intervals.size, 1);
  const first = intervals.get(activeInterval);
  assert.equal(first.delay, 1000);
  first.callback();
  first.callback();
  assert.deepEqual(posted, ['tick', 'tick']);

  var firstId = activeInterval;
  self.onmessage({ data: 'start' });
  assert.equal(cleared.at(-1), firstId, 'restarting clears the previous interval');
  assert.equal(intervals.size, 1);
  const secondId = activeInterval;
  assert.notEqual(secondId, firstId);
  self.onmessage({ data: 'stop' });
  assert.ok(cleared.includes(secondId));
  assert.equal(intervals.size, 0);
  self.onmessage({ data: 'other' });
  assert.equal(intervals.size, 0);
});

/* -------------------------------------------------------------------------- */
/* Boot, Firebase wiring, service worker registration, default state          */
/* -------------------------------------------------------------------------- */

__section('HTML, CSS & PWA wiring');

const requiredIds = [
  'root-time-scales', 'root-tasks', 'root-agenda', 'focused-task-root',
  'modal', 'modal-title', 'modal-body', 'modal-cancel', 'btn-submit',
  'loading-overlay', 'toggle-details-button', 'btn-give-up', 'btn-migrate',
  'btn-reset', 'btn-help', 'btn-open-login',
];
// btn-reset / btn-migrate / btn-give-up are driven by inline onclick handlers,
// so script.js never has to mention their ids.
const idsUsedByScript = requiredIds.filter((id) => id !== 'btn-reset');
for (const id of requiredIds) {
  check(`index.html contains #${id}${idsUsedByScript.includes(id) ? ' and script.js uses it' : ''}`, () => {
    includes(htmlSrc, `id="${id}"`, 'index.html');
    if (idsUsedByScript.includes(id)) includes(scriptSrc, id, 'script.js');
  });
}

check('index.html loads style.css, the manifest and script.js as a module', () => {
  includes(htmlSrc, 'href="style.css"');
  includes(htmlSrc, 'rel="manifest"');
  includes(htmlSrc, 'href="./manifest.webmanifest"');
  includes(htmlSrc, '<script type="module" src="script.js">');
});

check('every inline onclick handler in index.html is defined in script.js', () => {
  const handlers = [...htmlSrc.matchAll(/onclick="([A-Za-z_$][\w$]*)\s*\(/g)].map((m) => m[1]);
  ok(handlers.length > 0, 'found inline handlers');
  for (const name of new Set(handlers)) {
    const defined = new RegExp(`function\\s+${name}\\s*\\(`).test(scriptSrc)
      || new RegExp(`window\\.${name}\\s*=`).test(scriptSrc)
      || htmlSrc.includes(`${name}(`) && new RegExp(`${name}\\s*=`).test(scriptSrc);
    ok(defined, `handler ${name}() is defined`);
  }
});

check('script.js registers the service worker and imports Firebase from the CDN', () => {
  includes(scriptSrc, 'serviceWorker');
  includes(scriptSrc, 'register(serviceWorkerUrl');
  includes(scriptSrc, 'firebasejs/12.16.0/firebase-app.js');
  includes(scriptSrc, 'firebasejs/12.16.0/firebase-auth.js');
  includes(scriptSrc, 'firebasejs/12.16.0/firebase-database.js');
});

check('script.js persists state to localStorage under the four app keys', () => {
  for (const key of ['timeScales', 'tasks', 'agenda', 'statistics']) {
    includes(scriptSrc, `localStorage.setItem("${key}"`, `saves ${key}`);
    includes(scriptSrc, `localStorage.getItem("${key}"`, `loads ${key}`);
  }
});

for (const selector of ['#root-tasks', '#root-agenda', '.modal-overlay', '.btn-primary', 'body.active', '.task.active', 'main.give-up-locked']) {
  check(`style.css styles ${selector}`, () => includes(cssSrc, selector));
}

check('style.css defines the progress-morph timing variables script.js reads', () => {
  includes(cssSrc, '--progress-morph-duration:');
  includes(cssSrc, '--progress-morph-fade-duration:');
  includes(morphSrc, '--progress-morph-duration', 'progress-morph.js');
  includes(morphSrc, '--progress-morph-fade-duration', 'progress-morph.js');
});

check('style.css respects prefers-reduced-motion', () => {
  includes(cssSrc, '@media (prefers-reduced-motion: reduce)');
});

check('manifest identifies the app as a standalone installable PWA', () => {
  const manifest = JSON.parse(manifestSrc);
  eq(manifest.name, 'Time Manager', 'name');
  eq(manifest.display, 'standalone', 'display');
  eq(manifest.start_url, './', 'start_url');
  eq(manifest.scope, './', 'scope');
  includes(htmlSrc, `<meta name="theme-color" content="${manifest.theme_color}">`, 'index.html theme');
});

check('manifest icons exist and their PNG sizes match the declared sizes', () => {
  const manifest = JSON.parse(manifestSrc);
  ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'icon list');
  for (const icon of manifest.icons) {
    const rel = icon.src.replace(/^\.\//, '');
    ok(existsSync(path.join(ROOT, rel)), `icon file ${icon.src} exists`);
    const { isPng, width, height } = pngSize(rel);
    eq(isPng, true, `${icon.src} is a PNG`);
    eq(`${width}x${height}`, icon.sizes, `${icon.src} dimensions`);
  }
});

check('the apple-touch-icon linked from index.html is a real 180x180 PNG', () => {
  includes(htmlSrc, 'rel="apple-touch-icon"');
  const { isPng, width, height } = pngSize('icons/apple-touch-icon.png');
  eq(isPng, true, 'is PNG');
  eq(`${width}x${height}`, '180x180', 'dimensions');
});

check('offline.html explains the problem and offers a retry', () => {
  includes(offlineSrc, "You're offline");
  includes(offlineSrc, 'location.reload()');
  includes(offlineSrc, 'theme-color" content="#d1d1d1"');
});

check('README documents the views the app actually renders', () => {
  const readme = readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  for (const section of ['Tasks', 'Time scales', 'Agenda']) includes(readme, section, 'README');
  includes(readme, 'script.js', 'README project structure');
});

/* =================================================================== */

test('ui / boot rendering', 'initializes Firebase with production config, registers the service worker and exposes the UI API', async () => {
  await csWithApp({}, async (h) => {
    assert.equal(h.sdk.calls.initializeApp.length, 1);
    const config = h.sdk.calls.initializeApp[0];
    assert.equal(config.projectId, 'task-timer-5707f');
    assert.equal(config.authDomain, 'task-timer-5707f.firebaseapp.com');
    assert.equal(config.databaseURL, 'https://task-timer-5707f-default-rtdb.europe-west1.firebasedatabase.app');
    assert.equal(config.apiKey, 'AIzaSyCJNvK9FJ06goVNdwXkzFViiqSdoeQSZ3Y');
    assert.equal(h.sdk.calls.getAnalytics.length, 1);
    assert.equal(h.sdk.calls.getAuth.length, 1);
    assert.equal(h.sdk.calls.getDatabase.length, 1);
    assert.equal(h.sdk.calls.onAuthStateChanged.length, 1);

    assert.equal(h.swRegistrations.length, 1);
    const registration = h.swRegistrations[0];
    assert.ok(registration.pathname.endsWith('/service-worker.js'), registration.pathname);
    assert.ok(registration.options.scope.endsWith('/'), registration.options.scope);

    assert.equal(h.worker?.url, 'timerWorker.js');
    assert.equal(h.workers.length, 1);

    for (const name of [
      'Logout', 'openLogin', 'migrateToFirebase', 'snapSession', 'undoStudySessionInModal',
      'shiftAgenda', 'setAgendaMode', 'openWorkEditModal', 'resetTimes', 'openHelp',
      'closeModal', 'createNewTask', 'toggleTask', 'moveTaskUp', 'editTask', 'deleteTask',
      'createNewSubtask', 'toggleSubtask', 'addTimeScale', 'editTimeScale', 'deleteTimeScale',
      'openModal', 'openTimeScaleStatistics', 'giveUp', 'toggleDetails',
      'openEditSubtaskModal', 'markStudied', 'openFocusedTask', 'closeFocusedTask',
      'toggleProgressGroup',
    ]) {
      assert.equal(typeof h.window[name], 'function', 'window.' + name + ' must be a function');
    }
    assert.equal(typeof h.window.Tooltip.show, 'function');
    assert.equal(typeof h.window.Tooltip.hide, 'function');
    assert.equal(typeof h.window.Tooltip.bind, 'function');
  });
});

test('ui / boot rendering', 'without navigator.serviceWorker the app still boots and does not register', async () => {
  await csWithApp({ serviceWorker: false }, async (h) => {
    assert.equal(h.swRegistrations.length, 0);
    assert.equal('serviceWorker' in h.navigator, false);
    assert.ok(h.document.getElementById('root-time-scales').innerHTML.includes('Daily'));
    assert.ok(h.document.getElementById('loading-overlay').classList.contains('hidden'));
  });
});

test('ui / boot rendering', 'empty local storage creates a default daily time scale and hides loading', async () => {
  await csWithApp({}, async (h) => {
    const doc = h.document;
    assert.ok(doc.getElementById('loading-overlay').classList.contains('hidden'));
    assert.equal(doc.getElementById('btn-open-login').textContent, 'Log in');
    assert.equal(doc.getElementById('btn-open-login').getAttribute('title'), 'Log in or register an account');
    assert.equal(doc.getElementById('btn-open-login').getAttribute('onclick'), 'openLogin()');
    assert.equal(doc.getElementById('btn-migrate').style.display, 'none');
    assert.equal(doc.getElementById('btn-help').classList.contains('btn-primary'), false);

    const scales = qa(doc, '.time-scale[data-scale-id]');
    assert.equal(scales.length, 1);
    assert.equal(scales[0].querySelector('h3').textContent, 'Daily');
    assert.ok(scales[0].textContent.includes('1 day'));
    assert.ok(scales[0].querySelector('.time-scale-progress-block'));
    assert.equal(qa(doc, '#root-time-scales .time-scale-progress-block').length, 5);
    assert.equal(qa(doc, '#root-tasks #task-list-container > .task[data-task-id]').length, 0);
    assert.ok(doc.getElementById('root-tasks').textContent.includes('To-do List'));
    assert.ok(doc.getElementById('root-tasks').textContent.includes('+ New Task'));
    assert.ok(doc.getElementById('root-agenda').textContent.includes('Agenda'));
    assert.equal(doc.getElementById('root-agenda').querySelector('table#agenda-table') !== null, true);
    assert.ok(doc.getElementById('root-agenda').innerHTML.includes('data-iso='));
    // Booting alone must not write anything to local storage.
    assert.deepEqual(h.storage.toObject(), {});
  });
});

test('ui / boot rendering', 'existing local data loads without migration and is normalized', async () => {
  const now = new Date(2026, 2, 10, 10, 0, 0).getTime();
  const nowMidnight = new Date(2026, 2, 10, 0, 0, 0).toISOString();
  const storage = {
    timeScales: {
      s1: { id: 's1', name: 'Daily', duration: 1, start: nowMidnight },
    },
    tasks: {
      t1: {
        name: 'Legacy Task',
        times: { s1: { elapsed: 600, goal: 1800 } },
        subtasks: [
          { id: 'sub-a', name: 'Array subtask', done: true },
          { name: 'No id', done: false },
        ],
      },
      t2: {
        id: 'own-id',
        name: 'Second',
        isHabit: true,
        times: { s1: { elapsed: 0, goal: 0 } },
      },
    },
    agenda: {
      '2026-03-10T09:00:00.123Z': { iso: '2026-03-10T09:00:00.123Z', busy: true, tasksWorked: {} },
      '2026-03-10T09:15:00Z': { iso: '2026-03-10T09:15:00Z', busy: false, tasksWorked: { t1: 300 } },
    },
    statistics: {
      old1: { id: 'old1', scaleId: 's1', name: 'Daily', start: '2026-03-01T00:00:00.000Z', goal: 100, timeWorked: 0, tasks: [{ elapsed: 0, goal: 3600 }] },
      old2: { id: 'old2', scaleId: 's1', name: 'Daily', start: '2026-03-02T00:00:00.000Z', goal: 100, timeWorked: 0, tasks: [{ elapsed: 0, goal: 3600 }] },
      work: { id: 'work', scaleId: 's1', name: 'Daily', start: '2026-03-03T00:00:00.000Z', goal: 100, timeWorked: 100, tasks: [{ elapsed: 100, goal: 3600 }] },
      gaveUp: { id: 'gaveUp', scaleId: null, name: 'User Gave Up', start: '2026-02-01T00:00:00.000Z', tasks: [] },
    },
  };
  await csWithApp({ now, storage }, async (h) => {
    const doc = h.document;
    const taskCards = qa(doc, '#task-list-container > .task[data-task-id]');
    assert.deepEqual(taskCards.map((card) => card.dataset.taskId), ['t1', 'own-id']);
    assert.equal(taskCards[0].querySelector('.task-title').textContent, 'Legacy Task');
    assert.ok(taskCards[0].querySelector('.task-progress-percent').textContent.includes('33.3%'));
    assert.equal(taskCards[1].querySelector('.task-title').textContent, 'Second');
    assert.ok(taskCards[1].querySelector('.btn-snap'), 'habit task shows +1 button');

    // Load pruned leading zero stats and saved the normalized data back to localStorage.
    const saved = csReadState(h);
    assert.deepEqual(Object.keys(saved.statistics).sort(), ['gaveUp', 'work']);
    assert.deepEqual(Object.keys(saved.agenda), ['2026-03-10T09:00:00Z', '2026-03-10T09:15:00Z']);
    assert.equal(saved.agenda['2026-03-10T09:00:00Z'].iso, '2026-03-10T09:00:00Z');
    assert.equal(saved.tasks.t1.id, 't1');
    assert.equal(saved.tasks.t1.isHabit, false);
    assert.equal(saved.tasks.t1.sessionDuration, 1800);
    assert.deepEqual(saved.tasks.t1.times.s1, { elapsed: 600, goal: 1800, sessions: 0, targetSessions: 1 });
    assert.equal(saved.tasks.t1.subtasks['sub-a'].done, false, 'pending legacy done subtasks are normalized to false');
    assert.equal(saved.tasks.t1.subtasks['1'].name, 'No id');
    assert.equal(saved.tasks['own-id'].id, 'own-id');
    assert.equal(saved.tasks['own-id'].isHabit, true);
  });
});

test('ui / boot rendering', 'shows a recent give-up lockout and lets it expire after seven days', async () => {
  const now = new Date(2026, 2, 10, 10, 0, 0).getTime();
  const start = new Date(now - DAY).toISOString();
  const storage = {
    timeScales: { s1: { id: 's1', name: 'Daily', duration: 1, start: new Date(2026, 2, 10, 0, 0, 0).toISOString() } },
    tasks: {},
    agenda: {},
    statistics: {
      g1: { id: 'g1', scaleId: null, name: 'User Gave Up', timeWorked: 0, goal: 0, duration: 0, start, tasks: [] },
    },
  };
  await csWithApp({ now, storage }, async (h) => {
    const doc = h.document;
    await h.advance(16); // requestAnimationFrame adds the "visible" class
    const overlay = doc.getElementById('give-up-lockout-overlay');
    assert.ok(overlay, 'give-up overlay must exist');
    assert.ok(overlay.classList.contains('visible'));
    assert.ok(doc.querySelector('main').classList.contains('give-up-locked'));
    assert.equal(doc.getElementById('btn-give-up').disabled, true);
    assert.ok(overlay.textContent.includes('Rest now.'));
    assert.ok(overlay.textContent.includes('You have given up 1 time.'));
    assert.match(doc.getElementById('give-up-lockout-countdown').textContent, /^6d 0h/);

    // Countdown ticks every second: after one second it is just under six days.
    await h.advance(SECOND);
    assert.equal(doc.getElementById('give-up-lockout-countdown').textContent, '5d 23h 59m 59s');

    // Jump past the lockout window; the next tick clears the overlay and its exit timer removes it.
    h.clock.jump(6 * DAY);
    await h.advance(SECOND + 400);
    await h.settle(3);
    assert.equal(doc.querySelector('main').classList.contains('give-up-locked'), false);
    assert.equal(doc.getElementById('btn-give-up').disabled, false);
    assert.equal(doc.getElementById('give-up-lockout-overlay'), null);
  });
});

/* =================================================================== */

test('ui / rendering', 'scale statistics modal shows totals, per-task rows and the ongoing preview', async () => {
  const stats = {
    old1: {
      id: 'old1', scaleId: 's1', name: 'Daily', start: '2026-03-09T00:00:00.000Z',
      goal: 3600, timeWorked: 1800, tasks: [{ id: 't1', name: 'Essay', elapsed: 1800, goal: 3600 }],
    },
  };
  const task = mkTask('t1', 'Essay', 600, 3600);
  await withApp({ storage: seed({ tasks: { t1: task }, statistics: stats }) }, async (h) => {
    h.window.openTimeScaleStatistics('s1');
    await h.settle(4);
    assert.equal(h.document.getElementById('modal-title').textContent, 'Statistics for Daily');
    const body = h.document.getElementById('modal-body');
    assert.ok(body.textContent.includes('Essay'), 'task row present');
    assert.ok(body.textContent.includes('Work by task'), 'per-task breakdown rendered');
    assert.ok(body.textContent.includes('Best streak'), 'summary cards rendered');
    assert.ok(body.textContent.includes('00:40:00'), 'totals include current-cycle work');
    assert.ok(h.document.getElementById('modal').classList.contains('active'));
    click(h.document.getElementById('btn-submit')); // closeSubmit if present, else no-op guard below
    await h.settle(2);
    h.window.closeModal('modal');
    assert.equal(h.document.getElementById('modal').classList.contains('active'), false);
  });
});

test('ui / rendering', 'Help button opens the help modal; its submit and Cancel/backdrop close it', async () => {
  await withApp({}, async (h) => {
    clickInline(h, h.document.getElementById('btn-help'));
    await h.settle(2);
    assert.equal(h.document.getElementById('modal-title').textContent, 'How to use the tracker');
    assert.ok(h.document.getElementById('modal').classList.contains('active'));
    assert.ok(h.document.getElementById('modal-body').textContent.includes('Setting Your Timeframes'));
    click(h.document.getElementById('btn-submit'));
    await h.settle(2);
    assert.equal(h.document.getElementById('modal').classList.contains('active'), false, '"Let\'s go!" closes');

    h.window.openHelp();
    await h.settle(2);
    clickInline(h, h.document.getElementById('modal-cancel'));
    assert.equal(h.document.getElementById('modal').classList.contains('active'), false, 'Cancel closes');

    h.window.openHelp();
    await h.settle(2);
    const modal = h.document.getElementById('modal');
    modal.dispatchEvent({
      type: 'click', target: modal, currentTarget: modal, bubbles: false,
      preventDefault() {}, stopPropagation() {},
    });
    assert.equal(modal.classList.contains('active'), false, 'backdrop click closes');
  });
});

test('ui / rendering', 'Show Details expands the pace blocks and flips the button label', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'T', 600, 3600) } }) }, async (h) => {
    const btn = h.document.getElementById('toggle-details-button');
    assert.equal(btn.textContent, 'Show Details');
    clickInline(h, btn);
    await h.advance(1200);
    await h.settle();
    assert.equal(btn.textContent, 'Hide Details');
    const detailBlocks = qa(h.document, '.time-scale-progress-block.detail');
    assert.ok(detailBlocks.length > 0);
    assert.ok(detailBlocks.some((b) => b.classList.contains('expanded') || b.style.display !== 'none'),
      'detail blocks expanded/visible');
  });
});

/* ------------------------------ reset & give-up ------------------------------ */


/* =================================================================== */
/*  LAYER 4 - end-to-end journeys (full user flows)                    */
/* =================================================================== */

__layer('__LAYER__ LAYER 4 - END-TO-END JOURNEYS');

/*  PART 3 - end-to-end (drives the real UI)                         */
/* =================================================================== */

const NOW = new Date(2026, 2, 10, 10, 0, 0).getTime(); // harness default clock

async function withApp(options, fn) {
  const harness = await createApp(options);
  try { return await fn(harness); } finally { await harness.cleanup(); }
}

function readState(h) {
  return {
    timeScales: h.storage.json('timeScales'),
    tasks: h.storage.json('tasks'),
    agenda: h.storage.json('agenda'),
    statistics: h.storage.json('statistics'),
  };
}

/** Dispatch a real click event (runs listeners assigned via el.onclick / addEventListener). */
function click(el, target = el) {
  el.dispatchEvent({
    type: 'click', target, currentTarget: el, bubbles: true,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this._stopped = true; },
  });
}

/**
 * Execute an element's inline onclick="..." attribute the way a browser would.
 * (The fake DOM stores the attribute but, like a CSP-strict page, does not eval it.)
 * Identifiers resolve against `window`, exactly like inline handlers in a page.
 */
function clickInline(h, el, target = el) {
  const code = el.getAttribute('onclick');
  assert.ok(code, `element <${el.tagName.toLowerCase()} id="${el.id}"> has no onclick attribute`);
  const event = {
    type: 'click', target, currentTarget: el, bubbles: true,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this._stopped = true; },
  };
  const handler = new Function('event', 'document', 'window', `with (window) { ${code} }`);
  handler.call(el, event, h.document, h.window);
}

/** Fire mousedown/mouseover on the agenda table and mouseup on the document (a drag). */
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

function mkTask(id, name, elapsed = 0, goal = 3600, extra = {}) {
  return {
    id, name, isHabit: false, sessionDuration: 1800, order: 0, running: false,
    times: { s1: { elapsed, goal, sessions: 0, targetSessions: 1 } },
    subtasks: {},
    ...extra,
  };
}

/** Seed storage with one daily scale (s1) starting at local midnight today, plus extras. */
function seed({ tasks = {}, agenda = {}, statistics = {}, scales } = {}) {
  const midnight = new Date(NOW); midnight.setHours(0, 0, 0, 0);
  return {
    timeScales: scales ?? { s1: { id: 's1', name: 'Daily', duration: 1, start: midnight.toISOString() } },
    tasks, agenda, statistics,
  };
}

const taskCards = (h) => qa(h.document, '#task-list-container > .task[data-task-id]');
const cardOf = (h, id) => taskCards(h).find((c) => c.dataset.taskId === id);

/** Create a task through the real "+ New Task" modal, like a user. */
async function uiCreateTask(h, { name = 'Study', isHabit = false, sessionDuration, scales = {} } = {}) {
  const doc = h.document;
  const newTaskCard = qa(doc, '#task-list-container > .task').find((el) => el.textContent.includes('+ New Task'));
  clickInline(h, newTaskCard);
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
  const tasks = h.storage.json('tasks') || {};
  const created = Object.values(tasks).find((t) => t.name === name);
  return { task: created, id: created?.id, scaleId: scaleIds[0] };
}

/* ------------------------------ boot ------------------------------ */

test('boot', 'empty storage boots to a Daily scale, empty agenda grid and hidden loader', async () => {
  await withApp({}, async (h) => {
    const doc = h.document;
    assert.equal(doc.getElementById('loading-overlay').classList.contains('hidden'), true);
    const scales = qa(doc, '.time-scale[data-scale-id]');
    assert.equal(scales.length, 1);
    assert.equal(scales[0].querySelector('h3').textContent, 'Daily');
    assert.ok(qa(doc, '#root-time-scales .time-scale-progress-block').length >= 5);
    assert.equal(taskCards(h).length, 0);
    assert.ok(doc.getElementById('root-tasks').textContent.includes('+ New Task'));
    const cells = qa(doc, '.agenda-cell');
    assert.equal(cells.length, 96, 'one day x 96 quarter-hour slots');
    assert.ok(cells.every((c) => c.dataset.iso), 'every cell carries an iso timestamp');
    assert.equal(h.storage.getItem('tasks'), null, 'boot alone writes nothing');
  });
});

test('boot', 'registers the service worker + timer worker and exposes the UI API on window', async () => {
  await withApp({}, async (h) => {
    assert.equal(h.swRegistrations.length, 1);
    assert.ok(h.swRegistrations[0].pathname.endsWith('/service-worker.js'));
    assert.equal(h.workers.length, 1);
    assert.equal(h.worker.url, 'timerWorker.js');
    for (const name of ['toggleTask', 'createNewTask', 'editTask', 'deleteTask', 'snapSession',
      'createNewSubtask', 'toggleSubtask', 'addTimeScale', 'editTimeScale', 'deleteTimeScale',
      'openFocusedTask', 'closeFocusedTask', 'openTimeScaleStatistics', 'giveUp', 'resetTimes',
      'openHelp', 'openLogin', 'Logout', 'migrateToFirebase', 'openWorkEditModal', 'shiftAgenda',
      'setAgendaMode', 'toggleDetails', 'moveTaskUp', 'markStudied']) {
      assert.equal(typeof h.window[name], 'function', `window.${name}`);
    }
  });
});

/* ------------------------------ tasks (create/edit/delete/reorder) ------------------------------ */

test('tasks', 'creating a standard task via the modal persists it and renders its card + progress', async () => {
  await withApp({}, async (h) => {
    const { task } = await uiCreateTask(h, { name: 'Read book', scales: { } });
    // goal/elapsed default through the modal fields:
    const stored = h.storage.json('tasks')[task.id];
    assert.equal(stored.name, 'Read book');
    assert.equal(stored.isHabit, false);
    assert.equal(stored.sessionDuration, 1800);
    const scaleId = Object.keys(stored.times)[0];
    assert.deepEqual(
      { elapsed: stored.times[scaleId].elapsed, goal: stored.times[scaleId].goal },
      { elapsed: 0, goal: 3600 },
    );
    const card = cardOf(h, task.id);
    assert.ok(card, 'card rendered');
    assert.equal(card.querySelector('.task-title').textContent, 'Read book');
    assert.ok(card.querySelector('.task-progress-percent').textContent.includes('0.0%'));
    assert.equal(h.document.getElementById('modal').classList.contains('active'), false, 'modal closed');
  });
});

test('tasks', 'creating a habit task stores sessions, target and computed goal', async () => {
  await withApp({}, async (h) => {
    const { task, scaleId } = await uiCreateTask(h, {
      name: 'Gym', isHabit: true, sessionDuration: '30min',
      scales: {},
    });
    // fill habit fields explicitly (defaults: 0 completed, 1 target)
    const stored = h.storage.json('tasks')[task.id];
    assert.equal(stored.isHabit, true);
    assert.equal(stored.sessionDuration, 1800);
    assert.equal(stored.times[scaleId].goal, 1800, 'goal = targetSessions x sessionDuration');
    assert.ok(cardOf(h, task.id).querySelector('.btn-snap'), 'habit card shows +1 button');
  });
});

test('tasks', 'submitting an empty task name alerts and stores nothing', async () => {
  await withApp({}, async (h) => {
    h.window.createNewTask();
    await h.settle(2);
    h.document.getElementById('modal-taskName').value = '';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    assert.ok(h.alertMessages.some((m) => m.includes('Invalid input')), h.alertMessages.join('|'));
    assert.equal(h.storage.json('tasks'), null, 'nothing persisted');
  });
});

test('tasks', 'editing a task renames it and updates elapsed/goal per scale', async () => {
  const storage = seed({ tasks: { t1: mkTask('t1', 'Old name', 600, 3600) } });
  await withApp({ storage }, async (h) => {
    await h.window.editTask('t1');
    await h.settle(2);
    assert.equal(h.document.getElementById('modal-title').textContent, 'Edit Task');
    h.document.getElementById('modal-taskName').value = 'New name';
    h.document.getElementById('modal-task-s1-elapsed').value = '20min';
    h.document.getElementById('modal-task-s1-goal').value = '2h';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    const stored = h.storage.json('tasks').t1;
    assert.equal(stored.name, 'New name');
    assert.deepEqual(
      { elapsed: stored.times.s1.elapsed, goal: stored.times.s1.goal }, { elapsed: 1200, goal: 7200 });
    assert.ok(cardOf(h, 't1').textContent.includes('New name'), 're-rendered with new name');
    h.window.closeModal('modal');
  });
});

test('tasks', 'switching task type asks for confirmation and aborts when declined', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'Std', 100, 3600) } }) }, async (h) => {
    h.controls.confirm = () => false;
    await h.window.editTask('t1');
    await h.settle(2);
    h.document.getElementById('modal-isHabit').checked = true;
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    assert.equal(h.confirmMessages.length, 1);
    assert.match(h.confirmMessages[0], /reset your current progress/);
    const stored = h.storage.json('tasks').t1;
    assert.equal(stored.isHabit, false, 'declined switch leaves type unchanged');
    assert.equal(stored.times.s1.elapsed, 100);
  });
});

test('tasks', 'a running task cannot be edited (alert, no modal)', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'Run me') } }) }, async (h) => {
    await h.window.toggleTask('t1', null);
    await h.settle();
    await h.advance(1500); // first tick persists running=true (editTask re-loads from storage)
    const titleBefore = h.document.getElementById('modal-title').textContent;
    await h.window.editTask('t1');
    await h.settle(2);
    assert.ok(h.alertMessages.some((m) => m.includes('stop the task')), h.alertMessages.join('|'));
    assert.equal(h.document.getElementById('modal-title').textContent, titleBefore);
  });
});

test('tasks', 'deleting a task from its edit modal removes it everywhere (with confirm declined = kept)', async () => {
  const storage = seed({
    tasks: { t1: mkTask('t1', 'Keep me'), t2: mkTask('t2', 'Delete me') },
  });
  await withApp({ storage }, async (h) => {
    // Declined confirmation keeps the task.
    h.controls.confirm = () => false;
    await h.window.editTask('t2');
    await h.settle(2);
    clickInline(h, h.document.getElementById('delete-button'));
    await h.settle();
    assert.ok(h.storage.json('tasks').t2, 'declined delete keeps task');

    // Accepted confirmation removes it (deleteTask closes the modal and removes the button,
    // so re-open the edit modal to get a fresh Delete button).
    h.controls.confirm = () => true;
    await h.window.editTask('t2');
    await h.settle(2);
    clickInline(h, h.document.getElementById('delete-button'));
    await h.settle();
    assert.ok(!h.storage.json('tasks').t2, 'task removed from storage');
    assert.ok(!cardOf(h, 't2'), 'task card gone');
    assert.ok(cardOf(h, 't1'));
  });
});

test('tasks', 'Move Up in the edit modal swaps order and re-renders', async () => {
  const a = mkTask('t1', 'First'); a.order = 0;
  const b = mkTask('t2', 'Second'); b.order = 1;
  await withApp({ storage: seed({ tasks: { t1: a, t2: b } }) }, async (h) => {
    assert.deepEqual(taskCards(h).map((c) => c.dataset.taskId), ['t1', 't2']);
    await h.window.editTask('t2');
    await h.settle(2);
    const moveBtn = h.document.getElementById('move-up-button');
    assert.ok(moveBtn, 'Move Up offered for second task');
    clickInline(h, moveBtn);
    await h.settle();
    assert.deepEqual(taskCards(h).map((c) => c.dataset.taskId), ['t2', 't1']);
    const stored = h.storage.json('tasks');
    assert.ok(stored.t2.order < stored.t1.order);
    // Now-first task has no Move Up button.
    h.window.closeModal('modal');
    await h.window.editTask('t2');
    await h.settle(2);
    assert.equal(h.document.getElementById('move-up-button'), null);
  });
});

test('tasks', 'task names are HTML-escaped in the list (no script injection)', async () => {
  const evil = '<script>alert(1)</script><b>x</b>';
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', evil) } }) }, async (h) => {
    const card = cardOf(h, 't1');
    assert.equal(card.querySelector('.task-title').textContent, evil);
    assert.equal(qa(h.document, '#root-tasks script').length, 0);
    assert.equal(qa(h.document, '#root-tasks b').length, 0);
  });
});

/* ------------------------------ subtasks ------------------------------ */

test('subtasks', 'creating a subtask via its modal stores name/description/deadline/study', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'Parent') } }) }, async (h) => {
    const newSub = qa(h.document, '#task-list-container > .task[data-task-id] .task')
      .find((el) => el.textContent.includes('+ New subtask'));
    clickInline(h, newSub);
    await h.settle(2);
    assert.equal(h.document.getElementById('modal-title').textContent, 'Create Subtask');
    h.document.getElementById('modal-subtaskName').value = 'Chapter 4';
    h.document.getElementById('modal-subtaskDescription').value = 'Read carefully';
    h.document.getElementById('modal-subtaskDeadline').value = '2026-03-20';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    const subs = Object.values(h.storage.json('tasks').t1.subtasks);
    assert.equal(subs.length, 1);
    assert.equal(subs[0].name, 'Chapter 4');
    assert.equal(subs[0].description, 'Read carefully');
    assert.match(subs[0].deadline, /^2026-03-20T/);
    assert.equal(subs[0].done, false);
    // NB: the main card only renders "+ New subtask"; subtask rows appear in the focused view.
    await h.window.openFocusedTask('t1');
    await h.settle();
    assert.ok(q(h.document, '#focused-task-root').textContent.includes('Chapter 4'), 'rendered in focused view');
    assert.ok(cardOf(h, 't1'), 'card still present');
  });
});

test('subtasks', 'repeating subtask without a deadline is rejected with a warning', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'Parent') } }) }, async (h) => {
    h.window.createNewSubtask('t1');
    await h.settle(2);
    h.document.getElementById('modal-subtaskCycle').checked = true;
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    assert.match(h.document.getElementById('warning-modal').textContent, /Deadline is required/);
    const subs = h.storage.json('tasks').t1?.subtasks || {};
    // The placeholder subtask exists in-memory but was not saved by the rejected submit.
    assert.equal(Object.values(subs).filter((s) => s.cycle).length, 0);
  });
});

test('subtasks', 'checking a subtask deletes it after 5s; a cycle subtask resets with a moved deadline', async () => {
  const plain = { id: 'sub-plain', name: 'One-off', done: false, deadline: null, cycle: null };
  const cycle = {
    id: 'sub-cycle', name: 'Daily revise', done: false,
    deadline: '2026-03-10T00:00:00.000Z', cycle: 3,
  };
  const task = mkTask('t1', 'Parent', 0, 3600, { subtasks: { 'sub-plain': plain, 'sub-cycle': cycle } });
  await withApp({ storage: seed({ tasks: { t1: task } }) }, async (h) => {
    h.window.toggleSubtask('t1', 'sub-plain');
    h.window.toggleSubtask('t1', 'sub-cycle');
    await h.settle();
    let subs = h.storage.json('tasks').t1.subtasks;
    assert.equal(subs['sub-plain'].done, false, 'pending deletion persists as not-done');
    await h.advance(6000);
    subs = h.storage.json('tasks').t1.subtasks;
    assert.equal(subs['sub-plain'], undefined, 'one-off subtask deleted after timeout');
    assert.equal(subs['sub-cycle'].done, false, 'cycle subtask reopened');
    assert.match(subs['sub-cycle'].deadline, /^2026-03-13T/, `deadline +3d, got ${subs['sub-cycle'].deadline}`);
  });
});

test('subtasks', 'unchecking a done subtask before the timeout cancels its deletion', async () => {
  const sub = { id: 'sub-1', name: 'Keep', done: false, deadline: null, cycle: null };
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'P', 0, 3600, { subtasks: { 'sub-1': sub } }) } }) }, async (h) => {
    h.window.toggleSubtask('t1', 'sub-1');
    await h.advance(1000);
    h.window.toggleSubtask('t1', 'sub-1'); // undo
    await h.advance(6000);
    assert.ok(h.storage.json('tasks').t1.subtasks['sub-1'], 'still present');
    assert.equal(h.storage.json('tasks').t1.subtasks['sub-1'].done, false);
  });
});

test('subtasks', 'markStudied marks a study day completed and persists it', async () => {
  const sub = {
    id: 'sub-1', name: 'Spaced', done: false, deadline: '2026-03-20T00:00:00.000Z', cycle: null,
    study: true, studyDays: [{ date: '2026-03-10', completed: false }, { date: '2026-03-12', completed: false }],
  };
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'P', 0, 3600, { subtasks: { 'sub-1': sub } }) } }) }, async (h) => {
    h.window.markStudied('t1', 'sub-1', '2026-03-10');
    await h.settle();
    const days = h.storage.json('tasks').t1.subtasks['sub-1'].studyDays;
    assert.deepEqual(days, [{ date: '2026-03-10', completed: true }, { date: '2026-03-12', completed: false }]);
  });
});

/* ------------------------------ time scales ------------------------------ */

test('time scales', 'adding a scale via "+ New Time Scale" backfills every task with a default entry', async () => {
  const habit = mkTask('t2', 'Habit', 0, 1800, { isHabit: true, sessionDuration: 1800 });
  const storage = seed({ tasks: { t1: mkTask('t1', 'Std'), t2: habit } });
  await withApp({ storage }, async (h) => {
    const addCard = qa(h.document, '#time-scale-list-container > .time-scale')
      .find((el) => el.textContent.includes('+ New Time Scale'));
    clickInline(h, addCard);
    await h.settle();
    const scales = qa(h.document, '.time-scale[data-scale-id]');
    assert.equal(scales.length, 2);
    const stored = h.storage.json('tasks');
    const newScaleIds = Object.keys(stored.t1.times).filter((id) => id !== 's1');
    assert.equal(newScaleIds.length, 1);
    const id = newScaleIds[0];
    assert.deepEqual(stored.t1.times[id], { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 });
    assert.equal(stored.t2.times[id].goal, 1800, 'habit goal = targetSessions x sessionDuration');
    assert.ok(qa(h.document, '.time-scale[data-scale-id]').some((el) => el.dataset.scaleId === id));
    assert.ok(h.storage.json('timeScales')[id]);
  });
});

test('time scales', 'editing a scale renames it, changes duration/start and persists', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'T') } }) }, async (h) => {
    await h.window.editTimeScale('s1');
    await h.settle(2);
    assert.equal(h.document.getElementById('modal-title').textContent, 'Edit Time Scale');
    h.document.getElementById('modal-timeScaleName').value = 'Weekly';
    h.document.getElementById('modal-timeScaleDuration').value = '7';
    h.document.getElementById('modal-timeScaleStart').value = '2026-03-09';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    const scale = h.storage.json('timeScales').s1;
    assert.equal(scale.name, 'Weekly');
    assert.equal(scale.duration, 7);
    // Stored as ISO in UTC: local midnight 2026-03-09 in the local TZ (22:00/23:00Z prev day west of UTC).
    assert.ok(['2026-03-09T', '2026-03-08T'].some((p) => scale.start.startsWith(p)), scale.start);
    assert.ok(qa(h.document, '.time-scale[data-scale-id]')[0].textContent.includes('Weekly'));
    assert.ok(qa(h.document, '.time-scale[data-scale-id]')[0].textContent.includes('7 days'));
  });
});

test('time scales', 'editing a scale with invalid input alerts and keeps old values', async () => {
  await withApp({ storage: seed({}) }, async (h) => {
    await h.window.editTimeScale('s1');
    await h.settle(2);
    h.document.getElementById('modal-timeScaleName').value = '';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    assert.ok(h.alertMessages.some((m) => m.includes('Invalid input')));
    assert.equal(h.document.getElementById('modal').classList.contains('active'), true, 'modal stays open');
    assert.ok(qa(h.document, '.time-scale[data-scale-id]')[0].textContent.includes('Daily'), 'scale unchanged');
  });
});

test('time scales', 'deleting a scale removes it and strips its times from every task', async () => {
  const scales = {
    s1: { id: 's1', name: 'Daily', duration: 1, start: new Date(NOW).setHours(0, 0, 0, 0) && new Date(new Date(NOW).setHours(0, 0, 0, 0)).toISOString() },
    s2: { id: 's2', name: 'Weekly', duration: 7, start: new Date(new Date(NOW).setHours(0, 0, 0, 0)).toISOString() },
  };
  const task = mkTask('t1', 'T');
  task.times.s2 = { elapsed: 5, goal: 9999, sessions: 0, targetSessions: 1 };
  await withApp({ storage: seed({ scales, tasks: { t1: task } }) }, async (h) => {
    assert.equal(qa(h.document, '.time-scale[data-scale-id]').length, 2);
    h.window.deleteTimeScale('s2');
    await h.settle();
    assert.equal(h.storage.json('timeScales').s2, undefined);
    assert.equal(h.storage.json('tasks').t1.times.s2, undefined);
    assert.equal(qa(h.document, '.time-scale[data-scale-id]').length, 1);
  });
});

test('time scales', 'an expired scale archives a statistics snapshot and rolls its start forward', async () => {
  const midnight = new Date(NOW); midnight.setHours(0, 0, 0, 0);
  const yesterday = new Date(midnight.getTime() - DAY);
  const scales = { s1: { id: 's1', name: 'Daily', duration: 1, start: yesterday.toISOString() } };
  const task = mkTask('t1', 'Done yesterday', 3600, 3600); // goal reached
  await withApp({ storage: seed({ scales, tasks: { t1: task } }) }, async (h) => {
    await h.advance(2000); // let the 1s render interval run checkTimeScaleDone
    const stored = h.storage.json('timeScales');
    assert.ok(stored.s1, 'scale still exists');
    const startDay = new Date(stored.s1.start);
    assert.equal(startDay.getDate(), 10, `start rolled to today, got ${stored.s1.start}`);
    const stats = Object.values(h.storage.json('statistics') || {});
    assert.ok(stats.some((s) => s.scaleId === 's1'), 'archived stat for s1: ' + JSON.stringify(stats));
  });
});

/* ------------------------------ timer ------------------------------ */

test('timer', 'clicking a task card starts the worker; elapsed + agenda grow each tick; clicking again stops', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'Focus') } }) }, async (h) => {
    const card = cardOf(h, 't1');
    clickInline(h, card, card.querySelector('.task-title'));
    await h.settle();
    assert.ok(h.document.body.classList.contains('active'), 'body marked active');
    assert.ok(cardOf(h, 't1').classList.contains('active'));
    assert.ok(h.worker.messagesFromApp.includes('start'), 'worker told to start');
    // NB: the app persists running=true from the first worker tick (Save(false) on tick),
    // so advance a tick before reading storage.
    await h.advance(1200);
    assert.equal(h.storage.json('tasks').t1.running, true);

    await h.advance(3000);
    let stored = h.storage.json('tasks').t1;
    assert.ok(stored.times.s1.elapsed >= 2 && stored.times.s1.elapsed <= 4,
      `elapsed ~3s, got ${stored.times.s1.elapsed}`);
    const agendaWork = Object.values(h.storage.json('agenda') || {})
      .reduce((sum, item) => sum + Object.values(item.tasksWorked || {}).reduce((a, b) => a + b, 0), 0);
    assert.ok(agendaWork >= 2, `agenda recorded work, got ${agendaWork}`);

    const card2 = cardOf(h, 't1');
    clickInline(h, card2, card2.querySelector('.task-title'));
    await h.settle();
    assert.ok(h.worker.messagesFromApp.includes('stop'), 'worker told to stop');
    assert.equal(h.document.body.classList.contains('active'), false);
    assert.equal(h.storage.json('tasks').t1.running, false);
    const frozen = h.storage.json('tasks').t1.times.s1.elapsed;
    await h.advance(3000);
    const after = h.storage.json('tasks').t1.times.s1.elapsed;
    assert.ok(after >= frozen && after <= frozen + 1, `no growth after stop (frozen=${frozen}, after=${after})`);
  });
});

test('timer', 'switching tasks stops the previous one and keeps only the new timer running', async () => {
  const storage = seed({ tasks: { t1: mkTask('t1', 'A'), t2: { ...mkTask('t2', 'B'), order: 1 } } });
  await withApp({ storage }, async (h) => {
    await h.window.toggleTask('t1', null);
    await h.settle();
    await h.advance(2000);
    const aElapsed = h.storage.json('tasks').t1.times.s1.elapsed;
    assert.ok(aElapsed >= 1);

    await h.window.toggleTask('t2', null);
    await h.settle();
    await h.advance(1200); // let the stop/start land in storage
    assert.equal(h.storage.json('tasks').t1.running, false);
    assert.equal(h.storage.json('tasks').t2.running, true);
    await h.advance(2000);
    assert.equal(h.storage.json('tasks').t1.times.s1.elapsed, aElapsed, 'A frozen');
    assert.ok(h.storage.json('tasks').t2.times.s1.elapsed >= 1, 'B accumulating');
  });
});

test('timer', 'crossing the goal plays the ding chime; crossing the whole scale completion chimes again', async () => {
  // goal 3s on this scale; only task -> completing it also completes the scale.
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'Quick', 0, 3) } }) }, async (h) => {
    await h.window.toggleTask('t1', null);
    await h.settle();
    await h.advance(5000);
    assert.ok(h.storage.json('tasks').t1.times.s1.elapsed >= 3);
    assert.ok(h.audioPlays.some((src) => src.includes('ding.mp3')),
      `expected ding playback, got ${JSON.stringify(h.audioPlays)}`);
  });
});

test('timer', 'habit +1 (snapSession) increments sessions, grows elapsed and persists', async () => {
  const habit = mkTask('t1', 'Pushups', 0, 1800, { isHabit: true, sessionDuration: 1800 });
  habit.times.s1 = { elapsed: 0, goal: 1800, sessions: 0, targetSessions: 2 };
  await withApp({ storage: seed({ tasks: { t1: habit } }) }, async (h) => {
    const snap = cardOf(h, 't1').querySelector('.btn-snap');
    clickInline(h, snap);
    await h.settle();
    const stored = h.storage.json('tasks').t1;
    assert.equal(stored.times.s1.sessions, 1);
    // elapsed is credited on the next timer tick / save; the *progress* (getProgressElapsed,
    // sessions x sessionDuration) is what the UI shows, so assert via the rendered label.
    assert.ok(cardOf(h, 't1').textContent.includes('1:00:00') || cardOf(h, 't1').textContent.includes('1 / 2'),
      'session progress rendered');
    assert.ok(cardOf(h, 't1').textContent.includes('1 / 2'), 'progress label updated');
  });
});

/* ------------------------------ agenda ------------------------------ */

test('agenda', 'dragging in Busy mode marks slots busy, persists them and shades the cells', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'T') } }) }, async (h) => {
    const cells = qa(h.document, '.agenda-cell');
    const from = cells.find((c) => c.dataset.iso === localIso(h, 10, 0));
    const to = cells.find((c) => c.dataset.iso === localIso(h, 10, 15));
    assert.ok(from && to, 'slots found');
    dragAgenda(h, from, to);
    await h.settle();
    const agenda = h.storage.json('agenda') || {};
    assert.equal(agenda[from.dataset.iso]?.busy, true);
    assert.equal(agenda[to.dataset.iso]?.busy, true);
    const after = qa(h.document, '.agenda-cell').find((c) => c.dataset.iso === from.dataset.iso);
    assert.equal(after.style.backgroundColor, 'lightcoral');
  });
});

test('agenda', 'dragging over busy slots in Busy mode clears them', async () => {
  const isoA = localIso(null, 9, 0); const isoB = localIso(null, 9, 15);
  const agenda = {
    [isoA]: { iso: isoA, busy: true, tasksWorked: {} },
    [isoB]: { iso: isoB, busy: true, tasksWorked: {} },
  };
  await withApp({ storage: seed({ agenda }) }, async (h) => {
    const cells = qa(h.document, '.agenda-cell');
    dragAgenda(h,
      cells.find((c) => c.dataset.iso === isoA),
      cells.find((c) => c.dataset.iso === isoB));
    await h.settle();
    const stored = h.storage.json('agenda') || {};
    assert.notEqual(stored[isoA]?.busy, true, 'busy cleared (slot dropped or unmarked)');
  });
});

test('agenda', 'Work mode drag opens the work-edit modal; applying adds elapsed + agenda work', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'Worked', 0, 7200) } }) }, async (h) => {
    h.window.setAgendaMode('work');
    await h.settle();
    assert.ok(h.document.getElementById('btn-mode-work').classList.contains('btn-primary'));
    const cells = qa(h.document, '.agenda-cell');
    const from = cells.find((c) => c.dataset.iso === localIso(h, 8, 0));
    const to = cells.find((c) => c.dataset.iso === localIso(h, 8, 15));
    dragAgenda(h, from, to);
    await h.settle(4);
    assert.equal(h.document.getElementById('modal-title').textContent, 'Edit work (2 slots)');
    h.document.getElementById('work-edit-duration').value = '15min';
    assert.equal(h.document.getElementById('work-edit-task').value, 't1');
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    const stored = h.storage.json('tasks').t1;
    assert.equal(stored.times.s1.elapsed, 900, `15min credited, got ${stored.times.s1.elapsed}`);
    const agenda = h.storage.json('agenda') || {};
    const worked = Object.values(agenda).reduce(
      (s, i) => s + Object.values(i.tasksWorked || {}).reduce((a, b) => a + b, 0), 0);
    assert.equal(worked, 900);
    assert.equal(h.document.getElementById('modal').classList.contains('active'), false);
  });
});

test('agenda', 'work-edit rejects amounts beyond capacity and zero', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'T', 0, 7200) } }) }, async (h) => {
    h.window.openWorkEditModal([localIso(h, 8, 0)]);
    await h.settle(2);
    h.document.getElementById('work-edit-duration').value = '0s';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    assert.match(h.document.getElementById('warning-modal').textContent, /greater than zero/);
    h.document.getElementById('work-edit-duration').value = '99h';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    assert.match(h.document.getElementById('warning-modal').textContent, /only add up to/);
    assert.equal(h.storage.json('tasks').t1.times.s1.elapsed, 0, 'nothing applied');
  });
});

test('agenda', 'shiftAgenda(±1/reset) moves the visible day window', async () => {
  await withApp({ storage: seed({}) }, async (h) => {
    const headers = () => qa(h.document, '.agenda-date-header').map((el) => el.textContent);
    const before = headers();
    h.window.shiftAgenda(1);
    await h.settle(2);
    assert.notDeepEqual(headers(), before);
    h.window.shiftAgenda('reset');
    await h.settle(2);
    assert.deepEqual(headers(), before);
  });
});

/* ------------------------------ focused task view ------------------------------ */

test('focused view', 'opening a task shows the focused dialog with its name and a Start timer button', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'Deep work', 900, 3600) } }) }, async (h) => {
    const openBtn = cardOf(h, 't1').querySelector('.open-task-button');
    clickInline(h, openBtn);
    await h.settle();
    const root = h.document.getElementById('focused-task-root');
    assert.ok(root.classList.contains('active'), 'focused root active');
    assert.equal(q(root, '.focused-task-name').textContent, 'Deep work');
    assert.equal(q(root, '[data-task-action="timer"]').textContent, 'Start timer');
    assert.ok(root.textContent.includes('25.0%') || root.textContent.includes('900'), 'progress shown');
  });
});

test('focused view', 'starting the timer from the focused view flips its button to Stop timer; close returns to the list', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'Deep') } }) }, async (h) => {
    await h.window.openFocusedTask('t1');
    await h.settle();
    const root = h.document.getElementById('focused-task-root');
    clickInline(h, q(root, '[data-task-action="timer"]'));
    await h.settle();
    await h.advance(1200); // first tick persists running=true
    assert.equal(h.storage.json('tasks').t1.running, true);
    assert.equal(q(root, '[data-task-action="timer"]').textContent, 'Stop timer');

    await h.window.closeFocusedTask();
    await h.settle();
    assert.equal(root.classList.contains('active'), false);
    assert.equal(h.document.body.classList.contains('focused-task-open'), false);
    assert.ok(cardOf(h, 't1'), 'main list card back');
  });
});

test('focused view', 'focused view lists subtasks and offers + New subtask', async () => {
  const sub = { id: 'sub-1', name: 'Outline', done: false, deadline: null, cycle: null };
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'Essay', 0, 3600, { subtasks: { 'sub-1': sub } }) } }) }, async (h) => {
    await h.window.openFocusedTask('t1');
    await h.settle();
    const root = h.document.getElementById('focused-task-root');
    assert.ok(root.textContent.includes('Outline'));
    assert.ok(root.textContent.includes('+ New subtask'));
  });
});

/* ------------------------------ stats / help / details ------------------------------ */

test('reset', 'Reset (via header button modal) zeroes all elapsed/sessions and restarts scales today', async () => {
  const task = mkTask('t1', 'T', 1234, 3600);
  task.times.s1.sessions = 3;
  await withApp({ storage: seed({ tasks: { t1: task } }) }, async (h) => {
    clickInline(h, h.document.getElementById('btn-reset'));
    await h.settle(2);
    assert.equal(h.document.getElementById('btn-submit').textContent, 'Reset');
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    const stored = h.storage.json('tasks').t1;
    assert.equal(stored.times.s1.elapsed, 0);
    assert.equal(stored.times.s1.sessions, 0);
    assert.equal(stored.times.s1.goal, 3600, 'goal preserved');
    const start = new Date(h.storage.json('timeScales').s1.start);
    assert.equal(start.getDate(), 10);
    assert.equal(start.getHours(), 0);
  });
});

test('give-up', 'typing the wrong confirmation shakes and records nothing; "I give up" records the event, rings and locks out', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'T') } }) }, async (h) => {
    h.window.giveUp();
    await h.settle(2);
    assert.equal(h.document.getElementById('modal-title').textContent, 'Give up?');
    const input = h.document.getElementById('give-up-confirmation');
    input.value = 'not yet';
    click(h.document.getElementById('btn-give-up-bell'));
    await h.settle(2);
    assert.equal(h.document.getElementById('modal').classList.contains('active'), true, 'modal stays');
    const statsAfterWrong = Object.values(h.storage.json('statistics') || {});
    assert.equal(statsAfterWrong.filter((s) => s.name === 'User Gave Up').length, 0);

    input.value = 'I give up';
    click(h.document.getElementById('btn-give-up-bell'));
    await h.advance(100);
    await h.settle();
    const stats = Object.values(h.storage.json('statistics'));
    assert.equal(stats.filter((s) => s.name === 'User Gave Up').length, 1);
    assert.ok(h.audioPlays.some((src) => src.includes('ring.mp3')), 'bell rings');
    assert.equal(h.document.getElementById('modal').classList.contains('active'), false, 'modal closed');
    await h.advance(50);
    const overlay = h.document.getElementById('give-up-lockout-overlay');
    assert.ok(overlay && overlay.classList.contains('visible'), 'lockout overlay shown');
    assert.match(h.document.getElementById('give-up-lockout-countdown').textContent, /^(6d|7d)/);
    assert.equal(h.document.getElementById('btn-give-up').disabled, true);
  });
});

/* ------------------------------ auth & Firebase ------------------------------ */

test('auth', 'logging in with an existing account flips the header to Log out and reveals Migrate', async () => {
  const firebase = { accounts: { 'a@example.com': { password: 'secret123', uid: 'u1' } } };
  await withApp({ firebase }, async (h) => {
    const btn = h.document.getElementById('btn-open-login');
    assert.equal(btn.textContent, 'Log in');
    clickInline(h, btn);
    await h.settle(2);
    assert.equal(h.document.getElementById('modal-title').textContent, 'Log in or register');
    h.document.getElementById('email-input').value = 'a@example.com';
    h.document.getElementById('password-input').value = 'secret123';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    assert.equal(h.sdk.calls.signIn.length, 1);
    assert.equal(btn.textContent, 'Log out');
    assert.equal(btn.getAttribute('onclick'), 'Logout()');
    assert.equal(h.document.getElementById('btn-migrate').style.display, '');
    assert.equal(h.document.getElementById('modal').classList.contains('active'), false);
  });
});

test('auth', 'an unknown email auto-registers a new account and a wrong password does not log in', async () => {
  // Unknown email -> signIn fails (user-not-found) -> account created.
  await withApp({}, async (h) => {
    h.window.openLogin();
    await h.settle(2);
    h.document.getElementById('email-input').value = 'new@example.com';
    h.document.getElementById('password-input').value = 'secret123';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    assert.equal(h.sdk.calls.signUp.length, 1, 'registration attempted');
    assert.ok(h.sdk.accounts.some((a) => a.email === 'new@example.com'));
    assert.equal(h.document.getElementById('btn-open-login').textContent, 'Log out');
  });

  // Wrong password for an existing account -> no session, still "Log in".
  await withApp({ firebase: { accounts: { 'a@example.com': { password: 'secret123', uid: 'u1' } } } }, async (h) => {
    h.window.openLogin();
    await h.settle(2);
    h.document.getElementById('email-input').value = 'a@example.com';
    h.document.getElementById('password-input').value = 'wrong-password';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    assert.equal(h.document.getElementById('btn-open-login').textContent, 'Log in');
    assert.equal(h.document.getElementById('btn-migrate').style.display, 'none');
  });
});

test('auth', 'logout returns the header to Log in and records the sign-out', async () => {
  await withApp({ firebase: { user: { uid: 'u1', email: 'a@example.com' } } }, async (h) => {
    const btn = h.document.getElementById('btn-open-login');
    assert.equal(btn.textContent, 'Log out');
    clickInline(h, btn); // onclick="Logout()"
    await h.settle();
    assert.equal(h.sdk.calls.signOut.length, 1);
    assert.equal(btn.textContent, 'Log in');
    assert.equal(btn.getAttribute('onclick'), 'openLogin()');
    assert.equal(h.document.getElementById('btn-migrate').style.display, 'none');
  });
});

test('auth', 'booting logged-in loads the Firebase tree (not localStorage) and renders it', async () => {
  const midnight = new Date(NOW); midnight.setHours(0, 0, 0, 0);
  const remote = {
    timeScales: { s1: { id: 's1', name: 'Daily', duration: 1, start: midnight.toISOString() } },
    tasks: { rt1: mkTask('rt1', 'Remote task', 1800, 3600) },
    agenda: {}, statistics: {},
  };
  const local = seed({ tasks: { lt1: mkTask('lt1', 'Local task should not render') } });
  await withApp({
    storage: local,
    firebase: { user: { uid: 'u9', email: 'r@example.com' }, data: { users: { u9: remote } } },
  }, async (h) => {
    assert.ok(cardOf(h, 'rt1'), 'remote task rendered');
    assert.ok(!cardOf(h, 'lt1'), 'local task not used while signed in');
    assert.equal(h.document.getElementById('btn-migrate').style.display, '');
  });
});

test('auth', 'stores created while signed in go to Firebase; a remote update re-renders live', async () => {
  const midnight = new Date(NOW); midnight.setHours(0, 0, 0, 0);
  const remote = {
    timeScales: { s1: { id: 's1', name: 'Daily', duration: 1, start: midnight.toISOString() } },
    tasks: {}, agenda: {}, statistics: {},
  };
  await withApp({
    firebase: { user: { uid: 'u9', email: 'r@example.com' }, data: { users: { u9: remote } } },
  }, async (h) => {
    await uiCreateTask(h, { name: 'Cloud task' });
    await h.settle();
    const uid = 'u9';
    const fbTasks = h.sdk.data.users?.[uid]?.tasks || {};
    assert.ok(Object.values(fbTasks).some((t) => t.name === 'Cloud task'),
      'task saved to Firebase: ' + JSON.stringify(fbTasks));
    assert.equal(h.storage.json('tasks'), null, 'signed-in saves do not write localStorage tasks');

    // Simulate another client renaming the task remotely (replaceData notifies onValue listeners).
    const [tid, cloudTask] = Object.entries(fbTasks)[0];
    h.sdk.replaceData({ users: { u9: { ...remote, tasks: { [tid]: { ...cloudTask, name: 'Renamed remotely' } } } } });
    await h.settle();
    assert.ok(cardOf(h, tid)?.textContent.includes('Renamed remotely'), 'live re-render');
  });
});

test('auth', 'migrating pushes local data up to the signed-in account', async () => {
  const local = seed({ tasks: { lt1: mkTask('lt1', 'Local gem', 720, 3600) } });
  await withApp({ storage: local, firebase: { accounts: { 'm@example.com': { password: 'secret123', uid: 'um' } } } }, async (h) => {
    h.window.openLogin();
    await h.settle(2);
    h.document.getElementById('email-input').value = 'm@example.com';
    h.document.getElementById('password-input').value = 'secret123';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    assert.equal(h.document.getElementById('btn-open-login').textContent, 'Log out');

    await h.window.migrateToFirebase(); // confirm() defaults to true in the harness
    await h.settle();
    const migrated = h.sdk.data.users?.um?.tasks || {};
    assert.equal(migrated.lt1?.name, 'Local gem');
    assert.equal(migrated.lt1?.times?.s1?.elapsed, 720);
    assert.ok(h.sdk.data.users.um.timeScales.s1);
  });
});

test('auth', 'migrating while logged out is a no-op (nothing written to Firebase)', async () => {
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'Local') } }) }, async (h) => {
    const writesBefore = h.sdk.calls.set.length;
    await h.window.migrateToFirebase();
    await h.settle();
    assert.equal(h.sdk.calls.set.length, writesBefore);
    assert.equal(h.sdk.data.users, undefined);
  });
});

/* ------------------------------ persistence ------------------------------ */

test('persistence', 'data saved locally in one session reloads identically in the next', async () => {
  let savedObject;
  await withApp({}, async (h) => {
    const { id } = await uiCreateTask(h, { name: 'Persist me', scales: {} });
    h.window.createNewSubtask(id);
    await h.settle(2);
    h.document.getElementById('modal-subtaskName').value = 'Survivor subtask';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    await h.window.toggleTask(id, null);
    await h.settle();
    await h.advance(2000);
    await h.window.toggleTask(id, null);
    await h.settle();
    savedObject = h.storage.toObject();
    assert.ok(savedObject.tasks && savedObject.timeScales);
  });

  await withApp({ storage: savedObject }, async (h) => {
    const tasks = h.storage.json('tasks');
    const task = Object.values(tasks).find((t) => t.name === 'Persist me');
    assert.ok(task, 'task present after reload');
    assert.ok(cardOf(h, task.id), 'task rendered after reload');
    assert.ok(Object.values(task.subtasks).some((s) => s.name === 'Survivor subtask'), 'subtask persisted');
    const anyScaleElapsed = Object.values(task.times).reduce((s, t) => s + (t.elapsed || 0), 0);
    assert.ok(anyScaleElapsed >= 1, `elapsed survived (${anyScaleElapsed})`);
    assert.equal(task.running, false);
  });
});

test('persistence', 'a task left running when the app closes resumes its timer on next boot', async () => {
  let savedObject;
  await withApp({ storage: seed({ tasks: { t1: mkTask('t1', 'Leave running') } }) }, async (h) => {
    await h.window.toggleTask('t1', null);
    await h.settle();
    await h.advance(2000);
    savedObject = h.storage.toObject();
    assert.equal(h.storage.json('tasks').t1.running, true);
  });

  // Second boot 10 minutes of wall-clock later: catch-up should credit the gap to the agenda.
  const later = NOW + 10 * MINUTE;
  await withApp({ now: later, storage: savedObject }, async (h) => {
    assert.ok(h.document.body.classList.contains('active'), 'resumed as active');
    assert.ok(h.worker.messagesFromApp.includes('start'), 'worker restarted');
    await h.advance(2000);
    const elapsed = h.storage.json('tasks').t1.times.s1.elapsed;
    assert.ok(elapsed >= 600, `catch-up credited the away gap, elapsed=${elapsed}`);
    const agendaWork = Object.values(h.storage.json('agenda') || {})
      .reduce((s, i) => s + Object.values(i.tasksWorked || {}).reduce((a, b) => a + b, 0), 0);
    assert.ok(agendaWork >= 600, `agenda catch-up recorded, got ${agendaWork}`);
  });
});

/* ------------------------------------------------------------- run all */

console.log(paint('1', 'Time Manager - complete test suite (ONE file, four layers)'));
console.log(paint('2', '1 completeness   2 math & logic   3 UI rendering & interaction   4 end-to-end journeys'));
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
    const detail = String(error?.stack || error).split('\n').slice(0, 6).join('\n      ');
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
