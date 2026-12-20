// The ONLY module that imports Firebase from the CDN (see ARCHITECTURE.md).
// It initializes the app once and hands the modular SDK surface to the rest
// of io/ as a plain `sdk` bag, so the store/backends/auth never import the
// CDN themselves and can be driven by a fake SDK in tests.
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-analytics.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";
import {
  getDatabase,
  ref,
  set,
  get,
  child,
  onValue,
  query,
  orderByKey,
  startAt,
  limitToFirst,
  update as firebaseUpdate,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-database.js";

export const firebaseConfig = {
  apiKey: "AIzaSyCJNvK9FJ06goVNdwXkzFViiqSdoeQSZ3Y",
  authDomain: "task-timer-5707f.firebaseapp.com",
  databaseURL: "https://task-timer-5707f-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "task-timer-5707f",
  storageBucket: "task-timer-5707f.firebasestorage.app",
  messagingSenderId: "92789344543",
  appId: "1:92789344543:web:708c7e15e3353e8f7a882a",
  measurementId: "G-0Z2XZ4R834",
};

let cachedSdk = null;

const MAX_RECENT_OPERATIONS = 40;
const stats = {
  get: 0,
  set: 0,
  update: 0,
  onValue: 0,
  activeListeners: 0,
  events: 0,
  operations: [],
};
const statsListeners = new Set();

function notifyStats() {
  const snapshot = getFirebaseStats();
  for (const listener of [...statsListeners]) {
    try {
      listener(snapshot);
    } catch {
      // A debug listener must never break database traffic.
    }
  }
}

function refPath(target) {
  if (!target) return "";
  if (typeof target.path === "string") return target.path;
  let text = "";
  try {
    text = typeof target.toString === "function" ? String(target.toString()) : "";
  } catch {
    return "";
  }
  if (!text) return "";
  try {
    let pathname = decodeURIComponent(new URL(text).pathname);
    if (pathname.endsWith(".json")) pathname = pathname.slice(0, -5);
    return pathname.replace(/^\/+/, "");
  } catch {
    return text;
  }
}

function recordOperation(op, target, listenerDelta = 0) {
  stats[op] += 1;
  if (listenerDelta) stats.activeListeners = Math.max(0, stats.activeListeners + listenerDelta);
  stats.operations.push({ op, path: refPath(target) });
  if (stats.operations.length > MAX_RECENT_OPERATIONS) {
    stats.operations.splice(0, stats.operations.length - MAX_RECENT_OPERATIONS);
  }
  notifyStats();
}

/** Snapshot of SDK call/snapshot counters for the debug view. */
export function getFirebaseStats() {
  return {
    get: stats.get,
    set: stats.set,
    update: stats.update,
    onValue: stats.onValue,
    activeListeners: stats.activeListeners,
    events: stats.events,
    operations: stats.operations.map((entry) => ({ ...entry })),
  };
}

/** Subscribe to counter changes; returns an unsubscribe function. */
export function subscribeFirebaseStats(listener) {
  if (typeof listener !== "function") return () => {};
  statsListeners.add(listener);
  return () => statsListeners.delete(listener);
}

/** Reset counters and recent operations (active listener gauge is kept). */
export function resetFirebaseStats() {
  stats.get = 0;
  stats.set = 0;
  stats.update = 0;
  stats.onValue = 0;
  stats.events = 0;
  stats.operations = [];
  notifyStats();
}

/**
 * Initialize (once) and return the SDK bag used across io/:
 * { app, auth, db, ref, set, get, child, onValue, query, orderByKey,
 *   startAt, limitToFirst, update, serverTimestamp, onAuthStateChanged,
 *   signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut }
 */
export function initFirebase() {
  if (cachedSdk) return cachedSdk;
  const app = initializeApp(firebaseConfig);
  try {
    getAnalytics(app);
  } catch {
    // Analytics is optional (blocked in some environments); ignore failures.
  }
  const auth = getAuth(app);
  const db = getDatabase(app);
  cachedSdk = {
    app,
    auth,
    db,
    ref,
    child,
    query,
    orderByKey,
    startAt,
    limitToFirst,
    serverTimestamp,
    get: (target) => {
      recordOperation("get", target);
      return get(target);
    },
    set: (target, value) => {
      recordOperation("set", target);
      return set(target, value);
    },
    update: (target, values) => {
      recordOperation("update", target);
      return firebaseUpdate(target, values);
    },
    onValue: (target, callback, errorCallback) => {
      recordOperation("onValue", target, 1);
      let active = true;
      let unsubscribe;
      try {
        unsubscribe = onValue(
          target,
          (snapshot) => {
            stats.events += 1;
            notifyStats();
            return callback(snapshot);
          },
          errorCallback,
        );
      } catch (error) {
        active = false;
        stats.activeListeners = Math.max(0, stats.activeListeners - 1);
        notifyStats();
        throw error;
      }
      return () => {
        if (!active) return;
        active = false;
        stats.activeListeners = Math.max(0, stats.activeListeners - 1);
        notifyStats();
        if (typeof unsubscribe === "function") unsubscribe();
      };
    },
    onAuthStateChanged,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signOut,
  };
  return cachedSdk;
}

export default initFirebase;
