'use strict';
const express = require('express');
const crypto = require('node:crypto');
const { z, validate, pagination, paged } = require('../validation');
const { get, run, query, transaction } = require('../db');
const { authRequired, requirePermission } = require('../auth');
const { notFound, badRequest, forbidden, conflict } = require('../errors');
const ratingsMod = require('../ratings');
const { audit, notify } = require('../audit');

const router = express.Router();
const { requireFeature } = require('../accounts');
const matching = require('../matching');
const pricing = require('../pricing');
const notifications = require('../notifications');
const payments = require('../payments');
const flags = require('../flags');
// Phase 1: a charged service becomes a request with an owner. `createServiceRequest`
// returns null when `services.installation` is dark, which is how checkout keeps its
// exact previous behaviour with the flag off.
const negotiation = require('../negotiation');
const serviceEngine = require('../services');
const createServiceRequest = (args) => serviceEngine.createRequestForCartLine(args);
const supplierCapable = (companyId, capability) => serviceEngine.isEligible(companyId, capability).eligible;
const assignProvider = serviceEngine.assign;
const disclosure = require('../disclosure');
const RFQ_STATUSES = ['draft', 'open', 'quoted', 'awarded', 'closed', 'cancelled'];
const ORDER_STATUSES = ['confirmed', 'preparing', 'shipped', 'delivered', 'completed', 'cancelled'];

// Legal transitions. `awarded` is deliberately NOT reachable through PATCH: an
// award only happens by accepting a quote, which also creates the order. Closed
// and cancelled are terminal, so a finished RFQ cannot be reopened and an order
// cannot skip from `confirmed` straight to `completed`.
const RFQ_TRANSITIONS = {
  draft: ['open', 'cancelled'],
  open: ['quoted', 'closed', 'cancelled'],
  quoted: ['closed', 'cancelled'],
  awarded: ['closed'],
  closed: [],
  cancelled: [],
};
const ORDER_TRANSITIONS = {
  confirmed: ['preparing', 'cancelled'],
  preparing: ['shipped', 'cancelled'],
  shipped: ['delivered', 'cancelled'],
  delivered: ['completed'],
  completed: [],
  cancelled: [],
};
// WHO may perform each order step. A role is derived from the caller's company,
// not from a global role: the same user is a buyer on one order and might be a
// supplier on another.
const ORDER_STEP_ACTORS = {
  preparing: ['supplier'],
  shipped: ['supplier', 'carrier'],
  delivered: ['buyer', 'carrier'],
  completed: ['buyer'],
  cancelled: ['buyer', 'supplier'],
};
function orderActorRoles(req, order) {
  const mine = myCompanyIds(req.user.id);
  const roles = [];
  if (mine.includes(Number(order.buyer_company_id))) roles.push('buyer');
  if (mine.includes(Number(order.supplier_company_id))) roles.push('supplier');
  const carriers = query('SELECT carrier_company_id FROM shipments WHERE order_id = ?', [order.id])
    .map((r) => Number(r.carrier_company_id));
  if (carriers.some((id) => mine.includes(id))) roles.push('carrier');
  return roles;
}
function assertOrderActor(req, order, status) {
  const permitted = ORDER_STEP_ACTORS[status] || [];
  const acting = orderActorRoles(req, order).filter((r) => permitted.includes(r));
  if (acting.length === 0) {
    throw forbidden(`Your company cannot move this order to "${status}" (permitted: ${permitted.join(', ') || 'nobody'})`);
  }
  // Committing the company to a step still needs an officer of that company;
  // membership alone may read, not act.
  const mine = myCompanyIds(req.user.id);
  const officerOf = query(
    `SELECT company_id FROM company_members WHERE user_id = ? AND role_in_company = 'owner'`,
    [req.user.id]).map((r) => Number(r.company_id));
  const partyOfThisOrder = [order.buyer_company_id, order.supplier_company_id,
    ...query('SELECT carrier_company_id FROM shipments WHERE order_id = ?', [order.id]).map((r) => r.carrier_company_id)]
    .map(Number);
  const isOfficerOfAParty = officerOf.some((id) => partyOfThisOrder.includes(id) && mine.includes(id));
  if (!isOfficerOfAParty) throw forbidden('Only an owner of a party company can change the order status');
}

// Shipment progress graph. `delivered` is deliberately absent: it is reachable
// only through POST /shipments/:id/proof, which requires the OTP. Publishing
// `delivered` through the free-form events endpoint bypassed the proof entirely.
const SHIPMENT_TRANSITIONS = {
  booked: ['picked_up', 'cancelled'],
  picked_up: ['in_transit', 'cancelled'],
  in_transit: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};
const SHIPMENT_EVENT_STATUSES = ['picked_up', 'in_transit', 'out_for_delivery', 'cancelled'];

function assertTransition(kind, from, to, table) {
  const map = kind === 'rfq' ? RFQ_TRANSITIONS
    : kind === 'shipment' ? SHIPMENT_TRANSITIONS
      : ORDER_TRANSITIONS;
  const allowed = map[from] || [];
  if (!allowed.includes(to)) {
    throw conflict(`Illegal ${kind} transition: ${from} -> ${to} (allowed: ${allowed.length ? allowed.join(', ') : 'none, state is final'})`);
  }
}

// Only a company officer (the owner, or super_admin) may commit the company to a
// purchase or move a delivery. Membership alone is enough to *read*; it is not
// enough to spend the company's money or accept goods on its behalf.
function assertCompanyOfficer(req, companyId) {
  if (req.roles.includes('super_admin')) return;
  const member = get('SELECT role_in_company FROM company_members WHERE user_id = ? AND company_id = ?',
    [req.user.id, Number(companyId)]);
  if (!member) throw notFound('Resource');
  if (member.role_in_company !== 'owner') throw forbidden('Only the company owner can perform this action');
}

function myCompanyIds(userId) {
  return query('SELECT company_id FROM company_members WHERE user_id = ?', [userId]).map(r => r.company_id);
}
function assertCompanyAccess(req, companyId) {
  if (req.roles.includes('super_admin')) return;
  if (!myCompanyIds(req.user.id).includes(Number(companyId))) throw forbidden('No access to this company');
}

// ── Object-level authorisation (BOLA/IDOR) ─────────────────────────────────
// A 403 would confirm that the object exists; for objects the caller is not a
// party to we answer 404 so identifiers cannot be probed. The decision is made
// *before* any row detail is returned, and every check below is per-object.
function isParticipant(req, ...companyIds) {
  if (req.roles.includes('super_admin')) return true;
  const mine = myCompanyIds(req.user.id);
  return companyIds.filter((id) => id != null).some((id) => mine.includes(Number(id)));
}
function assertParticipant(req, ...companyIds) {
  if (!isParticipant(req, ...companyIds)) throw notFound('Resource');
}
// An RFQ is visible to the buying company and to the companies it was addressed
// to. `rfq_recipients` is empty on a broadcast RFQ, which stays buyer-only here.
function rfqVisibleTo(req, rfq) {
  if (isParticipant(req, rfq.buyer_company_id)) return true;
  const mine = myCompanyIds(req.user.id);
  if (!mine.length) return false;
  return query(
    `SELECT 1 FROM rfq_recipients WHERE rfq_id = ? AND company_id IN (${mine.map(() => '?').join(',')})`,
    [rfq.id, ...mine]).length > 0;
}
function assertRfqVisible(req, rfq) {
  if (!rfqVisibleTo(req, rfq)) throw notFound('RFQ');
}
function participantCompanyIds(order) {
  const ids = [order.buyer_company_id, order.supplier_company_id];
  for (const s of query('SELECT carrier_company_id FROM shipments WHERE order_id = ?', [order.id])) {
    if (s.carrier_company_id != null) ids.push(s.carrier_company_id);
  }
  return ids;
}
function assertOrderParty(req, order) {
  assertParticipant(req, ...participantCompanyIds(order));
}
// Bid confidentiality. The buying company owns the comparison; a supplier sees
// only its own line and can never read a rival's price. A blind RFQ (`is_blind`)
// hides supplier identities from the buyer as well until the award.
function visibleQuotesFor(req, rfq) {
  const all = query('SELECT * FROM quotes WHERE rfq_id = ? ORDER BY id', [rfq.id]);
  const isBuyer = isParticipant(req, rfq.buyer_company_id);
  if (isBuyer) return { quotes: all, showSupplierNames: !Number(rfq.is_blind) };
  const mine = myCompanyIds(req.user.id);
  return { quotes: all.filter((q) => mine.includes(Number(q.supplier_company_id))), showSupplierNames: true };
}
/**
 * Everyone with a legitimate interest in a shipment: the carrier, the two trading
 * parties, and — for a leg created by a hub — the consignees named on the
 * consolidation, plus the hub itself (which must be able to track what it dispatched).
 *
 * A hub leg has `order_id = NULL` by design (one vehicle, several buyers' goods), so
 * without this a consolidated dispatch would be invisible to the very companies whose
 * goods it carries: they could not see it, and could not confirm its delivery.
 */
function shipmentPartyIds(shipment) {
  const ids = [shipment.carrier_company_id];
  const order = shipment.order_id ? get('SELECT * FROM orders WHERE id = ?', [shipment.order_id]) : null;
  if (order) ids.push(order.buyer_company_id, order.supplier_company_id);
  if (shipment.id) {
    const cons = get('SELECT id, hub_id FROM hub_consolidations WHERE outbound_shipment_id = ?', [shipment.id]);
    if (cons) {
      for (const r of query('SELECT DISTINCT buyer_company_id FROM hub_consolidation_lines WHERE consolidation_id = ? AND buyer_company_id IS NOT NULL', [cons.id])) {
        ids.push(Number(r.buyer_company_id));
      }
      const hub = get('SELECT company_id FROM hub_locations WHERE id = ?', [cons.hub_id]);
      if (hub) ids.push(Number(hub.company_id));
    }
  }
  return ids;
}

