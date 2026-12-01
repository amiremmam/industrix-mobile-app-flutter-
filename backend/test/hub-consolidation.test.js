'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('hub');
// ─────────────────────────────────────────────────────────────────────────────
// Phase 2 — hub consolidation.
//
// The rule for this file: the regression that "a shipment without a hub behaves
// exactly as today" is tested FIRST, before the hub exists in code, so that compliance
// is proven rather than asserted afterwards. Criterion 6.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-hub-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'h.db');
process.env.JWT_SECRET = 'hub-secret-0123456789abcdefgh';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.RATE_LIMIT_SIGNUP = '500';
process.env.RATE_LIMIT_WRITE = '500';
process.env.RATE_LIMIT_LOGIN = '500';

let server; let base; let db; let seq = 0;
const A = {};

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

async function newActor(role, companyType) {
  seq += 1;
  const email = `hub-${Date.now()}-${seq}@hub.test`;
  const reg = await call('POST', '/auth/register', { email, password: 'HubTest!2345', full_name: `Hub ${seq}`, role });
  assert.equal(reg.status, 201, JSON.stringify(reg.json));
  const token = reg.json.data.accessToken;
  const co = await call('POST', '/onboarding/company', {
    name_ar: `شركة هب ${seq}`, name_en: `Hub Co ${seq}`, type: companyType,
    address: `${seq} Hub Street`, governorate_id: 1,
  }, token);
  assert.equal(co.status, 201, JSON.stringify(co.json));
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4 fixture')], { type: 'application/pdf' }), `hub-${seq}.pdf`);
  form.append('purpose', 'document');
  const up = await fetch(`${base}/files`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const uploaded = await up.json();
  assert.equal(up.status, 201, JSON.stringify(uploaded));
  const biz = await call('PATCH', '/onboarding/business', {
    commercial_reg: `CR-HUB-${seq}`, tax_id: `TX-HUB-${seq}`, document_file_ids: [uploaded.data.id],
  }, token);
  assert.equal(biz.status, 200, JSON.stringify(biz.json));
  return { email, token, companyId: co.json.data.company_id, role };
}

async function adminToken() {
  const r = await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.data.accessToken;
}
async function enableFlag(admin, key, enabled) {
  const r = await call('PATCH', `/admin/feature-flags/${key}`, { enabled }, admin);
  assert.equal(r.status, 200, JSON.stringify(r.json));
}

/** A confirmed order between buyer and supplier, produced the way the app does it. */
async function makeOrder({ buyer, supplier, qty = 4, price = 250 }) {
  const rfq = await call('POST', '/rfqs', {
    buyer_company_id: buyer.companyId, title: `Hub RFQ ${Date.now()}`,
    items: [{ description: 'بند', qty }], recipient_company_ids: [supplier.companyId],
  }, buyer.token);
  assert.equal(rfq.status, 201, JSON.stringify(rfq.json));
  const quote = await call('POST', `/rfqs/${rfq.json.data.id}/quotes`, {
    supplier_company_id: supplier.companyId,
    lines: [{ description: 'بند', qty, unit_price: price, currency: 'EGP' }],
  }, supplier.token);
  assert.equal(quote.status, 201, JSON.stringify(quote.json));
  const accept = await call('POST', `/quotes/${quote.json.data.id}/accept`, {}, buyer.token);
  assert.equal(accept.status, 201, JSON.stringify(accept.json));
  return accept.json.data;
}

before(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '0.0.0.0', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  A.buyer = await newActor('factory', 'factory');
  A.buyer2 = await newActor('factory', 'factory');
  A.supplier = await newActor('supplier', 'supplier');
  A.carrier = await newActor('logistics', 'logistics');

  const admin = await adminToken();
  A.admin = admin;
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ── Criterion 6, written before any hub code exists ─────────────────────────
test('regression: a direct shipment with no hub behaves exactly as it does today', async () => {
  const order = await makeOrder({ buyer: A.buyer, supplier: A.supplier });
  const orderId = order.child_orders ? order.child_orders[0].id : order.id;
  const booked = await call('POST', `/orders/${orderId}/shipments`, {
    carrier_company_id: A.carrier.companyId, pickup_address: 'المصنع', drop_address: 'المخزن',
  }, A.buyer.token);
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  const s = booked.json.data;
  assert.equal(s.status, 'booked');
  // The buyer still receives the delivery OTP; this is the flow P1/P0 rely on.
  assert.ok(s.delivery_otp, 'the receiving company still gets the code');
  // The new column must be absent-or-null, never invented.
  assert.ok(s.parent_shipment_id == null, 'a direct shipment is not a leg of anything');

  // The ordinary lifecycle still works, including the proof of delivery.
  for (const event of ['picked_up', 'in_transit', 'out_for_delivery']) {
    const r = await call('POST', `/shipments/${s.id}/events`, { status: event }, A.carrier.token);
    assert.equal(r.status, 200, `${event}: ${JSON.stringify(r.json)}`);
  }
  const proof = await call('POST', `/shipments/${s.id}/proof`, { otp: s.delivery_otp }, A.buyer.token);
  assert.equal(proof.status, 200, JSON.stringify(proof.json));
  assert.equal(proof.json.data.shipment.status, 'delivered');

  // Shipment list still scopes by company and still hides the OTP hash.
  const list = await call('GET', '/shipments', null, A.buyer.token);
  assert.equal(list.status, 200);
  assert.ok(list.json.data.some((x) => Number(x.id) === Number(s.id)));
  assert.ok(!JSON.stringify(list.json).includes('otp_hash'), 'the hash is never returned');
});

// ── helpers ────────────────────────────────────────────────────────────────
async function makeHub(actor, name = 'مركز التجميع') {
  const r = await call('POST', '/hubs', { name_ar: name, governorate_id: 1, operating_hours: '07:00-19:00' }, actor.token);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.data;
}

/** A shipment on its way to a hub: buyer ↔ supplier order, booked with our carrier. */
async function inboundShipment({ buyer = A.buyer, supplier = A.supplier } = {}) {
  const order = await makeOrder({ buyer, supplier, qty: 4, price: 250 });
  const orderId = order.child_orders ? order.child_orders[0].id : order.id;
  const booked = await call('POST', `/orders/${orderId}/shipments`, {
    carrier_company_id: A.carrier.companyId, pickup_address: 'المصنع', drop_address: 'المركز',
  }, buyer.token);
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  return { orderId, shipment: booked.json.data };
}

const hubs_ = () => require('../src/hubs');

// ── Criterion 1: the whole chain in one test ───────────────────────────────
test('criterion 1: receive → inspect → store → consolidate → dispatch → deliver', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'hub.consolidation', true);

  const hub = await makeHub(A.carrier);
  const first = await inboundShipment();

  // ── receive ──────────────────────────────────────────────────────────────
  const received = await call('POST', `/shipments/${first.shipment.id}/hub-receipts`, {
    hub_id: hub.id,
    lines: [{ description: 'مضخة', quantity_expected: 4, quantity_received: 4, quantity_damaged: 0 }],
  }, A.carrier.token);
  assert.equal(received.status, 201, JSON.stringify(received.json));
  const receiptId = received.json.data.id;
  assert.equal(received.json.data.status, 'expected');

  const arrived = await call('POST', `/hub-receipts/${receiptId}/arrive`, {}, A.carrier.token);
  assert.equal(arrived.status, 200, JSON.stringify(arrived.json));
  assert.equal(arrived.json.data.status, 'arrived');

  // ── inspect: 4 expected, 4 received, 1 damaged  ──────────────────────────
  const inspected = await call('POST', `/hub-receipts/${receiptId}/inspect`, {
    outcome: 'partial',
    notes: 'وحدة تالفة من أصل ٤',
    lines: [{ line_id: received.json.data.lines[0].id, quantity_received: 4, quantity_damaged: 1 }],
  }, A.carrier.token);
  assert.equal(inspected.status, 201, JSON.stringify(inspected.json));
  const lotId = inspected.json.data.lots[0];
  assert.ok(lotId, 'inspection creates the lot');

  // Damaged units never become available stock, but are still accounted for.
  const lot = db.get('SELECT * FROM hub_stock_lots WHERE id = ?', [lotId]);
  assert.equal(Number(lot.quantity_on_hand), 3, '4 received − 1 damaged = 3 sellable');
  const movements = db.query('SELECT kind, quantity_delta FROM hub_stock_movements WHERE lot_id = ? ORDER BY id', [lotId]);
  assert.deepEqual(movements.map((m) => m.kind), ['receive', 'damage'],
    'the ledger records the arrival and the damage separately, not as one netted number');

  // ── store: readable, and reconciled ──────────────────────────────────────
  const stock = await call('GET', '/hub-stock', null, A.carrier.token);
  assert.equal(stock.status, 200, JSON.stringify(stock.json));
  const row = stock.json.data.find((l) => Number(l.id) === Number(lotId));
  assert.ok(row, 'the lot is on the hub stock list');
  assert.equal(Number(row.available), 3);
  assert.equal(row.ledger_consistent, true, 'the cached balance agrees with the ledger');

  // ── a second inbound, so consolidation is real and not a rename ──────────
  const second = await inboundShipment({ buyer: A.buyer2 });
  const r2 = await call('POST', `/shipments/${second.shipment.id}/hub-receipts`, {
    hub_id: hub.id,
    lines: [{ description: 'محرك', quantity_expected: 2, quantity_received: 2 }],
  }, A.carrier.token);
  assert.equal(r2.status, 201, JSON.stringify(r2.json));
  await call('POST', `/hub-receipts/${r2.json.data.id}/arrive`, {}, A.carrier.token);
  const i2 = await call('POST', `/hub-receipts/${r2.json.data.id}/inspect`, {
    outcome: 'passed',
    lines: [{ line_id: r2.json.data.lines[0].id, quantity_received: 2 }],
  }, A.carrier.token);
  assert.equal(i2.status, 201, JSON.stringify(i2.json));
  const lot2 = i2.json.data.lots[0];

  // ── consolidate: two inbounds, one dispatch, two different buyers ────────
  const cons = await call('POST', '/hub-consolidations', {
    hub_id: hub.id,
    drop_address: 'الإسكندرية - الميناء',
    lines: [
      { lot_id: lotId, quantity: 3, buyer_company_id: A.buyer.companyId },
      { lot_id: lot2, quantity: 2, buyer_company_id: A.buyer2.companyId },
    ],
  }, A.carrier.token);
  assert.equal(cons.status, 201, JSON.stringify(cons.json));
  assert.equal(cons.json.data.status, 'draft');
  assert.equal(cons.json.data.lines.length, 2, 'one dispatch carries both buyers\' goods');

  // Reserved stock cannot be promised twice.
  const overbook = await call('POST', '/hub-consolidations', {
    hub_id: hub.id, lines: [{ lot_id: lotId, quantity: 1 }],
  }, A.carrier.token);
  assert.equal(overbook.status, 409, JSON.stringify(overbook.json));

  // ── dispatch ─────────────────────────────────────────────────────────────
  const dispatched = await call('POST', `/hub-consolidations/${cons.json.data.id}/dispatch`,
    { carrier_company_id: A.carrier.companyId }, A.carrier.token);
  assert.equal(dispatched.status, 201, JSON.stringify(dispatched.json));
  assert.equal(dispatched.json.data.consolidation.status, 'dispatched');
  const outboundId = dispatched.json.data.shipment_id;
  assert.ok(outboundId, 'a dispatch creates the outbound leg');

  // Stock left the ledger.
  assert.equal(Number(db.get('SELECT quantity_on_hand FROM hub_stock_lots WHERE id = ?', [lotId]).quantity_on_hand), 0);
  assert.equal(hubs_().reconcileLot(lotId).consistent, true, 'the ledger still agrees after dispatch');

  // ── two legs of one shipment ─────────────────────────────────────────────
  const legs = await call('GET', `/shipments/${outboundId}/legs`, null, A.buyer.token);
  assert.equal(legs.status, 200, JSON.stringify(legs.json));
  const legRows = legs.json.data.legs;
  assert.ok(legRows.length >= 2, `expected at least 2 legs, got ${JSON.stringify(legRows)}`);
  assert.equal(Number(legs.json.data.root_shipment_id), Number(first.shipment.id),
    'the outbound leg hangs off the inbound shipment: one journey with a stop');
  assert.deepEqual(legRows.map((l) => Number(l.leg_number)).sort(), [1, 2]);

  // ── final proof of delivery, on the last leg ─────────────────────────────
  for (const st of ['picked_up', 'in_transit', 'out_for_delivery']) {
    const r = await call('POST', `/shipments/${outboundId}/events`, { status: st }, A.carrier.token);
    assert.equal(r.status, 200, `${st}: ${JSON.stringify(r.json)}`);
  }
  assert.ok(db.get('SELECT otp_hash FROM shipments WHERE id = ?', [outboundId]).otp_hash,
    'the outbound leg has its own delivery code');

  // The code reaches the RECEIVING company, not the hub: a dispatcher that can sign
  // its own delivery has proven nothing. It arrives through the notification, which is
  // the out-of-band channel in this build.
  const notes = await call('GET', '/notifications?limit=50', null, A.buyer.token);
  assert.equal(notes.status, 200, JSON.stringify(notes.json));
  const body = JSON.stringify(notes.json.data);
  const code = /(\d{6})/.exec(body);
  assert.ok(code, `the delivery code must reach the buyer: ${body.slice(0, 300)}`);

  // A wrong code never proves delivery.
  const wrong = await call('POST', `/shipments/${outboundId}/proof`, { otp: '000000' }, A.buyer.token);
  assert.notEqual(wrong.status, 200, 'a wrong code never proves delivery');

  // The right one does, and the journey ends exactly once.
  const proof = await call('POST', `/shipments/${outboundId}/proof`, { otp: code[1] }, A.buyer.token);
  assert.equal(proof.status, 200, JSON.stringify(proof.json));
  assert.equal(proof.json.data.shipment.status, 'delivered');

  // ── the hub cannot sign for its own dispatch ─────────────────────────────
  // A single line here: the buyer is the same, so the buyer's existing OTP-bearing
  // notification cannot be confused with the new one.
  const third = await inboundShipment({ buyer: A.buyer, supplier: A.supplier });
  const rr = await call('POST', `/shipments/${third.shipment.id}/hub-receipts`, {
    hub_id: hub.id, lines: [{ description: 'صمام', quantity_expected: 1, quantity_received: 1 }],
  }, A.carrier.token);
  assert.equal(rr.status, 201, JSON.stringify(rr.json));
  await call('POST', `/hub-receipts/${rr.json.data.id}/arrive`, {}, A.carrier.token);
  const ii = await call('POST', `/hub-receipts/${rr.json.data.id}/inspect`, {
    outcome: 'passed', lines: [{ line_id: rr.json.data.lines[0].id, quantity_received: 1 }],
  }, A.carrier.token);
  assert.equal(ii.status, 201, JSON.stringify(ii.json));
  const cc = await call('POST', '/hub-consolidations', {
    hub_id: hub.id, lines: [{ lot_id: ii.json.data.lots[0], quantity: 1, buyer_company_id: A.buyer.companyId }],
  }, A.carrier.token);
  assert.equal(cc.status, 201, JSON.stringify(cc.json));
  const dd = await call('POST', `/hub-consolidations/${cc.json.data.id}/dispatch`,
    { carrier_company_id: A.carrier.companyId }, A.carrier.token);
  assert.equal(dd.status, 201, JSON.stringify(dd.json));
  // Even with the right code, the hub is not the receiving company: permitting it
  // would let a dispatcher certify its own delivery.
  const hubSideProof = await call('POST', `/shipments/${dd.json.data.shipment_id}/proof`, { otp: '123456' }, A.carrier.token);
  assert.equal(hubSideProof.status, 403, JSON.stringify(hubSideProof.json));
});

