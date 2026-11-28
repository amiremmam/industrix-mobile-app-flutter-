'use strict';
// Security guards: insecure production configuration must be refused, not tolerated.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolveJwtSecret, resolveCorsOrigins, assertProductionConfig, DEV_SECRET, MIN_SECRET_LENGTH } = require('../src/config');

const strong = 'a'.repeat(MIN_SECRET_LENGTH);

test('jwt: production refuses a missing secret', () => {
  assert.throws(() => resolveJwtSecret({}, true), /JWT_SECRET must be set/);
});

test('jwt: production refuses the documented dev secret', () => {
  assert.throws(() => resolveJwtSecret({ JWT_SECRET: DEV_SECRET }, true), /JWT_SECRET must be set/);
});

test('jwt: production refuses a short secret', () => {
  assert.throws(() => resolveJwtSecret({ JWT_SECRET: 'short' }, true), /at least 32/);
});

test('jwt: production accepts a strong secret', () => {
  assert.equal(resolveJwtSecret({ JWT_SECRET: strong }, true), strong);
});

test('jwt: development keeps working with the documented fallback', () => {
  assert.equal(resolveJwtSecret({}, false), DEV_SECRET);
  assert.equal(resolveJwtSecret({ JWT_SECRET: 'abc' }, false), 'abc');
});

test('cors: production rejects wildcard / missing origins', () => {
  assert.throws(() => resolveCorsOrigins({}, true), /CORS_ORIGIN must list explicit origins/);
  assert.throws(() => resolveCorsOrigins({ CORS_ORIGIN: '*' }, true), /CORS_ORIGIN must list explicit origins/);
  assert.throws(() => resolveCorsOrigins({ CORS_ORIGIN: 'true' }, true), /CORS_ORIGIN must list explicit origins/);
});

test('cors: production parses an explicit allowlist', () => {
  assert.deepEqual(
    resolveCorsOrigins({ CORS_ORIGIN: 'https://app.example.com, https://admin.example.com' }, true),
    ['https://app.example.com', 'https://admin.example.com'],
  );
});

test('cors: development stays permissive for emulator/web tooling', () => {
  assert.equal(resolveCorsOrigins({}, false), true);
});

test('boot: production config assembles only with every guard satisfied', () => {
  assert.throws(() => assertProductionConfig({ NODE_ENV: 'production' }), /Refusing to start with an insecure production configuration/);
  const base = productionEnv();
  const ok = assertProductionConfig(base);
  assert.equal(ok.jwtSecret, strong);
  assert.deepEqual(ok.origins, ['https://app.industrix.app', 'https://admin.industrix.app']);
  assert.equal(ok.database.driver, 'postgres');
  assert.equal(ok.apiPublicUrl, 'https://api.industrix.app');
});

function productionEnv(overrides = {}) {
  return {
    NODE_ENV: 'production',
    JWT_SECRET: strong,
    CORS_ORIGIN: 'https://app.industrix.app,https://admin.industrix.app',
    DATABASE_URL: 'postgres://user:pass@db.internal:5432/industrix',
    API_PUBLIC_URL: 'https://api.industrix.app',
    FIREBASE_PROJECT_ID: 'industrix-prod',
    STORAGE_BUCKET: 'industrix-private-prod',
    // Production uploads must reach private object storage, so the driver and its
    // credentials are part of the boot contract (a missing key used to surface
    // only on the first upload, long after the deploy reported success).
    STORAGE_DRIVER: 'supabase',
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-placeholder',
    AUTH_MODE: 'firebase',
    ...overrides,
  };
}

test('boot: SQLite is refused in production (managed PostgreSQL is the source of truth)', () => {
  const env = productionEnv();
  delete env.DATABASE_URL;
  env.DATABASE_PATH = '/data/industrix.db';
  assert.throws(() => assertProductionConfig(env), /managed PostgreSQL/);
});

test('boot: a development API host is refused in production', () => {
  for (const url of ['http://localhost:4000', 'http://10.0.2.2:4000', 'https://api.industrix.example']) {
    assert.throws(() => assertProductionConfig(productionEnv({ API_PUBLIC_URL: url })), /development host|API_PUBLIC_URL/,
      `expected ${url} to be rejected`);
  }
});

test('boot: Firebase and the private storage bucket are mandatory in production', () => {
  assert.throws(() => assertProductionConfig(productionEnv({ FIREBASE_PROJECT_ID: '' })), /FIREBASE_PROJECT_ID/);
  assert.throws(() => assertProductionConfig(productionEnv({ STORAGE_BUCKET: '' })), /STORAGE_BUCKET/);
});

test('boot: password authentication must be off in production', () => {
  assert.throws(() => assertProductionConfig(productionEnv({ AUTH_MODE: 'hybrid' })), /AUTH_MODE/);
});

test('boot: localhost may never appear in the production origin allowlist', () => {
  assert.throws(
    () => assertProductionConfig(productionEnv({ CORS_ORIGIN: 'https://app.industrix.app,http://localhost:4000' })),
    /development host/,
  );
});

test('boot: a production server process really exits when misconfigured', () => {
  const { spawnSync } = require('node:child_process');
  const path = require('node:path');
  const res = spawnSync(process.execPath, [path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: '', CORS_ORIGIN: '', PORT: '0' },
    encoding: 'utf8',
    timeout: 20000,
  });
  assert.equal(res.status, 1, `expected exit 1, got ${res.status}`);
  assert.match(res.stderr, /Refusing to start|JWT_SECRET must be set/);
});

test('boot: storage is validated at boot, not on the first upload', () => {
  // No driver at all: production must not guess between local disk and a bucket.
  const noDriver = productionEnv();
  delete noDriver.STORAGE_DRIVER;
  assert.throws(() => assertProductionConfig(noDriver), /STORAGE_DRIVER/);

  // Local disk is a dev/test convenience, never a production store.
  assert.throws(() => assertProductionConfig(productionEnv({ STORAGE_DRIVER: 'local' })), /local is dev\/test only/);

  // The Supabase driver needs both halves of its credential pair.
  const noKey = productionEnv();
  delete noKey.SUPABASE_SERVICE_ROLE_KEY;
  assert.throws(() => assertProductionConfig(noKey), /SUPABASE_SERVICE_ROLE_KEY/);
  const noUrl = productionEnv();
  delete noUrl.SUPABASE_URL;
  assert.throws(() => assertProductionConfig(noUrl), /SUPABASE_URL/);

  assert.throws(() => assertProductionConfig(productionEnv({ STORAGE_DRIVER: 's3' })), /Unknown STORAGE_DRIVER/);
});
