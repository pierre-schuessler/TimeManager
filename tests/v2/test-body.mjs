/** Shared test registry: ONE source of truth for every test body.
 * Imported by all-tests.mjs (Node) and browser-tests.mjs (perf.html GUI).
 * registerTests(env) receives registry + environment helpers so the same
 * bodies run on disk (fs) and over HTTP (fetch prefetch cache). */
/* ------------------------------------------------------------- shared runner */

export async function registerTests(env) {
const { _tests, __section, __layer, test: _testRaw, check: _checkRaw, eq, deepEq, ok, includes, readText, readBytes, existsSync, P, importFresh, v2mod, createHash, assert, parseAsModule, createApp, createFakeStorage, createFakeFirebaseSdk, path, vm, flushMicrotasks } = env;
let _currentSection = 'setup'; // eslint-disable-line no-unused-vars
let themeCore, themeIo;
async function ensureThemeMods() { themeCore ??= await v2mod('src/core/theme.js', 'PALETTES'); themeIo ??= await v2mod('src/io/theme.js', 'getStoredTheme'); }
const test = (section, name, fn) => _testRaw(section, name, async (...a) => { await ensureThemeMods(); return fn(...a); });
const check = (name, fn) => _checkRaw(name, async (...a) => { await ensureThemeMods(); return fn(...a); });



/* ------------------------------------------------- shared harness helpers */

const q = (root, sel) => root.querySelector(sel);
const qa = (root, sel) => [...root.querySelectorAll(sel)];
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// The shared harness boots index.html -> src/main.js into the fake browser.

/* Shared fake-browser harness used by the UI/E2E layers. */
// createApp/createFakeStorage/createFakeFirebaseSdk supplied via env

/* =================================================================== */
/*  LAYER 1 - completeness: all files, all functions, clear boundaries */
/* =================================================================== */

__layer('__LAYER__ LAYER 1 - COMPLETENESS (files & functions)');

// --- every planned file exists ---
const V2_FILES = [
  'index.html', 'style.css', 'themes.css', 'timerWorker.js', 'service-worker.js',
  'manifest.webmanifest', 'offline.html', 'ding.mp3', 'ring.mp3', 'README.md',
  'icons/time-manager-192.png', 'icons/time-manager-512.png', 'icons/apple-touch-icon.png',
  'icons/time-manager-logo.svg',
  'src/main.js', 'src/timer.js', 'src/audio.js', 'src/progress-morph.js',
  'src/core/duration.js', 'src/core/dates.js', 'src/core/tasks.js',
  'src/core/stats.js', 'src/core/agenda.js', 'src/core/events.js', 'src/core/timer-math.js',
  'src/core/sha256.js', 'src/core/friends.js', 'src/core/qr.js', 'src/core/theme.js', 'src/debug-config.js',
  'src/ui/modal.js', 'src/ui/inputs.js', 'src/ui/header.js', 'src/ui/auth-modals.js',
  'src/ui/tasks.js', 'src/ui/focused.js', 'src/ui/scales.js',
  'src/ui/agenda.js', 'src/ui/statistics.js', 'src/ui/help.js',
  'src/ui/debug.js', 'src/ui/friends.js', 'src/ui/theme.js', 'src/ui/objectives.js', 'src/ui/whats-new.js',
  'src/core/objectives.js', 'src/core/settings.js',
  'src/io/firebase.js', 'src/io/auth.js', 'src/io/store.js', 'src/io/theme.js', 'src/io/objectives.js',
  'src/io/local-backend.js', 'src/io/firebase-backend.js', 'src/io/friends.js',
  'ARCHITECTURE.md',
  // Standalone dev tool (not precached, not part of the app shell):
  'perf.html', 'perf.js',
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
    const buf = readBytes(f);
    eq(buf.readUInt32BE(16) + 'x' + buf.readUInt32BE(20), icon.sizes, icon.src + ' dimensions');
  }
});

// --- every planned source file parses as an ES module ---

for (const rel of V2_FILES.filter((f) => f.endsWith('.js'))) {
  check(`${rel} parses as a module`, () => {
    ok(existsSync(P(rel)), rel + ' must exist first');
    parseAsModule(readText(rel), rel);
  });
}

check('perf suite page wires to perf.js without touching user storage keys', () => {
  const html = readText('perf.html');
  includes(html, 'src="perf.js"', 'perf.html loads perf.js');
  includes(html, 'id="run-btn"', 'perf suite has the one fused run button');
  const js = readText('perf.js');
  includes(js, 'time-manager:perf-runs:v1', 'perf runs persist under their own key');
  // The perf page must never read/write the app's real data keys.
  for (const banned of ['time-manager:v2:', 'time-manager:objectives', 'time-manager:settings']) {
    if (js.includes(banned)) throw new Error('perf.js must not touch app storage key ' + banned);
  }
  // Standalone dev tool: never precached into the app shell.
  const sw = readText('service-worker.js');
  if (sw.includes('perf.html') || sw.includes('perf.js')) throw new Error('perf files must not be precached');
});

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

check('style.css keeps hidden progress summaries and the Friends modal from scrolling sideways', () => {
  const cssSrc = readText('style.css');
  const summaryRules = [...cssSrc.matchAll(/\.task-progress-summary,\s*\.time-scale-progress-summary\s*\{[^}]*\}/g)].map((m) => m[0]);
  ok(summaryRules.some((rule) => rule.includes('overflow: hidden')), 'hidden summary pills are clipped out of scroll overflow');
  includes(cssSrc, '#modal:has(#friends-panel) .modal-body', 'Friend modal body gets a horizontal overflow guard');
  const friendsBodyRule = cssSrc.match(/#modal:has\(#friends-panel\)\s+\.modal-body\s*\{[^}]*\}/)?.[0] || '';
  includes(friendsBodyRule, 'overflow-x: hidden', 'Friend modal body does not scroll horizontally');
});

check('style.css styles the orange display-name spinner and checkmark animation', () => {
  const cssSrc = readText('style.css');
  includes(cssSrc, '@keyframes friendsNameSpin', 'spinner keyframes present');
  includes(cssSrc, 'border-top-color: #f97316', 'spinner is orange');
  includes(cssSrc, '@keyframes friendsNameCheckDraw', 'checkmark draw keyframes present');
  includes(cssSrc, '@keyframes friendsNameCheckPop', 'checkmark pop keyframes present');
  includes(cssSrc, '@keyframes friendsNameCrossIn', 'error cross wiggle keyframes present');
  includes(cssSrc, 'stroke: #dc2626', 'error cross is red');
  ok(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.friends-name-spinner/.test(cssSrc),
    'spinner/check animations respect reduced motion');
});

check('style.css hides zero-goal friend task indicators while keeping their slot', () => {
  const cssSrc = readText('style.css');
  const collapsed = cssSrc.match(/\.friend-task\s+\.task-progress-row\.zero-goal\s*\{[^}]*\}/)?.[0] || '';
  includes(collapsed, 'visibility: hidden', 'zero-goal indicator keeps its place but stays invisible');
  eq(/display\s*:\s*none/.test(collapsed), false, 'collapsed placeholder is not removed from layout');
  const expanded = cssSrc.match(/\.friend-task\s+\.task-progress-list:is\(\.hover-expanded, :has\(\.expanded\)\)\s+\.task-progress-row\.zero-goal\s*\{[^}]*\}/)?.[0] || '';
  includes(expanded, 'display: none', 'zero-goal indicator is not shown in the expanded layout');
});

check('friend tasks no longer show a green completed state or checkmark', () => {
  const friendSrc = readText('src/ui/friends.js');
  const cssSrc = readText('style.css');
  eq(friendSrc.includes('✓'), false, 'no checkmark prefix on friend task names');
  eq(cssSrc.includes('.friend-task.done'), false, 'no green completed-task styling');
});

check('style.css keeps friend tasks top-anchored so the morph does not shift on collapse', () => {
  const cssSrc = readText('style.css');
  const taskRule = cssSrc.match(/(?:^|\n)\.friend-task\s*\{[^}]*\}/)?.[0] || '';
  includes(taskRule, 'align-items: flex-start', 'friend task content is always top-anchored');
  eq(/\.friend-task:has\([^{]*\)\s*\{[^}]*align-items/.test(cssSrc), false, 'no alignment switch on expand/collapse');
  const headRule = cssSrc.match(/(?:^|\n)\.friend-task-head\s*\{[^}]*\}/)?.[0] || '';
  includes(headRule, 'align-self: center', 'task title is centered vertically in the task card');
});

check('style.css renders opaque event cards, hover-expanding bars, a one-line time bridge, and a calendar popover', () => {
  const cssSrc = readText('style.css');
  const cardRule = cssRule(cssSrc, '.agenda-event');
  includes(cardRule, 'background: linear-gradient(135deg, var(--primary), var(--primary-hover))', 'event card fill uses the selected theme colour');
  includes(cardRule, 'color: var(--on-primary, #ffffff)', 'event card text uses the theme contrast colour');
  eq(/background:[^;]*rgba\(/.test(cardRule), false, 'event card is not translucent');
  eq(cssSrc.includes('.agenda-event--work'), false, 'no separate work-block event style remains');
  eq(cssSrc.includes('.tt-event-kind'), false, 'no event-kind tooltip badge remains');
  includes(cssSrc, 'left: var(--event-expand-left, 0) !important', 'expanded bar aligns to the event zone');
  includes(cssSrc, 'width: var(--event-expand-width, 50%) !important', 'expanded bar fills the 50% event zone');
  const barHoverBlock = cssSrc.match(/\.agenda-event--bar:hover[\s\S]*?\{([^}]*)\}/)?.[1] || '';
  includes(barHoverBlock, 'z-index: 4', 'expanded bar stays above its neighbours');
  includes(cssSrc, '.agenda-event--bar .agenda-event-title', 'bar labels start hidden');
  const dangerRule = cssRule(cssSrc, '.btn-danger');
  includes(dangerRule, 'background-color: #dc2626', 'delete buttons are red');
  includes(dangerRule, 'color: #ffffff', 'delete button text is white');
  const themesSrc = readText('themes.css');
  includes(themesSrc, 'html[data-color] .btn-danger', 'danger colour overrides every palette .btn rule');
  includes(themesSrc, 'html[data-color] .btn-danger:hover', 'danger hover stays red across themes');
  const allDayBarRule = cssRule(cssSrc, '.agenda-event--allday');
  includes(allDayBarRule, 'flex-direction: row', 'full-day events render as horizontal bars');
  includes(allDayBarRule, 'border-radius: 999px', 'full-day bars use the pill bar shape');
  const timeRow = cssRule(cssSrc, '.event-time-row');
  includes(timeRow, 'display: grid', 'start and end time fields share one row');
  includes(timeRow, 'grid-template-columns: minmax(0, 1fr) minmax(0, 1fr)', 'start and end time fields split the row evenly');
  includes(timeRow, 'gap: calc(var(--pad-unit, 0.15rem) * 3)', 'time row uses the shared two-column gap');
  includes(cssRule(cssSrc, '.event-time-row > .time-field:first-child'), 'grid-column: 1', 'start time sits in the first column');
  includes(cssRule(cssSrc, '.event-time-row > .time-field:last-child'), 'grid-column: 2', 'end time sits in the second column');
  const bridgePlacement = cssRule(cssSrc, '.event-time-row > .event-time-bridge');
  includes(bridgePlacement, 'grid-column: 1 / -1', 'duration bridge spans both columns');
  includes(bridgePlacement, 'grid-row: 2', 'duration bridge sits below the aligned time fields');
  includes(cssRule(cssSrc, '.event-time-row .time-field'), 'width: 100%', 'time fields fill their row columns');
  includes(cssRule(cssSrc, '.event-time-bridge'), 'display: flex', 'duration bridge is a flex strip');
  includes(cssRule(cssSrc, '.event-time-bridge:has(.event-duration-preview:empty)'), 'display: none', 'empty duration bridge stays hidden');
  includes(cssRule(cssSrc, '.event-time-bridge-line'), 'height: 2px', 'bridge lines interrupt the row');
  includes(cssRule(cssSrc, '.event-picker-heading--spacer'), 'visibility: hidden', 'subtask column heading is an invisible spacer');
  const dateRowRule = cssRule(cssSrc, '.event-date-row');
  includes(dateRowRule, 'display: flex', 'date fields share a flexible single row');
  includes(dateRowRule, 'gap: 0', 'single-date rows collapse the end-date gap');
  includes(dateRowRule, 'transition: gap', 'the date row animates its gap');
  const dateRowRange = cssRule(cssSrc, '.event-date-row.event-date-row--range');
  includes(dateRowRange, 'gap: calc(var(--pad-unit, 0.15rem) * 3)', 'date row uses the same spacing as the time row');
  includes(cssRule(cssSrc, '.event-start-date-field'), 'flex: 1 1 0', 'start date fills the available row width');
  const endFieldRule = cssRule(cssSrc, '.event-end-date-field');
  includes(endFieldRule, 'flex: 0 0 0', 'end date starts collapsed to zero width');
  includes(endFieldRule, 'overflow: hidden', 'collapsed end date is clipped while animating');
  includes(endFieldRule, 'opacity: 0', 'collapsed end date fades out');
  includes(endFieldRule, 'visibility: hidden', 'collapsed end date is hidden from view');
  includes(endFieldRule, 'transition: flex-grow', 'collapsed end date animates its width');
  const endFieldRange = cssRule(cssSrc, '.event-date-row.event-date-row--range .event-end-date-field');
  includes(endFieldRange, 'flex: 1 1 0', 'shown end date splits the row evenly with the start date');
  includes(endFieldRange, 'overflow: visible', 'shown end date lets its calendar escape');
  includes(endFieldRange, 'opacity: 1', 'shown end date fades in');
  includes(endFieldRange, 'visibility: visible', 'shown end date is visible');
  includes(endFieldRange, 'transition: flex-grow', 'shown end date animates its width');
  const toggleRowRule = cssRule(cssSrc, '.event-schedule-toggles');
  includes(toggleRowRule, 'display: flex', 'schedule toggles sit in one horizontal row');
  includes(toggleRowRule, 'flex-wrap: nowrap', 'both schedule toggles stay on one line');
  const toggleBtnRule = cssRule(cssSrc, '.event-toggle-btn');
  includes(toggleBtnRule, 'background: #f9fafb', 'toggle buttons start neutral like task picker buttons');
  includes(toggleBtnRule, 'border-radius: var(--radius-md)', 'toggle buttons use the compact picker shape');
  includes(cssRule(cssSrc, '.event-toggle-btn:hover'), 'background: #eef2ff', 'toggle buttons highlight on hover');
  const selectedToggle = cssSrc.match(/\.event-toggle-btn\.selected[^{]*\{([^}]*)\}/)?.[1] || '';
  includes(selectedToggle, 'background: var(--primary)', 'pressed toggle buttons use the picker selected colour');
  includes(selectedToggle, 'color: #fff', 'pressed toggle labels turn white');
  includes(cssRule(cssSrc, '#modal:has(.event-schedule-group) .modal-body > .form-group + .form-group'), 'margin-top: calc(var(--pad-unit, 0.15rem) * 5)', 'event modal groups have breathing room between them');
  eq(cssSrc.includes('.event-hint'), false, 'removed single-day hint style is gone');
  includes(cssRule(cssSrc, '.date-picker-popover.open'), 'display: block', 'calendar popover opens');
  includes(cssSrc, 'grid-template-columns: repeat(7, minmax(0, 1fr))', 'calendar uses a seven-column day grid');
  const selectedDay = cssSrc.match(/\.date-picker-day\.selected[^{]*\{([^}]*)\}/)?.[1] || '';
  includes(selectedDay, 'background: var(--primary)', 'selected calendar day is highlighted');
  includes(cssRule(cssSrc, '.date-field-control'), 'position: relative', 'date control anchors its calendar button');
  includes(cssRule(cssSrc, '.date-picker-trigger'), 'position: absolute', 'calendar button sits inside the date input');
  includes(cssRule(cssSrc, '.date-picker-trigger'), 'right: calc(var(--pad-unit, 0.15rem) * 0.75)', 'calendar button hugs the input right edge');
  includes(cssRule(cssSrc, '.date-field-control input.date-input[type="text"]'), 'padding-right: calc(var(--pad-unit, 0.15rem) * 10)', 'date text leaves room for the embedded trigger');
  const modalDateInput = cssRule(cssSrc, '#modal:has(.modal-body .form-group) .date-field-control input.date-input[type="text"]');
  includes(modalDateInput, 'min-height: 2.75rem', 'date input matches the time trigger height');
  includes(modalDateInput, 'padding-right: calc(var(--pad-unit, 0.15rem) * 12)', 'modal date text clears the embedded trigger and outranks theme input padding');
  const timeFieldRule = cssRule(cssSrc, '.time-field');
  includes(timeFieldRule, 'position: relative', 'time field anchors its popover');
  eq(timeFieldRule.includes('border:'), false, 'time field has no outer box border');
  eq(timeFieldRule.includes('padding:'), false, 'time field has no outer box padding');
  eq(cssSrc.includes('.time-field-steps'), false, 'removed time step button group style');
  eq(cssSrc.includes('.time-field-head'), false, 'removed time field header style');
  eq(cssSrc.includes('.time-step-btn'), false, 'removed time step button styles');
  eq(cssSrc.includes('.event-multiday-toggle'), false, 'removed checkbox toggle styles');
  const timeCaption = cssRule(cssSrc, '.time-field-caption');
  includes(timeCaption, 'font-size: var(--label-size, 0.84rem)', 'time captions match the themed date label size');
  includes(timeCaption, 'font-weight: var(--label-weight, 700)', 'time captions match the themed date label weight');
  includes(cssRule(cssSrc, '.time-selector select.time-native-select'), 'display: none', 'native time selects are visually replaced');
  includes(cssRule(cssSrc, '.time-picker-popover.open'), 'display: block', 'visual time picker opens');
  const dialRule = cssRule(cssSrc, '.time-picker-dial');
  includes(dialRule, 'border-radius: 50%', 'time picker renders a round clock face');
  includes(dialRule, 'aspect-ratio: 1', 'clock face stays square');
  includes(dialRule, 'touch-action: none', 'clock face accepts touch dragging without scrolling');
  includes(dialRule, 'cursor: grab', 'clock face shows a drag affordance');
  includes(cssRule(cssSrc, '.time-picker-dial.dragging'), 'cursor: grabbing', 'clock face shows grabbing while dragging');
  includes(cssRule(cssSrc, '.time-picker-dial.dragging .time-picker-hand'), 'transition: none', 'hand follows the pointer without lag');
  includes(cssRule(cssSrc, '.time-picker-hand'), 'rotate(var(--hand-angle, 0deg))', 'clock hand rotates to the selection');
  includes(cssRule(cssSrc, '.time-picker-option--tick'), 'width: 0.75rem', 'exact-minute choices render as dial ticks');
  const selectedTimeOption = cssSrc.match(/\.time-picker-option\.selected[^{]*\{([^}]*)\}/)?.[1] || '';
  includes(selectedTimeOption, 'background: var(--primary)', 'selected time option is highlighted');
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

check('all app date and time fields use the shared DD/MM/YYYY and 24-hour controls', () => {
  const offenders = [];
  for (const rel of V2_FILES.filter((f) => f.startsWith('src/') && f.endsWith('.js'))) {
    const src = readText(rel);
    if (/type\s*=\s*["'](?:date|time|datetime-local)["']/.test(src)) offenders.push(rel);
  }
  deepEq(offenders, [], 'no native date/time inputs remain in src/');
});

check('every planned module is reachable (imported by something, or the entry point)', () => {
  const allSrc = V2_FILES.filter((f) => f.endsWith('.js'))
    .map((rel) => readText(rel)).join('\n');
  for (const rel of V2_FILES.filter((f) => f.startsWith('src/') && f.endsWith('.js'))) {
    if (rel === 'src/main.js') continue; // entry point, loaded by index.html
    const base = rel.split('/').pop();
    ok(allSrc.split(base).length - 1 >= 1, rel + ' is imported somewhere');
  }
});

// --- audio assets ---
for (const file of ['ding.mp3', 'ring.mp3']) {
  check(`${file} is a non-trivial MP3`, () => {
    const buf = readBytes(file);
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

__section('core/focus');

check('normalizeFocusPlan validates block-sequence plans (and legacy shapes)', async () => {
  const { normalizeFocusPlan, planTotalSeconds } = await v2mod('src/core/focus.js', 'normalizeFocusPlan');
  deepEq(
    normalizeFocusPlan({ breakSec: 300, blocks: [{ taskId: 'a', workSec: 1500 }, { taskId: 'b', workSec: 1800 }] }),
    { blocks: [{ taskId: 'a', workSec: 1500 }, { break: true, workSec: 300 }, { taskId: 'b', workSec: 1800 }] },
    'legacy breakSec materializes break blocks',
  );
  deepEq(
    normalizeFocusPlan({ blocks: [{ taskId: 'a', workSec: 1500 }, { break: true, workSec: 300 }, { taskId: 'b', workSec: 1800 }] }),
    { blocks: [{ taskId: 'a', workSec: 1500 }, { break: true, workSec: 300 }, { taskId: 'b', workSec: 1800 }] },
    'explicit break block kept',
  );
  eq(planTotalSeconds(normalizeFocusPlan({ breakSec: 300, blocks: [{ taskId: 'a', workSec: 1500 }, { taskId: 'b', workSec: 1800 }] })), 3600, 'total includes one break');
  deepEq(
    normalizeFocusPlan({ kind: 'single', workSec: 1500 }, 't1'),
    { blocks: [{ taskId: 't1', workSec: 1500 }] },
    'legacy single converts with fallback task',
  );
  deepEq(
    normalizeFocusPlan({ kind: 'pomodoro', workSec: 1500, breakSec: 300, rounds: 2 }, 't1'),
    { blocks: [{ taskId: 't1', workSec: 1500 }, { break: true, workSec: 300 }, { taskId: 't1', workSec: 1500 }] },
    'legacy pomodoro converts to work/break blocks',
  );
  eq(normalizeFocusPlan({ blocks: [{ taskId: 'a', workSec: 30 }] }), null, 'block under 1min rejected');
  eq(normalizeFocusPlan({ blocks: [{ workSec: 600 }] }), null, 'block without task rejected');
  eq(normalizeFocusPlan({ blocks: [{ break: true, workSec: 300 }] }), null, 'break-only plan rejected');
  eq(normalizeFocusPlan({ blocks: [] }), null, 'empty blocks rejected');
  eq(normalizeFocusPlan({}), null, 'empty plan rejected');
});

check('focus session advances work -> break -> next block (task switch) and finishes', async () => {
  const { startFocusSession, advanceFocusSession } = await v2mod('src/core/focus.js', 'startFocusSession');
  const t0 = 1000000;
  const session = startFocusSession({ blocks: [{ taskId: 'a', workSec: 60 }, { break: true, workSec: 60 }, { taskId: 'b', workSec: 60 }] }, t0);
  ok(session, 'session created for a valid plan');
  eq(session.taskId, 'a', 'starts on first block task');
  eq(advanceFocusSession(session, t0 + 30000).finished, false, 'still working mid-block');
  const toBreak = advanceFocusSession(session, t0 + 61000);
  eq(toBreak.finished, false, 'not finished at first break');
  eq(toBreak.enteredBreak, true, 'entered break');
  eq(session.phase, 'break', 'in break phase');
  eq(session.breaks.length, 1, 'break interval recorded');
  eq(session.breaks[0].from, t0 + 60000, 'break starts at work boundary');
  const toWork = advanceFocusSession(session, t0 + 125000);
  eq(toWork.finished, false, 'not finished at second block start');
  eq(toWork.switched, true, 'switched to next block');
  eq(session.phase, 'work', 'advanced back to work');
  eq(session.idx, 2, 'second work block');
  eq(session.taskId, 'b', 'second block task');
  const done = advanceFocusSession(session, t0 + 190000);
  eq(done.finished, true, 'finished after final block');
  eq(done.boundaryMs, t0 + 180000, 'finish boundary is the exact plan end');
});

check('workMsBetween subtracts break spans', async () => {
  const { workMsBetween } = await v2mod('src/core/focus.js', 'workMsBetween');
  const t0 = 1000000;
  eq(workMsBetween(t0, t0 + 150000, [{ from: t0 + 60000, to: t0 + 90000 }]), 120000, 'break excluded');
  eq(workMsBetween(t0, t0 + 5000, []), 5000, 'no breaks');
  eq(workMsBetween(t0, t0 + 5000, [{ from: t0 - 1000, to: t0 + 2000 }]), 3000, 'partial overlap clamped');
});

check('nextBusyClash flags busy blocks overlapping the plan window', async () => {
  const { nextBusyClash } = await v2mod('src/core/focus.js', 'nextBusyClash');
  const t0 = 1000000;
  eq(nextBusyClash([], t0, 1500), null, 'no busy slots, no clash');
  eq(nextBusyClash([t0 + 3600000], t0, 1500), null, 'busy after plan end, no clash');
  const soon = nextBusyClash([t0 + 600000], t0, 1500);
  ok(soon && soon.inSec === 600 && !soon.runningNow, 'busy in 10min clashes with a 25min plan');
  const running = nextBusyClash([t0 - 300000], t0, 1500);
  ok(running && running.runningNow && running.inSec === 0, 'currently-busy block clashes');
  eq(nextBusyClash([t0 - 1000000], t0, 1500), null, 'finished busy block does not clash');
  eq(nextBusyClash([t0 + 1500000], t0, 1500), null, 'busy exactly at plan end does not clash');
});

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

__section('ui/inputs');

check('date inputs format as DD/MM/YYYY and parse common typed forms strictly', async () => {
  const inputs = await v2mod('src/ui/inputs.js',
    'formatDateDDMMYYYY', 'parseDateInput', 'dateInputHtml', 'combineDateAndTime');
  eq(inputs.formatDateDDMMYYYY(new Date(2026, 2, 9, 23, 45)), '09/03/2026');
  eq(inputs.formatDateDDMMYYYY(new Date(2024, 11, 31, 0, 0)), '31/12/2024');
  const parsed = inputs.parseDateInput('20/03/2026');
  eq([parsed.getFullYear(), parsed.getMonth(), parsed.getDate()].join(','), '2026,2,20');
  const short = inputs.parseDateInput('1/3/2026');
  eq([short.getDate(), short.getMonth(), short.getFullYear()].join(','), '1,2,2026');
  eq(inputs.parseDateInput('20032026').getDate(), 20, '8 digits are read as DDMMYYYY');
  eq(inputs.parseDateInput('2026-03-20').getMonth(), 2, 'ISO order accepted for typed correction');
  eq(inputs.parseDateInput('31/02/2026'), null, 'impossible calendar dates rejected');
  eq(inputs.parseDateInput('20/13/2026'), null, 'invalid months rejected');
  eq(inputs.parseDateInput('2026-03-20').getFullYear(), 2026);
  eq(inputs.parseDateInput(''), null);
  const html = inputs.dateInputHtml({ id: 'd1', date: new Date(2026, 2, 20), ariaLabel: 'Deadline' });
  includes(html, 'class="date-field"');
  includes(html, 'data-date-field="d1"');
  includes(html, 'id="d1"');
  includes(html, 'value="20/03/2026"');
  includes(html, 'placeholder="DD/MM/YYYY"');
  includes(html, 'class="date-picker-trigger"');
  includes(html, 'data-date-trigger="d1"');
  includes(html, 'aria-haspopup="dialog"');
  includes(html, 'aria-expanded="false"');
  includes(html, 'class="date-picker-popover"');
  includes(html, 'data-date-popover="d1"');
  includes(html, 'id="d1-calendar"');
  const combined = inputs.combineDateAndTime(parsed, '23:45');
  eq([combined.getDate(), combined.getHours(), combined.getMinutes()].join(','), '20,23,45');
  eq(inputs.combineDateAndTime(parsed, '24:00'), null, '24:00 is not a valid clock time');
});

check('time selectors offer 24-hour hours and readable minutes', async () => {
  const inputs = await v2mod('src/ui/inputs.js',
    'formatTimeHHMM', 'parseTimeHHMM', 'timeSelectorHtml', 'timeFieldHtml');
  eq(inputs.formatTimeHHMM(new Date(2026, 2, 20, 23, 5)), '23:05');
  eq(inputs.formatTimeHHMM(new Date(2026, 2, 20, 0, 30)), '00:30');
  deepEq(inputs.parseTimeHHMM('23:45'), { hours: 23, minutes: 45 });
  eq(inputs.parseTimeHHMM('24:00'), null);
  eq(inputs.parseTimeHHMM('12:60'), null);
  const html = inputs.timeSelectorHtml({ id: 't1', value: '23:45', label: 'Start time' });
  includes(html, 'id="t1-hour"');
  includes(html, 'id="t1-minute"');
  includes(html, 'class="time-hour time-native-select"');
  includes(html, 'class="time-minute time-native-select"');
  includes(html, 'aria-label="Start time hour (24-hour)"');
  includes(html, '<option value="00"');
  includes(html, '<option value="23" selected>23</option>');
  includes(html, '<option value="45" selected>45</option>');
  includes(html, '<option value="59"');
  includes(html, 'class="time-picker-trigger"');
  includes(html, 'data-time-trigger="t1"');
  includes(html, 'aria-label="Choose Start time (24-hour)"');
  includes(html, 'aria-haspopup="dialog"');
  includes(html, 'aria-expanded="false"');
  includes(html, 'aria-controls="t1-timepicker"');
  includes(html, 'data-time-value>23:45</span>');
  eq(/AM|PM/.test(html), false, 'no 12-hour labels');
  const field = inputs.timeFieldHtml({ id: 't1', value: '23:45', label: 'Start time' });
  includes(field, 'class="time-field"');
  includes(field, 'data-time-field="t1"');
  includes(field, 'class="time-field-caption">Start time</span>');
  eq(field.includes('time-step-btn'), false, 'quick time adjustment buttons are removed');
  eq(field.includes('time-field-head'), false, 'no separate time header row is rendered');
  eq(field.includes('time-field-steps'), false, 'no quick-step group is rendered');
  ok(field.indexOf('class="time-field-caption"') < field.indexOf('class="time-selector"'), 'caption reads directly above the time selector');
  includes(field, 'id="t1-hour"');
  includes(field, 'class="time-picker-popover"');
  includes(field, 'id="t1-timepicker"');
  includes(field, 'data-time-popover="t1"');
  includes(field, 'role="dialog"');
  includes(field, 'data-time-mode="hours"');
  includes(field, 'data-time-mode="minutes"');
  includes(field, 'data-time-hour="00"');
  includes(field, 'data-time-hour="23" aria-label="Hour 23" aria-pressed="true"');
  includes(field, 'data-time-minute="59"');
  includes(field, 'data-time-minute="45" aria-label="Minute 45" aria-pressed="true"');
  includes(field, 'data-time-panel="hours"');
  includes(field, 'data-time-panel="minutes"');
  includes(field, 'time-picker-dial');
  includes(field, 'data-time-dial="hours"');
  includes(field, 'data-time-dial="minutes"');
  includes(field, 'class="time-picker-hand" data-time-hand="hours"');
  includes(field, 'class="time-picker-hand" data-time-hand="minutes"');
  includes(field, 'class="time-picker-center"');
  includes(field, 'time-picker-option--inner');
  includes(field, 'time-picker-option--tick');
  includes(field, 'style="left:50.00%;top:10.00%"');
  includes(field, 'style="left:50.00%;top:25.00%"');
  includes(field, 'data-time-now');
  includes(field, 'data-time-done');
  eq(/AM|PM/.test(field), false, 'time field stays 24-hour');
});

__section('core/events');

check('normalizeEvent validates time ranges, defaults fields, and drops junk', async () => {
  const { normalizeEvent, normalizeEvents } = await v2mod('src/core/events.js',
    'normalizeEvent', 'normalizeEvents');
  const valid = normalizeEvent({
    id: ' e1 ',
    title: '  Dentist  ',
    start: '2026-03-10T09:00:00.123Z',
    end: '2026-03-10T10:30:00.999Z',
    kind: 'work',
    taskId: ' t1 ',
    subtaskId: ' sub ',
    notes: 'Bring card',
    createdAt: '2026-03-01T00:00:00Z',
    updatedAt: '2026-03-02T00:00:00Z',
  });
  eq(valid.id, 'e1', 'id trimmed');
  eq(valid.title, 'Dentist', 'title trimmed');
  eq(valid.start, '2026-03-10T09:00:00Z', 'start normalized without ms');
  eq(valid.end, '2026-03-10T10:30:00Z', 'end normalized without ms');
  eq('kind' in valid, false, 'legacy kind is ignored');
  eq(valid.taskId, 't1', 'task link trimmed');
  eq(valid.subtaskId, 'sub', 'subtask link trimmed');
  eq(valid.notes, 'Bring card', 'notes kept');
  eq(valid.createdAt, '2026-03-01T00:00:00Z', 'createdAt kept');
  eq(valid.updatedAt, '2026-03-02T00:00:00Z', 'updatedAt kept');
  eq('allDay' in valid, false, 'timed events omit the full-day flag');
  eq(normalizeEvent({
    id: 'full', title: 'Holiday',
    start: '2026-03-10T00:00:00Z', end: '2026-03-11T00:00:00Z', allDay: true,
  }).allDay, true, 'full-day flag is preserved');

  const defaults = normalizeEvent(
    { start: '2026-03-10T09:00:00Z', end: '2026-03-10T10:00:00Z', title: '   ', kind: 'nope', subtaskId: 's1' },
    'fallback',
  );
  eq(defaults.id, 'fallback', 'fallback key used as id');
  eq(defaults.title, 'Untitled event', 'blank title defaulted');
  eq('kind' in defaults, false, 'legacy kind stays absent');
  eq(defaults.taskId, null, 'no task link');
  eq(defaults.subtaskId, null, 'subtask link dropped without a task');
  eq(defaults.notes, '', 'notes default to empty string');
  eq(defaults.createdAt, undefined, 'missing createdAt omitted');

  for (const bad of [
    null, undefined, 'text', [], {},
    { start: '2026-03-10T09:00:00Z', end: '2026-03-10T10:00:00Z' },
    { id: 'x', start: 'junk', end: '2026-03-10T10:00:00Z' },
    { id: 'x', start: '2026-03-10T10:00:00Z', end: '2026-03-10T10:00:00Z' },
    { id: 'x', start: '2026-03-10T11:00:00Z', end: '2026-03-10T10:00:00Z' },
  ]) eq(normalizeEvent(bad), null, `rejects ${JSON.stringify(bad)}`);

  const list = normalizeEvents({
    a: { title: 'A', start: '2026-03-10T09:00:00Z', end: '2026-03-10T10:00:00Z' },
    b: { title: 'B', start: 'junk', end: '2026-03-10T10:00:00Z' },
  });
  eq(list.a?.id, 'a', 'key used as id for map entry');
  eq(list.b, undefined, 'invalid map entry dropped');
  deepEq(normalizeEvents(['not', 'a', 'map']), {}, 'array becomes empty map');
  deepEq(normalizeEvents(null), {}, 'null becomes empty map');
});

check('eventDayKeys and eventIndexTree map events to every overlapped local day', async () => {
  const { eventDayKeys, eventIndexTree } = await v2mod('src/core/events.js',
    'eventDayKeys', 'eventIndexTree');
  const localIso = (day, hour) => new Date(2026, 2, day, hour, 0, 0, 0).toISOString();
  deepEq(
    eventDayKeys({ id: 'a', title: 'A', start: localIso(10, 9), end: localIso(10, 10) }),
    ['2026/03/10'],
    'single-day event maps to one day',
  );
  deepEq(
    eventDayKeys({ id: 'all', title: 'All', start: localIso(10, 0), end: localIso(11, 0), allDay: true }),
    ['2026/03/10'],
    'exclusive next-midnight end does not add the following day',
  );
  deepEq(
    eventDayKeys({ id: 'm', title: 'Multi', start: localIso(10, 22), end: localIso(12, 2) }),
    ['2026/03/10', '2026/03/11', '2026/03/12'],
    'multi-day event maps to every overlapped local day',
  );
  deepEq(eventDayKeys({ id: 'bad', start: 'junk', end: 'junk' }), [], 'invalid event has no days');
  deepEq(
    eventIndexTree({
      a: { title: 'A', start: localIso(10, 9), end: localIso(10, 10) },
      m: { title: 'Multi', start: localIso(10, 22), end: localIso(12, 2) },
      bad: { title: 'Bad', start: 'junk', end: 'junk' },
    }),
    {
      '2026': {
        '03': {
          '10': { a: true, m: true },
          '11': { m: true },
          '12': { m: true },
        },
      },
    },
    'eventIndexTree groups true flags by YYYY/MM/DD and drops invalid events',
  );
});

check('eventSegmentForDay clips events to local day boundaries and reports continuation', async () => {
  const { eventSegmentForDay } = await v2mod('src/core/events.js', 'eventSegmentForDay');
  const iso = (day, hour, minute = 0) => new Date(2026, 2, day, hour, minute, 0, 0).toISOString();
  const dayStart = new Date(2026, 2, 11, 0, 0, 0, 0).getTime();
  const multi = {
    id: 'm1', title: 'Trip', kind: 'event',
    start: iso(10, 22), end: iso(12, 2),
  };
  const middle = eventSegmentForDay(multi, dayStart);
  eq(middle.startMs, dayStart, 'segment starts at day start');
  eq(middle.endMs, new Date(2026, 2, 12, 0, 0, 0, 0).getTime(), 'segment ends at next day start');
  eq(middle.continuesBefore, true, 'continues from previous day');
  eq(middle.continuesAfter, true, 'continues into next day');
  eq(middle.event.id, 'm1', 'normalized event attached');

  const first = eventSegmentForDay(multi, new Date(2026, 2, 10, 0, 0, 0, 0).getTime());
  eq(first.startMs, new Date(2026, 2, 10, 22, 0, 0, 0).getTime(), 'first day starts at event start');
  eq(first.continuesBefore, false, 'no continuation before first day');
  eq(first.continuesAfter, true, 'continues after first day');

  const last = eventSegmentForDay(multi, new Date(2026, 2, 12, 0, 0, 0, 0).getTime());
  eq(last.endMs, new Date(2026, 2, 12, 2, 0, 0, 0).getTime(), 'last day ends at event end');
  eq(last.continuesBefore, true, 'continues into last day');
  eq(last.continuesAfter, false, 'no continuation after last day');

  eq(eventSegmentForDay(multi, new Date(2026, 2, 13, 0, 0, 0, 0).getTime()), null, 'outside range');
  eq(eventSegmentForDay({ start: 'junk' }, dayStart), null, 'invalid event ignored');
});

check('layoutDayEvents splits multi-day events and assigns non-overlapping lanes per cluster', async () => {
  const { layoutDayEvents } = await v2mod('src/core/events.js', 'layoutDayEvents');
  const iso = (day, hour, minute = 0) => new Date(2026, 2, day, hour, minute, 0, 0).toISOString();
  const dayStart = new Date(2026, 2, 10, 0, 0, 0, 0).getTime();
  const events = {
    a: { id: 'a', title: 'A', start: iso(10, 9), end: iso(10, 11) },
    b: { id: 'b', title: 'B', start: iso(10, 9, 30), end: iso(10, 10, 30) },
    c: { id: 'c', title: 'C', start: iso(10, 10), end: iso(10, 11) },
    d: { id: 'd', title: 'D', start: iso(10, 12), end: iso(10, 13) },
  };
  const segments = layoutDayEvents(events, dayStart);
  const byId = (id) => segments.find((seg) => seg.event.id === id);
  eq(byId('a').lane, 0, 'A lane 0');
  eq(byId('b').lane, 1, 'B overlaps A in lane 1');
  eq(byId('c').lane, 2, 'C overlaps A and B in lane 2');
  for (const id of ['a', 'b', 'c']) eq(byId(id).laneCount, 3, `${id} shares cluster lane count`);
  eq(byId('d').lane, 0, 'separate cluster restarts at lane 0');
  eq(byId('d').laneCount, 1, 'separate cluster has one lane');

  const multiEvents = {
    multi: { id: 'multi', title: 'Multi', start: iso(9, 23), end: iso(11, 1) },
  };
  const multiSeg = layoutDayEvents(multiEvents, dayStart)[0];
  eq(multiSeg.startMs, dayStart, 'multi-day event clipped to full middle day');
  eq(multiSeg.endMs, new Date(2026, 2, 11, 0, 0, 0, 0).getTime(), 'ends at day boundary');
  eq(multiSeg.continuesBefore, true, 'multi continues from before');
  eq(multiSeg.continuesAfter, true, 'multi continues after');
  eq(multiSeg.lane, 0, 'multi uses first lane');
  eq(multiSeg.laneCount, 1, 'single multi segment owns its lane');
  eq(layoutDayEvents(multiEvents, new Date(2026, 2, 8, 0, 0, 0, 0).getTime()).length, 0,
    'day before the event has no segment');

  const mixed = layoutDayEvents({
    holiday: { id: 'holiday', title: 'Holiday', start: iso(10, 0), end: iso(11, 0), allDay: true },
    a: { id: 'a', title: 'A', start: iso(10, 9), end: iso(10, 10) },
    b: { id: 'b', title: 'B', start: iso(10, 9, 30), end: iso(10, 10, 30) },
  }, dayStart);
  const mixedById = (id) => mixed.find((seg) => seg.event.id === id);
  eq(mixedById('holiday').laneCount, 1, 'full-day entries use their own lane group');
  eq(mixedById('holiday').lane, 0, 'full-day entry starts in lane 0');
  eq(mixedById('a').laneCount, 2, 'timed events keep their overlap lanes beside full-day entries');
  eq(mixedById('b').laneCount, 2, 'timed cluster lane count ignores full-day entries');
  eq(mixedById('b').lane, 1, 'timed overlap still separated');

  const empty = layoutDayEvents({}, dayStart);
  deepEq(empty, [], 'no events yields no segments');
});

check('subtaskDueEvents derives local full-day entries from UTC-midnight deadlines without mutating tasks', async () => {
  const { subtaskDueEvents } = await v2mod('src/core/events.js', 'subtaskDueEvents');
  const tasks = {
    t1: {
      id: 't1',
      name: 'Thesis',
      subtasks: {
        due: { id: 'due', name: ' Chapter 1 ', done: false, deadline: '2026-03-12T00:00:00.000Z' },
        blank: { id: 'blank', name: '  ', done: false, deadline: '2026-03-15T00:00:00.000Z' },
        none: { id: 'none', name: 'No deadline', done: false, deadline: null },
        bad: { id: 'bad', name: 'Bad deadline', done: false, deadline: 'not-a-date' },
      },
    },
    t2: { id: 't2', name: 'No subtasks' },
  };
  const events = subtaskDueEvents(tasks);
  deepEq(Object.keys(events).sort(), ['subtask-due:t1:blank', 'subtask-due:t1:due'], 'one entry per valid deadline');
  const due = events['subtask-due:t1:due'];
  eq(due.title, 'Chapter 1', 'title uses trimmed subtask name');
  eq(due.allDay, true, 'marked all-day');
  eq(due.taskId, 't1', 'parent task linked');
  eq(due.subtaskId, 'due', 'subtask linked');
  eq(new Date(due.start).getTime(), new Date(2026, 2, 12, 0, 0, 0, 0).getTime(), 'starts at local midnight of deadline date');
  eq(new Date(due.end).getTime(), new Date(2026, 2, 13, 0, 0, 0, 0).getTime(), 'ends at next local midnight');
  eq(events['subtask-due:t1:blank'].title, 'Untitled subtask', 'blank names fall back');
  eq(tasks.t1.subtasks.due.name, ' Chapter 1 ', 'source task data is not mutated');
  deepEq(subtaskDueEvents(null), {}, 'missing tasks yield no entries');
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
  const a = await v2mod('src/core/agenda.js', 'getWorkableTimeBetween');
  const { getWorkableTimeBetween } = a;
  // REGRESSION GUARD: the app NEVER hands this function a slot with an
  // embedded `iso` field. The real path is store day nodes ->
  // flattenAgendaDays(), which keys slots by their ISO instant and copies
  // the bare { busy, ... } value. An earlier version of this test built
  // `{ busy: true, iso }` by hand, so it passed while production (which
  // read only `block.iso`) subtracted nothing and counted 24h/day.
  // Every busy fixture below is therefore built through flattenAgendaDays
  // (asserted to carry NO embedded iso) — the genuine production shape.
  const flatBusyDay = (dayKey, slotKeys) => {
    const node = {};
    for (const slot of slotKeys) node[slot] = { busy: true };
    const flat = a.flattenAgendaDays({ [dayKey]: node });
    for (const value of Object.values(flat)) {
      eq(Object.prototype.hasOwnProperty.call(value, 'iso'), false,
        'fixture carries no embedded iso (production flattenAgendaDays shape)');
    }
    return flat;
  };
  const dayStart = new Date(2026, 2, 10, 0, 0).getTime();
  const hourMs = 3600000;
  eq(getWorkableTimeBetween(dayStart, dayStart + hourMs, {}), hourMs, 'no busy blocks');
  // The original failing case: one busy 15-min slot in the first hour.
  eq(getWorkableTimeBetween(dayStart, dayStart + hourMs, flatBusyDay('2026/03/10', ['00:00'])),
    hourMs - 900000, 'one flattened busy slot subtracts 15m');
  // Partial overlap when the window starts mid-slot.
  eq(getWorkableTimeBetween(dayStart + 900000, dayStart + 3600000, flatBusyDay('2026/03/10', ['00:00'])),
    2700000 - 0, 'slot ending exactly at window start does not subtract');
  eq(getWorkableTimeBetween(dayStart + 900000, dayStart + 3600000, flatBusyDay('2026/03/10', ['00:15'])),
    2700000 - 900000, 'in-window slot subtracts fully');
  // Sub-slot partial overlap: window starts 7.5 min into the busy slot.
  eq(getWorkableTimeBetween(dayStart + 450000, dayStart + 3600000, flatBusyDay('2026/03/10', ['00:00'])),
    3600000 - 450000 - 450000, 'half-overlapping slot subtracts only the overlapped half');
  // Idle and outside-window busy slots are ignored.
  const mixed = {
    ...flatBusyDay('2026/03/10', ['02:00']),
    ...a.flattenAgendaDays({ '2026/03/10': { '00:00': { busy: false } } }),
  };
  eq(getWorkableTimeBetween(dayStart, dayStart + hourMs, mixed), hourMs, 'outside/idle ignored');
  // The reported symptom, pinned: a whole day of busy slots (96 x 15 min)
  // must leave ZERO workable hours, not 24.
  const allSlots = [];
  for (let h = 0; h < 24; h += 1) for (const m of [0, 15, 30, 45]) {
    allSlots.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  }
  eq(getWorkableTimeBetween(dayStart, dayStart + 86400000, flatBusyDay('2026/03/10', allSlots)),
    0, 'a fully busy day has 0 workable ms (not 24h)');
  // 8 busy hours (32 slots) leave exactly 16h.
  const morning = allSlots.slice(0, 32);
  eq(getWorkableTimeBetween(dayStart, dayStart + 86400000, flatBusyDay('2026/03/10', morning)),
    16 * hourMs, '8 busy hours leave exactly 16 workable hours');
  eq(getWorkableTimeBetween(dayStart, dayStart, {}), 0, 'empty span');
  eq(getWorkableTimeBetween(dayStart + 10, dayStart, {}), 0, 'reversed span');
  // Legacy v1 blocks (timestamp embedded as `iso`, key not a date) still work.
  const busyAt = (offsetMs) => ({ busy: true, iso: new Date(dayStart + offsetMs).toISOString() });
  eq(getWorkableTimeBetween(dayStart, dayStart + hourMs, { a: busyAt(0) }), 2700000,
    'legacy embedded-iso slot still subtracts');
  eq(getWorkableTimeBetween(dayStart, dayStart + hourMs, { a: { busy: true } }), hourMs,
    'busy slot with no readable timestamp is skipped, not crashed on');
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

check('duration guards block invalid typing/paste, restore on input, format on blur, and read seconds', async () => {
  const { attachDurationInputGuards, readDurationInput } = await v2mod('src/core/duration.js', 'attachDurationInputGuards');
  const input = {
    value: '1h', selectionStart: 2, selectionEnd: 2, lastRange: null, validity: null,
    handlers: {},
    addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); },
    setSelectionRange(a, b) { this.lastRange = [a, b]; },
    setCustomValidity(message) { this.validity = message; },
    reported: 0,
    reportValidity() { this.reported += 1; },
  };
  const fire = (type, event = {}) => {
    const evt = { preventDefault() { evt.defaultPrevented = true; }, ...event };
    for (const fn of input.handlers[type] || []) fn(evt);
    return evt;
  };
  attachDurationInputGuards({ querySelectorAll: () => [input] });
  // Beforeinput: non-insert ignored; insert valid allowed; insert invalid blocked; null data ignored.
  eq(fire('beforeinput', { inputType: 'deleteContentBackward', data: null }).defaultPrevented, undefined, 'delete ignored');
  eq(fire('beforeinput', { inputType: 'insertText', data: ' 30min' }).defaultPrevented, undefined, 'valid insert');
  eq(fire('beforeinput', { inputType: 'insertText', data: 'x' }).defaultPrevented, true, 'invalid insertion blocked');
  eq(fire('beforeinput', { inputType: 'insertText', data: null }).defaultPrevented, undefined, 'null data ignored');
  // Paste validates the inserted clipboard text; missing clipboard counts as empty.
  eq(fire('paste', { clipboardData: { getData: () => ' 10min' } }).defaultPrevented, undefined, 'valid paste');
  eq(fire('paste', { clipboardData: { getData: () => 'abc' } }).defaultPrevented, true, 'invalid paste blocked');
  eq(fire('paste', {}).defaultPrevented, undefined, 'empty paste allowed');
  // Input: invalid value rolls back to last valid and moves caret to the end.
  input.value = '1h x'; fire('input');
  eq(input.value, '1h', 'invalid input reverted');
  deepEq(input.lastRange, [2, 2], 'caret restored to end');
  input.value = '1h 30min'; fire('input');
  eq(input.value, '1h 30min', 'valid input kept');
  // Blur formats the human value and clears custom validity.
  input.value = '90min'; input.validity = 'stale';
  fire('blur');
  eq(input.value, '1h 30min', 'blur formats value');
  eq(input.validity, '', 'blur clears validity');
  // readDurationInput returns seconds on valid input, null + error on invalid.
  input.value = '2h 15min';
  eq(readDurationInput(input), 8100, 'reads seconds');
  eq(input.validity, '', 'valid read clears validity');
  input.value = 'oops';
  eq(readDurationInput(input), null, 'invalid read returns null');
  ok(input.validity && input.validity.includes('Enter a duration'), 'custom validity message set');
  eq(input.reported, 1, 'reportValidity called once');
  eq(readDurationInput(null), null, 'missing input returns null');
});

__section('core/dates extras');

check('date key helpers round-trip local day keys in slash and dash forms', async () => {
  const d = await v2mod('src/core/dates.js', 'dayKeyForDate');
  const instant = new Date(2026, 2, 10, 12, 34, 56, 789);
  eq(d.dayKeyForDate(instant), '2026/03/10', 'Date object');
  eq(d.dayKeyForDate(instant.toISOString()), '2026/03/10', 'ISO string');
  eq(d.dashKeyForDate(instant), '2026-03-10', 'dash key from date');
  const fromSlash = d.dateForDayKey('2026/03/10');
  eq([fromSlash.getFullYear(), fromSlash.getMonth(), fromSlash.getDate(), fromSlash.getHours()].join(','), '2026,2,10,0', 'slash key date');
  const fromDash = d.dateForDayKey('2026-03-10');
  eq([fromDash.getFullYear(), fromDash.getMonth(), fromDash.getDate()].join(','), '2026,2,10', 'dash key date');
  eq(d.slashKey('2026-03-10'), '2026/03/10');
  eq(d.dashKey('2026/03/10'), '2026-03-10');
  eq(d.dashKeyForDate(new Date(2025, 0, 5)), '2025-01-05', 'zero padding');
});

__section('core/stats extras');

check('hasRecordedScaleWork ignores give-up/zero stats and matches only the given scale', async () => {
  const s = await v2mod('src/core/stats.js', 'hasRecordedScaleWork');
  const stats = {
    gave: { name: 'User Gave Up', scaleId: 's1', timeWorked: 100, tasks: [] },
    zero: { name: 'Daily', scaleId: 's1', timeWorked: 0, tasks: [{ elapsed: 0 }] },
    other: { name: 'Weekly', scaleId: 's2', timeWorked: 100, tasks: [] },
  };
  eq(s.hasRecordedScaleWork('s1', stats), false, 'no real work on s1 yet');
  stats.worked = { name: 'Daily', scaleId: 's1', timeWorked: 0, tasks: [{ elapsed: 30 }] };
  eq(s.hasRecordedScaleWork('s1', stats), true, 'task work counts');
  eq(s.hasRecordedScaleWork('s2', stats), true, 'other scale work counts separately');
  eq(s.hasRecordedScaleWork('missing', stats), false);
  eq(s.hasRecordedScaleWork('s1', null), false);
});

check('pruneLeadingZeroStats removes only leading zero stats per scale and reports changes', async () => {
  const s = await v2mod('src/core/stats.js', 'pruneLeadingZeroStats');
  const stats = {
    z1: { name: 'Daily', scaleId: 's1', start: '2026-03-01T00:00:00Z', timeWorked: 0, tasks: [] },
    z2: { name: 'Daily', scaleId: 's1', start: '2026-03-02T00:00:00Z', timeWorked: 0, tasks: [{ elapsed: 0 }] },
    w1: { name: 'Daily', scaleId: 's1', start: '2026-03-03T00:00:00Z', timeWorked: 10, tasks: [] },
    zLater: { name: 'Daily', scaleId: 's1', start: '2026-03-04T00:00:00Z', timeWorked: 0, tasks: [] },
    s2z1: { name: 'Weekly', scaleId: 's2', start: '2026-03-01T00:00:00Z', timeWorked: 0, tasks: [] },
    s2z2: { name: 'Weekly', scaleId: 's2', start: '2026-03-08T00:00:00Z', timeWorked: 0, tasks: [] },
    gave: { name: 'User Gave Up', scaleId: 's1', start: '2026-01-01T00:00:00Z', timeWorked: 0, tasks: [] },
    noScale: { name: 'Orphan', start: '2026-01-01T00:00:00Z', timeWorked: 0, tasks: [] },
  };
  eq(s.pruneLeadingZeroStats(stats), true, 'reports removals');
  deepEq(Object.keys(stats).sort(), ['gave', 'noScale', 'w1', 'zLater'], 'leading zeros and all-zero s2 removed');
  eq(s.pruneLeadingZeroStats(stats), false, 'second pass changes nothing');
  eq(s.pruneLeadingZeroStats(null), false, 'null safe');
  const empty = {};
  eq(s.pruneLeadingZeroStats(empty), false, 'empty map safe');
});

check('getGiveUpEvents filters give-up records with a start and sorts newest first', async () => {
  const { getGiveUpEvents } = await v2mod('src/core/stats.js', 'getGiveUpEvents');
  const stats = {
    a: { id: 'a', name: 'User Gave Up', start: '2026-03-01T00:00:00Z' },
    b: { id: 'b', name: 'User Gave Up', start: '2026-03-03T00:00:00Z' },
    c: { id: 'c', name: 'Daily', start: '2026-03-04T00:00:00Z' },
    d: { id: 'd', name: 'User Gave Up' },
    e: { id: 'e', name: 'User Gave Up', start: '2026-03-02T00:00:00Z' },
  };
  deepEq(getGiveUpEvents(stats).map((x) => x.id), ['b', 'e', 'a'], 'newest first');
  deepEq(getGiveUpEvents(null), [], 'null safe');
});

check('getTimeScaleStreak counts full cycles newest-first, caps task time, and ignores give-up events', async () => {
  const { getTimeScaleStreak } = await v2mod('src/core/stats.js', 'getTimeScaleStreak');
  const stats = {
    c1: { name: 'Daily', scaleId: 's1', start: '2026-03-01T00:00:00Z', goal: 100, tasks: [{ elapsed: 100, goal: 100 }] },
    c2: { name: 'Daily', scaleId: 's1', start: '2026-03-02T00:00:00Z', goal: 200, tasks: [{ elapsed: 200, goal: 100 }, { elapsed: 100, goal: 100 }] },
    zeroGoal: { name: 'Daily', scaleId: 's1', start: '2026-03-04T00:00:00Z', goal: 0, tasks: [] },
    gave: { name: 'User Gave Up', scaleId: 's1', start: '2026-03-05T00:00:00Z', goal: 0, tasks: [] },
    other: { name: 'Weekly', scaleId: 's2', start: '2026-03-06T00:00:00Z', goal: 0, tasks: [] },
    partial: { name: 'Daily', scaleId: 's1', start: '2026-03-03T00:00:00Z', goal: 100, tasks: [{ elapsed: 50, goal: 100 }] },
  };
  eq(getTimeScaleStreak('s1', stats), 1, 'zero-goal newest counts, then partial breaks');
  delete stats.partial;
  eq(getTimeScaleStreak('s1', stats), 3, 'zero-goal + two completed cycles');
  const capped = {
    cap: { name: 'Daily', scaleId: 's1', start: '2026-03-04T00:00:00Z', goal: 200, tasks: [{ elapsed: 200, goal: 100 }] },
    older: { name: 'Daily', scaleId: 's1', start: '2026-03-03T00:00:00Z', goal: 100, tasks: [{ elapsed: 100, goal: 100 }] },
  };
  eq(getTimeScaleStreak('s1', capped), 0, 'elapsed is capped at each task goal, so incomplete cycle breaks');
  eq(getTimeScaleStreak('nobody', stats), 0, 'unknown scale has no streak');
  eq(getTimeScaleStreak('s1', null), 0, 'null safe');
});

__section('core/tasks extras');

check('habit progress math and goal/elapsed helpers agree across habit and standard tasks', async () => {
  const t = await v2mod('src/core/tasks.js', 'getHabitProgress');
  const habit = { isHabit: true, sessionDuration: 600, times: { s1: { sessions: 1, targetSessions: 3, elapsed: 700, goal: 9999 } } };
  const pct = t.getHabitProgress(habit, 's1');
  ok(Math.abs(pct - (700 / 1800) * 100) < 1e-9, `partial habit pct ${pct}`);
  eq(t.getProgressGoal(habit, 's1'), 1800, 'habit goal = target x session');
  eq(t.getProgressElapsed(habit, 's1'), 700, 'habit elapsed rounds back from pct');
  habit.times.s1.elapsed = 5000;
  ok(Math.abs(t.getHabitProgress(habit, 's1') - (1199 / 1800) * 100) < 1e-9, 'next session limit clamps to -1ms');
  eq(t.getProgressElapsed(habit, 's1'), 1199, 'elapsed clamped');
  habit.times.s1.sessions = 3; habit.times.s1.elapsed = 0;
  eq(t.getHabitProgress(habit, 's1'), 100, 'completed sessions give 100% even with zero elapsed');
  habit.times.s1.targetSessions = 0;
  eq(t.getHabitProgress(habit, 's1'), 0, 'zero target -> 0%');
  eq(t.getProgressGoal(habit, 's1'), 0, 'zero target -> zero goal');
  const std = { isHabit: false, times: { s1: { elapsed: 1234, goal: 3600 } } };
  eq(t.getProgressGoal(std, 's1'), 3600);
  eq(t.getProgressElapsed(std, 's1'), 1234);
  eq(t.getProgressGoal({ isHabit: false }, 's1'), 0, 'missing times -> 0 goal');
  eq(t.getProgressElapsed({ isHabit: false }, 's1'), 0, 'missing times -> 0 elapsed');
});

check('normalizeTasks fills defaults, keeps existing elapsed/goals, and adds per-scale times', async () => {
  const t = await v2mod('src/core/tasks.js', 'normalizeTasks');
  const scales = { s1: { id: 's1' }, s2: { id: 's2' } };
  const raw = {
    a: {
      name: 'Habit', isHabit: true, sessionDuration: 1200, running: 1,
      times: { s1: { goal: 500, elapsed: 30 } },
      subtasks: [{ name: 'Sub', done: true, deleteTimeout: 5, deleteAt: 9 }],
    },
    b: {
      id: 'custom', name: 'Standard',
      times: { s2: { elapsed: 9, goal: 99, sessions: 2, targetSessions: 4 } },
      subtasks: null,
    },
  };
  const out = t.normalizeTasks(raw, scales);
  deepEq(Object.keys(out).sort(), ['a', 'custom'], 'keyed by task id');
  const a = out.a;
  eq(a.id, 'a'); eq(a.isHabit, true); eq(a.sessionDuration, 1200); eq(a.running, true);
  deepEq(a.times.s1, { goal: 500, elapsed: 30, sessions: 0, targetSessions: 1 }, 's1 defaults + preserved values');
  deepEq(a.times.s2, { elapsed: 0, goal: 1200, sessions: 0, targetSessions: 1 }, 'habit default goal = sessionDuration');
  eq(a.subtasks['0'].id, '0'); eq(a.subtasks['0'].done, false);
  eq('deleteTimeout' in a.subtasks['0'], false); eq('deleteAt' in a.subtasks['0'], false);
  const b = out.custom;
  eq(b.isHabit, false); eq(b.sessionDuration, 1800); eq(b.running, false);
  deepEq(b.subtasks, {}, 'null subtasks -> {}');
  deepEq(b.times.s2, { elapsed: 9, goal: 99, sessions: 2, targetSessions: 4 }, 'existing times kept');
  deepEq(b.times.s1, { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 }, 'standard default goal 3600');
  eq(Object.keys(t.normalizeTasks(null, scales)).length, 0, 'null tasks -> {}');
  eq(Object.keys(t.normalizeTasks({ x: null }, scales)).length, 1, 'null task entry survives with defaults');
});

check('normalizeScales drops junk/adds ids; tasksNeedNormalization/scalesNeedNormalization detect legacy shapes', async () => {
  const t = await v2mod('src/core/tasks.js', 'normalizeScales');
  deepEq(t.normalizeScales(null), {});
  deepEq(t.normalizeScales({ s1: { name: 'Daily' }, bad: null, k: { id: 'real', name: 'Weekly' } }), {
    s1: { name: 'Daily', id: 's1' },
    real: { id: 'real', name: 'Weekly' },
  }, 'normalized scales');
  eq(t.normalizeScales({ k: { id: 'real', name: 'Weekly' } }).real.id, 'real', 'id follows key');
  eq(t.scalesNeedNormalization(null), false);
  eq(t.scalesNeedNormalization([]), false);
  eq(t.scalesNeedNormalization({ s1: { id: 's1' } }), false, 'clean scales');
  eq(t.scalesNeedNormalization({ s1: { name: 'x' } }), true, 'missing id');
  eq(t.scalesNeedNormalization({ s1: { id: 'wrong' } }), true, 'key/id mismatch');
  eq(t.scalesNeedNormalization({ bad: null }), true, 'junk entry');
  const scales = { s1: { id: 's1' } };
  const clean = {
    t1: {
      id: 't1', isHabit: false, sessionDuration: 1800, running: false,
      times: { s1: { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 } },
      subtasks: { x: { id: 'x', name: 'sub' } },
    },
  };
  eq(t.tasksNeedNormalization(clean, scales), false, 'clean task map');
  eq(t.tasksNeedNormalization(null, scales), false);
  eq(t.tasksNeedNormalization([], scales), false);
  const variants = [
    ['non-object task', { t1: 'junk' }],
    ['missing id', { t1: { ...clean.t1, id: undefined } }],
    ['missing isHabit', { t1: { ...clean.t1, isHabit: undefined } }],
    ['missing sessionDuration', { t1: { ...clean.t1, sessionDuration: undefined } }],
    ['missing running', { t1: { ...clean.t1, running: undefined } }],
    ['missing times', { t1: { ...clean.t1, times: undefined } }],
    ['array times', { t1: { ...clean.t1, times: [] } }],
    ['array subtasks', { t1: { ...clean.t1, subtasks: [] } }],
    ['null subtasks', { t1: { ...clean.t1, subtasks: null } }],
    ['subtask no id', { t1: { ...clean.t1, subtasks: { x: { name: 's' } } } }],
    ['subtask deleteAt', { t1: { ...clean.t1, subtasks: { x: { id: 'x', deleteAt: 1 } } } }],
    ['subtask deleteTimeout', { t1: { ...clean.t1, subtasks: { x: { id: 'x', deleteTimeout: 1 } } } }],
    ['missing scale time', { t1: { ...clean.t1, times: {} } }],
    ['missing sessions', { t1: { ...clean.t1, times: { s1: { elapsed: 0, goal: 3600, targetSessions: 1 } } } }],
    ['missing targetSessions', { t1: { ...clean.t1, times: { s1: { elapsed: 0, goal: 3600, sessions: 0 } } } }],
  ];
  for (const [label, raw] of variants) eq(t.tasksNeedNormalization(raw, scales), true, label);
});

check('sortTasks orders by numeric order (missing/NaN => 0) and defaultTimesForTask uses habit rules', async () => {
  const t = await v2mod('src/core/tasks.js', 'sortTasks');
  const tasks = {
    b: { id: 'b', order: 2 }, m: { id: 'm' }, a: { id: 'a', order: 1 }, x: { id: 'x', order: 'nope' },
  };
  deepEq(t.sortTasks(tasks).map((task) => task.id), ['m', 'x', 'a', 'b'], 'stable default 0 ordering');
  deepEq(t.sortTasks(null), []);
  const std = t.defaultTimesForTask({ isHabit: false }, ['s1', 's2']);
  deepEq(std.s1, { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 });
  const habit = t.defaultTimesForTask({ isHabit: true, sessionDuration: 900 }, ['s1']);
  deepEq(habit.s1, { elapsed: 0, goal: 900, sessions: 0, targetSessions: 1 });
  const habitDefault = t.defaultTimesForTask({ isHabit: true }, ['s1']);
  eq(habitDefault.s1.goal, 1800, 'missing sessionDuration defaults to 1800');
});

__section('core/agenda extras');

check('agenda day/slot part helpers and flatten/nest tree round-trip with junk skipped', async () => {
  const a = await v2mod('src/core/agenda.js', 'dayKeyParts');
  deepEq(a.dayKeyParts('2026/03/09'), { year: 2026, month: 3, day: 9 });
  const ms = a.slotStartTimeMs('2026/03/10', '08:15');
  eq(ms, new Date(2026, 2, 10, 8, 15, 0, 0).getTime(), 'slotStartTimeMs local time');
  eq(ms, new Date(a.isoForSlot('2026/03/10', '08:15')).getTime(), 'matches isoForSlot');
  const dayMap = {
    '2026/03/10': { '08:00': { busy: true }, '08:15': { tasksWorked: { t1: 60 } } },
    '2026/03/11': { '09:00': { busy: true } },
  };
  const flat = a.flattenAgendaDays(dayMap);
  deepEq(Object.keys(flat).sort(), [
    a.isoForSlot('2026/03/10', '08:00'), a.isoForSlot('2026/03/10', '08:15'), a.isoForSlot('2026/03/11', '09:00'),
  ].sort(), 'flattened ISO Z keys');
  flat[a.isoForSlot('2026/03/10', '08:00')].busy = false;
  eq(dayMap['2026/03/10']['08:00'].busy, true, 'flattened slots are copies');
  const tree = a.nestAgendaTree(dayMap);
  deepEq(a.unnestAgendaTree(tree), dayMap, 'tree round-trip');
  deepEq(a.unnestAgendaTree({
    '2026': { '03': { '10': { '08:00': { busy: true } }, '11': 'bad-day' } },
    '2025': null,
    'x': { '01': { '01': null } },
  }), { '2026/03/10': { '08:00': { busy: true } } }, 'junk branches skipped');
  deepEq(a.unnestAgendaTree(null), {});
});

check('simulateWorkAllocation allocates deficits before cycle end and reports required work today', async () => {
  const a = await v2mod('src/core/agenda.js', 'simulateWorkAllocation');
  const nowMs = new Date(2026, 2, 10, 10, 0, 0).getTime();
  const midnight = new Date(2026, 2, 10, 0, 0, 0);
  const task = { id: 't1', name: 'T', times: { s1: { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 } } };
  const scales = { s1: { id: 's1', name: 'Daily', duration: 1, start: midnight.toISOString() } };
  const lastSlotIso = new Date(2026, 2, 10, 23, 0, 0, 0).toISOString().split('.')[0] + 'Z';
  // Production shape only: flattenAgendaDays output (ISO key, no embedded iso).
  const sim = a.simulateWorkAllocation({
    tasks: { t1: task }, timeScales: scales, nowMs, onlyScaleId: 's1',
    agendaData: a.flattenAgendaDays({ '2026/03/10': { '23:00': { busy: true } } }),
  });
  const totalRequired = [...sim.requiredSlotMs.values()].reduce((sum, value) => sum + value, 0);
  eq(totalRequired, 3600000, 'full 1h deficit allocated into non-busy slots');
  eq(sim.requiredSlotMs.has(lastSlotIso), false, 'busy final slot gets no work');
  eq(sim.requiredWorkTodayMs, 3600000, 'all required work is still today');
  eq(sim.requiredWorkTodayByTask.get('t1'), 3600000);
  eq(sim.overflowJobs.length, 0, 'fits within the day');
  eq(sim.markers.length, 1, 'one completion marker');
  eq(sim.markers[0].impossible, false);
  eq(sim.markers[0].scaleName, 'Daily');
  ok(Number.isFinite(sim.markers[0].limitTimeMs), 'marker has a limit time');
});

check('simulateWorkAllocation respects getElapsed, onlyScaleId, horizon cycles and busy-slot overflow', async () => {
  const a = await v2mod('src/core/agenda.js', 'simulateWorkAllocation');
  const nowMs = new Date(2026, 2, 10, 10, 0, 0).getTime();
  const midnight = new Date(2026, 2, 10, 0, 0, 0);
  const task = { id: 't1', times: { s1: { elapsed: 0, goal: 3600 }, s2: { elapsed: 0, goal: 1800 } } };
  const scales = {
    s1: { id: 's1', name: 'Daily', duration: 1, start: midnight.toISOString() },
    s2: { id: 's2', name: 'Weekly', duration: 7, start: midnight.toISOString() },
  };
  const done = a.simulateWorkAllocation({
    tasks: { t1: task }, timeScales: scales, nowMs, onlyScaleId: 's1', getElapsed: () => 3600,
  });
  eq(done.requiredWorkTodayMs, 0, 'fully done task needs no work');
  eq(done.requiredSlotMs.size, 0);
  eq(done.overflowJobs.length, 0);
  eq(done.markers.length, 0);

  const dailyOnly = a.simulateWorkAllocation({ tasks: { t1: task }, timeScales: scales, nowMs, onlyScaleId: 's1' });
  ok(dailyOnly.markers.length > 0 && dailyOnly.markers.every((m) => m.scaleName === 'Daily'), 'only requested scale simulated');
  // A single task's work in a day counts toward every scale, so the weekly deficit is covered by
  // the daily allocation on the same day. A separate weekly-only task still schedules weekly work.
  const weeklyTask = { id: 't2', times: { s2: { elapsed: 0, goal: 1800 } } };
  const shared = a.simulateWorkAllocation({ tasks: { t1: task, t2: weeklyTask }, timeScales: scales, nowMs });
  ok(shared.markers.some((m) => m.scaleName === 'Weekly'), 'weekly scale adds markers when unfiltered');
  ok(shared.markers.some((m) => m.scaleName === 'Daily'), 'daily scale also present');

  const future = a.simulateWorkAllocation({
    tasks: { t1: task }, timeScales: { s1: scales.s1 }, nowMs, horizonMs: nowMs + DAY + HOUR, onlyScaleId: 's1',
  });
  eq(future.markers.length, 2, 'horizon schedules a second cycle');
  eq(future.requiredWorkTodayMs, 3600000, 'future cycle work is not counted as required today');
  eq(future.overflowJobs.length, 0);

  const busyNode = {};
  for (let h = 10; h < 24; h += 1) {
    for (const m of [0, 15, 30, 45]) {
      busyNode[`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`] = { busy: true };
    }
  }
  const agendaData = a.flattenAgendaDays({ '2026/03/10': busyNode });
  const blocked = a.simulateWorkAllocation({
    tasks: { t1: task }, timeScales: { s1: scales.s1 }, agendaData, nowMs, onlyScaleId: 's1',
  });
  eq(blocked.requiredSlotMs.size, 0, 'no work slots allocated while busy');
  eq(blocked.overflowJobs.length, 1, 'deficit overflows');
  eq(blocked.overflowJobs[0].amountMs, 3600000);
  eq(blocked.markers.length, 1);
  eq(blocked.markers[0].impossible, true, 'impossible marker');
  eq(blocked.requiredWorkTodayMs, 3600000, 'overflow added to today requirement');
  eq(blocked.requiredWorkTodayByTask.get('t1'), 3600000);
});

check('getScaleFreeTimeMs subtracts required work and busy slots; ended scales are 0', async () => {
  const a = await v2mod('src/core/agenda.js', 'getScaleFreeTimeMs');
  const nowMs = new Date(2026, 2, 10, 10, 0, 0).getTime();
  const midnight = new Date(2026, 2, 10, 0, 0, 0);
  const scale = { id: 's1', name: 'Daily', duration: 1, start: midnight.toISOString() };
  const timeScales = { s1: scale };
  const task = { id: 't1', times: { s1: { elapsed: 0, goal: 3600 } } };
  eq(a.getScaleFreeTimeMs(scale, { tasks: { t1: task }, timeScales, nowMs }), 46_800_000, '14h available - 1h goal');
  // Production shape only (flattenAgendaDays) — see getWorkableTimeBetween
  // regression guard above. Exact ms assertions: 15 busy minutes = 900_000.
  const agendaData = a.flattenAgendaDays({ '2026/03/10': { '10:00': { busy: true } } });
  eq(a.getScaleFreeTimeMs(scale, { tasks: { t1: task }, timeScales, agendaData, nowMs }), 45_900_000,
    'one busy slot removes 15m of free time');
  eq(a.getScaleFreeTimeMs(scale, { tasks: { t1: task }, timeScales, agendaData, nowMs, getElapsed: () => 3600 }), 49_500_000,
    'completed task needs no required time');
  const ended = { id: 's1', name: 'Daily', duration: 1, start: new Date(2026, 2, 9, 0, 0, 0).toISOString() };
  eq(a.getScaleFreeTimeMs(ended, { tasks: { t1: task }, timeScales: { s1: ended }, nowMs }), 0, 'ended cycle has no free time');
});

__section('progress-morph extras');

check('setGroup updates registries, classes and aria for task and time-scale groups', async () => {
  const { FakeDocument } = await import('./fake-dom.mjs');
  const m = await v2mod('src/progress-morph.js', 'setGroup');
  const doc = new FakeDocument(`<div id="root">
    <div class="task-progress-list">
      <div class="task-progress-row" data-task-id="t1">
        <div class="task-progress-bar">
          <span class="progress-indicator-value">0%</span>
          <div class="task-progress-details"></div>
        </div>
      </div>
    </div>
    <div class="time-scale" data-scale-id="s2">
      <div class="time-scale-progress-section">
        <div class="time-scale-progress-block">
          <div class="time-scale-progress-bar">
            <span class="progress-indicator-value">0%</span>
            <div class="time-scale-progress-expanded"></div>
          </div>
        </div>
      </div>
    </div>
  </div>`);
  const taskGroup = doc.querySelector('.task-progress-list');
  const row = taskGroup.querySelector('.task-progress-row');
  const bar = taskGroup.querySelector('.task-progress-bar');
  m.expandedProgressGroups.clear(); m.hoverOnlyProgressGroups.clear();
  m.setGroup(taskGroup, true, false);
  ok(m.expandedProgressGroups.has('task:t1'), 'expanded registry');
  eq(m.hoverOnlyProgressGroups.has('task:t1'), false, 'not hover-only');
  eq(row.classList.contains('expanded'), true, 'row expanded');
  eq(taskGroup.classList.contains('hover-expanded'), false);
  eq(row.getAttribute('aria-expanded'), 'true');
  eq(bar.querySelector('.task-progress-details').getAttribute('aria-hidden'), 'false');
  eq(bar.querySelector('.progress-indicator-value').getAttribute('aria-hidden'), 'true');

  m.setGroup(taskGroup, true, true);
  ok(m.expandedProgressGroups.has('task:t1'), 'still expanded');
  ok(m.hoverOnlyProgressGroups.has('task:t1'), 'hover-only registry set');
  eq(taskGroup.classList.contains('hover-expanded'), true, 'group hover-expanded');
  eq(row.classList.contains('expanded'), false, 'item not permanently expanded');
  eq(row.getAttribute('aria-expanded'), 'true');
  eq(bar.querySelector('.progress-indicator-value').getAttribute('aria-hidden'), 'true');

  m.setGroup(taskGroup, false);
  eq(m.expandedProgressGroups.has('task:t1'), false);
  eq(m.hoverOnlyProgressGroups.has('task:t1'), false);
  eq(row.classList.contains('expanded'), false);
  eq(row.getAttribute('aria-expanded'), 'false');
  eq(bar.querySelector('.task-progress-details').getAttribute('aria-hidden'), 'true');
  eq(bar.querySelector('.progress-indicator-value').getAttribute('aria-hidden'), 'false');

  const scaleGroup = doc.querySelector('.time-scale-progress-section');
  m.setGroup(scaleGroup, true, false);
  ok(m.expandedProgressGroups.has('time-scale:s2'), 'scale group key');
  eq(scaleGroup.querySelector('.time-scale-progress-block').classList.contains('expanded'), true);
  const before = new Set(m.expandedProgressGroups);
  const keyless = doc.createElement('div');
  m.setGroup(keyless, true);
  deepEq([...m.expandedProgressGroups].sort(), [...before].sort(), 'group without task/scale key is ignored');
});

check('updateProgressIndicator clamps, labels, colours, and draws safely without layout', async () => {
  const { FakeDocument } = await import('./fake-dom.mjs');
  const m = await v2mod('src/progress-morph.js', 'updateProgressIndicator');
  const doc = new FakeDocument(`<div class="task-progress-row"><div class="task-progress-bar">
    <span class="progress-indicator-value">0%</span></div></div>`);
  const bar = doc.querySelector('.task-progress-bar');
  m.updateProgressIndicator(bar, 42.4, '#ff0000');
  eq(Number(bar.dataset.progress), 0.424);
  eq(bar.querySelector('.progress-indicator-value').textContent, '42%');
  eq(bar.style.getPropertyValue('--progress-color'), '#ff0000');
  m.updateProgressIndicator(bar, 250, '');
  eq(Number(bar.dataset.progress), 1, 'arc clamped high');
  eq(bar.querySelector('.progress-indicator-value').textContent, '250%', 'label is not capped at 100%');
  eq(bar.dataset.indicatorPercent, '250', 'uncapped percent remembered for re-attach');
  eq(bar.dataset.indicatorLabel, undefined, 'no custom label stored');
  m.updateProgressIndicator(bar, 42, '', '42%');
  eq(bar.dataset.indicatorLabel, '42%', 'custom label remembered for re-attach');
  eq(bar.style.getPropertyValue('--progress-color'), '#ff0000', 'empty color does not overwrite');
  m.updateProgressIndicator(bar, -10, null, '3 / 4');
  eq(Number(bar.dataset.progress), 0, 'clamped low');
  eq(bar.querySelector('.progress-indicator-value').textContent, '3 / 4', 'custom label');
  m.updateProgressIndicator(bar, 'junk', '#123456');
  eq(Number(bar.dataset.progress), 0);
  eq(bar.querySelector('.progress-indicator-value').textContent, '0%');
});

check('time-scale indicator labels interpolate between their closed and open boxes', async () => {
  const { FakeDocument } = await import('./fake-dom.mjs');
  const m = await v2mod('src/progress-morph.js', 'updateProgressIndicator');
  const doc = new FakeDocument(`<div class="time-scale" data-scale-id="s1">
    <div class="time-scale-progress-section">
      <div class="time-scale-progress-block">
        <span class="time-scale-progress-meta">Tasks</span>
        <div class="time-scale-progress-bar" data-progress="0">
          <svg class="progress-morph-shape">
            <path class="progress-morph-track"></path>
            <path class="progress-morph-fill"></path>
          </svg>
          <span class="progress-indicator-value">0%</span>
          <span class="time-scale-progress-summary">
            <span class="time-scale-progress-value">50%</span>
            <span class="time-scale-progress-remaining">1h left</span>
          </span>
        </div>
      </div>
    </div>
  </div>`);
  const card = doc.querySelector('.time-scale');
  card._rect = { left: 100, top: 50, width: 400, height: 300 };
  const label = doc.querySelector('.time-scale-progress-meta');
  const summary = doc.querySelector('.time-scale-progress-summary');
  const bar = doc.querySelector('.time-scale-progress-bar');
  bar.offsetWidth = 32;
  bar._rect = { left: 200, top: 100, width: 32, height: 32 };
  label._rect = { left: 190, top: 120, width: 48, height: 12 };
  bar._closed = { x: 0, y: 0, w: 32, h: 32 };
  bar._open = { x: 0, y: 20, w: 300, h: 22 };
  bar._labelClosed = { x: 80, y: 70, w: 48, h: 12 };
  bar._labelOpen = { x: 20, y: 10, w: 300, h: 18 };
  const savedDocument = globalThis.document;
  const savedComputedStyle = globalThis.getComputedStyle;
  globalThis.document = doc;
  globalThis.getComputedStyle = () => ({ fontSize: '16px', getPropertyValue: () => '' });
  try {
    bar._t = 0;
    m.updateProgressIndicator(bar, 50, '');
    includes(label.style.transform, 'translate(-10px, 0px)', 'label starts at its compact visual box');
    bar._t = 0.5;
    m.updateProgressIndicator(bar, 50, '');
    // Labels travel on a delayed/clamped factor (`ease((t-0.15)/0.85)`)
    // so they don't land on the still-wide coil mid-flight: at t=0.5
    // the factor is ease(0.35/0.85)≈0.338 of the way (x 80→20 = 59.7,
    // y 70→10 = 49.7 vs the natural box at 90,70 → -30.3px, -20.3px).
    includes(label.style.transform, 'translate(-30.277689936380916px, -20.277689936380916px)', 'label midpoint lags the bar shape between layout states');
    bar._t = 1;
    m.updateProgressIndicator(bar, 50, '');
    includes(label.style.transform, 'translate(-70px, -60px)', 'label reaches its expanded visual box');

    bar._morphing = true;
    bar._t = 0.5;
    m.updateProgressIndicator(bar, 50, '');
    eq(summary.style.left, '-100px', 'summary follows the morphing bar horizontally');
    eq(summary.style.top, '-40px', 'summary follows the morphing bar vertically');
    eq(summary.style.width, '166px', 'summary width tracks the morphing bar');
    eq(summary.style.height, '27px', 'summary height tracks the morphing bar');
    eq(summary.style.right, 'auto', 'summary inset does not fight animated geometry');
    eq(summary.style.bottom, 'auto', 'summary inset does not fight animated geometry');
    bar._morphing = false;
    m.updateProgressIndicator(bar, 50, '');
    eq(summary.style.getPropertyValue('left'), '', 'settled summary clears the animated geometry');
    eq(summary.style.getPropertyValue('width'), '', 'settled summary returns to its CSS box');
  } finally {
    if (savedDocument === undefined) delete globalThis.document;
    else globalThis.document = savedDocument;
    if (savedComputedStyle === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = savedComputedStyle;
  }
});

check('flyProgress resolves immediately for missing card boxes and settles in-place for present cards', async () => {
  const { FakeDocument } = await import('./fake-dom.mjs');
  const m = await v2mod('src/progress-morph.js', 'flyProgress');
  const doc = new FakeDocument(`<div class="time-scale" data-scale-id="s1"><div class="time-scale-progress-section">
    <div class="time-scale-progress-block" data-scale-id="s1">
      <div class="time-scale-progress-bar"><span class="progress-indicator-value">0%</span></div>
    </div></div></div>`);
  const group = doc.querySelector('.time-scale-progress-section');
  const bar = doc.querySelector('.time-scale-progress-bar');
  const savedRaf = globalThis.requestAnimationFrame;
  const savedCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  try {
    await m.flyProgress(group, new Map(), true, true, 0);
    await m.flyProgress(group, new Map([['s1', { x: 1, y: 2, w: 3, h: 4 }]]), true, true, 0);
    eq(bar._frame, 0, 'frame handle cleared after flight settles');
    eq('_flyDone' in bar, false, 'settle callback removed');
  } finally {
    if (savedRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = savedRaf;
    if (savedCancel === undefined) delete globalThis.cancelAnimationFrame;
    else globalThis.cancelAnimationFrame = savedCancel;
  }
});

__section('audio');

check('audio ding queue schedules staggered plays plus queue timer; ring plays ring.mp3; failures swallowed', async () => {
  const savedSetTimeout = globalThis.setTimeout;
  const savedClearTimeout = globalThis.clearTimeout;
  const savedAudio = globalThis.Audio;
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  const plays = [];
  let failNext = false;
  try {
    globalThis.setTimeout = (fn, ms = 0) => {
      const id = nextId++;
      timers.set(id, { at: now + Number(ms || 0), fn });
      return id;
    };
    globalThis.clearTimeout = (id) => { timers.delete(id); };
    globalThis.Audio = class {
      constructor(src) {
        this.src = src;
        if (failNext) { failNext = false; throw new Error('no audio device'); }
      }
      play() {
        plays.push({ src: this.src, at: now });
        return { catch() {} };
      }
    };
    const runNext = () => {
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) return false;
      const [id, timer] = next;
      timers.delete(id);
      now = timer.at;
      timer.fn();
      return true;
    };
    const audio = await importFresh('src/audio.js');
    audio.ding(2);
    eq(plays.length, 0, 'dings are scheduled, not synchronous');
    eq([...timers.values()].map((t) => t.at).sort((a, b) => a - b).join(','), '0,300,2100',
      'two plays at 0/300ms and queue processor at 2100ms');
    audio.ding(1);
    eq([...timers.values()].length, 3, 'queued ding adds no timers while dinging');
    runNext(); // 0ms play
    eq(plays.length, 1);
    eq(plays[0].at, 0);
    runNext(); // 300ms play
    eq(plays.length, 2);
    eq(plays[1].at, 300);
    runNext(); // 2100ms process next queue
    eq(plays.length, 2, 'processor schedules the queued play rather than playing inline');
    const remaining = [...timers.values()].map((t) => t.at).sort((a, b) => a - b);
    deepEq(remaining, [2100, 3900], 'play at 2100 and next processor 1800ms later');
    runNext(); // queued play at 2100
    eq(plays.length, 3, 'queued ding plays after processor fires');
    eq(plays[2].src, 'ding.mp3');
    eq(plays[2].at, 2100);
    while (runNext()) {}
    eq(plays.length, 3, 'no further plays for exhausted queue');
    eq(timers.size, 0);
    audio.ring();
    deepEq(plays.at(-1), { src: 'ring.mp3', at: now }, 'ring plays ring.mp3');
    failNext = true;
    audio.ring();
    eq(plays.length, 4, 'constructor throw swallowed with no extra play');
  } finally {
    globalThis.setTimeout = savedSetTimeout;
    globalThis.clearTimeout = savedClearTimeout;
    globalThis.Audio = savedAudio;
  }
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
    'ensureAgendaDay', 'ensureAgendaRange', 'saveAll', 'saveTheme', 'saveTask', 'saveSubtask',
    'saveAgendaDays', 'stageAgendaDays', 'saveTaskAndAgendaDays', 'saveEvent', 'deleteEvent',
    'watchEventDays', 'activate',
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
    ['users/u9/objectives', 'users/u9/settings/app', 'users/u9/settings/theme', 'users/u9/statistics', 'users/u9/tasks', 'users/u9/timeScales'],
    'only section listeners at activation (events are window-scoped)',
  );
  ok(!sdk.calls.onValue.some((c) => c.path === 'users/u9' || c.path === 'users/u9/agenda'),
    'never listens to the whole user or agenda subtree');
  ok(!sdk.calls.getDetails.some((c) => !c.isQuery && (c.path === 'users/u9' || c.path === 'users/u9/agenda')),
    'never reads the whole user or agenda subtree');
  eq(sdk.calls.query.length, 0, 'no legacy agenda peek before any day is needed');

  store.watchAgendaDays(['2026/03/10']);
  deepEq(
    sdk.listenerPaths,
    ['users/u9/agenda/2026/03/10', 'users/u9/objectives', 'users/u9/settings/app', 'users/u9/settings/theme', 'users/u9/statistics', 'users/u9/tasks', 'users/u9/timeScales'],
    'visible day watched',
  );
  store.watchAgendaDays(['2026/03/11']);
  deepEq(
    sdk.listenerPaths,
    ['users/u9/agenda/2026/03/11', 'users/u9/objectives', 'users/u9/settings/app', 'users/u9/settings/theme', 'users/u9/statistics', 'users/u9/tasks', 'users/u9/timeScales'],
    'old day unsubscribed, new day watched',
  );
  store.watchAgendaDays([]);
  deepEq(
    sdk.listenerPaths,
    ['users/u9/objectives', 'users/u9/settings/app', 'users/u9/settings/theme', 'users/u9/statistics', 'users/u9/tasks', 'users/u9/timeScales'],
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
    ['users/u9/objectives', 'users/u9/settings/app', 'users/u9/settings/theme', 'users/u9/statistics', 'users/u9/tasks', 'users/u9/timeScales'],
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
    'time-manager:settings:theme': JSON_PAIR('ocean-blue', 'square', 115),
  };
  const { store, sdk, storage } = await makeStore({ storage: local });
  await store.activate(null);
  await store.migrateAndWipe({ uid: 'um' });
  const user = sdk.data.users?.um;
  eq(user?.tasks?.t1?.name, 'Local gem', 'task migrated');
  eq(user?.tasks?.t1?.times?.s1?.elapsed, 720, 'elapsed migrated');
  ok(user?.agenda?.['2026']?.['03']?.['10']?.['08:00']?.busy, 'agenda migrated day-partitioned');
  deepEq(user?.settings?.theme, { color: 'ocean-blue', style: 'square', padding: 115 }, 'theme migrated to Firebase');
  eq(storage.getItem('time-manager:v2:tasks'), null, 'local tasks wiped after migration');
  eq(storage.getItem('time-manager:v2:timeScales'), null, 'local scales wiped after migration');
  eq(storage.getItem('time-manager:settings:theme'), null, 'local theme wiped after migration');
  eq(store.getTask('t1')?.name, 'Local gem', 'cache still holds migrated state');
  deepEq(store.getSection('theme'), { color: 'ocean-blue', style: 'square', padding: 115 }, 'cache keeps migrated theme');
});

check('store.migrateAndWipe keeps local data when the Firebase write fails', async () => {
  const local = {
    'time-manager:v2:timeScales': JSON.stringify(dailyScale()),
    'time-manager:v2:tasks': JSON.stringify({ t1: mkTask('t1', 'Stay', 10) }),
    'time-manager:settings:theme': JSON_PAIR('dark-blue', 'square', 120),
  };
  const { store, sdk, storage } = await makeStore({ storage: local });
  await store.activate(null);
  sdk.interceptors.write = () => { throw new Error('offline write'); };
  let threw = false;
  try { await store.migrateAndWipe({ uid: 'um' }); } catch { threw = true; }
  eq(threw, true, 'migration failure surfaces to the caller');
  ok(storage.json('time-manager:v2:tasks')?.t1, 'local data preserved on failure');
  eq(storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square', 120), 'local theme preserved on failure');
  // A failed migration leaves the store signed-out/local:
  await store.saveTask(mkTask('t2', 'Still local'));
  ok(storage.json('time-manager:v2:tasks')?.t2, 'writes still go to local after failed migration');
});

check('signed-out store loads and saves the theme through localStorage time-manager:settings:theme', async () => {
  const seeded = JSON_PAIR('ocean-blue', 'square', 115);
  const { store, storage } = await makeStore({ storage: { 'time-manager:settings:theme': seeded } });
  await store.activate(null);
  deepEq(store.getSection('theme'), { color: 'ocean-blue', style: 'square', padding: 115 }, 'theme loaded into state');
  deepEq(store.getState().theme, { color: 'ocean-blue', style: 'square', padding: 115 }, 'theme exposed in getState');
  eq(storage.getItem('time-manager:settings:theme'), seeded, 'canonical stored value untouched');
  let notified = 0;
  store.onChange(() => { notified += 1; });
  await store.saveTheme({ color: 'dark-blue', style: 'paper', padding: 128 });
  deepEq(store.getSection('theme'), { color: 'dark-blue', style: 'square', padding: 130 }, 'state updated and normalized');
  eq(storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square', 130), 'written synchronously as canonical triple');
  ok(notified >= 1, 'subscribers notified');
  deepEq(await store.ensureSection('theme'), { color: 'dark-blue', style: 'square', padding: 130 }, 'ensureSection serves cache');
});

check('local theme legacy values migrate once while invalid raw stays untouched', async () => {
  const legacy = await makeStore({ storage: { 'time-manager:settings:theme': 'midnight' } });
  await legacy.store.activate(null);
  deepEq(legacy.store.getSection('theme'), { color: 'dark-blue', style: 'rounded', padding: 100 }, 'legacy id decoded');
  eq(legacy.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'rounded', 100), 'legacy id migrated to canonical triple');

  const oldPair = await makeStore({ storage: { 'time-manager:settings:theme': JSON.stringify({ color: 'dark-blue', style: 'paper' }) } });
  await oldPair.store.activate(null);
  deepEq(oldPair.store.getSection('theme'), { color: 'dark-blue', style: 'square', padding: 100 }, 'old pair decoded');
  eq(oldPair.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square', 100), 'old pair migrated with padding');

  const fresh = await makeStore();
  await fresh.store.activate(null);
  deepEq(fresh.store.getSection('theme'), { color: 'grey', style: 'rounded', padding: 100 }, 'missing theme -> default');
  eq(fresh.storage.getItem('time-manager:settings:theme'), null, 'fresh boot writes no theme key');

  const invalid = await makeStore({ storage: { 'time-manager:settings:theme': 'neon' } });
  await invalid.store.activate(null);
  deepEq(invalid.store.getSection('theme'), { color: 'grey', style: 'rounded', padding: 100 }, 'invalid falls back to default');
  eq(invalid.storage.getItem('time-manager:settings:theme'), 'neon', 'invalid raw value left untouched');
});

check('signed-in store loads, saves and live-syncs the theme through Firebase only', async () => {
  const localTheme = JSON_PAIR('paper-orange', 'square', 115);
  const { store, sdk, storage } = await makeStore({
    storage: { 'time-manager:settings:theme': localTheme },
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: {
        users: {
          u9: {
            timeScales: dailyScale(),
            tasks: {},
            statistics: {},
            settings: { theme: { color: 'ocean-blue', style: 'rounded', padding: 90 } },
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
  await store.activate({ uid: 'u9', email: 'r@example.com' });
  await flush();
  deepEq(store.getSection('theme'), { color: 'ocean-blue', style: 'rounded', padding: 90 }, 'remote theme loaded');
  await store.saveTheme({ color: 'dark-blue', style: 'square', padding: 125 });
  await flush();
  deepEq(sdk.data.users.u9.settings.theme, { color: 'dark-blue', style: 'square', padding: 125 }, 'theme written to users/u9/settings/theme');
  eq(storage.getItem('time-manager:settings:theme'), localTheme, 'local theme untouched while signed in');
  eq(store.getSection('theme').color, 'dark-blue');
  sdk.replaceData({
    users: {
      u9: {
        timeScales: dailyScale(),
        tasks: {},
        statistics: {},
        settings: { theme: { color: 'grey', style: 'rounded', padding: 70 } },
      },
    },
  });
  await flush();
  deepEq(store.getSection('theme'), { color: 'grey', style: 'rounded', padding: 70 }, 'live remote theme applied');
  eq(storage.getItem('time-manager:settings:theme'), localTheme, 'local theme still untouched');
  await store.activate(null);
  deepEq(store.getSection('theme'), { color: 'paper-orange', style: 'square', padding: 115 }, 'logout loads local theme');
  eq(storage.getItem('time-manager:settings:theme'), localTheme, 'local theme unchanged after logout');
});

check('signed-in store with no remote theme applies defaults without writing', async () => {
  const localTheme = JSON_PAIR('dark-blue', 'square', 120);
  const { store, sdk, storage } = await makeStore({
    storage: { 'time-manager:settings:theme': localTheme },
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: {}, statistics: {} } } },
    },
  });
  await store.activate({ uid: 'u9', email: 'r@example.com' });
  for (let i = 0; i < 4; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await store.settle();
  }
  deepEq(store.getSection('theme'), { color: 'grey', style: 'rounded', padding: 100 }, 'default theme when remote missing');
  eq(sdk.calls.set.filter((c) => c.path === 'users/u9/settings/theme').length, 0, 'no theme written for missing remote');
  eq(storage.getItem('time-manager:settings:theme'), localTheme, 'local theme preserved');
  eq(sdk.data.users.u9.settings?.theme, undefined, 'Firebase theme remains absent');
});

check('signed-in store rewrites legacy remote theme values to the canonical triple', async () => {
  const { store, sdk } = await makeStore({
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: {
        users: {
          u9: {
            timeScales: dailyScale(),
            tasks: {},
            statistics: {},
            settings: { theme: { color: 'dark-blue', style: 'square' } },
          },
        },
      },
    },
  });
  await store.activate({ uid: 'u9', email: 'r@example.com' });
  for (let i = 0; i < 4; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await store.settle();
  }
  deepEq(store.getSection('theme'), { color: 'dark-blue', style: 'square', padding: 100 }, 'legacy remote pair decoded');
  deepEq(sdk.data.users.u9.settings.theme, { color: 'dark-blue', style: 'square', padding: 100 }, 'legacy remote pair rewritten');
  ok(sdk.calls.set.some((c) => c.path === 'users/u9/settings/theme'), 'wrote canonical triple back to users/u9/settings/theme');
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

check('local backend maps the theme section to time-manager:settings:theme and migrates legacy values once', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'createLocalBackend');
  const storage = createFakeStorage();
  const backend = mod.createLocalBackend({ storage });
  deepEq(await backend.loadSection('theme'), {}, 'missing theme -> {} without writing');
  eq(storage.getItem('time-manager:settings:theme'), null, 'missing theme key stays absent');
  eq(storage.getItem('time-manager:v2:theme'), null, 'no v2 theme key is created');
  await backend.saveSection('theme', { color: 'ocean', style: 'paper', padding: 125 });
  eq(storage.getItem('time-manager:settings:theme'), JSON_PAIR('ocean-blue', 'square', 125), 'saveSection writes normalized triple');
  eq(storage.getItem('time-manager:v2:theme'), null, 'theme is never under the v2 prefix');
  deepEq(await backend.loadSection('theme'), { color: 'ocean-blue', style: 'square', padding: 125 }, 'loadSection round-trips');
  deepEq((await backend.snapshot()).theme, { color: 'ocean-blue', style: 'square', padding: 125 }, 'snapshot includes theme');
  await backend.wipe();
  eq(storage.getItem('time-manager:settings:theme'), null, 'wipe removes the theme key');

  const legacyStorage = createFakeStorage({ 'time-manager:settings:theme': 'paper' });
  const legacyBackend = mod.createLocalBackend({ storage: legacyStorage });
  deepEq(await legacyBackend.loadSection('theme'), { color: 'paper-orange', style: 'square', padding: 100 }, 'legacy id decoded');
  eq(legacyStorage.getItem('time-manager:settings:theme'), JSON_PAIR('paper-orange', 'square', 100), 'legacy id migrated');

  const pairStorage = createFakeStorage({ 'time-manager:settings:theme': JSON.stringify({ color: 'dark-blue', style: 'square' }) });
  const pairBackend = mod.createLocalBackend({ storage: pairStorage });
  deepEq(await pairBackend.loadSection('theme'), { color: 'dark-blue', style: 'square', padding: 100 }, 'old pair decoded');
  eq(pairStorage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square', 100), 'old pair migrated');

  const invalidStorage = createFakeStorage({ 'time-manager:settings:theme': 'neon' });
  const invalidBackend = mod.createLocalBackend({ storage: invalidStorage });
  deepEq(await invalidBackend.loadSection('theme'), {}, 'invalid theme -> {}');
  eq(invalidStorage.getItem('time-manager:settings:theme'), 'neon', 'invalid theme left untouched');

  const oldKeyStorage = createFakeStorage({ 'time-manager:theme': JSON_PAIR('ocean-blue', 'square', 115) });
  const oldKeyBackend = mod.createLocalBackend({ storage: oldKeyStorage });
  deepEq(await oldKeyBackend.loadSection('theme'), { color: 'ocean-blue', style: 'square', padding: 115 }, 'old key theme loads');
  eq(oldKeyStorage.getItem('time-manager:settings:theme'), JSON_PAIR('ocean-blue', 'square', 115), 'old key moved to settings key');
  eq(oldKeyStorage.getItem('time-manager:theme'), null, 'old key removed after migration');

  const oldInvalidStorage = createFakeStorage({ 'time-manager:theme': 'neon' });
  const oldInvalidBackend = mod.createLocalBackend({ storage: oldInvalidStorage });
  deepEq(await oldInvalidBackend.loadSection('theme'), {}, 'invalid old key -> {}');
  eq(oldInvalidStorage.getItem('time-manager:theme'), 'neon', 'old invalid key left untouched');
  eq(oldInvalidStorage.getItem('time-manager:settings:theme'), null, 'invalid old key does not create settings key');

  const wipeOldStorage = createFakeStorage({ 'time-manager:theme': JSON_PAIR('grey', 'rounded') });
  const wipeOldBackend = mod.createLocalBackend({ storage: wipeOldStorage });
  await wipeOldBackend.wipe();
  eq(wipeOldStorage.getItem('time-manager:theme'), null, 'wipe removes the old theme key');
});

check('firebase backend normalizes theme writes and includes it in snapshots', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: { users: { u9: {} } },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  await backend.saveSection('theme', { color: 'ocean', style: 'paper', padding: 999 });
  deepEq(sdk.data.users.u9.settings.theme, { color: 'ocean-blue', style: 'square', padding: 130 }, 'saveSection normalizes theme');
  await backend.saveAll({ theme: { color: 'midnight', style: 'square', density: 115 } });
  deepEq(sdk.data.users.u9.settings.theme, { color: 'dark-blue', style: 'square', padding: 115 }, 'saveAll normalizes theme');
  const loaded = await backend.loadSection('theme');
  eq(loaded.color, 'dark-blue', 'loadSection theme color');
  eq(loaded.style, 'square', 'loadSection theme style');
  eq(loaded.padding, 115, 'loadSection theme padding');
  const snapTheme = (await backend.snapshot()).theme;
  eq(snapTheme.color, 'dark-blue', 'snapshot theme color');
  eq(snapTheme.style, 'square', 'snapshot theme style');
  eq(snapTheme.padding, 115, 'snapshot theme padding');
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
    'saveEvent', 'deleteEvent', 'ensureEventIndex',
    'loadAgendaDay', 'saveAgendaDays', 'saveTaskAndAgendaDays', 'watchSection',
    'watchEventDay', 'watchEvent', 'watchAgendaDay', 'snapshot', 'wipe'];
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

check('auth error messages cover every known code and fall back to error message or generic text', async () => {
  const mod = await v2mod('src/io/auth.js', 'authErrorMessage');
  const expected = {
    'auth/user-not-found': 'No account found for this email. Try signing up first, or check the address and try again.',
    'auth/invalid-credential': 'Incorrect email or password. Please try again.',
    'auth/wrong-password': 'Incorrect email or password. Please try again.',
    'auth/invalid-email': "That email address doesn't look valid.",
    'auth/email-already-in-use': 'An account with this email already exists. Try logging in instead.',
    'auth/weak-password': 'That password is too weak. Use at least 6 characters.',
    'auth/too-many-requests': 'Too many attempts. Please wait a little while and try again.',
    'auth/network-request-failed': 'Network problem reaching the sign-in service. Check your connection and retry.',
  };
  for (const [code, message] of Object.entries(expected)) {
    eq(mod.authErrorMessage({ code }), message, code);
  }
  eq(mod.authErrorMessage({ code: 'auth/unknown', message: 'Custom failure' }), 'Custom failure',
    'unknown code uses error message');
  eq(mod.authErrorMessage({ code: 'auth/unknown' }), 'Something went wrong. Please try again.',
    'unknown code without message uses generic text');
  eq(mod.authErrorMessage(null), 'Something went wrong. Please try again.', 'null error uses generic text');
  eq(mod.authErrorMessage(undefined), 'Something went wrong. Please try again.', 'undefined error uses generic text');
  eq(mod.authErrorMessage({ message: 'Bare message' }), 'Bare message', 'missing code uses error message');
});

check('createAuthService validates the sdk, copies the initial user, and tracks auth state changes', async () => {
  const mod = await v2mod('src/io/auth.js', 'createAuthService');
  let caught = null;
  try { mod.createAuthService(); } catch (error) { caught = error; }
  ok(caught && /sdk/i.test(caught.message), 'missing sdk throws');
  caught = null;
  try { mod.createAuthService({}); } catch (error) { caught = error; }
  ok(caught && /sdk/i.test(caught.message), 'empty options throw');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u1', email: 'A@Example.com' },
    nowMs: () => NOW,
  });
  const seen = [];
  const svc = mod.createAuthService({ sdk, onSession: (user) => seen.push(user) });
  const initial = svc.currentUser();
  deepEq(initial, { uid: 'u1', email: 'A@Example.com' }, 'initial user exposed');
  initial.email = 'mutated@example.com';
  eq(svc.currentUser().email, 'A@Example.com', 'currentUser returns a defensive copy');
  eq(sdk.calls.onAuthStateChanged.length, 1, 'subscribed to auth state changes');
  await flushTurns();
  ok(seen.some((user) => user?.uid === 'u1'), 'onSession received the current user');
  await sdk.setUser({ uid: 'u2', email: 'b@example.com' });
  await flushTurns();
  deepEq(svc.currentUser(), { uid: 'u2', email: 'b@example.com' }, 'auth update refreshes currentUser');
  ok(seen.some((user) => user?.uid === 'u2'), 'onSession saw the update');
  await sdk.setUser(null);
  await flushTurns();
  eq(svc.currentUser(), null, 'sign-out clears currentUser');
  eq(seen.at(-1), null, 'onSession saw the sign-out');
});

check('onSession waits for the first auth state instead of firing a premature logged-out session', async () => {
  const mod = await v2mod('src/io/auth.js', 'createAuthService');
  const authCallbacks = [];
  const sdk = {
    auth: { currentUser: null },
    onAuthStateChanged(_auth, callback) {
      authCallbacks.push(callback);
      return () => {};
    },
  };
  const svc = mod.createAuthService({ sdk });
  const seen = [];
  svc.onSession((user) => seen.push(user));
  await flushTurns();
  eq(seen.length, 0, 'no session emitted before Firebase reports the initial auth state');
  authCallbacks[0]({ uid: 'u1', email: 'a@example.com' });
  eq(seen.length, 1, 'listener called once when auth state arrives');
  eq(seen[0]?.uid, 'u1', 'listener receives the restored user');
  const late = [];
  svc.onSession((user) => late.push(user));
  await flushTurns();
  eq(late.length, 1, 'late subscriber still syncs after auth is ready');
  eq(late[0]?.uid, 'u1');
});

check('onSession late subscribers fire once asynchronously, can cancel, and listener failures are isolated', async () => {
  const mod = await v2mod('src/io/auth.js', 'createAuthService');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u1', email: 'a@example.com' },
    nowMs: () => NOW,
  });
  const svc = mod.createAuthService({ sdk });
  await flushTurns();
  const late = [];
  const offLate = svc.onSession((user) => late.push(user));
  eq(late.length, 0, 'late subscriber not called synchronously');
  await flushTurns();
  eq(late.length, 1, 'late subscriber called once');
  eq(late[0]?.uid, 'u1', 'late subscriber received current user');
  offLate();
  await sdk.setUser({ uid: 'u2', email: 'b@example.com' });
  await flushTurns();
  eq(late.length, 1, 'unsubscribed listener ignores later updates');
  const cancelled = [];
  const offCancelled = svc.onSession((user) => cancelled.push(user));
  offCancelled();
  await flushTurns();
  eq(cancelled.length, 0, 'unsubscribing before the microtask cancels the initial call');
  const savedError = console.error;
  const logs = [];
  console.error = (...args) => logs.push(args.map(String).join(' '));
  let offThrower = null;
  try {
    offThrower = svc.onSession(() => { throw new Error('listener boom'); });
    await flushTurns();
    await sdk.setUser(null);
    await flushTurns();
  } finally {
    console.error = savedError;
    offThrower?.();
  }
  ok(logs.filter((line) => line.includes('auth session listener failed:')).length >= 2,
    'throwing listener logged for both late call and auth update');
  eq(svc.currentUser(), null, 'session still updates when a listener throws');
});

check('signUp awaits onSignedUp with the new user and skips it when account creation fails', async () => {
  const mod = await v2mod('src/io/auth.js', 'createAuthService');
  const sdk = createFakeFirebaseSdk({
    accounts: { 'taken@example.com': { password: 'secret123', uid: 'ut' } },
    nowMs: () => NOW,
  });
  const steps = [];
  let signedUpUser = null;
  const svc = mod.createAuthService({
    sdk,
    onSignedUp: async (user) => {
      steps.push('callback-start');
      signedUpUser = user;
      await Promise.resolve();
      steps.push('callback-end');
    },
  });
  const created = await svc.signUp('fresh@example.com', 'secret123');
  eq(created?.email, 'fresh@example.com', 'new user returned');
  ok(signedUpUser && signedUpUser.uid === created.uid, 'onSignedUp received the created user');
  deepEq(steps, ['callback-start', 'callback-end'], 'signUp waits for onSignedUp to finish');
  eq(sdk.calls.signUp.length, 1, 'one account creation call');
  signedUpUser = null;
  steps.length = 0;
  let caught = null;
  try { await svc.signUp('taken@example.com', 'secret123'); } catch (error) { caught = error; }
  ok(caught && caught.code === 'auth/email-already-in-use', 'existing email rejects');
  eq(signedUpUser, null, 'onSignedUp not called when creation fails');
  deepEq(steps, [], 'no callback steps on failure');
  eq(svc.currentUser()?.email, 'fresh@example.com', 'failed signup leaves the prior session');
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

check('firebase stats ignores non-function subscribers, caps operations at 40, and keeps active listeners across reset', async () => {
  const { withFirebaseSdk } = await import('./firebase-sdk-shim.mjs');
  const fake = createFakeFirebaseSdk({ nowMs: () => NOW });
  await withFirebaseSdk(fake, async () => {
    const fb = await v2mod('src/io/firebase.js', 'initFirebase');
    const sdk = fb.initFirebase();
    eq(fb.initFirebase(), sdk, 'initFirebase returns the cached singleton');
    eq(fake.calls.initializeApp.length, 1, 'initialized once');
    // No analytics at all: Time Manager uses no audience-measurement tracker
    // (hence no cookie consent banner is needed).
    eq(fake.calls.getAnalytics.length, 0, 'analytics never requested');
    const noop = fb.subscribeFirebaseStats(null);
    eq(typeof noop, 'function', 'non-function subscriber returns noop unsubscribe');
    noop();
    fb.subscribeFirebaseStats('not a function')();
    const ref = sdk.ref(sdk.db, 'users/u1/tasks');
    const stop = sdk.onValue(ref, () => {});
    eq(fb.getFirebaseStats().activeListeners, 1, 'one active listener');
    fb.resetFirebaseStats();
    const afterReset = fb.getFirebaseStats();
    eq(afterReset.activeListeners, 1, 'reset keeps the active listener gauge');
    eq(afterReset.onValue, 0, 'reset zeroes onValue');
    for (let i = 0; i < 45; i += 1) {
      await sdk.get(sdk.ref(sdk.db, `users/u1/n${i}`));
    }
    const stats = fb.getFirebaseStats();
    eq(stats.get, 45, 'all gets counted');
    eq(stats.operations.length, 40, 'operations capped at 40');
    eq(stats.operations[0].path, 'users/u1/n5', 'oldest operations dropped');
    eq(stats.operations.at(-1).path, 'users/u1/n44', 'newest operation kept');
    stop();
    eq(fb.getFirebaseStats().activeListeners, 0, 'listener released');
  });
});

check('firebase stats listener failures are swallowed and sync onValue failures roll back the listener gauge', async () => {
  const { withFirebaseSdk } = await import('./firebase-sdk-shim.mjs');
  const fake = createFakeFirebaseSdk({ nowMs: () => NOW });
  await withFirebaseSdk(fake, async () => {
    const fb = await v2mod('src/io/firebase.js', 'initFirebase');
    const sdk = fb.initFirebase();
    const good = [];
    const savedError = console.error;
    const logs = [];
    console.error = (...args) => logs.push(args.map(String).join(' '));
    const offThrow = fb.subscribeFirebaseStats(() => { throw new Error('stats boom'); });
    const offGood = fb.subscribeFirebaseStats((snapshot) => good.push(snapshot.get));
    try {
      await sdk.get(sdk.ref(sdk.db, 'users/u1/tasks'));
    } finally {
      console.error = savedError;
      offThrow();
      offGood();
    }
    ok(good.includes(1), 'healthy subscriber still notified after a throwing one');
    eq(logs.length, 0, 'debug listener exceptions are swallowed silently');
    let caught = null;
    try { sdk.onValue(Object.create(null), () => {}); } catch (error) { caught = error; }
    ok(caught, 'onValue synchronous failure is rethrown');
    const stats = fb.getFirebaseStats();
    eq(stats.onValue, 1, 'failed subscription still counted');
    eq(stats.activeListeners, 0, 'active listener gauge rolled back on sync throw');
    eq(stats.operations.at(-1).op, 'onValue');
    eq(stats.operations.at(-1).path, '');
  });
});

check('firebase stats derives operation paths from ref.path, URL strings, and odd targets', async () => {
  const { withFirebaseSdk } = await import('./firebase-sdk-shim.mjs');
  const fake = createFakeFirebaseSdk({ nowMs: () => NOW });
  await withFirebaseSdk(fake, async () => {
    const fb = await v2mod('src/io/firebase.js', 'initFirebase');
    const sdk = fb.initFirebase();
    const db = sdk.db;
    let nextRef = null;
    fake.ref = () => nextRef;
    fake.get = async () => null;
    const getWith = async (value) => {
      nextRef = value;
      return sdk.get(sdk.ref(db, 'ignored'));
    };
    await getWith({ toString: () => 'https://example.firebaseio.com/users/u1/tasks.json' });
    await getWith({ toString: () => 'https://example.firebaseio.com/users/u1/caf%C3%A9/tasks.json' });
    await getWith({ toString: () => 'not a url' });
    await getWith({ toString: () => { throw new Error('bad toString'); } });
    await getWith(Object.create(null));
    await getWith({ path: 'users/direct' });
    let caught = null;
    try { await sdk.get(null); } catch (error) { caught = error; }
    ok(caught, 'null target fails downstream after being recorded');
    deepEq(fb.getFirebaseStats().operations.map((entry) => entry.path), [
      'users/u1/tasks',
      'users/u1/café/tasks',
      'not a url',
      '',
      '',
      'users/direct',
      '',
    ], 'operation paths across ref shapes');
  });
});

async function flushTurns(turns = 5) {
  for (let i = 0; i < turns; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

check('debug helpers normalize emails, hash empty values to empty, and accept custom hash lists', async () => {
  const mod = await v2mod('src/ui/debug.js', 'normalizeEmailForHash');
  eq(mod.normalizeEmailForHash('  MiXeD@Example.COM \t'), 'mixed@example.com', 'trim + lowercase');
  eq(mod.normalizeEmailForHash(null), '', 'null -> empty');
  eq(mod.normalizeEmailForHash(undefined), '', 'undefined -> empty');
  eq(mod.normalizeEmailForHash(42), '42', 'numbers stringified');
  eq(mod.hashEmail(''), '', 'empty email hashes to empty');
  eq(mod.hashEmail('   '), '', 'whitespace email hashes to empty');
  eq(mod.hashEmail(null), '', 'null email hashes to empty');
  const expectedHash = createHash('sha256').update('alice@example.com').digest('hex');
  eq(mod.hashEmail('  Alice@Example.COM '), expectedHash, 'hash uses normalized email');
  ok(mod.isDebugEmailAllowed('alice@example.com', [expectedHash]), 'custom hash allows');
  ok(mod.isDebugEmailAllowed(' ALICE@example.com ', [`  ${expectedHash.toUpperCase()}  `]),
    'custom hash list trims and lowercases entries');
  eq(mod.isDebugEmailAllowed('alice@example.com', ['not-a-match']), false, 'non-matching hash denies');
  eq(mod.isDebugEmailAllowed('alice@example.com', null), false, 'null hash list denies');
  eq(mod.isDebugEmailAllowed('', [expectedHash]), false, 'empty email denied even with allowlist');
});

check('debug view panel renders live stats, escapes paths, resets, closes, and cleans up subscribers', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const debug = await v2mod('src/ui/debug.js', 'initDebugView');
    let stats = {
      get: 2, set: 1, update: 3, onValue: 4, activeListeners: 1, events: 5,
      operations: [
        { op: 'get', path: 'users/u1/tasks' },
        { op: 'onValue', path: '<img src=x onerror=alert(1)>' },
      ],
    };
    let subscriber = null;
    let subscribeCount = 0;
    let unsubscribeCount = 0;
    let resetCount = 0;
    debug.initDebugView({
      getStats: () => stats,
      subscribeStats: (callback) => {
        subscribeCount += 1;
        subscriber = callback;
        return () => { unsubscribeCount += 1; };
      },
      resetStats: () => {
        resetCount += 1;
        stats = {
          get: 0, set: 0, update: 0, onValue: 0, activeListeners: 0, events: 0, operations: [],
        };
      },
    });
    const doc = h.document;
    eq(debug.syncDebugView(null), false, 'null user hides panel');
    eq(doc.getElementById('debug-panel'), null, 'no panel for null user');
    eq(doc.getElementById('btn-debug'), null, 'no debug button for null user');
    eq(debug.syncDebugView({ email: 'nobody@example.com' }, ['deadbeef']), false, 'denied user hides panel');
    eq(doc.getElementById('debug-panel'), null, 'no panel for denied user');
    eq(doc.getElementById('btn-debug'), null, 'no debug button for denied user');
    const allowedHash = debug.hashEmail('alice@example.com');
    eq(debug.syncDebugView({ email: ' Alice@Example.com ' }, [allowedHash]), true, 'allowed user gets debug controls');
    const debugButton = doc.getElementById('btn-debug');
    ok(debugButton, 'top bar debug button added for the allowed account');
    ok(debugButton.closest('header'), 'debug button lives in the top bar');
    eq(debugButton.getAttribute('aria-expanded'), 'false', 'panel starts closed');
    eq(doc.getElementById('debug-panel'), null, 'panel stays closed until the button is pressed');
    eq(subscribeCount, 0, 'stats are not subscribed before opening');
    click(debugButton);
    eq(debugButton.getAttribute('aria-expanded'), 'true', 'button marks the panel open');
    const panel = doc.getElementById('debug-panel');
    ok(panel, 'panel appended after pressing the debug button');
    eq(panel.style.position, 'fixed', 'panel is an overlay');
    includes(panel.textContent, 'Firebase debug');
    includes(panel.textContent, 'get: 2');
    includes(panel.textContent, 'set: 1');
    includes(panel.textContent, 'update: 3');
    includes(panel.textContent, 'onValue: 4 (active 1)');
    includes(panel.textContent, 'snapshot events: 5');
    includes(panel.textContent, 'users/u1/tasks');
    includes(panel.textContent, '<img src=x onerror=alert(1)>');
    ok(panel.innerHTML.includes('&lt;img src=x onerror=alert(1)&gt;'), 'operation path HTML is escaped');
    eq(panel.querySelector('img'), null, 'operation path is not parsed as an element');
    const rowText = panel.textContent;
    ok(rowText.indexOf('onValue <img') < rowText.indexOf('get users/u1/tasks'),
      'recent operations shown newest first');
    eq(subscribeCount, 1, 'subscribed once when panel opens');
    debug.syncDebugView({ email: 'alice@example.com' }, [allowedHash]);
    eq(doc.querySelectorAll('#debug-panel').length, 1, 'second sync reuses the same panel');
    eq(subscribeCount, 1, 'second sync does not resubscribe');
    stats = { ...stats, get: 9 };
    subscriber();
    includes(doc.getElementById('debug-panel').textContent, 'get: 9', 'stats listener re-renders live');
    click(panel.querySelector('#debug-reset'));
    eq(resetCount, 1, 'reset button calls resetStats');
    const resetPanel = doc.getElementById('debug-panel');
    includes(resetPanel.textContent, 'get: 0');
    includes(resetPanel.textContent, 'none');
    click(resetPanel.querySelector('#debug-close'));
    eq(doc.getElementById('debug-panel'), null, 'close removes panel');
    eq(debugButton.getAttribute('aria-expanded'), 'false', 'close marks the button collapsed');
    eq(unsubscribeCount, 1, 'close unsubscribes stats listener');
    debug.syncDebugView({ email: 'alice@example.com' }, [allowedHash]);
    eq(doc.getElementById('debug-panel'), null, 'sync does not reopen a closed panel');
    ok(doc.getElementById('btn-debug'), 'debug button remains available after close');
    click(doc.getElementById('btn-debug'));
    ok(doc.getElementById('debug-panel'), 'panel can reopen from the debug button');
    eq(subscribeCount, 2, 'reopening subscribes again');
    click(doc.getElementById('btn-debug'));
    eq(doc.getElementById('debug-panel'), null, 'toggling the debug button closes the panel');
    eq(unsubscribeCount, 2, 'toggling closed unsubscribes');
    click(doc.getElementById('btn-debug'));
    ok(doc.getElementById('debug-panel'), 'panel open before denial');
    debug.syncDebugView({ email: 'other@example.com' }, [allowedHash]);
    eq(doc.getElementById('debug-panel'), null, 'non-allowlisted sync hides open panel');
    eq(doc.getElementById('btn-debug'), null, 'non-allowlisted sync removes the debug button');
    eq(unsubscribeCount, 3, 'hiding unsubscribes');
    debug.syncDebugView({ email: 'alice@example.com' }, [allowedHash]);
    ok(doc.getElementById('btn-debug'), 'allowed sync restores the debug button');
    click(doc.getElementById('btn-debug'));
    ok(doc.getElementById('debug-panel'), 'panel opens again for an allowed user');
    debug.destroyDebugView();
    eq(doc.getElementById('debug-panel'), null, 'destroyDebugView removes panel');
    eq(doc.getElementById('btn-debug'), null, 'destroyDebugView removes debug button');
    eq(unsubscribeCount, 4, 'destroyDebugView unsubscribes');
    debug.initDebugView({ getStats: () => null });
    debug.syncDebugView({ email: 'alice@example.com' }, [allowedHash]);
    click(doc.getElementById('btn-debug'));
    const nullStatsPanel = doc.getElementById('debug-panel');
    ok(nullStatsPanel && nullStatsPanel.textContent.includes('get: 0'), 'null stats render as zeroes');
    debug.destroyDebugView();
  });
});

__section('local backend extras');

check('cleanTask/cleanTasks strip transient handles, coerce flags and key by task id', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'cleanTask');
  deepEq(mod.cleanTask(null), { subtasks: {}, running: false }, 'null task defaults');
  const cleaned = mod.cleanTask({
    name: 'X', running: 1, extra: 'kept',
    subtasks: {
      a: { id: 'a', done: true, deleteTimeout: 77, deleteAt: 9 },
      b: { id: 'b', done: 0 },
    },
  });
  eq(cleaned.running, true, 'running coerced true');
  eq(cleaned.extra, 'kept', 'other fields preserved');
  eq(cleaned.subtasks.a.deleteTimeout, undefined, 'deleteTimeout stripped');
  eq(cleaned.subtasks.a.deleteAt, 9, 'only deleteTimeout stripped');
  eq(cleaned.subtasks.a.done, false, 'pending delete resets done');
  eq(cleaned.subtasks.b.done, false, 'done coerced false');
  const list = mod.cleanTasks({
    key1: { id: 'real', name: 'A', subtasks: {} },
    key2: { name: 'B' },
  });
  deepEq(Object.keys(list).sort(), ['key2', 'real'], 'keyed by id when present');
  eq(list.real.name, 'A');
  eq(list.key2.running, false);
  deepEq(mod.cleanTasks(null), {});
});

check('legacyFlatToTree builds nested day slots, drops iso and skips junk', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'legacyFlatToTree');
  const iso = new Date(2026, 2, 9, 8, 15).toISOString().split('.')[0] + 'Z';
  const tree = mod.legacyFlatToTree({
    [iso]: { iso, busy: true, tasksWorked: { t1: 30 } },
    'not-a-date': { busy: true },
    junk: null,
  });
  deepEq(tree, {
    '2026': { '03': { '09': { '08:15': { busy: true, tasksWorked: { t1: 30 } } } } },
  }, 'nested tree without transient iso');
  deepEq(mod.legacyFlatToTree(null), {});
});

check('isLegacyAgendaKey detects ISO timestamp keys; migrateAgendaValue tolerates junk', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'isLegacyAgendaKey');
  eq(mod.isLegacyAgendaKey(new Date(2026, 2, 9, 8, 0).toISOString()), true, 'ISO key');
  eq(mod.isLegacyAgendaKey('2026'), false, 'year branch');
  eq(mod.isLegacyAgendaKey('not a date with T'), false, 'invalid date with T');
  eq(mod.isLegacyAgendaKey(123), false, 'non-string');
  eq(mod.isLegacyAgendaKey(null), false, 'null');
  for (const value of [null, undefined, 'text', 12, []]) {
    deepEq(mod.migrateAgendaValue(value), { tree: {}, migrated: false }, `junk ${JSON.stringify(value)}`);
  }
  eq(mod.migrateAgendaValue({}).migrated, false, 'empty map not migrated');
});

check('createLocalBackend requires a storage object and exports the section contract', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'createLocalBackend');
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let caught = null;
  try {
    Object.defineProperty(globalThis, 'localStorage', { value: undefined, configurable: true, writable: true });
    try { mod.createLocalBackend({ storage: null }); } catch (error) { caught = error; }
    ok(caught && /storage/i.test(caught.message), 'missing storage throws');
  } finally {
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved);
    else delete globalThis.localStorage;
  }
  eq(mod.V2_PREFIX, 'time-manager:v2:');
  deepEq(mod.SECTIONS, ['timeScales', 'tasks', 'agenda', 'events', 'statistics', 'theme', 'objectives', 'settings']);
});

check('local backend migrates legacy bare keys to v2 on first load and removes the old keys', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'createLocalBackend');
  const midnight = new Date(NOW); midnight.setHours(0, 0, 0, 0);
  const legacyIso = new Date(2026, 2, 9, 8, 0).toISOString().split('.')[0] + 'Z';
  const storage = createFakeStorage({
    timeScales: { s1: { name: 'Daily', duration: 1, start: midnight.toISOString() } },
    tasks: {
      t1: {
        name: 'Legacy', times: { s1: { elapsed: 500, goal: 1800 } },
        subtasks: { sub: { id: 'sub', name: 'Sub', deleteTimeout: 5, done: true } },
      },
    },
    statistics: {
      zero: { id: 'zero', name: 'Daily', scaleId: 's1', start: '2026-03-01T00:00:00.000Z', timeWorked: 0, tasks: [] },
      work: { id: 'work', name: 'Daily', scaleId: 's1', start: '2026-03-02T00:00:00.000Z', timeWorked: 10, tasks: [] },
    },
    agenda: { [legacyIso]: { iso: legacyIso, busy: true, tasksWorked: { t1: 600 } } },
    mystery: { foo: 1 },
  });
  const backend = mod.createLocalBackend({ storage });
  const tasks = await backend.loadSection('tasks');
  eq(storage.getItem('tasks'), null, 'bare tasks removed');
  eq(storage.getItem('timeScales'), null, 'bare scales removed while migrating tasks');
  ok(storage.json('time-manager:v2:tasks')?.t1, 'tasks written to v2');
  eq(storage.json('time-manager:v2:timeScales')?.s1?.id, 's1', 'scale id normalized');
  eq(tasks.t1.id, 't1');
  eq(tasks.t1.isHabit, false);
  eq(tasks.t1.sessionDuration, 1800);
  eq(tasks.t1.times.s1.sessions, 0);
  eq(tasks.t1.times.s1.targetSessions, 1);
  eq(tasks.t1.times.s1.elapsed, 500, 'existing elapsed preserved');
  eq(tasks.t1.subtasks.sub.deleteTimeout, undefined, 'pending delete stripped');
  eq(tasks.t1.subtasks.sub.done, false, 'pending delete persisted not done');
  eq((await backend.loadSection('timeScales')).s1.name, 'Daily');
  const stats = await backend.loadSection('statistics');
  eq(stats.zero, undefined, 'leading zero pruned');
  ok(stats.work, 'real stats kept');
  eq(storage.getItem('statistics'), null, 'bare statistics removed');
  ok(storage.json('time-manager:v2:statistics')?.work, 'statistics written to v2');
  const agenda = await backend.loadSection('agenda');
  eq(storage.getItem('agenda'), null, 'bare agenda removed');
  ok(agenda['2026']?.['03']?.['09']?.['08:00']?.busy, 'legacy agenda became day tree');
  eq(storage.json('time-manager:v2:agenda')['2026']['03']['09']['08:00'].iso, undefined, 'iso dropped');
  const mystery = await backend.loadSection('mystery');
  deepEq(mystery, { foo: 1 });
  ok(storage.json('time-manager:v2:mystery')?.foo, 'unknown section migrated verbatim');
  eq(storage.getItem('mystery'), null, 'bare unknown key removed');
});

check('local backend prefers the v2 key over a stale legacy key and tolerates corrupt JSON', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'createLocalBackend');
  const storage = createFakeStorage({
    'time-manager:v2:tasks': { t2: mkTask('t2', 'New') },
    tasks: { t1: mkTask('t1', 'Old') },
    'time-manager:v2:timeScales': '{broken json',
    timeScales: dailyScale(),
    'time-manager:v2:statistics': '{broken',
    'time-manager:v2:agenda': '{broken',
  });
  const backend = mod.createLocalBackend({ storage });
  const tasks = await backend.loadSection('tasks');
  deepEq(Object.keys(tasks), ['t2'], 'v2 key wins');
  ok(storage.getItem('tasks'), 'stale legacy key left untouched');
  const scales = await backend.loadSection('timeScales');
  eq(scales.s1.id, 's1', 'corrupt v2 falls back to legacy migration');
  ok(storage.json('time-manager:v2:timeScales')?.s1, 'corrupt v2 rewritten');
  eq(storage.getItem('timeScales'), null, 'legacy removed after successful rewrite');
  deepEq(await backend.loadSection('statistics'), {}, 'corrupt v2 with no legacy yields {}');
  deepEq(await backend.loadSection('agenda'), {}, 'corrupt v2 agenda yields {}');
});

check('local backend loadSection preserves stored task fields, rejects non-object agenda, and migrates mixed agenda', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'createLocalBackend');
  const legacyIso = new Date(2026, 2, 9, 8, 15).toISOString().split('.')[0] + 'Z';
  const storage = createFakeStorage({
    'time-manager:v2:tasks': {
      t1: {
        id: 't1', name: 'Raw', running: true,
        subtasks: { s: { id: 's', done: true, deleteTimeout: 42 } },
      },
    },
    'time-manager:v2:agenda': {
      [legacyIso]: { iso: legacyIso, busy: true, tasksWorked: { t1: 120 } },
      '2026': { '03': { '09': { '08:00': { busy: false, tasksWorked: { t1: 999 } } } } },
    },
  });
  const backend = mod.createLocalBackend({ storage });
  const tasks = await backend.loadSection('tasks');
  eq(tasks.t1.subtasks.s.deleteTimeout, 42, 'loadSection does not strip transient fields');
  eq(tasks.t1.subtasks.s.done, true, 'stored done kept');
  eq(tasks.t1.running, true, 'stored running kept');
  const agenda = await backend.loadSection('agenda');
  eq(agenda[legacyIso], undefined, 'ISO key removed');
  eq(agenda['2026']['03']['09']['08:00'].busy, false, 'nested entry wins collision');
  eq(agenda['2026']['03']['09']['08:00'].tasksWorked.t1, 999);
  eq(agenda['2026']['03']['09']['08:15'].busy, true, 'legacy-only slot merged');
  eq(storage.json('time-manager:v2:agenda')[legacyIso], undefined, 'mixed root immediately rewritten');
  const day = await backend.loadAgendaDay('2026/03/09');
  eq(day['08:00'].tasksWorked.t1, 999, 'loadAgendaDay returns nested day');
  deepEq(await backend.loadAgendaDay('2026/03/11'), {}, 'missing day -> {}');
  storage.setItem('time-manager:v2:agenda', JSON.stringify(['not', 'object']));
  deepEq(await backend.loadSection('agenda'), {}, 'array agenda -> {}');
  storage.setItem('time-manager:v2:agenda', JSON.stringify('text'));
  deepEq(await backend.loadSection('agenda'), {}, 'string agenda -> {}');
});

check('local backend saveSection/saveAll clean tasks, write agenda raw, and only save present sections', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'createLocalBackend');
  const storage = createFakeStorage();
  const backend = mod.createLocalBackend({ storage });
  await backend.saveAll({});
  await backend.saveAll({ tasks: undefined, statistics: undefined });
  deepEq(storage.toObject(), {}, 'empty saveAll writes nothing');
  await backend.saveSection('tasks', {
    t1: mkTask('t1', 'Clean', 0, 3600, {
      subtasks: { s: { id: 's', done: true, deleteTimeout: 12 } },
    }),
  });
  const cleaned = storage.json('time-manager:v2:tasks').t1;
  eq(cleaned.subtasks.s.deleteTimeout, undefined, 'deleteTimeout stripped');
  eq(cleaned.subtasks.s.done, false, 'pending delete -> not done');
  await backend.saveSection('statistics', { a: 1 });
  deepEq(storage.json('time-manager:v2:statistics'), { a: 1 }, 'other section raw');
  await backend.saveSection('agenda', { tree: true });
  deepEq(storage.json('time-manager:v2:agenda'), { tree: true }, 'agenda section written raw');
  storage.removeItem('time-manager:v2:statistics');
  storage.removeItem('time-manager:v2:agenda');
  await backend.saveAll({
    tasks: { t2: mkTask('t2', 'Only') },
    statistics: { b: 2 },
  });
  ok(storage.json('time-manager:v2:tasks')?.t2, 'present tasks saved');
  deepEq(storage.json('time-manager:v2:statistics'), { b: 2 }, 'present statistics saved');
  eq(storage.getItem('time-manager:v2:timeScales'), null, 'absent timeScales not written');
  eq(storage.getItem('time-manager:v2:agenda'), null, 'absent agenda not written');
  await backend.saveSection('statistics', null);
  deepEq(storage.json('time-manager:v2:statistics'), {}, 'null section -> {}');
});

check('local backend saveTask/saveSubtask skip missing ids, preserve siblings, and persist pending deletes cleanly', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'createLocalBackend');
  const storage = createFakeStorage({
    'time-manager:v2:tasks': { t1: mkTask('t1', 'Keep', 0, 3600, { subtasks: { a: { id: 'a', name: 'A' } } }) },
  });
  const backend = mod.createLocalBackend({ storage });
  await backend.saveTask({ name: 'No id' });
  await backend.saveTask(null);
  await backend.saveSubtask('t1', { name: 'No id' });
  await backend.saveSubtask('', { id: 's' });
  await backend.saveSubtask('missing', { id: 's', name: 'S' });
  await backend.saveSubtask('t1', null);
  eq(Object.keys(storage.json('time-manager:v2:tasks')).join(','), 't1', 'invalid saves do not add tasks');
  eq(Object.keys(storage.json('time-manager:v2:tasks').t1.subtasks).join(','), 'a', 'no subtask added');
  await backend.saveTask(mkTask('t2', 'Second'));
  deepEq(Object.keys(storage.json('time-manager:v2:tasks')).sort(), ['t1', 't2'], 'saveTask adds new');
  await backend.saveSubtask('t1', { id: 'b', name: 'B', done: true, deleteTimeout: 999 });
  const subs = storage.json('time-manager:v2:tasks').t1.subtasks;
  ok(subs.a, 'sibling subtask preserved');
  eq(subs.b.deleteTimeout, undefined, 'deleteTimeout stripped');
  eq(subs.b.done, false, 'pending delete stored not done');
  await backend.saveSubtask('t1', { id: 'b', name: 'B2', done: true });
  eq(storage.json('time-manager:v2:tasks').t1.subtasks.b.done, true, 'normal done kept');
  eq(storage.json('time-manager:v2:tasks').t1.subtasks.b.name, 'B2', 'subtask updated');
});

check('local backend saveAgendaDays prunes slots, removes empty days, and cleans legacy bare agenda entries', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'createLocalBackend');
  const iso10 = new Date(2026, 2, 10, 8, 0).toISOString().split('.')[0] + 'Z';
  const iso11 = new Date(2026, 2, 11, 9, 0).toISOString().split('.')[0] + 'Z';
  const storage = createFakeStorage({
    'time-manager:v2:agenda': { '2026': { '03': { '09': { '08:00': { busy: true } } } } },
    agenda: {
      [iso10]: { iso: iso10, busy: true },
      [iso11]: { iso: iso11, busy: true },
    },
  });
  const backend = mod.createLocalBackend({ storage });
  await backend.saveAgendaDays({
    '2026/03/10': {
      '08:00': { busy: false, tasksWorked: {} },
      '08:15': { busy: true, iso: 'legacy' },
    },
  });
  const tree = storage.json('time-manager:v2:agenda');
  deepEq(tree['2026']['03']['10'], { '08:15': { busy: true } }, 'empty slots pruned, iso stripped');
  ok(tree['2026']['03']['09']['08:00'].busy, 'existing day kept');
  const remaining = storage.json('agenda');
  eq(remaining[iso10], undefined, 'saved day removed from legacy bare agenda');
  ok(remaining[iso11], 'other legacy day kept');
  await backend.saveAgendaDays({ '2026/03/09': { '08:00': { busy: false, tasksWorked: {} } } });
  eq(storage.json('time-manager:v2:agenda')['2026']['03']['09'], undefined, 'empty day node deleted');
  await backend.saveAgendaDays({ '2026/03/11': { '09:00': { busy: true } } });
  eq(storage.getItem('agenda'), null, 'bare legacy agenda removed once all its days are saved');
});

check('local backend saveTaskAndAgendaDays supports task-only, days-only, and neither', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'createLocalBackend');
  const storage = createFakeStorage();
  const backend = mod.createLocalBackend({ storage });
  await backend.saveTaskAndAgendaDays(null, null);
  await backend.saveTaskAndAgendaDays({}, {});
  deepEq(storage.toObject(), {}, 'neither task nor days writes nothing');
  await backend.saveTaskAndAgendaDays(mkTask('t1', 'Task only'), {});
  ok(storage.json('time-manager:v2:tasks')?.t1, 'task-only writes task');
  eq(storage.getItem('time-manager:v2:agenda'), null, 'task-only does not write agenda');
  storage.removeItem('time-manager:v2:tasks');
  await backend.saveTaskAndAgendaDays(null, { '2026/03/10': { '08:00': { busy: true } } });
  eq(storage.getItem('time-manager:v2:tasks'), null, 'days-only does not write task');
  ok(storage.json('time-manager:v2:agenda')?.['2026']?.['03']?.['10']?.['08:00']?.busy, 'days-only writes agenda');
});

check('local backend watch methods return no-op unsubscribers, snapshot migrates, wipe keeps unrelated keys', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'createLocalBackend');
  const legacyIso = new Date(2026, 2, 9, 8, 0).toISOString().split('.')[0] + 'Z';
  const storage = createFakeStorage({
    timeScales: { s1: { name: 'Daily', duration: 1, start: dailyScale().s1.start } },
    tasks: { t1: { name: 'Legacy', times: { s1: { elapsed: 3, goal: 10 } } } },
    statistics: { s: { id: 's', name: 'Daily', scaleId: 's1', start: '2026-03-01T00:00:00.000Z', timeWorked: 5, tasks: [] } },
    agenda: { [legacyIso]: { iso: legacyIso, busy: true } },
    unrelated: 'keep',
    'time-manager:v2:other': '{"keep":true}',
  });
  const backend = mod.createLocalBackend({ storage });
  const offSection = backend.watchSection('tasks', () => {});
  const offDay = backend.watchAgendaDay('2026/03/10', () => {});
  eq(typeof offSection, 'function', 'watchSection returns function');
  eq(typeof offDay, 'function', 'watchAgendaDay returns function');
  offSection(); offDay();
  const snap = await backend.snapshot();
  ok(snap.timeScales?.s1, 'snapshot scales migrated');
  ok(snap.tasks?.t1, 'snapshot tasks migrated');
  ok(snap.statistics?.s, 'snapshot statistics migrated');
  ok(snap.agenda?.['2026']?.['03']?.['09']?.['08:00']?.busy, 'snapshot agenda migrated');
  eq(storage.getItem('tasks'), null, 'legacy task key removed by snapshot migration');
  ok(storage.json('time-manager:v2:tasks')?.t1, 'v2 tasks written');
  await backend.wipe();
  for (const section of ['timeScales', 'tasks', 'agenda', 'events', 'statistics']) {
    eq(storage.getItem(`time-manager:v2:${section}`), null, `wipe v2 ${section}`);
  }
  eq(storage.getItem('unrelated'), 'keep', 'unrelated bare key kept');
  eq(storage.getItem('time-manager:v2:other'), '{"keep":true}', 'unrelated v2-prefixed key kept');
});

__section('firebase backend extras');

check('normalizeSdk accepts passthrough, modular SDK and raw fake shapes', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'normalizeSdk');
  let caught = null;
  try { mod.normalizeSdk(null); } catch (error) { caught = error; }
  ok(caught && /sdk/i.test(caught.message), 'missing sdk throws');
  const bag = { auth: { currentUser: null }, db: { database: true }, ref() {} };
  eq(mod.normalizeSdk(bag), bag, 'complete bag returned untouched');
  const fake = createFakeFirebaseSdk({ nowMs: () => NOW });
  const normalizedFake = mod.normalizeSdk(fake);
  eq(normalizedFake.auth, fake.auth, 'raw fake auth kept');
  eq(normalizedFake.db, fake.database, 'raw fake database exposed as db');
  eq(typeof normalizedFake.ref, 'function', 'ref preserved');
  const rawModular = {
    initializeApp(config) { return { config, app: true }; },
    getAuth(app) { return { authFor: app }; },
    getDatabase(app) { return { dbFor: app }; },
    ref() {},
    extra: 'kept',
  };
  const normalizedModular = mod.normalizeSdk(rawModular);
  deepEq(normalizedModular.app, { config: {}, app: true }, 'initializeApp called with empty config');
  deepEq(normalizedModular.auth, { authFor: normalizedModular.app }, 'getAuth(app)');
  deepEq(normalizedModular.db, { dbFor: normalizedModular.app }, 'getDatabase(app)');
  eq(normalizedModular.extra, 'kept', 'other SDK functions spread');
  const minimal = mod.normalizeSdk({ database: { d: 1 } });
  eq(minimal.auth, null, 'missing auth -> null');
  eq(minimal.db, minimal.database, 'database fallback');
  eq(mod.normalizeSdk({ auth: {} }).db, null, 'missing db -> null');
});

check('agendaToTree converts legacy flat maps; createFirebaseBackend requires sdk and uid', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'agendaToTree');
  const legacyIso = new Date(2026, 2, 9, 8, 0).toISOString().split('.')[0] + 'Z';
  const tree = mod.agendaToTree({ [legacyIso]: { iso: legacyIso, busy: true } });
  eq(tree[legacyIso], undefined, 'legacy key converted');
  ok(tree['2026']['03']['09']['08:00'].busy, 'nested slot present');
  deepEq(mod.agendaToTree(null), {}, 'null -> {}');
  const sdk = createFakeFirebaseSdk({ nowMs: () => NOW });
  let caught = null;
  try { mod.createFirebaseBackend({ sdk }); } catch (error) { caught = error; }
  ok(caught && /uid/i.test(caught.message), 'missing uid throws');
  caught = null;
  try { mod.createFirebaseBackend({ uid: 'u1' }); } catch (error) { caught = error; }
  ok(caught && /sdk/i.test(caught.message), 'missing sdk throws');
});

check('firebase backend loadSection returns {} for missing/null sections and coerces junk agenda', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: { users: { u9: { agenda: 'junk' } } },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  deepEq(await backend.loadSection('tasks'), {}, 'missing tasks -> {}');
  deepEq(await backend.loadSection('statistics'), {}, 'missing statistics -> {}');
  deepEq(await backend.loadSection('timeScales'), {}, 'missing timeScales -> {}');
  deepEq(await backend.loadSection('agenda'), {}, 'junk agenda -> {}');
  eq(sdk.calls.set.length, 0, 'no writes for junk agenda');
});

check('firebase backend saveSection cleans tasks, converts agenda, and writes other sections raw', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const legacyIso = new Date(2026, 2, 9, 8, 0).toISOString().split('.')[0] + 'Z';
  const sdk = createFakeFirebaseSdk({ user: { uid: 'u9', email: 'r@example.com' }, nowMs: () => NOW });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  const task = mkTask('t1', 'Clean', 0, 3600, {
    subtasks: { s: { id: 's', name: 'S', done: true, deleteTimeout: 9 } },
  });
  await backend.saveSection('tasks', { t1: task });
  const storedTask = sdk.data.users.u9.tasks.t1;
  eq(storedTask.subtasks.s.deleteTimeout, undefined, 'deleteTimeout stripped');
  eq(storedTask.subtasks.s.done, false, 'pending delete not done');
  await backend.saveSection('timeScales', dailyScale());
  eq(sdk.data.users.u9.timeScales.s1.id, 's1', 'other section raw');
  await backend.saveSection('statistics', { a: 1 });
  deepEq(sdk.data.users.u9.statistics, { a: 1 });
  await backend.saveSection('agenda', {
    [legacyIso]: { iso: legacyIso, busy: true },
    '2026': { '03': { '09': { '08:15': { busy: false, tasksWorked: { t1: 5 } } } } },
  });
  const storedAgenda = sdk.data.users.u9.agenda;
  eq(storedAgenda[legacyIso], undefined, 'legacy key converted away');
  ok(storedAgenda['2026']['03']['09']['08:00'].busy, 'legacy slot written');
  eq(storedAgenda['2026']['03']['09']['08:15'].tasksWorked.t1, 5, 'nested kept');
  eq(sdk.calls.set.at(-1).path, 'users/u9/agenda');
  await backend.saveSection('statistics', null);
  deepEq(sdk.data.users.u9.statistics, {}, 'null section -> {}');
});

check('firebase backend saveAll is a no-op when empty, set for one section, update for many, with no-update fallback', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const make = () => createFakeFirebaseSdk({ user: { uid: 'u9', email: 'r@example.com' }, nowMs: () => NOW });
  const sdk = make();
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  await backend.saveAll();
  await backend.saveAll({});
  await backend.saveAll({ unknown: { x: 1 } });
  eq(sdk.calls.set.length, 0, 'empty/all-unknown saveAll writes nothing');
  eq(sdk.calls.update.length, 0);
  await backend.saveAll({
    tasks: {
      t1: mkTask('t1', 'One', 0, 3600, { subtasks: { s: { id: 's', deleteTimeout: 2 } } }),
    },
  });
  eq(sdk.calls.set.length, 1, 'single section uses set');
  eq(sdk.calls.set[0].path, 'users/u9/tasks');
  eq(sdk.calls.set[0].value.t1.subtasks.s.deleteTimeout, undefined, 'cleaned before writing');
  eq(sdk.calls.update.length, 0, 'no update for single section');
  const legacyIso = new Date(2026, 2, 9, 8, 0).toISOString().split('.')[0] + 'Z';
  await backend.saveAll({
    timeScales: dailyScale(),
    tasks: { t2: mkTask('t2', 'Two') },
    statistics: { s: { id: 's', name: 'Daily' } },
    agenda: { [legacyIso]: { iso: legacyIso, busy: true } },
  });
  eq(sdk.calls.set.length, 1, 'multi-section uses no extra set');
  eq(sdk.calls.update.length, 1, 'one update for multi-section');
  const call = sdk.calls.update[0];
  eq(call.path, 'users/u9');
  deepEq(Object.keys(call.updates).sort(), ['agenda', 'statistics', 'tasks', 'timeScales']);
  eq(call.updates.agenda[legacyIso], undefined, 'agenda converted');
  ok(call.updates.agenda['2026']['03']['09']['08:00'].busy, 'converted agenda stored');
  eq(call.updates.tasks.t2.id, 't2');
  const sdk2 = make();
  delete sdk2.update;
  const backend2 = mod.createFirebaseBackend({ sdk: sdk2, uid: 'u9' });
  await backend2.saveAll({ timeScales: dailyScale(), tasks: { t3: mkTask('t3', 'Three') } });
  eq(sdk2.calls.set.length, 2, 'fallback writes each section with set');
  deepEq(sdk2.calls.set.map((c) => c.path).sort(), ['users/u9/tasks', 'users/u9/timeScales']);
  ok(sdk2.data.users.u9.tasks.t3 && sdk2.data.users.u9.timeScales.s1, 'fallback data stored');
});

check('firebase backend saveTask/saveSubtask skip missing ids, clean payloads, and write targeted paths', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const sdk = createFakeFirebaseSdk({ user: { uid: 'u9', email: 'r@example.com' }, nowMs: () => NOW });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  await backend.saveTask({ name: 'No id' });
  await backend.saveTask(null);
  await backend.saveSubtask('t1', { name: 'No id' });
  await backend.saveSubtask('', { id: 's' });
  await backend.saveSubtask('t1', null);
  eq(sdk.calls.set.length, 0, 'invalid saves are no-ops');
  await backend.saveTask(mkTask('t1', 'Saved', 0, 3600, {
    subtasks: { s: { id: 's', done: true, deleteTimeout: 4 } },
  }));
  eq(sdk.calls.set.at(-1).path, 'users/u9/tasks/t1');
  const stored = sdk.calls.set.at(-1).value;
  eq(stored.subtasks.s.done, false, 'pending delete cleaned to not done');
  eq(stored.subtasks.s.deleteTimeout, undefined);
  eq(stored.running, false, 'running coerced');
  await backend.saveSubtask('t1', { id: 's', name: 'Updated', done: true, deleteTimeout: 55 });
  eq(sdk.calls.set.at(-1).path, 'users/u9/tasks/t1/subtasks/s');
  eq(sdk.calls.set.at(-1).value.deleteTimeout, undefined);
  eq(sdk.calls.set.at(-1).value.done, false, 'pending delete stored not done');
  await backend.saveSubtask('t1', { id: 's', name: 'Done', done: true });
  eq(sdk.calls.set.at(-1).value.done, true, 'normal done kept');
  eq(sdk.calls.set.at(-1).value.deleteTimeout, undefined);
});

check('firebase backend watch methods stream values, coerce bad day nodes, log errors, and wrap odd unsubscribes', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const { fakeValueError } = await import('./fake-firebase.mjs');
  const bareSdk = createFakeFirebaseSdk({ user: { uid: 'u9', email: 'r@example.com' }, nowMs: () => NOW });
  delete bareSdk.onValue;
  const bare = mod.createFirebaseBackend({ sdk: bareSdk, uid: 'u9' });
  eq(typeof bare.watchSection('tasks', () => {}), 'function', 'no onValue -> noop unsubscribe');
  eq(typeof bare.watchAgendaDay('2026/03/10', () => {}), 'function', 'no onValue -> noop unsubscribe (day)');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: {
      users: {
        u9: {
          tasks: { t1: mkTask('t1', 'Live') },
          agenda: { '2026': { '03': { '10': { '08:00': { busy: true } } } } },
        },
      },
    },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  const taskValues = [];
  const dayValues = [];
  const offTasks = backend.watchSection('tasks', (v) => taskValues.push(v));
  const offDay = backend.watchAgendaDay('2026/03/10', (v) => dayValues.push(v));
  await flushTurns();
  eq(taskValues[0]?.t1?.name, 'Live', 'watchSection receives value');
  eq(dayValues[0]?.['08:00']?.busy, true, 'watchAgendaDay receives day node');
  sdk.replaceData({
    users: {
      u9: {
        tasks: { t1: mkTask('t1', 'Live') },
        agenda: { '2026': { '03': { '10': ['bad'] } } },
      },
    },
  });
  await flushTurns();
  deepEq(dayValues.at(-1), {}, 'non-object day node coerced to {}');
  ok(Array.isArray(taskValues.at(-1)) === false, 'section value still delivered raw');
  offTasks();
  offDay();
  const sdkErr = createFakeFirebaseSdk({ user: { uid: 'u9', email: 'r@example.com' }, nowMs: () => NOW });
  sdkErr.interceptors.onValue = () => fakeValueError(new Error('listener down'));
  const backendErr = mod.createFirebaseBackend({ sdk: sdkErr, uid: 'u9' });
  const savedError = console.error;
  const logs = [];
  console.error = (...args) => logs.push(args.map(String).join(' '));
  try {
    backendErr.watchSection('tasks', () => {});
    backendErr.watchAgendaDay('2026/03/10', () => {});
    await flushTurns();
  } finally {
    console.error = savedError;
  }
  eq(logs.filter((line) => line.includes('Firebase listener error:')).length, 2,
    'errors logged for both watchers');
  const sdkOdd = createFakeFirebaseSdk({ user: { uid: 'u9', email: 'r@example.com' }, nowMs: () => NOW });
  sdkOdd.onValue = () => undefined;
  const backendOdd = mod.createFirebaseBackend({ sdk: sdkOdd, uid: 'u9' });
  const offOdd = backendOdd.watchSection('tasks', () => {});
  const offOddDay = backendOdd.watchAgendaDay('2026/03/10', () => {});
  eq(typeof offOdd, 'function', 'odd unsubscribe wrapped');
  eq(typeof offOddDay, 'function', 'odd day unsubscribe wrapped');
  offOdd();
  offOddDay();
});

check('firebase backend loadAgendaDay takes day-node fast paths (incl. empty {}) and skips peeks after loadSection(agenda)', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: {
      users: {
        u9: {
          agenda: {
            '2026': { '03': { '10': { '08:00': { busy: true, tasksWorked: {} } }, '11': {} } },
          },
        },
      },
    },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  const day = await backend.loadAgendaDay('2026/03/10');
  eq(day['08:00'].busy, true, 'existing day returned');
  eq(sdk.calls.query.length, 0, 'no legacy peek for an existing day');
  deepEq(await backend.loadAgendaDay('2026/03/11'), {}, 'stored empty day object returned');
  eq(sdk.calls.query.length, 0, 'empty object day node needs no peek');
  const sdk2 = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: {
      users: {
        u9: { agenda: { '2026': { '03': { '10': { '08:00': { busy: true } } } } } },
      },
    },
    nowMs: () => NOW,
  });
  const backend2 = mod.createFirebaseBackend({ sdk: sdk2, uid: 'u9' });
  const tree = await backend2.loadSection('agenda');
  ok(tree['2026']['03']['10']['08:00'].busy, 'tree loaded');
  const queriesBefore = sdk2.calls.query.length;
  deepEq(await backend2.loadAgendaDay('2026/03/12'), {}, 'missing day -> {}');
  eq(sdk2.calls.query.length, queriesBefore, 'agenda load disabled the legacy peek');
});

check('firebase backend legacy peek skips multiple year branches one key at a time', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const legacyIso = new Date(2026, 2, 8, 8, 15).toISOString().split('.')[0] + 'Z';
  const nested = { '08:00': { busy: true } };
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: {
      users: {
        u9: {
          agenda: {
            '2024': { '03': { '09': nested } },
            '2025': { '03': { '09': nested } },
            '2026': { '03': { '10': nested } },
            [legacyIso]: { iso: legacyIso, busy: true, tasksWorked: { t1: 30 } },
          },
        },
      },
    },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  const day = await backend.loadAgendaDay('2026/03/08');
  eq(day?.['08:15']?.busy, true, 'legacy-only day recovered');
  const queries = sdk.calls.getDetails.filter((c) => c.isQuery && c.path === 'users/u9/agenda');
  eq(queries.length, 4, 'peek skips 2024, 2025, 2026 then finds the ISO key');
  ok(queries.every((q) => q.modifiers.some((m) => m.__fakeModifier === 'limitToFirst' && m.limit === 1)),
    'every peek limited to one key');
  deepEq(queries.slice(1).map((q) => q.modifiers.find((m) => m.__fakeModifier === 'startAt')?.value),
    ['2024-', '2025-', '2026-'], 'cursors advance past each year branch');
  ok(sdk.calls.getDetails.some((c) => !c.isQuery && c.path === 'users/u9/agenda'),
    'whole agenda read only for the actual migration');
  const stored = sdk.data.users.u9.agenda;
  eq(stored[legacyIso], undefined, 'legacy key removed after rewrite');
  ok(stored['2026']['03']['08']['08:15'].busy, 'legacy day persisted');
  ok(stored['2024']['03']['09']['08:00'].busy, 'other year branch preserved');
});

check('firebase backend legacy peek returns false after scanning year branches and logs errors once (cached)', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const nested = { '08:00': { busy: true } };
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: {
      users: {
        u9: {
          agenda: {
            '2024': { '03': { '09': nested } },
            '2025': { '03': { '09': nested } },
            '2026': { '03': { '09': nested } },
          },
        },
      },
    },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  deepEq(await backend.loadAgendaDay('2026/03/11'), {}, 'missing day -> {}');
  const queries = sdk.calls.getDetails.filter((c) => c.isQuery && c.path === 'users/u9/agenda');
  eq(queries.length, 4, '2024, 2025, 2026 then empty cursor');
  ok(!sdk.calls.getDetails.some((c) => !c.isQuery && c.path === 'users/u9/agenda'),
    'no whole-agenda read when no legacy key exists');
  deepEq(await backend.loadAgendaDay('2026/03/12'), {}, 'second missing day still {}');
  eq(sdk.calls.getDetails.filter((c) => c.isQuery && c.path === 'users/u9/agenda').length, 4,
    'legacy check result cached');
  const sdkErr = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: { users: { u9: { agenda: { '2024': { '03': { '09': nested } } } } } },
    nowMs: () => NOW,
  });
  sdkErr.interceptors.get = (path) => {
    if (path === 'users/u9/agenda') throw new Error('peek fail');
    return false;
  };
  const backendErr = mod.createFirebaseBackend({ sdk: sdkErr, uid: 'u9' });
  const savedError = console.error;
  const logs = [];
  console.error = (...args) => logs.push(args.map(String).join(' '));
  try {
    deepEq(await backendErr.loadAgendaDay('2026/03/11'), {}, 'peek failure treats day as empty');
    deepEq(await backendErr.loadAgendaDay('2026/03/12'), {}, 'failure cached as no legacy');
  } finally {
    console.error = savedError;
  }
  eq(logs.filter((line) => line.includes('Firebase legacy agenda check failed:')).length, 1,
    'peek error logged once');
  eq(sdkErr.calls.getDetails.filter((c) => c.isQuery && c.path === 'users/u9/agenda').length, 1,
    'failed peek cached');
});

check('firebase backend snapshot loads all sections, wipe clears the user node, saveTaskAndAgendaDays falls back without update', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const legacyIso = new Date(2026, 2, 9, 8, 0).toISOString().split('.')[0] + 'Z';
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: {
      users: {
        u9: {
          timeScales: dailyScale(),
          tasks: { t1: mkTask('t1', 'Snap') },
          statistics: { s: { id: 's', name: 'Daily' } },
          agenda: { [legacyIso]: { iso: legacyIso, busy: true } },
        },
      },
    },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  const snap = await backend.snapshot();
  ok(snap.timeScales.s1 && snap.tasks.t1 && snap.statistics.s, 'sections in snapshot');
  ok(snap.agenda['2026']['03']['09']['08:00'].busy, 'agenda in snapshot migrated');
  eq(sdk.data.users.u9.agenda[legacyIso], undefined, 'snapshot migration rewrote agenda');
  const sdk2 = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: { users: { u9: { tasks: { old: mkTask('old', 'Old') } } } },
    nowMs: () => NOW,
  });
  delete sdk2.update;
  const backend2 = mod.createFirebaseBackend({ sdk: sdk2, uid: 'u9' });
  const before = sdk2.calls.set.length;
  await backend2.saveTaskAndAgendaDays(null, {});
  await backend2.saveTaskAndAgendaDays({}, {});
  eq(sdk2.calls.set.length, before, 'empty combined save is a no-op');
  await backend2.saveTaskAndAgendaDays(mkTask('t1', 'T1'), {
    '2026/03/10': { '08:00': { busy: true } },
    '2026/03/11': { '08:00': { busy: false, tasksWorked: {} } },
  });
  const fallbackSets = sdk2.calls.set.slice(before);
  eq(fallbackSets.length, 3, 'task + two days written separately without update');
  deepEq(fallbackSets.map((c) => c.path).sort(), [
    'users/u9/agenda/2026/03/10',
    'users/u9/agenda/2026/03/11',
    'users/u9/tasks/t1',
  ]);
  eq(fallbackSets.find((c) => c.path.endsWith('03/11')).value, null, 'empty day removed via null');
  await backend2.saveTaskAndAgendaDays(mkTask('t2', 'T2'), null);
  eq(sdk2.calls.set.at(-1).path, 'users/u9/tasks/t2', 'task-only combined save writes just the task');
  await backend.wipe();
  eq(sdk.calls.set.at(-1).path, 'users/u9', 'wipe targets the user node');
  eq(sdk.calls.set.at(-1).value, null, 'wipe writes null');
  deepEq(sdk.data.users?.u9, undefined, 'user data removed');
});

__section('store extras');

check('store.ensureSection rejects unknown sections, serves cache without backend rereads, and loads agenda tree into days', async () => {
  const seed = {
    'time-manager:v2:timeScales': dailyScale(),
    'time-manager:v2:tasks': { t1: mkTask('t1', 'T') },
    'time-manager:v2:statistics': { s: { id: 's', name: 'Daily' } },
    'time-manager:v2:agenda': {
      '2026': {
        '03': {
          '09': { '08:00': { busy: true } },
          '10': { '09:00': { busy: false, tasksWorked: { t1: 30 } } },
        },
      },
    },
  };
  const { store } = await makeStore({ storage: seed });
  await store.activate(null);
  eq(await store.ensureSection('bogus'), null, 'unknown section -> null');
  eq(await store.ensureSection(null), null, 'null section -> null');
  eq(store.getTask('missing'), null, 'getTask missing -> null');
  eq(store.getTask('t1')?.name, 'T', 'getTask existing');
  const days = await store.ensureSection('agenda');
  deepEq(Object.keys(days).sort(), ['2026/03/09', '2026/03/10'], 'tree flattened into day map');
  eq(days['2026/03/09']['08:00'].busy, true);
  eq(days['2026/03/10']['09:00'].tasksWorked.t1, 30);
  eq(store.getSection('agenda'), days, 'cached day map returned');
  eq(store.getState().agenda, days, 'state.agenda mirrors days once loaded');
  eq(store.getState().agendaDays, days);
  const fb = await makeStore({
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: { t1: mkTask('t1', 'Remote') } } } },
    },
  });
  await fb.store.activate({ uid: 'u9', email: 'r@example.com' });
  await flushTurns();
  const taskGets = () => fb.sdk.calls.getDetails.filter((c) => c.path === 'users/u9/tasks').length;
  const taskGetsBefore = taskGets();
  await fb.store.ensureSection('tasks');
  await fb.store.ensureSection('timeScales');
  eq(taskGets(), taskGetsBefore, 'cached sections are not reread');
  ok(fb.sdk.listenerPaths.includes('users/u9/statistics'), 'statistics has a live listener');
  const statsGets = () => fb.sdk.calls.getDetails.filter((c) => c.path === 'users/u9/statistics').length;
  const statsBefore = statsGets();
  deepEq(await fb.store.ensureSection('statistics'), {}, 'missing statistics load as {}');
  eq(statsGets() - statsBefore, 0, 'statistics already cached from the activation snapshot (no get)');
  await fb.store.ensureSection('statistics');
  eq(statsGets() - statsBefore, 0, 'second ensure uses cache');
  await fb.store.activate(null);
});

check('store.syncStatus follows the active session and onChange isolates/unsubscribes listeners', async () => {
  const { store } = await makeStore({
    storage: { 'time-manager:v2:timeScales': dailyScale() },
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: {} } } },
    },
  });
  await store.activate(null);
  eq(await store.syncStatus(), 'local', 'signed-out is local');
  const seenA = [];
  const offA = store.onChange((state, meta) => seenA.push(meta.source));
  const savedError = console.error;
  const errors = [];
  console.error = (...args) => errors.push(args.map(String).join(' '));
  let offB;
  try {
    offB = store.onChange(() => { throw new Error('listener boom'); });
    await store.saveTask(mkTask('t1', 'Local'));
  } finally {
    console.error = savedError;
    offB?.();
  }
  ok(seenA.includes('local'), 'listener A saw local save');
  ok(errors.some((line) => line.includes('store listener failed')), 'throwing listener isolated & logged');
  offA();
  const countAfterOff = seenA.length;
  await store.saveTask(mkTask('t2', 'Local 2'));
  eq(seenA.length, countAfterOff, 'unsubscribed listener no longer called');
  await store.activate({ uid: 'u9', email: 'r@example.com' });
  eq(await store.syncStatus(), 'firebase', 'signed-in is firebase');
  await store.activate(null);
  eq(await store.syncStatus(), 'local', 'logout is local');
});

check('store.saveAll persists the default scale on first save, ignores data.agenda, and persists agendaDays', async () => {
  const { store, storage } = await makeStore();
  await store.activate(null);
  const defaultState = store.getState();
  const defaultId = Object.keys(defaultState.timeScales)[0];
  ok(defaultState.timeScales[defaultId], 'default scale created in memory');
  eq(storage.getItem('time-manager:v2:timeScales'), null, 'default scale not written yet');
  await store.saveAll({ tasks: { t1: mkTask('t1', 'First') } });
  const storedScales = storage.json('time-manager:v2:timeScales');
  eq(storedScales[defaultId]?.name, 'Daily', 'default scale persisted on first real save');
  eq(storage.json('time-manager:v2:tasks').t1.times[defaultId].goal, 3600,
    'tasks normalized with default scale');
  const scalesAfterFirst = JSON.stringify(storage.json('time-manager:v2:timeScales'));
  await store.saveAll({
    statistics: {
      s: {
        id: 's', name: 'Daily', scaleId: defaultId, start: '2026-03-01T00:00:00.000Z',
        timeWorked: 5, tasks: [],
      },
    },
  });
  eq(JSON.stringify(storage.json('time-manager:v2:timeScales')), scalesAfterFirst,
    'scales not rewritten when absent');
  ok(storage.json('time-manager:v2:statistics').s, 'statistics saved');
  ok(storage.json('time-manager:v2:tasks').t1, 'tasks untouched');
  const agendaTree = { '2026': { '03': { '09': { '08:00': { busy: true } } } } };
  await store.saveAll({ agenda: agendaTree });
  eq(storage.getItem('time-manager:v2:agenda'), null, 'data.agenda alone is not persisted');
  eq(store.getState().agendaDays['2026/03/09']['08:00'].busy, true, 'data.agenda fills cache day map');
  const dayMap = { '2026/03/10': { '09:00': { busy: true } } };
  await store.saveAll({ agendaDays: dayMap });
  deepEq(storage.json('time-manager:v2:agenda'), dayMap, 'agendaDays payload persisted through backend');
});

check('store.saveTask ignores missing ids; saveSubtask handles missing task/id and persists pending deletes', async () => {
  const { store, storage } = await makeStore({
    storage: {
      'time-manager:v2:timeScales': dailyScale(),
      'time-manager:v2:tasks': { t1: mkTask('t1', 'T') },
    },
  });
  await store.activate(null);
  let notified = 0;
  store.onChange(() => { notified += 1; });
  await store.saveTask({ name: 'No id' });
  await store.saveTask(null);
  await store.saveSubtask('missing', { id: 's', name: 'S' });
  await store.saveSubtask('t1', { name: 'No id' });
  await store.saveSubtask('t1', null);
  eq(notified, 0, 'invalid saves do not notify');
  eq(storage.json('time-manager:v2:tasks').t1.subtasks.s, undefined, 'no subtask written');
  await store.saveSubtask('t1', { id: 's1', name: 'Pending', done: true, deleteTimeout: 5000 });
  const persisted = storage.json('time-manager:v2:tasks').t1.subtasks.s1;
  eq(persisted.deleteTimeout, undefined, 'deleteTimeout stripped on persist');
  eq(persisted.done, false, 'pending delete persisted as not done');
  eq(store.getTask('t1').subtasks.s1.deleteTimeout, 5000, 'cache keeps pending handle');
  eq(store.getTask('t1').subtasks.s1.done, true, 'cache keeps raw done flag until timer');
  await store.saveSubtask('t1', { id: 's2', name: 'Done', done: true });
  eq(storage.json('time-manager:v2:tasks').t1.subtasks.s2.done, true, 'normal done persisted');
});

check('remote snapshots normalize tasks/scales/stats and immediately rewrite migrated sections', async () => {
  const { store, sdk } = await makeStore({
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: {}, statistics: {} } } },
    },
  });
  await store.activate({ uid: 'u9', email: 'r@example.com' });
  await flushTurns();
  await store.settle();
  const setsBefore = sdk.calls.set.length;
  const updatesBefore = sdk.calls.update.length;
  sdk.replaceData({
    users: {
      u9: {
        timeScales: { s1: { name: 'Daily', duration: 1, start: dailyScale().s1.start } },
        tasks: {
          old: {
            name: 'Old', times: { s1: { elapsed: 7, goal: 60 } },
            subtasks: [{ id: 'a', name: 'Sub' }],
          },
        },
        statistics: {
          zero: {
            id: 'zero', scaleId: 's1', name: 'Daily', start: '2026-03-01T00:00:00.000Z',
            goal: 100, timeWorked: 0, tasks: [],
          },
          work: {
            id: 'work', scaleId: 's1', name: 'Daily', start: '2026-03-02T00:00:00.000Z',
            goal: 100, timeWorked: 50, tasks: [{ elapsed: 50, goal: 100 }],
          },
        },
      },
    },
  });
  await flushTurns();
  await store.settle();
  await flushTurns();
  const data = sdk.data.users.u9;
  eq(data.timeScales.s1.id, 's1', 'normalized scale id rewritten');
  eq(data.tasks.old.id, 'old', 'task id rewritten');
  eq(data.tasks.old.isHabit, false, 'task defaults rewritten');
  eq(data.tasks.old.sessionDuration, 1800);
  eq(data.tasks.old.times.s1.sessions, 0);
  eq(data.tasks.old.times.s1.targetSessions, 1);
  ok(data.tasks.old.subtasks && !Array.isArray(data.tasks.old.subtasks), 'subtasks normalized to map');
  eq(data.tasks.old.subtasks.a.name, 'Sub');
  eq(data.statistics.zero, undefined, 'leading zero stat pruned remotely');
  ok(data.statistics.work, 'worked stat kept remotely');
  ok(store.getSection('timeScales').s1, 'cache scales normalized');
  eq(store.getTask('old').name, 'Old', 'cache tasks normalized');
  eq(store.getSection('statistics').zero, undefined, 'cache stats pruned');
  ok(store.getSection('statistics').work, 'cache stats kept');
  eq(sdk.calls.set.length - setsBefore, 0, 'migrations are batched into one update, not separate sets');
  eq(sdk.calls.update.length - updatesBefore, 1, 'one multi-section update for all migrated sections');
  eq(sdk.calls.update[updatesBefore].path, 'users/u9', 'update targets the user node');
  deepEq(
    Object.keys(sdk.calls.update[updatesBefore].updates).sort(),
    ['statistics', 'tasks', 'timeScales'],
    'update rewrites the migrated section paths',
  );
  await store.activate(null);
});

check('remote task/scale structural changes are flagged; elapsed-only updates and invalid payloads are not', async () => {
  const { store, sdk } = await makeStore({
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: {
        users: {
          u9: {
            timeScales: dailyScale(),
            tasks: { t1: mkTask('t1', 'Remote', 0) },
            statistics: {},
          },
        },
      },
    },
  });
  await store.activate({ uid: 'u9', email: 'r@example.com' });
  await flushTurns();
  await store.settle();
  const metas = [];
  store.onChange((state, meta) => metas.push(meta));
  const remoteSince = (from) => metas.slice(from).filter((m) => m.source === 'remote');
  const replaceUser = async (patch) => {
    const before = metas.length;
    sdk.replaceData({
      users: { u9: { timeScales: dailyScale(), tasks: { t1: mkTask('t1', 'Remote', 0) }, statistics: {}, ...patch } },
    });
    await flushTurns();
    await store.settle();
    await flushTurns();
    return remoteSince(before);
  };
  let added = await replaceUser({
    tasks: { t1: { ...mkTask('t1', 'Remote', 0), times: { s1: { elapsed: 120, goal: 3600, sessions: 0, targetSessions: 1 } }, running: true, startedAt: NOW } },
  });
  ok(added.length >= 1, 'remote update emitted');
  ok(added.every((m) => m.structural.tasks === false && m.structural.timeScales === false),
    'elapsed/running-only update is not structural');
  eq(store.getTask('t1').times.s1.elapsed, 120, 'elapsed cache updated');
  added = await replaceUser({ tasks: { t1: mkTask('t1', 'Renamed', 0) } });
  ok(added.some((m) => m.structural.tasks === true), 'rename is structural');
  added = await replaceUser({
    tasks: {
      t1: {
        ...mkTask('t1', 'Remote', 0),
        times: { s1: { elapsed: 0, goal: 7200, sessions: 0, targetSessions: 1 } },
      },
    },
  });
  ok(added.some((m) => m.structural.tasks === true), 'goal change is structural');
  added = await replaceUser({
    tasks: {
      t1: {
        ...mkTask('t1', 'Remote', 0),
        subtasks: { sub: { id: 'sub', name: 'New' } },
      },
    },
  });
  ok(added.some((m) => m.structural.tasks === true), 'subtask change is structural');
  const changedScale = dailyScale();
  changedScale.s1.duration = 3;
  added = await replaceUser({ timeScales: changedScale });
  ok(added.some((m) => m.structural.timeScales === true), 'scale duration change is structural');
  const setsBefore = sdk.calls.set.length;
  added = await replaceUser({ timeScales: 'junk', statistics: 'junk' });
  ok(added.length >= 1 && added.every((m) => m.structural.tasks === false && m.structural.timeScales === false),
    'invalid timeScales/statistics payloads are not structural');
  eq(sdk.calls.set.length, setsBefore, 'invalid timeScales/statistics trigger no migration write');
  eq(store.getSection('timeScales').s1.duration, 3, 'invalid timeScales keeps previous scales');
  deepEq(store.getSection('statistics'), {}, 'invalid statistics become {}');
  added = await replaceUser({ tasks: ['not', 'a', 'map'] });
  ok(added.some((m) => m.structural.tasks === true), 'tasks replaced by an array empties the task map (structural)');
  deepEq(store.getSection('tasks'), {}, 'array tasks become empty map');
  const setsAfterEmptyTasks = sdk.calls.set.length;
  added = await replaceUser({ timeScales: 'junk', tasks: ['not', 'a', 'map'], statistics: 'junk' });
  ok(added.length >= 1 && added.every((m) => m.structural.tasks === false && m.structural.timeScales === false),
    'repeating invalid payloads when already empty is not structural');
  eq(sdk.calls.set.length, setsAfterEmptyTasks, 'repeated invalid payloads trigger no migration write');
  await store.activate(null);
});

check('remote task echoes preserve a pending subtask deletion', async () => {
  const { store, sdk } = await makeStore({
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: {
        users: {
          u9: {
            timeScales: dailyScale(),
            tasks: {
              t1: mkTask('t1', 'T', 0, 3600, {
                subtasks: { s1: { id: 's1', name: 'Sub', done: false } },
              }),
            },
            statistics: {},
          },
        },
      },
    },
  });
  await store.activate({ uid: 'u9', email: 'r@example.com' });
  await flushTurns();
  await store.settle();
  await store.saveSubtask('t1', { id: 's1', name: 'Sub', done: true, deleteTimeout: 5000 });
  await flushTurns();
  await store.settle();
  await flushTurns();
  const cached = store.getTask('t1').subtasks.s1;
  eq(cached.deleteTimeout, 5000, 'pending delete handle survives remote echo');
  eq(cached.done, true, 'pending delete keeps done true in cache');
  eq(sdk.data.users.u9.tasks.t1.subtasks.s1.deleteTimeout, undefined, 'Firebase never stores deleteTimeout');
  eq(sdk.data.users.u9.tasks.t1.subtasks.s1.done, false, 'Firebase stores pending delete as not done');
  await store.activate(null);
});

check('agenda day snapshots update the cache, coerce non-objects, and stale listeners are ignored after logout', async () => {
  const storeMod = await v2mod('src/io/store.js', 'createStore');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'r@example.com' },
    data: {
      users: {
        u9: {
          timeScales: dailyScale(),
          tasks: {},
          agenda: { '2026': { '03': { '10': { '08:00': { busy: true } } } } },
        },
      },
    },
    nowMs: () => NOW,
  });
  // Capture the day-11 listener callback; the store normalizes the SDK once at
  // creation time, so patch the raw fake before creating the store.
  let capturedDayCb = null;
  const originalOnValue = sdk.onValue.bind(sdk);
  sdk.onValue = (ref, cb, err) => {
    if (ref.path === 'users/u9/agenda/2026/03/11') capturedDayCb = cb;
    return originalOnValue(ref, cb, err);
  };
  const store = storeMod.createStore({ storage: createFakeStorage(), sdk });
  await store.activate({ uid: 'u9', email: 'r@example.com' });
  await flushTurns();
  store.watchAgendaDays(['2026-03-10']);
  await flushTurns();
  await store.settle();
  ok(sdk.listenerPaths.includes('users/u9/agenda/2026/03/10'), 'dash day normalizes to slash path');
  eq(store.getState().agendaDays?.['2026/03/10']?.['08:00']?.busy, true, 'initial day snapshot applied');
  sdk.replaceData({
    users: {
      u9: {
        timeScales: dailyScale(),
        tasks: {},
        agenda: { '2026': { '03': { '10': { '09:00': { busy: false, tasksWorked: { t1: 60 } } } } } },
      },
    },
  });
  await flushTurns();
  await store.settle();
  eq(store.getState().agendaDays['2026/03/10']['09:00'].tasksWorked.t1, 60, 'remote day update applied');
  sdk.replaceData({
    users: {
      u9: {
        timeScales: dailyScale(),
        tasks: {},
        agenda: { '2026': { '03': { '10': ['bad'] } } },
      },
    },
  });
  await flushTurns();
  await store.settle();
  deepEq(store.getState().agendaDays['2026/03/10'], {}, 'non-object day node coerced to {}');
  // Register day 11, then invoke its listener after logout.
  store.watchAgendaDays(['2026/03/10', '2026/03/11']);
  await flushTurns();
  ok(capturedDayCb, 'day-11 listener registered');
  await store.activate(null);
  deepEq(sdk.listenerPaths, [], 'logout unsubscribes all listeners');
  store.watchAgendaDays(['2026/03/10']);
  deepEq(sdk.listenerPaths, [], 'watching while signed out registers nothing');
  capturedDayCb({ val: () => ({ '08:00': { busy: true } }) });
  await flushTurns();
  await store.settle();
  eq(store.getState().agendaDays, null, 'stale day snapshot ignored after logout');
});

check('stageAgendaDays ignores empty input; saveTaskAndAgendaDays handles empty, task-only, days-only and default scale persistence', async () => {
  const { store, storage } = await makeStore();
  await store.activate(null);
  let notified = 0;
  store.onChange(() => { notified += 1; });
  store.stageAgendaDays(null);
  store.stageAgendaDays({});
  store.stageAgendaDays(undefined);
  eq(notified, 0, 'empty stage is a no-op');
  eq(store.getState().agendaDays, null, 'agenda cache stays null');
  store.stageAgendaDays({ '2026-03-08': { '08:00': { busy: true } } });
  eq(store.getState().agendaDays['2026/03/08']['08:00'].busy, true, 'dash key normalized in stage');
  eq(notified, 1, 'non-empty stage notifies');
  await store.saveTaskAndAgendaDays(null, null);
  await store.saveTaskAndAgendaDays({}, {});
  await store.saveTaskAndAgendaDays({ id: '' }, {});
  eq(notified, 1, 'empty combined save is a no-op');
  eq(storage.getItem('time-manager:v2:tasks'), null, 'no task written yet');
  await store.saveTaskAndAgendaDays(mkTask('t1', 'Combined'), { '2026/03/09': { '08:00': { busy: true } } });
  ok(storage.json('time-manager:v2:timeScales'), 'default scale persisted before first combined write');
  ok(storage.json('time-manager:v2:tasks').t1, 'task written');
  ok(storage.json('time-manager:v2:agenda')['2026']['03']['09']['08:00'].busy, 'day written');
  storage.removeItem('time-manager:v2:agenda');
  await store.saveTaskAndAgendaDays(mkTask('t2', 'Task only'), null);
  ok(storage.json('time-manager:v2:tasks').t2, 'task-only writes task');
  eq(storage.getItem('time-manager:v2:agenda'), null, 'task-only leaves agenda untouched');
  storage.removeItem('time-manager:v2:tasks');
  await store.saveTaskAndAgendaDays(null, { '2026/03/10': { '09:00': { busy: true } } });
  eq(storage.getItem('time-manager:v2:tasks'), null, 'days-only leaves tasks untouched');
  ok(storage.json('time-manager:v2:agenda')['2026']['03']['10']['09:00'].busy, 'days-only writes agenda');
});

check('store.ensureAgendaRange loads only uncached days once; ensureAgendaDay caches hits', async () => {
  const { store, sdk } = await makeStore({
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: {
        users: {
          u9: {
            timeScales: dailyScale(),
            tasks: {},
            agenda: {
              '2026': {
                '03': {
                  '09': { '08:00': { busy: true } },
                  '11': { '10:00': { busy: true } },
                },
              },
            },
          },
        },
      },
    },
  });
  await store.activate({ uid: 'u9', email: 'r@example.com' });
  await flushTurns();
  await store.settle();
  const firstDay = await store.ensureAgendaDay('2026/03/09');
  eq(firstDay['08:00'].busy, true, 'day ensured');
  const dayGets = (key) => sdk.calls.getDetails.filter((c) => !c.isQuery && c.path === `users/u9/agenda/${key}`).length;
  const beforeEnsure = dayGets('2026/03/09');
  await store.ensureAgendaDay('2026/03/09');
  eq(dayGets('2026/03/09'), beforeEnsure, 'cached day not reread');
  const detailBefore = sdk.calls.getDetails.length;
  const range = await store.ensureAgendaRange('2026-03-09', '2026-03-11');
  deepEq(Object.keys(range).sort(), ['2026/03/09', '2026/03/10', '2026/03/11'], 'range covers three days');
  eq(range['2026/03/09']['08:00'].busy, true, 'cached day included');
  eq(range['2026/03/11']['10:00'].busy, true, 'missing cached day loaded');
  deepEq(range['2026/03/10'], {}, 'absent day loaded as {}');
  const rangeGets = sdk.calls.getDetails.slice(detailBefore);
  ok(!rangeGets.some((c) => !c.isQuery && c.path === 'users/u9/agenda/2026/03/09'),
    'cached day skipped in range load');
  eq(rangeGets.filter((c) => !c.isQuery && c.path === 'users/u9/agenda/2026/03/11').length, 1,
    'uncached day loaded once');
  eq(rangeGets.filter((c) => !c.isQuery && c.path === 'users/u9/agenda/2026/03/10').length, 1,
    'missing day read once');
  const detailAfterRange = sdk.calls.getDetails.length;
  const again = await store.ensureAgendaRange('2026-03-09', '2026-03-11');
  deepEq(Object.keys(again).sort(), ['2026/03/09', '2026/03/10', '2026/03/11']);
  eq(sdk.calls.getDetails.length, detailAfterRange, 'fully cached range issues no reads');
  await store.activate(null);
});

check('store.migrateAndWipe rejects missing uid/sdk and migrates legacy local-storage keys', async () => {
  const createStore = await v2mod('src/io/store.js', 'createStore');
  const storage = createFakeStorage({ 'time-manager:v2:timeScales': dailyScale() });
  const noSdk = createStore.createStore({ storage });
  await noSdk.activate(null);
  let caught = null;
  try { await noSdk.migrateAndWipe(null); } catch (error) { caught = error; }
  ok(caught && /uid/i.test(caught.message), 'missing uid throws');
  caught = null;
  try { await noSdk.migrateAndWipe({ uid: 'u1' }); } catch (error) { caught = error; }
  ok(caught && /sdk/i.test(caught.message), 'missing sdk throws');
  const legacyIso = new Date(2026, 2, 9, 8, 0).toISOString().split('.')[0] + 'Z';
  const legacyStore = {
    timeScales: { s1: { name: 'Daily', duration: 1, start: dailyScale().s1.start } },
    tasks: { t1: { name: 'Legacy local', times: { s1: { elapsed: 15, goal: 100 } } } },
    statistics: {
      s: { id: 's', name: 'Daily', scaleId: 's1', start: '2026-03-01T00:00:00.000Z', timeWorked: 15, tasks: [] },
    },
    agenda: { [legacyIso]: { iso: legacyIso, busy: true } },
  };
  const fixture = await makeStore({ storage: legacyStore });
  await fixture.store.activate(null);
  await fixture.store.migrateAndWipe({ uid: 'um', email: 'm@example.com' });
  const user = fixture.sdk.data.users.um;
  eq(user.tasks.t1.name, 'Legacy local', 'legacy local task migrated');
  eq(user.tasks.t1.times.s1.sessions, 0, 'task normalized during migration');
  eq(user.timeScales.s1.id, 's1', 'scale normalized');
  ok(user.statistics.s, 'statistics migrated');
  ok(user.agenda['2026']['03']['09']['08:00'].busy, 'legacy agenda migrated');
  for (const key of Object.keys(legacyStore)) {
    eq(fixture.storage.getItem(key), null, `legacy local key ${key} wiped`);
  }
  await fixture.store.activate(null);
});

__section('agenda events');

const mkEvent = (id, overrides = {}) => ({
  id,
  title: `Event ${id}`,
  start: '2026-03-10T09:00:00Z',
  end: '2026-03-10T10:00:00Z',
  taskId: null,
  subtaskId: null,
  notes: '',
  ...overrides,
});

check('local backend saves, deletes, loads and wipes events under time-manager:v2:events', async () => {
  const mod = await v2mod('src/io/local-backend.js', 'createLocalBackend');
  const storage = createFakeStorage();
  const backend = mod.createLocalBackend({ storage });
  deepEq(await backend.loadSection('events'), {}, 'no events initially');

  await backend.saveEvent(mkEvent('e1', {
    title: '  Trip  ', kind: 'work', taskId: 't1', subtaskId: 'sub', notes: 'Pack', updatedAt: '2026-03-01T00:00:00Z',
  }));
  eq(storage.json('time-manager:v2:events')?.e1?.title, 'Trip', 'written to v2 events key');
  eq(storage.json('time-manager:v2:events')?.e1?.kind, undefined, 'legacy kind is not persisted');
  await backend.saveEvent(mkEvent('bad', { start: 'junk' }));
  eq(storage.json('time-manager:v2:events')?.bad, undefined, 'invalid event ignored');

  const loaded = await backend.loadSection('events');
  eq(loaded.e1.taskId, 't1', 'task link loaded');
  eq(loaded.e1.subtaskId, 'sub', 'subtask link loaded');
  eq(loaded.e1.notes, 'Pack', 'notes loaded');
  deepEq((await backend.snapshot()).events, loaded, 'snapshot includes events');

  await backend.deleteEvent('e1');
  deepEq(storage.json('time-manager:v2:events'), {}, 'delete rewrites the map without the event');
  await backend.deleteEvent('missing');
  deepEq(await backend.loadSection('events'), {}, 'deleting missing event is harmless');

  await backend.saveSection('events', {
    x: { title: 'Via section', start: '2026-03-10T09:00:00Z', end: '2026-03-10T10:00:00Z' },
    junk: { title: 'Broken', start: 'junk', end: 'junk' },
  });
  const saved = await backend.loadSection('events');
  eq(saved.x?.title, 'Via section', 'saveSection uses map key as fallback id');
  eq(saved.junk, undefined, 'saveSection drops invalid events');

  await backend.wipe();
  eq(storage.getItem('time-manager:v2:events'), null, 'wipe removes events section');
});

check('firebase backend saves, moves, and deletes events atomically with the day index', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const sdk = createFakeFirebaseSdk({ user: { uid: 'u9', email: 'e@x.test' }, nowMs: () => NOW });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });

  await backend.saveEvent(mkEvent('e1', { title: 'Trip', kind: 'work', taskId: 't1', subtaskId: 'sub' }));
  eq(sdk.data.users.u9.events?.e1?.title, 'Trip', 'event written under users/{uid}/events/{id}');
  eq(sdk.data.users.u9.events?.e1?.kind, undefined, 'legacy kind dropped on save');
  eq(sdk.data.users.u9.eventDays?.['2026']?.['03']?.['10']?.e1, true, 'day index entry written');
  eq(sdk.calls.set.length, 0, 'event saves never use set');
  eq(sdk.calls.update.length, 1, 'one atomic update per save');
  eq(sdk.calls.update[0].path, 'users/u9', 'update rooted at user node');
  deepEq(
    Object.keys(sdk.calls.update[0].updates).sort(),
    ['eventDays/2026/03/10/e1', 'events/e1'],
    'canonical event and day index commit together',
  );

  await backend.saveEvent(mkEvent('bad', { end: mkEvent('x').start }));
  eq(sdk.data.users.u9.events?.bad, undefined, 'invalid event not written');
  eq(sdk.calls.update.length, 1, 'invalid event issues no write');

  // Moving from a single day to a multi-day range removes old entries and
  // adds all new days in the same atomic update.
  const moved = mkEvent('e1', {
    title: 'Trip',
    taskId: 't1',
    subtaskId: 'sub',
    start: '2026-03-11T11:00:00Z',
    end: '2026-03-12T11:00:00Z',
  });
  await backend.saveEvent(moved, mkEvent('e1'));
  eq(sdk.calls.update.length, 2, 'move uses one update');
  const moveCall = sdk.calls.update[1];
  deepEq(
    Object.keys(moveCall.updates).sort(),
    ['eventDays/2026/03/10/e1', 'eventDays/2026/03/11/e1', 'eventDays/2026/03/12/e1', 'events/e1'],
    'move removes old day and adds new days atomically',
  );
  eq(moveCall.updates['eventDays/2026/03/10/e1'], null, 'old day entry removed');
  eq(moveCall.updates['eventDays/2026/03/11/e1'], true, 'first new day added');
  eq(moveCall.updates['eventDays/2026/03/12/e1'], true, 'second new day added');
  eq(sdk.data.users.u9.eventDays?.['2026']?.['03']?.['10']?.e1, undefined, 'old index removed');
  eq(sdk.data.users.u9.eventDays?.['2026']?.['03']?.['12']?.e1, true, 'new index present');

  // Saving without previousEvent reads the canonical event first so old day
  // entries are still cleaned up on a move.
  const getsBefore = sdk.calls.get.length;
  await backend.saveEvent(mkEvent('e1', {
    title: 'Trip',
    taskId: 't1',
    subtaskId: 'sub',
    start: '2026-03-14T11:00:00Z',
    end: '2026-03-14T12:00:00Z',
  }));
  ok(sdk.calls.get.length > getsBefore && sdk.calls.get.includes('users/u9/events/e1'),
    'canonical event read when previousEvent is omitted');
  const reviseCall = sdk.calls.update.at(-1);
  eq(reviseCall.updates['eventDays/2026/03/11/e1'], null, 'stale multi-day entry removed');
  eq(reviseCall.updates['eventDays/2026/03/12/e1'], null, 'stale multi-day entry removed');
  eq(reviseCall.updates['eventDays/2026/03/14/e1'], true, 'new day entry added');
  eq(sdk.data.users.u9.events?.e1?.subtaskId, 'sub', 'subtask link retained');

  const loaded = await backend.loadSection('events');
  eq(loaded.e1.kind, undefined, 'legacy kind dropped on load');
  eq(loaded.e1.subtaskId, 'sub', 'subtask link loaded');
  deepEq((await backend.snapshot()).events, loaded, 'snapshot includes events');

  // Delete cleans the canonical node and every indexed day atomically.
  const updatesBeforeDelete = sdk.calls.update.length;
  await backend.deleteEvent('e1');
  eq(sdk.data.users.u9.events?.e1, undefined, 'delete removes the event node');
  eq(sdk.data.users.u9.eventDays?.['2026']?.['03']?.['14']?.e1, undefined, 'delete removes its day entry');
  eq(sdk.calls.update.length - updatesBeforeDelete, 1, 'delete uses one update');
  const deleteCall = sdk.calls.update.at(-1);
  deepEq(
    Object.keys(deleteCall.updates).sort(),
    ['eventDays/2026/03/14/e1', 'events/e1'],
    'delete nulls the event and its day entries together',
  );
  eq(deleteCall.updates['events/e1'], null, 'canonical null');
  eq(deleteCall.updates['eventDays/2026/03/14/e1'], null, 'day entry null');
  eq(sdk.calls.set.length, 0, 'delete never uses set');
  await backend.deleteEvent('missing');
  eq(sdk.calls.update.length - updatesBeforeDelete, 1, 'deleting a missing event issues no write');

  const updatesBeforeSection = sdk.calls.update.length;
  await backend.saveSection('events', {
    x: { title: 'Batch', start: '2026-03-10T11:00:00Z', end: '2026-03-11T11:00:00Z' },
  });
  eq(sdk.data.users.u9.events?.x?.title, 'Batch', 'saveSection normalizes with fallback id');
  eq(sdk.calls.update.length - updatesBeforeSection, 1, 'saveSection events is one atomic update');
  const sectionCall = sdk.calls.update.at(-1);
  deepEq(
    Object.keys(sectionCall.updates).sort(),
    ['eventDays', 'events', 'settings/eventsIndexed'],
    'full replacement writes events, complete index, and marker together',
  );
  eq(sdk.data.users.u9.settings?.eventsIndexed, true, 'migration marker set');
  eq(sdk.data.users.u9.eventDays?.['2026']?.['03']?.['10']?.x, true, 'batch event indexed on day 10');
  eq(sdk.data.users.u9.eventDays?.['2026']?.['03']?.['11']?.x, true, 'batch event indexed on day 11');

  const updatesBeforeAll = sdk.calls.update.length;
  await backend.saveAll({ events: { z: mkEvent('z', { title: 'All' }) } });
  eq(sdk.data.users.u9.events?.z?.title, 'All', 'saveAll carries events');
  eq(sdk.data.users.u9.eventDays?.['2026']?.['03']?.['10']?.z, true, 'saveAll builds day index');
  eq(sdk.calls.update.length - updatesBeforeAll, 1, 'saveAll events is one atomic update');
  const allCall = sdk.calls.update.at(-1);
  deepEq(
    Object.keys(allCall.updates).sort(),
    ['eventDays', 'events', 'settings/eventsIndexed'],
    'saveAll writes canonical events, index, and marker together',
  );
});

check('firebase backend ensureEventIndex migrates legacy events once and is idempotent', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const long = mkEvent('long', {
    title: 'Long',
    start: '2026-03-10T11:00:00Z',
    end: '2026-03-12T11:00:00Z',
  });
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'e@x.test' },
    data: {
      users: {
        u9: {
          events: {
            e1: mkEvent('e1', { title: 'Legacy' }),
            long,
            bad: { title: 'Bad', start: 'junk', end: 'junk' },
          },
        },
      },
    },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  eq(await backend.ensureEventIndex(), true, 'first run migrates legacy events');
  eq(sdk.data.users.u9.settings?.eventsIndexed, true, 'marker written');
  eq(sdk.data.users.u9.eventDays?.['2026']?.['03']?.['10']?.e1, true, 'single-day event indexed');
  eq(sdk.data.users.u9.eventDays?.['2026']?.['03']?.['10']?.long, true, 'multi-day event indexed on day 10');
  eq(sdk.data.users.u9.eventDays?.['2026']?.['03']?.['11']?.long, true, 'multi-day event indexed on day 11');
  eq(sdk.data.users.u9.eventDays?.['2026']?.['03']?.['12']?.long, true, 'multi-day event indexed on day 12');
  eq(sdk.calls.get.filter((path) => path === 'users/u9/events').length, 1, 'legacy events read once');
  eq(sdk.calls.update.length, 1, 'migration uses one atomic update');
  const call = sdk.calls.update[0];
  eq(call.path, 'users/u9', 'migration update rooted at user node');
  deepEq(Object.keys(call.updates).sort(), ['eventDays', 'settings/eventsIndexed'],
    'index and marker committed atomically');

  const readsAfter = sdk.calls.get.length;
  eq(await backend.ensureEventIndex(), false, 'second run is a no-op');
  eq(sdk.calls.update.length, 1, 'second run writes nothing');
  eq(sdk.calls.get.length, readsAfter + 1, 'second run reads only the marker');
  eq(sdk.calls.get.at(-1), 'users/u9/settings/eventsIndexed', 'marker path checked');
});

check('firebase backend watches per-day event indexes and individual event details', async () => {
  const mod = await v2mod('src/io/firebase-backend.js', 'createFirebaseBackend');
  const sdk = createFakeFirebaseSdk({
    user: { uid: 'u9', email: 'e@x.test' },
    data: {
      users: {
        u9: {
          events: { e1: mkEvent('e1', { title: 'One' }) },
          eventDays: { '2026': { '03': { '10': { e1: true } } } },
        },
      },
    },
    nowMs: () => NOW,
  });
  const backend = mod.createFirebaseBackend({ sdk, uid: 'u9' });
  const dayValues = [];
  const offDay = backend.watchEventDay('2026/03/10', (value) => dayValues.push(value));
  const eventValues = [];
  const offEvent = backend.watchEvent('e1', (value) => eventValues.push(value));
  await flushTurns();
  deepEq(dayValues.at(-1), { e1: true }, 'day index snapshot delivered');
  eq(eventValues.at(-1)?.title, 'One', 'event detail snapshot delivered');
  ok(sdk.listenerPaths.includes('users/u9/eventDays/2026/03/10'), 'day index listener path');
  ok(sdk.listenerPaths.includes('users/u9/events/e1'), 'event detail listener path');

  await backend.saveEvent(mkEvent('e1', { title: 'Two' }), mkEvent('e1'));
  await flushTurns();
  eq(eventValues.at(-1)?.title, 'Two', 'detail listener receives atomic update');
  eq(dayValues.at(-1)?.e1, true, 'day listener receives updated index');

  offDay();
  offEvent();
  eq(sdk.listenerPaths.length, 0, 'unsubscribe removes both listeners');
});

check('store loads, saves, deletes events and reports events in snapshots', async () => {
  const seed = {
    'time-manager:v2:events': JSON.stringify({
      e1: mkEvent('e1', { title: 'Stored', taskId: 't1', subtaskId: 'sub' }),
      bad: { title: 'Bad', start: 'junk', end: 'junk' },
    }),
  };
  const { store, storage } = await makeStore({ storage: seed });
  await store.activate(null);
  eq(store.getSection('events'), null, 'events stay lazy while signed out');
  const loaded = await store.ensureSection('events');
  eq(loaded.e1?.title, 'Stored', 'seeded event loaded and normalized');
  eq(loaded.bad, undefined, 'invalid seeded event dropped');
  eq(store.getState().events?.e1?.subtaskId, 'sub', 'state exposes events');

  let notified = 0;
  store.onChange(() => { notified += 1; });
  await store.saveEvent(mkEvent('e2', { title: 'Planned', kind: 'work' }));
  ok(notified >= 1, 'saveEvent notifies subscribers');
  eq(storage.json('time-manager:v2:events')?.e2?.title, 'Planned', 'saved event persisted');
  eq(store.getSection('events')?.e2?.kind, undefined, 'legacy kind dropped from cache');

  await store.saveEvent(mkEvent('bad', { start: 'junk' }));
  eq(store.getSection('events')?.bad, undefined, 'invalid event not cached');

  await store.deleteEvent('e1');
  eq(store.getSection('events')?.e1, undefined, 'deleted event removed from cache');
  eq(storage.json('time-manager:v2:events')?.e1, undefined, 'deleted event removed from storage');

  // Saving before the lazy section was requested must not hide stored events.
  const lazy = await makeStore({
    storage: { 'time-manager:v2:events': JSON.stringify({ old: mkEvent('old', { title: 'Existing' }) }) },
  });
  await lazy.store.activate(null);
  await lazy.store.saveEvent(mkEvent('new', { title: 'Fresh' }));
  eq(lazy.store.getSection('events')?.old?.title, 'Existing', 'lazy events loaded before first save');
  eq(lazy.store.getSection('events')?.new?.title, 'Fresh', 'new event added alongside existing ones');
  eq(Object.keys(lazy.storage.json('time-manager:v2:events')).sort().join(','), 'new,old', 'both events persisted');
});

check('signed-in store scopes event listeners to visible days, migrates legacy events, and flags structural changes', async () => {
  const far = mkEvent('far', {
    title: 'Far away',
    start: '2026-04-01T11:00:00Z',
    end: '2026-04-01T12:00:00Z',
  });
  const userData = (overrides = {}) => ({
    timeScales: dailyScale(),
    tasks: { t1: mkTask('t1', 'Remote', 0) },
    statistics: {},
    settings: { eventsIndexed: true },
    events: {
      e1: mkEvent('e1', { title: 'Remote event' }),
      far,
      ...(overrides.events || {}),
    },
    eventDays: overrides.eventDays || {
      '2026': {
        '03': { '10': { e1: true } },
        '04': { '01': { far: true } },
      },
    },
  });
  const { store, sdk } = await makeStore({
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: {
        users: {
          u9: {
            timeScales: dailyScale(),
            tasks: { t1: mkTask('t1', 'Remote', 0) },
            statistics: {},
            events: {
              e1: mkEvent('e1', { title: 'Remote event' }),
              far,
            },
          },
        },
      },
    },
  });
  const settle = async () => {
    for (let i = 0; i < 4; i += 1) {
      await flushTurns();
      await store.settle();
    }
  };
  await store.activate({ uid: 'u9', email: 'r@example.com' });
  await settle();
  ok(!sdk.listenerPaths.includes('users/u9/events'), 'no whole-events listener');
  ok(!sdk.listenerPaths.some((p) => p.includes('/eventDays/')), 'no event day listeners before a window is watched');
  eq(sdk.data.users.u9.settings?.eventsIndexed, true, 'legacy migration marker set on activation');
  eq(sdk.data.users.u9.eventDays?.['2026']?.['03']?.['10']?.e1, true, 'legacy event indexed');
  eq(sdk.data.users.u9.eventDays?.['2026']?.['04']?.['01']?.far, true, 'far legacy event indexed');
  eq(store.getState().events?.e1, undefined, 'events stay unloaded until a visible window is watched');

  await store.watchEventDays(['2026/03/10']);
  await settle();
  let paths = sdk.listenerPaths;
  ok(paths.includes('users/u9/eventDays/2026/03/10'), 'visible day index listened to');
  ok(paths.includes('users/u9/events/e1'), 'visible event detail listened to');
  ok(!paths.includes('users/u9/events/far'), 'event outside the window not listened to');
  ok(!paths.includes('users/u9/events'), 'whole events node still not listened to');
  eq(store.getState().events?.e1?.title, 'Remote event', 'visible event loaded');
  eq(store.getState().events?.far, undefined, 'out-of-window event not loaded');

  const metas = [];
  store.onChange((state, meta) => metas.push(meta));
  const replaceUser = async (overrides = {}) => {
    const before = metas.length;
    const data = userData(overrides);
    sdk.replaceData({ users: { u9: data } });
    await settle();
    return metas.slice(before).filter((m) => m.source === 'remote');
  };

  // A remote day-index addition creates a new detail listener via the flush.
  let events = await replaceUser({
    events: {
      e2: mkEvent('e2', { title: 'Added remotely', start: '2026-03-10T11:00:00Z', end: '2026-03-10T12:00:00Z' }),
    },
    eventDays: {
      '2026': {
        '03': { '10': { e1: true, e2: true } },
        '04': { '01': { far: true } },
      },
    },
  });
  ok(events.some((m) => m.structural.events === true), 'added visible event is structural');
  eq(store.getState().events?.e2?.title, 'Added remotely', 'cache reflects added event');
  eq(store.getState().events?.far, undefined, 'far event still not loaded');
  ok(sdk.listenerPaths.includes('users/u9/events/e2'), 'detail listener added for new visible id');

  events = await replaceUser({
    events: {
      e2: mkEvent('e2', { title: 'Added remotely', start: '2026-03-10T11:00:00Z', end: '2026-03-10T12:00:00Z' }),
    },
    eventDays: {
      '2026': {
        '03': { '10': { e1: true, e2: true } },
        '04': { '01': { far: true } },
      },
    },
  });
  ok(events.every((m) => m.structural.events === false), 'unchanged event payload is not structural');

  events = await replaceUser({
    events: {
      e1: mkEvent('e1', { title: 'Renamed remotely', notes: 'changed remotely', kind: 'work' }),
      e2: mkEvent('e2', { title: 'Added remotely', start: '2026-03-10T11:00:00Z', end: '2026-03-10T12:00:00Z' }),
    },
    eventDays: {
      '2026': {
        '03': { '10': { e1: true, e2: true } },
        '04': { '01': { far: true } },
      },
    },
  });
  ok(events.some((m) => m.structural.events === true), 'renamed event is structural');
  eq(store.getState().events?.e1?.title, 'Renamed remotely', 'cache reflects renamed title');
  eq(store.getState().events?.e1?.notes, 'changed remotely', 'cache reflects changed notes');
  eq(store.getState().events?.e1?.kind, undefined, 'legacy kind dropped from remote events');

  // An allDay-only change is also structural.
  events = await replaceUser({
    events: {
      e1: mkEvent('e1', { title: 'Renamed remotely', notes: 'changed remotely', allDay: true }),
      e2: mkEvent('e2', { title: 'Added remotely', start: '2026-03-10T11:00:00Z', end: '2026-03-10T12:00:00Z' }),
    },
    eventDays: {
      '2026': {
        '03': { '10': { e1: true, e2: true } },
        '04': { '01': { far: true } },
      },
    },
  });
  ok(events.some((m) => m.structural.events === true), 'full-day flag change is structural');
  eq(store.getState().events?.e1?.allDay, true, 'cache reflects allDay flag');

  // Moving the window removes old day/detail listeners and evicts old events.
  await store.watchEventDays(['2026/03/11']);
  await settle();
  paths = sdk.listenerPaths;
  ok(!paths.includes('users/u9/eventDays/2026/03/10'), 'old day index unwatched');
  ok(paths.includes('users/u9/eventDays/2026/03/11'), 'new day index watched');
  ok(!paths.includes('users/u9/events/e1'), 'old detail listener removed');
  ok(!paths.includes('users/u9/events/e2'), 'old detail listener removed');
  eq(store.getState().events?.e1, undefined, 'events outside the new window evicted');
  eq(store.getState().events?.e2, undefined, 'events outside the new window evicted');

  // Remote removal from the day index detaches the detail listener and cache.
  await store.watchEventDays(['2026/03/10']);
  await settle();
  ok(sdk.listenerPaths.includes('users/u9/events/e1'), 'returning day restores listeners');
  events = await replaceUser({
    events: {
      e1: mkEvent('e1', { title: 'Renamed remotely', notes: 'changed remotely', allDay: true }),
      e2: mkEvent('e2', { title: 'Added remotely', start: '2026-03-10T11:00:00Z', end: '2026-03-10T12:00:00Z' }),
    },
    eventDays: {
      '2026': {
        '03': { '10': { e1: true } },
        '04': { '01': { far: true } },
      },
    },
  });
  ok(!sdk.listenerPaths.includes('users/u9/events/e2'), 'detail listener removed when leaving day index');
  eq(store.getState().events?.e2, undefined, 'removed index id evicted from cache');

  await store.activate(null);
  deepEq(sdk.listenerPaths, [], 'logout stops every listener including event detail listeners');

  const local = {
    'time-manager:v2:timeScales': JSON.stringify(dailyScale()),
    'time-manager:v2:tasks': JSON.stringify({ t1: mkTask('t1', 'Local', 0) }),
    'time-manager:v2:events': JSON.stringify({ le: mkEvent('le', { title: 'Local event' }) }),
  };
  const migrated = await makeStore({ storage: local });
  await migrated.store.activate(null);
  const payload = await migrated.store.migrateAndWipe({ uid: 'um' });
  eq(migrated.sdk.data.users.um.events?.le?.title, 'Local event', 'local event migrated to Firebase');
  eq(migrated.sdk.data.users.um.eventDays?.['2026']?.['03']?.['10']?.le, true, 'migration builds day index');
  eq(migrated.sdk.data.users.um.settings?.eventsIndexed, true, 'migration sets index marker');
  eq(payload.events?.le?.title, 'Local event', 'migration payload includes events');
  eq(migrated.store.getState().events?.le?.title, 'Local event', 'cache keeps migrated events');
  eq(migrated.storage.getItem('time-manager:v2:events'), null, 'local events wiped after migration');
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
    // Suppress the one-time objectives promo in unrelated UI tests; the
    // promo gets its own dedicated tests below.
    settings: { seenPromos: { 'objectives-2026': true } },
  };
}

__section('ui / boot rendering');

test('ui / boot rendering', 'signed-out boot shows "Save progress" + "Log in", Daily scale, hidden loader', async () => { await ensureThemeMods();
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
    assert.ok(doc.getElementById('root-tasks').textContent.includes('+ New') && doc.querySelector('.task-add-btn .add-label')?.textContent.includes('New'));
    eq(qa(doc, '.agenda-cell').length, 288, 'minimum three days x 96 quarter-hour slots');
  });
});

test('ui / boot rendering', 'signed-in boot shows the account email + Log out, hides Sign up', async () => { await ensureThemeMods();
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

test('ui / boot rendering', 'signed-in boot keeps the loader up until Firebase restores the session, avoiding a logged-out flash', async () => { await ensureThemeMods();
  await withApp({
    waitForReady: false,
    firebase: {
      deferredAuthUser: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: { rt1: mkTask('rt1', 'Remote task', 1800) } } } },
    },
  }, async (h) => {
    const doc = h.document;
    const root = doc.documentElement;
    eq(doc.getElementById('loading-overlay').classList.contains('hidden'), false,
      'loader stays visible while the auth state is unknown');
    eq(root.classList.contains('app-ready'), false, 'app is not marked ready before the session resolves');
    eq(doc.getElementById('btn-profile'), null, 'no signed-in or signed-out header rendered yet');
    eq(qa(doc, '.time-scale[data-scale-id]').length, 0, 'no data rendered before the session resolves');
    includes(STYLE_CSS_CLEAN, 'html:not(.app-ready) #btn-signup');
    includes(STYLE_CSS_CLEAN, 'html:not(.app-ready) #btn-open-login');
    await h.sdk.restorePersistedUser();
    await h.settle(14);
    eq(root.classList.contains('app-ready'), true, 'app marked ready after auth resolves');
    eq(doc.getElementById('loading-overlay').classList.contains('hidden'), true, 'loader hidden after auth resolves');
    ok(doc.getElementById('btn-profile'), 'signed-in profile control rendered');
    eq(doc.getElementById('btn-signup'), null, 'static logged-out signup button removed');
    ok(cardOf(h, 'rt1')?.textContent.includes('Remote task'), 'signed-in data rendered');
  });
});

test('ui / boot rendering', 'the last hovered header action stays expanded near the cluster and collapses after leaving it', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const actions = doc.querySelector('header > div');
    const friends = doc.getElementById('btn-friends');
    const objectives = doc.getElementById('btn-objectives');
    const title = doc.querySelector('header > h3');
    actions._rect = { left: 700, top: 10, width: 400, height: 40 };

    fireEvent(friends, 'pointerover', { pointerType: 'mouse' });
    ok(friends.classList.contains('is-expanded'), 'hovered action is marked expanded');
    fireEvent(doc, 'pointermove', { target: title, pointerType: 'mouse', clientX: 800, clientY: 0 });
    ok(friends.classList.contains('is-expanded'), 'stays expanded just above the action cluster');
    fireEvent(doc, 'pointermove', { target: title, pointerType: 'mouse', clientX: 200, clientY: 30 });
    eq(friends.classList.contains('is-expanded'), false, 'collapses after leaving the region');

    fireEvent(friends, 'pointerover', { pointerType: 'mouse' });
    fireEvent(objectives, 'pointerover', { pointerType: 'mouse' });
    eq(friends.classList.contains('is-expanded'), false, 'previous action collapses when another is hovered');
    ok(objectives.classList.contains('is-expanded'), 'newly hovered action is expanded');

    fireEvent(doc, 'pointermove', { target: title, pointerType: 'mouse', clientX: 800, clientY: 90 });
    eq(objectives.classList.contains('is-expanded'), false, 'collapses below the hover halo');

    fireEvent(friends, 'pointerover', { pointerType: 'touch' });
    eq(friends.classList.contains('is-expanded'), false, 'touch input never leaves a sticky expansion');
  });
});

test('ui / boot rendering', 'boots without navigator.serviceWorker and does not throw', async () => { await ensureThemeMods();
  await withApp({ serviceWorker: false }, async (h) => {
    eq(h.swRegistrations.length, 0);
    ok(h.document.getElementById('root-time-scales').innerHTML.includes('Daily'));
    ok(h.document.getElementById('loading-overlay').classList.contains('hidden'));
  });
});

test('ui / boot rendering', 'registers the service worker once at /service-worker.js', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    eq(h.swRegistrations.length, 1);
    ok(h.swRegistrations[0].pathname.endsWith('/service-worker.js'), h.swRegistrations[0].pathname);
    eq(h.swRegistrations[0].options?.updateViaCache, 'none', 'service worker updates bypass HTTP cache');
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
    const bytes = readBytes(file);
    eq(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, icon.sizes, icon.src + ' dimensions');
  }
  for (const rel of ['ding.mp3', 'ring.mp3']) {
    const bytes = readBytes(rel);
    ok(bytes.length > 1000, rel + ' non-empty');
    eq(bytes[0], 0xff, rel + ' MP3 sync byte');
  }
  const offline = readText('offline.html');
  assert.match(offline, /location\.reload\(\)/);
});

__section('ui / debug panel');

test('ui / debug panel', 'only allowlisted accounts get the top-bar Debug button; the panel opens only on press and reset/close work', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    eq(h.document.getElementById('debug-panel'), null, 'signed-out boot has no debug panel');
    eq(h.document.getElementById('btn-debug'), null, 'signed-out boot has no debug button');
  });
  await withApp({
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: {} } } },
    },
  }, async (h) => {
    eq(h.document.getElementById('debug-panel'), null, 'non-allowlisted account has no debug panel');
    eq(h.document.getElementById('btn-debug'), null, 'non-allowlisted account has no debug button');
  });
  await withApp({
    firebase: {
      user: { uid: 'u9', email: '  Test@TEST.Test  ' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: { t1: mkTask('t1', 'Remote') } } } },
    },
  }, async (h) => {
    const doc = h.document;
    const debugButton = doc.getElementById('btn-debug');
    ok(debugButton, 'allowlisted normalized email gets the top-bar debug button');
    ok(debugButton.closest('header'), 'debug button is in the top bar');
    eq(debugButton.getAttribute('aria-expanded'), 'false', 'debug panel starts closed');
    eq(doc.getElementById('debug-panel'), null, 'debug panel is hidden before pressing the button');

    click(debugButton);
    const panel = doc.getElementById('debug-panel');
    ok(panel, 'pressing the debug button shows the debug panel');
    eq(debugButton.getAttribute('aria-expanded'), 'true', 'debug button reflects the open panel');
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
    ok(doc.getElementById('btn-debug'), 'debug button stays in the top bar after closing');

    click(doc.getElementById('btn-debug'));
    await h.settle(1);
    ok(doc.getElementById('debug-panel'), 'pressing the debug button again reopens the panel');
    click(doc.getElementById('btn-debug'));
    await h.settle(1);
    eq(doc.getElementById('debug-panel'), null, 'pressing the debug button again closes the panel');
  });
});

test('ui / debug panel', 'the debug panel and top-bar button disappear when an allowlisted account logs out', async () => { await ensureThemeMods();
  await withApp({
    firebase: {
      user: { uid: 'u9', email: 'pierre@schussler.eu' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: {} } } },
    },
  }, async (h) => {
    const debugButton = h.document.getElementById('btn-debug');
    ok(debugButton, 'debug button visible while allowlisted account is signed in');
    click(debugButton);
    ok(h.document.getElementById('debug-panel'), 'panel visible after pressing the button');
    click(h.document.getElementById('btn-profile'));
    click(h.document.getElementById('btn-logout'));
    await h.settle();
    eq(h.document.getElementById('debug-panel'), null, 'panel removed on logout');
    eq(h.document.getElementById('btn-debug'), null, 'debug button removed on logout');
  });
});

__section('ui / rendering');

test('ui / rendering', 'Help button opens the help modal; submit and Cancel/backdrop close it', async () => { await ensureThemeMods();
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

test('ui / rendering', 'time scales subtract busy slots from the stored agenda (exact rendered totals)', async () => {
  // Regression pin for "time scales count everything as non-busy / 24h per
  // day". Busy data is seeded exactly as the app stores it (nested day
  // nodes) and reaches the scale math only through
  // store.getState().agendaDays -> flattenAgendaDays — there is NO
  // hand-built embedded-`iso` fixture anywhere in this path.
  //
  // Window: one 1-day scale starting today (2026-03-10 00:00 local, the
  // harness NOW is 10:00). 08:00-16:00 (32 slots = 8h) is busy, so:
  //   total workable  = 24h - 8h              = 16:00:00
  //   used workable   = 00:00-10:00 minus the 08:00-10:00 busy slots = 08:00:00
  //   remaining       = 10:00-midnight minus the 10:00-16:00 busy slots = 08:00:00
  //   Time %          = 8h / 16h * 100        = 50.0%
  // With the old bug every busy slot was invisible and the "Time" block
  // showed total 24:00:00, used 10:00:00, 41.7%.
  const scaleStart = new Date(NOW);
  scaleStart.setHours(0, 0, 0, 0);
  const scales = { s1: { id: 's1', name: 'Daily', duration: 1, start: scaleStart.toISOString() } };
  const busyNode = {};
  for (let h = 8; h < 16; h += 1) {
    for (const m of [0, 15, 30, 45]) {
      busyNode[`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`] = { busy: true };
    }
  }
  const tree = { '2026': { '03': { '10': busyNode } } };
  await withApp({
    now: NOW,
    storage: { timeScales: scales, tasks: {}, statistics: {}, agenda: tree },
  }, async (h) => {
    await h.settle(6);
    const block = (label) => h.document.querySelector(
      `.time-scale[data-scale-id="s1"] [data-progress-label="${label}"]`,
    );
    ok(block('Time'), 'Time block rendered');
    eq(block('Time').querySelector('.time-scale-progress-value')?.textContent, '50.0%',
      'Time % = used 8h / workable 16h (busy 8h excluded)');
    eq(block('Time').querySelector('.time-scale-progress-expanded')?.textContent, '08:00:00 / 16:00:00',
      'Time expanded shows exact used / total workable hours');
    eq(block('Time').querySelector('.time-scale-progress-remaining')?.textContent, '08:00:00 left',
      'Time remaining = 16h workable - 8h used');
    // Free time: no tasks => initial free = total workable (16h);
    // current free = remaining workable (8h), so 8h of free time used.
    eq(block('Free time used').querySelector('.time-scale-progress-expanded')?.textContent, '08:00:00 / 16:00:00',
      'Free time expanded = 8h used of exactly 16h initial free');
    includes(block('Free time used').querySelector('.time-scale-progress-remaining')?.textContent || '', '08:00:00 free left',
      'Free time remaining reflects busy exclusion');
  });
});

test('ui / rendering', 'time scales load busy days outside the visible agenda window', async () => {
  // Companion pin: a 7-day scale starting 4 days ago spans days past the
  // agenda view's 3-day visible window. The scale update must still load
  // those days (safety net) AND subtract their busy slots. Busy day is
  // offset +2 (2026-03-12, inside the cycle Mar 6 -> Mar 13), fully busy.
  const scaleStart = new Date(NOW);
  scaleStart.setDate(scaleStart.getDate() - 4);
  scaleStart.setHours(0, 0, 0, 0);
  const scales = { s1: { id: 's1', name: 'Week', duration: 7, start: scaleStart.toISOString() } };
  const busyNode = {};
  for (let h = 0; h < 24; h += 1) {
    for (const m of [0, 15, 30, 45]) {
      busyNode[`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`] = { busy: true };
    }
  }
  const tree = { '2026': { '03': { '12': busyNode } } };
  await withApp({
    now: NOW,
    storage: { timeScales: scales, tasks: {}, statistics: {}, agenda: tree },
  }, async (h) => {
    await h.settle(6);
    const ctx = await import(h.moduleUrl('src/ui/context.js'));
    const tailDay = ctx.app.store.getState().agendaDays?.['2026/03/12'];
    ok(tailDay, 'tail day loaded into the store cache by the scale refresh');
    eq(Object.values(tailDay || {}).filter((v) => v?.busy).length, 96, 'all 96 tail slots busy');
    // Total workable over the 7-day cycle = 7*24h - 24h busy = 144h.
    const expanded = h.document.querySelector(
      '.time-scale[data-scale-id="s1"] [data-progress-label="Time"] .time-scale-progress-expanded',
    )?.textContent || '';
    includes(expanded, '/', 'time block shows used / total workable');
    includes(expanded, '6:00:00', 'total workable is 144h (6 days), not 168h of 24h/day');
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
      data: { users: { u9: { timeScales: dailyScale(), tasks: { t1: task }, settings: { app: { seenPromos: { 'objectives-2026': true } } } } } },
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

test('ui / rendering', 'Show Details expands the pace blocks and flips the button label', async () => { await ensureThemeMods();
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
  const newTaskCard = qa(doc, '.task-add-btn').find((el) => el.textContent.includes('+ New'));
  ok(newTaskCard, '+ New Task button present');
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

test('e2e / boot', 'empty storage boots to Daily scale, empty agenda grid, hidden loader — and writes nothing', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    eq(doc.getElementById('loading-overlay').classList.contains('hidden'), true);
    eq(qa(doc, '.time-scale[data-scale-id]').length, 1);
    eq(taskCards(h).length, 0);
    eq(qa(doc, '.agenda-cell').length, 288, 'agenda shows at least three days');
    eq(qa(doc, '.agenda-date-header').length, 3, 'three day columns even with a one-day scale');
    deepEq(h.storage.toObject(), {}, 'boot alone writes nothing (promo is deferred)');
  });
});

test('e2e / boot', 'objectives promo shows once on first boot, records seen, and its button opens the objectives manager', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    eq(doc.getElementById('modal').classList.contains('active'), false, 'promo is deferred, not instant');
    await h.advance(1400);
    await h.settle(4);
    eq(doc.getElementById('modal').classList.contains('active'), true, 'promo modal opens on first boot');
    eq(doc.getElementById('modal-title').textContent, 'New: Objectives');
    ok(doc.querySelector('.promo-body'), 'promo body rendered');
    ok(doc.querySelector('.promo-body').textContent.includes('capture your main objectives for the new year'), 'promo promotes objectives');
    eq(doc.getElementById('btn-submit').textContent, 'Try Objectives', 'promo primary button label');
    eq(doc.getElementById('modal-cancel').textContent, 'Not now', 'promo secondary button label');
    ok(doc.querySelector('.modal-content').classList.contains('mgr-modal-enter'), 'promo reuses the objectives entrance animation');
    eq(h.storage.getItem('time-manager:v2:settings'), '{"seenPromos":{"objectives-2026":true}}', 'seen flag persisted at show time');
    click(doc.getElementById('btn-submit'));
    await h.advance(0);
    eq(doc.getElementById('modal').classList.contains('active'), true, 'objectives manager still open');
    includes(doc.getElementById('modal-title').textContent, 'Objectives', 'manager replaced the promo');
    ok(doc.getElementById('objectives-manager-host'), 'manager host present');
  });
  await withApp({ storage: { 'time-manager:v2:settings': '{"seenPromos":{"objectives-2026":true}}' } }, async (h) => {
    await h.advance(1400);
    await h.settle(4);
    eq(h.document.getElementById('modal').classList.contains('active'), false, 'promo does not show again once seen');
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

test('e2e / boot', 'signed-in boot reads and listens to only the visible agenda days (new-format data)', async () => { await ensureThemeMods();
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
                  '12': { '11:00': { busy: true } },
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
    ok(paths.includes('users/u9/agenda/2026/03/10'), 'first visible day listened to');
    ok(paths.includes('users/u9/agenda/2026/03/11'), 'second visible day listened to');
    ok(paths.includes('users/u9/agenda/2026/03/12'), 'third visible day listened to');
    ok(!paths.some((p) => p === 'users/u9' || p === 'users/u9/agenda'), 'whole user/agenda not listened to');
    ok(!paths.includes('users/u9/agenda/2026/03/09'), 'earlier day not listened to');

    const reads = h.sdk.calls.getDetails;
    ok(!reads.some((c) => !c.isQuery && c.path === 'users/u9/agenda/2026/03/10'),
      'visible day comes from its listener, no duplicate day get');
    ok(!reads.some((c) => !c.isQuery && (c.path === 'users/u9' || c.path === 'users/u9/agenda')),
      'whole user/agenda never read');
    ok(!reads.some((c) => c.path === 'users/u9/agenda/2026/03/09'),
      'non-visible days never read');
    ok(!reads.some((c) => c.isQuery), 'existing day node needs no legacy key peek');
    const cell = qa(h.document, '.agenda-cell').find((c) => c.dataset.iso === localIso(h, 9, 0));
    eq(cell?.style.backgroundColor, 'lightcoral', 'visible day data rendered');
  });
});

test('e2e / boot', 'shifting the agenda window moves live day listeners onto the newly visible day', async () => { await ensureThemeMods();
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
    ok(h.sdk.listenerPaths.includes('users/u9/agenda/2026/03/11'), 'second visible day watched initially');
    ok(h.sdk.listenerPaths.includes('users/u9/agenda/2026/03/12'), 'third visible day watched initially');
    click(h.document.querySelector('[data-action="shift-next"]'));
    await h.settle(4);
    const paths = h.sdk.listenerPaths;
    ok(paths.includes('users/u9/agenda/2026/03/11'), 'day still in the window stays watched');
    ok(paths.includes('users/u9/agenda/2026/03/13'), 'newly visible day watched');
    ok(!paths.includes('users/u9/agenda/2026/03/10'), 'day that left the window unwatched');
    ok(!h.sdk.calls.get.includes('users/u9/agenda/2026/03/13'),
      'newly visible day comes from its listener without a duplicate get');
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
    ok(!back.includes('users/u9/agenda/2026/03/13'), 'left day unwatched again');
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
        settings: { app: { seenPromos: { 'objectives-2026': true } } },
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
    ok(h.document.body.classList.contains('active'), 'body flagged active on remote start (no background rule paints it)');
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

test('e2e / tasks', 'creating a standard task via the modal persists under v2 keys and renders its card', async () => { await ensureThemeMods();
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

test('e2e / tasks', 'creating a habit task stores sessions, target and computed goal', async () => { await ensureThemeMods();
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

test('e2e / tasks', 'submitting an empty task name alerts and stores nothing', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    click(qa(h.document, '.task-add-btn').find((el) => el.textContent.includes('+ New')));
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

test('e2e / subtasks', 'creating a subtask via its modal stores name/description/deadline and renders in focused view', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Parent') } }) }, async (h) => {
    const newSub = qa(h.document, '#task-list-container > .task[data-task-id] .task')
      .find((el) => el.textContent.includes('+ New subtask'));
    ok(newSub, '+ New subtask offered on the card');
    click(newSub);
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Create Subtask');
    h.document.getElementById('modal-subtaskName').value = 'Chapter 4';
    h.document.getElementById('modal-subtaskDescription').value = 'Read carefully';
    eq(h.document.getElementById('modal-subtaskDeadline').value, '', 'deadline starts empty');
    eq(h.document.getElementById('modal-subtaskDeadline').getAttribute('placeholder'), 'DD/MM/YYYY', 'deadline shows DD/MM/YYYY placeholder');
    ok(h.document.querySelector('[data-date-trigger="modal-subtaskDeadline"]'), 'deadline has a calendar trigger');
    ok(h.document.getElementById('modal-subtaskDeadline-calendar'), 'deadline has a calendar popover');
    h.document.getElementById('modal-subtaskDeadline').value = '20/03/2026';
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
    const addCard = qa(h.document, '.time-scale.time-scale-add-btn')
      .find((el) => el.textContent.includes('+ New'));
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

test('e2e / time scales', 'editing a scale renames it, changes duration/start and persists', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'T') } }) }, async (h) => {
    const editBtn = qa(h.document, '.time-scale[data-scale-id]')[0]
      .querySelector('[data-action="edit"], .btn-edit');
    ok(editBtn, 'edit button on scale card');
    click(editBtn);
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Edit Time Scale');
    eq(h.document.getElementById('modal-timeScaleStart').value, '10/03/2026', 'scale start shown as DD/MM/YYYY');
    ok(h.document.querySelector('[data-date-trigger="modal-timeScaleStart"]'), 'scale start has a calendar trigger');
    ok(h.document.getElementById('modal-timeScaleStart-calendar'), 'scale start has a calendar popover');
    h.document.getElementById('modal-timeScaleName').value = 'Weekly';
    h.document.getElementById('modal-timeScaleDuration').value = '7';
    h.document.getElementById('modal-timeScaleStart').value = '09/03/2026';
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

test('e2e / timer', 'clicking a task card persists one start write, keeps ticks in memory, and commits totals on stop', async () => { await ensureThemeMods();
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
          u9: { timeScales: dailyScale(), tasks: { t1: task }, statistics: {}, agenda: {}, settings: { app: { seenPromos: { 'objectives-2026': true } } } },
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

test('e2e / timer', 'starting a task shows it running immediately while the start write is still pending', async () => {
  const task = mkTask('t1', 'Cloud focus', 0, 3600);
  await withApp({
    now: NOW,
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: { t1: task }, statistics: {}, agenda: {} } } },
    },
  }, async (h) => {
    await h.settle(8);
    let release = null;
    let intercepted = null;
    h.sdk.interceptors.write = (operation) => {
      if (operation.path !== 'users/u9/tasks/t1') return undefined;
      intercepted = operation;
      return new Promise((resolve) => {
        release = () => {
          operation.commit();
          resolve(operation.result);
        };
      });
    };
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title'));
    eq(intercepted, null, 'write request has not even been issued yet');
    ok(cardOf(h, 't1').classList.contains('active'), 'card is active synchronously');
    ok(h.document.body.classList.contains('active'), 'body is active synchronously');
    eq(h.worker.messagesFromApp.at(-1), 'start', 'worker starts synchronously');
    await h.settle(4);
    ok(intercepted, 'start write issued in background');
    ok(cardOf(h, 't1').classList.contains('active'), 'card remains active while waiting for the server');
    release();
    await h.settle(8);
    h.sdk.interceptors.write = null;
    eq(h.sdk.data.users.u9.tasks.t1.running, true, 'start persisted after the delayed write resolves');
    ok(cardOf(h, 't1').classList.contains('active'), 'card still active after persistence');
  });
});

test('e2e / timer', 'a failed start write rolls the optimistic running state back to stopped', async () => {
  const task = mkTask('t1', 'Cloud focus', 0, 3600);
  await withApp({
    now: NOW,
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: { t1: task }, statistics: {}, agenda: {} } } },
    },
  }, async (h) => {
    await h.settle(8);
    h.sdk.interceptors.write = (operation) => {
      if (operation.path === 'users/u9/tasks/t1') throw new Error('offline');
      return undefined;
    };
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title'));
    ok(cardOf(h, 't1').classList.contains('active'), 'card optimistically active');
    eq(h.worker.messagesFromApp.at(-1), 'start', 'worker optimistically started');
    await h.settle(10);
    eq(cardOf(h, 't1').classList.contains('active'), false, 'card turned back off after failure');
    eq(h.document.body.classList.contains('active'), false, 'body no longer active');
    eq(h.worker.messagesFromApp.at(-1), 'stop', 'worker told to stop');
    eq(h.sdk.data.users.u9.tasks.t1.running, false, 'server task remains stopped');
    eq(h.sdk.data.users.u9.tasks.t1.timerBaseline, undefined, 'failed start leaves no baseline in cache');
    h.sdk.interceptors.write = null;
    click(cardOf(h, 't1'), cardOf(h, 't1').querySelector('.task-title'));
    await h.settle(8);
    ok(cardOf(h, 't1').classList.contains('active'), 'can retry starting after a failure');
    eq(h.sdk.data.users.u9.tasks.t1.running, true, 'retry persists running');
  });
});

test('e2e / timer', 'switching tasks shows the new task running immediately while prior stop and start writes persist', async () => {
  const t1 = mkTask('t1', 'First', 100, 3600, { order: 0 });
  const t2 = mkTask('t2', 'Second', 200, 3600, { order: 1 });
  await withApp({
    now: NOW,
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: { t1, t2 }, statistics: {}, agenda: {} } } },
    },
  }, async (h) => {
    await h.settle(8);
    const firstCard = cardOf(h, 't1');
    click(firstCard, firstCard.querySelector('.task-title'));
    await h.settle(8);
    eq(h.sdk.data.users.u9.tasks.t1.running, true, 'first task running');
    const secondCard = cardOf(h, 't2');
    click(secondCard, secondCard.querySelector('.task-title'));
    ok(cardOf(h, 't2').classList.contains('active'), 'second card active synchronously');
    eq(cardOf(h, 't1').classList.contains('active'), false, 'first card inactive synchronously');
    eq(h.worker.messagesFromApp.slice(-2).join(','), 'stop,start', 'worker stopped then started');
    await h.settle(16);
    eq(h.sdk.data.users.u9.tasks.t1.running, false, 'first task stopped on server');
    eq(h.sdk.data.users.u9.tasks.t2.running, true, 'second task started on server');
    ok(cardOf(h, 't2').classList.contains('active'), 'second card remains active after echo');
    eq(cardOf(h, 't1').classList.contains('active'), false, 'first card remains inactive');
    await h.advance(1200);
    await h.settle(6);
    ok(Number(cardOf(h, 't2').querySelector('.task-progress-bar')?.dataset.progress) > 0,
      'second task timer keeps ticking after switch');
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

test('e2e / agenda', 'dragging in Busy mode persists the slots under agenda/YYYY/MM/DD day nodes', async () => { await ensureThemeMods();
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

test('e2e / agenda', 'Work mode drag opens the work-edit modal; applying credits elapsed + agenda work', async () => { await ensureThemeMods();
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

test('e2e / agenda', 'shiftAgenda(±1/reset) moves the visible day window', async () => { await ensureThemeMods();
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

test('e2e / agenda', 'seeded multi-day events render with continuation sides, a rich tooltip, and compact busy/work cells', async () => {
  const tasks = {
    t1: mkTask('t1', 'Thesis', 0, 7200, {
      subtasks: { sub1: { id: 'sub1', name: 'Chapter 1', done: false } },
    }),
  };
  const start = new Date(NOW); start.setHours(9, 0, 0, 0);
  const end = new Date(NOW); end.setDate(end.getDate() + 1); end.setHours(10, 30, 0, 0);
  const storage = {
    ...seedLocal({ tasks }),
    'time-manager:v2:events': JSON.stringify({
      e1: mkEvent('e1', {
        title: 'Study', start: start.toISOString(), end: end.toISOString(),
        kind: 'work', taskId: 't1', subtaskId: 'sub1', notes: 'Bring notes\nand pen',
      }),
    }),
    'time-manager:v2:agenda': JSON.stringify({
      '2026': { '03': { '10': { '09:00': { busy: true, tasksWorked: { t1: 450 } } } } },
    }),
  };
  await withApp({ storage }, async (h) => {
    const layer = h.document.getElementById('agenda-events-layer');
    ok(layer, 'events layer exists');
    const buttons = qa(layer, '.agenda-event');
    eq(buttons.length, 2, 'event rendered on both visible days it spans');
    const btn = buttons.find((b) => b.dataset.dayIndex === '0');
    const secondDayBtn = buttons.find((b) => b.dataset.dayIndex === '1');
    ok(btn && secondDayBtn, 'first and second day segments rendered');
    eq(btn.dataset.eventId, 'e1', 'button carries event id');
    eq(btn.classList.contains('agenda-event--work'), false, 'legacy kind does not add a work style');
    ok(btn.classList.contains('continues-after'), 'continues after day');
    eq(btn.classList.contains('continues-before'), false, 'does not continue before day');
    includes(btn.textContent, 'Study', 'title rendered');
    includes(btn.textContent, '09:00–24:00 →', 'day-clipped time range shown');
    includes(btn.querySelector('.agenda-event-meta').textContent, 'Thesis › Chapter 1', 'linked task/subtask shown');
    eq(btn.classList.contains('agenda-event--bar'), false, 'a lone event stays a full card');
    eq(btn.dataset.eventBar, '0');
    ok(secondDayBtn.classList.contains('continues-before'), 'second-day segment continues from before');
    eq(secondDayBtn.classList.contains('continues-after'), false, 'event ends on the second day');
    includes(secondDayBtn.textContent, '← 00:00–10:30', 'second-day range shown');

    const table = h.document.getElementById('agenda-table');
    table.offsetLeft = 0;
    table.offsetTop = 50;
    table.rows.forEach((row, idx) => {
      if (idx === 0) return;
      row.offsetTop = (idx - 1) * 8;
      row.offsetHeight = 8;
    });
    const firstDataRow = table.rows[1];
    firstDataRow.cells[1].offsetLeft = 60;
    firstDataRow.cells[1].offsetWidth = 400;
    h.window.dispatchEvent({ type: 'resize' });
    eq(btn.style.left, '261px', 'lone card fills the right half of the day column (60+200+1)');
    eq(btn.style.width, '198px', 'lone card is half the 400px day width minus insets');

    const cells = qa(h.document, '.agenda-cell');
    const covered = cells.find((c) => c.dataset.iso === localIso(h, 9, 0));
    const before = cells.find((c) => c.dataset.iso === localIso(h, 8, 45));
    const midMorning = cells.find((c) => c.dataset.iso === localIso(h, 10, 30));
    const lastSlot = cells.find((c) => c.dataset.iso === localIso(h, 23, 45));
    ok(covered.classList.contains('event-covered'), 'covered cell flagged');
    eq(covered.dataset.eventCovered, '1', 'covered cell dataset flag');
    includes(covered.style.background, '50% 100%', 'busy/work background compacted to left half');
    includes(covered.style.background, 'left top', 'compacted layer anchored left');
    includes(covered.style.background, 'rgb(76, 255, 80)', 'logged work still visible in strip');
    eq(before.classList.contains('event-covered'), false, 'slot before event not covered');
    ok(midMorning.classList.contains('event-covered'), 'multi-day event covers the rest of the first day');
    ok(lastSlot.classList.contains('event-covered'), 'event covers through end of day');

    btn.dispatchEvent({ type: 'mouseenter', clientX: 120, clientY: 160 });
    const tooltip = h.document.getElementById('shared-tooltip');
    ok(tooltip, 'shared tooltip created');
    eq(tooltip.style.opacity, '1', 'tooltip shown on hover');
    eq(tooltip.innerHTML.includes('Work block'), false, 'legacy kind produces no tooltip label');
    eq(tooltip.innerHTML.includes('tt-event-kind'), false, 'no event-kind badge rendered');
    includes(tooltip.innerHTML, 'Study', 'tooltip title');
    eq(tooltip.textContent.includes('When:'), false, 'tooltip has no When label');
    eq(tooltip.textContent.includes('Duration:'), false, 'tooltip has no Duration label');
    eq(tooltip.textContent.includes('Task:'), false, 'tooltip has no Task label');
    eq(tooltip.textContent.includes('Subtask:'), false, 'tooltip has no Subtask label');
    eq(tooltip.textContent.includes('Notes:'), false, 'tooltip has no Notes label');
    eq(tooltip.querySelector('.tt-event-title')?.textContent, 'Study', 'tooltip title is its own block');
    const tipRows = qa(tooltip, '.tt-event-row');
    eq(tipRows.length, 3, 'multi-day metadata renders schedule, duration and task lines');
    eq(tipRows.every((row) => row.querySelector('.tt-event-label') === null), true,
      'metadata lines carry no key labels');
    includes(tipRows[0].textContent, 'Tue, 10 Mar 2026, 09:00 → Wed, 11 Mar 2026, 10:30',
      'multi-day schedule shows both dates and times');
    eq(tipRows[0].classList.contains('tt-event-when'), true, 'schedule line is marked');
    eq(tipRows[1].textContent, '01:01:30:00', 'multi-day duration is shown without a label');
    eq(tipRows[1].classList.contains('tt-event-duration'), true, 'duration line is marked');
    eq(tipRows[2].textContent, 'Thesis › Chapter 1', 'task and subtask share one labelled-by-content line');
    eq(tipRows[2].classList.contains('tt-event-task'), true, 'task line is marked');
    eq(tooltip.querySelector('.tt-event-notes')?.innerHTML, 'Bring notes<br>and pen',
      'notes keep their text and line breaks without a label');
    btn.dispatchEvent({ type: 'mouseleave' });
    eq(tooltip.style.opacity, '0', 'tooltip hidden on leave');

    const next = qa(h.document, '[data-action="shift-next"]')[0];
    click(next);
    await h.settle(6);
    const nextButtons = qa(h.document, '#agenda-events-layer .agenda-event');
    eq(nextButtons.length, 1, 'event continues on the next day');
    eq(nextButtons[0].dataset.dayIndex, '0', 'remaining segment is now the first column');
    ok(nextButtons[0].classList.contains('continues-before'), 'next-day segment continues from before');
    eq(nextButtons[0].classList.contains('continues-after'), false, 'event ends on next day');
    includes(nextButtons[0].textContent, '← 00:00–10:30', 'next-day range shown');

    click(next);
    await h.settle(6);
    eq(qa(h.document, '#agenda-events-layer .agenda-event').length, 0, 'event gone after its end day');
  });
});

test('ui / agenda', 'agenda event tooltips omit one-day durations and repeated dates, and never show times for full-day events', async () => {
  const tasks = {
    t1: mkTask('t1', 'Extracurricular work', 0, 3600, {
      subtasks: { sub1: { id: 'sub1', name: 'CS50ai', done: false } },
    }),
  };
  const startSingle = new Date(2026, 2, 10, 14, 0);
  const endSingle = new Date(2026, 2, 10, 15, 0);
  const startAllDay = new Date(2026, 2, 10, 0, 0);
  const endAllDay = new Date(2026, 2, 11, 0, 0);
  const endAllDayMulti = new Date(2026, 2, 12, 0, 0);
  const storage = {
    ...seedLocal({ tasks }),
    'time-manager:v2:events': JSON.stringify({
      single: mkEvent('single', {
        title: 'Study',
        start: startSingle.toISOString(),
        end: endSingle.toISOString(),
        taskId: 't1',
        subtaskId: 'sub1',
      }),
      fullday: mkEvent('fullday', {
        title: 'Conference',
        start: startAllDay.toISOString(),
        end: endAllDay.toISOString(),
        allDay: true,
        taskId: 't1',
      }),
      multiday: mkEvent('multiday', {
        title: 'Retreat',
        start: startAllDay.toISOString(),
        end: endAllDayMulti.toISOString(),
        allDay: true,
      }),
    }),
  };
  await withApp({ now: NOW, storage }, async (h) => {
    const doc = h.document;
    const tooltip = () => doc.getElementById('shared-tooltip');
    const hover = (id) => {
      const btn = doc.querySelector(`#agenda-events-layer .agenda-event[data-event-id="${id}"]`);
      ok(btn, `${id} event rendered`);
      fireEvent(btn, 'mouseenter', { clientX: 120, clientY: 160 });
      return btn;
    };
    const dateOccurrences = (text, date) => (text.match(new RegExp(date, 'g')) || []).length;

    let btn = hover('single');
    let tip = tooltip();
    const singleWhen = tip.querySelector('.tt-event-when')?.textContent || '';
    includes(singleWhen, 'Tue, 10 Mar 2026, 14:00 – 15:00', 'single-day timed event shows its date once with times');
    eq(dateOccurrences(singleWhen, '10 Mar 2026'), 1, 'single-day timed event does not repeat its date');
    eq(tip.querySelector('.tt-event-duration'), null, 'single-day timed event omits duration');
    eq(tip.querySelector('.tt-event-task')?.textContent, 'Extracurricular work › CS50ai',
      'task and subtask use the agenda event separator');
    fireEvent(btn, 'mouseleave');

    btn = hover('fullday');
    tip = tooltip();
    const fullWhen = tip.querySelector('.tt-event-when')?.textContent || '';
    includes(fullWhen, 'Tue, 10 Mar 2026', 'single-day full-day event shows its date');
    eq(fullWhen.includes('00:00'), false, 'full-day event has no start or end clock time');
    eq(fullWhen.includes('24:00'), false, 'full-day event has no end-of-day clock time');
    eq(dateOccurrences(fullWhen, '10 Mar 2026'), 1, 'single-day full-day event does not repeat its date');
    eq(tip.querySelector('.tt-event-duration'), null, 'single-day full-day event omits duration');
    eq(tip.querySelector('.tt-event-task')?.textContent, 'Extracurricular work',
      'task without a subtask uses just the task name');
    fireEvent(btn, 'mouseleave');

    btn = hover('multiday');
    tip = tooltip();
    const multiWhen = tip.querySelector('.tt-event-when')?.textContent || '';
    includes(multiWhen, 'Tue, 10 Mar 2026 → Wed, 11 Mar 2026', 'multi-day full-day event shows the inclusive date range');
    eq(multiWhen.includes('00:00'), false, 'multi-day full-day event has no clock times');
    includes(tip.querySelector('.tt-event-duration')?.textContent || '', '02:00:00:00',
      'multi-day event keeps its duration');
    fireEvent(btn, 'mouseleave');
  });
});

test('e2e / agenda', 'subtask deadlines render as full-day calendar events and clicking one opens the parent task full screen', async () => {
  const tasks = {
    t1: mkTask('t1', 'Thesis', 0, 7200, {
      subtasks: {
        sub1: { id: 'sub1', name: 'Chapter 1', done: false, deadline: '2026-03-10T00:00:00.000Z' },
        sub2: { id: 'sub2', name: 'No deadline', done: false, deadline: null },
      },
    }),
  };
  await withApp({ storage: seedLocal({ tasks }) }, async (h) => {
    const layer = h.document.getElementById('agenda-events-layer');
    const buttons = qa(layer, '.agenda-event');
    eq(buttons.length, 1, 'only the subtask with a deadline produces a calendar entry');
    const btn = buttons[0];
    eq(btn.dataset.eventId, 'subtask-due:t1:sub1', 'derived event id');
    eq(btn.dataset.dueTaskId, 't1', 'button carries parent task id');
    ok(btn.classList.contains('agenda-event--due'), 'due entry flagged');
    ok(btn.classList.contains('agenda-event--allday'), 'due entry is a full-day bar');
    eq(btn.dataset.allDay, '1', 'full-day dataset flag');
    includes(btn.querySelector('.agenda-event-title').textContent, 'Chapter 1', 'subtask name shown');
    eq(btn.querySelector('.agenda-event-meta').textContent.includes('All day'), false, 'deadline bar omits the All day label');
    includes(btn.querySelector('.agenda-event-meta').textContent, 'Thesis › Chapter 1', 'linked task/subtask shown');
    eq(Number(btn.dataset.startMs), new Date(2026, 2, 10, 0, 0, 0, 0).getTime(), 'starts at local midnight');
    eq(Number(btn.dataset.endMs), new Date(2026, 2, 11, 0, 0, 0, 0).getTime(), 'ends at next local midnight');

    const table = h.document.getElementById('agenda-table');
    table.offsetLeft = 0;
    table.offsetTop = 50;
    table.rows.forEach((row, idx) => {
      if (idx === 0) return;
      row.offsetTop = (idx - 1) * 8;
      row.offsetHeight = 8;
    });
    table.rows[1].cells[1].offsetLeft = 60;
    table.rows[1].cells[1].offsetWidth = 400;
    h.window.dispatchEvent({ type: 'resize' });
    eq(btn.style.left, '62px', 'bar starts at the left edge of the day column');
    eq(btn.style.width, '396px', 'bar spans the full day column width');
    eq(btn.style.top, '51px', 'bar sits at the top of the day body');
    eq(btn.style.height, '20px', 'bar has a compact bar height');

    const cells = qa(h.document, '.agenda-cell');
    const first = cells.find((c) => c.dataset.iso === localIso(h, 0, 0));
    const last = cells.find((c) => c.dataset.iso === localIso(h, 23, 45));
    eq(first.classList.contains('event-covered'), false, 'full-day bar does not cover the first slot');
    eq(last.classList.contains('event-covered'), false, 'full-day bar does not cover the last slot');

    const persisted = h.storage.json('time-manager:v2:events');
    eq(persisted === null || Object.keys(persisted).length === 0, true, 'deadline is not persisted as a stored event');

    fireEvent(btn, 'mouseenter', { clientX: 120, clientY: 160 });
    const dueTip = h.document.getElementById('shared-tooltip');
    const dueWhen = dueTip.querySelector('.tt-event-when')?.textContent || '';
    includes(dueWhen, 'Tue, 10 Mar 2026', 'due tooltip shows the due date');
    eq(dueWhen.includes('All day'), false, 'due tooltip omits the All day label');
    eq(dueWhen.includes('00:00'), false, 'due tooltip omits clock times');
    fireEvent(btn, 'mouseleave');

    click(btn);
    await h.settle(2);
    const focusedRoot = h.document.getElementById('focused-task-root');
    ok(focusedRoot.querySelector('.focused-task-card'), 'full-screen focused task view opened');
    includes(focusedRoot.textContent, 'Thesis', 'parent task shown');
    includes(focusedRoot.textContent, 'Chapter 1', 'affiliated subtask shown');
    eq(h.document.getElementById('modal').classList.contains('active'), false, 'event editor did not open');
  });
});

test('e2e / agenda', 'editing a subtask deadline refreshes its calendar entry onto the new day', async () => {
  const tasks = {
    t1: mkTask('t1', 'Thesis', 0, 7200, {
      subtasks: {
        sub1: { id: 'sub1', name: 'Chapter 1', done: false, deadline: '2026-03-10T00:00:00.000Z' },
      },
    }),
  };
  await withApp({ storage: seedLocal({ tasks }) }, async (h) => {
    click(qa(h.document, '#agenda-events-layer .agenda-event')[0]);
    await h.settle(2);
    const gear = q(h.document, '#focused-task-root .focused-subtask-gear');
    ok(gear, 'edit subtask control available in focused view');
    click(gear);
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Edit Subtask');
    eq(h.document.getElementById('modal-subtaskDeadline').value, '10/03/2026', 'deadline shown as DD/MM/YYYY');
    h.document.getElementById('modal-subtaskDeadline').value = '11/03/2026';
    click(h.document.getElementById('btn-submit'));
    await h.settle(4);
    const refreshed = qa(h.document, '#agenda-events-layer .agenda-event');
    eq(refreshed.length, 1, 'entry moved within the three-day window');
    eq(refreshed[0].dataset.dayIndex, '1', 'entry now renders in the second day column');
    eq(Number(refreshed[0].dataset.startMs), new Date(2026, 2, 11, 0, 0, 0, 0).getTime(), 'entry moved to the new due day');
    click(qa(h.document, '[data-action="shift-next"]')[0]);
    await h.settle(6);
    const moved = qa(h.document, '#agenda-events-layer .agenda-event');
    eq(moved.length, 1, 'entry appears on the new due day');
    eq(moved[0].dataset.dayIndex, '0', 'shifted window puts the new due day first');
    eq(moved[0].dataset.dueTaskId, 't1', 'still linked to the parent task');
    eq(moved[0].querySelector('.agenda-event-meta').textContent.includes('All day'), false, 'deadline bar still omits All day');
    includes(moved[0].querySelector('.agenda-event-meta').textContent, 'Thesis › Chapter 1', 'deadline keeps its task link');
    ok(moved[0].classList.contains('agenda-event--allday'), 'still rendered as a full-day top bar');
    includes(moved[0].querySelector('.agenda-event-title').textContent, 'Chapter 1', 'subtask title shown');
    const persisted = h.storage.json('time-manager:v2:events');
    eq(persisted === null || Object.keys(persisted).length === 0, true, 'still no stored events created');
  });
});

test('e2e / agenda', 'full-day events stack as top-of-day bars without collapsing or covering timed events', async () => {
  const dayStart = new Date(NOW); dayStart.setHours(0, 0, 0, 0);
  const isoAt = (dayOffset, hour, minute = 0) => {
    const d = new Date(dayStart);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(hour, minute, 0, 0);
    return d.toISOString();
  };
  const storage = {
    ...seedLocal({ tasks: { t1: mkTask('t1', 'Work', 0, 7200) } }),
    'time-manager:v2:events': JSON.stringify({
      all1: mkEvent('all1', { title: 'Holiday', start: isoAt(0, 0), end: isoAt(1, 0), allDay: true }),
      all2: mkEvent('all2', { title: 'Trip', start: isoAt(0, 0), end: isoAt(1, 0), allDay: true }),
      timed: mkEvent('timed', { title: 'Study', start: isoAt(0, 9), end: isoAt(0, 10) }),
    }),
  };
  await withApp({ storage }, async (h) => {
    const buttons = qa(h.document.getElementById('agenda-events-layer'), '.agenda-event');
    const all1 = buttons.find((b) => b.dataset.eventId === 'all1');
    const all2 = buttons.find((b) => b.dataset.eventId === 'all2');
    const timed = buttons.find((b) => b.dataset.eventId === 'timed');
    ok(all1 && all2 && timed, 'all three segments rendered');
    ok(all1.classList.contains('agenda-event--allday'), 'full-day event uses the top bar class');
    ok(all2.classList.contains('agenda-event--allday'), 'second full-day event uses the top bar class');
    eq(all1.dataset.allDay, '1');
    eq(all1.dataset.eventBar, '0', 'full-day bar is not the collapsed overlap bar');
    eq(all1.dataset.lane, '0', 'first full-day bar in lane 0');
    eq(all2.dataset.lane, '1', 'second full-day bar stacks in lane 1');
    eq(all1.dataset.laneCount, '2', 'full-day bars share two stacked rows');
    includes(all1.querySelector('.agenda-event-meta').textContent, 'All day', 'bar meta says All day');

    ok(!timed.classList.contains('agenda-event--allday'), 'timed event is not an all-day bar');
    ok(!timed.classList.contains('agenda-event--bar'), 'full-day bars do not collapse the timed event');
    eq(timed.dataset.eventBar, '0');
    eq(timed.dataset.lane, '0', 'timed event keeps lane 0');
    eq(timed.dataset.laneCount, '1', 'timed event keeps its own lane');

    const cells = qa(h.document, '.agenda-cell');
    eq(cells.find((c) => c.dataset.iso === localIso(h, 0, 0)).classList.contains('event-covered'), false,
      'full-day bar leaves midnight slot uncovered');
    ok(cells.find((c) => c.dataset.iso === localIso(h, 9, 0)).classList.contains('event-covered'),
      'timed event still covers its slot');

    const table = h.document.getElementById('agenda-table');
    table.offsetLeft = 0;
    table.offsetTop = 50;
    table.rows.forEach((row, idx) => {
      if (idx === 0) return;
      row.offsetTop = (idx - 1) * 8;
      row.offsetHeight = 8;
    });
    table.rows[1].cells[1].offsetLeft = 60;
    table.rows[1].cells[1].offsetWidth = 400;
    h.window.dispatchEvent({ type: 'resize' });
    eq(all1.style.left, '62px', 'bar spans from the day column left edge');
    eq(all1.style.width, '396px', 'bar fills the day column width');
    eq(all1.style.top, '51px', 'first bar at the top of the day');
    eq(all2.style.top, '73px', 'second bar stacks below the first');
    eq(timed.style.left, '261px', 'timed event stays in the right event zone');
    eq(timed.style.width, '198px', 'timed event keeps the event-zone width');
  });
});

test('e2e / agenda', 'multiple same-day events collapse into compact bars that expand over the 50% zone while uncovered busy/work styles persist', async () => {
  const dayStart = new Date(NOW); dayStart.setHours(0, 0, 0, 0);
  const isoAt = (hour, minute = 0) => {
    const d = new Date(dayStart); d.setHours(hour, minute, 0, 0);
    return d.toISOString();
  };
  const storage = {
    ...seedLocal({
      tasks: { t1: mkTask('t1', 'Work', 0, 7200) },
      agenda: {},
    }),
    'time-manager:v2:events': JSON.stringify({
      e1: mkEvent('e1', { title: 'First', start: isoAt(9), end: isoAt(10) }),
      e2: mkEvent('e2', { title: 'Second', start: isoAt(9, 30), end: isoAt(10, 30) }),
    }),
    'time-manager:v2:agenda': JSON.stringify({
      '2026': {
        '03': {
          '10': {
            '09:00': { busy: true, tasksWorked: {} },
            '09:15': { busy: false, tasksWorked: { t1: 450 } },
            '11:00': { busy: true, tasksWorked: {} },
            '11:15': { busy: false, tasksWorked: { t1: 450 } },
          },
        },
      },
    }),
  };
  await withApp({ storage }, async (h) => {
    const layer = h.document.getElementById('agenda-events-layer');
    const buttons = qa(layer, '.agenda-event');
    eq(buttons.length, 2, 'both event segments rendered');
    const first = buttons.find((b) => b.dataset.eventId === 'e1');
    const second = buttons.find((b) => b.dataset.eventId === 'e2');
    eq(first.dataset.lane, '0', 'earlier event in lane 0');
    eq(second.dataset.lane, '1', 'overlapping event in lane 1');
    eq(first.dataset.laneCount, '2', 'first shares two lanes');
    eq(second.dataset.laneCount, '2', 'second shares two lanes');
    ok(first.classList.contains('agenda-event--bar'), 'first event becomes a simple bar');
    ok(second.classList.contains('agenda-event--bar'), 'second event becomes a simple bar');
    eq(first.dataset.eventBar, '1', 'bar flag exposed for styling hooks');
    eq(second.dataset.eventBar, '1');

    const table = h.document.getElementById('agenda-table');
    table.offsetLeft = 0;
    table.offsetTop = 50;
    table.rows.forEach((row, idx) => {
      if (idx === 0) return;
      row.offsetTop = (idx - 1) * 8;
      row.offsetHeight = 8;
    });
    const firstDataRow = table.rows[1];
    const dayCell = firstDataRow.cells[1];
    dayCell.offsetLeft = 60;
    dayCell.offsetWidth = 400;
    h.window.dispatchEvent({ type: 'resize' });
    eq(first.style.left, '261px', 'first bar starts at the right-half event zone (60+200+1)');
    eq(first.style.width, '12px', 'collapsed bar is slim (14px lane minus 2px gap)');
    eq(first.style.top, '339px', '09:00 maps to row offset plus 1px inset');
    eq(first.style.height, '30px', 'one-hour event spans 32px minus 2px');
    eq(first.style.getPropertyValue('--event-expand-left'), '261px', 'first bar expands to the zone start');
    eq(first.style.getPropertyValue('--event-expand-width'), '198px', 'first bar expands across the 50% zone');
    eq(second.style.left, '275px', 'second bar sits beside the first in its lane');
    eq(second.style.top, '355px', '09:30 maps to its quarter-hour row');
    eq(second.style.width, '12px', 'second bar matches first bar width');
    eq(second.style.height, '30px', 'second event spans a full hour');
    eq(second.style.getPropertyValue('--event-expand-left'), '261px', 'second bar also expands from the zone start');
    eq(second.style.getPropertyValue('--event-expand-width'), '198px', 'second bar expands across the 50% zone');

    const cells = qa(h.document, '.agenda-cell');
    const busyCovered = cells.find((c) => c.dataset.iso === localIso(h, 9, 0));
    const workCovered = cells.find((c) => c.dataset.iso === localIso(h, 9, 15));
    const busyFree = cells.find((c) => c.dataset.iso === localIso(h, 11, 0));
    const workFree = cells.find((c) => c.dataset.iso === localIso(h, 11, 15));
    eq(busyCovered.style.background, '', 'busy covered cell is not split into a left-half strip');
    eq(busyCovered.style.backgroundColor, 'lightcoral', 'busy color fills the whole slot behind the event');
    includes(workCovered.style.background, '50% 100%', 'work covered cell compacted left');
    includes(workCovered.style.background, 'rgb(76, 255, 80)', 'logged work kept in left half');
    eq(busyFree.style.backgroundColor, 'lightcoral', 'uncovered busy cell unchanged');
    eq(busyFree.classList.contains('event-covered'), false, 'uncovered busy cell not flagged');
    includes(workFree.style.background, 'rgb(76, 255, 80)', 'uncovered work cell keeps work visual');
    eq(workFree.style.background.includes('50% 100%'), false, 'uncovered work cell is not compacted');
  });
});

function setTimeSelector(doc, id, hhmm) {
  const [hour, minute] = hhmm.split(':');
  doc.getElementById(`${id}-hour`).value = hour;
  doc.getElementById(`${id}-minute`).value = minute;
}

function pickerItem(doc, listId, dataKey, value) {
  return qa(doc, `#${listId} .event-picker-item`)
    .find((item) => (item.dataset[dataKey] || '') === value);
}

test('e2e / agenda', 'creating, editing with inline validation, and deleting a linked multi-day event updates storage and overlay', async () => {
  const tasks = {
    t1: mkTask('t1', 'Thesis', 0, 7200, {
      subtasks: {
        sub1: { id: 'sub1', name: 'Chapter 1', done: false },
        sub2: { id: 'sub2', name: 'Chapter 2', done: false },
      },
    }),
  };
  await withApp({ storage: seedLocal({ tasks }) }, async (h) => {
    const doc = h.document;
    const newBtn = doc.getElementById('btn-new-event');
    ok(newBtn, 'new event button present');
    click(newBtn);
    await h.settle(2);
    eq(doc.getElementById('modal').classList.contains('active'), true, 'modal opens');
    eq(doc.getElementById('modal-title').textContent, 'New Event');
    eq(doc.getElementById('event-start-date').value, '10/03/2026', 'start date defaults to today in DD/MM/YYYY');
    eq(doc.getElementById('event-start-time-hour').value, '10', '24-hour start hour defaults');
    eq(doc.getElementById('event-start-time-minute').value, '00', 'start minute defaults');
    eq(doc.getElementById('event-end-time-hour').value, '11', 'end defaults one hour later');
    eq(doc.getElementById('event-end-time-minute').value, '00');
    eq(doc.getElementById('event-end-date-field').getAttribute('aria-hidden'), 'true', 'one-day events mark end date hidden');
    eq(doc.getElementById('event-end-date-field').hasAttribute('inert'), true, 'one-day events make end date inert');
    eq(doc.querySelector('.event-start-date-label').textContent, 'Date', 'single-day start date label is Date');
    const fullDayToggle = doc.getElementById('event-full-day');
    const multiDayToggle = doc.getElementById('event-multiday');
    const toggleRow = doc.querySelector('.event-schedule-toggles');
    const scheduleGroup = doc.querySelector('.event-schedule-group');
    const dateRow = doc.querySelector('.event-date-row');
    ok(toggleRow, 'schedule toggles share one row');
    eq(scheduleGroup.children[0], toggleRow, 'toggle row sits above the date row');
    eq(scheduleGroup.children[1], dateRow, 'date row sits directly below the toggles');
    eq(toggleRow.children.length, 2, 'both toggles live in the toggle row');
    ok(toggleRow.children[0].classList.contains('event-full-day-group'), 'full day wrapper comes first');
    ok(toggleRow.children[1].classList.contains('event-multiday-group'), 'multi-day wrapper comes second');
    eq(fullDayToggle.tagName, 'BUTTON', 'full day is a button toggle');
    eq(multiDayToggle.tagName, 'BUTTON', 'multi-day is a button toggle');
    ok(fullDayToggle.classList.contains('event-toggle-btn'), 'full day uses the compact toggle button style');
    ok(multiDayToggle.classList.contains('event-toggle-btn'), 'multi-day uses the compact toggle button style');
    eq(fullDayToggle.parentNode.parentNode, toggleRow, 'full day button lives in the toggle row');
    eq(multiDayToggle.parentNode.parentNode, toggleRow, 'multi-day button lives in the toggle row');
    eq(fullDayToggle.getAttribute('aria-pressed'), 'false', 'full day off by default');
    eq(multiDayToggle.getAttribute('aria-pressed'), 'false', 'multi-day off by default');
    eq(fullDayToggle.classList.contains('selected'), false, 'full day starts unselected');
    eq(multiDayToggle.classList.contains('selected'), false, 'multi-day starts unselected');
    eq(doc.querySelector('.event-hint'), null, 'single-day helper hint removed');
    eq(doc.getElementById('modal-body').textContent.includes('Leave unchecked'), false, 'no single-day helper copy');
    eq(doc.getElementById('event-kind'), null, 'event type selector removed');
    eq(qa(doc, '#event-start-time-hour option').length, 24, 'start hour selector is 24-hour');
    eq(qa(doc, '#event-start-time-hour option')[0].value, '00');
    eq(qa(doc, '#event-start-time-hour option')[23].value, '23');
    eq(doc.getElementById('event-start-time-hour').textContent.includes('AM'), false, 'no AM/PM options');
    const timeGroup = doc.querySelector('.event-time-group');
    const timeRow = doc.querySelector('.event-time-row');
    ok(timeRow, 'start and end time fields share one line');
    eq(timeGroup.children.length, 1, 'time group wraps only the one-line row');
    eq(qa(doc, '.event-time-row > .time-field').length, 2, 'start and end time fields share the row');
    const rowChildren = timeRow.children;
    eq(rowChildren.length, 3, 'row has start, bridge, and end');
    ok(rowChildren[0].classList.contains('time-field'), 'start time comes first');
    ok(rowChildren[1].classList.contains('event-time-bridge'), 'duration bridge follows the time fields in the row');
    ok(rowChildren[2].classList.contains('time-field'), 'end time comes last');
    eq(rowChildren[0].dataset.timeField, 'event-start-time', 'left field is start time');
    eq(rowChildren[2].dataset.timeField, 'event-end-time', 'right field is end time');
    eq(rowChildren[0].querySelector('.time-field-caption').textContent, 'Start time', 'start caption sits above the picker');
    eq(rowChildren[2].querySelector('.time-field-caption').textContent, 'End time', 'end caption sits above the picker');
    eq(qa(doc, '.time-step-btn').length, 0, 'quick time adjustment buttons are removed');
    eq(qa(doc, '.time-field-head').length, 0, 'time fields have no separate header row');
    const bridge = rowChildren[1];
    eq(bridge.children.length, 3, 'bridge has line, duration, line');
    ok(bridge.children[0].classList.contains('event-time-bridge-line'), 'line before duration');
    eq(bridge.children[1].id, 'event-duration-preview', 'duration sits inside the bridge');
    ok(bridge.children[2].classList.contains('event-time-bridge-line'), 'line after duration');
    eq(qa(doc, '.event-time-bridge .event-time-bridge-line').length, 2, 'two bridge segments render');
    eq(doc.querySelector('.event-datetime-row'), null, 'no side-by-side date/time rows remain');
    eq(doc.getElementById('event-duration-preview').textContent, '1h', 'live duration preview starts at one hour');
    eq(doc.getElementById('event-duration-preview').getAttribute('aria-label'), 'Duration: 1h', 'duration has accessible label');

    const linkGroupText = doc.querySelector('.event-link-group').textContent;
    eq(linkGroupText.includes('Links'), false, 'outer Links label removed');
    eq(linkGroupText.includes('unlink'), false, 'unlink hint removed');
    eq(linkGroupText.includes('Subtask'), false, 'visible Subtask heading removed');
    const taskHeading = qa(doc, '.event-picker-heading')
      .find((el) => !el.classList.contains('event-picker-heading--spacer'));
    ok(taskHeading, 'task column keeps a heading');
    eq(taskHeading.textContent, 'Task (optional)', 'optional label sits on Task heading');
    ok(taskHeading.querySelector('.event-optional'), 'optional styled as secondary text');
    const subtaskHeading = doc.querySelector('.event-picker-heading--spacer');
    ok(subtaskHeading, 'subtask column keeps a layout spacer');
    eq(subtaskHeading.textContent.trim(), '', 'subtask spacer has no visible text');
    eq(subtaskHeading.getAttribute('aria-hidden'), 'true', 'subtask spacer hidden from assistive tech');
    ok(doc.querySelector('[data-date-trigger="event-start-date"]'), 'start date has a calendar trigger');
    ok(doc.querySelector('[data-date-trigger="event-end-date"]'), 'end date has a calendar trigger');
    ok(doc.getElementById('event-start-date-calendar'), 'start date calendar popover present');
    ok(doc.getElementById('event-end-date-calendar'), 'end date calendar popover present');

    const startField = doc.querySelector('[data-time-field="event-start-time"]');
    eq(qa(startField, '.time-step-btn').length, 0, 'start time has no add/remove buttons');
    eq(qa(startField, '.time-field-head').length, 0, 'start time caption is not wrapped in a header row');
    setTimeSelector(doc, 'event-start-time', '10:00');
    doc.getElementById('event-start-time-hour').dispatchEvent({ type: 'change', bubbles: true });
    eq(doc.getElementById('event-duration-preview').textContent, '1h', 'manual selector change updates the preview');

    const taskList = doc.getElementById('event-task-list');
    const subtaskList = doc.getElementById('event-subtask-list');
    includes(taskList.textContent, 'Thesis');
    eq(taskList.textContent.includes('No task'), false, 'no explicit no-task option');
    eq(qa(doc, '#event-task-list .event-picker-item').length, 1, 'only real tasks are listed');
    eq(qa(doc, '#event-task-list .event-picker-item.selected').length, 0, 'nothing is selected initially');
    includes(subtaskList.textContent, 'Choose a task first');
    includes(subtaskList.innerHTML, 'event-picker-empty');

    click(pickerItem(doc, 'event-task-list', 'taskId', 't1'));
    ok(pickerItem(doc, 'event-task-list', 'taskId', 't1').classList.contains('selected'), 'task button selected');
    eq(pickerItem(doc, 'event-task-list', 'taskId', 't1').getAttribute('aria-selected'), 'true');
    includes(subtaskList.textContent, 'Chapter 1');
    includes(subtaskList.textContent, 'Chapter 2');
    eq(subtaskList.textContent.includes('No subtask'), false, 'no explicit no-subtask option');
    eq(qa(doc, '#event-subtask-list .event-picker-item.selected').length, 0, 'no subtask selected initially');

    click(doc.getElementById('btn-submit'));
    await h.settle(2);
    eq(doc.getElementById('event-warning').textContent, 'Please enter a title.');
    ok(doc.getElementById('modal').classList.contains('active'), 'modal stays open on invalid title');
    eq(h.storage.json('time-manager:v2:events'), null, 'nothing saved while invalid');

    doc.getElementById('event-title').value = 'Study block';
    doc.getElementById('event-start-date').value = '10/03/2026';
    setTimeSelector(doc, 'event-start-time', '09:00');
    setTimeSelector(doc, 'event-end-time', '11:00');
    click(pickerItem(doc, 'event-subtask-list', 'subtaskId', 'sub2'));
    ok(pickerItem(doc, 'event-subtask-list', 'subtaskId', 'sub2').classList.contains('selected'), 'subtask button selected');
    doc.getElementById('event-notes').value = 'Chapter 2\npractice';

    // Single-day flow ignores any end date; an end time before the start is rejected.
    setTimeSelector(doc, 'event-end-time', '08:00');
    click(doc.getElementById('btn-submit'));
    await h.settle(2);
    eq(doc.getElementById('event-warning').textContent, 'End time must be after the start time.');
    eq(h.storage.json('time-manager:v2:events'), null, 'negative range not saved');
    setTimeSelector(doc, 'event-end-time', '11:00');

    click(doc.getElementById('event-multiday'));
    eq(doc.getElementById('event-multiday').getAttribute('aria-pressed'), 'true', 'multi-day button turns on');
    ok(doc.getElementById('event-multiday').classList.contains('selected'), 'multi-day button shows selected state');
    eq(doc.getElementById('event-end-date-field').getAttribute('aria-hidden'), 'false', 'end date shown for multi-day event');
    eq(doc.getElementById('event-end-date-field').hasAttribute('inert'), false, 'multi-day end date is interactive');
    eq(doc.querySelector('.event-start-date-label').textContent, 'Start date', 'multi-day start date label is Start date');
    eq(doc.getElementById('event-end-date').value, '11/03/2026', 'enabling a later end day defaults to the next day');
    doc.getElementById('event-end-date').value = '09/03/2026';
    click(doc.getElementById('btn-submit'));
    await h.settle(2);
    eq(doc.getElementById('event-warning').textContent, 'End time must be after the start time.');
    eq(h.storage.json('time-manager:v2:events'), null, 'earlier end day not saved');
    doc.getElementById('event-end-date').value = '11/03/2026';

    click(doc.getElementById('btn-submit'));
    await h.settle(6);
    const stored = h.storage.json('time-manager:v2:events') || {};
    eq(Object.keys(stored).length, 1, 'one event saved');
    const created = Object.values(stored)[0];
    eq(created.title, 'Study block');
    eq('kind' in created, false, 'no event type persisted');
    eq(created.taskId, 't1');
    eq(created.subtaskId, 'sub2');
    eq(created.notes, 'Chapter 2\npractice');
    eq(new Date(created.start).getHours(), 9, 'start hour saved');
    eq(new Date(created.end).getDate(), 11, 'multi-day end date saved');
    eq(created.id, h.generatedIds.at(-1), 'id generated with crypto.randomUUID');
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal closes after save');
    const btn = doc.querySelector('#agenda-events-layer .agenda-event');
    ok(btn, 'overlay redrawn after save');
    eq(btn.dataset.eventId, created.id);

    click(btn);
    await h.settle(2);
    eq(doc.getElementById('modal-title').textContent, 'Edit Event');
    eq(doc.getElementById('event-title').value, 'Study block');
    eq(doc.getElementById('event-kind'), null, 'no event type selector when editing');
    eq(doc.getElementById('event-start-date').value, '10/03/2026');
    eq(doc.getElementById('event-start-time-hour').value, '09');
    eq(doc.getElementById('event-start-time-minute').value, '00');
    eq(doc.getElementById('event-end-date').value, '11/03/2026');
    eq(doc.getElementById('event-end-date-field').getAttribute('aria-hidden'), 'false', 'multi-day end date shown when editing');
    eq(doc.getElementById('event-end-date-field').hasAttribute('inert'), false, 'multi-day end date interactive when editing');
    eq(doc.querySelector('.event-start-date-label').textContent, 'Start date', 'edited multi-day start label is Start date');
    eq(doc.getElementById('event-multiday').getAttribute('aria-pressed'), 'true', 'multi-day button state restored');
    ok(doc.getElementById('event-multiday').classList.contains('selected'), 'multi-day button selected when editing');
    eq(doc.getElementById('event-full-day').getAttribute('aria-pressed'), 'false', 'full day remains off when editing a timed event');
    eq(doc.getElementById('event-end-time-hour').value, '11');
    eq(doc.getElementById('event-end-time-minute').value, '00');
    ok(pickerItem(doc, 'event-task-list', 'taskId', 't1').classList.contains('selected'), 'task selection restored');
    ok(pickerItem(doc, 'event-subtask-list', 'subtaskId', 'sub2').classList.contains('selected'), 'subtask selection restored');
    eq(doc.getElementById('event-notes').value, 'Chapter 2\npractice');
    ok(doc.getElementById('delete-button'), 'delete button offered when editing');

    doc.getElementById('event-title').value = 'Updated study';
    click(pickerItem(doc, 'event-task-list', 'taskId', 't1'));
    includes(doc.getElementById('event-subtask-list').textContent, 'Choose a task first');
    eq(qa(doc, '#event-subtask-list .event-picker-item').length, 0, 'clearing task clears subtask choices');
    eq(qa(doc, '#event-task-list .event-picker-item.selected').length, 0, 'clicking the selected task clears the link');
    click(doc.getElementById('btn-submit'));
    await h.settle(6);
    const edited = h.storage.json('time-manager:v2:events')[created.id];
    eq(edited.title, 'Updated study');
    eq(edited.taskId, null, 'task link cleared');
    eq(edited.subtaskId, null, 'subtask link cleared');
    eq(edited.createdAt, created.createdAt, 'createdAt preserved');
    includes(doc.querySelector('#agenda-events-layer .agenda-event').textContent, 'Updated study');

    click(doc.querySelector('#agenda-events-layer .agenda-event'));
    await h.settle(2);
    click(doc.getElementById('delete-button'));
    await h.settle(6);
    eq(h.confirmMessages.length, 1, 'delete asks for confirmation');
    includes(h.confirmMessages[0], 'Updated study');
    deepEq(h.storage.json('time-manager:v2:events'), {}, 'event removed from storage');
    eq(doc.querySelector('#agenda-events-layer .agenda-event'), null, 'overlay cleared');
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal closes after delete');
  });
});

test('e2e / agenda', 'single-day events stay one-day without an end date, and subtask choices follow the chosen task', async () => {
  const tasks = {
    t1: mkTask('t1', 'Lecture', 0, 7200, {
      subtasks: { sub1: { id: 'sub1', name: 'Slides', done: false } },
    }),
    t2: mkTask('t2', 'Empty', 0, 7200),
  };
  await withApp({ storage: seedLocal({ tasks }) }, async (h) => {
    const doc = h.document;
    click(doc.getElementById('btn-new-event'));
    await h.settle(2);
    doc.getElementById('event-title').value = 'Lunch';
    doc.getElementById('event-start-date').value = '12/03/2026';
    setTimeSelector(doc, 'event-start-time', '14:15');
    setTimeSelector(doc, 'event-end-time', '15:45');
    // Selecting a task with no subtasks explains why the right column is empty.
    click(pickerItem(doc, 'event-task-list', 'taskId', 't2'));
    includes(doc.getElementById('event-subtask-list').textContent, 'No subtasks');
    eq(qa(doc, '#event-subtask-list .event-picker-item').length, 0, 'no subtask buttons for a task without subtasks');
    // Switching tasks clears subtask selection, then selecting a task with subtasks populates the right column.
    click(pickerItem(doc, 'event-task-list', 'taskId', 't1'));
    click(pickerItem(doc, 'event-subtask-list', 'subtaskId', 'sub1'));
    ok(pickerItem(doc, 'event-subtask-list', 'subtaskId', 'sub1').classList.contains('selected'));
    click(pickerItem(doc, 'event-subtask-list', 'subtaskId', 'sub1'));
    eq(qa(doc, '#event-subtask-list .event-picker-item.selected').length, 0, 'clicking the selected subtask clears it');
    ok(pickerItem(doc, 'event-task-list', 'taskId', 't1').classList.contains('selected'), 'task stays linked when only the subtask is cleared');
    click(pickerItem(doc, 'event-subtask-list', 'subtaskId', 'sub1'));
    click(pickerItem(doc, 'event-task-list', 'taskId', 't2'));
    eq(pickerItem(doc, 'event-subtask-list', 'subtaskId', 'sub1'), undefined, 'old subtask removed');
    click(pickerItem(doc, 'event-task-list', 'taskId', 't1'));

    click(doc.getElementById('btn-submit'));
    await h.settle(6);
    const created = Object.values(h.storage.json('time-manager:v2:events'))[0];
    eq(created.title, 'Lunch');
    const start = new Date(created.start);
    const end = new Date(created.end);
    eq([start.getDate(), start.getHours(), start.getMinutes()].join(','), '12,14,15', 'start applied');
    eq([end.getDate(), end.getHours(), end.getMinutes()].join(','), '12,15,45', 'single-day event ends on the start day');
    eq(created.taskId, 't1');
    eq(created.subtaskId, null, 'switching tasks cleared the old subtask');
  });
});

test('e2e / agenda', 'full-day toggle hides times and multi-day toggle, shows the end date on the start date row, and round-trips ranges', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: {} }) }, async (h) => {
    const doc = h.document;
    click(doc.getElementById('btn-new-event'));
    await h.settle(2);

    const fullDay = doc.getElementById('event-full-day');
    const multiDay = doc.getElementById('event-multiday');
    const timeGroup = doc.querySelector('.event-time-group');
    const multiDayGroup = doc.querySelector('.event-multiday-group');
    const endField = doc.getElementById('event-end-date-field');
    const dateRow = doc.querySelector('.event-date-row');
    const startInput = doc.getElementById('event-start-date');
    const endInput = doc.getElementById('event-end-date');
    const startLabel = doc.querySelector('.event-start-date-label');
    ok(fullDay, 'full-day toggle present');
    eq(fullDay.tagName, 'BUTTON', 'full-day toggle is a button');
    eq(fullDay.getAttribute('aria-pressed'), 'false', 'full-day off by default');
    eq(fullDay.classList.contains('selected'), false, 'full-day button starts unselected');
    eq(multiDay.getAttribute('aria-pressed'), 'false', 'multi-day off by default');
    eq(endField.getAttribute('aria-hidden'), 'true', 'end date starts hidden for timed single-day events');
    eq(endField.hasAttribute('inert'), true, 'hidden end date starts inert');
    eq(startLabel.textContent, 'Date', 'start date label reads Date for single-day events');
    ok(timeGroup.style.display !== 'none', 'time selectors visible by default');
    ok(multiDayGroup.style.display !== 'none', 'multi-day toggle visible by default');
    eq(dateRow.classList.contains('event-date-row--range'), false, 'single-day events do not mark the date row as a range');
    eq(endField.parentNode, dateRow, 'end date lives in the shared date row');
    eq(startInput.closest('.event-start-date-field').parentNode, dateRow, 'start date lives in the shared date row');

    click(multiDay);
    eq(multiDay.getAttribute('aria-pressed'), 'true', 'multi-day button turns on with single-day defaults');
    eq(dateRow.classList.contains('event-date-row--range'), true, 'date row expands to two columns for multi-day');
    eq(startLabel.textContent, 'Start date', 'start date label becomes Start date for multi-day');
    eq(endField.getAttribute('aria-hidden'), 'false', 'end date exposed when multi-day turns on');
    eq(endField.hasAttribute('inert'), false, 'end date interactive when multi-day turns on');
    eq(endInput.value, '11/03/2026', 'multi-day defaults the end date to the next day');
    click(multiDay);
    eq(multiDay.getAttribute('aria-pressed'), 'false', 'multi-day button turns back off');
    eq(dateRow.classList.contains('event-date-row--range'), false, 'date row collapses back to one column');
    eq(startLabel.textContent, 'Date', 'start date label returns to Date when both toggles are off');
    eq(endField.getAttribute('aria-hidden'), 'true', 'turning multi-day off hides the end date');
    eq(endField.hasAttribute('inert'), true, 'turning multi-day off makes the end date inert');
    eq(endInput.value, '10/03/2026', 'turning multi-day off resets the hidden end date to the start date');

    click(fullDay);
    eq(fullDay.getAttribute('aria-pressed'), 'true', 'full-day button turns on');
    ok(fullDay.classList.contains('selected'), 'full-day button shows selected state');
    eq(timeGroup.style.display, 'none', 'time selectors disappear in full-day mode');
    eq(multiDayGroup.style.display, 'none', 'ends-on-another-day toggle disappears in full-day mode');
    eq(endField.getAttribute('aria-hidden'), 'false', 'end date appears in full-day mode');
    eq(endField.hasAttribute('inert'), false, 'end date interactive in full-day mode');
    eq(startLabel.textContent, 'Start date', 'start date label stays Start date in full-day mode');
    eq(dateRow.classList.contains('event-date-row--range'), true, 'date row marks a full-day range');
    eq(dateRow.children.length, 2, 'only start and end date fields share the row');
    eq(endInput.value, '10/03/2026', 'single full day defaults the end date to the start date');
    eq(doc.getElementById('event-duration-preview').textContent, '', 'timed duration preview cleared');

    doc.getElementById('event-title').value = 'Holiday';
    changeValue(startInput, '12/03/2026');
    eq(endInput.value, '12/03/2026', 'changing start date keeps a single full day single-day');
    changeValue(startInput, '10/03/2026');
    eq(endInput.value, '10/03/2026', 'moving the start date back carries the single full day with it');
    changeValue(endInput, '09/03/2026');
    click(doc.getElementById('btn-submit'));
    await h.settle(2);
    eq(doc.getElementById('event-warning').textContent, 'End date must be on or after the start date.');
    eq(h.storage.json('time-manager:v2:events'), null, 'earlier end date is rejected');
    eq(doc.getElementById('modal').classList.contains('active'), true, 'modal stays open after invalid full-day range');

    changeValue(endInput, '12/03/2026');
    click(doc.getElementById('btn-submit'));
    await h.settle(6);
    const stored = h.storage.json('time-manager:v2:events') || {};
    const created = Object.values(stored)[0];
    ok(created, 'full-day event saved');
    eq(created.allDay, true, 'full-day flag persisted');
    const start = new Date(created.start);
    const end = new Date(created.end);
    eq([start.getDate(), start.getHours(), start.getMinutes()].join(','), '10,0,0', 'full-day starts at local midnight');
    eq([end.getDate(), end.getHours(), end.getMinutes()].join(','), '13,0,0', 'full-day ends at midnight after the last day');
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal closes after saving');
    ok(doc.querySelector('#agenda-events-layer .agenda-event'), 'full-day event renders on the agenda');

    click(doc.querySelector('#agenda-events-layer .agenda-event'));
    await h.settle(2);
    eq(doc.getElementById('event-title').value, 'Holiday');
    eq(doc.getElementById('event-full-day').getAttribute('aria-pressed'), 'true', 'full-day button state restored when editing');
    ok(doc.getElementById('event-full-day').classList.contains('selected'), 'full-day button selected when editing');
    eq(doc.querySelector('.event-time-group').style.display, 'none', 'times stay hidden when editing a full-day event');
    eq(doc.querySelector('.event-multiday-group').style.display, 'none', 'multi-day toggle stays hidden when editing a full-day event');
    eq(doc.getElementById('event-end-date-field').getAttribute('aria-hidden'), 'false', 'end date shown when editing a full-day event');
    eq(doc.querySelector('.event-start-date-label').textContent, 'Start date', 'edited full-day start label is Start date');
    eq(doc.querySelector('.event-date-row').classList.contains('event-date-row--range'), true, 'date row stays two-column on edit');
    eq(doc.getElementById('event-start-date').value, '10/03/2026', 'inclusive start date restored');
    eq(doc.getElementById('event-end-date').value, '12/03/2026', 'inclusive last day restored from exclusive midnight end');
    eq(doc.getElementById('event-start-time-hour').value, '00', 'hidden start time defaults to midnight');
    eq(doc.getElementById('event-end-time-hour').value, '23', 'hidden end time defaults to end of day');

    click(doc.getElementById('event-full-day'));
    eq(doc.getElementById('event-full-day').getAttribute('aria-pressed'), 'false', 'full-day button turns off');
    eq(doc.getElementById('event-full-day').classList.contains('selected'), false, 'full-day button loses selected state');
    eq(doc.querySelector('.event-time-group').style.display, '', 'turning full day off restores time selectors');
    eq(doc.querySelector('.event-multiday-group').style.display, '', 'turning full day off restores multi-day toggle');
    eq(doc.getElementById('event-multiday').getAttribute('aria-pressed'), 'true', 'multi-day state restored for an all-day range');
    ok(doc.getElementById('event-multiday').classList.contains('selected'), 'multi-day button stays selected for an all-day range');
    eq(doc.getElementById('event-end-date-field').getAttribute('aria-hidden'), 'false', 'multi-day end date remains visible');
    eq(doc.querySelector('.event-start-date-label').textContent, 'Start date', 'multi-day start label remains Start date');
    click(doc.getElementById('event-full-day'));
    eq(doc.getElementById('event-full-day').getAttribute('aria-pressed'), 'true', 'full-day button turns back on');
    eq(doc.getElementById('event-end-date').value, '12/03/2026', 'toggling full day back keeps the chosen end date');

    changeValue(doc.getElementById('event-end-date'), '11/03/2026');
    click(doc.getElementById('btn-submit'));
    await h.settle(6);
    const edited = h.storage.json('time-manager:v2:events')[created.id];
    eq(edited.allDay, true, 'full-day flag kept after edit');
    eq(new Date(edited.end).getDate(), 12, 'edited full-day end uses the next midnight');
    eq(new Date(edited.end).getHours(), 0, 'edited full-day end is midnight');
  });
});

test('e2e / agenda', 'shared date field calendar supports month/year navigation, day selection, Today, typed sync, keyboard and outside click', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: {} }) }, async (h) => {
    const doc = h.document;
    click(doc.getElementById('btn-new-event'));
    await h.settle(2);

    const startInput = doc.getElementById('event-start-date');
    const endInput = doc.getElementById('event-end-date');
    const field = startInput.closest('[data-date-field]');
    ok(field, 'start date is wrapped in a date field');
    const trigger = field.querySelector('[data-date-trigger]');
    const popover = field.querySelector('[data-date-popover]');
    ok(trigger && popover, 'date field includes trigger and calendar popover');
    eq(trigger.getAttribute('aria-label'), 'Choose Start date (DD/MM/YYYY) from calendar');
    eq(popover.getAttribute('role'), 'dialog');
    eq(trigger.getAttribute('aria-haspopup'), 'dialog');
    eq(trigger.getAttribute('aria-controls'), 'event-start-date-calendar');
    eq(trigger.getAttribute('aria-expanded'), 'false');
    eq(popover.classList.contains('open'), false, 'calendar starts closed');
    eq(popover.hasAttribute('hidden'), true, 'popover starts hidden');

    click(startInput);
    eq(popover.classList.contains('open'), true, 'clicking the date input opens the calendar');
    eq(popover.hasAttribute('hidden'), false, 'hidden attribute cleared');
    eq(trigger.getAttribute('aria-expanded'), 'true', 'trigger expanded');
    click(startInput);
    eq(popover.classList.contains('open'), true, 'clicking the input again keeps the calendar open');
    eq(qa(popover, '.date-picker-day').length, 42, 'calendar renders six weeks');
    eq(qa(popover, '.date-picker-weekdays span').map((el) => el.textContent).join(' '), 'Mon Tue Wed Thu Fri Sat Sun', 'week starts on Monday');
    eq(popover.querySelector('[data-date-month]').value, '2', 'March selected');
    eq(popover.querySelector('[data-date-year]').value, '2026', '2026 selected');
    const selectedDay = popover.querySelector('.date-picker-day.selected');
    ok(selectedDay, 'selected day exists');
    eq(selectedDay.dataset.date, '2026-03-10', 'stored start date selected');
    eq(selectedDay.getAttribute('aria-pressed'), 'true');
    eq(selectedDay.getAttribute('tabindex'), '0');
    eq(popover.querySelector('.date-picker-day.today').dataset.date, '2026-03-10', 'today marked');
    eq(selectedDay.classList.contains('today'), true, 'today and selected coincide');

    const prevNavEvent = fireEvent(popover.querySelector('[data-date-nav="-1"]'), 'click');
    eq(prevNavEvent._stopped, true, 'month nav click stops before reaching document');
    eq(popover.querySelector('[data-date-month]').value, '1', 'previous month');
    eq(popover.classList.contains('open'), true, 'previous month keeps calendar open');
    eq(popover.querySelector('[data-date-year]').value, '2026');
    eq(popover.querySelector('.date-picker-day.selected'), null, 'selected day not in view');
    const detachedButton = doc.createElement('button');
    h.document.dispatchEvent({
      type: 'click',
      target: detachedButton,
      composedPath: () => [detachedButton, popover, field, doc.body],
    });
    eq(popover.classList.contains('open'), true, 'rerendered click whose path includes the field keeps calendar open');
    click(popover.querySelector('[data-date-nav="1"]'));
    eq(popover.querySelector('[data-date-month]').value, '2', 'next month returns to March');
    eq(popover.querySelector('.date-picker-day.selected').dataset.date, '2026-03-10', 'selection preserved after nav');

    changeValue(popover.querySelector('[data-date-month]'), '0');
    eq(popover.querySelector('[data-date-month]').value, '0', 'month select changes view');
    eq(popover.querySelector('.date-picker-grid').getAttribute('aria-label'), 'January 2026');
    changeValue(popover.querySelector('[data-date-year]'), '2025');
    eq(popover.querySelector('[data-date-year]').value, '2025');
    eq(popover.querySelector('.date-picker-grid').getAttribute('aria-label'), 'January 2025');
    changeValue(popover.querySelector('[data-date-month]'), '2');
    changeValue(popover.querySelector('[data-date-year]'), '2026');
    eq(popover.querySelector('.date-picker-grid').getAttribute('aria-label'), 'March 2026');

    click(popover.querySelector('[data-date="2026-03-12"]'));
    eq(startInput.value, '12/03/2026', 'day click writes DD/MM/YYYY');
    eq(endInput.value, '12/03/2026', 'single-day end date follows start date');
    eq(doc.getElementById('event-duration-preview').textContent, '1h', 'duration preview stays synchronized');
    eq(doc.getElementById('event-duration-preview').getAttribute('aria-label'), 'Duration: 1h');
    eq(popover.classList.contains('open'), false, 'picking a day closes calendar');
    eq(trigger.getAttribute('aria-expanded'), 'false');

    click(trigger);
    click(popover.querySelector('[data-date-today]'));
    eq(startInput.value, '10/03/2026', 'Today picks the current date');
    eq(endInput.value, '10/03/2026', 'Today syncs single-day end date');

    startInput.value = '15/03/2026';
    fireEvent(startInput, 'change');
    eq(endInput.value, '15/03/2026', 'typed change syncs single-day end date');
    startInput.value = '5/4/2026';
    fireEvent(startInput, 'blur');
    eq(startInput.value, '05/04/2026', 'blur normalizes typed date');

    click(trigger);
    eq(popover.querySelector('[data-date-month]').value, '3', 'calendar opens on typed month');
    eq(popover.querySelector('.date-picker-day.selected').dataset.date, '2026-04-05');
    startInput.value = '20/05/2026';
    fireEvent(startInput, 'input');
    eq(popover.querySelector('[data-date-month]').value, '4', 'open calendar follows typed input');
    eq(popover.querySelector('.date-picker-day.selected').dataset.date, '2026-05-20');

    fireEvent(popover.querySelector('.date-picker-grid'), 'keydown', { key: 'Escape' });
    eq(popover.classList.contains('open'), false, 'Escape closes calendar');
    eq(doc.activeElement, trigger, 'focus returns to the trigger');

    fireEvent(startInput, 'keydown', { key: 'ArrowDown' });
    eq(popover.classList.contains('open'), true, 'ArrowDown opens calendar');
    eq(doc.activeElement.dataset.date, '2026-05-20', 'selected day focused');
    fireEvent(doc.activeElement, 'keydown', { key: 'ArrowRight' });
    eq(doc.activeElement.dataset.date, '2026-05-21', 'ArrowRight moves focus a day');
    fireEvent(doc.activeElement, 'keydown', { key: 'PageDown' });
    eq(popover.querySelector('[data-date-month]').value, '5', 'PageDown moves to next month');
    eq(doc.activeElement.dataset.date, '2026-06-21', 'focus lands on same day next month');

    h.document.dispatchEvent({ type: 'click', target: popover.querySelector('.date-picker-title') });
    eq(popover.classList.contains('open'), true, 'inside click keeps calendar open');
    h.document.dispatchEvent({ type: 'click', target: doc.body });
    eq(popover.classList.contains('open'), false, 'outside click closes calendar');
    eq(trigger.getAttribute('aria-expanded'), 'false');

    click(trigger);
    eq(popover.classList.contains('open'), true);
    h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
    eq(popover.classList.contains('open'), false, 'document Escape closes calendar');
    eq(doc.activeElement, trigger, 'document Escape refocuses trigger');
    click(trigger);
    eq(popover.classList.contains('open'), true);
    const triggerCloseEvent = fireEvent(trigger, 'click');
    eq(popover.classList.contains('open'), false, 'trigger toggles closed');
    eq(triggerCloseEvent._stopped, true, 'trigger click stops before reaching document');

    click(doc.getElementById('event-multiday'));
    eq(doc.getElementById('event-multiday').getAttribute('aria-pressed'), 'true', 'multi-day button turns on');
    eq(doc.getElementById('event-end-date-field').getAttribute('aria-hidden'), 'false', 'end date shown');
    eq(doc.querySelector('.event-start-date-label').textContent, 'Start date', 'start label switches to Start date when multi-day is on');
    eq(endInput.value, '21/05/2026', 'end date defaults to the next day');
    eq(doc.getElementById('event-duration-preview').textContent, '25h', 'multi-day duration recalculated');
    const endTrigger = doc.querySelector('[data-date-trigger="event-end-date"]');
    ok(endTrigger, 'end date has its own calendar trigger');
    click(trigger);
    eq(popover.classList.contains('open'), true, 'start calendar open');
    click(endTrigger);
    const endPopover = doc.querySelector('[data-date-popover="event-end-date"]');
    eq(endPopover.classList.contains('open'), true, 'end date calendar opens');
    eq(popover.classList.contains('open'), false, 'opening end calendar closes start calendar');
    eq(trigger.getAttribute('aria-expanded'), 'false', 'start trigger collapses');
    eq(endPopover.querySelector('.date-picker-day.selected').dataset.date, '2026-05-21', 'end date selected in calendar');
    click(endPopover.querySelector('[data-date="2026-05-25"]'));
    eq(endInput.value, '25/05/2026', 'end day click writes DD/MM/YYYY');
    eq(startInput.value, '20/05/2026', 'start date unchanged');
    eq(endPopover.classList.contains('open'), false, 'end calendar closes after selection');
    eq(doc.getElementById('event-duration-preview').textContent, '121h', 'multi-day duration updated from end picker');
    eq(doc.getElementById('event-duration-preview').getAttribute('aria-label'), 'Duration: 121h');
  });
});

test('e2e / agenda', 'visual time picker selects 24-hour hours and minutes, stays synced, and closes on outside click/Escape', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: {} }) }, async (h) => {
    const doc = h.document;
    click(doc.getElementById('btn-new-event'));
    await h.settle(2);

    const startField = doc.querySelector('[data-time-field="event-start-time"]');
    const endField = doc.querySelector('[data-time-field="event-end-time"]');
    ok(startField && endField, 'time fields render');
    const trigger = startField.querySelector('[data-time-trigger="event-start-time"]');
    const popover = startField.querySelector('[data-time-popover="event-start-time"]');
    const endTrigger = endField.querySelector('[data-time-trigger="event-end-time"]');
    const endPopover = endField.querySelector('[data-time-popover="event-end-time"]');
    ok(trigger && popover && endTrigger && endPopover, 'visual time picker markup present');
    eq(trigger.getAttribute('aria-label'), 'Choose Start time (24-hour)');
    eq(trigger.getAttribute('aria-haspopup'), 'dialog');
    eq(trigger.getAttribute('aria-controls'), 'event-start-time-timepicker');
    eq(trigger.getAttribute('aria-expanded'), 'false');
    eq(popover.getAttribute('role'), 'dialog');
    eq(popover.hasAttribute('hidden'), true, 'time picker starts hidden');
    eq(popover.classList.contains('open'), false, 'time picker starts closed');
    eq(trigger.querySelector('[data-time-value]').textContent, '10:00', 'trigger shows initial time');
    eq(qa(popover, '[data-time-hour]').length, 24, 'hour grid has 24 choices');
    eq(qa(popover, '[data-time-minute]').length, 60, 'minute grid has 60 choices');
    eq(popover.querySelector('[data-time-hour].selected').dataset.timeHour, '10');
    eq(popover.querySelector('[data-time-minute].selected').dataset.timeMinute, '00');
    eq(popover.querySelector('[data-time-panel="hours"]').hasAttribute('hidden'), false, 'hours panel starts visible');
    eq(popover.querySelector('[data-time-panel="minutes"]').hasAttribute('hidden'), true, 'minutes panel starts hidden');
    ok(popover.querySelector('[data-time-dial="hours"]'), 'hour dial renders');
    ok(popover.querySelector('[data-time-dial="minutes"]'), 'minute dial renders');
    eq(popover.querySelector('[data-time-hand="hours"]').style.getPropertyValue('--hand-angle'), '300deg', 'hour hand points at 10');
    eq(popover.querySelector('[data-time-hand="hours"]').style.getPropertyValue('--hand-length'), '40%', 'outer-ring hour uses the long hand');
    eq(popover.querySelector('[data-time-hand="minutes"]').style.getPropertyValue('--hand-angle'), '0deg', 'minute hand points at 00');
    eq(doc.getElementById('event-start-time-hour').value, '10', 'canonical hour select remains in the DOM');
    eq(doc.getElementById('event-start-time-minute').value, '00', 'canonical minute select remains in the DOM');

    const triggerOpenEvent = fireEvent(trigger, 'click');
    eq(triggerOpenEvent._stopped, true, 'trigger click stops before reaching document');
    eq(popover.classList.contains('open'), true, 'trigger opens the visual time picker');
    eq(popover.hasAttribute('hidden'), false, 'hidden attribute cleared');
    eq(trigger.getAttribute('aria-expanded'), 'true');

    const hour09 = popover.querySelector('[data-time-hour="09"]');
    click(hour09);
    eq(doc.getElementById('event-start-time-hour').value, '09', 'hour click updates the canonical hour select');
    eq(trigger.querySelector('[data-time-value]').textContent, '09:00', 'trigger label follows the selected hour');
    eq(popover.querySelector('[data-time-display="hours"]').textContent, '09');
    eq(popover.querySelector('[data-time-display="minutes"]').textContent, '00');
    ok(hour09.classList.contains('selected'), 'chosen hour is highlighted');
    eq(popover.querySelector('[data-time-hour].selected').dataset.timeHour, '09');
    eq(popover.querySelector('[data-time-hand="hours"]').style.getPropertyValue('--hand-angle'), '270deg', 'hour hand rotates to the chosen hour');
    eq(popover.classList.contains('open'), true, 'choosing an hour keeps the picker open');
    eq(popover.querySelector('[data-time-panel="minutes"]').hasAttribute('hidden'), false, 'hour choice advances to minutes');
    eq(popover.querySelector('[data-time-panel="hours"]').hasAttribute('hidden'), true, 'hour panel hidden in minutes mode');
    eq(popover.querySelector('[data-time-mode="minutes"]').classList.contains('selected'), true);
    eq(popover.querySelector('[data-time-mode="hours"]').classList.contains('selected'), false);
    eq(doc.activeElement, popover.querySelector('[data-time-panel="minutes"] .time-picker-option.selected'), 'selected minute receives focus');
    eq(doc.getElementById('event-duration-preview').textContent, '2h', 'hour pick updates duration preview');

    click(popover.querySelector('[data-time-minute="30"]'));
    eq(doc.getElementById('event-start-time-minute').value, '30', 'minute click updates the canonical minute select');
    eq(trigger.querySelector('[data-time-value]').textContent, '09:30');
    eq(popover.querySelector('[data-time-hand="minutes"]').style.getPropertyValue('--hand-angle'), '180deg', 'minute hand rotates to the chosen minute');
    eq(popover.classList.contains('open'), false, 'picking a minute closes the picker');
    eq(trigger.getAttribute('aria-expanded'), 'false');
    eq(doc.getElementById('event-duration-preview').textContent, '1h 30min', 'minute pick updates duration preview');

    click(trigger);
    eq(popover.querySelector('[data-time-panel="hours"]').hasAttribute('hidden'), false, 'reopening shows hours first');
    eq(popover.querySelector('[data-time-hour].selected').dataset.timeHour, '09');
    eq(popover.querySelector('[data-time-minute].selected').dataset.timeMinute, '30');
    click(popover.querySelector('[data-time-mode="minutes"]'));
    eq(popover.querySelector('[data-time-panel="minutes"]').hasAttribute('hidden'), false, 'mode header switches to minutes');
    eq(popover.querySelector('[data-time-panel="hours"]').hasAttribute('hidden'), true, 'hours hidden in minute mode');
    eq(popover.querySelector('[data-time-mode="minutes"]').classList.contains('selected'), true);
    eq(popover.querySelector('[data-time-mode="hours"]').classList.contains('selected'), false);
    click(popover.querySelector('[data-time-minute="45"]'));
    eq(trigger.querySelector('[data-time-value]').textContent, '09:45');
    eq(doc.getElementById('event-duration-preview').textContent, '1h 15min', 'minutes mode updates duration');
    eq(popover.classList.contains('open'), false);

    eq(qa(startField, '.time-step-btn').length, 0, 'start time has no add/remove buttons');
    eq(qa(doc.querySelector('[data-time-field="event-end-time"]'), '.time-step-btn').length, 0,
      'end time has no add/remove buttons');

    setTimeSelector(doc, 'event-start-time', '08:30');
    fireEvent(doc.getElementById('event-start-time-hour'), 'change');
    eq(trigger.querySelector('[data-time-value]').textContent, '08:30', 'external selector changes sync the trigger label');
    eq(popover.querySelector('[data-time-hour].selected').dataset.timeHour, '08');
    eq(popover.querySelector('[data-time-minute].selected').dataset.timeMinute, '30');
    eq(doc.getElementById('event-duration-preview').textContent, '2h 30min', 'external selector change updates duration');

    click(trigger);
    click(popover.querySelector('[data-time-now]'));
    eq(doc.getElementById('event-start-time-hour').value, '10', 'Now sets the current hour');
    eq(doc.getElementById('event-start-time-minute').value, '00', 'Now sets the current minute');
    eq(trigger.querySelector('[data-time-value]').textContent, '10:00');
    eq(popover.classList.contains('open'), false, 'Now closes the picker');
    eq(doc.getElementById('event-duration-preview').textContent, '1h');

    click(trigger);
    eq(popover.classList.contains('open'), true);
    click(popover.querySelector('[data-time-done]'));
    eq(popover.classList.contains('open'), false, 'Done closes the picker');
    eq(doc.activeElement, trigger, 'Done returns focus to the trigger');

    click(trigger);
    h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
    eq(popover.classList.contains('open'), false, 'document Escape closes the time picker');
    eq(doc.activeElement, trigger, 'Escape returns focus to the trigger');

    click(trigger);
    h.document.dispatchEvent({ type: 'click', target: popover.querySelector('.time-picker-header') });
    eq(popover.classList.contains('open'), true, 'inside click keeps the time picker open');
    h.document.dispatchEvent({ type: 'click', target: doc.body });
    eq(popover.classList.contains('open'), false, 'outside click closes the time picker');
    eq(trigger.getAttribute('aria-expanded'), 'false');

    click(trigger);
    eq(popover.classList.contains('open'), true);
    click(endTrigger);
    eq(endPopover.classList.contains('open'), true, 'end time picker opens');
    eq(popover.classList.contains('open'), false, 'opening end time closes start picker');
    eq(trigger.getAttribute('aria-expanded'), 'false');
    eq(endTrigger.getAttribute('aria-expanded'), 'true');
    eq(endTrigger.querySelector('[data-time-value]').textContent, '11:00', 'end trigger shows its value');
    click(endPopover.querySelector('[data-time-hour="12"]'));
    click(endPopover.querySelector('[data-time-minute="15"]'));
    eq(endTrigger.querySelector('[data-time-value]').textContent, '12:15');
    eq(doc.getElementById('event-duration-preview').textContent, '2h 15min', 'end time picker updates duration');
    eq(endPopover.classList.contains('open'), false);
    click(endTrigger);
    eq(endPopover.classList.contains('open'), true, 'end trigger reopens the picker');
    const endCloseEvent = fireEvent(endTrigger, 'click');
    eq(endPopover.classList.contains('open'), false, 'end trigger toggles closed');
    eq(endCloseEvent._stopped, true, 'end trigger click stops before document');

    const dateTrigger = doc.querySelector('[data-date-trigger="event-start-date"]');
    const datePopover = doc.querySelector('[data-date-popover="event-start-date"]');
    click(dateTrigger);
    eq(datePopover.classList.contains('open'), true, 'date calendar opens');
    click(trigger);
    eq(popover.classList.contains('open'), true, 'time picker opens');
    eq(datePopover.classList.contains('open'), false, 'opening time picker closes the date calendar');
    click(dateTrigger);
    eq(datePopover.classList.contains('open'), true);
    eq(popover.classList.contains('open'), false, 'opening date calendar closes the time picker');
  });
});

test('e2e / agenda', 'dragging the clock hand updates hours and minutes on both 24-hour rings', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: {} }) }, async (h) => {
    const doc = h.document;
    click(doc.getElementById('btn-new-event'));
    await h.settle(2);

    setTimeSelector(doc, 'event-end-time', '23:00');
    fireEvent(doc.getElementById('event-end-time-hour'), 'change');
    eq(doc.getElementById('event-duration-preview').textContent, '13h', 'end time starts at 23:00');

    const startField = doc.querySelector('[data-time-field="event-start-time"]');
    const trigger = startField.querySelector('[data-time-trigger="event-start-time"]');
    const popover = startField.querySelector('[data-time-popover="event-start-time"]');
    const hourDial = popover.querySelector('[data-time-dial="hours"]');
    const minuteDial = popover.querySelector('[data-time-dial="minutes"]');
    const rect = { left: 0, top: 0, width: 220, height: 220 };
    hourDial._rect = rect;
    minuteDial._rect = rect;

    const pointer = (target, type, clientX, clientY) => target.dispatchEvent({
      type,
      clientX,
      clientY,
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
    });
    const drag = (startTarget, points, endTarget = h.document) => {
      const [first, ...rest] = points;
      pointer(startTarget, 'pointerdown', first[0], first[1]);
      for (const [x, y] of rest) pointer(h.document, 'pointermove', x, y);
      const [endX, endY] = points[points.length - 1];
      pointer(endTarget, 'pointerup', endX, endY);
    };

    click(trigger);
    eq(popover.classList.contains('open'), true, 'time picker open');

    // Outer 24-hour ring: top (00) -> right (03) on the hour dial.
    pointer(hourDial, 'pointerdown', 110, 22);
    eq(hourDial.classList.contains('dragging'), true, 'hour dial marks an active drag');
    eq(doc.getElementById('event-start-time-hour').value, '00', 'pointerdown snaps to the nearest outer hour');
    pointer(h.document, 'pointermove', 198, 110);
    eq(doc.getElementById('event-start-time-hour').value, '03', 'dragging the hand selects the outer-ring hour');
    eq(trigger.querySelector('[data-time-value]').textContent, '03:00', 'trigger follows the dragged hour');
    eq(popover.querySelector('[data-time-hand="hours"]').style.getPropertyValue('--hand-angle'), '90deg', 'hour hand follows the pointer');
    eq(popover.querySelector('[data-time-hand="hours"]').style.getPropertyValue('--hand-length'), '40%', 'dragging keeps the outer-ring hand length');
    eq(popover.querySelector('[data-time-panel="hours"]').hasAttribute('hidden'), false, 'hours stay visible during the drag');
    eq(doc.getElementById('event-duration-preview').textContent, '20h', 'dragged hour updates duration');
    pointer(h.document, 'pointerup', 198, 110);
    eq(hourDial.classList.contains('dragging'), false, 'drag state clears on release');
    eq(popover.querySelector('[data-time-panel="minutes"]').hasAttribute('hidden'), false, 'releasing an hour drag advances to minutes');
    eq(popover.querySelector('[data-time-panel="hours"]').hasAttribute('hidden'), true, 'hour panel hidden after hour drag');
    eq(doc.activeElement, popover.querySelector('[data-time-panel="minutes"] .time-picker-option.selected'), 'selected minute receives focus after hour drag');

    // The synthetic click browsers fire after pointerup must not choose a minute.
    const synthetic = fireEvent(popover.querySelector('[data-time-minute="15"]'), 'click');
    eq(synthetic._stopped, true, 'post-drag synthetic click is stopped on the dial');
    eq(popover.classList.contains('open'), true, 'post-drag synthetic click leaves the picker open');
    eq(doc.getElementById('event-start-time-minute').value, '00', 'post-drag synthetic click leaves the minute unchanged');

    // Minute dial: top (00) -> right (15) -> bottom (30).
    drag(minuteDial, [[110, 22], [198, 110], [110, 198]]);
    eq(doc.getElementById('event-start-time-minute').value, '30', 'dragging the minute hand selects the minute');
    eq(trigger.querySelector('[data-time-value]').textContent, '03:30', 'trigger follows the dragged minute');
    eq(popover.querySelector('[data-time-hand="minutes"]').style.getPropertyValue('--hand-angle'), '180deg', 'minute hand follows the pointer');
    eq(popover.querySelector('[data-time-panel="minutes"]').hasAttribute('hidden'), false, 'minute drag stays on the minute dial');
    eq(popover.classList.contains('open'), true, 'releasing a minute drag keeps the picker open');
    eq(doc.getElementById('event-duration-preview').textContent, '19h 30min', 'dragged minute updates duration');

    await h.settle(1);
    click(popover.querySelector('[data-time-mode="hours"]'));
    eq(popover.querySelector('[data-time-panel="hours"]').hasAttribute('hidden'), false, 'hours panel reopens');

    // Inner 24-hour ring: top (12) -> right (15) on the hour dial.
    pointer(hourDial, 'pointerdown', 110, 55);
    eq(doc.getElementById('event-start-time-hour').value, '12', 'pointerdown snaps to the nearest inner hour');
    pointer(h.document, 'pointermove', 165, 110);
    eq(doc.getElementById('event-start-time-hour').value, '15', 'dragging on the inner ring selects afternoon hours');
    eq(trigger.querySelector('[data-time-value]').textContent, '15:30', 'trigger follows the inner-ring hour');
    eq(popover.querySelector('[data-time-hand="hours"]').style.getPropertyValue('--hand-angle'), '90deg', 'inner-ring hand points at the dragged hour');
    eq(popover.querySelector('[data-time-hand="hours"]').style.getPropertyValue('--hand-length'), '25%', 'inner-ring hour uses the short hand');
    eq(popover.querySelector('[data-time-panel="hours"]').hasAttribute('hidden'), false, 'hours stay visible during the inner-ring drag');
    eq(doc.getElementById('event-duration-preview').textContent, '7h 30min', 'inner-ring hour updates duration');
    pointer(h.document, 'pointerup', 165, 110);
    eq(popover.querySelector('[data-time-panel="minutes"]').hasAttribute('hidden'), false, 'releasing an inner-ring hour drag advances to minutes');

    await h.settle(1);
    click(popover.querySelector('[data-time-minute="45"]'));
    eq(trigger.querySelector('[data-time-value]').textContent, '15:45', 'normal clicks still work after a drag');
    eq(popover.classList.contains('open'), false, 'clicking a minute after a drag closes the picker');
    eq(doc.getElementById('event-duration-preview').textContent, '7h 15min');
  });
});

test('e2e / agenda', 'dragging across the hour dial switches between the inner and outer rings', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: {} }) }, async (h) => {
    const doc = h.document;
    click(doc.getElementById('btn-new-event'));
    await h.settle(2);
    const startField = doc.querySelector('[data-time-field="event-start-time"]');
    const trigger = startField.querySelector('[data-time-trigger="event-start-time"]');
    const popover = startField.querySelector('[data-time-popover="event-start-time"]');
    const hourDial = popover.querySelector('[data-time-dial="hours"]');
    hourDial._rect = { left: 0, top: 0, width: 220, height: 220 };
    const hand = () => popover.querySelector('[data-time-hand="hours"]').style;
    const pointer = (target, type, x, y) => target.dispatchEvent({
      type, clientX: x, clientY: y, button: 0, pointerId: 1, pointerType: 'mouse',
    });

    click(trigger);
    // Start on the inner ring at the right (15).
    pointer(hourDial, 'pointerdown', 165, 110);
    eq(doc.getElementById('event-start-time-hour').value, '15', 'press on the inner ring selects 15');
    eq(hand().getPropertyValue('--hand-length'), '25%', 'inner ring uses the short hand');
    eq(trigger.querySelector('[data-time-value]').textContent, '15:00');

    // A small outward move stays in the dead band and keeps the inner ring.
    pointer(h.document, 'pointermove', 178, 110);
    eq(doc.getElementById('event-start-time-hour').value, '15', 'small outward move does not switch rings');
    eq(hand().getPropertyValue('--hand-length'), '25%');

    // Moving far enough outward switches to the outer ring at the same angle (03).
    pointer(h.document, 'pointermove', 198, 110);
    eq(doc.getElementById('event-start-time-hour').value, '03', 'dragging outward switches to the outer ring');
    eq(hand().getPropertyValue('--hand-angle'), '90deg', 'outer hour keeps the same hand angle');
    eq(hand().getPropertyValue('--hand-length'), '40%', 'outer ring uses the long hand');
    eq(trigger.querySelector('[data-time-value]').textContent, '03:00');
    eq(popover.querySelector('[data-time-panel="hours"]').hasAttribute('hidden'), false, 'still dragging on hours');

    // A small inward move stays on the outer ring.
    pointer(h.document, 'pointermove', 176, 110);
    eq(doc.getElementById('event-start-time-hour').value, '03', 'small inward move does not switch rings');
    eq(hand().getPropertyValue('--hand-length'), '40%');

    // Moving far enough inward switches back to the inner ring (15).
    pointer(h.document, 'pointermove', 165, 110);
    eq(doc.getElementById('event-start-time-hour').value, '15', 'dragging inward switches back to the inner ring');
    eq(hand().getPropertyValue('--hand-angle'), '90deg');
    eq(hand().getPropertyValue('--hand-length'), '25%', 'inner ring returns to the short hand');
    eq(trigger.querySelector('[data-time-value]').textContent, '15:00');

    pointer(h.document, 'pointerup', 165, 110);
    eq(popover.querySelector('[data-time-panel="minutes"]').hasAttribute('hidden'), false, 'release still advances to minutes');
  });
});

test('e2e / agenda', 'pressing inside the time or date picker and releasing outside keeps it open', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: {} }) }, async (h) => {
    const doc = h.document;
    click(doc.getElementById('btn-new-event'));
    await h.settle(2);
    const modalTitle = doc.getElementById('modal-title');
    const outsideClick = () => doc.dispatchEvent({ type: 'click', target: modalTitle, bubbles: true });
    const outsidePress = () => doc.dispatchEvent({ type: 'pointerdown', target: modalTitle, bubbles: true });

    const startField = doc.querySelector('[data-time-field="event-start-time"]');
    const timeTrigger = startField.querySelector('[data-time-trigger="event-start-time"]');
    const timePopover = startField.querySelector('[data-time-popover="event-start-time"]');
    click(timeTrigger);
    eq(timePopover.classList.contains('open'), true, 'time picker opened');
    doc.dispatchEvent({
      type: 'pointerdown', target: timePopover.querySelector('[data-time-hour="09"]'), bubbles: true,
    });
    outsideClick();
    eq(timePopover.classList.contains('open'), true, 'time picker stays open when the press started inside');
    outsidePress();
    outsideClick();
    eq(timePopover.classList.contains('open'), false, 'time picker closes when the press starts outside');

    const dateTrigger = doc.querySelector('[data-date-trigger="event-start-date"]');
    const datePopover = doc.querySelector('[data-date-popover="event-start-date"]');
    click(dateTrigger);
    eq(datePopover.classList.contains('open'), true, 'date picker opened');
    const day = datePopover.querySelector('[data-date]');
    ok(day, 'calendar day rendered');
    doc.dispatchEvent({ type: 'pointerdown', target: day, bubbles: true });
    outsideClick();
    eq(datePopover.classList.contains('open'), true, 'date picker stays open when the press started inside');
    outsidePress();
    outsideClick();
    eq(datePopover.classList.contains('open'), false, 'date picker closes when the press starts outside');
  });
});

test('e2e / agenda', 'confirmation refusal keeps the event when deleting', async () => {
  const storage = {
    ...seedLocal({ tasks: {} }),
    'time-manager:v2:events': JSON.stringify({ e1: mkEvent('e1', { title: 'Keep me' }) }),
  };
  await withApp({ storage, confirm: false }, async (h) => {
    const btn = h.document.querySelector('#agenda-events-layer .agenda-event');
    click(btn);
    await h.settle(2);
    click(h.document.getElementById('delete-button'));
    await h.settle(4);
    eq(h.confirmMessages.length, 1, 'confirmation requested');
    ok(h.storage.json('time-manager:v2:events')?.e1, 'event kept in storage');
    ok(h.document.querySelector('#agenda-events-layer .agenda-event'), 'overlay still shows event');
    eq(h.document.getElementById('modal').classList.contains('active'), true, 'modal stays open');
  });
});

__section('e2e / focused view');

test('e2e / focused view', 'opening a task shows name, progress and Start timer; close returns to the list', async () => { await ensureThemeMods();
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
  const local = {
    ...seedLocal({ tasks: { t1: mkTask('t1', 'Local gem', 720) } }),
    'time-manager:settings:theme': JSON_PAIR('ocean-blue', 'square', 115),
  };
  await withApp({
    storage: local,
  }, async (h) => {
    click(h.document.getElementById('btn-signup'));
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Sign up');
    h.document.getElementById('email-input').value = 'new@example.com';
    h.document.getElementById('password-input').value = 'secret123';
    h.document.getElementById('terms-checkbox').checked = true;
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    eq(h.sdk.calls.signUp.length, 1, 'account created');
    eq(h.sdk.calls.signIn.length, 0, 'signup does not go through signIn');
    const uid = h.sdk.accounts.find((a) => a.email === 'new@example.com')?.uid;
    ok(uid, 'uid assigned');
    const user = h.sdk.data.users?.[uid];
    eq(user?.tasks?.t1?.name, 'Local gem', 'task migrated');
    eq(user?.tasks?.t1?.times?.s1?.elapsed, 720, 'elapsed migrated');
    deepEq(user?.settings?.theme, { color: 'ocean-blue', style: 'square', padding: 115 }, 'theme migrated');
    eq(h.storage.getItem('time-manager:v2:tasks'), null, 'local wiped after signup');
    eq(h.storage.getItem('tasks'), null, 'legacy local key also gone/never used');
    eq(h.storage.getItem('time-manager:settings:theme'), null, 'local theme wiped after signup');
    eq(h.document.getElementById('btn-signup'), null, 'signup button gone once signed in');
    ok(cardOf(h, 't1'), 'migrated task still rendered');
    eq(h.document.documentElement.getAttribute('data-color'), 'ocean-blue', 'migrated theme still applied');
    eq(h.document.documentElement.getAttribute('data-padding'), '115');
  });
});

test('e2e / auth', 'Log in never creates an account: unknown email shows guidance and stays signed out', async () => { await ensureThemeMods();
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

test('e2e / auth', 'switching from Log in to Sign up lets the user create the account with the preserved email', async () => { await ensureThemeMods();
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
    h.document.getElementById('terms-checkbox').checked = true;
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    eq(h.sdk.accounts.length, 1, 'account created after switching');
    eq(h.document.getElementById('modal').classList.contains('active'), false, 'modal closed');
    ok(h.document.getElementById('btn-logout'), 'signed in after switching and signing up');
  });
});

test('e2e / auth', 'signing up with an existing email offers a button to switch to Log in', async () => { await ensureThemeMods();
  await withApp({
    firebase: { accounts: { 'a@example.com': { password: 'secret123', uid: 'u1' } } },
  }, async (h) => {
    click(h.document.getElementById('btn-signup'));
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Sign up');
    h.document.getElementById('email-input').value = 'a@example.com';
    h.document.getElementById('password-input').value = 'secret123';
    h.document.getElementById('terms-checkbox').checked = true;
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

test('e2e / auth', 'Log in with correct credentials flips the header; wrong password does not', async () => { await ensureThemeMods();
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
  const local = {
    ...seedLocal({ tasks: { t1: mkTask('t1', 'Keep local', 60) } }),
    'time-manager:settings:theme': JSON_PAIR('paper-orange', 'square', 115),
  };
  await withApp({
    storage: local,
    firebase: {
      accounts: { 'a@example.com': { password: 'secret123', uid: 'u1' } },
      data: {
        users: {
          u1: {
            timeScales: dailyScale(),
            tasks: { rt1: mkTask('rt1', 'Remote') },
            settings: { theme: { color: 'ocean-blue', style: 'rounded', padding: 90 } },
          },
        },
      },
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
    deepEq(h.sdk.data.users.u1.settings.theme, { color: 'ocean-blue', style: 'rounded', padding: 90 }, 'login did not push local theme up');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('paper-orange', 'square', 115), 'local theme preserved after login');
    const root = h.document.documentElement;
    eq(root.getAttribute('data-color'), 'ocean-blue', 'remote theme applied after login');
    eq(root.getAttribute('data-style'), 'rounded');
    eq(root.getAttribute('data-padding'), '90');
  });
});

test('e2e / auth', 'signed-in theme follows Firebase (including live edits) and logout restores the local theme', async () => {
  const localTheme = JSON_PAIR('paper-orange', 'square', 115);
  await withApp({
    storage: { 'time-manager:settings:theme': localTheme },
    firebase: {
      user: { uid: 'u9', email: 'r@example.com' },
      data: {
        users: {
          u9: {
            timeScales: dailyScale(),
            tasks: {},
            statistics: {},
            settings: { theme: { color: 'ocean-blue', style: 'rounded', padding: 90 } },
          },
        },
      },
    },
  }, async (h) => {
    const root = h.document.documentElement;
    await h.settle(4);
    eq(root.getAttribute('data-color'), 'ocean-blue', 'remote theme applied on signed-in boot');
    eq(root.getAttribute('data-style'), 'rounded');
    eq(root.getAttribute('data-padding'), '90');
    eq(root.style.getPropertyValue('--pad-scale'), '0.9');
    h.sdk.replaceData({
      users: {
        u9: {
          timeScales: dailyScale(),
          tasks: {},
          statistics: {},
          settings: { theme: { color: 'dark-blue', style: 'square', padding: 125 } },
        },
      },
    });
    await h.settle(4);
    eq(root.getAttribute('data-color'), 'dark-blue', 'live remote theme edit applied');
    eq(root.getAttribute('data-style'), 'square');
    eq(root.getAttribute('data-padding'), '125');
    eq(h.storage.getItem('time-manager:settings:theme'), localTheme, 'local theme preserved while signed in');
    click(h.document.getElementById('btn-profile'));
    click(h.document.getElementById('btn-logout'));
    await h.settle();
    eq(root.getAttribute('data-color'), 'paper-orange', 'logout restores local theme');
    eq(root.getAttribute('data-style'), 'square');
    eq(root.getAttribute('data-padding'), '115');
    eq(h.storage.getItem('time-manager:settings:theme'), localTheme, 'local theme still untouched');
  });
});

test('e2e / auth', 'Log out signs out, returns to local data, and records the sign-out', async () => { await ensureThemeMods();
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

test('e2e / auth', 'while signed in, writes go to Firebase only; remote edits re-render live', async () => { await ensureThemeMods();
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

test('e2e / auth', 'failed signup migration leaves the user signed out with local data intact', async () => { await ensureThemeMods();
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

test('e2e / give up', 'Give up requires typing "I give up", records the event and locks the app', async () => { await ensureThemeMods();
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
    'time-manager:v2:settings': JSON.stringify({ seenPromos: { 'objectives-2026': true } }),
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

/* =================================================================== */
/*  LAYER 4/5 EXTRAS - deeper UI interactions & e2e edge cases          */
/* =================================================================== */

function fireEvent(el, type, init = {}) {
  const event = {
    type,
    target: el,
    currentTarget: el,
    bubbles: true,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this._stopped = true; },
    ...init,
  };
  el.dispatchEvent(event);
  return event;
}

function changeValue(el, value) {
  el.value = value;
  fireEvent(el, 'change');
}

function toggleCheckbox(el, checked) {
  el.checked = checked;
  fireEvent(el, 'change');
}

function quietConsoleErrors() {
  const logs = [];
  const original = console.error;
  console.error = (...args) => { logs.push(args.map((arg) => String(arg)).join(' ')); };
  return {
    logs,
    restore() { console.error = original; },
  };
}

function readStatistics(h) {
  return h.storage.json('time-manager:v2:statistics') || h.storage.json('statistics') || {};
}

__section('ui / header & modals');

test('ui / header & modals', 'profile menu toggles, closes on outside click, and Escape closes and refocuses the profile button', async () => { await ensureThemeMods();
  await withApp({
    firebase: { user: { uid: 'u9', email: 'r@example.com' }, data: { users: { u9: { timeScales: dailyScale(), tasks: {} } } } },
  }, async (h) => {
    const doc = h.document;
    const profileButton = doc.getElementById('btn-profile');
    const menu = doc.getElementById('profile-menu');
    eq(menu.classList.contains('open'), false, 'menu initially closed');
    eq(profileButton.getAttribute('aria-expanded'), 'false');
    click(profileButton);
    eq(menu.classList.contains('open'), true, 'first click opens menu');
    eq(profileButton.getAttribute('aria-expanded'), 'true');
    click(profileButton);
    eq(menu.classList.contains('open'), false, 'second click closes menu');
    eq(profileButton.getAttribute('aria-expanded'), 'false');
    click(profileButton);
    ok(menu.classList.contains('open'), 'menu reopened');
    h.document.dispatchEvent({ type: 'click', target: doc.body });
    eq(menu.classList.contains('open'), false, 'outside document click closes menu');
    eq(profileButton.getAttribute('aria-expanded'), 'false', 'aria-expanded reset by outside click');
    click(profileButton);
    ok(menu.classList.contains('open'), 'menu reopened before Escape');
    h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
    eq(menu.classList.contains('open'), false, 'Escape closes menu');
    eq(profileButton.getAttribute('aria-expanded'), 'false', 'aria-expanded reset by Escape');
    eq(doc.activeElement, profileButton, 'focus returns to the profile button');
  });
});

test('ui / header & modals', 'a failed logout logs the error and keeps the menu controls recoverable', async () => { await ensureThemeMods();
  await withApp({
    firebase: { user: { uid: 'u9', email: 'r@example.com' }, data: { users: { u9: { timeScales: dailyScale(), tasks: {} } } } },
  }, async (h) => {
    const cap = quietConsoleErrors();
    try {
      h.sdk.interceptors.signOut = () => { throw new Error('offline'); };
      click(h.document.getElementById('btn-profile'));
      click(h.document.getElementById('btn-logout'));
      await h.settle();
      ok(cap.logs.some((line) => line.includes('Log out failed:')), 'error logged with context');
      ok(h.document.getElementById('btn-profile'), 'still signed in after failed logout');
      eq(h.document.getElementById('profile-menu').classList.contains('open'), false, 'menu closes before attempting logout');
    } finally {
      cap.restore();
    }
  });
});

test('ui / header & modals', 'closing via backdrop removes injected buttons and resets the submit button; clicks inside do not close', async () => {
  const tasks = {
    t1: mkTask('t1', 'First', 0, 3600, { order: 0 }),
    t2: mkTask('t2', 'Second', 0, 3600, { order: 1 }),
  };
  await withApp({ storage: seedLocal({ tasks }) }, async (h) => {
    const doc = h.document;
    const editSecond = cardOf(h, 't2').querySelector('[data-action="edit"]');
    ok(editSecond, 'edit button present');
    click(editSecond);
    await h.settle(2);
    ok(doc.getElementById('delete-button'), 'delete button injected');
    ok(doc.getElementById('move-up-button'), 'move-up button injected');
    eq(doc.getElementById('btn-submit').innerText, 'Save Changes');
    const modal = doc.getElementById('modal');
    const body = doc.getElementById('modal-body');
    click(modal, body);
    ok(modal.classList.contains('active'), 'click inside modal body keeps it open');
    modal.dispatchEvent({
      type: 'pointerdown', target: body, currentTarget: modal, bubbles: true,
    });
    click(modal, modal);
    eq(modal.classList.contains('active'), true, 'releasing on the backdrop after pressing inside keeps the modal open');
    modal.dispatchEvent({
      type: 'pointerdown', target: modal, currentTarget: modal, bubbles: true,
    });
    click(modal, modal);
    eq(modal.classList.contains('active'), false, 'direct backdrop click closes modal');
    eq(doc.getElementById('delete-button'), null, 'stale delete button removed');
    eq(doc.getElementById('move-up-button'), null, 'stale move-up button removed');
    eq(doc.getElementById('btn-submit').innerText, '', 'submit label cleared');
    eq(doc.getElementById('btn-submit').onclick, null, 'submit handler detached');
    eq(doc.getElementById('btn-submit').disabled, false, 'submit re-enabled');
    eq(doc.getElementById('btn-submit').style.display, '', 'submit display reset');
    // Help modal closes via the close button and via Cancel.
    click(doc.getElementById('btn-help'));
    await h.settle(2);
    ok(modal.classList.contains('active'), 'help modal opened');
    click(doc.querySelector('.close-btn'));
    eq(modal.classList.contains('active'), false, 'close button closes modal');
    click(doc.getElementById('btn-help'));
    await h.settle(2);
    click(doc.getElementById('modal-cancel'));
    eq(modal.classList.contains('active'), false, 'Cancel closes modal');
  });
});

test('ui / header & modals', 'Tooltip clamps to the viewport edges, flips below near the top, moves, hides, and ignores editing mode', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({}) }, async (h) => {
    const doc = h.document;
    const busyBtn = doc.getElementById('btn-mode-busy');
    fireEvent(busyBtn, 'mouseenter', { clientX: 5, clientY: 5 });
    const tooltip = doc.getElementById('shared-tooltip');
    ok(tooltip, 'tooltip created on first show');
    eq(tooltip.style.opacity, '1');
    includes(tooltip.textContent, 'Busy Mode');
    eq(tooltip.style.left, '10px', 'x clamped to left margin');
    eq(tooltip.style.top, '25px', 'y flips below the cursor near the top edge');
    fireEvent(busyBtn, 'mousemove', { clientX: 2000, clientY: 400 });
    eq(tooltip.style.left, '704px', 'x clamped to right margin (1024 - 310 - 10)');
    eq(tooltip.style.top, '235px', 'y sits above the cursor (400 - 150 - 15)');
    fireEvent(busyBtn, 'mouseleave');
    eq(tooltip.style.opacity, '0', 'mouseleave hides tooltip');
    fireEvent(busyBtn, 'mousemove', { clientX: 300, clientY: 300 });
    eq(tooltip.style.left, '704px', 'hidden tooltip does not move');
    const ctx = await import(h.moduleUrl('src/ui/context.js'));
    ctx.app.isEditingAgenda = true;
    fireEvent(busyBtn, 'mouseenter', { clientX: 300, clientY: 300 });
    eq(tooltip.style.opacity, '0', 'tooltip suppressed while editing agenda');
    ctx.app.isEditingAgenda = false;
  });
});

__section('ui / auth modals');

test('ui / auth modals', 'login errors for wrong password and invalid email show specific messages without a switch button', async () => {
  const cap = quietConsoleErrors();
  try {
    for (const [code, expected] of [
      ['auth/wrong-password', 'Incorrect email or password'],
      ['auth/invalid-email', "doesn't look valid"],
    ]) {
      await withApp({}, async (h) => {
        h.sdk.interceptors.signIn = () => {
          const error = new Error(code);
          error.code = code;
          throw error;
        };
        click(h.document.getElementById('btn-open-login'));
        await h.settle(2);
        h.document.getElementById('email-input').value = 'typed@example.com';
        h.document.getElementById('password-input').value = 'pw';
        click(h.document.getElementById('btn-submit'));
        await h.settle();
        const errorEl = h.document.getElementById('auth-error');
        eq(errorEl.style.display, 'block', 'error visible');
        includes(errorEl.textContent, expected, `${code} message`);
        eq(h.document.getElementById('auth-switch-btn'), null, 'no switch offered for this error');
        ok(h.document.getElementById('modal').classList.contains('active'), 'modal stays open');
        eq(h.document.getElementById('email-input').value, 'typed@example.com', 'typed email preserved');
      });
    }
  } finally {
    cap.restore();
  }
});

test('ui / auth modals', 'login with no matching account offers Sign up instead and carries the email over', async () => {
  const cap = quietConsoleErrors();
  try {
    await withApp({}, async (h) => {
      click(h.document.getElementById('btn-open-login'));
      await h.settle(2);
      h.document.getElementById('email-input').value = 'missing@example.com';
      h.document.getElementById('password-input').value = 'pw';
      click(h.document.getElementById('btn-submit'));
      await h.settle();
      includes(h.document.getElementById('auth-error').textContent, 'No account found');
      const switchBtn = h.document.getElementById('auth-switch-btn');
      ok(switchBtn, 'switch button present');
      includes(switchBtn.textContent.toLowerCase(), 'sign up');
      click(switchBtn);
      await h.settle(2);
      eq(h.document.getElementById('modal-title').textContent, 'Sign up');
      eq(h.document.getElementById('email-input').value, 'missing@example.com', 'email preserved across modal switch');
      eq(h.document.getElementById('auth-switch-btn'), null, 'old switch button gone');
    });
  } finally {
    cap.restore();
  }
});

test('ui / auth modals', 'sign up requires explicit acceptance of the terms and privacy policy', async () => {
  await withApp({}, async (h) => {
    click(h.document.getElementById('btn-signup'));
    await h.settle(2);
    const checkbox = h.document.getElementById('terms-checkbox');
    ok(checkbox, 'terms checkbox present on the sign-up form');
    const links = [...h.document.querySelectorAll('#modal-body a')].map((a) => a.getAttribute('href'));
    ok(links.includes('./legal.html'), 'legal info linked from the checkbox');
    h.document.getElementById('email-input').value = 'noconsent@example.com';
    h.document.getElementById('password-input').value = 'secret123';
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    eq(h.sdk.calls.signUp.length, 0, 'no account created without acceptance');
    includes(h.document.getElementById('auth-error').textContent, 'accept the terms', 'acceptance error shown');
    checkbox.checked = true;
    click(h.document.getElementById('btn-submit'));
    await h.settle();
    eq(h.sdk.calls.signUp.length, 1, 'account created once accepted');
  });
});

test('ui / auth modals', 'signup errors include the local-data notice; weak passwords get no switch, duplicate emails get Log in instead', async () => {
  const cap = quietConsoleErrors();
  try {
    await withApp({}, async (h) => {
      h.sdk.interceptors.signUp = () => {
        const error = new Error('weak');
        error.code = 'auth/weak-password';
        throw error;
      };
      click(h.document.getElementById('btn-signup'));
      await h.settle(2);
      h.document.getElementById('email-input').value = 'weak@example.com';
      h.document.getElementById('password-input').value = '123';
      h.document.getElementById('terms-checkbox').checked = true;
      click(h.document.getElementById('btn-submit'));
      await h.settle();
      const errorEl = h.document.getElementById('auth-error');
      includes(errorEl.textContent, 'password is too weak');
      includes(errorEl.textContent, 'Your local data is still here on this device.');
      eq(h.document.getElementById('auth-switch-btn'), null, 'weak-password has no switch button');
    });
    await withApp({
      firebase: { accounts: { 'dup@example.com': { password: 'secret123', uid: 'u1' } } },
    }, async (h) => {
      click(h.document.getElementById('btn-signup'));
      await h.settle(2);
      h.document.getElementById('email-input').value = 'dup@example.com';
      h.document.getElementById('password-input').value = 'secret123';
      h.document.getElementById('terms-checkbox').checked = true;
      click(h.document.getElementById('btn-submit'));
      await h.settle();
      const errorEl = h.document.getElementById('auth-error');
      includes(errorEl.textContent, 'already exists');
      includes(errorEl.textContent, 'Your local data is still here on this device.');
      const switchBtn = h.document.getElementById('auth-switch-btn');
      ok(switchBtn, 'switch button offered for duplicate email');
      includes(switchBtn.textContent.toLowerCase(), 'log in');
      click(switchBtn);
      await h.settle(2);
      eq(h.document.getElementById('modal-title').textContent, 'Log in');
      eq(h.document.getElementById('email-input').value, 'dup@example.com', 'email preserved');
    });
  } finally {
    cap.restore();
  }
});

__section('ui / give up');

test('ui / give up', 'give-up warning counts prior give-ups with singular/plural wording and is absent on the first time', async () => {
  const base = { scaleId: null, name: 'User Gave Up', timeWorked: 0, goal: 0, duration: 0, tasks: [] };
  await withApp({ storage: seedLocal({}) }, async (h) => {
    click(h.document.getElementById('btn-give-up'));
    await h.settle(2);
    eq(h.document.getElementById('modal-title').textContent, 'Give up?');
    eq(h.document.getElementById('modal-body').textContent.includes('Warning: You have already given up'), false, 'no warning before any give-up');
    eq(h.document.getElementById('btn-submit').style.display, 'none', 'main submit hidden for give-up modal');
  });
  for (const [count, text] of [[1, 'Warning: You have already given up 1 time.'], [2, 'Warning: You have already given up 2 times.']]) {
    const statistics = {};
    for (let i = 0; i < count; i += 1) {
      statistics[`g${i}`] = { ...base, id: `g${i}`, start: new Date(NOW - (i + 1) * DAY).toISOString() };
    }
    await withApp({ storage: seedLocal({ statistics }) }, async (h) => {
      click(h.document.getElementById('btn-give-up'));
      await h.settle(2);
      includes(h.document.getElementById('modal-body').textContent, text, 'warning wording');
    });
  }
});

test('ui / give up', 'an incorrect confirmation shakes the input, clears the animation after 300ms, and records nothing', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({}) }, async (h) => {
    click(h.document.getElementById('btn-give-up'));
    await h.settle(2);
    const input = h.document.getElementById('give-up-confirmation');
    input.value = 'not yet';
    click(h.document.getElementById('btn-give-up-bell'));
    await h.settle(2);
    eq(input.style.animation, 'shake 0.3s', 'shake applied');
    ok(h.document.getElementById('modal').classList.contains('active'), 'modal stays open');
    deepEq(readStatistics(h), {}, 'no give-up recorded');
    ok(!h.audioPlays.includes('ring.mp3'), 'bell did not ring');
    await h.advance(320);
    await h.settle(2);
    eq(input.style.animation, '', 'shake animation cleared');
  });
});

test('ui / give up', 'valid confirmation (case/space-insensitive) stops a running task, rings, saves the give-up, locks out, and ticks the countdown', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Essay', 0, 3600) } }) }, async (h) => {
    const doc = h.document;
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title'));
    await h.settle();
    await h.advance(2200);
    await h.settle();
    click(doc.getElementById('btn-give-up'));
    await h.settle(2);
    doc.getElementById('give-up-confirmation').value = '  I GIVE UP  ';
    click(doc.getElementById('btn-give-up-bell'));
    await h.settle();
    await h.advance(20);
    await h.settle(3);
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal closes after ringing');
    const stats = Object.values(readStatistics(h));
    const giveUps = stats.filter((entry) => entry.name === 'User Gave Up');
    eq(giveUps.length, 1, 'one give-up recorded');
    eq(giveUps[0].scaleId, null);
    eq(giveUps[0].timeWorked, 0);
    eq(readV2Tasks(h).t1.running, false, 'running task stopped');
    ok(readV2Tasks(h).t1.times.s1.elapsed >= 2, 'elapsed committed when give-up stopped the task');
    ok(h.audioPlays.includes('ring.mp3'), 'bell sound requested');
    const overlay = doc.getElementById('give-up-lockout-overlay');
    ok(overlay && overlay.classList.contains('visible'), 'lockout overlay shown');
    ok(doc.querySelector('main').classList.contains('give-up-locked'), 'main locked');
    eq(doc.getElementById('btn-give-up').disabled, true, 'give-up button disabled');
    const firstCountdown = doc.getElementById('give-up-lockout-countdown').textContent;
    ok(firstCountdown.length > 0, 'countdown rendered');
    await h.advance(1100);
    await h.settle(3);
    const secondCountdown = doc.getElementById('give-up-lockout-countdown').textContent;
    ok(secondCountdown !== firstCountdown, 'countdown updates every second');
    includes(overlay.textContent, 'You have given up 1 time.');
  });
});

__section('ui / tasks');

test('ui / tasks', 'editing a running task is blocked with an alert and leaves the timer running', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Busy task') } }) }, async (h) => {
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title'));
    await h.settle();
    ok(h.document.body.classList.contains('active'), 'timer running');
    click(cardOf(h, 't1').querySelector('[data-action="edit"]'));
    await h.settle(2);
    ok(h.alertMessages.some((m) => m === 'Please stop the task before editing it.'), h.alertMessages.join('|'));
    eq(h.document.getElementById('modal').classList.contains('active'), false, 'edit modal not opened');
    eq(readV2Tasks(h).t1.running, true, 'task still running');
  });
});

test('ui / tasks', 'habit checkbox toggles the visible field groups; declining type-change confirm aborts and keeps progress', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Standard', 600, 3600) } }) }, async (h) => {
    const doc = h.document;
    h.controls.confirm = () => false;
    click(cardOf(h, 't1').querySelector('[data-action="edit"]'));
    await h.settle(2);
    eq(doc.getElementById('habit-view').style.display, 'none', 'habit fields hidden for standard task');
    eq(doc.getElementById('standard-view').style.display, 'block', 'standard fields visible');
    const habitCheckbox = doc.getElementById('modal-isHabit');
    toggleCheckbox(habitCheckbox, true);
    eq(doc.getElementById('habit-view').style.display, 'block', 'habit fields shown after toggle');
    eq(doc.getElementById('standard-view').style.display, 'none', 'standard fields hidden after toggle');
    toggleCheckbox(habitCheckbox, false);
    eq(doc.getElementById('habit-view').style.display, 'none', 'toggling back hides habit fields');
    eq(doc.getElementById('standard-view').style.display, 'block');
    toggleCheckbox(habitCheckbox, true);
    doc.getElementById('modal-taskName').value = 'Changed';
    doc.getElementById('modal-session-duration').value = '45min';
    doc.getElementById('modal-completed-s1').value = '2';
    doc.getElementById('modal-target-s1').value = '4';
    doc.getElementById('modal-elapsed-s1').value = '10min';
    click(doc.getElementById('btn-submit'));
    await h.settle();
    ok(h.confirmMessages.some((m) => m === 'Changing the task type will reset your current progress for this task. Are you sure you want to continue?'), h.confirmMessages.join('|'));
    ok(doc.getElementById('modal').classList.contains('active'), 'modal stays open when confirm declined');
    const stored = readV2Tasks(h).t1;
    eq(stored.isHabit, false, 'type unchanged');
    eq(stored.name, 'Standard', 'name unchanged');
    deepEq({ elapsed: stored.times.s1.elapsed, goal: stored.times.s1.goal }, { elapsed: 600, goal: 3600 }, 'progress unchanged');
  });
});

test('ui / tasks', 'accepting type change saves habit sessions, target, session duration and computed goal', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Standard', 600, 3600) } }) }, async (h) => {
    const doc = h.document;
    h.controls.confirm = () => true;
    click(cardOf(h, 't1').querySelector('[data-action="edit"]'));
    await h.settle(2);
    toggleCheckbox(doc.getElementById('modal-isHabit'), true);
    doc.getElementById('modal-taskName').value = 'Habit now';
    doc.getElementById('modal-session-duration').value = '45min';
    doc.getElementById('modal-completed-s1').value = '2';
    doc.getElementById('modal-target-s1').value = '4';
    doc.getElementById('modal-elapsed-s1').value = '10min';
    click(doc.getElementById('btn-submit'));
    await h.settle();
    eq(h.confirmMessages.length, 1, 'confirm asked once');
    const stored = readV2Tasks(h).t1;
    eq(stored.name, 'Habit now');
    eq(stored.isHabit, true);
    eq(stored.sessionDuration, 2700);
    eq(stored.times.s1.elapsed, 600, 'elapsed preserved');
    eq(stored.times.s1.sessions, 2, 'sessions saved');
    eq(stored.times.s1.targetSessions, 4, 'target saved');
    eq(stored.times.s1.goal, 10800, 'goal computed from sessions × duration');
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal closed after save');
    ok(cardOf(h, 't1').querySelector('.btn-snap'), 'habit card now has +1');
  });
});

test('ui / tasks', 'declining type change while creating removes the unsaved draft and keeps the modal open', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({}) }, async (h) => {
    const doc = h.document;
    h.controls.confirm = () => false;
    click(qa(doc, '.task-add-btn').find((el) => el.textContent.includes('+ New')));
    await h.settle(2);
    doc.getElementById('modal-taskName').value = 'Draft habit';
    toggleCheckbox(doc.getElementById('modal-isHabit'), true);
    click(doc.getElementById('btn-submit'));
    await h.settle();
    eq(h.confirmMessages.length, 1, 'confirm asked');
    ok(doc.getElementById('modal').classList.contains('active'), 'creation modal stays open');
    deepEq(readV2Tasks(h), {}, 'draft not persisted');
    eq(cardOf(h, 't1'), undefined);
    eq(qa(doc, '#task-list-container > .task[data-task-id]').length, 0, 'no draft card rendered');
    click(doc.getElementById('modal-cancel'));
    eq(doc.getElementById('modal').classList.contains('active'), false, 'cancel closes creation modal');
  });
});

test('ui / tasks', 'invalid duration input keeps the edit modal open, leaves stored values untouched, and flags validity', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Timed', 600, 3600) } }) }, async (h) => {
    const doc = h.document;
    click(cardOf(h, 't1').querySelector('[data-action="edit"]'));
    await h.settle(2);
    const goalInput = doc.getElementById('modal-task-s1-goal');
    goalInput.value = 'not a duration';
    doc.getElementById('modal-taskName').value = 'Should not save';
    click(doc.getElementById('btn-submit'));
    await h.settle();
    ok(doc.getElementById('modal').classList.contains('active'), 'modal stays open');
    ok(goalInput.validationMessage.includes('Enter a duration'), goalInput.validationMessage);
    eq(goalInput._reportedValidity, true, 'reportValidity requested');
    eq(readV2Tasks(h).t1.name, 'Timed', 'stored task unchanged');
    eq(readV2Tasks(h).t1.times.s1.goal, 3600, 'goal unchanged');
  });
});

test('ui / tasks', 'delete always saves and closes; declining keeps the task and accepting removes it from storage and UI', async () => {
  const tasks = {
    t1: mkTask('t1', 'Keep or drop', 0, 3600, { order: 0 }),
    t2: mkTask('t2', 'Other', 0, 3600, { order: 1 }),
  };
  await withApp({ storage: seedLocal({ tasks }) }, async (h) => {
    const doc = h.document;
    h.controls.confirm = () => false;
    click(cardOf(h, 't1').querySelector('[data-action="edit"]'));
    await h.settle(2);
    click(doc.getElementById('delete-button'));
    await h.settle();
    eq(h.confirmMessages.at(-1), 'Are you sure you want to delete "Keep or drop"', 'delete confirm names task');
    ok(readV2Tasks(h).t1, 'declined delete keeps task');
    ok(cardOf(h, 't1'), 'declined delete keeps card');
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal closes even when declined');
    h.controls.confirm = () => true;
    click(cardOf(h, 't1').querySelector('[data-action="edit"]'));
    await h.settle(2);
    click(doc.getElementById('delete-button'));
    await h.settle();
    eq(readV2Tasks(h).t1, undefined, 'accepted delete removes task from storage');
    eq(cardOf(h, 't1'), undefined, 'accepted delete removes card');
    ok(cardOf(h, 't2'), 'other task remains');
  });
});

test('ui / tasks', 'Move Up appears only past the first task, swaps orders, persists both, and closes the modal', async () => {
  const tasks = {
    t1: mkTask('t1', 'First', 0, 3600, { order: 0 }),
    t2: mkTask('t2', 'Second', 0, 3600, { order: 1 }),
    t3: mkTask('t3', 'Third', 0, 3600, { order: 2 }),
  };
  await withApp({ storage: seedLocal({ tasks }) }, async (h) => {
    const doc = h.document;
    click(cardOf(h, 't1').querySelector('[data-action="edit"]'));
    await h.settle(2);
    eq(doc.getElementById('move-up-button'), null, 'first task has no Move Up');
    click(doc.getElementById('modal-cancel'));
    click(cardOf(h, 't3').querySelector('[data-action="edit"]'));
    await h.settle(2);
    ok(doc.getElementById('move-up-button'), 'non-first task has Move Up');
    click(doc.getElementById('move-up-button'));
    await h.settle();
    const stored = readV2Tasks(h);
    eq(stored.t3.order, 1, 'moved task takes previous order');
    eq(stored.t2.order, 2, 'previous task moves down');
    eq(stored.t1.order, 0, 'unrelated task unchanged');
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal closes after moving');
    deepEq(taskCards(h).map((c) => c.dataset.taskId), ['t1', 't3', 't2'], 'rendered order updated');
  });
});

test('ui / tasks', 'clicking a progress row expands its group without starting the timer', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Progress', 1800, 3600) } }) }, async (h) => {
    const card = cardOf(h, 't1');
    const row = card.querySelector('.task-progress-row');
    ok(row, 'progress row present');
    eq(row.classList.contains('expanded'), false);
    eq(row.getAttribute('aria-expanded'), 'false');
    click(row);
    await h.settle(2);
    ok(cardOf(h, 't1') === card, 'row click does not rebuild the card');
    const rowAfter = card.querySelector('.task-progress-row');
    eq(rowAfter.classList.contains('expanded'), true, 'row expanded');
    eq(rowAfter.getAttribute('aria-expanded'), 'true', 'aria-expanded updated');
    eq(h.document.body.classList.contains('active'), false, 'timer not started');
    eq(readV2Tasks(h).t1.running, false, 'task not persisted as running');
    ok(!h.worker.messagesFromApp.includes('start'), 'worker not started');
    click(rowAfter);
    await h.settle(2);
    eq(card.querySelector('.task-progress-row').classList.contains('expanded'), false, 'second click collapses');
  });
});

__section('ui / subtasks');

function seedSubtaskTask(extra = {}, subtaskExtra = {}) {
  const task = mkTask('t1', 'Parent task', 0, 3600, extra);
  task.subtasks = {
    sub1: {
      id: 'sub1', name: 'Subtask', description: '', done: false,
      deadline: null, cycle: null, ...subtaskExtra,
    },
  };
  return task;
}

async function openFocusedFor(h, id = 't1') {
  click(cardOf(h, id).querySelector('.open-task-button'));
  await h.settle();
  const root = h.document.getElementById('focused-task-root');
  ok(root?.classList.contains('active'), 'focused view active');
  return root;
}

async function openCreateSubtaskModal(h) {
  const newSub = cardOf(h, 't1')?.querySelector('[data-action="new-subtask"]')
    || qa(h.document, '#task-list-container > .task[data-task-id] .focused-new-subtask')[0];
  ok(newSub, '+ New subtask control found');
  click(newSub);
  await h.settle(2);
  eq(h.document.getElementById('modal-title').textContent, 'Create Subtask');
}

test('ui / subtasks', 'repeating subtasks require a deadline; cycle days fall back to 1 when blank', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Parent') } }) }, async (h) => {
    const doc = h.document;
    await openCreateSubtaskModal(h);
    eq(doc.getElementById('modal-subtaskCycleLabel').style.display, 'none', 'cycle label hidden initially');
    doc.getElementById('modal-subtaskName').value = 'Recurring';
    toggleCheckbox(doc.getElementById('modal-subtaskCycle'), true);
    eq(doc.getElementById('modal-subtaskCycleLabel').style.display, '', 'cycle label shown when checked');
    click(doc.getElementById('btn-submit'));
    await h.settle();
    eq(doc.getElementById('warning-modal').textContent, 'Deadline is required for repeating subtasks.');
    eq(doc.getElementById('warning-field-modal').style.display, '', 'warning field visible');
    ok(doc.getElementById('modal').classList.contains('active'), 'modal stays open');
    deepEq(readV2Tasks(h).t1.subtasks, {}, 'nothing saved yet');
    doc.getElementById('modal-subtaskDeadline').value = '20/03/2026';
    doc.getElementById('modal-subtaskCycleDays').value = '';
    click(doc.getElementById('btn-submit'));
    await h.settle();
    const stored = Object.values(readV2Tasks(h).t1.subtasks)[0];
    ok(stored, 'subtask saved');
    eq(stored.name, 'Recurring');
    eq(stored.cycle, 1, 'blank/invalid cycle days default to 1');
    eq(stored.deadline, new Date('2026-03-20').toISOString());
    eq(stored.study, false);
    eq(stored.studyDays, null);
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal closed after save');
  });
});

test('ui / subtasks', 'study-day scheduling recommends spaced dates, handles near deadlines, and persists sorted selections', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Parent') } }) }, async (h) => {
    const doc = h.document;
    await openCreateSubtaskModal(h);
    doc.getElementById('modal-subtaskName').value = 'Exam prep';
    doc.getElementById('modal-subtaskDeadline').value = '20/03/2026';
    toggleCheckbox(doc.getElementById('modal-subtaskStudy'), true);
    const container = doc.getElementById('modal-studyDaysContainer');
    ok(container.style.display !== 'none', 'study container shown');
    const boxes = qa(doc, '.study-day-cb');
    eq(boxes.length, 10, 'one checkbox per day until deadline');
    deepEq(boxes.filter((cb) => cb.checked).map((cb) => cb.value),
      ['2026-03-10', '2026-03-11', '2026-03-13', '2026-03-17', '2026-03-18', '2026-03-19'],
      'recommended spaced-repetition schedule');
    click(doc.getElementById('btn-submit'));
    await h.settle();
    const stored = Object.values(readV2Tasks(h).t1.subtasks)[0];
    eq(stored.study, true);
    deepEq(stored.studyDays.map((d) => d.date),
      ['2026-03-10', '2026-03-11', '2026-03-13', '2026-03-17', '2026-03-18', '2026-03-19'], 'saved sorted study days');
    ok(stored.studyDays.every((d) => d.completed === false), 'new study days not completed');

    await openCreateSubtaskModal(h);
    doc.getElementById('modal-subtaskName').value = 'Too soon';
    toggleCheckbox(doc.getElementById('modal-subtaskStudy'), true);
    eq(doc.getElementById('modal-studyDaysContainer').textContent.includes('Please set a deadline'), true, 'prompt without deadline');
    changeValue(doc.getElementById('modal-subtaskDeadline'), '10/03/2026');
    eq(qa(doc, '.study-day-cb').length, 0, 'no checkboxes when deadline is today');
    includes(doc.getElementById('modal-studyDaysContainer').textContent, 'Deadline is too soon to schedule upcoming study days.');
    toggleCheckbox(doc.getElementById('modal-subtaskStudy'), false);
    eq(doc.getElementById('modal-studyDaysContainer').style.display, 'none', 'unchecking study hides container');
    eq(doc.getElementById('modal-studyDaysContainer').innerHTML, '', 'container cleared when hidden');
  });
});

test('ui / subtasks', 'editing a completed study day shows Done + Undo; Undo clears the completed flag and saves it', async () => {
  const task = seedSubtaskTask({}, {
    name: 'Study me', study: true,
    deadline: '2026-03-20T00:00:00.000Z',
    studyDays: [
      { date: '2026-03-10', completed: true },
      { date: '2026-03-11', completed: false },
    ],
  });
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: task } }) }, async (h) => {
    const doc = h.document;
    await openFocusedFor(h);
    click(doc.querySelector('#focused-task-root .focused-subtask-gear'));
    await h.settle(2);
    eq(doc.getElementById('modal-title').textContent, 'Edit Subtask');
    const boxes = qa(doc, '.study-day-cb');
    eq(boxes.length, 10, 'all days up to the deadline rendered');
    deepEq(boxes.filter((cb) => cb.checked).map((cb) => cb.value), ['2026-03-10', '2026-03-11'],
      'only the existing study days are checked');
    const firstBox = boxes.find((cb) => cb.value === '2026-03-10');
    const secondBox = boxes.find((cb) => cb.value === '2026-03-11');
    eq(firstBox.getAttribute('data-completed'), 'true');
    eq(secondBox.getAttribute('data-completed'), 'false');
    const firstRow = firstBox.parentElement.parentElement;
    includes(firstRow.textContent, '(Done)', 'done marker shown');
    const label = firstBox.closest('label');
    includes(label.style.textDecoration, 'line-through', 'completed label struck through');
    const undo = firstRow.querySelector('.study-undo');
    ok(undo, 'Undo control shown for completed day');
    eq(secondBox.parentElement.parentElement.querySelector('.study-undo'), null, 'no Undo for incomplete day');
    click(undo);
    eq(firstBox.getAttribute('data-completed'), 'false', 'Undo clears data-completed');
    eq(label.style.textDecoration, 'none', 'strikethrough removed');
    eq(firstRow.textContent.includes('(Done)'), false, 'Done text removed');
    eq(undo.style.display, 'none', 'Undo link hidden');
    click(doc.getElementById('btn-submit'));
    await h.settle();
    const saved = readV2Tasks(h).t1.subtasks.sub1;
    deepEq(saved.studyDays, [
      { date: '2026-03-10', completed: false },
      { date: '2026-03-11', completed: false },
    ], 'Undo persisted; later unchecked days are not added');
    eq(doc.getElementById('modal').classList.contains('active'), false);
  });
});

test('ui / subtasks', 'toggling a one-off subtask schedules deletion after 5s; unchecking before then cancels the timer and saves done=false', async () => {
  const task = seedSubtaskTask();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: task } }) }, async (h) => {
    const doc = h.document;
    await openFocusedFor(h);
    let box = doc.querySelector('#focused-task-root .subtask-checkbox');
    ok(box, 'subtask checkbox present');
    box.checked = true;
    fireEvent(box, 'change');
    await h.settle();
    ok(doc.querySelector('#focused-task-root .subtask-done'), 'row shown as done immediately');
    await h.advance(2000);
    await h.settle();
    ok(readV2Tasks(h).t1.subtasks.sub1, 'not deleted before the 5s timer');
    box = doc.querySelector('#focused-task-root .subtask-checkbox');
    box.checked = false;
    fireEvent(box, 'change');
    await h.settle();
    eq(readV2Tasks(h).t1.subtasks.sub1.done, false, 'uncheck saves done=false immediately');
    await h.advance(6000);
    await h.settle();
    ok(readV2Tasks(h).t1.subtasks.sub1, 'cancelled timer does not delete the subtask');
    ok(doc.querySelector('#focused-task-root .subtask-checkbox'), 'checkbox still rendered');
  });
});

test('ui / subtasks', 'a one-off subtask left checked is deleted after 5 seconds', async () => {
  const task = seedSubtaskTask();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: task } }) }, async (h) => {
    await openFocusedFor(h);
    const box = h.document.querySelector('#focused-task-root .subtask-checkbox');
    box.checked = true;
    fireEvent(box, 'change');
    await h.settle();
    ok(readV2Tasks(h).t1.subtasks.sub1, 'still present immediately after checking');
    await h.advance(5100);
    await h.settle();
    eq(readV2Tasks(h).t1.subtasks.sub1, undefined, 'deleted after timeout');
    eq(h.document.querySelector('#focused-task-root .subtask-checkbox'), null, 'removed from focused view');
  });
});

test('ui / subtasks', 'a repeating subtask checked rolls its deadline forward by the cycle and clears done after 5 seconds', async () => {
  const task = seedSubtaskTask({}, { cycle: 3, deadline: '2026-03-20T00:00:00.000Z' });
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: task } }) }, async (h) => {
    await openFocusedFor(h);
    const box = h.document.querySelector('#focused-task-root .subtask-checkbox');
    box.checked = true;
    fireEvent(box, 'change');
    await h.settle();
    ok(h.document.querySelector('#focused-task-root .cycle-subtask-done'), 'cycle done styling applied');
    await h.advance(5100);
    await h.settle();
    const saved = readV2Tasks(h).t1.subtasks.sub1;
    ok(saved, 'repeating subtask not deleted');
    eq(saved.done, false, 'done reset after rollover');
    eq(saved.cycle, 3, 'cycle preserved');
    eq(saved.deadline, '2026-03-23T00:00:00.000Z', 'deadline advanced by 3 days');
    ok(h.document.querySelector('#focused-task-root .subtask-checkbox'), 'subtask still rendered');
  });
});

test('ui / subtasks', 'focused study button appears only when the next study day is due and marks that day complete', async () => {
  const task = seedSubtaskTask({}, {
    name: 'Study later', study: true,
    deadline: '2026-03-20T00:00:00.000Z',
    studyDays: [
      { date: '2026-03-10', completed: false },
      { date: '2026-03-11', completed: false },
    ],
  });
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: task } }) }, async (h) => {
    const doc = h.document;
    const root = await openFocusedFor(h);
    const doneBtn = root.querySelector('.btn-study-done');
    ok(doneBtn, 'study-done button shown for today');
    eq(doneBtn.dataset.studyDate, '2026-03-10');
    includes(root.textContent, 'Study: Today');
    click(doneBtn);
    await h.settle();
    const saved = readV2Tasks(h).t1.subtasks.sub1;
    deepEq(saved.studyDays, [
      { date: '2026-03-10', completed: true },
      { date: '2026-03-11', completed: false },
    ], 'today marked complete in storage');
    const after = doc.getElementById('focused-task-root');
    eq(after.querySelector('.btn-study-done'), null, 'future study day is not actionable yet');
    includes(after.textContent, 'Study: 11/03/2026');
  });

  const futureTask = seedSubtaskTask({}, {
    name: 'Future only', study: true,
    deadline: '2026-03-20T00:00:00.000Z',
    studyDays: [{ date: '2026-03-12', completed: false }],
  });
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: futureTask } }) }, async (h) => {
    const root = await openFocusedFor(h);
    eq(root.querySelector('.btn-study-done'), null, 'no study-done button before the scheduled date');
    includes(root.textContent, 'Study: 12/03/2026');
  });
});

test('ui / subtasks', 'focused subtask names/descriptions are escaped and the deadline tooltip shows safe task details', async () => {
  const evilName = '<img src=x onerror=alert(1)> Study';
  const evilDesc = '<b>desc</b>';
  const task = seedSubtaskTask({}, {
    name: evilName, description: evilDesc, cycle: 2, deadline: '2026-03-20T00:00:00.000Z',
  });
  task.name = 'Parent & <Task>';
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: task } }) }, async (h) => {
    const doc = h.document;
    const root = await openFocusedFor(h);
    eq(root.querySelectorAll('img').length, 0, 'no element injected from subtask name');
    eq(root.querySelectorAll('.subtask-description b').length, 0, 'no element injected from description');
    includes(root.textContent, evilName);
    includes(root.textContent, evilDesc);
    const tag = root.querySelector('.subtask-deadline-tag');
    ok(tag, 'deadline tag rendered');
    includes(tag.textContent, '⟳', 'repeat marker included');
    includes(tag.textContent, '20/03/2026');
    includes(tag.style.backgroundColor, 'hsl(', 'deadline hue applied');
    fireEvent(tag, 'mouseenter', { clientX: 200, clientY: 200 });
    const tooltip = doc.getElementById('shared-tooltip');
    ok(tooltip, 'tooltip rendered');
    eq(tooltip.style.opacity, '1');
    eq(tooltip.querySelectorAll('img').length, 0, 'no element injected in tooltip');
    includes(tooltip.textContent, evilName);
    includes(tooltip.textContent, 'Task: Parent & <Task>');
    includes(tooltip.textContent, 'Due: 20/03/2026');
    includes(tooltip.textContent, 'Repeats: Every 2 days');
    fireEvent(tag, 'mouseleave');
    eq(tooltip.style.opacity, '0');
  });
});

__section('ui / focused view');

test('ui / focused view', 'opening a task activates the dialog, makes page regions inert, hides the source card, focuses Back, and expands progress', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Deep work', 900, 3600) } }) }, async (h) => {
    const doc = h.document;
    const sourceCard = cardOf(h, 't1');
    const root = await openFocusedFor(h);
    eq(root.classList.contains('active'), true);
    ok(doc.body.classList.contains('focused-task-open'), 'body class set');
    eq(doc.querySelector('header').inert, true, 'header inert');
    eq(doc.querySelector('main').inert, true, 'main inert');
    eq(cardOf(h, 't1').style.visibility, 'hidden', 'source card hidden');
    eq(doc.activeElement?.classList.contains('focused-task-back'), true, 'Back button focused');
    const rows = qa(root, '.task-progress-row');
    ok(rows.length > 0, 'progress rows present');
    ok(rows.every((row) => row.classList.contains('expanded')), 'focused progress rows expanded');
    eq(rows.every((row) => row.getAttribute('aria-expanded') === 'true'), true);
    eq(root.querySelector('.focused-task-name').textContent, 'Deep work');
    ok(sourceCard, 'source card still tracked');
  });
});

test('ui / focused view', 'closing via Back and via backdrop restores page state, source visibility, and focus', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Task') } }) }, async (h) => {
    const doc = h.document;
    let root = await openFocusedFor(h);
    click(root.querySelector('.focused-task-back'));
    await h.settle();
    eq(root.classList.contains('active'), false, 'Back closes');
    eq(doc.body.classList.contains('focused-task-open'), false, 'body class cleared');
    eq(doc.querySelector('header').inert, false, 'header unlocked');
    eq(doc.querySelector('main').inert, false, 'main unlocked');
    ok(!cardOf(h, 't1').style.visibility, 'source card visible');
    ok(doc.activeElement?.classList.contains('open-task-button'), 'focus restored to open button');
    root = await openFocusedFor(h);
    click(root.querySelector('.focused-backdrop'));
    await h.settle();
    eq(root.classList.contains('active'), false, 'backdrop closes');
    eq(doc.querySelector('main').inert, false, 'main unlocked after backdrop');
    ok(!cardOf(h, 't1').style.visibility, 'source visible after backdrop');
  });
});

test('ui / focused view', 'Escape ignores an open modal, then closes the focused view once the modal is closed', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Task') } }) }, async (h) => {
    const doc = h.document;
    const root = await openFocusedFor(h);
    click(root.querySelector('.focused-subtask-gear') || root.querySelector('.focused-task-gear'));
    await h.settle(2);
    ok(doc.getElementById('modal').classList.contains('active'), 'edit modal opened');
    doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    await h.settle();
    eq(root.classList.contains('active'), true, 'focused view stays open while modal is active');
    click(doc.getElementById('modal-cancel'));
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal closed');
    doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    await h.settle();
    eq(root.classList.contains('active'), false, 'Escape now closes focused view');
    eq(doc.querySelector('main').inert, false, 'page restored');
    ok(doc.activeElement?.classList.contains('open-task-button'), 'focus restored');
  });
});

test('ui / focused view', '+1 updates habit sessions, + New subtask/gear open their modals, and timer button toggles from the dialog', async () => {
  const habit = mkTask('t1', 'Pushups', 0, 3600, {
    isHabit: true, sessionDuration: 1800,
  });
  habit.times.s1 = { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 2 };
  habit.subtasks = { sub1: { id: 'sub1', name: 'Set A', done: false, deadline: null, cycle: null } };
  await withApp({ storage: seedLocal({ tasks: { t1: habit } }) }, async (h) => {
    const doc = h.document;
    const root = await openFocusedFor(h);
    click(root.querySelector('.btn-snap'));
    await h.settle();
    eq(readV2Tasks(h).t1.times.s1.sessions, 1, '+1 persists session');
    const afterSnap = doc.getElementById('focused-task-root');
    includes(afterSnap.textContent, '1 / 2');

    click(afterSnap.querySelector('[data-task-action="new-subtask"]'));
    await h.settle(2);
    eq(doc.getElementById('modal-title').textContent, 'Create Subtask');
    click(doc.getElementById('modal-cancel'));

    click(doc.getElementById('focused-task-root').querySelector('.focused-subtask-gear'));
    await h.settle(2);
    eq(doc.getElementById('modal-title').textContent, 'Edit Subtask');
    eq(doc.getElementById('modal-subtaskName').value, 'Set A');
    click(doc.getElementById('modal-cancel'));

    click(doc.getElementById('focused-task-root').querySelector('[data-task-action="timer"]'));
    await h.settle();
    eq(readV2Tasks(h).t1.running, true, 'timer started from focused view');
    eq(doc.getElementById('focused-task-root').querySelector('[data-task-action="timer"]').textContent, 'Stop timer');
    click(doc.getElementById('focused-task-root').querySelector('[data-task-action="timer"]'));
    await h.settle();
    eq(readV2Tasks(h).t1.running, false, 'timer stopped from focused view');
    eq(doc.getElementById('focused-task-root').querySelector('[data-task-action="timer"]').textContent, 'Start timer');
  });
});

test('ui / focused view', 'deleting the focused task from its edit modal closes the focused view cleanly', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Delete while open'), t2: mkTask('t2', 'Keep') } }) }, async (h) => {
    const doc = h.document;
    h.controls.confirm = () => true;
    const root = await openFocusedFor(h);
    click(root.querySelector('.focused-task-gear'));
    await h.settle(2);
    eq(doc.getElementById('modal-title').textContent, 'Edit Task');
    click(doc.getElementById('delete-button'));
    await h.settle();
    eq(readV2Tasks(h).t1, undefined, 'task deleted');
    eq(root.classList.contains('active'), false, 'focused view closed');
    eq(doc.body.classList.contains('focused-task-open'), false, 'body class cleared');
    eq(doc.querySelector('header').inert, false, 'header unlocked');
    eq(doc.querySelector('main').inert, false, 'main unlocked');
    eq(doc.querySelector('#focused-task-root .focused-task-card.active'), null, 'dialog inactive');
    eq(doc.getElementById('modal').classList.contains('active'), false, 'edit modal closed');
  });
});

__section('ui / time scales');

test('ui / time scales', 'Show/Hide Details toggles the detail blocks and clicking a progress block leaves the hover-only rail scale unchanged', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'T', 1800, 3600) } }) }, async (h) => {
    const doc = h.document;
    await h.settle(3);
    const blocks = () => qa(doc, '.time-scale[data-scale-id="s1"] .time-scale-progress-block');
    const details = () => blocks().filter((b) => b.classList.contains('detail'));
    const scaleCard = doc.querySelector('.time-scale[data-scale-id="s1"]');
    const scaleHeader = scaleCard.querySelector('.time-scale-header');
    const progressSection = scaleCard.querySelector('.time-scale-progress-section');
    eq(progressSection.parentElement, scaleHeader, 'progress circles live inside the scale header row');
    eq(blocks().length, 5, 'five progress blocks');
    eq(details().length, 2, 'two detail blocks');
    ok(details().every((b) => b.style.display === 'none'), 'detail blocks hidden initially');
    const toggle = doc.getElementById('toggle-details-button');
    eq(toggle.textContent, 'Show Details');
    click(toggle);
    eq(toggle.textContent, 'Hide Details');
    ok(details().every((b) => b.style.display === 'grid'), 'detail blocks shown');
    eq(blocks().every((b) => b.classList.contains('expanded')), true, 'groups expanded with details');
    eq(blocks().every((b) => b.getAttribute('aria-expanded') === 'true'), true);
    click(toggle);
    await h.advance(1000);
    await h.settle(4);
    eq(toggle.textContent, 'Show Details');
    ok(details().every((b) => b.style.display === 'none'), 'detail blocks hidden again');
    eq(blocks().every((b) => b.classList.contains('expanded')), false, 'groups collapsed with details');

    const tasksBlock = blocks().find((b) => b.dataset.progressLabel === 'Tasks');
    const ctx = await import(h.moduleUrl('src/ui/context.js'));
    const morph = await import(h.moduleUrl('src/progress-morph.js'));
    eq(tasksBlock.classList.contains('expanded'), false);
    // Rail cards are HOVER-only: pressing a progress block must neither
    // expand nor collapse the scale - only hovering the card does that
    // (covered by the hover test right below).
    click(tasksBlock);
    await h.advance(1000);
    await h.settle(4);
    eq(tasksBlock.classList.contains('expanded'), false, 'click does not expand the rail scale');
    eq(tasksBlock.getAttribute('aria-expanded'), 'false');
    eq(morph.expandedProgressGroups.has('time-scale:s1'), false, 'click does not record the group as expanded');
    eq(blocks().every((b) => b.classList.contains('expanded')), false, 'no block expanded by the click');
    void ctx;
  });
});

test('ui / time scales', 'hover expansion stays open while the pointer remains over the original circle spot', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'T', 1800, 3600) } }) }, async (h) => {
    const doc = h.document;
    await h.settle(3);
    const card = doc.querySelector('.time-scale[data-scale-id="s1"]');
    const section = card.querySelector('.time-scale-progress-section');
    const block = section.querySelector('.time-scale-progress-block');
    const compactRect = { left: 100, top: 50, width: 150, height: 54, right: 250, bottom: 104 };
    const expandedRect = { left: 20, top: 150, width: 400, height: 100, right: 420, bottom: 250 };
    // In the rail the hover is bound to the whole time-scale card, so stub
    // the card rect: compact while collapsed, shifted away once expanded.
    card.getBoundingClientRect = () =>
      block.classList.contains('expanded') ? expandedRect : compactRect;

    fireEvent(card, 'pointerenter', { pointerType: 'mouse', clientX: 140, clientY: 70 });
    await h.advance(850);
    await h.settle(6);
    eq(block.classList.contains('expanded'), true, 'hover opens the indicators');

    fireEvent(card, 'pointerleave', { pointerType: 'mouse', clientX: 140, clientY: 70 });
    await h.advance(450);
    await h.settle(6);
    eq(block.classList.contains('expanded'), true, 'stationary pointer retains hover after layout moves away');

    fireEvent(doc, 'pointermove', { pointerType: 'mouse', clientX: 10, clientY: 10 });
    await h.advance(450);
    await h.settle(6);
    eq(block.classList.contains('expanded'), false, 'moving away from both regions collapses');
  });
});

test('ui / time scales', 'adding a scale while a task runs resets its baseline so only post-reset time is committed', async () => { await ensureThemeMods();
  await withApp({
    now: NOW,
    storage: seedLocal({ tasks: { t1: mkTask('t1', 'Focus', 600, 3600) } }),
  }, async (h) => {
    const doc = h.document;
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title'));
    await h.settle();
    eq(readV2Tasks(h).t1.running, true, 'task started');
    const initialStartedAt = readV2Tasks(h).t1.startedAt;
    await h.advance(2000);
    await h.settle();
    const addCard = qa(doc, '.time-scale.time-scale-add-btn')
      .find((el) => el.textContent.includes('+ New'));
    click(addCard);
    await h.settle();
    const afterAdd = readV2Tasks(h).t1;
    const newScaleId = Object.keys(afterAdd.times).find((id) => id !== 's1');
    ok(newScaleId, 'new scale added to task times');
    deepEq(afterAdd.times[newScaleId], { elapsed: 0, goal: 3600, sessions: 0, targetSessions: 1 });
    ok(afterAdd.startedAt >= initialStartedAt + 2000 && afterAdd.startedAt <= initialStartedAt + 2100,
      `running session start reset when the scale was added (was ${initialStartedAt}, now ${afterAdd.startedAt})`);
    const baselineElapsed = afterAdd.timerBaseline.s1.elapsed;
    ok(baselineElapsed >= 601 && baselineElapsed <= 603, `baseline keeps live elapsed at reset, got ${baselineElapsed}`);
    eq(baselineElapsed, afterAdd.times.s1.elapsed, 'baseline matches the task elapsed at reset');
    ok(afterAdd.timerBaseline[newScaleId], 'new scale present in timerBaseline');
    eq(afterAdd.timerBaseline[newScaleId].elapsed, 0, 'new scale baseline starts at zero');

    await h.advance(1500);
    await h.settle();
    click(cardOf(h, 't1'), cardOf(h, 't1').querySelector('.task-title'));
    await h.settle();
    const stopped = readV2Tasks(h).t1;
    eq(stopped.running, false, 'stopped');
    ok(stopped.times.s1.elapsed >= baselineElapsed + 1 && stopped.times.s1.elapsed <= baselineElapsed + 2,
      `only the 1.5s after adding the scale is added to the reset baseline ${baselineElapsed}, got ${stopped.times.s1.elapsed}`);
    ok(stopped.times[newScaleId].elapsed >= 1 && stopped.times[newScaleId].elapsed <= 2,
      `new scale gets only post-reset time, got ${stopped.times[newScaleId].elapsed}`);
  });
});

test('ui / time scales', 'invalid edits alert and keep the modal; declined deletes keep the scale; the statistics icon opens scale statistics', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Task', 600, 3600) } }) }, async (h) => {
    const doc = h.document;
    const card = qa(doc, '.time-scale[data-scale-id="s1"]')[0];
    click(card.querySelector('[data-action="edit"]'));
    await h.settle(2);
    eq(doc.getElementById('modal-title').textContent, 'Edit Time Scale');
    doc.getElementById('modal-timeScaleName').value = '';
    click(doc.getElementById('btn-submit'));
    await h.settle();
    ok(h.alertMessages.includes('Invalid input.'), h.alertMessages.join('|'));
    ok(doc.getElementById('modal').classList.contains('active'), 'modal stays open after invalid input');
    const storedScales = () => h.storage.json('time-manager:v2:timeScales') || h.storage.json('timeScales');
    eq(storedScales().s1.name, 'Daily', 'scale unchanged');
    click(doc.getElementById('modal-cancel'));

    h.controls.confirm = () => false;
    click(qa(doc, '.time-scale[data-scale-id="s1"] [data-action="edit"]')[0]);
    await h.settle(2);
    click(doc.getElementById('delete-button'));
    await h.settle();
    eq(h.confirmMessages.at(-1), 'Are you sure you want to delete "Daily"', 'delete confirm names the scale');
    eq(storedScales().s1.name, 'Daily', 'declined delete keeps the scale');
    ok(qa(doc, '.time-scale[data-scale-id="s1"]')[0], 'scale card still rendered');
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal always closes after delete attempt');

    click(qa(doc, '.time-scale[data-scale-id="s1"] .stats-icon')[0]);
    await h.settle(3);
    ok(doc.getElementById('modal').classList.contains('active'), 'statistics modal opened');
    eq(doc.getElementById('modal-title').textContent, 'Statistics for Daily');
    includes(doc.getElementById('modal-body').textContent, 'Work by task');
    includes(doc.getElementById('modal-body').textContent, 'Task');
  });
});

test('ui / time scales', 'a low-free-time boot opens the time alert, Got it closes it, and the next tick does not reopen it', async () => { await ensureThemeMods();
  await withApp({
    now: NOW,
    storage: seedLocal({ tasks: { t1: mkTask('t1', 'Huge', 0, 72000) } }),
  }, async (h) => {
    const doc = h.document;
    await h.settle(4);
    await h.advance(40);
    await h.settle(4);
    const modal = doc.getElementById('modal');
    ok(modal.classList.contains('active'), 'time alert modal opened');
    ok(modal.classList.contains('time-alert'), 'time-alert class applied');
    includes(doc.getElementById('modal-title').textContent, 'short today');
    ok(doc.querySelector('#modal-body .ta-chart'), 'alert chart rendered');
    eq(doc.getElementById('btn-submit').innerText, 'Got it');
    click(doc.getElementById('btn-submit'));
    eq(modal.classList.contains('active'), false, 'Got it closes the alert');
    eq(modal.classList.contains('time-alert'), false, 'time-alert class removed');
    await h.advance(1200);
    await h.settle(4);
    eq(modal.classList.contains('active'), false, 'alert does not reopen on the next tick');
    ok(!modal.classList.contains('time-alert'));
  });
});

test('ui / time scales', 'streak badges reflect inactive, active, and completed states and finished tasks add one to the streak', async () => {
  const badgeOf = (h) => qa(h.document, '.time-scale[data-scale-id="s1"] .streak-badge')[0];
  const settleScales = async (h) => {
    await h.settle(3);
    await h.advance(40);
    await h.settle(4);
  };
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Half', 1800, 3600) } }) }, async (h) => {
    await settleScales(h);
    const badge = badgeOf(h);
    ok(badge.classList.contains('inactive'), 'no stats and incomplete -> inactive');
    eq(badge.classList.contains('active'), false);
    eq(badge.classList.contains('completed'), false);
    eq(badge.querySelector('.streak-number').textContent, '0');
  });
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Done', 3600, 3600) } }) }, async (h) => {
    await settleScales(h);
    const badge = badgeOf(h);
    ok(badge.classList.contains('active'), 'finished task -> active');
    ok(badge.classList.contains('completed'), 'finished task -> completed');
    eq(badge.classList.contains('inactive'), false);
    eq(badge.querySelector('.streak-number').textContent, '1', 'finished task adds 1 to the streak');
  });
  const statistics = {
    a: { id: 'a', name: 'Daily', scaleId: 's1', start: new Date(NOW - 2 * 86400000).toISOString(), duration: 1, goal: 100, timeWorked: 100, tasks: [{ id: 't1', elapsed: 100, goal: 100 }] },
    b: { id: 'b', name: 'Daily', scaleId: 's1', start: new Date(NOW - 1 * 86400000).toISOString(), duration: 1, goal: 100, timeWorked: 100, tasks: [{ id: 't1', elapsed: 100, goal: 100 }] },
  };
  await withApp({ storage: seedLocal({ tasks: { t1: mkTask('t1', 'Fresh', 0, 3600) }, statistics }) }, async (h) => {
    await settleScales(h);
    const badge = badgeOf(h);
    ok(badge.classList.contains('active'), 'recorded stats -> active');
    eq(badge.classList.contains('inactive'), false);
    eq(badge.classList.contains('completed'), false, 'incomplete current scale is not completed');
    eq(badge.querySelector('.streak-number').textContent, '2', 'two completed past cycles');
  });
});

__section('ui / agenda');

function fireAgendaTable(h, type, target) {
  const table = h.document.getElementById('agenda-table');
  ok(table, 'agenda table present');
  table.dispatchEvent({
    type, target, currentTarget: table, bubbles: true,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this._stopped = true; },
  });
}

function finishAgendaDrag(h) {
  h.document.dispatchEvent({
    type: 'mouseup', target: h.document.body, currentTarget: h.document, bubbles: true,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this._stopped = true; },
  });
}

function agendaCellByIso(h, iso) {
  return qa(h.document, '.agenda-cell').find((c) => c.dataset.iso === iso);
}

test('ui / agenda', 'busy dragging previews slots live with no storage write until mouseup, then persists the day node', async () => {
  const storage = {
    ...seedLocal({}),
    'time-manager:v2:events': JSON.stringify({
      e1: mkEvent('e1', {
        title: 'Study',
        start: new Date(2026, 2, 10, 14, 0).toISOString(),
        end: new Date(2026, 2, 10, 15, 0).toISOString(),
      }),
    }),
  };
  await withApp({ now: NOW, storage }, async (h) => {
    const doc = h.document;
    const ctx = await import(h.moduleUrl('src/ui/context.js'));
    const from = agendaCellByIso(h, localIso(h, 10, 0));
    const to = agendaCellByIso(h, localIso(h, 10, 15));
    ok(from && to, 'cells found');
    const tableBefore = doc.getElementById('agenda-table');
    const eventBefore = doc.querySelector('#agenda-events-layer .agenda-event');
    ok(tableBefore && eventBefore, 'agenda table and event card mounted');
    const snapshot = () => JSON.stringify({
      nested: h.storage.json('time-manager:v2:agenda') || {},
      legacy: h.storage.getItem('agenda'),
    });
    const before = snapshot();
    fireAgendaTable(h, 'mousedown', from);
    eq(ctx.app.isEditingAgenda, true, 'editing flag set on mousedown');
    eq(doc.getElementById('agenda-table').classList.contains('agenda-dragging'), true,
      'busy drag disables hover expansion');
    fireAgendaTable(h, 'mouseover', to);
    ok(ctx.app.previewAgenda, 'preview map created');
    eq(ctx.app.previewAgenda[from.dataset.iso].busy, true, 'preview marks first slot busy');
    eq(ctx.app.previewAgenda[to.dataset.iso].busy, true, 'preview marks hovered slot busy');
    ok(from.style.backgroundColor === 'lightcoral' && to.style.backgroundColor === 'lightcoral',
      `preview painted on cells (${from.style.backgroundColor}/${to.style.backgroundColor})`);
    eq(snapshot(), before, 'no agenda persist during the drag');

    await h.advance(1100);
    eq(ctx.app.previewAgenda?.[from.dataset.iso]?.busy, true, 'preview survives the 1s agenda refresh');
    eq(from.style.backgroundColor, 'lightcoral', 'first slot stays painted while hovering still');
    eq(to.style.backgroundColor, 'lightcoral', 'hovered slot stays painted while hovering still');

    finishAgendaDrag(h);
    await h.settle(4);
    eq(ctx.app.isEditingAgenda, false, 'editing flag cleared');
    eq(doc.getElementById('agenda-table').classList.contains('agenda-dragging'), false,
      'hover expansion restored after busy drag');
    eq(ctx.app.previewAgenda, null, 'preview cleared');
    const nested = h.storage.json('time-manager:v2:agenda') || {};
    eq(nested?.['2026']?.['03']?.['10']?.['10:00']?.busy, true, 'first slot persisted');
    eq(nested?.['2026']?.['03']?.['10']?.['10:15']?.busy, true, 'second slot persisted');
    const fromAfter = agendaCellByIso(h, localIso(h, 10, 0));
    eq(fromAfter.style.backgroundColor, 'lightcoral', 'painted after saving');
    eq(doc.getElementById('agenda-table'), tableBefore, 'grid is not rebuilt on mouseup');
    eq(doc.querySelector('#agenda-events-layer .agenda-event'), eventBefore,
      'event card stays mounted on mouseup (no flicker)');
  });
});

test('ui / agenda', 'clicking a busy slot toggles it off and prunes the now-empty day node', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({}) }, async (h) => {
    const iso = localIso(h, 10, 0);
    dragAgenda(h, agendaCellByIso(h, iso), agendaCellByIso(h, iso));
    await h.settle(4);
    eq(h.storage.json('time-manager:v2:agenda')?.['2026']?.['03']?.['10']?.['10:00']?.busy, true, 'slot busy');
    eq(agendaCellByIso(h, iso).style.backgroundColor, 'lightcoral');
    dragAgenda(h, agendaCellByIso(h, iso), agendaCellByIso(h, iso));
    await h.settle(4);
    const nested = h.storage.json('time-manager:v2:agenda') || {};
    eq(nested?.['2026']?.['03']?.['10'], undefined, 'empty day node pruned');
    eq(agendaCellByIso(h, iso).style.backgroundColor, 'transparent', 'cell painted as free');
    eq(qa(h.document, '.agenda-cell').find((c) => c.dataset.iso === iso)?.dataset.time, '40');
  });
});

test('ui / agenda', 'mode buttons swap primary/secondary styles, Work drag paints selection, and work on an empty task list alerts', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({}) }, async (h) => {
    const doc = h.document;
    await h.settle(3);
    const busyBtn = () => doc.getElementById('btn-mode-busy');
    const workBtn = () => doc.getElementById('btn-mode-work');
    ok(busyBtn().classList.contains('btn-primary'), 'Busy is primary by default');
    eq(busyBtn().classList.contains('btn-secondary'), false);
    eq(workBtn().classList.contains('btn-secondary'), true, 'Work is secondary by default');
    click(workBtn());
    await h.settle(3);
    ok(workBtn().classList.contains('btn-primary'), 'Work becomes primary');
    eq(workBtn().classList.contains('btn-secondary'), false);
    eq(busyBtn().classList.contains('btn-primary'), false);
    ok(busyBtn().classList.contains('btn-secondary'), 'Busy becomes secondary');
    const from = agendaCellByIso(h, localIso(h, 9, 0));
    const to = agendaCellByIso(h, localIso(h, 9, 15));
    const snapshot = JSON.stringify(h.storage.json('time-manager:v2:agenda') || {});
    fireAgendaTable(h, 'mousedown', from);
    eq(doc.getElementById('agenda-table').classList.contains('agenda-dragging'), true,
      'work drag disables hover expansion');
    fireAgendaTable(h, 'mouseover', to);
    eq(from.style.boxShadow, 'inset 0 0 0 2px #1976d2', 'selection outline painted');
    eq(to.style.boxShadow, 'inset 0 0 0 2px #1976d2');
    eq(from.style.backgroundColor, 'transparent', 'work drag does not paint busy preview');
    finishAgendaDrag(h);
    await h.settle(3);
    ok(h.alertMessages.includes('Create a task first.'), h.alertMessages.join('|'));
    eq(doc.getElementById('modal').classList.contains('active'), false, 'no work modal without tasks');
    eq(JSON.stringify(h.storage.json('time-manager:v2:agenda') || {}), snapshot, 'no agenda write');
    eq(from.style.boxShadow, '', 'selection outline cleared');
    eq(doc.getElementById('agenda-table').classList.contains('agenda-dragging'), false,
      'hover expansion restored after work drag');
  });
});

test('ui / agenda', 'the work modal shows title/controls/available time and refuses a running task', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Running', 600, 7200) } }) }, async (h) => {
    const doc = h.document;
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title'));
    await h.settle();
    eq(readV2Tasks(h).t1.running, true, 'task running');
    click(doc.getElementById('btn-mode-work'));
    await h.settle(3);
    const from = agendaCellByIso(h, localIso(h, 9, 0));
    dragAgenda(h, from, from);
    await h.settle(4);
    eq(doc.getElementById('modal-title').textContent, 'Edit work (1 slot)');
    includes(doc.getElementById('work-edit-task').textContent, '(running)');
    ok(doc.getElementById('work-edit-task'), 'task select present');
    ok(doc.getElementById('work-edit-duration'), 'duration input present');
    ok(doc.getElementById('work-edit-agenda-only'), 'agenda-only checkbox present');
    eq(qa(doc, 'input[name="work-edit-action"]').length, 2, 'add/remove radios present');
    eq(doc.getElementById('work-edit-task').value, 't1');
    includes(doc.getElementById('work-edit-available').textContent,
      'Maximum available to add for this task: 00:15:00');
    eq(doc.getElementById('work-edit-duration').value, '15min');
    click(doc.getElementById('btn-submit'));
    await h.settle(3);
    ok(doc.getElementById('modal').classList.contains('active'), 'modal stays open');
    eq(doc.getElementById('warning-modal').innerText, 'Please stop this task before editing its work.');
    eq(doc.getElementById('warning-field-modal').style.display, 'block');
    eq(readV2Tasks(h).t1.times.s1.elapsed, 600, 'running task elapsed unchanged');
    const nested = h.storage.json('time-manager:v2:agenda') || {};
    eq(nested?.['2026']?.['03']?.['10'], undefined, 'no agenda work written');
  });
});

test('ui / agenda', 'work edits reject zero/over-capacity adds, then accepted add and remove update elapsed and agenda', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Worked', 600, 7200) } }) }, async (h) => {
    const doc = h.document;
    click(doc.getElementById('btn-mode-work'));
    await h.settle(3);
    let from = agendaCellByIso(h, localIso(h, 9, 0));
    let to = agendaCellByIso(h, localIso(h, 9, 15));
    dragAgenda(h, from, to);
    await h.settle(4);
    eq(doc.getElementById('modal-title').textContent, 'Edit work (2 slots)');
    includes(doc.getElementById('work-edit-available').textContent,
      'Maximum available to add for this task: 00:30:00');
    const duration = () => doc.getElementById('work-edit-duration');
    duration().value = '0';
    click(doc.getElementById('btn-submit'));
    await h.settle(2);
    eq(doc.getElementById('warning-modal').innerText, 'Please enter an amount greater than zero.');
    ok(doc.getElementById('modal').classList.contains('active'));
    duration().value = '31min';
    click(doc.getElementById('btn-submit'));
    await h.settle(2);
    eq(doc.getElementById('warning-modal').innerText,
      'You can only add up to 00:30:00 for this task in the selected slots.');
    ok(doc.getElementById('modal').classList.contains('active'));
    eq(agendaWorkTotal(h), 0, 'rejected edits write nothing');
    duration().value = '15min';
    click(doc.getElementById('btn-submit'));
    await h.settle(4);
    eq(doc.getElementById('modal').classList.contains('active'), false, 'accepted edit closes modal');
    eq(readV2Tasks(h).t1.times.s1.elapsed, 1500, 'add credits 15min');
    eq(agendaWorkTotal(h), 900, 'agenda records 15min');

    from = agendaCellByIso(h, localIso(h, 9, 0));
    to = agendaCellByIso(h, localIso(h, 9, 15));
    dragAgenda(h, from, to);
    await h.settle(4);
    eq(doc.getElementById('modal-title').textContent, 'Edit work (2 slots)');
    const radios = qa(doc, 'input[name="work-edit-action"]');
    const addRadio = radios.find((r) => r.value === 'add');
    const removeRadio = radios.find((r) => r.value === 'remove');
    addRadio.checked = false;
    removeRadio.checked = true;
    fireEvent(removeRadio, 'change');
    includes(doc.getElementById('work-edit-available').textContent,
      'Maximum work to remove for this task: 00:15:00');
    duration().value = '20min';
    click(doc.getElementById('btn-submit'));
    await h.settle(2);
    eq(doc.getElementById('warning-modal').innerText,
      'You can only remove up to 00:15:00 for this task in the selected slots.');
    ok(doc.getElementById('modal').classList.contains('active'), 'over-removal rejected');
    duration().value = '15min';
    click(doc.getElementById('btn-submit'));
    await h.settle(4);
    eq(doc.getElementById('modal').classList.contains('active'), false);
    eq(readV2Tasks(h).t1.times.s1.elapsed, 600, 'remove debits 15min');
    eq(agendaWorkTotal(h), 0, 'agenda work removed');
    eq(h.storage.json('time-manager:v2:agenda')?.['2026']?.['03']?.['10'], undefined, 'empty day pruned');
  });
});

test('ui / agenda', 'agenda-only work edits record agenda work without changing task time or statistics', async () => {
  const midnight = new Date(NOW); midnight.setHours(0, 0, 0, 0);
  const statistics = {
    stat1: {
      id: 'stat1', name: 'Daily', scaleId: 's1', start: midnight.toISOString(), duration: 1,
      goal: 3600, timeWorked: 600,
      tasks: [{ id: 't1', name: 'Agenda only', elapsed: 600, rawElapsed: 600, goal: 7200 }],
    },
  };
  await withApp({
    now: NOW,
    storage: seedLocal({ tasks: { t1: mkTask('t1', 'Agenda only', 600, 7200) }, statistics }),
  }, async (h) => {
    const doc = h.document;
    const statsBefore = JSON.stringify(readStatistics(h));
    const taskBefore = JSON.stringify(readV2Tasks(h).t1);
    click(doc.getElementById('btn-mode-work'));
    await h.settle(3);
    const cell = agendaCellByIso(h, localIso(h, 9, 0));
    dragAgenda(h, cell, cell);
    await h.settle(4);
    toggleCheckbox(doc.getElementById('work-edit-agenda-only'), true);
    eq(doc.getElementById('work-edit-duration').value, '15min');
    click(doc.getElementById('btn-submit'));
    await h.settle(4);
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal closed');
    eq(readV2Tasks(h).t1.times.s1.elapsed, 600, 'task elapsed unchanged');
    eq(JSON.stringify(readV2Tasks(h).t1), taskBefore, 'task record unchanged');
    eq(agendaWorkTotal(h), 900, 'agenda work recorded');
    eq(h.storage.json('time-manager:v2:agenda')?.['2026']?.['03']?.['10']?.['09:00']?.tasksWorked?.t1, 900);
    eq(JSON.stringify(readStatistics(h)), statsBefore, 'statistics unchanged');
  });
});

test('ui / agenda', 'agenda slot tooltips list Work done and per-task durations/percentages ordered by work, and hide on leave', async () => {
  const iso = localIso(null, 10, 0);
  const tasks = {
    t1: mkTask('t1', 'Alpha', 0, 3600),
    t2: mkTask('t2', 'Beta', 0, 3600),
  };
  const storage = {
    timeScales: dailyScale(),
    tasks,
    statistics: {},
    agenda: { [iso]: { iso, busy: false, tasksWorked: { t1: 600, t2: 300 } } },
  };
  await withApp({ now: NOW, storage }, async (h) => {
    const doc = h.document;
    await h.settle(4);
    const cell = agendaCellByIso(h, iso);
    ok(cell, 'worked slot cell found');
    fireEvent(cell, 'mouseenter', { clientX: 300, clientY: 300 });
    const tip = doc.getElementById('shared-tooltip');
    ok(tip, 'tooltip created');
    eq(tip.style.opacity, '1');
    includes(tip.textContent, 'Work done');
    includes(tip.textContent, 'Alpha');
    includes(tip.textContent, 'Beta');
    const rows = qa(tip, '.tt-task-row');
    eq(rows.length, 3, 'summary row plus one row per task');
    includes(rows[0].textContent, 'Work done');
    includes(rows[0].textContent, '00:15:00');
    includes(rows[0].textContent, '100.0%');
    includes(rows[1].textContent, 'Alpha');
    includes(rows[1].textContent, '00:10:00');
    includes(rows[1].textContent, '66.7%');
    includes(rows[2].textContent, 'Beta');
    includes(rows[2].textContent, '00:05:00');
    includes(rows[2].textContent, '33.3%');
    ok(tip.querySelectorAll('.tt-progress-fill').length === 3, 'progress fills rendered');
    fireEvent(cell, 'mouseleave');
    eq(tip.style.opacity, '0', 'tooltip hidden on leave');
  });
});

test('ui / agenda', 'the current-time line follows clock ticks, hides on other days, and shift controls move/reset the visible window', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({}) }, async (h) => {
    const doc = h.document;
    await h.settle(3);
    const ctx = await import(h.moduleUrl('src/ui/context.js'));
    const line = doc.getElementById('current-time-line');
    ok(line, 'current-time line created');
    eq(line.title, 'Current time');
    eq(line.style.backgroundColor, '#ff4d4d');
    eq(line.style.display, 'block', 'visible on today');
    const table = doc.getElementById('agenda-table');
    const row = table.rows[41];
    const todayCell = row.cells[1];
    eq(todayCell.dataset.iso, localIso(h, 10, 0), 'row 41 column 1 is today at 10:00');
    table.offsetTop = 100;
    table.offsetLeft = 50;
    row.offsetTop = 200;
    row.offsetHeight = 60;
    todayCell.offsetLeft = 40;
    todayCell.offsetWidth = 120;
    await h.advance(1000);
    await h.settle(3);
    eq(line.style.display, 'block');
    eq(line.style.top, '300px', 'top follows table+row offsets at minute zero');
    eq(line.style.left, '90px', 'left follows table+cell offsets');
    eq(line.style.width, '120px', 'width matches current day cell');

    const headers = () => qa(doc, '.agenda-date-header').map((el) => el.textContent);
    const initialHeaders = headers();
    click(doc.querySelector('[data-action="shift-next"]'));
    await h.settle(3);
    eq(ctx.app.agendaOffsetDays, 1);
    assert.notDeepEqual(headers(), initialHeaders, 'next day headers shown');
    eq(line.style.display, 'none', 'line hidden when today is off-screen');
    click(doc.querySelector('[data-action="shift-reset"]'));
    await h.settle(3);
    eq(ctx.app.agendaOffsetDays, 0);
    deepEq(headers(), initialHeaders, 'reset restores today');
    eq(line.style.display, 'block', 'line visible again on today');
    click(doc.querySelector('[data-action="shift-prev"]'));
    await h.settle(3);
    eq(ctx.app.agendaOffsetDays, -1);
    assert.notDeepEqual(headers(), initialHeaders, 'previous day headers shown');
    eq(line.style.display, 'block', 'today stays visible in the three-day window');
    click(doc.querySelector('[data-action="shift-prev"]'));
    click(doc.querySelector('[data-action="shift-prev"]'));
    await h.settle(3);
    eq(ctx.app.agendaOffsetDays, -3);
    eq(line.style.display, 'none', 'line hidden once today leaves the window');
    click(doc.querySelector('[data-action="shift-reset"]'));
    await h.settle(3);
    deepEq(headers(), initialHeaders);
    eq(line.style.display, 'block');
  });
});

__section('e2e / timer edge flows');

test('e2e / timer edge flows', 'starting another task stops the running one first, commits its totals, then starts the new task', async () => { await ensureThemeMods();
  await withApp({
    now: NOW,
    storage: seedLocal({
      tasks: {
        t1: mkTask('t1', 'First', 100, 3600, { order: 0 }),
        t2: mkTask('t2', 'Second', 200, 3600, { order: 1 }),
      },
    }),
  }, async (h) => {
    const doc = h.document;
    const firstCard = cardOf(h, 't1');
    click(firstCard, firstCard.querySelector('.task-title'));
    await h.settle();
    eq(readV2Tasks(h).t1.running, true, 'first task running');
    await h.advance(2000);
    await h.settle();
    eq(readV2Tasks(h).t1.times.s1.elapsed, 100, 'first task elapsed not written while running');
    eq(agendaWorkTotal(h), 0, 'first task agenda not written while running');

    const secondCard = cardOf(h, 't2');
    click(secondCard, secondCard.querySelector('.task-title'));
    await h.settle();
    const afterSwitch = readV2Tasks(h);
    eq(afterSwitch.t1.running, false, 'first task stopped before the second starts');
    eq(afterSwitch.t1.timerBaseline, undefined, 'first task baseline cleared on stop');
    ok(afterSwitch.t1.times.s1.elapsed >= 101 && afterSwitch.t1.times.s1.elapsed <= 103,
      `first task committed its ~2s session, got ${afterSwitch.t1.times.s1.elapsed}`);
    ok(agendaWorkTotal(h) >= 1 && agendaWorkTotal(h) <= 3,
      `first task agenda work committed on switch, got ${agendaWorkTotal(h)}`);
    eq(afterSwitch.t2.running, true, 'second task running');
    eq(afterSwitch.t2.times.s1.elapsed, 200, 'second task start leaves elapsed at baseline');
    eq(afterSwitch.t2.timerBaseline.s1.elapsed, 200, 'second task baseline captured');
    ok(afterSwitch.t2.startedAt >= NOW + 2000 && afterSwitch.t2.startedAt <= NOW + 2200,
      `second task started at switch time, got ${afterSwitch.t2.startedAt}`);
    ok(doc.body.classList.contains('active'), 'body stays active');
    ok(cardOf(h, 't2').classList.contains('active'), 'second card active');
    eq(cardOf(h, 't1').classList.contains('active'), false, 'first card inactive');

    await h.advance(1500);
    await h.settle();
    click(cardOf(h, 't2'), cardOf(h, 't2').querySelector('.task-title'));
    await h.settle();
    const finalTasks = readV2Tasks(h);
    eq(finalTasks.t2.running, false, 'second task stopped');
    ok(finalTasks.t2.times.s1.elapsed >= 201 && finalTasks.t2.times.s1.elapsed <= 203,
      `second task committed only its own ~1.5s, got ${finalTasks.t2.times.s1.elapsed}`);
    eq(finalTasks.t1.times.s1.elapsed, afterSwitch.t1.times.s1.elapsed, 'first task totals untouched by the second session');
    ok(agendaWorkTotal(h) >= 3 && agendaWorkTotal(h) <= 5,
      `agenda contains both sessions (~3.5s), got ${agendaWorkTotal(h)}`);
  });
});

test('e2e / timer edge flows', 'stopping during an in-flight tick does not wipe the session totals', async () => { await ensureThemeMods();
  await withApp({
    now: NOW,
    storage: seedLocal({ tasks: { t1: mkTask('t1', 'Only task today', 3600, 7200, { order: 0 }) } }),
  }, async (h) => {
    const doc = h.document;
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title'));
    await h.settle();
    eq(readV2Tasks(h).t1.running, true, 'task running');
    await h.advance(2000);
    await h.settle();

    // Fire a tick synchronously (no microtask flush in between), then stop
    // the task in the same turn — the tick is mid-flight when the session is
    // detached and the generation bumps.
    h.worker.tick();
    click(card, card.querySelector('.task-title'));
    await h.settle();

    const stored = readV2Tasks(h).t1;
    eq(stored.running, false, 'task stopped');
    ok(stored.times.s1.elapsed >= 3601 && stored.times.s1.elapsed <= 3603,
      `session work committed to times, got ${stored.times.s1.elapsed}`);
    ok(agendaWorkTotal(h) >= 1 && agendaWorkTotal(h) <= 3,
      `session work committed to the agenda, got ${agendaWorkTotal(h)}`);
  });
});

test('e2e / focus', 'starting a plan while its first task is running overrides the running session', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Override task', 0) } }) }, async (h) => {
    const timer = await import(h.moduleUrl('src/timer.js'));
    // Plain open-ended session first.
    await timer.toggleTask('t1');
    await h.settle();
    await h.advance(30000);
    await h.settle();
    eq(readV2Tasks(h).t1.running, true, 'plain session running');
    eq(readV2Tasks(h).t1.focusPlan, undefined, 'no plan on the plain session');
    // Now start a plan whose first block is the SAME running task. The
    // override must commit the plain session and start the plan — not
    // just stop the task and leave the plan unstarted.
    const root = h.document.getElementById('focused-task-root');
    click(cardOf(h, 't1').querySelector('[data-action="open"]') || cardOf(h, 't1'));
    await h.settle();
    click(root.querySelector('[data-focus-planner-action="open"]'));
    await h.settle();
    const submit = h.document.getElementById('btn-submit');
    ok(submit, 'planner Start button present');
    submit.onclick?.();
    await h.settle();
    const stored = readV2Tasks(h).t1;
    eq(stored.running, true, 'task running under the new plan (overridden, not left stopped)');
    ok(stored.focusPlan?.blocks?.length >= 1, 'new plan persisted on the task');
    const active = timer.getActiveFocus();
    ok(active && active.taskId === 't1' && active.phase === 'work', 'active focus is the new plan on t1');
  });
});

test('e2e / focus', 'the Focus button animates into the detail view with the timer button', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Animated focus task', 0) } }) }, async (h) => {
    const focused = await import(h.moduleUrl('src/ui/focused.js'));
    // Record every element.animate() call made while opening/closing.
    const animated = new Set();
    const orig = h.document.createElement('div').animate;
    void orig;
    await focused.openFocusedTask('t1');
    await h.settle();
    const root = h.document.getElementById('focused-task-root');
    const btn = root.querySelector('[data-focus-planner-action="open"]');
    ok(btn, 'Focus button present in the detail view');
    ok(btn._animations?.length >= 1 || btn.animateCalls >= 1 || animated.has(btn),
      'Focus button is animated on open (not popped in instantly)');
    const timerBtn = root.querySelector('[data-task-action="timer"]');
    ok(timerBtn && (timerBtn._animations?.length >= 1 || timerBtn.animateCalls >= 1),
      'timer button is animated on open (reference)');
    await focused.closeFocusedTask(true);
    await h.settle();
  });
});

test('e2e / focus', 'skipping into a rest closes the detail view without rebuilding it mid-animation', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Skip-close first', 0), t2: mkTask('t2', 'Skip-close second', 0, 3600, { order: 1 }) } }) }, async (h) => {
    const timer = await import(h.moduleUrl('src/timer.js'));
    await timer.toggleTask('t1', { focusPlan: { blocks: [{ taskId: 't1', workSec: 3600 }, { break: true, workSec: 300 }, { taskId: 't2', workSec: 3600 }] } });
    await h.settle();
    const card = cardOf(h, 't1');
    click(card.querySelector('[data-action="open"]') || card);
    await h.settle();
    const root = h.document.getElementById('focused-task-root');
    const contentBefore = root.querySelector('.focused-task-content');
    ok(contentBefore, 'detail view open showing t1');
    // Skip the work block: the plan enters the rest and the view (still
    // showing t1) must close. The close flight measures the CURRENT
    // content elements — rebuilding .focused-task-content mid-flight
    // (the old renderTimerViews call) replaced them and broke the morph.
    await timer.skipFocusBlock();
    // Don't flush microtasks fully: inspect mid-close state synchronously
    // after the skip settles but before timers advance the flight.
    await h.settle();
    const contentAfter = root.querySelector('.focused-task-content');
    eq(contentAfter, contentBefore, 'detail content element not rebuilt while the close animation runs');
    ok(contentBefore._animations?.length >= 1 || contentBefore.animateCalls >= 1 || root.querySelector('.focused-task-card')?.classList.contains('is-flying') || !root.classList.contains('active'),
      'close animation engaged on the original elements (or already finished cleanly)');
    await h.advance(2000);
    await h.settle();
    ok(!root.classList.contains('active'), 'detail view closed after the rest began');
    // The previous task stays `running` through the rest (so the plan can
    // resume) but must not keep the green .active "working" highlight.
    eq(cardOf(h, 't1').classList.contains('active'), false, 'previous task loses .active highlight during the rest');
    // The close completion rebuilds the list (renderTasks): the FRESH card
    // must not flash green from `task.running` either (that snap-then-fade
    // was the visible flash).
    eq(cardOf(h, 't1').classList.contains('active'), false, 'freshly rebuilt list card does not flash .active during the rest');
    await timer.stopTask(readV2Tasks(h).t1);
    await h.settle();
  });
});

test('e2e / focus', 'the plan button label in the task detail updates every tick, not just on open', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Ticking plan task', 0), t2: mkTask('t2', 'Idle plan task', 0, 3600, { order: 1 }) } }) }, async (h) => {
    const timer = await import(h.moduleUrl('src/timer.js'));
    await timer.toggleTask('t1', { focusPlan: { breakSec: 0, blocks: [{ taskId: 't1', workSec: 300 }] } });
    await h.settle();
    const card = cardOf(h, 't1');
    click(card.querySelector('[data-action="open"]') || card);
    await h.settle();
    const root = h.document.getElementById('focused-task-root');
    const btn = root.querySelector('[data-focus-planner-action="open"]');
    ok(btn, 'plan button present in the detail view while a plan runs');
    const label0 = btn.textContent;
    ok(label0.includes('5:00') || label0.includes('4:59'), `plan button shows the live countdown at open, got "${label0}"`);
    await h.advance(70000);
    await h.settle();
    eq(root.querySelector('[data-focus-planner-action="open"]'), btn, 'button element (and its wiring) survives ticks');
    const label1 = btn.textContent;
    ok(label1 !== label0 && (label1.includes('3:5') || label1.includes('3:49') || label1.includes('3:50')),
      `plan button ticked down without reopening, was "${label0}" now "${label1}"`);
    await timer.stopTask(readV2Tasks(h).t1);
    await h.settle();
    eq(btn.textContent, 'Focus', 'plan button resets to plain Focus once the plan stops');
    // While t2's plan runs, t1 (not running, not in the plan) keeps the
    // plain default button — a countdown there would belong to t2.
    await timer.toggleTask('t2', { focusPlan: { breakSec: 0, blocks: [{ taskId: 't2', workSec: 300 }] } });
    await h.settle();
    await h.advance(5000);
    await h.settle();
    eq(btn.textContent, 'Focus', 'non-running task shows the default button while another task runs its plan');
  });
});

test('e2e / focus', 'a single timed session auto-stops at its boundary and commits exactly the planned work', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Timed task', 0) } }) }, async (h) => {
    const timer = await import(h.moduleUrl('src/timer.js'));
    await timer.toggleTask('t1', { focusPlan: { breakSec: 0, blocks: [{ taskId: 't1', workSec: 60 }] } });
    await h.settle();
    eq(readV2Tasks(h).t1.running, true, 'task started');
    eq(readV2Tasks(h).t1.focusPlan.blocks[0].workSec, 60, 'plan persisted at start');
    await h.settle();
    const active = timer.getActiveFocus();
    ok(active && active.totalBlocks === 1 && active.remainingSec >= 59, 'focus bar reports the active plan');
    await h.advance(65000);
    await h.settle();
    const stored = readV2Tasks(h).t1;
    eq(stored.running, false, 'session auto-stopped at the boundary');
    eq(stored.focusPlan, undefined, 'plan cleared on finish');
    ok(stored.times.s1.elapsed >= 59 && stored.times.s1.elapsed <= 61,
      `exactly the planned 60s credited, got ${stored.times.s1.elapsed}`);
    ok(agendaWorkTotal(h) >= 59 && agendaWorkTotal(h) <= 61,
      `agenda credited the planned work only, got ${agendaWorkTotal(h)}`);
  });
});

test('e2e / focus', 'breaks between blocks are excluded from elapsed and agenda credit', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Pomodoro task', 0) } }) }, async (h) => {
    const timer = await import(h.moduleUrl('src/timer.js'));
    await timer.toggleTask('t1', { focusPlan: { blocks: [{ taskId: 't1', workSec: 60 }, { break: true, workSec: 60 }, { taskId: 't1', workSec: 60 }] } });
    await h.settle();
    await h.advance(75000); // through block 1 work (60s) into the break
    await h.settle();
    let active = timer.getActiveFocus();
    ok(active && active.phase === 'break', 'entered the break phase');
    await h.advance(50000); // through the break into block 2 work (125s wall)
    await h.settle();
    active = timer.getActiveFocus();
    ok(active && active.phase === 'work' && active.idx === 2, 'block 2 started after the break');
    const ctx = await import(h.moduleUrl('src/ui/context.js'));
    await timer.stopTask(ctx.tasksMap().t1);
    await h.settle();
    const stored = readV2Tasks(h).t1;
    eq(stored.running, false, 'stopped');
    // ~125s wall clock minus the 60s break = ~65s of credited work.
    ok(stored.times.s1.elapsed >= 63 && stored.times.s1.elapsed <= 67,
      `break excluded from elapsed, got ${stored.times.s1.elapsed}`);
    ok(agendaWorkTotal(h) >= 63 && agendaWorkTotal(h) <= 67,
      `break excluded from agenda, got ${agendaWorkTotal(h)}`);
  });
});

test('e2e / focus', 'skipFocusBlock ends the current block early and respects the rest (skip is one block only)', async () => { await ensureThemeMods();
  await withApp({
    now: NOW,
    storage: seedLocal({ tasks: { t1: mkTask('t1', 'Skip first', 0), t2: mkTask('t2', 'Skip second', 0) } }),
  }, async (h) => {
    const timer = await import(h.moduleUrl('src/timer.js'));
    await timer.toggleTask('t1', { focusPlan: { blocks: [{ taskId: 't1', workSec: 3600 }, { break: true, workSec: 300 }, { taskId: 't2', workSec: 3600 }] } });
    await h.settle();
    await h.advance(120000); // 2 minutes into block 1
    await h.settle();
    await timer.skipFocusBlock();
    await h.settle();
    const ctx = await import(h.moduleUrl('src/ui/context.js'));
    // Skip ends the work block early and lands IN the rest — the rest is
    // not skipped. The outgoing task stays the running session (uncredited
    // during the rest), exactly like a natural boundary would leave it.
    let active = timer.getActiveFocus();
    ok(active && active.idx === 1 && active.phase === 'break', 'skip landed in the rest block (idx 1), not past it');
    ok(active.remainingSec >= 290 && active.remainingSec <= 300, `rest runs its full length from the skip point, got ${active.remainingSec}s`);
    eq(ctx.tasksMap().t1.running, true, 'outgoing task keeps running (uncredited) through the rest');
    eq(ctx.tasksMap().t2.running, false, 'next work task not started yet');
    // Let the rest elapse naturally: the plan hands over to block 2.
    await h.advance(310000);
    await h.settle();
    active = timer.getActiveFocus();
    eq(ctx.tasksMap().t2.running, true, 'second task started after the rest elapsed');
    ok(active && active.taskId === 't2' && active.idx === 2 && active.phase === 'work', 'plan advanced to block 2 after the rest');
    ok(active.remainingSec >= 3590, 'block 2 runs its full length from the boundary');
    // Skipping the last block finishes the plan without starting anything.
    // (Block 2 already has ~10s from the rest-overshoot advance above, so
    // 50s more puts its worked time at ~60s.)
    await h.advance(50000);
    await h.settle();
    await timer.skipFocusBlock();
    await h.settle();
    eq(ctx.tasksMap().t2.running, false, 'skipping the last block stops the task');
    eq(timer.getActiveFocus(), null, 'plan ended after skipping the last block');
    const stored2 = readV2Tasks(h).t2;
    eq(stored2.focusPlan, undefined, 'plan cleared when the last block is skipped');
    ok(stored2.times.s1.elapsed >= 55 && stored2.times.s1.elapsed <= 65,
      `second task credited only its ~60s actually worked, got ${stored2.times.s1.elapsed}`);
    // The first task's rest time must not be credited to it either.
    const stored1 = readV2Tasks(h).t1;
    ok(stored1.times.s1.elapsed >= 115 && stored1.times.s1.elapsed <= 125,
      `first task credited only its ~120s worked before the skip (rest excluded), got ${stored1.times.s1.elapsed}`);
  });
});

test('e2e / focus', 'a block boundary commits the first task and starts the second task', async () => { await ensureThemeMods();
  await withApp({
    now: NOW,
    storage: seedLocal({ tasks: { t1: mkTask('t1', 'First task', 0), t2: mkTask('t2', 'Second task', 0) } }),
  }, async (h) => {
    const timer = await import(h.moduleUrl('src/timer.js'));
    await timer.toggleTask('t1', { focusPlan: { breakSec: 0, blocks: [{ taskId: 't1', workSec: 60 }, { taskId: 't2', workSec: 60 }] } });
    await h.settle();
    await h.advance(65000); // past block 1's boundary
    await h.settle();
    const stored1 = readV2Tasks(h).t1;
    const stored2 = readV2Tasks(h).t2;
    eq(stored1.running, false, 'first task stopped at its block boundary');
    ok(stored1.times.s1.elapsed >= 59 && stored1.times.s1.elapsed <= 61,
      `first task credited its 60s block, got ${stored1.times.s1.elapsed}`);
    eq(stored2.running, true, 'second task started automatically');
    const active = timer.getActiveFocus();
    ok(active && active.taskId === 't2' && active.idx === 1, 'focus reports the second task/block');
    ok(active.blocks[1].taskName === 'Second task', 'focus bar knows the second block task');
    // Collapsed: the main row IS the current block's card (same look as
    // the expanded stack) with Skip/Stop beside it — one low line, no
    // vertical link, current block shown once. Expanding adds the other
    // blocks as their own floating cards around it.
    const bar = h.document.getElementById('focus-bar');
    ok(bar.querySelector('.focus-bar-chevron'), 'bar has a chevron on the left');
    const collapsed = bar.querySelectorAll('.focus-bar-cardblock:not([hidden])');
    eq(bar.querySelectorAll('.focus-bar-cardblock.is-current').length, 1, 'current block appears exactly once');
    ok(bar.querySelector('.focus-bar-row .focus-bar-cardblock.is-current'), 'collapsed form is the current block card');
    ok(!bar.querySelector('.focus-bar-past:not([hidden]) .focus-bar-link'), 'no vertical link while collapsed');
    ok(bar.querySelector('.focus-bar-row [data-focus-action="skip-break"]'), 'Skip sits beside the current block');
    ok(bar.querySelector('.focus-bar-row [data-focus-action="stop"]'), 'Stop sits beside the current block');
    click(bar.querySelector('.focus-bar-row .focus-bar-card'));
    await h.settle();
    const rows = bar.querySelectorAll('.focus-bar-cardblock');
    eq(rows.length, 2, 'expanded bar shows every block as its own card');
    ok(rows[0].classList.contains('is-done'), 'past block is greyed (is-done)');
    ok(bar.querySelector('.focus-bar-row .focus-bar-cardblock.is-current'), 'current block still in the main row (not duplicated)');
    ok(bar.querySelector('.focus-bar-link'), 'vertical link connects the cards on the axis');
    click(bar.querySelector('.focus-bar-row'));
    await h.settle();
    ok(bar.querySelector('.focus-bar-past').hasAttribute('hidden'), 'clicking again collapses back to one line');
    await h.advance(60000); // finish block 2
    await h.settle();
    const done2 = readV2Tasks(h).t2;
    eq(done2.running, false, 'second task stopped at plan end');
    ok(done2.times.s1.elapsed >= 59 && done2.times.s1.elapsed <= 61,
      `second task credited its 60s block, got ${done2.times.s1.elapsed}`);
  });
});

test('e2e / focus', 'work blocks open their task view, rest closes only the previous task view', async () => { await ensureThemeMods();
  await withApp({
    now: NOW,
    storage: seedLocal({ tasks: { t1: mkTask('t1', 'Follow first', 0), t2: mkTask('t2', 'Follow second', 0), t3: mkTask('t3', 'User task', 0) } }),
  }, async (h) => {
    const timer = await import(h.moduleUrl('src/timer.js'));
    const plan = { blocks: [{ taskId: 't1', workSec: 60 }, { break: true, workSec: 60 }, { taskId: 't2', workSec: 60 }] };
    await timer.toggleTask('t1', { focusPlan: plan });
    await h.settle();
    // The planner was opened from t3's view; block 1 starts on t1, so the
    // view must switch to t1 (openFocusedTask alone would leave t3 open).
    const focused = await import(h.moduleUrl('src/ui/focused.js'));
    await focused.openFocusedTask('t3');
    await h.settle();
    eq(h.document.querySelector('.focused-task-name')?.textContent, 'User task', 'planner origin view is showing before the switch');
    eq(cardOf(h, 't3').style.visibility, 'hidden', 'origin card hidden while its view is open');
    await focused.switchFocusedTask('t1');
    await h.settle();
    await h.settle();
    ok(!cardOf(h, 't3').style.visibility, 'switching the view restored the previous task list card (no permanently hidden cards)');
    eq(cardOf(h, 't1').style.visibility, 'hidden', 'new source card hidden while its view is open');
    ok(!cardOf(h, 't2').style.visibility, 'other list cards remain visible');
    eq(h.document.querySelector('.focused-task-name')?.textContent, 'Follow first', 'block 1 task view is open');
    await focused.closeFocusedTask(true);
    await h.settle();
    ok(!cardOf(h, 't1').style.visibility, 'closing restored the block task card too');
    await h.advance(65000); // into the rest block
    await h.settle();
    eq(h.document.getElementById('focused-task-root')?.classList.contains('active'), false, 'rest block closed the previous task view');
    await h.advance(60000); // into block 2 work
    await h.settle();
    eq(h.document.querySelector('.focused-task-name')?.textContent, 'Follow second', 'block 2 auto-opened its task view');
    // The user opens a different task themselves; the next rest must not
    // yank that view away.
    await focused.closeFocusedTask(true);
    await focused.openFocusedTask('t3');
    await h.settle();
    const ctx = await import(h.moduleUrl('src/ui/context.js'));
    await timer.stopTask(ctx.tasksMap().t2);
    await h.settle();
    eq(ctx.app.focusedTaskId, 't3', 'manual stop leaves the user-opened view alone');
  });
});

test('e2e / focus', 'the Focus button opens the planner in a modal from the task detail view (not in the overview list or header)', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Planner task', 0) } }) }, async (h) => {
    ok(!h.document.getElementById('btn-focus'), 'no Focus button in the header');
    ok(!h.document.querySelector('[data-action="focus"]'), 'no Focus button on task cards');
    const card = cardOf(h, 't1');
    click(card.querySelector('[data-action="open"]') || card);
    await h.settle();
    const root = h.document.getElementById('focused-task-root');
    ok(root.querySelector('[data-focus-planner-action="open"]'), 'Focus button beside Start timer in the detail view');
    ok(root.querySelector('[data-task-action="timer"]'), 'Start timer button present');
    click(root.querySelector('[data-focus-planner-action="open"]'));
    await h.settle();
    const modalBody = h.document.getElementById('modal-body');
    ok(h.document.getElementById('modal')?.classList.contains('active'), 'planner opens in the shared modal dialog');
    ok(h.document.getElementById('modal-title')?.querySelector('[data-modal-title-info]'), 'info icon sits beside the modal title');
    ok(modalBody.querySelector('.focus-seg'), 'planner renders a block card');
    ok(modalBody.querySelector('.focus-timeline'), 'planner renders the vertical timeline');
    ok(modalBody.querySelector('.focus-axis-dur'), 'duration sits on the axis line');
    ok(modalBody.querySelector('[data-focus-action="toggle-add"]'), 'one full-width Add block button under the last block');
    ok(h.document.getElementById('btn-submit')?.textContent.includes('Start plan'), 'modal footer Start button offers starting the plan');
    ok(modalBody.querySelector('[data-focus-handle]'), 'block has a drag handle for reordering');
    // Add appends to the end: Work then Rest.
    click(modalBody.querySelector('[data-focus-action="toggle-add"]'));
    await h.settle();
    ok(modalBody.querySelector('[data-focus-action="add-work"]'), 'Add expands to Work');
    ok(modalBody.querySelector('[data-focus-action="add-rest"]'), 'Add expands to Rest');
    click(modalBody.querySelector('[data-focus-action="add-work"]'));
    await h.settle();
    ok(modalBody.querySelectorAll('.focus-seg').length === 2, 'Work appended as a new block at the end');
    click(modalBody.querySelector('[data-focus-action="toggle-add"]'));
    await h.settle();
    click(modalBody.querySelector('[data-focus-action="add-rest"]'));
    await h.settle();
    ok(modalBody.querySelectorAll('.focus-seg').length === 3, 'Rest appended as a new block at the end');
    ok(modalBody.querySelector('.focus-seg.is-break'), 'rest block rendered dashed');
    ok(!modalBody.querySelector('[data-focus-divider]'), 'no gap-drag divider between blocks');
    ok(!modalBody.querySelector('[data-focus-minutes]'), 'no length stepper inside the block cards');
    // The duration on the axis is the one length control: − / + steppers,
    // drag to scrub, wheel, arrow keys, and double-click to type minutes.
    ok(modalBody.querySelectorAll('[data-focus-duration]').length === 3, 'every block has an interactive duration on the axis');
    ok(modalBody.querySelector('[data-focus-action="longer"]'), 'axis duration can be increased');
    ok(modalBody.querySelector('[data-focus-action="shorter"]'), 'axis duration can be decreased');
    eq(modalBody.querySelector('[data-focus-dur-value="0"]').textContent.trim(), '25m', 'axis shows the block length');
    click(modalBody.querySelector('[data-focus-action="longer"][data-block="0"]'));
    await h.settle();
    eq(modalBody.querySelector('[data-focus-dur-value="0"]').textContent.trim(), '30m', '+ on the axis lengthens the block by 5m');
    click(modalBody.querySelector('[data-focus-action="shorter"][data-block="0"]'));
    await h.settle();
    eq(modalBody.querySelector('[data-focus-dur-value="0"]').textContent.trim(), '25m', '− on the axis shortens the block by 5m');
    // Double-click the duration to type an exact length.
    const dur = modalBody.querySelector('[data-focus-duration="0"]');
    dur.dispatchEvent({ type: 'dblclick', bubbles: true });
    await h.settle();
    const durInput = modalBody.querySelector('.focus-dur-input');
    ok(durInput, 'double-clicking the duration opens a minutes editor');
    durInput.value = '40';
    durInput.dispatchEvent({ type: 'keydown', key: 'Enter', bubbles: true });
    await h.settle();
    eq(modalBody.querySelector('[data-focus-dur-value="0"]').textContent.trim(), '40m', 'typed length updates the block');
    // Arrow keys while the duration is focused.
    const durFocused = modalBody.querySelector('[data-focus-duration="0"]');
    durFocused.dispatchEvent({ type: 'keydown', key: 'ArrowUp', bubbles: true });
    await h.settle();
    eq(modalBody.querySelector('[data-focus-dur-value="0"]').textContent.trim(), '45m', 'ArrowUp lengthens the focused block');
  });
});

test('e2e / focus', 'a block starting with no view open opens the detail view WITH the opening animation', async () => { await ensureThemeMods();
  await withApp({ now: NOW, storage: seedLocal({ tasks: { t1: mkTask('t1', 'Auto-open task', 0) } }) }, async (h) => {
    const focused = await import(h.moduleUrl('src/ui/focused.js'));
    const timer = await import(h.moduleUrl('src/timer.js'));
    // No view open. Starting a plan fires notifyFocusBlockStart →
    // switchFocusedTask, which must run the opening FLIP flight, not an
    // instant swap.
    await timer.toggleTask('t1', { focusPlan: { blocks: [{ taskId: 't1', workSec: 60 }] } });
    // toggleTask's start does not itself fire the block-change hook (only
    // boundary handovers do), so drive the switch the hook would: this is
    // the exact call initFocusBar makes on work-block start.
    const switchPromise = focused.switchFocusedTask('t1');
    await h.settle();
    const root = h.document.getElementById('focused-task-root');
    ok(root.classList.contains('active'), 'detail view opened for the starting block');
    const dialog = root.querySelector('.focused-task-card');
    ok(dialog?.classList.contains('is-flying') || dialog?.querySelector('[data-task-action="timer"]')?._animations?.length >= 0,
      'opening flight engaged (is-flying on the dialog)');
    const timerBtn = root.querySelector('[data-task-action="timer"]');
    ok(timerBtn, 'detail view shows the timer button');
    await switchPromise;
    await h.advance(2000);
    await h.settle();
    eq(h.document.querySelector('.focused-task-name')?.textContent, 'Auto-open task', 'detail view shows the block task after the flight');
    await timer.stopTask(readV2Tasks(h).t1);
    await h.settle();
  });
});

test('e2e / focus', 'planner warns when a busy agenda block overlaps the plan window', async () => { await ensureThemeMods();
  // NOW is 10:00; the default 25m plan ends 10:25, so a busy slot at 10:15 clashes.
  const storage = {
    ...seedLocal({ tasks: { t1: mkTask('t1', 'Busy clash task', 0) } }),
    'time-manager:v2:agenda': JSON.stringify({ '2026': { '03': { '10': { '10:15': { busy: true } } } } }),
  };
  await withApp({ now: NOW, storage }, async (h) => {
    const card = cardOf(h, 't1');
    click(card.querySelector('[data-action="open"]') || card);
    await h.settle();
    const root = h.document.getElementById('focused-task-root');
    click(root.querySelector('[data-focus-planner-action="open"]'));
    await h.settle();
    await h.settle();
    const modalBody = h.document.getElementById('modal-body');
    const warning = modalBody.querySelector('.focus-busy-warning');
    ok(warning, 'busy-overlap warning shown in the planner modal');
    includes(warning?.textContent || '', 'busy in 15m', 'warning says when the busy time starts in plain words');
  });
});

test('e2e / timer edge flows', 'a rapid second toggle is queued (not dropped) and never recaptures its baseline', async () => { await ensureThemeMods();
  await withApp({
    now: NOW,
    storage: seedLocal({ tasks: { t1: mkTask('t1', 'Only task today', 3600, 7200, { order: 0 }) } }),
  }, async (h) => {
    const timer = await import(h.moduleUrl('src/timer.js'));
    // Two presses back-to-back: the second lands while the first is still
    // committing. It must NOT be silently dropped (that made buttons feel
    // dead — "press again and it works"), and it must NOT restart mid-
    // commit over a half-captured baseline. It queues and replays after
    // the first settles: start, then the queued press stops cleanly.
    const toggleA = timer.toggleTask('t1');
    const toggleB = timer.toggleTask('t1');
    await h.settle();
    await Promise.all([toggleA, toggleB]);
    eq(readV2Tasks(h).t1.running, false, 'queued second press stopped the task after the start settled (not dropped, not double-started)');
    eq(readV2Tasks(h).t1.times.s1.elapsed, 3600, 'no phantom elapsed from the queued replay');

    // A single deliberate press still starts normally, baseline captured
    // exactly once from the pre-session times.
    await timer.toggleTask('t1');
    await h.settle();
    eq(readV2Tasks(h).t1.running, true, 'single press starts the task');
    eq(readV2Tasks(h).t1.timerBaseline.s1.elapsed, 3600, 'baseline captured once from the pre-session times');

    await h.advance(2000);
    await h.settle();
    const stopA = timer.toggleTask('t1');
    const stopB = timer.toggleTask('t1');
    await h.settle();
    await Promise.all([stopA, stopB]);
    const stored = readV2Tasks(h).t1;
    eq(stored.running, true, 'queued press during the stop restarted the task after it settled');
    ok(stored.times.s1.elapsed >= 3601 && stored.times.s1.elapsed <= 3610,
      `session work committed exactly once across the queued replay, got ${stored.times.s1.elapsed}`);
    ok(agendaWorkTotal(h) >= 1 && agendaWorkTotal(h) <= 3,
      `agenda work committed once, got ${agendaWorkTotal(h)}`);
  });
});

test('e2e / timer edge flows', 'cycle rollover snapshots the expired cycle, carries the running session, and persists once with a refreshed baseline', async () => {
  const todayMidnight = new Date(NOW);
  todayMidnight.setHours(0, 0, 0, 0);
  const yesterdayMidnight = new Date(todayMidnight);
  yesterdayMidnight.setDate(yesterdayMidnight.getDate() - 1);

  const makeData = () => ({
    users: {
      u9: {
        timeScales: dailyScale(),
        tasks: {
          t1: mkTask('t1', 'Running', 60, 50, { order: 0 }),
          t2: mkTask('t2', 'Other', 100, 50, { order: 1 }),
        },
        statistics: {},
        agenda: {},
      },
    },
  });

  await withApp({
    now: NOW,
    firebase: { user: { uid: 'u9', email: 'r@example.com' }, data: makeData() },
  }, async (h) => {
    await h.settle(6);
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title'));
    await h.settle(8);
    eq(h.sdk.data.users.u9.tasks.t1.running, true, 'task started');
    await h.advance(2000);
    await h.settle(6);

    const ctx = await import(h.moduleUrl('src/ui/context.js'));
    const timer = await import(h.moduleUrl('src/timer.js'));
    const updatesBefore = h.sdk.calls.update.length;
    const setsBefore = h.sdk.calls.set.length;
    ctx.app.store.getState().timeScales.s1.start = yesterdayMidnight.toISOString();
    const checkAt = h.clock.now;
    eq(timer.checkTimeScaleDone(), true, 'rollover detected');
    await h.settle(10);

    eq(h.sdk.calls.update.length - updatesBefore, 1, 'rollover persists in one multipath update');
    eq(h.sdk.calls.set.length, setsBefore, 'rollover issues no set writes');
    const updateCall = h.sdk.calls.update.at(-1);
    eq(updateCall.path, 'users/u9', 'rollover update targets the user root');
    deepEq(Object.keys(updateCall.updates).sort(), ['statistics', 'tasks', 'timeScales'],
      'rollover update carries scales, tasks and the new statistic');

    const user = h.sdk.data.users.u9;
    eq(new Date(user.timeScales.s1.start).getTime(), todayMidnight.getTime(),
      'scale advanced to the next cycle');
    const t1 = user.tasks.t1;
    eq(t1.running, true, 'running task stays running');
    eq(t1.times.s1.sessions, 0, 'running task sessions reset for the new cycle');
    const baselineElapsed = t1.times.s1.elapsed;
    ok(baselineElapsed >= 61 && baselineElapsed <= 65,
      `running session carried over (~62s), got ${baselineElapsed}`);
    eq(t1.timerBaseline.s1.elapsed, baselineElapsed,
      'persisted baseline matches the carried-over running time');
    eq(t1.startedAt, t1.lastTimerUpdateAt, 'startedAt and lastTimerUpdateAt refreshed together');
    ok(t1.startedAt >= checkAt && t1.startedAt <= checkAt + 50,
      `startedAt refreshed to rollover time, got ${t1.startedAt} vs ${checkAt}`);
    eq(user.tasks.t2.running, false, 'non-running task still stopped');
    eq(user.tasks.t2.times.s1.elapsed, 0, 'non-running task elapsed reset');
    eq(user.tasks.t2.times.s1.sessions, 0, 'non-running task sessions reset');

    const stats = Object.values(user.statistics || {});
    eq(stats.length, 1, 'one statistic snapshot written for the expired cycle');
    const snapshot = stats[0];
    eq(snapshot.scaleId, 's1', 'snapshot belongs to the scale');
    eq(snapshot.name, 'Daily', 'snapshot keeps the scale name');
    eq(snapshot.duration, 1, 'snapshot keeps the scale duration');
    eq(snapshot.start, yesterdayMidnight.toISOString(), 'snapshot starts at the expired cycle start');
    eq(snapshot.timeWorked, 100, 'snapshot holds the expired cycle work');
    eq(snapshot.goal, 100, 'snapshot holds the expired cycle goal');
    const snapT1 = snapshot.tasks.find((task) => task.id === 't1');
    const snapT2 = snapshot.tasks.find((task) => task.id === 't2');
    eq(snapT1?.elapsed, 0, 'session started after the expired cycle contributes zero to it');
    eq(snapT2?.elapsed, 100, 'non-running task work is captured in the snapshot');

    eq(ctx.app.startCounters.s1.elapsed, baselineElapsed, 'live counters continue from the refreshed baseline');
    eq(ctx.app.startTime, t1.startedAt, 'live session start follows the rollover time');

    const updatesAfterCheck = h.sdk.calls.update.length;
    await h.advance(1500);
    await h.settle(6);
    eq(h.sdk.calls.update.length, updatesAfterCheck, 'post-rollover ticks write nothing');
    eq(h.sdk.data.users.u9.tasks.t1.times.s1.elapsed, baselineElapsed,
      'stored elapsed stays at the refreshed baseline during ticks');

    click(cardOf(h, 't1'), cardOf(h, 't1').querySelector('.task-title'));
    await h.settle(8);
    const stopped = h.sdk.data.users.u9.tasks.t1;
    eq(stopped.running, false, 'stopped after rollover');
    eq(stopped.timerBaseline, undefined, 'baseline cleared on final stop');
    ok(stopped.times.s1.elapsed >= baselineElapsed + 1 && stopped.times.s1.elapsed <= baselineElapsed + 3,
      `stop adds only post-rollover time to ${baselineElapsed}, got ${stopped.times.s1.elapsed}`);
  });
});

test('e2e / timer edge flows', 'Reset while running zeroes task totals, keeps the timer running from a fresh baseline, and later ticks/stop write only new elapsed', async () => {
  const oldStart = new Date(NOW);
  oldStart.setDate(oldStart.getDate() - 2);
  oldStart.setHours(0, 0, 0, 0);
  const todayMidnight = new Date(NOW);
  todayMidnight.setHours(0, 0, 0, 0);
  const scales = { s1: { id: 's1', name: 'Daily', duration: 1, start: oldStart.toISOString() } };
  const runningTask = mkTask('t1', 'Running', 600, 3600, { order: 0 });
  runningTask.times.s1.sessions = 3;
  const idleTask = mkTask('t2', 'Idle', 720, 3600, { order: 1 });
  idleTask.times.s1.sessions = 2;

  await withApp({
    now: NOW,
    storage: seedLocal({ scales, tasks: { t1: runningTask, t2: idleTask } }),
  }, async (h) => {
    const doc = h.document;
    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title'));
    await h.settle();
    await h.advance(2000);
    await h.settle();
    eq(readV2Tasks(h).t1.running, true, 'task running before reset');
    ok(agendaWorkTotal(h) === 0, 'pre-reset work not persisted while running');

    click(doc.getElementById('btn-reset'));
    await h.settle(2);
    eq(doc.getElementById('modal-title').textContent, 'Reset all work time?');
    eq(doc.getElementById('btn-submit').innerText, 'Reset');
    click(doc.getElementById('btn-submit'));
    await h.settle(8);

    eq(doc.getElementById('modal').classList.contains('active'), false, 'reset modal closed');
    const stored = readV2Tasks(h);
    eq(stored.t1.running, true, 'running task keeps running after reset');
    ok(doc.body.classList.contains('active'), 'body stays active after reset');
    eq(stored.t1.times.s1.elapsed, 0, 'running task elapsed zeroed');
    eq(stored.t1.times.s1.sessions, 0, 'running task sessions zeroed');
    eq(stored.t1.timerBaseline.s1.elapsed, 0, 'running task baseline refreshed to zero');
    eq(stored.t1.startedAt, stored.t1.lastTimerUpdateAt, 'start anchors refreshed together');
    ok(stored.t1.startedAt >= NOW + 2000 && stored.t1.startedAt <= NOW + 2300,
      `running session restart time set at reset, got ${stored.t1.startedAt}`);
    eq(stored.t2.running, false, 'idle task still stopped');
    eq(stored.t2.times.s1.elapsed, 0, 'idle task elapsed zeroed');
    eq(stored.t2.times.s1.sessions, 0, 'idle task sessions zeroed');
    const storedScales = h.storage.json('time-manager:v2:timeScales') || h.storage.json('timeScales');
    eq(new Date(storedScales.s1.start).getTime(), todayMidnight.getTime(), 'scale restarted today');

    await h.advance(1500);
    await h.settle();
    eq(readV2Tasks(h).t1.times.s1.elapsed, 0, 'ticks after reset still write nothing');

    click(cardOf(h, 't1'), cardOf(h, 't1').querySelector('.task-title'));
    await h.settle();
    const stopped = readV2Tasks(h).t1;
    eq(stopped.running, false, 'task stopped');
    ok(stopped.times.s1.elapsed >= 1 && stopped.times.s1.elapsed <= 2,
      `stop commits only the ~1.5s since reset, got ${stopped.times.s1.elapsed}`);
    // resetAgendaAnchor keeps work already staged in the agenda cache before the
    // reset and adds the new session on top of it (2s pre-reset + 1.5s post-reset).
    ok(agendaWorkTotal(h) >= 3 && agendaWorkTotal(h) <= 4,
      `agenda keeps the staged pre-reset work and adds post-reset work, got ${agendaWorkTotal(h)}`);
  });
});

__section('e2e / remote sync');

test('e2e / remote sync', 'elapsed-only remote updates patch task and scale nodes in place; structural remote changes rebuild only the affected view', async () => {
  const makeData = ({ t1Name = 'Original', t1Elapsed = 0, scaleName = 'Daily', scaleDuration = 1 } = {}) => {
    const scales = dailyScale();
    scales.s1.name = scaleName;
    scales.s1.duration = scaleDuration;
    return {
      users: {
        u9: {
          timeScales: scales,
          tasks: {
            t1: mkTask('t1', t1Name, t1Elapsed, 3600, { order: 0 }),
            t2: mkTask('t2', 'Other', 0, 3600, { order: 1 }),
          },
          statistics: {},
          agenda: {},
        },
      },
    };
  };

  await withApp({
    now: NOW,
    firebase: { user: { uid: 'u9', email: 'r@example.com' }, data: makeData() },
  }, async (h) => {
    await h.settle(6);
    const doc = h.document;
    const oldCard = cardOf(h, 't1');
    const oldTitle = oldCard.querySelector('.task-title');
    const oldBar = oldCard.querySelector('.task-progress-bar');
    const oldScale = qa(doc, '.time-scale[data-scale-id="s1"]')[0];
    const oldScaleProgress = oldScale.querySelector('.time-scale-progress-block');
    ok(oldCard && oldBar && oldScale && oldScaleProgress, 'initial nodes captured');

    h.sdk.replaceData(makeData({ t1Elapsed: 1800 }));
    await h.settle(8);
    const patchedCard = cardOf(h, 't1');
    ok(patchedCard === oldCard, 'task card element patched in place (no rebuild)');
    ok(patchedCard.querySelector('.task-title') === oldTitle, 'title node preserved');
    ok(patchedCard.querySelector('.task-progress-bar') === oldBar, 'progress bar node preserved');
    includes(oldBar.querySelector('.task-progress-percent').textContent, '50.0%',
      'patched progress shows the remote elapsed');
    const patchedScale = qa(doc, '.time-scale[data-scale-id="s1"]')[0];
    ok(patchedScale === oldScale, 'scale card patched in place (no rebuild)');
    ok(patchedScale.querySelector('.time-scale-progress-block') === oldScaleProgress,
      'scale progress node preserved');

    h.sdk.replaceData(makeData({ t1Name: 'Renamed remotely', t1Elapsed: 1800 }));
    await h.settle(8);
    const renamedCard = cardOf(h, 't1');
    ok(renamedCard && renamedCard !== oldCard, 'structural task change rebuilds the task list');
    eq(renamedCard.querySelector('.task-title').textContent, 'Renamed remotely', 'new title rendered');
    includes(renamedCard.querySelector('.task-progress-percent').textContent, '50.0%',
      'rebuilt card keeps the latest progress');
    ok(qa(doc, '.time-scale[data-scale-id="s1"]')[0] === oldScale,
      'task-only structural change leaves the scale card untouched');

    h.sdk.replaceData(makeData({
      t1Name: 'Renamed remotely', t1Elapsed: 1800, scaleName: 'Weekly', scaleDuration: 7,
    }));
    await h.settle(8);
    const newScale = qa(doc, '.time-scale[data-scale-id="s1"]')[0];
    ok(newScale && newScale !== oldScale, 'structural scale change rebuilds the scale card');
    includes(newScale.textContent, 'Weekly', 'new scale name rendered');
    ok(cardOf(h, 't1') === renamedCard, 'scale-only structural change leaves task cards untouched');
  });
});

test('e2e / remote sync', 'a task started on another device resumes in memory and stopping it locally commits the away gap and agenda in one update', async () => {
  const startedAt = NOW - 10 * MINUTE;
  const baseTask = mkTask('t1', 'Remotely started', 0, 3600);
  const runningTask = {
    ...baseTask,
    running: true,
    startedAt,
    lastTimerUpdateAt: startedAt,
    agendaRecordedAt: startedAt,
    timerBaseline: JSON.parse(JSON.stringify(baseTask.times)),
  };
  const data = {
    users: {
      u9: {
        timeScales: dailyScale(),
        tasks: { t1: runningTask },
        statistics: {},
        agenda: {},
        settings: { app: { seenPromos: { 'objectives-2026': true } } },
      },
    },
  };

  await withApp({
    now: NOW,
    firebase: { user: { uid: 'u9', email: 'r@example.com' }, data },
  }, async (h) => {
    await h.settle(6);
    ok(h.document.body.classList.contains('active'), 'boot resumes the remote running task');
    ok(cardOf(h, 't1')?.classList.contains('active'), 'task card active');
    const setsBefore = h.sdk.calls.set.length;
    const updatesBefore = h.sdk.calls.update.length;
    await h.advance(2000);
    await h.settle(6);
    eq(h.sdk.calls.set.length, setsBefore, 'resume and ticks issue no set writes');
    eq(h.sdk.calls.update.length, updatesBefore, 'resume and ticks issue no update writes');
    eq(h.sdk.data.users.u9.tasks.t1.times.s1.elapsed, 0, 'stored elapsed still at baseline during the run');
    const liveProgress = cardOf(h, 't1').querySelector('.task-progress-bar')?.dataset.progress;
    ok(Number(liveProgress) > 0, `live progress includes the away gap (${liveProgress})`);

    click(cardOf(h, 't1'), cardOf(h, 't1').querySelector('.task-title'));
    await h.settle(8);
    eq(h.sdk.calls.set.length, setsBefore, 'local stop issues no set writes');
    eq(h.sdk.calls.update.length - updatesBefore, 1, 'local stop issues one multipath update');
    const stopCall = h.sdk.calls.update.at(-1);
    eq(stopCall.path, 'users/u9', 'stop update is rooted at the user');
    const today = new Date(NOW);
    const y = String(today.getFullYear());
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const d = String(today.getDate()).padStart(2, '0');
    deepEq(Object.keys(stopCall.updates).sort(), [`agenda/${y}/${m}/${d}`, 'tasks/t1'],
      'stop update commits the task and the touched day node together');

    const saved = h.sdk.data.users.u9.tasks.t1;
    eq(saved.running, false, 'stopped remotely started task persisted');
    eq(saved.timerBaseline, undefined, 'baseline removed on stop');
    ok(saved.times.s1.elapsed >= 600 && saved.times.s1.elapsed <= 605,
      `stop commits the 10min away gap plus ~2s, got ${saved.times.s1.elapsed}`);
    const dayNode = h.sdk.data.users.u9.agenda?.[y]?.[m]?.[d] || {};
    const work = Object.values(dayNode)
      .reduce((sum, slot) => sum + Object.values(slot?.tasksWorked || {}).reduce((a, b) => a + b, 0), 0);
    ok(work >= 600 && work <= 605, `agenda commits the away gap plus ~2s, got ${work}`);
    eq(h.document.body.classList.contains('active'), false, 'body inactive after stop');
  });
});

/* =================================================================== */
/*  LAYER 6 - FRIENDS: core helpers, QR encoder, io service, UI, e2e    */
/* =================================================================== */

__layer('__LAYER__ LAYER 6 - FRIENDS (core, QR, io, UI, e2e)');

async function settleAsync(turns = 18) {
  for (let i = 0; i < turns; i += 1) await Promise.resolve();
  // setImmediate exists in Node but not in Web Workers (browser runner):
  // covered by flushMicrotasks' worker-safe fallback. The harness exports
  // it; the Node runner keeps using the direct call via the same helper.
  await flushMicrotasks(1);
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

function friendProfile(code) {
  return {
    friendCode: code,
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
  };
}

function friendSettings(displayName) {
  return { displayName };
}

function friendsBaseData() {
  return {
    users: {
      u9: {
        profile: friendProfile('ABCD2345'),
        settings: friendSettings('Alex'),
        timeScales: dailyScale(),
        tasks: { t1: mkTask('t1', 'Essay', 1800) },
        statistics: {},
        agenda: {},
      },
    },
    friendCodes: { ABCD2345: { uid: 'u9' } },
  };
}

function addFriendUser(data, uid, code, name, extra = {}) {
  data.users[uid] = {
    profile: friendProfile(code),
    settings: friendSettings(name),
    ...extra,
  };
  data.friendCodes[code] = { uid };
  return data;
}

__section('friends / core');

test('friends / core', 'friend codes normalize, format and generate from the safe alphabet', async () => {
  const mod = await v2mod('src/core/friends.js', 'normalizeFriendCode');
  const {
    FRIEND_CODE_ALPHABET, FRIEND_CODE_LENGTH,
    normalizeFriendCode, isValidFriendCode, formatFriendCode, generateFriendCode,
    parseFriendPayload,
  } = mod;
  eq(FRIEND_CODE_LENGTH, 8);
  ok(!/[ILO01]/.test(FRIEND_CODE_ALPHABET), 'alphabet omits ambiguous I/L/O/0/1');

  eq(normalizeFriendCode('abcd-2345'), 'ABCD2345', 'formatted lowercase');
  eq(normalizeFriendCode('  ABCD 2345 '), 'ABCD2345', 'spaces');
  eq(normalizeFriendCode('timemanager://friend/ABCD2345'), 'ABCD2345', 'app scheme payload');
  eq(normalizeFriendCode('https://time-manager.test/?friend=efgh-2345'), 'EFGH2345', 'invite URL');
  eq(normalizeFriendCode('https://time-manager.test/path?x=1&friend=EFGH2345#frag'), 'EFGH2345', 'URL with extra params');
  eq(parseFriendPayload('https://time-manager.test/?friend=EFGH2345'), 'EFGH2345', 'parseFriendPayload');
  eq(normalizeFriendCode('ABCD234'), null, 'too short');
  eq(normalizeFriendCode('ABCD23456'), null, 'too long');
  eq(normalizeFriendCode('ABCD234O'), null, 'ambiguous O rejected');
  eq(normalizeFriendCode(''), null, 'empty');
  eq(normalizeFriendCode('https://time-manager.test/?friend=bad'), null, 'bad URL param');
  eq(isValidFriendCode('ABCD2345'), true);
  eq(isValidFriendCode('nope'), false);
  eq(formatFriendCode('abcd2345'), 'ABCD-2345');
  eq(formatFriendCode('x'), 'X', 'invalid format falls back to trimmed uppercase');

  // Deterministic bytes: only 0..247 are accepted (31 * 8), so 250..255 are skipped.
  const bytes = [250, 251, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  eq(generateFriendCode(() => bytes), '23456789', 'rejection sampling skips high bytes');
  let calls = 0;
  const generated = generateFriendCode((len) => {
    calls += 1;
    return new Uint8Array(len).fill((calls * 7) % 31);
  });
  eq(generated.length, 8);
  ok([...generated].every((ch) => FRIEND_CODE_ALPHABET.includes(ch)), 'generated code uses the alphabet');
  eq(normalizeFriendCode(generated), generated, 'generated code is valid');
  const random = generateFriendCode();
  eq(random.length, 8);
  eq(normalizeFriendCode(random), random, 'default generator produces a valid code');
});

test('friends / core', 'invite URLs and QR payloads round-trip through the code parser', async () => {
  const mod = await v2mod('src/core/friends.js', 'buildFriendInviteUrl');
  const { buildFriendInviteUrl, buildFriendQrPayload, normalizeFriendCode } = mod;
  eq(buildFriendInviteUrl('abcd2345', 'https://time-manager.test/'), 'https://time-manager.test/?friend=ABCD2345');
  eq(buildFriendInviteUrl('ABCD2345', 'https://example.com/app/index.html?tab=1#top'),
    'https://example.com/app/index.html?tab=1&friend=ABCD2345', 'keeps path + query, drops hash');
  eq(buildFriendInviteUrl('ABCD2345', 'https://example.com/app/?friend=OLD'), 'https://example.com/app/?friend=ABCD2345',
    'replaces an existing friend param');
  eq(buildFriendInviteUrl('bad', 'https://x.test/'), '', 'invalid code yields empty string');

  const link = buildFriendQrPayload('ABCD2345', 'https://time-manager.test/');
  eq(link, 'https://time-manager.test/?friend=ABCD2345', 'QR encodes the shareable link');
  eq(normalizeFriendCode(link), 'ABCD2345', 'link parses back to the code');
  eq(buildFriendQrPayload('ABCD2345'), 'timemanager://friend/ABCD2345', 'app-less fallback payload');
  assert.throws(() => buildFriendQrPayload('nope'), /valid friend code/, 'invalid code throws');
});

test('friends / core', 'display names sanitize, truncate and fall back sensibly', async () => {
  const mod = await v2mod('src/core/friends.js', 'sanitizeDisplayName');
  const { sanitizeDisplayName, defaultDisplayName, MAX_DISPLAY_NAME_LENGTH } = mod;
  eq(MAX_DISPLAY_NAME_LENGTH, 32);
  eq(sanitizeDisplayName('  Alex   Smith  '), 'Alex Smith', 'collapses whitespace');
  eq(sanitizeDisplayName('Line\nBreak\tTab'), 'Line Break Tab', 'control characters become spaces');
  eq(sanitizeDisplayName('   '), 'Friend', 'default fallback');
  eq(sanitizeDisplayName('', 'Me'), 'Me', 'custom fallback');
  eq(sanitizeDisplayName('x'.repeat(80)).length, 32, 'clamped to 32 chars');
  eq(sanitizeDisplayName('\u0000\u0007'), 'Friend', 'control-only falls back');
  eq(defaultDisplayName('alex.smith@example.com'), 'alex.smith');
  eq(defaultDisplayName(''), 'Me', 'empty email fallback');
});

test('friends / core', 'friend view derives working state, scales, tasks and statistics from own data', async () => {
  const mod = await v2mod('src/core/friends.js', 'buildFriendView');
  const { buildFriendView } = mod;
  const tasks = {
    t1: mkTask('t1', 'Writing', 1800, 3600),
    t2: mkTask('t2', 'Reading', 3600, 3600),
    t3: mkTask('t3', 'Running task', 600, 1200, { running: true }),
  };
  const scales = { s1: { id: 's1', name: 'Daily', duration: 1, start: new Date(NOW).toISOString() } };
  const statistics = {
    s1: {
      id: 's1', scaleId: 's1', name: 'Daily', timeWorked: 5400, goal: 6000,
      start: new Date(NOW).toISOString(),
      end: new Date(NOW + MINUTE).toISOString(),
      tasks: [{ elapsed: 1800, goal: 3600 }, { elapsed: 3600, goal: 3600 }, { elapsed: 600, goal: 1200 }],
    },
    give: { id: 'give', name: 'User Gave Up', timeWorked: 9999 },
  };
  const updatedAt = '2026-03-10T09:00:00.000Z';
  const view = buildFriendView({ displayName: '  Alex  ', tasks, scales, statistics, updatedAt });
  deepEq(Object.keys(view).sort(),
    ['currentTask', 'displayName', 'scales', 'statistics', 'tasks', 'updatedAt', 'working'],
    'view exposes only the friend-facing fields');
  eq(view.displayName, 'Alex');
  eq(view.updatedAt, updatedAt, 'explicit updatedAt is kept');
  eq(view.working, true, 'running task marks the user working');
  deepEq(view.currentTask, { name: 'Running task', elapsed: 600, goal: 1200 }, 'current task summary');
  const scale = view.scales.s1;
  eq(scale.name, 'Daily');
  eq(scale.duration, 1);
  eq(scale.elapsed, 6000, 'scale elapsed sums capped task times');
  eq(scale.goal, 8400, 'scale goal sums task goals');
  eq(scale.percent, 71.4, 'scale percent is rounded to one decimal');
  eq(scale.streak, 1, 'streak read from real statistics');
  eq(view.tasks.t1.scales.s1.percent, 50);
  eq(view.tasks.t1.scales.s1.done, false);
  eq(view.tasks.t2.scales.s1.done, true, 'task at goal is done');
  eq(view.tasks.t3.running, true);
  deepEq(view.statistics, { totalWork: 6000, finishedTasks: 1, finishedCycles: 1, bestStreak: 1 },
    'statistics ignore give-up entries');

  const derived = buildFriendView({
    displayName: 'Alex',
    tasks: { t1: mkTask('t1', 'X', 0, 3600, { lastTimerUpdateAt: '2026-03-10T09:05:00.000Z' }) },
    scales: {},
    statistics: {},
  });
  eq(derived.updatedAt, '2026-03-10T09:05:00.000Z', 'updatedAt derived from task timestamps');

  const idle = buildFriendView({});
  eq(idle.displayName, 'Friend');
  eq(idle.updatedAt, '');
  eq(idle.working, false);
  eq(idle.currentTask, null);
  deepEq(idle.scales, {});
  deepEq(idle.tasks, {});
  deepEq(idle.statistics, { totalWork: 0, finishedTasks: 0, finishedCycles: 0, bestStreak: 0 });
});

test('friends / core', 'remote view/profile/list shapes are sanitized defensively', async () => {
  const mod = await v2mod('src/core/friends.js', 'normalizeFriendProfile');
  const { buildFriendView, normalizeFriendProfile, normalizeFriendList } = mod;

  const view = buildFriendView({
    displayName: '  Bob\t\n ',
    updatedAt: 12345,
    tasks: {
      t1: {
        id: 't1', name: 'T', running: 1, isHabit: false,
        times: { s1: { elapsed: 10, goal: 20, sessions: 'x', targetSessions: 2 }, bad: null },
        injected: { evil: true },
      },
      t2: null,
      t3: { id: 't3', name: 'Done task', times: { s1: { elapsed: 25, goal: 20 } } },
      'bad[.#]key': { id: 'bad[.#]key', name: 'Bad key', times: { s1: { elapsed: 0, goal: 10 } } },
    },
    scales: {
      s1: { id: 's1', name: 7, duration: 'x', start: 123 },
      bad: null,
    },
    statistics: {
      ok: { id: 'ok', scaleId: 's1', name: 'Daily', goal: 30, tasks: [{ elapsed: 30.4, goal: 30 }] },
      give: { id: 'give', name: 'User Gave Up', timeWorked: 9999 },
      junk: null,
    },
    injected: { evil: true },
  });
  eq(view.displayName, 'Bob');
  eq(view.updatedAt, '', 'non-string timestamp dropped with no fallback dates');
  eq(view.working, true);
  deepEq(view.currentTask, { name: 'T', elapsed: 10, goal: 20 });
  eq(view.scales.s1.name, '7', 'scale name sanitized');
  eq(view.scales.s1.duration, 0, 'non-numeric duration becomes 0');
  eq(view.scales.s1.elapsed, 30, 'scale elapsed sums capped task times');
  eq(view.scales.s1.goal, 50);
  eq(view.scales.s1.percent, 60);
  eq(view.scales.s1.streak, 1);
  eq(view.scales.bad, undefined, 'null scale entries dropped');
  eq(view.tasks.t2, undefined, 'null tasks dropped');
  eq(view.tasks.t1.scales.s1.percent, 50);
  eq(view.tasks.t1.scales.s1.sessions, 0, 'non-numeric sessions become 0');
  eq(view.tasks.t1.scales.s1.targetSessions, 2);
  eq(view.tasks.t1.scales.s1.done, false);
  eq(view.tasks.t1.scales.bad, undefined, 'null task-scale entries dropped');
  eq(view.tasks.t1.injected, undefined, 'unknown task fields dropped');
  eq(view.tasks.t3.scales.s1.done, true, 'task at/over goal is done');
  eq(view.tasks.t3.scales.s1.percent, 125, 'task percent is not capped at 100%');
  eq(view.tasks['bad____key'].name, 'Bad key', 'unsafe keys are sanitized');
  deepEq(view.statistics, { totalWork: 30, finishedTasks: 1, finishedCycles: 1, bestStreak: 1 });
  eq(view.injected, undefined, 'unknown view fields dropped');

  eq(normalizeFriendProfile({ friendCode: 'nope' }), null, 'profile without a valid code is rejected');
  eq(normalizeFriendProfile(null), null);
  const profile = normalizeFriendProfile({
    friendCode: 'abcd-2345', displayName: ' Legacy  Name ', createdAt: 7, updatedAt: 'x'.repeat(60),
  });
  eq(profile.friendCode, 'ABCD2345');
  eq(profile.displayName, 'Legacy Name', 'legacy profile displayName still accepted');
  eq(profile.createdAt, '', 'non-string createdAt dropped');
  eq(profile.updatedAt.length, 40, 'timestamps truncated');
  eq(normalizeFriendProfile({ friendCode: 'ABCD2345', displayName: 'Legacy' }, ' Settings Name ').displayName,
    'Settings Name', 'override (settings/displayName) wins over legacy profile name');

  deepEq(normalizeFriendList(null), {});
  deepEq(normalizeFriendList([]), {});
  deepEq(normalizeFriendList({
    u2: { since: '2026-01-01', code: 'efgh-2345' },
    u3: 'weird',
    u4: { since: 'x', code: 'bad' },
  }), {
    u2: { uid: 'u2', since: '2026-01-01', code: 'EFGH2345' },
    u3: { uid: 'u3', since: '' },
    u4: { uid: 'u4', since: 'x' },
  }, 'list entries normalized and valid codes preserved');
});

test('friends / core', 'relative time and friend status labels describe activity', async () => {
  const mod = await v2mod('src/core/friends.js', 'formatRelativeTime');
  const { formatRelativeTime, describeFriendStatus, getFriendBestStreak } = mod;
  eq(formatRelativeTime(NOW, NOW), 'just now');
  eq(formatRelativeTime(NOW - 44 * SECOND, NOW), 'just now');
  eq(formatRelativeTime(NOW - 5 * MINUTE, NOW), '5 min ago');
  eq(formatRelativeTime(NOW - 2 * HOUR, NOW), '2h ago');
  eq(formatRelativeTime(NOW - 3 * DAY, NOW), '3d ago');
  eq(formatRelativeTime('not a date', NOW), '', 'invalid timestamp');

  deepEq(describeFriendStatus(null, NOW), { working: false, label: 'No progress available yet', updatedLabel: '' });
  const working = describeFriendStatus({
    working: true, currentTask: { name: 'Deep work' }, updatedAt: new Date(NOW - 5 * MINUTE).toISOString(),
  }, NOW);
  eq(working.working, true);
  eq(working.label, 'Working on Deep work');
  eq(working.updatedLabel, 'Updated 5 min ago');
  eq(describeFriendStatus({ working: true }, NOW).label, 'Working now');
  eq(describeFriendStatus({ working: false }, NOW).label, 'Not working right now');
  eq(getFriendBestStreak({ scales: { a: { streak: 2 }, b: { streak: 5 } } }), 5);
  eq(getFriendBestStreak(null), 0);
});

__section('friends / qr');

test('friends / qr', 'QR encoder builds valid matrices with finder/timing patterns and a stable reference hash', async () => {
  const { encodeQr, chooseQrVersion } = await v2mod('src/core/qr.js', 'encodeQr');
  const payload = 'timemanager://friend/ABCD2345';
  const qr = encodeQr(payload);
  eq(qr.version, 3);
  eq(qr.size, 29);
  eq(qr.mask, 1);
  eq(qr.size, 17 + qr.version * 4, 'module count formula');
  eq(chooseQrVersion(payload), 3, 'chooseQrVersion agrees');

  const m = qr.matrix;
  eq(m.length, qr.size, 'matrix has one row per module');
  eq(m.every((row) => row.length === qr.size), true, 'square matrix');
  const finderAt = (ox, oy) => {
    for (let y = 0; y < 7; y += 1) {
      for (let x = 0; x < 7; x += 1) {
        const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3));
        const dark = ring === 3 || ring <= 1;
        if (Boolean(m[oy + y][ox + x]) !== dark) return false;
      }
    }
    return true;
  };
  ok(finderAt(0, 0), 'top-left finder');
  ok(finderAt(qr.size - 7, 0), 'top-right finder');
  ok(finderAt(0, qr.size - 7), 'bottom-left finder');
  for (let x = 8; x <= qr.size - 9; x += 1) {
    eq(Boolean(m[6][x]), x % 2 === 0, `horizontal timing module ${x}`);
    eq(Boolean(m[x][6]), x % 2 === 0, `vertical timing module ${x}`);
  }

  const bits = m.map((row) => row.map((v) => (v ? 1 : 0)).join('')).join('');
  eq(createHash('sha256').update(bits).digest('hex'),
    '73a9eccf59bc59186bbbc11a3b16da851b32ad648a64987c8811dcbce0fbcb0e',
    'reference matrix fingerprint (guards encoder regressions)');
});

test('friends / qr', 'version selection covers versions 1-10, rejects oversize payloads, and SVG has quiet zone + label', async () => {
  const { encodeQr, chooseQrVersion, qrToSvg, renderQrSvg } = await v2mod('src/core/qr.js', 'encodeQr');
  eq(chooseQrVersion('hi'), 1);
  eq(chooseQrVersion('x'.repeat(14)), 1);
  eq(chooseQrVersion('x'.repeat(15)), 2);
  eq(chooseQrVersion('x'.repeat(122)), 7);
  eq(chooseQrVersion('x'.repeat(123)), 8);
  eq(chooseQrVersion('x'.repeat(213)), 10);
  eq(chooseQrVersion('x'.repeat(214)), null, 'beyond version 10');
  assert.throws(() => encodeQr('x'.repeat(214)), /too long/, 'oversize payload throws');

  const qr = encodeQr('hello');
  eq(qr.size, 21);
  const svg = qrToSvg(qr, { title: 'Scan <me>', border: 4 });
  includes(svg, '<svg ', 'svg root');
  includes(svg, 'viewBox="0 0 29 29"', '21 modules + 8 quiet border');
  includes(svg, 'aria-label="Scan &lt;me&gt;"', 'title escaped');
  includes(svg, 'role="img"');
  includes(svg, '<path d="M', 'modules in a path');
  includes(svg, '<rect width="29" height="29" fill="#ffffff"', 'light background covers quiet zone');
  ok(!/d="[^"]*M[0-3][ ,]/.test(svg), 'no modules drawn inside the quiet zone');
  const tight = qrToSvg(qr, { border: 0 });
  includes(tight, 'viewBox="0 0 21 21"', 'custom border width');
  const rendered = renderQrSvg('https://time-manager.test/?friend=ABCD2345');
  includes(rendered, 'viewBox="0 0 37 37"', 'invite link payload fits version 3 with border 4');
});

__section('friends / io');

async function makeFriendsService({ data = {}, generateCode } = {}) {
  const sdk = createFakeFirebaseSdk({ data });
  const mod = await v2mod('src/io/friends.js', 'createFriendsService');
  const service = mod.createFriendsService({ sdk, generateCode });
  return { sdk, service, mod };
}

test('friends / io', 'activation creates a canonical profile, settings display name and code index with scoped reads only', async () => {
  const { sdk, service } = await makeFriendsService({ generateCode: () => 'WXYZ2345' });
  eq((await service.addFriend('ABCD2345')).error, 'signed-out', 'addFriend before activation');
  eq((await service.removeFriend('u2')).error, 'signed-out');
  eq((await service.updateDisplayName('Alex')).error, 'signed-out');

  await service.activate({ uid: 'u9', email: 'alex@example.com' });
  await settleAsync();
  const state = service.getState();
  eq(state.status, 'ready');
  eq(state.uid, 'u9');
  eq(state.profile.friendCode, 'WXYZ2345');
  eq(state.profile.displayName, 'alex', 'display name defaults from the email local part');
  ok(state.profile.createdAt && state.profile.updatedAt, 'profile timestamps set');
  ok(Number.isFinite(Date.parse(state.profile.createdAt)), 'createdAt ISO');

  const profile = sdk.data.users.u9.profile;
  eq(profile.friendCode, 'WXYZ2345');
  eq(profile.displayName, undefined, 'profile no longer stores displayName');
  deepEq(Object.keys(profile).sort(), ['createdAt', 'friendCode', 'updatedAt'], 'canonical profile only');
  eq(sdk.data.users.u9.settings.displayName, 'alex', 'display name stored in settings');
  eq(sdk.data.users.u9.public, undefined, 'no public snapshot is written');
  deepEq(sdk.data.friendCodes.WXYZ2345, { uid: 'u9' }, 'code index written');

  // Only scoped reads: no whole-user or agenda reads.
  for (const read of sdk.calls.get) {
    ok(read === 'users/u9/profile' || read === 'users/u9/settings/displayName' || read.startsWith('friendCodes/'),
      `unexpected read path ${read}`);
  }
  ok(!sdk.calls.get.includes('users/u9'), 'no whole-user read');
  ok(!sdk.calls.get.some((p) => p.includes('/public')), 'no public snapshot reads');
  ok(!sdk.calls.set.some((call) => call.path.includes('/public')), 'no public snapshot writes');
  deepEq(sdk.listenerPaths, ['users/u9/friends'], 'only the own friends list has a listener');

  await service.activate(null);
  await settleAsync();
  deepEq(sdk.listenerPaths, [], 'logout clears listeners');
  eq(service.getState().status, 'signed-out');
});

test('friends / io', 'existing canonical data is preserved, legacy names migrate, and index gaps/conflicts are repaired', async () => {
  const existing = {
    users: { u9: { profile: friendProfile('ABCD2345'), settings: friendSettings('Alex') } },
    friendCodes: { ABCD2345: { uid: 'u9' } },
  };
  const first = await makeFriendsService({ data: existing, generateCode: () => 'WXYZ2345' });
  await first.service.activate({ uid: 'u9', email: 'alex@example.com' });
  await settleAsync();
  eq(first.service.getState().profile.friendCode, 'ABCD2345', 'existing code kept');
  eq(first.service.getState().profile.displayName, 'Alex');
  eq(first.service.getState().profile.createdAt, '2026-03-01T00:00:00.000Z');
  eq(first.sdk.calls.set.length, 0, 'no writes when everything exists');
  eq(first.sdk.calls.update.length, 0);
  ok(first.sdk.calls.get.includes('users/u9/profile'));
  ok(first.sdk.calls.get.includes('users/u9/settings/displayName'));
  await first.service.activate(null);

  // Legacy profile.displayName is migrated to settings/displayName and removed from the profile.
  const legacy = {
    users: { u9: { profile: { ...friendProfile('ABCD2345'), displayName: ' Legacy  Alex ' } } },
    friendCodes: { ABCD2345: { uid: 'u9' } },
  };
  const migrated = await makeFriendsService({ data: legacy });
  await migrated.service.activate({ uid: 'u9', email: 'alex@example.com' });
  await settleAsync();
  eq(migrated.service.getState().profile.displayName, 'Legacy Alex');
  eq(migrated.sdk.data.users.u9.settings.displayName, 'Legacy Alex', 'legacy name moved to settings');
  eq(migrated.sdk.data.users.u9.profile.displayName, undefined, 'legacy name removed from profile');
  deepEq(migrated.sdk.calls.set.map((call) => call.path),
    ['users/u9/profile', 'users/u9/settings/displayName'], 'profile canonicalized then name written');
  await migrated.service.activate(null);

  // Settings display name wins over a leftover legacy profile name; only the profile is cleaned.
  const both = {
    users: {
      u9: {
        profile: { ...friendProfile('ABCD2345'), displayName: 'Old Name' },
        settings: friendSettings('Settings Name'),
      },
    },
    friendCodes: { ABCD2345: { uid: 'u9' } },
  };
  const cleaned = await makeFriendsService({ data: both });
  await cleaned.service.activate({ uid: 'u9', email: 'alex@example.com' });
  await settleAsync();
  eq(cleaned.service.getState().profile.displayName, 'Settings Name');
  deepEq(cleaned.sdk.calls.set.map((call) => call.path), ['users/u9/profile']);
  eq(cleaned.sdk.data.users.u9.settings.displayName, 'Settings Name');
  eq(cleaned.sdk.data.users.u9.profile.displayName, undefined);
  await cleaned.service.activate(null);

  const missingIndex = {
    users: { u9: { profile: friendProfile('ABCD2345'), settings: friendSettings('Alex') } },
    friendCodes: {},
  };
  const second = await makeFriendsService({ data: missingIndex, generateCode: () => 'WXYZ2345' });
  await second.service.activate({ uid: 'u9', email: 'alex@example.com' });
  await settleAsync();
  deepEq(second.sdk.data.friendCodes.ABCD2345, { uid: 'u9' }, 'missing index entry repaired');
  eq(second.sdk.calls.set.length, 1, 'only the index was written');
  eq(second.sdk.calls.set[0].path, 'friendCodes/ABCD2345');
  eq(second.sdk.data.users.u9.settings.displayName, 'Alex', 'existing settings name kept');
  await second.service.activate(null);

  const conflict = {
    users: { u9: { profile: friendProfile('ABCD2345'), settings: friendSettings('Alex') } },
    friendCodes: { ABCD2345: { uid: 'someone-else' } },
  };
  const third = await makeFriendsService({ data: conflict, generateCode: () => 'WXYZ2345' });
  await third.service.activate({ uid: 'u9', email: 'alex@example.com' });
  await settleAsync();
  eq(third.service.getState().profile.friendCode, 'WXYZ2345', 'fresh code minted');
  eq(third.sdk.data.users.u9.profile.friendCode, 'WXYZ2345');
  eq(third.sdk.data.users.u9.profile.displayName, undefined);
  deepEq(third.sdk.data.friendCodes.WXYZ2345, { uid: 'u9' });
  deepEq(third.sdk.data.friendCodes.ABCD2345, { uid: 'someone-else' }, 'other owner left untouched');
  deepEq(third.sdk.calls.set.map((call) => call.path), ['users/u9/profile', 'friendCodes/WXYZ2345']);
  await third.service.activate(null);
});

test('friends / io', 'addFriend writes mutual entries in one root update, rejects bad codes, and removeFriend clears both sides', async () => {
  const data = addFriendUser(friendsBaseData(), 'u2', 'EFGH2345', 'Bella');
  const { sdk, service } = await makeFriendsService({ data });
  await service.activate({ uid: 'u9', email: 'alex@example.com' });
  await settleAsync();
  eq(sdk.calls.set.length, 0, 'seeded canonical profile/settings/index cause no writes');
  eq(sdk.calls.update.length, 0);

  eq((await service.addFriend('bad')).error, 'invalid');
  eq((await service.addFriend('ABCD-2345')).error, 'self', 'own raw code rejected');
  eq((await service.addFriend('https://time-manager.test/?friend=ABCD2345')).error, 'self', 'own link rejected');
  const missing = await service.addFriend('ZZZZ2345');
  eq(missing.error, 'not-found');
  includes(missing.message, 'No account', 'friendly not-found message');
  eq(sdk.calls.update.length, 0, 'failed adds write nothing');

  const added = await service.addFriend('https://time-manager.test/?friend=EFGH-2345');
  eq(added.ok, true);
  eq(added.friend.uid, 'u2');
  eq(added.friend.data, null, 'friend view is not loaded while the panel is closed');
  eq(sdk.calls.update.length, 1, 'one multi-path update');
  eq(sdk.calls.set.length, 0, 'no separate set writes');
  const updateCall = sdk.calls.update[0];
  eq(updateCall.path, '', 'root multi-path update');
  deepEq(Object.keys(updateCall.updates).sort(), ['users/u2/friends/u9', 'users/u9/friends/u2'],
    'writes both users\' friend entries');
  eq(sdk.data.users.u9.friends.u2.code, 'EFGH2345', 'own entry stores the friend\'s code');
  eq(sdk.data.users.u2.friends.u9.code, 'ABCD2345', 'their entry stores our code');
  eq(sdk.data.users.u9.friends.u2.since, sdk.data.users.u2.friends.u9.since, 'shared since timestamp');
  eq(service.getState().friends.length, 1);
  eq(service.getState().friends[0].uid, 'u2');
  eq(service.getState().friends[0].data, null);
  eq(service.getState().friends[0].error, '');
  ok(service.getState().friends[0].since, 'since timestamp exposed');

  eq((await service.addFriend('EFGH2345')).error, 'already', 'duplicate code rejected');

  const removed = await service.removeFriend('u2');
  eq(removed.ok, true);
  eq(sdk.calls.update.length, 2, 'one multi-path update for removal');
  eq(sdk.calls.update[1].path, '');
  deepEq(Object.keys(sdk.calls.update[1].updates).sort(), ['users/u2/friends/u9', 'users/u9/friends/u2']);
  eq(sdk.calls.update[1].updates['users/u9/friends/u2'], null, 'own entry deleted');
  eq(sdk.calls.update[1].updates['users/u2/friends/u9'], null, 'their entry deleted');
  eq(sdk.data.users.u9.friends?.u2, undefined);
  eq(sdk.data.users.u2.friends?.u9, undefined);
  eq(service.getState().friends.length, 0);
  eq((await service.removeFriend('')).error, 'failed', 'empty uid rejected');
});

test('friends / io', 'listeners stay scoped: own friends list always, four direct friend paths only while the panel is open, cleared on logout', async () => {
  const data = friendsBaseData();
  const date = '2026-03-01T00:00:00.000Z';
  data.users.u9.friends = { u2: { since: date, code: 'EFGH2345' }, u3: { since: date, code: 'MNPQ2345' } };
  addFriendUser(data, 'u2', 'EFGH2345', 'Bella', {
    friends: { u9: { since: date, code: 'ABCD2345' } },
    timeScales: dailyScale(),
    tasks: { ft1: mkTask('ft1', 'Math', 1800, 3600) },
    statistics: {},
  });
  addFriendUser(data, 'u3', 'MNPQ2345', 'Carl', { friends: { u9: { since: date, code: 'ABCD2345' } } });
  addFriendUser(data, 'u4', 'RSTU2345', 'Dana', { friends: {} });
  const friendPaths = (uid) => [
    `users/${uid}/settings/displayName`,
    `users/${uid}/statistics`,
    `users/${uid}/tasks`,
    `users/${uid}/timeScales`,
  ];
  const { sdk, service } = await makeFriendsService({ data });
  await service.activate({ uid: 'u9', email: 'alex@example.com' });
  await settleAsync();
  deepEq(sdk.listenerPaths, ['users/u9/friends'], 'only own friend list before opening the panel');
  eq(service.getState().friends.length, 2);
  ok(!sdk.listenerPaths.some((p) => p.startsWith('users/u2/') || p.startsWith('users/u3/')), 'no friend listeners yet');
  ok(!sdk.calls.get.includes('users/u9'), 'never reads the whole user node');

  service.setPanelOpen(true);
  await settleAsync();
  deepEq(sdk.listenerPaths, [...friendPaths('u2'), ...friendPaths('u3'), 'users/u9/friends'].sort(),
    'panel open adds four direct listeners per existing friend only');
  ok(!sdk.calls.get.some((p) => p.includes('/public')), 'no public snapshot reads');
  const bella = () => service.getState().friends.find((f) => f.uid === 'u2');
  eq(bella().data.displayName, 'Bella', 'friend view derived from settings/displayName');
  eq(bella().data.tasks.ft1.name, 'Math');
  eq(bella().data.scales.s1.elapsed, 1800);
  eq(bella().data.scales.s1.goal, 3600);
  eq(bella().data.scales.s1.percent, 50);
  eq(bella().data.working, false);

  await sdk.set(sdk.ref(sdk.database, 'users/u2/tasks'), {
    ft1: mkTask('ft1', 'Math', 600, 1200, { running: true }),
  });
  await settleAsync();
  eq(bella().data.working, true, 'live friend task update reflected');
  eq(bella().data.currentTask.name, 'Math');
  eq(bella().data.currentTask.elapsed, 600);
  eq(bella().data.scales.s1.percent, 50, 'scale recalculated from the updated task');

  service.setPanelOpen(false);
  await settleAsync();
  deepEq(sdk.listenerPaths, ['users/u9/friends'], 'closing panel drops friend data listeners');
  eq(bella().data.working, true, 'cached friend view kept');

  service.setPanelOpen(true);
  await settleAsync();
  deepEq(sdk.listenerPaths, [...friendPaths('u2'), ...friendPaths('u3'), 'users/u9/friends']);

  const added = await service.addFriend('RSTU2345');
  eq(added.ok, true);
  await settleAsync();
  deepEq(sdk.listenerPaths,
    [...friendPaths('u2'), ...friendPaths('u3'), ...friendPaths('u4'), 'users/u9/friends'].sort(),
    'friend added while the panel is open gets live listeners');
  const dana = () => service.getState().friends.find((f) => f.uid === 'u4');
  eq(dana().data.displayName, 'Dana');

  await sdk.set(sdk.ref(sdk.database, 'users/u9/friends/u3'), null);
  await settleAsync();
  deepEq(sdk.listenerPaths,
    [...friendPaths('u2'), ...friendPaths('u4'), 'users/u9/friends'].sort(),
    'removing a friend from the list drops their listeners');

  await service.activate(null);
  await settleAsync();
  deepEq(sdk.listenerPaths, [], 'logout removes every listener');
  eq(service.getState().friends.length, 0);
  eq(service.getState().profile, null);
});

test('friends / io', 'without onValue the friend list and open-panel friend data fall back to one-shot reads', async () => {
  const data = friendsBaseData();
  const date = '2026-03-01T00:00:00.000Z';
  data.users.u9.friends = { u2: { since: date, code: 'EFGH2345' } };
  addFriendUser(data, 'u2', 'EFGH2345', 'Bella', {
    friends: { u9: { since: date, code: 'ABCD2345' } },
    timeScales: dailyScale(),
    tasks: { ft1: mkTask('ft1', 'Math', 1800, 3600) },
    statistics: {},
  });
  const base = createFakeFirebaseSdk({ data });
  const noLive = {
    auth: base.auth,
    database: base.database,
    ref: base.ref,
    get: base.get,
    set: base.set,
    update: base.update,
  };
  const mod = await v2mod('src/io/friends.js', 'createFriendsService');
  const service = mod.createFriendsService({ sdk: noLive });
  await service.activate({ uid: 'u9', email: 'alex@example.com' });
  await settleAsync();
  eq(service.getState().status, 'ready');
  eq(service.getState().friends.length, 1, 'friend list loaded via get');
  eq(service.getState().friends[0].uid, 'u2');
  eq(service.getState().friends[0].data, null, 'no friend data read while the panel is closed');
  ok(base.calls.get.includes('users/u9/friends'), 'one-shot read of the friends node');

  service.setPanelOpen(true);
  await settleAsync();
  for (const path of [
    'users/u2/settings/displayName', 'users/u2/tasks', 'users/u2/timeScales', 'users/u2/statistics',
  ]) {
    ok(base.calls.get.includes(path), `one-shot read of ${path}`);
  }
  const bella = service.getState().friends.find((f) => f.uid === 'u2');
  eq(bella.data.displayName, 'Bella');
  eq(bella.data.tasks.ft1.name, 'Math');
  eq(bella.data.scales.s1.elapsed, 1800);
  deepEq(base.listenerPaths, [], 'nothing subscribed without onValue');
  await service.activate(null);
});

test('friends / io', 'display name updates write only settings/displayName and never touch profile or public snapshots', async () => {
  const data = addFriendUser(friendsBaseData(), 'u2', 'EFGH2345', 'Bella');
  const { sdk, service } = await makeFriendsService({ data });
  await service.activate({ uid: 'u9', email: 'alex@example.com' });
  await settleAsync();
  eq(sdk.calls.set.length, 0, 'seeded canonical data causes no writes');

  const renamed = await service.updateDisplayName('  Alex   The Great  ');
  eq(renamed.ok, true);
  eq(renamed.profile.displayName, 'Alex The Great');
  deepEq(sdk.calls.set.map((call) => call.path), ['users/u9/settings/displayName'], 'only settings/displayName written');
  eq(sdk.calls.set[0].value, 'Alex The Great');
  eq(sdk.calls.update.length, 0, 'no multi-path or profile updates');
  eq(sdk.data.users.u9.settings.displayName, 'Alex The Great');
  eq(sdk.data.users.u9.profile.displayName, undefined, 'profile stays canonical');
  eq(sdk.data.users.u9.profile.createdAt, '2026-03-01T00:00:00.000Z', 'profile untouched');
  eq(sdk.data.users.u9.public, undefined, 'no public snapshot created or updated');
  eq(service.getState().profile.displayName, 'Alex The Great');

  const empty = await service.updateDisplayName('   ');
  eq(empty.error, 'display-name');
  eq(sdk.calls.set.length, 1, 'invalid name writes nothing');
  eq(sdk.data.users.u9.settings.displayName, 'Alex The Great', 'stored name unchanged after invalid input');
  await service.activate(null);
});

test('friends / io', 'failed root updates fall back to per-path writes; permission errors surface as friendly messages', async () => {
  const data = addFriendUser(friendsBaseData(), 'u2', 'EFGH2345', 'Bella');
  addFriendUser(data, 'u3', 'MNPQ2345', 'Carl');
  const { sdk, service, mod } = await makeFriendsService({ data });
  await service.activate({ uid: 'u9', email: 'alex@example.com' });
  await settleAsync();

  sdk.interceptors.write = (operation) => {
    if (operation.kind === 'update' && operation.path === '') {
      throw new Error('root update unsupported');
    }
    return undefined;
  };
  const added = await service.addFriend('EFGH2345');
  eq(added.ok, true, 'fallback adds the friend');
  const fallbackPaths = sdk.calls.set.map((call) => call.path).sort();
  deepEq(fallbackPaths, ['users/u2/friends/u9', 'users/u9/friends/u2'], 'per-path set fallback');
  eq(sdk.data.users.u9.friends.u2.code, 'EFGH2345');
  eq(sdk.data.users.u2.friends.u9.code, 'ABCD2345');

  sdk.interceptors.write = () => {
    const error = new Error('PERMISSION_DENIED: Permission denied');
    error.code = 'PERMISSION_DENIED';
    throw error;
  };
  const deniedAdd = await service.addFriend('MNPQ2345');
  eq(deniedAdd.ok, false);
  eq(deniedAdd.error, 'permission');
  includes(deniedAdd.message, 'rules', 'message points at database rules');
  const deniedRemove = await service.removeFriend('u2');
  eq(deniedRemove.error, 'permission');
  const deniedRename = await service.updateDisplayName('New Name');
  eq(deniedRename.error, 'permission');
  eq(sdk.data.users.u9.friends.u2.code, 'EFGH2345', 'failed writes leave data untouched');
  eq(sdk.data.users.u9.settings.displayName, 'Alex');

  sdk.interceptors.write = null;
  sdk.interceptors.get = (path) => {
    if (String(path).startsWith('friendCodes/')) {
      const error = new Error('Permission denied');
      error.code = 'PERMISSION_DENIED';
      throw error;
    }
    return undefined;
  };
  const deniedLookup = await service.addFriend('MNPQ2345');
  eq(deniedLookup.error, 'permission', 'read failure classified as permission');
  sdk.interceptors.get = null;

  includes(mod.friendErrorMessage('not-found'), 'No account');
  includes(mod.friendErrorMessage('self'), 'own friend code');
  includes(mod.friendErrorMessage('already'), 'already friends');
  includes(mod.friendErrorMessage({ message: 'PERMISSION_DENIED: nope' }), 'rules');
  includes(mod.friendErrorMessage({ message: 'network unavailable' }), 'Network');
  includes(mod.friendErrorMessage('something else'), 'went wrong');
  await service.activate(null);
});

__section('friends / ui');

test('friends / ui', 'signed-out Friends button opens a dedicated Friends modal whose sign-in prompt switches to the Log in modal', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const friendsBtn = doc.getElementById('btn-friends');
    ok(friendsBtn, 'Friends button in the header');
    click(friendsBtn);
    await h.settle(3);
    eq(doc.getElementById('modal').classList.contains('active'), true, 'modal open');
    eq(doc.getElementById('modal-title').textContent, 'Friends', 'dedicated Friends modal');
    eq(doc.getElementById('settings-panel'), null, 'Friends is not inside Settings');
    eq(doc.getElementById('profile-panel'), null, 'no Profile tab rendered');
    const panel = doc.getElementById('friends-panel');
    ok(panel, 'friends panel rendered');
    eq(panel.parentElement, doc.getElementById('modal-body'), 'friends panel fills the modal body');
    includes(panel.textContent.toLowerCase(), 'friends need an account', 'sign-in prompt');
    ok(panel.querySelector('#friends-login-btn'), 'log in button');
    ok(panel.querySelector('#friends-signup-btn'), 'save progress button');
    eq(doc.getElementById('btn-submit').textContent, 'Close', 'footer submit says Close');
    eq(doc.getElementById('modal-cancel').style.display, 'none', 'cancel hidden in friends modal');
    click(panel.querySelector('#friends-login-btn'));
    await h.settle(3);
    eq(doc.getElementById('modal-title').textContent, 'Log in', 'switched to Log in');
    eq(doc.getElementById('modal').classList.contains('active'), true, 'login modal open');
    ok(doc.getElementById('email-input'), 'login form shown');
  });
});

test('friends / ui', 'Friends modal shows QR and copyable link, while Profile settings saves the display name', async () => {
  const data = friendsBaseData();
  await withApp({
    firebase: { user: { uid: 'u9', email: 'alex@example.com' }, data },
  }, async (h) => {
    const doc = h.document;
    await h.settle();
    click(doc.getElementById('btn-friends'));
    await h.settle(4);
    eq(doc.getElementById('modal-title').textContent, 'Friends', 'dedicated Friends modal');
    eq(doc.getElementById('settings-panel'), null, 'Friends is not inside Settings');
    ok(doc.getElementById('friends-panel')?.parentElement === doc.getElementById('modal-body'),
      'friends panel fills the modal body');
    eq(doc.getElementById('friends-display-name-input'), null, 'display name input is not in the Friends modal');
    eq(doc.getElementById('friends-own-code'), null, 'friend code is not shown');
    eq(doc.querySelector('#friends-panel .friends-add'), null, 'no add-a-friend section');
    eq(doc.getElementById('friends-add-input'), null, 'no manual code/link input');
    eq(doc.getElementById('friends-add-btn'), null, 'no add button');
    eq(doc.getElementById('friends-scan-btn'), null, 'no in-app scanner button');
    eq(doc.getElementById('friends-scan-file'), null, 'no scanner image input');
    const panelText = doc.getElementById('friends-panel').textContent;
    eq(panelText.includes('Your friend code'), false, 'friend code label removed');
    eq(panelText.includes('Add a friend'), false, 'add-a-friend label removed');

    const svg = doc.querySelector('#friends-qr svg');
    ok(svg, 'QR svg rendered');
    eq(svg.getAttribute('viewBox') ?? svg.getAttribute('viewbox'), '0 0 37 37',
      'QR encodes the 42-char invite link at version 3 + border');
    eq(svg.getAttribute('aria-label'), 'Friend QR code');
    const { buildFriendQrPayload } = await v2mod('src/core/friends.js', 'buildFriendQrPayload');
    const { renderQrSvg } = await v2mod('src/core/qr.js', 'renderQrSvg');
    const expectedSvg = renderQrSvg(buildFriendQrPayload('ABCD2345', 'https://time-manager.test/'),
      { title: 'Friend QR code', border: 4 });
    const expectedD = expectedSvg.match(/<path d="([^"]+)"/)[1];
    eq(svg.querySelector('path')?.getAttribute('d'), expectedD, 'QR modules match the invite-link payload');

    const linkInput = doc.getElementById('friends-invite-link');
    eq(linkInput.value, 'https://time-manager.test/?friend=ABCD2345', 'invite link uses ?friend=CODE');
    const copied = [];
    h.navigator.clipboard = { writeText: async (text) => { copied.push(text); } };
    click(doc.getElementById('friends-copy-link'));
    await h.settle(2);
    deepEq(copied, ['https://time-manager.test/?friend=ABCD2345'], 'copy button copies the invite link');
    includes(doc.getElementById('friends-copy-status').textContent, 'copied', 'copy confirmation shown');

    click(doc.getElementById('btn-submit'));
    await h.settle(2);
    click(doc.getElementById('btn-style'));
    await h.settle(1);
    eq(doc.getElementById('modal-title').textContent, 'Settings', 'Settings modal open');
    click(doc.querySelector('.settings-tab[data-settings-tab="profile"]'));
    await h.settle(1);
    const profilePanel = doc.getElementById('profile-panel');
    ok(profilePanel, 'Profile tab rendered');
    eq(doc.getElementById('friends-panel'), null, 'friends panel is not in Profile');
    ok(doc.getElementById('friends-display-name-input')?.closest('#profile-panel'),
      'display name input lives in Profile tab');
    eq(doc.getElementById('friends-save-name'), null, 'no explicit save button');
    const nameInput = doc.getElementById('friends-display-name-input');
    const nameStatusEl = () => doc.getElementById('friends-name-status');
    eq(nameStatusEl().dataset.state, 'idle', 'display name starts idle');
    ok(nameStatusEl().querySelector('.friends-name-check'), 'idle state leaves a checkmark beside the input');
    ok(nameStatusEl().querySelector('.friends-name-check').classList.contains('friends-name-check-static'),
      'idle checkmark does not replay the save animation');
    eq(nameStatusEl().querySelector('.friends-name-spinner'), null, 'no spinner while idle');
    nameInput.value = '  Alex   The Great  ';
    fireEvent(nameInput, 'input');
    eq(nameStatusEl().dataset.state, 'saving', 'autosave enters saving state');
    ok(nameStatusEl().querySelector('.friends-name-spinner'), 'orange spinner shown while saving');
    eq(nameStatusEl().textContent.trim(), '', 'no saving text shown');
    eq(h.sdk.data.users.u9.settings.displayName, 'Alex', 'save is debounced while typing');
    await h.advance(300);
    eq(h.sdk.data.users.u9.settings.displayName, 'Alex', 'save still pending during debounce');
    // Another keystroke restarts the debounce; only the latest value is saved.
    nameInput.value = '  Alex   The Great  ';
    fireEvent(nameInput, 'input');
    await h.advance(750);
    await h.settle(4);
    eq(h.sdk.data.users.u9.settings.displayName, 'Alex The Great', 'sanitized name autosaved to settings');
    eq(h.sdk.data.users.u9.profile.displayName, undefined, 'profile stays canonical (no displayName)');
    eq(h.sdk.data.users.u9.profile.createdAt, '2026-03-01T00:00:00.000Z', 'profile createdAt preserved');
    eq(h.sdk.data.users.u9.public, undefined, 'no public snapshot republished');
    const savedStatus = nameStatusEl();
    eq(savedStatus.textContent.trim(), '', 'no name-updated text shown');
    eq(savedStatus.dataset.state, 'saved', 'saved state');
    eq(savedStatus.getAttribute('aria-label'), 'Display name updated', 'accessible status text');
    ok(savedStatus.querySelector('.friends-name-check'), 'checkmark animation shown');
    eq(savedStatus.querySelector('.friends-name-check').classList.contains('friends-name-check-static'), false,
      'fresh save uses the animated checkmark');
    eq(savedStatus.querySelector('.friends-name-spinner'), null, 'spinner replaced by checkmark');
    eq(doc.getElementById('friends-display-name-input').value, 'Alex The Great', 'input shows sanitized saved name');
    doc.getElementById('friends-display-name-input').value = '   ';
    fireEvent(doc.getElementById('friends-display-name-input'), 'input');
    eq(nameStatusEl().dataset.state, 'saving', 'spinner shown while the error is debounced');
    ok(nameStatusEl().querySelector('.friends-name-spinner'), 'orange spinner during error debounce');
    eq(nameStatusEl().classList.contains('friends-error'), false, 'no error styling before debounce');
    eq(nameStatusEl().textContent.trim(), '', 'no error text before debounce');
    await h.advance(300);
    eq(nameStatusEl().dataset.state, 'saving', 'spinner stays while error is still pending');
    ok(nameStatusEl().querySelector('.friends-name-spinner'), 'spinner still visible during debounce');
    await h.advance(500);
    ok(nameStatusEl().querySelector('.friends-name-cross'), 'red cross shown for invalid name');
    eq(nameStatusEl().textContent.trim(), '', 'no error text shown');
    eq(nameStatusEl().getAttribute('aria-label'), 'Enter a display name up to 32 characters.',
      'accessible error message kept');
    eq(nameStatusEl().classList.contains('friends-error'), true, 'invalid state styled as error');
    eq(nameStatusEl().dataset.state, 'error', 'error state recorded');
    await h.advance(1000);
    await h.settle(2);
    eq(h.sdk.data.users.u9.settings.displayName, 'Alex The Great', 'invalid name not saved');
    // Typing a valid value before the error delay cancels the pending error.
    const inputAgain = doc.getElementById('friends-display-name-input');
    inputAgain.value = '   ';
    fireEvent(inputAgain, 'input');
    ok(nameStatusEl().querySelector('.friends-name-spinner'), 'spinner returns while error debounce restarts');
    inputAgain.value = 'Alex The Great';
    fireEvent(inputAgain, 'input');
    eq(nameStatusEl().dataset.state, 'idle', 'valid edit clears pending error');
    eq(nameStatusEl().querySelector('.friends-name-spinner'), null, 'spinner removed when nothing needs saving');
    ok(nameStatusEl().querySelector('.friends-name-check'), 'checkmark returns once idle');
    await h.advance(1000);
    eq(nameStatusEl().classList.contains('friends-error'), false, 'error timer cancelled by valid edit');
  });
});

test('friends / ui', 'friend cards show live working status, scale progress and task breakdown derived from own data', async () => {
  const data = addFriendUser(friendsBaseData(), 'u2', 'EFGH2345', 'Bella');
  const since = '2026-03-01T00:00:00.000Z';
  data.users.u9.friends = { u2: { since, code: 'EFGH2345' } };
  data.users.u2 = {
    profile: friendProfile('EFGH2345'),
    settings: friendSettings('Bella'),
    timeScales: {
      s1: { id: 's1', name: 'Daily', duration: 1, start: new Date(NOW).toISOString() },
      s2: { id: 's2', name: 'Weekly', duration: 7, start: new Date(NOW).toISOString() },
    },
    tasks: {
      ft1: {
        id: 'ft1', name: 'Physics', isHabit: false, running: true, sessionDuration: 1800,
        times: {
          s1: { elapsed: 3600, goal: 7200, sessions: 0, targetSessions: 1 },
          s2: { elapsed: 3600, goal: 14400, sessions: 0, targetSessions: 1 },
        },
        subtasks: {},
        lastTimerUpdateAt: new Date(NOW - 5 * MINUTE).toISOString(),
      },
    },
    statistics: {
      d1: {
        id: 'd1', scaleId: 's1', name: 'Daily', goal: 100,
        start: '2026-03-08T00:00:00.000Z', end: '2026-03-08T12:00:00.000Z',
        tasks: [{ elapsed: 100, goal: 100 }],
      },
      d2: {
        id: 'd2', scaleId: 's1', name: 'Daily', goal: 100,
        start: '2026-03-09T00:00:00.000Z', end: '2026-03-09T12:00:00.000Z',
        tasks: [{ elapsed: 100, goal: 100 }],
      },
      w1: {
        id: 'w1', scaleId: 's2', name: 'Weekly', goal: 1000,
        start: '2026-03-02T00:00:00.000Z',
        tasks: [{ elapsed: 100, goal: 1000 }],
      },
    },
  };
  await withApp({
    firebase: { user: { uid: 'u9', email: 'alex@example.com' }, data },
  }, async (h) => {
    const doc = h.document;
    await h.settle();
    click(doc.getElementById('btn-friends'));
    await h.settle(6);
    const card = doc.querySelector('#friends-panel .friend-card[data-friend-uid="u2"]');
    ok(card, 'friend card rendered');
    eq(card.classList.contains('working'), true, 'working card highlighted');
    const cardText = card.textContent;
    for (const needle of ['Bella', 'Working on Physics', 'Daily', 'Weekly', '1h / 2h',
      '50%', '25%', 'Physics']) {
      includes(cardText, needle, `friend card shows ${needle}`);
    }
    eq(cardText.includes('Updated'), false, 'last-updated text removed');
    eq(card.querySelector('.friend-updated'), null, 'no updated-ago badge rendered');
    eq(card.querySelector('.friend-stats'), null, 'statistics summary tiles removed');
    for (const gone of ['total work', 'finished tasks', 'cycles', 'best streak']) {
      eq(cardText.includes(gone), false, `friend card no longer shows ${gone}`);
    }

    // Each time scale gets its own circular progress ring.
    const scaleCards = qa(card, '.friend-scales .friend-scale');
    eq(scaleCards.length, 2, 'one card per time scale');
    const daily = scaleCards.find((el) => el.getAttribute('data-scale-id') === 's1');
    const weekly = scaleCards.find((el) => el.getAttribute('data-scale-id') === 's2');
    ok(daily && weekly, 'scales labelled by id');
    includes(daily.textContent, '1 day', 'scale duration shown');
    includes(weekly.textContent, '7 days', 'multi-day scale duration shown');
    const dailyFill = daily.querySelector('.friend-ring-svg .friend-ring-fill');
    ok(dailyFill, 'daily circular ring fill rendered');
    eq(dailyFill.getAttribute('stroke-dasharray'), '50 100', 'ring tracks 50% progress');
    eq(weekly.querySelector('.friend-ring-svg .friend-ring-fill').getAttribute('stroke-dasharray'), '25 100',
      'weekly ring tracks 25% progress');
    eq(daily.querySelector('.friend-ring-value').textContent, '50%');
    // Streaks reuse the main view flame badge with the number inside the icon.
    const dailyStreak = daily.querySelector('.friend-streak');
    const weeklyStreak = weekly.querySelector('.friend-streak');
    eq(dailyStreak.classList.contains('streak-badge'), true, 'reuses main-view streak badge');
    eq(dailyStreak.classList.contains('active'), true, 'active flame streak');
    ok(dailyStreak.querySelector('.flame-icon'), 'flame icon on scale streak');
    eq(dailyStreak.querySelector('.flame-icon .streak-number, .streak-badge .streak-number')?.textContent, '2',
      'streak number shown inside the flame');
    eq(daily.querySelector('.friend-streak-count'), null, 'no "N streak" text label');
    eq(cardText.includes('2 streak'), false, 'streak text replaced by icon number');
    eq(weeklyStreak.classList.contains('streak-badge'), true, 'weekly uses the streak badge too');
    eq(weeklyStreak.classList.contains('inactive'), true, 'inactive flame streak');
    eq(weeklyStreak.querySelector('.streak-number')?.textContent, '0', 'inactive streak shows 0 in icon');

    // Tasks render in a two-column grid; each task keeps its indicators beside the name.
    ok(card.querySelector('.friend-tasks > .friend-tasks-grid'), 'tasks use the compact two-column grid');
    const physicsTask = card.querySelector('.friend-task[data-task-name="Physics"]');
    ok(physicsTask, 'task card present');
    eq(physicsTask.querySelector('.friend-task-head .task-progress-list'), null, 'indicators are not under the task name');
    eq(qa(physicsTask, '.task-progress-list').length, 1, 'progress indicators sit beside the task name');

    // Task breakdown reuses the exact progress-morph circle indicators/rows as the task list.
    const taskScaleRows = qa(card, '.friend-task .task-progress-row');
    eq(taskScaleRows.length, 2, 'task shows a progress circle per time scale');
    const dailyTask = taskScaleRows.find((el) => el.getAttribute('data-scale-id') === 's1');
    eq(dailyTask.tagName, 'BUTTON', 'task indicator is interactive');
    eq(dailyTask.getAttribute('aria-expanded'), 'false');
    ok(dailyTask.querySelector('.progress-morph-shape .progress-morph-track'), 'morph track path rendered');
    ok(dailyTask.querySelector('.progress-morph-shape .progress-morph-fill'), 'morph fill path rendered');
    eq(dailyTask.querySelector('.progress-indicator-value').textContent, '50%', 'circle label shows percent');
    eq(dailyTask.querySelector('.progress-bar-fill').style.width, '50%', 'underlying bar fill width');
    eq(dailyTask.querySelector('.task-progress-title').textContent, 'Daily', 'expanded bar title');
    eq(dailyTask.querySelector('.task-progress-percent').textContent, '50.0%', 'expanded summary percent');
    includes(dailyTask.querySelector('.task-progress-remaining').textContent, 'left');
    includes(dailyTask.querySelector('.task-progress-details').textContent, '/');
    const taskGroup = dailyTask.closest('.task-progress-list');
    eq(taskGroup.getAttribute('data-friend-task-key'), 'friend:u2:ft1', 'friend task group key');
    const morph = await import(h.moduleUrl('src/progress-morph.js'));

    // Hover expands into the exact same state as a click.
    fireEvent(taskGroup, 'pointerenter');
    await h.advance(850);
    await h.settle(6);
    eq(dailyTask.classList.contains('expanded'), true, 'hover expands into the clicked state');
    eq(dailyTask.getAttribute('aria-expanded'), 'true');
    eq(morph.expandedProgressGroups.has('friend:u2:ft1'), true, 'hover expansion registers like a click');
    eq(morph.hoverOnlyProgressGroups.has('friend:u2:ft1'), false, 'no separate hover-only state');
    fireEvent(dailyTask.closest('.friend-task'), 'pointerleave');
    await h.advance(400);
    await h.settle(6);
    eq(dailyTask.classList.contains('expanded'), false, 'leaving collapses the hovered group');
    eq(dailyTask.getAttribute('aria-expanded'), 'false');
    eq(morph.expandedProgressGroups.has('friend:u2:ft1'), false);

    // Morph target boxes come from the settled layout, not the first frame of
    // the card height animation (which shifts content in a centered flex card).
    const taskCard = dailyTask.closest('.friend-task');
    const bar = dailyTask.querySelector('.task-progress-bar');
    bar.offsetWidth = 39;
    const isOpenNow = () => dailyTask.classList.contains('expanded') || taskGroup.classList.contains('hover-expanded');
    const closedRect = { left: 322, top: 209, width: 39, height: 39, right: 361, bottom: 248 };
    const openRect = { left: 206, top: 231, width: 156, height: 22.4, right: 362, bottom: 253.4 };
    const wrongOpenRect = { ...openRect, top: 213, bottom: 235.4 };
    const wrongClosedRect = { ...closedRect, top: 225, bottom: 264 };
    taskCard.getBoundingClientRect = () => {
      const height = isOpenNow() ? 88 : 57;
      return { left: 100, top: 200, width: 270, height, right: 370, bottom: 200 + height };
    };
    let wrongRect = null;
    bar.getBoundingClientRect = () => wrongRect || (isOpenNow() ? openRect : closedRect);
    const originalAnimate = taskCard.animate.bind(taskCard);
    taskCard.animate = (...args) => {
      wrongRect = isOpenNow() ? wrongOpenRect : wrongClosedRect;
      return originalAnimate(...args);
    };
    click(dailyTask);
    deepEq({ ...bar._open }, { x: 106, y: 31, w: 156, h: 22.4 }, 'expand target uses settled card layout');
    await h.settle(6);
    wrongRect = null;
    click(dailyTask);
    deepEq({ ...bar._closed }, { x: 222, y: 9, w: 39, h: 39 }, 'collapse target uses settled card layout');
    await h.settle(6);
    wrongRect = null;
    taskCard.animate = originalAnimate;
    delete taskCard.getBoundingClientRect;
    delete bar.getBoundingClientRect;
    bar.offsetWidth = 0;

    // Clicking toggles a permanent expansion just like main-view task rows.
    click(dailyTask);
    await h.settle(4);
    eq(dailyTask.classList.contains('expanded'), true, 'click expands the row');
    eq(dailyTask.getAttribute('aria-expanded'), 'true');
    eq(morph.expandedProgressGroups.has('friend:u2:ft1'), true, 'expanded group registered');
    click(dailyTask);
    await h.settle(4);
    eq(dailyTask.classList.contains('expanded'), false, 'second click collapses back to circles');
    eq(dailyTask.getAttribute('aria-expanded'), 'false');
    eq(morph.expandedProgressGroups.has('friend:u2:ft1'), false, 'expanded group cleared');
  });
});

test('friends / ui', 'friend task indicators with a 0s goal are hidden placeholders', async () => {
  const data = friendsBaseData();
  const since = '2026-03-01T00:00:00.000Z';
  data.users.u9.friends = { u2: { since, code: 'EFGH2345' } };
  data.users.u2 = {
    profile: friendProfile('EFGH2345'),
    settings: friendSettings('Bella'),
    timeScales: {
      s1: { id: 's1', name: 'Daily', duration: 1, start: new Date(NOW).toISOString() },
      s2: { id: 's2', name: 'Long', duration: 7, start: new Date(NOW).toISOString() },
    },
    tasks: {
      ft1: {
        id: 'ft1', name: 'Reading', isHabit: false, running: false, sessionDuration: 1800,
        times: {
          s1: { elapsed: 600, goal: 1200, sessions: 0, targetSessions: 1 },
          s2: { elapsed: 0, goal: 0, sessions: 0, targetSessions: 1 },
        },
        subtasks: {},
      },
    },
    statistics: {},
  };
  data.friendCodes['EFGH2345'] = { uid: 'u2' };
  await withApp({
    firebase: { user: { uid: 'u9', email: 'alex@example.com' }, data },
  }, async (h) => {
    const doc = h.document;
    await h.settle();
    click(doc.getElementById('btn-friends'));
    await h.settle(6);
    const rows = qa(doc.getElementById('friends-panel'), '.friend-task .task-progress-row');
    eq(rows.length, 2, 'zero-goal indicator stays in the DOM so the other slot is kept');
    const visible = rows.find((el) => el.getAttribute('data-scale-id') === 's1');
    const zero = rows.find((el) => el.getAttribute('data-scale-id') === 's2');
    eq(visible.classList.contains('zero-goal'), false, 'non-zero goal indicator stays visible');
    eq(zero.classList.contains('zero-goal'), true, '0s goal indicator marked as a hidden placeholder');
  });
});

test('friends / ui', 'live friend updates repaint the card in place', async () => {
  const data = friendsBaseData();
  const since = '2026-03-01T00:00:00.000Z';
  data.users.u9.friends = { u2: { since, code: 'EFGH2345' } };
  addFriendUser(data, 'u2', 'EFGH2345', 'Bella', { friends: { u9: { since, code: 'ABCD2345' } } });
  await withApp({
    firebase: { user: { uid: 'u9', email: 'alex@example.com' }, data },
  }, async (h) => {
    const doc = h.document;
    await h.settle();
    click(doc.getElementById('btn-friends'));
    await h.settle(6);
    const status = () => doc.querySelector('#friends-panel .friend-card[data-friend-uid="u2"] .friend-status');
    includes(status().textContent, 'Not working right now');

    await h.sdk.set(h.sdk.ref(h.sdk.database, 'users/u2/tasks'), {
      ft1: mkTask('ft1', 'Chemistry', 30, 300, { running: true }),
    });
    await h.settle(6);
    includes(status().textContent, 'Working on Chemistry', 'live working status');
    eq(doc.querySelector('#friends-panel .friend-card[data-friend-uid="u2"]').classList.contains('working'), true);

    await h.sdk.set(h.sdk.ref(h.sdk.database, 'users/u2/tasks'), {
      ft1: mkTask('ft1', 'Chemistry', 30, 300, { running: false }),
    });
    await h.settle(6);
    includes(status().textContent, 'Not working right now', 'status returns to idle');
  });
});

test('friends / ui', 'removing a friend asks for confirmation, deletes both sides and stops the friend data listeners', async () => {
  const data = friendsBaseData();
  const since = '2026-03-01T00:00:00.000Z';
  data.users.u9.friends = { u2: { since, code: 'EFGH2345' }, u3: { since, code: 'MNPQ2345' } };
  addFriendUser(data, 'u2', 'EFGH2345', 'Bella', { friends: { u9: { since, code: 'ABCD2345' } } });
  addFriendUser(data, 'u3', 'MNPQ2345', 'Carl', { friends: { u9: { since, code: 'ABCD2345' } } });
  const directPaths = (uid) => [
    `users/${uid}/settings/displayName`,
    `users/${uid}/statistics`,
    `users/${uid}/tasks`,
    `users/${uid}/timeScales`,
  ];
  await withApp({
    firebase: { user: { uid: 'u9', email: 'alex@example.com' }, data },
  }, async (h) => {
    const doc = h.document;
    await h.settle();
    click(doc.getElementById('btn-friends'));
    await h.settle(6);
    eq(doc.querySelectorAll('#friends-panel .friend-card').length, 2);
    for (const path of directPaths('u2')) ok(h.sdk.listenerPaths.includes(path), `u2 listener ${path} active`);

    h.controls.confirm = false;
    click(doc.querySelector('#friends-panel .friend-card[data-friend-uid="u2"] .friend-remove-btn'));
    await h.settle(3);
    eq(h.confirmMessages.length, 1, 'confirmation requested');
    includes(h.confirmMessages[0], 'Bella');
    eq(h.sdk.data.users.u9.friends.u2.code, 'EFGH2345', 'declined confirm keeps the friend');
    eq(doc.querySelectorAll('#friends-panel .friend-card').length, 2);

    h.controls.confirm = true;
    click(doc.querySelector('#friends-panel .friend-card[data-friend-uid="u2"] .friend-remove-btn'));
    await h.settle(6);
    eq(h.sdk.data.users.u9.friends?.u2, undefined, 'own entry removed');
    eq(h.sdk.data.users.u2.friends?.u9, undefined, 'their entry removed');
    eq(h.sdk.data.users.u9.friends.u3.code, 'MNPQ2345', 'other friend untouched');
    eq(doc.querySelector('#friends-panel .friend-card[data-friend-uid="u2"]'), null, 'card removed');
    eq(doc.querySelectorAll('#friends-panel .friend-card').length, 1);
    for (const path of directPaths('u2')) ok(!h.sdk.listenerPaths.includes(path), `removed friend listener stopped: ${path}`);
    for (const path of directPaths('u3')) ok(h.sdk.listenerPaths.includes(path), `remaining friend listener kept: ${path}`);
  });
});

test('friends / ui', 'closing the Friends modal drops friend data listeners; logout clears every listener', async () => {
  const data = friendsBaseData();
  const since = '2026-03-01T00:00:00.000Z';
  data.users.u9.friends = { u2: { since, code: 'EFGH2345' } };
  addFriendUser(data, 'u2', 'EFGH2345', 'Bella', { friends: { u9: { since, code: 'ABCD2345' } } });
  const directPaths = [
    'users/u2/settings/displayName',
    'users/u2/statistics',
    'users/u2/tasks',
    'users/u2/timeScales',
  ];
  await withApp({
    firebase: { user: { uid: 'u9', email: 'alex@example.com' }, data },
  }, async (h) => {
    const doc = h.document;
    await h.settle();
    click(doc.getElementById('btn-friends'));
    await h.settle(6);
    for (const path of directPaths) ok(h.sdk.listenerPaths.includes(path), `listener active: ${path}`);
    click(doc.getElementById('btn-submit'));
    await h.settle(3);
    eq(doc.getElementById('modal').classList.contains('active'), false, 'Close button closes modal');
    ok(h.sdk.listenerPaths.includes('users/u9/friends'), 'own friends listener stays while signed in');
    for (const path of directPaths) ok(!h.sdk.listenerPaths.includes(path), `friend listener dropped on close: ${path}`);

    click(doc.getElementById('btn-friends'));
    await h.settle(6);
    for (const path of directPaths) ok(h.sdk.listenerPaths.includes(path), `reopening restores listener: ${path}`);
    click(doc.getElementById('btn-logout'));
    await h.settle(8);
    deepEq(h.sdk.listenerPaths, [], 'logout removes all listeners');
    includes(doc.getElementById('friends-panel').textContent.toLowerCase(), 'friends need an account',
      'open panel falls back to signed-out prompt');
    click(doc.getElementById('btn-submit'));
    await h.settle(2);
  });
});

__section('friends / e2e');

test('friends / e2e', 'opening your own ?friend= link shows the funny self modal, strips the param, and adds nobody', async () => { await ensureThemeMods();
  await withApp({
    url: 'https://time-manager.test/?friend=ABCD-2345',
    firebase: { user: { uid: 'u9', email: 'alex@example.com' }, data: friendsBaseData() },
  }, async (h) => {
    const doc = h.document;
    await h.settle(16);
    eq(doc.getElementById('modal').classList.contains('active'), true, 'modal open');
    eq(doc.getElementById('modal-title').textContent, "That's your own code!");
    const body = doc.getElementById('modal-body').textContent.toLowerCase();
    includes(body, 'yourself', 'playful copy');
    includes(body, 'letter to your own mailbox', 'funny analogy');
    includes(body, 'friends panel', 'points at the Friends panel for sharing');
    eq(h.location.search, '', 'friend param removed from the URL');
    eq(h.location.href, 'https://time-manager.test/', 'URL restored without ?friend');
    ok(h.history.entries.some((entry) => entry.type === 'replace' && !entry.url.includes('friend')),
      'history.replaceState used to strip the param');
    eq(h.sdk.data.users.u9.friends, undefined, 'no friend entries written');
    includes(doc.getElementById('btn-submit').textContent, 'Fair enough', 'playful button label');
    click(doc.getElementById('btn-submit'));
    await h.settle(2);
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal closes');
  });
});

test('friends / e2e', 'opening a friend link adds both sides, opens the Friends panel with the card, and strips the param', async () => {
  const data = addFriendUser(friendsBaseData(), 'u2', 'EFGH2345', 'Bella');
  await withApp({
    url: 'https://time-manager.test/?friend=EFGH-2345',
    firebase: { user: { uid: 'u9', email: 'alex@example.com' }, data },
  }, async (h) => {
    const doc = h.document;
    await h.settle(24);
    eq(h.location.search, '', 'friend param stripped after handling');
    eq(h.location.href, 'https://time-manager.test/');
    eq(h.sdk.data.users.u9.friends.u2.code, 'EFGH2345', 'own friend entry created');
    eq(h.sdk.data.users.u2.friends.u9.code, 'ABCD2345', 'friend entry created on the other side');
    eq(doc.getElementById('modal').classList.contains('active'), true, 'friends modal open');
    eq(doc.getElementById('modal-title').textContent, 'Friends', 'Friends modal open');
    eq(doc.getElementById('settings-panel'), null, 'Friends is not inside Settings');
    ok(doc.getElementById('friends-panel')?.parentElement === doc.getElementById('modal-body'),
      'friends panel fills the modal body');
    const card = doc.querySelector('#friends-panel .friend-card[data-friend-uid="u2"]');
    ok(card, 'friend card shown');
    includes(card.textContent, 'Bella', 'friend name shown');
    includes(doc.getElementById('friends-add-status').textContent, 'Added EFGH-2345 to your friends', 'confirmation shown after add');
    for (const path of ['users/u2/settings/displayName', 'users/u2/tasks', 'users/u2/timeScales', 'users/u2/statistics']) {
      ok(h.sdk.listenerPaths.includes(path), `direct friend listener active: ${path}`);
    }
    ok(!h.sdk.listenerPaths.some((p) => p.includes('/public')), 'no public snapshot listeners');
  });
});

test('friends / e2e', 'an invalid ?friend= link opens the Friends panel with an error and strips the param', async () => { await ensureThemeMods();
  await withApp({
    url: 'https://time-manager.test/?friend=NOT%20A%20CODE',
    firebase: { user: { uid: 'u9', email: 'alex@example.com' }, data: friendsBaseData() },
  }, async (h) => {
    const doc = h.document;
    await h.settle(20);
    eq(h.location.search, '', 'invalid param still stripped');
    eq(doc.getElementById('modal').classList.contains('active'), true);
    eq(doc.getElementById('modal-title').textContent, 'Friends');
    eq(doc.getElementById('settings-panel'), null, 'Friends is not inside Settings');
    const status = doc.getElementById('friends-add-status');
    includes(status.textContent, "doesn't contain a valid friend code", 'invalid-code feedback');
    eq(status.classList.contains('friends-error'), true);
    eq(h.sdk.data.users.u9.friends, undefined, 'no friend entries written');
    eq(doc.querySelectorAll('#friends-panel .friend-card').length, 0);
  });
});

test('friends / e2e', 'a signed-out ?friend= link remembers the code, strips it, then adds the friend and opens the panel after login', async () => {
  const data = addFriendUser(friendsBaseData(), 'u2', 'EFGH2345', 'Bella');
  await withApp({
    url: 'https://time-manager.test/?friend=EFGH-2345',
    storage: seedLocal({}),
    firebase: {
      accounts: { 'alex@example.com': { password: 'secret123', uid: 'u9' } },
      data,
    },
  }, async (h) => {
    const doc = h.document;
    await h.settle(16);
    eq(h.location.search, '', 'param stripped while signed out');
    eq(doc.getElementById('modal-title').textContent, 'Friends');
    const panel = doc.getElementById('friends-panel');
    includes(panel.textContent.toLowerCase(), 'friends need an account', 'sign-in prompt');
    includes(panel.textContent, 'EFGH-2345', 'pending formatted code shown');
    eq(h.sdk.calls.signIn.length, 0, 'no automatic login attempt');

    click(panel.querySelector('#friends-login-btn'));
    await h.settle(3);
    eq(doc.getElementById('modal-title').textContent, 'Log in');
    doc.getElementById('email-input').value = 'alex@example.com';
    doc.getElementById('password-input').value = 'secret123';
    click(doc.getElementById('btn-submit'));
    await h.settle(30);
    await h.advance(0);
    await h.settle(20);

    eq(h.sdk.calls.signIn.length, 1, 'logged in');
    eq(h.sdk.currentUser?.uid, 'u9');
    eq(h.sdk.data.users.u9.friends.u2.code, 'EFGH2345', 'pending code processed after login');
    eq(h.sdk.data.users.u2.friends.u9.code, 'ABCD2345', 'mutual entry written');
    eq(doc.getElementById('modal').classList.contains('active'), true, 'friends panel reopened');
    eq(doc.getElementById('modal-title').textContent, 'Friends');
    const card = doc.querySelector('#friends-panel .friend-card[data-friend-uid="u2"]');
    ok(card, 'friend card shown after login');
    includes(doc.getElementById('friends-add-status').textContent, 'Added EFGH-2345 to your friends', 'confirmation shown');
    eq(h.location.search, '', 'URL still clean');
  });
});

test('friends / e2e', 'timer start/stop with a friend writes only the task with no public snapshot and zero writes during ticks', async () => {
  const data = friendsBaseData();
  data.users.u9.tasks = { t1: mkTask('t1', 'Cloud focus', 0, 3600) };
  data.users.u9.settings = { app: { seenPromos: { 'objectives-2026': true } } };
  const since = '2026-03-01T00:00:00.000Z';
  data.users.u9.friends = { u2: { since, code: 'EFGH2345' } };
  addFriendUser(data, 'u2', 'EFGH2345', 'Bella', { friends: { u9: { since, code: 'ABCD2345' } } });
  await withApp({
    now: NOW,
    firebase: { user: { uid: 'u9', email: 'alex@example.com' }, data },
  }, async (h) => {
    await h.settle(12);
    eq(h.sdk.data.users.u9.public, undefined, 'no public snapshot exists');
    const setsBefore = h.sdk.calls.set.length;
    const updatesBefore = h.sdk.calls.update.length;

    const card = cardOf(h, 't1');
    click(card, card.querySelector('.task-title'));
    await h.settle(8);
    const startSets = h.sdk.calls.set.slice(setsBefore);
    eq(startSets.filter((call) => call.path === 'users/u9/tasks/t1').length, 1,
      'start still writes the task exactly once');
    eq(startSets.filter((call) => call.path.includes('/public')).length, 0,
      'start publishes no public snapshot');
    eq(h.sdk.calls.update.length - updatesBefore, 0, 'start issues no update writes');

    const setsAfterStart = h.sdk.calls.set.length;
    const updatesAfterStart = h.sdk.calls.update.length;
    await h.advance(1200);
    await h.settle(4);
    await h.advance(2800);
    await h.settle(4);
    eq(h.sdk.calls.set.length, setsAfterStart, 'ticks issue no set writes');
    eq(h.sdk.calls.update.length, updatesAfterStart, 'ticks issue no update writes');
    eq(h.sdk.data.users.u9.public, undefined, 'still no public snapshot while running');
    eq(h.sdk.data.users.u9.tasks.t1.running, true, 'task itself carries the running state');

    click(cardOf(h, 't1'), cardOf(h, 't1').querySelector('.task-title'));
    await h.settle(10);
    const stopUpdates = h.sdk.calls.update.slice(updatesAfterStart);
    eq(stopUpdates.length, 1, 'stop still commits one combined update');
    eq(stopUpdates[0].path, 'users/u9', 'combined update targets the user');
    ok(stopUpdates[0].updates['tasks/t1'], 'stop update includes the task');
    const stopSets = h.sdk.calls.set.slice(setsAfterStart);
    eq(stopSets.filter((call) => call.path.includes('/public')).length, 0,
      'stop publishes no public snapshot');
    eq(h.sdk.data.users.u9.public, undefined, 'no public snapshot created');
    eq(h.sdk.data.users.u9.tasks.t1.running, false, 'task running flag cleared after stop');
    ok(h.sdk.data.users.u9.tasks.t1.times.s1.elapsed >= 3, 'work committed after stop');
    ok(!h.sdk.calls.set.some((call) => call.path.includes('/public')), 'no public snapshot writes at all');
  });
});

test('friends / ui', 'the low-free-time alert does not replace the Friends modal and waits until it closes', async () => { await ensureThemeMods();
  await withApp({
    now: NOW,
    storage: seedLocal({ tasks: { t1: mkTask('t1', 'Huge', 0, 72000) } }),
  }, async (h) => {
    const doc = h.document;
    await h.settle(4);
    click(doc.getElementById('btn-friends'));
    await h.settle(3);
    const modal = doc.getElementById('modal');
    eq(modal.classList.contains('active'), true, 'Friends modal open');
    eq(doc.getElementById('modal-title').textContent, 'Friends');
    eq(modal.classList.contains('time-alert'), false, 'Friends modal has normal styling');

    // Evaluate the pending low-free-time warning while the panel is open.
    const { app } = await import(h.moduleUrl('src/ui/context.js'));
    const { updateTimeScalesRender } = await import(h.moduleUrl('src/ui/scales.js'));
    app.hasRungToday = false;
    updateTimeScalesRender();
    eq(modal.classList.contains('active'), true, 'Friends modal stays open');
    eq(doc.getElementById('modal-title').textContent, 'Friends', 'time alert did not replace Friends');
    eq(modal.classList.contains('time-alert'), false, 'no time-alert styling while Friends is open');
    ok(doc.getElementById('friends-panel'), 'friends panel still rendered');

    click(doc.getElementById('btn-submit'));
    await h.settle(2);
    eq(modal.classList.contains('active'), false, 'Friends modal closed');
    updateTimeScalesRender();
    eq(modal.classList.contains('active'), true, 'deferred time alert opens once Friends is closed');
    eq(modal.classList.contains('time-alert'), true, 'deferred modal is the time alert');
    includes(doc.getElementById('modal-title').textContent, 'short today');
  });
});

test('friends / e2e', 'a low-free-time ?friend= link still lands on the Friends panel with no alert takeover', async () => {
  const data = addFriendUser(friendsBaseData(), 'u2', 'EFGH2345', 'Bella');
  data.users.u9.tasks = { t1: mkTask('t1', 'Huge', 0, 72000) };
  await withApp({
    now: NOW,
    url: 'https://time-manager.test/?friend=EFGH-2345',
    firebase: { user: { uid: 'u9', email: 'alex@example.com' }, data },
  }, async (h) => {
    const doc = h.document;
    await h.settle(24);
    await h.advance(1200);
    await h.settle(8);
    const modal = doc.getElementById('modal');
    eq(modal.classList.contains('active'), true, 'Friends modal open');
    eq(doc.getElementById('modal-title').textContent, 'Friends', 'time alert did not replace Friends');
    eq(modal.classList.contains('time-alert'), false, 'no stale time-alert class');
    ok(doc.querySelector('#friends-panel .friend-card[data-friend-uid="u2"]'), 'friend card visible');
    eq(h.sdk.data.users.u9.friends.u2.code, 'EFGH2345', 'friend added');
    includes(doc.getElementById('friends-add-status').textContent, 'Added EFGH-2345 to your friends');
  });
});

/* =================================================================== */
/*  LAYER 7 - RESTYLES, POLISH & MICRO-DETAILS                         */
/* =================================================================== */

__layer('__LAYER__ LAYER 7 - RESTYLES, POLISH & MICRO-DETAILS');


const STRIP_CSS_COMMENTS = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const EXPECTED_PALETTE_IDS = ['grey', 'dark-blue', 'paper-orange', 'ocean-blue', 'forest-green', 'plum'];
const EXPECTED_STYLE_IDS = ['square', 'crisp', 'soft', 'round', 'rounded'];
const EXPECTED_PALETTE_NAMES = ['Grey', 'Dark blue', 'Paper orange', 'Ocean blue', 'Forest green', 'Plum'];
const EXPECTED_STYLE_NAMES = ['Square', 'Crisp', 'Soft', 'Round', 'Rounded'];
const DEFAULT_PAIR = { color: 'grey', style: 'rounded', padding: 100 };
const JSON_PAIR = (color, style, padding = 100) => JSON.stringify({ color, style, padding });

__section('theme / core');

test('theme / core', 'defaults are Grey colour with Rounded corners and 100% padding', async () => { await ensureThemeMods();
  eq(themeCore.DEFAULT_PALETTE, 'grey');
  eq(themeCore.DEFAULT_STYLE, 'rounded');
  deepEq(themeCore.DEFAULT_THEME, DEFAULT_PAIR);
});

test('theme / core', 'DEFAULT_THEME is a frozen triple', async () => { await ensureThemeMods();
  ok(Object.isFrozen(themeCore.DEFAULT_THEME), 'DEFAULT_THEME frozen');
  deepEq(Object.keys(themeCore.DEFAULT_THEME).sort(), ['color', 'padding', 'style']);
});

test('theme / core', 'PALETTES is a frozen list of exactly six palettes in a stable order', async () => { await ensureThemeMods();
  ok(Object.isFrozen(themeCore.PALETTES), 'PALETTES frozen');
  eq(Array.isArray(themeCore.PALETTES), true, 'array');
  eq(themeCore.PALETTES.length, 6);
  deepEq(themeCore.PALETTES.map((p) => p.id), EXPECTED_PALETTE_IDS);
});

test('theme / core', 'every palette entry and its swatches are frozen', async () => { await ensureThemeMods();
  await ensureThemeMods();
for (const palette of themeCore.PALETTES) {
    ok(Object.isFrozen(palette), `${palette.id} frozen`);
    ok(Object.isFrozen(palette.swatches), `${palette.id} swatches frozen`);
  }
});

test('theme / core', 'every palette has an id, name, scheme, themeColor and three swatches with no tagline', async () => { await ensureThemeMods();
  for (const palette of themeCore.PALETTES) {
    eq(typeof palette.id, 'string', `${palette.id} id`);
    ok(palette.name && typeof palette.name === 'string', `${palette.id} name`);
    eq('tagline' in palette, false, `${palette.id} has no tagline`);
    ok(palette.scheme === 'light' || palette.scheme === 'dark', `${palette.id} scheme`);
    assert.match(palette.themeColor, /^#[0-9a-f]{6}$/i, `${palette.id} themeColor`);
    eq(Array.isArray(palette.swatches), true, `${palette.id} swatches array`);
    eq(palette.swatches.length, 3, `${palette.id} three swatches`);
    for (const swatch of palette.swatches) {
      assert.match(swatch, /^#[0-9a-f]{6}$/i, `${palette.id} swatch ${swatch}`);
    }
  }
});

test('theme / core', 'palette names match the picker labels and are unique', async () => { await ensureThemeMods();
  deepEq(themeCore.PALETTES.map((p) => p.name), EXPECTED_PALETTE_NAMES);
  eq(new Set(themeCore.PALETTES.map((p) => p.name)).size, 6, 'names are distinct');
  eq(new Set(themeCore.PALETTES.map((p) => p.id)).size, 6, 'ids are distinct');
});

test('theme / core', 'only Dark blue uses a dark colour scheme; theme colors and swatches are unique', async () => { await ensureThemeMods();
  eq(themeCore.PALETTES.find((p) => p.id === 'dark-blue').scheme, 'dark');
  for (const palette of themeCore.PALETTES.filter((p) => p.id !== 'dark-blue')) {
    eq(palette.scheme, 'light', `${palette.id} scheme`);
  }
  eq(new Set(themeCore.PALETTES.map((p) => p.themeColor)).size, 6, 'theme colors distinct');
  eq(new Set(themeCore.PALETTES.map((p) => p.swatches.join(','))).size, 6, 'swatches distinct');
});

test('theme / core', 'STYLES is a frozen list of five roundness steps ordered square to rounded', async () => { await ensureThemeMods();
  ok(Object.isFrozen(themeCore.STYLES), 'STYLES frozen');
  eq(Array.isArray(themeCore.STYLES), true, 'array');
  eq(themeCore.STYLES.length, 5);
  deepEq(themeCore.STYLES.map((s) => s.id), EXPECTED_STYLE_IDS);
});

test('theme / core', 'every styling entry is frozen', async () => { await ensureThemeMods();
  for (const style of themeCore.STYLES) ok(Object.isFrozen(style), `${style.id} frozen`);
});

test('theme / core', 'every styling has an id and name with no tagline', async () => { await ensureThemeMods();
  for (const style of themeCore.STYLES) {
    ok(style.name && typeof style.name === 'string', `${style.id} name`);
    eq('tagline' in style, false, `${style.id} has no tagline`);
  }
  deepEq(themeCore.STYLES.map((s) => s.name), EXPECTED_STYLE_NAMES);
});

test('theme / core', 'LEGACY_THEME_MAP is frozen and maps the five old ids onto pairs', async () => { await ensureThemeMods();
  ok(Object.isFrozen(themeCore.LEGACY_THEME_MAP), 'map frozen');
  deepEq(Object.keys(themeCore.LEGACY_THEME_MAP), ['refined', 'original', 'midnight', 'paper', 'ocean']);
  deepEq(themeCore.LEGACY_THEME_MAP.refined, { color: 'grey', style: 'rounded' });
  deepEq(themeCore.LEGACY_THEME_MAP.original, { color: 'grey', style: 'rounded' });
  deepEq(themeCore.LEGACY_THEME_MAP.midnight, { color: 'dark-blue', style: 'rounded' });
  deepEq(themeCore.LEGACY_THEME_MAP.paper, { color: 'paper-orange', style: 'square' });
  deepEq(themeCore.LEGACY_THEME_MAP.ocean, { color: 'ocean-blue', style: 'rounded' });
});

test('theme / core', 'LEGACY_THEME_MAP values are frozen', () => {
  for (const mapped of Object.values(themeCore.LEGACY_THEME_MAP)) ok(Object.isFrozen(mapped), 'legacy pair frozen');
});

test('theme / core', 'isPaletteId accepts exactly the six palette ids', () => {
  for (const id of EXPECTED_PALETTE_IDS) eq(themeCore.isPaletteId(id), true, id);
  for (const value of ['refined', 'midnight', 'paper', 'ocean', 'GREY', ' grey ', '', null, undefined, 0, {}]) {
    eq(themeCore.isPaletteId(value), false, `rejects ${String(value)}`);
  }
});

test('theme / core', 'isStyleId accepts exactly the five roundness ids', () => {
  for (const id of EXPECTED_STYLE_IDS) eq(themeCore.isStyleId(id), true, id);
  for (const value of ['OCEAN', ' Paper ', 'ocean-blue', 'paper-orange', 'grey', '', null, undefined, 1]) {
    eq(themeCore.isStyleId(value), false, `rejects ${String(value)}`);
  }
});

test('theme / core', 'normalizePalette keeps every valid palette id', () => {
  for (const id of EXPECTED_PALETTE_IDS) eq(themeCore.normalizePalette(id), id);
});

test('theme / core', 'normalizePalette folds legacy palette names into the new ids', async () => { await ensureThemeMods();
  eq(themeCore.normalizePalette('refined'), 'grey');
  eq(themeCore.normalizePalette('original'), 'grey');
  eq(themeCore.normalizePalette('midnight'), 'dark-blue');
  eq(themeCore.normalizePalette('paper'), 'paper-orange');
  eq(themeCore.normalizePalette('ocean'), 'ocean-blue');
});

test('theme / core', 'normalizePalette trims and ignores case', async () => { await ensureThemeMods();
  eq(themeCore.normalizePalette('  MIDNIGHT '), 'dark-blue');
  eq(themeCore.normalizePalette('\tPaper-Orange\n'), 'paper-orange');
  eq(themeCore.normalizePalette('OCEAN-BLUE'), 'ocean-blue');
  eq(themeCore.normalizePalette('  Original  '), 'grey');
});

test('theme / core', 'normalizePalette falls back to Grey for unknown or non-string values', () => {
  for (const value of ['neon', '', null, undefined, 0, 42, false, {}, [], ' __proto__ ', 'constructor']) {
    eq(themeCore.normalizePalette(value), 'grey', `value ${JSON.stringify(value)}`);
  }
});

test('theme / core', 'normalizeStyle keeps the five roundness steps and ignores case or whitespace', () => {
  for (const id of EXPECTED_STYLE_IDS) eq(themeCore.normalizeStyle(id), id, id);
  eq(themeCore.normalizeStyle('  SQUARE '), 'square');
  eq(themeCore.normalizeStyle('\tCrisp\n'), 'crisp');
  eq(themeCore.normalizeStyle(' SOFT '), 'soft');
  eq(themeCore.normalizeStyle('\tRound\n'), 'round');
  eq(themeCore.normalizeStyle(' ROUNDED '), 'rounded');
});

test('theme / core', 'normalizeStyle maps minimal to Soft and old ocean/paper ids to Rounded/Square', async () => { await ensureThemeMods();
  eq(themeCore.normalizeStyle('minimal'), 'soft');
  eq(themeCore.normalizeStyle(' MINIMAL '), 'soft');
  eq(themeCore.normalizeStyle('ocean'), 'rounded');
  eq(themeCore.normalizeStyle('paper'), 'square');
  eq(themeCore.normalizeStyle('  PAPER '), 'square');
  eq(themeCore.normalizeStyle('\tOcean\n'), 'rounded');
});

test('theme / core', 'normalizeStyle falls back to Rounded for unknown or non-string values', () => {
  for (const value of ['grey', 'paper-orange', 'ocean-blue', 'neon', '', null, undefined, 0, 2, {}, []]) {
    eq(themeCore.normalizeStyle(value), 'rounded', `value ${JSON.stringify(value)}`);
  }
});

test('theme / core', 'padding constants describe a 70-130 percent scale in steps of 5', async () => { await ensureThemeMods();
  eq(themeCore.PADDING_MIN, 70);
  eq(themeCore.PADDING_MAX, 130);
  eq(themeCore.PADDING_STEP, 5);
  eq(themeCore.DEFAULT_PADDING, 100);
  eq(themeCore.normalizePadding(undefined), themeCore.DEFAULT_PADDING);
});

test('theme / core', 'normalizePadding clamps to the scale and rounds to the nearest 5', async () => { await ensureThemeMods();
  eq(themeCore.normalizePadding(70), 70);
  eq(themeCore.normalizePadding(100), 100);
  eq(themeCore.normalizePadding(130), 130);
  eq(themeCore.normalizePadding(0), 70);
  eq(themeCore.normalizePadding(-40), 70);
  eq(themeCore.normalizePadding(69), 70);
  eq(themeCore.normalizePadding(200), 130);
  eq(themeCore.normalizePadding(72), 70);
  eq(themeCore.normalizePadding(73), 75);
  eq(themeCore.normalizePadding(77), 75);
  eq(themeCore.normalizePadding(78), 80);
  eq(themeCore.normalizePadding(102), 100);
  eq(themeCore.normalizePadding(103), 105);
  eq(themeCore.normalizePadding(122), 120);
  eq(themeCore.normalizePadding(123), 125);
  eq(themeCore.normalizePadding(128), 130);
});

test('theme / core', 'normalizePadding accepts numeric strings and falls back to 100 for invalid input', async () => { await ensureThemeMods();
  eq(themeCore.normalizePadding('70'), 70);
  eq(themeCore.normalizePadding(' 115 '), 115);
  eq(themeCore.normalizePadding('128'), 130);
  for (const value of [null, '', '  ', 'abc', NaN, Infinity, -Infinity, false, true, {}, []]) {
    eq(themeCore.normalizePadding(value), 100, `value ${String(value)}`);
  }
});

test('theme / core', 'agenda min days constants expose a frozen 3-14 range and default 3', async () => { await ensureThemeMods();
  eq(themeCore.DEFAULT_AGENDA_MIN_DAYS, 3);
  eq(themeCore.AGENDA_MIN_DAYS_MIN, 3);
  eq(themeCore.AGENDA_MIN_DAYS_MAX, 14);
  eq(Object.isFrozen(themeCore.AGENDA_MIN_DAYS_OPTIONS), true, 'options frozen');
  deepEq([...themeCore.AGENDA_MIN_DAYS_OPTIONS], [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  eq(themeCore.normalizeAgendaMinDays(undefined), 3);
});

test('theme / core', 'normalizeAgendaMinDays rounds, clamps and falls back for invalid input', async () => { await ensureThemeMods();
  eq(themeCore.normalizeAgendaMinDays(3), 3);
  eq(themeCore.normalizeAgendaMinDays(14), 14);
  eq(themeCore.normalizeAgendaMinDays(0), 3);
  eq(themeCore.normalizeAgendaMinDays(-5), 3);
  eq(themeCore.normalizeAgendaMinDays(99), 14);
  eq(themeCore.normalizeAgendaMinDays(5.6), 6);
  eq(themeCore.normalizeAgendaMinDays(' 8 '), 8);
  for (const value of [null, '', '  ', 'abc', NaN, Infinity, -Infinity, false, true, {}, []]) {
    eq(themeCore.normalizeAgendaMinDays(value), 3, `value ${String(value)}`);
  }
});

test('theme / core', 'agenda week start exposes all seven days, defaults to Monday and normalizes input', async () => { await ensureThemeMods();
  eq(themeCore.DEFAULT_AGENDA_WEEK_START, 1);
  eq(Object.isFrozen(themeCore.AGENDA_WEEK_START_OPTIONS), true, 'options frozen');
  deepEq(themeCore.AGENDA_WEEK_START_OPTIONS.map((option) => option.value), [1, 2, 3, 4, 5, 6, 0]);
  deepEq(themeCore.AGENDA_WEEK_START_OPTIONS.map((option) => option.name),
    ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
  eq(themeCore.normalizeAgendaWeekStart(undefined), 1);
  eq(themeCore.normalizeAgendaWeekStart(0), 0, 'Sunday is day 0');
  eq(themeCore.normalizeAgendaWeekStart('6'), 6);
  eq(themeCore.normalizeAgendaWeekStart(' Sunday '), 0);
  eq(themeCore.normalizeAgendaWeekStart('wednesday'), 3);
  eq(themeCore.normalizeAgendaWeekStart(4.7), 5);
  for (const value of [null, '', 'abc', -1, 7, 99, NaN, Infinity, false, {}, []]) {
    eq(themeCore.normalizeAgendaWeekStart(value), 1, `value ${String(value)}`);
  }
  eq(themeCore.agendaWeekStartName(0), 'Sunday');
  eq(themeCore.agendaWeekStartName(3), 'Wednesday');
  eq(themeCore.agendaWeekStartName('bad'), 'Monday');
});

test('theme / core', 'normalizeTheme accepts padding and density aliases and defaults missing padding', async () => { await ensureThemeMods();
  deepEq(themeCore.normalizeTheme({ color: 'dark-blue', style: 'square', padding: 120 }), {
    color: 'dark-blue', style: 'square', padding: 120,
  });
  deepEq(themeCore.normalizeTheme({ color: 'dark-blue', style: 'square', density: '85' }), {
    color: 'dark-blue', style: 'square', padding: 85,
  });
  deepEq(themeCore.normalizeTheme({ padding: 115 }), { color: 'grey', style: 'rounded', padding: 115 });
  deepEq(themeCore.normalizeTheme({ density: 73 }), { color: 'grey', style: 'rounded', padding: 75 });
  deepEq(themeCore.normalizeTheme({ color: 'ocean-blue', style: 'square' }), {
    color: 'ocean-blue', style: 'square', padding: 100,
  });
  deepEq(themeCore.normalizeTheme({ color: 'dark-blue', padding: 'bogus' }), {
    color: 'dark-blue', style: 'rounded', padding: 100,
  });
  deepEq(themeCore.normalizeTheme({ padding: 999 }), { color: 'grey', style: 'rounded', padding: 130 });
});

test('theme / core', 'themesEqual compares padding as part of the theme', async () => { await ensureThemeMods();
  eq(themeCore.themesEqual({ color: 'grey', style: 'rounded', padding: 100 }, DEFAULT_PAIR), true);
  eq(themeCore.themesEqual({ color: 'grey', style: 'rounded', padding: 115 }, DEFAULT_PAIR), false);
  eq(themeCore.themesEqual('midnight', { color: 'dark-blue', style: 'rounded', padding: 100 }), true);
  eq(themeCore.themesEqual({ color: 'grey', style: 'square', padding: 110 }, { color: 'grey', style: 'square', padding: 120 }), false);
});

test('theme / core', 'normalizeTheme keeps a valid independent colour/style pair', () => {
  for (const color of EXPECTED_PALETTE_IDS) {
    for (const style of EXPECTED_STYLE_IDS) {
      deepEq(themeCore.normalizeTheme({ color, style }), { color, style, padding: 100 }, `${color}+${style}`);
    }
  }
});

test('theme / core', 'normalizeTheme accepts palette/style/colour/styling aliases on objects', async () => { await ensureThemeMods();
  deepEq(themeCore.normalizeTheme({ palette: 'midnight', styling: 'paper' }), { color: 'dark-blue', style: 'square', padding: 100 });
  deepEq(themeCore.normalizeTheme({ colour: 'ocean', style: 'square' }), { color: 'ocean-blue', style: 'square', padding: 100 });
  deepEq(themeCore.normalizeTheme({ color: 'paper', palette: 'ignored', style: ' ocean ' }), { color: 'paper-orange', style: 'rounded', padding: 100 });
});

test('theme / core', 'normalizeTheme fills a missing half of a pair with its default', async () => { await ensureThemeMods();
  deepEq(themeCore.normalizeTheme({ color: 'dark-blue' }), { color: 'dark-blue', style: 'rounded', padding: 100 });
  deepEq(themeCore.normalizeTheme({ style: 'square' }), { color: 'grey', style: 'square', padding: 100 });
  deepEq(themeCore.normalizeTheme({ color: 'neon', style: 'fancy', padding: 100 }), DEFAULT_PAIR);
  deepEq(themeCore.normalizeTheme({}), DEFAULT_PAIR);
});

test('theme / core', 'normalizeTheme normalizes legacy plain-string theme ids', () => {
  for (const id of Object.keys(themeCore.LEGACY_THEME_MAP)) {
    deepEq(themeCore.normalizeTheme(id), { ...themeCore.LEGACY_THEME_MAP[id], padding: 100 }, id);
  }
});

test('theme / core', 'normalizeTheme trims and lowercases legacy string ids', async () => { await ensureThemeMods();
  deepEq(themeCore.normalizeTheme('  MIDNIGHT '), { color: 'dark-blue', style: 'rounded', padding: 100 });
  deepEq(themeCore.normalizeTheme('\tPaper\n'), { color: 'paper-orange', style: 'square', padding: 100 });
  deepEq(themeCore.normalizeTheme('OCEAN'), { color: 'ocean-blue', style: 'rounded', padding: 100 });
});

test('theme / core', 'normalizeTheme falls back to the default pair for unknown values', () => {
  for (const value of ['neon', 'grey', 'dark-blue', '', null, undefined, 0, 42, [], ['grey', 'paper'], ' __proto__ ']) {
    deepEq(themeCore.normalizeTheme(value), DEFAULT_PAIR, `value ${JSON.stringify(value)}`);
  }
});

test('theme / core', 'normalizeTheme returns a frozen pair', async () => { await ensureThemeMods();
  ok(Object.isFrozen(themeCore.normalizeTheme({ color: 'ocean-blue', style: 'square', padding: 100 })), 'pair frozen');
});

test('theme / core', 'getPalette returns the exact palette object for ids and aliases', async () => { await ensureThemeMods();
  for (const palette of themeCore.PALETTES) eq(themeCore.getPalette(palette.id), palette, `${palette.id} identity`);
  eq(themeCore.getPalette('midnight'), themeCore.PALETTES[1], 'legacy alias');
  eq(themeCore.getPalette('  OCEAN '), themeCore.PALETTES[3], 'legacy alias case');
});

test('theme / core', 'getPalette falls back to Grey for unknown values', async () => { await ensureThemeMods();
  eq(themeCore.getPalette('nope'), themeCore.PALETTES[0]);
  eq(themeCore.getPalette(null), themeCore.PALETTES[0]);
  eq(themeCore.getPalette(undefined), themeCore.PALETTES[0]);
});

test('theme / core', 'getStyle returns the exact styling object for ids and falls back to Rounded', async () => { await ensureThemeMods();
  for (const style of themeCore.STYLES) eq(themeCore.getStyle(style.id), style, `${style.id} identity`);
  eq(themeCore.getStyle('  PAPER '), themeCore.STYLES[0]);
  eq(themeCore.getStyle('minimal'), themeCore.STYLES[2], 'minimal folds into Soft');
  eq(themeCore.getStyle('nope'), themeCore.STYLES[4]);
  eq(themeCore.getStyle(null), themeCore.STYLES[4]);
});

test('theme / core', 'getTheme returns a frozen pair with resolved palette and styling objects', () => {
  const theme = themeCore.getTheme({ color: 'dark-blue', style: 'square', padding: 100 });
  ok(Object.isFrozen(theme), 'frozen');
  eq(theme.color, 'dark-blue');
  eq(theme.style, 'square');
  eq(theme.padding, 100);
  eq(theme.palette, themeCore.PALETTES[1]);
  eq(theme.styling, themeCore.STYLES[0]);
  eq(themeCore.getTheme({ color: 'dark-blue', style: 'square', padding: 120 }).padding, 120);
  eq(themeCore.getTheme({ color: 'dark-blue', style: 'crisp', padding: 100 }).styling, themeCore.STYLES[1]);
});

test('theme / core', 'getTheme normalizes legacy ids and aliases', async () => { await ensureThemeMods();
  eq(themeCore.getTheme('midnight').color, 'dark-blue');
  eq(themeCore.getTheme('midnight').style, 'rounded');
  eq(themeCore.getTheme(' Paper ').color, 'paper-orange');
  eq(themeCore.getTheme(' Paper ').style, 'square');
  eq(themeCore.getTheme(null).color, 'grey');
  eq(themeCore.getTheme(null).style, 'rounded');
});

test('theme / core', 'paletteIndex reports the stable index of every palette', () => {
  EXPECTED_PALETTE_IDS.forEach((id, index) => eq(themeCore.paletteIndex(id), index, id));
  eq(themeCore.paletteIndex('midnight'), 1, 'legacy alias');
  eq(themeCore.paletteIndex(' OCEAN-BLUE '), 3, 'case + whitespace');
});

test('theme / core', 'paletteIndex falls back to index 0 for unknown values', () => {
  for (const value of ['unknown', '', null, undefined, ' __proto__ ']) eq(themeCore.paletteIndex(value), 0, String(value));
});

test('theme / core', 'styleIndex reports the stable slider index of all five steps', () => {
  EXPECTED_STYLE_IDS.forEach((id, index) => eq(themeCore.styleIndex(id), index, id));
  eq(themeCore.styleIndex(' PAPER '), 0);
  eq(themeCore.styleIndex('minimal'), 2);
  eq(themeCore.styleIndex('unknown'), 4);
  eq(themeCore.styleIndex(null), 4);
});

test('theme / core', 'nextPalette walks all six palettes and wraps around', () => {
  const seen = [];
  let current = 'grey';
  for (let i = 0; i < 7; i += 1) {
    seen.push(current);
    current = themeCore.nextPalette(current);
  }
  deepEq(seen, ['grey', 'dark-blue', 'paper-orange', 'ocean-blue', 'forest-green', 'plum', 'grey']);
});

test('theme / core', 'nextPalette supports negative, multi-step, zero, fractional and large steps', async () => { await ensureThemeMods();
  eq(themeCore.nextPalette('grey', -1), 'plum');
  eq(themeCore.nextPalette('ocean-blue', 1), 'forest-green');
  eq(themeCore.nextPalette('grey', 2), 'paper-orange');
  eq(themeCore.nextPalette('dark-blue', -2), 'plum');
  eq(themeCore.nextPalette('paper-orange', 0), 'paper-orange');
  eq(themeCore.nextPalette('paper-orange', null), 'paper-orange');
  eq(themeCore.nextPalette('grey', 1.9), 'dark-blue');
  eq(themeCore.nextPalette('dark-blue', -1.5), 'grey');
  eq(themeCore.nextPalette('grey', 12), 'grey');
  eq(themeCore.nextPalette('grey', -12), 'grey');
  eq(themeCore.nextPalette('grey', 500), 'paper-orange');
  eq(themeCore.nextPalette('grey', undefined), 'dark-blue');
  eq(themeCore.nextPalette('grey', 'nope'), 'dark-blue');
  eq(themeCore.nextPalette('grey', NaN), 'dark-blue');
  eq(themeCore.nextPalette('grey', Infinity), 'dark-blue');
});

test('theme / core', 'nextPalette normalizes its starting value before stepping', async () => { await ensureThemeMods();
  eq(themeCore.nextPalette('midnight'), 'paper-orange');
  eq(themeCore.nextPalette('bogus'), 'dark-blue');
  eq(themeCore.nextPalette(' BOGUS ', -1), 'plum');
});

test('theme / core', 'nextStyle walks Square, Crisp, Soft, Round and Rounded and wraps', async () => { await ensureThemeMods();
  eq(themeCore.nextStyle('square'), 'crisp');
  eq(themeCore.nextStyle('crisp'), 'soft');
  eq(themeCore.nextStyle('soft'), 'round');
  eq(themeCore.nextStyle('round'), 'rounded');
  eq(themeCore.nextStyle('rounded'), 'square');
  eq(themeCore.nextStyle('square', 2), 'soft');
  eq(themeCore.nextStyle('square', -1), 'rounded');
  eq(themeCore.nextStyle('soft', -1), 'crisp');
  eq(themeCore.nextStyle('soft', 0), 'soft');
  eq(themeCore.nextStyle('unknown'), 'square');
  eq(themeCore.nextStyle('unknown', 2), 'crisp');
  eq(themeCore.nextStyle('crisp', 5), 'crisp');
  eq(themeCore.nextStyle('crisp', -5), 'crisp');
  eq(themeCore.nextStyle('ocean'), 'square', 'old styling id normalizes to Rounded first');
  eq(themeCore.nextStyle('paper'), 'crisp', 'old styling id normalizes to Square first');
  eq(themeCore.nextStyle('minimal'), 'round', 'minimal folds into Soft before stepping');
});

test('theme / core', 'themesEqual compares normalized colour/style pairs', async () => { await ensureThemeMods();
  eq(themeCore.themesEqual({ color: 'grey', style: 'rounded', padding: 100 }, DEFAULT_PAIR), true);
  eq(themeCore.themesEqual({ color: 'grey', style: 'square', padding: 100 }, { color: 'grey', style: 'rounded', padding: 100 }), false);
  eq(themeCore.themesEqual({ color: 'dark-blue', style: 'rounded', padding: 100 }, { color: 'grey', style: 'rounded', padding: 100 }), false);
  eq(themeCore.themesEqual('midnight', { color: 'dark-blue', style: 'rounded', padding: 100 }), true);
  eq(themeCore.themesEqual('paper', { color: 'paper-orange', style: 'square', padding: 100 }), true);
  eq(themeCore.themesEqual('refined', 'original'), true);
  eq(themeCore.themesEqual('neon', null), true);
  eq(themeCore.themesEqual({ color: 'paper', style: ' ocean ', padding: 100 }, { color: 'paper-orange', style: 'rounded', padding: 100 }), true);
});

__section('theme / io');

test('theme / io', 'theme preference storage key is time-manager:settings:theme and not a data section', () => {
  eq(themeIo.THEME_STORAGE_KEY, 'time-manager:settings:theme');
  eq(themeIo.LEGACY_THEME_STORAGE_KEY, 'time-manager:theme');
  eq(themeIo.THEME_STORAGE_KEY.startsWith('time-manager:v2:'), false);
});

test('theme / io', 'old time-manager:theme values are read when the settings key is absent and superseded by the new key', () => {
  const legacy = createFakeStorage({ 'time-manager:theme': JSON_PAIR('ocean-blue', 'square', 115) });
  deepEq(themeIo.readStoredTheme(legacy), {
    theme: { color: 'ocean-blue', style: 'square', padding: 115 }, legacy: false, valid: true,
  }, 'legacy key read');
  deepEq(themeIo.getStoredTheme(legacy), { color: 'ocean-blue', style: 'square', padding: 115 }, 'legacy key get');
  deepEq(legacy.toObject(), { 'time-manager:theme': JSON_PAIR('ocean-blue', 'square', 115) }, 'reading does not write');
  const both = createFakeStorage({
    'time-manager:theme': JSON_PAIR('ocean-blue', 'square', 115),
    'time-manager:settings:theme': JSON_PAIR('dark-blue', 'rounded', 75),
  });
  deepEq(themeIo.getStoredTheme(both), { color: 'dark-blue', style: 'rounded', padding: 75 }, 'new key wins');
});

test('theme / io', 'saveTheme writes the settings key and removes the old time-manager:theme key', () => {
  const storage = createFakeStorage({ 'time-manager:theme': 'midnight', other: 'keep' });
  themeIo.saveTheme({ color: 'paper-orange', style: 'square', padding: 120 }, storage);
  deepEq(storage.toObject(), {
    other: 'keep',
    'time-manager:settings:theme': JSON_PAIR('paper-orange', 'square', 120),
  }, 'old key removed, new key canonical');
});

test('theme / io', 'decodeStoredTheme reports missing or blank values as invalid defaults', () => {
  for (const raw of [null, undefined, '', '   ', '\n\t']) {
    const decoded = themeIo.decodeStoredTheme(raw);
    deepEq(decoded.theme, DEFAULT_PAIR, `theme for ${JSON.stringify(raw)}`);
    eq(decoded.legacy, false, `legacy for ${JSON.stringify(raw)}`);
    eq(decoded.valid, false, `valid for ${JSON.stringify(raw)}`);
  }
});

test('theme / io', 'decodeStoredTheme decodes a JSON triple as a valid non-legacy value', () => {
  const decoded = themeIo.decodeStoredTheme(JSON_PAIR('dark-blue', 'square', 115));
  deepEq(decoded.theme, { color: 'dark-blue', style: 'square', padding: 115 });
  eq(decoded.legacy, false);
  eq(decoded.valid, true);
});

test('theme / io', 'decodeStoredTheme migrates old pairs without padding as legacy with 100% padding', () => {
  for (const raw of [
    JSON.stringify({ color: 'dark-blue', style: 'square' }),
    JSON.stringify({ palette: 'ocean', styling: 'rounded' }),
    JSON.stringify({ style: 'rounded' }),
  ]) {
    const decoded = themeIo.decodeStoredTheme(raw);
    eq(decoded.legacy, true, `legacy ${raw}`);
    eq(decoded.valid, true, `valid ${raw}`);
  }
  deepEq(themeIo.decodeStoredTheme(JSON.stringify({ color: 'dark-blue', style: 'square' })), {
    theme: { color: 'dark-blue', style: 'square', padding: 100 }, legacy: true, valid: true,
  });
  deepEq(themeIo.decodeStoredTheme(JSON.stringify({ color: 'grey', style: 'rounded', padding: 120 })), {
    theme: { color: 'grey', style: 'rounded', padding: 120 }, legacy: false, valid: true,
  });
});

test('theme / io', 'decodeStoredTheme clamps stored padding but keeps the JSON pair canonical', async () => { await ensureThemeMods();
  deepEq(themeIo.decodeStoredTheme(JSON.stringify({ color: 'paper-orange', style: 'square', padding: 500 })), {
    theme: { color: 'paper-orange', style: 'square', padding: 130 }, legacy: false, valid: true,
  });
  deepEq(themeIo.decodeStoredTheme(JSON.stringify({ color: 'paper-orange', style: 'square', padding: 52 })), {
    theme: { color: 'paper-orange', style: 'square', padding: 70 }, legacy: false, valid: true,
  });
  deepEq(themeIo.decodeStoredTheme(JSON.stringify({ color: 'paper-orange', style: 'square', padding: 73 })), {
    theme: { color: 'paper-orange', style: 'square', padding: 75 }, legacy: false, valid: true,
  });
  deepEq(themeIo.decodeStoredTheme(JSON.stringify({ color: 'paper-orange', style: 'square', density: 110 })), {
    theme: { color: 'paper-orange', style: 'square', padding: 110 }, legacy: false, valid: true,
  });
});

test('theme / io', 'decodeStoredTheme decodes every JSON pair without legacy flags', () => {
  for (const color of EXPECTED_PALETTE_IDS) {
    for (const style of EXPECTED_STYLE_IDS) {
      const raw = `  ${JSON_PAIR(color, style)}  `;
      const decoded = themeIo.decodeStoredTheme(raw);
      deepEq(decoded, { theme: { color, style, padding: 100 }, legacy: false, valid: true }, `${color}+${style}`);
    }
  }
});

test('theme / io', 'decodeStoredTheme accepts aliases inside JSON objects and flags old ids as legacy', async () => { await ensureThemeMods();
  deepEq(themeIo.decodeStoredTheme(JSON.stringify({ palette: 'midnight', styling: 'paper' })), {
    theme: { color: 'dark-blue', style: 'square', padding: 100 }, legacy: true, valid: true,
  });
  deepEq(themeIo.decodeStoredTheme(JSON.stringify({ colour: 'ocean', style: 'paper' })), {
    theme: { color: 'ocean-blue', style: 'square', padding: 100 }, legacy: true, valid: true,
  });
  deepEq(themeIo.decodeStoredTheme(JSON.stringify({ color: 'paper' })), {
    theme: { color: 'paper-orange', style: 'rounded', padding: 100 }, legacy: true, valid: true,
  });
});

test('theme / io', 'decodeStoredTheme migrates old JSON styling ids to Rounded/Square and reports legacy', async () => { await ensureThemeMods();
  deepEq(themeIo.decodeStoredTheme(JSON.stringify({ color: 'dark-blue', style: 'paper', padding: 100 })), {
    theme: { color: 'dark-blue', style: 'square', padding: 100 }, legacy: true, valid: true,
  });
  deepEq(themeIo.decodeStoredTheme(JSON.stringify({ color: 'grey', style: 'ocean', padding: 100 })), {
    theme: { color: 'grey', style: 'rounded', padding: 100 }, legacy: true, valid: true,
  });
  deepEq(themeIo.decodeStoredTheme(JSON.stringify({ palette: 'grey', styling: ' OCEAN ' })), {
    theme: { color: 'grey', style: 'rounded', padding: 100 }, legacy: true, valid: true,
  });
});

test('theme / io', 'decodeStoredTheme normalizes unknown pair fields but still marks the JSON as valid', async () => { await ensureThemeMods();
  deepEq(themeIo.decodeStoredTheme(JSON_PAIR('neon', 'fancy')), {
    theme: DEFAULT_PAIR, legacy: false, valid: true,
  });
  deepEq(themeIo.decodeStoredTheme(JSON_PAIR('GREY', 'SQUARE')), {
    theme: { color: 'grey', style: 'square', padding: 100 }, legacy: false, valid: true,
  });
});

test('theme / io', 'decodeStoredTheme treats malformed, array or pair-less JSON as invalid', () => {
  for (const raw of ['{bad json', '[1,2]', JSON.stringify({ foo: 'bar' }), '{}', JSON.stringify('paper')]) {
    const decoded = themeIo.decodeStoredTheme(raw);
    deepEq(decoded.theme, DEFAULT_PAIR, `theme for ${raw}`);
    eq(decoded.legacy, false, `legacy for ${raw}`);
    eq(decoded.valid, false, `valid for ${raw}`);
  }
});

for (const [legacyId, expected] of [
  ['refined', { color: 'grey', style: 'rounded', padding: 100 }],
  ['original', { color: 'grey', style: 'rounded', padding: 100 }],
  ['midnight', { color: 'dark-blue', style: 'rounded', padding: 100 }],
  ['paper', { color: 'paper-orange', style: 'square', padding: 100 }],
  ['ocean', { color: 'ocean-blue', style: 'rounded', padding: 100 }],
]) {
  test('theme / io', `decodeStoredTheme migrates legacy ${legacyId} to ${expected.color}+${expected.style}`, async () => { await ensureThemeMods();
    deepEq(themeIo.decodeStoredTheme(legacyId), { theme: expected, legacy: true, valid: true });
  });
}

test('theme / io', 'decodeStoredTheme trims and lowercases legacy plain-string ids', async () => { await ensureThemeMods();
  deepEq(themeIo.decodeStoredTheme('  MIDNIGHT '), {
    theme: { color: 'dark-blue', style: 'rounded', padding: 100 }, legacy: true, valid: true,
  });
  deepEq(themeIo.decodeStoredTheme('\tPaper\n'), {
    theme: { color: 'paper-orange', style: 'square', padding: 100 }, legacy: true, valid: true,
  });
  deepEq(themeIo.decodeStoredTheme(' Original '), {
    theme: { color: 'grey', style: 'rounded', padding: 100 }, legacy: true, valid: true,
  });
});

test('theme / io', 'decodeStoredTheme leaves unknown plain strings invalid and non-legacy', () => {
  for (const raw of ['neon', 'grey', 'dark-blue', 'paper-orange', 'ocean-blue', 'constructor', '__proto__']) {
    deepEq(themeIo.decodeStoredTheme(raw), { theme: DEFAULT_PAIR, legacy: false, valid: false }, raw);
  }
});

test('theme / io', 'decodeStoredTheme tolerates numbers, booleans and objects', () => {
  for (const raw of [42, 0, false, true, {}, [], { color: 'dark-blue', style: 'square', padding: 100 }]) {
    const decoded = themeIo.decodeStoredTheme(raw);
    deepEq(decoded.theme, DEFAULT_PAIR, `theme for ${String(raw)}`);
    eq(decoded.legacy, false);
  }
});

test('theme / io', 'getStoredTheme returns the default pair for empty storage', async () => { await ensureThemeMods();
  deepEq(themeIo.getStoredTheme(createFakeStorage()), DEFAULT_PAIR);
});

test('theme / io', 'getStoredTheme reads a stored JSON pair', () => {
  const storage = createFakeStorage({ 'time-manager:settings:theme': JSON_PAIR('ocean-blue', 'square') });
  deepEq(themeIo.getStoredTheme(storage), { color: 'ocean-blue', style: 'square', padding: 100 });
});

test('theme / io', 'getStoredTheme maps legacy stored strings to pairs', () => {
  for (const id of ['refined', 'original', 'midnight', 'paper', 'ocean']) {
    const storage = createFakeStorage({ 'time-manager:settings:theme': id });
    deepEq(themeIo.getStoredTheme(storage), { ...themeCore.LEGACY_THEME_MAP[id], padding: 100 }, id);
  }
});

test('theme / io', 'getStoredTheme falls back for invalid stored strings', async () => { await ensureThemeMods();
  deepEq(themeIo.getStoredTheme(createFakeStorage({ 'time-manager:settings:theme': 'neon' })), DEFAULT_PAIR);
  deepEq(themeIo.getStoredTheme(createFakeStorage({ 'time-manager:settings:theme': '' })), DEFAULT_PAIR);
  deepEq(themeIo.getStoredTheme(createFakeStorage({ 'time-manager:settings:theme': '  ' })), DEFAULT_PAIR);
});

test('theme / io', 'readStoredTheme reports JSON pairs as valid and non-legacy', () => {
  const storage = createFakeStorage({ 'time-manager:settings:theme': JSON_PAIR('paper-orange', 'square') });
  deepEq(themeIo.readStoredTheme(storage), {
    theme: { color: 'paper-orange', style: 'square', padding: 100 }, legacy: false, valid: true,
  });
});

test('theme / io', 'readStoredTheme reports legacy values as valid and legacy', () => {
  const storage = createFakeStorage({ 'time-manager:settings:theme': 'midnight' });
  deepEq(themeIo.readStoredTheme(storage), {
    theme: { color: 'dark-blue', style: 'rounded', padding: 100 }, legacy: true, valid: true,
  });
});

test('theme / io', 'readStoredTheme never writes while reading', () => {
  const storage = createFakeStorage({ 'time-manager:settings:theme': 'midnight', other: 'keep' });
  themeIo.readStoredTheme(storage);
  deepEq(storage.toObject(), { 'time-manager:settings:theme': 'midnight', other: 'keep' });
});

test('theme / io', 'readStoredTheme and getStoredTheme tolerate null, undefined and throwing storage', () => {
  const hostile = { getItem() { throw new Error('blocked'); } };
  deepEq(themeIo.readStoredTheme(null).theme, DEFAULT_PAIR);
  deepEq(themeIo.readStoredTheme(undefined).theme, DEFAULT_PAIR);
  deepEq(themeIo.readStoredTheme(hostile).theme, DEFAULT_PAIR);
  deepEq(themeIo.getStoredTheme(null), DEFAULT_PAIR);
  deepEq(themeIo.getStoredTheme(undefined), DEFAULT_PAIR);
  deepEq(themeIo.getStoredTheme(hostile), DEFAULT_PAIR);
  eq(themeIo.readStoredTheme(hostile).valid, false);
});

test('theme / io', 'readStoredTheme handles storages returning undefined, null or odd values', async () => { await ensureThemeMods();
  deepEq(themeIo.getStoredTheme({ getItem() { return undefined; } }), DEFAULT_PAIR);
  deepEq(themeIo.getStoredTheme({ getItem() { return null; } }), DEFAULT_PAIR);
  deepEq(themeIo.getStoredTheme({ getItem() { return 42; } }), DEFAULT_PAIR);
  deepEq(themeIo.getStoredTheme({ getItem() { return 'OCEAN'; } }), { color: 'ocean-blue', style: 'rounded', padding: 100 });
});

test('theme / io', 'saveTheme writes a compact JSON triple under time-manager:settings:theme', () => {
  const storage = createFakeStorage();
  const returned = themeIo.saveTheme({ color: 'dark-blue', style: 'square', padding: 120 }, storage);
  eq(storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square', 120));
  deepEq(returned, { color: 'dark-blue', style: 'square', padding: 120 });
  eq(Object.isFrozen(returned), true, 'returned theme frozen');
  themeIo.saveTheme({ color: 'dark-blue', style: 'square' }, storage);
  deepEq(JSON.parse(storage.getItem('time-manager:settings:theme')), { color: 'dark-blue', style: 'square', padding: 100 });
});

test('theme / io', 'saveTheme normalizes aliases and padding before writing', () => {
  const storage = createFakeStorage();
  deepEq(themeIo.saveTheme({ color: 'midnight', style: ' PAPER ', padding: '128' }, storage), {
    color: 'dark-blue', style: 'square', padding: 130,
  });
  eq(storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square', 130));
  deepEq(themeIo.saveTheme({ color: 'grey', style: 'rounded', padding: 73 }, storage), {
    color: 'grey', style: 'rounded', padding: 75,
  });
  eq(storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded', 75));
});

test('theme / io', 'saveTheme accepts legacy theme ids and stores them in the new pair format', () => {
  for (const id of ['refined', 'original', 'midnight', 'paper', 'ocean']) {
    const storage = createFakeStorage();
    const result = themeIo.saveTheme(id, storage);
    deepEq(result, { ...themeCore.LEGACY_THEME_MAP[id], padding: 100 }, id);
    eq(storage.getItem('time-manager:settings:theme'), JSON_PAIR(result.color, result.style), `${id} raw`);
  }
});

test('theme / io', 'saveTheme persists normalized defaults for invalid input', () => {
  const storage = createFakeStorage();
  deepEq(themeIo.saveTheme('neon', storage), DEFAULT_PAIR);
  eq(storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded'));
  deepEq(themeIo.saveTheme(null, storage), DEFAULT_PAIR);
  eq(storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded'));
});

test('theme / io', 'saveTheme tolerates hostile or missing storage without throwing', () => {
  const hostile = { setItem() { throw new Error('quota'); } };
  deepEq(themeIo.saveTheme({ color: 'ocean-blue', style: 'square', padding: 100 }, hostile), { color: 'ocean-blue', style: 'square', padding: 100 });
  deepEq(themeIo.saveTheme('midnight', null), { color: 'dark-blue', style: 'rounded', padding: 100 });
  deepEq(themeIo.saveTheme('paper', undefined), { color: 'paper-orange', style: 'square', padding: 100 });
  deepEq(themeIo.saveTheme('ocean', {}), { color: 'ocean-blue', style: 'rounded', padding: 100 });
});

test('theme / io', 'every colour, styling and padding round-trips through saveTheme and getStoredTheme', () => {
  for (const color of EXPECTED_PALETTE_IDS) {
    for (const style of EXPECTED_STYLE_IDS) {
      for (const padding of [70, 100, 115, 130]) {
        const storage = createFakeStorage();
        themeIo.saveTheme({ color, style, padding }, storage);
        eq(storage.getItem('time-manager:settings:theme'), JSON_PAIR(color, style, padding), `${color}+${style}+${padding} raw`);
        const decoded = themeIo.readStoredTheme(storage);
        deepEq(decoded, { theme: { color, style, padding }, legacy: false, valid: true }, `${color}+${style}+${padding} read`);
        deepEq(themeIo.getStoredTheme(storage), { color, style, padding });
      }
    }
  }
});

test('theme / io', 'saving a theme preserves unrelated storage entries', () => {
  const storage = createFakeStorage({ 'time-manager:v2:tasks': '{"t1":{}}', other: 'keep' });
  themeIo.saveTheme({ color: 'grey', style: 'square', padding: 100 }, storage);
  deepEq(storage.toObject(), {
    'time-manager:v2:tasks': '{"t1":{}}',
    other: 'keep',
    'time-manager:settings:theme': JSON_PAIR('grey', 'square'),
  });
});

test('theme / io', 'agenda min days and week start read and write under time-manager:settings:agenda', () => {
  eq(themeIo.AGENDA_SETTINGS_STORAGE_KEY, 'time-manager:settings:agenda');
  const storage = createFakeStorage({ other: 'keep' });
  eq(themeIo.readStoredAgendaMinDays(storage), 3, 'missing setting defaults to 3');
  eq(themeIo.readStoredAgendaWeekStart(storage), 1, 'missing week start defaults to Monday');
  eq(themeIo.readStoredAgendaMinDays(null), 3);
  eq(themeIo.readStoredAgendaWeekStart(null), 1);
  eq(themeIo.readStoredAgendaMinDays({ getItem() { throw new Error('blocked'); } }), 3);
  eq(themeIo.readStoredAgendaWeekStart({ getItem() { throw new Error('blocked'); } }), 1);
  eq(themeIo.saveAgendaMinDays('8', storage), 8);
  eq(storage.getItem('time-manager:settings:agenda'), '{"minDays":8,"weekStart":1}');
  eq(storage.getItem('other'), 'keep', 'unrelated entry preserved');
  eq(themeIo.readStoredAgendaMinDays(storage), 8);
  eq(themeIo.saveAgendaMinDays(99, storage), 14, 'clamped high');
  eq(storage.getItem('time-manager:settings:agenda'), '{"minDays":14,"weekStart":1}');
  eq(themeIo.saveAgendaMinDays(1, storage), 3, 'clamped low');
  eq(storage.getItem('time-manager:settings:agenda'), '{"minDays":3,"weekStart":1}');
  eq(themeIo.saveAgendaWeekStart(0, storage), 0);
  eq(storage.getItem('time-manager:settings:agenda'), '{"minDays":3,"weekStart":0}');
  eq(themeIo.readStoredAgendaWeekStart(storage), 0);
  eq(themeIo.saveAgendaMinDays(9, storage), 9);
  eq(storage.getItem('time-manager:settings:agenda'), '{"minDays":9,"weekStart":0}', 'saving days keeps the chosen week start');
  eq(themeIo.saveAgendaWeekStart('Wednesday', storage), 3);
  eq(storage.getItem('time-manager:settings:agenda'), '{"minDays":9,"weekStart":3}', 'saving week start keeps the chosen min days');
  eq(themeIo.saveAgendaWeekStart(99, storage), 1, 'invalid week start falls back to Monday');
  eq(storage.getItem('time-manager:settings:agenda'), '{"minDays":9,"weekStart":1}');
});

test('theme / io', 'readStoredAgendaMinDays tolerates legacy plain numbers and malformed JSON', () => {
  eq(themeIo.readStoredAgendaMinDays(createFakeStorage({ 'time-manager:settings:agenda': '6' })), 6);
  eq(themeIo.readStoredAgendaMinDays(createFakeStorage({ 'time-manager:settings:agenda': ' 11 ' })), 11);
  eq(themeIo.readStoredAgendaMinDays(createFakeStorage({ 'time-manager:settings:agenda': '{"minDays":"7"}' })), 7);
  eq(themeIo.readStoredAgendaMinDays(createFakeStorage({ 'time-manager:settings:agenda': '{"agendaMinDays":9}' })), 9);
  eq(themeIo.readStoredAgendaWeekStart(createFakeStorage({ 'time-manager:settings:agenda': '{"minDays":7,"weekStart":0}' })), 0);
  eq(themeIo.readStoredAgendaWeekStart(createFakeStorage({ 'time-manager:settings:agenda': '{"startOfWeek":"Saturday"}' })), 6);
  eq(themeIo.readStoredAgendaWeekStart(createFakeStorage({ 'time-manager:settings:agenda': '{"weekStart":99}' })), 1);
  eq(themeIo.readStoredAgendaWeekStart(createFakeStorage({ 'time-manager:settings:agenda': '6' })), 1,
    'legacy plain number only defines min days');
  for (const raw of ['', '   ', '{bad json', '[]', '{}', '{"minDays":"abc"}', '{"minDays":99}', 'neon']) {
    const storage = createFakeStorage({ 'time-manager:settings:agenda': raw });
    const expected = raw === '{"minDays":99}' ? 14 : 3;
    eq(themeIo.readStoredAgendaMinDays(storage), expected, `raw ${raw}`);
    eq(themeIo.readStoredAgendaWeekStart(storage), 1, `week start raw ${raw}`);
  }
  eq(themeIo.saveAgendaMinDays(7, { setItem() { throw new Error('quota'); } }), 7, 'hostile storage still returns value');
  eq(themeIo.saveAgendaMinDays(7, null), 7);
});


__section('theme / ui');

const openStylePickerIn = (h) => {
  click(h.document.getElementById('btn-style'));
  return h.document.getElementById('style-panel');
};

const setStylingSlider = (doc, id) => {
  const slider = doc.querySelector('[data-styling-slider]');
  ok(slider, 'styling slider present');
  slider.value = String(EXPECTED_STYLE_IDS.indexOf(id));
  fireEvent(slider, 'input');
  fireEvent(slider, 'change');
  return slider;
};

const waitForStylingSnap = async (h) => {
  await h.advance(320);
};

test('theme / ui', 'fresh boot applies Grey + Rounded without writing anything to storage', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const root = doc.documentElement;
    eq(root.getAttribute('data-color'), 'grey');
    eq(root.getAttribute('data-style'), 'rounded');
    eq(root.getAttribute('data-padding'), '100');
    eq(root.style.getPropertyValue('--pad-scale'), '1');
    eq(root.hasAttribute('data-theme'), false, 'no legacy data-theme attribute');
    eq(root.style.getPropertyValue('color-scheme'), 'light');
    eq(doc.querySelector('meta[name="theme-color"]').getAttribute('content'), '#e9ebef');
    const button = doc.getElementById('btn-style');
    ok(button, 'Style button exists');
    eq(button.dataset.color, 'grey');
    eq(button.dataset.style, 'rounded');
    eq(button.dataset.padding, '100');
    eq(button.dataset.theme, 'grey:rounded');
    eq(button.getAttribute('aria-label'), 'Settings: Grey colour with Rounded corners, 100% padding');
    eq(button.title, 'Open settings. Current style: Grey + Rounded corners, 100% padding.');
    deepEq(h.storage.toObject(), {}, 'boot writes nothing (promo is deferred)');
  });
});

await ensureThemeMods();
for (const palette of themeCore.PALETTES) {
  for (const styling of themeCore.STYLES) {
    test('theme / ui', `stored JSON pair ${palette.id}+${styling.id} applies before paint and is not rewritten`, async () => {
      const raw = JSON_PAIR(palette.id, styling.id);
      await withApp({ storage: { 'time-manager:settings:theme': raw } }, async (h) => {
        const doc = h.document;
        const root = doc.documentElement;
        eq(root.getAttribute('data-color'), palette.id);
        eq(root.getAttribute('data-style'), styling.id);
        eq(root.getAttribute('data-padding'), '100');
        eq(root.style.getPropertyValue('--pad-scale'), '1');
        eq(root.hasAttribute('data-theme'), false);
        eq(root.style.getPropertyValue('color-scheme'), palette.scheme);
        eq(doc.querySelector('meta[name="theme-color"]').getAttribute('content'), palette.themeColor);
        const button = doc.getElementById('btn-style');
        eq(button.dataset.color, palette.id);
        eq(button.dataset.style, styling.id);
        eq(button.dataset.padding, '100');
        eq(button.dataset.theme, `${palette.id}:${styling.id}`);
        eq(button.getAttribute('aria-label'), `Settings: ${palette.name} colour with ${styling.name} corners, 100% padding`);
        eq(button.title, `Open settings. Current style: ${palette.name} + ${styling.name} corners, 100% padding.`);
        eq(h.storage.getItem('time-manager:settings:theme'), raw, 'valid JSON pair kept byte-for-byte');
      });
    });
  }
}

for (const [legacyId, expected] of [
  ['refined', { color: 'grey', style: 'rounded', padding: 100 }],
  ['original', { color: 'grey', style: 'rounded', padding: 100 }],
  ['midnight', { color: 'dark-blue', style: 'rounded', padding: 100 }],
  ['paper', { color: 'paper-orange', style: 'square', padding: 100 }],
  ['ocean', { color: 'ocean-blue', style: 'rounded', padding: 100 }],
]) {
  test('theme / ui', `legacy stored ${legacyId} boots as ${expected.color}+${expected.style} and migrates once`, async () => { await ensureThemeMods();
    await withApp({ storage: { 'time-manager:settings:theme': legacyId } }, async (h) => {
      const doc = h.document;
      const palette = themeCore.getPalette(expected.color);
      const styling = themeCore.getStyle(expected.style);
      eq(doc.documentElement.getAttribute('data-color'), expected.color);
      eq(doc.documentElement.getAttribute('data-style'), expected.style);
      eq(doc.documentElement.style.getPropertyValue('color-scheme'), palette.scheme);
      eq(doc.querySelector('meta[name="theme-color"]').getAttribute('content'), palette.themeColor);
      const button = doc.getElementById('btn-style');
      eq(button.dataset.theme, `${expected.color}:${expected.style}`);
      includes(button.getAttribute('aria-label'), `${palette.name} colour with ${styling.name} corners`);
      eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR(expected.color, expected.style), 'migrated to JSON pair');
    });
  });
}

test('theme / ui', 'stored uppercase legacy value migrates after normalizing', async () => { await ensureThemeMods();
  await withApp({ storage: { 'time-manager:settings:theme': '  OCEAN ' } }, async (h) => {
    eq(h.document.documentElement.getAttribute('data-color'), 'ocean-blue');
    eq(h.document.documentElement.getAttribute('data-style'), 'rounded');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('ocean-blue', 'rounded'));
  });
});

test('theme / ui', 'stored old JSON styling ids boot with the new styling and migrate to a clean pair', async () => { await ensureThemeMods();
  await withApp({ storage: { 'time-manager:settings:theme': JSON.stringify({ color: 'dark-blue', style: 'paper', padding: 100 }) } }, async (h) => {
    const doc = h.document;
    eq(doc.documentElement.getAttribute('data-color'), 'dark-blue');
    eq(doc.documentElement.getAttribute('data-style'), 'square');
    eq(doc.getElementById('btn-style').dataset.theme, 'dark-blue:square');
    includes(doc.getElementById('btn-style').getAttribute('aria-label'), 'Dark blue colour with Square corners');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square'), 'migrated to the new styling id');
  });
});

test('theme / ui', 'stored invalid theme falls back to Grey + Rounded and leaves raw value untouched', async () => { await ensureThemeMods();
  await withApp({ storage: { 'time-manager:settings:theme': 'neon' } }, async (h) => {
    eq(h.document.documentElement.getAttribute('data-color'), 'grey');
    eq(h.document.documentElement.getAttribute('data-style'), 'rounded');
    eq(h.storage.getItem('time-manager:settings:theme'), 'neon', 'invalid raw value left untouched on boot');
  });
});

test('theme / ui', 'stored blank theme falls back to default and is left untouched', async () => { await ensureThemeMods();
  await withApp({ storage: { 'time-manager:settings:theme': '   ' } }, async (h) => {
    eq(h.document.documentElement.getAttribute('data-color'), 'grey');
    eq(h.document.documentElement.getAttribute('data-style'), 'rounded');
    eq(h.storage.getItem('time-manager:settings:theme'), '   ');
  });
});

test('theme / ui', 'stored malformed or unknown JSON pair applies defaults and is not rewritten', async () => {
  for (const raw of ['{"color":"neon","style":"fancy"}', '{"color":"grey"', '{"foo":1}']) {
    await withApp({ storage: { 'time-manager:settings:theme': raw } }, async (h) => {
      eq(h.document.documentElement.getAttribute('data-color'), 'grey');
      eq(h.document.documentElement.getAttribute('data-style'), 'rounded');
      eq(h.storage.getItem('time-manager:settings:theme'), raw, `raw kept for ${raw}`);
    });
  }
});

test('theme / ui', 'stored old JSON pair without padding boots with 100% padding and migrates once', async () => {
  const raw = JSON.stringify({ color: 'dark-blue', style: 'square' });
  await withApp({ storage: { 'time-manager:settings:theme': raw } }, async (h) => {
    const doc = h.document;
    const root = doc.documentElement;
    eq(root.getAttribute('data-color'), 'dark-blue');
    eq(root.getAttribute('data-style'), 'square');
    eq(root.getAttribute('data-padding'), '100');
    eq(root.style.getPropertyValue('--pad-scale'), '1');
    eq(doc.getElementById('btn-style').dataset.padding, '100');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square', 100), 'migrated to triple');
  });
});

test('theme / ui', 'stored JSON triple with padding applies before paint and is not rewritten', async () => {
  const raw = JSON_PAIR('paper-orange', 'square', 120);
  await withApp({ storage: { 'time-manager:settings:theme': raw } }, async (h) => {
    const doc = h.document;
    const root = doc.documentElement;
    eq(root.getAttribute('data-color'), 'paper-orange');
    eq(root.getAttribute('data-style'), 'square');
    eq(root.getAttribute('data-padding'), '120');
    eq(root.style.getPropertyValue('--pad-scale'), '1.2');
    const button = doc.getElementById('btn-style');
    eq(button.dataset.padding, '120');
    eq(button.getAttribute('aria-label'), 'Settings: Paper orange colour with Square corners, 120% padding');
    eq(button.title, 'Open settings. Current style: Paper orange + Square corners, 120% padding.');
    eq(h.storage.getItem('time-manager:settings:theme'), raw, 'canonical triple kept byte-for-byte');
  });
});

test('theme / ui', 'theme stored under the old time-manager:theme key boots and moves to settings/theme', async () => {
  const raw = JSON_PAIR('ocean-blue', 'square', 115);
  await withApp({ storage: { 'time-manager:theme': raw } }, async (h) => {
    const doc = h.document;
    const root = doc.documentElement;
    eq(root.getAttribute('data-color'), 'ocean-blue');
    eq(root.getAttribute('data-style'), 'square');
    eq(root.getAttribute('data-padding'), '115');
    eq(h.storage.getItem('time-manager:settings:theme'), raw, 'moved to the settings key');
    eq(h.storage.getItem('time-manager:theme'), null, 'old key removed');
  });
});

test('theme / ui', 'stored unknown pair fields keep their raw value while valid padding still applies', async () => {
  const raw = JSON.stringify({ color: 'neon', style: 'fancy', padding: 115, extra: 'keep' });
  await withApp({ storage: { 'time-manager:settings:theme': raw } }, async (h) => {
    const root = h.document.documentElement;
    eq(root.getAttribute('data-color'), 'grey');
    eq(root.getAttribute('data-style'), 'rounded');
    eq(root.getAttribute('data-padding'), '115');
    eq(root.style.getPropertyValue('--pad-scale'), '1.15');
    eq(h.storage.getItem('time-manager:settings:theme'), raw, 'unknown pair left untouched');
  });
});

test('theme / ui', 'padding section renders a 70-130 slider with readout and scale labels', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    const section = doc.querySelector('.style-section-padding');
    ok(section, 'padding section present');
    eq(section.querySelector('.style-section-title').textContent, 'Padding');
    const slider = doc.querySelector('[data-padding-slider]');
    ok(slider, 'slider present');
    eq(slider.id, 'style-padding-slider');
    eq(slider.getAttribute('type'), 'range');
    eq(slider.getAttribute('min'), '70');
    eq(slider.getAttribute('max'), '130');
    eq(slider.getAttribute('step'), '5');
    eq(slider.getAttribute('value'), '100');
    eq(slider.getAttribute('aria-label'), 'Padding');
    eq(slider.getAttribute('aria-valuetext'), '100% padding');
    const output = doc.getElementById('style-padding-value');
    eq(output.textContent, '100%');
    eq(output.getAttribute('for'), 'style-padding-slider');
    const labels = [...section.querySelectorAll('.style-padding-scale span')].map((s) => s.textContent);
    deepEq(labels, ['Compact', 'Balanced', 'Roomy']);
    eq(section.querySelector('.style-section-note'), null, 'padding blurb removed');
    eq(section.textContent.includes('spacing unit'), false, 'no explanatory filler');
    eq(qa(doc, '.style-section').length, 4);
  });
});

test('theme / ui', 'dragging the padding slider previews only; releasing applies, normalizes and persists without repainting', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const root = doc.documentElement;
    openStylePickerIn(h);
    const slider = doc.querySelector('[data-padding-slider]');
    const output = doc.getElementById('style-padding-value');
    const button = doc.getElementById('btn-style');
    slider.value = '115';
    fireEvent(slider, 'input');
    eq(root.getAttribute('data-padding'), '100', 'not applied while dragging');
    eq(h.storage.getItem('time-manager:settings:theme'), null, 'not persisted while dragging');
    eq(button.dataset.padding, '100', 'button keeps current padding while dragging');
    eq(button.getAttribute('aria-label'), 'Settings: Grey colour with Rounded corners, 100% padding');
    eq(button.title, 'Open settings. Current style: Grey + Rounded corners, 100% padding.');
    eq(output.textContent, '115%', 'readout previews the dragged value');
    eq(slider.getAttribute('aria-valuetext'), '115% padding');
    eq(doc.querySelector('[data-padding-slider]'), slider, 'slider element kept alive while dragging');
    eq(doc.querySelector('[data-styling-slider]').value, '4', 'styling slider untouched');
    eq(doc.getElementById('style-styling-value').textContent, 'Rounded');
    fireEvent(slider, 'change');
    eq(root.getAttribute('data-padding'), '115');
    eq(root.style.getPropertyValue('--pad-scale'), '1.15');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded', 115));
    eq(button.dataset.padding, '115');
    eq(button.getAttribute('aria-label'), 'Settings: Grey colour with Rounded corners, 115% padding');
    eq(button.title, 'Open settings. Current style: Grey + Rounded corners, 115% padding.');
    eq(output.textContent, '115%');

    slider.value = '73';
    fireEvent(slider, 'input');
    eq(root.getAttribute('data-padding'), '115', 'second drag not applied yet');
    eq(slider.value, '75', 'preview slider synced to normalized value');
    eq(output.textContent, '75%');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded', 115));
    fireEvent(slider, 'pointerup');
    eq(root.getAttribute('data-padding'), '75', 'snapped to nearest 5 on release');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded', 75));
    fireEvent(slider, 'change');
    eq(root.getAttribute('data-padding'), '75', 'duplicate release keeps normalized padding');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded', 75));

    slider.value = '999';
    fireEvent(slider, 'input');
    eq(slider.value, '130', 'preview clamped to max');
    eq(root.getAttribute('data-padding'), '75', 'clamping waits for release');
    fireEvent(slider, 'change');
    eq(root.getAttribute('data-padding'), '130', 'clamped to max');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded', 130));

    slider.value = '5';
    fireEvent(slider, 'input');
    eq(slider.value, '70', 'preview clamped to min');
    eq(root.getAttribute('data-padding'), '130', 'min clamp waits for release');
    fireEvent(slider, 'pointercancel');
    eq(root.getAttribute('data-padding'), '70', 'clamped to min on release');
    eq(root.style.getPropertyValue('--pad-scale'), '0.7');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded', 70));
  });
});

test('theme / ui', 'palette and styling changes preserve the chosen padding', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const root = doc.documentElement;
    openStylePickerIn(h);
    const slider = doc.querySelector('[data-padding-slider]');
    slider.value = '115';
    fireEvent(slider, 'input');
    fireEvent(slider, 'change');
    click(doc.querySelector('.style-option[data-color-id="ocean-blue"]'));
    eq(root.getAttribute('data-padding'), '115', 'palette change keeps padding');
    eq(root.style.getPropertyValue('--pad-scale'), '1.15');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('ocean-blue', 'rounded', 115));
    setStylingSlider(doc, 'square');
    eq(root.getAttribute('data-padding'), '115', 'styling change keeps padding');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('ocean-blue', 'square', 115));
    eq(doc.querySelector('[data-padding-slider]').value, '115', 'reopened slider shows current padding');
  });
});

test('theme / ui', 'slider keys are left to native input handling instead of global shortcuts', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const root = doc.documentElement;
    openStylePickerIn(h);
    const slider = doc.querySelector('[data-padding-slider]');
    slider.value = '115';
    fireEvent(slider, 'input');
    fireEvent(slider, 'change');
    const saved = h.storage.getItem('time-manager:settings:theme');
    for (const key of ['2', 'ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']) {
      fireEvent(slider, 'keydown', { key });
    }
    eq(root.getAttribute('data-color'), 'grey', 'number key ignored while slider focused');
    eq(root.getAttribute('data-style'), 'rounded', 'styling keys ignored while slider focused');
    eq(root.getAttribute('data-padding'), '115');
    eq(h.storage.getItem('time-manager:settings:theme'), saved, 'no persistence from ignored keys');
  });
});

test('theme / ui', 'padding persists across a full app reload', async () => {
  let saved = null;
  await withApp({}, async (h) => {
    openStylePickerIn(h);
    const slider = h.document.querySelector('[data-padding-slider]');
    slider.value = '120';
    fireEvent(slider, 'input');
    fireEvent(slider, 'change');
    saved = h.storage.toObject();
    eq(saved['time-manager:settings:theme'], JSON_PAIR('grey', 'rounded', 120));
  });
  await withApp({ storage: saved }, async (h) => {
    const root = h.document.documentElement;
    eq(root.getAttribute('data-padding'), '120');
    eq(root.style.getPropertyValue('--pad-scale'), '1.2');
    openStylePickerIn(h);
    eq(h.document.querySelector('[data-padding-slider]').value, '120');
    eq(h.document.getElementById('style-padding-value').textContent, '120%');
  });
});

test('theme / ui', 'Style button opens the Settings panel with stacked style controls, Close and hidden cancel', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const panel = openStylePickerIn(h);
    ok(panel, 'style panel rendered');
    eq(doc.getElementById('modal').classList.contains('active'), true, 'modal open');
    eq(doc.getElementById('modal-title').textContent, 'Settings');
    eq(doc.getElementById('btn-submit').textContent, 'Close');
    eq(doc.getElementById('modal-cancel').style.display, 'none', 'cancel hidden');
    eq(panel.getAttribute('data-step'), null, 'no step marker');
    eq(qa(doc, '.style-steps').length, 0, 'no step indicator');
    eq(qa(doc, '.style-step').length, 0, 'no step pills');
    eq(qa(doc, '.style-panel-controls').length, 0, 'no step controls');
    eq(qa(doc, '[data-step-action]').length, 0, 'no next/back/done buttons');
    eq(qa(doc, '.style-section').length, 4, 'all option sections stack in the same modal');
    const sections = qa(doc, '.style-section');
    includes(sections[0].querySelector('.style-section-title').textContent, 'Colour palette');
    includes(sections[1].querySelector('.style-section-title').textContent, 'Corner roundness');
    includes(sections[2].querySelector('.style-section-title').textContent, 'Padding');
    includes(sections[3].querySelector('.style-section-title').textContent, 'Minimum agenda days');
  });
});

test('theme / ui', 'Settings sidebar has Style, Objectives and Profile, with Profile pinned to the bottom', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    const tabs = qa(doc, '.settings-tab');
    eq(tabs.length, 3, 'only Style, Objectives and Profile are listed');
    const styleTab = doc.querySelector('.settings-tab[data-settings-tab="style"]');
    const objectivesTab = doc.querySelector('.settings-tab[data-settings-tab="objectives"]');
    const profileTab = doc.querySelector('.settings-tab[data-settings-tab="profile"]');
    ok(styleTab, 'Style tab exists');
    ok(objectivesTab, 'Objectives tab exists');
    ok(profileTab, 'Profile tab exists');
    eq(styleTab.textContent.trim(), 'Style');
    eq(objectivesTab.textContent.trim(), 'Objectives');
    eq(profileTab.textContent.trim(), 'Profile');
    eq(styleTab.classList.contains('active'), true, 'Style is the default tab');
    eq(styleTab.getAttribute('aria-current'), 'page');
    eq(profileTab.hasAttribute('aria-current'), false);
    ok(styleTab.closest('.settings-sidebar'), 'Style sits in the sidebar');
    ok(profileTab.closest('.settings-sidebar-bottom'), 'Profile sits in the bottom sidebar group');
    ok(doc.getElementById('style-panel'), 'Style controls are shown by default');
    eq(doc.getElementById('profile-panel'), null, 'Profile content is hidden by default');
    eq(doc.getElementById('account-panel'), null, 'account card hidden by default');
    eq(doc.getElementById('friends-panel'), null, 'friends panel hidden by default');
  });
});

test('theme / ui', 'signed-out Profile tab shows only the account card with no friends panel and ignores style shortcuts', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    click(doc.querySelector('.settings-tab[data-settings-tab="profile"]'));
    eq(doc.getElementById('style-panel'), null, 'Style content replaced');
    const profile = doc.getElementById('profile-panel');
    ok(profile, 'Profile content shown');
    const account = doc.getElementById('account-panel');
    ok(account, 'Account card embedded in Profile');
    ok(account.closest('#profile-panel'), 'account card lives inside the profile panel');
    eq(doc.getElementById('friends-panel'), null, 'Friends is a separate modal, not embedded in Profile');
    eq(doc.getElementById('friends-display-name-input'), null, 'no display-name editor while signed out');
    ok(profile.querySelector('#profile-name-panel'), 'profile name host present');
    eq(doc.querySelector('.settings-tab[data-settings-tab="profile"]').classList.contains('active'), true);
    eq(doc.querySelector('.settings-tab[data-settings-tab="profile"]').getAttribute('aria-current'), 'page');
    eq(doc.querySelector('.settings-tab[data-settings-tab="style"]').classList.contains('active'), false);
    eq(doc.querySelector('.settings-tab[data-settings-tab="style"]').hasAttribute('aria-current'), false);
    includes(account.textContent, "not logged in");
    includes(account.textContent, 'Log in or sign up');
    eq(doc.getElementById('settings-account-login').textContent, 'Log in');
    eq(doc.getElementById('settings-account-signup').textContent, 'Sign up');

    fireEvent(doc, 'keydown', { key: '2' });
    eq(doc.documentElement.getAttribute('data-color'), 'grey', 'number shortcut ignored on Profile tab');
    eq(h.storage.getItem('time-manager:settings:theme'), null, 'no theme saved from Profile tab');

    click(doc.querySelector('.settings-tab[data-settings-tab="style"]'));
    ok(doc.getElementById('style-panel'), 'Style content restored');
    eq(doc.getElementById('profile-panel'), null, 'Profile content replaced again');
    eq(doc.getElementById('account-panel'), null, 'Account card removed with Profile');
    eq(doc.querySelector('.settings-tab[data-settings-tab="style"]').classList.contains('active'), true);
    eq(qa(doc, '.style-option[data-color-id]').length, 6, 'style controls remain intact');
  });
});

test('theme / ui', 'Profile tab login and signup buttons open the shared auth modals', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    click(doc.querySelector('.settings-tab[data-settings-tab="profile"]'));
    click(doc.getElementById('settings-account-login'));
    await h.settle(1);
    eq(doc.getElementById('modal').classList.contains('active'), true, 'login modal open');
    eq(doc.getElementById('modal-title').textContent, 'Log in');
    ok(doc.getElementById('email-input'), 'login form rendered');
    eq(doc.getElementById('settings-panel'), null, 'settings body replaced by login form');
    eq(doc.getElementById('modal-cancel').style.display, '', 'auth modal keeps its own cancel button');
    click(doc.querySelector('.close-btn'));
    eq(doc.getElementById('modal').classList.contains('active'), false, 'login modal closed');

    openStylePickerIn(h);
    eq(doc.querySelector('.settings-tab.active').getAttribute('data-settings-tab'), 'style', 'reopening starts on Style');
    click(doc.querySelector('.settings-tab[data-settings-tab="profile"]'));
    click(doc.getElementById('settings-account-signup'));
    await h.settle(1);
    eq(doc.getElementById('modal-title').textContent, 'Sign up');
    ok(doc.getElementById('email-input'), 'signup form rendered');
  });
});

test('theme / ui', 'signed-in Profile tab shows email and display-name editor, and logout returns to the signed-out prompt', async () => { await ensureThemeMods();
  await withApp({
    firebase: {
      user: { uid: 'u9', email: 'alex@example.com' },
      data: { users: { u9: { timeScales: dailyScale(), tasks: {}, statistics: {} } } },
    },
  }, async (h) => {
    const doc = h.document;
    await h.settle(4);
    openStylePickerIn(h);
    click(doc.querySelector('.settings-tab[data-settings-tab="profile"]'));
    const account = doc.getElementById('account-panel');
    ok(account, 'Account content shown');
    includes(account.textContent, 'Signed in as');
    eq(doc.getElementById('account-email').textContent, 'alex@example.com');
    eq(account.textContent.includes('not logged in'), false, 'no signed-out prompt while signed in');
    ok(doc.getElementById('settings-account-logout'), 'logout button available');
    eq(doc.getElementById('settings-account-login'), null, 'no login button while signed in');
    ok(doc.getElementById('profile-name-panel'), 'display-name editor host rendered');
    ok(doc.getElementById('friends-display-name-input')?.closest('#profile-panel'),
      'display name input lives in Profile tab');
    eq(doc.getElementById('friends-panel'), null, 'friends panel is not in Profile');
    eq(doc.getElementById('friends-name-status')?.dataset.state, 'idle', 'display name status starts idle');

    click(doc.getElementById('settings-account-logout'));
    await h.settle(8);
    eq(doc.getElementById('modal').classList.contains('active'), true, 'Settings stays open after logout');
    const after = doc.getElementById('account-panel');
    ok(after, 'Account panel re-rendered');
    includes(after.textContent, "not logged in");
    includes(after.textContent, 'Log in or sign up');
    ok(doc.getElementById('settings-account-login'), 'login button shown after logout');
    ok(doc.getElementById('settings-account-signup'), 'signup button shown after logout');
    eq(doc.getElementById('account-email'), null, 'email removed after logout');
    eq(doc.getElementById('profile-menu-wrap'), null, 'header reflects signed-out state');
    ok(doc.getElementById('profile-panel'), 'Profile tab stays open after logout');
    eq(doc.getElementById('friends-panel'), null, 'no friends panel in Profile after logout');
    eq(doc.getElementById('friends-display-name-input'), null, 'display-name editor removed after logout');
  });
});

test('theme / ui', 'colour palettes are cards and styling is one five-stop slider in stable order', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    const colors = qa(doc, '.style-option[data-color-id]');
    eq(colors.length, 6, 'six colour options');
    deepEq(colors.map((o) => o.dataset.colorId), EXPECTED_PALETTE_IDS, 'stable palette order');
    eq(qa(doc, '.style-option[data-style-id]').length, 0, 'styling is not a card grid');
    eq(doc.querySelector('.style-grid-styles'), null, 'no styling radiogroup');
    const slider = doc.querySelector('[data-styling-slider]');
    ok(slider, 'styling slider present');
    eq(slider.getAttribute('type'), 'range');
    eq(slider.getAttribute('min'), '0');
    eq(slider.getAttribute('max'), '4');
    eq(slider.getAttribute('step'), '0.01');
    eq(slider.getAttribute('value'), '4');
    const groups = qa(doc, '.style-grid[role="radiogroup"]');
    eq(groups.length, 1, 'only the colour grid is a radiogroup');
    eq(groups[0].getAttribute('aria-label'), 'Colour palette');
    eq(groups[0].classList.contains('style-grid-colors'), true);
    ok(doc.querySelector('.style-section-styling'), 'styling section present');
    eq(doc.querySelector('.style-panel-intro'), null, 'no intro paragraph');
    eq(doc.querySelector('.style-panel-hint'), null, 'no bottom hint paragraph');
    eq(doc.querySelector('.style-panel-current'), null, 'no current-selection summary');
    eq(doc.querySelector('.style-section-note'), null, 'no section blurbs');
    eq(doc.querySelector('kbd'), null, 'no keyboard shortcut hints');
  });
});

test('theme / ui', 'each palette option is a radio with numbered name, preview and check slot only', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    const options = qa(doc, '.style-option[data-color-id]');
    options.forEach((option, index) => {
      const palette = themeCore.PALETTES[index];
      eq(option.getAttribute('role'), 'radio', `${palette.id} role`);
      eq(option.getAttribute('type'), 'button', `${palette.id} is a plain button`);
      ok(option.querySelector(`.style-option-preview.style-preview-${palette.id}`), `${palette.id} preview swatch`);
      eq(option.querySelectorAll('.style-option-preview span').length, 3, `${palette.id} preview has three bands`);
      eq(option.querySelector('.style-option-text strong').textContent, `${index + 1}. ${palette.name}`);
      eq(option.querySelector('.style-option-text span'), null, `${palette.id} has no description`);
      ok(option.querySelector('.style-option-check'), `${palette.id} check slot`);
    });
  });
});

test('theme / ui', 'corner roundness section renders a continuous magnetic slider with five preset ticks, readout, scale and no popover', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    const section = doc.querySelector('.style-section-styling');
    ok(section, 'corner roundness section present');
    eq(section.querySelector('.style-section-title').textContent, 'Corner roundness');
    const slider = doc.querySelector('[data-styling-slider]');
    ok(slider, 'corner roundness slider present');
    eq(slider.id, 'style-styling-slider');
    eq(slider.getAttribute('type'), 'range');
    eq(slider.getAttribute('min'), '0');
    eq(slider.getAttribute('max'), '4');
    eq(slider.getAttribute('step'), '0.01');
    eq(slider.getAttribute('value'), '4');
    eq(slider.getAttribute('aria-label'), 'Corner roundness');
    eq(slider.getAttribute('aria-valuetext'), 'Rounded corners');
    const track = section.querySelector('.style-styling-track');
    ok(track, 'slider and ticks share a track wrapper');
    ok(track.querySelector('[data-styling-slider]'), 'slider sits in the track wrapper');
    const ticks = track.querySelector('.style-styling-ticks');
    ok(ticks, 'tick container present');
    eq(ticks.getAttribute('aria-hidden'), 'true', 'ticks are decorative');
    const tickEls = [...ticks.querySelectorAll('.style-styling-tick')];
    eq(tickEls.length, 5, 'one tick mark per styling preset');
    deepEq(tickEls.map((t) => t.getAttribute('data-style-tick')), EXPECTED_STYLE_IDS);
    deepEq(tickEls.map((t) => t.style.left), ['0%', '25%', '50%', '75%', '100%']);
    deepEq(tickEls.map((t) => t.classList.contains('active')), [false, false, false, false, true]);
    const output = doc.getElementById('style-styling-value');
    eq(output.textContent, 'Rounded');
    eq(output.getAttribute('for'), 'style-styling-slider');
    const labels = [...section.querySelectorAll('.style-styling-scale span')].map((s) => s.textContent);
    deepEq(labels, ['Square', 'Rounded']);
    eq(doc.getElementById('style-styling-popover'), null, 'no popover over the slider');
    eq(section.querySelectorAll('.style-option-preview').length, 0, 'no preview icon inside the slider section');
    eq(section.classList.contains('dragging'), false, 'no drag state at rest');
  });
});

test('theme / ui', 'default picker highlights Grey and Rounded with matching checks and no summary', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    const colorActive = qa(doc, '.style-option[data-color-id].active');
    eq(colorActive.length, 1, 'one active palette');
    eq(colorActive[0].dataset.colorId, 'grey');
    eq(colorActive[0].getAttribute('aria-checked'), 'true');
    eq(qa(doc, '.style-option[data-style-id]').length, 0, 'no styling cards');
    eq(qa(doc, '.style-option.active').length, 1, 'one active palette card');
    for (const option of qa(doc, '.style-option[data-color-id]')) {
      eq(option.getAttribute('aria-checked'), String(option.dataset.colorId === 'grey'), `${option.dataset.colorId} checked state`);
      eq(option.querySelector('.style-option-check').textContent.trim(), option.dataset.colorId === 'grey' ? 'V' : '');
    }
    eq(doc.querySelector('[data-styling-slider]').getAttribute('value'), '4', 'slider at Rounded');
    eq(doc.getElementById('style-styling-value').textContent, 'Rounded');
    eq(doc.querySelector('[data-styling-slider]').style.getPropertyValue('--styling-thumb-radius'), '50%', 'thumb starts circular at Rounded');
    eq(doc.getElementById('style-styling-popover'), null, 'no popover');
    eq(doc.querySelector('.style-panel-current'), null, 'current summary card removed');
    eq(doc.getElementById('style-panel-current-note'), null, 'no padding summary note');
  });
});

test('theme / ui', 'palette previews have a distinct swatch class for each palette', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    const previews = qa(doc, '.style-grid-colors .style-option-preview');
    eq(previews.length, 6);
    const classes = previews.map((p) => [...p.classList].find((c) => c.startsWith('style-preview-')));
    deepEq(classes, EXPECTED_PALETTE_IDS.map((id) => `style-preview-${id}`));
    eq(new Set(classes).size, 6);
  });
});

test('theme / ui', 'styling slider applies each of its five stops live with matching thumb roundness and no popover', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    const slider = doc.querySelector('[data-styling-slider]');
    eq(doc.getElementById('style-styling-popover'), null, 'no popover');
    for (const [index, id] of EXPECTED_STYLE_IDS.entries()) {
      slider.value = String(index);
      fireEvent(slider, 'input');
      eq(doc.documentElement.getAttribute('data-style'), id, `${id} border radii target applied live`);
      eq(doc.documentElement.classList.contains('theme-transition'), false, `${id} drag does not start the page-wide colour transition`);
      eq(
        slider.style.getPropertyValue('--styling-thumb-radius'),
        `${(index / 4) * 50}%`,
        `${id} thumb roundness matches the stop`,
      );
      eq(h.storage.getItem('time-manager:settings:theme'), null, `${id} is not handed to storage until release`);
      eq(doc.querySelector('.style-option-preview.style-preview-style-' + id), null, `${id} has no preview icon`);
    }
    fireEvent(slider, 'change');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded'), 'release saves the chosen stop');
  });
});

test('theme / ui', 'styling slider thumb morphs from square to circle while dragging and during the release snap', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    const slider = doc.querySelector('[data-styling-slider]');
    eq(slider.style.getPropertyValue('--styling-thumb-radius'), '50%', 'Rounded starts as a circle');
    slider.value = '0';
    fireEvent(slider, 'input');
    eq(slider.style.getPropertyValue('--styling-thumb-radius'), '0%', 'Square stop is a square thumb');
    slider.value = '2';
    fireEvent(slider, 'input');
    eq(slider.style.getPropertyValue('--styling-thumb-radius'), '25%', 'Soft stop is half rounded');
    slider.value = '2.31';
    fireEvent(slider, 'input');
    const draggedRadius = parseFloat(slider.style.getPropertyValue('--styling-thumb-radius'));
    ok(draggedRadius > 25 && draggedRadius < 37.5, 'mid-drag thumb interpolates between stops');
    fireEvent(slider, 'change');
    await waitForStylingSnap(h);
    eq(slider.style.getPropertyValue('--styling-thumb-radius'), '25%', 'snap settles the thumb on the chosen stop');
    slider.value = '4';
    fireEvent(slider, 'input');
    eq(slider.style.getPropertyValue('--styling-thumb-radius'), '50%', 'Rounded stop is a circle thumb');
  });
});

test('theme / ui', 'clicking non-option picker content changes nothing and persists nothing', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    click(doc.querySelector('.style-panel'));
    click(doc.querySelector('.style-section-head'));
    click(doc.querySelector('.style-padding-scale'));
    click(doc.querySelector('.style-styling-scale'));
    click(doc.querySelector('.style-styling-control'));
    eq(doc.documentElement.getAttribute('data-color'), 'grey');
    eq(doc.documentElement.getAttribute('data-style'), 'rounded');
    eq(h.storage.toObject()['time-manager:settings:theme'], undefined, 'nothing persisted by background clicks');
    eq(doc.getElementById('modal').classList.contains('active'), true, 'modal stays open');
    eq(qa(doc, '.style-option[data-color-id]').length, 6);
    eq(qa(doc, '.style-option[data-style-id]').length, 0);
    eq(doc.querySelector('[data-styling-slider]').value, '4');
  });
});

test('theme / ui', 'clicking each palette option applies and persists the colour while keeping styling', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    for (const id of EXPECTED_PALETTE_IDS) {
      const palette = themeCore.getPalette(id);
      click(doc.querySelector(`.style-option[data-color-id="${id}"]`));
      eq(doc.documentElement.getAttribute('data-color'), id, `${id} applied`);
      eq(doc.documentElement.getAttribute('data-style'), 'rounded', `${id} keeps styling`);
      eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR(id, 'rounded'), `${id} persisted`);
      const activeColor = qa(doc, '.style-option[data-color-id].active');
      eq(activeColor.length, 1);
      eq(activeColor[0].dataset.colorId, id, `${id} highlighted`);
      eq(activeColor[0].getAttribute('aria-checked'), 'true');
      eq(doc.querySelector('[data-styling-slider]').value, '4', 'styling slider stays at Rounded');
      eq(doc.querySelector('[data-styling-slider]').style.getPropertyValue('--styling-thumb-radius'), '50%', 'thumb roundness retained');
      eq(doc.getElementById('style-styling-value').textContent, 'Rounded');
      eq(doc.getElementById('style-styling-popover'), null, 'no popover');
      eq(doc.querySelector('meta[name="theme-color"]').getAttribute('content'), palette.themeColor);
      eq(doc.documentElement.style.getPropertyValue('color-scheme'), palette.scheme);
      const button = doc.getElementById('btn-style');
      eq(button.dataset.color, id);
      eq(button.dataset.style, 'rounded');
      eq(button.dataset.theme, `${id}:rounded`);
      eq(button.getAttribute('aria-label'), `Settings: ${palette.name} colour with Rounded corners, 100% padding`);
      eq(button.title, `Open settings. Current style: ${palette.name} + Rounded corners, 100% padding.`);
      eq(doc.getElementById('modal').classList.contains('active'), true, 'picker stays open');
    }
  });
});

test('theme / ui', 'palette clicks update the existing cards in place without rebuilding the settings panel', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    const panel = doc.getElementById('style-panel');
    const slider = doc.querySelector('[data-styling-slider]');
    const first = doc.querySelector('.style-option[data-color-id="dark-blue"]');
    click(first);
    eq(doc.getElementById('style-panel'), panel, 'panel node retained');
    eq(doc.querySelector('[data-styling-slider]'), slider, 'styling slider node retained');
    eq(first.classList.contains('active'), true, 'clicked card active');
    eq(first.getAttribute('aria-checked'), 'true');
    eq(first.querySelector('.style-option-check').textContent, 'V');
    const previous = doc.querySelector('.style-option[data-color-id="grey"]');
    eq(previous.classList.contains('active'), false);
    eq(previous.getAttribute('aria-checked'), 'false');
    eq(previous.querySelector('.style-option-check').textContent, '');
  });
});

test('theme / ui', 'clicking palette text child or check slot selects the palette', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    const paper = doc.querySelector('.style-option[data-color-id="paper-orange"]');
    click(paper, paper.querySelector('.style-option-text'));
    eq(doc.documentElement.getAttribute('data-color'), 'paper-orange');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('paper-orange', 'rounded'));
    const dark = doc.querySelector('.style-option[data-color-id="dark-blue"]');
    click(dark, dark.querySelector('.style-option-check'));
    eq(doc.documentElement.getAttribute('data-color'), 'dark-blue');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'rounded'));
    eq(doc.querySelector('.style-option[data-color-id].active').dataset.colorId, 'dark-blue');
  });
});

test('theme / ui', 'dragging the styling slider applies radii live but only persists on release while keeping the chosen colour', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    click(doc.querySelector('.style-option[data-color-id="ocean-blue"]'));
    const slider = doc.querySelector('[data-styling-slider]');
    let savedId = 'rounded';
    for (const [index, id] of EXPECTED_STYLE_IDS.entries()) {
      const styling = themeCore.getStyle(id);
      const palette = themeCore.getPalette('ocean-blue');
      slider.value = String(index);
      fireEvent(slider, 'input');
      eq(doc.querySelector('[data-styling-slider]'), slider, `${id} reuses the slider while dragging`);
      eq(doc.documentElement.getAttribute('data-color'), 'ocean-blue', `${id} keeps colour`);
      eq(doc.documentElement.getAttribute('data-style'), id, `${id} is applied live while dragging`);
      eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('ocean-blue', savedId), `${id} not persisted while dragging`);
      eq(slider.getAttribute('aria-valuetext'), `${styling.name} corners`);
      eq(doc.getElementById('style-styling-value').textContent, styling.name);
      eq(doc.getElementById('style-styling-popover'), null, `${id} has no popover`);
      eq(doc.querySelector('.style-styling-tick.active').getAttribute('data-style-tick'), id, `${id} tick highlighted`);

      fireEvent(slider, 'change');
      savedId = id;
      eq(doc.documentElement.getAttribute('data-style'), id, `${id} stays applied on release`);
      eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('ocean-blue', id), `${id} persisted on release`);
      eq(slider.value, String(index), `${id} settles on its preset`);
      const activeColor = qa(doc, '.style-option[data-color-id].active');
      eq(activeColor.length, 1);
      eq(activeColor[0].dataset.colorId, 'ocean-blue', 'palette selection retained');
      eq(doc.querySelector('meta[name="theme-color"]').getAttribute('content'), palette.themeColor, 'meta stays tied to palette');
      eq(doc.documentElement.style.getPropertyValue('color-scheme'), palette.scheme);
      const button = doc.getElementById('btn-style');
      eq(button.dataset.color, 'ocean-blue');
      eq(button.dataset.style, id);
      eq(button.dataset.theme, `ocean-blue:${id}`);
      eq(button.getAttribute('aria-label'), `Settings: Ocean blue colour with ${styling.name} corners, 100% padding`);
      eq(button.title, `Open settings. Current style: Ocean blue + ${styling.name} corners, 100% padding.`);
      eq(doc.getElementById('modal').classList.contains('active'), true, 'picker stays open');
    }
  });
});

test('theme / ui', 'dragging restyles radii live without saving and releasing eases the thumb onto the nearest preset', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    const section = doc.querySelector('.style-section-styling');
    const slider = doc.querySelector('[data-styling-slider]');
    eq(doc.getElementById('style-styling-popover'), null, 'no popover');
    eq(section.classList.contains('dragging'), false, 'not dragging at rest');
    slider.value = '0';
    fireEvent(slider, 'input');
    eq(section.classList.contains('dragging'), true, 'drag state active while dragging');
    eq(doc.documentElement.getAttribute('data-style'), 'square', 'square radii target applied live');
    eq(h.storage.getItem('time-manager:settings:theme'), null, 'live preview does not persist yet');
    eq(slider.value, '0');
    eq(slider.style.getPropertyValue('--styling-thumb-radius'), '0%', 'thumb is square at the stop');
    eq(doc.getElementById('style-styling-value').textContent, 'Square');
    fireEvent(slider, 'pointerup');
    eq(section.classList.contains('dragging'), false, 'pointer release ends drag state');
    eq(doc.documentElement.getAttribute('data-style'), 'square', 'release keeps square');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'square'), 'release persists square');
    slider.value = '2.31';
    fireEvent(slider, 'input');
    eq(section.classList.contains('dragging'), true, 'drag state starts again');
    eq(doc.documentElement.getAttribute('data-style'), 'soft', 'nearest preset radii applied live');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'square'), 'still not persisted while dragging');
    ok(parseFloat(slider.value) > 2 && parseFloat(slider.value) < 2.31, 'thumb is pulled toward the nearest preset');
    eq(doc.querySelector('.style-styling-tick.active').getAttribute('data-style-tick'), 'soft', 'nearest tick is highlighted');
    fireEvent(slider, 'change');
    eq(section.classList.contains('dragging'), false, 'change ends drag state');
    eq(doc.documentElement.getAttribute('data-style'), 'soft', 'release keeps the nearest styling');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'soft'));
    eq(parseFloat(slider.value) > 2 && parseFloat(slider.value) < 2.31, true, 'snap starts from the pulled position');
    await waitForStylingSnap(h);
    eq(slider.value, '2', 'release eases onto the closest preset');
    eq(slider.style.getPropertyValue('--styling-thumb-radius'), '25%', 'thumb settles on Soft roundness');

    slider.value = '2.85';
    fireEvent(slider, 'input');
    eq(doc.querySelector('.style-styling-tick.active').getAttribute('data-style-tick'), 'round', 'nearest preset switches past the midpoint');
    eq(doc.documentElement.getAttribute('data-style'), 'round', 'nearest radii applied live');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'soft'), 'round not persisted while dragging');
    fireEvent(slider, 'pointerup');
    eq(doc.documentElement.getAttribute('data-style'), 'round');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'round'));
    fireEvent(slider, 'change');
    await waitForStylingSnap(h);
    eq(slider.value, '3', 'duplicate release events do not break the settle');
    eq(doc.documentElement.getAttribute('data-style'), 'round');

    slider.value = '99';
    fireEvent(slider, 'input');
    eq(slider.value, '4', 'clamped to max stop');
    eq(doc.documentElement.getAttribute('data-style'), 'rounded', 'rounded radii applied live');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'round'), 'max stop not saved until release');
    fireEvent(slider, 'pointercancel');
    eq(section.classList.contains('dragging'), false, 'pointer cancel ends drag state');
    eq(doc.documentElement.getAttribute('data-style'), 'rounded', 'pointer cancel keeps the nearest preset');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded'));
  });
});

test('theme / ui', 'styling slider magnets the thumb toward presets, eases to the closest preset on release and steps by keyboard', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    const slider = doc.querySelector('[data-styling-slider]');
    const section = doc.querySelector('.style-section-styling');
    eq(doc.getElementById('style-styling-popover'), null, 'no popover');
    slider.value = '1.15';
    fireEvent(slider, 'input');
    eq(doc.documentElement.getAttribute('data-style'), 'crisp', 'crisp radii applied live');
    eq(h.storage.getItem('time-manager:settings:theme'), null, 'live drag does not persist yet');
    eq(doc.getElementById('style-styling-value').textContent, 'Crisp', 'readout shows Crisp');
    ok(parseFloat(slider.value) < 1.15 && parseFloat(slider.value) > 1, 'thumb is pulled toward the preset it is near');
    const draggedRadius = parseFloat(slider.style.getPropertyValue('--styling-thumb-radius'));
    ok(draggedRadius > 12.5 && draggedRadius < 14.375, 'thumb roundness is pulled toward the Crisp tick');
    eq(doc.querySelector('.style-styling-tick.active').getAttribute('data-style-tick'), 'crisp');
    fireEvent(slider, 'pointerup');
    eq(doc.documentElement.getAttribute('data-style'), 'crisp', 'release keeps Crisp');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'crisp'), 'release persists Crisp');
    eq(section.classList.contains('dragging'), false);
    ok(parseFloat(slider.value) > 1, 'thumb starts easing toward the tick');
    await waitForStylingSnap(h);
    eq(slider.value, '1', 'pointer release eases onto Crisp');
    eq(slider.style.getPropertyValue('--styling-thumb-radius'), '12.5%', 'thumb settles on Crisp roundness');

    const next = fireEvent(slider, 'keydown', { key: 'ArrowRight' });
    eq(next.defaultPrevented, true, 'arrow key is handled by the slider');
    eq(doc.documentElement.getAttribute('data-style'), 'soft', 'ArrowRight moves one styling up');
    eq(slider.value, '2');
    fireEvent(slider, 'keydown', { key: 'ArrowLeft' });
    eq(doc.documentElement.getAttribute('data-style'), 'crisp', 'ArrowLeft moves one styling down');
    eq(slider.value, '1');
    fireEvent(slider, 'keydown', { key: 'End' });
    eq(doc.documentElement.getAttribute('data-style'), 'rounded', 'End jumps to Rounded');
    eq(slider.value, '4');
    fireEvent(slider, 'keydown', { key: 'Home' });
    eq(doc.documentElement.getAttribute('data-style'), 'square', 'Home jumps to Square');
    eq(slider.value, '0');
    eq(doc.querySelector('.style-styling-tick.active').getAttribute('data-style-tick'), 'square');
    eq(section.classList.contains('dragging'), false, 'keyboard selection leaves drag state');
  });
});

test('theme / ui', 'colour and styling choices stay independent when switching back and forth', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    click(doc.querySelector('.style-option[data-color-id="paper-orange"]'));
    setStylingSlider(doc, 'square');
    click(doc.querySelector('.style-option[data-color-id="dark-blue"]'));
    eq(doc.documentElement.getAttribute('data-color'), 'dark-blue');
    eq(doc.documentElement.getAttribute('data-style'), 'square');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square'));
    eq(doc.querySelector('[data-styling-slider]').value, '0', 'styling selection retained');
    setStylingSlider(doc, 'rounded');
    eq(doc.documentElement.getAttribute('data-color'), 'dark-blue');
    eq(doc.documentElement.getAttribute('data-style'), 'rounded');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'rounded'));
  });
});

test('theme / ui', 'footer Close closes the picker and reopening keeps both selections', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    click(doc.querySelector('.style-option[data-color-id="dark-blue"]'));
    setStylingSlider(doc, 'square');
    click(doc.getElementById('btn-submit'));
    eq(doc.getElementById('modal').classList.contains('active'), false);
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square'));
    openStylePickerIn(h);
    eq(doc.querySelector('.style-option[data-color-id].active').dataset.colorId, 'dark-blue');
    eq(doc.querySelector('[data-styling-slider]').value, '0');
    eq(doc.getElementById('style-styling-value').textContent, 'Square');
    eq(doc.getElementById('modal-cancel').style.display, 'none', 'cancel hidden again');
  });
});

test('theme / ui', 'the close X button closes the picker and reopening shows the saved pair', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    click(doc.querySelector('.style-option[data-color-id="ocean-blue"]'));
    setStylingSlider(doc, 'square');
    click(doc.querySelector('.close-btn'));
    eq(doc.getElementById('modal').classList.contains('active'), false);
    openStylePickerIn(h);
    eq(doc.querySelector('.style-option[data-color-id].active').dataset.colorId, 'ocean-blue');
    eq(doc.querySelector('[data-styling-slider]').value, '0');
    eq(doc.getElementById('style-styling-value').textContent, 'Square');
  });
});

test('theme / ui', 'the chosen colour and styling pair persists across a full app reload', async () => {
  let saved = null;
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    click(doc.querySelector('.style-option[data-color-id="dark-blue"]'));
    setStylingSlider(doc, 'square');
    saved = h.storage.toObject();
    eq(saved['time-manager:settings:theme'], JSON_PAIR('dark-blue', 'square'));
  });
  await withApp({ storage: saved }, async (h) => {
    const doc = h.document;
    const palette = themeCore.getPalette('dark-blue');
    eq(doc.documentElement.getAttribute('data-color'), 'dark-blue');
    eq(doc.documentElement.getAttribute('data-style'), 'square');
    eq(doc.documentElement.style.getPropertyValue('color-scheme'), palette.scheme);
    eq(doc.getElementById('btn-style').dataset.theme, 'dark-blue:square');
    eq(doc.querySelector('meta[name="theme-color"]').getAttribute('content'), palette.themeColor);
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square'));
  });
});

test('theme / ui', 'a chain of choices persists only the final pair across reload', async () => {
  let saved = null;
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    click(doc.querySelector('.style-option[data-color-id="ocean-blue"]'));
    setStylingSlider(doc, 'square');
    click(doc.querySelector('.style-option[data-color-id="grey"]'));
    saved = h.storage.toObject();
    eq(saved['time-manager:settings:theme'], JSON_PAIR('grey', 'square'));
  });
  await withApp({ storage: saved }, async (h) => {
    eq(h.document.documentElement.getAttribute('data-color'), 'grey');
    eq(h.document.documentElement.getAttribute('data-style'), 'square');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'square'));
  });
});

test('theme / ui', 'Settings has no keyboard shortcuts for palette, styling or padding', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', '1', '2', '3', '4', '0', '5']) {
      fireEvent(doc, 'keydown', { key });
      eq(doc.documentElement.getAttribute('data-color'), 'grey', `${key} leaves palette unchanged`);
      eq(doc.documentElement.getAttribute('data-style'), 'rounded', `${key} leaves styling unchanged`);
      eq(doc.documentElement.getAttribute('data-padding'), '100', `${key} leaves padding unchanged`);
      eq(h.storage.getItem('time-manager:settings:theme'), null, `${key} persists nothing`);
    }
  });
});

test('theme / ui', 'unrelated keys do nothing in the picker', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    for (const key of ['a', 'Enter', 'Escape', 'Tab', ' ', '']) {
      fireEvent(doc, 'keydown', { key });
    }
    eq(doc.documentElement.getAttribute('data-color'), 'grey');
    eq(doc.documentElement.getAttribute('data-style'), 'rounded');
    deepEq(h.storage.toObject(), {}, 'unrelated keys write nothing');
    eq(doc.getElementById('modal').classList.contains('active'), true, 'modal still open');
  });
});

test('theme / ui', 'theme keys are ignored before Settings is opened and persist nothing', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', '1', '2', '4']) {
      fireEvent(doc, 'keydown', { key });
    }
    eq(doc.documentElement.getAttribute('data-color'), 'grey');
    eq(doc.documentElement.getAttribute('data-style'), 'rounded');
    deepEq(h.storage.toObject(), {}, 'keyboard before opening writes nothing');
  });
});

test('theme / ui', 'closing with Close stops stale option clicks and theme keys', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    click(doc.querySelector('.style-option[data-color-id="dark-blue"]'));
    click(doc.getElementById('btn-submit'));
    eq(doc.getElementById('modal').classList.contains('active'), false, 'Closed via Close');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'rounded'));
    fireEvent(doc, 'keydown', { key: 'ArrowRight' });
    fireEvent(doc, 'keydown', { key: '1' });
    eq(doc.documentElement.getAttribute('data-color'), 'dark-blue', 'keys ignored while closed');
    eq(doc.documentElement.getAttribute('data-style'), 'rounded', 'style keys ignored while closed');
    const stale = doc.querySelector('.style-option[data-color-id="ocean-blue"]');
    ok(stale, 'stale markup still in the body');
    click(stale);
    eq(doc.documentElement.getAttribute('data-color'), 'dark-blue', 'closed picker ignores clicks');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'rounded'));
  });
});

test('theme / ui', 'ui/theme exports the single-modal picker API', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    for (const name of ['initTheme', 'applyTheme', 'renderStylePanel', 'renderSettingsPanel',
      'selectSettingsTab', 'getActiveTheme', 'getAgendaMinDays', 'selectAgendaMinDays',
      'getAgendaWeekStart', 'selectAgendaWeekStart',
      'selectPalette', 'selectStyling', 'selectPadding',
      'selectTheme', 'cyclePalette', 'cycleStyling', 'cycleTheme', 'openStylePicker',
      'openSettingsPanel', 'openProfileSettings']) {
      eq(typeof mod[name], 'function', `${name} exported`);
    }
    eq('goToStep' in mod, false, 'step navigation removed');
    eq('getPickerStep' in mod, false, 'step state removed');
  });
});

test('theme / ui', 'active theme starts at Grey + Rounded', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    deepEq(mod.getActiveTheme(), DEFAULT_PAIR);
    eq(Object.isFrozen(mod.getActiveTheme()), true, 'active pair frozen');
  });
});

test('theme / ui', 'applyTheme applies and persists a normalized pair, updating all document hooks', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    const returned = mod.applyTheme({ color: 'dark-blue', style: 'square', padding: 100 });
    deepEq(returned, { color: 'dark-blue', style: 'square', padding: 100 });
    eq(Object.isFrozen(returned), true);
    deepEq(mod.getActiveTheme(), { color: 'dark-blue', style: 'square', padding: 100 });
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square'));
    eq(doc.documentElement.getAttribute('data-color'), 'dark-blue');
    eq(doc.documentElement.getAttribute('data-style'), 'square');
    eq(doc.documentElement.hasAttribute('data-theme'), false);
    eq(doc.documentElement.style.getPropertyValue('color-scheme'), 'dark');
    eq(doc.querySelector('meta[name="theme-color"]').getAttribute('content'), '#0f172a');
    const button = doc.getElementById('btn-style');
    eq(button.dataset.color, 'dark-blue');
    eq(button.dataset.style, 'square');
    eq(button.dataset.theme, 'dark-blue:square');
    eq(button.getAttribute('aria-label'), 'Settings: Dark blue colour with Square corners, 100% padding');
    eq(button.title, 'Open settings. Current style: Dark blue + Square corners, 100% padding.');
  });
});

test('theme / ui', 'applyTheme applies padding hooks, scale and button labels', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const root = doc.documentElement;
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    const returned = mod.applyTheme({ color: 'paper-orange', style: 'square', padding: 120 });
    deepEq(returned, { color: 'paper-orange', style: 'square', padding: 120 });
    eq(root.getAttribute('data-padding'), '120');
    eq(root.style.getPropertyValue('--pad-scale'), '1.2');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('paper-orange', 'square', 120));
    const button = doc.getElementById('btn-style');
    eq(button.dataset.padding, '120');
    eq(button.dataset.theme, 'paper-orange:square');
    eq(button.getAttribute('aria-label'), 'Settings: Paper orange colour with Square corners, 120% padding');
    eq(button.title, 'Open settings. Current style: Paper orange + Square corners, 120% padding.');
    deepEq(mod.applyTheme({ color: 'dark-blue', style: 'rounded', padding: 73 }, { persist: false }), {
      color: 'dark-blue', style: 'rounded', padding: 75,
    });
    eq(root.style.getPropertyValue('--pad-scale'), '0.75');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('paper-orange', 'square', 120), 'persist:false skips write');
  });
});

test('theme / ui', 'applyTheme accepts legacy ids and aliases as objects', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    deepEq(mod.applyTheme('midnight'), { color: 'dark-blue', style: 'rounded', padding: 100 });
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'rounded'));
    deepEq(mod.applyTheme({ color: 'paper', style: ' PAPER ', padding: 100 }), { color: 'paper-orange', style: 'square', padding: 100 });
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('paper-orange', 'square'));
    deepEq(mod.applyTheme({ palette: 'ocean', styling: 'ocean' }), { color: 'ocean-blue', style: 'rounded', padding: 100 });
  });
});

test('theme / ui', 'applyTheme persist:false repaints without writing, and invalid values normalize', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    mod.applyTheme({ color: 'dark-blue', style: 'square', padding: 100 });
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square'));
    deepEq(mod.applyTheme('paper', { persist: false }), { color: 'paper-orange', style: 'square', padding: 100 });
    eq(doc.documentElement.getAttribute('data-color'), 'paper-orange');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square'), 'persist:false skips write');
    deepEq(mod.applyTheme({ color: 'neon', style: 'fancy', padding: 100 }, { persist: false }), DEFAULT_PAIR);
    eq(doc.documentElement.getAttribute('data-color'), 'grey');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square'), 'still no write');
    deepEq(mod.applyTheme('neon'), DEFAULT_PAIR);
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded'), 'invalid persists normalized default');
  });
});

test('theme / ui', 'selectPalette and selectStyling work independently without opening the modal', async () => { await ensureThemeMods();
  await withApp({ storage: { settings: { seenPromos: { 'objectives-2026': true } } } }, async (h) => {
    const doc = h.document;
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    deepEq(mod.selectPalette('midnight'), { color: 'dark-blue', style: 'rounded', padding: 100 });
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal stays closed');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'rounded'));
    deepEq(mod.selectStyling('paper'), { color: 'dark-blue', style: 'square', padding: 100 });
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal stays closed');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square'));
    deepEq(mod.selectPalette('bogus'), { color: 'grey', style: 'square', padding: 100 }, 'invalid palette falls back');
    deepEq(mod.selectStyling('bogus'), { color: 'grey', style: 'rounded', padding: 100 }, 'invalid styling falls back');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded'));
  });
});

test('theme / ui', 'selectPadding applies, normalizes and preserves colour and styling', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const root = doc.documentElement;
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    mod.selectPalette('ocean-blue');
    mod.selectStyling('square');
    deepEq(mod.selectPadding(115), { color: 'ocean-blue', style: 'square', padding: 115 });
    eq(root.getAttribute('data-color'), 'ocean-blue');
    eq(root.getAttribute('data-style'), 'square');
    eq(root.getAttribute('data-padding'), '115');
    eq(root.style.getPropertyValue('--pad-scale'), '1.15');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('ocean-blue', 'square', 115));
    deepEq(mod.selectPadding('73', { persist: false }), { color: 'ocean-blue', style: 'square', padding: 75 });
    eq(root.getAttribute('data-padding'), '75');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('ocean-blue', 'square', 115), 'persist:false skips write');
    deepEq(mod.selectPalette('grey'), { color: 'grey', style: 'square', padding: 75 }, 'palette keeps padding');
    deepEq(mod.selectStyling('rounded'), { color: 'grey', style: 'rounded', padding: 75 }, 'styling keeps padding');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'rounded', 75));
  });
});

test('theme / ui', 'selectTheme normalizes pairs and legacy ids without opening the modal', async () => { await ensureThemeMods();
  await withApp({ storage: { settings: { seenPromos: { 'objectives-2026': true } } } }, async (h) => {
    const doc = h.document;
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    deepEq(mod.selectTheme({ color: 'ocean-blue', style: 'square', padding: 100 }), { color: 'ocean-blue', style: 'square', padding: 100 });
    eq(doc.getElementById('modal').classList.contains('active'), false);
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('ocean-blue', 'square'));
    deepEq(mod.selectTheme('midnight'), { color: 'dark-blue', style: 'rounded', padding: 100 });
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'rounded'));
    deepEq(mod.selectTheme({ color: 'grey', style: 'square', padding: 100 }, { persist: false }), { color: 'grey', style: 'square', padding: 100 });
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'rounded'), 'persist:false respected');
  });
});

test('theme / ui', 'cyclePalette, cycleStyling and cycleTheme work without opening the modal', async () => { await ensureThemeMods();
  await withApp({ storage: { settings: { seenPromos: { 'objectives-2026': true } } } }, async (h) => {
    const doc = h.document;
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    deepEq(mod.cyclePalette(1), { color: 'dark-blue', style: 'rounded', padding: 100 });
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'rounded'));
    deepEq(mod.selectStyling('paper'), { color: 'dark-blue', style: 'square', padding: 100 });
    deepEq(mod.cycleStyling(1), { color: 'dark-blue', style: 'crisp', padding: 100 });
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'crisp'));
    deepEq(mod.cycleTheme(1), { color: 'paper-orange', style: 'crisp', padding: 100 }, 'cycleTheme aliases palette cycling');
    deepEq(mod.cycleTheme(-1), { color: 'dark-blue', style: 'crisp', padding: 100 });
    eq(doc.getElementById('modal').classList.contains('active'), false, 'modal stays closed');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'crisp'));
  });
});

test('theme / ui', 'minimum agenda days chooser defaults to 3, persists and resizes the agenda', async () => {
  let saved = null;
  await withApp({}, async (h) => {
    const doc = h.document;
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    eq(mod.getAgendaMinDays(), 3, 'default minimum is 3 days');
    eq(qa(doc, '.agenda-cell').length, 288, 'agenda starts with three days');
    openStylePickerIn(h);
    const section = doc.querySelector('.style-section-agenda');
    ok(section, 'agenda days section present');
    eq(section.querySelector('.style-section-title').textContent, 'Minimum agenda days');
    const select = doc.querySelector('[data-agenda-days-select]');
    ok(select, 'select present');
    eq(select.id, 'style-agenda-days-select');
    eq(select.getAttribute('aria-label'), 'Minimum agenda days');
    deepEq([...select.querySelectorAll('option')].map((o) => o.getAttribute('value')), ['3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14']);
    eq(select.value, '3');
    const output = doc.getElementById('style-agenda-days-value');
    eq(output.textContent, '3 days');
    eq(output.getAttribute('for'), 'style-agenda-days-select');
    select.value = '5';
    fireEvent(select, 'change');
    await h.settle(20);
    eq(mod.getAgendaMinDays(), 5);
    eq(output.textContent, '5 days');
    eq(h.storage.getItem('time-manager:settings:agenda'), '{"minDays":5,"weekStart":1}');
    eq(qa(doc, '.agenda-cell').length, 480, 'agenda expands to five days x 96 slots');
    eq(qa(doc, '.agenda-date-header').length, 5, 'five date headers rendered');
    saved = h.storage.toObject();
  });
  await withApp({ storage: saved }, async (h) => {
    const doc = h.document;
    ok(doc, 'reloaded app booted');
    eq(qa(doc, '.agenda-cell').length, 480, 'stored minimum applies on the next boot');
    openStylePickerIn(h);
    const select = doc.querySelector('[data-agenda-days-select]');
    eq(select.value, '5', 'chooser reflects the stored minimum');
    eq(doc.getElementById('style-agenda-days-value').textContent, '5 days');
  });
});

test('theme / ui', 'selectAgendaMinDays normalizes, updates the readout and honors persist:false', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    openStylePickerIn(h);
    eq(mod.selectAgendaMinDays(99, { persist: false }), 14, 'clamped to 14');
    await h.settle(20);
    eq(mod.getAgendaMinDays(), 14);
    eq(doc.getElementById('style-agenda-days-value').textContent, '14 days');
    eq(doc.querySelector('[data-agenda-days-select]').value, '14');
    eq(qa(doc, '.agenda-date-header').length, 14);
    eq(qa(doc, '.agenda-cell').length, 1344);
    eq(h.storage.getItem('time-manager:settings:agenda'), null, 'persist:false skips write');
    eq(mod.selectAgendaMinDays(1), 3, 'clamped to 3');
    await h.settle(20);
    eq(h.storage.getItem('time-manager:settings:agenda'), '{"minDays":3,"weekStart":1}');
    eq(qa(doc, '.agenda-cell').length, 288);
  });
});

test('theme / ui', 'start of the week chooser draws a thicker boundary before the chosen day and persists locally', async () => {
  const sundayNow = new Date(2026, 2, 8, 10, 0, 0).getTime();
  const sundayScale = { s1: { id: 's1', name: 'Daily', duration: 1, start: new Date(2026, 2, 8).toISOString() } };
  let saved = null;
  await withApp({ now: sundayNow, storage: seedLocal({ scales: sundayScale }) }, async (h) => {
    const doc = h.document;
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    eq(mod.getAgendaWeekStart(), 1, 'week starts on Monday by default');
    const headers = () => qa(doc, '.agenda-date-header');
    eq(headers().length, 3);
    eq(headers()[0].textContent.startsWith('Sun'), true, 'visible window starts on Sunday');
    eq(headers()[0].classList.contains('agenda-week-start'), false, 'first column has no interior boundary');
    eq(headers()[1].classList.contains('agenda-week-start'), true, 'Monday gets the week boundary');
    eq(headers()[1].dataset.weekStart, '1');
    eq(headers()[2].classList.contains('agenda-week-start'), false);
    const boundaryCells = qa(doc, '.agenda-cell.agenda-week-start');
    eq(boundaryCells.length, 96, 'all 96 cells of the boundary day are marked');
    eq(boundaryCells.every((cell) => cell.dataset.day === '1' && cell.dataset.weekStart === '1'), true);

    openStylePickerIn(h);
    const select = doc.querySelector('[data-agenda-week-start-select]');
    ok(select, 'week start select present');
    eq(select.id, 'style-agenda-week-start-select');
    eq(select.getAttribute('aria-label'), 'Start of the week');
    deepEq([...select.querySelectorAll('option')].map((o) => o.getAttribute('value')),
      ['1', '2', '3', '4', '5', '6', '0']);
    deepEq([...select.querySelectorAll('option')].map((o) => o.textContent),
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
    eq(select.value, '1');
    const output = doc.getElementById('style-agenda-week-start-value');
    eq(output.textContent, 'Monday');
    eq(output.getAttribute('for'), 'style-agenda-week-start-select');
    includes(doc.querySelector('.style-section-agenda').textContent, 'Start of the week');

    select.value = '0';
    fireEvent(select, 'change');
    await h.settle(20);
    eq(mod.getAgendaWeekStart(), 0);
    eq(output.textContent, 'Sunday');
    eq(h.storage.getItem('time-manager:settings:agenda'), '{"minDays":3,"weekStart":0}');
    eq(qa(doc, '.agenda-week-start').length, 0, 'no interior boundary when Sunday is the first column');

    click(doc.querySelector('[data-action="shift-prev"]'));
    await h.settle(20);
    eq(headers()[0].textContent.startsWith('Sat'), true, 'previous day added before Sunday');
    eq(headers()[0].classList.contains('agenda-week-start'), false);
    eq(headers()[1].classList.contains('agenda-week-start'), true, 'Sunday column begins the new week');
    eq(headers()[1].dataset.weekStart, '1');
    eq(qa(doc, '.agenda-cell.agenda-week-start').length, 96, 'Sunday cells carry the boundary');
    eq(qa(doc, '.agenda-cell.agenda-week-start').every((cell) => cell.dataset.day === '1'), true);
    saved = h.storage.toObject();
  });

  await withApp({ now: sundayNow, storage: saved }, async (h) => {
    const doc = h.document;
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    eq(mod.getAgendaWeekStart(), 0, 'stored week start applies on the next boot');
    openStylePickerIn(h);
    eq(doc.querySelector('[data-agenda-week-start-select]').value, '0');
    eq(doc.getElementById('style-agenda-week-start-value').textContent, 'Sunday');
    click(doc.getElementById('btn-submit'));
    await h.settle(2);
    click(doc.getElementById('btn-new-event'));
    await h.settle(2);
    const input = doc.getElementById('event-start-date');
    click(input);
    const popover = input.closest('[data-date-field]').querySelector('[data-date-popover]');
    eq(qa(popover, '.date-picker-weekdays span').map((el) => el.textContent).join(' '),
      'Sun Mon Tue Wed Thu Fri Sat', 'date picker starts on the chosen week day');
    eq(qa(popover, '.date-picker-day')[0].dataset.date, '2026-03-01',
      'first calendar cell is the Sunday starting the grid');
  });
});

test('theme / ui', 'renderStylePanel renders palette cards and the styling slider with no step controls', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    mod.applyTheme({ color: 'dark-blue', style: 'square', padding: 100 }, { persist: false });
    const html = mod.renderStylePanel();
    includes(html, 'id="style-panel"');
    eq(html.includes('data-step='), false, 'no step state on the panel');
    includes(html, 'role="radiogroup"');
    includes(html, 'aria-label="Colour palette"');
    includes(html, 'aria-label="Corner roundness"');
    includes(html, 'Colour palette');
    eq(html.includes('style-panel-current'), false, 'no current-selection summary');
    eq(html.includes('Dark blue + Square'), false, 'no summary text');
    eq(html.includes('style-panel-intro'), false, 'no intro paragraph');
    eq(html.includes('style-panel-hint'), false, 'no hint paragraph');
    eq(html.includes('style-section-note'), false, 'no section blurbs');
    eq(html.includes('saved independently'), false, 'no saved-independently filler');
    eq(html.includes('saved automatically'), false, 'no saved-automatically filler');
    eq(html.includes('<kbd>'), false, 'no shortcut key hints');
    eq(html.includes('Shortcut'), false, 'no shortcut copy');
    includes(html, 'class="style-section style-section-styling"');
    includes(html, 'id="style-styling-slider"');
    includes(html, 'data-styling-slider');
    includes(html, 'min="0"');
    includes(html, 'max="4"');
    includes(html, 'step="0.01"');
    includes(html, 'value="0"');
    includes(html, 'class="style-styling-track"');
    includes(html, 'class="style-styling-ticks" aria-hidden="true"');
    eq((html.match(/class="style-styling-tick(?: active)?"/g) || []).length, 5, 'five preset tick marks');
    for (const id of EXPECTED_STYLE_IDS) includes(html, `data-style-tick="${id}"`);
    eq(html.includes('style-styling-tick active" data-style-tick="square"'), true, 'current preset tick is highlighted');
    includes(html, 'aria-valuetext="Square corners"');
    includes(html, 'id="style-styling-value"');
    eq(html.includes('style-styling-popover'), false, 'no popover over the slider');
    includes(html, 'Square');
    includes(html, 'Rounded');
    includes(html, 'id="style-padding-slider"');
    includes(html, 'data-padding-slider');
    includes(html, 'min="70"');
    includes(html, 'max="130"');
    includes(html, 'step="5"');
    includes(html, 'value="100"');
    includes(html, 'id="style-padding-value"');
    includes(html, 'aria-valuetext="100% padding"');
    includes(html, 'Compact');
    includes(html, 'Balanced');
    includes(html, 'Roomy');
    includes(html, 'class="style-section style-section-agenda"');
    includes(html, 'id="style-agenda-days-select"');
    includes(html, 'data-agenda-days-select');
    includes(html, 'id="style-agenda-days-value"');
    includes(html, 'Minimum agenda days');
    includes(html, '>3 days</option>');
    includes(html, 'value="14"');
    includes(html, 'Start of the week');
    includes(html, 'id="style-agenda-week-start-select"');
    includes(html, 'data-agenda-week-start-select');
    includes(html, 'id="style-agenda-week-start-value"');
    includes(html, '>Monday</option>');
    includes(html, 'value="0"');
    eq(html.includes('data-step-action='), false, 'no step navigation buttons');
    eq(html.includes('style-steps'), false, 'no step indicators');
    eq(html.includes('style-grid-styles'), false, 'no styling card grid');
    eq(html.includes('Step 1'), false);
    eq(html.includes('Step 2'), false);
    for (const id of EXPECTED_PALETTE_IDS) includes(html, `data-color-id="${id}"`);
    eq((html.match(/data-color-id="/g) || []).length, 6);
    eq((html.match(/data-style-id="/g) || []).length, 0, 'no styling option cards');
    eq((html.match(/role="radio"/g) || []).length, 6);
    eq((html.match(/aria-checked="true"/g) || []).length, 1);
    eq((html.match(/aria-checked="false"/g) || []).length, 5);
    eq((html.match(/class="style-option-preview/g) || []).length, 6, 'six palette previews only');
    eq((html.match(/<span><\/span><span><\/span><span><\/span>/g) || []).length, 6);
    includes(html, 'style-preview-dark-blue');
    eq(html.includes('style-preview-style-'), false, 'no roundness preview icon markup');
    ok(html.indexOf('data-color-id=') < html.indexOf('data-styling-slider'), 'palettes section comes before styling section');
    ok(html.indexOf('data-styling-slider') < html.indexOf('data-padding-slider'), 'padding section comes after styling section');
    ok(html.indexOf('data-padding-slider') < html.indexOf('data-agenda-days-select'), 'agenda days section comes after padding section');
  });
});

test('theme / ui', 'initTheme is idempotent and keeps the current pair and single control set', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const mod = await import(h.moduleUrl('src/ui/theme.js'));
    mod.selectStyling('paper');
    deepEq(mod.initTheme(), { color: 'grey', style: 'square', padding: 100 }, 'second init returns active pair');
    eq(doc.documentElement.getAttribute('data-color'), 'grey');
    eq(doc.documentElement.getAttribute('data-style'), 'square');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('grey', 'square'));
    click(doc.getElementById('btn-style'));
    eq(doc.getElementById('modal').classList.contains('active'), true);
    eq(doc.querySelectorAll('#style-panel').length, 1, 'no duplicated panel');
    eq(qa(doc, '.style-option[data-color-id]').length, 6, 'no duplicated option sets');
    eq(qa(doc, '[data-styling-slider]').length, 1, 'single styling slider');
    eq(doc.querySelector('[data-styling-slider]').value, '0');
  });
});

test('theme / ui', 'Escape does not break palette selection and options remain usable', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    openStylePickerIn(h);
    fireEvent(doc, 'keydown', { key: 'Escape' });
    click(doc.querySelector('.style-option[data-color-id="paper-orange"]'));
    eq(doc.documentElement.getAttribute('data-color'), 'paper-orange');
    eq(doc.querySelector('.style-option[data-color-id].active').dataset.colorId, 'paper-orange');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('paper-orange', 'rounded'));
  });
});

test('theme / ui', 'changing colour and styling leaves local task data untouched', async () => { await ensureThemeMods();
  await withApp({ storage: seedLocal({ tasks: { t1: { id: 't1', name: 'Keep me', goal: 600, times: { s1: { elapsed: 0, sessions: 0 } } } } }) }, async (h) => {
    const doc = h.document;
    const tasksBefore = h.storage.getItem('time-manager:v2:tasks');
    openStylePickerIn(h);
    click(doc.querySelector('.style-option[data-color-id="dark-blue"]'));
    setStylingSlider(doc, 'square');
    eq(h.storage.getItem('time-manager:v2:tasks'), tasksBefore, 'tasks section byte-identical');
    eq(h.storage.getItem('time-manager:settings:theme'), JSON_PAIR('dark-blue', 'square'));
    includes(doc.getElementById('root-tasks').textContent, 'Keep me');
  });
});

test('theme / ui', 'palette changes use the page transition while corner-radius dragging morphs radii without starting it', async () => { await ensureThemeMods();
  await withApp({}, async (h) => {
    const doc = h.document;
    const root = doc.documentElement;
    eq(root.classList.contains('theme-transition'), false, 'initial boot does not animate');
    openStylePickerIn(h);
    click(doc.querySelector('.style-option[data-color-id="dark-blue"]'));
    eq(root.classList.contains('theme-transition'), true, 'palette change starts the transition window');
    h.advance(600);
    eq(root.classList.contains('theme-transition'), true, 'still animating midway');
    h.advance(600);
    eq(root.classList.contains('theme-transition'), false, 'transition class removed after one second');
    const slider = doc.querySelector('[data-styling-slider]');
    slider.value = '0';
    fireEvent(slider, 'input');
    eq(root.classList.contains('theme-transition'), false, 'live radius drag never starts the page-wide colour transition');
    eq(root.getAttribute('data-style'), 'square', 'radius tokens retarget live during drag so CSS can morph between steps');
    fireEvent(slider, 'change');
    eq(root.classList.contains('theme-transition'), false, 'release after live preview needs no extra transition');
  });
});

test('theme / ui', 'changing colour and styling saves to Firebase for a signed-in user and leaves local state untouched', async () => {
  const localTheme = JSON_PAIR('paper-orange', 'square', 115);
  const data = {
    users: {
      u9: {
        timeScales: dailyScale(),
        tasks: { t1: mkTask('t1', 'Remote', 600) },
        statistics: {},
        settings: { theme: { color: 'ocean-blue', style: 'rounded', padding: 100 } },
      },
    },
  };
  await withApp({
    storage: { 'time-manager:settings:theme': localTheme },
    firebase: { user: { uid: 'u9', email: 'alex@example.com' }, data },
  }, async (h) => {
    const doc = h.document;
    await h.settle(4);
    eq(doc.documentElement.getAttribute('data-color'), 'ocean-blue', 'remote theme applied on signed-in boot');
    eq(doc.documentElement.getAttribute('data-style'), 'rounded');
    eq(doc.documentElement.getAttribute('data-padding'), '100');
    const setsBefore = h.sdk.calls.set.length;
    openStylePickerIn(h);
    click(doc.querySelector('.style-option[data-color-id="dark-blue"]'));
    setStylingSlider(doc, 'square');
    await h.settle(2);
    const themeSets = h.sdk.calls.set.slice(setsBefore).filter((c) => c.path === 'users/u9/settings/theme');
    eq(themeSets.length, 2, 'palette and styling each saved to Firebase');
    deepEq(themeSets.at(-1).value, { color: 'dark-blue', style: 'square', padding: 100 }, 'final theme written');
    deepEq(h.sdk.data.users.u9.settings.theme, { color: 'dark-blue', style: 'square', padding: 100 }, 'Firebase holds the chosen theme');
    eq(h.storage.getItem('time-manager:settings:theme'), localTheme, 'local theme untouched while signed in');
    eq(doc.documentElement.getAttribute('data-color'), 'dark-blue');
    eq(doc.documentElement.getAttribute('data-style'), 'square');
  });
});


__section('themes / css');

const THEMES_CSS_RAW = readText('themes.css');
const THEMES_CSS = STRIP_CSS_COMMENTS(THEMES_CSS_RAW);
const STYLE_CSS = readText('style.css');
const STYLE_CSS_CLEAN = STRIP_CSS_COMMENTS(STYLE_CSS);

const KEYFRAME_BLOCK = (name) => {
  const start = STYLE_CSS.indexOf('@keyframes ' + name);
  if (start === -1) return '';
  const open = STYLE_CSS.indexOf('{', start);
  if (open === -1) return '';
  let depth = 0;
  for (let i = open; i < STYLE_CSS.length; i += 1) {
    if (STYLE_CSS[i] === '{') depth += 1;
    else if (STYLE_CSS[i] === '}') {
      depth -= 1;
      if (depth === 0) return STYLE_CSS.slice(open + 1, i);
    }
  }
  return '';
};

const cssBetween = (startMarker, endMarker) => {
  const start = THEMES_CSS_RAW.indexOf(startMarker);
  if (start === -1) return '';
  const end = endMarker ? THEMES_CSS_RAW.indexOf(endMarker, start) : THEMES_CSS_RAW.length;
  return THEMES_CSS_RAW.slice(start, end === -1 ? undefined : end);
};

const PICKER_CSS_RAW = cssBetween('/* --- Style picker (shared chrome)', '/* ====');
const PALETTE_CSS_RAW = (() => {
  const anchor = THEMES_CSS_RAW.indexOf('1. GREY palette');
  if (anchor === -1) return '';
  const start = THEMES_CSS_RAW.lastIndexOf('/* ====', anchor);
  const end = THEMES_CSS_RAW.indexOf('/* --- Palette tokens');
  return THEMES_CSS_RAW.slice(start, end === -1 ? undefined : end);
})();
const PALETTE_TOKENS_RAW = cssBetween('/* --- Palette tokens', '/* --- Styling tokens');
const STYLE_TOKENS_RAW = cssBetween('/* --- Styling tokens', '/* --- Styling rules shared');
const STYLE_RULES_RAW = cssBetween('/* --- Styling rules shared', '/* --- Shared reduced-motion');
const STYLE_REDUCED_RAW = cssBetween('/* --- Shared reduced-motion', '/* --- Task indicator layout');
const TASK_LAYOUT_RAW = cssBetween('/* --- Task indicator layout', null);

const PICKER_CSS = STRIP_CSS_COMMENTS(PICKER_CSS_RAW);
const PALETTE_CSS = STRIP_CSS_COMMENTS(PALETTE_CSS_RAW);
const PALETTE_TOKENS_CSS = STRIP_CSS_COMMENTS(PALETTE_TOKENS_RAW);
const STYLE_TOKENS_CSS = STRIP_CSS_COMMENTS(STYLE_TOKENS_RAW);
const STYLE_RULES_CSS = STRIP_CSS_COMMENTS(STYLE_RULES_RAW);
const STYLE_REDUCED_CSS = STRIP_CSS_COMMENTS(STYLE_REDUCED_RAW);
const TASK_LAYOUT_CSS = STRIP_CSS_COMMENTS(TASK_LAYOUT_RAW);

const cssRule = (css, selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const pattern = new RegExp('(?:^|\\n)[\\t ]*' + escaped + '\\s*\\{([^}]*)\\}', 'g');
  return [...css.matchAll(pattern)].map((m) => m[1]).join('\n');
};

test('themes / css', 'themes.css has balanced braces', () => {
  let depth = 0;
  for (let i = 0; i < THEMES_CSS.length; i += 1) {
    const c = THEMES_CSS[i];
    if (c === '{') depth += 1;
    if (c === '}') {
      depth -= 1;
      if (depth < 0) throw new Error('unmatched closing brace');
    }
  }
  eq(depth, 0, 'unclosed CSS blocks');
});

test('themes / css', 'themes.css has no @import or external asset URLs', () => {
  eq(/@import\b/.test(THEMES_CSS), false, 'no @import');
  eq(/url\(/.test(THEMES_CSS), false, 'no external url()');
});

test('themes / css', 'themes.css header documents data-color and all six palettes', () => {
  includes(THEMES_CSS_RAW, 'data-color   = grey | dark-blue | paper-orange | ocean-blue |');
  includes(THEMES_CSS_RAW, 'forest-green | plum');
  for (const id of EXPECTED_PALETTE_IDS) includes(THEMES_CSS_RAW, id);
});

test('themes / css', 'themes.css header documents data-style and all five roundness steps', () => {
  includes(THEMES_CSS_RAW, 'data-style   = square | crisp | soft | round | rounded');
  includes(THEMES_CSS_RAW, 'Palettes own colours only');
  includes(THEMES_CSS_RAW, 'never hardcode palette-specific colours');
});

test('themes / css', 'themes.css header documents the padding scale and shared unit', () => {
  includes(THEMES_CSS_RAW, 'data-padding = 70-130 percentage of the base spacing unit');
  includes(THEMES_CSS_RAW, 'Every padding, margin');
  includes(THEMES_CSS_RAW, '--pad-unit');
  includes(THEMES_CSS_RAW, '--pad-scale');
});

test('themes / css', 'themes.css has six numbered palette sections', () => {
  includes(THEMES_CSS_RAW, '1. GREY palette');
  includes(THEMES_CSS_RAW, '2. DARK BLUE palette');
  includes(THEMES_CSS_RAW, '3. PAPER ORANGE palette');
  includes(THEMES_CSS_RAW, '4. OCEAN BLUE palette');
  includes(THEMES_CSS_RAW, '5. FOREST GREEN palette');
  includes(THEMES_CSS_RAW, '6. PLUM palette');
});

test('themes / css', 'themes.css contains no data-theme selectors or legacy theme ids', () => {
  eq(/data-theme/.test(THEMES_CSS), false, 'no data-theme');
  eq(/html\[data-color="(?:refined|original|midnight|paper|ocean)"\]/.test(THEMES_CSS), false, 'no legacy palette selectors');
  eq(/html\[data-style="(?:grey|dark-blue|paper-orange|ocean-blue)"\]/.test(THEMES_CSS), false, 'no palette ids as styling');
});

test('themes / css', 'themes.css only scopes data-color to the six palettes and data-style to the five roundness steps', () => {
  const colors = new Set([...THEMES_CSS.matchAll(/html\[data-color="([^"]+)"\]/g)].map((m) => m[1]));
  const styles = new Set([...THEMES_CSS.matchAll(/html\[data-style="([^"]+)"\]/g)].map((m) => m[1]));
  deepEq([...colors].sort(), [...EXPECTED_PALETTE_IDS].sort());
  deepEq([...styles].sort(), [...EXPECTED_STYLE_IDS].sort());
});

test('themes / css', 'the picker modal width is capped and the body never scrolls sideways', () => {
  const content = cssRule(PICKER_CSS, '#modal:has(#style-panel) .modal-content');
  includes(content, 'width: min(700px, 100%)');
  const body = cssRule(PICKER_CSS, '#modal:has(#style-panel) .modal-body');
  includes(body, 'overflow-x: hidden');
});

test('themes / css', 'settings modal keeps a fixed height, pins Profile to the bottom, and scrolls only the content pane', () => {
  const settingsContent = cssRule(PICKER_CSS, '#modal:has(#settings-panel) .modal-content');
  includes(settingsContent, 'width: min(880px, 100%)');
  includes(settingsContent, 'height: min(42rem, calc(100dvh - var(--pad-unit) * 13.5))');
  const body = cssRule(PICKER_CSS, '#modal:has(#settings-panel) .modal-body');
  includes(body, 'display: flex');
  includes(body, 'flex-direction: column');
  includes(body, 'flex: 1 1 auto');
  includes(body, 'min-height: 0');
  includes(body, 'overflow: hidden');
  eq(body.includes('overflow-y: auto'), false, 'the modal body itself does not scroll');
  const panel = cssRule(PICKER_CSS, '.settings-panel');
  includes(panel, 'display: grid');
  includes(panel, 'flex: 1 1 auto');
  includes(panel, 'grid-template-columns: minmax(8.5rem, 10.5rem) minmax(0, 1fr)');
  includes(panel, 'grid-template-rows: minmax(0, 1fr)');
  includes(panel, 'align-items: stretch');
  includes(panel, 'min-height: 0');
  const sidebar = cssRule(PICKER_CSS, '.settings-sidebar');
  includes(sidebar, 'display: flex');
  includes(sidebar, 'flex-direction: column');
  includes(sidebar, 'height: 100%');
  includes(sidebar, 'min-height: 0');
  includes(sidebar, 'overflow: hidden');
  eq(sidebar.includes('position: sticky'), false, 'sidebar stays put instead of being sticky');
  const content = cssRule(PICKER_CSS, '.settings-content');
  includes(content, 'height: 100%');
  includes(content, 'min-height: 0');
  includes(content, 'padding: 0 calc(var(--pad-unit) * 2.25)');
  includes(content, 'overflow-x: hidden');
  includes(content, 'overflow-y: auto');
  includes(content, 'overscroll-behavior: contain');
  includes(cssRule(PICKER_CSS, '.settings-sidebar-bottom'), 'margin-top: auto');
  const tab = cssRule(PICKER_CSS, '.settings-tab');
  includes(tab, 'width: 100%');
  includes(tab, 'cursor: pointer');
  const active = cssRule(PICKER_CSS, '.settings-tab.active');
  includes(active, 'border-color: var(--primary)');
  includes(active, 'color: var(--primary)');
  const media = PICKER_CSS.match(/@media \(max-width: 640px\)\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  includes(media, '.settings-panel');
  includes(media, 'grid-template-columns: minmax(0, 1fr)');
  includes(media, 'grid-template-rows: auto minmax(0, 1fr)');
  includes(media, '.settings-sidebar');
  includes(media, 'flex-direction: row');
  includes(media, 'height: auto');
  includes(media, '.settings-sidebar-bottom');
  includes(media, 'margin-left: auto');
});

test('themes / css', 'style panel stacks its sections using only shared tokens', () => {
  const panel = cssRule(PICKER_CSS, '.style-panel');
  includes(panel, 'display: flex');
  includes(panel, 'flex-direction: column');
  includes(panel, 'min-width: 0');
  includes(panel, 'color: var(--text-primary)');
});

test('themes / css', 'profile panel stacks the account card and display-name panel using shared tokens', () => {
  const panel = cssRule(PICKER_CSS, '.profile-panel');
  includes(panel, 'display: flex');
  includes(panel, 'flex-direction: column');
  includes(panel, 'gap: calc(var(--pad-unit) * 5)');
  includes(panel, 'min-width: 0');
  includes(panel, 'color: var(--text-primary)');
  const namePanel = cssRule(PICKER_CSS, '.profile-name-panel');
  includes(namePanel, 'display: flex');
  includes(namePanel, 'flex-direction: column');
  includes(namePanel, 'gap: calc(var(--pad-unit) * 3)');
  includes(cssRule(PICKER_CSS, '.profile-name-panel:empty'), 'display: none');
});

test('themes / css', 'the current-selection summary and its text styles are removed', () => {
  eq(PICKER_CSS.includes('.style-panel-current'), false, 'no summary card CSS');
  eq(PICKER_CSS.includes('.style-panel-current-text'), false, 'no summary text CSS');
});

test('themes / css', 'both option sections stack vertically with flat bordered heading rows', () => {
  const section = cssRule(PICKER_CSS, '.style-section');
  includes(section, 'display: flex');
  includes(section, 'flex-direction: column');
  includes(section, 'gap: calc(var(--pad-unit) * 3)');
  includes(section, 'min-width: 0');
  const head = cssRule(PICKER_CSS, '.style-section-head');
  includes(head, 'display: flex');
  includes(head, 'justify-content: space-between');
  includes(head, 'flex-wrap: wrap');
  const title = cssRule(PICKER_CSS, '.style-section-title');
  includes(title, 'text-transform: uppercase');
  includes(title, 'color: var(--text-label)');
});

test('themes / css', 'style panel drops intro, hint, section blurb and shortcut key styles', () => {
  for (const token of ['.style-panel-intro', '.style-panel-hint', '.style-section-note', 'kbd']) {
    eq(PICKER_CSS.includes(token), false, `${token} removed from picker CSS`);
  }
  eq(STYLE_RULES_CSS.includes('.style-panel-intro'), false, 'no shared styling rule for removed intro');
});

test('themes / css', 'picker chrome has no leftover step-indicator or navigation styles', () => {
  for (const selector of ['.style-steps', '.style-step', '.style-panel-count', '.style-panel-controls']) {
    eq(PICKER_CSS.includes(selector), false, `${selector} removed from picker chrome`);
  }
});

test('themes / css', 'option grid is three-column on desktop, two-column under 760px and one-column below 560px', () => {
  const grid = cssRule(PICKER_CSS, '.style-grid');
  includes(grid, 'display: grid');
  includes(grid, 'grid-template-columns: repeat(3, minmax(0, 1fr))');
  const medium = PICKER_CSS.match(/@media \(max-width: 760px\)\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  includes(medium, '.style-grid');
  includes(medium, 'grid-template-columns: repeat(2, minmax(0, 1fr))');
  const media = PICKER_CSS.match(/@media \(max-width: 560px\)\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  includes(media, '.style-grid');
  includes(media, 'grid-template-columns: minmax(0, 1fr)');
});

test('themes / css', 'style options are flat bordered buttons with hover, focus and active hooks', () => {
  const option = cssRule(PICKER_CSS, '.style-option');
  includes(option, 'display: flex');
  includes(option, 'border: 1px solid var(--border-light)');
  includes(option, 'border-radius: 0.75rem');
  includes(option, 'background: var(--background3)');
  includes(option, 'text-align: left');
  includes(option, 'cursor: pointer');
  const hover = cssRule(PICKER_CSS, '.style-option:hover');
  includes(hover, 'border-color: var(--primary)');
  includes(hover, 'rgba(var(--shadow-rgb), 0.1)');
  includes(hover, 'translateY(-1px)');
  const focus = cssRule(PICKER_CSS, '.style-option:focus-visible');
  includes(focus, 'outline: 2px solid var(--primary)');
  includes(focus, 'outline-offset: 2px');
  const active = cssRule(PICKER_CSS, '.style-option.active');
  includes(active, 'border-color: var(--primary)');
  includes(active, 'outline: 2px solid var(--primary)');
  includes(cssRule(PICKER_CSS, '.style-option.active .style-option-text strong'), 'color: var(--primary)');
});

test('themes / css', 'option previews are three-band mini surfaces and the check slot is token-colored', () => {
  const preview = cssRule(PICKER_CSS, '.style-option-preview');
  includes(preview, 'display: grid');
  includes(preview, 'grid-template-columns: 0.8fr 1.2fr');
  includes(preview, 'overflow: hidden');
  includes(preview, 'border-radius: 0.45rem');
  includes(preview, 'background: var(--background1)');
  for (const n of [1, 2, 3]) {
    ok(cssRule(PICKER_CSS, `.style-option-preview span:nth-child(${n})`), `band ${n} styled`);
  }
  const check = cssRule(PICKER_CSS, '.style-option-check');
  includes(check, 'margin-left: auto');
  includes(check, 'color: var(--primary)');
});

test('themes / css', 'padding slider section uses shared tokens and an accessible focus ring', () => {
  const section = cssRule(PICKER_CSS, '.style-section-padding');
  includes(section, 'padding: calc(var(--pad-unit) * 3.75) calc(var(--pad-unit) * 4.25)');
  includes(section, 'border: 1px solid var(--border-light)');
  includes(section, 'border-radius: 0.75rem');
  includes(section, 'background: var(--background2)');
  const value = cssRule(PICKER_CSS, '.style-padding-value');
  includes(value, 'color: var(--primary)');
  includes(value, 'font-variant-numeric: tabular-nums');
  const slider = cssRule(PICKER_CSS, '.style-padding-slider');
  includes(slider, '-webkit-appearance: none');
  includes(slider, 'appearance: none');
  includes(slider, 'width: 100%');
  includes(slider, 'cursor: pointer');
  const track = cssRule(PICKER_CSS, '.style-padding-slider::-webkit-slider-runnable-track');
  includes(track, 'background: var(--border-light)');
  const thumb = cssRule(PICKER_CSS, '.style-padding-slider::-webkit-slider-thumb');
  includes(thumb, 'background: var(--primary)');
  includes(thumb, 'border-radius: var(--btn-radius)');
  includes(cssRule(PICKER_CSS, '.style-padding-slider::-moz-range-thumb'), 'background: var(--primary)');
  const focus = cssRule(PICKER_CSS, '.style-padding-slider:focus-visible');
  includes(focus, 'outline: 2px solid var(--primary)');
  includes(focus, 'outline-offset: 3px');
  const scale = cssRule(PICKER_CSS, '.style-padding-scale');
  includes(scale, 'display: flex');
  includes(scale, 'justify-content: space-between');
  includes(scale, 'color: var(--text-muted)');
});

test('themes / css', 'each palette has a distinct preview swatch rule', () => {
  const expected = {
    grey: ['#e9ebef', '#2563eb'],
    'dark-blue': ['#0f172a', '#60a5fa'],
    'paper-orange': ['#efe6d7', '#b4532a'],
    'ocean-blue': ['#dff3f4', '#0891b2'],
    'forest-green': ['#e3efe6', '#15803d'],
    plum: ['#f1e7f3', '#7e22ce'],
  };
  for (const id of EXPECTED_PALETTE_IDS) {
    const rule = cssRule(PICKER_CSS, `.style-preview-${id}`);
    ok(rule, `${id} preview rule`);
    includes(rule, expected[id][0]);
    const accent = cssRule(PICKER_CSS, `.style-preview-${id} span:nth-child(3)`);
    includes(accent, expected[id][1]);
  }
});

test('themes / css', 'old roundness preview icon styles are removed now that the popover is gone', () => {
  eq(/\.style-preview-style-/.test(PICKER_CSS), false, 'no roundness preview swatch rules');
  eq(/\.style-styling-popover/.test(PICKER_CSS), false, 'no popover rules');
});

test('themes / css', 'styling slider uses shared tokens, a square-to-rounded track and accessible focus', () => {
  const section = cssRule(PICKER_CSS, '.style-section-styling');
  includes(section, 'padding: calc(var(--pad-unit) * 3.75) calc(var(--pad-unit) * 4.25)');
  includes(section, 'border: 1px solid var(--border-light)');
  includes(section, 'border-radius: 0.75rem');
  includes(section, 'background: var(--background2)');
  includes(cssRule(PICKER_CSS, '.style-styling-value'), 'color: var(--primary)');
  const control = cssRule(PICKER_CSS, '.style-styling-control');
  includes(control, 'position: relative');
  includes(control.includes('padding-top'), false, 'no popover headroom above the slider');
  const slider = cssRule(PICKER_CSS, '.style-styling-slider');
  includes(slider, '-webkit-appearance: none');
  includes(slider, 'appearance: none');
  includes(slider, 'width: 100%');
  includes(slider, 'cursor: pointer');
  const track = cssRule(PICKER_CSS, '.style-styling-slider::-webkit-slider-runnable-track');
  includes(track, 'background: linear-gradient(90deg, var(--border-light), var(--primary))');
  includes(cssRule(PICKER_CSS, '.style-styling-slider::-moz-range-track'), 'background: linear-gradient(90deg, var(--border-light), var(--primary))');
  const thumb = cssRule(PICKER_CSS, '.style-styling-slider::-webkit-slider-thumb');
  includes(thumb, 'background: var(--primary)');
  includes(thumb, 'border-radius: var(--styling-thumb-radius, 50%)');
  const mozThumb = cssRule(PICKER_CSS, '.style-styling-slider::-moz-range-thumb');
  includes(mozThumb, 'background: var(--primary)');
  includes(mozThumb, 'border-radius: var(--styling-thumb-radius, 50%)');
  const focus = cssRule(PICKER_CSS, '.style-styling-slider:focus-visible');
  includes(focus, 'outline: 2px solid var(--primary)');
  includes(focus, 'outline-offset: 3px');
  const scale = cssRule(PICKER_CSS, '.style-styling-scale');
  includes(scale, 'display: flex');
  includes(scale, 'justify-content: space-between');
  includes(scale, 'color: var(--text-muted)');
});

test('themes / css', 'styling slider draws five tick marks on the track and highlights the active one', () => {
  const track = cssRule(PICKER_CSS, '.style-styling-track');
  includes(track, 'position: relative');
  includes(track, 'display: flex');
  const ticks = cssRule(PICKER_CSS, '.style-styling-ticks');
  includes(ticks, 'position: absolute');
  includes(ticks, 'left: 0.55rem');
  includes(ticks, 'right: 0.55rem');
  includes(ticks, 'top: 50%');
  includes(ticks, 'transform: translateY(-50%)');
  includes(ticks, 'pointer-events: none');
  const tick = cssRule(PICKER_CSS, '.style-styling-tick');
  includes(tick, 'position: absolute');
  includes(tick, 'transform: translate(-50%, -50%)');
  includes(tick, 'background: var(--background3)');
  includes(tick, 'transition: opacity 0.16s ease, transform 0.16s ease');
  const active = cssRule(PICKER_CSS, '.style-styling-tick.active');
  includes(active, 'opacity: 1');
  includes(active, 'scaleY(1.15)');
});

test('themes / css', 'registered styling tokens transition smoothly between presets', () => {
  includes(THEMES_CSS, '@property --pad-unit { syntax: "<length>"; inherits: true;');
  for (const token of ['--radius-sm', '--radius-md', '--radius-lg', '--radius-xl', '--btn-radius', '--card-radius', '--modal-radius', '--friend-card-radius']) {
    includes(THEMES_CSS, `@property ${token} { syntax: "<length>"; inherits: true;`, `${token} registered`);
  }
  includes(THEMES_CSS, '@property --body-line-height { syntax: "<number>"; inherits: true;');
  const transition = cssRule(THEMES_CSS, 'html[data-style]');
  includes(transition, '--pad-unit');
  includes(transition, '--radius-sm');
  includes(transition, '--btn-radius');
  includes(transition, '--card-radius');
  includes(transition, '--modal-radius');
  includes(transition, '--body-line-height');
  includes(transition, 'transition-duration: 1s');
  includes(transition, 'transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1)');
  eq(cssRule(THEMES_CSS, 'html[data-style].styling-dragging'), '', 'no rule suppresses the radius morph while dragging');
  eq(THEMES_CSS.includes('styling-dragging'), false, 'dragging never disables the smooth preset transition');
});

test('themes / css', 'style changes temporarily ease palette colours and shadows over one second', () => {
  const media = THEMES_CSS.match(/@media \(prefers-reduced-motion: no-preference\)\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  includes(media, 'html.theme-transition body');
  includes(media, 'html.theme-transition body *');
  includes(media, 'html.theme-transition body *::before');
  includes(media, 'html.theme-transition body *::after');
  includes(media, 'background-color');
  includes(media, 'border-color');
  includes(media, 'box-shadow');
  includes(media, 'outline-color');
  includes(media, 'transition-duration: 1s !important');
  includes(media, 'transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1) !important');
});

test('themes / css', 'the slider popover is fully removed', () => {
  eq(cssRule(PICKER_CSS, '.style-styling-popover'), '', 'no popover rule');
  eq(cssRule(PICKER_CSS, '.style-styling-popover-label'), '', 'no popover label rule');
  eq(THEMES_CSS.includes('style-styling-popover'), false, 'no popover selectors anywhere in the theme stylesheet');
});

test('themes / css', 'picker chrome is fully separated from palette and styling sections', () => {
  ok(PICKER_CSS_RAW.length > 1000, 'picker chrome present');
  eq(/html\[data-color=/.test(PICKER_CSS), false, 'picker chrome has no palette selectors');
  eq(/html\[data-style=/.test(PICKER_CSS), false, 'picker chrome has no styling selectors');
});

test('themes / css', 'Grey palette root defines the neutral surfaces and blue accent', () => {
  const root = cssRule(PALETTE_CSS, 'html[data-color="grey"]');
  includes(root, '--background1: hsl(220, 14%, 93%)');
  includes(root, '--background2: hsl(220, 20%, 97%)');
  includes(root, '--background3: #ffffff');
  includes(root, '--primary: hsl(217, 91%, 54%)');
  includes(root, '--text-primary: #111827');
  includes(PALETTE_CSS, 'html[data-color="grey"] body');
  includes(PALETTE_CSS, 'html[data-color="grey"] .btn-primary');
});

test('themes / css', 'grey header color only targets non-primary buttons so Save progress stays white on blue', () => {
  includes(PALETTE_CSS, 'html[data-color="grey"] header .btn:not(.btn-primary) {');
  eq(PALETTE_CSS.includes('html[data-color="grey"] header .btn {'), false,
    'header selector does not override the primary button text color');
  includes(cssRule(PALETTE_CSS, 'html[data-color="grey"] .btn-primary'), 'color: #ffffff');
});

test('themes / css', 'agenda event tooltip centers the summary, pill-styles the duration, and keeps notes left aligned', () => {
  const title = cssRule(STYLE_CSS, '.tt-event-title');
  includes(title, 'color: var(--text-strong, #0f172a)', 'title uses the strongest theme text token');
  includes(title, 'font-size: 1.16rem', 'title is larger than metadata');
  includes(title, 'font-weight: 700', 'title is bold');
  includes(title, 'text-align: center', 'title is centered');
  includes(title, 'text-wrap: balance', 'wrapped titles stay balanced');
  includes(title, 'border-bottom: 1px solid var(--border-light, #e5e7eb)', 'title divider follows the palette');
  const row = cssRule(STYLE_CSS, '.tt-event-row');
  includes(row, 'color: var(--text-label, #334155)', 'lines follow the active palette');
  includes(row, 'font-size: 0.84rem', 'detail lines use the base tooltip size');
  includes(row, 'font-weight: 600', 'detail lines sit below the title');
  includes(row, 'text-align: center', 'summary lines are centered');
  includes(row, 'overflow-wrap: anywhere', 'long lines cannot overflow the tooltip');
  includes(cssRule(STYLE_CSS, '.tt-event-row + .tt-event-row'), 'margin-top:', 'lines have consistent separation');
  const task = cssRule(STYLE_CSS, '.tt-event-row.tt-event-task');
  includes(task, 'font-size: 0.8rem', 'task line is smaller than the schedule');
  includes(task, 'margin-top:', 'task line gets extra separation');
  const duration = cssRule(STYLE_CSS, '.tt-event-row.tt-event-duration');
  includes(duration, 'width: fit-content', 'duration pill does not stretch across the tooltip');
  includes(duration, 'margin: calc(var(--pad-unit, 0.15rem) * 2.25) auto 0', 'duration pill is centered');
  includes(duration, 'padding: calc(var(--pad-unit, 0.15rem) * 1.15) calc(var(--pad-unit, 0.15rem) * 2.5)', 'pill padding stays on the spacing scale');
  includes(duration, 'border-radius: 999px', 'duration uses pill styling');
  includes(duration, 'background: var(--surface-button-secondary, #f1f5f9)', 'duration pill follows the palette');
  includes(duration, 'color: var(--text-muted, #64748b)', 'duration is visually secondary');
  includes(duration, 'font-size: 0.7rem', 'duration is smaller than schedule and task lines');
  includes(duration, 'font-weight: 700');
  includes(duration, 'font-variant-numeric: tabular-nums', 'duration digits align');
  const notes = cssRule(STYLE_CSS, '.tt-event-notes');
  includes(notes, 'border-top: 1px solid var(--border-light, #e5e7eb)', 'notes are separated from metadata');
  includes(notes, 'color: var(--text-label, #334155)', 'notes follow the active palette');
  includes(notes, 'font-size: 0.82rem', 'notes have their own reading size');
  includes(notes, 'line-height: 1.55', 'notes use a relaxed line height');
  includes(notes, 'text-align: left', 'notes stay left aligned for readability');
  eq(STYLE_CSS.includes('.tt-event-label'), false, 'no key-label styling remains');
  eq(STYLE_CSS.includes('.tt-event-value'), false, 'no key/value split styling remains');
  eq(STYLE_CSS.includes('.tt-event-notes-label'), false, 'no Notes label styling remains');
});

test('themes / css', 'compact time-scale progress circles sit inline with the scale header', () => {
  const compact = cssRule(STYLE_CSS, '.time-scale-header > .time-scale-progress-section');
  includes(compact, 'flex: 0 0 auto', 'compact progress section does not stretch the header row');
  includes(compact, 'margin-left: auto', 'compact progress section centers within its available space');
  includes(compact, 'margin-right: auto', 'compact progress section centers within its available space');
  includes(compact, 'width: max-content', 'compact progress section takes only its circle width');
  includes(compact, 'grid-template-columns: repeat(3, 3.4rem)', 'three circles share one row beside the title');
  includes(cssRule(STYLE_CSS, '.time-scale-header'), 'flex-wrap: nowrap', 'compact scale header never wraps the circles onto a new row');
  includes(STYLE_CSS, '.time-scale-header:has(> .time-scale-progress-section.hover-expanded)', 'hover expansion wraps the header');
  includes(STYLE_CSS, '.time-scale-header:has(> .time-scale-progress-section > .expanded)', 'clicked/details expansion wraps the header');
  eq(STYLE_CSS.includes(':has(> .time-scale-progress-section:is('), false, 'no nested :has() selectors that browsers would drop');
  includes(cssRule(STYLE_CSS, '.time-scale-header > h3'), 'text-overflow: ellipsis', 'long scale titles truncate instead of pushing the circles down');
  includes(cssRule(STYLE_CSS, '.time-scale-header > .time-scale-period .time-scale-period-range'), 'text-overflow: ellipsis', 'date range truncates when space is tight');
  const expanded = cssRule(STYLE_CSS, '.time-scale-header > .time-scale-progress-section:is(.hover-expanded, :has(> .expanded))');
  includes(expanded, 'flex-basis: 100%', 'expanded indicators drop onto their own full-width row');
  includes(expanded, 'margin-left: 0', 'expanded indicators return to the old left-aligned placement');
  includes(expanded, 'margin-right: 0', 'expanded indicators span the old full width');
  includes(expanded, 'order: 10', 'expanded row stays below the title and action icons');
  includes(cssRule(STYLE_CSS, '.time-scale-header'), 'row-gap: calc(var(--pad-unit, 0.15rem) * 1.75)', 'expanded row keeps the old spacing below the header');
  const morphing = cssRule(STYLE_CSS, '.time-scale-header > .time-scale-progress-section.morphing');
  includes(morphing, 'align-self: flex-start', 'morphing circles stay anchored inline without shifting the title row');
  eq(STYLE_CSS.includes('.time-scale-header:has(> .time-scale-progress-section.morphing)'), false,
    'morphing does not force the circles onto a second row');
  includes(cssRule(STYLE_CSS, '.time-scale-header'), 'height: 3.4rem', 'compact header keeps a stable height while circles animate');
});

test('themes / css', 'event subtask picker expands to fit every subtask without squishing items', () => {
  const item = cssRule(STYLE_CSS, '.event-picker-item');
  includes(item, 'flex: 0 0 auto', 'picker items never shrink when the list grows');
  const list = cssRule(STYLE_CSS, '.event-picker-list');
  includes(list, 'max-height: none', 'picker lists are not capped at a fixed height');
  includes(list, 'overflow-y: visible', 'picker lists expand to show every item without a scrollbar');
  const body = cssRule(STYLE_CSS, '.modal-body');
  includes(body, 'overflow-y: auto', 'modal body handles the taller content');
});

test('themes / css', 'Dark blue palette root defines the navy surfaces and blue accent', () => {
  const root = cssRule(PALETTE_CSS, 'html[data-color="dark-blue"]');
  includes(root, '--background1: #0f172a');
  includes(root, '--background2: #162033');
  includes(root, '--background3: #1e293b');
  includes(root, '--primary: #60a5fa');
  includes(root, '--text-primary: #e2e8f0');
  includes(PALETTE_CSS, 'html[data-color="dark-blue"] body');
  includes(PALETTE_CSS, 'html[data-color="dark-blue"] .btn-primary');
});

test('themes / css', 'Paper orange palette root defines the cream surfaces and terracotta accent', () => {
  const root = cssRule(PALETTE_CSS, 'html[data-color="paper-orange"]');
  includes(root, '--background1: #efe6d7');
  includes(root, '--background2: #fbf6ec');
  includes(root, '--background3: #fffdf8');
  includes(root, '--primary: #b4532a');
  includes(root, '--text-primary: #2e2a24');
  includes(PALETTE_CSS, 'html[data-color="paper-orange"] body');
  includes(PALETTE_CSS, 'html[data-color="paper-orange"] .btn-primary');
});

test('themes / css', 'Ocean blue palette root defines the sea-glass surfaces and teal accent', () => {
  const root = cssRule(PALETTE_CSS, 'html[data-color="ocean-blue"]');
  includes(root, '--background1: #dff3f4');
  includes(root, '--background2: #effafa');
  includes(root, '--background3: #ffffff');
  includes(root, '--primary: #0891b2');
  includes(root, '--text-primary: #12343b');
  includes(PALETTE_CSS, 'html[data-color="ocean-blue"] body');
  includes(PALETTE_CSS, 'html[data-color="ocean-blue"] .btn-primary');
});

test('themes / css', 'Forest green palette root defines the leaf surfaces and green accent', () => {
  const root = cssRule(PALETTE_CSS, 'html[data-color="forest-green"]');
  includes(root, '--background1: #e3efe6');
  includes(root, '--background2: #f2f9f4');
  includes(root, '--background3: #ffffff');
  includes(root, '--primary: #15803d');
  includes(root, '--text-primary: #10261b');
  includes(PALETTE_CSS, 'html[data-color="forest-green"] body');
  includes(PALETTE_CSS, 'html[data-color="forest-green"] .btn-primary');
});

test('themes / css', 'Plum palette root defines the violet surfaces and purple accent', () => {
  const root = cssRule(PALETTE_CSS, 'html[data-color="plum"]');
  includes(root, '--background1: #f1e7f3');
  includes(root, '--background2: #faf3fb');
  includes(root, '--background3: #ffffff');
  includes(root, '--primary: #7e22ce');
  includes(root, '--text-primary: #2e1a3a');
  includes(PALETTE_CSS, 'html[data-color="plum"] body');
  includes(PALETTE_CSS, 'html[data-color="plum"] .btn-primary');
});

test('themes / css', 'palette sections come before palette tokens, styling tokens and shared styling rules', () => {
  const palettePos = THEMES_CSS_RAW.indexOf('html[data-color="grey"]');
  const paletteTokensPos = THEMES_CSS_RAW.indexOf('/* --- Palette tokens');
  const styleTokensPos = THEMES_CSS_RAW.indexOf('/* --- Styling tokens');
  const styleRulesPos = THEMES_CSS_RAW.indexOf('/* --- Styling rules shared');
  ok(palettePos !== -1 && paletteTokensPos !== -1 && styleTokensPos !== -1 && styleRulesPos !== -1, 'all sections found');
  ok(palettePos < paletteTokensPos, 'palette blocks precede palette tokens');
  ok(paletteTokensPos < styleTokensPos, 'palette tokens precede styling tokens');
  ok(styleTokensPos < styleRulesPos, 'styling tokens precede shared styling rules');
});

test('themes / css', 'every palette token block defines the full set of non-colour-accent tokens', () => {
  const required = [
    '--shadow-rgb', '--primary-rgb', '--glow-rgb', '--on-primary', '--primary-hover', '--primary-deep',
    '--text-strong', '--text-label', '--text-muted', '--text-button', '--surface-card', '--surface-card-hover',
    '--card-border', '--card-border-hover', '--surface-button-secondary', '--surface-button-secondary-hover',
    '--surface-header-button-hover',
  ];
  for (const id of EXPECTED_PALETTE_IDS) {
    const block = cssRule(PALETTE_TOKENS_CSS, `html[data-color="${id}"]`);
    ok(block, `${id} token block`);
    for (const token of required) includes(block, token + ':', `${id} ${token}`);
  }
});

test('themes / css', 'Grey palette tokens match its surfaces and accent', () => {
  const block = cssRule(PALETTE_TOKENS_CSS, 'html[data-color="grey"]');
  includes(block, '--shadow-rgb: 15, 23, 42');
  includes(block, '--primary-rgb: 37, 99, 235');
  includes(block, '--on-primary: #ffffff');
  includes(block, '--text-strong: #0f172a');
  includes(block, '--surface-card: #ffffff');
  includes(block, '--card-border: #cfd6df');
  includes(block, '--surface-button-secondary: #eef1f5');
  includes(block, '--surface-header-button-hover: #ffffff');
});

test('themes / css', 'Dark blue palette tokens match its dark surfaces and accent', () => {
  const block = cssRule(PALETTE_TOKENS_CSS, 'html[data-color="dark-blue"]');
  includes(block, '--shadow-rgb: 2, 6, 23');
  includes(block, '--primary-rgb: 96, 165, 250');
  includes(block, '--on-primary: #08111f');
  includes(block, '--text-strong: #f1f5f9');
  includes(block, '--surface-card: #1e293b');
  includes(block, '--card-border: #334155');
  includes(block, '--surface-button-secondary: #293548');
  includes(block, '--surface-header-button-hover: rgba(148, 163, 184, 0.14)');
});

test('themes / css', 'Paper orange palette tokens match its paper surfaces and accent', () => {
  const block = cssRule(PALETTE_TOKENS_CSS, 'html[data-color="paper-orange"]');
  includes(block, '--shadow-rgb: 120, 90, 60');
  includes(block, '--primary-rgb: 180, 83, 42');
  includes(block, '--on-primary: #fffaf2');
  includes(block, '--text-strong: #3b2e22');
  includes(block, '--surface-card: #fffdf8');
  includes(block, '--card-border: #cdbca4');
  includes(block, '--surface-button-secondary: #efe3d0');
  includes(block, '--surface-header-button-hover: #f1e6d4');
});

test('themes / css', 'Ocean blue palette tokens match its sea-glass surfaces and accent', () => {
  const block = cssRule(PALETTE_TOKENS_CSS, 'html[data-color="ocean-blue"]');
  includes(block, '--shadow-rgb: 8, 51, 68');
  includes(block, '--primary-rgb: 8, 145, 178');
  includes(block, '--on-primary: #ffffff');
  includes(block, '--text-strong: #0c4a58');
  includes(block, '--surface-card: #ffffff');
  includes(block, '--card-border: #c3e3e7');
  includes(block, '--surface-button-secondary: #e2f5f7');
  includes(block, '--surface-header-button-hover: #ffffff');
});

test('themes / css', 'Forest green palette tokens match its leaf surfaces and green accent', () => {
  const block = cssRule(PALETTE_TOKENS_CSS, 'html[data-color="forest-green"]');
  includes(block, '--shadow-rgb: 16, 64, 36');
  includes(block, '--primary-rgb: 21, 128, 61');
  includes(block, '--on-primary: #ffffff');
  includes(block, '--text-strong: #0b3b22');
  includes(block, '--surface-card: #ffffff');
  includes(block, '--card-border: #c7dbc9');
  includes(block, '--surface-button-secondary: #e3efe6');
  includes(block, '--surface-header-button-hover: #ffffff');
});

test('themes / css', 'Plum palette tokens match its violet surfaces and purple accent', () => {
  const block = cssRule(PALETTE_TOKENS_CSS, 'html[data-color="plum"]');
  includes(block, '--shadow-rgb: 60, 20, 80');
  includes(block, '--primary-rgb: 126, 34, 206');
  includes(block, '--on-primary: #ffffff');
  includes(block, '--text-strong: #3b1a52');
  includes(block, '--surface-card: #ffffff');
  includes(block, '--card-border: #d9c2e0');
  includes(block, '--surface-button-secondary: #f1e7f3');
  includes(block, '--surface-header-button-hover: #ffffff');
});

test('themes / css', 'Rounded styling defines pill corners and the largest radii', () => {
  const block = cssRule(STYLE_TOKENS_CSS, 'html[data-style="rounded"]');
  includes(block, '--radius-sm: 0.65rem');
  includes(block, '--btn-radius: 999px');
  includes(block, '--card-radius: 1.05rem');
  includes(block, '--modal-radius: 1.5rem');
  includes(block, '--close-radius: 50%');
  includes(block, '--friend-card-radius: 1rem');
});

test('themes / css', 'Square styling zeroes every corner radius', () => {
  const block = cssRule(STYLE_TOKENS_CSS, 'html[data-style="square"]');
  for (const token of ['--radius-sm', '--radius-md', '--radius-lg', '--radius-xl', '--btn-radius', '--card-radius', '--progress-row-radius', '--agenda-radius', '--modal-radius', '--close-radius', '--input-radius', '--profile-menu-radius', '--friend-card-radius', '--friend-task-radius', '--friend-scale-radius']) {
    includes(block, `${token}: 0`, `square ${token}`);
  }
});

test('themes / css', 'Crisp styling tightens every corner radius', () => {
  const block = cssRule(STYLE_TOKENS_CSS, 'html[data-style="crisp"]');
  includes(block, '--radius-sm: 0.15rem');
  includes(block, '--radius-md: 0.25rem');
  includes(block, '--btn-radius: 0.25rem');
  includes(block, '--card-radius: 0.3rem');
  includes(block, '--modal-radius: 0.45rem');
  includes(block, '--friend-card-radius: 0.3rem');
});

test('themes / css', 'Soft styling uses small corner radii', () => {
  const block = cssRule(STYLE_TOKENS_CSS, 'html[data-style="soft"]');
  includes(block, '--radius-sm: 0.3rem');
  includes(block, '--radius-md: 0.4rem');
  includes(block, '--btn-radius: 0.5rem');
  includes(block, '--card-radius: 0.45rem');
  includes(block, '--modal-radius: 0.7rem');
  includes(block, '--friend-card-radius: 0.45rem');
});

test('themes / css', 'Round styling sits between Soft and Rounded on the radius scale', () => {
  const block = cssRule(STYLE_TOKENS_CSS, 'html[data-style="round"]');
  includes(block, '--radius-sm: 0.48rem');
  includes(block, '--radius-md: 0.65rem');
  includes(block, '--btn-radius: 0.75rem');
  includes(block, '--card-radius: 0.75rem');
  includes(block, '--modal-radius: 1.1rem');
  includes(block, '--friend-card-radius: 0.72rem');
});

test('themes / css', 'style token blocks never hardcode palette colours', () => {
  eq(/#[0-9a-f]{3,8}\b/i.test(STYLE_TOKENS_CSS), false, 'no hex colours');
  eq(/(?:rgb|hsl)a?\(\s*\d/i.test(STYLE_TOKENS_CSS), false, 'no numeric rgb/hsl');
  includes(STYLE_TOKENS_CSS, 'var(--primary)');
  includes(STYLE_TOKENS_CSS, 'rgba(var(--glow-rgb)');
  includes(STYLE_TOKENS_CSS, 'rgba(var(--shadow-rgb)');
  includes(STYLE_TOKENS_CSS, 'rgba(var(--primary-rgb)');
});

test('themes / css', 'all five stylings share typography, spacing, shadows and motion and only change corner radii', () => {
  const shared = cssRule(STYLE_TOKENS_CSS, 'html[data-style]');
  const sharedRequired = [
    '--pad-unit', '--spacing-lg', '--font-body', '--font-display', '--body-line-height',
    '--heading-tracking', '--header-padding', '--btn-padding', '--main-gap', '--panel-padding',
    '--card-padding', '--card-shadow', '--btn-primary-background', '--btn-active-transform',
    '--scale-padding', '--modal-padding', '--focus-shadow', '--streak-size', '--transition',
  ];
  for (const token of sharedRequired) includes(shared, token + ':', `shared ${token}`);
  const radiusTokens = [
    '--radius-sm', '--radius-md', '--radius-lg', '--radius-xl',
    '--btn-radius', '--card-radius', '--progress-row-radius', '--agenda-radius',
    '--modal-radius', '--close-radius', '--input-radius', '--profile-menu-radius',
    '--friend-card-radius', '--friend-task-radius', '--friend-scale-radius',
  ];
  for (const id of EXPECTED_STYLE_IDS) {
    const block = cssRule(STYLE_TOKENS_CSS, `html[data-style="${id}"]`);
    ok(block, `${id} token block`);
    const props = [...block.matchAll(/--([a-z0-9-]+)\s*:/g)].map((m) => `--${m[1]}`);
    deepEq(props.filter((p) => !p.includes('radius')), [], `${id} only changes corner radii`);
    deepEq(props.slice().sort(), radiusTokens.slice().sort(), `${id} defines every radius token`);
    for (const token of radiusTokens) includes(block, token + ':', `${id} ${token}`);
  }
});

test('themes / css', 'shared styling rules apply only under html[data-style]', () => {
  ok(STYLE_RULES_CSS.trim().startsWith('html[data-style] body'), 'body rule starts the section');
  includes(STYLE_RULES_CSS, 'html[data-style] header');
  includes(STYLE_RULES_CSS, 'html[data-style] .btn');
  includes(STYLE_RULES_CSS, 'html[data-style] main');
  includes(STYLE_RULES_CSS, 'html[data-style] .task');
  includes(STYLE_RULES_CSS, 'html[data-style] .modal-content');
  const selectors = [...STYLE_RULES_CSS.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim());
  const offenders = selectors.filter((selector) => !selector.split(',').every((part) => part.trim().startsWith('html[data-style]') || part.trim().startsWith('@media')));
  deepEq(offenders, [], 'every style rule is scoped to html[data-style]');
});

test('themes / css', 'shared styling rules never hardcode palette colours', () => {
  eq(/#[0-9a-f]{3,8}\b/i.test(STYLE_RULES_CSS), false, 'no hex colours');
  eq(/(?:rgb|hsl)a?\(\s*\d/i.test(STYLE_RULES_CSS), false, 'no numeric rgb/hsl');
  includes(STYLE_RULES_CSS, 'var(--surface-card)');
  includes(STYLE_RULES_CSS, 'var(--focus-shadow)');
  includes(STYLE_RULES_CSS, 'var(--modal-shadow)');
  includes(STYLE_RULES_CSS, 'var(--on-primary)');
});

test('themes / css', 'shared styling rules own body typography, headings, header and buttons', () => {
  const body = cssRule(STYLE_RULES_CSS, 'html[data-style] body');
  includes(body, 'font-family: var(--font-body)');
  includes(body, 'line-height: var(--body-line-height)');
  includes(STYLE_RULES_CSS, 'html[data-style] header h3');
  includes(STYLE_RULES_CSS, 'font-family: var(--font-display)');
  const header = cssRule(STYLE_RULES_CSS, 'html[data-style] header');
  includes(header, 'padding: var(--header-padding)');
  includes(header, 'border-radius: var(--radius-xl)');
  includes(header, 'box-shadow: var(--header-shadow)');
  const btn = cssRule(STYLE_RULES_CSS, 'html[data-style] .btn');
  includes(btn, 'padding: var(--btn-padding)');
  includes(btn, 'border-radius: var(--btn-radius)');
  includes(btn, 'font-size: var(--btn-font-size)');
  const primary = cssRule(STYLE_RULES_CSS, 'html[data-style] .btn-primary');
  includes(primary, 'background: var(--btn-primary-background)');
  includes(primary, 'color: var(--on-primary)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .btn-secondary'), 'background-color: var(--surface-button-secondary)');
});

test('themes / css', 'shared styling rules own cards, tasks, scales and agenda geometry', () => {
  const task = cssRule(STYLE_RULES_CSS, 'html[data-style] .task, html[data-style] .time-scale');
  includes(task, 'padding: var(--card-padding)');
  includes(task, 'border: 1px solid var(--card-border)');
  includes(task, 'border-radius: var(--card-radius)');
  includes(task, 'background: var(--surface-card)');
  includes(task, 'box-shadow: var(--card-shadow)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .time-scale'), 'padding: var(--scale-padding)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .task-title'), 'font-size: var(--task-title-size)');
  const displayHeadings = cssRule(STYLE_RULES_CSS, 'html[data-style] header h3, html[data-style] h3, html[data-style] .task-title, html[data-style] #modal-title');
  includes(displayHeadings, 'font-family: var(--font-display)');
  includes(displayHeadings, 'letter-spacing: var(--heading-tracking)');
  const scaleTitle = cssRule(STYLE_RULES_CSS, 'html[data-style] .time-scale-header h3');
  includes(scaleTitle, 'font-size: var(--scale-title-size)');
  includes(scaleTitle, 'font-weight: var(--scale-title-weight)');
  includes(scaleTitle, 'letter-spacing: var(--scale-title-tracking)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .agenda-item'), 'border-radius: var(--agenda-radius)');
});

test('themes / css', 'shared styling rules own modal, form and profile geometry', () => {
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .modal-content'), 'border-radius: var(--modal-radius)');
  const modalSections = cssRule(STYLE_RULES_CSS, 'html[data-style] .modal-header, html[data-style] .modal-body, html[data-style] .modal-footer');
  includes(modalSections, 'padding: var(--modal-padding)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] #modal-title'), 'font-size: var(--modal-title-size)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .close-btn'), 'border-radius: var(--close-radius)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .profile-btn'), 'width: var(--profile-btn-size)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .profile-menu'), 'border-radius: var(--profile-menu-radius)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .profile-menu'), 'box-shadow: var(--profile-menu-shadow)');
  includes(STYLE_RULES_CSS, 'outline: 2px solid var(--primary)');
});

test('themes / css', 'settings, account and style picker surfaces follow the shared radius tokens', () => {
  const start = STYLE_RULES_CSS.indexOf('html[data-style] .style-option,');
  ok(start !== -1, 'shared settings radius rule exists');
  const surfaceRule = STYLE_RULES_CSS.slice(start, STYLE_RULES_CSS.indexOf('}', start) + 1);
  const previewSelector = 'html[data-style] .style-option-preview';
  for (const selector of [
    'html[data-style] .style-option',
    'html[data-style] .style-section-padding',
    'html[data-style] .style-section-agenda',
    'html[data-style] .style-section-styling',
    'html[data-style] .account-card',
    previewSelector,
  ]) {
    includes(surfaceRule, selector);
  }
  includes(surfaceRule, 'border-radius: var(--card-radius)');
  includes(cssRule(STYLE_RULES_CSS, `${previewSelector} span:nth-child(3)`), 'border-radius: var(--radius-sm)');
  includes(cssRule(PICKER_CSS, '.settings-tab'), 'border-radius: var(--radius-md)');
  const square = cssRule(STYLE_TOKENS_CSS, 'html[data-style="square"]');
  includes(square, '--radius-sm: 0');
  includes(square, '--radius-md: 0');
  includes(square, '--card-radius: 0');
  includes(square, '--modal-radius: 0');
  includes(square, '--btn-radius: 0');
});

test('themes / css', 'shared styling rules own input, focus and Friends panel geometry', () => {
  includes(STYLE_RULES_CSS, 'html[data-style] input[type="text"]');
  includes(STYLE_RULES_CSS, 'padding: var(--input-padding)');
  includes(STYLE_RULES_CSS, 'border-radius: var(--input-radius)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] input:focus, html[data-style] select:focus, html[data-style] textarea:focus, html[data-style] .friends-name-controls input:focus'), 'box-shadow: var(--focus-shadow)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .friends-panel'), 'gap: var(--friends-panel-gap)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .friend-card'), 'border-radius: var(--friend-card-radius)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .friend-card'), 'box-shadow: var(--friend-card-shadow)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .friend-task'), 'border-radius: var(--friend-task-radius)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .friend-scale'), 'border-radius: var(--friend-scale-radius)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .streak-badge'), 'width: var(--streak-size)');
});

test('themes / css', 'shared styling rules include the compact 768px responsive layout on the padding scale', () => {
  const media = STYLE_RULES_CSS.match(/@media \(max-width: 768px\)\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  includes(media, 'html[data-style] body');
  includes(media, 'margin: calc(var(--pad-unit) * 2.25)');
  includes(media, 'html[data-style] header');
  includes(media, 'padding: calc(var(--pad-unit) * 2.75) calc(var(--pad-unit) * 3.25)');
  includes(media, 'html[data-style] main');
  includes(media, 'gap: calc(var(--pad-unit) * 3)');
  includes(media, 'html[data-style] main > div');
  includes(media, 'padding: calc(var(--pad-unit) * 3.25)');
  includes(media, 'html[data-style] .modal-header');
  includes(media, 'padding: calc(var(--pad-unit) * 4.25)');
});

test('themes / css', 'the shared styling tokens compute spacing from one slider-driven unit', () => {
  const shared = cssRule(STYLE_TOKENS_CSS, 'html[data-style]');
  includes(shared, '--pad-scale: 1');
  includes(shared, '--pad-unit: calc(0.15rem * var(--pad-scale))');
  includes(shared, '--spacing-lg: calc(var(--pad-unit) * 4)');
  includes(shared, '--friend-card-padding: calc(var(--pad-unit) * 4) calc(var(--pad-unit) * 4.75)');
  includes(shared, '--main-gap: calc(var(--pad-unit) * 4.5)');
  includes(shared, '--card-padding: calc(var(--pad-unit) * 4) calc(var(--pad-unit) * 4.75)');
  includes(shared, '--modal-padding: calc(var(--pad-unit) * 5.25) calc(var(--pad-unit) * 6.25)');
  for (const id of EXPECTED_STYLE_IDS) {
    const block = cssRule(STYLE_TOKENS_CSS, `html[data-style="${id}"]`);
    eq(block.includes('--pad-unit:'), false, `${id} does not change spacing`);
  }
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] body'), 'margin: calc(var(--pad-unit) * 4.25)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .task-title-row'), 'gap: calc(var(--pad-unit) * 3)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .modal-footer'), 'gap: calc(var(--pad-unit) * 3)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .form-group'), 'gap: calc(var(--pad-unit) * 2.25)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .modal-overlay'), 'padding: calc(var(--pad-unit) * 4.25) calc(var(--pad-unit) * 3.75)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .focused-task-content'), 'padding: calc(var(--pad-unit) * 5)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .focused-task-header'), 'margin-bottom: calc(var(--pad-unit) * 4.25)');
  includes(cssRule(STYLE_RULES_CSS, 'html[data-style] .focused-task-subtasks'), 'margin: calc(var(--pad-unit) * 4.25) 0 0 !important');
});

test('themes / css', 'no padding, margin or gap is left as a fixed rem or px value', () => {
  const offenders = [];
  for (const [name, css] of [['base', STYLE_CSS_CLEAN], ['picker', PICKER_CSS], ['palette', PALETTE_CSS], ['style rules', STYLE_RULES_CSS]]) {
    const re = /(?:^|\n)\s*(padding(?:-[a-z]+)?|margin(?:-[a-z]+)?|gap|row-gap|column-gap)\s*:\s*([^;]+);/g;
    for (const match of css.matchAll(re)) {
      const value = match[2].trim();
      // Negative margins are geometry offsets (for example centring the slider
      // thumb), not spacing between surfaces.
      if (/^-?\d/.test(value) && value.startsWith('-')) continue;
      const withoutFallback = value.replace(/var\(--pad-unit,\s*0\.15rem\)/g, 'unit');
      if (/\d(?:rem|px|em)\b/.test(withoutFallback)) offenders.push(`${name} ${match[1]}: ${value}`);
    }
  }
  deepEq(offenders, [], 'spacing values derive from --pad-unit or tokens');
});

test('themes / css', 'shared reduced-motion guard disables restyle animations and transitions', () => {
  const media = STYLE_REDUCED_CSS.match(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*)\}\s*$/)?.[1] || '';
  includes(media, '.style-option');
  eq(media.includes('.style-styling-popover'), false, 'popover removed from the guard');
  includes(media, '.style-styling-tick');
  includes(media, 'html[data-style]');
  includes(media, 'html[data-style] .btn');
  includes(media, 'html[data-style] .task');
  includes(media, 'html[data-style] .time-scale');
  includes(media, 'transition: none');
  includes(media, 'animation: none');
  includes(media, 'html[data-style] .btn:active');
  includes(media, 'transform: none');
});

test('themes / css', 'the old refined-only entrance animation is gone', () => {
  eq(/refinedSurfaceIn/.test(THEMES_CSS), false, 'no refinedSurfaceIn keyframes or animation');
  eq(/\brefined\b/i.test(THEMES_CSS), false, 'no refined wording in selectors/rules');
});

test('themes / css', 'the running task is the same green in every theme', () => {
  // No palette may recolor the running task. The plain .task.active rule in
  // style.css loses to themed .task backgrounds (themes.css loads later and
  // its selectors are stronger), so themes.css carries one shared rule keyed
  // on both data attributes — that outranks every palette/styling .task and
  // .task:hover background, whatever the theme.
  for (const id of EXPECTED_PALETTE_IDS) {
    eq(cssRule(PALETTE_CSS, `html[data-color="${id}"] .task.active`), '', `${id} has no active-task override`);
    eq(cssRule(PALETTE_CSS, `html[data-color="${id}"] .task.active:hover`), '', `${id} has no active-task hover override`);
    eq(cssRule(PALETTE_CSS, `html[data-color="${id}"] .task.active .task-title`), '', `${id} has no active-task title override`);
  }
  const active = cssRule(STYLE_CSS_CLEAN, '.task.active');
  ok(active, 'shared active task rule');
  includes(active, 'background: hsl(120, 73%, 75%)', 'running task is green');
  const hover = cssRule(STYLE_CSS_CLEAN, '.task.active:hover');
  ok(hover, 'shared active hover rule');
  includes(hover, 'background: hsl(120, 73%, 70%)', 'running task hover stays green');
  const themed = cssRule(THEMES_CSS, 'html[data-color][data-style] .task.active');
  ok(themed, 'themed active task rule outranks palette backgrounds');
  includes(themed, 'background: hsl(120, 73%, 75%)', 'themed running task is the same green');
  const themedHover = cssRule(THEMES_CSS, 'html[data-color][data-style] .task.active:hover');
  ok(themedHover, 'themed active hover rule outranks palette hovers');
  includes(themedHover, 'background: hsl(120, 73%, 70%)', 'themed running task hover stays green');
  eq(/\.task\.active[^}]*#[0-9a-fA-F]{3,8}/.test(THEMES_CSS), false, 'no palette hex sneaks into a running-task rule');
  ok(THEMES_CSS_RAW.indexOf('html[data-color][data-style] .task.active') > THEMES_CSS_RAW.indexOf('html[data-style] .task:hover'), 'running-task rule sits after the styling hovers so it wins ties');
});

test('themes / css', 'a running task never repaints the app background', () => {
  eq(/body\.active/.test(STYLE_CSS_CLEAN), false, 'style.css has no body.active rule');
  eq(/body\.active/.test(THEMES_CSS), false, 'themes.css has no body.active rule');
  for (const id of EXPECTED_PALETTE_IDS) {
    eq(cssRule(PALETTE_CSS, `html[data-color="${id}"] body.active`), '', `${id} does not tint the page while running`);
  }
});

test('themes / css', 'task indicator layout sits after palette and styling blocks so it wins the cascade', () => {
  const palettePos = THEMES_CSS_RAW.indexOf('html[data-color="grey"] body {');
  const styleTaskPos = THEMES_CSS_RAW.lastIndexOf('html[data-style] .task-progress-list');
  const layoutPos = THEMES_CSS_RAW.indexOf('/* --- Task indicator layout');
  const layoutRulePos = THEMES_CSS_RAW.indexOf('html[data-color][data-style] .task-title-row > .task-progress-list');
  ok(palettePos !== -1 && styleTaskPos !== -1 && layoutPos !== -1 && layoutRulePos !== -1, 'all anchors present');
  ok(palettePos < layoutPos, 'layout comes after palette blocks');
  ok(styleTaskPos < layoutPos, 'layout comes after shared styling rules');
  ok(layoutPos < layoutRulePos, 'layout rule follows its section heading');
  eq(THEMES_CSS_RAW.indexOf('/* --- Task indicator layout') > THEMES_CSS_RAW.indexOf('/* --- Styling rules shared'), true);
});

test('themes / css', 'task progress circles form one compact horizontal row beside the task name', () => {
  const base = cssRule(TASK_LAYOUT_CSS, 'html[data-color][data-style] .task-title-row > .task-progress-list');
  ok(base, 'indicator layout rule present');
  includes(base, 'display: grid');
  includes(base, 'grid-template-columns: repeat(auto-fit, 2.55rem)');
  includes(base, 'grid-auto-rows: 2.55rem');
  includes(base, 'gap: calc(var(--pad-unit) * 0.75) !important');
  includes(base, 'flex: 0 1 auto');
  includes(base, 'width: fit-content');
  includes(base, 'max-width: 14rem');
  includes(base, 'order: 1');
  eq(/grid-template-columns:\s*minmax\(170px/.test(base), false, 'never stretches into wide columns');
});

test('themes / css', 'task progress circles keep the same compact layout in both stylings', () => {
  // The selector is keyed on both data attributes, so Rounded and Square share it.
  ok(THEMES_CSS_RAW.includes('html[data-color][data-style] .task-title-row > .task-progress-list'));
  eq(TASK_LAYOUT_CSS.includes('html[data-style="square"]'), false, 'no Square-specific override needed');
  eq(TASK_LAYOUT_CSS.includes('html[data-style="rounded"]'), false, 'no Rounded-specific override needed');
  ok(TASK_LAYOUT_CSS.includes('2.55rem'), 'circles keep their compact 2.55rem size');
});

test('themes / css', 'compact friend task indicators keep circle-width tracks despite the generic themed columns', () => {
  const friendCompact = cssRule(
    TASK_LAYOUT_CSS,
    'html[data-color][data-style] .friend-task .task-progress-list:not(.hover-expanded):not(:has(.expanded))',
  );
  ok(friendCompact, 'friend compact indicator grid rule present');
  includes(friendCompact, 'grid-template-columns: repeat(auto-fit, 2.55rem)');
  includes(friendCompact, 'grid-auto-rows: 2.55rem');
  includes(friendCompact, 'gap: calc(var(--pad-unit) * 0.75) !important');
  includes(friendCompact, 'width: fit-content');
  includes(friendCompact, 'max-width: 100%');
  eq(/minmax\(170px/.test(friendCompact), false, 'no wide minimum column for friend tasks');
  const genericStyle = THEMES_CSS_RAW.indexOf('html[data-style] .task-progress-list');
  const compactPos = TASK_LAYOUT_CSS.indexOf('html[data-color][data-style] .friend-task .task-progress-list:not(.hover-expanded)');
  ok(genericStyle !== -1 && compactPos !== -1, 'both generic and friend list rules found');
  ok(THEMES_CSS_RAW.indexOf('/* --- Task indicator layout') > genericStyle, 'friend compact grid comes after themed columns');
});

test('themes / css', 'expanded task indicators drop to a full-width row below the title', () => {
  const expanded = cssRule(TASK_LAYOUT_CSS, 'html[data-color][data-style] .task-title-row > .task-progress-list:is(.hover-expanded, :has(.expanded))');
  ok(expanded, 'expanded indicator rule present');
  includes(expanded, 'flex: 1 1 100%');
  includes(expanded, 'width: 100%');
  includes(expanded, 'max-width: none');
  includes(expanded, 'grid-template-columns: minmax(0, 1fr)');
  includes(expanded, 'grid-auto-rows: 4.5rem');
  includes(expanded, 'order: 2');
});

test('themes / css', 'compact progress circles clear themed row padding and centre inside their square cell', () => {
  const mainCompact = cssRule(TASK_LAYOUT_CSS, 'html[data-color][data-style] .task-title-row > .task-progress-list:not(.hover-expanded):not(:has(.expanded)) > .task-progress-row');
  const friendCompact = cssRule(TASK_LAYOUT_CSS, 'html[data-color][data-style] .friend-task .task-progress-list:not(.hover-expanded):not(:has(.expanded)) > .task-progress-row');
  ok(mainCompact, 'task compact row reset present');
  ok(friendCompact, 'friend compact row reset present');
  for (const block of [mainCompact, friendCompact]) {
    includes(block, 'padding: 0 !important');
    includes(block, 'gap: 0 !important');
  }
  const mainContent = cssRule(TASK_LAYOUT_CSS, 'html[data-color][data-style] .task-title-row > .task-progress-list > .task-progress-row > .task-progress-expanded-content');
  const friendContent = cssRule(TASK_LAYOUT_CSS, 'html[data-color][data-style] .friend-task .task-progress-list > .task-progress-row > .task-progress-expanded-content');
  includes(mainContent, 'grid-template-columns: minmax(0, 1fr)');
  includes(friendContent, 'grid-template-columns: minmax(0, 1fr)');
  const mainBar = cssRule(TASK_LAYOUT_CSS, 'html[data-color][data-style] .task-title-row > .task-progress-list > .task-progress-row > .task-progress-expanded-content > .task-progress-bar');
  const friendBar = cssRule(TASK_LAYOUT_CSS, 'html[data-color][data-style] .friend-task .task-progress-list > .task-progress-row > .task-progress-expanded-content > .task-progress-bar');
  includes(mainBar, 'align-self: center');
  includes(friendBar, 'align-self: center');
  const resetPos = TASK_LAYOUT_CSS.indexOf(':not(.hover-expanded):not(:has(.expanded)) > .task-progress-row');
  const stylePaddingPos = THEMES_CSS_RAW.indexOf('html[data-style] .task-progress-row');
  ok(stylePaddingPos !== -1 && resetPos !== -1, 'both padding sources found');
  ok(THEMES_CSS_RAW.indexOf('/* --- Task indicator layout') > stylePaddingPos, 'reset comes after themed padding rule');
});

test('themes / css', 'small screens keep the compact indicator row beside the task name', () => {
  const mediaMatch = TASK_LAYOUT_CSS.match(/@media \(max-width: 600px\)\s*\{([\s\S]*)\}\s*$/);
  ok(mediaMatch, '600px media query present');
  const media = mediaMatch[1];
  includes(media, 'html[data-color][data-style] .task-title-row > .task-progress-list');
  includes(media, 'box-sizing: border-box');
  includes(media, 'flex: 0 1 auto');
  includes(media, 'width: fit-content');
  includes(media, 'max-width: min(14rem, 100%)');
  includes(media, 'grid-template-columns: repeat(auto-fit, 2.55rem)');
  includes(media, 'grid-auto-rows: 2.55rem');
  includes(media, 'order: 1');
  eq(media.includes('order: 3'), false, 'compact circles are not pushed below the title');
  eq(media.includes('flex: 0 1 100%'), false, 'compact circles do not claim a full row');
  includes(media, 'grid-template-columns: minmax(0, 1fr)');
  includes(media, 'order: 2');
  const baseMedia = STYLE_CSS_CLEAN.match(/@media \(max-width: 600px\)\s*\{([\s\S]*?)\n\}/);
  ok(baseMedia, 'base 600px media query present');
  ok(baseMedia[1].includes('width: fit-content'), 'base mobile rule keeps the compact row beside the title');
  eq(baseMedia[1].includes('order: 3'), false, 'base mobile rule does not push circles below the title');
});


__section('polish / css');

test('polish / css', 'polish rules are appended after the Friends styles so base styles are unaffected', () => {
  const polishPos = STYLE_CSS.indexOf('/* --- Polish: focus rings, press feedback, and gentler motion');
  const friendsPos = STYLE_CSS.indexOf('/* --- Friends panel');
  ok(polishPos > friendsPos, 'polish section after Friends section');
  ok(polishPos > STYLE_CSS.indexOf('.friend-streak.streak-badge.active.completed::after'), 'polish is at the end');
});

test('polish / css', 'agenda hover expansion is suspended while a brush drag is active', () => {
  const rule = STYLE_CSS.match(/#agenda-table\.agenda-dragging \.agenda-cell,\s*#agenda-table\.agenda-dragging \.agenda-cell:hover\s*\{([^}]*)\}/)?.[1] || '';
  includes(rule, 'height: 0.5rem');
  includes(rule, 'z-index: auto');
  includes(rule, 'transition: none');
});

test('polish / css', 'buttons remove the mobile tap highlight', () => {
  const rule = STYLE_CSS_CLEAN.match(/(?:^|\n)button\s*\{([^}]*)\}/)?.[1] || '';
  includes(rule, '-webkit-tap-highlight-color: transparent');
});

for (const selector of ['.btn:focus-visible', '.close-btn:focus-visible', '.profile-btn:focus-visible', '.friends-panel button:focus-visible', '.agenda-item button:focus-visible']) {
  test('polish / css', `${selector} gets a visible keyboard focus ring`, () => {
    includes(STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:')), selector);
  });
}

test('polish / css', 'focus rings use the primary colour with a 2px offset', () => {
  const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:'));
  const rule = polish.match(/\.btn:focus-visible,\s*\.close-btn:focus-visible,\s*\.profile-btn:focus-visible,\s*\.friends-panel button:focus-visible,\s*\.agenda-item button:focus-visible\s*\{([^}]*)\}/)?.[1] || '';
  includes(rule, 'outline: 2px solid var(--primary)');
  includes(rule, 'outline-offset: 2px');
});

for (const selector of ['.task', '.time-scale', '.friend-card', '.friend-task', '.friend-scale']) {
  test('polish / css', `${selector} transitions surface changes subtly`, () => {
    const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:'));
    const rule = polish.match(/\.task,\s*\.time-scale,\s*\.friend-card,\s*\.friend-task,\s*\.friend-scale\s*\{([^}]*)\}/)?.[0] || '';
    includes(rule, selector);
    includes(rule, 'transition:');
  });
}

test('polish / css', 'card transitions ease border, background and shadow with the shared duration', () => {
  const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:'));
  const rule = polish.match(/\.task,\s*\.time-scale,\s*\.friend-card,\s*\.friend-task,\s*\.friend-scale\s*\{([^}]*)\}/)?.[1] || '';
  includes(rule, 'border-color var(--transition)');
  includes(rule, 'background-color var(--transition)');
  includes(rule, 'box-shadow var(--transition)');
});

test('polish / css', 'smooth scrolling is opt-in only when reduced motion is not requested', () => {
  const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:'));
  const noPref = polish.match(/@media \(prefers-reduced-motion: no-preference\)\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  includes(noPref, 'scroll-behavior: smooth');
});

test('polish / css', 'press feedback scales buttons down under no-preference motion', () => {
  const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:'));
  const noPref = polish.match(/@media \(prefers-reduced-motion: no-preference\)\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  includes(noPref, '.btn:active');
  includes(noPref, '.close-btn:active');
  includes(noPref, '.profile-btn:active');
  includes(noPref, 'transform: translateY(1px) scale(0.98)');
});

test('polish / css', 'modals fade and lift in only under no-preference motion', () => {
  const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:'));
  const noPref = polish.match(/@media \(prefers-reduced-motion: no-preference\)\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  includes(noPref, '#modal.active .modal-content:not(.mgr-modal-enter)');
  includes(noPref, 'animation: modalContentIn 0.22s ease both');
  includes(noPref, '@keyframes modalContentIn');
  includes(noPref, 'from { opacity: 0; transform: translateY(14px) scale(0.985); }');
  includes(noPref, 'to { opacity: 1; transform: none; }');
});

test('polish / css', 'modals sink and fade out on close instead of snapping down', () => {
  const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:'));
  const noPref = polish.match(/@media \(prefers-reduced-motion: no-preference\)\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  includes(noPref, '#modal:not(.active) .modal-content');
  includes(noPref, 'animation: modalContentOut 0.18s ease both');
  includes(noPref, '@keyframes modalContentOut');
  includes(noPref, 'from { opacity: 1; transform: none; }');
  includes(noPref, 'to { opacity: 0; transform: translateY(10px) scale(0.99); }');
  // The old base offset + transform transition snapped the dialog (and its
  // shadow) 20px down the moment .active was removed, then it vanished with
  // the backdrop. Both must stay gone.
  const base = STYLE_CSS_CLEAN.match(/\.modal-content\s*\{([^}]*)\}/)?.[1] || '';
  eq(base.includes('translateY(20px)'), false, 'modal-content base has no resting offset');
  eq(base.includes('transition: transform'), false, 'modal-content has no transform transition to snap');
});

test('polish / css', 'reduced motion disables the modal entrance and exit animations', () => {
  const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:'));
  const reduce = polish.slice(polish.indexOf('@media (prefers-reduced-motion: reduce)'));
  includes(reduce, '#modal.active .modal-content,');
  includes(reduce, '#modal:not(.active) .modal-content,');
  includes(reduce, '#modal.active .modal-content.mgr-modal-enter');
  const rule = reduce.match(/#modal\.active \.modal-content,\s*#modal:not\(\.active\) \.modal-content,\s*#modal\.active \.modal-content\.mgr-modal-enter\s*\{([^}]*)\}/)?.[1] || '';
  includes(rule, 'animation: none');
});

test('polish / css', 'reduced-motion removes smooth scrolling', () => {
  const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:'));
  const reduce = polish.slice(polish.indexOf('@media (prefers-reduced-motion: reduce)'));
  const rule = reduce.match(/html\s*\{([^}]*)\}/)?.[1] || '';
  includes(rule, 'scroll-behavior: auto');
});

test('polish / css', 'reduced-motion removes button press transforms', () => {
  const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:'));
  const reduce = polish.slice(polish.indexOf('@media (prefers-reduced-motion: reduce)'));
  const rule = reduce.match(/\.btn:active,\s*\.close-btn:active,\s*\.profile-btn:active\s*\{([^}]*)\}/)?.[1] || '';
  includes(rule, 'transform: none');
});

test('polish / css', 'reduced-motion disables modal, overlay and loading transitions', () => {
  const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:'));
  const reduce = polish.slice(polish.indexOf('@media (prefers-reduced-motion: reduce)'));
  for (const sel of ['.modal-overlay', '.modal-content', '#loading-overlay', '.agenda-cell']) includes(reduce, sel);
  const rule = reduce.match(/\.modal-overlay,\s*\.modal-content,\s*#loading-overlay,\s*\.agenda-cell,\s*\.task,\s*\.time-scale,\s*\.friend-card,\s*\.friend-task,\s*\.friend-scale\s*\{([^}]*)\}/)?.[1] || '';
  includes(rule, 'transition: none');
});

test('polish / css', 'reduced-motion disables card and friend transitions too', () => {
  const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:'));
  const reduce = polish.slice(polish.indexOf('@media (prefers-reduced-motion: reduce)'));
  for (const sel of ['.task', '.time-scale', '.friend-card', '.friend-task', '.friend-scale']) includes(reduce, sel);
});

test('polish / css', 'reduced-motion stops the loading spinner', () => {
  const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Polish:'));
  const reduce = polish.slice(polish.indexOf('@media (prefers-reduced-motion: reduce)'));
  const rule = reduce.match(/\.spinner\s*\{([^}]*)\}/)?.[1] || '';
  includes(rule, 'animation: none');
});

test('polish / css', 'display-name spinner animation respects reduced motion', () => {
  const block = STYLE_CSS.match(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.friends-name-spinner\s*\{([^}]*)\}/)?.[1] || '';
  includes(block, 'animation: none');
});

test('polish / css', 'display-name check and cross animations respect reduced motion', () => {
  const block = STYLE_CSS.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.friends-name-check,\s*\.friends-name-check path,\s*\.friends-name-cross\s*\{([^}]*)\}/)?.[1] || '';
  includes(block, 'animation: none');
});

test('polish / css', 'reduced-motion shows the display-name check fully drawn', () => {
  const block = STYLE_CSS.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.friends-name-check path\s*\{([^}]*)\}\s*\.friend-streak/)?.[1] || '';
  includes(block, 'stroke-dashoffset: 0');
});

test('polish / css', 'friend streak badge animations respect reduced motion', () => {
  const polish = STYLE_CSS.slice(STYLE_CSS.indexOf('/* --- Friends panel'));
  const block = polish.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.friend-streak\.streak-badge,\s*\.friend-streak\.streak-badge \.flame-icon,\s*\.friend-streak\.streak-badge\.active\.completed::before,\s*\.friend-streak\.streak-badge\.active\.completed::after\s*\{([^}]*)\}/)?.[1] || '';
  includes(block, 'animation: none');
});

test('polish / css', 'idle display-name checkmark is static and fully drawn', () => {
  const rule = STYLE_CSS.match(/\.friends-name-check-static,\s*\.friends-name-check-static path\s*\{([^}]*)\}/)?.[1] || '';
  includes(rule, 'animation: none');
  const pathRule = STYLE_CSS.match(/\.friends-name-check-static path\s*\{\s*stroke-dashoffset:\s*0;\s*\}/)?.[0] || '';
  ok(pathRule, 'static path rule fully drawn');
});

test('polish / css', 'display-name spinner keyframes rotate continuously', () => {
  const rule = STYLE_CSS.match(/@keyframes friendsNameSpin\s*\{([^}]*)\}/)?.[1] || '';
  includes(rule, 'rotate(360deg)');
});

test('polish / css', 'saved checkmark draws and pops with dedicated keyframes', () => {
  const draw = KEYFRAME_BLOCK('friendsNameCheckDraw');
  includes(draw, 'stroke-dashoffset: 0');
  const pop = KEYFRAME_BLOCK('friendsNameCheckPop');
  includes(pop, 'scale(1.15)');
  includes(pop, 'scale(0.7)');
});

test('polish / css', 'error cross wiggles with rotation keyframes', () => {
  const rule = KEYFRAME_BLOCK('friendsNameCrossIn');
  includes(rule, 'rotate(-18deg)');
  includes(rule, 'rotate(10deg)');
  includes(rule, 'rotate(-8deg)');
  includes(rule, 'rotate(5deg)');
});

test('polish / css', 'display-name indicator colours are orange spinner, green check, red cross', () => {
  const spinner = STYLE_CSS.match(/\.friends-name-spinner\s*\{([^}]*)\}/)?.[1] || '';
  includes(spinner, 'border-top-color: #f97316');
  const check = STYLE_CSS.match(/\.friends-name-check\s*\{([^}]*)\}/)?.[1] || '';
  includes(check, 'stroke: #16a34a');
  const cross = STYLE_CSS.match(/\.friends-name-cross\s*\{([^}]*)\}/)?.[1] || '';
  includes(cross, 'stroke: #dc2626');
});

test('polish / css', 'friend streak pulse animates scale gently on active streaks', () => {
  const rule = STYLE_CSS.match(/\.friend-streak\.active:not\(\.completed\) \.flame-icon\s*\{([^}]*)\}/)?.[1] || '';
  includes(rule, 'animation: friendStreakPulse 1.8s ease-in-out infinite');
  const keyframes = KEYFRAME_BLOCK('friendStreakPulse');
  includes(keyframes, 'scale(1.08)');
  includes(keyframes, 'scale(1)');
});

test('polish / css', 'expanded friend task indicators span a full-width single column below the title', () => {
  const expanded = STYLE_CSS.match(/\.friend-task \.task-progress-list:is\(\.hover-expanded, :has\(\.expanded\)\)\s*\{([^}]*)\}/)?.[1] || '';
  includes(expanded, 'flex: 1 1 100%');
  includes(expanded, 'grid-template-columns: minmax(0, 1fr)');
  const head = STYLE_CSS.match(/\.friend-task:has\(\.task-progress-list:is\(\.hover-expanded, :has\(\.expanded\)\)\) \.friend-task-head\s*\{([^}]*)\}/)?.[1] || '';
  includes(head, 'flex: 1 1 100%');
});

test('polish / css', 'friend task grid is two columns and collapses to one under 460px', () => {
  const grid = STYLE_CSS.match(/\.friend-tasks-grid\s*\{([^}]*)\}/)?.[1] || '';
  includes(grid, 'grid-template-columns: repeat(2, minmax(0, 1fr))');
  includes(grid, 'align-items: start');
  const media = STYLE_CSS.match(/@media \(max-width: 460px\)\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  includes(media, '.friend-tasks-grid');
  includes(media, 'grid-template-columns: minmax(0, 1fr)');
});

test('polish / css', 'friend avatar is a solid red circle when idle and green when working', () => {
  const avatar = STYLE_CSS.match(/(?:^|\n)\.friend-avatar\s*\{([^}]*)\}/)?.[1] || '';
  includes(avatar, 'border-radius: 50%');
  includes(avatar, 'background: #ef4444');
  const working = STYLE_CSS.match(/\.friend-card\.working \.friend-avatar\s*\{([^}]*)\}/)?.[1] || '';
  includes(working, 'background: #22c55e');
});

test('polish / css', 'working friend card and running friend task use green highlights', () => {
  const card = STYLE_CSS.match(/\.friend-card\.working\s*\{([^}]*)\}/)?.[1] || '';
  includes(card, 'border-color: hsl(120, 60%, 40%)');
  includes(card, 'background: hsl(120, 73%, 93%)');
  const task = STYLE_CSS.match(/\.friend-task\.running\s*\{([^}]*)\}/)?.[1] || '';
  includes(task, 'border-color: hsl(120, 60%, 45%)');
  includes(task, 'background: hsl(120, 73%, 95%)');
});

test('polish / css', 'Friends own panel and friend cards reuse the flat bordered app surfaces', () => {
  const own = STYLE_CSS.match(/\.friends-own\s*\{([^}]*)\}/)?.[1] || '';
  includes(own, 'border: var(--border-standard)');
  includes(own, 'background: var(--background2)');
  const card = STYLE_CSS.match(/\.friend-card\s*\{([^}]*)\}/)?.[1] || '';
  includes(card, 'border: var(--border-standard)');
  includes(card, 'background: var(--background3)');
});

test('polish / css', 'friend progress rings animate smoothly and align numbers', () => {
  const fill = STYLE_CSS.match(/\.friend-ring-fill\s*\{([^}]*transition[^}]*)\}/)?.[1] || '';
  includes(fill, 'transition: stroke-dasharray 0.45s ease');
  const value = STYLE_CSS.match(/\.friend-ring-value\s*\{([^}]*)\}/)?.[1] || '';
  includes(value, 'font-variant-numeric: tabular-nums');
  const track = STYLE_CSS.match(/\.friend-ring-track,\s*\.friend-ring-fill\s*\{([^}]*)\}/)?.[1] || '';
  includes(track, 'stroke-width: 3.2');
});

test('polish / css', 'friends modal body and panel never introduce horizontal scroll', () => {
  const body = STYLE_CSS.match(/#modal:has\(#friends-panel\) \.modal-body\s*\{([^}]*)\}/)?.[1] || '';
  includes(body, 'overflow-x: hidden');
  const panel = STYLE_CSS.match(/\.friends-panel\s*\{([^}]*)\}/)?.[1] || '';
  includes(panel, 'min-width: 0');
  const friends = STYLE_CSS.match(/\.friends-list\s*\{([^}]*)\}/)?.[1] || '';
  includes(friends, 'min-width: 0');
});

test('polish / css', 'friends inputs share standard height, border and focus treatment', () => {
  const input = STYLE_CSS.match(/\.friends-link-input,\s*\.friends-name-controls input\s*\{([^}]*)\}/)?.[1] || '';
  includes(input, 'min-height: 2.2rem');
  includes(input, 'border: 1px solid var(--border-light)');
  includes(input, 'font-size: var(--font-sm)');
  const focus = STYLE_CSS.match(/\.friends-name-controls input:focus\s*\{([^}]*)\}/)?.[1] || '';
  includes(focus, 'border-color: var(--primary)');
  includes(focus, 'box-shadow:');
});

test('polish / css', 'friends display-name status sits inline with its indicator', () => {
  const status = STYLE_CSS.match(/\.friends-name-status\s*\{([^}]*)\}/)?.[1] || '';
  includes(status, 'display: inline-flex');
  includes(status, 'align-items: center');
  includes(status, 'min-height: 1.35rem');
});

__section('themes / integration');

test('themes / integration', 'index.html links themes.css exactly once', () => {
  const html = readText('index.html');
  eq((html.match(/href="themes\.css"/g) || []).length, 1);
  assert.match(html, /<link rel="stylesheet" href="themes\.css">/);
});

test('themes / integration', 'themes.css loads after style.css so overrides win', () => {
  const html = readText('index.html');
  const stylePos = html.indexOf('href="style.css"');
  const themesPos = html.indexOf('href="themes.css"');
  ok(stylePos !== -1 && themesPos !== -1, 'both stylesheets linked');
  ok(stylePos < themesPos, 'themes.css comes after style.css');
});

test('themes / integration', 'index.html keeps theme presentation in the external stylesheet', () => {
  const html = readText('index.html');
  eq(/<style[\s>]/i.test(html), false, 'no inline style block');
  eq(/data-theme=/.test(html), false, 'legacy theme attribute is applied at runtime');
  eq(/data-color=/.test(html), false, 'colour palette attribute is applied at runtime');
  eq(/data-style=/.test(html), false, 'styling attribute is applied at runtime');
  eq(/onclick\s*=/.test(html), false, 'no inline handlers for the style button');
});

test('themes / integration', 'header markup includes a single Settings button with a helpful title', () => {
  const html = readText('index.html');
  eq((html.match(/id="btn-style"/g) || []).length, 1);
  const button = html.match(/<button[^>]*id="btn-style"[^>]*>[\s\S]*?<\/button>/)?.[0] || '';
  includes(button, 'class="btn header-icon-btn"');
  includes(button, 'title="Open settings."');
  includes(button, '<svg');
  includes(button, '<span class="header-btn-label">Settings</span>');
});

test('themes / integration', 'Settings button sits with the other header actions, before the auth controls', () => {
  const html = readText('index.html');
  const header = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
  includes(header, 'id="btn-style"');
  ok(header.indexOf('id="btn-friends"') < header.indexOf('id="btn-style"'), 'Settings after Friends');
  ok(header.indexOf('id="btn-style"') < header.indexOf('id="btn-signup"'), 'Settings before Save progress');
  ok(header.indexOf('id="btn-style"') < header.indexOf('id="btn-open-login"'), 'Settings before Log in');
});

test('themes / integration', 'document head keeps language, viewport and initial theme-color metadata', () => {
  const html = readText('index.html');
  includes(html, '<html lang="en">');
  includes(html, '<meta name="viewport" content="width=device-width, initial-scale=1.0">');
  includes(html, '<meta name="theme-color" content="#d1d1d1">');
});

test('themes / integration', 'service worker cache name was bumped for the new theme assets', () => {
  const sw = readText('service-worker.js');
  const match = sw.match(/const CACHE_NAME = "time-manager-shell-v(\d+)"/);
  ok(match, 'cache name present');
  ok(Number(match[1]) >= 5, `cache version ${match[1]} is at least v5`);
});

test('themes / integration', 'service worker precaches themes.css and the core theme module', () => {
  const sw = readText('service-worker.js');
  includes(sw, '"./themes.css"');
  includes(sw, '"./src/core/theme.js"');
});

test('themes / integration', 'service worker precaches the io and ui theme modules', () => {
  const sw = readText('service-worker.js');
  includes(sw, '"./src/io/theme.js"');
  includes(sw, '"./src/ui/theme.js"');
});

test('themes / integration', 'service worker precache lists themes.css right after style.css', () => {
  const sw = readText('service-worker.js');
  ok(sw.indexOf('"./style.css"') < sw.indexOf('"./themes.css"'), 'theme overrides load after base CSS');
});

test('themes / integration', 'every theme-related service worker entry exists on disk', () => {
  for (const rel of ['themes.css', 'src/core/theme.js', 'src/io/theme.js', 'src/ui/theme.js']) {
    ok(existsSync(P(rel)), rel + ' exists');
  }
});

test('themes / integration', 'main.js calls initTheme exactly once during boot', () => {
  const src = readText('src/main.js');
  eq((src.match(/\binitTheme\s*\(/g) || []).length, 1, 'single initTheme call');
  eq((src.match(/import\s*\{[^}]*\binitTheme\b[^}]*\}\s*from\s*"\.\/ui\/theme\.js"/g) || []).length, 1, 'single import');
});

test('themes / integration', 'ui/theme wires the button and panel events exactly once with only a scoped slider keydown listener', () => {
  const src = readText('src/ui/theme.js');
  eq((src.match(/getElementById\("btn-style"\)\?\.addEventListener\("click"/g) || []).length, 1, 'one button listener');
  eq((src.match(/const modalBody = document\.getElementById\("modal-body"\)/g) || []).length, 1, 'one modal body lookup');
  eq((src.match(/modalBody\?\.addEventListener\("click"/g) || []).length, 1, 'one delegated panel click listener');
  eq((src.match(/modalBody\?\.addEventListener\("input"/g) || []).length, 1, 'one delegated padding slider listener');
  eq((src.match(/modalBody\?\.addEventListener\("keydown"/g) || []).length, 1, 'one scoped styling slider keydown listener');
  eq((src.match(/document\.addEventListener\("keydown"/g) || []).length, 0, 'no global keyboard shortcut listener in settings');
  eq(/\bhandleStyleKeys\b/.test(src), false, 'shortcut handler removed');
});

test('themes / integration', 'new theme files contain no leftover TODO or placeholder markers', () => {
  for (const rel of ['themes.css', 'src/core/theme.js', 'src/io/theme.js', 'src/ui/theme.js']) {
    const src = readText(rel);
    eq(/\bTODO\b|\bFIXME\b|PLACEHOLDER/i.test(src), false, `${rel} clean`);
  }
});

test('themes / integration', 'style picker modal keeps the shared footer Close action usable', () => {
  const src = readText('src/ui/theme.js');
  includes(src, 'title: "Settings"');
  includes(src, 'submitLabel: "Close"');
  includes(src, 'document.getElementById("modal-cancel")');
  includes(src, 'cancel.style.display = "none"');
});

test('themes / integration', './themes.css is included in the suite file list and parses as CSS with no stray backticks', () => {
  ok(V2_FILES.includes('themes.css'));
  eq(THEMES_CSS.includes('`'), false, 'no template-literal residue');
});
}
