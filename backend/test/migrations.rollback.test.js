'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('migrations.rollback');
// Migration safety: can the PREVIOUS release serve traffic on the NEW schema?
//
// A rollback re-points Cloud Run at the previous image. Migrations are not
// rolled back (docs/phase-10-deployment-readiness.md says so), which means the
// real question is not "can we undo the migration" but "does release N-1 still
// work against schema N". That is what this file answers, with the actual code
// from a previous commit rather than a hand-written approximation of it.
//
// Method:
//   1. In a child process, check out the previous release's `backend/src` from
//      git into a temp directory.
//   2. Build the NEW schema with today's migrations (this is the state production
//      is in immediately after a migration and before the new revision is live).
//   3. Boot the OLD server code against that schema and drive the core flows.
//   4. Assert the schema did not need a destructive change to get there.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync, spawn } = require('node:child_process');

const backendDir = path.join(__dirname, '..');
const repoRoot = path.join(backendDir, '..');

// The last release that predates the current migration set. Pinned by hash so the
// test means the same thing forever; if it ever becomes unreachable the test
// fails loudly rather than silently skipping.
//
// The hash was 81084a4 until history was rewritten to purge the legacy
// industrix.db from every commit (git-filter-repo). Every commit id after the
// original upload changed; eac353b is the same commit by content and subject
// ("docs: STATUS.md points at the final green run 46129582835"). If history is
// ever rewritten again, re-resolve by subject rather than by hash.
const PREVIOUS_RELEASE = 'eac353b';

