'use strict';

// Demo data includes known passwords. Running this against a real environment
// would create working `admin@industrix.local / Admin123!` credentials, so it is
// refused outside development and test.
const SEED_ENV = process.env.NODE_ENV || 'development';
if (!['development', 'test'].includes(SEED_ENV)) {
  console.error(
    `Refusing to seed: NODE_ENV=${SEED_ENV}. The demo seed contains known credentials and is ` +
    'development/test only. Use migrations for a real environment.');
  process.exit(1);
}

// INDUSTRIX seed: roles/permissions, Egypt geo, taxonomy schemes, legacy
// taxonomy (654 nodes) + brands (271) import, demo companies/products/offers.
// Idempotent: safe to re-run. Legacy users are NOT migrated (weak hashes).
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { getDriver, run, get, query, close } = require('../src/db');
const { hashPassword } = require('../src/auth');

// Two sources, in order of preference:
//   1. the full legacy prototype database on disk (untracked, owner-local);
//   2. db/legacy-fixture.db, a COMMITTED fixture holding only the taxonomy and
//      brand tables — no users, no password hashes, no company contacts.
//
// The fixture exists because the full file used to be tracked, and untracking it
// silently removed 654 taxonomy nodes and 271 brands from every fresh clone and
// from CI (caught by CI itself: 'expected >=15 taxonomy nodes, got 0'). Deleting
// the legacy database was the right call for a public repository; losing the
// catalogue it contained was not.
const LEGACY_FULL = path.join(__dirname, '..', '..', 'industrix.db');
const LEGACY_FIXTURE = path.join(__dirname, 'legacy-fixture.db');
const LEGACY = fs.existsSync(LEGACY_FULL) ? LEGACY_FULL : LEGACY_FIXTURE;
getDriver(); // initialise the configured driver (sqlite or postgres)


function upsert(sql, params) { return run(sql + ' ON CONFLICT DO NOTHING', params); }

