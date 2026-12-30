// Test + performance suite for Time Manager (perf.html).
//
// ONE suite: the full app test suite (tests/v2/test-body.mjs) runs in a
// dedicated Web Worker (tests/v2/browser-test-worker.mjs) — the harness
// redefines realm globals, which is impossible on this page but trivial in
// a worker — and every test is TIMED as it runs. Each test repeats up to
// the configured repetition count, so its row reports a real
// median/p95/min instead of one noisy wall-clock reading: anything you
// can test, you can time; anything you can time, you can test.
//
// Runs are the unit of comparison: each run records every test's samples
// plus pass/fail, persists under this page's own storage key, and can be
// stacked (Average of selected) to cancel machine noise or compared
// pairwise (A vs B). The user's real app data is never touched.


const STORAGE_KEY = "time-manager:perf-runs:v1";
const $ = (id) => document.getElementById(id);

function stats(samples) {
  if (!samples.length) return { n: 0, median: null, p95: null, min: null, max: null, mean: null, sd: null, cv: 0, samples: [] };
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const p95 = sorted[Math.min(n - 1, Math.ceil(0.95 * n) - 1)];
  const mean = samples.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(samples.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  return { n, median, p95, min: sorted[0], max: sorted[n - 1], mean, sd, cv: mean ? sd / mean : 0, samples };
}

// ---------- persistence / rendering ----------

function loadRuns() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; } catch { return []; }
}
function saveRuns(runs) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(runs.slice(-30))); } catch {}
}
let runs = loadRuns();
let averageRun = null; // computed, not persisted

const fmt = (v, d = 1) => (v == null || Number.isNaN(v) ? "—" : Number(v).toFixed(d));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function badgeFor(median) {
  if (median == null) return '<span class="badge b-dim">n/a</span>';
  if (median <= 50) return '<span class="badge b-good">fast</span>';
  if (median <= 500) return '<span class="badge b-warn">slowish</span>';
  return '<span class="badge b-bad">slow</span>';
}

// One tab per run (plus a "Live" tab while a run streams in, and an
// "Average" tab once runs are averaged). Exactly one table is rendered —
// the active tab's — so a run never appears twice on the page.
let activeTab = "latest"; // "latest" | run id | "average" | "live"
function allRuns() { return [...runs, ...(averageRun ? [averageRun] : [])]; }
function resolveActiveTab() {
  // "live" only while the worker is actually running. If a run failed/timed
  // out without the appTestRunning flag clearing, don't strand the page on
  // a Live tab that will never update.
  if (appTestRunning) return "live";
  if (activeTab === "live") activeTab = "latest";
  const list = allRuns();
  if (activeTab === "compare") {
    return list.length >= 2 ? "compare" : (list.length ? list[list.length - 1].id : "latest");
  }
  if (activeTab === "average" && averageRun) return "average";
  if (activeTab !== "latest" && activeTab !== "average" && list.some((r) => r.id === activeTab)) return activeTab;
  return list.length ? list[list.length - 1].id : "latest";
}
function runTime(r) { return r?.tests ? new Date(r.at).getTime() : 0; }

