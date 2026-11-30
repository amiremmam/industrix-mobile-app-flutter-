'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('isolation');
// Phase 9 — object-level authorisation matrix (BOLA / IDOR / negative RBAC).
//
// Every scenario builds its OWN users and companies. The shared demo accounts are
// deliberately NOT used: demo data changes over time and would hide a regression
// where one seeded company can read another seeded company's commercial records.
//
// Rules asserted here:
//   * a company that is not a party to a record can never read or mutate it;
//   * "not a party" answers 404, not 403, so identifiers cannot be probed;
//   * the decisive check is the DATABASE SIDE EFFECT, not only the HTTP status:
//     a rejected write must leave no row / no status change behind;
//   * records created by one scenario stay invisible to the next one.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync } = require('node:child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-iso-'));
process.env.DATABASE_PATH = path.join(tmp, 'test.db');
process.env.JWT_SECRET = 'isolation-test-secret';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
// This file creates a fresh account and company per scenario, which legitimately
// exceeds the production-shaped rate limits. The limits themselves are exercised
// by their own test; here they would only make the suite order-dependent.
process.env.RATE_LIMIT_SIGNUP = '500';
process.env.RATE_LIMIT_LOGIN = '500';
process.env.RATE_LIMIT_WRITE = '500';
process.env.RATE_LIMIT_UPLOAD = '500';
const backendDir = path.join(__dirname, '..');
execSync('node db/migrate.js', { cwd: backendDir, env: { ...process.env }, stdio: 'pipe' });
execSync('node db/seed.js', { cwd: backendDir, env: { ...process.env }, stdio: 'pipe' });

const app = require('../src/app');
const db = require('../src/db');

let server, base;
// One hook only: the server must be listening before any fixture account is
// created, and node:test does not guarantee ordering across separate hooks.
after(() => { server.close(); db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

async function call(method, p, body, token) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

let seq = 0;
// A fresh account + a fresh company, created through the public API only.
//
// The account is put through the real progressive-onboarding endpoints instead of
// being inserted into the tables directly: the fixtures must behave like live
// users, and reaching a business feature is itself a check of that contract.
async function newActor(role, companyType) {
  seq += 1;
  const email = `iso-${Date.now()}-${seq}@isolation.test`;
  const reg = await call('POST', '/auth/register', {
    email, password: 'IsoTest!2345', full_name: `Isolation ${seq}`, role,
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.json));
  const token = reg.json.data.accessToken;
  // Step 1+2 of progressive onboarding: the company profile, including the
  // primary address that create_rfq asks for.
  const co = await call('POST', '/onboarding/company', {
    name_ar: `شركة عزل ${seq}`, name_en: `Isolation Co ${seq}`, type: companyType,
    address: `${seq} Isolation Street`, governorate_id: 1,
  }, token);
  assert.equal(co.status, 201, JSON.stringify(co.json));
  const companyId = co.json.data.company_id;

  // Step 3: business registration + one uploaded document, which is what
  // submit_quote / publish_product ask for. A supplier without papers must not be
  // able to quote, so the fixture has to hold real papers.
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4 fixture registration')], { type: 'application/pdf' }), `reg-${seq}.pdf`);
  form.append('purpose', 'document');
  const up = await fetch(`${base}/files`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const uploaded = await up.json();
  assert.equal(up.status, 201, JSON.stringify(uploaded));

  const biz = await call('PATCH', '/onboarding/business', {
    commercial_reg: `CR-ISO-${seq}`, tax_id: `TX-ISO-${seq}`,
    document_file_ids: [uploaded.data.id],
  }, token);
  assert.equal(biz.status, 200, JSON.stringify(biz.json));
  assert.deepEqual(biz.json.data.missing, [], 'fixture account satisfies the onboarding checklist');

  return { email, token, companyId, role, fileId: uploaded.data.id };
}

function dbCount(sql, params = []) {
  return db.get(sql, params).c;
}

// Builds the fixture the whole file uses: two fully independent trading pairs so
// "outsider" always means "a real, active, authenticated company that is simply
// not a party to this record" — never "unauthenticated".
let buyerA, supplierA, buyerB, supplierB, carrier, admin;

before(async () => {
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  buyerA = await newActor('factory', 'factory');
  supplierA = await newActor('supplier', 'supplier');
  buyerB = await newActor('factory', 'factory');
  supplierB = await newActor('supplier', 'supplier');
  carrier = await newActor('logistics', 'logistics');
  admin = await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' });
  admin = admin.json.data;
});

// One shared RFQ between buyerA and supplierA, addressed to supplierA only.
async function newRfq(title = 'Isolation RFQ') {
  const r = await call('POST', '/rfqs', {
    buyer_company_id: buyerA.companyId, title,
    items: [{ description: 'Isolated line item', qty: 1 }],
    recipient_company_ids: [supplierA.companyId],
  }, buyerA.token);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.data;
}

async function newQuote(rfqId, price = 1000) {
  const q = await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: supplierA.companyId,
    lines: [{ description: 'Isolated line item', qty: 1, unit_price: price }],
  }, supplierA.token);
  assert.equal(q.status, 201, JSON.stringify(q.json));
  return q.json.data;
}

test('isolation: the fixture companies and users are genuinely separate', async () => {
  const ids = [buyerA.companyId, supplierA.companyId, buyerB.companyId, supplierB.companyId, carrier.companyId];
  assert.equal(new Set(ids).size, ids.length, 'each scenario company has its own id');
  // No seeded demo company made it into the fixture.
  for (const a of [buyerA, supplierA, buyerB, supplierB, carrier]) {
    assert.ok(a.email.endsWith('@isolation.test'));
  }
});

test('isolation: a non-recipient company cannot read an RFQ', async () => {
  const rfq = await newRfq('RFQ readable by buyer + recipient only');

  assert.equal((await call('GET', `/rfqs/${rfq.id}`, null, buyerA.token)).status, 200, 'buyer reads own RFQ');
  assert.equal((await call('GET', `/rfqs/${rfq.id}`, null, supplierA.token)).status, 200, 'addressed supplier reads it');
  assert.equal((await call('GET', `/rfqs/${rfq.id}`, null, supplierB.token)).status, 404, 'other supplier: hidden');
  assert.equal((await call('GET', `/rfqs/${rfq.id}`, null, buyerB.token)).status, 404, 'other buyer: hidden');
  assert.equal((await call('GET', `/rfqs/${rfq.id}`, null, admin.accessToken)).status, 200, 'admin (audited role) reads it');

  // Listing must not leak it either.
  const list = await call('GET', '/rfqs?limit=100', null, supplierB.token);
  assert.equal(list.status, 200);
  assert.equal(list.json.data.filter((r) => r.id === rfq.id).length, 0, 'absent from the outsider list');
});

test('isolation: an outsider cannot quote, and no quote row is created', async () => {
  const rfq = await newRfq('RFQ quoting isolation');
  const before = dbCount('SELECT COUNT(*) AS c FROM quotes WHERE rfq_id = ?', [rfq.id]);

  // 1) Outsider quotes through its own company.
  const asOutsider = await call('POST', `/rfqs/${rfq.id}/quotes`, {
    supplier_company_id: supplierB.companyId,
    lines: [{ description: 'poison', qty: 1, unit_price: 1 }],
  }, supplierB.token);
  assert.equal(asOutsider.status, 404, JSON.stringify(asOutsider.json));

  // 2) Outsider tries to attribute the quote to the addressed company it does not belong to.
  const asSpoof = await call('POST', `/rfqs/${rfq.id}/quotes`, {
    supplier_company_id: supplierA.companyId,
    lines: [{ description: 'spoof', qty: 1, unit_price: 1 }],
  }, supplierB.token);
  assert.equal(asSpoof.status, 403, JSON.stringify(asSpoof.json));

  const afterCount = dbCount('SELECT COUNT(*) AS c FROM quotes WHERE rfq_id = ?', [rfq.id]);
  assert.equal(afterCount, before, 'no quote row was written by either attempt');
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM quote_lines WHERE description IN (?,?)', ['poison', 'spoof']), 0,
    'no orphan quote line was written');
});

