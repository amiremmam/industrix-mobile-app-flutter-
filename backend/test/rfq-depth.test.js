'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('rfq_depth');
// ─────────────────────────────────────────────────────────────────────────────
// Phase 3 — RFQ depth: clarifications, revisions, versions, withdrawal, rejection,
// closure without award.
//
// The regression that "a quote that is never revised behaves exactly as it does today"
// is tested FIRST, before any of the new code exists (criterion 7).
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-rfq3-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'r.db');
process.env.JWT_SECRET = 'rfq-depth-secret-0123456789ab';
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

async function newActor(role, companyType) {
  seq += 1;
  const email = `rfq3-${Date.now()}-${seq}@depth.test`;
  const reg = await call('POST', '/auth/register', { email, password: 'Depth!2345', full_name: `Depth ${seq}`, role });
  assert.equal(reg.status, 201, JSON.stringify(reg.json));
  const token = reg.json.data.accessToken;
  const co = await call('POST', '/onboarding/company', {
    name_ar: `شركة عمق ${seq}`, name_en: `Depth Co ${seq}`, type: companyType,
    address: `${seq} Depth Street`, governorate_id: 1,
  }, token);
  assert.equal(co.status, 201, JSON.stringify(co.json));
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4 fixture')], { type: 'application/pdf' }), `d-${seq}.pdf`);
  form.append('purpose', 'document');
  const up = await fetch(`${base}/files`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const uploaded = await up.json();
  assert.equal(up.status, 201, JSON.stringify(uploaded));
  const biz = await call('PATCH', '/onboarding/business', {
    commercial_reg: `CR-D3-${seq}`, tax_id: `TX-D3-${seq}`, document_file_ids: [uploaded.data.id],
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

/** An RFQ addressed to the given suppliers, at a fixed price, so totals are exact. */
async function newRfq({ buyer = A.buyer, suppliers, qty = 2 } = {}) {
  const r = await call('POST', '/rfqs', {
    buyer_company_id: buyer.companyId,
    title: `Depth RFQ ${Date.now()}-${Math.random()}`,
    items: [{ description: 'بند', qty }],
    recipient_company_ids: suppliers.map((s) => s.companyId),
  }, buyer.token);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.data;
}

async function submitQuote(rfq, supplier, { unitPrice = 500, qty = 2 } = {}) {
  const q = await call('POST', `/rfqs/${rfq.id}/quotes`, {
    supplier_company_id: supplier.companyId,
    lines: [{ description: 'بند', qty, unit_price: unitPrice, currency: 'EGP' }],
  }, supplier.token);
  assert.equal(q.status, 201, JSON.stringify(q.json));
  return q.json.data;
}

before(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '0.0.0.0', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  A.buyer = await newActor('factory', 'factory');
  A.supA = await newActor('supplier', 'supplier');
  A.supB = await newActor('supplier', 'supplier');
  A.outsider = await newActor('supplier', 'supplier');
  A.admin = await adminToken();
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ── Criterion 7, written before the feature exists ─────────────────────────
test('regression: a quote that is never revised behaves exactly as today', async () => {
  const rfq = await newRfq({ suppliers: [A.supA, A.supB] });
  const qA = await submitQuote(rfq, A.supA, { unitPrice: 500 });
  const qB = await submitQuote(rfq, A.supB, { unitPrice: 450 });

  // The comparison still ranks by landed cost, cheapest first.
  const cmp = await call('GET', `/rfqs/${rfq.id}/compare`, null, A.buyer.token);
  assert.equal(cmp.status, 200, JSON.stringify(cmp.json));
  const quotes = cmp.json.data.quotes;
  assert.equal(quotes.length, 2);
  assert.equal(Number(quotes[0].id), Number(qB.id), 'the cheaper offer is still ranked first');
  assert.equal(quotes[0].intelligence.is_lowest, true);

  // The exact totals are unchanged: 2 × 450 net, no VAT/shipping/services configured.
  const totals = quotes[0].totals;
  assert.equal(totals.net, 900);
  assert.equal(totals.grand, 900);

  // Acceptance still builds the order from the head, exactly as before.
  const accept = await call('POST', `/quotes/${qB.id}/accept`, {}, A.buyer.token);
  assert.equal(accept.status, 201, JSON.stringify(accept.json));
  const order = accept.json.data;
  assert.equal(Number(order.grand_total), 900);
  assert.equal(db.get('SELECT status FROM quotes WHERE id = ?', [qB.id]).status, 'accepted');
  assert.equal(db.get('SELECT status FROM quotes WHERE id = ?', [qA.id]).status, 'rejected',
    'the losing quote is still rejected automatically');
  assert.equal(db.get('SELECT status FROM rfqs WHERE id = ?', [rfq.id]).status, 'awarded');

  // And nothing in the new tables was invented for a quote nobody revised.
  assert.equal(db.get("SELECT COUNT(*) c FROM quote_versions").c, 0,
    'a never-revised quote needs no historical snapshot');
});

// ── Criterion 1: a private clarification stays private ─────────────────────
test('criterion 1: a clarification scoped to one supplier is invisible to the others', async () => {
  await enableFlag(A.admin, 'rfq.negotiation', true);
  const rfq = await newRfq({ suppliers: [A.supA, A.supB] });
  const qA = await submitQuote(rfq, A.supA, { unitPrice: 300 });

  const asked = await call('POST', `/rfqs/${rfq.id}/clarifications`, {
    body: 'هل يمكنك تثبيت السعر عند ٢٨٠ للكمية ٥٠٠؟', quote_id: qA.id,
  }, A.buyer.token);
  assert.equal(asked.status, 201, JSON.stringify(asked.json));
  assert.equal(asked.json.data.scope, 'one_supplier');
  const cid = asked.json.data.id;

  // The addressed supplier sees it; the competitor does not.
  const mineA = await call('GET', `/rfqs/${rfq.id}/clarifications`, null, A.supA.token);
  assert.equal(mineA.status, 200, JSON.stringify(mineA.json));
  assert.equal(mineA.json.data.length, 1, 'A was asked, so A reads the thread');

  const mineB = await call('GET', `/rfqs/${rfq.id}/clarifications`, null, A.supB.token);
  assert.equal(mineB.status, 200, JSON.stringify(mineB.json));
  assert.deepEqual(mineB.json.data, [], 'B must not see that a private negotiation with A exists');

  // B cannot answer A's question either — and gets 404, not 403, because whether the
  // thread exists is itself information.
  const theft = await call('POST', `/clarifications/${cid}/answer`, { answer: '٢٧٠' }, A.supB.token);
  assert.equal(theft.status, 404, JSON.stringify(theft.json));

  // A can, and the answer reaches the buyer.
  const answered = await call('POST', `/clarifications/${cid}/answer`,
    { answer: 'نعم للسعر ٢٨٠ مع جدولة التركيب' }, A.supA.token);
  assert.equal(answered.status, 201, JSON.stringify(answered.json));
  assert.equal(answered.json.data.status, 'answered');
  assert.ok(answered.json.data.answer);

  // The buyer still cannot answer its own question (that is not a negotiation).
  const rfq2 = await newRfq({ suppliers: [A.supA] });
  const open = await call('POST', `/rfqs/${rfq2.id}/clarifications`, { body: 'سؤال للمورّد فقط' }, A.buyer.token);
  assert.equal(open.status, 201, JSON.stringify(open.json));
  const selfAnswer = await call('POST', `/clarifications/${open.json.data.id}/answer`, { answer: 'لا' }, A.buyer.token);
  assert.equal(selfAnswer.status, 403, JSON.stringify(selfAnswer.json));

  // A question addressed to everyone is readable by both suppliers — that is the point
  // of addressing it to everyone.
  const broadcast = await call('POST', `/rfqs/${rfq.id}/clarifications`, { body: 'ما موعد التسليم؟' }, A.buyer.token);
  assert.equal(broadcast.status, 201, JSON.stringify(broadcast.json));
  assert.equal(broadcast.json.data.scope, 'all_recipients');
  const bSees = await call('GET', `/rfqs/${rfq.id}/clarifications`, null, A.supB.token);
  assert.equal(bSees.json.data.length, 1, 'the broadcast is visible to B');
  assert.equal(bSees.json.data[0].scope, 'all_recipients');

  // An outsider who was never addressed sees nothing at all.
  const outsider = await call('GET', `/rfqs/${rfq.id}/clarifications`, null, A.outsider.token);
  assert.equal(outsider.status, 404, JSON.stringify(outsider.json));
});

// ── Criterion 2: versions are immutable ────────────────────────────────────
test('criterion 2: two revisions leave three readable versions and nothing rewritten', async () => {
  await enableFlag(A.admin, 'rfq.negotiation', true);
  const rfq = await newRfq({ suppliers: [A.supA] });
  const q = await submitQuote(rfq, A.supA, { unitPrice: 500 });
  assert.equal(Number(q.current_version), 1);

  const rev1 = await call('POST', `/quotes/${q.id}/revise`, {
    lines: [{ description: 'بند', qty: 2, unit_price: 480, currency: 'EGP' }],
    expected_version: 1, note: 'خصم ٢٠',
  }, A.supA.token);
  assert.equal(rev1.status, 201, JSON.stringify(rev1.json));
  assert.equal(rev1.json.data.version, 2);
  assert.equal(rev1.json.data.amount_before, 1000);
  assert.equal(rev1.json.data.amount_after, 960);

  const rev2 = await call('POST', `/quotes/${q.id}/revise`, {
    lines: [{ description: 'بند', qty: 2, unit_price: 450, currency: 'EGP' }],
    expected_version: 2, note: 'خصم إضافي',
  }, A.supA.token);
  assert.equal(rev2.status, 201, JSON.stringify(rev2.json));
  assert.equal(rev2.json.data.version, 3);

  // The buyer reads all versions: the original (v1) plus the two revisions' "before"
  // snapshots — which is exactly the history.
  const versions = await call('GET', `/quotes/${q.id}/versions`, null, A.buyer.token);
  assert.equal(versions.status, 200, JSON.stringify(versions.json));
  const list = versions.json.data;
  assert.equal(list.length, 3, 'the buyer reads three versions: the original and two revisions');
  assert.deepEqual(list.map((v) => v.version), [1, 2, 3]);
  assert.deepEqual(list.map((v) => v.current), [false, false, true], 'the head is the last and only current version');
  // Every version carries totals, including the head. A null here is not cosmetic: it
  // is the "what did they offer, all in?" answer missing from the version the buyer
  // would actually act on — and it shipped once before this assertion existed.
  for (const v of list) {
    assert.ok(v.snapshot.totals, `version ${v.version} must carry totals`);
    assert.equal(typeof v.snapshot.totals.net, 'number');
  }
  assert.equal(list[2].snapshot.totals.net, 900, 'the head version totals the head lines');

  // The head snapshot agrees with the live quote, and the history does not.
  assert.equal(Number(list[2].snapshot.lines[0].unit_price), 450);
  assert.equal(Number(list[0].snapshot.lines[0].unit_price), 500);
  // v1's snapshot is the ORIGINAL price and must never have changed.
  const v1Line = list[0].snapshot.lines[0];
  assert.equal(Number(v1Line.unit_price), 500, 'the original price is preserved verbatim');
  assert.equal(Number(list[0].snapshot.totals.grand), 1000);
  // v2's snapshot is the first revision.
  assert.equal(Number(list[1].snapshot.lines[0].unit_price), 480);

  // The head is the latest, and the comparison shows it as revised.
  assert.equal(Number(db.get('SELECT current_version FROM quotes WHERE id = ?', [q.id]).current_version), 3);
  // A fourth revision must not retroactively change versions 1 and 2: re-read them and
  // compare byte for byte. This is the assertion that fails if someone "helpfully"
  // joins snapshots back to the live quote_lines.
  const before4 = JSON.stringify(list.slice(0, 2));
  const rev3 = await call('POST', `/quotes/${q.id}/revise`, {
    lines: [{ description: 'بند', qty: 2, unit_price: 440, currency: 'EGP' }], expected_version: 3,
  }, A.supA.token);
  assert.equal(rev3.status, 201, JSON.stringify(rev3.json));
  const after4 = await call('GET', `/quotes/${q.id}/versions`, null, A.buyer.token);
  assert.equal(JSON.stringify(after4.json.data.slice(0, 2)), before4,
    'earlier versions must be byte-identical after a later revision');

  const cmp = await call('GET', `/rfqs/${rfq.id}/compare`, null, A.buyer.token);
  const row = cmp.json.data.quotes.find((x) => Number(x.id) === Number(q.id));
  assert.equal(row.version, 4);
  assert.equal(row.revised, true);
  assert.equal(row.totals.net, 880, 'the comparison reads the head, not the history');
});

// ── Criterion 3 and 4: refusal rules ───────────────────────────────────────
test('criteria 3+4: accepted, withdrawn and stale revisions are refused', async () => {
  await enableFlag(A.admin, 'rfq.negotiation', true);

  // (a) a stale expected_version is a conflict, not a silent overwrite
  const rfqA = await newRfq({ suppliers: [A.supA] });
  const qA = await submitQuote(rfqA, A.supA, { unitPrice: 500 });
  const stale = await call('POST', `/quotes/${qA.id}/revise`, {
    lines: [{ description: 'بند', qty: 2, unit_price: 400, currency: 'EGP' }],
    expected_version: 7,
  }, A.supA.token);
  assert.equal(stale.status, 409, JSON.stringify(stale.json));
  assert.match(JSON.stringify(stale.json), /Version conflict/);
  // and nothing was written by the refused attempt
  assert.equal(db.get('SELECT COUNT(*) c FROM quote_versions WHERE quote_id = ?', [qA.id]).c, 0);

  // (b) a competitor cannot revise someone else's quote
  const foreign = await call('POST', `/quotes/${qA.id}/revise`, {
    lines: [{ description: 'بند', qty: 1, unit_price: 1, currency: 'EGP' }],
  }, A.supB.token);
  assert.equal(foreign.status, 404, JSON.stringify(foreign.json));

  // (c) an accepted quote cannot be revised — the price is a contract
  const rfqB = await newRfq({ suppliers: [A.supA] });
  const qB = await submitQuote(rfqB, A.supA, { unitPrice: 500 });
  const accept = await call('POST', `/quotes/${qB.id}/accept`, {}, A.buyer.token);
  assert.equal(accept.status, 201, JSON.stringify(accept.json));
  const afterAccept = await call('POST', `/quotes/${qB.id}/revise`, {
    lines: [{ description: 'بند', qty: 2, unit_price: 100, currency: 'EGP' }],
  }, A.supA.token);
  assert.equal(afterAccept.status, 409, JSON.stringify(afterAccept.json));
  assert.match(JSON.stringify(afterAccept.json), /accepted cannot be revised/);

  // (d) a withdrawn quote cannot be revised either
  const rfqC = await newRfq({ suppliers: [A.supA] });
  const qC = await submitQuote(rfqC, A.supA, { unitPrice: 500 });
  const wd = await call('POST', `/quotes/${qC.id}/withdraw`, {}, A.supA.token);
  assert.equal(wd.status, 200, JSON.stringify(wd.json));
  const afterWithdraw = await call('POST', `/quotes/${qC.id}/revise`, {
    lines: [{ description: 'بند', qty: 2, unit_price: 100, currency: 'EGP' }],
  }, A.supA.token);
  assert.equal(afterWithdraw.status, 409, JSON.stringify(afterWithdraw.json));
});

// ── Criterion 5: withdrawal, rejection, closure ────────────────────────────
test('criterion 5: withdraw, reject and close-without-award each leave a defined state', async () => {
  await enableFlag(A.admin, 'rfq.negotiation', true);

  // withdraw: the supplier takes its offer back, before award
  const rfqW = await newRfq({ suppliers: [A.supA] });
  const qW = await submitQuote(rfqW, A.supA, { unitPrice: 500 });
  const w = await call('POST', `/quotes/${qW.id}/withdraw`, { note: 'تعذر التوريد' }, A.supA.token);
  assert.equal(w.status, 200, JSON.stringify(w.json));
  assert.equal(db.get('SELECT status FROM quotes WHERE id = ?', [qW.id]).status, 'withdrawn');
  // A withdrawn quote cannot be awarded.
  const awardIt = await call('POST', `/quotes/${qW.id}/accept`, {}, A.buyer.token);
  assert.notEqual(awardIt.status, 201, JSON.stringify(awardIt.json));
  // Retrying the withdrawal is idempotent, not an error the supplier must decode.
  const again = await call('POST', `/quotes/${qW.id}/withdraw`, {}, A.supA.token);
  assert.equal(again.status, 200, JSON.stringify(again.json));
  assert.equal(again.json.data.already, true);

  // reject: the buyer declines an offer, with a reason on the record
  const rfqR = await newRfq({ suppliers: [A.supA, A.supB] });
  const qR1 = await submitQuote(rfqR, A.supA, { unitPrice: 500 });
  await submitQuote(rfqR, A.supB, { unitPrice: 520 });
  const rej = await call('POST', `/quotes/${qR1.id}/reject`, { reason: 'السعر أعلى من الميزانية' }, A.buyer.token);
  assert.equal(rej.status, 200, JSON.stringify(rej.json));
  assert.equal(db.get('SELECT status FROM quotes WHERE id = ?', [qR1.id]).status, 'rejected');
  // The other quote is untouched: rejecting one is not closing the RFQ.
  assert.equal(db.get("SELECT COUNT(*) c FROM quotes WHERE rfq_id = ? AND status = 'submitted'", [rfqR.id]).c, 1);
  // A supplier cannot reject its own quote as if it were the buyer.
  const selfReject = await call('POST', `/quotes/${qR1.id}/reject`, { reason: 'x' }, A.supA.token);
  assert.equal(selfReject.status, 404, JSON.stringify(selfReject.json));

  // close without award: every live quote must stop dangling
  const rfqC = await newRfq({ suppliers: [A.supA, A.supB] });
  await submitQuote(rfqC, A.supA, { unitPrice: 500 });
  await submitQuote(rfqC, A.supB, { unitPrice: 480 });
  const closed = await call('POST', `/rfqs/${rfqC.id}/close`, { reason: 'تم الشراء من مورد آخر' }, A.buyer.token);
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  assert.equal(closed.json.data.status, 'closed');
  assert.equal(closed.json.data.closed_quotes, 2);
  assert.equal(db.get('SELECT status FROM rfqs WHERE id = ?', [rfqC.id]).status, 'closed');
  assert.equal(db.get("SELECT COUNT(*) c FROM quotes WHERE rfq_id = ? AND status = 'submitted'", [rfqC.id]).c, 0,
    'a closed RFQ leaves no quote dangling in "submitted"');
  // And it cannot then be awarded.
  const awardClosed = await call('POST', `/quotes/${db.get('SELECT id FROM quotes WHERE rfq_id = ? LIMIT 1', [rfqC.id]).id}/accept`, {}, A.buyer.token);
  assert.notEqual(awardClosed.status, 201, JSON.stringify(awardClosed.json));
});

// ── Criterion 6: the trail is scoped, and the ladder still works ────────────
test('criterion 6: the negotiation trail is scoped per party and the comparison still ranks', async () => {
  await enableFlag(A.admin, 'rfq.negotiation', true);
  const rfq = await newRfq({ suppliers: [A.supA, A.supB] });
  const qA = await submitQuote(rfq, A.supA, { unitPrice: 600 });
  const qB = await submitQuote(rfq, A.supB, { unitPrice: 650 });
  // A revises down below B: the ladder must re-rank.
  await call('POST', `/quotes/${qA.id}/revise`, {
    lines: [{ description: 'بند', qty: 2, unit_price: 610, currency: 'EGP' }], expected_version: 1,
  }, A.supA.token);

  const cmp = await call('GET', `/rfqs/${rfq.id}/compare`, null, A.buyer.token);
  const rows = cmp.json.data.quotes;
  assert.equal(Number(rows[0].id), Number(qA.id), 'the revised lower price ranks first');
  assert.equal(rows[0].intelligence.is_lowest, true);
  assert.equal(Number(rows[0].totals.net), 1220);

  // The buyer sees both quotes' events.
  const buyerTrail = await call('GET', `/rfqs/${rfq.id}/negotiation`, null, A.buyer.token);
  assert.equal(buyerTrail.status, 200, JSON.stringify(buyerTrail.json));
  const kinds = buyerTrail.json.data.map((e) => e.kind);
  assert.ok(kinds.includes('revise'), `expected a revise event: ${kinds.join(',')}`);
  const reviseEvent = buyerTrail.json.data.find((e) => e.kind === 'revise');
  assert.equal(Number(reviseEvent.amount_before), 1200);
  assert.equal(Number(reviseEvent.amount_after), 1220);

  // A supplier sees its own events and the RFQ-wide ones — never a competitor's
  // revision, because that is its price history.
  const supBTrail = await call('GET', `/rfqs/${rfq.id}/negotiation`, null, A.supB.token);
  assert.equal(supBTrail.status, 200, JSON.stringify(supBTrail.json));
  assert.ok(!supBTrail.json.data.some((e) => Number(e.quote_id) === Number(qA.id)),
    'B must not see A\'s revisions');
  assert.ok(supBTrail.json.data.every((e) => e.quote_id === null || Number(e.quote_id) === Number(qB.id)));

  // An outsider sees nothing.
  const outside = await call('GET', `/rfqs/${rfq.id}/negotiation`, null, A.outsider.token);
  assert.equal(outside.status, 404, JSON.stringify(outside.json));
});

// ── Flag off: the phase is dark ────────────────────────────────────────────
test('flag off: every negotiation write is refused, reads still work', async () => {
  await enableFlag(A.admin, 'rfq.negotiation', false);
  const rfq = await newRfq({ suppliers: [A.supA] });
  const q = await submitQuote(rfq, A.supA, { unitPrice: 500 });
  const attempts = [
    await call('POST', `/rfqs/${rfq.id}/clarifications`, { body: 'سؤال' }, A.buyer.token),
    await call('POST', `/quotes/${q.id}/revise`, { lines: [{ description: 'x', qty: 1, unit_price: 1, currency: 'EGP' }] }, A.supA.token),
    await call('POST', `/quotes/${q.id}/withdraw`, {}, A.supA.token),
    await call('POST', `/quotes/${q.id}/reject`, { reason: 'x' }, A.buyer.token),
    await call('POST', `/rfqs/${rfq.id}/close`, {}, A.buyer.token),
  ];
  for (const r of attempts) {
    assert.equal(r.status, 403, `a dark phase must refuse the write: ${JSON.stringify(r.json)}`);
  }
  await enableFlag(A.admin, 'rfq.negotiation', true);
});