function renderRunsTable() {
  const tabsEl = $("run-tabs");
  const body = $("runs-body");
  const list = allRuns();
  if (!list.length && !appTestRunning) {
    tabsEl.innerHTML = "";
    body.innerHTML = `<p class="hint">No runs yet — click “Run suite” and the results land here, one tab per run.</p>`;
    refreshCompareOptions();
    return;
  }
  const active = resolveActiveTab();
  // --- tabs ---
  let tabs = "";
  if (appTestRunning) tabs += `<button class="run-tab${active === "live" ? " active" : ""}" data-tab="live" role="tab">● Live</button>`;
  for (const run of list) {
    const label = run.isAverage ? `Average of ${run.of} runs` : (run.label || new Date(run.at).toLocaleTimeString());
    const when = run.isAverage ? "" : ` · ${new Date(run.at).toLocaleTimeString()}`;
    const summary = run.tests
      ? ` · ${run.tests.passed}/${run.tests.total} passed`
      : "";
    tabs += `<button class="run-tab${run.isAverage ? " avg-tab" : ""}${active === run.id ? " active" : ""}" data-tab="${esc(run.id)}" role="tab">${esc(label)}${esc(when)}${esc(summary)}</button>`;
  }
  if (list.length >= 2) tabs += `<button class="run-tab${active === "compare" ? " active" : ""}" data-tab="compare" role="tab">⇄ Compare</button>`;
  tabsEl.innerHTML = tabs;
  tabsEl.querySelectorAll(".run-tab").forEach((b) => {
    b.addEventListener("click", () => { activeTab = b.dataset.tab; renderRunsTable(); });
  });

  // --- body: live streaming table OR the active run's table (never both) ---
  if (active === "live") {
    renderLiveInto(body);
    return;
  }
  if (active === "compare") {
    renderComparisonInto(body);
    return;
  }
  const run = list.find((r) => r.id === active) || list[list.length - 1];
  if (!run) { body.innerHTML = ""; return; }
  const filter = $("app-tests-filter")?.value || "all";
  const rows = run.results.filter((r) => {
    if (filter === "fail") return r.testStatus === "fail";
    if (filter === "pass") return r.testStatus === "pass";
    return true;
  });
  const shown = filter === "slow" ? [...rows].sort((a, b) => (b.median ?? 0) - (a.median ?? 0)) : rows;
  const staticNote = run.staticCount ? ` · ${run.staticCount} static completeness checks not timed` : "";
  let html = `<p class="hint" style="margin:0 0 8px">${esc(run.isAverage ? `Average of ${run.of} runs` : (run.label || ""))} · ${run.samples} samples/test · ${esc(new Date(run.at).toLocaleString())}${run.tests ? ` · <span style="color:${run.tests.failed ? "var(--bad)" : "var(--good)"}">${run.tests.passed}/${run.tests.total} tests passed</span>` : ""}${esc(staticNote)}</p>`;
  html += `<div class="scrollx"><table><tr><th></th><th style="text-align:left">Test</th><th class="num">median ms</th><th class="num">p95 ms</th><th class="num">min ms</th><th class="num">σ</th><th class="num">reps timed</th><th></th><th style="min-width:160px">median (log scale)</th></tr>`;
  for (const r of shown) {
    if (r.outcome === "skipped" || r.outcome === "error") {
      const why = r.outcome === "error" ? esc(r.error || "error") : esc(r.skipReason || "skipped");
      html += `<tr>
        <td>${run.isAverage ? "" : `<input type="checkbox" class="run-pick" data-run="${run.id}" checked>`}</td>
        <td style="text-align:left;white-space:normal">${esc(r.name)}</td>
        <td colspan="5" class="hint">${r.outcome === "error" ? "error: " : "skipped: "}${why}</td>
        <td><span class="badge ${r.outcome === "error" ? "b-bad" : "b-dim"}">${r.outcome}</span></td>
        <td></td>
      </tr>`;
      continue;
    }
    const w = Math.max(2, Math.min(100, (Math.log10((r.median ?? 0) + 1) / Math.log10(1001)) * 100));
    html += `<tr>
      <td>${run.isAverage ? "" : `<input type="checkbox" class="run-pick" data-run="${run.id}" checked>`}</td>
      <td style="text-align:left;white-space:normal">${esc(r.name)}${r.error ? `<div class="mono" style="white-space:pre-wrap;color:var(--bad)">${esc(r.error)}</div>` : ""}</td>
      <td class="num">${fmt(r.median)}</td>
      <td class="num">${fmt(r.p95)}</td>
      <td class="num">${fmt(r.min)}</td>
      <td class="num">${fmt(r.sd)}</td>
      <td class="num">${r.samples?.length ?? "—"}</td>
      <td>${r.testStatus === "pass"
          ? '<span class="badge b-good">✓ test</span>'
          : '<span class="badge b-bad">✗ test</span>'}</td>
      <td><div class="barwrap"><div class="bar${run.isAverage ? " avg" : ""}" style="width:${w}%${r.testStatus === "fail" ? ";background:var(--bad)" : ""}"></div></div></td>
    </tr>`;
  }
  html += `</table></div>`;
  if (!shown.length) html += `<p class="hint">Nothing matches this filter in this run.</p>`;
  body.innerHTML = html;
  body.querySelectorAll(".run-pick").forEach((c) => {
    c.checked = runPicked.has(c.dataset.run) || !runPicked.__init;
    c.addEventListener("change", () => {
      for (const box of body.querySelectorAll(`.run-pick[data-run="${c.dataset.run}"]`)) box.checked = c.checked;
      if (c.checked) runPicked.add(c.dataset.run); else runPicked.delete(c.dataset.run);
      runPicked.__init = new Set(runPicked);
      refreshCompareOptions();
    });
  });
  if (!runPicked.__init) {
    runPicked.__init = new Set(runs.map((r) => r.id));
    for (const id of runPicked.__init) runPicked.add(id);
  }
  refreshCompareOptions();
}