test('isolation: quoting is refused once the RFQ is no longer open', async () => {
  const rfq = await newRfq('RFQ closed for quoting');
  await newQuote(rfq.id, 500);
  const close = await call('PATCH', `/rfqs/${rfq.id}/status`, { status: 'closed' }, buyerA.token);
  assert.equal(close.status, 200);
  const late = await call('POST', `/rfqs/${rfq.id}/quotes`, {
    supplier_company_id: supplierA.companyId,
    lines: [{ description: 'too late', qty: 1, unit_price: 1 }],
  }, supplierA.token);
  assert.notEqual(late.status, 201, 'a closed RFQ accepts no new quote');
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM quote_lines WHERE description = ?', ['too late']), 0);
});

test('isolation: quote comparison is visible to parties only', async () => {
  const rfq = await newRfq('RFQ compare isolation');
  await newQuote(rfq.id, 700);
  assert.equal((await call('GET', `/rfqs/${rfq.id}/compare`, null, buyerA.token)).status, 200);
  assert.equal((await call('GET', `/rfqs/${rfq.id}/compare`, null, supplierA.token)).status, 200);
  assert.equal((await call('GET', `/rfqs/${rfq.id}/compare`, null, supplierB.token)).status, 404);
});

test('confidentiality: a supplier never sees a rival bid on the same RFQ', async () => {
  // A second supplier that IS legitimately addressed by the RFQ. Both bid; each
  // must see only its own price, while the buyer sees both.
  const rivalSupplier = await newActor('supplier', 'supplier');
  const rfqResponse = await call('POST', '/rfqs', {
    buyer_company_id: buyerA.companyId, title: 'Two-bidder RFQ',
    items: [{ description: 'line', qty: 1 }],
    recipient_company_ids: [supplierA.companyId, rivalSupplier.companyId],
  }, buyerA.token);
  assert.equal(rfqResponse.status, 201, JSON.stringify(rfqResponse.json));
  const rfq = rfqResponse.json.data;

  const bidA = await newQuote(rfq.id, 1000);
  const bidB = await call('POST', `/rfqs/${rfq.id}/quotes`, {
    supplier_company_id: rivalSupplier.companyId,
    lines: [{ description: 'line', qty: 1, unit_price: 800 }],
  }, rivalSupplier.token);
  assert.equal(bidB.status, 201, JSON.stringify(bidB.json));

  // Supplier A opened the RFQ: its own quote only.
  const asA = await call('GET', `/rfqs/${rfq.id}`, null, supplierA.token);
  assert.equal(asA.status, 200);
  assert.deepEqual(asA.json.data.quotes.map((q) => q.id), [bidA.id], 'supplier A sees exactly its own bid');
  assert.equal(asA.json.data.quotes_count, 2, 'but knows how many bids exist');

  // Same through the compare endpoint.
  const cmpA = await call('GET', `/rfqs/${rfq.id}/compare`, null, supplierA.token);
  assert.equal(cmpA.status, 200);
  assert.deepEqual(cmpA.json.data.quotes.map((q) => q.id), [bidA.id], 'compare is also filtered');
  // Assert on the FIELDS, not on a substring of the serialised JSON.
  // The previous form — !JSON.stringify(payload).includes('800') — was an
  // order-dependent flake: any id, timestamp or random upload path containing the
  // digits "800" satisfied it. Measured at ~1.7% per run over three hex ids, which
  // is exactly how run 46141318165 failed while three local attempts passed.
  for (const q of cmpA.json.data.quotes) {
    assert.notEqual(q.id, bidB.id, "the rival's quote is not in the payload");
    assert.notEqual(Number(q.total), 800, "the rival's price is not in the payload");
    for (const line of q.lines || []) {
      assert.notEqual(Number(line.unit_price), 800, "the rival's unit price is not in the payload");
    }
  }
  assert.ok(!JSON.stringify(cmpA.json.data.quotes).includes('"supplier_company_id":' + rivalSupplier.companyId),
    "the rival's company id is absent from the quotes");

  // The buyer sees both, and supplier names.
  const asBuyer = await call('GET', `/rfqs/${rfq.id}/compare`, null, buyerA.token);
  assert.equal(asBuyer.json.data.quotes.length, 2);
  assert.ok(asBuyer.json.data.quotes.every((q) => q.supplier_ar), 'buyer sees supplier names on a normal RFQ');

  // A blind RFQ hides supplier identity from the buyer until the award.
  const blind = await call('POST', '/rfqs', {
    buyer_company_id: buyerA.companyId, title: 'Blind RFQ', is_blind: true,
    items: [{ description: 'line', qty: 1 }],
    recipient_company_ids: [supplierA.companyId],
  }, buyerA.token);
  assert.equal(blind.status, 201, JSON.stringify(blind.json));
  await call('POST', `/rfqs/${blind.json.data.id}/quotes`, {
    supplier_company_id: supplierA.companyId,
    lines: [{ description: 'line', qty: 1, unit_price: 500 }],
  }, supplierA.token);
  const blindView = await call('GET', `/rfqs/${blind.json.data.id}/compare`, null, buyerA.token);
  assert.equal(blindView.json.data.quotes.length, 1, 'buyer still sees the bid');
  assert.equal(blindView.json.data.quotes[0].supplier_ar, null, 'but not who submitted it');
});

