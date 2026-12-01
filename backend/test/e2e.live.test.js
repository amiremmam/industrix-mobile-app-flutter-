'use strict';
// End-to-end: boots the real server process and drives it over HTTP exactly like
// the Flutter app does (login -> read token -> authenticated calls). This is the
// evidence that a client pointed at this API can actually sign in and work.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execSync } = require('node:child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-e2e-'));
const dbPath = path.join(tmp, 'e2e.db');
const env = {
  ...process.env,
  NODE_ENV: 'development',
  PORT: String(4100 + Math.floor(Math.random() * 300)),
  DATABASE_PATH: dbPath,
  JWT_SECRET: 'e2e-secret-that-is-long-enough-for-tests-1234',
  UPLOAD_DIR: path.join(tmp, 'uploads'),
  CORS_ORIGIN: 'https://app.industrix.local',
};
const backendDir = path.join(__dirname, '..');
let child;
const base = `http://127.0.0.1:${env.PORT}/api/v1`;

before(async () => {
  execSync('node db/migrate.js', { cwd: backendDir, env, stdio: 'pipe' });
  execSync('node db/seed.js', { cwd: backendDir, env, stdio: 'pipe' });
  child = spawn(process.execPath, ['src/server.js'], { cwd: backendDir, env, stdio: 'pipe' });

  // Readiness is proven by the API answering, not by a log line: log output is
  // filtered by LOG_LEVEL and must never be a test dependency.
  let output = '';
  let exitInfo = null;
  let lastProbeError = 'no response';
  child.stdout.on('data', (d) => { output += d.toString(); });
  child.stderr.on('data', (d) => { output += d.toString(); });
  child.on('error', (error) => { exitInfo = `spawn error: ${error.message}`; });
  child.on('exit', (code, signal) => { exitInfo = `server exited code=${code} signal=${signal}`; });

  const deadline = Date.now() + 25000;
  for (;;) {
    if (exitInfo) throw new Error(`${exitInfo}\n${output}`);
    if (/Refusing to start/.test(output)) throw new Error(output);
    if (/EADDRINUSE/.test(output)) throw new Error(`port ${env.PORT} is already in use:\n${output}`);
    try {
      const res = await fetch(`http://127.0.0.1:${env.PORT}/api/v1/health`, { signal: AbortSignal.timeout(2000) });
      if (res.ok) break;
      lastProbeError = `HTTP ${res.status}`;
    } catch (err) {
      lastProbeError = `${err.name}: ${err.message}${err.cause ? ` (${err.cause.message})` : ''}`;
    }
    if (Date.now() > deadline) throw new Error(`server did not start within 25s (pid ${child.pid}; last probe ${lastProbeError}):\n${output}`);
    await new Promise((r) => setTimeout(r, 250));
  }
});

after(() => {
  if (child) child.kill('SIGTERM');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('e2e: health endpoint reports the running environment', async () => {
  const res = await fetch(`${base}/health`);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.data.status, 'ok');
  assert.equal(body.data.env, 'development');
});

test('e2e: real login returns tokens the app can persist and reuse', async () => {
  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'factory@demo.local', password: 'Factory123!' }),
  });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.ok(body.data.accessToken.split('.').length === 3, 'JWT shape');
  assert.ok(body.data.refreshToken.length >= 32, 'refresh token present');

  // Use the access token like the mobile client does.
  const me = await fetch(`${base}/me`, { headers: { Authorization: `Bearer ${body.data.accessToken}` } });
  assert.equal(me.status, 200);
  const profile = await me.json();
  assert.equal(profile.data.email, 'factory@demo.local');

  // Refresh flow used by ApiClient on 401.
  const refreshed = await fetch(`${base}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: body.data.refreshToken }),
  });
  const fresh = await refreshed.json();
  assert.equal(refreshed.status, 200);
  assert.ok(fresh.data.accessToken);
  assert.notEqual(fresh.data.refreshToken, body.data.refreshToken, 'refresh token rotates');

  // The old refresh token must be dead after rotation.
  const reuse = await fetch(`${base}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: body.data.refreshToken }),
  });
  assert.equal(reuse.status, 401, 'rotated refresh token must be rejected');
});

test('e2e: authenticated mobile read paths return Arabic content as UTF-8', async () => {
  const login = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'factory@demo.local', password: 'Factory123!' }),
  });
  const { data } = await login.json();
  const headers = { Authorization: `Bearer ${data.accessToken}` };

  for (const p of ['/products?limit=5', '/companies?limit=5', '/rfqs?limit=5', '/orders?limit=5', '/notifications?limit=5']) {
    const res = await fetch(base + p, { headers });
    assert.equal(res.status, 200, `${p} should be 200`);
    const body = await res.json();
    assert.ok(Array.isArray(body.data), `${p} returns a list`);
    assert.equal(typeof body.total, 'number', `${p} returns paging totals`);
  }
  const products = await (await fetch(`${base}/products?limit=1`, { headers })).json();
  assert.match(products.data[0].name_ar, /[\u0600-\u06FF]/, 'Arabic names survive the round trip');
});

test('e2e: CORS allows the configured origin and rejects others', async () => {
  const allowed = await fetch(`${base}/health`, { headers: { Origin: 'https://app.industrix.local' } });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://app.industrix.local');

  const blocked = await fetch(`${base}/health`, { headers: { Origin: 'https://evil.example' } });
  assert.equal(blocked.status, 403);
  const blockedBody = await blocked.json();
  assert.equal(blockedBody.error.code, 'CORS_FORBIDDEN');
});

test('e2e: unauthenticated and over-limit requests are refused', async () => {
  assert.equal((await fetch(`${base}/orders`)).status, 401);
  const bad = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'factory@demo.local', password: 'wrong-password' }),
  });
  assert.equal(bad.status, 401);
});
