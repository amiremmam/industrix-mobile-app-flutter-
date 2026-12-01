'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Phase 2 + 3 — Supplier Interest Profile and the Matching Engine.
//
// The tests that matter most are the exclusion ones: a supplier that must NOT be
// matched is a stronger statement than one that is. Each exclusion test names the
// gate it is proving, so a failure points at a rule rather than at "scores moved".
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-match-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'm.db');
process.env.JWT_SECRET = 'matching-secret-0123456789abcdefgh';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
delete process.env.DATABASE_URL;
delete process.env.PGLITE;

let server; let base; let db; let matching; let interests;
const tok = {};
// Fixtures created in `before`, referenced by tests.
const fx = {};
const NODE = { get pumps() { return nodeByCode('PUMPS'); }, get centrifugal() { return nodeByCode('CENTRIFUGAL'); }, get cement() { return nodeByCode('CEMENT'); } };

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

/** Resolve a fixture taxonomy node by its code, not by a captured id.
 *  This test file's `before` runs once, but the shared template seed runs too and
 *  resets ids; a captured integer silently pointed at an unrelated category. */
function nodeByCode(code) {
  const row = db.get('SELECT id FROM taxonomy_nodes WHERE code = ?', [code]);
  assert.ok(row, `fixture taxonomy node ${code} is missing`);
  return Number(row.id);
}

function makeCompany(name, type, governorateId) {
  const { id } = db.run(
    'INSERT INTO companies (name_ar, type, governorate_id, verification_status, status) VALUES (?,?,?,?,?)',
    [name, type, governorateId, 'verified', 'active'],
  );
  return id;
}

function addMember(companyId, userId, role = 'owner') {
  db.run('INSERT INTO company_members (company_id, user_id, role_in_company) VALUES (?,?,?)', [companyId, userId, role]);
}

