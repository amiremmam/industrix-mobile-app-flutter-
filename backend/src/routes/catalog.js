'use strict';
const express = require('express');
const { z, validate, pagination, paged } = require('../validation');
const { get, run, query } = require('../db');
const { authRequired, requirePermission } = require('../auth');
const { notFound, badRequest } = require('../errors');
const { audit } = require('../audit');
const { searchProducts, searchServices } = require('../search');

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
  if (parent_id !== undefined && parent_id !== '') { where.push('t.parent_id = ?'); params.push(parent_id === 'null' ? null : Number(parent_id)); }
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
router.get('/brands', (req, res) => {
  const q = req.query.q;
  const rows = q ? query('SELECT * FROM brands WHERE name LIKE ? ORDER BY name LIMIT 200', [`%${q}%`])
                 : query('SELECT * FROM brands ORDER BY name LIMIT 500');
  res.json({ data: rows });
});

// Products
router.get('/products', (req, res) => {
  const { page, limit } = pagination(req);
  const { rows, total } = searchProducts({
    q: req.query.q, taxonomyNodeId: req.query.taxonomy_node_id ? Number(req.query.taxonomy_node_id) : undefined,
    brandId: req.query.brand_id ? Number(req.query.brand_id) : undefined,
    status: req.query.status || 'active', page, limit,
  });
  paged(res, rows, total, page, limit);
});
router.get('/products/:id', (req, res, next) => {
  try {
    const p = get(`SELECT p.*, b.name AS brand_name FROM products p LEFT JOIN brands b ON b.id=p.brand_id WHERE p.id=? AND p.deleted_at IS NULL`, [req.params.id]);
    if (!p) throw notFound('Product');
    const attrs = query(`SELECT pav.*, ad.key, ad.label_ar, ad.label_en, ad.data_type FROM product_attribute_values pav
      JOIN attribute_definitions ad ON ad.id=pav.attribute_id WHERE pav.product_id=? ORDER BY ad.sort_order`, [p.id]);
    const offers = query(`SELECT o.*, c.name_ar AS company_ar FROM supply_offers o JOIN companies c ON c.id=o.company_id WHERE o.product_id=? AND o.status='active' ORDER BY o.price`, [p.id]);
    res.json({ data: { ...p, attributes: attrs, offers } });
  } catch (e) { next(e); }
});
const productSchema = z.object({
  sku: z.string().min(1), name_ar: z.string().min(1), name_en: z.string().optional(),
  description_ar: z.string().optional(), description_en: z.string().optional(),
  taxonomy_node_id: z.number().int(), brand_id: z.number().int().nullable().optional(),
  manufacturer: z.string().optional(), model: z.string().optional(), unit_id: z.number().int().nullable().optional(),
  origin_country: z.string().optional(), condition: z.enum(['new', 'used', 'refurbished']).default('new'),
  status: z.enum(['draft', 'active', 'inactive']).default('draft'), keywords: z.string().optional(),
});
router.post('/products', authRequired, requireFeature('publish_product'), requirePermission('products.manage'), validate(productSchema), (req, res, next) => {
  try {
    const d = req.validated;
    const { id } = run(`INSERT INTO products (sku, name_ar, name_en, description_ar, description_en, taxonomy_node_id, brand_id, manufacturer, model, unit_id, origin_country, condition, status, keywords, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [d.sku, d.name_ar, d.name_en || null, d.description_ar || null, d.description_en || null, d.taxonomy_node_id, d.brand_id || null, d.manufacturer || null, d.model || null, d.unit_id || null, d.origin_country || null, d.condition, d.status, d.keywords || null, req.user.id]);
    audit(req.user.id, 'product.create', 'product', id, null, d, req.ip);
    res.status(201).json({ data: get('SELECT * FROM products WHERE id = ?', [id]) });
  } catch (e) { next(e); }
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
router.post('/offers', authRequired, requirePermission('offers.manage'), validate(offerSchema), (req, res, next) => {
  try {
    const d = req.validated;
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
router.get('/services', (req, res) => {
  const { page, limit } = pagination(req);
  const { rows, total } = searchServices({ q: req.query.q, governorateId: req.query.governorate_id ? Number(req.query.governorate_id) : undefined, page, limit });
  paged(res, rows, total, page, limit);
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