function git(args) {
  return execSync(`git ${args}`, { cwd: repoRoot, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
}

test('migrations: no migration deletes or rewrites data (expand/contract, expand half)', () => {
  const dir = path.join(backendDir, 'db', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(files.length >= 6, 'all migrations are present');

  const forbidden = [
    [/\bDROP\s+TABLE\b/i, 'DROP TABLE'],
    [/\bDROP\s+COLUMN\b/i, 'DROP COLUMN'],
    [/\bTRUNCATE\b/i, 'TRUNCATE'],
    [/\bRENAME\s+TO\b/i, 'RENAME'],
    [/\bALTER\s+COLUMN\b[^;]*\bTYPE\b/i, 'ALTER COLUMN … TYPE'],
  ];
  for (const file of files) {
    const sql = fs
      .readFileSync(path.join(dir, file), 'utf8')
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    for (const [pattern, name] of forbidden) {
      assert.ok(!pattern.test(sql), `${file} uses ${name}: a rollback to the previous release would break`);
    }
  }
});

test('migrations: the previous release still serves traffic on today\'s schema', async (t) => {
  let previousHead;
  try {
    previousHead = git(`rev-parse --verify ${PREVIOUS_RELEASE}^{commit}`).trim();
  } catch {
    // actions/checkout fetches a single commit by default, so the previous
    // release is genuinely absent from a shallow clone. Failing here would make
    // the suite red for a reason that is not a defect; passing silently would
    // claim coverage that does not exist. So it is reported as a SKIP with the
    // reason, and `ci.yml` checks out full history for this job so the skip does
    // not happen there. Verified: a --depth 1 clone cannot resolve 81084a4.
    if (process.env.REQUIRE_ROLLBACK_TEST === '1') {
      assert.fail(`${PREVIOUS_RELEASE} is unreachable and REQUIRE_ROLLBACK_TEST=1: full history was requested`);
    }
    // node:test marks a test with t.skip() but STILL runs the rest of the body,
    // so the skip must be followed by an unconditional return (verified: without
    // it the test failed instead of skipping).
    t.skip(`${PREVIOUS_RELEASE} is not in this clone (shallow checkout) — CI sets REQUIRE_ROLLBACK_TEST=1 so this cannot be skipped`);
    return;
  }
  assert.ok(previousHead.length === 40);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-rollback-'));
  const oldSrc = path.join(tmp, 'old-src');
  fs.mkdirSync(oldSrc, { recursive: true });

  // Extract the old backend source tree (src + db) from git history.
  const archive = path.join(tmp, 'old.tar');
  git(`archive --format=tar -o ${archive} ${PREVIOUS_RELEASE} backend/src backend/db`);
  execSync(`tar -xf ${archive} -C ${tmp}`, { stdio: 'pipe' });
  fs.renameSync(path.join(tmp, 'backend', 'src'), oldSrc);
  const oldDbDir = path.join(tmp, 'backend', 'db');

  // The old code requires its dependencies from a node_modules that sits above it.
  fs.symlinkSync(path.join(backendDir, 'node_modules'), path.join(tmp, 'node_modules'), 'dir');
  // And its package.json must be found by require('express') module resolution.
  fs.copyFileSync(path.join(backendDir, 'package.json'), path.join(tmp, 'package.json'));

  const dbFile = path.join(tmp, 'rollback.db');
  const env = {
    ...process.env,
    DATABASE_PATH: dbFile,
    JWT_SECRET: 'rollback-test-secret',
    UPLOAD_DIR: path.join(tmp, 'uploads'),
    NODE_ENV: 'test',
    PORT: '0',
    LOG_LEVEL: 'error',
    RATE_LIMIT_SIGNUP: '500',
    RATE_LIMIT_LOGIN: '500',
    RATE_LIMIT_WRITE: '500',
    RATE_LIMIT_UPLOAD: '500',
  };
  delete env.DATABASE_URL;
  delete env.PGLITE;

  // Build the NEW schema with TODAY's migrations, then seed it. The seed has to
  // run BEFORE the old release boots: without real rows the old code answers 401
  // and never touches most columns, so the test would pass for the wrong reason
  // (caught by renaming users.account_type — the first version still passed).
  execSync('node db/migrate.js', { cwd: backendDir, env, stdio: 'pipe' });
  execSync('node db/seed.js', { cwd: backendDir, env, stdio: 'pipe' });

  // Boot the OLD server against it.
  // Pick a fixed free port: PORT=0 logs the requested 0, not the bound port, so
  // the log cannot be used to discover it.
  const net = require('node:net');
  const port = await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
  env.PORT = String(port);

  const server = spawn(process.execPath, [path.join(oldSrc, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  server.stdout.on('data', (c) => { log += c; });
  server.stderr.on('data', (c) => { log += c; });

  try {
    // Wait for the port to accept a connection rather than for a log line.
    const deadline = Date.now() + 30000;
    for (;;) {
      if (server.exitCode !== null) assert.fail(`the previous release exited ${server.exitCode}: ${log.slice(-600)}`);
      try {
        const probe = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
        if (probe.status === 200) break;
      } catch { /* not up yet */ }
      if (Date.now() > deadline) assert.fail(`the previous release never answered: ${log.slice(-600)}`);
      await new Promise((r) => setTimeout(r, 250));
    }

    const base = `http://127.0.0.1:${port}/api/v1`;
    const get = async (p) => {
      const res = await fetch(base + p);
      return { status: res.status, body: await res.json().catch(() => ({})) };
    };

    // The flows the previous release must keep serving after a migration.
    const health = await get('/health');
    assert.equal(health.status, 200, `old release /health failed: ${JSON.stringify(health.body)}`);

    const ready = await get('/ready');
    assert.equal(ready.status, 200, `old release /ready failed on the new schema: ${JSON.stringify(ready.body)}`);

    const products = await get('/products?limit=5');
    assert.equal(products.status, 200, `old release /products failed: ${JSON.stringify(products.body)}`);

    const login = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin@industrix.local', password: 'Admin123!' }),
    });
    const loginBody = await login.json().catch(() => ({}));
    assert.equal(login.status, 200,
      `the previous release must be able to authenticate on the new schema: ${JSON.stringify(loginBody)}`);
    const token = loginBody.data && loginBody.data.accessToken;
    assert.ok(token, 'the previous release issued a token');
    const authed = { Authorization: `Bearer ${token}` };

    // A rename does not necessarily raise: SQLite can return NULL for a missing
    // column and the old JSON serialiser then DROPS the field (`undefined`), so
    // status codes alone miss an entire class of breakage. Confirmed the hard
    // way: renaming users.account_type left every endpoint answering 200 while
    // the field silently disappeared.
    //
    // The field is asserted on /auth/login, because that is where this release
    // actually serialises it. /me spreads a narrower projection and does NOT
    // contain account_type even on a clean schema — a first attempt asserted it
    // there and failed on healthy code, which is how that was discovered.
    const loginUser = loginBody.data && loginBody.data.user;
    assert.ok(loginUser, 'the previous release returned a user object on login');
    for (const field of ['id', 'account_type', 'account_state']) {
      assert.notEqual(loginUser[field], undefined,
        `the previous release lost "${field}" from the login payload on the new schema `
        + '(a rename returns null instead of raising, so the status stays 200)');
    }
    const meBody = await fetch(`${base}/me`, { headers: authed }).then((r) => r.json());
    for (const field of ['id', 'account_state']) {
      assert.notEqual((meBody.data || meBody)[field], undefined,
        `the previous release lost "${field}" from /me on the new schema`);
    }

    // Endpoints whose SQL reads the columns the migrations added. Each one is a
    // place a destructive migration would surface as a 500 in production.
    for (const [endpoint, label] of [
      ['/me', 'identity (reads users.* including account_type/account_state)'],
      ['/rfqs?limit=5', 'trading (reads rfqs/companies/members)'],
      ['/orders?limit=5', 'orders'],
      ['/companies?limit=5', 'companies'],
      ['/notifications?limit=5', 'notifications'],
      ['/admin/stats', 'admin aggregate'],
    ]) {
      const res = await fetch(base + endpoint, { headers: authed });
      assert.equal(res.status, 200,
        `the previous release must serve ${endpoint} on the new schema — ${label} (got ${res.status})`);
    }

    assert.ok(!/no such column|column .* does not exist|SQLITE_ERROR/i.test(log),
      `the previous release logged a schema error: ${log.slice(-800)}`);
  } finally {
    server.kill('SIGKILL');
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
