'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Hub consolidation — the HTTP surface.
//
// Every write here requires `hub.operate` AND membership of the hub's company. The
// permission says "you may run a hub"; the membership says "this one", and without the
// second the first becomes global.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const { z } = require('zod');
const { authRequired, requirePermission } = require('../auth');
const { validate, pagination, paged } = require('../validation');
const { get, query, run } = require('../db');
const { badRequest, notFound, forbidden } = require('../errors');
const hubs = require('../hubs');
const { audit } = require('../audit');

const router = express.Router();

// ── Hub directory (public: a hub's existence is not a secret) ───────────────
router.get('/hub-locations', (req, res, next) => {
  try {
    const capabilityOff = !hubs.enabled();
    if (capabilityOff) return res.json({ data: [], note: 'hub consolidation is disabled on this deployment' });
    const gov = req.query.governorate_id ? Number(req.query.governorate_id) : null;
    const rows = query(
      `SELECT h.id, h.company_id, h.name_ar, h.name_en, h.governorate_id, h.address,
              h.operating_hours, h.capacity_units, h.status, c.name_ar AS company_ar
         FROM hub_locations h JOIN companies c ON c.id = h.company_id
        WHERE h.status = 'active' ${gov != null ? 'AND h.governorate_id = ?' : ''}
        ORDER BY h.id`, gov != null ? [gov] : []);
    res.json({ data: rows });
  } catch (e) { next(e); }
});

const hubSchema = z.object({
  company_id: z.number().int().positive().optional(),
  name_ar: z.string().min(2).max(200),
  name_en: z.string().max(200).optional(),
  governorate_id: z.number().int().positive().optional(),
  address: z.string().max(500).optional(),
  operating_hours: z.string().max(200).optional(),
  capacity_units: z.number().int().nonnegative().optional(),
});
router.post('/hubs', authRequired, requirePermission('hub.operate'), validate(hubSchema), (req, res, next) => {
  try {
    const mine = hubs.companiesOf(req.user.id);
    const companyId = req.validated.company_id ?? mine[0];
    if (!companyId || !mine.includes(companyId)) throw forbidden('No access to this company');
    res.status(201).json({ data: hubs.createHub(req.user.id, { ...req.validated, company_id: companyId }, req.ip) });
  } catch (e) { next(e); }
});

router.get('/hubs', authRequired, requirePermission('hub.operate'), (req, res, next) => {
  try {
    const mine = hubs.companiesOf(req.user.id);
    if (!mine.length) return res.json({ data: [] });
    const ph = mine.map(() => '?').join(',');
    res.json({
      data: query(`SELECT * FROM hub_locations WHERE company_id IN (${ph}) ORDER BY id`, mine),
    });
  } catch (e) { next(e); }
});

// ── Receiving ───────────────────────────────────────────────────────────────
const receiveSchema = z.object({
  hub_id: z.number().int().positive(),
  note: z.string().max(1000).optional(),
  lines: z.array(z.object({
    description: z.string().min(1).max(300),
    quantity_expected: z.number().int().nonnegative(),
    quantity_received: z.number().int().nonnegative().optional(),
    quantity_damaged: z.number().int().nonnegative().optional(),
  })).min(1).max(200),
});
router.post('/shipments/:id/hub-receipts', authRequired, requirePermission('hub.operate'), validate(receiveSchema), (req, res, next) => {
  try {
    res.status(201).json({ data: hubs.receiveShipment(req.user.id, Number(req.params.id), req.validated, req.ip) });
  } catch (e) { next(e); }
});

/**
 * Who may read a receipt: the hub that took it in, and the parties to the shipment.
 * The buyer is told *that* their goods were received; the quarantine reason is the
 * hub's and the supplier's business until the hub says otherwise.
 */