test('isolation: orders are party-only for read and for status change', async () => {
  const rfq = await newRfq('RFQ order isolation');
  const quote = await newQuote(rfq.id, 2500);
  const order = await call('POST', `/quotes/${quote.id}/accept`, {}, buyerA.token);
  assert.equal(order.status, 201, JSON.stringify(order.json));
  const orderId = order.json.data.id;

  assert.equal((await call('GET', `/orders/${orderId}`, null, buyerA.token)).status, 200, 'buyer reads');
  assert.equal((await call('GET', `/orders/${orderId}`, null, supplierA.token)).status, 200, 'supplier reads');
  assert.equal((await call('GET', `/orders/${orderId}`, null, buyerB.token)).status, 404, 'other buyer: hidden');
  assert.equal((await call('GET', `/orders/${orderId}`, null, supplierB.token)).status, 404, 'other supplier: hidden');

  const statusBefore = db.get('SELECT status FROM orders WHERE id = ?', [orderId]).status;
  const mutate = await call('PATCH', `/orders/${orderId}/status`, { status: 'delivered' }, buyerB.token);
  assert.equal(mutate.status, 404, JSON.stringify(mutate.json));
  assert.equal(db.get('SELECT status FROM orders WHERE id = ?', [orderId]).status, statusBefore,
    'the outsider changed nothing in the database');
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM order_status_history WHERE order_id = ? AND to_status = ?', [orderId, 'delivered']), 0,
    'no history row was forged');

  const list = await call('GET', '/orders?limit=100', null, supplierB.token);
  assert.equal(list.json.data.filter((o) => o.id === orderId).length, 0, 'absent from the outsider list');
});

test('isolation: a quote cannot be accepted twice, and the second attempt writes no order', async () => {
  const rfq = await newRfq('RFQ double accept');
  const quote = await newQuote(rfq.id, 900);
  const first = await call('POST', `/quotes/${quote.id}/accept`, {}, buyerA.token);
  assert.equal(first.status, 201, JSON.stringify(first.json));
  const ordersBefore = dbCount('SELECT COUNT(*) AS c FROM orders WHERE quote_id = ?', [quote.id]);

  const second = await call('POST', `/quotes/${quote.id}/accept`, {}, buyerA.token);
  assert.equal(second.status, 409, JSON.stringify(second.json));
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM orders WHERE quote_id = ?', [quote.id]), ordersBefore,
    'still exactly one order for this quote');

  // A non-party buyer cannot accept it either (404, no side effect).
  const rfq2 = await newRfq('RFQ foreign accept');
  const quote2 = await newQuote(rfq2.id, 300);
  const stolen = await call('POST', `/quotes/${quote2.id}/accept`, {}, buyerB.token);
  assert.equal(stolen.status, 403, JSON.stringify(stolen.json));
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM orders WHERE quote_id = ?', [quote2.id]), 0, 'no order for the thief');
});

test('isolation: shipments are visible to, and mutable by, parties only', async () => {
  const rfq = await newRfq('RFQ shipment isolation');
  const quote = await newQuote(rfq.id, 4000);
  const order = await call('POST', `/quotes/${quote.id}/accept`, {}, buyerA.token);
  const orderId = order.json.data.id;

  // An unrelated logistics company cannot book itself onto another pair's order.
  const foreign = await call('POST', `/orders/${orderId}/shipments`, {
    carrier_company_id: carrier.companyId, cargo: 'not mine',
  }, supplierB.token);
  assert.equal(foreign.status, 404, JSON.stringify(foreign.json));
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM shipments WHERE order_id = ? AND cargo = ?', [orderId, 'not mine']), 0);

  const ship = await call('POST', `/orders/${orderId}/shipments`, {
    carrier_company_id: carrier.companyId, cargo: 'legitimate',
  }, buyerA.token);
  assert.equal(ship.status, 201, JSON.stringify(ship.json));
  const shipId = ship.json.data.id;

  // Shipper and trading parties may progress it; an unrelated company may not.
  // The status must be one of the real event values now, so this also proves the
  // endpoint is not a free-form status setter.
  const outsiderEvent = await call('POST', `/shipments/${shipId}/events`, { status: 'in_transit' }, supplierB.token);
  assert.equal(outsiderEvent.status, 404, JSON.stringify(outsiderEvent.json));
  assert.equal(db.get('SELECT status FROM shipments WHERE id = ?', [shipId]).status, 'booked', 'outsider changed nothing');

  // booked -> in_transit is not a legal step; the graph must be walked in order.
  const skip = await call('POST', `/shipments/${shipId}/events`, { status: 'in_transit' }, carrier.token);
  assert.equal(skip.status, 409, JSON.stringify(skip.json));
  const carrierEvent = await call('POST', `/shipments/${shipId}/events`, { status: 'picked_up' }, carrier.token);
  assert.equal(carrierEvent.status, 200, JSON.stringify(carrierEvent.json));
  const nextEvent = await call('POST', `/shipments/${shipId}/events`, { status: 'in_transit' }, carrier.token);
  assert.equal(nextEvent.status, 200, JSON.stringify(nextEvent.json));

  // The delivery OTP proves possession; a non-party must not be able to brute it
  // or to write a proof row.
  const outsiderProof = await call('POST', `/shipments/${shipId}/proof`, { otp: '000000' }, supplierB.token);
  assert.equal(outsiderProof.status, 404, JSON.stringify(outsiderProof.json));
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM delivery_proofs WHERE shipment_id = ?', [shipId]), 0);

  // The shipment list is scoped, not global.
  const outsiderList = await call('GET', '/shipments?limit=100', null, buyerB.token);
  assert.equal(outsiderList.json.data.filter((s) => s.id === shipId).length, 0, 'foreign shipment absent from list');
  const carrierList = await call('GET', '/shipments?limit=100', null, carrier.token);
  assert.equal(carrierList.json.data.filter((s) => s.id === shipId).length, 1, 'carrier sees its own shipment');

  const proof = await call('POST', `/shipments/${shipId}/proof`, { otp: ship.json.data.delivery_otp }, buyerA.token);
  assert.equal(proof.status, 200, JSON.stringify(proof.json));
  assert.equal(db.get('SELECT status FROM shipments WHERE id = ?', [shipId]).status, 'delivered');
});

