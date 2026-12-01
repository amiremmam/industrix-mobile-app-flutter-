'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('comms');
// ─────────────────────────────────────────────────────────────────────────────
// Phase 5 — conversations linked to a business entity.
//
// The regression that matters is criterion 4, and it is written FIRST: the existing
// `conversations` table is keyed on a PAIR OF COMPANIES, so the obvious implementation
// would grow one ever-lasting stream per pair. "Messages with supplier A" accumulating
// every order, every RFQ and every complaint is not a thread about anything — and it is
// the shape the table invites. So before any engine exists, this test pins what a thread
// must NOT be.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-comms-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'c.db');
process.env.JWT_SECRET = 'comms-phase-secret-0123456789';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.RATE_LIMIT_SIGNUP = '500';
process.env.RATE_LIMIT_WRITE = '500';
process.env.RATE_LIMIT_LOGIN = '500';
delete process.env.DATABASE_URL;
delete process.env.PGLITE;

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

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ── Criterion 4, written before the engine exists ──────────────────────────
test('criterion 4 (pre-engine): a thread is keyed by entity, not by company pair', () => {
  // The property, not the table name. The first version of this test asserted that
  // `conversations` would grow entity columns — the plan at the time. That plan turned out
  // to be impossible: the table's UNIQUE(company_a_id, company_b_id) is a constraint
  // SQLite will not drop, and it makes this very property unsatisfiable. So the old tables
  // are retired and the property is asserted against whatever carries it.
  const retired = db.get("SELECT replaced_by FROM conversations_retired WHERE table_name = 'conversations'");
  assert.ok(retired, 'the pair-keyed conversations table must be marked retired, not left ambiguous');
  assert.equal(retired.replaced_by, 'threads');

  // The live table knows what it is about, and stores both sides symmetrically.
  let cols = db.query("PRAGMA table_info('threads')").map((c) => c.name);
  if (cols.length === 0) {
    // Postgres: PRAGMA does not exist, so probe the columns instead.
    const row = db.get('SELECT entity_kind, entity_id, company_low_id, company_high_id FROM threads WHERE 1=0');
    cols = row ? ['entity_kind', 'entity_id', 'company_low_id', 'company_high_id'] : [];
  }
  for (const c of ['entity_kind', 'entity_id', 'company_low_id', 'company_high_id']) {
    assert.ok(cols.includes(c), `threads must carry ${c}; saw: ${cols.join(',')}`);
  }

  // A message hangs off a THREAD, and the old table must not be written by anything.
  const msgCols = db.query("PRAGMA table_info('thread_messages')").map((c) => c.name);
  if (msgCols.length) assert.ok(msgCols.includes('thread_id'));
  const retiredMessages = db.get("SELECT replaced_by FROM conversations_retired WHERE table_name = 'messages'");
  assert.ok(retiredMessages, 'the legacy messages table must be marked retired too');
});

