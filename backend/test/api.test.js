'use strict';
require('./pg-isolate')('api');
// INDUSTRIX API tests: real HTTP against an ephemeral SQLite DB.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-test-'));
process.env.DATABASE_PATH = path.join(tmp, 'test.db');
process.env.JWT_SECRET = 'test-secret';
process.env.PORT = '0';

const { execSync } = require('node:child_process');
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
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}
async function login(identifier, password) {
  const r = await call('POST', '/auth/login', { identifier, password });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.data;
}

test('health', async () => {
  const r = await call('GET', '/health');
  assert.equal(r.status, 200);
  assert.equal(r.json.data.status, 'ok');
});

test('auth: login, me, RBAC (non-admin cannot list users)', async () => {
  const admin = await login('admin@industrix.local', 'Admin123!');
  const factory = await login('factory@demo.local', 'Factory123!');
  const me = await call('GET', '/me', null, factory.accessToken);
  assert.equal(me.status, 200);
  assert.ok(me.json.data.roles.includes('factory'));
  const forbidden = await call('GET', '/users', null, factory.accessToken);
  assert.equal(forbidden.status, 403);
  const ok = await call('GET', '/users', null, admin.accessToken);
  assert.equal(ok.status, 200);
  assert.ok(ok.json.total >= 5);
});

test('auth: wrong password rejected; validation errors are structured', async () => {
  const bad = await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'wrong-password' });
  assert.equal(bad.status, 401);
  const invalid = await call('POST', '/auth/register', { password: 'short' });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.json.error.code, 'BAD_REQUEST');
});

test('catalog: search, taxonomy, brands, geo', async () => {
  const p = await call('GET', '/products?q=PLC');
  assert.equal(p.status, 200);
  assert.ok(p.json.total >= 1);
  const t = await call('GET', '/taxonomy/nodes?scheme=product');
  assert.equal(t.status, 200);
  assert.ok(t.json.data.length > 0);
  const roots = await call('GET', '/taxonomy/nodes?scheme=product&parent_id=null');
  assert.equal(roots.status, 200);
  assert.ok(roots.json.data.length > 0);
  assert.ok(roots.json.data.every((node) => node.parent_id === null));
  // Brands used to return the whole table (271+) in one response, which was a
  // single-request dump. It is paginated now: one page, no more. The count itself
  // is what made it harvestable, so the assertion follows the new contract.
  const b = await call('GET', '/brands');
  assert.equal(b.status, 200);
  assert.ok(b.json.data.length > 0);
  assert.ok(b.json.data.length <= b.json.limit, 'a page is never the whole table');
  assert.ok(b.json.limit <= 200);
  const g = await call('GET', '/geo/governorates');
  assert.equal(g.json.data.length, 27);
});

test('trading: RFQ -> quote -> compare -> accept -> order -> shipment OTP', async () => {
  const factory = await login('factory@demo.local', 'Factory123!');
  const supplier = await login('supplier@demo.local', 'Supplier123!');
  const companies = await call('GET', '/companies', null, factory.accessToken);
  assert.equal(companies.status, 200);
  const factoryCo = companies.json.data.find(c => c.type === 'factory');
  const supplierCo = companies.json.data.find(c => c.type === 'supplier');
  // A carrier must actually be a logistics/freight company now; the old test used
  // the supplier's own id, which was accepted because nothing was validated.
  const carrierCo = companies.json.data.find(c => c.type === 'logistics');
  assert.ok(factoryCo && supplierCo);

  const rfq = await call('POST', '/rfqs', {
    buyer_company_id: factoryCo.id, type: 'product', title: 'Test RFQ — PLC units',
    items: [{ description: 'PLC S7-1200', qty: 2 }],
    recipient_company_ids: [supplierCo.id],
  }, factory.accessToken);
  assert.equal(rfq.status, 201, JSON.stringify(rfq.json));
  const rfqId = rfq.json.data.id;

  const quote = await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: supplierCo.id, validity_days: 30,
    lines: [{ description: 'PLC S7-1200', qty: 2, unit_price: 6850 }],
    add_ons: [{ kind: 'vat', amount: 1918 }, { kind: 'shipping', amount: 1500 }],
  }, supplier.accessToken);
  assert.equal(quote.status, 201, JSON.stringify(quote.json));

  const cmp = await call('GET', `/rfqs/${rfqId}/compare`, null, factory.accessToken);
  assert.equal(cmp.status, 200);
  assert.equal(cmp.json.data.quotes.length, 1);
  assert.equal(cmp.json.data.quotes[0].totals.net, 13700);
  assert.equal(cmp.json.data.quotes[0].totals.grand, 13700 + 1918 + 1500);

  const order = await call('POST', `/quotes/${quote.json.data.id}/accept`, {}, factory.accessToken);
  assert.equal(order.status, 201, JSON.stringify(order.json));
  assert.equal(order.json.data.grand_total, 17118);

  const ship = await call('POST', `/orders/${order.json.data.id}/shipments`, {
    carrier_company_id: carrierCo.id, cargo: 'PLC units',
  }, factory.accessToken);
  assert.equal(ship.status, 201, JSON.stringify(ship.json));
  // The OTP belongs to the receiving company, so the booker (the buyer) gets it.
  assert.ok(ship.json.data.delivery_otp);
  const proof = await call('POST', `/shipments/${ship.json.data.id}/proof`, { otp: ship.json.data.delivery_otp }, factory.accessToken);
  assert.equal(proof.status, 200);
  assert.equal(proof.json.data.verified, true);
});

test('admin stats are real counts', async () => {
  const admin = await login('admin@industrix.local', 'Admin123!');
  const s = await call('GET', '/admin/stats', null, admin.accessToken);
  assert.equal(s.status, 200);
  assert.ok(s.json.data.products >= 4);
  assert.ok(s.json.data.rfqs >= 1);
  assert.ok(s.json.data.orders >= 1);
});

test('supply offers: supplier cannot create for or list another company', async () => {
  const supplier = await login('supplier@demo.local', 'Supplier123!');
  const other = await login('factory@demo.local', 'Factory123!');
  const me = (await call('GET', '/me', null, supplier.accessToken)).json.data;
  const their = (await call('GET', '/me', null, other.accessToken)).json.data;
  const myCompany = me.companies[0].id;
  const otherCompany = their.companies[0].id;
  const products = await call('GET', '/products?limit=1');
  const productId = products.json.data[0].id;
  const own = await call('POST', '/offers', { company_id: myCompany, product_id: productId, price: 55 }, supplier.accessToken);
  assert.equal(own.status, 201, JSON.stringify(own.json));
  const foreign = await call('POST', '/offers', { company_id: otherCompany, product_id: productId, price: 1 }, supplier.accessToken);
  assert.equal(foreign.status, 404, JSON.stringify(foreign.json));
  const list = await call('GET', `/companies/${myCompany}/offers`, null, supplier.accessToken);
  assert.equal(list.status, 200, JSON.stringify(list.json));
  assert.ok(list.json.data.some(o => Number(o.id) === Number(own.json.data.id)));
  const forbiddenList = await call('GET', `/companies/${otherCompany}/offers`, null, supplier.accessToken);
  assert.equal(forbiddenList.status, 404, JSON.stringify(forbiddenList.json));
});