test('shipments: the delivery-OTP hash never appears in any response body', async () => {
  // A six-digit OTP hashed with unsalted sha256 is recoverable by brute force in
  // well under a second, so leaking `otp_hash` is the same as leaking the OTP.
  // Both shipment reads used `SELECT *` / `SELECT s.*` and returned the column.
  const rfq = await newRfq('RFQ otp hash leak');
  const quote = await newQuote(rfq.id, 5000);
  const order = await call('POST', `/quotes/${quote.id}/accept`, {}, buyerA.token);
  const orderId = order.json.data.id;

  const ship = await call('POST', `/orders/${orderId}/shipments`, {
    carrier_company_id: carrier.companyId, cargo: 'otp leak probe',
  }, buyerA.token);
  assert.equal(ship.status, 201, JSON.stringify(ship.json));
  const shipId = ship.json.data.id;

  // It must really exist in the database, or this test would pass vacuously.
  const stored = db.get('SELECT otp_hash FROM shipments WHERE id = ?', [shipId]).otp_hash;
  assert.match(stored, /^[0-9a-f]{64}$/, 'the hash exists in the table');

  const bodies = {
    'POST /orders/:id/shipments (booker)': ship.json,
    'GET /orders/:id (buyer)': (await call('GET', `/orders/${orderId}`, null, buyerA.token)).json,
    'GET /orders/:id (supplier)': (await call('GET', `/orders/${orderId}`, null, supplierA.token)).json,
    'GET /shipments (buyer)': (await call('GET', '/shipments?limit=100', null, buyerA.token)).json,
    'GET /shipments (carrier)': (await call('GET', '/shipments?limit=100', null, carrier.token)).json,
  };
  for (const [label, body] of Object.entries(bodies)) {
    const raw = JSON.stringify(body);
    assert.ok(!raw.includes(stored), `${label} must not expose otp_hash`);
    assert.ok(!/"otp_hash"/.test(raw), `${label} must not even name otp_hash`);
  }

  // Removing the field must not remove the feature: the buyer still receives the
  // code, and only the buyer.
  assert.equal(typeof ship.json.data.delivery_otp, 'string');
  assert.match(ship.json.data.delivery_otp, /^\d{6}$/);
  const supplierView = JSON.stringify((await call('GET', `/orders/${orderId}`, null, supplierA.token)).json);
  assert.ok(!supplierView.includes(ship.json.data.delivery_otp), 'the supplier never sees the OTP');

  // And proof still verifies against the stored hash.
  await call('POST', `/shipments/${shipId}/events`, { status: 'picked_up' }, carrier.token);
  await call('POST', `/shipments/${shipId}/events`, { status: 'in_transit' }, carrier.token);
  await call('POST', `/shipments/${shipId}/events`, { status: 'out_for_delivery' }, carrier.token);
  const proof = await call('POST', `/shipments/${shipId}/proof`, { otp: ship.json.data.delivery_otp }, buyerA.token);
  assert.equal(proof.status, 200, JSON.stringify(proof.json));
});

test('isolation: notifications are per user, and marking read is scoped', async () => {
  const rfq = await newRfq('RFQ notification isolation');
  await newQuote(rfq.id);
  // The supplier was addressed, so the buyer got a "new quote" notification.
  const buyerList = await call('GET', '/notifications?limit=100', null, buyerA.token);
  assert.ok(buyerList.json.data.length >= 1, 'buyer has its own notification');
  const buyerNotif = buyerList.json.data[0];

  // An outsider cannot mark another user's notification as read.
  const hijack = await call('PATCH', `/notifications/${buyerNotif.id}/read`, {}, supplierB.token);
  assert.equal(hijack.status, 200, 'the call is a no-op, not an existence oracle');
  assert.equal(db.get('SELECT is_read FROM notifications WHERE id = ?', [buyerNotif.id]).is_read, 0,
    'the row is still unread: the UPDATE was scoped to the caller');

  const outsiderList = await call('GET', '/notifications?limit=100', null, supplierB.token);
  assert.equal(outsiderList.json.data.filter((n) => n.id === buyerNotif.id).length, 0, 'never listed to the outsider');

  const own = await call('PATCH', `/notifications/${buyerNotif.id}/read`, {}, buyerA.token);
  assert.equal(own.status, 200);
  assert.equal(db.get('SELECT is_read FROM notifications WHERE id = ?', [buyerNotif.id]).is_read, 1);
});

test('isolation: admin surfaces stay closed to non-admins, open to the audited admin role', async () => {
  for (const p of ['/admin/stats', '/admin/audit', '/users', '/admin/reports/geo']) {
    assert.equal((await call('GET', p, null, buyerA.token)).status, 403, `${p} is 403 for a normal company`);
    assert.equal((await call('GET', p, null, admin.accessToken)).status, 200, `${p} is 200 for admin`);
  }
  const escalate = await call('PATCH', `/companies/${buyerA.companyId}/verify`, { verification_status: 'verified' }, buyerA.token);
  assert.equal(escalate.status, 403, 'a company cannot verify itself');
  assert.notEqual(db.get('SELECT verification_status FROM companies WHERE id = ?', [buyerA.companyId]).verification_status, 'verified');
});

test('isolation: unauthenticated and suspended accounts reach nothing', async () => {
  for (const [m, p] of [['GET', '/rfqs'], ['GET', '/orders'], ['GET', '/shipments'], ['GET', '/notifications']]) {
    assert.equal((await call(m, p)).status, 401, `${p} rejects anonymous calls`);
  }
  // Suspend a throwaway company owner and confirm the token stops working.
  const victim = await newActor('supplier', 'supplier');
  const suspend = await call('PATCH', `/users/${db.get('SELECT id FROM users WHERE email = ?', [victim.email]).id}/status`,
    { status: 'suspended' }, admin.accessToken);
  assert.equal(suspend.status, 200, JSON.stringify(suspend.json));
  assert.equal((await call('GET', '/rfqs', null, victim.token)).status, 401, 'suspended account is rejected');
});

test('isolation: a file uploaded by one company is not readable by another', async () => {
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4 isolation probe')], { type: 'application/pdf' }), 'probe.pdf');
  form.append('purpose', 'document');
  const upload = await fetch(`${base}/files`, { method: 'POST', headers: { Authorization: `Bearer ${buyerA.token}` }, body: form });
  const uploaded = await upload.json();
  assert.equal(upload.status, 201, JSON.stringify(uploaded));
  const fileId = uploaded.data.id;

  const ownerRead = await call('GET', `/files/${fileId}`, null, buyerA.token);
  assert.equal(ownerRead.status, 200);
  const outsiderRead = await call('GET', `/files/${fileId}`, null, buyerB.token);
  assert.notEqual(outsiderRead.status, 200, 'a foreign company cannot obtain a signed URL');
  const outsiderContent = await call('GET', `/files/${fileId}/content`, null, buyerB.token);
  assert.notEqual(outsiderContent.status, 200, 'a foreign company cannot fetch the bytes');
});

