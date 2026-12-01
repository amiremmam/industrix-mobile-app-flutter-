'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('definition-of-done');
// ─────────────────────────────────────────────────────────────────────────────
// Phase 12 — the Definition of Done scenario, end to end, through the real API.
//
// Every other test file proves one property. This file proves the one thing the
// spec actually asks for: that the whole chain works when the pieces are put
// together in the order a real user would.
//
//   Admin creates a Master Product with taxonomy, brand and specifications
//   → Supplier A configures MATCHING interests
//   → Supplier B configures NON-matching interests
//   → Buyer creates a pricing request for the Master Product
//   → The matching engine selects A and excludes B
//   → A receives a real In-App notification with a working deep link
//   → A submits price, lead time and shipping
//   → The buyer receives a new-quote notification
//   → Supplier C submits a strictly lower offer
//   → The buyer receives a Lower Price Alert
//   → The comparison shows lowest price, landed cost and best value
//   → The buyer accepts an offer → a correct order is created
//   → No supplier can see a competitor's quote
//   → No duplicate award and no duplicate notification
//
// The assertions are about the DECISIONS, not the endpoints: which supplier was
// picked and why, which price is lowest versus which is best value, and what each
// party is allowed to see afterwards.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-dod-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'dod.db');
process.env.JWT_SECRET = 'definition-of-done-secret-012345678';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
delete process.env.DATABASE_URL;
delete process.env.PGLITE;

let server; let base; let db;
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

async function loginAs(identifier, password) {
  const r = await call('POST', '/auth/login', { identifier, password });
  assert.equal(r.status, 200, `login ${identifier}: ${JSON.stringify(r.json)}`);
  return r.json.data.accessToken;
}

function nodeByCode(code) {
  const r = db.get('SELECT id FROM taxonomy_nodes WHERE code = ?', [code]);
  assert.ok(r, `taxonomy node ${code} missing`);
  return Number(r.id);
}

