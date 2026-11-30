'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('multivendor-payments');
// ─────────────────────────────────────────────────────────────────────────────
// Phases 8 and 9: multi-vendor cart/orders, and payments as a model only.
//
// The assertions that carry weight:
//   * one cart spanning two suppliers produces ONE master order and TWO child
//     orders, and the split is atomic — a failure leaves no master and no orphans;
//   * the existing single-supplier order flow still works (no regression);
//   * a payment can never reach `successful` without a provider, never trusts a
//     client amount, and a retried idempotency key does not create a second row.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-mv-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'mv.db');
process.env.JWT_SECRET = 'multivendor-secret-0123456789ab';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
delete process.env.DATABASE_URL;
delete process.env.PGLITE;
delete process.env.PAYMENT_PROVIDER;
delete process.env.PAYMENT_PROVIDER_KEY;

let server; let base; let db; let payments;
const tok = {};
const fx = {};

async function call(method, p, body, token) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}

function nodeByCode(code) {
  const row = db.get('SELECT id FROM taxonomy_nodes WHERE code = ?', [code]);
  assert.ok(row, `taxonomy node ${code} missing`);
  return Number(row.id);
}

function makeCompanyWithOwner(name, type, governorateId, email) {
  const { id: companyId } = db.run(
    'INSERT INTO companies (name_ar, type, governorate_id, commercial_reg, tax_id, address, verification_status, status) VALUES (?,?,?,?,?,?,?,?)',
    [name, type, governorateId, `CR-${name}`, `TX-${name}`, 'Cairo', 'verified', 'active']);
  const { id: userId } = db.run('INSERT INTO users (email, password_hash, full_name) VALUES (?,?,?)',
    [email, 'firebase-managed', `${name} owner`]);
  db.run("INSERT INTO company_members (company_id, user_id, role_in_company) VALUES (?,?,'owner')", [companyId, userId]);
  const fileId = db.run(
    "INSERT INTO files (owner_user_id, original_name, stored_path, mime_type, size_bytes) VALUES (?,?,?,?,?)",
    [userId, 'r.pdf', `u${userId}/r.pdf`, 'application/pdf', 1024]).id;
  db.run('INSERT INTO company_documents (company_id, kind, file_id, status) VALUES (?,?,?,?)',
    [companyId, 'business_document', Number(fileId), 'pending']);
  db.run("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE key = 'supplier'", [userId]);
  const token = jwt.sign({ sub: userId, email }, process.env.JWT_SECRET, { expiresIn: '15m' });
  return { companyId: Number(companyId), userId: Number(userId), token };
}

/** A submitted quote from `supplier` on a fresh RFQ, ready to be put in a cart. */
function makeQuote(supplier, { unit = 1000, shipping = 0 } = {}) {
  const { id: rfqId } = db.run(
    `INSERT INTO rfqs (buyer_company_id, type, title, status, matching_mode) VALUES (?,?,?,'open','manual')`,
    [fx.buyerCompany, 'product', 'طلب سلة']);
  db.run('INSERT INTO rfq_recipients (rfq_id, company_id) VALUES (?,?)', [rfqId, supplier.companyId]);
  const { id: quoteId } = db.run(
    `INSERT INTO quotes (rfq_id, supplier_company_id, created_by, status, includes_shipping, shipping_price, installation_available, installation_scope, installation_days)
     VALUES (?,?,?,'submitted',?,?,0,NULL,NULL)`,
    [rfqId, supplier.companyId, supplier.userId, shipping > 0 ? 1 : 0, shipping || null]);
  db.run('INSERT INTO quote_lines (quote_id, description, qty, unit_price, currency) VALUES (?,?,?,?,?)',
    [quoteId, 'محبس', 10, unit, 'EGP']);
  return Number(quoteId);
}

