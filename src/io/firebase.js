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

/**
 * Initialize (once) and return the SDK bag used across io/:
 * { app, auth, db, ref, set, get, child, onValue, query, orderByKey,
 *   limitToFirst, update, serverTimestamp, onAuthStateChanged,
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
    set,
    get,
    child,
    onValue,
    query,
    orderByKey,
    limitToFirst,
    update: firebaseUpdate,
    serverTimestamp,
    onAuthStateChanged,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signOut,
  };
  return cachedSdk;
}

export default initFirebase;
