'use strict';
// Disposable CI-only database fixture for the live Flutter HTTP test.
require('../db/migrate');
(async () => {
  await require('../db/seed').runSeed();
  const db = require('../src/db');
  const scheme = db.get("SELECT id FROM taxonomy_schemes WHERE key = 'product'");
  let node = db.get('SELECT id FROM taxonomy_nodes WHERE scheme_id = ? LIMIT 1', [scheme.id]);
  if (!node) {
    const id = db.run('INSERT INTO taxonomy_nodes (scheme_id, code, level, name_ar, name_en) VALUES (?, ?, ?, ?, ?)',
      [scheme.id, 'CI_LIVE', 1, 'اختبار', 'CI test']).id;
    node = { id };
  }
  db.run("INSERT INTO products (sku, name_ar, name_en, taxonomy_node_id, status, review_status) VALUES (?, ?, ?, ?, 'active', 'approved')",
    ['CI-MODERATION-LIVE', 'منتج اختبار', 'Live test product', node.id]);
  db.close();
})().catch((e) => { console.error(e); process.exitCode = 1; });