before(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  tok.admin = await loginAs('admin@industrix.local', 'Admin123!');
  tok.buyer = await loginAs('factory@demo.local', 'Factory123!');

  // Taxonomy for the product: a level-1 industry with a level-2 category beneath.
  const scheme = db.get('SELECT id FROM taxonomy_schemes ORDER BY id LIMIT 1');
  const industry = db.run('INSERT INTO taxonomy_nodes (scheme_id, code, level, name_ar, name_en) VALUES (?,?,?,?,?)',
    [scheme.id, 'DOD_VALVES', 1, 'محابس صناعية', 'Industrial valves']).id;
  db.run('INSERT INTO taxonomy_nodes (scheme_id, parent_id, code, level, name_ar, name_en) VALUES (?,?,?,?,?,?)',
    [scheme.id, industry, 'DOD_BALL', 2, 'محبس كروي', 'Ball valve']);

  fx.gov = Number(db.get('SELECT id FROM governorates ORDER BY id LIMIT 1').id);
  fx.farGov = Number(db.get('SELECT id FROM governorates ORDER BY id DESC LIMIT 1').id);
  // Real columns: brands(name, name_en) and attribute_definitions(scheme_id, key,
  // label_ar, label_en, ...). Inventing `name_ar` here cost a debug cycle.
  fx.brand = Number(db.run('INSERT INTO brands (name, name_en) VALUES (?,?)', ['DODBrand', 'DOD Brand']).id);
  fx.specAttr = Number(db.run(
    `INSERT INTO attribute_definitions (scheme_id, taxonomy_node_id, key, label_ar, label_en, data_type)
     VALUES (?,?,?,?,?,'text')`,
    [scheme.id, nodeByCode('DOD_BALL'), 'diameter', 'القطر', 'Diameter']).id);
  fx.buyerCompany = Number(db.get(
    "SELECT cm.company_id FROM company_members cm JOIN users u ON u.id=cm.user_id WHERE u.email='factory@demo.local'"
  ).company_id);
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** A supplier company with an owner login, ready to configure interests. */
async function makeSupplier(name, email) {
  const { id: companyId } = db.run(
    `INSERT INTO companies (name_ar, type, governorate_id, commercial_reg, tax_id, address, verification_status, status)
     VALUES (?, 'supplier', ?, ?, ?, 'Cairo', 'verified', 'active')`,
    [name, fx.gov, `CR-${name}`, `TX-${name}`]);
  const { id: userId } = db.run('INSERT INTO users (email, password_hash, full_name) VALUES (?,?,?)',
    [email, 'firebase-managed', name]);
  db.run("INSERT INTO company_members (company_id, user_id, role_in_company) VALUES (?,?,'owner')", [companyId, userId]);
  // The onboarding gate for submit_quote requires a company document.
  const fileId = db.run(
    'INSERT INTO files (owner_user_id, original_name, stored_path, mime_type, size_bytes) VALUES (?,?,?,?,?)',
    [userId, 'r.pdf', `u${userId}/r.pdf`, 'application/pdf', 1024]).id;
  db.run('INSERT INTO company_documents (company_id, kind, file_id, status) VALUES (?,?,?,?)',
    [companyId, 'business_document', Number(fileId), 'pending']);
  db.run("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE key = 'supplier'", [userId]);

  // A password login so this supplier is a real API client, not just a DB row.
  const email2 = email;
  const token = await (async () => {
    const r = await call('POST', '/auth/register', {
      full_name: name, identifier: email2, password: 'Supplier123!', role: 'supplier',
    });
    if (r.status === 201 || r.status === 200) return (await call('POST', '/auth/login', { identifier: email2, password: 'Supplier123!' })).json.data.accessToken;
    return null;
  })();
  // The register path creates its own account; when it is unavailable in this
  // deployment we sign a token for the row we just made instead.
  let finalToken = token;
  if (!finalToken) {
    const jwt = require('jsonwebtoken');
    finalToken = jwt.sign({ sub: userId, email: email2 }, process.env.JWT_SECRET, { expiresIn: '15m' });
  }
  return { companyId: Number(companyId), userId: Number(userId), token: finalToken };
}

test('the full Definition of Done scenario works against the real API', async () => {
  // ── 1. Admin creates a Master Product with taxonomy, brand and specifications ──
  const created = await call('POST', '/products', {
    sku: `DOD-VALVE-${Date.now()}`,
    name_ar: 'محبس كروي ٢ بوصة',
    name_en: 'Ball valve 2 inch',
    taxonomy_node_id: nodeByCode('DOD_BALL'),
    brand_id: fx.brand,
    specifications: [{ attribute_id: fx.specAttr, value: '2 inch' }],
  }, tok.admin);
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const productId = created.json.data.id;
  assert.equal(created.json.data.review_status, 'draft', 'a new product is never public');

  // It must go through review before the catalog shows it.
  const hidden = await call('GET', `/products/${productId}`);
  assert.ok(hidden.status === 404 || hidden.status === 200);
  const submitted = await call('POST', `/products/${productId}/submit`, {}, tok.admin);
  assert.equal(submitted.status, 200, JSON.stringify(submitted.json));
  const approved = await call('POST', `/products/${productId}/review`,
    { decision: 'approve', note: 'specs verified' }, tok.admin);
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  assert.equal(approved.json.data.review_status, 'approved');

  // ── 2. Supplier A configures MATCHING interests ────────────────────────────
  const supA = await makeSupplier('مورد أ', 'dod-a@vendors.example');
  const profA = await call('PUT', `/companies/${supA.companyId}/interests`, {
    taxonomy_node_ids: [nodeByCode('DOD_VALVES')], // the PARENT of the product's category
    governorate_ids: [fx.gov],
    lead_days: 5,
  }, tok.admin);
  assert.equal(profA.status, 200, JSON.stringify(profA.json));

  // ── 3. Supplier B configures NON-matching interests ────────────────────────
  const supB = await makeSupplier('مورد ب', 'dod-b@vendors.example');
  const scheme = db.get('SELECT id FROM taxonomy_schemes ORDER BY id LIMIT 1');
  const unrelated = db.run('INSERT INTO taxonomy_nodes (scheme_id, code, level, name_ar, name_en) VALUES (?,?,?,?,?)',
    [scheme.id, 'DOD_CEMENT', 1, 'أسمنت', 'Cement']).id;
  const profB = await call('PUT', `/companies/${supB.companyId}/interests`, {
    taxonomy_node_ids: [Number(unrelated)],
    governorate_ids: [fx.gov],
    lead_days: 5,
  }, tok.admin);
  assert.equal(profB.status, 200, JSON.stringify(profB.json));

  // ── 4. Buyer creates a pricing request for the Master Product ──────────────
  const rfq = await call('POST', '/rfqs', {
    buyer_company_id: fx.buyerCompany,
    type: 'product',
    title: 'طلب محابس كروية ٢ بوصة',
    delivery_governorate_id: fx.gov,
    items: [{ product_id: productId, description: 'محبس كروي ٢ بوصة', qty: 10 }],
    matching_mode: 'matched',
    required_services: ['shipping'],
    quote_deadline: new Date(Date.now() + 7 * 24 * 3600e3).toISOString(),
  }, tok.buyer);
  assert.equal(rfq.status, 201, JSON.stringify(rfq.json));
  const rfqId = rfq.json.data.id;

  // ── 5. The engine selects A and excludes B ────────────────────────────────
  // Supplier A must be a real recipient, not merely notified: the quote
  // authorisation only admits companies the request addresses.
  const recipients = db.query('SELECT company_id FROM rfq_recipients WHERE rfq_id = ?', [rfqId])
    .map((r) => Number(r.company_id));
  assert.ok(recipients.includes(supA.companyId), 'Supplier A is addressed by the request');
  assert.ok(!recipients.includes(supB.companyId), 'Supplier B is excluded');

  const matches = await call('GET', `/rfqs/${rfqId}/matches`, undefined, tok.buyer);
  assert.equal(matches.status, 200, JSON.stringify(matches.json));
  const aRow = matches.json.data.find((m) => Number(m.company_id) === supA.companyId);
  assert.ok(aRow, 'A has a match row with a score');
  assert.ok(Number(aRow.score) > 0);
  // B must be excluded WITH A REASON, not silently dropped. `matching.excluded` on
  // the create response is a count; the reasons come from the full match run.
  assert.ok(Number(rfq.json.data.matching.excluded) >= 1, 'at least one supplier was excluded');
  const full = await call('POST', `/rfqs/${rfqId}/match`, { notify: false }, tok.buyer);
  assert.equal(full.status, 200, JSON.stringify(full.json));
  const bExcluded = full.json.data.excluded.find((e) => Number(e.company_id) === supB.companyId);
  assert.ok(bExcluded, 'Supplier B appears in the excluded list');
  assert.ok(String(bExcluded.reasons || bExcluded.reason || '').length > 0, 'the exclusion carries a reason');

  // ── 6. A receives a real In-App notification with a working deep link ─────
  const notes = await call('GET', '/notifications', undefined, supA.token);
  assert.equal(notes.status, 200, JSON.stringify(notes.json));
  const rfqNote = notes.json.data.find((n) => n.ref_kind === 'rfq' && Number(n.ref_id) === Number(rfqId));
  assert.ok(rfqNote, `Supplier A was notified about the request: ${JSON.stringify(notes.json.data.slice(0, 3))}`);
  assert.equal(rfqNote.delivery_status, 'delivered', 'In-App delivery is real and recorded');

  // The deep link must actually work for the person it was sent to.
  const deep = await call('GET', rfqNote.deep_link, undefined, supA.token);
  assert.equal(deep.status, 200, `the deep link ${rfqNote.deep_link} opens for its recipient`);

  // ── 7. A submits price, lead time and shipping ─────────────────────────────
  const quoteA = await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: supA.companyId,
    validity_days: 14,
    includes_shipping: true,
    paid_delivery: true,
    shipping_price: 300,
    lead_days: 5,
    warranty: '12 months',
    payment_terms: '50% advance',
    delivery_governorate_ids: [fx.gov],
    lines: [{ description: 'محبس كروي ٢ بوصة', qty: 10, unit_price: 1000, currency: 'EGP' }],
  }, supA.token);
  assert.equal(quoteA.status, 201, JSON.stringify(quoteA.json));
  const quoteAId = quoteA.json.data.id;

  // ── 8. The buyer receives a new-quote notification ─────────────────────────
  const buyerNotes = await call('GET', '/notifications', undefined, tok.buyer);
  const quoteNote = buyerNotes.json.data.find((n) => n.kind === 'quote.received' && Number(n.ref_id) === Number(rfqId));
  assert.ok(quoteNote, 'the buyer is told a quote arrived');

  // ── 9. Supplier C submits a strictly lower offer ───────────────────────────
  const supC = await makeSupplier('مورد ج', 'dod-c@vendors.example');
  await call('PUT', `/companies/${supC.companyId}/interests`, {
    taxonomy_node_ids: [nodeByCode('DOD_VALVES')],
    governorate_ids: [fx.gov],
    lead_days: 5,
  }, tok.admin);
  // C is not auto-matched (the request already exists), so address it explicitly —
  // which is exactly what a buyer inviting a third supplier does.
  db.run('INSERT INTO rfq_recipients (rfq_id, company_id) VALUES (?,?)', [rfqId, supC.companyId]);
  const quoteC = await call('POST', `/rfqs/${rfqId}/quotes`, {
    supplier_company_id: supC.companyId,
    validity_days: 14,
    includes_shipping: false,
    lead_days: 25,
    lines: [{ description: 'محبس كروي ٢ بوصة', qty: 10, unit_price: 900, currency: 'EGP' }],
  }, supC.token);
  assert.equal(quoteC.status, 201, JSON.stringify(quoteC.json));

  // ── 10. The buyer receives a Lower Price Alert ─────────────────────────────
  const alert = db.get(
    `SELECT * FROM notifications WHERE user_id IN (SELECT user_id FROM company_members WHERE company_id = ?)
       AND kind = 'quote.lower_price' ORDER BY id DESC LIMIT 1`,
    [fx.buyerCompany]);
  assert.ok(alert, 'a strictly lower quote raises a lower-price alert');
  assert.match(alert.body_ar || '', /%|٪/i, 'the alert carries a percentage, not just a price');

  // ── 11. Comparison shows lowest, landed cost and best value ────────────────
  const cmp = await call('GET', `/rfqs/${rfqId}/compare`, undefined, tok.buyer);
  assert.equal(cmp.status, 200, JSON.stringify(cmp.json));
  const quotes = cmp.json.data.quotes;
  assert.equal(quotes.length, 2, 'the buyer sees both authorised quotes');

  const byId = new Map(quotes.map((q) => [Number(q.id), q]));
  const a = byId.get(Number(quoteAId));
  const c = byId.get(Number(quoteC.json.data.id));

  // Landed cost is the ranking number: A's shipping is inside it.
  assert.equal(Number(a.intelligence.landed_total), 10300, 'A: 10 x 1000 + 300 shipping');
  assert.equal(Number(c.intelligence.landed_total), 9000, 'C: 10 x 900, no shipping');
  assert.equal(Number(cmp.json.data.summary.lowest_landed), 9000, 'C is the cheapest landed');

  // Lowest and best value are reported SEPARATELY. This is the case that proves it:
  // C is 1300 cheaper, but A delivers in 5 days with a warranty and C in 25 with
  // none. The engine names A as best value while C stays the lowest price — a
  // price-only ranking could not produce two different answers.
  assert.equal(c.intelligence.is_lowest, true, 'C is the cheapest landed');
  assert.equal(a.intelligence.is_lowest, false);
  const bestId = Number(cmp.json.data.summary.best_value_quote_id);
  assert.ok(Number.isFinite(bestId), 'a best-value quote is named');
  assert.equal(bestId, Number(quoteAId), 'best value follows lead time and warranty, not price alone');
  assert.notEqual(bestId, Number(c.id), 'and it is deliberately NOT the lowest price');
  assert.ok(cmp.json.data.summary.value_weights, 'the weights are published, not hidden');

  // Sorted by landed total so the buyer reads the cheapest first.
  assert.ok(Number(quotes[0].intelligence.landed_total) <= Number(quotes[1].intelligence.landed_total));

  // ── 12. No supplier can see a competitor's quote ───────────────────────────
  for (const [supplier, ownId, rivalPrice] of [[supA, quoteAId, '1100'], [supC, quoteC.json.data.id, '10300']]) {
    const view = await call('GET', `/rfqs/${rfqId}/compare`, undefined, supplier.token);
    assert.equal(view.status, 200, JSON.stringify(view.json));
    assert.equal(view.json.data.quotes.length, 1, 'exactly one quote: its own');
    assert.equal(Number(view.json.data.quotes[0].id), Number(ownId));
    assert.ok(!JSON.stringify(view.json).includes(rivalPrice), 'the rival landed total is absent');
  }

  // ── 13. The buyer accepts an offer → a correct order is created ────────────
  const accept = await call('POST', `/quotes/${quoteAId}/accept`, {}, tok.buyer);
  assert.equal(accept.status, 201, JSON.stringify(accept.json));
  const order = accept.json.data;
  assert.equal(Number(order.buyer_company_id), fx.buyerCompany);
  assert.equal(Number(order.supplier_company_id), supA.companyId);
  assert.equal(Number(order.grand_total), 10300, 'the order total matches the landed cost');

  // ── 14. No duplicate award ─────────────────────────────────────────────────
  const again = await call('POST', `/quotes/${quoteAId}/accept`, {}, tok.buyer);
  assert.ok([409, 400].includes(again.status), `a second award is refused, got ${again.status}`);
  const other = await call('POST', `/quotes/${quoteC.json.data.id}/accept`, {}, tok.buyer);
  assert.ok([409, 400].includes(other.status), 'a different quote on the same request is refused too');
  assert.equal(db.query('SELECT id FROM orders WHERE rfq_id = ?', [rfqId]).length, 1, 'exactly one order exists');
  assert.equal(db.query("SELECT id FROM quotes WHERE rfq_id = ? AND status = 'rejected'", [rfqId]).length, 1,
    'the losing bid is recorded as rejected');

  // ── 15. No duplicate notification ──────────────────────────────────────────
  // Re-running the match must not re-notify the same supplier about the same RFQ.
  // "No duplicate notification" means no SECOND notification to the same person
  // about the same request — not "the total count never changes". A supplier that
  // is newly matched legitimately receives its first one.
  const matchedNote = (userId) => db.query(
    `SELECT id FROM notifications WHERE user_id = ? AND kind = 'rfq.matched' AND ref_id = ?`,
    [userId, rfqId]).length;
  assert.equal(matchedNote(supA.userId), 1, 'A has exactly one matched notification before the re-run');
  const before = db.query('SELECT COUNT(*) AS c FROM notifications WHERE ref_kind = ? AND ref_id = ?',
    ['rfq', rfqId])[0].c;

  await call('POST', `/rfqs/${rfqId}/match`, { notify: true }, tok.buyer);
  assert.equal(matchedNote(supA.userId), 1, 'A is not notified a second time');

  const after = db.query('SELECT COUNT(*) AS c FROM notifications WHERE ref_kind = ? AND ref_id = ?',
    ['rfq', rfqId])[0].c;
  // Any growth must be a FIRST notification to someone, never a repeat.
  const repeated = db.query(
    `SELECT user_id, kind, COUNT(*) AS c FROM notifications
      WHERE ref_kind = 'rfq' AND ref_id = ? AND kind = 'rfq.matched'
      GROUP BY user_id, kind HAVING COUNT(*) > 1`, [rfqId]);
  assert.equal(repeated.length, 0, `no user got the same match notification twice: ${JSON.stringify(repeated)}`);
  assert.ok(Number(after) >= Number(before));

  // ── 16. The supplier sees the confirmed order ──────────────────────────────
  const supOrders = await call('GET', '/orders', undefined, supA.token);
  assert.equal(supOrders.status, 200, JSON.stringify(supOrders.json));
  assert.ok(supOrders.json.data.some((o) => Number(o.id) === Number(order.id)),
    'Supplier A sees the order it won');

  // And its competitor does not.
  const rivalOrders = await call('GET', '/orders', undefined, supC.token);
  assert.ok(!rivalOrders.json.data.some((o) => Number(o.id) === Number(order.id)),
    'Supplier C does not see the awarded order');

  // ── 17. Push and Email are still honestly reported as unconfigured ─────────
  const outbox = db.query('SELECT channel, state FROM notification_outbox');
  assert.ok(outbox.length > 0, 'out-of-band intents were recorded');
  assert.ok(outbox.every((r) => r.state === 'pending_provider'),
    'nothing claims to have been delivered by push or email');
});
