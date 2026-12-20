/**
 * Boots the real app (`index.html` + `src/main.js`) against a dependency-free simulated
 * browser environment (DOM, storage, workers, audio, timers, clock and Firebase SDK).
 *
 * Every call loads a fresh module graph via a `?suite=<token>` query (propagated to local imports
 * by firebase-cdn-loader.mjs) and restores every touched global in `cleanup()`.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createFakeClock, flushMicrotasks } from './fake-clock.mjs';
import {
  FakeDocument,
  createComputedStyle,
} from './fake-dom.mjs';
import { setActiveFirebaseSdk } from './firebase-sdk-shim.mjs';
import { createFakeFirebaseSdk } from './fake-firebase.mjs';

const HERE = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);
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
  for (const { name, descriptor } of saved.reverse()) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
}

function defineGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    value,
    writable: true,
    configurable: true,
    enumerable: true,
  });
}

export async function createApp(options = {}) {
  const token = ++suiteTokenCounter;
  const defaultNow = new Date(2026, 2, 10, 10, 0, 0).getTime();
  const clock = createFakeClock({
    now: typeof options.now === 'number' ? options.now : defaultNow,
    reducedMotion: options.reducedMotion ?? true,
  });

  const entryPath = options.entry || 'src/main.js';
  const document = new FakeDocument(readFileSync(INDEX_PATH, 'utf8'));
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
  const saved = captureGlobals(Object.keys(globalValues));
  for (const [name, value] of Object.entries(globalValues)) defineGlobal(name, value);

  let cleanedUp = false;
  const restore = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    clock.clearAll();
    restoreGlobals(saved);
  };

  const scriptUrl = pathToFileURL(path.join(ROOT, entryPath)).href + `?suite=${token}`;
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
    window: windowObject,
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