// ── Fixtures: real companies, a real RFQ with two suppliers, a real order ───
async function newActor(role, companyType) {
  seq += 1;
  const email = `comms-${Date.now()}-${seq}@threads.test`;
  const reg = await call('POST', '/auth/register', { email, password: 'Comms!2345', full_name: `Comms ${seq}`, role });
  assert.equal(reg.status, 201, JSON.stringify(reg.json));
  const token = reg.json.data.accessToken;
  const co = await call('POST', '/onboarding/company', {
    name_ar: `شركة محادثة ${seq}`, name_en: `Comms Co ${seq}`, type: companyType,
    address: `${seq} Comms Street`, governorate_id: 1,
  }, token);
  assert.equal(co.status, 201, JSON.stringify(co.json));
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4 fixture')], { type: 'application/pdf' }), `c-${seq}.pdf`);
  form.append('purpose', 'document');
  const up = await fetch(`${base}/files`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const uploaded = await up.json();
  assert.equal(up.status, 201, JSON.stringify(uploaded));
  const biz = await call('PATCH', '/onboarding/business', {
    commercial_reg: `CR-C5-${seq}`, tax_id: `TX-C5-${seq}`, document_file_ids: [uploaded.data.id],
  }, token);
  assert.equal(biz.status, 200, JSON.stringify(biz.json));
  return { email, token, companyId: co.json.data.company_id, role };
}

async function enableFlag(key, enabled) {
  const r = await call('PATCH', `/admin/feature-flags/${key}`, { enabled }, A.admin);
  assert.equal(r.status, 200, JSON.stringify(r.json));
}

/** An RFQ from the factory to two suppliers, so scoping can be tested. */
async function rfqWithTwoSuppliers() {
  const r = await call('POST', '/rfqs', {
    buyer_company_id: A.buyer.companyId,
    title: `Threads RFQ ${Date.now()}-${Math.random()}`,
    items: [{ description: 'بند محادثة', qty: 2 }],
    recipient_company_ids: [A.supA.companyId, A.supB.companyId],
  }, A.buyer.token);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.data;
}

async function submitQuote(rfq, supplier, unitPrice = 500) {
  const q = await call('POST', `/rfqs/${rfq.id}/quotes`, {
    supplier_company_id: supplier.companyId,
    lines: [{ description: 'بند محادثة', qty: 2, unit_price: unitPrice, currency: 'EGP' }],
  }, supplier.token);
  assert.equal(q.status, 201, JSON.stringify(q.json));
  return q.json.data;
}

before(async () => {
  // ONE before() per file. Two silently override each other and the survivor runs against
  // an undefined base URL — the same mistake Phase 4 made, which is why it is called out
  // here rather than quietly fixed.
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const admin = await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' });
  assert.equal(admin.status, 200, JSON.stringify(admin.json));
  A.admin = admin.json.data.accessToken;

  A.buyer = await newActor('factory', 'factory');
  A.supA = await newActor('supplier', 'supplier');
  A.supB = await newActor('supplier', 'supplier');
  A.outsider = await newActor('supplier', 'supplier');
  await enableFlag('comms.threads', true);
});

// ── Criterion 3: two suppliers, two threads, no leakage ────────────────────
test('criterion 3: two suppliers on one RFQ get different threads and cannot read each other', async () => {
  const rfq = await rfqWithTwoSuppliers();
  const qA = await submitQuote(rfq, A.supA);
  const qB = await submitQuote(rfq, A.supB);

  // The buyer opens one thread per supplier. The counterparty is SELECTED, and the
  // selection is validated against the entity — it cannot add a company.
  const threadA = await call('POST', '/conversations', {
    entity_kind: 'quote', entity_id: qA.id, counterparty_company_id: A.supA.companyId,
  }, A.buyer.token);
  assert.equal(threadA.status, 201, JSON.stringify(threadA.json));
  const threadB = await call('POST', '/conversations', {
    entity_kind: 'quote', entity_id: qB.id, counterparty_company_id: A.supB.companyId,
  }, A.buyer.token);
  assert.equal(threadB.status, 201, JSON.stringify(threadB.json));
  assert.notEqual(threadA.json.data.id, threadB.json.data.id, 'one thread per counterparty, not per pair');

  // A message in A's thread is invisible to B — read AND list.
  const sent = await call('POST', `/conversations/${threadA.json.data.id}/messages`,
    { body: 'هل يمكن التسليم الجمعة؟' }, A.buyer.token);
  assert.equal(sent.status, 201, JSON.stringify(sent.json));

  const bReadsA = await call('GET', `/conversations/${threadA.json.data.id}`, null, A.supB.token);
  assert.equal(bReadsA.status, 404, `B must not read A's thread: ${JSON.stringify(bReadsA.json)}`);
  const bList = await call('GET', '/conversations', null, A.supB.token);
  const bIds = bList.json.data.map((t) => t.id);
  assert.ok(!bIds.includes(threadA.json.data.id), `B's list contains A's thread: ${bIds.join(',')}`);

  // And A reads it, with the message.
  const aReads = await call('GET', `/conversations/${threadA.json.data.id}`, null, A.supA.token);
  assert.equal(aReads.status, 200, JSON.stringify(aReads.json));
  assert.equal(aReads.json.data.messages.length, 1);
  assert.equal(aReads.json.data.messages[0].body, 'هل يمكن التسليم الجمعة؟');

  // The buyer sees both, because both are its own threads.
  const buyerList = await call('GET', '/conversations', null, A.buyer.token);
  const buyerIds = buyerList.json.data.map((t) => t.id);
  assert.ok(buyerIds.includes(threadA.json.data.id) && buyerIds.includes(threadB.json.data.id));
});

// ── Criterion 1 and 2: outsiders, and the join-by-body attempt ─────────────
test('criteria 1+2: an outsider is 404 everywhere and cannot name itself into a thread', async () => {
  const rfq = await rfqWithTwoSuppliers();
  const qA = await submitQuote(rfq, A.supA);
  const t = await call('POST', '/conversations', {
    entity_kind: 'quote', entity_id: qA.id, counterparty_company_id: A.supA.companyId,
  }, A.buyer.token);
  assert.equal(t.status, 201, JSON.stringify(t.json));
  const id = t.json.data.id;

  // Read, send, and open — all 404 for a company with no relationship to the quote.
  const read = await call('GET', `/conversations/${id}`, null, A.outsider.token);
  assert.equal(read.status, 404, JSON.stringify(read.json));
  const send = await call('POST', `/conversations/${id}/messages`, { body: 'أنا هنا' }, A.outsider.token);
  assert.equal(send.status, 404, JSON.stringify(send.json));
  const open = await call('POST', '/conversations', {
    entity_kind: 'quote', entity_id: qA.id, counterparty_company_id: A.supA.companyId,
  }, A.outsider.token);
  assert.equal(open.status, 404, JSON.stringify(open.json));

  // The classic hole: pass a company id in the body and hope the server believes it.
  // There is no field for it, and an unknown field is dropped by validation — so this is
  // a request that simply does not ask to join anything.
  const smuggled = await call('POST', '/conversations', {
    entity_kind: 'quote', entity_id: qA.id,
    company_id: A.outsider.companyId, member_company_ids: [A.outsider.companyId],
  }, A.outsider.token);
  assert.equal(smuggled.status, 404, `smuggled membership must not work: ${JSON.stringify(smuggled.json)}`);
  // And the outsider is still not in the thread.
  const after = await call('GET', `/conversations/${id}`, null, A.outsider.token);
  assert.equal(after.status, 404);

  // A party naming a NON-party as counterparty gets 404: selecting among parties is
  // allowed, adding one is not.
  const ghost = await call('POST', '/conversations', {
    entity_kind: 'quote', entity_id: qA.id, counterparty_company_id: A.outsider.companyId,
  }, A.buyer.token);
  assert.equal(ghost.status, 404, `a non-party counterparty must not be addressable: ${JSON.stringify(ghost.json)}`);
});

// ── Criterion 4, the real invariant: entity keyed, not pair keyed ──────────
test('criterion 4: the same two companies get a fresh thread per entity', async () => {
  const rfq1 = await rfqWithTwoSuppliers();
  const q1 = await submitQuote(rfq1, A.supA);
  const t1 = await call('POST', '/conversations', {
    entity_kind: 'quote', entity_id: q1.id, counterparty_company_id: A.supA.companyId,
  }, A.buyer.token);
  assert.equal(t1.status, 201, JSON.stringify(t1.json));

  // Same PAIR of companies, different entity.
  const rfq2 = await rfqWithTwoSuppliers();
  const q2 = await submitQuote(rfq2, A.supA);
  const t2 = await call('POST', '/conversations', {
    entity_kind: 'quote', entity_id: q2.id, counterparty_company_id: A.supA.companyId,
  }, A.buyer.token);
  assert.equal(t2.status, 201, JSON.stringify(t2.json));
  assert.notEqual(t1.json.data.id, t2.json.data.id,
    'a thread is about a thing; the same pair must not share one stream across every deal');

  // Symmetry: whichever side opens it first, the SAME thread comes back. The legacy
  // table's UNIQUE(company_a_id, company_b_id) made (1,2) and (2,1) different rows.
  const bySup = await call('POST', '/conversations', { entity_kind: 'quote', entity_id: q1.id }, A.supA.token);
  assert.equal(bySup.status, 201, JSON.stringify(bySup.json));
  assert.equal(bySup.json.data.id, t1.json.data.id, 'opening from the other side must find the same thread');

  // And a third open is idempotent rather than a duplicate.
  const again = await call('POST', '/conversations', {
    entity_kind: 'quote', entity_id: q1.id, counterparty_company_id: A.supA.companyId,
  }, A.buyer.token);
  assert.equal(again.json.data.id, t1.json.data.id);
});

// ── Criterion 5: append-only ───────────────────────────────────────────────
test('criterion 5: a message cannot be edited or deleted', async () => {
  const rfq = await rfqWithTwoSuppliers();
  const q = await submitQuote(rfq, A.supA);
  const t = await call('POST', '/conversations', {
    entity_kind: 'quote', entity_id: q.id, counterparty_company_id: A.supA.companyId,
  }, A.buyer.token);
  const msg = await call('POST', `/conversations/${t.json.data.id}/messages`, { body: 'السعر النهائي' }, A.buyer.token);
  assert.equal(msg.status, 201, JSON.stringify(msg.json));

  // No route exists, so both attempts are a 404 — not a silent no-op that a client could
  // mistake for success.
  for (const method of ['PATCH', 'DELETE', 'PUT']) {
    const r = await call(method, `/conversations/${t.json.data.id}/messages/${msg.json.data.id}`,
      { body: 'تعديل' }, A.buyer.token);
    assert.equal(r.status, 404, `${method} must not exist: ${JSON.stringify(r.json)}`);
  }
  // The message is unchanged.
  const after = await call('GET', `/conversations/${t.json.data.id}`, null, A.supA.token);
  assert.equal(after.json.data.messages[0].body, 'السعر النهائي');
});

// ── Criterion 7: unread counts are per member ──────────────────────────────
test('criterion 7: a message notifies the other side and increments only their unread', async () => {
  const rfq = await rfqWithTwoSuppliers();
  const q = await submitQuote(rfq, A.supA);
  const t = await call('POST', '/conversations', {
    entity_kind: 'quote', entity_id: q.id, counterparty_company_id: A.supA.companyId,
  }, A.buyer.token);
  const id = t.json.data.id;

  const before = (await call('GET', `/conversations/${id}`, null, A.supA.token)).json.data.unread;
  assert.equal(before, 0);

  await call('POST', `/conversations/${id}/messages`, { body: 'رسالة أولى' }, A.buyer.token);
  await call('POST', `/conversations/${id}/messages`, { body: 'رسالة ثانية' }, A.buyer.token);

  // THE LIST is where unread matters — that is the screen with the badge — and it must
  // not mark anything read. (Fetching a thread marks it read by design, so measuring
  // unread through GET /conversations/:id would report 2 and then immediately destroy the
  // state it just measured. The first version of this test made exactly that mistake.)
  const supList = await call('GET', '/conversations', null, A.supA.token);
  const supRow = supList.json.data.find((t) => Number(t.id) === Number(id));
  assert.ok(supRow, 'the thread must appear in the supplier list');
  assert.equal(supRow.unread, 2, `the supplier has 2 unread: ${JSON.stringify(supRow)}`);

  const buyerList = await call('GET', '/conversations', null, A.buyer.token);
  const buyerRow = buyerList.json.data.find((t) => Number(t.id) === Number(id));
  assert.equal(buyerRow.unread, 0, 'the sender has read its own messages');

  // And unread SURVIVES the list: reading the list twice does not consume the badge.
  const supListAgain = await call('GET', '/conversations', null, A.supA.token);
  assert.equal(supListAgain.json.data.find((t) => Number(t.id) === Number(id)).unread, 2,
    'listing threads must not mark them read');

  // Reading marks read, and the count goes to zero.
  const read = await call('GET', `/conversations/${id}`, null, A.supA.token);
  assert.equal(read.json.data.unread, 0, 'fetching marks the thread read');

  // The notification reached the supplier and not the sender.
  const supNotes = (await call('GET', '/notifications?limit=50', null, A.supA.token)).json.data;
  assert.ok(supNotes.some((n) => n.kind === 'message'), 'the supplier was notified');
  const buyerNotes = (await call('GET', '/notifications?limit=50', null, A.buyer.token)).json.data;
  assert.ok(!buyerNotes.some((n) => n.kind === 'message' && Number(n.entity_id) === id),
    'the sender must not be notified of its own message');
});

// ── The flag and the entity listing ────────────────────────────────────────
test('flag off: threads are refused entirely', async () => {
  await enableFlag('comms.threads', false);
  const list = await call('GET', '/conversations', null, A.buyer.token);
  assert.equal(list.status, 403, JSON.stringify(list.json));
  const open = await call('POST', '/conversations', { entity_kind: 'rfq', entity_id: 1 }, A.buyer.token);
  assert.equal(open.status, 403, JSON.stringify(open.json));
  await enableFlag('comms.threads', true);
});

test('the entity listing names who can be talked to, and only my own threads', async () => {
  const rfq = await rfqWithTwoSuppliers();
  const qA = await submitQuote(rfq, A.supA);
  await submitQuote(rfq, A.supB);
  const t = await call('POST', '/conversations', {
    entity_kind: 'quote', entity_id: qA.id, counterparty_company_id: A.supA.companyId,
  }, A.buyer.token);
  assert.equal(t.status, 201, JSON.stringify(t.json));

  const mine = await call('GET', `/entities/quote/${qA.id}/conversations`, null, A.supA.token);
  assert.equal(mine.status, 200, JSON.stringify(mine.json));
  assert.equal(mine.json.data.threads.length, 1);
  assert.equal(mine.json.data.my_company_id, A.supA.companyId);
  // A supplier's counterparty on a quote is the buyer, and only the buyer.
  assert.deepEqual(mine.json.data.counterparties.map((c) => c.side), ['buyer']);

  const outsiderView = await call('GET', `/entities/quote/${qA.id}/conversations`, null, A.outsider.token);
  assert.equal(outsiderView.status, 404, JSON.stringify(outsiderView.json));
});

// ── Criterion 6: a hub operator reads only the shipment it carried ─────────
test('criterion 6: a hub that handled the shipment is a party; one that did not is not', async () => {
  await enableFlag('hub.consolidation', true);

  // Two logistics companies. Only the first touches this shipment.
  const hubCarrier = await newActor('logistics', 'logistics');
  const otherCarrier = await newActor('logistics', 'logistics');

  // A real order and a real shipment, booked through the real endpoints.
  const rfq = await call('POST', '/rfqs', {
    buyer_company_id: A.buyer.companyId, title: `Hub threads ${Date.now()}`,
    items: [{ description: 'بند مركز', qty: 4 }], recipient_company_ids: [A.supA.companyId],
  }, A.buyer.token);
  const quote = await call('POST', `/rfqs/${rfq.json.data.id}/quotes`, {
    supplier_company_id: A.supA.companyId,
    lines: [{ description: 'بند مركز', qty: 4, unit_price: 250, currency: 'EGP' }],
  }, A.supA.token);
  const accepted = await call('POST', `/quotes/${quote.json.data.id}/accept`, {}, A.buyer.token);
  assert.equal(accepted.status, 201, JSON.stringify(accepted.json));
  const orderId = accepted.json.data.child_orders
    ? accepted.json.data.child_orders[0].id : accepted.json.data.id;
  const booked = await call('POST', `/orders/${orderId}/shipments`, {
    carrier_company_id: hubCarrier.companyId, pickup_address: 'المصنع', drop_address: 'المركز',
  }, A.buyer.token);
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  const shipment = booked.json.data;

  // The hub is opened by the carrier and RECEIVES this shipment — that receipt is the
  // evidence of handling.
  const hub = await call('POST', '/hubs', { name_ar: `مركز ${Date.now()}`, governorate_id: 1 }, hubCarrier.token);
  assert.equal(hub.status, 201, JSON.stringify(hub.json));
  const receipt = await call('POST', `/shipments/${shipment.id}/hub-receipts`, {
    hub_id: hub.json.data.id,
    lines: [{ description: 'بند مركز', quantity_expected: 4, quantity_received: 4, quantity_damaged: 0 }],
  }, hubCarrier.token);
  assert.equal(receipt.status, 201, JSON.stringify(receipt.json));

  // The carrier that handled it CAN talk about the shipment; the other one cannot.
  const handled = await call('GET', `/entities/shipment/${shipment.id}/conversations`, null, hubCarrier.token);
  assert.equal(handled.status, 200, JSON.stringify(handled.json));
  const sides = handled.json.data.counterparties.map((c) => c.side).sort();
  assert.ok(sides.includes('buyer'), `the buyer must be addressable: ${sides.join(',')}`);

  const stranger = await call('GET', `/entities/shipment/${shipment.id}/conversations`, null, otherCarrier.token);
  assert.equal(stranger.status, 404,
    `a hub that never handled this shipment must not see it: ${JSON.stringify(stranger.json)}`);

  // And the stranger cannot open a thread about it either — nor can it be smuggled in by
  // the carrier naming it as a counterparty, because it is not a party.
  const openStranger = await call('POST', '/conversations', { entity_kind: 'shipment', entity_id: shipment.id },
    otherCarrier.token);
  assert.equal(openStranger.status, 404, JSON.stringify(openStranger.json));
  const smuggled = await call('POST', '/conversations', {
    entity_kind: 'shipment', entity_id: shipment.id, counterparty_company_id: otherCarrier.companyId,
  }, hubCarrier.token);
  assert.equal(smuggled.status, 404,
    `a non-party counterparty must not be addressable: ${JSON.stringify(smuggled.json)}`);

  await enableFlag('hub.consolidation', false);
});
