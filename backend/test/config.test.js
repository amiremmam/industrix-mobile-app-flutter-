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
  const ok = assertProductionConfig({ NODE_ENV: 'production', JWT_SECRET: strong, CORS_ORIGIN: 'https://app.example.com', DATABASE_PATH: '/data/industrix.db' });
  assert.equal(ok.jwtSecret, strong);
  assert.deepEqual(ok.origins, ['https://app.example.com']);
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