router.get('/hub-receipts/:id', authRequired, (req, res, next) => {
  try {
    const receipt = get('SELECT * FROM hub_receipts WHERE id = ?', [req.params.id]);
    if (!receipt) throw notFound('Hub receipt');
    const hub = get('SELECT * FROM hub_locations WHERE id = ?', [receipt.hub_id]);
    const isHub = hub && hubs.companiesOf(req.user.id).includes(Number(hub.company_id));
    if (!isHub && !req.roles.includes('super_admin')) {
      const shipment = get('SELECT * FROM shipments WHERE id = ?', [receipt.shipment_id]);
      const order = shipment && shipment.order_id ? get('SELECT * FROM orders WHERE id = ?', [shipment.order_id]) : null;
      const party = order && hubs.companiesOf(req.user.id)
        .includes(Number(order.buyer_company_id));
      if (!party) throw notFound('Hub receipt');
      // The buyer sees state, not the hub's internal notes and evidence.
      const view = hubs.receiptView(Number(req.params.id));
      return res.json({
        data: {
          ...view,
          inspections: view.inspections.map((i) => ({ outcome: i.outcome, created_at: i.created_at })),
          lines: view.lines.map((l) => ({
            description: l.description, quantity_expected: l.quantity_expected, quantity_received: l.quantity_received,
          })),
        },
      });
    }
    res.json({ data: hubs.receiptView(Number(req.params.id)) });
  } catch (e) { next(e); }
});

router.post('/hub-receipts/:id/arrive', authRequired, requirePermission('hub.operate'), (req, res, next) => {
  try {
    res.json({ data: hubs.advanceReceipt(req.user.id, Number(req.params.id), 'arrived', req.ip) });
  } catch (e) { next(e); }
});

const inspectSchema = z.object({
  outcome: z.enum(['passed', 'partial', 'quarantined']),
  notes: z.string().max(2000).optional(),
  evidence_file_id: z.number().int().positive().optional(),
  lines: z.array(z.object({
    line_id: z.number().int().positive(),
    quantity_received: z.number().int().nonnegative().optional(),
    quantity_damaged: z.number().int().nonnegative().optional(),
    quantity_quarantined: z.number().int().nonnegative().optional(),
  })).max(200).optional(),
});
router.post('/hub-receipts/:id/inspect', authRequired, requirePermission('hub.operate'), validate(inspectSchema), (req, res, next) => {
  try {
    res.status(201).json({ data: hubs.inspect(req.user.id, Number(req.params.id), req.validated, req.ip) });
  } catch (e) { next(e); }
});

router.post('/hub-receipts/:id/reject', authRequired, requirePermission('hub.operate'),
  validate(z.object({ reason: z.string().max(2000).optional() })), (req, res, next) => {
    try {
      res.json({ data: hubs.rejectReceipt(req.user.id, Number(req.params.id), req.validated, req.ip) });
    } catch (e) { next(e); }
  });

// ── Stock ───────────────────────────────────────────────────────────────────
router.get('/hub-stock', authRequired, requirePermission('hub.operate'), (req, res, next) => {
  try {
    const mine = hubs.companiesOf(req.user.id);
    if (!mine.length) return res.json({ data: [] });
    const hubIds = query(`SELECT id FROM hub_locations WHERE company_id IN (${mine.map(() => '?').join(',')})`, mine)
      .map((r) => Number(r.id));
    if (!hubIds.length) return res.json({ data: [] });
    const rows = query(
      `SELECT * FROM hub_stock_lots WHERE hub_id IN (${hubIds.map(() => '?').join(',')})
        ORDER BY id DESC LIMIT 200`, hubIds);
    // Every lot is reconciled before it is returned: shipping a number the ledger
    // disagrees with would make the screen confidently wrong.
    res.json({
      data: rows.map((l) => {
        const r = hubs.reconcileLot(Number(l.id));
        return { ...l, available: hubs.available(Number(l.id)), ledger_consistent: r.consistent };
      }),
    });
  } catch (e) { next(e); }
});

