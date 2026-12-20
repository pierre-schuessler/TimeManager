/**
 * Test-only stand-in for the Firebase v12 modular SDK imported from the CDN by
 * `src/io/firebase.js`. It is loaded by `firebase-cdn-loader.mjs`; production code never
 * imports this file and has no SDK injection parameter.
 *
 * Each app created through `initializeApp` remembers the test SDK that created it, so tests can
 * run multiple accounts/adapters in the same process without production knowing about them.
 */
let activeSdk = null;
let lastSdk = null;
const owners = new WeakMap();

/** Make `sdk` the backing implementation for the next `initializeApp` call. */
export function setActiveFirebaseSdk(sdk) {
  const previous = activeSdk;
  activeSdk = sdk || null;
  return previous;
}

/** Run `fn` with `sdk` as the backing implementation, restoring the previous one afterwards. */
export async function withFirebaseSdk(sdk, fn) {
  const previous = setActiveFirebaseSdk(sdk);
  try {
    return await fn();
  } finally {
    activeSdk = previous;
  }
}

function registerOwner(value, sdk) {
  if (value && (typeof value === 'object' || typeof value === 'function')) {
    owners.set(value, sdk);
  }
  return value;
}

function ownerOf(value, label) {
  const sdk = value && owners.get(value);
  if (!sdk) {
    throw new Error(
      'Firebase ' + label + ' was not created by the test SDK. Set one with withFirebaseSdk().',
    );
  }
  return sdk;
}

export function initializeApp(config) {
  const sdk = activeSdk;
  if (!sdk) {
    throw new Error('No Firebase SDK is configured for this test. Use withFirebaseSdk().');
  }
  lastSdk = sdk;
  return registerOwner(sdk.initializeApp(config), sdk);
}

export function getAnalytics(app) {
  const sdk = ownerOf(app, 'app');
  const analytics = typeof sdk.getAnalytics === 'function' ? sdk.getAnalytics(app) : {};
  return registerOwner(analytics, sdk);
}

export function getAuth(app) {
  const sdk = ownerOf(app, 'app');
  return registerOwner(sdk.getAuth(app), sdk);
}

export function onAuthStateChanged(auth, cb) {
  return ownerOf(auth, 'auth').onAuthStateChanged(auth, cb);
}

export function signInWithEmailAndPassword(auth, email, password) {
  return ownerOf(auth, 'auth').signInWithEmailAndPassword(auth, email, password);
}

export function createUserWithEmailAndPassword(auth, email, password) {
  return ownerOf(auth, 'auth').createUserWithEmailAndPassword(auth, email, password);
}

export function signOut(auth) {
  return ownerOf(auth, 'auth').signOut(auth);
}

export function getDatabase(app) {
  const sdk = ownerOf(app, 'app');
  return registerOwner(sdk.getDatabase(app), sdk);
}

export function ref(db, ...rest) {
  const sdk = ownerOf(db, 'database');
  return registerOwner(sdk.ref(db, ...rest), sdk);
}

export function child(parentRef, ...parts) {
  const sdk = ownerOf(parentRef, 'reference');
  return registerOwner(sdk.child(parentRef, ...parts), sdk);
}

export function set(refValue, value) {
  return ownerOf(refValue, 'reference').set(refValue, value);
}

export function get(refValue) {
  return ownerOf(refValue, 'reference').get(refValue);
}

export function onValue(refValue, cb) {
  return ownerOf(refValue, 'reference').onValue(refValue, cb);
}

export function query(refValue, ...modifiers) {
  const sdk = ownerOf(refValue, 'reference');
  return registerOwner(sdk.query(refValue, ...modifiers), sdk);
}

export function orderByKey() {
  if (!lastSdk || typeof lastSdk.orderByKey !== 'function') {
    throw new Error('No Firebase SDK is configured for this test.');
  }
  return registerOwner(lastSdk.orderByKey(), lastSdk);
}

export function startAt(value) {
  if (!lastSdk || typeof lastSdk.startAt !== 'function') {
    throw new Error('No Firebase SDK is configured for this test.');
  }
  return registerOwner(lastSdk.startAt(value), lastSdk);
}

export function limitToFirst(limit) {
  if (!lastSdk || typeof lastSdk.limitToFirst !== 'function') {
    throw new Error('No Firebase SDK is configured for this test.');
  }
  return registerOwner(lastSdk.limitToFirst(limit), lastSdk);
}

export function update(refValue, updates) {
  return ownerOf(refValue, 'reference').update(refValue, updates);
}

export function serverTimestamp() {
  if (lastSdk && typeof lastSdk.serverTimestamp === 'function') return lastSdk.serverTimestamp();
  return { '.sv': 'timestamp' };
}
