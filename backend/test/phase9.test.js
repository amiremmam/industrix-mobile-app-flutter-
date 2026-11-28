'use strict';
// INDUSTRIX Phase 9 tests: security, validation, files, pagination, RBAC depth.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync } = require('node:child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-test9-'));
process.env.DATABASE_PATH = path.join(tmp, 'test.db');
process.env.JWT_SECRET = 'test-secret';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
const backendDir = path.join(__dirname, '..');
execSync('node db/migrate.js', { cwd: backendDir, env: { ...process.env }, stdio: 'pipe' });
execSync('node db/seed.js', { cwd: backendDir, env: { ...process.env }, stdio: 'pipe' });

let server, base;
before(async () => {
  const app = require('../src/app');
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(() => { server.close(); require('../src/db').close(); fs.rmSync(tmp, { recursive: true, force: true }); });

async function call(method, p, body, token) {
  const res = await fetch(base + p, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
async function login(identifier, password) {
  const r = await call('POST', '/auth/login', { identifier, password });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.data;
}

test('security: unauthenticated trading calls are 401; unknown routes 404 JSON', async () => {
  assert.equal((await call('GET', '/rfqs')).status, 401);
  assert.equal((await call('GET', '/orders')).status, 401);
  const nf = await call('GET', '/no-such-route');
  assert.equal(nf.status, 404);
  assert.equal(nf.json.error.code, 'NOT_FOUND');
});

test('security: SQL-injection-ish input is treated as data (no 500)', async () => {
  const r = await call('GET', `/products?q=${encodeURIComponent("' OR 1=1 --")}`);
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json.data));
});

test('validation: RFQ requires items; company verify requires admin permission', async () => {
  const factory = await login('factory@demo.local', 'Factory123!');
  const companies = await call('GET', '/companies', null, factory.accessToken);
  const co = companies.json.data[0];
  const bad = await call('POST', '/rfqs', { buyer_company_id: co.id, title: 'x', items: [] }, factory.accessToken);
  assert.equal(bad.status, 400);
  const verify = await call('PATCH', `/companies/${co.id}/verify`, { verification_status: 'verified' }, factory.accessToken);
  assert.equal(verify.status, 403);
});

test('pagination: limit is capped and total is accurate', async () => {
  const r = await call('GET', '/products?limit=1000&page=1');
  assert.equal(r.status, 200);
  assert.ok(r.json.data.length <= 100);
  assert.ok(r.json.total >= r.json.data.length);
});

test('files: upload validates content; download requires auth', async () => {
  const factory = await login('factory@demo.local', 'Factory123!');
  // Text/plain is no longer accepted: documents must have a verifiable signature
  // (see test/files.test.js) so a renamed executable cannot slip through.
  const plainFd = new FormData();
  plainFd.append('file', new Blob(['hello'], { type: 'text/plain' }), 'note.txt');
  const plain = await fetch(base + '/files', { method: 'POST', headers: { Authorization: `Bearer ${factory.accessToken}` }, body: plainFd });
  assert.equal(plain.status, 400, 'plain text is not an allowed document type');

  const fd = new FormData();
  fd.append('file', new Blob([Buffer.from('%PDF-1.7\ntest\n%%EOF\n')], { type: 'application/pdf' }), 'note.pdf');
  const up = await fetch(base + '/files', { method: 'POST', headers: { Authorization: `Bearer ${factory.accessToken}` }, body: fd });
  const upText = await up.text();
  assert.equal(up.status, 201, upText);
  assert.ok(JSON.parse(upText).data.id);

  const badFd = new FormData();
  badFd.append('file', new Blob(['MZ'], { type: 'application/x-msdownload' }), 'evil.exe');
  const bad = await fetch(base + '/files', { method: 'POST', headers: { Authorization: `Bearer ${factory.accessToken}` }, body: badFd });
  assert.equal(bad.status, 400);

  const noAuth = await fetch(base + '/files/1');
  assert.equal(noAuth.status, 401);
});

test('notifications: quote submission notifies buyer members', async () => {
  const factory = await login('factory@demo.local', 'Factory123!');
  const supplier = await login('supplier@demo.local', 'Supplier123!');
  const companies = await call('GET', '/companies', null, factory.accessToken);
  const fCo = companies.json.data.find(c => c.type === 'factory');
  const sCo = companies.json.data.find(c => c.type === 'supplier');
  const rfq = await call('POST', '/rfqs', { buyer_company_id: fCo.id, title: 'Notify test', items: [{ description: 'x', qty: 1 }], recipient_company_ids: [sCo.id] }, factory.accessToken);
  assert.equal(rfq.status, 201);
  await call('POST', `/rfqs/${rfq.json.data.id}/quotes`, { supplier_company_id: sCo.id, lines: [{ description: 'x', qty: 1, unit_price: 10 }] }, supplier.accessToken);
  const n = await call('GET', '/notifications', null, factory.accessToken);
  assert.equal(n.status, 200);
  assert.ok(n.json.total >= 1);
});

test('notifications: read-all marks every unread notification', async () => {
  const factory = await login('factory@demo.local', 'Factory123!');
  const r = await call('PATCH', '/notifications/read-all', {}, factory.accessToken);
  assert.equal(r.status, 200);
  assert.equal(typeof r.json.data.updated, 'number');
  const n = await call('GET', '/notifications', null, factory.accessToken);
  assert.equal(n.json.data.filter(x => !x.is_read).length, 0);
});

test('settings + translations endpoints', async () => {
  const admin = await login('admin@industrix.local', 'Admin123!');
  const set = await call('PATCH', '/settings', { key: 'vat_rate', value: '0.14' }, admin.accessToken);
  assert.equal(set.status, 200);
  const tr = await call('GET', '/translations?lang=ar');
  assert.equal(tr.status, 200);
  assert.ok(tr.json.data.ui && tr.json.data.ui.app_name);
});