// Platform operations can inspect all hubs; ordinary hub operators remain scoped to
// their own companies through /hub-stock. Never expose this cross-company view to them.
router.get('/admin/hub-stock', authRequired, requirePermission('reports.view'), (req, res, next) => {
  try {
    const { page, limit, offset } = pagination(req);
    const rows = query(`SELECT l.*, h.name_ar AS hub_name_ar, h.name_en AS hub_name_en
      FROM hub_stock_lots l JOIN hub_locations h ON h.id = l.hub_id
      ORDER BY l.id DESC LIMIT ? OFFSET ?`, [limit, offset]);
    const total = Number(get('SELECT COUNT(*) AS n FROM hub_stock_lots').n);
    return paged(res, rows.map((lot) => ({ ...lot,
      available: hubs.available(Number(lot.id)),
      ledger_consistent: hubs.reconcileLot(Number(lot.id)).consistent,
    })), total, page, limit);
  } catch (e) { next(e); }
});

// ── Consolidation ───────────────────────────────────────────────────────────
const consolidateSchema = z.object({
  hub_id: z.number().int().positive(),
  drop_address: z.string().max(500).optional(),
  drop_governorate_id: z.number().int().positive().optional(),
  lines: z.array(z.object({
    lot_id: z.number().int().positive(),
    quantity: z.number().int().positive(),
    buyer_company_id: z.number().int().positive().optional(),
  })).min(1).max(200),
});
router.post('/hub-consolidations', authRequired, requirePermission('hub.operate'), validate(consolidateSchema), (req, res, next) => {
  try {
    res.status(201).json({ data: hubs.createConsolidation(req.user.id, req.validated, req.ip) });
  } catch (e) { next(e); }
});

router.get('/hub-consolidations/:id', authRequired, (req, res, next) => {
  try {
    const c = get('SELECT * FROM hub_consolidations WHERE id = ?', [req.params.id]);
    if (!c) throw notFound('Consolidation');
    const hub = get('SELECT * FROM hub_locations WHERE id = ?', [c.hub_id]);
    const isHub = hub && hubs.companiesOf(req.user.id).includes(Number(hub.company_id));
    if (!isHub && !req.roles.includes('super_admin')) {
      // A buyer sees only the lines that are theirs.
      const mine = hubs.companiesOf(req.user.id);
      const view = hubs.consolidationView(Number(req.params.id));
      return res.json({
        data: { ...view, lines: view.lines.filter((l) => mine.includes(Number(l.buyer_company_id))) },
      });
    }
    res.json({ data: hubs.consolidationView(Number(req.params.id)) });
  } catch (e) { next(e); }
});

router.post('/hub-consolidations/:id/dispatch', authRequired, requirePermission('hub.operate'),
  validate(z.object({
    carrier_company_id: z.number().int().positive(),
    drop_address: z.string().max(500).optional(),
    drop_governorate_id: z.number().int().positive().optional(),
  })), (req, res, next) => {
    try {
      res.status(201).json({ data: hubs.dispatch(req.user.id, Number(req.params.id), req.validated, req.ip) });
    } catch (e) { next(e); }
  });

// ── Legs: one journey, several stops ────────────────────────────────────────
router.get('/shipments/:id/legs', authRequired, (req, res, next) => {
  try {
    const s = get('SELECT * FROM shipments WHERE id = ?', [req.params.id]);
    if (!s) throw notFound('Shipment');
    const mine = hubs.companiesOf(req.user.id);
    const admin = req.roles.includes('super_admin');
    const rootId = s.parent_shipment_id ? Number(s.parent_shipment_id) : Number(s.id);
    const root = get('SELECT * FROM shipments WHERE id = ?', [rootId]);
    const order = root && root.order_id ? get('SELECT * FROM orders WHERE id = ?', [root.order_id]) : null;
    const carrier = mine.includes(Number(s.carrier_company_id)) || (root && mine.includes(Number(root.carrier_company_id)));
    const party = order && (mine.includes(Number(order.buyer_company_id)) || mine.includes(Number(order.supplier_company_id)));
    const hubSide = root && root.hub_id
      ? query('SELECT company_id FROM hub_locations WHERE id = ?', [root.hub_id]).some((h) => mine.includes(Number(h.company_id)))
      : false;
    if (!admin && !carrier && !party && !hubSide) throw notFound('Shipment');
    res.json({ data: hubs.legsOf(Number(req.params.id)) });
  } catch (e) { next(e); }
});

module.exports = router;