// ── Criterion 2: inventory honesty ─────────────────────────────────────────
test('criterion 2: every lot reconciles with its ledger, and the last unit cannot be double-allocated', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'hub.consolidation', true);
  const hub = await makeHub(A.carrier, 'مركز الميزان');

  const { shipment } = await inboundShipment();
  const rec = await call('POST', `/shipments/${shipment.id}/hub-receipts`, {
    hub_id: hub.id, lines: [{ description: 'كابل', quantity_expected: 10, quantity_received: 10, quantity_damaged: 2 }],
  }, A.carrier.token);
  assert.equal(rec.status, 201, JSON.stringify(rec.json));
  await call('POST', `/hub-receipts/${rec.json.data.id}/arrive`, {}, A.carrier.token);
  const insp = await call('POST', `/hub-receipts/${rec.json.data.id}/inspect`, {
    outcome: 'partial', lines: [{ line_id: rec.json.data.lines[0].id, quantity_received: 10, quantity_damaged: 2 }],
  }, A.carrier.token);
  assert.equal(insp.status, 201, JSON.stringify(insp.json));
  const lotId = insp.json.data.lots[0];

  // 10 arrived, 2 broken: 8 is what may leave.
  assert.equal(Number(db.get('SELECT quantity_on_hand FROM hub_stock_lots WHERE id = ?', [lotId]).quantity_on_hand), 8);

  // Two plans that together exceed the lot: the second must be refused, not go negative.
  const first = await call('POST', '/hub-consolidations', {
    hub_id: hub.id, lines: [{ lot_id: lotId, quantity: 8, buyer_company_id: A.buyer.companyId }],
  }, A.carrier.token);
  assert.equal(first.status, 201, JSON.stringify(first.json));
  const overreach = await call('POST', '/hub-consolidations', {
    hub_id: hub.id, lines: [{ lot_id: lotId, quantity: 1 }],
  }, A.carrier.token);
  assert.equal(overreach.status, 409, JSON.stringify(overreach.json));

  // The guard, tested where it actually bites. Two distinct claims:
  //
  //   (a) a taker who has no reservation cannot take promised stock;
  //   (b) a taker cannot take more than the lot holds.
  //
  // My first version of this test asserted that re-taking a unit you had reserved
  // throws. It does not, and it should not — that unit is yours. The test was wrong,
  // not the code; the corrected claims are below.
  const engine = hubs_();
  assert.equal(engine.available(lotId), 0, 'the reservation already holds the whole lot');
  assert.throws(() => engine.takeStock(lotId, 1, 1, { fromReserved: 0 }),
    /cannot give 1/, '(a) a taker with no reservation is refused by the guarded UPDATE');

  // (b) and beyond the lot's own size, reservation or not.
  const { shipment: s3 } = await inboundShipment();
  const rec3 = await call('POST', `/shipments/${s3.id}/hub-receipts`, {
    hub_id: hub.id, lines: [{ description: 'مؤشر', quantity_expected: 2, quantity_received: 2 }],
  }, A.carrier.token);
  await call('POST', `/hub-receipts/${rec3.json.data.id}/arrive`, {}, A.carrier.token);
  const i3 = await call('POST', `/hub-receipts/${rec3.json.data.id}/inspect`, {
    outcome: 'passed', lines: [{ line_id: rec3.json.data.lines[0].id, quantity_received: 2 }],
  }, A.carrier.token);
  const smallLot = i3.json.data.lots[0];
  assert.throws(() => engine.takeStock(smallLot, 3, 1), /cannot give 3/,
    '(b) more than the lot holds is refused');

  // Dispatching the same plan twice is refused by state, so a retried dispatch cannot
  // ship the goods twice.
  const disp = await call('POST', `/hub-consolidations/${first.json.data.id}/dispatch`,
    { carrier_company_id: A.carrier.companyId }, A.carrier.token);
  assert.equal(disp.status, 201, JSON.stringify(disp.json));
  const twice = await call('POST', `/hub-consolidations/${first.json.data.id}/dispatch`,
    { carrier_company_id: A.carrier.companyId }, A.carrier.token);
  assert.equal(twice.status, 409, JSON.stringify(twice.json));
  assert.equal(Number(db.get('SELECT quantity_on_hand FROM hub_stock_lots WHERE id = ?', [lotId]).quantity_on_hand), 0,
    'the lot gave exactly what it had, once');

  // Nobody was allowed to make the balance negative, and every lot still reconciles.
  const lots = db.query('SELECT id FROM hub_stock_lots');
  assert.ok(lots.length > 0);
  for (const l of lots) {
    const r = engine.reconcileLot(Number(l.id));
    assert.equal(r.consistent, true, `lot ${l.id}: cached ${r.cached} vs ledger ${r.ledger}`);
    assert.ok(r.ledger >= 0, `lot ${l.id} went negative: ${r.ledger}`);
  }
});