function averageRuns(selected) {
  if (selected.length < 2) { $("avg-note").textContent = "Select at least 2 runs to average."; return; }
  // Every run times the same tests, so any runs can be averaged together.
  const ids = [...new Set(selected.flatMap((r) => r.results.map((x) => x.id)))];
  const results = ids.map((id) => {
    const samples = selected.flatMap((r) => r.results.find((x) => x.id === id)?.samples || []);
    const name = selected.flatMap((r) => r.results).find((x) => x.id === id)?.name || id;
    const layouts = selected.map((r) => r.results.find((x) => x.id === id)?.layouts).filter((v) => v != null);
    // Skipped/error rows have no samples: propagate the outcome instead of
    // crashing stats() on an empty array.
    if (!samples.length) {
      const any = selected.map((r) => r.results.find((x) => x.id === id)).find(Boolean);
      return { id, name, outcome: any?.outcome || "skipped", skipReason: any?.skipReason, error: any?.error, median: null, p95: null, min: null, sd: null, layouts: null, longTasksDuring: 0, samples: [] };
    }
    return { id, name, group: selected.flatMap((r) => r.results).find((x) => x.id === id)?.group, testStatus: selected.map((r) => r.results.find((x) => x.id === id)?.testStatus).find((s) => s === "fail") ? "fail" : "pass", error: selected.map((r) => r.results.find((x) => x.id === id)?.error).find(Boolean) || null, ...stats(samples), layouts: null, longTasksDuring: 0, outcome: "ok" };
  });
  averageRun = {
    id: "average", isAverage: true, of: selected.length,
    at: new Date().toISOString(), samples: selected.reduce((s, r) => s + (r.samples || 0), 0),
    results,
    tests: { passed: results.filter((r) => r.testStatus === "pass").length, failed: results.filter((r) => r.testStatus !== "pass").length, total: results.length },
  };
  $("avg-note").textContent = `Averaging ${selected.length} runs (${samplesTotal(selected)} samples) — see the Average tab.`;
  activeTab = "average";
  renderRunsTable();
  refreshCompareOptions();
}
const samplesTotal = (rs) => rs.reduce((s, r) => s + (r.samples || 0), 0);

function refreshCompareOptions() {
  // The A/B selects now live inside the Compare tab body and are rebuilt by
  // renderComparisonInto on each render; nothing to refresh here any more.
  // (Kept as the single call-site other code already uses after changes.)
}

function deltaCell(a, b) {
  if (a == null || b == null || a === 0) return '<td class="num">—</td>';
  const pct = ((b - a) / a) * 100;
  const cls = Math.abs(pct) < 3 ? "delta-flat" : pct < 0 ? "delta-good" : "delta-bad";
  const arrow = pct < -3 ? "▼" : pct > 3 ? "▲" : "▬";
  return `<td class="num ${cls}">${arrow} ${pct > 0 ? "+" : ""}${fmt(pct, 1)}%</td>`;
}

