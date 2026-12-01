'use strict';
const express = require('express');
const { z, validate, pagination, paged } = require('../validation');
const { get, run, query } = require('../db');
const { authRequired, requirePermission } = require('../auth');
const { notFound, badRequest } = require('../errors');
const { audit } = require('../audit');
const { searchProducts, searchServices } = require('../search');
const masterProducts = require('../master_products');
const disclosure = require('../disclosure');
const { authOptional } = require('../auth');

const router = express.Router();
const { requireFeature } = require('../accounts');

// Geo
router.get('/geo/governorates', (req, res) => {
  res.json({ data: query('SELECT * FROM governorates ORDER BY name_ar') });
});
router.get('/geo/cities', (req, res) => {
  const gid = req.query.governorate_id;
  const rows = gid
    ? query('SELECT * FROM cities WHERE governorate_id = ? ORDER BY name_ar', [gid])
    : query('SELECT * FROM cities ORDER BY name_ar LIMIT 200');
  res.json({ data: rows });
});

// Taxonomy
router.get('/taxonomy/schemes', (req, res) => res.json({ data: query('SELECT * FROM taxonomy_schemes ORDER BY id') }));
router.get('/taxonomy/nodes', (req, res) => {
  const { scheme, parent_id, q } = req.query;
  const where = []; const params = [];
  if (scheme) { where.push('t.scheme_id = (SELECT id FROM taxonomy_schemes WHERE key = ?)'); params.push(scheme); }
  if (parent_id === 'null') where.push('t.parent_id IS NULL');
  else if (parent_id !== undefined && parent_id !== '') { where.push('t.parent_id = ?'); params.push(Number(parent_id)); }
  if (q) { const l = `%${q}%`; where.push('(t.name_ar LIKE ? OR t.name_en LIKE ? OR t.code LIKE ?)'); params.push(l, l, l); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  res.json({ data: query(`SELECT t.* FROM taxonomy_nodes t ${w} ORDER BY t.sort_order, t.id LIMIT 500`, params) });
});
const nodeSchema = z.object({
  scheme: z.string().min(1), parent_id: z.number().int().nullable().optional(),
  code: z.string().min(1), level: z.number().int().min(1).default(1),
  name_ar: z.string().min(1), name_en: z.string().optional(),
  description_ar: z.string().optional(), description_en: z.string().optional(),
  status: z.enum(['active', 'inactive']).default('active'), sort_order: z.number().int().default(0),
  source_ref: z.string().optional(),
});
router.post('/taxonomy/nodes', authRequired, requirePermission('taxonomy.manage'), validate(nodeSchema), (req, res, next) => {
  try {
    const d = req.validated;
    const scheme = get('SELECT id FROM taxonomy_schemes WHERE key = ?', [d.scheme]);
    if (!scheme) throw badRequest(`Unknown scheme: ${d.scheme}`);
    const { id } = run(`INSERT INTO taxonomy_nodes (scheme_id, parent_id, code, level, name_ar, name_en, description_ar, description_en, status, sort_order, source_ref)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [scheme.id, d.parent_id || null, d.code, d.level, d.name_ar, d.name_en || null, d.description_ar || null, d.description_en || null, d.status, d.sort_order, d.source_ref || null]);
    audit(req.user.id, 'taxonomy.create', 'taxonomy_node', id, null, d, req.ip);
    res.status(201).json({ data: get('SELECT * FROM taxonomy_nodes WHERE id = ?', [id]) });
  } catch (e) { next(e); }
});

// Brands
router.get('/brands', authOptional, (req, res, next) => {
  try {
    // Brands were returned 500-at-a-time with no paging and no budget, which is a
    // single request that dumps the table. Same budget machinery as the catalogue.
    const p = disclosure.paging(req, { bucket: 'catalog.list', defaultLimit: 50, maxLimit: 200 });
    const q = req.query.q;
    const rows = p.keyset
      ? (q ? query('SELECT * FROM brands WHERE name LIKE ? AND id < ? ORDER BY id DESC LIMIT ?', [`%${q}%`, p.afterId, p.limit])
           : query('SELECT * FROM brands WHERE id < ? ORDER BY id DESC LIMIT ?', [p.afterId, p.limit]))
      : (q ? query('SELECT * FROM brands WHERE name LIKE ? ORDER BY name LIMIT ? OFFSET ?', [`%${q}%`, p.limit, p.offset])
           : query('SELECT * FROM brands ORDER BY name LIMIT ? OFFSET ?', [p.limit, p.offset]));
    // Brand rows carry a country and a website but nothing personal; they are
    // returned whole. The count is what makes them harvestable, so it is budgeted.
    if (p.keyset) {
      return res.json({ data: rows, limit: p.limit,
        next_after_id: rows.length === p.limit ? Number(rows[rows.length - 1].id) : null });
    }
    res.json({ data: rows, page: p.page, limit: p.limit });
  } catch (e) { next(e); }
});

// Products
router.get('/products', authOptional, (req, res, next) => {
  try {
    // Budgeted by ROWS, not by requests: asking for 1 row twenty times costs the
    // same as asking for 20 once, because the table is what is being protected.
    const p = disclosure.paging(req, { bucket: 'catalog.list' });
    const { rows, total } = searchProducts({
      q: req.query.q, taxonomyNodeId: req.query.taxonomy_node_id ? Number(req.query.taxonomy_node_id) : undefined,
      brandId: req.query.brand_id ? Number(req.query.brand_id) : undefined,
      status: 'active', page: p.page || 1, limit: p.limit,
      afterId: p.afterId,
    });
    const data = rows.map((r) => disclosure.publicProduct(r));
    if (p.keyset) {
      return res.json({
        data, limit: p.limit, total,
        next_after_id: data.length === p.limit ? Number(data[data.length - 1].id) : null,
        budget: disclosure.remaining(req, 'catalog.list'),
      });
    }
    paged(res, data, total, p.page, p.limit);
  } catch (e) { next(e); }
});
router.get('/products/:id', (req, res, next) => {
  try {
    const p = get(`SELECT p.*, b.name AS brand_name FROM products p LEFT JOIN brands b ON b.id=p.brand_id WHERE p.id=? AND p.deleted_at IS NULL AND p.status = 'active'`, [req.params.id]);
    if (!p) throw notFound('Product');
    const attrs = query(`SELECT pav.*, ad.key, ad.label_ar, ad.label_en, ad.data_type FROM product_attribute_values pav
      JOIN attribute_definitions ad ON ad.id=pav.attribute_id WHERE pav.product_id=? ORDER BY ad.sort_order`, [p.id]);
    // Each offer is reduced to its commercial terms: a rival harvesting this page
    // learned exact stock levels per supplier, which is not a buyer's business.
    const offers = query(`SELECT o.*, c.name_ar AS company_ar FROM supply_offers o JOIN companies c ON c.id=o.company_id WHERE o.product_id=? AND o.status='active' ORDER BY o.price`, [p.id])
      .map((o) => disclosure.publicOffer(o));
    res.json({ data: { ...p, attributes: attrs, offers } });
  } catch (e) { next(e); }
});
const productSchema = z.object({
  sku: z.string().min(1), name_ar: z.string().min(1), name_en: z.string().optional(),
  description_ar: z.string().optional(), description_en: z.string().optional(),
  taxonomy_node_id: z.number().int(), brand_id: z.number().int().nullable().optional(),
  manufacturer: z.string().optional(), model: z.string().optional(), unit_id: z.number().int().nullable().optional(),
  origin_country: z.string().optional(), condition: z.enum(['new', 'used', 'refurbished']).default('new'),
  keywords: z.string().optional(), keywords_en: z.string().optional(),
  product_type: z.string().optional(), category: z.string().optional(), specialization: z.string().optional(),
  spec_summary: z.string().optional(),
  // Specifications are structured attribute values, keyed by attribute_definitions.id.
  specifications: z.union([
    z.array(z.object({ attribute_id: z.number().int(), value: z.union([z.string(), z.number()]) })),
    z.record(z.string(), z.union([z.string(), z.number()])),
  ]).optional(),
  variants: z.array(z.object({
    name_ar: z.string().min(1), name_en: z.string().optional(), sku: z.string().optional(),
    model: z.string().optional(), configuration: z.string().optional(), spec_summary: z.string().optional(),
    status: z.enum(['active', 'inactive']).default('active'), sort_order: z.number().int().default(0),
  })).optional(),
});

// CREATION IS DRAFT-ONLY. `status` used to be accepted from the body, so anyone
// holding products.manage could publish to the public catalog with no review.
// Publication is now a consequence of reviewProduct(approve) and nothing else.
router.post('/products', authRequired, requirePermission('products.manage'), validate(productSchema), (req, res, next) => {
  try {
    const id = masterProducts.createMasterProduct(req.validated, req.user.id);
    audit(req.user.id, 'product.create', 'product', id, null, { sku: req.validated.sku, review_status: 'draft' }, req.ip);
    res.status(201).json({ data: get('SELECT * FROM products WHERE id = ?', [id]) });
  } catch (e) { next(e); }
});

// ── Master Product review lifecycle ─────────────────────────────────────────
// Edits are allowed on any non-archived product, but editing an approved one
// sends it back to review — approval is a decision about specific content.
const productUpdateSchema = productSchema.omit({ sku: true }).partial();

router.patch('/products/:id', authRequired, requirePermission('products.manage'), validate(productUpdateSchema), (req, res, next) => {
  try {
    const result = masterProducts.updateMasterProduct(req.params.id, req.validated, req.user.id);
    audit(req.user.id, 'product.update', 'product', req.params.id, null, result, req.ip);
    res.json({ data: { ...get('SELECT * FROM products WHERE id = ?', [req.params.id]), changed: result.changed } });
  } catch (e) { next(e); }
});

router.post('/products/:id/submit', authRequired, requirePermission('products.manage'), (req, res, next) => {
  try {
    res.json({ data: masterProducts.submitForReview(req.params.id, req.user.id) });
  } catch (e) { next(e); }
});

// Approving is a different authority from editing: a reviewer may not be the
// author. super_admin is exempt (documented in auth.requirePermission).
router.post('/products/:id/review', authRequired, requirePermission('products.review'), (req, res, next) => {
  try {
    const { decision, note } = z.object({
      decision: z.enum(['approve', 'reject']), note: z.string().max(2000).optional(),
    }).parse(req.body);
    const p = get('SELECT created_by FROM products WHERE id = ?', [req.params.id]);
    if (!p) throw notFound('Product');
    if (Number(p.created_by) === Number(req.user.id) && !req.roles.includes('super_admin')) {
      // Without this, a reviewer with approve rights could rubber-stamp their own
      // listing and the "review" would be theatre.
      const { forbidden } = require('../errors');
      throw forbidden('A reviewer may not approve a product they created');
    }
    const data = masterProducts.reviewProduct(req.params.id, decision, note, req.user.id);
    res.json({ data });
  } catch (e) { next(e); }
});

router.post('/products/:id/archive', authRequired, requirePermission('products.review'), (req, res, next) => {
  try {
    res.json({ data: masterProducts.archiveProduct(req.params.id, req.user.id) });
  } catch (e) { next(e); }
});

router.get('/products/:id/revisions', authRequired, requirePermission('products.manage'), (req, res, next) => {
  try {
    const p = get('SELECT id FROM products WHERE id = ?', [req.params.id]);
    if (!p) throw notFound('Product');
    res.json({ data: query('SELECT id, revision_no, change_kind, summary, actor_user_id, created_at FROM product_revisions WHERE product_id = ? ORDER BY revision_no DESC', [req.params.id]) });
  } catch (e) { next(e); }
});

// ── Variants ────────────────────────────────────────────────────────────────
router.get('/products/:id/variants', (req, res, next) => {
  try {
    if (!get("SELECT id FROM products WHERE id = ? AND deleted_at IS NULL AND review_status <> 'archived'", [req.params.id])) throw notFound('Product');
    res.json({ data: query('SELECT * FROM product_variants WHERE product_id = ? ORDER BY sort_order, id', [req.params.id]) });
  } catch (e) { next(e); }
});
router.post('/products/:id/variants', authRequired, requirePermission('products.manage'), (req, res, next) => {
  try {
    const p = get('SELECT id FROM products WHERE id = ? AND deleted_at IS NULL', [req.params.id]);
    if (!p) throw notFound('Product');
    const d = z.object({
      name_ar: z.string().min(1), name_en: z.string().optional(), sku: z.string().optional(),
      model: z.string().optional(), configuration: z.string().optional(), spec_summary: z.string().optional(),
      status: z.enum(['active', 'inactive']).default('active'), sort_order: z.number().int().default(0),
    }).parse(req.body);
    const id = masterProducts.insertVariant(req.params.id, d);
    audit(req.user.id, 'product.variant.create', 'product', req.params.id, null, d, req.ip);
    res.status(201).json({ data: get('SELECT * FROM product_variants WHERE id = ?', [id]) });
  } catch (e) { next(e); }
});

// ── Relations (compatible / alternative / superseded / accessory) ───────────
router.get('/products/:id/relations', (req, res, next) => {
  try {
    if (!get("SELECT id FROM products WHERE id = ? AND deleted_at IS NULL AND review_status <> 'archived'", [req.params.id])) throw notFound('Product');
    res.json({ data: masterProducts.relationsFor(req.params.id) });
  } catch (e) { next(e); }
});
router.post('/products/:id/relations', authRequired, requirePermission('products.manage'), (req, res, next) => {
  try {
    const { related_product_id, relation } = z.object({
      related_product_id: z.number().int(), relation: z.enum(masterProducts.RELATIONS),
    }).parse(req.body);
    const id = masterProducts.addRelation(req.params.id, related_product_id, relation, req.user.id);
    res.status(201).json({ data: { id } });
  } catch (e) { next(e); }
});
router.delete('/products/:id/relations/:relationId', authRequired, requirePermission('products.manage'), (req, res, next) => {
  try {
    const { changes } = run('DELETE FROM product_relations WHERE id = ? AND product_id = ?', [req.params.relationId, req.params.id]);
    if (!changes) throw notFound('Relation');
    audit(req.user.id, 'product.relation.remove', 'product', req.params.id, null, { relation_id: req.params.relationId }, req.ip);
    res.json({ data: { ok: true } });
  } catch (e) { next(e); }
});

// ── Admin review queue ──────────────────────────────────────────────────────
router.get('/admin/products/review-queue', authRequired, requirePermission('products.review'), (req, res) => {
  const { page, limit } = pagination(req);
  const status = ['review', 'rejected', 'approved', 'draft'].includes(req.query.status) ? req.query.status : 'review';
  const total = query('SELECT COUNT(*) AS c FROM products WHERE review_status = ? AND deleted_at IS NULL', [status])[0].c;
  const rows = query(
    `SELECT p.id, p.sku, p.name_ar, p.name_en, p.review_status, p.status, p.review_note,
            p.submitted_at, p.reviewed_at, p.created_by, u.full_name AS author,
            t.name_ar AS taxonomy_ar
       FROM products p
       LEFT JOIN users u ON u.id = p.created_by
       LEFT JOIN taxonomy_nodes t ON t.id = p.taxonomy_node_id
      WHERE p.review_status = ? AND p.deleted_at IS NULL
      ORDER BY p.submitted_at DESC, p.id DESC LIMIT ? OFFSET ?`,
    [status, limit, (page - 1) * limit],
  );
  paged(res, rows, total, page, limit);
});

// Offers (supply) — independent of services; add-ons optional
const offerSchema = z.object({
  product_id: z.number().int(), company_id: z.number().int(),
  price: z.number().nonnegative(), currency: z.string().length(3).default('EGP'),
  unit_id: z.number().int().nullable().optional(), moq: z.number().int().min(1).default(1),
  stock_qty: z.number().int().nonnegative().default(0), lead_days: z.number().int().nonnegative().optional(),
  warranty: z.string().optional(), payment_terms: z.string().optional(), valid_until: z.string().optional(),
  delivery_place: z.string().optional(), status: z.enum(['active', 'inactive']).default('active'),
  tiers: z.array(z.object({ min_qty: z.number().int().min(1), price: z.number().nonnegative() })).optional(),
  add_ons: z.array(z.object({ kind: z.string().min(1), price: z.number().nonnegative().optional(), currency: z.string().length(3).default('EGP'), scope: z.string().optional() })).optional(),
});
function assertOfferCompany(req, companyId) {
  if (req.roles.includes('super_admin')) {
    if (!get('SELECT id FROM companies WHERE id = ? AND deleted_at IS NULL', [companyId])) throw notFound('Company');
    return;
  }
  if (!get(`SELECT c.id FROM companies c JOIN company_members m ON m.company_id = c.id
            WHERE c.id = ? AND m.user_id = ? AND c.deleted_at IS NULL`, [companyId, req.user.id])) throw notFound('Company');
}

// A supplier console lists only offers for its own company. This is separate
// from the public product detail, which returns only active offers.
router.get('/companies/:id/offers', authRequired, requirePermission('offers.manage'), (req, res, next) => {
  try {
    const companyId = Number(req.params.id);
    if (!Number.isInteger(companyId) || companyId <= 0) throw notFound('Company');
    assertOfferCompany(req, companyId);
    const { page, limit, offset } = pagination(req);
    const rows = query(`SELECT o.*, p.name_ar AS product_name_ar, p.name_en AS product_name_en
      FROM supply_offers o JOIN products p ON p.id = o.product_id
      WHERE o.company_id = ? ORDER BY o.id DESC LIMIT ? OFFSET ?`, [companyId, limit, offset]);
    const total = Number(get('SELECT COUNT(*) AS n FROM supply_offers WHERE company_id = ?', [companyId]).n);
    return paged(res, rows, total, page, limit);
  } catch (e) { next(e); }
});

router.post('/offers', authRequired, requirePermission('offers.manage'), validate(offerSchema), (req, res, next) => {
  try {
    const d = req.validated;
    assertOfferCompany(req, d.company_id);
    const { transaction } = require('../db');
    const id = transaction(() => {
      const { id: oid } = run(`INSERT INTO supply_offers (company_id, product_id, price, currency, unit_id, moq, stock_qty, lead_days, warranty, payment_terms, valid_until, delivery_place, status)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [d.company_id, d.product_id, d.price, d.currency, d.unit_id || null, d.moq, d.stock_qty, d.lead_days || null, d.warranty || null, d.payment_terms || null, d.valid_until || null, d.delivery_place || null, d.status]);
      for (const t of (d.tiers || [])) run('INSERT INTO price_tiers (offer_id, min_qty, price) VALUES (?,?,?)', [oid, t.min_qty, t.price]);
      for (const a of (d.add_ons || [])) run('INSERT INTO offer_add_ons (offer_id, kind, price, currency, scope) VALUES (?,?,?,?,?)', [oid, a.kind, a.price || null, a.currency, a.scope || null]);
      return oid;
    });
    audit(req.user.id, 'offer.create', 'supply_offer', id, null, d, req.ip);
    res.status(201).json({ data: get('SELECT * FROM supply_offers WHERE id = ?', [id]) });
  } catch (e) { next(e); }
});