function assertShipmentParty(req, shipment) {
  assertParticipant(req, ...shipmentPartyIds(shipment));
}

// ── Companies ──────────────────────────────────────────────────────────────
// Public-facing company fields. `commercial_reg`, `tax_id` and free-form contact
// details are business identifiers, not directory data: they are omitted from both
// the list and the detail view and only shown to members and admins.
const COMPANY_PUBLIC_FIELDS = [
  'id', 'name_ar', 'name_en', 'type', 'description_ar', 'description_en', 'website',
  'country_id', 'governorate_id', 'city_id', 'verification_status', 'is_verified', 'created_at',
];
function projectCompany(row, { full = false } = {}) {
  if (!row) return row;
  if (full) return row;
  const out = {};
  for (const key of COMPANY_PUBLIC_FIELDS) if (key in row) out[key] = row[key];
  return out;
}
// ── Shipments ──────────────────────────────────────────────────────────────
// `otp_hash` is a sha256 of a six-digit code: with no salt it can be reversed by
// trying all 900k codes in under a second, so a leaked hash is a leaked OTP. It
// must never leave the database. The column is removed from every read rather
// than relying on each handler to remember, because `SELECT *` makes the leak
// re-appear the moment a new route copies the pattern.
const SHIPMENT_SECRET_FIELDS = ['otp_hash'];
function projectShipment(row) {
  if (!row) return row;
  const out = { ...row };
  for (const key of SHIPMENT_SECRET_FIELDS) delete out[key];
  return out;
}

/** Full record only for a member of that company or a platform admin. */
function canSeeCompanyDetail(req, companyId) {
  if (req.roles.includes('super_admin')) return true;
  return myCompanyIds(req.user.id).includes(Number(companyId));
}

