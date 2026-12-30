/**
 * Boots the real app (`index.html` + `src/main.js`) against a dependency-free simulated
 * browser environment (DOM, storage, workers, audio, timers, clock and Firebase SDK).
 *
 * Every call loads a fresh module graph via a `?suite=<token>` query (propagated to local imports
 * by firebase-cdn-loader.mjs) and restores every touched global in `cleanup()`.
 */
// Browser support (perf.html app-test GUI): harness.mjs also runs in a real
// browser (page or Web Worker), where node:fs/node:path do not exist. The
// Node builtins are therefore loaded lazily (dynamic import) only when NOT
// in a browser, and the browser path swaps file reads for fetches via
// browser-harness.mjs. Gated on `window` OR `document` so the Node run is
// the same code path, and the Web Worker run (no window/document) still
// takes the browser branch.
const IS_BROWSER = typeof window !== 'undefined' || typeof document !== 'undefined' || typeof importScripts === 'function';
let _fs = null;
let _path = null;
let _url = null;
if (!IS_BROWSER) {
  _fs = await import('node:fs');
  _path = await import('node:path');
  _url = await import('node:url');
}
const readFileSync = _fs?.readFileSync;
const path = _path?.default ?? {
  join: (...parts) => parts.join('/'),
  resolve: (...parts) => parts.join('/'),
  dirname: (p) => String(p).split('/').slice(0, -1).join('/'),
  basename: (p) => String(p).split('/').pop(),
  isAbsolute: (p) => /^([a-zA-Z]:[\\/]|\/)/.test(String(p)),
};
const pathToFileURL = _url?.pathToFileURL ?? ((p) => new URL(`file:///${String(p).replace(/\\/g, '/')}`));
async function browserShim() {
  if (!IS_BROWSER) return null;
  if (!browserShim._m) browserShim._m = await import('./browser-harness.mjs');
  return browserShim._m;
}
// Synchronous module URL for harness.moduleUrl() in the browser: the base
// was captured when the shim module was first loaded. In Node this is never
// reached (moduleUrl uses the fs branch above), but keep a harmless fallback.
let _browserBase = '';
let _shimMod = null;
if (IS_BROWSER) {
  // Loaded lazily below by browserShim(); setBrowserTestBase (from
  // browser-tests.mjs) updates the same module-level base in the shim.
  const shim = await import('./browser-harness.mjs');
  _shimMod = shim;
  _browserBase = shim.browserTestBase();
}
function browserModuleUrlSync(rel, token) {
  const base = _browserBase || (typeof location !== 'undefined' ? location.origin : '');
  return `${base}/${String(rel || '').replace(/^\.\//, '')}?suite=${token}`;
}
// Synchronous fresh-graph blob URL for harness.moduleUrl() in the browser.
// Delegates to the shim's blob loader (shared text/blob caches) so the
// moduleUrl() a test gets is the very instance the boot graph wired up —
// matching Node, where ?suite= propagation keeps one graph per boot.
function _blobCacheSync(rel, token) {
  if (_shimMod?.blobModuleUrl) return _shimMod.blobModuleUrl(rel, token);
  return browserModuleUrlSync(rel, token);
}
import { createFakeClock, flushMicrotasks } from './fake-clock.mjs';
import {
  FakeDocument,
  createComputedStyle,
} from './fake-dom.mjs';
import { setActiveFirebaseSdk } from './firebase-sdk-shim.mjs';
import { createFakeFirebaseSdk } from './fake-firebase.mjs';

const HERE = IS_BROWSER ? '' : (import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname));
export const ROOT = path.resolve(HERE, '..', '..');
const INDEX_PATH = path.join(ROOT, 'index.html');

let suiteTokenCounter = 0;

export function createFakeStorage(initial = {}) {
  const entries = new Map();
  const storage = {
    get length() {
      return entries.size;
    },
    key(index) {
      return [...entries.keys()][index] ?? null;
    },
    getItem(key) {
      const name = String(key);
      return entries.has(name) ? entries.get(name) : null;
    },
    setItem(key, value) {
      entries.set(String(key), String(value));
    },
    removeItem(key) {
      entries.delete(String(key));
    },
    clear() {
      entries.clear();
    },
    toObject() {
      return Object.fromEntries(entries);
    },
    json(key) {
      const value = storage.getItem(key);
      return value === null ? null : JSON.parse(value);
    },
  };
  for (const [key, value] of Object.entries(initial)) {
    if (value === undefined) continue;
    storage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  }
  return storage;
}

