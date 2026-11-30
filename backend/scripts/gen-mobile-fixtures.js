#!/usr/bin/env node
'use strict';
// Capture REAL backend payloads as Dart-test fixtures.
//
// The shape test is only worth something if the fixture comes from the server rather
// than from my imagination. This boots the app against a throwaway SQLite database,
// seeds it, logs in, calls the endpoints the mobile client uses, and writes the raw
// bodies to mobile/test/fixtures/.
//
// Committed output + a test that compares a fresh capture is what turns "the API
// contract changed" into a red build instead of a runtime surprise on a phone.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-fix-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'f.db');
process.env.JWT_SECRET = 'fixtures-secret-0123456789abcd';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.LOG_LEVEL = 'error';
process.env.RATE_LIMIT_LOGIN = '500';
delete process.env.DATABASE_URL;
delete process.env.PGLITE;

const outDir = path.join(__dirname, '..', '..', 'mobile', 'test', 'fixtures');

(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  const app = require('../src/app');
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;

  const call = async (method, p, body, token) => {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body == null ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };

  const login = await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' });
  if (login.status !== 200) throw new Error(`login failed: ${JSON.stringify(login.body)}`);
  const token = login.body.data.accessToken;

  // The endpoints the mobile client actually uses. Adding one here is how a new
  // screen gets its contract pinned.
  const captures = {
    login: login.body,
    meta_flags: (await call('GET', '/meta/flags', null, token)).body,
    products: (await call('GET', '/products?limit=3', null, token)).body,
    taxonomy_roots: (await call('GET', '/taxonomy/schemes', null, token)).body,
    orders: (await call('GET', '/orders', null, token)).body,
    rfqs: (await call('GET', '/rfqs', null, token)).body,
    notifications: (await call('GET', '/notifications', null, token)).body,
    me: (await call('GET', '/me', null, token)).body,
    companies_ratings: (await call('GET', '/companies/1/ratings', null, token)).body,
  };

  // NORMALISATION — necessary, and the reason is worth recording. Two runs of this
  // script produced different files: the JWT carries an expiry timestamp, and a
  // freshly seeded database assigns different row ids. A "the committed fixtures are
  // still fresh" test over unstable output would fail for no reason and be disabled.
  // So volatile values are replaced with stable placeholders; the STRUCTURE — which is
  // what the Dart test asserts — is preserved exactly.
  const isoLike = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/;
  const normalise = (node, keyHint) => {
    if (Array.isArray(node)) return node.map((v) => normalise(v, keyHint));
    if (node && typeof node === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(node)) out[k] = normalise(v, k);
      return out;
    }
    if (typeof node === 'string') {
      if (isoLike.test(node)) return '<timestamp>';
      if (keyHint === 'accessToken' || keyHint === 'refreshToken') {
        // Keep the "it is a token" fact, drop the value.
        return node.includes('.') ? '<jwt>' : '<token>';
      }
      if (/^[A-Za-z0-9_-]{20,}$/.test(node) && /token|hash|key/i.test(keyHint || '')) return '<opaque>';
    }
    return node;
  };

  fs.mkdirSync(outDir, { recursive: true });
  const manifest = [];
  for (const [name, raw] of Object.entries(captures)) {
    const body = normalise(raw, name);
    const file = path.join(outDir, `${name}.json`);
    fs.writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
    manifest.push({
      name,
      // `data` is either an object or an array; record which, because that distinction
      // is itself part of the contract (my first draft of the Dart test got it wrong).
      shape: Array.isArray(body && body.data) ? 'array' : (body && body.data ? 'object' : 'none'),
      keys: body && body.data && !Array.isArray(body.data) ? Object.keys(body.data).sort() : [],
    });
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`wrote ${manifest.length} fixtures to ${outDir}`);
  server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
