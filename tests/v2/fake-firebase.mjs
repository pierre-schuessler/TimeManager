/**
 * In-memory Firebase v12 modular API implementation used by the test suite.
 *
 * The production `src/io/firebase.js` imports the real modular functions from the Firebase CDN. The
 * test-only CDN loader resolves those imports to `firebase-sdk-shim.mjs`, which forwards each
 * call to the fake SDK created here. Nothing in production code knows about this module.
 */
function clone(value) {
  if (value === undefined) return undefined;
  return structuredClone(value);
}

function splitPath(value) {
  return String(value ?? '')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);
}

function joinPath(...parts) {
  const result = [];
  for (const part of parts) {
    if (Array.isArray(part)) result.push(...splitPath(part.filter((v) => v != null).join('/')));
    else result.push(...splitPath(part));
  }
  return result.join('/');
}

function pathsOverlap(a, b) {
  if (a === b) return true;
  if (!a || !b) return true;
  return a.startsWith(b + '/') || b.startsWith(a + '/');
}

export function createFakeFirebaseSdk(options = {}) {
  const data = clone(options.data || {});
  const accounts = new Map();
  const authListeners = new Set();
  const valueListeners = new Set();
  const errors = [];
  const calls = {
    initializeApp: [],
    getAnalytics: [],
    getAuth: [],
    getDatabase: [],
    signIn: [],
    signUp: [],
    signOut: [],
    ref: [],
    child: [],
    get: [],
    getDetails: [],
    set: [],
    update: [],
    onValue: [],
    query: [],
    onAuthStateChanged: [],
  };
  const interceptors = {
    write: null,
    get: null,
    signIn: null,
    signUp: null,
    signOut: null,
    onValue: null,
  };
  let uidCounter = options.uidStart ?? 1;
  let currentUser = null;
  let deferredAuthUser = options.deferredAuthUser ? { ...options.deferredAuthUser } : null;

  const nowMs = typeof options.nowMs === 'function' ? options.nowMs : () => Date.now();

  for (const [email, account] of Object.entries(options.accounts || {})) {
    const password = typeof account === 'string' ? account : account.password;
    const uid = typeof account === 'string' ? `uid-${uidCounter++}` : account.uid || `uid-${uidCounter++}`;
    accounts.set(email.toLowerCase(), { email, password, uid });
  }
  if (options.user) {
    currentUser = {
      uid: options.user.uid || `uid-${uidCounter++}`,
      email: options.user.email || `user-${uidCounter}@example.com`,
    };
  }

  function normalizeRequestedPath(path) {
    return splitPath(path).join('/');
  }

  function getNode(path) {
    const segments = splitPath(path);
    let node = data;
    for (const segment of segments) {
      if (node === null || node === undefined || typeof node !== 'object') return undefined;
      if (!Object.prototype.hasOwnProperty.call(node, segment)) return undefined;
      node = node[segment];
    }
    return node;
  }

  function setNode(path, value) {
    const segments = splitPath(path);
    if (segments.length === 0) {
      const nextRoot = value === null ? {} : clone(value);
      for (const key of Object.keys(data)) delete data[key];
      if (nextRoot && typeof nextRoot === 'object') Object.assign(data, nextRoot);
      return;
    }
    let node = data;
    for (let i = 0; i < segments.length - 1; i += 1) {
      const segment = segments[i];
      if (!node[segment] || typeof node[segment] !== 'object') node[segment] = {};
      node = node[segment];
    }
    const leaf = segments[segments.length - 1];
    if (value === null || value === undefined) delete node[leaf];
    else node[leaf] = clone(value);
  }

  function makeSnapshot(path, modifiers = []) {
    let node = getNode(path);
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      let entries = Object.entries(node).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      for (const modifier of modifiers || []) {
        if (!modifier || typeof modifier !== 'object') continue;
        if (modifier.__fakeModifier === 'startAt') {
          const bound = String(modifier.value ?? '');
          entries = entries.filter(([key]) => key >= bound);
        } else if (modifier.__fakeModifier === 'limitToFirst') {
          entries = entries.slice(0, Math.max(0, modifier.limit));
        }
      }
      node = Object.fromEntries(entries);
    }
    return {
      key: splitPath(path).at(-1) || null,
      exists() {
        return node !== undefined && node !== null;
      },
      val() {
        return node === undefined ? null : clone(node);
      },
    };
  }

  function scheduleNotification(refPath) {
    Promise.resolve().then(() => {
      for (const listener of [...valueListeners]) {
        if (!listener.active) continue;
        if (!pathsOverlap(refPath, listener.path)) continue;
        try {
          const result = listener.callback(makeSnapshot(listener.path));
          if (result && typeof result.catch === 'function') {
            result.catch((error) => errors.push(error));
          }
        } catch (error) {
          errors.push(error);
          if (typeof listener.errorCallback === 'function') listener.errorCallback(error);
        }
      }
    });
  }

  function makeRef(db, path) {
    return {
      __fakeFirebaseRef: true,
      db,
      path: normalizeRequestedPath(path),
      toString() {
        return `ref(${this.path || '/'})`;
      },
    };
  }

  function performWrite(kind, refValue, payload, rawArgs) {
    calls[kind].push({ path: refValue.path, ...payload });
    const operation = {
      kind,
      path: refValue.path,
      ...payload,
      args: rawArgs,
      commit() {
        if (operation.committed) return operation.result;
        operation.committed = true;
        if (kind === 'set') {
          setNode(refValue.path, operation.value);
        } else {
          for (const [key, value] of Object.entries(operation.updates || {})) {
            const targetPath = joinPath(refValue.path, key);
            setNode(targetPath, value);
          }
        }
        operation.result = makeSnapshot(refValue.path);
        scheduleNotification(refValue.path);
        return operation.result;
      },
    };
    if (typeof interceptors.write === 'function') {
      return Promise.resolve().then(() => {
        const outcome = interceptors.write(operation);
        if (outcome && typeof outcome.then === 'function') return outcome;
        if (outcome !== false && !operation.committed) operation.commit();
        return operation.result;
      });
    }
    return Promise.resolve().then(() => operation.commit());
  }

  function notifyAuth() {
    Promise.resolve().then(async () => {
      for (const listener of [...authListeners]) {
        try {
          await listener(currentUser ? { ...currentUser } : null);
        } catch (error) {
          errors.push(error);
        }
      }
    });
  }

  const auth = {
    get currentUser() {
      return currentUser ? { ...currentUser } : null;
    },
    set currentUser(user) {
      currentUser = user ? { uid: user.uid, email: user.email } : null;
    },
  };

  const database = { __fakeFirebaseDatabase: true };

  const app = {
    __fakeFirebaseApp: true,
    options: null,
  };

  const sdk = {
    calls,
    errors,
    interceptors,
    auth,
    database,
    get data() {
      return clone(data);
    },
    get accounts() {
      return [...accounts.values()].map((account) => ({ ...account }));
    },
    get currentUser() {
      return currentUser ? { ...currentUser } : null;
    },
    get listenerPaths() {
      return [...valueListeners]
        .filter((listener) => listener.active)
        .map((listener) => listener.path)
        .sort();
    },
    setUser(user) {
      currentUser = user ? { uid: user.uid, email: user.email } : null;
      notifyAuth();
      return Promise.resolve();
    },
    restorePersistedUser() {
      if (!deferredAuthUser) return Promise.resolve();
      currentUser = { ...deferredAuthUser };
      deferredAuthUser = null;
      notifyAuth();
      return Promise.resolve();
    },
    addAccount(email, password, uid = `uid-${uidCounter++}`) {
      accounts.set(String(email).toLowerCase(), { email: String(email), password: String(password), uid });
      return uid;
    },
    replaceData(nextData) {
      for (const key of Object.keys(data)) delete data[key];
      Object.assign(data, clone(nextData || {}));
      scheduleNotification('');
    },
    makeSnapshot(path) {
      return makeSnapshot(path);
    },
    initializeApp(config) {
      calls.initializeApp.push(clone(config));
      app.options = clone(config);
      return app;
    },
    getAnalytics(targetApp) {
      calls.getAnalytics.push(targetApp);
      return { __fakeFirebaseAnalytics: true, app: targetApp };
    },
    getAuth(targetApp) {
      calls.getAuth.push(targetApp);
      return auth;
    },
    getDatabase(targetApp) {
      calls.getDatabase.push(targetApp);
      return database;
    },
    onAuthStateChanged(authInstance, callback) {
      calls.onAuthStateChanged.push(authInstance);
      authListeners.add(callback);
      if (deferredAuthUser) {
        // Simulate Firebase restoring a persisted session asynchronously:
        // currentUser is null until restorePersistedUser() is called.
        return () => authListeners.delete(callback);
      }
      Promise.resolve().then(() => {
        if (!authListeners.has(callback)) return;
        Promise.resolve(callback(currentUser ? { ...currentUser } : null)).catch((error) => errors.push(error));
      });
      return () => authListeners.delete(callback);
    },
    signInWithEmailAndPassword(authInstance, email, password) {
      calls.signIn.push({ email, password });
      const attempt = async () => {
        if (typeof interceptors.signIn === 'function') {
          const outcome = await interceptors.signIn({ email, password });
          if (outcome !== false) return outcome;
        }
        const account = accounts.get(String(email).toLowerCase());
        if (!account) {
          const error = new Error('Firebase: Error (auth/user-not-found).');
          error.code = options.unknownEmailCode || 'auth/user-not-found';
          throw error;
        }
        if (account.password !== password) {
          const error = new Error('Firebase: Error (auth/invalid-credential).');
          error.code = 'auth/invalid-credential';
          throw error;
        }
        currentUser = { uid: account.uid, email: account.email };
        notifyAuth();
        return { user: { ...currentUser } };
      };
      return Promise.resolve().then(attempt);
    },
    createUserWithEmailAndPassword(authInstance, email, password) {
      calls.signUp.push({ email, password });
      const attempt = async () => {
        if (typeof interceptors.signUp === 'function') {
          const outcome = await interceptors.signUp({ email, password });
          if (outcome !== false) return outcome;
        }
        const key = String(email).toLowerCase();
        if (accounts.has(key)) {
          const error = new Error('Firebase: Error (auth/email-already-in-use).');
          error.code = 'auth/email-already-in-use';
          throw error;
        }
        const uid = `uid-${uidCounter++}`;
        accounts.set(key, { email: String(email), password: String(password), uid });
        currentUser = { uid, email: String(email) };
        notifyAuth();
        return { user: { ...currentUser } };
      };
      return Promise.resolve().then(attempt);
    },
    signOut(authInstance) {
      calls.signOut.push(authInstance);
      return Promise.resolve().then(async () => {
        if (typeof interceptors.signOut === 'function') {
          const outcome = await interceptors.signOut();
          if (outcome === false) return;
        }
        currentUser = null;
        notifyAuth();
      });
    },
    ref(db, ...rest) {
      const path = joinPath(...rest);
      calls.ref.push(path);
      return makeRef(db, path);
    },
    child(parentRef, ...parts) {
      const path = joinPath(parentRef.path, ...parts);
      calls.child.push({ parent: parentRef.path, path });
      return makeRef(parentRef.db, path);
    },
    get(refValue) {
      const isQuery = Boolean(refValue && refValue.__fakeFirebaseQuery);
      const path = refValue.path;
      const modifiers = isQuery ? refValue.modifiers : [];
      calls.get.push(path);
      calls.getDetails.push({ path, isQuery, modifiers: clone(modifiers) });
      return Promise.resolve().then(async () => {
        if (typeof interceptors.get === 'function') {
          const outcome = await interceptors.get(path, () => makeSnapshot(path, modifiers));
          if (outcome !== false) return outcome;
        }
        return makeSnapshot(path, modifiers);
      });
    },
    query(refValue, ...modifiers) {
      calls.query.push({ path: refValue.path });
      return {
        __fakeFirebaseQuery: true,
        db: refValue.db,
        path: refValue.path,
        modifiers,
      };
    },
    orderByKey() {
      return { __fakeModifier: 'orderByKey' };
    },
    startAt(value) {
      return { __fakeModifier: 'startAt', value };
    },
    limitToFirst(limit) {
      return { __fakeModifier: 'limitToFirst', limit };
    },
    set(refValue, value) {
      return performWrite('set', refValue, { value }, [refValue, value]);
    },
    update(refValue, updates) {
      return performWrite('update', refValue, { updates }, [refValue, updates]);
    },
    onValue(refValue, callback, errorCallback) {
      calls.onValue.push({ path: refValue.path });
      const listener = {
        path: refValue.path,
        callback,
        errorCallback,
        active: true,
      };
      valueListeners.add(listener);
      Promise.resolve().then(() => {
        if (!listener.active) return;
        if (typeof interceptors.onValue === 'function') {
          const outcome = interceptors.onValue(refValue.path, () => makeSnapshot(refValue.path));
          if (outcome === false) return;
          if (outcome && typeof outcome === 'object' && outcome.__snapshot) {
            callback(outcome.snapshot);
            return;
          }
          if (outcome && outcome.__error) {
            if (typeof errorCallback === 'function') errorCallback(outcome.__error);
            return;
          }
        }
        try {
          const result = callback(makeSnapshot(refValue.path));
          if (result && typeof result.catch === 'function') result.catch((error) => errors.push(error));
        } catch (error) {
          errors.push(error);
          if (typeof errorCallback === 'function') errorCallback(error);
        }
      });
      return () => {
        listener.active = false;
        valueListeners.delete(listener);
      };
    },
    serverTimestamp() {
      return nowMs();
    },
  };

  return sdk;
}

/** Convenience: a snapshot error/override wrapper understood by the fake `onValue` interceptor. */
export function fakeValueSnapshot(snapshot) {
  return { __snapshot: true, snapshot };
}

export function fakeValueError(error) {
  return { __error: error };
}
