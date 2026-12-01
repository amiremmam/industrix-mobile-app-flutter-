'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('offers-pricing');
// ─────────────────────────────────────────────────────────────────────────────
// Phases 4–7: matched pricing requests, the supplier offer form, and price
// intelligence.
//
// The assertions that carry weight here are the ones about MONEY and LEAKAGE:
// landed cost is computed server-side, "lower price" fires only when strictly
// lower, and a supplier never sees a competitor's price.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-offer-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'o.db');
process.env.JWT_SECRET = 'offers-secret-0123456789abcdefgh';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
delete process.env.DATABASE_URL;
delete process.env.PGLITE;

let server; let base; let db; let pricing;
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
  const row = db.get('SELECT id FROM taxonomy_nodes WHERE code = ?', [code]);
  assert.ok(row, `taxonomy node ${code} missing`);
  return Number(row.id);
}

/** Give a company the document its onboarding gate asks for. */
function attachBusinessDocument(companyId, userId) {
  // db.run() already returns { id, changes }: bind the id, not result.id.id.
  const fileId = db.run(
    "INSERT INTO files (owner_user_id, original_name, stored_path, mime_type, size_bytes) VALUES (?,?,?,?,?)",
    [userId, 'register.pdf', `u${userId}/register.pdf`, 'application/pdf', 1024]).id;
  db.run("INSERT INTO company_documents (company_id, kind, file_id, status) VALUES (?,?,?,?)",
    [companyId, 'business_document', Number(fileId), 'pending']);
}

function makeCompanyWithOwner(name, type, governorateId, email) {
  const { id: companyId } = db.run(
    'INSERT INTO companies (name_ar, type, governorate_id, verification_status, status) VALUES (?,?,?,?,?)',
    [name, type, governorateId, 'verified', 'active']);
  const { id: userId } = db.run('INSERT INTO users (email, password_hash, full_name) VALUES (?,?,?)',
    [email, 'firebase-managed', `${name} owner`]);
  db.run("INSERT INTO company_members (company_id, user_id, role_in_company) VALUES (?,?,'owner')", [companyId, userId]);
  // Progressive onboarding: submitting a quote requires a company document. This
  // is a real feature gate (accounts.REQUIREMENTS.submit_quote), so the fixture
  // must satisfy it rather than the test disabling it.
  attachBusinessDocument(Number(companyId), Number(userId));
  // A supplier must also carry a trade role to hold offers.manage.
  db.run("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE key = 'supplier'", [userId]);
  const token = jwt.sign({ sub: userId, email }, process.env.JWT_SECRET, { expiresIn: '15m' });
  return { companyId: Number(companyId), userId: Number(userId), token };
}