// ── Criterion 3: damage is accounted for, never sellable ───────────────────
test('criterion 3: damaged units are recorded, never available, and cannot be dispatched', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'hub.consolidation', true);
  const hub = await makeHub(A.carrier, 'مركز التالف');

  const { shipment } = await inboundShipment();
  const rec = await call('POST', `/shipments/${shipment.id}/hub-receipts`, {
    hub_id: hub.id, lines: [{ description: 'محبس', quantity_expected: 5, quantity_received: 5 }],
  }, A.carrier.token);
  await call('POST', `/hub-receipts/${rec.json.data.id}/arrive`, {}, A.carrier.token);
  // Everything arrived broken.
  const insp = await call('POST', `/hub-receipts/${rec.json.data.id}/inspect`, {
    outcome: 'quarantined', lines: [{ line_id: rec.json.data.lines[0].id, quantity_received: 5, quantity_damaged: 5 }],
  }, A.carrier.token);
  assert.equal(insp.status, 201, JSON.stringify(insp.json));
  const lotId = insp.json.data.lots[0];

  const lot = db.get('SELECT * FROM hub_stock_lots WHERE id = ?', [lotId]);
  assert.equal(Number(lot.quantity_on_hand), 0, 'nothing sellable emerged from a wholly damaged line');
  assert.equal(lot.status, 'written_off');
  assert.equal(hubs_().reconcileLot(lotId).consistent, true);
  // The goods are still accounted for: 5 in, 5 damaged.
  const mv = db.query('SELECT kind, quantity_delta FROM hub_stock_movements WHERE lot_id = ? ORDER BY id', [lotId]);
  assert.deepEqual(mv.map((m) => m.kind), ['receive', 'damage']);
  assert.equal(Number(mv[0].quantity_delta), 5);
  assert.equal(Number(mv[1].quantity_delta), -5);

  // And it cannot be consolidated away.
  const attempt = await call('POST', '/hub-consolidations', {
    hub_id: hub.id, lines: [{ lot_id: lotId, quantity: 1 }],
  }, A.carrier.token);
  assert.equal(attempt.status, 409, JSON.stringify(attempt.json));

  // A line that cannot add up is refused with the arithmetic named.
  const { shipment: s2 } = await inboundShipment();
  const r2 = await call('POST', `/shipments/${s2.id}/hub-receipts`, {
    hub_id: hub.id, lines: [{ description: 'صمام', quantity_expected: 2, quantity_received: 2 }],
  }, A.carrier.token);
  await call('POST', `/hub-receipts/${r2.json.data.id}/arrive`, {}, A.carrier.token);
  const impossible = await call('POST', `/hub-receipts/${r2.json.data.id}/inspect`, {
    outcome: 'partial',
    lines: [{ line_id: r2.json.data.lines[0].id, quantity_received: 1, quantity_damaged: 3 }],
  }, A.carrier.token);
  assert.equal(impossible.status, 400, JSON.stringify(impossible.json));
  assert.match(JSON.stringify(impossible.json), /less than damaged/);
});