function renderComparisonInto(body) {
  if (!body) return;
  const all = [...runs, ...(averageRun ? [averageRun] : [])];
  const filter = $("app-tests-filter")?.value || "all";
  const opts = all.map((r) => `<option value="${esc(r.id)}">${esc(r.isAverage ? `Average of ${r.of} runs` : (r.label || new Date(r.at).toLocaleString()))}</option>`).join("");
  const chosenA = body.querySelector("#cmp-a")?.value;
  const chosenB = body.querySelector("#cmp-b")?.value;
  const selA = all.some((r) => r.id === chosenA) ? chosenA : (all[0]?.id || "");
  const selB = all.some((r) => r.id === chosenB) ? chosenB : (all[all.length - 1]?.id || "");
  let html = `<div class="row" style="margin-bottom:10px">
      <label class="field">Baseline (A)<select id="cmp-a">${opts}</select></label>
      <label class="field">Compare (B)<select id="cmp-b">${opts}</select></label>
    </div>`;
  body.innerHTML = html;
  const a = body.querySelector("#cmp-a"), b = body.querySelector("#cmp-b");
  a.value = selA; b.value = selB;
  const draw = () => {
    const A = all.find((r) => r.id === a.value);
    const B = all.find((r) => r.id === b.value);
    let out = "";
    if (!A || !B || A.id === B.id) {
      out = `<p class="hint">Pick two different runs to compare.</p>`;
    } else {
      const ids = [...new Set([...A.results.map((r) => r.id), ...B.results.map((r) => r.id)])];
      const rows = ids.map((id) => [A.results.find((r) => r.id === id), B.results.find((r) => r.id === id)]).filter(([ra, rb]) => {
        if (filter === "fail") return ra?.testStatus === "fail" || rb?.testStatus === "fail";
        if (filter === "pass") return (ra?.testStatus === "pass" || !ra) && (rb?.testStatus === "pass" || !rb);
        return true;
      });
      const shown = filter === "slow" ? [...rows].sort((x, y) => Math.max(y[0]?.median ?? 0, y[1]?.median ?? 0) - Math.max(x[0]?.median ?? 0, x[1]?.median ?? 0)) : rows;
      let table = `<div class="scrollx"><table><tr><th style="text-align:left">Test</th><th class="num">A median</th><th class="num">B median</th><th class="num">Δ median</th><th class="num">A p95</th><th class="num">B p95</th><th class="num">Δ p95</th><th style="min-width:220px">A vs B (median, log)</th></tr>`;
      const maxLog = Math.log10(1001);
      for (const [ra, rb] of shown) {
        const name = (ra || rb)?.name || "";
        const wa = ra ? Math.max(2, (Math.log10((ra.median ?? 0) + 1) / maxLog) * 100) : 0;
        const wb = rb ? Math.max(2, (Math.log10((rb.median ?? 0) + 1) / maxLog) * 100) : 0;
        table += `<tr><td style="text-align:left;white-space:normal">${esc(name)}</td>
          <td class="num">${fmt(ra?.median)}</td><td class="num">${fmt(rb?.median)}</td>${deltaCell(ra?.median, rb?.median)}
          <td class="num">${fmt(ra?.p95)}</td><td class="num">${fmt(rb?.p95)}</td>${deltaCell(ra?.p95, rb?.p95)}
          <td><div class="barwrap"><div class="bar" style="width:${wa}%;opacity:.45"></div><div class="bar" style="width:${wb}%"></div></div></td></tr>`;
      }
      table += `</table></div>`;
      if (!shown.length) table += `<p class="hint">Nothing matches this filter.</p>`;
      out = table + `<p class="hint" style="margin-top:10px">Bars: translucent = A, solid = B (log scale, +1ms offset). Green ▼ = B is faster, red ▲ = B is slower. &lt;3% counts as noise.</p>`;
    }
    const holder = body.querySelector("#cmp-result");
    if (holder) holder.innerHTML = out;
  };
  body.insertAdjacentHTML("beforeend", `<div id="cmp-result"></div>`);
  a.addEventListener("change", draw);
  b.addEventListener("change", draw);
  draw();
}

// ---------- the one suite: run every test, timed ----------
let appTestResults = [];
let appTestRunning = false;

const fmtMs = (ms) => (ms == null ? "—" : ms < 1 ? `${ms.toFixed(2)}ms` : ms < 1000 ? `${ms.toFixed(0)}ms` : `${(ms / 1000).toFixed(2)}s`);

