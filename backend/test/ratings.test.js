'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('ratings');
// ─────────────────────────────────────────────────────────────────────────────
// Phase 10: a rating must be backed by a completed transaction.
//
// The defect being closed: `reviews` (migration 005) had no link to any order, so a
// ratings endpoint built on it would let any registered user rate any company,
// repeatedly, having never traded with it. Every test below is a way somebody could
// try to do that, and the answer must be a refusal.
//
// The orders here are built through the real HTTP lifecycle (RFQ -> quote -> accept
// -> preparing -> shipped -> delivered -> completed), not by inserting rows, because
// the thing under test is whether a *real* completed order is the only key that
// opens a rating.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-rate-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'r.db');
process.env.JWT_SECRET = 'ratings-test-secret-0123456789';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.RATE_LIMIT_SIGNUP = '500';
process.env.RATE_LIMIT_WRITE = '500';
process.env.RATE_LIMIT_LOGIN = '500';

let server; let base; let db; let seq = 0;
const A = {}; // buyer + supplier + a third company

async function call(method, p, body, token) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    // `undefined` and not `null`: fetch refuses a body on GET/HEAD, and these tests
    // call GET with an explicit null for the body.
    body: body == null ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}

async function newActor(role, companyType) {
  seq += 1;
  const email = `rate-${Date.now()}-${seq}@ratings.test`;
  const reg = await call('POST', '/auth/register', { email, password: 'RateTest!2345', full_name: `Rater ${seq}`, role });
  assert.equal(reg.status, 201, JSON.stringify(reg.json));
  const token = reg.json.data.accessToken;
  const co = await call('POST', '/onboarding/company', {
    name_ar: `شركة تقييم ${seq}`, name_en: `Ratings Co ${seq}`, type: companyType,
    address: `${seq} Ratings Street`, governorate_id: 1,
  }, token);
  assert.equal(co.status, 201, JSON.stringify(co.json));
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4 fixture registration')], { type: 'application/pdf' }), `reg-${seq}.pdf`);
  form.append('purpose', 'document');
  const up = await fetch(`${base}/files`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const uploaded = await up.json();
  assert.equal(up.status, 201, JSON.stringify(uploaded));
  const biz = await call('PATCH', '/onboarding/business', {
    commercial_reg: `CR-RATE-${seq}`, tax_id: `TX-RATE-${seq}`, document_file_ids: [uploaded.data.id],
  }, token);
  assert.equal(biz.status, 200, JSON.stringify(biz.json));
  return { email, token, companyId: co.json.data.company_id, role, fileId: uploaded.data.id };
}

before(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '0.0.0.0', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  A.buyer = await newActor('factory', 'factory');
  A.supplier = await newActor('supplier', 'supplier');
  A.outsider = await newActor('factory', 'factory');
  const login = await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' });
  assert.equal(login.status, 200, JSON.stringify(login.json));
  A.admin = { token: login.json.data.accessToken };
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Drive a real order to the requested status. Returns the order id. */
async function orderAt(status, { buyer = A.buyer, supplier = A.supplier } = {}) {
  const rfq = await call('POST', '/rfqs', {
    buyer_company_id: buyer.companyId, title: `Rate RFQ ${Date.now()}`,
    items: [{ description: 'Rated line', qty: 1 }], recipient_company_ids: [supplier.companyId],
  }, buyer.token);
  assert.equal(rfq.status, 201, JSON.stringify(rfq.json));
  const quote = await call('POST', `/rfqs/${rfq.json.data.id}/quotes`, {
    supplier_company_id: supplier.companyId,
    lines: [{ description: 'Rated line', qty: 1, unit_price: 1000 }],
  }, supplier.token);
  assert.equal(quote.status, 201, JSON.stringify(quote.json));
  const order = await call('POST', `/quotes/${quote.json.data.id}/accept`, {}, buyer.token);
  assert.equal(order.status, 201, JSON.stringify(order.json));
  const id = order.json.data.id;

  const path_ = [['preparing', supplier], ['shipped', supplier], ['delivered', buyer], ['completed', buyer]];
  for (const [step, actor] of path_) {
    if (status === 'confirmed') break;
    const r = await call('PATCH', `/orders/${id}/status`, { status: step }, actor.token);
    assert.equal(r.status, 200, `order ${id} -> ${step}: ${JSON.stringify(r.json)}`);
    if (step === status) break;
  }
  return id;
}

// ── The core property ───────────────────────────────────────────────────────
test('rating: an order that has not completed cannot be rated', async () => {
  const id = await orderAt('shipped');
  const r = await call('POST', `/orders/${id}/rating`, { rating: 5 }, A.buyer.token);
  assert.equal(r.status, 409, JSON.stringify(r.json));
  assert.match(r.json.error.message, /only once completed/i);
  // And nothing was written.
  assert.equal(db.get('SELECT COUNT(*) c FROM order_ratings WHERE order_id = ?', [id]).c, 0);
});

test('rating: the database refuses it too, even with the service layer bypassed', async () => {
  const id = await orderAt('delivered');
  // No certificate exists for a delivered-only order.
  assert.equal(db.get('SELECT COUNT(*) c FROM completed_orders WHERE order_id = ?', [id]).c, 0);
  const buyer = db.get('SELECT buyer_company_id, supplier_company_id FROM orders WHERE id = ?', [id]);
  const user = db.get('SELECT id FROM users WHERE email = ?', [A.buyer.email]).id;
  assert.throws(() => db.run(
    `INSERT INTO order_ratings (order_id, author_role, author_user_id, author_company_id, subject_company_id, rating)
     VALUES (?,?,?,?,?,5)`,
    [id, 'buyer', user, buyer.buyer_company_id, buyer.supplier_company_id]),
  /FOREIGN KEY|foreign key/i,
  'the eligibility proof is a foreign key, so no code path can insert around it');
});

test('rating: a completed order can be rated, once per side, and the subject is the counterparty', async () => {
  const id = await orderAt('completed');

  const buyerRates = await call('POST', `/orders/${id}/rating`, { rating: 5, comment: 'Delivered on time' }, A.buyer.token);
  assert.equal(buyerRates.status, 201, JSON.stringify(buyerRates.json));
  // The subject is derived from the order, never from the body.
  assert.equal(Number(buyerRates.json.data.subject_company_id), Number(A.supplier.companyId));
  assert.equal(buyerRates.json.data.author_role, 'buyer');

  const supplierRates = await call('POST', `/orders/${id}/rating`, { rating: 4 }, A.supplier.token);
  assert.equal(supplierRates.status, 201, JSON.stringify(supplierRates.json));
  assert.equal(Number(supplierRates.json.data.subject_company_id), Number(A.buyer.companyId));
  assert.equal(supplierRates.json.data.author_role, 'supplier');

  // Each side may rate once. A second attempt is a refusal, not a silent duplicate
  // that skews the average.
  const again = await call('POST', `/orders/${id}/rating`, { rating: 1 }, A.buyer.token);
  assert.equal(again.status, 409, JSON.stringify(again.json));
  assert.match(again.json.error.message, /already rated/i);
});

test('rating: a party cannot rate its own company', async () => {
  const id = await orderAt('completed');
  const r = await call('POST', `/orders/${id}/rating`, {
    rating: 5,
    // Trying to steer the subject at itself. The field is ignored by design.
    subject_company_id: A.buyer.companyId,
    author_company_id: A.buyer.companyId,
  }, A.buyer.token);
  assert.equal(r.status, 201);
  assert.notEqual(Number(r.json.data.subject_company_id), Number(A.buyer.companyId),
    'a body field cannot redirect the rating onto your own company');
});

test('rating: a company outside the deal cannot rate it', async () => {
  const id = await orderAt('completed');
  const r = await call('POST', `/orders/${id}/rating`, { rating: 1 }, A.outsider.token);
  // 404, not 403: whether an order exists is not an outsider's business.
  assert.equal(r.status, 404, JSON.stringify(r.json));
  assert.equal(db.get('SELECT COUNT(*) c FROM order_ratings WHERE order_id = ?', [id]).c, 0);
});

test('rating: the scale is 1..5 and nothing else', async () => {
  const id = await orderAt('completed');
  for (const bad of [0, 6, -1, 2.5]) {
    const r = await call('POST', `/orders/${id}/rating`, { rating: bad }, A.buyer.token);
    assert.ok(r.status === 400 || r.status === 422, `rating ${bad} must be refused, got ${r.status}`);
  }
});

test('rating: the order status is read at rating time, so completing it later does not retroactively allow an earlier attempt', async () => {
  const id = await orderAt('delivered');
  const early = await call('POST', `/orders/${id}/rating`, { rating: 5 }, A.buyer.token);
  assert.equal(early.status, 409);
  // Now finish the lifecycle, which writes the certificate.
  const done = await call('PATCH', `/orders/${id}/status`, { status: 'completed' }, A.buyer.token);
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(db.get('SELECT COUNT(*) c FROM completed_orders WHERE order_id = ?', [id]).c, 1,
    'the only way to get a certificate is to complete the order through the API');
  const late = await call('POST', `/orders/${id}/rating`, { rating: 5 }, A.buyer.token);
  assert.equal(late.status, 201, JSON.stringify(late.json));
});

test('rating: the aggregate is honest about how many ratings it rests on', async () => {
  // A dedicated supplier: earlier tests in this file also rate A.supplier, so an
  // absolute count against it would be asserting the test order, not the feature.
  const fresh = await newActor('supplier', 'supplier');
  const id = await orderAt('completed', { supplier: fresh });
  await call('POST', `/orders/${id}/rating`, { rating: 5 }, A.buyer.token);
  const r = await call('GET', `/companies/${fresh.companyId}/ratings`);
  assert.equal(r.status, 200);
  assert.equal(r.json.data.count, 1);
  assert.equal(r.json.data.average, 5);
  // A count of 1 is reported as 1, not hidden behind a five-star badge.
  assert.equal(r.json.data.ratings.length, 1);
  assert.equal(r.json.data.ratings[0].author_role, 'buyer');
});

test('rating: the eligibility state tells the client whether the button should exist', async () => {
  const id = await orderAt('shipped');
  const before_ = await call('GET', `/orders/${id}/rating`, null, A.buyer.token);
  assert.equal(before_.json.data.eligible, false);
  assert.equal(before_.json.data.already_rated, false);

  await call('PATCH', `/orders/${id}/status`, { status: 'delivered' }, A.buyer.token);
  await call('PATCH', `/orders/${id}/status`, { status: 'completed' }, A.buyer.token);
  const after_ = await call('GET', `/orders/${id}/rating`, null, A.buyer.token);
  assert.equal(after_.json.data.eligible, true);
  assert.equal(after_.json.data.role, 'buyer');

  await call('POST', `/orders/${id}/rating`, { rating: 3 }, A.buyer.token);
  const done = await call('GET', `/orders/${id}/rating`, null, A.buyer.token);
  assert.equal(done.json.data.eligible, false);
  assert.equal(done.json.data.already_rated, true);
});

// ── The dead table ──────────────────────────────────────────────────────────
test('migration: the unbacked reviews table is retired, and nothing writes to it', () => {
  // The first version of this test asserted the table was DROPPED. The repository's
  // rollback guard forbids DROP TABLE in a migration — correctly, since the previous
  // release must still serve on today's schema — so the honest property is not
  // "the table is gone" but "the table is inert and marked inert".
  const retired = db.get('SELECT replaced_by, reason FROM reviews_retired');
  assert.ok(retired, 'the retirement is recorded in the database, not only in a commit message');
  assert.equal(retired.replaced_by, 'order_ratings');

  // The dead table holds no rows, and the live one is the one the code uses.
  const dead = db.get('SELECT COUNT(*) c FROM reviews');
  assert.equal(Number(dead.c), 0, 'nothing writes the orphan table');
  assert.doesNotThrow(() => db.get('SELECT COUNT(*) c FROM order_ratings'));

  // And no source file references it: the retirement is real, not a comment.
  const srcDir = path.join(__dirname, '..', 'src');
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!entry.name.endsWith('.js')) continue;
      if (/\bFROM\s+reviews\b|\bINTO\s+reviews\b/i.test(fs.readFileSync(full, 'utf8'))) offenders.push(full);
    }
  };
  walk(srcDir);
  assert.deepEqual(offenders, [], 'no live code path reads or writes the retired table');
});