// Services — independent listings
router.get('/services', authOptional, (req, res, next) => {
  try {
    const p = disclosure.paging(req, { bucket: 'catalog.list' });
    const { rows, total } = searchServices({
      q: req.query.q,
      governorateId: req.query.governorate_id ? Number(req.query.governorate_id) : undefined,
      page: p.page || 1, limit: p.limit, afterId: p.afterId,
    });
    if (p.keyset) {
      return res.json({ data: rows, limit: p.limit, total,
        next_after_id: rows.length === p.limit ? Number(rows[rows.length - 1].id) : null });
    }
    paged(res, rows, total, p.page, p.limit);
  } catch (e) { next(e); }
});
const serviceSchema = z.object({
  company_id: z.number().int(), taxonomy_node_id: z.number().int().nullable().optional(),
  title_ar: z.string().min(1), title_en: z.string().optional(),
  description_ar: z.string().optional(), description_en: z.string().optional(), scope: z.string().optional(),
  pricing_mode: z.enum(['fixed', 'quote', 'hourly', 'daily']).default('quote'),
  price: z.number().nonnegative().optional(), currency: z.string().length(3).default('EGP'),
  unit_id: z.number().int().nullable().optional(), duration_days: z.number().int().nonnegative().optional(),
  requirements: z.string().optional(), warranty: z.string().optional(),
  status: z.enum(['draft', 'active', 'inactive']).default('draft'),
  coverage_governorate_ids: z.array(z.number().int()).optional(),
});
router.post('/services', authRequired, requirePermission('services.manage'), validate(serviceSchema), (req, res, next) => {
  try {
    const d = req.validated;
    const { transaction } = require('../db');
    const id = transaction(() => {
      const { id: sid } = run(`INSERT INTO services (company_id, taxonomy_node_id, title_ar, title_en, description_ar, description_en, scope, pricing_mode, price, currency, unit_id, duration_days, requirements, warranty, status)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [d.company_id, d.taxonomy_node_id || null, d.title_ar, d.title_en || null, d.description_ar || null, d.description_en || null, d.scope || null, d.pricing_mode, d.price || null, d.currency, d.unit_id || null, d.duration_days || null, d.requirements || null, d.warranty || null, d.status]);
      for (const g of (d.coverage_governorate_ids || [])) run('INSERT INTO service_coverage (service_id, governorate_id) VALUES (?,?)', [sid, g]);
      return sid;
    });
    audit(req.user.id, 'service.create', 'service', id, null, d, req.ip);
    res.status(201).json({ data: get('SELECT * FROM services WHERE id = ?', [id]) });
  } catch (e) { next(e); }
});

module.exports = router;