// ── Round 2: gaps found by the external audit of commit f54a3bb ─────────────
// Each of these reproduced a real hole that the first 13 cases did not cover.

test('isolation: an authenticated user with NO company membership owns nothing', async () => {
  // A registered account that never created a company. Its list endpoints used to
  // fall back to the whole table because the filter was guarded by `mine.length`.
  const lonely = await call('POST', '/auth/register', {
    email: `nomember-${Date.now()}@isolation.test`, password: 'IsoTest!2345',
    full_name: 'No Membership', role: 'buyer',
  });
  assert.equal(lonely.status, 201, JSON.stringify(lonely.json));
  const token = lonely.json.data.accessToken;

  // Data definitely exists by now (earlier tests created RFQs and orders).
  const rfqs = await call('GET', '/rfqs?limit=100', null, token);
  const orders = await call('GET', '/orders?limit=100', null, token);
  const shipments = await call('GET', '/shipments?limit=100', null, token);
  assert.equal(rfqs.status, 200);
  assert.equal(rfqs.json.total, 0, 'a memberless account must see no RFQ');
  assert.equal(orders.json.total, 0, 'a memberless account must see no order');
  assert.equal(shipments.json.total, 0, 'a memberless account must see no shipment');
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM rfqs WHERE deleted_at IS NULL') > 0, true,
    'and the table is not empty, so the zero above is a real filter');
});

test('award: one RFQ can be awarded only once, even to two different quotes', async () => {
  const rfqResponse = await call('POST', '/rfqs', {
    buyer_company_id: buyerA.companyId, title: 'Single-award RFQ',
    items: [{ description: 'line', qty: 1 }],
    recipient_company_ids: [supplierA.companyId, supplierB.companyId],
  }, buyerA.token);
  assert.equal(rfqResponse.status, 201, JSON.stringify(rfqResponse.json));
  const rfq = rfqResponse.json.data;

  const bid1 = await newQuote(rfq.id, 1000);
  const bid2 = await call('POST', `/rfqs/${rfq.id}/quotes`, {
    supplier_company_id: supplierB.companyId,
    lines: [{ description: 'line', qty: 1, unit_price: 900 }],
  }, supplierB.token);
  assert.equal(bid2.status, 201, JSON.stringify(bid2.json));

  const first = await call('POST', `/quotes/${bid1.id}/accept`, {}, buyerA.token);
  assert.equal(first.status, 201, JSON.stringify(first.json));

  // A different quote on the same RFQ must not create a second order.
  const second = await call('POST', `/quotes/${bid2.json.data.id}/accept`, {}, buyerA.token);
  assert.equal(second.status, 409, JSON.stringify(second.json));
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM orders WHERE rfq_id = ?', [rfq.id]), 1, 'exactly one order');
  assert.equal(dbCount("SELECT COUNT(*) AS c FROM quotes WHERE rfq_id = ? AND status = 'rejected'", [rfq.id]), 1,
    'the losing bid is recorded as rejected, not silently left submitted');
});

test('award: only a company officer may accept a quote or move an order', async () => {
  // A second member of the buying company with a non-owner role. They may read the
  // company's records, but they must not be able to spend its money.
  const staffMember = await call('POST', '/auth/register', {
    email: `staff-${Date.now()}@isolation.test`, password: 'IsoTest!2345',
    full_name: 'Staff Member', role: 'factory',
  });
  const staffToken = staffMember.json.data.accessToken;
  const staffUserId = db.get('SELECT id FROM users WHERE email = ?',
    [JSON.parse(Buffer.from(staffToken.split('.')[1], 'base64url').toString()).email]).id;
  db.run('INSERT INTO company_members (company_id, user_id, role_in_company) VALUES (?,?,?)',
    [buyerA.companyId, staffUserId, 'member']);

  const rfq = await newRfq('RFQ officer-only award');
  const quote = await newQuote(rfq.id, 1500);

  const asStaff = await call('POST', `/quotes/${quote.id}/accept`, {}, staffToken);
  assert.equal(asStaff.status, 403, JSON.stringify(asStaff.json));
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM orders WHERE quote_id = ?', [quote.id]), 0, 'no order created');

  const owner = await call('POST', `/quotes/${quote.id}/accept`, {}, buyerA.token);
  assert.equal(owner.status, 201, JSON.stringify(owner.json));

  const staffStatus = await call('PATCH', `/orders/${owner.json.data.id}/status`, { status: 'preparing' }, staffToken);
  assert.equal(staffStatus.status, 403, JSON.stringify(staffStatus.json));
  assert.equal(db.get('SELECT status FROM orders WHERE id = ?', [owner.json.data.id]).status, 'confirmed');
});

test('state machine: illegal RFQ and order transitions are refused', async () => {
  const rfq = await newRfq('RFQ transition rules');
  const quote = await newQuote(rfq.id, 1200);
  const order = await call('POST', `/quotes/${quote.id}/accept`, {}, buyerA.token);
  const orderId = order.json.data.id;

  // Skipping states.
  assert.equal((await call('PATCH', `/orders/${orderId}/status`, { status: 'completed' }, buyerA.token)).status, 409,
    'confirmed -> completed must be refused');
  // Reopening a terminal RFQ.
  const closed = await call('PATCH', `/rfqs/${rfq.id}/status`, { status: 'closed' }, buyerA.token);
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  assert.equal((await call('PATCH', `/rfqs/${rfq.id}/status`, { status: 'open' }, buyerA.token)).status, 409,
    'closed -> open must be refused');
  // Awarding through PATCH instead of by accepting a quote.
  const fresh = await newRfq('RFQ award via patch');
  assert.equal((await call('PATCH', `/rfqs/${fresh.id}/status`, { status: 'awarded' }, buyerA.token)).status, 409,
    'award must only happen by accepting a quote');
  // Order status must stay untouched by every refused call.
  assert.equal(db.get('SELECT status FROM orders WHERE id = ?', [orderId]).status, 'confirmed');
  assert.equal(db.get('SELECT status FROM rfqs WHERE id = ?', [fresh.id]).status, 'open');
});

