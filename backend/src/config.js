'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Central runtime configuration + production guards.
// Fails fast at boot instead of silently running insecurely.
//
// Environment contract (see .env.example for the full annotated list):
//   NODE_ENV, PORT, API_PUBLIC_URL
//   DATABASE_URL | DATABASE_PATH, PGLITE
//   JWT_SECRET, JWT_ACCESS_TTL, JWT_REFRESH_TTL_DAYS, AUTH_MODE
//   CORS_ORIGIN
//   FIREBASE_PROJECT_ID, FIREBASE_SERVICE_ACCOUNT_JSON (path or JSON), GOOGLE_APPLICATION_CREDENTIALS
//   STORAGE_BUCKET, STORAGE_DRIVER, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//   UPLOAD_DIR, MAX_UPLOAD_MB
// ─────────────────────────────────────────────────────────────────────────────
const { badRequest } = require('./errors');

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProd = NODE_ENV === 'production';
const isTest = NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT) || process.argv.some((a) => a.includes('test/'));
const isStaging = NODE_ENV === 'staging';

const DEV_SECRET = 'dev-only-change-me';
const MIN_SECRET_LENGTH = 32;

function resolveJwtSecret(env = process.env, prod = isProd) {
  const secret = env.JWT_SECRET;
  if (secret && secret !== DEV_SECRET && secret.length >= MIN_SECRET_LENGTH) return secret;
  if (prod) {
    // Never fall back to a known secret in production: refuse to start.
    throw new Error(
      `JWT_SECRET must be set to a random value of at least ${MIN_SECRET_LENGTH} characters in production ` +
      '(generate one with: openssl rand -hex 32).',
    );
  }
  return secret && secret !== DEV_SECRET ? secret : DEV_SECRET;
}

/** Allowed CORS origins. In production a wildcard is rejected outright. */
function resolveCorsOrigins(env = process.env, prod = isProd) {
  const raw = (env.CORS_ORIGIN || '').trim();
  if (!raw || raw === 'true' || raw === '*') {
    if (prod) {
      throw new Error(
        'CORS_ORIGIN must list explicit origins in production (comma-separated), e.g. ' +
        'https://app.industrix.example,https://admin.industrix.example',
      );
    }
    return true; // dev/test: allow any origin (Flutter web, emulator, localhost)
  }
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

/** Production must talk to a managed PostgreSQL, never to a local SQLite file. */
function resolveDatabase(env = process.env) {
  const url = env.DATABASE_URL || env.PG_URL;
  if (url) return { driver: 'postgres', url, ssl: env.PGSSL !== 'off' };
  if (env.PGLITE === '1') return { driver: 'pglite' };
  return { driver: 'sqlite', path: env.DATABASE_PATH || './data/industrix.db' };
}

/** Public URL the clients (and Firebase deep links) should reach. */
function resolveApiUrl(env = process.env) {
  const raw = (env.API_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (raw) return raw;
  if (isProd) return null;
  return `http://localhost:${env.PORT || 4000}`;
}

const FORBIDDEN_HOSTS = ['localhost', '127.0.0.1', '0.0.0.0', '10.0.2.2', 'api.industrix.example', 'industrix.example'];

/**
 * A production/staging build must not point users at a development host.
 * Returns the offending host, or null when the URL is acceptable.
 */
function findDevelopmentHost(url, { allowLocalhost = false } = {}) {
  if (!url) return null;
  let host;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return 'invalid-url'; }
  if (allowLocalhost && (host === 'localhost' || host === '127.0.0.1')) return null;
  if (FORBIDDEN_HOSTS.includes(host)) return host;
  return null;
}

function assertProductionConfig(env = process.env) {
  if ((env.NODE_ENV || 'development') !== 'production') {
    return {
      jwtSecret: resolveJwtSecret(env, false),
      origins: resolveCorsOrigins(env, false),
      database: resolveDatabase(env),
      apiPublicUrl: resolveApiUrl(env),
    };
  }
  const problems = [];
  let jwtSecret;
  let origins;
  const database = resolveDatabase(env);
  const apiPublicUrl = resolveApiUrl(env);

  try { jwtSecret = resolveJwtSecret(env, true); } catch (e) { problems.push(e.message); }
  try { origins = resolveCorsOrigins(env, true); } catch (e) { problems.push(e.message); }

  if (database.driver === 'sqlite') {
    problems.push('DATABASE_URL must point at managed PostgreSQL in production (SQLite is dev/test only)');
  }
  if (!apiPublicUrl) problems.push('API_PUBLIC_URL must be set in production');
  else {
    const bad = findDevelopmentHost(apiPublicUrl);
    if (bad) problems.push(`API_PUBLIC_URL must not use a development host (${bad})`);
  }
  if (!env.FIREBASE_PROJECT_ID) problems.push('FIREBASE_PROJECT_ID must be set (Firebase Authentication is mandatory)');
  if (!env.STORAGE_BUCKET) problems.push('STORAGE_BUCKET must be set (uploads need a private bucket)');

  // Uploads must be validated at boot, not at the first upload. The deploy
  // workflow sets STORAGE_DRIVER=supabase explicitly; if the credentials are
  // missing the process used to start happily and then fail on the first file,
  // which turns a configuration mistake into a runtime outage.
  const storageDriver = (env.STORAGE_DRIVER || '').toLowerCase();
  if (!storageDriver) problems.push('STORAGE_DRIVER must be set explicitly in production (local | supabase)');
  else if (storageDriver === 'local') {
    problems.push('STORAGE_DRIVER=local is dev/test only: production uploads must go to private object storage');
  } else if (storageDriver === 'supabase') {
    if (!env.SUPABASE_URL) problems.push('SUPABASE_URL must be set when STORAGE_DRIVER=supabase');
    if (!env.SUPABASE_SERVICE_ROLE_KEY) problems.push('SUPABASE_SERVICE_ROLE_KEY must be set when STORAGE_DRIVER=supabase');
  } else {
    problems.push(`Unknown STORAGE_DRIVER "${storageDriver}" (expected local or supabase)`);
  }
  if ((env.AUTH_MODE || 'hybrid') !== 'firebase') {
    problems.push('AUTH_MODE must be "firebase" in production so passwords are owned by Firebase');
  }
  if (Array.isArray(origins)) {
    for (const origin of origins) {
      const host = findDevelopmentHost(origin, { allowLocalhost: false });
      if (host) problems.push(`CORS_ORIGIN must not include a development host (${origin})`);
    }
  }

  if (problems.length) {
    const err = new Error('Refusing to start with an insecure production configuration:\n - ' + problems.join('\n - '));
    err.code = 'INSECURE_CONFIG';
    throw err;
  }
  return { jwtSecret, origins, database, apiPublicUrl };
}

module.exports = {
  NODE_ENV, isProd, isStaging, isTest, DEV_SECRET, MIN_SECRET_LENGTH,
  resolveJwtSecret, resolveCorsOrigins, resolveDatabase, resolveApiUrl,
  findDevelopmentHost, assertProductionConfig, badRequest,
};