before(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  pricing = require('../src/pricing');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  for (const [key, identifier, password] of [
    ['admin', 'admin@industrix.local', 'Admin123!'],
    ['supplier', 'supplier@demo.local', 'Supplier123!'],
    ['factory', 'factory@demo.local', 'Factory123!'],
  ]) {
    const r = await call('POST', '/auth/login', { identifier, password });
    assert.equal(r.status, 200, `login ${key}: ${JSON.stringify(r.json)}`);
    tok[key] = r.json.data.accessToken;
  }

  const scheme = db.get('SELECT id FROM taxonomy_schemes ORDER BY id LIMIT 1');
  const parent = db.run('INSERT INTO taxonomy_nodes (scheme_id, code, level, name_ar, name_en) VALUES (?,?,?,?,?)',
    [scheme.id, 'VALVES', 1, 'محابس', 'Valves']).id;
  db.run('INSERT INTO taxonomy_nodes (scheme_id, parent_id, code, level, name_ar, name_en) VALUES (?,?,?,?,?,?)',
    [scheme.id, parent, 'BALLVALVE', 2, 'محبس كروي', 'Ball valve']);
  const gov = db.get('SELECT id FROM governorates ORDER BY id LIMIT 1');
  fx.gov = Number(gov.id);
  const gov2 = db.get('SELECT id FROM governorates ORDER BY id DESC LIMIT 1');
  fx.gov2 = Number(gov2.id);

  // The buyer is the demo supplier company (it is a company with an owner).
  fx.buyerCompany = Number(db.get("SELECT cm.company_id FROM company_members cm JOIN users u ON u.id=cm.user_id WHERE u.email='supplier@demo.local'").company_id);

  // Three competing suppliers.
  fx.supA = makeCompanyWithOwner('مورد أ', 'supplier', fx.gov, 'a@vendors.example');
  fx.supB = makeCompanyWithOwner('مورد ب', 'supplier', fx.gov, 'b@vendors.example');
  fx.supC = makeCompanyWithOwner('مورد ج', 'supplier', fx.gov, 'c@vendors.example');

  // accounts.companiesFor(user)[0] is the caller's FIRST company, so the onboarding
  // gate inspects that one. Populate it fully rather than relying on ordering.
  for (const s of [fx.supA, fx.supB, fx.supC]) {
    db.run("UPDATE companies SET commercial_reg = ?, tax_id = ?, address = 'Cairo' WHERE id = ?",
      [`CR-${s.companyId}`, `TX-${s.companyId}`, s.companyId]);
    const r = await call('PUT', `/companies/${s.companyId}/interests`, {
      taxonomy_node_ids: [nodeByCode('VALVES')],
      governorate_ids: [fx.gov],
      lead_days: 7,
    }, tok.admin);
    assert.equal(r.status, 200, JSON.stringify(r.json));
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
  const { id } = db.run(
    `INSERT INTO products (sku, name_ar, taxonomy_node_id, status, review_status)
     VALUES (?,?,?,'active','approved')`,
    [`VALVE-${sku}-${Date.now()}`, 'محبس كروي', nodeByCode('BALLVALVE')]);
  return Number(id);
}

function rfqBody(overrides = {}) {
  return {
    buyer_company_id: fx.buyerCompany,
    type: 'product',
    title: 'طلب محابس كروية',
    delivery_governorate_id: fx.gov,
    items: [{ product_id: approvedProduct(), description: 'محبس كروي 2 بوصة', qty: 10 }],
    matching_mode: 'matched',
    required_services: [],
    ...overrides,
  };
}

// ── Phase 4: matched pricing request ───────────────────────────────────────
test('phase4: a matched request auto-addresses exactly the eligible suppliers', async () => {
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.data.matching_mode, 'matched');
  assert.ok(r.json.data.matching.matched >= 3, JSON.stringify(r.json.data.matching));

  const recipients = db.query('SELECT company_id FROM rfq_recipients WHERE rfq_id = ?', [r.json.data.id])
    .map((x) => Number(x.company_id));
  for (const s of [fx.supA, fx.supB, fx.supC]) {
    assert.ok(recipients.includes(s.companyId), `supplier ${s.companyId} was addressed by the RFQ`);
  }
  assert.equal(r.json.data.matching.notified > 0, true, 'the matched suppliers were notified');
});

test('phase4: matching_mode=manual preserves the old behaviour and never matches', async () => {
  const body = rfqBody({ matching_mode: 'manual', recipient_company_ids: [fx.supA.companyId] });
  const r = await call('POST', '/rfqs', body, tok.supplier);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.data.matching, null, 'the matcher is not invoked in manual mode');
  const recipients = db.query('SELECT company_id FROM rfq_recipients WHERE rfq_id = ?', [r.json.data.id]);
  assert.equal(recipients.length, 1, 'only the hand-picked recipient');
  assert.equal(db.query('SELECT * FROM rfq_matches WHERE rfq_id = ?', [r.json.data.id]).length, 0);
});

test('phase4: a matched supplier can actually quote (it is a real recipient)', async () => {
  // This is the integration point that is easy to get wrong: notifying someone
  // who is then refused at quote time because they were never added to
  // rfq_recipients.
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  const rfqId = r.json.data.id;
  const quote = await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: fx.supA.companyId,
    validity_days: 14,
    lines: [{ description: 'محبس', qty: 10, unit_price: 100, currency: 'EGP' }],
  }, fx.supA.token);
  assert.equal(quote.status, 201, JSON.stringify(quote.json));
});

