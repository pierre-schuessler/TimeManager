/**
 * Web Worker entry for the "App tests" card in perf.html.
 *
 * Why a worker: tests/v2/harness.mjs boots the app by REDEFINING the realm's
 * globals (window/document/Date/timers/...). In the perf page itself that is
 * impossible — window/document are non-configurable there. Inside a Worker
 * the globals are plain and redefinable, exactly like Node. Results stream
 * back to the page one-by-one via postMessage; the page never blocks.
 */
import { loadBrowserTests, runAllBrowserTests } from "./browser-tests.mjs";

self.onmessage = async (event) => {
  const { baseUrl, reps = 1 } = event.data || {};
  try {
    const { _tests } = await loadBrowserTests(baseUrl);
    const total = _tests.filter((t) => t.fn !== null).length;
    self.postMessage({ type: "started", total, reps });
    const out = await runAllBrowserTests((r) => {
      if (r.status === "start") self.postMessage({ type: "start", name: r.name });
      else if (r.status !== "layer") self.postMessage({ type: "result", result: r });
    }, { reps });
    self.postMessage({ type: "done", passed: out.passed, failed: out.failed, total: out.total });
  } catch (error) {
    self.postMessage({ type: "fatal", error: String(error?.stack || error) });
  }
};
