'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('phase0');
// ─────────────────────────────────────────────────────────────────────────────
// Phase 0 — the gates.
//
// These are not feature tests. They are the properties that keep later phases
// honest: the route table cannot drift from the mobile client, a phase cannot land
// switched on, a permission cannot be assumed, and a migration cannot arrive without
// its scope document.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-p0-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'p0.db');
process.env.JWT_SECRET = 'phase0-secret-0123456789abcdef';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.RATE_LIMIT_SIGNUP = '500';
process.env.RATE_LIMIT_LOGIN = '500';
delete process.env.DATABASE_URL;
delete process.env.PGLITE;

const repoRoot = path.join(__dirname, '..', '..');
const backendDir = path.join(__dirname, '..');
let server; let base; let db; let meta; let flags; let tok;

async function call(method, p, body, token) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body == null ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}

before(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  meta = require('../src/meta');
  flags = require('../src/flags');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  // `fetch failed` is what this file reported, intermittently, under load. It is the
  // least useful message Node can produce, so the retry below turns "it failed" into
  // either a pass or a message that says what actually happened. A socket that refuses
  // a connection is not a business-rule failure and must not be reported as one.
  let retriesUsed = 0;
  const callWithRetry = async (attempts = 5) => {
    let last;
    for (let i = 0; i < attempts; i += 1) {
      try {
        return await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' });
      } catch (e) {
        last = e;
        retriesUsed += 1;
        await new Promise((r) => { setTimeout(r, 100 * (i + 1)); });
      }
    }
    throw new Error(`login could not reach the listener after ${attempts} attempts: ${last && last.cause ? last.cause.code : last}`);
  };
  const login = await callWithRetry();
  if (retriesUsed > 0) console.error(`[phase0] login needed ${retriesUsed} retr(ies): the listener was not accepting connections`);
  assert.equal(login.status, 200, JSON.stringify(login.json));
  tok = login.json.data.accessToken;
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ── The route table is the truth ────────────────────────────────────────────
test('contract: every path the meta module reports is actually served', async () => {
  const reported = meta.allRoutes();
  assert.ok(reported.length > 50, `expected a real route table, got ${reported.length}`);

  // Liveness, not introspection: ask the SERVER. A path that meta believes in but
  // the app does not mount answers 404 with a router-level body; one that exists
  // answers anything else (401 for auth-guarded, 200, 400 …).
  const specious = [];
  for (const r of reported) {
    // Skip the introspection endpoint itself to avoid recursion in the assertion.
    if (r.path === '/api/v1/meta/routes') continue;
    const res = await fetch(`${base}${r.path.replace('/api/v1', '')}`, {
      method: r.methods.includes('GET') ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
      body: r.methods.includes('GET') ? undefined : '{}',
    });
    if (res.status === 404) {
      const body = await res.json().catch(() => ({}));
      // A 404 from `notFound()` carries a message; a 404 from the router carries the
      // framework's HTML. Either way, a routed path answering 404 means the meta list
      // has a phantom.
      if (body && body.error && /not (found|Found)/i.test(body.error.message || '')) continue; // real handler, real 404
      specious.push(`${r.methods.join('|')} ${r.path}`);
    }
  }
  assert.deepEqual(specious, [], `meta reports paths the app does not serve: ${specious.join(', ')}`);
});

test('contract: the committed Dart path list equals a fresh generation', () => {
  // The file is generated from the live table. If a route was added and the file not
  // regenerated, this fails — which is the whole point.
  const dartPath = path.join(repoRoot, 'mobile', 'lib', 'core', 'api', 'generated_paths.dart');
  assert.ok(fs.existsSync(dartPath), 'generated_paths.dart is missing; run npm run gen:mobile-paths');
  const before_ = fs.readFileSync(dartPath, 'utf8');
  execFileSync(process.execPath, [path.join(backendDir, 'scripts', 'gen-mobile-paths.js')], {
    cwd: backendDir, env: { ...process.env }, stdio: 'pipe',
  });
  const after_ = fs.readFileSync(dartPath, 'utf8');
  assert.equal(after_, before_,
    'generated_paths.dart was stale and has been regenerated — commit it (npm run gen:mobile-paths)');
});

test('contract: the Dart list contains no path the server does not have', () => {
  const dart = fs.readFileSync(path.join(repoRoot, 'mobile', 'lib', 'core', 'api', 'generated_paths.dart'), 'utf8');
  const listed = [...dart.matchAll(/^\s+'([^']+)',$/gm)].map((m) => m[1]);
  const served = new Set(meta.allRoutes().map((r) => r.path.slice('/api/v1'.length)));
  const phantom = listed.filter((p) => !served.has(p));
  assert.deepEqual(phantom, [], `the Dart list names paths the backend does not serve: ${phantom.join(', ')}`);
  // And nothing is silently missing from it.
  assert.equal(listed.length, served.size, 'the Dart list and the live table disagree on size');
});

test('contract: the committed fixtures match a fresh capture', async () => {
  // Same reasoning as the Dart path list: the fixtures are captured from the server,
  // so a contract change reaches CI. Normalised for timestamps and tokens (see
  // scripts/gen-mobile-fixtures.js) — without that this test would fail on every run
  // for reasons that have nothing to do with the contract.
  const fixDir = path.join(repoRoot, 'mobile', 'test', 'fixtures');
  const snapshot = () => fs.readdirSync(fixDir).filter((f) => f.endsWith('.json'))
    .map((f) => `${f}:${fs.readFileSync(path.join(fixDir, f), 'utf8')}`).sort().join('\n');
  const before_ = snapshot();
  // ASYNCHRONOUS on purpose. `execFileSync` blocks this process — and this process is
  // also the HTTP server other tests in this file are talking to. Blocking it for the
  // ~4s the generator takes starves both sides' keep-alive timers at once, and when it
  // resumes the server closes the idle socket while the client sends the next request
  // on it. The symptom was a ~50% intermittent `ECONNRESET` (reported as the useless
  // "fetch failed") on whichever test came next. Found by logging `e.cause.code`, not
  // by guessing: it is a socket race, not a business-rule failure.
  await execFileAsync(process.execPath, [path.join(backendDir, 'scripts', 'gen-mobile-fixtures.js')], {
    cwd: backendDir, env: { ...process.env },
  });
  const after_ = snapshot();
  assert.equal(after_, before_,
    'mobile/test/fixtures were stale and have been regenerated — commit them (npm run gen:mobile-fixtures)');
});

test('contract: the capture covers the endpoints the app actually calls', () => {
  const manifest = JSON.parse(fs.readFileSync(
    path.join(repoRoot, 'mobile', 'test', 'fixtures', 'manifest.json'), 'utf8'));
  const names = manifest.map((m) => m.name);
  for (const required of ['login', 'products', 'orders', 'rfqs', 'me', 'meta_flags']) {
    assert.ok(names.includes(required), `no fixture captured for ${required}`);
  }
  // The shape of `data` is part of the contract, and a Dart test asserts against it.
  const products = manifest.find((m) => m.name === 'products');
  assert.equal(products.shape, 'array', '/products data is a list, not a nested object');
});

// ── Flags land dark ─────────────────────────────────────────────────────────
test('flags: every roadmap gate is OFF on a clean database', () => {
  const gated = ['services.installation', 'services.consultation', 'hub.consolidation',
    'rfq.negotiation', 'finance.settlement', 'comms.threads'];
  for (const key of gated) {
    assert.equal(flags.isEnabled(key), false, `${key} must default to off: a phase lands dark`);
  }
  // The pre-existing flags are untouched by this phase.
  for (const key of ['matching.auto_match', 'cart.multi_vendor', 'payments.enabled']) {
    assert.equal(flags.isEnabled(key), true, `${key} must keep its previous default`);
  }
});

test('flags: an unknown flag is still a loud error, not a silent default', () => {
  assert.throws(() => flags.isEnabled('does.not.exist'), /Unknown feature flag/);
});

test('http: /meta/flags reports the gates and does not leak operator fields', async () => {
  const r = await call('GET', '/meta/flags', null, tok);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const byKey = new Map(r.json.data.map((f) => [f.key, f]));
  assert.equal(byKey.get('services.installation').enabled, false);
  // `updated_by` is who flipped a flag — operator information, not client information.
  assert.deepEqual(Object.keys(byKey.get('matching.auto_match')).sort(),
    ['description', 'enabled', 'key', 'source']);
});

test('http: /meta/routes and /meta/flags both refuse an anonymous caller', async () => {
  for (const p of ['/meta/routes', '/meta/flags']) {
    const r = await call('GET', p);
    assert.equal(r.status, 401, `${p} leaked to an anonymous caller`);
  }
});

// ── Permissions exist and are granted as documented ─────────────────────────
test('permissions: the five gates exist with the documented grants', () => {
  // The seed grants super_admin EVERY permission, so it legitimately appears in each
  // list. An earlier draft of this test expected otherwise and failed — the test was
  // wrong, the data was right.
  const expected = {
    'services.provide': ['freelancer', 'installer'],
    'hub.operate': ['logistics'],
    'finance.view': ['staff'],
    'finance.settle': [],
    'finance.refund': [],
  };
  for (const [perm, roles] of Object.entries(expected)) {
    const row = db.get('SELECT id FROM permissions WHERE key = ?', [perm]);
    assert.ok(row, `permission ${perm} is missing`);
    const granted = db.query(
      `SELECT r.key FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
        WHERE rp.permission_id = ? ORDER BY r.key`, [row.id]).map((x) => x.key);
    assert.deepEqual(granted, [...roles, 'super_admin'].sort(),
      `grants for ${perm} differ from the scope document`);
  }
});

test('permissions: finance.settle is not granted to staff', () => {
  const row = db.get('SELECT id FROM permissions WHERE key = ?', ['finance.settle']);
  const staff = db.get("SELECT id FROM roles WHERE key = 'staff'");
  const has = db.get('SELECT 1 AS x FROM role_permissions WHERE role_id = ? AND permission_id = ?',
    [staff.id, row.id]);
  assert.equal(has, undefined, 'releasing a settlement must not be a staff capability');
});

test('contract: every router mounted in app.js is in the route table', () => {
  // The route table is what generates the mobile path list, and it is hand-maintained.
  // Phase 4's `finance` router was mounted in app.js and missing from that list, so eight
  // real endpoints were invisible and NOTHING failed: the generator simply did not know
  // they existed. A mount is a promise that the route is reachable; the table must keep it.
  const appSrc = fs.readFileSync(path.join(backendDir, 'src', 'app.js'), 'utf8');
  const mounted = [...appSrc.matchAll(/app\.use\('[^']+',\s*require\('\.\/routes\/([a-z_]+)'\)\)/g)]
    .map((m) => m[1]);
  assert.ok(mounted.length >= 8, `expected the routers to be discoverable, saw ${mounted.length}`);
  const meta = require('../src/meta');
  const missing = mounted.filter((name) => !meta.ROUTE_MODULES.includes(name));
  assert.deepEqual(missing, [],
    `routers mounted in app.js but absent from meta.ROUTE_MODULES (their routes are `
    + `invisible to /meta/routes and to the generated mobile list): ${missing.join(', ')}`);
  // And the reverse: a module in the table that is never mounted is dead weight that
  // would still generate paths the server does not serve.
  const unmounted = meta.ROUTE_MODULES.filter((name) => !mounted.includes(name));
  assert.deepEqual(unmounted, [], `listed but never mounted: ${unmounted.join(', ')}`);
});

// ── The phase-scope guard ───────────────────────────────────────────────────
test('process: every migration from 014 onward has a scope document', () => {
  const migDir = path.join(backendDir, 'db', 'migrations');
  const phasesDir = path.join(repoRoot, 'docs', 'phases');
  const files = fs.readdirSync(migDir).filter((f) => /^\d{3}_.*\.sql$/.test(f));
  // 001–013 predate the rule; the guard starts where the rule was imposed.
  const LEGACY_MAX = 13;
  // Scope documents are named per PHASE, not per migration number (a phase may own
  // several migrations). So the guard checks that the migration's number or filename
  // is NAMED by some scope document — not that a file exists with a matching name.
  // That is the honest property: "this migration was declared in advance".
  const docs = fs.existsSync(phasesDir)
    ? fs.readdirSync(phasesDir).filter((f) => /-scope\.md$/.test(f))
        .map((f) => fs.readFileSync(path.join(phasesDir, f), 'utf8'))
    : [];
  const missing = [];
  for (const f of files) {
    const n = Number(f.slice(0, 3));
    if (n <= LEGACY_MAX) continue;
    const named = docs.some((body) => body.includes(f) || new RegExp(`migrations/0*${n}_`).test(body));
    if (!named) missing.push(f);
  }
  assert.deepEqual(missing, [], `migrations without docs/phases/NN-scope.md: ${missing.join(', ')}`);
});

test('process: 014 is expand-only under the existing rollback guard', () => {
  const sql = fs.readFileSync(path.join(backendDir, 'db', 'migrations', '014_phase0_gates.sql'), 'utf8')
    .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  for (const [re, name] of [[/\bDROP\s+TABLE\b/i, 'DROP TABLE'], [/\bDROP\s+COLUMN\b/i, 'DROP COLUMN'],
    [/\bTRUNCATE\b/i, 'TRUNCATE'], [/\bRENAME\s+TO\b/i, 'RENAME']]) {
    assert.ok(!re.test(sql), `014 uses ${name}`);
  }
});
