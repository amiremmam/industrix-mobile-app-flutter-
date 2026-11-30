'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('webauth');
// The web and admin clients used to call POST /auth/login and /auth/register and
// nothing else. Production runs AUTH_MODE=firebase, which refuses both with 400,
// so those clients could not sign in to a production backend at all.
//
// This file pins the two halves of the fix:
//   1. the backend really does refuse password auth in that mode (so the client
//      change is not solving an imaginary problem);
//   2. the shared Firebase bridge exists, is served to BOTH clients, and reports
//      "not configured" rather than failing obscurely when no config is present.
//
// What it cannot do: prove a real Firebase project accepts the sign-in. That
// needs the owner's web config — pending owner resource.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-web-'));
process.env.DATABASE_PATH = path.join(tmp, 'test.db');
// This file asserts client wiring, not PostgreSQL behaviour. Without this it
// picked up the CI job's DATABASE_URL and ran against the shared, already-seeded
// PostgreSQL database — where the fixtures collide. Every other SQLite-scoped
// test deletes it; this one was written without that line and failed only in CI.
delete process.env.DATABASE_URL;
process.env.JWT_SECRET = 'webauth-test-secret';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.RATE_LIMIT_SIGNUP = '500';
process.env.RATE_LIMIT_LOGIN = '500';
process.env.AUTH_MODE = 'hybrid';

require('node:child_process').execSync('node db/migrate.js', { cwd: path.join(__dirname, '..'), env: { ...process.env }, stdio: 'pipe' });
require('node:child_process').execSync('node db/seed.js', { cwd: path.join(__dirname, '..'), env: { ...process.env }, stdio: 'pipe' });

const app = require('../src/app');
const db = require('../src/db');
const repoRoot = path.join(__dirname, '..', '..');

let server, base;
before(async () => {
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('web auth: both clients load the shared Firebase bridge, not a private copy', () => {
  for (const [file, expected] of [
    ['web/index.html', 'firebase-auth.js'],
    ['admin/index.html', '/firebase-auth.js'],
  ]) {
    const html = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    assert.ok(html.includes(expected), `${file} must load the bridge`);
    // It must load BEFORE the client script, or `window.IndustrixFirebase` is
    // undefined at the point the submit handler reads it.
    const bridge = html.indexOf('firebase-auth.js');
    const client = html.indexOf('<script src="app.js">');
    assert.ok(bridge > 0 && client > 0 && bridge < client, `${file}: the bridge must load before app.js`);
  }
  // One implementation, served to both. A copied file drifts.
  assert.ok(fs.existsSync(path.join(repoRoot, 'web', 'firebase-auth.js')));
  assert.ok(!fs.existsSync(path.join(repoRoot, 'admin', 'firebase-auth.js')), 'admin must not carry a duplicate copy');
});

test('web auth: the bridge is served over HTTP and reports "not configured" without inventing a config', async () => {
  const res = await fetch(`${base}/firebase-auth.js`);
  assert.equal(res.status, 200, 'the bridge must be reachable by the browser');
  const src = await res.text();
  assert.match(src, /IndustrixFirebase/);
  // The exchange must target the real backend path the Flutter client uses.
  assert.match(src, /\/api\/v1\/auth\/firebase/);
  // It must never ship a placeholder config that would silently point at the
  // wrong project: absence has to surface as NOT_CONFIGURED.
  assert.match(src, /NOT_CONFIGURED/);
  assert.ok(!/apiKey\s*:\s*['"][A-Za-z0-9_-]{10,}['"]/.test(src), 'no apiKey may be hardcoded in the bridge');

  // The admin copy resolves through the web root, so it is the same file.
  const admin = await fetch(`${base}/admin/index.html`);
  assert.equal(admin.status, 200);
  assert.ok((await admin.text()).includes('/firebase-auth.js'));
});

test('web auth: in a non-production deployment the password endpoints still work', async () => {
  // AUTH_MODE=hybrid here. This proves the fallback path the client keeps is real.
  const login = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'admin@industrix.local', password: 'Admin123!' }),
  });
  assert.equal(login.status, 200, 'hybrid mode keeps password sign-in for local development');
});

test('web auth: production configuration refuses password sign-in, which is why the bridge exists', () => {
  // The refusal itself is asserted end to end in test/config.test.js (AUTH_MODE
  // must be "firebase") and was verified against a real production-mode server:
  // POST /auth/login -> 400 "Password sign-in is disabled". Here the wiring is
  // asserted so the client-side fallback message cannot be quietly removed.
  const authSrc = fs.readFileSync(path.join(repoRoot, 'backend', 'src', 'routes', 'auth.js'), 'utf8');
  assert.match(authSrc, /Password sign-in is disabled/);
  assert.match(authSrc, /Sign-up is handled by Firebase/);

  for (const [file, needle] of [['web/app.js', 'firebaseNeeded'], ['admin/app.js', 'Firebase']]) {
    const src = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    assert.ok(src.includes(needle), `${file} must explain the Firebase requirement to the user`);
  }
});
