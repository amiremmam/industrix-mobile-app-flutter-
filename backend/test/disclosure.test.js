'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('disclosure');
// ─────────────────────────────────────────────────────────────────────────────
// Anti-harvesting: disclosure budgets, keyset pagination, anonymised projections.
//
// The property under test is cumulative, not bursty: a single request is always
// cheap, so none of these limits fire on normal use. What must fail is the patient
// walk — many small, individually-innocent requests that together dump a table.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-disc-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'd.db');
process.env.JWT_SECRET = 'disclosure-secret-0123456789abcd';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.DISCLOSURE_MAX_OFFSET_ROWS = '200';
delete process.env.DATABASE_URL;
delete process.env.PGLITE;

let server; let base; let db; let disclosure;
const tok = {};
const ids = {};

/** A real user id: disclosure_budgets.user_id has a foreign key to users(id). */
function realUserId(n) {
  const row = db.get('SELECT id FROM users ORDER BY id LIMIT 1 OFFSET ?', [n]);
  assert.ok(row, `need at least ${n + 1} seeded users`);
  return Number(row.id);
}

async function call(method, p, body, token, headers = {}) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json, headers: res.headers };
}

before(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  disclosure = require('../src/disclosure');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '0.0.0.0', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  for (const [key, identifier, password] of [
    ['admin', 'admin@industrix.local', 'Admin123!'],
    ['supplier', 'supplier@demo.local', 'Supplier123!'],
  ]) {
    const r = await call('POST', '/auth/login', { identifier, password });
    assert.equal(r.status, 200, `login ${key}: ${JSON.stringify(r.json)}`);
    tok[key] = r.json.data.accessToken;
    ids[key] = Number(r.json.data.user.id);
  }
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** A minimal express-like request carrying only what the guard reads. */
function req({ userId = null, ip = '10.0.0.1' } = {}) {
  return { user: userId ? { id: userId } : null, ip, socket: { remoteAddress: ip } };
}

// ── Budgets ────────────────────────────────────────────────────────────────
test('budget: rows are charged against a window, and the cap is enforced atomically', () => {
  db.run('DELETE FROM disclosure_budgets');
  const r = req({ userId: realUserId(0) });
  const bucket = disclosure.BUCKETS['catalog.list'];

  // Charge up to just under the cap.
  const after1 = disclosure.charge(r, 'catalog.list', bucket.limit - 5);
  assert.equal(after1.used, bucket.limit - 5);
  assert.equal(after1.remaining, 5);

  // Five more rows are allowed, the sixth is not.
  assert.equal(disclosure.charge(r, 'catalog.list', 5).remaining, 0);
  assert.throws(() => disclosure.charge(r, 'catalog.list', 1), /budget is spent/i);
});

test('budget: a single request larger than the whole budget is refused, not clamped', () => {
  db.run('DELETE FROM disclosure_budgets');
  const r = req({ userId: realUserId(1) });
  const bucket = disclosure.BUCKETS['company.list'];
  // Silently clamping to the cap would let a crawler believe it had seen a page.
  assert.throws(() => disclosure.charge(r, 'company.list', bucket.limit + 1), /would exceed/i);
  const row = db.query('SELECT * FROM disclosure_budgets');
  assert.equal(row.length, 0, 'a refused first request writes no budget row');
});

test('budget: the identity is the user when signed in, and a HASH of the address otherwise', () => {
  db.run('DELETE FROM disclosure_budgets');
  const anon = req({ ip: '203.0.113.7' });
  const hash = disclosure.ipHash(anon);
  // Never the address itself: this table is read by operators, an IP is personal data.
  assert.equal(hash.length, 40);
  assert.ok(!hash.includes('203.0.113.7'));
  // Deterministic for the same address+salt, different for another address.
  assert.equal(disclosure.ipHash(req({ ip: '203.0.113.7' })), hash);
  assert.notEqual(disclosure.ipHash(req({ ip: '203.0.113.8' })), hash);

  disclosure.charge(anon, 'catalog.detail', 1);
  const rows = db.query('SELECT user_id, ip_hash FROM disclosure_budgets');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, null);
  assert.equal(rows[0].ip_hash, hash);
  assert.ok(!JSON.stringify(rows).includes('203.0.113.7'), 'the raw address is nowhere in the table');
});

test('budget: two viewers have separate budgets, and one running out does not block the other', () => {
  db.run('DELETE FROM disclosure_budgets');
  const bucket = disclosure.BUCKETS['company.detail'];
  const a = req({ userId: realUserId(0) });
  const b = req({ userId: realUserId(1) });
  disclosure.charge(a, 'company.detail', bucket.limit);
  assert.throws(() => disclosure.charge(a, 'company.detail', 1), /budget is spent/i);
  // B is untouched.
  assert.equal(disclosure.charge(b, 'company.detail', 10).used, 10);
});