test('state machine: the legal order path still works end to end', async () => {
  const rfq = await newRfq('RFQ legal path');
  const quote = await newQuote(rfq.id, 5000);
  const order = await call('POST', `/quotes/${quote.id}/accept`, {}, buyerA.token);
  const orderId = order.json.data.id;
  // Every step is performed by a party that is allowed to perform it: the role
  // is derived from the caller's company on THIS order, not from a global role.
  const steps = [
    ['preparing', supplierA.token],   // the supplier prepares
    ['shipped', supplierA.token],     // the supplier hands over
    ['delivered', buyerA.token],      // the recipient confirms
    ['completed', buyerA.token],      // the recipient closes
  ];
  for (const [status, token] of steps) {
    const step = await call('PATCH', `/orders/${orderId}/status`, { status }, token);
    assert.equal(step.status, 200, `${status}: ${JSON.stringify(step.json)}`);
  }
  const history = await call('GET', `/orders/${orderId}`, null, buyerA.token);
  assert.deepEqual(history.json.data.history.map((h) => h.to_status),
    ['confirmed', 'preparing', 'shipped', 'delivered', 'completed']);
});

test('award: the quote must be accepted by the RFQ owner, not merely a member', async () => {
  // Same company, non-owner membership — already covered above; here we assert the
  // *detail* of a foreign quote is not even discoverable through the accept path.
  const rfq = await newRfq('RFQ accept probing');
  const quote = await newQuote(rfq.id, 700);
  const stranger = await call('POST', `/quotes/${quote.id}/accept`, {}, buyerB.token);
  assert.equal(stranger.status, 403, JSON.stringify(stranger.json));
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM orders WHERE quote_id = ?', [quote.id]), 0);
});

test('blind RFQ: the supplier identity is removed, not just the display name', async () => {
  const blind = await call('POST', '/rfqs', {
    buyer_company_id: buyerA.companyId, title: 'Blind RFQ identity', is_blind: true,
    items: [{ description: 'line', qty: 1 }],
    recipient_company_ids: [supplierA.companyId],
  }, buyerA.token);
  assert.equal(blind.status, 201, JSON.stringify(blind.json));
  await call('POST', `/rfqs/${blind.json.data.id}/quotes`, {
    supplier_company_id: supplierA.companyId,
    lines: [{ description: 'line', qty: 1, unit_price: 400 }],
  }, supplierA.token);

  const view = await call('GET', `/rfqs/${blind.json.data.id}/compare`, null, buyerA.token);
  assert.equal(view.status, 200);
  const quote = view.json.data.quotes[0];
  assert.equal(quote.totals.net, 400, 'the buyer still sees the price');
  assert.equal(quote.supplier_ar, null, 'no display name');
  assert.equal(quote.supplier_company_id, null, 'no company id: it would re-identify the bidder');
  assert.equal(quote.created_by, null, 'no user id either');
  // Nothing in the raw payload may identify the bidder.
  const raw = JSON.stringify(view.json);
  assert.ok(!raw.includes(`"supplier_company_id":${supplierA.companyId}`), 'company id absent from the payload');
  assert.ok(!raw.includes('شركة عزل'), 'supplier company name absent from the payload');
});

test('recipients: only the buyer sees which companies were invited', async () => {
  const rfqResponse = await call('POST', '/rfqs', {
    buyer_company_id: buyerA.companyId, title: 'RFQ invited list',
    items: [{ description: 'line', qty: 1 }],
    recipient_company_ids: [supplierA.companyId, supplierB.companyId],
  }, buyerA.token);
  assert.equal(rfqResponse.status, 201, JSON.stringify(rfqResponse.json));
  const rfq = rfqResponse.json.data;

  const asBuyer = await call('GET', `/rfqs/${rfq.id}`, null, buyerA.token);
  assert.equal(asBuyer.json.data.recipients.length, 2, 'buyer sees both invitees');

  const asRecipient = await call('GET', `/rfqs/${rfq.id}`, null, supplierA.token);
  assert.equal(asRecipient.status, 200);
  assert.deepEqual(asRecipient.json.data.recipients, [], 'a recipient must not learn its competitors');
});

test('quote lines: rfq_item_id must belong to the RFQ being quoted', async () => {
  const rfq = await newRfq('RFQ item linkage');
  const other = await newRfq('RFQ item linkage (other)');
  const otherItems = await call('GET', `/rfqs/${other.id}`, null, buyerA.token);
  const foreignItemId = otherItems.json.data.items[0].id;

  const mislinked = await call('POST', `/rfqs/${rfq.id}/quotes`, {
    supplier_company_id: supplierA.companyId,
    lines: [{ rfq_item_id: foreignItemId, description: 'mislinked', qty: 1, unit_price: 10 }],
  }, supplierA.token);
  assert.equal(mislinked.status, 400, JSON.stringify(mislinked.json));
  assert.equal(dbCount("SELECT COUNT(*) AS c FROM quote_lines WHERE description = 'mislinked'"), 0);

  // A genuine item of this RFQ is still accepted.
  const ownItems = await call('GET', `/rfqs/${rfq.id}`, null, buyerA.token);
  const good = await call('POST', `/rfqs/${rfq.id}/quotes`, {
    supplier_company_id: supplierA.companyId,
    lines: [{ rfq_item_id: ownItems.json.data.items[0].id, description: 'correctly linked', qty: 1, unit_price: 20 }],
  }, supplierA.token);
  assert.equal(good.status, 201, JSON.stringify(good.json));
});

// ── Round 3: shipping and delivery, from the second external audit ──────────

async function newCarrier() {
  return newActor('logistics', 'logistics');
}

// Builds an order that is ready to ship, returning ids and tokens.
async function newOrder(title = 'Shipping audit order') {
  const rfq = await newRfq(title);
  const quote = await newQuote(rfq.id, 3000);
  const order = await call('POST', `/quotes/${quote.id}/accept`, {}, buyerA.token);
  assert.equal(order.status, 201, JSON.stringify(order.json));
  return { rfq, quote, orderId: order.json.data.id };
}

test('shipping: the carrier must be a real logistics/freight company', async () => {
  const { orderId } = await newOrder('Carrier validation');

  const ghost = await call('POST', `/orders/${orderId}/shipments`, { carrier_company_id: 999999 }, buyerA.token);
  assert.equal(ghost.status, 400, JSON.stringify(ghost.json));
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM shipments WHERE order_id = ?', [orderId]), 0);

  // A supplier is a legitimate company but is not a carrier. Accepting it used to
  // hand it the carrier's read/write rights over the shipment.
  const wrongType = await call('POST', `/orders/${orderId}/shipments`, { carrier_company_id: supplierA.companyId }, buyerA.token);
  assert.equal(wrongType.status, 400, JSON.stringify(wrongType.json));
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM shipments WHERE order_id = ?', [orderId]), 0);

  const trucker = await newCarrier();
  const ok = await call('POST', `/orders/${orderId}/shipments`, { carrier_company_id: trucker.companyId }, buyerA.token);
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
});