// ── Disputes ────────────────────────────────────────────────────────────────
test('dispute: only a party may open one, and it needs an order that got far enough', async () => {
  const confirmedOnly = await orderAt('confirmed');
  const tooEarly = await call('POST', `/orders/${confirmedOnly}/disputes`, { reason: 'Damaged goods' }, A.buyer.token);
  assert.equal(tooEarly.status, 409, JSON.stringify(tooEarly.json));

  const outsider = await orderAt('shipped');
  const notMine = await call('POST', `/orders/${outsider}/disputes`, { reason: 'Damaged goods' }, A.outsider.token);
  assert.equal(notMine.status, 404, JSON.stringify(notMine.json));

  const ok = await call('POST', `/orders/${outsider}/disputes`, { reason: 'Damaged goods', details: 'Two crates broken' }, A.buyer.token);
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  assert.equal(ok.json.data.status, 'open');
  assert.deepEqual(ok.json.data.history.map((h) => h.to_status), ['open'],
    'opening a dispute is itself an audited event');
});

test('dispute: a second open dispute on the same order is refused', async () => {
  const id = await orderAt('shipped');
  const first = await call('POST', `/orders/${id}/disputes`, { reason: 'Late delivery' }, A.buyer.token);
  assert.equal(first.status, 201);
  const second = await call('POST', `/orders/${id}/disputes`, { reason: 'Still late' }, A.buyer.token);
  assert.equal(second.status, 409, JSON.stringify(second.json));
  assert.match(second.json.error.message, /already has an open dispute/i);
});