function captureGlobals(names) {
  return names.map((name) => ({
    name,
    descriptor: Object.getOwnPropertyDescriptor(globalThis, name),
  }));
}

function restoreGlobals(saved) {
  // Mirror defineGlobal's worker guard: never touch the worker scope's own
  // `self` binding (see defineGlobal). `window` cleanup is fine: in a
  // worker it didn't exist before the boot, so restore deletes it.
  const IN_WORKER = typeof importScripts === 'function';
  for (const { name, descriptor } of saved.reverse()) {
    if (IN_WORKER && name === 'self') continue;
    if (descriptor) {
      try { Object.defineProperty(globalThis, name, descriptor); } catch {}
    } else {
      try { delete globalThis[name]; } catch {}
    }
  }
}

function defineGlobal(name, value) {
  // Web Worker scope: `self` (and `window`) are the global scope itself,
  // exposed through non-configurable accessors. Redefining `self` to the
  // fake windowObject would break postMessage and make the define throw /
  // hang the boot's async chain. In a worker we keep the host's own
  // self/window bindings and only swap the ordinary globals (document,
  // timers, Date, ...). Tests that need windowObject use harness.window.
  const IN_WORKER = typeof importScripts === 'function';
  // `self` IS the worker scope (non-configurable) — never redefine it.
  // `window` does not exist in a DedicatedWorker at all: defining it as
  // the scope itself is allowed and is what makes `window.document` etc.
  // resolve to the fake boot's globals overlaid below.
  if (IN_WORKER && name === 'self') return;
  if (globalThis[name] === value) return;
  try {
    Object.defineProperty(globalThis, name, {
      value,
      writable: true,
      configurable: true,
      enumerable: true,
    });
  } catch {
    // Non-configurable host global: fall back to plain assignment if
    // writable, else leave the host's own binding.
    try { globalThis[name] = value; } catch {}
  }
}

/* Optional diagnostic hook: lets the worker-based runner (or a probe)
 * observe boot progress. Inert (null) in Node and in normal runs. */
export let createAppBeat = null;
export function setCreateAppBeat(fn) { createAppBeat = typeof fn === 'function' ? fn : null; }

