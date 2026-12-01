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
  const factory = db.get("SELECT id FROM users WHERE email = 'factory@demo.local'");
  const supplier = db.get("SELECT id FROM users WHERE email = 'supplier@demo.local'");
  const buyerCompany = db.get("SELECT company_id FROM company_members WHERE user_id = ? AND role_in_company = 'owner' LIMIT 1", [factory.id]);
  const supplierCompany = db.get("SELECT company_id FROM company_members WHERE user_id = ? AND role_in_company = 'owner' LIMIT 1", [supplier.id]);
  const buyerId = Number(buyerCompany.company_id);
  const supplierId = Number(supplierCompany.company_id);
  const completedOrder = db.run("INSERT INTO orders (buyer_company_id, supplier_company_id, status) VALUES (?, ?, 'completed')", [buyerId, supplierId]).id;
  db.run('INSERT INTO completed_orders (order_id, buyer_company_id, supplier_company_id) VALUES (?, ?, ?)', [completedOrder, buyerId, supplierId]);
  const disputeOrder = db.run("INSERT INTO orders (buyer_company_id, supplier_company_id, status) VALUES (?, ?, 'shipped')", [buyerId, supplierId]).id;
  if (process.env.LIVE_FIXTURE_FILE) require('node:fs').writeFileSync(process.env.LIVE_FIXTURE_FILE,
    JSON.stringify({ buyerId, supplierId, completedOrder: Number(completedOrder), disputeOrder: Number(disputeOrder) }));
  db.close();
})().catch((e) => { console.error(e); process.exitCode = 1; });
