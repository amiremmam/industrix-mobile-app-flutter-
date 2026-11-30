'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('postgres.parity');
// PostgreSQL parity test: runs the REAL migrations, seed and HTTP API against
// PostgreSQL (PGlite/wasm — the same PostgreSQL SQL surface as a managed instance)
// and asserts the business flows behave identically to SQLite.
//
// This is how the production database is verified inside CI, where no managed
// PostgreSQL instance is reachable.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// PGlite keeps the database inside this process, so migrations, seed and the API
// all run here (a child process would get its own empty database).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-pg-'));
process.env.PGLITE = '1';
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'postgres-parity-secret-0123456789abcdef';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
delete process.env.DATABASE_PATH;
delete process.env.PG_URL;

let server;
let base;

before(async () => {
  require('../db/migrate.js');
  const { runSeed } = require('../db/seed.js');
  await runSeed();
  const app = require('../src/app');
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* already closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function call(method, p, body, token) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

test('pg: driver selected PostgreSQL, not SQLite', () => {
  const db = require('../src/db');
  assert.equal(db.dialect(), 'postgres');
});

test('pg: identity link and account state work on PostgreSQL', async () => {
  const db = require('../src/db');
  const { id } = db.run(
    `INSERT INTO users (firebase_uid, auth_provider, email, password_hash, full_name, account_type, account_state, email_verified)
     VALUES (?,?,?,?,?,?,?,?)`,
    ['pg-uid-1', 'password', 'pg-user@example.com', 'firebase-managed', 'مستخدم PostgreSQL', 'supplier', 'profile_incomplete', 1],
  );
  assert.ok(id > 0, 'PostgreSQL identity returns the generated id');

  const row = db.get('SELECT * FROM users WHERE firebase_uid = ?', ['pg-uid-1']);
  assert.equal(row.account_state, 'profile_incomplete');
  assert.equal(Number(row.email_verified), 1);

  // The unique index must prevent two accounts sharing one Firebase identity.
  assert.throws(
    () => db.run(
      `INSERT INTO users (firebase_uid, password_hash, full_name) VALUES (?,?,?)`,
      ['pg-uid-1', 'firebase-managed', 'تكرار'],
    ),
    /unique|duplicate/i,
  );

  // Progressive onboarding state lives in PostgreSQL, not in the client.
  const accounts = require('../src/accounts');
  assert.equal(accounts.accountState(row), 'profile_incomplete');
  const onboarding = accounts.onboardingStatus(row);
  assert.deepEqual(onboarding.missing, ['company']);
  assert.equal(onboarding.verifiedBadge, false);
});

test('pg: company documents gate the supplier features', async () => {
  const db = require('../src/db');
  const accounts = require('../src/accounts');
  const user = db.get("SELECT * FROM users WHERE firebase_uid = 'pg-uid-1'");
  const { id: companyId } = db.run(
    "INSERT INTO companies (name_ar, type, governorate_id, verification_status) VALUES (?,?,?, 'pending')",
    ['شركة PG للتوريدات', 'supplier', db.get('SELECT id FROM governorates LIMIT 1').id],
  );
  db.run('INSERT INTO company_members (company_id, user_id, role_in_company) VALUES (?,?,?)',
    [companyId, user.id, 'owner']);

  // Missing paperwork blocks quoting with a machine-readable reason.
  assert.throws(() => accounts.assertFeatureAccess(user, 'submit_quote'), /supplier_documents/);

  // An approved document unlocks it, and the badge follows the database value.
  db.run("INSERT INTO company_documents (company_id, kind, status) VALUES (?, 'commercial_register', 'approved')",
    [companyId]);
  assert.doesNotThrow(() => accounts.assertFeatureAccess(user, 'submit_quote'));
  db.run("UPDATE companies SET verification_status = 'verified' WHERE id = ?", [companyId]);
  assert.equal(accounts.onboardingStatus(user).verifiedBadge, true);
});

test('pg: health and readiness pass against a live database', async () => {
  const health = await call('GET', '/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.data.status, 'ok');

  const ready = await call('GET', '/ready');
  assert.equal(ready.status, 200, JSON.stringify(ready.json));
  assert.equal(ready.json.data.db, 'ok');
  assert.ok(ready.json.data.migrations >= 6, `expected >=6 applied migrations, got ${ready.json.data.migrations}`);
});

test('pg: seeded relational data is intact', async () => {
  const taxonomy = await call('GET', '/taxonomy/nodes?scheme=product&depth=0');
  assert.equal(taxonomy.status, 200);
  assert.ok(taxonomy.json.data.length >= 15, `expected >=15 taxonomy nodes, got ${taxonomy.json.data.length}`);

  const brands = await call('GET', '/brands?limit=5');
  assert.equal(brands.status, 200);
  assert.ok(brands.json.data.length >= 5, `expected brands list, got ${brands.json.data.length}`);

  const products = await call('GET', '/products?limit=5');
  assert.equal(products.status, 200);
  assert.ok(products.json.data.length > 0);
  assert.match(products.json.data[0].name_ar, /[\u0600-\u06FF]/, 'Arabic text round-trips through PostgreSQL');
});

test('pg: identity generation works for new rows', async () => {
  const admin = (await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' })).json.data;
  const created = await call('POST', '/taxonomy/schemes', undefined, admin.accessToken); // method not allowed -> proves routing
  assert.ok([404, 405, 400].includes(created.status));

  const company = await call('POST', '/companies', { name_ar: 'شركة اختبار PG', type: 'supplier' },
    (await call('POST', '/auth/login', { identifier: 'factory@demo.local', password: 'Factory123!' })).json.data.accessToken);
  assert.equal(company.status, 201, JSON.stringify(company.json));
  assert.ok(company.json.data.id > 0, 'generated id must be returned');
  assert.equal(company.json.data.name_ar, 'شركة اختبار PG');
});

test('pg: full trading chain RFQ -> quote -> compare -> order -> shipment', async () => {
  const factory = (await call('POST', '/auth/login', { identifier: 'factory@demo.local', password: 'Factory123!' })).json.data;
  const supplier = (await call('POST', '/auth/login', { identifier: 'supplier@demo.local', password: 'Supplier123!' })).json.data;

  const admin = (await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' })).json.data;
  const companies = (await call('GET', '/companies?limit=50', null, admin.accessToken)).json.data;
  const buyer = companies.find((c) => c.type === 'factory' && c.name_ar.includes('السعادة'));
  const seller = companies.find((c) => c.type === 'supplier' && c.name_ar.includes('النور'));
  const carrier = companies.find((c) => c.type === 'logistics');
  assert.ok(buyer && seller, 'seeded companies present');

  const rfq = await call('POST', '/rfqs', {
    buyer_company_id: buyer.id,
    title: 'PG parity RFQ',
    items: [{ description: 'Diesel generator 100 kVA', qty: 2 }],
    recipient_company_ids: [seller.id],
  }, factory.accessToken);
  assert.equal(rfq.status, 201, JSON.stringify(rfq.json));

  const quote = await call('POST', `/rfqs/${rfq.json.data.id}/quotes`, {
    supplier_company_id: seller.id,
    lines: [{ description: 'Diesel generator 100 kVA', qty: 2, unit_price: 6850 }],
    add_ons: [{ kind: 'vat', amount: 1918 }, { kind: 'shipping', amount: 1500 }],
  }, supplier.accessToken);
  assert.equal(quote.status, 201, JSON.stringify(quote.json));

  const compare = await call('GET', `/rfqs/${rfq.json.data.id}/compare`, null, factory.accessToken);
  assert.equal(compare.status, 200);
  assert.equal(compare.json.data.quotes.length, 1);
  const totals = compare.json.data.quotes[0].totals;
  assert.equal(totals.net, 13700);
  assert.equal(totals.shipping, 1500);
  assert.equal(totals.vat, 1918);
  assert.equal(totals.grand, 17118);

  const order = await call('POST', `/quotes/${quote.json.data.id}/accept`, {}, factory.accessToken);
  assert.equal(order.status, 201, JSON.stringify(order.json));
  assert.equal(Number(order.json.data.grand_total), 17118);

  // The carrier must be a real logistics company, and the OTP goes to the buyer,
  // so the booking is made by the buyer here.
  const shipment = await call('POST', `/orders/${order.json.data.id}/shipments`, {
    carrier_company_id: carrier.id, tracking_no: 'PG-TRACK-1',
  }, factory.accessToken);
  assert.equal(shipment.status, 201, JSON.stringify(shipment.json));
  assert.ok(shipment.json.data.id > 0);
});

test('pg: RBAC and auth behave the same as on SQLite', async () => {
  assert.equal((await call('GET', '/orders')).status, 401);

  const supplier = (await call('POST', '/auth/login', { identifier: 'supplier@demo.local', password: 'Supplier123!' })).json.data;
  const forbidden = await call('GET', '/admin/stats', null, supplier.accessToken);
  assert.equal(forbidden.status, 403);

  const admin = (await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' })).json.data;
  const stats = await call('GET', '/admin/stats', null, admin.accessToken);
  assert.equal(stats.status, 200);
  assert.ok(stats.json.data.users >= 5);
});

test('pg: audit log records commercial changes', async () => {
  const admin = (await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' })).json.data;
  const audit = await call('GET', '/admin/audit?limit=10', null, admin.accessToken);
  assert.equal(audit.status, 200);
  assert.ok(audit.json.total > 0, 'audit entries exist');
  const actions = audit.json.data.map((a) => a.action);
  assert.ok(actions.some((a) => /rfq|order|company|quote/.test(a)), `unexpected actions: ${actions.join(',')}`);
});
