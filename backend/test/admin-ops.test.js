'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('admin-ops');
// ─────────────────────────────────────────────────────────────────────────────
// Phase 11: admin operations.
//
// What is asserted here is not "an endpoint answered" but "the switch changes
// behaviour": turning a flag off must visibly change what the system does, and an
// over-limit operation must refuse rather than silently proceed. A flag nothing
// reads is a static card with extra steps.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-adminops-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'a.db');
process.env.JWT_SECRET = 'adminops-secret-0123456789abcdef';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
delete process.env.DATABASE_URL;
delete process.env.PGLITE;

let server; let base; let db; let flags;
const tok = {};
const fx = {};

async function call(method, p, body, token) {
  if (['PUT', 'PATCH'].includes(method) && /^\/companies\/\d+\/interests$/.test(p) && body && body.expected_snapshot === undefined) {
    const existing = await fetch(base + p, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (existing.ok) body = { ...body, expected_snapshot: (await existing.json()).data.snapshot };
  }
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
  const r = db.get('SELECT id FROM taxonomy_nodes WHERE code = ?', [code]);
  assert.ok(r, `taxonomy ${code}`);
  return Number(r.id);
}

function makeCompanyWithOwner(name, type, gov, email) {
  const { id: companyId } = db.run(
    'INSERT INTO companies (name_ar, type, governorate_id, commercial_reg, tax_id, address, verification_status, status) VALUES (?,?,?,?,?,?,?,?)',
    [name, type, gov, `CR-${name}`, `TX-${name}`, 'Cairo', 'verified', 'active']);
  const { id: userId } = db.run('INSERT INTO users (email, password_hash, full_name) VALUES (?,?,?)',
    [email, 'firebase-managed', name]);
  db.run("INSERT INTO company_members (company_id, user_id, role_in_company) VALUES (?,?,'owner')", [companyId, userId]);
  const fileId = db.run(
    'INSERT INTO files (owner_user_id, original_name, stored_path, mime_type, size_bytes) VALUES (?,?,?,?,?)',
    [userId, 'r.pdf', `u${userId}/r.pdf`, 'application/pdf', 1024]).id;
  db.run('INSERT INTO company_documents (company_id, kind, file_id, status) VALUES (?,?,?,?)',
    [companyId, 'business_document', Number(fileId), 'pending']);
  const token = jwt.sign({ sub: userId, email }, process.env.JWT_SECRET, { expiresIn: '15m' });
  return { companyId: Number(companyId), userId: Number(userId), token };
}

function setFlag(key, enabled) {
  db.run(`INSERT INTO feature_flags (key, enabled) VALUES (?,?)
          ON CONFLICT (key) DO UPDATE SET enabled = excluded.enabled`, [key, enabled ? 1 : 0]);
}

before(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  flags = require('../src/flags');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  for (const [key, identifier, password] of [
    ['admin', 'admin@industrix.local', 'Admin123!'],
    ['buyer', 'supplier@demo.local', 'Supplier123!'],
    ['factory', 'factory@demo.local', 'Factory123!'],
  ]) {
    const r = await call('POST', '/auth/login', { identifier, password });
    assert.equal(r.status, 200, `login ${key}: ${JSON.stringify(r.json)}`);
    tok[key] = r.json.data.accessToken;
  }

  const scheme = db.get('SELECT id FROM taxonomy_schemes ORDER BY id LIMIT 1');
  const parent = db.run('INSERT INTO taxonomy_nodes (scheme_id, code, level, name_ar, name_en) VALUES (?,?,?,?,?)',
    [scheme.id, 'AVALVES', 1, 'محابس', 'Valves']).id;
  db.run('INSERT INTO taxonomy_nodes (scheme_id, parent_id, code, level, name_ar, name_en) VALUES (?,?,?,?,?,?)',
    [scheme.id, parent, 'ABALL', 2, 'محبس', 'Ball valve']);
  fx.gov = Number(db.get('SELECT id FROM governorates ORDER BY id LIMIT 1').id);
  fx.buyerCompany = Number(db.get("SELECT cm.company_id FROM company_members cm JOIN users u ON u.id=cm.user_id WHERE u.email='supplier@demo.local'").company_id);
  fx.supA = makeCompanyWithOwner('مورد أ', 'supplier', fx.gov, 'ao-a@vendors.example');
  fx.supB = makeCompanyWithOwner('مورد ب', 'supplier', fx.gov, 'ao-b@vendors.example');
  // Without interest profiles the matcher excludes every supplier — correctly, but
  // it would make the flag tests measure nothing. Configure both.
  for (const s of [fx.supA, fx.supB]) {
    const r = await call('PUT', `/companies/${s.companyId}/interests`, {
      taxonomy_node_ids: [nodeByCode('AVALVES')],
      governorate_ids: [fx.gov],
      lead_days: 7,
    }, tok.admin);
    assert.equal(r.status, 200, `interests for ${s.companyId}: ${JSON.stringify(r.json)}`);
  }
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

let sku = 0;
function approvedProduct() {
  sku += 1;
  return Number(db.run(`INSERT INTO products (sku, name_ar, taxonomy_node_id, status, review_status)
    VALUES (?,?,?,'active','approved')`, [`AO-${sku}-${Date.now()}`, 'محبس', nodeByCode('ABALL')]).id);
}

function rfqBody(overrides = {}) {
  return {
    buyer_company_id: fx.buyerCompany,
    type: 'product',
    title: 'طلب اختبار',
    delivery_governorate_id: fx.gov,
    items: [{ product_id: approvedProduct(), description: 'محبس', qty: 5 }],
    matching_mode: 'matched',
    required_services: [],
    ...overrides,
  };
}

// ── Flags ──────────────────────────────────────────────────────────────────
test('flags: an untouched flag reads its declared default and says so', () => {
  const list = flags.list();
  assert.ok(list.length >= 5);
  const auto = list.find((f) => f.key === 'matching.auto_match');
  assert.equal(auto.enabled, true);
  assert.equal(auto.source, 'default', 'the source is reported, not guessed');
});

test('flags: an unknown flag is a loud error, never a silent default', () => {
  assert.throws(() => flags.isEnabled('matching.does_not_exist'), /Unknown feature flag/);
});

test('flags: an override changes behaviour end to end', async () => {
  setFlag('matching.auto_match', false);
  const r = await call('POST', '/rfqs', rfqBody(), tok.buyer);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  // The request is still created; matching is skipped and the response says why.
  assert.equal(r.json.data.matching.matched, 0);
  assert.equal(r.json.data.matching.skipped, 'matching.auto_match');
  assert.equal(db.query('SELECT * FROM rfq_recipients WHERE rfq_id = ?', [r.json.data.id]).length, 0);

  setFlag('matching.auto_match', true);
  const on = await call('POST', '/rfqs', rfqBody(), tok.buyer);
  assert.equal(on.status, 201);
  assert.ok(on.json.data.matching.matched >= 2, JSON.stringify(on.json.data.matching));
});

test('flags: turning matching.notify off stops the notification, not the match', async () => {
  setFlag('matching.notify', false);
  try {
    const r = await call('POST', '/rfqs', rfqBody(), tok.buyer);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.ok(r.json.data.matching.matched >= 2, 'suppliers are still matched');
    assert.equal(r.json.data.matching.notified, 0, 'but nobody is notified');
  } finally { setFlag('matching.notify', true); }
});

test('flags: cart.multi_vendor off refuses a two-supplier cart but keeps one supplier working', async () => {
  // Two suppliers each with a quotable offer.
  const quotes = [];
  for (const s of [fx.supA, fx.supB]) {
    const { id: rfqId } = db.run("INSERT INTO rfqs (buyer_company_id, type, title, status, matching_mode) VALUES (?,?,?,'open','manual')",
      [fx.buyerCompany, 'product', 'طلب سلة']);
    db.run('INSERT INTO rfq_recipients (rfq_id, company_id) VALUES (?,?)', [rfqId, s.companyId]);
    const q = db.run("INSERT INTO quotes (rfq_id, supplier_company_id, created_by, status) VALUES (?,?,?,'submitted')",
      [rfqId, s.companyId, s.userId]).id;
    db.run('INSERT INTO quote_lines (quote_id, description, qty, unit_price, currency) VALUES (?,?,?,?,?)',
      [q, 'محبس', 1, 100, 'EGP']);
    quotes.push(Number(q));
  }
  setFlag('cart.multi_vendor', false);
  try {
    // Clear ONCE, before adding: deleting inside the loop wiped each previous add
    // and left a single-supplier cart that the flag never had to refuse.
    db.run('DELETE FROM cart_items WHERE buyer_company_id = ?', [fx.buyerCompany]);
    for (const q of quotes) {
      const add = await call('POST', '/cart', { quote_id: q }, tok.buyer);
      assert.equal(add.status, 201, JSON.stringify(add.json));
    }
    assert.equal(db.query('SELECT * FROM cart_items WHERE buyer_company_id = ?', [fx.buyerCompany]).length, 2,
      'both suppliers are in the cart before checkout');
    const out = await call('POST', '/cart/checkout', {}, tok.buyer);
    assert.equal(out.status, 403, JSON.stringify(out.json));

    // One supplier still checks out: the flag narrows the feature, it does not
    // break the flow.
    db.run('DELETE FROM cart_items WHERE buyer_company_id = ?', [fx.buyerCompany]);
    await call('POST', '/cart', { quote_id: quotes[0] }, tok.buyer);
    const single = await call('POST', '/cart/checkout', {}, tok.buyer);
    assert.equal(single.status, 201, JSON.stringify(single.json));
  } finally { setFlag('cart.multi_vendor', true); }
});

test('flags: payments.enabled off refuses the endpoint with the flag named', async () => {
  setFlag('payments.enabled', false);
  try {
    const { id: rfqId } = db.run("INSERT INTO rfqs (buyer_company_id, type, title, status, matching_mode) VALUES (?,?,?,'open','manual')",
      [fx.buyerCompany, 'product', 'طلب دفع']);
    db.run('INSERT INTO rfq_recipients (rfq_id, company_id) VALUES (?,?)', [rfqId, fx.supA.companyId]);
    const q = db.run("INSERT INTO quotes (rfq_id, supplier_company_id, created_by, status) VALUES (?,?,?,'submitted')",
      [rfqId, fx.supA.companyId, fx.supA.userId]).id;
    db.run('INSERT INTO quote_lines (quote_id, description, qty, unit_price, currency) VALUES (?,?,?,?,?)', [q, 'x', 1, 100, 'EGP']);
    db.run('DELETE FROM cart_items WHERE buyer_company_id = ?', [fx.buyerCompany]);
    await call('POST', '/cart', { quote_id: Number(q) }, tok.buyer);
    const co = await call('POST', '/cart/checkout', {}, tok.buyer);
    assert.equal(co.status, 201, JSON.stringify(co.json));
    const pay = await call('POST', `/master-orders/${co.json.data.id}/payments`, { idempotency_key: 'flag-pay-0001' }, tok.buyer);
    assert.equal(pay.status, 403, JSON.stringify(pay.json));
    assert.match(JSON.stringify(pay.json), /payments\.enabled/);
  } finally { setFlag('payments.enabled', true); }
});

test('flags: deadlines.sweep off makes the sweep a no-op, not an error', () => {
  setFlag('deadlines.sweep', false);
  try {
    const { id: rfqId } = db.run(`INSERT INTO rfqs (buyer_company_id, type, title, status, quote_deadline)
      VALUES (?,?,?,'open',?)`, [fx.buyerCompany, 'product', 'طلب مهلة',
      new Date(Date.now() + 3600e3).toISOString()]);
    db.run('INSERT INTO rfq_recipients (rfq_id, company_id) VALUES (?,?)', [rfqId, fx.supA.companyId]);
    const out = require('../src/deadlines').sweepDeadlines();
    assert.equal(out.disabled, true);
    assert.equal(db.query('SELECT * FROM deadline_alerts WHERE rfq_id = ?', [rfqId]).length, 0);
  } finally { setFlag('deadlines.sweep', true); }
});

// ── Limits on expensive operations ─────────────────────────────────────────
test('limits: explicit matching re-runs are counted per user and refuse past the limit', async () => {
  db.run('DELETE FROM operation_runs');
  const limit = flags.LIMITS['rfq.match'].max;
  // The limited operation is the explicit re-run (POST /rfqs/:id/match), not the
  // ordinary act of creating a request — that one must never be rate limited.
  const created = await call('POST', '/rfqs', rfqBody({ matching_mode: 'manual' }), tok.buyer);
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const rfqId = created.json.data.id;

  let refused = null;
  for (let i = 0; i < limit + 2; i += 1) {
    const r = await call('POST', `/rfqs/${rfqId}/match`, { notify: false }, tok.buyer);
    if (r.status === 429) { refused = r; break; }
    assert.equal(r.status, 200, JSON.stringify(r.json));
  }
  assert.ok(refused, `expected a 429 after ${limit} explicit match runs`);
  assert.match(JSON.stringify(refused.json), /Too many rfq\.match runs/);
});

test('limits: the count is per user, so one user hitting the limit does not block another', async () => {
  db.run('DELETE FROM operation_runs');
  const limit = flags.LIMITS['rfq.match'].max;
  for (let i = 0; i < limit; i += 1) flags.consumeOperation(fx.supA.userId, 'rfq.match');

  // Supplier A is spent; the buyer is not.
  assert.throws(() => flags.consumeOperation(fx.supA.userId, 'rfq.match'), /Too many/);
  const created = await call('POST', '/rfqs', rfqBody({ matching_mode: 'manual' }), tok.buyer);
  const r = await call('POST', `/rfqs/${created.json.data.id}/match`, { notify: false }, tok.buyer);
  assert.equal(r.status, 200, 'a different user still has its own budget');

  // And the stored rows belong to the user who spent them.
  const rows = db.query("SELECT user_id FROM operation_runs WHERE operation = 'rfq.match'");
  assert.ok(rows.some((x) => Number(x.user_id) === fx.supA.userId));
  assert.ok(rows.some((x) => Number(x.user_id) !== fx.supA.userId));
});

test('limits: an unknown limited operation is a programmer error', () => {
  assert.throws(() => flags.consumeOperation(1, 'not.a.real.operation'), /Unknown limited operation/);
});

// ── Admin endpoints ────────────────────────────────────────────────────────
test('admin: flags are readable by reports.view and writable only by settings.manage', async () => {
  const anon = await call('GET', '/admin/feature-flags');
  assert.equal(anon.status, 401);

  const read = await call('GET', '/admin/feature-flags', undefined, tok.admin);
  assert.equal(read.status, 200, JSON.stringify(read.json));
  assert.ok(Array.isArray(read.json.data));
  assert.ok(read.json.limits['rfq.match'].max >= 1);

  const denied = await call('PATCH', '/admin/feature-flags/matching.auto_match', { enabled: true }, fx.supA.token);
  assert.equal(denied.status, 403, JSON.stringify(denied.json));

  const ok = await call('PATCH', '/admin/feature-flags/matching.auto_match', { enabled: false }, tok.admin);
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.data.enabled, false);
  assert.equal(ok.json.data.source, 'override');
  await call('PATCH', '/admin/feature-flags/matching.auto_match', { enabled: true }, tok.admin);
});

test('admin: an unknown flag key is refused with the known keys', async () => {
  const r = await call('PATCH', '/admin/feature-flags/not.a.flag', { enabled: true }, tok.admin);
  assert.equal(r.status, 400, JSON.stringify(r.json));
  assert.ok(JSON.stringify(r.json).includes('known'));
});

test('admin: the failed-notification queue shows pending_provider, not fake delivery', async () => {
  const outbox = db.query('SELECT COUNT(*) AS c FROM notification_outbox')[0].c;
  assert.ok(Number(outbox) > 0, 'the outbox has rows: push/email were recorded as pending');

  const r = await call('GET', '/admin/notifications/failed', undefined, tok.admin);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.summary.provider_configured, false,
    'with no provider, the queue must not report itself as fully configured');
  const channels = r.json.summary.pending_by_channel.map((x) => x.channel).sort();
  assert.deepEqual(channels, ['email', 'push']);
  assert.ok(r.json.data.every((row) => row.state !== 'delivered' && row.state !== 'sent'));

  const list = await call('GET', '/admin/notifications', undefined, tok.admin);
  assert.equal(list.status, 200, JSON.stringify(list.json));
  assert.ok(list.json.by_channel.length >= 1, 'the paged list carries its summary');
});

test('admin: an EMPTY provider queue must not report itself as configured', async () => {
  // `[].every(...)` is vacuously true, so this used to answer provider_configured:
  // true on a fresh database — claiming delivery works exactly when nothing has
  // been sent. The answer now comes from channel configuration.
  db.run('DELETE FROM notification_outbox');
  const r = await call('GET', '/admin/notifications/failed', undefined, tok.admin);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.data.length, 0, 'the queue really is empty');
  assert.equal(r.json.summary.provider_configured, false,
    'an empty queue is not evidence of a configured provider');
  const push = r.json.summary.channels.find((c) => c.channel === 'push');
  assert.equal(push.configured, false);
  assert.match(String(push.reason), /credential|disabled/i);
});

test('admin: operation usage is visible with its limits', async () => {
  const r = await call('GET', '/admin/operations', undefined, tok.admin);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(r.json.data.limits['cart.checkout'].max >= 1);
  assert.ok(Array.isArray(r.json.data.last_24h));
});