test('dispute: evidence is a list, and only your own uploaded file can be attached', async () => {
  const id = await orderAt('shipped');
  const d = await call('POST', `/orders/${id}/disputes`, { reason: 'Wrong spec' }, A.buyer.token);
  const disputeId = d.json.data.id;

  const note = await call('POST', `/disputes/${disputeId}/evidence`, { kind: 'note', note: 'Photos attached separately' }, A.buyer.token);
  assert.equal(note.status, 201, JSON.stringify(note.json));

  const own = await call('POST', `/disputes/${disputeId}/evidence`, { kind: 'file', file_id: A.buyer.fileId }, A.buyer.token);
  assert.equal(own.status, 201, JSON.stringify(own.json));
  // Retrying after a lost response must not add a second evidence row.
  const retry = await call('POST', `/disputes/${disputeId}/evidence`, { kind: 'file', file_id: A.buyer.fileId }, A.buyer.token);
  assert.equal(retry.status, 201, JSON.stringify(retry.json));
  assert.equal(Number(retry.json.data.id), Number(own.json.data.id));

  // Somebody else's file: attaching it would let a caller pull a document they do
  // not own into a record they can then read.
  const stolen = await call('POST', `/disputes/${disputeId}/evidence`, { kind: 'file', file_id: A.outsider.fileId }, A.buyer.token);
  assert.equal(stolen.status, 403, JSON.stringify(stolen.json));

  const view = await call('GET', `/disputes/${disputeId}`, null, A.buyer.token);
  assert.equal(view.status, 200);
  assert.equal(view.json.data.evidence.length, 2);
});

