'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Phase 1 — Master Product: review lifecycle, specs, variants, relations.
//
// The behaviour that matters most here is a security one: POST /products used to
// accept `status` from the request body, so a holder of products.manage could
// publish straight to the public catalog with no review. These tests pin the new
// rule — publication is a consequence of an approval decision.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-mp-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'mp.db');
process.env.JWT_SECRET = 'master-product-secret-0123456789abcd';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
delete process.env.DATABASE_URL;
delete process.env.PGLITE;

let server; let base; let db; let mp;

const tokens = {};

before(async () => {
  require('../db/migrate.js');
  const { runSeed } = require('../db/seed.js');
  await runSeed();
  db = require('../src/db');
  mp = require('../src/master_products');
  const app = require('../src/app');
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  for (const [key, identifier, password] of [
    ['admin', 'admin@industrix.local', 'Admin123!'],
    ['supplier', 'supplier@demo.local', 'Supplier123!'],
    ['factory', 'factory@demo.local', 'Factory123!'],
  ]) {
    const r = await fetch(`${base}/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });
    const j = await r.json();
    assert.equal(r.status, 200, `login ${key}: ${JSON.stringify(j)}`);
    tokens[key] = j.data.accessToken;
  }
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* already closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function call(method, p, body, token) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty body */ }
  return { status: res.status, json };
}

let skuSeq = 0;
function productBody(overrides = {}) {
  skuSeq += 1;
  const node = db.get("SELECT id FROM taxonomy_nodes WHERE level = 1 ORDER BY id LIMIT 1");
  return {
    sku: `MP-TEST-${skuSeq}`,
    name_ar: `منتج اختبار ${skuSeq}`,
    name_en: `Test product ${skuSeq}`,
    taxonomy_node_id: node.id,
    ...overrides,
  };
}

test('master product: a client cannot publish by setting status in the body', async () => {
  // The old shape of the attack: ask for status 'active' at creation.
  const r = await call('POST', '/products', { ...productBody(), status: 'active' }, tokens.admin);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  // zod strips the unknown key, and creation is draft-only regardless.
  assert.equal(r.json.data.status, 'draft', 'creation must not publish');
  assert.equal(r.json.data.review_status, 'draft');

  // And the review state cannot be forced either.
  const forced = await call('POST', '/products', { ...productBody(), review_status: 'approved' }, tokens.admin);
  assert.equal(forced.json.data.review_status, 'draft');
});

test('master product: a created product is invisible in the public catalog until approved', async () => {
  const created = await call('POST', '/products', productBody(), tokens.admin);
  const id = created.json.data.id;

  const listed = await call('GET', '/products?limit=100');
  const ids = listed.json.data.map((p) => p.id);
  assert.ok(!ids.includes(id), 'a draft must not appear in the public catalog');

  await call('POST', `/products/${id}/submit`, {}, tokens.admin);
  const stillHidden = await call('GET', '/products?limit=100');
  assert.ok(!stillHidden.json.data.map((p) => p.id).includes(id), 'under review is still not published');

  const approved = await call('POST', `/products/${id}/review`, { decision: 'approve' }, tokens.admin);
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  assert.equal(approved.json.data.status, 'active');

  const nowVisible = await call('GET', '/products?limit=100');
  assert.ok(nowVisible.json.data.map((p) => p.id).includes(id), 'approved products are published');
});

test('master product: the review state machine refuses an illegal jump', async () => {
  const created = await call('POST', '/products', productBody(), tokens.admin);
  const id = created.json.data.id;
  // draft -> approved directly is not a legal transition; review must happen first.
  const jump = await call('POST', `/products/${id}/review`, { decision: 'approve' }, tokens.admin);
  assert.equal(jump.status, 409, JSON.stringify(jump.json));
  assert.match(jump.json.error.message, /review/);
});

test('master product: a rejection needs a reason and is recorded', async () => {
  const created = await call('POST', '/products', productBody(), tokens.admin);
  const id = created.json.data.id;
  await call('POST', `/products/${id}/submit`, {}, tokens.admin);

  const noReason = await call('POST', `/products/${id}/review`, { decision: 'reject' }, tokens.admin);
  assert.equal(noReason.status, 400, 'a rejection without a reason is refused');

  const rejected = await call('POST', `/products/${id}/review`, { decision: 'reject', note: 'specs incomplete' }, tokens.admin);
  assert.equal(rejected.status, 200);
  assert.equal(rejected.json.data.review_status, 'rejected');
  assert.equal(rejected.json.data.review_note, 'specs incomplete');
  assert.equal(rejected.json.data.status, 'draft', 'a rejected product is not published');

  const auditRow = db.get("SELECT * FROM audit_logs WHERE action = 'product.reject' AND entity_id = ?", [id]);
  assert.ok(auditRow, 'the rejection is audited');
});

test('master product: a reviewer cannot approve their own product', async () => {
  const created = await call('POST', '/products', productBody(), tokens.admin);
  const id = created.json.data.id;
  await call('POST', `/products/${id}/submit`, {}, tokens.admin);
  // admin holds products.review and created the row, so self-approval is refused…
  // except for super_admin, which is the documented exemption. Assert the rule
  // directly against the guard with a staff-level reviewer instead.
  const staff = db.get("SELECT id FROM users WHERE email = 'factory@demo.local'");
  db.run("INSERT OR IGNORE INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE key = 'staff'", [staff.id]);
  db.run("UPDATE products SET created_by = ? WHERE id = ?", [staff.id, id]);

  const selfApprove = await call('POST', `/products/${id}/review`, { decision: 'approve' }, tokens.factory);
  assert.equal(selfApprove.status, 403, JSON.stringify(selfApprove.json));
  assert.match(selfApprove.json.error.message, /created/);

  // A different reviewer may approve it.
  const other = await call('POST', `/products/${id}/review`, { decision: 'approve' }, tokens.admin);
  assert.equal(other.status, 200, JSON.stringify(other.json));
});

test('master product: mandatory specifications block approval, and are checked at approval not at create', async () => {
  const node = db.get('SELECT id FROM taxonomy_nodes WHERE level = 1 ORDER BY id LIMIT 1');
  const scheme = db.get('SELECT id FROM taxonomy_schemes ORDER BY id LIMIT 1');
  db.run(`INSERT INTO attribute_definitions (scheme_id, taxonomy_node_id, key, label_ar, label_en, data_type, is_required)
          VALUES (?,?,?,?,?,?,1)`, [scheme.id, node.id, 'voltage_mp', 'الجهد', 'Voltage', 'number']);

  const created = await call('POST', '/products', productBody(), tokens.admin);
  const id = created.json.data.id;
  // Incomplete drafts are explicitly allowed.
  assert.equal(created.status, 201);
  await call('POST', `/products/${id}/submit`, {}, tokens.admin);

  const blocked = await call('POST', `/products/${id}/review`, { decision: 'approve' }, tokens.admin);
  assert.equal(blocked.status, 409, JSON.stringify(blocked.json));
  assert.match(blocked.json.error.message, /voltage_mp/);

  // Supplying the spec unblocks it.
  const attr = db.get("SELECT id FROM attribute_definitions WHERE key = 'voltage_mp'");
  const patched = await call('PATCH', `/products/${id}`, { specifications: { [attr.id]: 380 } }, tokens.admin);
  assert.equal(patched.status, 200, JSON.stringify(patched.json));
  const ok = await call('POST', `/products/${id}/review`, { decision: 'approve' }, tokens.admin);
  assert.equal(ok.status, 200, JSON.stringify(ok.json));

  // Remove the required attribute again: it belongs to the fixture node every
  // later test uses, and a leaked required spec silently breaks their approvals.
  // (This bit me once: tests 8+ failed because approval was blocked by it.)
  db.run('DELETE FROM product_attribute_values WHERE attribute_id = ?', [attr.id]);
  db.run('DELETE FROM attribute_definitions WHERE id = ?', [attr.id]);
});

test('master product: editing an approved product sends it back to review', async () => {
  const created = await call('POST', '/products', productBody(), tokens.admin);
  const id = created.json.data.id;
  await call('POST', `/products/${id}/submit`, {}, tokens.admin);
  await call('POST', `/products/${id}/review`, { decision: 'approve' }, tokens.admin);

  const edited = await call('PATCH', `/products/${id}`, { name_en: 'A materially different name' }, tokens.admin);
  assert.equal(edited.status, 200);
  assert.equal(edited.json.data.review_status, 'review', 'content changed, so the approval is void');
  assert.equal(edited.json.data.status, 'draft', 'and it leaves the public catalog');
});

test('master product: every change is recorded in the revision history', async () => {
  const created = await call('POST', '/products', productBody(), tokens.admin);
  const id = created.json.data.id;
  await call('POST', `/products/${id}/submit`, {}, tokens.admin);
  await call('POST', `/products/${id}/review`, { decision: 'approve' }, tokens.admin);
  await call('PATCH', `/products/${id}`, { manufacturer: 'Siemens' }, tokens.admin);

  const revs = await call('GET', `/products/${id}/revisions`, undefined, tokens.admin);
  assert.equal(revs.status, 200);
  const kinds = revs.json.data.map((r) => r.change_kind);
  assert.ok(kinds.includes('created'));
  assert.ok(kinds.includes('submitted'));
  assert.ok(kinds.includes('approved'));
  assert.ok(kinds.includes('edited'));
  // Revision numbers are dense and descending in the response.
  const numbers = revs.json.data.map((r) => r.revision_no);
  assert.deepEqual([...numbers].sort((a, b) => b - a), numbers);
  assert.equal(numbers.length, new Set(numbers).size, 'no duplicate revision numbers');
});

test('master product: variants and relations are created and listed', async () => {
  const a = await call('POST', '/products', productBody(), tokens.admin);
  const b = await call('POST', '/products', productBody(), tokens.admin);
  const id = a.json.data.id;

  const variant = await call('POST', `/products/${id}/variants`, { name_ar: 'نسخة 5 بار', model: 'X5-50' }, tokens.admin);
  assert.equal(variant.status, 201, JSON.stringify(variant.json));
  const variants = await call('GET', `/products/${id}/variants`);
  assert.equal(variants.json.data.length, 1);
  assert.equal(variants.json.data[0].model, 'X5-50');

  const rel = await call('POST', `/products/${id}/relations`, { related_product_id: b.json.data.id, relation: 'compatible' }, tokens.admin);
  assert.equal(rel.status, 201, JSON.stringify(rel.json));
  const rels = await call('GET', `/products/${id}/relations`);
  assert.equal(rels.json.data.length, 1);
  assert.equal(rels.json.data[0].relation, 'compatible');

  // Guards: no self-relation, no bogus relation kind, no duplicates.
  assert.equal((await call('POST', `/products/${id}/relations`, { related_product_id: id, relation: 'compatible' }, tokens.admin)).status, 400);
  assert.equal((await call('POST', `/products/${id}/relations`, { related_product_id: b.json.data.id, relation: 'nonsense' }, tokens.admin)).status, 400);
  assert.equal((await call('POST', `/products/${id}/relations`, { related_product_id: b.json.data.id, relation: 'compatible' }, tokens.admin)).status, 409);
});

test('master product: a supplier without products.manage cannot create or review', async () => {
  const created = await call('POST', '/products', productBody(), tokens.supplier);
  assert.equal(created.status, 403, JSON.stringify(created.json));

  const one = await call('POST', '/products', productBody(), tokens.admin);
  const id = one.json.data.id;
  await call('POST', `/products/${id}/submit`, {}, tokens.admin);
  const review = await call('POST', `/products/${id}/review`, { decision: 'approve' }, tokens.supplier);
  assert.equal(review.status, 403, 'products.manage does not confer approval authority');
});

test('master product: duplicate SKU is refused', async () => {
  const body = productBody();
  const first = await call('POST', '/products', body, tokens.admin);
  assert.equal(first.status, 201);
  const second = await call('POST', '/products', body, tokens.admin);
  assert.equal(second.status, 409, JSON.stringify(second.json));
});

test('master product: the review queue returns submitted products with their author', async () => {
  const created = await call('POST', '/products', productBody(), tokens.admin);
  const id = created.json.data.id;
  await call('POST', `/products/${id}/submit`, {}, tokens.admin);

  const queue = await call('GET', '/admin/products/review-queue?status=review&limit=100', undefined, tokens.admin);
  assert.equal(queue.status, 200);
  const row = queue.json.data.find((r) => r.id === id);
  assert.ok(row, 'the submitted product is in the review queue');
  assert.equal(row.review_status, 'review');
  assert.ok(row.author, 'the queue shows who submitted it');
  assert.ok(row.submitted_at);

  // A user without products.review cannot read the queue.
  const denied = await call('GET', '/admin/products/review-queue', undefined, tokens.supplier);
  assert.equal(denied.status, 403);
});