test('shipping: the delivery OTP goes to the receiving company, not the booker', async () => {
  const { orderId } = await newOrder('OTP confidentiality');
  const trucker = await newCarrier();

  // The supplier books the transport. It must not receive the code that proves
  // the goods arrived — otherwise it can confirm its own delivery.
  const bySupplier = await call('POST', `/orders/${orderId}/shipments`, { carrier_company_id: trucker.companyId }, supplierA.token);
  assert.equal(bySupplier.status, 201, JSON.stringify(bySupplier.json));
  assert.equal(bySupplier.json.data.delivery_otp, undefined, 'the supplier must not be handed the OTP');

  const byBuyer = await call('POST', `/orders/${orderId}/shipments`, { carrier_company_id: trucker.companyId }, buyerA.token);
  assert.equal(byBuyer.status, 201, JSON.stringify(byBuyer.json));
  assert.ok(byBuyer.json.data.delivery_otp, 'the buyer does receive it');
});

test('delivery: "delivered" cannot be published through the events endpoint', async () => {
  const { orderId } = await newOrder('Delivered without proof');
  const trucker = await newCarrier();
  const ship = await call('POST', `/orders/${orderId}/shipments`, { carrier_company_id: trucker.companyId }, buyerA.token);
  const shipId = ship.json.data.id;

  // `delivered` is not in the event vocabulary at all.
  const noProof = await call('POST', `/shipments/${shipId}/events`, { status: 'delivered' }, trucker.token);
  assert.equal(noProof.status, 400, JSON.stringify(noProof.json));
  assert.equal(db.get('SELECT status FROM shipments WHERE id = ?', [shipId]).status, 'booked', 'nothing changed');

  // Progress must follow the graph, so a carrier cannot skip straight to the end.
  const skip = await call('POST', `/shipments/${shipId}/events`, { status: 'out_for_delivery' }, trucker.token);
  assert.equal(skip.status, 409, JSON.stringify(skip.json));
  for (const status of ['picked_up', 'in_transit', 'out_for_delivery']) {
    const step = await call('POST', `/shipments/${shipId}/events`, { status }, trucker.token);
    assert.equal(step.status, 200, `${status}: ${JSON.stringify(step.json)}`);
  }
  // Even at out_for_delivery, only the OTP moves it to delivered.
  assert.equal(db.get('SELECT status FROM shipments WHERE id = ?', [shipId]).status, 'out_for_delivery');
  const proof = await call('POST', `/shipments/${shipId}/proof`, { otp: ship.json.data.delivery_otp }, buyerA.token);
  assert.equal(proof.status, 200, JSON.stringify(proof.json));
  assert.equal(db.get('SELECT status FROM shipments WHERE id = ?', [shipId]).status, 'delivered');
});

test('delivery: a wrong OTP writes no proof row, and is audited; a repeat is idempotent', async () => {
  const { orderId } = await newOrder('OTP attempts');
  const trucker = await newCarrier();
  const ship = await call('POST', `/orders/${orderId}/shipments`, { carrier_company_id: trucker.companyId }, buyerA.token);
  const shipId = ship.json.data.id;

  const wrong = await call('POST', `/shipments/${shipId}/proof`, { otp: '000000' }, buyerA.token);
  assert.equal(wrong.status, 400, JSON.stringify(wrong.json));
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM delivery_proofs WHERE shipment_id = ?', [shipId]), 0,
    'a failed guess must leave no proof row');
  assert.equal(dbCount("SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'shipment.proof_failed' AND entity_id = ?", [shipId]), 1,
    'the failed attempt is audited instead');

  const right = await call('POST', `/shipments/${shipId}/proof`, { otp: ship.json.data.delivery_otp }, buyerA.token);
  assert.equal(right.status, 200, JSON.stringify(right.json));
  const again = await call('POST', `/shipments/${shipId}/proof`, { otp: ship.json.data.delivery_otp }, buyerA.token);
  assert.equal(again.status, 200, JSON.stringify(again.json));
  assert.equal(again.json.data.already, true);
  assert.equal(dbCount('SELECT COUNT(*) AS c FROM delivery_proofs WHERE shipment_id = ?', [shipId]), 1,
    'exactly one proof row, not one per call');
});

test('delivery: only the receiving company may present the OTP', async () => {
  const { orderId } = await newOrder('OTP actor');
  const trucker = await newCarrier();
  const ship = await call('POST', `/orders/${orderId}/shipments`, { carrier_company_id: trucker.companyId }, buyerA.token);
  const shipId = ship.json.data.id;

  // The carrier and the supplier are parties, but the code is the recipient's.
  for (const token of [supplierA.token, trucker.token]) {
    const denied = await call('POST', `/shipments/${shipId}/proof`, { otp: ship.json.data.delivery_otp }, token);
    assert.equal(denied.status, 403, JSON.stringify(denied.json));
  }
  assert.equal(db.get('SELECT status FROM shipments WHERE id = ?', [shipId]).status, 'booked');
});

test('order steps: each transition is performed by the party that owns that step', async () => {
  const { orderId } = await newOrder('Order actor matrix');

  // The BUYER cannot prepare or ship: that work belongs to the supplier.
  const buyerPrepare = await call('PATCH', `/orders/${orderId}/status`, { status: 'preparing' }, buyerA.token);
  assert.equal(buyerPrepare.status, 403, `buyer preparing: ${JSON.stringify(buyerPrepare.json)}`);
  const buyerShip = await call('PATCH', `/orders/${orderId}/status`, { status: 'shipped' }, buyerA.token);
  assert.equal(buyerShip.status, 403, `buyer shipping: ${JSON.stringify(buyerShip.json)}`);

  // The SUPPLIER prepares and ships — this is the case the previous round broke.
  for (const status of ['preparing', 'shipped']) {
    const step = await call('PATCH', `/orders/${orderId}/status`, { status }, supplierA.token);
    assert.equal(step.status, 200, `supplier ${status}: ${JSON.stringify(step.json)}`);
  }
  // The supplier cannot declare the goods received.
  const supplierDeliver = await call('PATCH', `/orders/${orderId}/status`, { status: 'delivered' }, supplierA.token);
  assert.equal(supplierDeliver.status, 403, `supplier declaring delivery: ${JSON.stringify(supplierDeliver.json)}`);
  // The buyer confirms and completes.
  for (const status of ['delivered', 'completed']) {
    const step = await call('PATCH', `/orders/${orderId}/status`, { status }, buyerA.token);
    assert.equal(step.status, 200, `buyer ${status}: ${JSON.stringify(step.json)}`);
  }
});

// ── Round 5: self-registration, company data, file linking, seed guard ──────
// From the fourth external audit. Each was reproduced before being fixed.

