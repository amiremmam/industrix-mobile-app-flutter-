'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Firebase ID token verification (server side only).
//
// Accounts, email verification, password reset, FCM tokens, Crashlytics and App
// Check belong to Firebase Authentication. This module is the ONLY place the
// backend accepts a caller's identity from Firebase; everything else (roles,
// permissions, company membership, account state) still comes from PostgreSQL.
//
// Production: the Firebase Admin SDK verifies the RS256 signature against
// Google's rotating public keys. Credentials come from the runtime identity
// (Cloud Run service account / Workload Identity) — never a committed JSON key.
// When FIREBASE_SERVICE_ACCOUNT_JSON is unset, initializeApp() picks up
// GOOGLE_APPLICATION_CREDENTIALS or the metadata server automatically.
//
// Tests / offline development: an injected verifier can be supplied through
// __setVerifierForTests(). It is honoured only when NODE_ENV !== 'production',
// so a test hook can never weaken a production deployment.
// ─────────────────────────────────────────────────────────────────────────────
const { isProd } = require('./config');
const { unauthorized, badRequest, ApiError } = require('./errors');

let adminApp = null;
let adminSdk = null;
let injectedVerifier = null;
let initAttempted = false;
let lastInitError = null;

function projectId(env = process.env) {
  return env.FIREBASE_PROJECT_ID || env.GCLOUD_PROJECT || env.GOOGLE_CLOUD_PROJECT || null;
}

function isConfigured(env = process.env) {
  // A project id is mandatory. Credentials may come from the environment
  // (ADC / Workload Identity / GOOGLE_APPLICATION_CREDENTIALS).
  return Boolean(projectId(env));
}

function loadAdmin() {
  if (adminSdk) return adminSdk;
  try {
    // Lazily required so a dev/test run without firebase-admin configured can
    // still boot and use local JWT auth.
    adminSdk = require('firebase-admin');
    return adminSdk;
  } catch (err) {
    lastInitError = err;
    return null;
  }
}

function initAdmin(env = process.env) {
  if (adminApp) return adminApp;
  if (initAttempted) return null;
  initAttempted = true;
  const sdk = loadAdmin();
  if (!sdk) return null;
  const pid = projectId(env);
  if (!pid) { lastInitError = new Error('FIREBASE_PROJECT_ID is not set'); return null; }
  try {
    const credential = requireServiceAccount(env);
    adminApp = sdk.apps && sdk.apps.length
      ? sdk.app()
      : sdk.initializeApp({ projectId: pid, ...(credential ? { credential } : {}) });
    return adminApp;
  } catch (err) {
    lastInitError = err;
    return null;
  }
}

/**
 * Optional explicit credential. Only used when the operator chooses to inject a
 * service-account JSON through the secret manager (FIREBASE_SERVICE_ACCOUNT_JSON
 * holds the *path* or the raw JSON, never committed to Git). Preferred approach
 * on Cloud Run is Workload Identity, i.e. nothing here at all.
 */
function requireServiceAccount(env) {
  const raw = env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  const sdk = loadAdmin();
  const parsed = raw.trim().startsWith('{') ? JSON.parse(raw) : require('node:fs').readFileSync(raw, 'utf8');
  const json = typeof parsed === 'string' ? JSON.parse(parsed) : parsed;
  if (json.private_key) json.private_key = json.private_key.replace(/\\n/g, '\n');
  return sdk.credential.cert(json);
}

/** Test/offline hook. Ignored in production. */
function __setVerifierForTests(fn) {
  if (isProd) throw new Error('A verifier cannot be injected in production');
  injectedVerifier = fn;
}

function authHeaderToken(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return null;
  const token = h.slice(7).trim();
  return token || null;
}

/**
 * Verify a Firebase ID token and return its claims.
 * Throws a 401 ApiError on anything invalid — callers never see a half-valid token.
 */
async function verifyIdToken(token, env = process.env) {
  if (!token) throw unauthorized('Missing Firebase ID token');
  if (injectedVerifier) {
    let decoded;
    try { decoded = await injectedVerifier(token); }
    catch (e) { throw e instanceof ApiError ? e : unauthorized('Invalid Firebase ID token'); }
    return normaliseClaims(decoded);
  }
  const app = initAdmin(env);
  if (!app) {
    const err = new Error(
      'Firebase authentication is not configured on this server (FIREBASE_PROJECT_ID missing or ' +
      'Admin SDK unavailable). Set FIREBASE_PROJECT_ID and provide credentials via Workload Identity.',
    );
    err.status = 503;
    err.code = 'AUTH_NOT_CONFIGURED';
    throw err;
  }
  let decoded;
  try {
    decoded = await adminApp.auth().verifyIdToken(token, true); // checkRevoked = true
  } catch (e) {
    if (e && e.code === 'auth/id-token-expired') throw unauthorized('Firebase token expired');
    if (e && e.code === 'auth/id-token-revoked') throw unauthorized('Firebase token revoked');
    throw unauthorized('Invalid Firebase ID token');
  }
  return normaliseClaims(decoded);
}

/** Keep only what the backend needs; never store the raw token or its signature. */
function normaliseClaims(decoded) {
  if (!decoded || typeof decoded !== 'object' || !decoded.sub) throw unauthorized('Invalid Firebase ID token');
  return {
    uid: String(decoded.sub),
    email: decoded.email ? String(decoded.email).toLowerCase() : null,
    emailVerified: Boolean(decoded.email_verified),
    phone: decoded.phone_number || null,
    name: decoded.name || null,
    signInProvider: decoded.firebase && decoded.firebase.sign_in_provider
      ? String(decoded.firebase.sign_in_provider) : null,
    authTime: decoded.auth_time || null,
    // App Check, when enabled, arrives as a claim the backend can require.
    appCheck: Boolean(decoded.firebase && decoded.firebase.app_check),
  };
}

/**
 * Express middleware: verifies a Firebase ID token and attaches the claims to
 * req.firebase. Account resolution (users row, roles, companies) is a separate
 * step so each route can decide what it needs.
 */
async function firebaseAuthRequired(req, res, next) {
  try {
    const token = authHeaderToken(req) || req.body?.idToken;
    if (!token) return next(unauthorized('Missing Firebase ID token'));
    req.firebase = await verifyIdToken(token);
    return next();
  } catch (e) {
    if (e && e.code === 'AUTH_NOT_CONFIGURED') {
      const err = new Error('Firebase authentication is not configured');
      err.status = 503; err.code = 'AUTH_NOT_CONFIGURED';
      return next(err);
    }
    return next(e instanceof Error && e.status ? e : unauthorized('Invalid Firebase ID token'));
  }
}

function status(env = process.env) {
  return {
    configured: isConfigured(env) && Boolean(initAdmin(env)),
    projectId: projectId(env),
    credential: env.FIREBASE_SERVICE_ACCOUNT_JSON ? 'service-account-json' : 'application-default',
    error: lastInitError ? lastInitError.message : null,
  };
}

function __resetForTests() {
  adminApp = null; adminSdk = null; injectedVerifier = null; initAttempted = false; lastInitError = null;
}

module.exports = {
  projectId, isConfigured, initAdmin, verifyIdToken, firebaseAuthRequired,
  normaliseClaims, authHeaderToken, status, badRequest,
  __setVerifierForTests, __resetForTests,
};