// ── Phase 6: the offer form ────────────────────────────────────────────────
test('phase6: the offer carries shipping, installation, lead time and warranty', async () => {
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  const rfqId = r.json.data.id;
  const quote = await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: fx.supA.companyId,
    validity_days: 30,
    lead_days: 5,
    warranty: '12 months',
    payment_terms: '50% advance',
    includes_shipping: true,
    shipping_price: 250,
    installation_available: true,
    installation_scope: 'تركيب واختبار',
    installation_days: 2,
    lines: [{ description: 'محبس', qty: 10, unit_price: 100, currency: 'EGP' }],
    add_ons: [{ kind: 'services', amount: 500, currency: 'EGP' }],
    delivery_governorate_ids: [fx.gov, fx.gov2],
  }, fx.supA.token);
  assert.equal(quote.status, 201, JSON.stringify(quote.json));
  const d = quote.json.data;
  assert.equal(d.lead_days, 5);
  assert.equal(d.warranty, '12 months');
  assert.equal(d.includes_shipping, 1);
  assert.equal(Number(d.shipping_price), 250);
  assert.equal(d.installation_available, 1);
  assert.equal(d.installation_scope, 'تركيب واختبار');
  assert.equal(Number(d.landed_total), 1750, 'net 1000 + shipping 250 + services 500');

  const areas = db.query('SELECT governorate_id FROM quote_delivery_areas WHERE quote_id = ?', [d.id]);
  assert.equal(areas.length, 2, 'both delivery governorates were stored');
});

test('phase6: installation without a scope is refused', async () => {
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  const quote = await call('POST', `/rfqs/${r.json.data.id}/quotes`, {
    supplier_company_id: fx.supA.companyId,
    installation_available: true,
    lines: [{ description: 'محبس', qty: 1, unit_price: 100, currency: 'EGP' }],
  }, fx.supA.token);
  assert.equal(quote.status, 400, JSON.stringify(quote.json));
});

test('phase6: shipping claimed without a price or an area is refused', async () => {
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  const quote = await call('POST', `/rfqs/${r.json.data.id}/quotes`, {
    supplier_company_id: fx.supA.companyId,
    includes_shipping: true,
    lines: [{ description: 'محبس', qty: 1, unit_price: 100, currency: 'EGP' }],
  }, fx.supA.token);
  assert.equal(quote.status, 400, JSON.stringify(quote.json));
});

test('phase6: paid delivery without included shipping is refused', async () => {
  // paid_delivery describes shipping terms; claiming it while includes_shipping is
  // false is a contradiction the buyer would read as "delivery is priced" when it
  // is not.
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  const quote = await call('POST', `/rfqs/${r.json.data.id}/quotes`, {
    supplier_company_id: fx.supA.companyId,
    paid_delivery: true,
    lines: [{ description: 'محبس', qty: 1, unit_price: 100, currency: 'EGP' }],
  }, fx.supA.token);
  assert.equal(quote.status, 400, JSON.stringify(quote.json));
});

test('phase6: priced delivery per governorate is accepted and lands in the area table', async () => {
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  const quote = await call('POST', `/rfqs/${r.json.data.id}/quotes`, {
    supplier_company_id: fx.supA.companyId,
    includes_shipping: true,
    paid_delivery: true,
    shipping_price: 250,
    delivery_governorate_ids: [fx.gov],
    lines: [{ description: 'محبس', qty: 2, unit_price: 100, currency: 'EGP' }],
  }, fx.supA.token);
  assert.equal(quote.status, 201, JSON.stringify(quote.json));
  const areas = db.query('SELECT governorate_id, shipping_price FROM quote_delivery_areas WHERE quote_id = ?', [quote.json.data.id]);
  assert.equal(areas.length, 1);
  assert.equal(Number(areas[0].governorate_id), fx.gov);
  assert.equal(Number(areas[0].shipping_price), 250);
});

test('phase6: an unknown governorate is refused and nothing is left behind', async () => {
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  const rfqId = r.json.data.id;
  const quote = await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: fx.supA.companyId,
    delivery_governorate_ids: [999999],
    lines: [{ description: 'محبس', qty: 1, unit_price: 100, currency: 'EGP' }],
  }, fx.supA.token);
  assert.equal(quote.status, 400, JSON.stringify(quote.json));
  const count = db.query('SELECT COUNT(*) AS c FROM quotes WHERE rfq_id = ?', [rfqId])[0].c;
  assert.equal(Number(count), 0, 'the failed quote was rolled back entirely');
});

test('phase6: a supplier cannot attach another user\'s file', async () => {
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  const otherFile = db.run(
    "INSERT INTO files (owner_user_id, original_name, stored_path, mime_type, size_bytes) VALUES (?,?,?,?,?)",
    [fx.supB.userId, 'theirs.pdf', 'u99/x.pdf', 'application/pdf', 10]).id;
  const quote = await call('POST', `/rfqs/${r.json.data.id}/quotes`, {
    supplier_company_id: fx.supA.companyId,
    attachment_file_ids: [Number(otherFile)],
    lines: [{ description: 'محبس', qty: 1, unit_price: 100, currency: 'EGP' }],
  }, fx.supA.token);
  assert.equal(quote.status, 403, JSON.stringify(quote.json));
});