function makeInstallQuote(supplier) {
  const { id: rfqId } = db.run(
    `INSERT INTO rfqs (buyer_company_id, type, title, status, matching_mode) VALUES (?,?,?,'open','manual')`,
    [fx.buyerCompany, 'service', 'طلب تركيب']);
  db.run('INSERT INTO rfq_recipients (rfq_id, company_id) VALUES (?,?)', [rfqId, supplier.companyId]);
  const { id: quoteId } = db.run(
    `INSERT INTO quotes (rfq_id, supplier_company_id, created_by, status, installation_available, installation_scope, installation_days)
     VALUES (?,?,?,'submitted',1,'تركيب كامل',3)`,
    [rfqId, supplier.companyId, supplier.userId]);
  db.run('INSERT INTO quote_lines (quote_id, description, qty, unit_price, currency) VALUES (?,?,?,?,?)',
    [quoteId, 'خدمة تركيب', 1, 500, 'EGP']);
  db.run('INSERT INTO quote_add_ons (quote_id, kind, amount, currency, note) VALUES (?,?,?,?,?)',
    [quoteId, 'installation', 500, 'EGP', null]);
  return Number(quoteId);
}

before(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  payments = require('../src/payments');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  for (const [key, identifier, password] of [
    ['admin', 'admin@industrix.local', 'Admin123!'],
    ['buyer', 'supplier@demo.local', 'Supplier123!'],
  ]) {
    const r = await call('POST', '/auth/login', { identifier, password });
    assert.equal(r.status, 200, `login ${key}: ${JSON.stringify(r.json)}`);
    tok[key] = r.json.data.accessToken;
  }

  const scheme = db.get('SELECT id FROM taxonomy_schemes ORDER BY id LIMIT 1');
  const parent = db.run('INSERT INTO taxonomy_nodes (scheme_id, code, level, name_ar, name_en) VALUES (?,?,?,?,?)',
    [scheme.id, 'MVALVES', 1, 'محابس', 'Valves']).id;
  db.run('INSERT INTO taxonomy_nodes (scheme_id, parent_id, code, level, name_ar, name_en) VALUES (?,?,?,?,?,?)',
    [scheme.id, parent, 'MBALL', 2, 'محبس', 'Ball valve']);

  const gov = db.get('SELECT id FROM governorates ORDER BY id LIMIT 1');
  fx.gov = Number(gov.id);
  fx.buyerCompany = Number(db.get("SELECT cm.company_id FROM company_members cm JOIN users u ON u.id=cm.user_id WHERE u.email='supplier@demo.local'").company_id);
  fx.supA = makeCompanyWithOwner('مورد أ', 'supplier', fx.gov, 'mva@vendors.example');
  fx.supB = makeCompanyWithOwner('مورد ب', 'supplier', fx.gov, 'mvb@vendors.example');
});