// ── Criterion 4: authorization ─────────────────────────────────────────────
test('criterion 4: hub authority is per hub, not global; the carrier cannot inspect for another hub', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'hub.consolidation', true);
  const hubA = await makeHub(A.carrier, 'مركز أ');
  const hubB = await makeHub(A.carrier, 'مركز ب');

  // A different logistics company: has hub.operate, owns neither hub.
  const rival = await newActor('logistics', 'logistics');

  const { shipment } = await inboundShipment();
  const rec = await call('POST', `/shipments/${shipment.id}/hub-receipts`, {
    hub_id: hubA.id, lines: [{ description: 'محرك', quantity_expected: 2, quantity_received: 2 }],
  }, A.carrier.token);
  assert.equal(rec.status, 201, JSON.stringify(rec.json));
  const receiptId = rec.json.data.id;

  // The rival has the permission and still cannot touch this hub's receipt.
  const foreign = await call('POST', `/hub-receipts/${receiptId}/arrive`, {}, rival.token);
  assert.equal(foreign.status, 404, JSON.stringify(foreign.json));

  // Nor can it receive into a hub it does not own.
  const { shipment: s2 } = await inboundShipment();
  const foreignReceive = await call('POST', `/shipments/${s2.id}/hub-receipts`, {
    hub_id: hubA.id, lines: [{ description: 'x', quantity_expected: 1, quantity_received: 1 }],
  }, rival.token);
  assert.equal(foreignReceive.status, 404, JSON.stringify(foreignReceive.json));

  // A buyer has no hub.operate at all.
  const buyerAttempt = await call('POST', `/shipments/${s2.id}/hub-receipts`, {
    hub_id: hubA.id, lines: [{ description: 'x', quantity_expected: 1, quantity_received: 1 }],
  }, A.buyer.token);
  assert.equal(buyerAttempt.status, 403, JSON.stringify(buyerAttempt.json));

  // The buyer may READ that its goods were received, but not the hub's internal notes.
  await call('POST', `/hub-receipts/${receiptId}/arrive`, {}, A.carrier.token);
  const buyerView = await call('GET', `/hub-receipts/${receiptId}`, null, A.buyer.token);
  assert.equal(buyerView.status, 200, JSON.stringify(buyerView.json));
  assert.equal(buyerView.json.data.status, 'arrived');
  const hubView = await call('GET', `/hub-receipts/${receiptId}`, null, A.carrier.token);
  assert.equal(hubView.status, 200);

  // A buyer cannot write stock state.
  const buyerInspect = await call('POST', `/hub-receipts/${receiptId}/inspect`, { outcome: 'passed' }, A.buyer.token);
  assert.equal(buyerInspect.status, 403, JSON.stringify(buyerInspect.json));

  // A lot belonging to another hub cannot be consolidated even by an operator of a hub.
  const insp = await call('POST', `/hub-receipts/${receiptId}/inspect`, {
    outcome: 'passed', lines: [{ line_id: rec.json.data.lines[0].id, quantity_received: 2 }],
  }, A.carrier.token);
  assert.equal(insp.status, 201, JSON.stringify(insp.json));
  const wrongHub = await call('POST', '/hub-consolidations', {
    hub_id: hubB.id, lines: [{ lot_id: insp.json.data.lots[0], quantity: 1 }],
  }, A.carrier.token);
  assert.equal(wrongHub.status, 403, JSON.stringify(wrongHub.json));

  // An outsider cannot read the receipt at all.
  const outsider = await newActor('factory', 'factory');
  const peek = await call('GET', `/hub-receipts/${receiptId}`, null, outsider.token);
  assert.equal(peek.status, 404, JSON.stringify(peek.json));
});