router.get('/companies', authRequired, (req, res, next) => {
  try {
    // The company directory is the most harvestable surface in the product: every
    // row is a real business with a commercial register and a tax id. It is listed
    // under an hourly budget, and each row is projected to the public whitelist
    // unless the caller is a member of that company or an admin.
    const p = disclosure.paging(req, { bucket: 'company.list' });
    const total = query('SELECT COUNT(*) AS c FROM companies WHERE deleted_at IS NULL')[0].c;
    const rows = p.keyset
      ? query('SELECT * FROM companies WHERE deleted_at IS NULL AND id < ? ORDER BY id DESC LIMIT ?', [p.afterId, p.limit])
      : query('SELECT * FROM companies WHERE deleted_at IS NULL ORDER BY id DESC LIMIT ? OFFSET ?', [p.limit, p.offset]);
    const data = rows.map((r) => projectCompany(r, { full: canSeeCompanyDetail(req, r.id) }));
    if (p.keyset) {
      return res.json({
        data,
        limit: p.limit,
        next_after_id: data.length === p.limit ? Number(data[data.length - 1].id) : null,
        budget: disclosure.remaining(req, 'company.list'),
      });
    }
    paged(res, data, total, p.page, p.limit);
  } catch (e) { next(e); }
});
const companySchema = z.object({
  name_ar: z.string().min(1), name_en: z.string().optional(), legal_name: z.string().optional(),
  type: z.enum(['factory', 'manufacturer', 'supplier', 'distributor', 'importer', 'trader', 'contractor', 'service_provider', 'maintenance', 'installation', 'logistics', 'freight']).default('supplier'),
  description_ar: z.string().optional(), description_en: z.string().optional(),
  website: z.string().optional(), email: z.string().email().optional(), phone: z.string().optional(),
  commercial_reg: z.string().optional(), tax_id: z.string().optional(),
  country_id: z.number().int().optional(), governorate_id: z.number().int().optional(), city_id: z.number().int().optional(),
  address: z.string().optional(),
});
router.post('/companies', authRequired, validate(companySchema), (req, res, next) => {
  try {
    const d = req.validated;
    const { id } = run(`INSERT INTO companies (name_ar, name_en, legal_name, type, description_ar, description_en, website, email, phone, commercial_reg, tax_id, country_id, governorate_id, city_id, address)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [d.name_ar, d.name_en || null, d.legal_name || null, d.type, d.description_ar || null, d.description_en || null, d.website || null, d.email || null, d.phone || null, d.commercial_reg || null, d.tax_id || null, d.country_id || null, d.governorate_id || null, d.city_id || null, d.address || null]);
    run('INSERT INTO company_members (company_id, user_id, role_in_company) VALUES (?,?,?)', [id, req.user.id, 'owner']);
    audit(req.user.id, 'company.create', 'company', id, null, d, req.ip);
    res.status(201).json({ data: get('SELECT * FROM companies WHERE id = ?', [id]) });
  } catch (e) { next(e); }
});
router.get('/companies/:id', authRequired, (req, res, next) => {
  try {
    const c = get('SELECT * FROM companies WHERE id = ? AND deleted_at IS NULL', [req.params.id]);
    if (!c) throw notFound('Company');
    const full = canSeeCompanyDetail(req, c.id);
    // The member list used to be returned to anonymous callers, complete with
    // every member's email address. Names and roles are visible to members and
    // admins; email addresses only to the company itself.
    const members = full
      ? query(`SELECT u.id, u.full_name, ${req.roles.includes('super_admin') ? 'u.email,' : ''} cm.role_in_company
               FROM users u JOIN company_members cm ON cm.user_id=u.id WHERE cm.company_id=?`, [c.id])
      : [];
    res.json({ data: { ...projectCompany(c, { full }), members } });
  } catch (e) { next(e); }
});
router.patch('/companies/:id/verify', authRequired, requirePermission('companies.verify'), (req, res, next) => {
  try {
    const { verification_status } = z.object({ verification_status: z.enum(['pending', 'verified', 'rejected']) }).parse(req.body);
    const before = get('SELECT * FROM companies WHERE id = ?', [req.params.id]);
    if (!before) throw notFound('Company');
    run('UPDATE companies SET verification_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [verification_status, req.params.id]);
    const after = get('SELECT * FROM companies WHERE id = ?', [req.params.id]);
    audit(req.user.id, 'company.verify', 'company', req.params.id, before, after, req.ip);
    res.json({ data: after });
  } catch (e) { next(e); }
});

// ── RFQ ────────────────────────────────────────────────────────────────────
const rfqSchema = z.object({
  buyer_company_id: z.number().int(), type: z.enum(['product', 'service', 'logistics']).default('product'),
  title: z.string().min(1), is_blind: z.boolean().default(false),
  delivery_governorate_id: z.number().int().nullable().optional(), delivery_city_id: z.number().int().nullable().optional(),
  delivery_address: z.string().optional(), needed_by: z.string().optional(),
  items: z.array(z.object({
    product_id: z.number().int().nullable().optional(), service_id: z.number().int().nullable().optional(),
    description: z.string().min(1), qty: z.number().positive().default(1), unit_id: z.number().int().nullable().optional(), specs: z.string().optional(),
  })).min(1),
  recipient_company_ids: z.array(z.number().int()).optional(),
  // Phase 4. 'manual' preserves the existing behaviour exactly: the caller
  // supplies recipients and the matcher is never invoked.
  matching_mode: z.enum(['manual', 'matched', 'manual_and_matched']).default('manual'),
  required_services: z.array(z.enum(['shipping', 'installation', 'maintenance', 'consulting'])).optional(),
  quote_deadline: z.string().optional(),
});
router.post('/rfqs', authRequired, requireFeature('create_rfq'), validate(rfqSchema), (req, res, next) => {
  try {
    const d = req.validated;
    assertCompanyAccess(req, d.buyer_company_id);
    const id = transaction(() => {
      const { id: rid } = run(`INSERT INTO rfqs (buyer_company_id, created_by, type, title, is_blind, delivery_governorate_id, delivery_city_id, delivery_address, needed_by, status, matching_mode, quote_deadline, required_services)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [d.buyer_company_id, req.user.id, d.type, d.title, d.is_blind ? 1 : 0, d.delivery_governorate_id || null, d.delivery_city_id || null, d.delivery_address || null, d.needed_by || null, 'open',
          d.matching_mode, d.quote_deadline || null, (d.required_services || []).join(',') || null]);
      for (const it of d.items) run('INSERT INTO rfq_items (rfq_id, product_id, service_id, description, qty, unit_id, specs) VALUES (?,?,?,?,?,?,?)',
        [rid, it.product_id || null, it.service_id || null, it.description, it.qty, it.unit_id || null, it.specs || null]);
      for (const cid of (d.recipient_company_ids || [])) run('INSERT INTO rfq_recipients (rfq_id, company_id) VALUES (?,?)', [rid, cid]);
      return rid;
    });
    audit(req.user.id, 'rfq.create', 'rfq', id, null, d, req.ip);

    // ── Manual recipients (the pre-existing behaviour, unchanged) ────────────
    if (d.matching_mode !== 'matched') {
      for (const cid of (d.recipient_company_ids || [])) {
        const members = query('SELECT user_id FROM company_members WHERE company_id = ?', [cid]);
        for (const m of members) notify(m.user_id, 'rfq', 'طلب عرض سعر جديد', 'New RFQ', d.title, d.title, 'rfq', id);
      }
    }

    // ── Matched recipients (Phase 4) ─────────────────────────────────────────
    // The matcher runs inside the same request, and the suppliers it selects are
    // written to rfq_recipients so the EXISTING quote authorisation ("the quoting
    // company must be addressed by this RFQ") keeps working unchanged. Without
    // this, a matched supplier would be notified but refused at quote time.
    let matchSummary = null;
    // `matching.auto_match` can switch automatic matching off without breaking the
    // request: the RFQ is still created and its explicit recipients still notified,
    // and the response says matching was skipped and why.
    const autoMatch = d.matching_mode !== 'manual' && flags.isEnabled('matching.auto_match');
    if (d.matching_mode !== 'manual' && !autoMatch) {
      matchSummary = { matched: 0, added: 0, notified: 0, excluded: 0, skipped: 'matching.auto_match' };
    }
    if (autoMatch) {
      // NOT rate-limited. Creating a request is the primary, ordinary workflow; a
      // buyer composing several RFQs in a row is normal, so counting these refused
      // legitimate users (it broke four existing tests before this was scoped).
      // The expensive operation that gets a budget is the explicit re-run below.
      const result = matching.matchRfq(id, { persist: true });
      if (!result.error) {
        let added = 0;
        for (const m of result.matched) {
          if (!get('SELECT 1 AS x FROM rfq_recipients WHERE rfq_id = ? AND company_id = ?', [id, m.company_id])) {
            run('INSERT INTO rfq_recipients (rfq_id, company_id) VALUES (?,?)', [id, m.company_id]);
            added += 1;
          }
        }
        const notified = flags.isEnabled('matching.notify')
          ? notifications.notifyMatchedSuppliers(get('SELECT * FROM rfqs WHERE id = ?', [id]), result.matched, req.user.id)
          : 0;
        matchSummary = { matched: result.matched.length, added, notified, excluded: result.excluded.length };
        audit(req.user.id, 'rfq.match', 'rfq', id, null, matchSummary, req.ip);
      } else {
        matchSummary = { error: result.error, matched: 0, added: 0, notified: 0 };
      }
    }

    res.status(201).json({
      data: { ...get('SELECT * FROM rfqs WHERE id = ?', [id]), matching: matchSummary },
    });
  } catch (e) { next(e); }
});
router.get('/rfqs', authRequired, (req, res) => {
  const { page, limit } = pagination(req);
  const mine = myCompanyIds(req.user.id);
  const isAdmin = req.roles.includes('super_admin');
  // A user with no company membership owns nothing. Returning the full table in
  // that case (the previous behaviour, because the filter was guarded by
  // `mine.length`) exposed every RFQ in the system to any registered account.
  if (!isAdmin && mine.length === 0) return paged(res, [], 0, page, limit);
  let where = 'r.deleted_at IS NULL'; const params = [];
  if (!isAdmin) { where += ' AND (r.buyer_company_id IN (' + mine.map(() => '?').join(',') + ') OR r.id IN (SELECT rfq_id FROM rfq_recipients WHERE company_id IN (' + mine.map(() => '?').join(',') + ')))'; params.push(...mine, ...mine); }
  if (req.query.status) { where += ' AND r.status = ?'; params.push(req.query.status); }
  const total = query(`SELECT COUNT(*) AS c FROM rfqs r WHERE ${where}`, params)[0].c;
  const rows = query(`SELECT r.*, c.name_ar AS buyer_ar,
      (SELECT COUNT(*) FROM quotes q WHERE q.rfq_id = r.id) AS quotes_count
    FROM rfqs r JOIN companies c ON c.id=r.buyer_company_id WHERE ${where} ORDER BY r.id DESC LIMIT ? OFFSET ?`, [...params, limit, (page - 1) * limit]);
  paged(res, rows, total, page, limit);
});
router.get('/rfqs/:id', authRequired, (req, res, next) => {
  try {
    const r = get('SELECT * FROM rfqs WHERE id = ? AND deleted_at IS NULL', [req.params.id]);
    if (!r) throw notFound('RFQ');
    assertRfqVisible(req, r);
    const items = query('SELECT * FROM rfq_items WHERE rfq_id = ?', [r.id]);
    // The invited-company list is the buyer's information. A recipient seeing it
    // would learn exactly which competitors were invited.
    const isBuyer = isParticipant(req, r.buyer_company_id);
    const recipients = isBuyer ? query('SELECT * FROM rfq_recipients WHERE rfq_id = ?', [r.id]) : [];
    const supplierName = (cid) => (get('SELECT name_ar FROM companies WHERE id = ?', [cid]) || {}).name_ar;
    const visible = visibleQuotesFor(req, r);
    const quotes = visible.quotes.map(q => {
      const t = quoteTotals(q.id);
      return { ...q,
        // Hiding only the display name still leaks the identity through
        // supplier_company_id and created_by, so a blind RFQ drops the supplier
        // identifiers entirely until the award.
        supplier_company_id: visible.showSupplierNames ? q.supplier_company_id : null,
        created_by: visible.showSupplierNames ? q.created_by : null,
        supplier_ar: visible.showSupplierNames ? supplierName(q.supplier_company_id) : null,
        currency: t.lines.length ? t.lines[0].currency : 'EGP',
        net_total: t.net, vat_total: t.vat, shipping_total: t.shipping, services_total: t.services, grand_total: t.grand };
    });
    // quotes_count reflects every bid, so a supplier can see how competitive the
    // RFQ is without seeing anyone else's price.
    const quotes_count = query('SELECT COUNT(*) AS c FROM quotes WHERE rfq_id = ?', [r.id])[0].c;
    res.json({ data: { ...r, items, recipients, quotes, quotes_count } });
  } catch (e) { next(e); }
});
router.patch('/rfqs/:id/status', authRequired, (req, res, next) => {
  try {
    const { status } = z.object({ status: z.enum(RFQ_STATUSES) }).parse(req.body);
    const before = get('SELECT * FROM rfqs WHERE id = ?', [req.params.id]);
    if (!before) throw notFound('RFQ');
    assertCompanyAccess(req, before.buyer_company_id);
    assertCompanyOfficer(req, before.buyer_company_id);
    if (status === 'awarded') throw conflict('An RFQ is awarded by accepting a quote, not by changing its status');
    if (status !== before.status) assertTransition('rfq', before.status, status);
    run('UPDATE rfqs SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [status, req.params.id]);
    audit(req.user.id, 'rfq.status', 'rfq', req.params.id, before, { status }, req.ip);
    res.json({ data: get('SELECT * FROM rfqs WHERE id = ?', [req.params.id]) });
  } catch (e) { next(e); }
});

// ── Quotes + compare ───────────────────────────────────────────────────────
const quoteSchema = z.object({
  supplier_company_id: z.number().int(), validity_days: z.number().int().positive().optional(),
  lines: z.array(z.object({ rfq_item_id: z.number().int().nullable().optional(), description: z.string().min(1), qty: z.number().positive().default(1), unit_price: z.number().nonnegative(), currency: z.string().length(3).default('EGP') })).min(1),
  add_ons: z.array(z.object({ kind: z.string().min(1), amount: z.number().nonnegative().default(0), currency: z.string().length(3).default('EGP'), note: z.string().optional() })).optional(),
  // Phase 6: structured commercial terms, kept as fields rather than free-form
  // add-ons because the buyer compares them (a shipping price in a note is not
  // comparable).
  includes_shipping: z.boolean().default(false),
  shipping_price: z.number().nonnegative().nullable().optional(),
  lead_days: z.number().int().nonnegative().nullable().optional(),
  warranty: z.string().max(500).optional(),
  payment_terms: z.string().max(500).optional(),
  notes: z.string().max(4000).optional(),
  paid_delivery: z.boolean().default(false),
  installation_available: z.boolean().default(false),
  installation_scope: z.string().max(2000).optional(),
  installation_days: z.number().int().nonnegative().nullable().optional(),
  delivery_governorate_ids: z.array(z.number().int().positive()).max(50).optional(),
  attachment_file_ids: z.array(z.number().int().positive()).max(10).optional(),
});
router.post('/rfqs/:id/quotes', authRequired, requireFeature('submit_quote'), validate(quoteSchema), (req, res, next) => {
  try {
    const rfq = get('SELECT * FROM rfqs WHERE id = ? AND deleted_at IS NULL', [req.params.id]);
    if (!rfq) throw notFound('RFQ');
    // The quoting company must itself be addressed by the RFQ, and the RFQ must
    // still be open: otherwise anyone could quote on anyone's request.
    assertCompanyAccess(req, req.validated.supplier_company_id);
    assertRfqVisible(req, rfq);
    const addressed = query('SELECT 1 FROM rfq_recipients WHERE rfq_id = ? AND company_id = ?',
      [rfq.id, req.validated.supplier_company_id]).length > 0;
    if (!addressed && !req.roles.includes('super_admin')) throw notFound('RFQ');
    if (!['open', 'quoted'].includes(rfq.status)) throw conflict('RFQ is not open for quotes');
    const d = req.validated;
    // Phase 6: "I include installation" or "shipping is included" is a commercial
    // promise the buyer compares and plans around, so it must carry substance.
    // A bare boolean would let a supplier claim an included service with no scope,
    // no price and no delivery area — and the landed-cost comparison would then
    // treat it as free.
    if (d.installation_available && !String(d.installation_scope || '').trim()) {
      throw badRequest('installation_scope is required when installation is offered');
    }
    if (d.includes_shipping) {
      const hasPrice = d.shipping_price != null;
      const hasArea = (d.delivery_governorate_ids || []).length > 0;
      if (!hasPrice && !hasArea) {
        throw badRequest('An offer that includes shipping needs a shipping price or the governorates it covers');
      }
    }
    if (d.paid_delivery && !d.includes_shipping) {
      throw badRequest('paid_delivery describes shipping, so includes_shipping must be true');
    }
    // A quote line may only reference an item that belongs to THIS RFQ. Without
    // this check any integer was accepted, so a line could be linked to another
    // request's item (or to nothing meaningful) and corrupt the comparison.
    for (const line of d.lines) {
      if (line.rfq_item_id == null) continue;
      const belongs = get('SELECT id FROM rfq_items WHERE id = ? AND rfq_id = ?', [line.rfq_item_id, rfq.id]);
      if (!belongs) throw badRequest(`rfq_item_id ${line.rfq_item_id} does not belong to this RFQ`);
    }
    // Snapshot the ladder BEFORE this quote exists: "is this the new lowest" is a
    // question about the state that preceded it, so it must be answered first.
    const previous = pricing.computeRfqIntelligence(rfq.id, quoteTotals, { persist: false });

    let id;
    let totals;
    transaction(() => {
      const { id: qid } = run(`INSERT INTO quotes (rfq_id, supplier_company_id, created_by, validity_days, status,
          includes_shipping, shipping_price, lead_days, warranty, payment_terms, notes, paid_delivery,
          installation_available, installation_scope, installation_days)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [rfq.id, d.supplier_company_id, req.user.id, d.validity_days || null, 'submitted',
          d.includes_shipping ? 1 : 0, d.shipping_price ?? null, d.lead_days ?? null,
          d.warranty || null, d.payment_terms || null, d.notes || null, d.paid_delivery ? 1 : 0,
          d.installation_available ? 1 : 0, d.installation_scope || null, d.installation_days ?? null]);
      for (const l of d.lines) run('INSERT INTO quote_lines (quote_id, rfq_item_id, description, qty, unit_price, currency) VALUES (?,?,?,?,?,?)',
        [qid, l.rfq_item_id || null, l.description, l.qty, l.unit_price, l.currency]);
      for (const a of (d.add_ons || [])) run('INSERT INTO quote_add_ons (quote_id, kind, amount, currency, note) VALUES (?,?,?,?,?)',
        [qid, a.kind, a.amount, a.currency, a.note || null]);
      // Delivery areas: validate each governorate exists before writing, so a bad
      // id cannot leave a partially covered offer behind.
      for (const gid of (d.delivery_governorate_ids || [])) {
        if (!get('SELECT id FROM governorates WHERE id = ?', [gid])) throw badRequest(`Unknown governorate: ${gid}`);
        run('INSERT INTO quote_delivery_areas (quote_id, governorate_id, shipping_price) VALUES (?,?,?)',
          [qid, gid, d.shipping_price ?? null]);
      }
      // Attachments must be files the caller may already read; otherwise a
      // supplier could attach (and thus expose) another company's document.
      for (const fid of (d.attachment_file_ids || [])) {
        const file = get('SELECT * FROM files WHERE id = ?', [fid]);
        if (!file) throw badRequest(`Unknown file: ${fid}`);
        if (Number(file.owner_user_id) !== Number(req.user.id)) throw forbidden('You may only attach your own files');
        run('INSERT INTO file_links (file_id, entity_kind, entity_id) VALUES (?,?,?)', [fid, 'quote', qid]);
      }
      id = qid;
      totals = quoteTotals(qid);
    });

    // Phase 7: recompute the ladder with the new quote included, and record it.
    const after = pricing.computeRfqIntelligence(rfq.id, quoteTotals, { persist: true });
    const landed = after.ladder.find((r) => Number(r.quote_id) === Number(id));
    const lowestCheck = pricing.isNewLowest(landed ? landed.landed_total : 0, previous.ladder);
    run('UPDATE rfqs SET status = \'quoted\', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = \'open\'', [rfq.id]);
    audit(req.user.id, 'quote.create', 'quote', id, null,
      { supplier_company_id: d.supplier_company_id, lines: d.lines.length, landed_total: landed && landed.landed_total }, req.ip);
    notifications.notifyQuoteReceived(rfq, { id }, {
      isLowest: lowestCheck.isLowest,
      totals: {
        grand: totals.grand,
        delta: lowestCheck.delta ?? null,
        percent: lowestCheck.percent ?? null,
      },
    });
    res.status(201).json({
      data: {
        ...get('SELECT * FROM quotes WHERE id = ?', [id]),
        landed_total: landed ? landed.landed_total : null,
        is_lowest: landed ? landed.is_lowest : false,
        is_best_value: landed ? landed.is_best_value : false,
      },
    });
  } catch (e) { next(e); }
});
function quoteTotals(quoteId) {
  const lines = query('SELECT * FROM quote_lines WHERE quote_id = ?', [quoteId]);
  const addOns = query('SELECT * FROM quote_add_ons WHERE quote_id = ?', [quoteId]);
  const net = lines.reduce((s, l) => s + Number(l.qty) * Number(l.unit_price), 0);
  const byKind = {};
  for (const a of addOns) byKind[a.kind] = (byKind[a.kind] || 0) + Number(a.amount);
  const vat = byKind['vat'] || 0;
  // Phase 6 stores shipping as a structured column, not an add-on. Reading only
  // the add-ons left `shipping_price` out of the quote totals, so an order built
  // from an accepted quote was invoiced SHORT by the delivery price (the landed
  // cost used for comparison included it, the order did not). The quoted shipping
  // price wins; a legacy shipping add-on is the fallback.
  const quote = get('SELECT includes_shipping, shipping_price FROM quotes WHERE id = ?', [quoteId]);
  const shipping = Number(quote && quote.includes_shipping)
    ? Number((quote && quote.shipping_price) ?? byKind['shipping'] ?? 0)
    : (byKind['shipping'] || 0);
  const services = Object.entries(byKind).filter(([k]) => !['vat', 'shipping'].includes(k)).reduce((s, [, v]) => s + v, 0);
  return { net, vat, shipping, services, grand: net + vat + shipping + services, lines, addOns };
}
router.get('/rfqs/:id/compare', authRequired, (req, res, next) => {
  try {
    const rfq = get('SELECT * FROM rfqs WHERE id = ?', [req.params.id]);
    if (!rfq) throw notFound('RFQ');
    assertRfqVisible(req, rfq);
    const visible = visibleQuotesFor(req, rfq);
    const buyerOnly = isParticipant(req, rfq.buyer_company_id);

    // Phase 7: landed cost, best value, delta and percentage come from the
    // server's own computation over the quote's parts — never from the client
    // and never from a stored number a caller could influence.
    const intelligence = pricing.computeRfqIntelligence(rfq.id, quoteTotals, { persist: true });
    const byId = new Map(intelligence.ladder.map((r) => [Number(r.quote_id), r]));

    const compared = visible.quotes.map((row) => {
      const q = get('SELECT q.*, c.name_ar AS supplier_ar, c.verification_status FROM quotes q JOIN companies c ON c.id=q.supplier_company_id WHERE q.id=?', [row.id]);
      const intel = byId.get(Number(row.id)) || null;
      return {
        ...q,
        // Blind RFQs hide who quoted, and that masking must survive the upgrade.
        supplier_company_id: visible.showSupplierNames ? q.supplier_company_id : null,
        created_by: visible.showSupplierNames ? q.created_by : null,
        supplier_ar: visible.showSupplierNames ? q.supplier_ar : null,
        verification_status: visible.showSupplierNames ? q.verification_status : null,
        totals: quoteTotals(q.id),
        // Phase 3: a revised offer must be visibly a revision in the comparison. A
        // price that silently changes between two reads is worse than no comparison:
        // the buyer cannot tell "the price moved" from "I misread it".
        version: Number(q.current_version || 1),
        revised: Number(q.current_version || 1) > 1,
        intelligence: intel ? {
          landed_total: intel.landed_total,
          is_lowest: intel.is_lowest,
          is_best_value: intel.is_best_value,
          value_score: intel.value_score,
          delta_from_lowest: intel.delta_from_lowest,
          percent_from_lowest: intel.percent_from_lowest,
          ladder_position: intel.ladder_position,
        } : null,
      };
    });

    // Sorted by landed cost so the buyer reads the cheapest first. A price-only
    // ranking would hide the trade-off, so best value is flagged separately.
    compared.sort((a, b) => {
      const av = a.intelligence ? a.intelligence.landed_total : Infinity;
      const bv = b.intelligence ? b.intelligence.landed_total : Infinity;
      return av - bv;
    });

    res.json({
      data: {
        rfq: { ...rfq, matching_mode: rfq.matching_mode, quote_deadline: rfq.quote_deadline },
        quotes: compared,
        summary: buyerOnly ? {
          count: compared.length,
          lowest_landed: intelligence.ladder.length ? intelligence.ladder[0].landed_total : null,
          best_value_quote_id: intelligence.best ? Number(intelligence.best.quote.id) : null,
          // Shown in the UI so the buyer knows what "best value" means.
          value_weights: pricing.VALUE,
        } : {
          // A supplier sees only its own offer: how many quotes exist and which
          // one is cheapest are the buyer's information, and the cheapest landed
          // total would disclose a competitor's price.
          count: compared.length,
          lowest_landed: compared.length ? compared[0].intelligence.landed_total : null,
          best_value_quote_id: null,
          value_weights: pricing.VALUE,
        },
      },
    });
  } catch (e) { next(e); }
});

// ── Orders ─────────────────────────────────────────────────────────────────
router.post('/quotes/:id/accept', authRequired, (req, res, next) => {
  try {
    const q = get('SELECT * FROM quotes WHERE id = ?', [req.params.id]);
    if (!q) throw notFound('Quote');
    const rfq = get('SELECT * FROM rfqs WHERE id = ?', [q.rfq_id]);
    assertCompanyAccess(req, rfq.buyer_company_id);
    assertCompanyOfficer(req, rfq.buyer_company_id);
    // One RFQ, one award. Checking the quote's own status was not enough: each
    // quote has its own status, so accepting two *different* quotes on the same
    // RFQ created two orders and awarded the same request twice.
    if (rfq.status === 'awarded') throw conflict('This RFQ has already been awarded');
    const t = quoteTotals(q.id);
    const id = transaction(() => {
      // Claim the QUOTE and the RFQ atomically. The quote guard stops the same
      // bid being accepted twice; the RFQ guard stops two different bids being
      // awarded concurrently. PostgreSQL blocks the second row lock, SQLite
      // serialises writers, and the loser gets 0 changed rows.
      const claimedQuote = run("UPDATE quotes SET status = 'accepted', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'submitted'", [q.id]);
      if (claimedQuote.changes !== 1) throw conflict('Quote is not open for acceptance');
      const claimedRfq = run("UPDATE rfqs SET status = 'awarded', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('open', 'quoted')", [rfq.id]);
      if (claimedRfq.changes !== 1) throw conflict('This RFQ has already been awarded');
      const { id: oid } = run(`INSERT INTO orders (quote_id, rfq_id, buyer_company_id, supplier_company_id, currency, net_total, vat_total, shipping_total, services_total, grand_total, status)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [q.id, rfq.id, rfq.buyer_company_id, q.supplier_company_id, 'EGP', t.net, t.vat, t.shipping, t.services, t.grand, 'confirmed']);
      for (const l of t.lines) run('INSERT INTO order_items (order_id, description, qty, unit_price, currency) VALUES (?,?,?,?,?)',
        [oid, l.description, l.qty, l.unit_price, l.currency]);
      run('INSERT INTO order_status_history (order_id, from_status, to_status, changed_by) VALUES (?,?,?,?)', [oid, null, 'confirmed', req.user.id]);
      for (const other of query("SELECT id FROM quotes WHERE rfq_id = ? AND id <> ? AND status = 'submitted'", [rfq.id, q.id])) {
        run("UPDATE quotes SET status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE id = ?", [other.id]);
      }
      return oid;
    });
    audit(req.user.id, 'order.create', 'order', id, null, { quote_id: q.id, grand_total: t.grand }, req.ip);
    const suppliers = query('SELECT user_id FROM company_members WHERE company_id = ?', [q.supplier_company_id]);
    for (const s of suppliers) notify(s.user_id, 'order', 'طلب جديد مؤكد', 'New confirmed order', rfq.title, rfq.title, 'order', id);
    res.status(201).json({ data: get('SELECT * FROM orders WHERE id = ?', [id]) });
  } catch (e) { next(e); }
});
router.get('/orders', authRequired, (req, res) => {
  const { page, limit } = pagination(req);
  const mine = myCompanyIds(req.user.id);
  const isAdmin = req.roles.includes('super_admin');
  if (!isAdmin && mine.length === 0) return paged(res, [], 0, page, limit);
  // Never start from `1=1`: the previous default exposed every order to a user
  // who belonged to no company at all.
  let where = '(buyer_company_id IN (' + mine.map(() => '?').join(',') + ') OR supplier_company_id IN (' + mine.map(() => '?').join(',') + '))';
  const params = [...mine, ...mine];
  if (isAdmin) { where = '1=1'; params.length = 0; }
  if (req.query.status) { where += ' AND status = ?'; params.push(req.query.status); }
  const total = query(`SELECT COUNT(*) AS c FROM orders WHERE ${where}`, params)[0].c;
  const rows = query(`SELECT o.*, b.name_ar AS buyer_ar, s.name_ar AS supplier_ar FROM orders o
    JOIN companies b ON b.id=o.buyer_company_id JOIN companies s ON s.id=o.supplier_company_id
    WHERE ${where} ORDER BY o.id DESC LIMIT ? OFFSET ?`, [...params, limit, (page - 1) * limit]);
  paged(res, rows, total, page, limit);
});
router.get('/orders/:id', authRequired, (req, res, next) => {
  try {
    const o = get('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!o) throw notFound('Order');
    assertOrderParty(req, o);
    const items = query('SELECT * FROM order_items WHERE order_id = ?', [o.id]);
    const history = query('SELECT * FROM order_status_history WHERE order_id = ? ORDER BY id', [o.id]);
    const shipments = query('SELECT * FROM shipments WHERE order_id = ?', [o.id]).map(projectShipment);
    res.json({ data: { ...o, items, history, shipments } });
  } catch (e) { next(e); }
});
router.patch('/orders/:id/status', authRequired, (req, res, next) => {
  try {
    const { status, note } = z.object({ status: z.enum(ORDER_STATUSES), note: z.string().optional() }).parse(req.body);
    const before = get('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!before) throw notFound('Order');
    assertOrderParty(req, before);
    if (!req.roles.includes('super_admin')) {
      // Not every party may perform every step, and the previous rule (buyer
      // owner only) wrongly blocked a supplier from preparing its own order.
      assertOrderActor(req, before, status);
    }
    if (status !== before.status) assertTransition('order', before.status, status);
    run('UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [status, req.params.id]);
    run('INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, note) VALUES (?,?,?,?,?)',
      [req.params.id, before.status, status, req.user.id, note || null]);
    // 'completed' is the only state a rating may rest on, so it is also the only
    // moment the completion certificate may be written. Writing it here — at the one
    // transition that reaches 'completed', in the same request as the UPDATE — means
    // no other path (present or future) can produce a completed order without one,
    // and no incomplete order can acquire one.
    if (status === 'completed' && before.status !== 'completed') {
      ratingsMod.certifyCompleted({
        id: Number(req.params.id),
        status,
        buyer_company_id: before.buyer_company_id,
        supplier_company_id: before.supplier_company_id,
      });
    }
    audit(req.user.id, 'order.status', 'order', req.params.id, before, { status }, req.ip);
    res.json({ data: get('SELECT * FROM orders WHERE id = ?', [req.params.id]) });
  } catch (e) { next(e); }
});

// ── Shipments (logistics) ──────────────────────────────────────────────────
const shipSchema = z.object({
  carrier_company_id: z.number().int(), vehicle_id: z.number().int().nullable().optional(),
  pickup_address: z.string().optional(), drop_address: z.string().optional(),
  pickup_governorate_id: z.number().int().nullable().optional(), drop_governorate_id: z.number().int().nullable().optional(),
  cargo: z.string().optional(),
});
router.post('/orders/:id/shipments', authRequired, validate(shipSchema), (req, res, next) => {
  try {
    const order = get('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!order) throw notFound('Order');
    // Only the two trading parties (or an admin) may book a shipment, and only an
    // officer of one of them may commit the company to a delivery cost.
    assertParticipant(req, order.buyer_company_id, order.supplier_company_id);
    assertCompanyOfficer(req, isParticipant(req, order.buyer_company_id) ? order.buyer_company_id : order.supplier_company_id);
    const d = req.validated;

    // A carrier id used to be stored unvalidated: any integer was accepted, so a
    // nonexistent company produced a 500 and a *supplier* could be registered as
    // the carrier, which then granted it the carrier's read/write rights.
    const carrier = get('SELECT id, type, name_ar, deleted_at FROM companies WHERE id = ?', [d.carrier_company_id]);
    if (!carrier || carrier.deleted_at) throw badRequest(`Unknown carrier company: ${d.carrier_company_id}`);
    if (!['logistics', 'freight'].includes(carrier.type)) {
      throw badRequest(`Company ${carrier.id} is not a carrier (type "${carrier.type}"; expected logistics or freight)`);
    }
    if (d.vehicle_id != null) {
      const vehicle = get('SELECT id FROM vehicles WHERE id = ?', [d.vehicle_id]);
      if (!vehicle) throw badRequest(`Unknown vehicle: ${d.vehicle_id}`);
    }

    // crypto.randomInt is uniform; Math.random is not suitable for a delivery code.
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
    const { id } = run(`INSERT INTO shipments (order_id, carrier_company_id, vehicle_id, pickup_address, drop_address, pickup_governorate_id, drop_governorate_id, cargo, status, otp_hash)
      VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [order.id, d.carrier_company_id, d.vehicle_id || null, d.pickup_address || null, d.drop_address || null, d.pickup_governorate_id || null, d.drop_governorate_id || null, d.cargo || null, 'booked', otpHash]);
    run('INSERT INTO shipment_events (shipment_id, status, created_by) VALUES (?,?,?)', [id, 'booked', req.user.id]);
    audit(req.user.id, 'shipment.create', 'shipment', id, null, d, req.ip);
    // The OTP is the *recipient's* proof of delivery, so it is returned only to
    // the buying company. Previously any booker received it, which handed the
    // supplier the code needed to mark its own delivery as received.
    // In production this travels out of band (notification/SMS), never in a log.
    const callerIsBuyer = isParticipant(req, order.buyer_company_id);
    const payload = projectShipment(get('SELECT * FROM shipments WHERE id = ?', [id]));
    if (callerIsBuyer) payload.delivery_otp = otp;
    res.status(201).json({ data: payload });
  } catch (e) { next(e); }
});
router.get('/shipments', authRequired, (req, res) => {
  const { page, limit } = pagination(req);
  const mine = myCompanyIds(req.user.id);
  const isAdmin = req.roles.includes('super_admin');
  let where = '1=1'; const params = [];
  if (!isAdmin) {
    if (!mine.length) return paged(res, [], 0, page, limit);
    const ph = mine.map(() => '?').join(',');
    where = `(s.carrier_company_id IN (${ph}) OR o.buyer_company_id IN (${ph}) OR o.supplier_company_id IN (${ph}))`;
    params.push(...mine, ...mine, ...mine);
  }
  const total = query(`SELECT COUNT(*) AS c FROM shipments s LEFT JOIN orders o ON o.id=s.order_id WHERE ${where}`, params)[0].c;
  const rows = query(`SELECT s.* FROM shipments s LEFT JOIN orders o ON o.id=s.order_id WHERE ${where} ORDER BY s.id DESC LIMIT ? OFFSET ?`,
    [...params, limit, (page - 1) * limit]);
  paged(res, rows.map(projectShipment), total, page, limit);
});
router.post('/shipments/:id/events', authRequired, (req, res, next) => {
  try {
    // `status` was a free-form string, which let any party publish `delivered` and
    // bypass the OTP proof entirely. The vocabulary is now fixed and `delivered`
    // is not in it: that state is reachable only through POST /proof.
    const { status, note } = z.object({
      status: z.enum(SHIPMENT_EVENT_STATUSES), note: z.string().optional(),
    }).parse(req.body);
    const s = get('SELECT * FROM shipments WHERE id = ?', [req.params.id]);
    if (!s) throw notFound('Shipment');
    assertShipmentParty(req, s);
    if (status !== s.status) assertTransition('shipment', s.status, status);
    run('UPDATE shipments SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [status, req.params.id]);
    run('INSERT INTO shipment_events (shipment_id, status, note, created_by) VALUES (?,?,?,?)', [req.params.id, status, note || null, req.user.id]);
    audit(req.user.id, 'shipment.event', 'shipment', req.params.id, { status: s.status }, { status }, req.ip);
    res.json({ data: projectShipment(get('SELECT * FROM shipments WHERE id = ?', [req.params.id])) });
  } catch (e) { next(e); }
});
router.post('/shipments/:id/proof', authRequired, (req, res, next) => {
  try {
    const { otp } = z.object({ otp: z.string().min(4) }).parse(req.body);
    const s = get('SELECT * FROM shipments WHERE id = ?', [req.params.id]);
    if (!s) throw notFound('Shipment');
    assertShipmentParty(req, s);
    // The code is the recipient's: only a member of the buying company (or an
    // admin, or the carrier acting as an approved proxy) may present it.
    // Who is "the receiving company" for a hub-dispatched leg?
    //
    // A consolidated outbound leg has no order_id: it carries several buyers' goods in
    // one vehicle. Refusing everyone therefore made that leg impossible to close — the
    // delivery could never be proven, which is worse than the problem it was guarding
    // against. The consignee is the buyer named on the consolidation's line for that
    // leg. If no line names a buyer (an unattributed plan), the leg is confirmable
    // only by an admin, because there is no one else who could legitimately sign.
    let consigneeIds = [];
    if (s.order_id) {
      const order = get('SELECT buyer_company_id FROM orders WHERE id = ?', [s.order_id]);
      if (order) consigneeIds = [Number(order.buyer_company_id)];
    } else {
      const cons = get('SELECT id FROM hub_consolidations WHERE outbound_shipment_id = ?', [s.id]);
      if (cons) {
        consigneeIds = query('SELECT DISTINCT buyer_company_id FROM hub_consolidation_lines WHERE consolidation_id = ? AND buyer_company_id IS NOT NULL',
          [cons.id]).map((r) => Number(r.buyer_company_id));
      }
    }
    if (!req.roles.includes('super_admin') && !isParticipant(req, ...consigneeIds)) {
      throw forbidden('Only the receiving company can confirm delivery');
    }
    if (s.status === 'delivered') return res.json({ data: { verified: true, already: true, shipment: projectShipment(s) } });
    if (s.status === 'cancelled') throw conflict('A cancelled shipment cannot be confirmed as delivered');

    const ok = s.otp_hash === crypto.createHash('sha256').update(otp).digest('hex');
    if (!ok) {
      // A wrong code must not leave a durable "proof" behind, and it must be
      // auditable: the previous code inserted verified=0 and then threw, so every
      // failed guess wrote a row that looked like evidence.
      audit(req.user.id, 'shipment.proof_failed', 'shipment', req.params.id, null, { otp_verified: false }, req.ip);
      throw badRequest('Invalid OTP');
    }
    transaction(() => {
      run('INSERT INTO delivery_proofs (shipment_id, proof_type, verified) VALUES (?,?,?)', [req.params.id, 'otp', 1]);
      run('UPDATE shipments SET status = \'delivered\', updated_at = CURRENT_TIMESTAMP WHERE id = ?', [req.params.id]);
      run('INSERT INTO shipment_events (shipment_id, status, created_by) VALUES (?,?,?)', [req.params.id, 'delivered', req.user.id]);
    });
    audit(req.user.id, 'shipment.proof', 'shipment', req.params.id, null, { otp_verified: true }, req.ip);
    res.json({ data: { verified: true, shipment: projectShipment(get('SELECT * FROM shipments WHERE id = ?', [req.params.id])) } });
  } catch (e) { next(e); }
});

// ── Notifications ──────────────────────────────────────────────────────────
router.get('/notifications', authRequired, (req, res) => {
  const { page, limit } = pagination(req);
  const total = query('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ?', [req.user.id])[0].c;
  const rows = query('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?', [req.user.id, limit, (page - 1) * limit]);
  paged(res, rows, total, page, limit);
});
router.patch('/notifications/read-all', authRequired, (req, res, next) => {
  try {
    const { changes } = run('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [req.user.id]);
    res.json({ data: { updated: changes } });
  } catch (e) { next(e); }
});
router.patch('/notifications/:id/read', authRequired, (req, res, next) => {
  try {
    run('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
    res.json({ data: { ok: true } });
  } catch (e) { next(e); }
});


// ═══════════════════════════════════════════════════════════════════════════
// Phase 8 — multi-vendor cart and Master Orders
//
// A cart spans suppliers; an order cannot. So checkout splits the cart into one
// child order per supplier (plus a service leg and a shipment leg where the offer
// carries them) and hangs them all off a single master order. The split is one
// transaction: either every child order and the master exist, or nothing does.
//
// The existing single-supplier order flow (POST /quotes/:id/accept) is untouched
// and keeps working — its orders simply have a NULL master_order_id.
// ═══════════════════════════════════════════════════════════════════════════

// A master order progresses only when its children allow it:
//   placed     -> in_progress   at least one child is past `confirmed`
//   in_progress-> fulfilled     every child is `completed`
//   *          -> cancelled     only while no child has shipped
const MASTER_TRANSITIONS = {
  placed: ['in_progress', 'cancelled'],
  in_progress: ['fulfilled', 'cancelled'],
  fulfilled: [],
  cancelled: [],
};

const cartItemSchema = z.object({
  quote_id: z.number().int().positive(),
  quantity: z.number().positive().default(1),
  include_installation: z.boolean().default(false),
  note: z.string().max(1000).optional(),
});

/** The buyer company a cart belongs to, verified against the caller. */
function cartCompany(req) {
  const raw = req.query.buyer_company_id || (req.body && req.body.buyer_company_id);
  const ids = myCompanyIds(req.user.id);
  if (raw === undefined) {
    if (ids.length === 0) throw forbidden('You do not belong to a company');
    return Number(ids[0]);
  }
  const id = Number(raw);
  if (!ids.includes(id) && !req.roles.includes('super_admin')) throw forbidden('No access to this company');
  return id;
}

router.get('/cart', authRequired, (req, res, next) => {
  try {
    const buyer = cartCompany(req);
    const items = query(
      `SELECT ci.*, q.status AS quote_status, q.supplier_company_id, c.name_ar AS supplier_ar,
              q.includes_shipping, q.shipping_price, q.installation_available,
              q.installation_days, q.installation_scope, q.lead_days, q.warranty
         FROM cart_items ci
         JOIN quotes q ON q.id = ci.quote_id
         JOIN companies c ON c.id = q.supplier_company_id
        WHERE ci.buyer_company_id = ? ORDER BY ci.id`, [buyer]);
    // Totals are priced now, from the quote's current lines: a cart is a view, and
    // a view must not carry a stale price the buyer would hold us to.
    const priced = items.map((it) => {
      const t = quoteTotals(it.quote_id);
      const unit = it.quote_status === 'accepted' || t.net === 0 ? 0 : (t.net / Math.max(1, Number(it.quantity)));
      const line = { ...it, totals: t };
      line.line_net = round2(Number(it.quantity) * unit);
      line.line_installation = it.include_installation && it.installation_available
        ? round2(t.services) : 0;
      return line;
    });
    res.json({
      data: {
        buyer_company_id: buyer,
        items: priced,
        summary: {
          suppliers: new Set(priced.map((i) => Number(i.supplier_company_id))).size,
          net: round2(priced.reduce((a, i) => a + i.line_net, 0)),
          installation: round2(priced.reduce((a, i) => a + i.line_installation, 0)),
        },
      },
    });
  } catch (e) { next(e); }
});

router.post('/cart', authRequired, validate(cartItemSchema), (req, res, next) => {
  try {
    const buyer = cartCompany(req);
    const d = req.validated;
    const quote = get('SELECT * FROM quotes WHERE id = ?', [d.quote_id]);
    if (!quote) throw notFound('Quote');
    if (quote.status === 'withdrawn') throw badRequest('A withdrawn offer cannot be added to a cart');
    // A buyer cannot buy from itself, and a supplier must not silently place its
    // own offer in a cart on someone else's behalf.
    if (Number(quote.supplier_company_id) === buyer) throw badRequest('You cannot buy your own offer');
    if (d.include_installation && !Number(quote.installation_available)) {
      throw badRequest('This offer does not include installation');
    }
    // The unique index (buyer, quote, include_installation) is the real guard:
    // adding the same option twice increments rather than duplicating, and two
    // concurrent adds cannot create two lines.
    const existing = get('SELECT * FROM cart_items WHERE buyer_company_id = ? AND quote_id = ? AND include_installation = ?',
      [buyer, d.quote_id, d.include_installation ? 1 : 0]);
    if (existing) {
      run('UPDATE cart_items SET quantity = quantity + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [d.quantity, existing.id]);
      return res.json({ data: get('SELECT * FROM cart_items WHERE id = ?', [existing.id]) });
    }
    const { id } = run(
      `INSERT INTO cart_items (buyer_company_id, created_by, quote_id, quantity, include_installation, note)
       VALUES (?,?,?,?,?,?)`,
      [buyer, req.user.id, d.quote_id, d.quantity, d.include_installation ? 1 : 0, d.note || null]);
    res.status(201).json({ data: get('SELECT * FROM cart_items WHERE id = ?', [id]) });
  } catch (e) { next(e); }
});

router.patch('/cart/:id', authRequired, validate(z.object({
  quantity: z.number().positive().optional(),
  note: z.string().max(1000).optional(),
})), (req, res, next) => {
  try {
    const buyer = cartCompany(req);
    const item = get('SELECT * FROM cart_items WHERE id = ? AND buyer_company_id = ?', [req.params.id, buyer]);
    if (!item) throw notFound('Cart item');
    const d = req.validated;
    if (d.quantity !== undefined) {
      run('UPDATE cart_items SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [d.quantity, item.id]);
    }
    if (d.note !== undefined) {
      run('UPDATE cart_items SET note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [d.note, item.id]);
    }
    res.json({ data: get('SELECT * FROM cart_items WHERE id = ?', [item.id]) });
  } catch (e) { next(e); }
});

router.delete('/cart/:id', authRequired, (req, res, next) => {
  try {
    const buyer = cartCompany(req);
    const r = run('DELETE FROM cart_items WHERE id = ? AND buyer_company_id = ?', [req.params.id, buyer]);
    if (r.changes !== 1) throw notFound('Cart item');
    res.json({ data: { deleted: true } });
  } catch (e) { next(e); }
});

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

router.post('/cart/checkout', authRequired, validate(z.object({
  buyer_company_id: z.number().int().positive().optional(),
  // A client may not dictate the split: it is derived from the cart. The only
  // choice here is the idempotency key, so a double-tap does not buy twice.
  idempotency_key: z.string().min(8).max(120).optional(),
})), (req, res, next) => {
  try {
    const buyer = cartCompany(req);
    const key = req.validated.idempotency_key || null;
    // Idempotent checkout: the same key returns the master order it already made.
    if (key) {
      const prior = get('SELECT * FROM master_orders WHERE checkout_key = ?', [key]);
      if (prior) {
        return res.status(200).json({ data: { ...prior, child_orders: childOrdersOf(prior.id), replayed: true } });
      }
    }
    const items = query('SELECT * FROM cart_items WHERE buyer_company_id = ? ORDER BY id', [buyer]);
    if (items.length === 0) throw badRequest('The cart is empty');
    // Checkout is expensive (it writes N orders); count it per user first.
    flags.consumeOperation(req.user.id, 'cart.checkout', { detail: `buyer:${buyer}` });

    // Group by supplier: one child order per supplier is the whole point.
    const bySupplier = new Map();
    for (const it of items) {
      const quote = get('SELECT * FROM quotes WHERE id = ?', [it.quote_id]);
      if (!quote) throw badRequest(`Cart item ${it.id} points at a missing offer`);
      if (quote.status === 'withdrawn') throw badRequest(`Offer ${quote.id} was withdrawn; remove it from the cart`);
      const sid = Number(quote.supplier_company_id);
      if (!bySupplier.has(sid)) bySupplier.set(sid, []);
      bySupplier.get(sid).push({ item: it, quote });
    }

    // One supplier per order is always allowed; spanning several is the feature
    // this flag controls, so turning it off degrades to single-supplier carts
    // rather than breaking checkout entirely.
    if (bySupplier.size > 1 && !flags.isEnabled('cart.multi_vendor')) {
      throw forbidden('This deployment allows one supplier per order; split the cart');
    }

    const result = transaction(() => {
      const master = run(
        `INSERT INTO master_orders (buyer_company_id, created_by, currency, status, checkout_key)
         VALUES (?,?,'EGP','placed',?)`,
        [buyer, req.user.id, key]);
      // NOTE: checkout_key is added by the same migration; see 010.
      const masterId = master.id;
      const children = [];
      let net = 0; let vat = 0; let ship = 0; let services = 0;
      // child order id per supplier, so the service request can point at the line it came from
      const childIdBySupplier = new Map();

      for (const [supplierId, lines] of bySupplier) {
        const t = lines.reduce((acc, { quote }) => {
          const qt = quoteTotals(quote.id);
          return {
            net: acc.net + qt.net, vat: acc.vat + qt.vat,
            shipping: acc.shipping + qt.shipping, services: acc.services + qt.services,
            lines: acc.lines.concat(qt.lines),
          };
        }, { net: 0, vat: 0, shipping: 0, services: 0, lines: [] });
        const grand = round2(t.net + t.vat + t.shipping + t.services);
        const child = run(
          `INSERT INTO orders (master_order_id, order_kind, buyer_company_id, supplier_company_id,
             currency, net_total, vat_total, shipping_total, services_total, grand_total, status)
           VALUES (?,?,?,?,'EGP',?,?,?,?,?,'confirmed')`,
          [masterId, 'supplier', buyer, supplierId, round2(t.net), round2(t.vat), round2(t.shipping), round2(t.services), grand]);
        for (const l of t.lines) {
          run('INSERT INTO order_items (order_id, description, qty, unit_price, currency) VALUES (?,?,?,?,?)',
            [child.id, l.description, l.qty, l.unit_price, l.currency]);
        }
        run('INSERT INTO order_status_history (order_id, from_status, to_status, changed_by) VALUES (?,?,?,?)',
          [child.id, null, 'confirmed', req.user.id]);
        children.push(Number(child.id));
        childIdBySupplier.set(Number(supplierId), Number(child.id));
        net += t.net; vat += t.vat; ship += t.shipping; services += t.services;
      }

      run(`UPDATE master_orders SET net_total = ?, vat_total = ?, shipping_total = ?, services_total = ?,
             grand_total = ? WHERE id = ?`,
        [round2(net), round2(vat), round2(ship), round2(services), round2(net + vat + ship + services), masterId]);
      run('INSERT INTO master_order_status_history (master_order_id, from_status, to_status, changed_by) VALUES (?,?,?,?)',
        [masterId, null, 'placed', req.user.id]);

      // ── Phase 1: the service the buyer was charged for gets an order ──────
      //
      // Until now `include_installation` was priced into services_total and nothing
      // was written: money attached to no order, no owner and no state. This is that
      // missing record. It is written inside the same transaction as the sale, so a
      // rollback cannot leave a charged service without its order — or an order
      // without the charge that justifies it.
      //
      // The provider is the SUPPLIER when it is able to install, and nobody when it is
      // not. An unowned request is a deliberate, nameable state ("open, waiting for a
      // provider") rather than an omission: it stays visible to eligible third-party
      // providers instead of being silently dropped.
      for (const [supplierId, lines] of bySupplier) {
        const childId = childIdBySupplier.get(Number(supplierId));
        for (const { item, quote } of lines) {
          if (!item.include_installation) continue;
          const qt = quoteTotals(quote.id);
          if (!qt.services) continue; // nothing was charged; nothing to own
          const request = createServiceRequest({
            masterOrderId: masterId,
            orderId: childId,
            buyerCompanyId: buyer,
            capability: 'installation',
            scope: quote.installation_scope || null,
            amount: qt.services,
          });
          if (!request) continue; // the flag is off: behave exactly as before
          // The quoting supplier may install, but only if it actually can. A supplier
          // without an active capability leaves the request OPEN rather than being
          // handed work it cannot do.
          if (supplierCapable(supplierId, 'installation')) {
            assignProvider(req.user.id, request.id, {
              providerCompanyId: supplierId, source: 'supplier_bundled', amount: qt.services, actorIp: req.ip,
            });
          }
        }
      }
      // The cart is emptied only as part of the same transaction: a failed
      // checkout must leave the buyer's cart exactly as it was.
      run('DELETE FROM cart_items WHERE buyer_company_id = ?', [buyer]);
      return { masterId };
    });

    audit(req.user.id, 'master_order.create', 'master_order', result.masterId, null,
      { suppliers: bySupplier.size, children: childOrdersOf(result.masterId).length }, req.ip);
    for (const sid of bySupplier.keys()) {
      for (const u of notifications.membersOf(sid, { kind: 'order' })) {
        notify(u, 'order', 'طلب جديد مؤكد', 'New confirmed order', 'وصلك طلب جديد من مشتري', 'A buyer placed an order with you', 'order', result.masterId);
      }
    }
    res.status(201).json({
      data: { ...get('SELECT * FROM master_orders WHERE id = ?', [result.masterId]), child_orders: childOrdersOf(result.masterId) },
    });
  } catch (e) { next(e); }
});

function childOrdersOf(masterId) {
  return query(`SELECT o.*, c.name_ar AS supplier_ar FROM orders o
    JOIN companies c ON c.id = o.supplier_company_id
    WHERE o.master_order_id = ? ORDER BY o.id`, [masterId]);
}

router.get('/master-orders', authRequired, (req, res) => {
  const { page, limit } = pagination(req);
  const mine = myCompanyIds(req.user.id);
  const isAdmin = req.roles.includes('super_admin');
  if (!isAdmin && mine.length === 0) return paged(res, [], 0, page, limit);
  const where = isAdmin ? '1=1' : `buyer_company_id IN (${mine.map(() => '?').join(',')})`;
  const params = isAdmin ? [] : mine;
  const total = query(`SELECT COUNT(*) AS c FROM master_orders WHERE ${where}`, params)[0].c;
  const rows = query(`SELECT * FROM master_orders WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...params, limit, (page - 1) * limit]);
  paged(res, rows.map((m) => ({ ...m, child_orders: childOrdersOf(m.id) })), total, page, limit);
});

router.get('/master-orders/:id', authRequired, (req, res, next) => {
  try {
    const m = get('SELECT * FROM master_orders WHERE id = ?', [req.params.id]);
    if (!m) throw notFound('Master order');
    assertCompanyAccess(req, m.buyer_company_id);
    const children = childOrdersOf(m.id);
    res.json({
      data: {
        ...m,
        child_orders: children,
        history: query('SELECT * FROM master_order_status_history WHERE master_order_id = ? ORDER BY id', [m.id]),
        // Derived, not stored: what is owed is a function of the children, so the
        // payment model and the order model cannot drift apart.
        payable: payments.amountForMaster(m.id),
        payment: payments.paymentStatusFor(m.id),
      },
    });
  } catch (e) { next(e); }
});

router.patch('/master-orders/:id/status', authRequired, validate(z.object({
  status: z.enum(['in_progress', 'fulfilled', 'cancelled']),
  note: z.string().max(1000).optional(),
})), (req, res, next) => {
  try {
    const m = get('SELECT * FROM master_orders WHERE id = ?', [req.params.id]);
    if (!m) throw notFound('Master order');
    assertCompanyAccess(req, m.buyer_company_id);
    const to = req.validated.status;
    const allowed = MASTER_TRANSITIONS[m.status] || [];
    if (!allowed.includes(to)) {
      throw conflict(`Illegal master order transition: ${m.status} -> ${to} (allowed: ${allowed.length ? allowed.join(', ') : 'none, state is final'})`);
    }
    const children = childOrdersOf(m.id);
    if (to === 'fulfilled' && children.some((c) => c.status !== 'completed')) {
      throw conflict('A master order is fulfilled only when every child order is completed');
    }
    if (to === 'cancelled' && children.some((c) => ['shipped', 'delivered', 'completed'].includes(c.status))) {
      throw conflict('Cannot cancel: a child order has already shipped');
    }
    const changed = run('UPDATE master_orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = ?',
      [to, m.id, m.status]);
    // Compare-and-set: two concurrent transitions cannot both win.
    if (changed.changes !== 1) throw conflict('The master order status changed concurrently; reload and retry');
    run('INSERT INTO master_order_status_history (master_order_id, from_status, to_status, changed_by, note) VALUES (?,?,?,?,?)',
      [m.id, m.status, to, req.user.id, req.validated.note || null]);

    // ── Phase 1: cancelling the sale must stop the work it paid for ──────────
    //
    // A service order outliving the order that funded it is a promise to a provider
    // that nobody is paying for. Cancelling the master order therefore cancels every
    // service request under it, and any service order already assigned.
    if (to === 'cancelled') {
      for (const r of query("SELECT * FROM service_requests WHERE master_order_id = ? AND status <> 'cancelled'", [m.id])) {
        const table = r.capability === 'consultation' ? 'consultation_orders' : 'installation_orders';
        const live = get(`SELECT * FROM ${table} WHERE request_id = ? AND status NOT IN ('completed','closed','cancelled')`, [r.id]);
        if (live) {
          run(`UPDATE ${table} SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [live.id]);
          run(`INSERT INTO service_events (kind, order_id, from_status, to_status, actor_user_id, note)
               VALUES (?,?,?,?,?,?)`, [r.capability, live.id, live.status, 'cancelled', req.user.id,
            'master order cancelled']);
        }
        run("UPDATE service_requests SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?", [r.id]);
      }
    }
    audit(req.user.id, 'master_order.status', 'master_order', m.id, { status: m.status }, { status: to }, req.ip);
    res.json({ data: { ...get('SELECT * FROM master_orders WHERE id = ?', [m.id]), child_orders: childOrdersOf(m.id) } });
  } catch (e) { next(e); }
});

// ── Payments (Phase 9): create and inspect, never charge ───────────────────
router.post('/master-orders/:id/payments', authRequired, validate(z.object({
  idempotency_key: z.string().min(8).max(120),
  amount: z.number().nonnegative().optional(),
})), (req, res, next) => {
  try {
    const m = get('SELECT * FROM master_orders WHERE id = ?', [req.params.id]);
    if (!m) throw notFound('Master order');
    assertCompanyAccess(req, m.buyer_company_id);
    flags.requireFlag('payments.enabled');
    const out = payments.createTransaction({
      masterOrderId: Number(m.id),
      buyerCompanyId: Number(m.buyer_company_id),
      amount: req.validated.amount === undefined ? null : req.validated.amount,
      currency: m.currency,
      idempotencyKey: req.validated.idempotency_key,
      actorUserId: req.user.id,
      ip: req.ip,
    });
    // 202 when nothing was charged: the request was understood, and no money moved.
    const cfg = payments.providerConfig();
    res.status(out.created ? 202 : 200).json({
      data: out.transaction,
      meta: {
        payment_configured: cfg.configured,
        state: out.transaction.status,
        reason: out.reason || cfg.reason,
        note: 'No payment provider is configured. This records intent only; no money has moved.',
      },
    });
  } catch (e) { next(e); }
});

router.get('/master-orders/:id/payments', authRequired, (req, res, next) => {
  try {
    const m = get('SELECT * FROM master_orders WHERE id = ?', [req.params.id]);
    if (!m) throw notFound('Master order');
    assertCompanyAccess(req, m.buyer_company_id);
    res.json({
      data: {
        transactions: query('SELECT * FROM payment_transactions WHERE master_order_id = ? ORDER BY id', [m.id]),
        configured: payments.providerConfig().configured,
        reason: payments.providerConfig().reason,
      },
    });
  } catch (e) { next(e); }
});

module.exports = router;

// ── Phase 3: RFQ depth ─────────────────────────────────────────────────────
// Clarifications, versions, withdrawal, rejection and closure without award.
//
// The engine (src/negotiation.js) owns visibility and immutability; these routes own
// the HTTP contract. Note what is absent: no route accepts a `visibility` field,
// because a thread's addressee IS its visibility and a second field could disagree.

/**
 * Roadmap flag gate. `requireFeature` decides whether the caller's ACCOUNT may do a
 * kind of thing; it is not the phase switch. A phase lands dark, so every route added
 * by a phase must also check `flags.isEnabled` — using `requireFeature` for both was a
 * category error in my first draft of these routes.
 */
const requireFlag = (key) => (req, res, next) => {
  if (!flags.isEnabled(key)) {
    return next(forbidden(`${key} is not enabled on this deployment`));
  }
  next();
};

router.post('/rfqs/:id/clarifications', authRequired, requireFlag('rfq.negotiation'),
  validate(z.object({
    body: z.string().min(3).max(4000),
    quote_id: z.number().int().positive().optional(),
  })), (req, res, next) => {
    try {
      const d = req.validated;
      res.status(201).json({
        data: negotiation.askClarification(req.user.id, Number(req.params.id),
          { body: d.body, quoteId: d.quote_id ?? null }, req.ip),
      });
    } catch (e) { next(e); }
  });

router.get('/rfqs/:id/clarifications', authRequired, (req, res, next) => {
  try {
    res.json({ data: negotiation.listClarifications(req.user.id, Number(req.params.id)) });
  } catch (e) { next(e); }
});

router.post('/clarifications/:id/answer', authRequired, requireFlag('rfq.negotiation'),
  validate(z.object({ answer: z.string().min(1).max(4000) })), (req, res, next) => {
    try {
      res.status(201).json({
        data: negotiation.answerClarification(req.user.id, Number(req.params.id), req.validated, req.ip),
      });
    } catch (e) { next(e); }
  });

const reviseSchema = z.object({
  // Optional in the body but enforced when present; the engine also refuses a stale
  // version on the quote itself. Two people revising at once must not lose one's work.
  expected_version: z.number().int().positive().optional(),
  // Same shapes as quoteSchema, so a revision cannot invent a field that submission
  // would have rejected.
  lines: z.array(z.object({
    rfq_item_id: z.number().int().nullable().optional(), description: z.string().min(1),
    qty: z.number().positive().default(1), unit_price: z.number().nonnegative(),
    currency: z.string().length(3).default('EGP'),
  })).min(1),
  add_ons: z.array(z.object({
    kind: z.string().min(1), amount: z.number().nonnegative().default(0),
    currency: z.string().length(3).default('EGP'), note: z.string().optional(),
  })).optional(),
  delivery_governorate_ids: z.array(z.number().int().positive()).optional(),
  validity_days: z.number().int().positive().optional(),
  lead_days: z.number().int().nonnegative().optional(),
  warranty: z.string().max(200).optional(),
  payment_terms: z.string().max(500).optional(),
  notes: z.string().max(2000).optional(),
  includes_shipping: z.boolean().optional(),
  shipping_price: z.number().nonnegative().optional(),
  paid_delivery: z.boolean().optional(),
  installation_available: z.boolean().optional(),
  installation_scope: z.string().max(2000).optional(),
  installation_days: z.number().int().nonnegative().optional(),
  note: z.string().max(1000).optional(),
});
router.post('/quotes/:id/revise', authRequired, requireFlag('rfq.negotiation'),
  validate(reviseSchema), (req, res, next) => {
    try {
      res.status(201).json({
        data: negotiation.reviseQuote(req.user.id, Number(req.params.id), req.validated, req.ip, quoteTotals),
      });
    } catch (e) { next(e); }
  });

router.get('/quotes/:id/versions', authRequired, (req, res, next) => {
  try {
    res.json({ data: negotiation.listVersions(req.user.id, Number(req.params.id), quoteTotals) });
  } catch (e) { next(e); }
});

router.post('/quotes/:id/withdraw', authRequired, requireFlag('rfq.negotiation'),
  validate(z.object({ note: z.string().max(1000).optional() })), (req, res, next) => {
    try {
      res.json({ data: negotiation.withdrawQuote(req.user.id, Number(req.params.id), req.validated, req.ip) });
    } catch (e) { next(e); }
  });

router.post('/quotes/:id/reject', authRequired, requireFlag('rfq.negotiation'),
  validate(z.object({ reason: z.string().min(1).max(1000) })), (req, res, next) => {
    try {
      res.json({ data: negotiation.rejectQuote(req.user.id, Number(req.params.id), req.validated, req.ip) });
    } catch (e) { next(e); }
  });

router.post('/rfqs/:id/close', authRequired, requireFlag('rfq.negotiation'),
  validate(z.object({ reason: z.string().max(1000).optional() })), (req, res, next) => {
    try {
      res.status(200).json({
        data: negotiation.closeWithoutAward(req.user.id, Number(req.params.id), req.validated, req.ip),
      });
    } catch (e) { next(e); }
  });

router.get('/rfqs/:id/negotiation', authRequired, (req, res, next) => {
  try {
    res.json({ data: negotiation.negotiationTrail(req.user.id, Number(req.params.id)) });
  } catch (e) { next(e); }
});