function renderAppTests() {
  // The live stream renders into the active tab body (see renderRunsTable);
  // when a saved tab is active the body belongs to it, so only refresh
  // summary/progress here and let renderRunsTable own the table again once
  // the run finishes and becomes a saved tab.
  if (resolveActiveTab() !== "live") { renderLiveChrome(); return; }
  renderLiveInto($("runs-body"));
}

function renderLiveChrome() {
  const summary = $("app-tests-summary");
  const live = resolveActiveTab() === "live";
  if (!live && !appTestResults.length && !appTestRunning) return;
  const rows = appTestResults.filter((r) => r.status !== "layer");
  const passed = rows.filter((r) => r.status === "pass").length;
  const failed = rows.filter((r) => r.status === "fail").length;
  const timed = rows.filter((r) => !r.static);
  const staticCount = rows.length - timed.length;
  const totalMs = timed.reduce((s, r) => s + (r.ms || 0), 0);
  const slowest = [...timed].sort((a, b) => (b.ms || 0) - (a.ms || 0))[0];
  if (summary) {
    summary.textContent = rows.length
      ? `${passed} passed · ${failed} failed · ${fmtMs(totalMs)} timed total${staticCount ? ` · ${staticCount} static (untimed)` : ""}${slowest ? ` · slowest: ${slowest.name.slice(0, 60)} (${fmtMs(slowest.ms)})` : ""}`
      : "";
  }
}

function renderLiveInto(body) {
  if (!body) return;
  const filter = $("app-tests-filter")?.value || "all";
  const rows = appTestResults.filter((r) => r.status !== "layer");
  const maxMs = Math.max(1, ...rows.map((r) => r.ms || 0));
  const logW = (ms) => Math.max(2, (Math.log10((ms || 0) + 1) / Math.log10(maxMs + 1)) * 100);

  let shown = [...rows];
  if (filter === "fail") shown = shown.filter((r) => r.status === "fail");
  if (filter === "pass") shown = shown.filter((r) => r.status === "pass");
  if (filter === "slow") shown.sort((a, b) => b.ms - a.ms);

  const passed = rows.filter((r) => r.status === "pass").length;
  const failed = rows.filter((r) => r.status === "fail").length;
  const timed = rows.filter((r) => !r.static);
  const staticCount = rows.length - timed.length;
  const totalMs = timed.reduce((s, r) => s + (r.ms || 0), 0);
  const slowest = [...timed].sort((a, b) => (b.ms || 0) - (a.ms || 0))[0];
  const summary = $("app-tests-summary");
  if (summary) {
    summary.textContent = rows.length
      ? `${passed} passed · ${failed} failed · ${fmtMs(totalMs)} timed total${staticCount ? ` · ${staticCount} static (untimed)` : ""}${slowest ? ` · slowest: ${slowest.name.slice(0, 60)} (${fmtMs(slowest.ms)})` : ""}`
      : "";
  }

  // Group by section in registration order (layers act as headers).
  let html = `<div class="scrollx"><table><tr><th style="text-align:left">Test</th><th>Result</th><th class="num">Time</th><th style="min-width:180px">Time (log)</th></tr>`;
  let lastSection = null;
  if (filter === "slow") {
    html += shown.map((r) => appTestRow(r, logW)).join("");
  } else {
    for (const r of shown) {
      if (r.section !== lastSection) {
        lastSection = r.section;
        const label = String(r.section).replace(/^__LAYER__\s*/, "");
        html += `<tr class="runhead"><td colspan="4">${esc(label)}</td></tr>`;
      }
      html += appTestRow(r, logW);
    }
  }
  html += `</table></div>`;
  if (!shown.length && rows.length) html += `<p class="hint">Nothing matches this filter.</p>`;
  body.innerHTML = html;
}

