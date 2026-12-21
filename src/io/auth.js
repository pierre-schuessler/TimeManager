// Auth service: sign-up, log in, log out, session observation.
// Sign-up and log-in are deliberately separate:
//   - signUp creates an account and signs in.
//   - logIn only signs into an existing account — it NEVER creates one
//     (the v1 auto-register-on-login behavior is gone).
// Persistence/migration lives in the store, reached through callbacks the
// caller wires in `onSignedUp` / `onSession` — auth itself only talks to
// Firebase Auth through the injected `sdk` bag from io/firebase.js.

export function authErrorMessage(error) {
  const code = error?.code || "";
  switch (code) {
    case "auth/user-not-found":
      return "No account found for this email. Try signing up first, or check the address and try again.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
      return "Incorrect email or password. Please try again.";
    case "auth/invalid-email":
      return "That email address doesn't look valid.";
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try logging in instead.";
    case "auth/weak-password":
      return "That password is too weak. Use at least 6 characters.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a little while and try again.";
    case "auth/network-request-failed":
      return "Network problem reaching the sign-in service. Check your connection and retry.";
    default:
      return error?.message || "Something went wrong. Please try again.";
  }
}

export function createAuthService({ sdk, onSignedUp = null, onSession = null } = {}) {
  if (!sdk) throw new Error("createAuthService requires an sdk (from io/firebase.js)");

  let user = sdk.auth?.currentUser ? { ...sdk.auth.currentUser } : null;
  let hasAuthState = false;
  const listeners = new Set();
  if (onSession) listeners.add(onSession);

  const notify = (next) => {
    hasAuthState = true;
    user = next ? { uid: next.uid, email: next.email } : null;
    for (const listener of [...listeners]) {
      try {
        listener(user);
      } catch (error) {
        console.error("auth session listener failed:", error);
      }
    }
  };

  if (typeof sdk.onAuthStateChanged === "function" && sdk.auth) {
    sdk.onAuthStateChanged(sdk.auth, (next) => notify(next));
  } else {
    hasAuthState = true;
  }

  async function signUp(email, password) {
    const credential = await sdk.createUserWithEmailAndPassword(sdk.auth, email, password);
    const signedUpUser = credential?.user || sdk.auth.currentUser;
    if (onSignedUp) await onSignedUp(signedUpUser);
    return signedUpUser;
  }

  async function logIn(email, password) {
    const credential = await sdk.signInWithEmailAndPassword(sdk.auth, email, password);
    return credential?.user || sdk.auth.currentUser;
  }

  async function logOut() {
    await sdk.signOut(sdk.auth);
    notify(null);
  }

  function onSessionSubscribe(listener) {
    listeners.add(listener);
    // Only fire the immediate sync-up once Firebase has reported the initial
    // auth state. Before that, currentUser may still be null even though a
    // persisted session is about to be restored, which would flash the
    // logged-out UI. The first auth-state notification will call the listener.
    if (hasAuthState) {
      Promise.resolve().then(() => {
        if (listeners.has(listener)) {
          try {
            listener(user);
          } catch (error) {
            console.error("auth session listener failed:", error);
          }
        }
      });
    }
    return () => listeners.delete(listener);
  }

  return {
    signUp,
    logIn,
    logOut,
    onSession: onSessionSubscribe,
    currentUser: () => (user ? { ...user } : null),
  };
}