export async function createApp(options = {}) {
  const token = ++suiteTokenCounter;
  const defaultNow = new Date(2026, 2, 10, 10, 0, 0).getTime();
  const clock = createFakeClock({
    now: typeof options.now === 'number' ? options.now : defaultNow,
    reducedMotion: options.reducedMotion ?? true,
  });

  const entryPath = options.entry || 'src/main.js';
  // Browser: index.html is fetched from the dev server (cached after first read).
  const indexHtml = IS_BROWSER && entryPath === 'src/main.js'
    ? await (await browserShim()).readIndexHtmlText()
    : readFileSync(INDEX_PATH, 'utf8');
  const document = new FakeDocument(indexHtml);
  const storage = createFakeStorage(options.storage || {});
  const generatedIds = [];
  let idCounter = 0;
  const crypto = {
    randomUUID() {
      const id = `11111111-1111-4111-8111-${String(++idCounter).padStart(12, '0')}`;
      generatedIds.push(id);
      return id;
    },
    getRandomValues(array) {
      for (let i = 0; i < array.length; i += 1) array[i] = (idCounter + i) % 256;
      return array;
    },
  };

  const audioPlays = [];
  class FakeAudio {
    constructor(src) {
      this.src = src;
      this.currentTime = 0;
      this.volume = 1;
      this.paused = true;
    }
    play() {
      audioPlays.push(this.src);
      this.paused = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
  }

  const confirmMessages = [];
  const alertMessages = [];
  const controls = {
    confirm: options.confirm ?? true,
    alert: options.alert,
  };
  const confirm = (message) => {
    confirmMessages.push(String(message));
    return typeof controls.confirm === 'function'
      ? Boolean(controls.confirm(message))
      : Boolean(controls.confirm);
  };
  const alert = (message) => {
    alertMessages.push(String(message));
    if (typeof controls.alert === 'function') controls.alert(message);
  };

  const matchMedia = (query) => ({
    media: query,
    matches: /prefers-reduced-motion:\s*reduce/.test(query) ? clock.reducedMotion : false,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });

  const resizeObservers = [];
  class FakeResizeObserver {
    constructor(callback) {
      this.callback = callback;
      this.observed = new Set();
      resizeObservers.push(this);
    }
    observe(target) {
      this.observed.add(target);
    }
    unobserve(target) {
      this.observed.delete(target);
    }
    disconnect() {
      this.observed.clear();
    }
    trigger() {
      const entries = [...this.observed].map((target) => ({
        target,
        contentRect: target.getBoundingClientRect(),
      }));
      this.callback(entries, this);
    }
  }

  const swRegistrations = [];
  const navigator = {};
  if (options.serviceWorker !== false) {
    navigator.serviceWorker = {
      register(url, registerOptions) {
        swRegistrations.push({
          url: String(url),
          href: url && typeof url.href === 'string' ? url.href : String(url),
          pathname: url && typeof url.pathname === 'string' ? url.pathname : undefined,
          options: registerOptions,
        });
        return Promise.resolve({
          scope: registerOptions?.scope || '/',
          update() { return Promise.resolve(); },
          addEventListener() {},
        });
      },
      ready: Promise.resolve({}),
      controller: null,
      addEventListener() {},
    };
  }

  const initialUrl = new URL(options.url || 'https://time-manager.test/');
  const location = {
    href: initialUrl.href,
    origin: initialUrl.origin,
    pathname: initialUrl.pathname,
    search: initialUrl.search,
    hash: initialUrl.hash,
    reloads: 0,
    reload() {
      location.reloads += 1;
    },
    assign() {},
    replace(next) {
      history.replaceState({}, '', next);
    },
  };

  const applyLocationUrl = (next) => {
    const resolved = new URL(String(next), location.href);
    location.href = resolved.href;
    location.origin = resolved.origin;
    location.pathname = resolved.pathname;
    location.search = resolved.search;
    location.hash = resolved.hash;
  };

  const history = {
    entries: [],
    replaceState(state, title, next) {
      history.entries.push({ type: 'replace', state, title, url: String(next) });
      applyLocationUrl(next);
    },
    pushState(state, title, next) {
      history.entries.push({ type: 'push', state, title, url: String(next) });
      applyLocationUrl(next);
    },
  };

  const windowListeners = new Map();
  const windowObject = {
    document,
    localStorage: storage,
    navigator,
    location,
    history,
    crypto,
    confirm,
    alert,
    matchMedia,
    innerWidth: 1024,
    innerHeight: 768,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    requestAnimationFrame: clock.requestAnimationFrame,
    cancelAnimationFrame: clock.cancelAnimationFrame,
    getComputedStyle: createComputedStyle(),
    ResizeObserver: FakeResizeObserver,
    addEventListener(type, listener) {
      if (typeof listener !== 'function') return;
      const key = String(type);
      if (!windowListeners.has(key)) windowListeners.set(key, []);
      const list = windowListeners.get(key);
      if (!list.includes(listener)) list.push(listener);
    },
    removeEventListener(type, listener) {
      const list = windowListeners.get(String(type));
      if (!list) return;
      const index = list.indexOf(listener);
      if (index !== -1) list.splice(index, 1);
    },
    dispatchEvent(event) {
      const evt = typeof event === 'string' ? { type: event } : event;
      if (!evt.target) evt.target = windowObject;
      for (const listener of [...(windowListeners.get(evt.type) || [])]) {
        evt.currentTarget = windowObject;
        listener.call(windowObject, evt);
      }
      return !evt.defaultPrevented;
    },
  };
  windowObject.window = windowObject;
  windowObject.self = windowObject;

  const workers = [];
  class FakeWorker {
    constructor(url) {
      this.url = String(url);
      this.onmessage = null;
      this.onerror = null;
      this.messagesFromApp = [];
      this.messagesToApp = [];
      this.intervalId = null;
      workers.push(this);
    }
    postMessage(data) {
      this.messagesFromApp.push(data);
      if (data === 'start') {
        if (this.intervalId !== null) clock.clearInterval(this.intervalId);
        this.intervalId = clock.setInterval(() => this.emit('tick'), 1000);
      } else if (data === 'stop') {
        if (this.intervalId !== null) {
          clock.clearInterval(this.intervalId);
          this.intervalId = null;
        }
      }
    }
    emit(data) {
      this.messagesToApp.push(data);
      if (typeof this.onmessage === 'function') this.onmessage({ data });
    }
    tick() {
      this.emit('tick');
    }
    terminate() {
      if (this.intervalId !== null) {
        clock.clearInterval(this.intervalId);
        this.intervalId = null;
      }
    }
  }
  windowObject.Worker = FakeWorker;
  windowObject.Audio = FakeAudio;

  const sdk = options.sdk || createFakeFirebaseSdk({
    ...(options.firebase || {}),
    nowMs: () => clock.now,
  });

  const globalValues = {
    window: windowObject,
    self: windowObject,
    document,
    localStorage: storage,
    navigator,
    location,
    history,
    crypto,
    performance: { now: () => clock.performanceNow() },
    Date: clock.Date,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    requestAnimationFrame: clock.requestAnimationFrame,
    cancelAnimationFrame: clock.cancelAnimationFrame,
    getComputedStyle: windowObject.getComputedStyle,
    matchMedia,
    ResizeObserver: FakeResizeObserver,
    Worker: FakeWorker,
    Audio: FakeAudio,
    confirm,
    alert,
  };
  // Web Worker: globalThis.window/self are the worker scope itself and
  // cannot be replaced (non-configurable accessors). Instead, augment the
  // real scope object with the fake windowObject's properties so app code
  // reading `window.document`, `self.addEventListener`, etc. sees the fake
  // boot exactly as it would against the fake windowObject in Node. The
  // host's own postMessage/onmessage (used by the runner) are preserved:
  // only keys present on windowObject are overlaid, and cleanup restores
  // every overlaid key from the captured descriptors.
  const IN_WORKER_SCOPE = typeof importScripts === 'function';
  if (IN_WORKER_SCOPE) {
    globalValues.window = globalThis;
    globalValues.self = globalThis;
    for (const [k, v] of Object.entries(windowObject)) {
      if (k === 'window' || k === 'self') continue;
      globalValues[k] = v;
    }
    globalValues.window = globalThis;
    globalValues.self = globalThis;
  }
  const saved = captureGlobals(Object.keys(globalValues));
  for (const [name, value] of Object.entries(globalValues)) defineGlobal(name, value);

  let cleanedUp = false;
  const restore = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    clock.clearAll();
    restoreGlobals(saved);
  };

  const scriptUrl = IS_BROWSER
    // Blob loader: fresh module graph per boot (like Node's ?suite= hook).
    // Falls back to the plain ?suite= URL when the text is not prefetched.
    ? (await browserShim()).blobModuleUrl(entryPath, token)
    : pathToFileURL(path.join(ROOT, entryPath)).href + `?suite=${token}`;
  const previousSdk = setActiveFirebaseSdk(sdk);
  try {
    await import(scriptUrl);
  } catch (error) {
    setActiveFirebaseSdk(previousSdk);
    restore();
    throw error;
  } finally {
    setActiveFirebaseSdk(previousSdk);
  }

  async function settle(turns = 12) {
    for (let i = 0; i < turns; i += 1) {
      await flushMicrotasks(6);
      clock.advance(0);
    }
    await flushMicrotasks(6);
  }

  async function advance(ms) {
    clock.advance(ms);
    await flushMicrotasks(8);
    clock.advance(0);
    await flushMicrotasks(8);
  }

  const harness = {
    token,
    clock,
    document,
    doc: document,
    // In a worker the exposed "window" is the augmented real scope
    // (globalThis.window === globalThis), so h.window.dispatchEvent etc.
    // reach the app's window listeners exactly like in Node.
    window: IN_WORKER_SCOPE ? globalThis : windowObject,
    storage,
    sdk,
    crypto,
    generatedIds,
    audioPlays,
    confirmMessages,
    alertMessages,
    controls,
    swRegistrations,
    location,
    history,
    navigator,
    resizeObservers,
    workers,
    worker: workers[0] || null,
    scriptUrl,
    moduleUrl(relativePath) {
      if (IS_BROWSER) {
        // Same blob graph as the boot import, so tests re-importing the
        // app's own modules get the instances the boot wired up.
        const rel = String(relativePath || '').replace(/^\.\//, '');
        return _blobCacheSync(rel, token);
      }
      return pathToFileURL(path.join(ROOT, relativePath)).href + `?suite=${token}`;
    },
    settle,
    advance,
    restore,
    cleanup: restore,
    async destroy() {
      await settle(4);
      restore();
    },
  };

  if (options.waitForReady !== false) {
    for (let i = 0; i < 60; i += 1) {
      await flushMicrotasks(4);
      clock.advance(0);
      const loading = document.getElementById('loading-overlay');
      if (loading && loading.classList.contains('hidden')) break;
    }
  }
  // Let the initial double requestAnimationFrame pass run (first render paints 0% progress,
  // then UpdateTasksRender() fills in real values on the next frames).
  clock.advance(40);
  await settle(options.settleTurns ?? 12);
  return harness;
}

export async function importFresh(relativePath) {
  const token = ++suiteTokenCounter;
  const url = pathToFileURL(path.join(ROOT, relativePath)).href + `?suite=${token}`;
  return import(url);
}

export { flushMicrotasks };
