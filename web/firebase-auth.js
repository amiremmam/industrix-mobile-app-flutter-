/* INDUSTRIX — Firebase Web authentication bridge.
 *
 * WHY THIS FILE EXISTS
 * Production runs the backend with AUTH_MODE=firebase, which disables
 * POST /auth/login and POST /auth/register. The web and admin clients used to
 * call only those endpoints, so they could not sign in to a production backend
 * at all (verified: a production-mode server answers both with HTTP 400).
 *
 * This bridge signs in with the Firebase Web SDK and exchanges the resulting ID
 * token for an INDUSTRIX session via POST /auth/firebase — the same path the
 * Flutter client already uses. It is deliberately the ONLY new dependency, and
 * it is loaded from Google's CDN at runtime rather than bundled, so the static
 * clients stay dependency-free.
 *
 * WHAT IT NEEDS
 * A Firebase web config. These values are PUBLIC by design (they identify the
 * project; they do not grant access). They are NOT secrets and must never be
 * confused with service-account credentials. Provide them in ONE of two ways:
 *
 *   1. window.__FIREBASE_CONFIG__ = { apiKey, authDomain, projectId, appId } set
 *      by an inline <script> before this file loads, or
 *   2. a /firebase-config.json served next to the app.
 *
 * If neither is present, every function here reports "not configured" — the
 * clients show a clear message instead of failing with an unexplained 400. The
 * configuration is never invented, defaulted or guessed: a wrong project id
 * would silently send users to the wrong identity provider.
 *
 * WHAT THIS DOES NOT DO
 * It does not decide the web session-storage model. Tokens are still handed back
 * to the caller, which currently keeps them in localStorage. Moving the refresh
 * token to an HttpOnly cookie is an architecture change spanning client and
 * backend and is NOT done here (docs/phase-9-acceptance-report.md §9.5).
 */
(function (global) {
  'use strict';

  const SDK_VERSION = '10.12.2';
  const AUTH_PATH = '/api/v1/auth/firebase';

  let sdkPromise = null;
  let configPromise = null;

  /** Public Firebase web configuration, or null when the owner has not set it. */
  async function loadConfig() {
    if (global.__FIREBASE_CONFIG__ && global.__FIREBASE_CONFIG__.apiKey) {
      return global.__FIREBASE_CONFIG__;
    }
    if (!configPromise) {
      configPromise = fetch('/firebase-config.json', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((cfg) => (cfg && cfg.apiKey ? cfg : null))
        .catch(() => null);
    }
    return configPromise;
  }

  function loadSdk() {
    if (sdkPromise) return sdkPromise;
    sdkPromise = (async () => {
      const base = `https://www.gstatic.com/firebasejs/${SDK_VERSION}`;
      const [appMod, authMod] = await Promise.all([
        import(`${base}/firebase-app.js`),
        import(`${base}/firebase-auth.js`),
      ]);
      return { appMod, authMod };
    })();
    return sdkPromise;
  }

  /** Resolves to { auth, authMod } or throws NOT_CONFIGURED. */
  async function getAuth() {
    const cfg = await loadConfig();
    if (!cfg) {
      const err = new Error('Firebase web sign-in is not configured for this deployment.');
      err.code = 'NOT_CONFIGURED';
      throw err;
    }
    const { appMod, authMod } = await loadSdk();
    const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(cfg);
    return { auth: authMod.getAuth(app), authMod };
  }

  /** Is a Firebase web config available? Never throws. */
  async function isConfigured() {
    return Boolean(await loadConfig());
  }

  /**
   * Exchange a Firebase ID token for an INDUSTRIX session.
   * Returns { accessToken, refreshToken, user } exactly like /auth/login did, so
   * the callers' existing session handling keeps working unchanged.
   */
  async function exchange(idToken, { create = false, accountType } = {}) {
    const body = { idToken, create };
    if (accountType) body.account_type = accountType;
    const res = await fetch(AUTH_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message = (json.error && json.error.message) || `Sign-in failed (HTTP ${res.status})`;
      const err = new Error(message);
      err.code = (json.error && json.error.code) || 'SIGN_IN_FAILED';
      throw err;
    }
    return json.data;
  }

  async function signIn(email, password) {
    const { auth, authMod } = await getAuth();
    const cred = await authMod.signInWithEmailAndPassword(auth, email, password);
    await cred.user.reload();
    if (!auth.currentUser.emailVerified) {
      const err = new Error('Verify your email address, then sign in again.');
      err.code = 'EMAIL_NOT_VERIFIED';
      throw err;
    }
    const idToken = await auth.currentUser.getIdToken(true);
    return exchange(idToken, { create: false });
  }

  async function register(email, password, { accountType } = {}) {
    const { auth, authMod } = await getAuth();
    const cred = await authMod.createUserWithEmailAndPassword(auth, email, password);
    // The backend refuses unverified accounts, so the verification mail is part
    // of sign-up rather than a step discovered later.
    await authMod.sendEmailVerification(cred.user).catch(() => {});
    const idToken = await cred.user.getIdToken(true);
    return exchange(idToken, { create: true, accountType });
  }

  async function sendPasswordReset(email) {
    const { auth, authMod } = await getAuth();
    await authMod.sendPasswordResetEmail(auth, email);
  }

  async function signOut() {
    try {
      const { auth, authMod } = await getAuth();
      await authMod.signOut(auth);
    } catch {
      // Nothing to sign out of, or Firebase is unconfigured: the caller's local
      // session still has to be cleared, so this never throws.
    }
  }

  global.IndustrixFirebase = {
    isConfigured, signIn, register, sendPasswordReset, signOut, exchange, loadConfig,
  };
})(typeof window !== 'undefined' ? window : globalThis);