// ── Phase 7: price intelligence ────────────────────────────────────────────
test('phase7: landed cost is computed server-side and ignores a client-supplied value', async () => {
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  const quote = await call('POST', `/rfqs/${r.json.data.id}/quotes`, {
    supplier_company_id: fx.supA.companyId,
    landed_total: 1,            // a lie the server must ignore
    shipping_price: 100,
    includes_shipping: true,
    lines: [{ description: 'x', qty: 2, unit_price: 500, currency: 'EGP' }],
  }, fx.supA.token);
  assert.equal(quote.status, 201, JSON.stringify(quote.json));
  assert.equal(Number(quote.json.data.landed_total), 1100, 'net 1000 + shipping 100');
});

test('phase6: the quoted shipping price reaches the ORDER total, not just the comparison', async () => {
  // Regression: quoteTotals() read only quote_add_ons, while pricing.landedCost()
  // read the structured shipping_price column. The comparison therefore included
  // delivery and the order did not — an accepted quote was invoiced short by the
  // shipping price. Both must now agree.
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  const rfqId = r.json.data.id;
  const quote = await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: fx.supA.companyId,
    includes_shipping: true,
    paid_delivery: true,
    shipping_price: 300,
    delivery_governorate_ids: [fx.gov],
    lines: [{ description: 'محبس', qty: 10, unit_price: 1000, currency: 'EGP' }],
  }, fx.supA.token);
  assert.equal(quote.status, 201, JSON.stringify(quote.json));

  const compare = await call('GET', `/rfqs/${rfqId}/compare`, undefined, tok.supplier);
  const landed = Number(compare.json.data.quotes[0].intelligence.landed_total);
  assert.equal(landed, 10300, 'landed cost includes the 300 shipping');

  const accept = await call('POST', `/quotes/${quote.json.data.id}/accept`, {}, tok.supplier);
  assert.equal(accept.status, 201, JSON.stringify(accept.json));
  assert.equal(Number(accept.json.data.net_total), 10000);
  assert.equal(Number(accept.json.data.shipping_total), 300, 'the order carries the shipping line');
  assert.equal(Number(accept.json.data.grand_total), 10300,
    'the order total equals the landed cost the buyer was shown');
});

test('phase7: a strictly lower quote raises a lower-price alert; an equal one does not', async () => {
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  const rfqId = r.json.data.id;

  const first = await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: fx.supA.companyId,
    lines: [{ description: 'x', qty: 1, unit_price: 1000, currency: 'EGP' }],
  }, fx.supA.token);
  assert.equal(first.status, 201);

  // Equal price: no lower-price alert.
  const equal = await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: fx.supB.companyId,
    lines: [{ description: 'x', qty: 1, unit_price: 1000, currency: 'EGP' }],
  }, fx.supB.token);
  assert.equal(equal.status, 201);
  const alertsAfterEqual = db.query(
    "SELECT id FROM notifications WHERE kind='quote.lower_price' AND ref_id=?", [rfqId]).length;
  assert.equal(alertsAfterEqual, 0, 'an equal price is not a lower price');

  // Strictly lower: alert fires.
  const lower = await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: fx.supC.companyId,
    lines: [{ description: 'x', qty: 1, unit_price: 800, currency: 'EGP' }],
  }, fx.supC.token);
  assert.equal(lower.status, 201);
  const alertsAfterLower = db.query(
    "SELECT id FROM notifications WHERE kind='quote.lower_price' AND ref_id=?", [rfqId]).length;
  assert.ok(alertsAfterLower > 0, 'a strictly lower price raises the alert');
  assert.equal(lower.json.data.is_lowest, true);
});