// ── Criterion 5: a rejected receipt leaves a defined state ─────────────────
test('criterion 5: a rejected receipt cancels the parent shipment and the order it was carrying', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'hub.consolidation', true);
  const hub = await makeHub(A.carrier, 'مركز الرفض');

  const { shipment, orderId } = await inboundShipment();
  const rec = await call('POST', `/shipments/${shipment.id}/hub-receipts`, {
    hub_id: hub.id, lines: [{ description: 'مضخة', quantity_expected: 2, quantity_received: 2 }],
  }, A.carrier.token);
  await call('POST', `/hub-receipts/${rec.json.data.id}/arrive`, {}, A.carrier.token);

  const rejected = await call('POST', `/hub-receipts/${rec.json.data.id}/reject`,
    { reason: 'الكمية غير مطابقة' }, A.carrier.token);
  assert.equal(rejected.status, 200, JSON.stringify(rejected.json));
  assert.equal(rejected.json.data.status, 'rejected');

  // Both the parent shipment and the receiving order are in a defined state.
  assert.equal(db.get('SELECT status FROM shipments WHERE id = ?', [shipment.id]).status, 'cancelled',
    'the shipment is not left "in transit" for goods the hub refused');
  assert.equal(db.get('SELECT status FROM orders WHERE id = ?', [orderId]).status, 'cancelled',
    'the order does not keep believing the goods are on their way');
  assert.ok(db.get('SELECT id FROM shipment_events WHERE shipment_id = ? AND status = ?', [shipment.id, 'cancelled']),
    'the cancellation is on the shipment trail');
  assert.ok(db.get('SELECT id FROM order_status_history WHERE order_id = ? AND to_status = ?', [orderId, 'cancelled']),
    'and on the order history');

  // A rejected receipt is terminal in both directions.
  const again = await call('POST', `/hub-receipts/${rec.json.data.id}/inspect`, { outcome: 'passed' }, A.carrier.token);
  assert.notEqual(again.status, 201, JSON.stringify(again.json));

  // No lot was created: refused goods never became stock.
  assert.equal(db.get('SELECT COUNT(*) c FROM hub_stock_lots WHERE receipt_line_id IN (SELECT id FROM hub_receipt_lines WHERE receipt_id = ?)',
    [rec.json.data.id]).c, 0);
});