before(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  matching = require('../src/matching');
  interests = require('../src/supplier_interest');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  for (const [key, identifier, password] of [
    ['supplier', 'supplier@demo.local', 'Supplier123!'],
    ['admin', 'admin@industrix.local', 'Admin123!'],
    ['factory', 'factory@demo.local', 'Factory123!'],
    ['installer', 'installer@demo.local', 'Install123!'],
    ['logistics', 'logistics@demo.local', 'Logistics123!'],
  ]) {
    const r = await call('POST', '/auth/login', { identifier, password });
    assert.equal(r.status, 200, `login ${key}: ${JSON.stringify(r.json)}`);
    tok[key] = r.json.data.accessToken;
  }

  // Taxonomy: a two-level tree so ancestor matching can be proven.
  const scheme = db.get('SELECT id FROM taxonomy_schemes ORDER BY id LIMIT 1');
  const parent = db.run('INSERT INTO taxonomy_nodes (scheme_id, code, level, name_ar, name_en) VALUES (?,?,?,?,?)',
    [scheme.id, 'PUMPS', 1, 'مضخات', 'Pumps']).id;
  const child = db.run('INSERT INTO taxonomy_nodes (scheme_id, parent_id, code, level, name_ar, name_en) VALUES (?,?,?,?,?,?)',
    [scheme.id, parent, 'CENTRIFUGAL', 2, 'مضخات طرد مركزي', 'Centrifugal pumps']).id;
  const other = db.run('INSERT INTO taxonomy_nodes (scheme_id, code, level, name_ar, name_en) VALUES (?,?,?,?,?)',
    [scheme.id, 'CEMENT', 1, 'أسمنت', 'Cement']).id;
  // The ids are asserted here once; everything downstream resolves by code so a
  // seed re-run cannot silently repoint them.
  assert.ok(parent && child && other, 'fixture taxonomy nodes were created');

  const govCairo = db.get("SELECT id FROM governorates WHERE name_en LIKE '%Cairo%' OR name_ar LIKE '%قاهرة%' LIMIT 1");
  const govAlex = db.get("SELECT id FROM governorates WHERE name_en LIKE '%Alex%' LIMIT 1");
  fx.cairo = govCairo ? Number(govCairo.id) : Number(db.get('SELECT id FROM governorates ORDER BY id LIMIT 1').id);
  fx.alex = govAlex ? Number(govAlex.id) : Number(db.get('SELECT id FROM governorates ORDER BY id DESC LIMIT 1').id);

  // Three supplier companies with distinct profiles.
  const supplierCompany = Number(db.get("SELECT cm.company_id FROM company_members cm JOIN users u ON u.id=cm.user_id WHERE u.email='supplier@demo.local'").company_id);
  fx.supplierCompany = supplierCompany;

  fx.matchCo = makeCompany('مورد مضخات', 'supplier', fx.cairo);
  fx.cementCo = makeCompany('مورد أسمنت', 'supplier', fx.cairo);
  fx.farCo = makeCompany('مورد الإسكندرية', 'supplier', fx.alex);

  // A user for each so they are real companies with members.
  for (const [name, companyId] of [['match', fx.matchCo], ['cement', fx.cementCo], ['far', fx.farCo]]) {
    const { id } = db.run('INSERT INTO users (email, password_hash, full_name) VALUES (?,?,?)',
      [`${name}co@example.com`, 'firebase-managed', `${name} owner`]);
    addMember(companyId, id);
    fx[`${name}User`] = id;
  }
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ── Weight integrity ────────────────────────────────────────────────────────
test('matching: the weights sum to 100, so a score is a percentage', () => {
  const sum = Object.values(matching.WEIGHTS).reduce((a, b) => a + b, 0);
  assert.equal(sum, 100, `weights sum to ${sum}, not 100: ${JSON.stringify(matching.WEIGHTS)}`);
});

// ── Interest profile CRUD + isolation ───────────────────────────────────────
test('interests: a supplier saves its own profile and reads it back', async () => {
  const r = await call('PUT', `/companies/${fx.supplierCompany}/interests`, {
    taxonomy_node_ids: [NODE.pumps],
    governorate_ids: [fx.cairo],
    lead_days: 7,
    min_qty: 1,
    max_qty: 500,
    provides_shipping: true,
    provides_installation: false,
    brands: 'Grundfos, Lowara',
    availability: 'available',
  }, tok.supplier);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const d = r.json.data;
  assert.deepEqual(d.taxonomy_nodes, [NODE.pumps]);
  assert.deepEqual(d.governorate_ids, [fx.cairo]);
  assert.equal(d.profile.lead_days, 7);
  assert.equal(d.profile.provides_shipping, 1);
  assert.equal(d.completeness.usable, true, 'a profile with taxonomy + geography is usable');

  const read = await call('GET', `/companies/${fx.supplierCompany}/interests`, undefined, tok.supplier);
  assert.equal(read.status, 200);
  assert.equal(read.json.data.profile.lead_days, 7);
});

test('interests: another company cannot edit or read your profile', async () => {
  // factory user is a member of a different company entirely.
  const edit = await call('PUT', `/companies/${fx.supplierCompany}/interests`, { lead_days: 99 }, tok.factory);
  assert.equal(edit.status, 404, 'a foreign company gets 404, not 403, so ids cannot be probed');

  const read = await call('GET', `/companies/${fx.supplierCompany}/interests`, undefined, tok.factory);
  assert.equal(read.status, 404);
});

test('interests: a non-owner member may read but not edit', async () => {
  // Add the factory's user as a plain member of the supplier company.
  const factoryUser = Number(db.get("SELECT id FROM users WHERE email='factory@demo.local'").id);
  db.run("INSERT INTO company_members (company_id, user_id, role_in_company) VALUES (?,?,'member')",
    [fx.supplierCompany, factoryUser]);

  const read = await call('GET', `/companies/${fx.supplierCompany}/interests`, undefined, tok.factory);
  assert.equal(read.status, 200, 'a member may read');

  const edit = await call('PATCH', `/companies/${fx.supplierCompany}/interests`, { lead_days: 3 }, tok.factory);
  assert.equal(edit.status, 403, 'membership alone may not commit the company');
  assert.match(edit.json.error.message, /owner/);
});

test('interests: a category cannot be both wanted and refused', async () => {
  const r = await call('PUT', `/companies/${fx.supplierCompany}/interests`, {
    taxonomy_node_ids: [NODE.pumps], governorate_ids: [fx.cairo], opt_out_node_ids: [NODE.pumps],
  }, tok.supplier);
  assert.equal(r.status, 409, JSON.stringify(r.json));
});

test('interests: validation rejects unknown ids instead of half-writing', async () => {
  const before = await call('GET', `/companies/${fx.supplierCompany}/interests`, undefined, tok.supplier);
  const r = await call('PUT', `/companies/${fx.supplierCompany}/interests`, {
    taxonomy_node_ids: [NODE.pumps, 999999], governorate_ids: [fx.cairo],
  }, tok.supplier);
  assert.equal(r.status, 400);
  const after = await call('GET', `/companies/${fx.supplierCompany}/interests`, undefined, tok.supplier);
  assert.deepEqual(after.json.data.taxonomy_nodes, before.json.data.taxonomy_nodes,
    'a rejected update must not partially apply');
});

// ── The matcher, as a unit ──────────────────────────────────────────────────
test('matching: taxonomy scores exact > ancestor > unrelated, and never 0 for a real ancestor', () => {
  const exact = matching.taxonomyComponent(NODE.centrifugal, [NODE.centrifugal]);
  assert.equal(exact.ratio, 1, 'exact category is full marks');

  const ancestor = matching.taxonomyComponent(NODE.centrifugal, [NODE.pumps]);
  assert.equal(ancestor.ratio, 0.8, 'a supplier of the parent category covers the child at 80%');
  assert.match(ancestor.reason, /parent/);

  const descendant = matching.taxonomyComponent(NODE.pumps, [NODE.centrifugal]);
  assert.equal(descendant.ratio, 0.8, 'a supplier of a subtype covers the parent at 80%');

  const unrelated = matching.taxonomyComponent(NODE.centrifugal, [NODE.cement]);
  assert.equal(unrelated.ratio, 0, 'an unrelated category scores nothing');

  const none = matching.taxonomyComponent(NODE.centrifugal, []);
  assert.equal(none.ratio, 0);
  assert.match(none.reason, /no taxonomy interest/);
});

test('matching: every score decomposes into components whose points add up', () => {
  const supplier = {
    company_id: 1, verification_status: 'verified',
    min_qty: 1, max_qty: 100, monthly_capacity: 50, availability: 'available',
    brands: 'grundfos', models: '', provides_shipping: 1, provides_installation: 0,
    provides_maintenance: 0, provides_consulting: 0,
  };
  const request = {
    taxonomy_node_id: NODE.centrifugal, brand_name: 'Grundfos', model: null,
    delivery_governorate_id: fx.cairo, qty: 10, services: ['shipping'],
  };
  const { score, reasons } = matching.scoreSupplier(request, supplier, [fx.cairo], [NODE.pumps]);
  const summed = reasons.reduce((s, r) => s + r.points, 0);
  assert.equal(Math.round(summed * 10) / 10, score, 'the reported score is the sum of its reasons');
  assert.equal(reasons.length, Object.keys(matching.WEIGHTS).length);
  for (const r of reasons) assert.ok(r.reason, `component ${r.component} must explain itself`);
});

// ── End-to-end matching through an RFQ ─────────────────────────────────────
function buildRfq() {
  const product = db.run(
    `INSERT INTO products (sku, name_ar, taxonomy_node_id, brand_id, status, review_status)
     VALUES (?,?,?,?, 'active', 'approved')`,
    [`PUMP-${Date.now()}${Math.random()}`, 'مضخة طرد مركزي', NODE.centrifugal, null],
  );
  const brand = db.get("SELECT id FROM brands WHERE name LIKE '%Grundfos%' LIMIT 1");
  if (brand) db.run('UPDATE products SET brand_id = ? WHERE id = ?', [brand.id, product.id]);
  const rfq = db.run(
    `INSERT INTO rfqs (buyer_company_id, type, title, delivery_governorate_id, status, matching_mode)
     VALUES (?, 'product', ?, ?, 'open', 'matched')`,
    [fx.supplierCompany, 'طلب مضخة', fx.cairo],
  );
  db.run('INSERT INTO rfq_items (rfq_id, product_id, description, qty) VALUES (?,?,?,?)',
    [rfq.id, product.id, 'مضخة', 10]);
  return { rfqId: Number(rfq.id), productId: Number(product.id) };
}

test('matching: a matching supplier is returned and a non-matching one is excluded', async () => {
  // Profile the two candidate companies.
  await call('PUT', `/companies/${fx.matchCo}/interests`, {
    taxonomy_node_ids: [NODE.pumps], governorate_ids: [fx.cairo], lead_days: 5,
  }, tok.admin);
  await call('PUT', `/companies/${fx.cementCo}/interests`, {
    taxonomy_node_ids: [NODE.cement], governorate_ids: [fx.cairo], lead_days: 5,
  }, tok.admin);

  const { rfqId } = buildRfq();
  const r = await call('POST', `/rfqs/${rfqId}/match`, {}, tok.supplier);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const matchedIds = r.json.data.matched.map((m) => m.company_id);
  const excludedIds = r.json.data.excluded.map((e) => e.company_id);

  assert.ok(matchedIds.includes(fx.matchCo), 'the pump supplier is matched');
  assert.ok(!matchedIds.includes(fx.cementCo), 'the cement supplier is not matched');
  assert.ok(excludedIds.includes(fx.cementCo), 'the cement supplier is recorded as excluded, with a reason');

  const cementExclusion = r.json.data.excluded.find((e) => e.company_id === fx.cementCo);
  assert.ok(cementExclusion.reason, 'the exclusion states why');
});

test('matching: an out-of-area supplier is excluded by the geographic policy', async () => {
  // farCo serves Alexandria only; the RFQ delivers to Cairo.
  await call('PUT', `/companies/${fx.farCo}/interests`, {
    taxonomy_node_ids: [NODE.pumps], governorate_ids: [fx.alex], lead_days: 5,
  }, tok.admin);
  const { rfqId } = buildRfq();
  const r = await call('POST', `/rfqs/${rfqId}/match`, {}, tok.supplier);
  const matchedIds = r.json.data.matched.map((m) => m.company_id);
  assert.ok(!matchedIds.includes(fx.farCo), 'out-of-area is excluded');

  // The unit-level check proves WHICH component did it.
  const geo = matching.geographyComponent(fx.cairo, [fx.alex]);
  assert.equal(geo.ratio, 0);
  assert.match(geo.reason, /does not deliver/);
});

test('matching: an opted-out supplier is excluded even with a perfect taxonomy match', async () => {
  // matchCo is a perfect fit, then opts out of the parent category.
  await call('PATCH', `/companies/${fx.matchCo}/interests`, {
    opt_out_node_ids: [NODE.pumps],
  }, tok.admin);

  const { rfqId } = buildRfq();
  const r = await call('POST', `/rfqs/${rfqId}/match`, {}, tok.supplier);
  const excluded = r.json.data.excluded.find((e) => e.company_id === fx.matchCo);
  assert.ok(excluded, 'the opted-out supplier is excluded');
  assert.match(excluded.reason, /opted out/);

  // An opt-out of the PARENT also refuses the child: that is what "no pumps" means.
  await call('PATCH', `/companies/${fx.matchCo}/interests`, { opt_out_node_ids: [NODE.pumps] }, tok.admin);
  const again = await call('POST', `/rfqs/${rfqId}/match`, {}, tok.supplier);
  assert.ok(!again.json.data.matched.map((m) => m.company_id).includes(fx.matchCo));

  // Restore for later tests.
  await call('PATCH', `/companies/${fx.matchCo}/interests`, { opt_out_node_ids: [] }, tok.admin);
});

test('matching: a supplier that disabled matched-request notifications is not notified', async () => {
  await call('PATCH', `/companies/${fx.matchCo}/interests`, {
    notifications: { matched_requests: false },
  }, tok.admin);

  const { rfqId } = buildRfq();
  const r = await call('POST', `/rfqs/${rfqId}/match`, { notify: true }, tok.supplier);
  const excluded = r.json.data.excluded.find((e) => e.company_id === fx.matchCo);
  assert.ok(excluded, 'the supplier is excluded from notification');
  assert.match(excluded.reason, /notifications/);

  const notified = db.query('SELECT * FROM notifications WHERE ref_id = ? AND ref_kind = ?', [rfqId, 'rfq']);
  assert.equal(notified.length, 0, 'no notification row was created for it');

  await call('PATCH', `/companies/${fx.matchCo}/interests`, { notifications: { matched_requests: true } }, tok.admin);
});

test('matching: a matched supplier receives one in-app notification with a working deep link', async () => {
  const { rfqId } = buildRfq();
  const r = await call('POST', `/rfqs/${rfqId}/match`, { notify: true }, tok.supplier);
  assert.equal(r.status, 200);
  assert.ok(r.json.data.notified > 0, 'at least one notification was created');

  const rows = db.query("SELECT * FROM notifications WHERE ref_kind='rfq' AND ref_id=? AND kind='rfq.matched'", [rfqId]);
  assert.ok(rows.length > 0);
  const row = rows[0];
  assert.equal(row.deep_link, `/rfqs/${rfqId}`, 'the deep link points at the request');
  assert.equal(row.delivery_status, 'delivered');
  assert.ok(row.dedupe_key);

  // Readable by ITS recipient through the API — the supplier company's member,
  // not the buyer who triggered the match. (The first version of this test asked
  // the buyer's own token, which proved nothing.)
  const recipientUserId = Number(db.get('SELECT user_id FROM company_members WHERE company_id = ? LIMIT 1',
    [row.company_id] || [0])?.user_id || 0);
  const owner = db.get('SELECT user_id FROM notifications WHERE id = ?', [row.id]);
  assert.ok(owner, 'the notification row exists');
  const token = require('jsonwebtoken').sign(
    { sub: owner.user_id, email: 'recipient@example.com' }, process.env.JWT_SECRET, { expiresIn: '15m' });
  const list = await call('GET', '/notifications', undefined, token);
  assert.equal(list.status, 200);
  assert.ok(list.json.data.some((n) => n.id === row.id), 'the recipient sees it in their own list');

  // And the buyer who ran the match does not see the supplier's notification.
  const buyerList = await call('GET', '/notifications', undefined, tok.supplier);
  assert.ok(!buyerList.json.data.some((n) => n.id === row.id), 'another account does not see it');
});

test('matching: re-running the match does not duplicate notifications', async () => {
  const { rfqId } = buildRfq();
  await call('POST', `/rfqs/${rfqId}/match`, { notify: true }, tok.supplier);
  const first = db.query("SELECT id FROM notifications WHERE ref_kind='rfq' AND ref_id=? AND kind='rfq.matched'", [rfqId]).length;

  const second = await call('POST', `/rfqs/${rfqId}/match`, { notify: true }, tok.supplier);
  assert.equal(second.json.data.notified, 0, 'the second run creates nothing');
  const after = db.query("SELECT id FROM notifications WHERE ref_kind='rfq' AND ref_id=? AND kind='rfq.matched'", [rfqId]).length;
  assert.equal(after, first, 'the notification count did not change');
});

test('matching: notifications are readable only by their own recipient', async () => {
  const { rfqId } = buildRfq();
  await call('POST', `/rfqs/${rfqId}/match`, { notify: true }, tok.supplier);

  const ownerRow = db.get("SELECT user_id, id FROM notifications WHERE ref_kind='rfq' AND ref_id=?", [rfqId]);
  assert.ok(ownerRow);

  // Another user's list must not contain it.
  const other = await call('GET', '/notifications', undefined, tok.installer);
  assert.ok(!other.json.data.some((n) => n.id === ownerRow.id), 'a foreign notification is not listed');

  // And marking it read as someone else changes nothing.
  await call('PATCH', `/notifications/${ownerRow.id}/read`, {}, tok.installer);
  assert.equal(db.get('SELECT is_read FROM notifications WHERE id = ?', [ownerRow.id]).is_read, 0,
    'a foreign user cannot mark it read');
});

test('matching: a supplier can see its own match row but never a competitor identity', async () => {
  const { rfqId } = buildRfq();
  await call('POST', `/rfqs/${rfqId}/match`, {}, tok.supplier);

  // supplier's own company is the BUYER here, so it sees the full list…
  const asBuyer = await call('GET', `/rfqs/${rfqId}/matches`, undefined, tok.supplier);
  assert.equal(asBuyer.status, 200);
  assert.ok(Array.isArray(asBuyer.json.data));
  assert.ok(asBuyer.json.data.length > 0);

  // …while a matched supplier sees only itself.
  const matchedCompany = asBuyer.json.data.find((m) => m.status === 'matched');
  assert.ok(matchedCompany);
  const memberUser = db.get('SELECT user_id FROM company_members WHERE company_id = ?', [matchedCompany.company_id]);
  if (memberUser) {
    const token = require('jsonwebtoken').sign(
      { sub: memberUser.user_id, email: 'member@example.com' },
      process.env.JWT_SECRET, { expiresIn: '15m' },
    );
    const asSupplier = await call('GET', `/rfqs/${rfqId}/matches`, undefined, token);
    assert.equal(asSupplier.status, 200, JSON.stringify(asSupplier.json));
    assert.equal(asSupplier.json.self_only, true, 'the response is marked as self-only');
    for (const row of asSupplier.json.data) {
      assert.equal(row.company_id, matchedCompany.company_id, 'only its own row');
    }
    assert.ok(!JSON.stringify(asSupplier.json.data).includes('reasons_json') ||
      asSupplier.json.data.every((r) => r.company_id === matchedCompany.company_id));
  }
});

test('matching: a supplier cannot trigger a match on a buyer request', async () => {
  const { rfqId } = buildRfq();
  // installer's company is neither buyer nor admin.
  const r = await call('POST', `/rfqs/${rfqId}/match`, {}, tok.installer);
  assert.equal(r.status, 404, 'a non-buyer cannot make the platform hunt for suppliers');
});

test('matching: the preview has no side effects', async () => {
  const before = db.query('SELECT COUNT(*) AS c FROM rfq_matches')[0].c;
  const r = await call('GET', `/companies/${fx.supplierCompany}/interests/preview?taxonomy_node_id=${NODE.centrifugal}&governorate_id=${fx.cairo}`, undefined, tok.supplier);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(Array.isArray(r.json.data.candidates));
  assert.ok(r.json.data.weights, 'the preview explains the weights');
  const after = db.query('SELECT COUNT(*) AS c FROM rfq_matches')[0].c;
  assert.equal(after, before, 'a preview must not persist anything');
});

test('matching: push and email are reported as not configured, never as delivered', async () => {
  const n = require('../src/notifications');
  assert.equal(n.CHANNELS.in_app.enabled, true);
  assert.equal(n.CHANNELS.push.enabled, false);
  assert.equal(n.CHANNELS.email.enabled, false);
  assert.match(n.CHANNELS.push.reason, /credential/);

  const { rfqId } = buildRfq();
  await call('POST', `/rfqs/${rfqId}/match`, { notify: true }, tok.supplier);
  const outbox = db.query('SELECT channel, state FROM notification_outbox ORDER BY id DESC LIMIT 10');
  if (outbox.length) {
    for (const row of outbox) {
      assert.notEqual(row.state, 'delivered', `${row.channel} must not be marked delivered`);
      assert.equal(row.state, 'pending_provider');
    }
  }
});

test('interests: partial updates validate merged state and support clearing nullable fields', async () => {
  const url = `/companies/${fx.supplierCompany}/interests`;
  const seed = await call('PATCH', url, { taxonomy_node_ids: [NODE.pumps], opt_out_node_ids: [], min_qty: 1, max_qty: 500 }, tok.supplier);
  assert.equal(seed.status, 200, JSON.stringify(seed.json));
  const badRange = await call('PATCH', url, { min_qty: 501 }, tok.supplier);
  assert.equal(badRange.status, 400, JSON.stringify(badRange.json));
  const cleared = await call('PATCH', url, { max_qty: null }, tok.supplier);
  assert.equal(cleared.status, 200, JSON.stringify(cleared.json));
  assert.equal(cleared.json.data.profile.max_qty, null);
  assert.deepEqual(cleared.json.data.taxonomy_nodes, [NODE.pumps]);
});

test('interests: stale concurrent edits conflict instead of replacing the newer selection', async () => {
  const url = `/companies/${fx.supplierCompany}/interests`;
  const setup = await call('PATCH', url, { governorate_ids: [] }, tok.supplier);
  assert.equal(setup.status, 200);
  const a = await call('GET', url, undefined, tok.supplier);
  const b = await call('GET', url, undefined, tok.supplier);
  assert.match(a.json.data.snapshot, /^[0-9a-f]{64}$/);
  assert.equal(a.json.data.snapshot, b.json.data.snapshot);
  const first = await call('PATCH', url, { expected_snapshot: a.json.data.snapshot, governorate_ids: [fx.cairo] }, tok.supplier);
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const stale = await call('PATCH', url, { expected_snapshot: b.json.data.snapshot, governorate_ids: [] }, tok.supplier);
  assert.equal(stale.status, 409, JSON.stringify(stale.json));
  assert.equal(stale.json.error.code, 'INTERESTS_STALE');
  const current = await call('GET', url, undefined, tok.supplier);
  assert.deepEqual(current.json.data.governorate_ids, [fx.cairo]);
  assert.notEqual(current.json.data.snapshot, b.json.data.snapshot);
  // Service provider coverage shares the same table and invalidates the snapshot.
  const provider = await call('POST', '/providers/me', { company_id: Number(fx.supplierCompany), capability: 'installation', governorate_ids: [], expected_snapshot: current.json.data.snapshot }, tok.supplier);
  assert.equal(provider.status, 201, JSON.stringify(provider.json));
  const sharedStale = await call('PATCH', url, { expected_snapshot: current.json.data.snapshot, governorate_ids: [fx.cairo] }, tok.supplier);
  assert.equal(sharedStale.status, 409, JSON.stringify(sharedStale.json));
  assert.equal(sharedStale.json.error.code, 'INTERESTS_STALE');
});

test('interest writes and provider coverage require a current snapshot even for legacy clients', async () => {
  const url = `/companies/${fx.supplierCompany}/interests`;
  const send = async (method, route, body, token) => {
    const res = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  for (const method of ['PATCH', 'PUT']) {
    const r = await send(method, url, { governorate_ids: [] }, tok.supplier);
    assert.equal(r.status, 428, JSON.stringify(r.json));
    assert.equal(r.json.error.code, 'INTERESTS_PRECONDITION_REQUIRED');
  }
  const missing = await send('POST', '/providers/me', { company_id: Number(fx.supplierCompany), capability: 'installation', governorate_ids: [] }, tok.supplier);
  assert.equal(missing.status, 428, JSON.stringify(missing.json));
  const read = await call('GET', url, undefined, tok.supplier);
  const version = read.json.data.snapshot;
  const provider = await send('POST', '/providers/me', { company_id: Number(fx.supplierCompany), capability: 'installation', governorate_ids: [fx.cairo], expected_snapshot: version }, tok.supplier);
  assert.equal(provider.status, 201, JSON.stringify(provider.json));
  const stale = await send('POST', '/providers/me', { company_id: Number(fx.supplierCompany), capability: 'installation', governorate_ids: [], expected_snapshot: version }, tok.supplier);
  assert.equal(stale.status, 409, JSON.stringify(stale.json));
  assert.equal(stale.json.error.code, 'INTERESTS_STALE');
});