function appTestRow(r, logW) {
  const okRow = r.status === "pass";
  const badge = okRow
    ? '<span class="badge b-good">✓ pass</span>'
    : '<span class="badge b-bad">✗ fail</span>';
  const err = r.error ? `<div class="mono" style="white-space:pre-wrap;color:var(--bad)">${esc(r.error)}</div>` : "";
  if (r.static) {
    return `<tr><td style="text-align:left;white-space:normal">${esc(r.name)}${err}</td><td>${badge}</td><td class="num hint">not timed</td><td class="hint">static / completeness check — not run in production</td></tr>`;
  }
  return `<tr><td style="text-align:left;white-space:normal">${esc(r.name)}${err}</td><td>${badge}</td><td class="num">${fmtMs(r.ms)}</td><td><div class="barwrap"><div class="bar" style="width:${logW(r.ms)}%;${okRow ? "" : "background:var(--bad)"}"></div></div></td></tr>`;
}

async function handleAppTests(reps = 1) {
  const status = $("app-tests-status");
  if (appTestRunning) return null;
  appTestRunning = true;
  activeTab = "live";
  appTestResults = [];
  renderRunsTable(); // shows the Live tab immediately, empty stream
  const started = performance.now();
  let total = 0;
  // Resolves with { results, passed, failed, total, totalMs } on a completed
  // worker run (null on fatal/start errors) so handleRun can record the run.
  let resolveDone;
  const done = new Promise((resolve) => { resolveDone = resolve; });
  let outcome = null;
  const finish = (msg, good) => {
    status.textContent = msg;
    status.style.color = good ? "var(--good)" : "var(--bad)";
    appTestRunning = false;
    activeTab = "latest"; // the finished run becomes the newest saved tab
    try { renderRunsTable(); } catch (e) { console.error("[perf] finish render failed:", e); }
    resolveDone(outcome);
  };
  // The suite runs in a dedicated Web Worker (tests/v2/browser-test-worker.mjs):
  // the harness must redefine realm globals (window/document/Date/timers),
  // which is impossible on this page but trivial inside a worker. Results
  // stream back one-by-one; the page UI stays fully responsive meanwhile.
  let worker;
  try {
    worker = new Worker(new URL("./tests/v2/browser-test-worker.mjs", import.meta.url), { type: "module" });
  } catch (error) {
    finish(`Failed to start app-test worker: ${error?.message || error}`, false);
    return done;
  }
  worker.onmessage = (event) => {
    const msg = event.data || {};
    if (msg.type === "started") {
      total = msg.total || 0;
      status.textContent = `Running ${total} tests…`;
      status.style.color = "";
    } else if (msg.type === "start") {
      // Heartbeat: name of the test currently executing (diagnostics).
      // Kept in a variable (not the DOM) so a stuck run can be read even
      // if status elements churn; also shown in the status line.
      window.__appTestCurrent = msg.name || "";
      status.textContent = `Running ${total || "…"} tests… · ${msg.name || ""}`;
      status.style.color = "";
    } else if (msg.type === "result") {
      appTestResults.push(msg.result);
      const bar = $("app-tests-progress");
      if (bar && total) bar.style.width = `${(appTestResults.length / total) * 100}%`;
      if (!renderAppTests._queued) {
        renderAppTests._queued = true;
        requestAnimationFrame(() => { renderAppTests._queued = false; renderAppTests(); });
      }
    } else if (msg.type === "done") {
      const wallMs = performance.now() - started;
      const text = msg.failed
        ? `✗ ${msg.failed} failed, ${msg.passed} passed of ${msg.total} (${fmtMs(wallMs)}) — see failing rows below.`
        : `✓ All ${msg.total} tests passed (${fmtMs(wallMs)}).`;
      outcome = {
        results: appTestResults,
        passed: msg.passed,
        failed: msg.failed,
        total: msg.total,
        totalMs: wallMs,
      };
      try { worker.terminate(); } catch {}
      finish(text, !msg.failed);
    } else if (msg.type === "fatal") {
      console.error("[app-tests worker]", msg.error);
      try { worker.terminate(); } catch {}
      const firstLine = String(msg.error || "").split("\n")[0];
      finish(`Failed to run app tests: ${firstLine}`, false);
    }
  };
  worker.onerror = (event) => {
    try { worker.terminate(); } catch {}
    finish(`App-test worker error: ${event.message || "unknown"}`, false);
  };
  status.textContent = `Loading test suite in worker (×${reps} timing repetitions)…`;
  worker.postMessage({ baseUrl: location.origin, reps });
  return done;
}