test('phase7: the comparison ladder carries landed cost, delta, percentage and best value', async () => {
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  const rfqId = r.json.data.id;

  await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: fx.supA.companyId, lead_days: 30,
    lines: [{ description: 'x', qty: 1, unit_price: 1000, currency: 'EGP' }],
  }, fx.supA.token);
  await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: fx.supB.companyId, lead_days: 2, warranty: '24 months',
    lines: [{ description: 'x', qty: 1, unit_price: 1100, currency: 'EGP' }],
  }, fx.supB.token);

  const cmp = await call('GET', `/rfqs/${rfqId}/compare`, undefined, tok.supplier);
  assert.equal(cmp.status, 200, JSON.stringify(cmp.json));
  const quotes = cmp.json.data.quotes;
  assert.equal(quotes.length, 2);

  const cheapest = quotes[0];
  assert.equal(Number(cheapest.intelligence.landed_total), 1000);
  assert.equal(cheapest.intelligence.is_lowest, true);
  assert.equal(Number(cheapest.intelligence.delta_from_lowest), 0);

  const second = quotes[1];
  assert.equal(Number(second.intelligence.landed_total), 1100);
  assert.equal(Number(second.intelligence.delta_from_lowest), 100, 'delta from the lowest');
  assert.equal(Number(second.intelligence.percent_from_lowest), 10, '10% above the lowest');

  // Best value is not simply the cheapest: B is 10% dearer but far faster and
  // carries a warranty, and the summary reports which quote that is.
  assert.ok(cmp.json.data.summary.best_value_quote_id, 'a best-value quote is identified');
  assert.ok(cmp.json.data.summary.value_weights, 'the weights are exposed so the UI can explain it');
});

test('phase7: value scoring rewards speed and warranty, not price alone', async () => {
  const cheapSlow = { lead_days: 60, warranty: null, installation_available: 0 };
  const dearFast = { lead_days: 1, warranty: '36 months', installation_available: 1 };
  const ctx = { minLanded: 1000, maxLead: 60, supplierVerified: true };
  const slow = pricing.valueScore(cheapSlow, 1000, ctx);
  const fast = pricing.valueScore(dearFast, 1050, ctx);
  assert.ok(fast < slow, `fast+dear (${fast}) should beat slow+cheap (${slow}) on value`);
});

test('phase7: a supplier sees only its own quote and never a competitor price', async () => {
  const r = await call('POST', '/rfqs', rfqBody(), tok.supplier);
  const rfqId = r.json.data.id;
  await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: fx.supA.companyId,
    lines: [{ description: 'A', qty: 1, unit_price: 900, currency: 'EGP' }],
  }, fx.supA.token);
  await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: fx.supB.companyId,
    lines: [{ description: 'B', qty: 1, unit_price: 700, currency: 'EGP' }],
  }, fx.supB.token);

  // Supplier A asks for the comparison: it must see its own quote only.
  const cmp = await call('GET', `/rfqs/${rfqId}/compare`, undefined, fx.supA.token);
  assert.equal(cmp.status, 200, JSON.stringify(cmp.json));
  const visible = cmp.json.data.quotes;
  assert.equal(visible.length, 1, 'a supplier sees exactly one quote: its own');
  assert.equal(Number(visible[0].supplier_company_id), fx.supA.companyId);
  assert.ok(!JSON.stringify(cmp.json).includes('700'), 'the competitor price is absent from the payload');
});

test('phase7: a blind RFQ hides supplier identity from the buyer but still compares prices', async () => {
  const r = await call('POST', '/rfqs', rfqBody({ is_blind: true }), tok.supplier);
  const rfqId = r.json.data.id;
  await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: fx.supA.companyId,
    lines: [{ description: 'x', qty: 1, unit_price: 500, currency: 'EGP' }],
  }, fx.supA.token);

  const cmp = await call('GET', `/rfqs/${rfqId}/compare`, undefined, tok.supplier);
  assert.equal(cmp.status, 200);
  const q = cmp.json.data.quotes[0];
  assert.equal(q.supplier_company_id, null, 'identity is masked');
  assert.equal(q.supplier_ar, null);
  assert.equal(Number(q.intelligence.landed_total), 500, 'the price is still comparable');
});

test('phase7: quote_submitted by a non-recipient is still refused (no regression)', async () => {
  const manual = await call('POST', '/rfqs', rfqBody({ matching_mode: 'manual', recipient_company_ids: [fx.supA.companyId] }), tok.supplier);
  const rfqId = manual.json.data.id;
  const quote = await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: fx.supC.companyId,
    lines: [{ description: 'x', qty: 1, unit_price: 1, currency: 'EGP' }],
  }, fx.supC.token);
  assert.equal(quote.status, 404, 'a company the RFQ was not addressed to cannot quote');
});
