'use strict';
// Explicit, opt-in LOCAL SQLite import. It does not create offers, suppliers,
// prices, inventory, company memberships or production records.
const fs = require('node:fs');
const path = require('node:path');
const dataset = require('../data-sources/energya-10th-ramadan.json');

function main() {
  const args = process.argv.slice(2);
  if (args.length !== 4 || args[0] !== '--db' || args[2] !== '--actor-id' || !path.isAbsolute(args[1]) || !/^\d+$/.test(args[3])) {
    throw new Error('Usage: node scripts/import-energya-catalog.js --db /absolute/path/to/existing.sqlite --actor-id LOCAL_SUPER_ADMIN_ID');
  }
  if (process.env.NODE_ENV === 'production' || process.env.DATABASE_URL || process.env.PG_URL || ['1', 'true'].includes(process.env.PGLITE)) {
    throw new Error('Local SQLite only. Refusing production or PostgreSQL configuration.');
  }
  const dbPath = fs.realpathSync(args[1]);
  if (!fs.statSync(dbPath).isFile() || fs.readFileSync(dbPath).subarray(0, 16).toString('ascii') !== 'SQLite format 3\0') {
    throw new Error('An existing SQLite database is required.');
  }
  process.env.DATABASE_PATH = dbPath;
  const db = require('../src/db');
  const master = require('../src/master_products');
  const actorId = Number(args[3]);
  try {
    const actor = db.get(`SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id
      JOIN roles r ON r.id=ur.role_id WHERE u.id=? AND u.deleted_at IS NULL AND u.status='active' AND r.key='super_admin'`, [actorId]);
    if (!actor) throw new Error('The selected local actor must be an active super_admin.');
    const category = db.get(`SELECT n.id FROM taxonomy_nodes n JOIN taxonomy_schemes s ON s.id=n.scheme_id
      WHERE s.key='product' AND n.code='1.1.4.1' AND n.status='active'`);
    const unit = db.get("SELECT id FROM units WHERE key='meter'");
    if (!category || !unit) throw new Error('The seeded power cable category and meter unit are required.');
    const seen = new Set();
    for (const p of dataset.products) {
      if (!/^[A-Z0-9]+$/.test(p.manufacturer_code) || seen.has(p.manufacturer_code)
          || !/^https:\/\/energyacables\.com\/cables\/\d+\?category_id=\d+$/.test(p.source_url)
          || !p.name_ar || !p.name_en || !p.cross_section_mm2) throw new Error('Invalid or duplicate dataset row.');
      seen.add(p.manufacturer_code);
    }
    const result = db.transaction(() => {
      let brand = db.get('SELECT id FROM brands WHERE name = ?', [dataset.manufacturer]);
      if (!brand) {
        const { id } = db.run('INSERT INTO brands (name, name_en, website) VALUES (?,?,?)', [dataset.manufacturer, dataset.manufacturer, dataset.manufacturer_website]);
        brand = { id };
      }
      let inserted = 0, skipped = 0;
      for (const p of dataset.products) {
        // The app SKU is our namespaced identifier; the manufacturer code is kept in model.
        const sku = `R10-ENR-${p.manufacturer_code}`;
        const previous = db.get('SELECT * FROM products WHERE sku = ?', [sku]);
        if (previous) {
          if (previous.manufacturer !== dataset.manufacturer || previous.model !== p.manufacturer_code
              || !String(previous.description_ar || '').includes(`مرجع الكتالوج: ${p.source_url}`)) {
            throw new Error(`SKU collision, nothing imported: ${sku}`);
          }
          skipped += 1;
          continue; // never overwrite subsequent human edits or revive archived products
        }
        const specs = `عدد القلوب: ${p.cores}؛ مساحة مقطع الموصل: ${p.cross_section_mm2} مم²؛ الموصل: ${p.conductor_ar}؛ العزل: ${p.insulation}؛ التدريع: ${p.armor_ar}؛ التركيب: ${p.construction}${p.voltage ? `؛ الجهد: ${p.voltage}` : ''}؛ المعيار: ${p.standard}`;
        const description = `${specs}. مرجع الكتالوج: ${p.source_url} . موقع المصنع وفق موقع الشركة: ${dataset.factory_location_source} . سجل كتالوج بحثي؛ السعر والمخزون وتوفر كل تكوين وموقع تصنيعه الفعلي غير مؤكد ويجب سؤال الشركة.`;
        const id = master.createMasterProduct({ sku, name_ar: p.name_ar, name_en: p.name_en,
          description_ar: description, taxonomy_node_id: category.id, brand_id: brand.id,
          manufacturer: dataset.manufacturer, model: p.manufacturer_code, unit_id: unit.id,
          spec_summary: specs, keywords: `العاشر من رمضان كابلات ${p.conductor_ar} ${p.manufacturer_code}`,
          keywords_en: `Energya cable ${p.construction} ${p.manufacturer_code}` }, actorId);
        master.submitForReview(id, actorId);
        master.reviewProduct(id, 'approve', `استيراد بحثي محلي ${dataset.source_checked}؛ المرجع ${p.source_url}؛ لا يثبت المخزون أو السعر.`, actorId);
        inserted += 1;
      }
      return { database: dbPath, dataset: dataset.dataset, inserted, skipped, products: dataset.products.length, actor_id: actorId };
    });
    console.log(JSON.stringify(result));
  } finally { db.close(); }
}
try { main(); } catch (e) { console.error(e.message); process.exitCode = 1; }
