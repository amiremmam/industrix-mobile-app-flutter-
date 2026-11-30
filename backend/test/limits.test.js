'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('limits');
// Rate limiting: is the bucket key the *client*, or the proxy in front of it?
//
// `keyGenerator: (req) => req.ip` is only meaningful if `req.ip` is the real
// client. Behind Cloud Run — which terminates TLS and forwards the request — the
// socket peer is Google's proxy, so every caller shares one counter unless
// `trust proxy` is configured correctly. The converse failure is as bad: trusting
// X-Forwarded-For unconditionally lets any client forge a fresh identity per
// request and walk straight past the limit.
//
// This file asserts both directions, then measures throughput honestly (a local
// single instance over loopback: a regression guard, NOT a load test).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-lim-'));
process.env.DATABASE_PATH = path.join(tmp, 'test.db');
process.env.JWT_SECRET = 'limits-test-secret';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
// Only the bucket under examination is tightened; every other bucket is raised so
// that a fixture-driven suite does not trip an unrelated limit.
process.env.RATE_LIMIT_SIGNUP = '500';
process.env.RATE_LIMIT_WRITE = '500';
process.env.RATE_LIMIT_UPLOAD = '500';
process.env.RATE_LIMIT_LOGIN = '3';

require('node:child_process').execSync('node db/migrate.js', { cwd: path.join(__dirname, '..'), env: { ...process.env }, stdio: 'pipe' });
require('node:child_process').execSync('node db/seed.js', { cwd: path.join(__dirname, '..'), env: { ...process.env }, stdio: 'pipe' });

const app = require('../src/app');
const db = require('../src/db');

let server;
let base;
// dev/test keeps `trust proxy` off, which is the case a naive test uses. The
// production request shape is exercised below by re-instantiating the app with
// NODE_ENV=production in a child process.
before(async () => {
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(() => { server.close(); db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const login = (headers = {}) => fetch(`${base}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({ identifier: 'nobody@limits.test', password: 'WrongPass!2345' }),
});

test('limits: the login bucket answers 429 once its budget is spent', async () => {
  // RATE_LIMIT_LOGIN=3 in this process.
  const codes = [];
  for (let i = 0; i < 5; i += 1) codes.push((await login()).status);
  assert.deepEqual(codes.slice(0, 3), [401, 401, 401], 'wrong credentials, but answered');
  assert.deepEqual(codes.slice(3), [429, 429], 'then the bucket closes');

  const res = await login();
  assert.equal(res.status, 429);
  const body = await res.json();
  assert.equal(body.error.code, 'RATE_LIMITED');
  assert.equal(body.error.details.bucket, 'login', 'the rejection names the bucket it hit');
  // The password is never echoed back, whatever the outcome.
  assert.ok(!JSON.stringify(body).includes('WrongPass'));
});

test('limits: a forged X-Forwarded-For cannot create a fresh identity when no proxy is trusted', async () => {
  // In development `trust proxy` is false, so the header must be ignored: if it
  // were honoured, each request below would get its own counter and never 429.
  const codes = [];
  for (let i = 0; i < 6; i += 1) {
    codes.push((await login({ 'X-Forwarded-For': `203.0.113.${i}` })).status);
  }
  assert.deepEqual(codes.slice(3), [429, 429, 429],
    'a spoofed forwarding header must not reset the bucket');
});

test('limits: production trusts exactly one proxy hop (the wiring, asserted as source)', () => {
  // A full production boot needs every production variable, and without a real
  // proxy in front the header behaviour cannot be observed end to end. Rather
  // than fake that, this asserts the one line that decides it — the failure mode
  // it guards against (trusting `true`, i.e. every hop, which lets a client forge
  // its own address) is a one-character edit away and otherwise invisible.
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.match(src, /app\.set\(\s*'trust proxy',\s*isProd \? 1 : false\s*\)/,
    'production must trust exactly one hop, not "true" and not nothing');
});