async function main() {
  // ── Roles & permissions ──────────────────────────────────────────────
  const roles = [
    ['super_admin', 'السوبر أدمن', 'Super Admin', 'Full platform control'],
    ['staff', 'موظفين INDUSTRIX', 'INDUSTRIX Staff', 'Catalog and operations'],
    ['factory', 'مصانع', 'Factories', 'Buyers'],
    ['supplier', 'موردون', 'Suppliers', 'Supply offers and quotes'],
    ['installer', 'شركات تركيب', 'Installers', 'Installation services'],
    ['logistics', 'النقل واللوجستيات', 'Logistics', 'Carriers'],
    ['freelancer', 'أفراد', 'Freelancers', 'Individual providers'],
    ['buyer', 'مشترون', 'Buyers', 'General buyers'],
  ];
  for (const [key, ar, en, desc] of roles)
    upsert('INSERT INTO roles (key, name_ar, name_en, description) VALUES (?,?,?,?)', [key, ar, en, desc]);
  const perms = [
    ['users.manage', 'إدارة المستخدمين', 'Manage users'],
    ['companies.verify', 'اعتماد الشركات', 'Verify companies'],
    ['taxonomy.manage', 'إدارة التصنيفات', 'Manage taxonomy'],
    ['products.manage', 'إدارة المنتجات', 'Manage products'],
    ['offers.manage', 'إدارة العروض', 'Manage offers'],
    ['services.manage', 'إدارة الخدمات', 'Manage services'],
    ['content.moderate', 'إشراف على المحتوى', 'Moderate user-generated content'],
    ['reports.view', 'عرض التقارير', 'View reports'],
    ['audit.view', 'عرض سجل العمليات', 'View audit log'],
    ['settings.manage', 'إدارة الإعدادات', 'Manage settings'],
    // Approving a master product is a distinct authority from editing it: a
    // reviewer decides what the public catalog shows, and the route refuses a
    // self-approval, so this must not be bundled into products.manage.
    ['products.review', 'مراجعة واعتماد المنتجات', 'Review and approve master products'],
    // ── Roadmap gates (Phase 0, migration 014) ──────────────────────────────
    // Named here as well as in the migration: the migration covers an existing
    // deployment, the seed covers a fresh one, and the list is the same source of
    // truth for both. Keeping them in step is asserted by test/phase0.test.js.
    ['services.provide', 'تقديم خدمات التركيب والاستشارة', 'Provide installation and consulting services'],
    ['hub.operate', 'تشغيل مركز التجميع', 'Operate a consolidation hub'],
    ['finance.view', 'عرض الالتزامات المالية', 'View financial obligations'],
    // Phase 4. Setting a commission rate and releasing a settlement are OPERATOR
    // actions: they decide what other companies are paid, so no trading role may have
    // them. Deliberately absent from every role below except super_admin, which the
    // seed grants every permission by construction.
    ['finance.manage', 'إدارة العمولات والتسويات', 'Manage commissions and settlements'],
    ['finance.settle', 'تحرير التسويات', 'Release settlements'],
    ['finance.refund', 'اعتماد الاسترداد', 'Approve refunds'],
  ];
  for (const [key, ar, en] of perms)
    upsert('INSERT INTO permissions (key, name_ar, name_en) VALUES (?,?,?)', [key, ar, en]);
  const rolePerms = {
    super_admin: perms.map(p => p[0]),
    // Staff may SEE financial obligations; releasing or refunding them is an
    // owner-level action and is not granted here.
    staff: ['content.moderate', 'taxonomy.manage', 'products.manage', 'offers.manage', 'services.manage', 'reports.view', 'products.review', 'finance.view'],
    factory: [], supplier: ['offers.manage'],
    // An installer and a freelancer may provide services; a logistics company may
    // operate a hub. These are distinct authorities from services.manage, which is
    // about maintaining the service listing rather than delivering one.
    installer: ['services.manage', 'services.provide'],
    logistics: ['services.manage', 'hub.operate'],
    freelancer: ['services.manage', 'services.provide'],
    buyer: [],
  };
  for (const [role, list] of Object.entries(rolePerms)) {
    const r = get('SELECT id FROM roles WHERE key = ?', [role]);
    for (const p of list) {
      const perm = get('SELECT id FROM permissions WHERE key = ?', [p]);
      upsert('INSERT INTO role_permissions (role_id, permission_id) VALUES (?,?)', [r.id, perm.id]);
    }
  }

  // ── Geo: Egypt (27 governorates) ──────────────────────────────────────
  const egypt = get('SELECT id FROM countries WHERE code = ?', ['EG']) || (() => {
    const { id } = run('INSERT INTO countries (code, name_ar, name_en) VALUES (?,?,?)', ['EG', 'مصر', 'Egypt']);
    return { id };
  })();
  const govs = [
    ['القاهرة', 'Cairo'], ['الجيزة', 'Giza'], ['الإسكندرية', 'Alexandria'], ['الدقهلية', 'Dakahlia'],
    ['البحيرة', 'Beheira'], ['الفيوم', 'Fayoum'], ['الغربية', 'Gharbia'], ['الإسماعيلية', 'Ismailia'],
    ['المنوفية', 'Monufia'], ['المنيا', 'Minya'], ['القليوبية', 'Qalyubia'], ['الوادي الجديد', 'New Valley'],
    ['السويس', 'Suez'], ['أسوان', 'Aswan'], ['أسيوط', 'Assiut'], ['بني سويف', 'Beni Suef'],
    ['بورسعيد', 'Port Said'], ['دمياط', 'Damietta'], ['الشرقية', 'Sharqia'], ['جنوب سيناء', 'South Sinai'],
    ['كفر الشيخ', 'Kafr El Sheikh'], ['مطروح', 'Matrouh'], ['الأقصر', 'Luxor'], ['قنا', 'Qena'],
    ['شمال سيناء', 'North Sinai'], ['البحر الأحمر', 'Red Sea'], ['سوهاج', 'Sohag'],
  ];
  const govIds = {};
  govs.forEach(([ar, en], i) => {
    const code = 'EG-' + String(i + 1).padStart(2, '0');
    upsert('INSERT INTO governorates (country_id, code, name_ar, name_en) VALUES (?,?,?,?)', [egypt.id, code, ar, en]);
    govIds[ar] = get('SELECT id FROM governorates WHERE country_id=? AND code=?', [egypt.id, code]).id;
  });
  const cities = [['العاشر من رمضان', 'القاهرة'], ['مدينة العبور', 'القاهرة'], ['السادس من أكتوبر', 'الجيزة'], ['مدينة بدر', 'القاهرة'], ['المنطقة الصناعية الثالثة', 'الشرقية']];
  for (const [city, gov] of cities)
    upsert('INSERT INTO cities (governorate_id, name_ar, name_en) VALUES (?,?,?)', [govIds[gov], city, city]);

  // ── Units & currencies ─────────────────────────────────────────────────
  for (const [key, ar, en] of [['piece', 'قطعة', 'Piece'], ['meter', 'متر', 'Meter'], ['liter', 'لتر', 'Liter'], ['kg', 'كجم', 'Kg'], ['ton', 'طن', 'Ton'], ['set', 'طقم', 'Set'], ['barrel', 'برميل', 'Barrel'], ['line', 'خط', 'Line']])
    upsert('INSERT INTO units (key, name_ar, name_en) VALUES (?,?,?)', [key, ar, en]);
  for (const [code, ar, en] of [['EGP', 'جنيه مصري', 'Egyptian Pound'], ['USD', 'دولار أمريكي', 'US Dollar'], ['EUR', 'يورو', 'Euro'], ['SAR', 'ريال سعودي', 'Saudi Riyal']])
    upsert('INSERT INTO currencies (code, name_ar, name_en) VALUES (?,?,?)', [code, ar, en]);

  // ── Taxonomy schemes (6) ───────────────────────────────────────────────
  const schemes = [
    ['product', 'تصنيف المنتجات', 'Product Classification', 'UNSPSC/GS1-inspired, Egypt-adapted'],
    ['service', 'تصنيف الخدمات', 'Service Classification', 'Maintenance, install, commissioning…'],
    ['sector', 'القطاعات الصناعية', 'Industrial Sectors', 'ISIC Rev.4-inspired'],
    ['activity', 'الأنشطة الصناعية', 'Industrial Activities', 'ISIC Rev.4-inspired'],
    ['specialization', 'التخصصات الفنية', 'Technical Specializations', 'Automation, electrical, mechanical…'],
    ['requirement', 'احتياجات المصانع', 'Industrial Requirements', 'Factory needs taxonomy'],
  ];
  for (const [key, ar, en, desc] of schemes)
    upsert('INSERT INTO taxonomy_schemes (key, name_ar, name_en, description) VALUES (?,?,?,?)', [key, ar, en, desc]);

  // ── Legacy import: taxonomy (654) + brands (271) ───────────────────────
  let importedNodes = 0, importedBrands = 0;
  if (fs.existsSync(LEGACY)) {
    const legacy = new DatabaseSync(LEGACY, { readOnly: true });
    const productScheme = get("SELECT id FROM taxonomy_schemes WHERE key='product'");
    const nodes = legacy.prepare('SELECT * FROM taxonomy_nodes ORDER BY id').all();
    const idMap = new Map();
    for (const n of nodes) {
      const parent = n.parent_id ? (idMap.get(n.parent_id) || null) : null;
      const r = run(`INSERT INTO taxonomy_nodes (scheme_id, parent_id, code, level, name_ar, name_en, sort_order)
        VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`, [productScheme.id, parent, n.code, n.level, n.label_ar, n.label_en || null, n.sort_order || 0]);
      const existing = get('SELECT id FROM taxonomy_nodes WHERE scheme_id=? AND code=?', [productScheme.id, n.code]);
      idMap.set(n.id, existing.id);
      if (r.changes) importedNodes++;
    }
    const brands = legacy.prepare('SELECT * FROM brands ORDER BY id').all();
    for (const b of brands) {
      const r = run('INSERT INTO brands (name, name_en, country, website) VALUES (?,?,?,?) ON CONFLICT DO NOTHING',
        [b.name, b.name_en || null, b.country || null, b.website || null]);
      if (r.changes) importedBrands++;
    }
    // node-brand links
    const links = legacy.prepare('SELECT * FROM taxonomy_node_brands').all();
    for (const l of links) {
      const nodeId = idMap.get(l.node_id);
      const brand = get('SELECT id FROM brands WHERE name = ?', [legacy.prepare('SELECT name FROM brands WHERE id=?').get(l.brand_id)?.name]);
      if (nodeId && brand) upsert('INSERT INTO taxonomy_node_brands (node_id, brand_id) VALUES (?,?)', [nodeId, brand.id]);
    }
    legacy.close();
  }
  console.log(`legacy import: ${importedNodes} taxonomy nodes, ${importedBrands} brands`);

  // ── Demo users (bcrypt) + companies ────────────────────────────────────
  const demoUsers = [
    ['admin@industrix.local', '01100000000', 'Admin123!', 'Platform Admin', 'super_admin'],
    ['factory@demo.local', '01000000001', 'Factory123!', 'Factory Manager', 'factory'],
    ['supplier@demo.local', '01000000002', 'Supplier123!', 'Supplier Manager', 'supplier'],
    ['installer@demo.local', '01000000003', 'Install123!', 'Installer Manager', 'installer'],
    ['logistics@demo.local', '01000000004', 'Logistics123!', 'Logistics Manager', 'logistics'],
  ];
  const userIds = {};
  for (const [email, phone, pw, name, role] of demoUsers) {
    let u = get('SELECT id FROM users WHERE email = ?', [email]);
    if (!u) {
      const hash = await hashPassword(pw);
      const { id } = run(`INSERT INTO users (email, phone, password_hash, full_name, is_verified, email_verified, account_state)
        VALUES (?,?,?,?,1,1,'verified')`, [email, phone, hash, name]);
      const r = get('SELECT id FROM roles WHERE key = ?', [role]);
      run('INSERT INTO user_roles (user_id, role_id) VALUES (?,?)', [id, r.id]);
      u = { id };
    }
    userIds[role] = u.id;
  }
  const demoCompanies = [
    ['مصنع السعادة للأسمنت', 'factory', 'القاهرة', userIds.factory],
    ['شركة النور للتوريدات الكهربية', 'supplier', 'القاهرة', userIds.supplier],
    ['شركة التعاون للتركيبات الميكانيكية', 'installer', 'الإسكندرية', userIds.installer],
    ['شركة السريان للنقل والوجيستكس', 'logistics', 'القاهرة', userIds.logistics],
  ];
  const companyIds = {};
  for (const [name, type, gov, owner] of demoCompanies) {
    let c = get('SELECT id FROM companies WHERE name_ar = ?', [name]);
    if (!c) {
      const { id } = run('INSERT INTO companies (name_ar, type, governorate_id, verification_status) VALUES (?,?,?,?)', [name, type, govIds[gov], 'verified']);
      run('INSERT INTO company_members (company_id, user_id, role_in_company) VALUES (?,?,?)', [id, owner, 'owner']);
      c = { id };
    }
    companyIds[type] = c.id;
    // Demo companies are pre-verified, so record the paperwork that verification
    // implies. Real uploads go through POST /files + PATCH /onboarding/business.
    if (!get('SELECT 1 AS x FROM company_activities WHERE company_id = ?', [c.id])) {
      const node = get('SELECT id FROM taxonomy_nodes ORDER BY id LIMIT 1');
      if (node) run('INSERT INTO company_activities (company_id, taxonomy_node_id) VALUES (?,?)', [c.id, node.id]);
    }
    if (!get("SELECT id FROM company_documents WHERE company_id = ? AND kind = 'commercial_register'", [c.id])) {
      run("INSERT INTO company_documents (company_id, kind, status) VALUES (?, 'commercial_register', 'approved')", [c.id]);
    }
  }

  // ── Demo hub (Phase 2) ────────────────────────────────────────────────────
  //
  // The logistics demo company owns one hub in Alexandria. Seeded because the whole
  // point of the feature is that goods pass through a place: an empty directory would
  // make every hub screen look broken rather than empty.
  //
  // No stock is seeded. Invented inventory is the one thing that must never be
  // fabricated here: `quantity_on_hand` is a cache of an append-only ledger, so a
  // balance with no corresponding movements would be a reconciliation failure planted
  // by the seed itself.
  {
    const logisticsCo = companyIds.logistics;
    if (logisticsCo && !get('SELECT id FROM hub_locations WHERE company_id = ?', [logisticsCo])) {
      run(`INSERT INTO hub_locations (company_id, name_ar, name_en, governorate_id, address, operating_hours, capacity_units)
           VALUES (?,?,?,?,?,?,?)`,
      [logisticsCo, 'مركز السريان للتجميع', 'Al-Siryan Consolidation Hub', govIds['الإسكندرية'],
        'المنطقة الصناعية، الإسكندرية', '07:00-19:00 (الجمعة مغلق)', 5000]);
    }
  }

  // ── Demo provider capability (Phase 1) ────────────────────────────────────
  //
  // The demo installer is ACTIVE so the marketplace screens have something real to
  // list. The demo supplier is deliberately left WITHOUT the capability: that is the
  // case the phase exists to handle — a supplier sells an installation it cannot
  // perform, and the request must stay open rather than be dropped.
  //
  // `service_warranty_days` is NOT seeded on purpose. OD-09 is undecided, and a seeded
  // default would be this project inventing a guarantee period. Until an operator sets
  // it, an installation cannot move from tech_receipt to warranty — it refuses with
  // `warranty_not_configured`, which is the correct behaviour, not a gap.
  {
    const installerCo = companyIds.installer;
    if (installerCo && !get("SELECT 1 AS x FROM service_provider_profiles WHERE company_id = ? AND capability = 'installation'", [installerCo])) {
      run(`INSERT INTO service_provider_profiles (company_id, capability, status, lead_days, certifications, reviewed_at)
           VALUES (?, 'installation', 'active', 7, 'شهادة تركيب معتمدة', CURRENT_TIMESTAMP)`, [installerCo]);
      // Coverage: the demo installer serves Cairo and Alexandria.
      for (const g of ['القاهرة', 'الإسكندرية']) {
        if (govIds[g] && !get('SELECT 1 AS x FROM company_service_areas WHERE company_id = ? AND governorate_id = ?', [installerCo, govIds[g]])) {
          run('INSERT INTO company_service_areas (company_id, governorate_id) VALUES (?,?)', [installerCo, govIds[g]]);
        }
      }
    }
  }

  // ── Demo products + offers (from legacy 7) ─────────────────────────────
  //
  // This block used to assume the taxonomy existed: when `industrix.db` was
  // absent (i.e. every fresh clone, and now every clone of a public repository
  // where the file is untracked) `productScheme` was undefined and `leaf.id`
  // threw `TypeError: Cannot read properties of undefined`. The demo rows are
  // optional, so their absence must skip the block, not abort the whole seed.
  const productScheme = get("SELECT id FROM taxonomy_schemes WHERE key='product'");
  const leaf = productScheme
    ? get('SELECT id FROM taxonomy_nodes WHERE scheme_id=? ORDER BY level DESC, id LIMIT 1', [productScheme.id])
    : null;
  const siemens = get('SELECT id FROM brands WHERE name = ?', ['Siemens']);
  const demoProducts = [
    ['IND-ELC-0001', 'متحكم منطقي مبرمج PLC S7-1200', 'Programmable Logic Controller S7-1200', siemens && siemens.id],
    ['IND-ELC-0002', 'كابل قوى ثلاثي الطور XLPE 120مم', 'Power Cable 3-Core XLPE 120mm', null],
    ['IND-MEC-0001', 'مضخة طرد مركزي أفقية 5.5 حصان', 'Horizontal Centrifugal Pump 5.5 HP', null],
    ['IND-CHEM-0001', 'زيت ترسيد ISO VG 220', 'Gear Oil ISO VG 220', null],
  ];
  if (!leaf) {
    console.log('seed: taxonomy is empty (legacy industrix.db absent) — skipping demo products/offers');
  }
  for (const [sku, ar, en, brandId] of (leaf ? demoProducts : [])) {
    let p = get('SELECT id FROM products WHERE sku = ?', [sku]);
    if (!p) {
      const { id } = run('INSERT INTO products (sku, name_ar, name_en, taxonomy_node_id, brand_id, status, created_by) VALUES (?,?,?,?,?,?,?)',
        [sku, ar, en, leaf.id, brandId, 'active', userIds.super_admin]);
      p = { id };
    }
    const exists = get('SELECT id FROM supply_offers WHERE product_id=? AND company_id=?', [p.id, companyIds.supplier]);
    if (!exists) run('INSERT INTO supply_offers (company_id, product_id, price, currency, moq, stock_qty, lead_days, warranty, status) VALUES (?,?,?,?,?,?,?,?,?)',
      [companyIds.supplier, p.id, 1000, 'EGP', 1, 50, 14, '1 سنة', 'active']);
  }

  // ── Demo service ───────────────────────────────────────────────────────
  const svcExists = get('SELECT id FROM services WHERE company_id = ? AND title_ar = ?', [companyIds.installer, 'تركيب وتشغيل خطوط التعبئة']);
  if (!svcExists) {
    const { id } = run(`INSERT INTO services (company_id, title_ar, title_en, pricing_mode, status) VALUES (?,?,?,?,?)`,
      [companyIds.installer, 'تركيب وتشغيل خطوط التعبئة', 'Filling line installation & commissioning', 'quote', 'active']);
    run('INSERT INTO service_coverage (service_id, governorate_id) VALUES (?,?)', [id, govIds['القاهرة']]);
  }

  // ── Default settings + translations ────────────────────────────────────
  upsert('INSERT INTO settings (key, value) VALUES (?,?)', ['vat_rate', '0.14']);
  upsert('INSERT INTO settings (key, value) VALUES (?,?)', ['platform_name', 'INDUSTRIX']);
  for (const [key, ar, en] of [['app_name', 'INDUSTRIX', 'INDUSTRIX'], ['tagline', 'السوق الصناعي المتكامل', 'The Integrated Industrial Market'], ['search_placeholder', 'ابحث عن منتج أو خدمة أو شركة…', 'Search products, services, companies…']])
    upsert('INSERT INTO translations (namespace, key, ar, en) VALUES (?,?,?,?)', ['ui', key, ar, en]);

  if (require.main === module) {
    console.log('seed complete. Demo logins: admin@industrix.local / Admin123! (and factory/supplier/installer/logistics @demo.local)');
  }
  return { importedNodes, importedBrands };
}
module.exports = { runSeed: main };
if (require.main === module) {
  main().then(() => close()).catch((e) => { console.error(e); process.exit(1); });
}
