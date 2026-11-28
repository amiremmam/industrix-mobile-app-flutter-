'use strict';
// Central runtime configuration + production guards.
// Fails fast at boot instead of silently running insecurely.
const { badRequest } = require('./errors');

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProd = NODE_ENV === 'production';
const isTest = NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT) || process.argv.some(a => a.includes('test/'));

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
  return raw.split(',').map(s => s.trim()).filter(Boolean);
}

function assertProductionConfig(env = process.env) {
  if ((env.NODE_ENV || 'development') !== 'production') return { jwtSecret: resolveJwtSecret(env, false), origins: resolveCorsOrigins(env, false) };
  const problems = [];
  let jwtSecret;
  let origins;
  try { jwtSecret = resolveJwtSecret(env, true); } catch (e) { problems.push(e.message); }
  try { origins = resolveCorsOrigins(env, true); } catch (e) { problems.push(e.message); }
  if (env.DATABASE_PATH || env.DATABASE_URL) { /* ok */ } else problems.push('DATABASE_PATH or DATABASE_URL must be configured in production');
  if (problems.length) {
    const err = new Error('Refusing to start with an insecure production configuration:\n - ' + problems.join('\n - '));
    err.code = 'INSECURE_CONFIG';
    throw err;
  }
  return { jwtSecret, origins };
}

module.exports = { NODE_ENV, isProd, isTest, DEV_SECRET, MIN_SECRET_LENGTH, resolveJwtSecret, resolveCorsOrigins, assertProductionConfig, badRequest };
