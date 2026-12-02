'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-researched-'));
const dbPath = path.join(tmp, 'catalog.sqlite');
process.env.NODE_ENV = 'test'; process.env.DATABASE_PATH = dbPath;
process.env.JWT_SECRET = 'catalog-test-secret-0123456789'; process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
delete process.env.DATABASE_URL; delete process.env.PG_URL; delete process.env.PGLITE;
const script = path.join(__dirname, '../scripts/import-energya-catalog.js');
const data = require('../data-sources/energya-10th-ramadan.json');
let db, server, base;
function execute(env = {}) {
  return spawnSync(process.execPath, [script, '--db', dbPath, '--actor-id', '1'],
    { encoding: 'utf8', env: { ...process.env, ...env } });
}
before(async () => {
  require('../db/migrate.js'); await require('../db/seed.js').runSeed();
  db = require('../src/db');
  const app = require('../src/app'); await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(() => { server?.close(); db?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('source data has distinct manufacturer codes and traceable official catalog pages', () => {
  assert.equal(data.products.length, 100);
  assert.equal(new Set(data.products.map(p => p.manufacturer_code)).size, 100);
  assert.ok(data.products.every(p => /^https:\/\/energyacables\.com\/cables\/\d+\?category_id=\d+$/.test(p.source_url)));
});
test('imports locally through product lifecycle, stays visible via HTTP, and reruns without duplication', async () => {
  const first = execute(); assert.equal(first.status, 0, first.stderr); assert.equal(JSON.parse(first.stdout).inserted, 100);
  const next = execute(); assert.equal(next.status, 0, next.stderr); assert.equal(JSON.parse(next.stdout).skipped, 100);
  const row = db.get('SELECT * FROM products WHERE sku=?', ['R10-ENR-CT17X101X1']);
  assert.equal(row.review_status, 'approved'); assert.equal(row.status, 'active'); assert.equal(row.model, 'CT17X101X1');
  assert.match(row.description_ar, /energyacables\.com\/cables\/2964/);
  assert.equal(Number(db.get('SELECT COUNT(*) AS n FROM product_revisions WHERE product_id=?', [row.id]).n), 3);
  assert.equal(Number(db.get('SELECT COUNT(*) AS n FROM supply_offers WHERE product_id=?', [row.id]).n), 0);
  const list = await fetch(`${base}/products?q=CT17X101X1`); const l = await list.json();
  assert.equal(list.status, 200); assert.ok(l.data.some(p => p.id === row.id));
  const detail = await fetch(`${base}/products/${row.id}`); const d = await detail.json();
  assert.equal(detail.status, 200); assert.equal(d.data.model, 'CT17X101X1'); assert.deepEqual(d.data.offers, []);
});
test('refuses remote environment and detects conflicts without changing existing rows', () => {
  const remote = execute({ DATABASE_URL: 'postgres://localhost/never-used' }); assert.notEqual(remote.status, 0);
  assert.match(remote.stderr, /Local SQLite only/);
  db.run('UPDATE products SET manufacturer=? WHERE sku=?', ['other', 'R10-ENR-CT17X101X1']);
  const result = execute(); assert.notEqual(result.status, 0); assert.match(result.stderr, /SKU collision/);
  assert.equal(db.get('SELECT manufacturer FROM products WHERE sku=?', ['R10-ENR-CT17X101X1']).manufacturer, 'other');
  assert.equal(Number(db.get("SELECT COUNT(*) AS n FROM products WHERE sku LIKE 'R10-ENR-%'").n), 100);
});