// Each test starts from an empty cart. Test 2 deliberately proves that a failed
// checkout leaves the cart untouched, so the cart must be reset between tests or
// that leftover withdrawn line poisons every later checkout.
beforeEach(() => {
  db.run('DELETE FROM cart_items WHERE buyer_company_id = ?', [fx.buyerCompany]);
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ── Phase 8: cart ──────────────────────────────────────────────────────────
test('phase8: a cart spanning two suppliers produces one master order and two child orders', async () => {
  const qa = makeQuote(fx.supA, { unit: 1000 });
  const qb = makeQuote(fx.supB, { unit: 2000 });

  for (const quoteId of [qa, qb]) {
    const add = await call('POST', '/cart', { quote_id: quoteId, quantity: 1 }, tok.buyer);
    assert.equal(add.status, 201, JSON.stringify(add.json));
  }
  const cart = await call('GET', '/cart', undefined, tok.buyer);
  assert.equal(cart.status, 200, JSON.stringify(cart.json));
  assert.equal(cart.json.data.summary.suppliers, 2);

  const checkout = await call('POST', '/cart/checkout', {}, tok.buyer);
  assert.equal(checkout.status, 201, JSON.stringify(checkout.json));
  const master = checkout.json.data;
  assert.equal(master.child_orders.length, 2, 'one child order per supplier');

  const suppliers = master.child_orders.map((c) => Number(c.supplier_company_id)).sort();
  assert.deepEqual(suppliers, [fx.supA.companyId, fx.supB.companyId].sort());
  assert.ok(master.child_orders.every((c) => Number(c.master_order_id) === Number(master.id)));

  // The master total is the sum of its children, not an independently set number.
  const childSum = master.child_orders.reduce((a, c) => a + Number(c.grand_total), 0);
  assert.equal(Number(master.grand_total), childSum);

  // The cart is emptied by the same transaction.
  const after = await call('GET', '/cart', undefined, tok.buyer);
  assert.equal(after.json.data.items.length, 0);
});

test('phase8: checkout is atomic — an unusable line leaves no master and no orphans', async () => {
  const qa = makeQuote(fx.supA);
  const qb = makeQuote(fx.supB);
  await call('POST', '/cart', { quote_id: qa }, tok.buyer);
  await call('POST', '/cart', { quote_id: qb }, tok.buyer);

  const mastersBefore = db.query('SELECT id FROM master_orders').length;
  // Withdraw the SECOND supplier's offer behind the cart's back: the split must
  // fail as a whole rather than creating a half-master for supplier A.
  db.run("UPDATE quotes SET status = 'withdrawn' WHERE id = ?", [qb]);

  const out = await call('POST', '/cart/checkout', {}, tok.buyer);
  assert.equal(out.status, 400, JSON.stringify(out.json));
  assert.equal(db.query('SELECT id FROM master_orders').length, mastersBefore, 'no master order was left behind');
  const cart = await call('GET', '/cart', undefined, tok.buyer);
  assert.equal(cart.json.data.items.length, 2, 'a failed checkout does not empty the cart');
});

test('phase8: a repeated checkout with the same key does not buy twice', async () => {
  const qa = makeQuote(fx.supA);
  await call('POST', '/cart', { quote_id: qa }, tok.buyer);

  const first = await call('POST', '/cart/checkout', { idempotency_key: 'checkout-key-0001' }, tok.buyer);
  assert.equal(first.status, 201, JSON.stringify(first.json));

  // Re-add and retry with the same key: the second call must replay, not buy.
  await call('POST', '/cart', { quote_id: makeQuote(fx.supA) }, tok.buyer);
  const second = await call('POST', '/cart/checkout', { idempotency_key: 'checkout-key-0001' }, tok.buyer);
  assert.equal(second.status, 200, JSON.stringify(second.json));
  assert.equal(second.json.data.replayed, true);
  assert.equal(Number(second.json.data.id), Number(first.json.data.id), 'the same master order came back');
});

test('phase8: a supplier cannot put its own offer in a cart, nor touch another buyer cart', async () => {
  const qa = makeQuote(fx.supA);
  // Supplier A is in the demo buyer company? No — it is its own company, so it may
  // add B's offer but not its own.
  const qb = makeQuote(fx.supB);
  const own = await call('POST', '/cart', { quote_id: qa }, fx.supA.token);
  assert.equal(own.status, 400, 'buying your own offer is refused');

  const foreign = await call('POST', '/cart', { quote_id: qb, buyer_company_id: fx.buyerCompany }, fx.supA.token);
  assert.equal(foreign.status, 403, 'a caller cannot use a buyer company it does not belong to');
});

test('phase8: installation is a separate arrangement and is refused when not offered', async () => {
  const plain = makeQuote(fx.supA);
  const refused = await call('POST', '/cart', { quote_id: plain, include_installation: true }, tok.buyer);
  assert.equal(refused.status, 400, 'an offer without installation cannot be bought with it');

  const withInstall = makeInstallQuote(fx.supA);
  const ok = await call('POST', '/cart', { quote_id: withInstall, include_installation: true }, tok.buyer);
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  assert.equal(Number(ok.json.data.include_installation), 1);

  // The same offer with and without installation are two different lines.
  const also = await call('POST', '/cart', { quote_id: withInstall, include_installation: false }, tok.buyer);
  assert.equal(also.status, 201);
  assert.notEqual(Number(also.json.data.id), Number(ok.json.data.id));
});

test('phase8: the existing single-supplier order flow still works (no regression)', async () => {
  const qa = makeQuote(fx.supA, { unit: 750 });
  const accept = await call('POST', `/quotes/${qa}/accept`, {}, tok.buyer);
  assert.equal(accept.status, 201, JSON.stringify(accept.json));
  const order = accept.json.data;
  assert.equal(order.master_order_id, null, 'a legacy order has no master');
  assert.equal(order.order_kind, 'supplier');
  assert.equal(Number(order.supplier_company_id), fx.supA.companyId);
});

test('phase8: master order states have their own graph and refuse illegal moves', async () => {
  const qa = makeQuote(fx.supA);
  await call('POST', '/cart', { quote_id: qa }, tok.buyer);
  const co = await call('POST', '/cart/checkout', {}, tok.buyer);
  const masterId = co.json.data.id;
  const childId = co.json.data.child_orders[0].id;

  // fulfilled is not reachable while the child is only `confirmed`.
  const early = await call('PATCH', `/master-orders/${masterId}/status`, { status: 'fulfilled' }, tok.buyer);
  assert.equal(early.status, 409, JSON.stringify(early.json));

  const toProgress = await call('PATCH', `/master-orders/${masterId}/status`, { status: 'in_progress' }, tok.buyer);
  assert.equal(toProgress.status, 200, JSON.stringify(toProgress.json));

  // confirmed -> completed skips three states and must be refused. A supplier is
  // authorised for fewer steps than a buyer, so the authorisation check fires
  // first; the point is that the jump never happens, by either route.
  for (const [status, token] of [['completed', fx.supA.token], ['completed', tok.buyer]]) {
    const bad = await call('PATCH', `/orders/${childId}/status`, { status }, token);
    assert.ok([403, 409].includes(bad.status), `confirmed -> completed must be refused, got ${bad.status}`);
    assert.notEqual(bad.status, 200);
  }

  // Walk the real chain: supplier prepares and ships, buyer receives and completes.
  for (const [status, token] of [['preparing', fx.supA.token], ['shipped', fx.supA.token],
    ['delivered', tok.buyer], ['completed', tok.buyer]]) {
    const step = await call('PATCH', `/orders/${childId}/status`, { status }, token);
    assert.equal(step.status, 200, `${status}: ${JSON.stringify(step.json)}`);
  }
  const child = db.get('SELECT status FROM orders WHERE id = ?', [childId]);
  assert.equal(child.status, 'completed', 'the child order has its own independent state');

  // Only now may the master be fulfilled — the child states gate the parent.
  const fulfil = await call('PATCH', `/master-orders/${masterId}/status`, { status: 'fulfilled' }, tok.buyer);
  assert.equal(fulfil.status, 200, JSON.stringify(fulfil.json));
  assert.equal(fulfil.json.data.status, 'fulfilled');

  // Each entity keeps its own audit history.
  const history = db.query('SELECT * FROM order_status_history WHERE order_id = ?', [childId]);
  assert.ok(history.length >= 5, 'the child keeps a full audit trail');
  const mh = db.query('SELECT * FROM master_order_status_history WHERE master_order_id = ?', [masterId]);
  assert.ok(mh.length >= 2, 'the master keeps its own history');
});

// ── Phase 9: payments are a model, not a payment system ────────────────────
async function freshMaster() {
  const qa = makeQuote(fx.supA);
  await call('POST', '/cart', { quote_id: qa }, tok.buyer);
  const co = await call('POST', '/cart/checkout', {}, tok.buyer);
  assert.equal(co.status, 201, JSON.stringify(co.json));
  return co.json.data;
}

test('phase9: with no provider the transaction is recorded as payment_not_configured', async () => {
  const master = await freshMaster();
  const r = await call('POST', `/master-orders/${master.id}/payments`, { idempotency_key: 'pay-key-0001' }, tok.buyer);
  // 202: understood, nothing charged.
  assert.equal(r.status, 202, JSON.stringify(r.json));
  assert.equal(r.json.data.status, 'payment_not_configured');
  assert.equal(r.json.meta.payment_configured, false);
  assert.equal(Number(r.json.meta.state === 'payment_not_configured'), 1);

  const status = await call('GET', `/master-orders/${master.id}`, undefined, tok.buyer);
  assert.equal(status.json.data.payment.state, 'payment_not_configured');
  assert.equal(status.json.data.payment.paid_total, 0, 'nothing is recorded as paid');
});

test('phase9: a retried idempotency key returns the original transaction', async () => {
  const master = await freshMaster();
  const first = await call('POST', `/master-orders/${master.id}/payments`, { idempotency_key: 'pay-key-0002' }, tok.buyer);
  assert.equal(first.status, 202);
  const again = await call('POST', `/master-orders/${master.id}/payments`, { idempotency_key: 'pay-key-0002' }, tok.buyer);
  assert.equal(again.status, 200);
  assert.equal(Number(again.json.data.id), Number(first.json.data.id));
  const rows = db.query('SELECT id FROM payment_transactions WHERE master_order_id = ?', [master.id]);
  assert.equal(rows.length, 1, 'one transaction, not two');
});

test('phase9: a client-supplied amount that disagrees with the order is refused', async () => {
  const master = await freshMaster();
  const r = await call('POST', `/master-orders/${master.id}/payments`,
    { idempotency_key: 'pay-key-0003', amount: 1 }, tok.buyer);
  assert.equal(r.status, 400, JSON.stringify(r.json));
  assert.match(JSON.stringify(r.json), /does not match/i);
});

test('phase9: a transaction cannot be pushed to successful without a provider', async () => {
  const master = await freshMaster();
  const r = await call('POST', `/master-orders/${master.id}/payments`, { idempotency_key: 'pay-key-0004' }, tok.buyer);
  const txId = r.json.data.id;
  assert.throws(() => payments.advance(txId, 'successful'), /not configured/i);
  const row = db.get('SELECT status FROM payment_transactions WHERE id = ?', [txId]);
  assert.equal(row.status, 'payment_not_configured', 'the stored state did not move');
});

test('phase9: the payment state machine rejects illegal transitions even with a provider named', () => {
  // A provider name plus a key is not a gateway client: configuration stays false
  // and the model must not silently start reporting pending.
  process.env.PAYMENT_PROVIDER = 'fake-gateway';
  process.env.PAYMENT_PROVIDER_KEY = 'sk_test_xxx';
  try {
    const cfg = payments.providerConfig();
    assert.equal(cfg.configured, false, 'naming a provider does not implement one');
    assert.equal(cfg.provider, 'fake-gateway');
    assert.throws(() => payments.advance(999999, 'successful'), /not found/i);
  } finally {
    delete process.env.PAYMENT_PROVIDER;
    delete process.env.PAYMENT_PROVIDER_KEY;
  }
});

test('phase9: every state in the model is explicit and final states are terminal', () => {
  for (const s of ['pending', 'processing', 'successful', 'failed', 'refunded', 'partially_refunded', 'payment_not_configured']) {
    assert.ok(payments.STATES.includes(s), `${s} is a declared state`);
  }
  assert.deepEqual(payments.TRANSITIONS.refunded, []);
  assert.deepEqual(payments.TRANSITIONS.payment_not_configured, [], 'nothing leaves payment_not_configured');
});

test('phase9: refunds are recorded as not configured, never as money returned', async () => {
  const master = await freshMaster();
  const r = await call('POST', `/master-orders/${master.id}/payments`, { idempotency_key: 'pay-key-0005' }, tok.buyer);
  const refund = payments.requestRefund(r.json.data.id, { amount: 100, reason: 'test' });
  assert.equal(refund.status, 'payment_not_configured');
  const row = db.get('SELECT status FROM payment_refunds WHERE id = ?', [refund.id]);
  assert.equal(row.status, 'payment_not_configured');
});