test('dispute: the transition map is enforced and every step is audited', async () => {
  const id = await orderAt('shipped');
  const d = await call('POST', `/orders/${id}/disputes`, { reason: 'Short shipment' }, A.buyer.token);
  const disputeId = d.json.data.id;

  // open -> resolved is allowed; open -> open is not a transition.
  const toOpen = await call('PATCH', `/disputes/${disputeId}/status`, { status: 'open' }, A.buyer.token);
  assert.equal(toOpen.status, 409, JSON.stringify(toOpen.json));

  // Only an administrator can start review or resolve; a company cannot
  // manufacture an adjudication or inject its own purported resolution.
  const deniedReview = await call('PATCH', `/disputes/${disputeId}/status`, { status: 'under_review' }, A.buyer.token);
  assert.equal(deniedReview.status, 403, JSON.stringify(deniedReview.json));
  const deniedResolve = await call('PATCH', `/disputes/${disputeId}/status`, { status: 'resolved', resolution: 'fabricated' }, A.buyer.token);
  assert.equal(deniedResolve.status, 403, JSON.stringify(deniedResolve.json));
  assert.equal(db.get('SELECT COUNT(*) c FROM dispute_events WHERE dispute_id = ?', [disputeId]).c, 1);

  const originalFile = await call('POST', `/disputes/${disputeId}/evidence`, { kind: 'file', file_id: A.buyer.fileId }, A.buyer.token);
  assert.equal(originalFile.status, 201);
  const review = await call('PATCH', `/disputes/${disputeId}/status`, { status: 'under_review' }, A.admin.token);
  assert.equal(review.status, 200, JSON.stringify(review.json));
  const resolved = await call('PATCH', `/disputes/${disputeId}/status`, { status: 'resolved', resolution: 'Refunded shipping' }, A.admin.token);
  assert.equal(resolved.status, 200, JSON.stringify(resolved.json));

  // A resolved dispute is terminal even for an administrator.
  const reopen = await call('PATCH', `/disputes/${disputeId}/status`, { status: 'under_review' }, A.admin.token);
  assert.equal(reopen.status, 409, JSON.stringify(reopen.json));

  const view = await call('GET', `/disputes/${disputeId}`, null, A.buyer.token);
  assert.deepEqual(view.json.data.history.map((h) => h.to_status), ['open', 'under_review', 'resolved']);
  assert.equal(view.json.data.history.at(-1).note, 'Refunded shipping');
  // A lost acknowledgement can be retried even after resolution, but a new file cannot.
  const retry = await call('POST', `/disputes/${disputeId}/evidence`, { kind: 'file', file_id: A.buyer.fileId }, A.buyer.token);
  assert.equal(retry.status, 201);
  assert.equal(Number(retry.json.data.id), Number(originalFile.json.data.id));
  const otherFile = await newActor('factory', 'factory');
  const newId = db.get('SELECT id FROM users WHERE email = ?', [otherFile.email]).id;
  db.run('INSERT INTO company_members (company_id, user_id) VALUES (?, ?)', [A.buyer.companyId, newId]);
  const lateFile = await call('POST', `/disputes/${disputeId}/evidence`, { kind: 'file', file_id: otherFile.fileId }, otherFile.token);
  assert.equal(lateFile.status, 409);
  // Evidence can no longer be added once terminal.
  const late = await call('POST', `/disputes/${disputeId}/evidence`, { kind: 'note', note: 'too late' }, A.buyer.token);
  assert.equal(late.status, 409, JSON.stringify(late.json));
});