test('budget: the budget survives a new "instance" because it lives in the database', () => {
  db.run('DELETE FROM disclosure_budgets');
  const r = req({ userId: realUserId(0) });
  // The old in-memory limiter (finding F-5) reset on every cold start. Simulate a
  // cold start by re-requiring nothing: the state is read from the database, so a
  // fresh module instance must see the same spent budget.
  disclosure.charge(r, 'company.detail', disclosure.BUCKETS['company.detail'].limit);
  const freshPath = require.resolve('../src/disclosure');
  delete require.cache[freshPath];
  const reloaded = require('../src/disclosure');
  assert.throws(() => reloaded.charge(r, 'company.detail', 1), /budget is spent/i,
    'a reloaded process still sees the budget: it is not in memory');
});

test('budget: a refusal is recorded as evidence, and the record carries no raw address', () => {
  db.run('DELETE FROM disclosure_budgets');
  db.run('DELETE FROM disclosure_events');
  const r = req({ ip: '198.51.100.9' });
  disclosure.charge(r, 'catalog.detail', disclosure.BUCKETS['catalog.detail'].limit);
  assert.throws(() => disclosure.charge(r, 'catalog.detail', 1), /budget is spent/i);
  const events = db.query('SELECT bucket, ip_hash, user_id FROM disclosure_events');
  assert.equal(events.length, 1, 'the refusal is evidence an operator can act on');
  assert.equal(events[0].bucket, 'catalog.detail');
  assert.ok(!JSON.stringify(events).includes('198.51.100.9'));
});

test('budget: an unknown bucket is a programmer error, not a silent no-op', () => {
  assert.throws(() => disclosure.charge(req({ userId: realUserId(0) }), 'not.a.bucket', 1), /Unknown disclosure bucket/);
});

// ── Over HTTP ──────────────────────────────────────────────────────────────
test('http: the catalogue is paginated and every page is charged', async () => {
  db.run('DELETE FROM disclosure_budgets');
  const p1 = await call('GET', '/products?limit=5', undefined, tok.supplier);
  assert.equal(p1.status, 200, JSON.stringify(p1.json));
  assert.ok(p1.json.data.length <= 5);
  const spent = db.query("SELECT used FROM disclosure_budgets WHERE bucket = 'catalog.list'")[0];
  assert.ok(Number(spent.used) >= 5, 'the page size was charged, not the request count');
});

test('http: deep offset pagination is refused and the caller is told how to continue', async () => {
  db.run('DELETE FROM disclosure_budgets');
  // past the configured 200-row ceiling (page 5 of 100 = offset 400)
  const deep = await call('GET', '/products?page=5&limit=100', undefined, tok.supplier);
  assert.equal(deep.status, 429, JSON.stringify(deep.json));
  assert.match(JSON.stringify(deep.json), /after_id/);
  assert.equal(deep.json.error.details.max_offset_rows, 200);
});

test('http: the keyset form keeps working past the offset ceiling', async () => {
  db.run('DELETE FROM disclosure_budgets');
  const first = await call('GET', '/products?limit=3', undefined, tok.supplier);
  assert.equal(first.status, 200);
  const lastId = first.json.data[first.json.data.length - 1].id;
  const next = await call('GET', `/products?limit=3&after_id=${lastId}`, undefined, tok.supplier);
  assert.equal(next.status, 200, JSON.stringify(next.json));
  assert.ok(next.json.data.every((r) => r.id < lastId), 'the keyset walks strictly backwards');
  assert.ok('next_after_id' in next.json, 'the client is told how to continue');
});

test('http: exhausting the catalogue budget answers 429 with a retry hint', async () => {
  db.run('DELETE FROM disclosure_budgets');
  const bucket = disclosure.BUCKETS['catalog.list'];
  // Spend the HTTP caller's budget down to ten rows, then ask for fifty.
  disclosure.charge(req({ userId: ids.supplier }), 'catalog.list', bucket.limit - 10);
  const spent = await call('GET', '/products?limit=50', undefined, tok.supplier);
  assert.equal(spent.status, 429, JSON.stringify(spent.json));
  assert.ok(spent.json.error.details.retry_after_seconds >= 1);
});