test('registration: a stranger cannot grant themselves an administrative role', async () => {
  for (const role of ['super_admin', 'staff', 'admin', 'moderator']) {
    const attempt = await call('POST', '/auth/register', {
      email: `esc-${role}-${Date.now()}@isolation.test`, password: 'IsoTest!2345',
      full_name: 'Escalation Attempt', role,
    });
    assert.equal(attempt.status, 400, `${role} must be refused: ${JSON.stringify(attempt.json)}`);
    assert.equal(dbCount('SELECT COUNT(*) AS c FROM users WHERE email = ?', [`esc-${role}-${Date.now()}@isolation.test`]) >= 0, true);
  }
  assert.equal(dbCount("SELECT COUNT(*) AS c FROM users WHERE full_name = 'Escalation Attempt' AND email LIKE 'esc-%'"), 0,
    'no account was created by any attempt');

  // Business roles still work, because they are what the product is for.
  const ok = await call('POST', '/auth/register', {
    email: `legit-${Date.now()}@isolation.test`, password: 'IsoTest!2345',
    full_name: 'Legit Supplier', role: 'supplier',
  });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  const me = await call('GET', '/me', null, ok.json.data.accessToken);
  assert.deepEqual(me.json.data.roles, ['supplier']);
  assert.equal((await call('GET', '/admin/audit', null, ok.json.data.accessToken)).status, 403,
    'and a supplier certainly cannot read the audit log');
});

test('companies: detail requires authentication and hides registry data from outsiders', async () => {
  assert.equal((await call('GET', `/companies/${buyerA.companyId}`)).status, 401,
    'anonymous detail read must be refused');

  // A member sees the full record, including its own member list.
  const own = await call('GET', `/companies/${buyerA.companyId}`, null, buyerA.token);
  assert.equal(own.status, 200);
  assert.equal(own.json.data.name_ar.length > 0, true);
  assert.equal(Array.isArray(own.json.data.members), true);

  // Another company sees the directory projection only: no registry numbers, no
  // member list, no member email addresses.
  const foreign = await call('GET', `/companies/${buyerA.companyId}`, null, buyerB.token);
  assert.equal(foreign.status, 200);
  assert.equal(foreign.json.data.commercial_reg, undefined, 'commercial_reg is not directory data');
  assert.equal(foreign.json.data.tax_id, undefined, 'tax_id is not directory data');
  assert.deepEqual(foreign.json.data.members, [], 'member list is private');
  const raw = JSON.stringify(foreign.json);
  assert.ok(!raw.includes(buyerA.email), 'the owner email must not leak');

  // The list must not carry registry numbers either.
  const list = await call('GET', '/companies?limit=50', null, buyerB.token);
  assert.equal(list.status, 200);
  assert.ok(list.json.data.length > 0);
  for (const row of list.json.data) {
    if (row.id !== buyerB.companyId) {
      assert.equal(row.commercial_reg, undefined);
      assert.equal(row.tax_id, undefined);
    }
  }
});

test('files: a user cannot attach an upload to a company they do not belong to', async () => {
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
  async function upload(entityKind, entityId) {
    const form = new FormData();
    form.append('file', new Blob([pdf], { type: 'application/pdf' }), 'att.pdf');
    form.append('purpose', 'document');
    if (entityKind) {
      form.append('entity_kind', entityKind);
      form.append('entity_id', String(entityId));
    }
    const res = await fetch(`${base}/files`, {
      method: 'POST', headers: { Authorization: `Bearer ${buyerA.token}` }, body: form,
    });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  }

  // Scope every count to THIS test: `ci.yml` runs `npm run test:pg` twice in a
  // row against one database, so an unscoped `COUNT(*) WHERE original_name = …`
  // matches the previous run's rows and fails for a reason that is not a defect.
  // (It did exactly that in CI run 46130956743; the local one-shot run passed.)
  const windowStart = db.get('SELECT COALESCE(MAX(id), 0) AS m FROM files').m;
  const mine = 'SELECT COUNT(*) AS c FROM files WHERE id > ? AND original_name = ? AND owner_user_id = (SELECT id FROM users WHERE email = ?)';
  const mineNow = () => db.get(mine, [windowStart, 'att.pdf', buyerA.email]).c;

  const foreign = await upload('company', supplierB.companyId);
  assert.equal(foreign.status, 400, JSON.stringify(foreign.json));
  assert.equal(mineNow(), 0, 'the refused upload leaves no file row');

  const bogusKind = await upload('whatever', 1);
  assert.equal(bogusKind.status, 400, JSON.stringify(bogusKind.json));
  assert.equal(mineNow(), 0, 'an unsupported entity kind stores nothing either');

  const own = await upload('company', buyerA.companyId);
  assert.equal(own.status, 201, JSON.stringify(own.json));
  assert.equal(mineNow(), 1, 'and exactly one row was written for the legitimate upload');

  // Leave the database as we found it, so this file can run twice in one process.
  db.run('DELETE FROM file_links WHERE file_id IN (SELECT id FROM files WHERE id > ? AND original_name = ?)',
    [windowStart, 'att.pdf']);
  db.run('DELETE FROM files WHERE id > ? AND original_name = ?', [windowStart, 'att.pdf']);
  assert.equal(mineNow(), 0);
});

test('seed: the demo seed refuses to run outside development and test', async () => {
  const { spawnSync } = require('node:child_process');
  const result = spawnSync('node', ['db/seed.js'], {
    cwd: backendDir,
    env: { ...process.env, NODE_ENV: 'production', DATABASE_PATH: path.join(tmp, 'nope.db') },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1, 'a production seed must exit non-zero');
  assert.match(`${result.stderr}${result.stdout}`, /Refusing to seed/);
  assert.equal(fs.existsSync(path.join(tmp, 'nope.db')), false, 'and write nothing');
});

test('refresh: a rotated token is single-use even under concurrency', async () => {
  const login = await call('POST', '/auth/login', { identifier: buyerA.email, password: 'IsoTest!2345' });
  assert.equal(login.status, 200, JSON.stringify(login.json));
  const token = login.json.data.refreshToken;
  assert.ok(token, 'login returns a refresh token');

  // Fire several refreshes with the SAME token at once. Rotation is now a
  // conditional claim inside a transaction, so exactly one may win.
  const results = await Promise.all(Array.from({ length: 6 }, () =>
    call('POST', '/auth/refresh', { refreshToken: token })));
  const wins = results.filter((r) => r.status === 200).length;
  assert.equal(wins, 1, `exactly one rotation may succeed, got ${wins}`);
  assert.equal(results.filter((r) => r.status === 401).length, 5);

  // And the reused original is dead afterwards.
  assert.equal((await call('POST', '/auth/refresh', { refreshToken: token })).status, 401);
});