test('dispute: an outsider cannot read or move a dispute', async () => {
  const id = await orderAt('shipped');
  const d = await call('POST', `/orders/${id}/disputes`, { reason: 'Wrong colour' }, A.buyer.token);
  const disputeId = d.json.data.id;
  const read = await call('GET', `/disputes/${disputeId}`, null, A.outsider.token);
  assert.equal(read.status, 404, JSON.stringify(read.json));
  const move = await call('PATCH', `/disputes/${disputeId}/status`, { status: 'under_review' }, A.outsider.token);
  assert.equal(move.status, 404, JSON.stringify(move.json));
});

test('dispute list: only the opening company sees its dispute; outsiders get 404', async () => {
  const id = await orderAt('shipped');
  const opened = await call('POST', `/orders/${id}/disputes`, { reason: 'Damaged goods' }, A.buyer.token);
  assert.equal(opened.status, 201, JSON.stringify(opened.json));
  const buyer = await call('GET', `/orders/${id}/disputes`, null, A.buyer.token);
  assert.equal(buyer.status, 200);
  assert.deepEqual(buyer.json.data.map(d => Number(d.id)), [Number(opened.json.data.id)]);
  const supplier = await call('GET', `/orders/${id}/disputes`, null, A.supplier.token);
  assert.equal(supplier.status, 200);
  assert.deepEqual(supplier.json.data, []);
  const outsider = await call('GET', `/orders/${id}/disputes`, null, A.outsider.token);
  assert.equal(outsider.status, 404);
  const anonymous = await call('GET', `/orders/${id}/disputes`, null, null);
  assert.equal(anonymous.status, 401);
});


test('dispute: opener may withdraw but cannot supply an administrative resolution', async () => {
  const id = await orderAt('shipped');
  const opened = await call('POST', `/orders/${id}/disputes`, { reason: 'Wrong item' }, A.buyer.token);
  const disputeId = opened.json.data.id;
  const withdrawn = await call('PATCH', `/disputes/${disputeId}/status`,
    { status: 'rejected', resolution: 'Admin found supplier guilty' }, A.buyer.token);
  assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.json));
  assert.equal(withdrawn.json.data.status, 'rejected');
  assert.equal(withdrawn.json.data.resolution, null);
  assert.equal(withdrawn.json.data.history.at(-1).note, 'withdrawn by opener');
});