test('http: a signed-in visitor is counted against its OWN budget on a public page', async () => {
  // Regression: /products is public (no token required), so the guard saw no
  // `req.user` and pooled a signed-in visitor with every anonymous crawler behind
  // the same address. Optional auth fixes it; this test pins it.
  db.run('DELETE FROM disclosure_budgets');
  const first = await call('GET', '/products?limit=5', undefined, tok.supplier);
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const rows = db.query("SELECT user_id, ip_hash FROM disclosure_budgets WHERE bucket = 'catalog.list'");
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].user_id), ids.supplier, 'the caller is identified, not pooled as anonymous');
  assert.equal(rows[0].ip_hash, null);
});

test('http: an expired or forged token still reads a public page as anonymous', async () => {
  // The resource is public: refusing would break a visitor whose session lapsed.
  db.run('DELETE FROM disclosure_budgets');
  const r = await call('GET', '/products?limit=3', undefined, 'not-a-real-token');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const rows = db.query("SELECT user_id, ip_hash FROM disclosure_budgets WHERE bucket = 'catalog.list'");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, null, 'treated as anonymous');
  assert.ok(rows[0].ip_hash, 'and identified by a hash so it is still countable');
});

// ── Anonymisation ──────────────────────────────────────────────────────────
test('anon: a company row exposes no commercial register, tax id, address or contact', () => {
  const full = {
    id: 1, name_ar: 'شركة', type: 'supplier', governorate_id: 5, verification_status: 'verified',
    commercial_reg: 'CR-12345', tax_id: 'TX-999', address: 'شارع ١', phone: '0100000000',
    email: 'ceo@example.com', legal_name: 'الاسم القانوني', website: 'https://x.example',
  };
  const pub = disclosure.publicCompany(full);
  for (const secret of ['commercial_reg', 'tax_id', 'address', 'phone', 'email', 'legal_name']) {
    assert.equal(pub[secret], undefined, `${secret} must not be public`);
  }
  // What a buyer legitimately needs stays.
  assert.equal(pub.name_ar, 'شركة');
  assert.equal(pub.type, 'supplier');
  assert.equal(pub.governorate_id, 5);
  assert.equal(pub.verification_status, 'verified');
});

test('anon: a member or admin sees the full row — the whitelist is not a black hole', () => {
  const full = { id: 1, name_ar: 'شركة', commercial_reg: 'CR-1', tax_id: 'TX-1' };
  assert.equal(disclosure.publicCompany(full, { full: true }).commercial_reg, 'CR-1');
});

test('anon: a future column is hidden by default, because the filter is a whitelist', () => {
  // A blacklist would leak every column added later. This asserts the direction.
  const withNewColumn = { id: 1, name_ar: 'x', secret_added_in_2027: 'should not appear' };
  assert.equal(disclosure.publicCompany(withNewColumn).secret_added_in_2027, undefined);
});

test('anon: an offer hides exact stock but still tells the buyer it is available', () => {
  const offer = { id: 1, product_id: 2, price: 100, currency: 'EGP', stock_qty: 5000, company_ar: 'مورد', company_id: 9 };
  const pub = disclosure.publicOffer(offer);
  assert.equal(pub.stock_qty, undefined, 'an exact stock level is a rival’s intelligence');
  assert.equal(pub.availability, 'high_stock', 'availability is what a buyer needs');
  assert.equal(pub.company_id, undefined, 'the offer is not a company record');
  assert.equal(pub.price, 100, 'the price is the point of a marketplace');
  assert.equal(disclosure.publicOffer({ stock_qty: 0 }).availability, 'unavailable');
  assert.equal(disclosure.publicOffer({ stock_qty: 5 }).availability, 'low');
});

test('http: the company directory returns no commercial register to a non-member', async () => {
  const r = await call('GET', '/companies?limit=5', undefined, tok.supplier);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(r.json.data.length > 0);
  // The demo supplier is a member of ONE company; every other row must be public.
  const others = r.json.data.filter((c) => c.commercial_reg !== undefined || c.tax_id !== undefined);
  // Its own company may legitimately appear in full; nothing else may.
  assert.ok(others.length <= 1, `only the caller's own company may be full: ${JSON.stringify(others.map((c) => c.id))}`);
});

test('http: a product detail shows availability, never a raw stock figure per supplier', async () => {
  const list = await call('GET', '/products?limit=1', undefined, tok.supplier);
  assert.equal(list.status, 200);
  if (!list.json.data.length) return; // seed has no products in this configuration
  const id = list.json.data[0].id;
  const detail = await call('GET', `/products/${id}`, undefined, tok.supplier);
  assert.equal(detail.status, 200, JSON.stringify(detail.json));
  for (const o of detail.json.data.offers || []) {
    assert.equal(o.stock_qty, undefined, 'exact stock is not disclosed');
    assert.ok(['unavailable', 'low', 'in_stock', 'high_stock'].includes(o.availability));
  }
});