// Per-run selection for averaging/deleting, remembered across tab switches
// (only the active tab's DOM exists at a time). New runs start selected.
const runPicked = new Set();
function selectedRuns() {
  for (const r of runs) if (!runPicked.has(r.id) && !runPicked.__init?.has(r.id)) runPicked.add(r.id);
  return runs.filter((r) => runPicked.has(r.id));
}

// The one Run button: run every test once for pass/fail, timing each rep of
// the runtime tests. Static completeness checks (file existence, parsing,
// CSS/source assertions) never run in production, so they are counted in the
// summary but excluded from the timed rows. Every timed row becomes a run
// result (samples = its repetitions), so median/p95/min, stacking,
// averaging, comparison, and export all work on tests alone.
async function handleRun(quick = false) {
  const btn = $("run-btn"), qbtn = $("quick-btn");
  if (appTestRunning) return;
  btn.disabled = true; qbtn.disabled = true;
  const reps = quick ? 1 : Math.max(1, Math.min(10, Number($("samples").value) || 1));
  try {
    const out = await handleAppTests(reps);
    if (!out) {
      $("status").textContent = "Failed — see the Tests card for the error.";
      return;
    }
    const results = out.results
      .filter((r) => r.status !== "layer" && !r.static)
      .map((r) => {
        const samples = (r.times?.length ? r.times : [r.ms ?? 0]).map((v) => Number(v) || 0);
        return {
          id: `test:${r.name}`,
          name: r.name,
          group: "tests",
          outcome: "ok",
          testStatus: r.status,
          error: r.error || null,
          ...stats(samples),
          layouts: null,
          longTasksDuring: 0,
        };
      });
    const run = {
      id: `run-${Date.now()}`,
      label: "",
      at: new Date().toISOString(),
      samples: reps,
      results,
      tests: { passed: out.passed, failed: out.failed, total: out.total, totalMs: out.totalMs },
      ua: navigator.userAgent,
    };
    const staticCount = out.total - results.length;
    run.staticCount = staticCount;
    run.label = `${results.length} timed tests · ${new Date(run.at).toLocaleTimeString()}`;
    runs = [...runs, run].slice(-30);
    saveRuns(runs);
    $("status").textContent = `Done — ${out.passed}/${out.total} tests passed · ${results.length} timed rows recorded (${staticCount} static/completeness checks not timed). Run again to stack for averaging.`;
    renderRunsTable();
  } catch (error) {
    $("status").textContent = `Failed: ${error?.message || error}`;
    console.error(error);
  } finally {
    btn.disabled = false; qbtn.disabled = false;
  }
}

// Boot: nothing touches the real app here — the suite runs in a worker.
$("run-btn").addEventListener("click", () => handleRun(false));
$("quick-btn").addEventListener("click", () => handleRun(true));
$("avg-btn").addEventListener("click", () => averageRuns(selectedRuns()));
$("clear-btn").addEventListener("click", () => {
  const picked = new Set(selectedRuns().map((r) => r.id));
  runs = runs.filter((r) => !picked.has(r.id));
  for (const id of picked) { runPicked.delete(id); runPicked.__init?.delete(id); }
  if (averageRun && picked.size) averageRun = null;
  if (activeTab !== "live" && !runs.some((r) => r.id === activeTab)) activeTab = "latest";
  saveRuns(runs);
  renderRunsTable();
});
$("export-btn").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ runs, averageRun }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "time-manager-perf-runs.json";
  a.click();
  URL.revokeObjectURL(a.href);
});
$("app-tests-filter")?.addEventListener("change", () => renderRunsTable());

renderRunsTable();

// Optional deep link: perf.html?autorun=1&samples=3 — repetitions per test
// (also used for headless verification screenshots).
window.addEventListener("error", (e) => { $("status").textContent = `Error: ${e.message}`; });
{
  const q = new URLSearchParams(location.search);
  if (q.get("autorun")) {
    if (q.get("samples")) $("samples").value = q.get("samples");
    handleRun(q.get("autorun") === "quick");
  }
}