test('rating: cancelled orders cannot be rated by either party', async () => {
  const id = await orderAt('confirmed');
  const cancelled = await call('PATCH', `/orders/${id}/status`, { status: 'cancelled' }, A.buyer.token);
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  for (const actor of [A.buyer, A.supplier]) {
    const attempt = await call('POST', `/orders/${id}/rating`, { rating: 5 }, actor.token);
    assert.equal(attempt.status, 409, JSON.stringify(attempt.json));
    assert.match(attempt.json.error.message, /completed/i);
  }
  assert.equal(Number(db.get('SELECT COUNT(*) c FROM order_ratings WHERE order_id = ?', [id]).c), 0);
});

test('dispute: reports.view staff capability does not grant adjudication', async () => {
  const id = await orderAt('shipped');
  const opened = await call('POST', `/orders/${id}/disputes`, { reason: 'Incorrect goods' }, A.buyer.token);
  const user = db.get('SELECT id FROM users WHERE email = ?', [A.buyer.email]);
  const staff = db.get("SELECT id FROM roles WHERE key = 'staff'");
  db.run('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [user.id, staff.id]);
  try {
    const result = await call('PATCH', `/disputes/${opened.json.data.id}/status`,
      { status: 'under_review' }, A.buyer.token);
    assert.equal(result.status, 403, JSON.stringify(result.json));
    assert.equal(db.get('SELECT status FROM disputes WHERE id = ?', [opened.json.data.id]).status, 'open');
  } finally {
    db.run('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?', [user.id, staff.id]);
  }
});

test('dispute evidence files are readable by opening-company members and admins only', async () => {
  const member = await newActor('factory', 'factory');
  const memberId = db.get('SELECT id FROM users WHERE email = ?', [member.email]).id;
  db.run('INSERT INTO company_members (company_id, user_id, role_in_company) VALUES (?, ?, ?)', [A.buyer.companyId, memberId, 'member']);
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4 private evidence')], { type: 'application/pdf' }), 'evidence.pdf');
  const upload = await fetch(`${base}/files`, { method: 'POST', headers: { Authorization: `Bearer ${A.buyer.token}` }, body: form });
  const fileId = (await upload.json()).data.id;
  const check = async (token, suffix = '') => (await fetch(`${base}/files/${fileId}${suffix}`, { headers: { Authorization: `Bearer ${token}` } })).status;
  assert.equal(await check(member.token), 403, 'no access before attachment');
  const orderId = await orderAt('shipped');
  const dispute = await call('POST', `/orders/${orderId}/disputes`, { reason: 'Evidence access' }, A.buyer.token);
  const attached = await call('POST', `/disputes/${dispute.json.data.id}/evidence`, { kind: 'file', file_id: fileId }, A.buyer.token);
  assert.equal(attached.status, 201, JSON.stringify(attached.json));
  for (const token of [A.buyer.token, member.token, A.admin.token]) {
    assert.equal(await check(token), 200);
    assert.equal(await check(token, '/content'), 200);
  }
  for (const token of [A.supplier.token, A.outsider.token]) {
    assert.equal(await check(token), 403);
    assert.equal(await check(token, '/content'), 403);
  }
  db.run('DELETE FROM company_members WHERE company_id = ? AND user_id = ?', [A.buyer.companyId, memberId]);
  assert.equal(await check(member.token), 403, 'revoked membership removes access');
});

test('admin dispute queue paginates and filters without hiding older records', async () => {
  const first = await call('GET', '/admin/disputes?page=1&limit=1', null, A.admin.token);
  const second = await call('GET', '/admin/disputes?page=2&limit=1', null, A.admin.token);
  assert.equal(first.status, 200); assert.equal(second.status, 200);
  assert.ok(Number(first.json.total) >= 2);
  assert.equal(first.json.data.length, 1); assert.equal(second.json.data.length, 1);
  assert.ok(Number(first.json.data[0].id) > Number(second.json.data[0].id));
  const closed = await call('GET', '/admin/disputes?status=resolved&page=1&limit=100', null, A.admin.token);
  assert.equal(closed.status, 200); assert.ok(closed.json.data.length > 0);
  assert.ok(closed.json.data.every((row) => row.status === 'resolved'));
  const invalid = await call('GET', '/admin/disputes?status=invalid&page=1', null, A.admin.token);
  assert.equal(invalid.status, 400);
  const denied = await call('GET', '/admin/disputes?page=1', null, A.outsider.token);
  assert.equal(denied.status, 403);
  const legacy = await call('GET', '/admin/disputes', null, A.admin.token);
  assert.equal(legacy.status, 200); assert.ok(Array.isArray(legacy.json.data));
});