// ── Flag off: the whole feature is dark, not half-on ───────────────────────
test('flag off: hub consolidation refuses to create receipts and the directory says so', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'hub.consolidation', false);
  const { shipment } = await inboundShipment();
  const rec = await call('POST', `/shipments/${shipment.id}/hub-receipts`, {
    hub_id: 1, lines: [{ description: 'x', quantity_expected: 1 }],
  }, A.carrier.token);
  assert.equal(rec.status, 403, JSON.stringify(rec.json));
  const dir = await call('GET', '/hub-locations', null, null);
  assert.equal(dir.status, 200);
  assert.deepEqual(dir.json.data, [], 'a dark feature advertises nothing');
  await enableFlag(admin, 'hub.consolidation', true);
});

test('admin stock: cross-company inventory is restricted and reconciled', async () => {
  const rows = db.query('SELECT id FROM hub_stock_lots ORDER BY id DESC');
  assert.ok(rows.length >= 2, 'the lifecycle tests produced stock lots');
  const denied = await call('GET', '/admin/hub-stock', null, A.carrier.token);
  assert.equal(denied.status, 403);
  const anon = await call('GET', '/admin/hub-stock', null, null);
  assert.equal(anon.status, 401);
  const first = await call('GET', '/admin/hub-stock?limit=1&page=1', null, A.admin);
  const second = await call('GET', '/admin/hub-stock?limit=1&page=2', null, A.admin);
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.equal(first.json.total, rows.length);
  assert.equal(first.json.page, 1);
  assert.equal(second.json.page, 2);
  assert.notEqual(first.json.data[0].id, second.json.data[0].id);
  assert.equal(typeof first.json.data[0].ledger_consistent, 'boolean');
  assert.equal(typeof first.json.data[0].available, 'number');
  assert.ok(first.json.data[0].hub_name_ar);
});
