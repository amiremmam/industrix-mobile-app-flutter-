'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Service orders — the HTTP surface.
//
// Note what is NOT in any request body: who the provider is when awarding through
// `assign` is a company id chosen by a party, but WHETHER that company is eligible is
// decided by src/services.js, never trusted from the caller.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const { z } = require('zod');
const { authRequired, requirePermission } = require('../auth');
const { validate } = require('../validation');
const { get, query, run, transaction } = require('../db');
const { badRequest, notFound, forbidden } = require('../errors');
const services = require('../services');
const interests = require('../supplier_interest');
const { audit } = require('../audit');

const router = express.Router();

/** Companies the caller belongs to, and whether they own one of them. */
function ownedCompanyIds(userId) {
  return query("SELECT company_id FROM company_members WHERE user_id = ? AND role_in_company = 'owner'", [userId])
    .map((r) => Number(r.company_id));
}

// ── Providers ───────────────────────────────────────────────────────────────
router.get('/providers', (req, res, next) => {
  try {
    const capability = String(req.query.capability || 'installation');
    if (!services.CAPABILITIES.includes(capability)) {
      throw badRequest(`capability must be one of ${services.CAPABILITIES.join(', ')}`);
    }
    const govId = req.query.governorate_id ? Number(req.query.governorate_id) : null;
    // Public, and deliberately narrow: a company's name, capabilities and coverage.
    // No contact details — those are what a logged-in buyer gets after awarding.
    res.json({
      data: services.eligibleProviders(capability, govId).map((p) => ({
        company_id: Number(p.company_id),
        name_ar: p.name_ar,
        name_en: p.name_en,
        capability: p.capability,
        lead_days: p.lead_days,
        verification_status: p.verification_status,
      })),
    });
  } catch (e) { next(e); }
});

router.get('/providers/me', authRequired, (req, res, next) => {
  try {
    const companyId = req.query.company_id ? Number(req.query.company_id) : null;
    const mine = services.companiesOf(req.user.id);
    const target = companyId ?? mine[0];
    if (!target) throw notFound('Company');
    if (!mine.includes(target) && !req.roles.includes('super_admin')) throw notFound('Company');
    const rows = query('SELECT * FROM service_provider_profiles WHERE company_id = ? ORDER BY capability', [target]);
    // A company may hold more than one capability; `null` when it holds none is what
    // the mobile client checks to decide whether to show "become a provider".
    res.json({ data: companyId ? rows : (rows[0] || null) });
  } catch (e) { next(e); }
});

const capabilitySchema = z.object({
  capability: z.enum(['installation', 'consultation']),
  company_id: z.number().int().positive().optional(),
  lead_days: z.number().int().nonnegative().optional(),
  certifications: z.string().max(2000).optional(),
  notes: z.string().max(2000).optional(),
  governorate_ids: z.array(z.number().int().positive()).max(40).optional(),
  expected_snapshot: z.string().regex(/^[0-9a-f]{64}$/).optional(),
});
router.post('/providers/me', authRequired, validate(capabilitySchema), (req, res, next) => {
  try {
    const d = req.validated;
    const owned = ownedCompanyIds(req.user.id);
    const target = d.company_id ?? owned[0];
    if (!target) throw forbidden('You do not own a company');
    if (!owned.includes(target) && !req.roles.includes('super_admin')) {
      throw forbidden('Only an owner of the company can declare a capability');
    }
    const profile = transaction(() => {
      // Serialize with interest edits, which share the same service-area rows.
      if (!run('UPDATE companies SET id = id WHERE id = ? AND deleted_at IS NULL', [target]).changes) throw notFound('Company');
      if (d.governorate_ids !== undefined) interests.assertSnapshot(target, d.expected_snapshot);
      const result = services.declareCapability(req.user.id, target, d, req.ip);
      if (d.governorate_ids !== undefined) {
        run('DELETE FROM company_service_areas WHERE company_id = ?', [target]);
        for (const g of d.governorate_ids) {
          run('INSERT INTO company_service_areas (company_id, governorate_id) VALUES (?,?)', [target, g]);
        }
      }
      return result;
    });
    res.status(201).json({ data: profile });
  } catch (e) { next(e); }
});

/** Operator view: who is waiting to be listed. */
router.get('/providers/pending', authRequired, requirePermission('services.manage'), (req, res, next) => {
  try {
    res.json({
      data: query(`SELECT p.*, c.name_ar, c.name_en FROM service_provider_profiles p
                     JOIN companies c ON c.id = p.company_id
                    WHERE p.status = 'pending_review' ORDER BY p.id`),
    });
  } catch (e) { next(e); }
});

const reviewSchema = z.object({ status: z.enum(['active', 'suspended', 'rejected']), notes: z.string().max(2000).optional() });
router.patch('/providers/:id/review', authRequired, requirePermission('services.manage'), validate(reviewSchema), (req, res, next) => {
  try {
    const profile = get('SELECT * FROM service_provider_profiles WHERE id = ?', [req.params.id]);
    if (!profile) throw notFound('Provider profile');
    run(`UPDATE service_provider_profiles SET status = ?, notes = COALESCE(?, notes),
           reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [req.validated.status, req.validated.notes ?? null, req.user.id, profile.id]);
    audit(req.user.id, 'provider.review', 'provider_profile', profile.id,
      { status: profile.status }, { status: req.validated.status }, req.ip);
    res.json({ data: get('SELECT * FROM service_provider_profiles WHERE id = ?', [profile.id]) });
  } catch (e) { next(e); }
});

// ── Requests from the provider's side ───────────────────────────────────────
router.get('/service-requests', authRequired, requirePermission('services.provide'), (req, res, next) => {
  try {
    const capability = req.query.capability ? String(req.query.capability) : null;
    const mine = services.companiesOf(req.user.id);
    const companyId = req.query.company_id ? Number(req.query.company_id) : mine[0];
    if (!companyId || !mine.includes(companyId)) throw forbidden('No access to this company');

    // A provider sees open requests it is ELIGIBLE for. Showing everything would leak
    // demand in governorates the company cannot serve, and invites doomed offers.
    const rows = query(
      `SELECT r.*, c.name_ar AS buyer_ar, g.name_ar AS governorate_ar
         FROM service_requests r
         JOIN companies c ON c.id = r.buyer_company_id
         LEFT JOIN governorates g ON g.id = r.site_governorate_id
        WHERE r.status = 'open'
          ${capability ? 'AND r.capability = ?' : ''}
        ORDER BY r.id DESC LIMIT 200`,
      capability ? [capability] : []);
    const visible = rows.filter((r) => services.isEligible(companyId, r.capability, r.site_governorate_id).eligible);
    res.json({ data: visible });
  } catch (e) { next(e); }
});

const offerSchema = z.object({
  company_id: z.number().int().positive().optional(),
  amount: z.number().positive(),
  lead_days: z.number().int().nonnegative().optional(),
  note: z.string().max(2000).optional(),
});
router.post('/service-requests/:id/offers', authRequired, requirePermission('services.provide'), validate(offerSchema), (req, res, next) => {
  try {
    const request = get('SELECT * FROM service_requests WHERE id = ?', [req.params.id]);
    if (!request) throw notFound('Service request');
    if (request.status !== 'open') throw badRequest('This request is no longer open');
    const mine = services.companiesOf(req.user.id);
    const companyId = req.validated.company_id ?? mine[0];
    if (!companyId || !mine.includes(companyId)) throw forbidden('No access to this company');
    const check = services.isEligible(companyId, request.capability, request.site_governorate_id);
    if (!check.eligible) throw forbidden(`You are not eligible for this request: ${check.reason}`);

    // One live offer per provider: revise by withdrawing first, so a comparison is
    // never between two prices from the same company.
    const existing = get("SELECT * FROM service_offers WHERE request_id = ? AND provider_company_id = ? AND status = 'submitted'",
      [request.id, companyId]);
    if (existing) throw badRequest('You already have a live offer on this request; withdraw it first');

    const d = req.validated;
    const { id } = run(
      `INSERT INTO service_offers (request_id, provider_company_id, amount, currency, lead_days, note)
       VALUES (?,?,?,?,?,?)`,
      [request.id, companyId, d.amount, request.currency, d.lead_days ?? null, d.note ?? null]);
    audit(req.user.id, 'service.offer', 'service_request', request.id, null, { amount: d.amount }, req.ip);
    res.status(201).json({ data: get('SELECT * FROM service_offers WHERE id = ?', [id]) });
  } catch (e) { next(e); }
});

const assignSchema = z.object({
  provider_company_id: z.number().int().positive(),
  offer_id: z.number().int().positive().optional(),
  source: z.enum(['supplier_bundled', 'marketplace_offer', 'admin_assigned']).optional(),
  amount: z.number().nonnegative().optional(),
});
router.post('/service-requests/:id/assign', authRequired, validate(assignSchema), (req, res, next) => {
  try {
    const request = get('SELECT * FROM service_requests WHERE id = ?', [req.params.id]);
    if (!request) throw notFound('Service request');
    const mine = services.companiesOf(req.user.id);
    const admin = req.roles.includes('super_admin');
    if (!admin && !mine.includes(Number(request.buyer_company_id))) {
      throw forbidden('Only the buyer on this request can award it');
    }
    const d = req.validated;
    // The source is inferred from the offer when one is named, so a caller cannot
    // claim "supplier_bundled" for an independent provider and rewrite history.
    let source = d.source;
    if (d.offer_id) {
      const offer = get('SELECT * FROM service_offers WHERE id = ? AND request_id = ?', [d.offer_id, request.id]);
      if (!offer) throw badRequest('That offer does not belong to this request');
      if (Number(offer.provider_company_id) !== Number(d.provider_company_id)) {
        throw badRequest('The offer belongs to a different provider');
      }
      source = 'marketplace_offer';
      run("UPDATE service_offers SET status = 'accepted' WHERE id = ?", [offer.id]);
      run("UPDATE service_offers SET status = 'rejected' WHERE request_id = ? AND id <> ? AND status = 'submitted'",
        [request.id, offer.id]);
    }
    if (!source) source = admin ? 'admin_assigned' : 'supplier_bundled';

    const result = services.assign(req.user.id, request.id, {
      providerCompanyId: d.provider_company_id, source, offerId: d.offer_id ?? null,
      amount: d.amount ?? null, actorIp: req.ip,
    });
    res.status(201).json({ data: result });
  } catch (e) { next(e); }
});

// ── Orders ──────────────────────────────────────────────────────────────────
router.get('/service-orders', authRequired, (req, res, next) => {
  try {
    const mine = services.companiesOf(req.user.id);
    if (mine.length === 0 && !req.roles.includes('super_admin')) return res.json({ data: [] });
    const kind = req.query.kind ? String(req.query.kind) : null;
    const out = [];
    for (const k of kind ? [kind] : ['installation', 'consultation']) {
      const table = k === 'consultation' ? 'consultation_orders' : 'installation_orders';
      const placeholders = mine.map(() => '?').join(',') || 'NULL';
      const rows = query(
        `SELECT o.*, c.name_ar AS provider_ar, b.name_ar AS buyer_ar
           FROM ${table} o
           JOIN companies c ON c.id = o.provider_company_id
           JOIN companies b ON b.id = o.buyer_company_id
          WHERE o.buyer_company_id IN (${placeholders}) OR o.provider_company_id IN (${placeholders})
          ORDER BY o.id DESC LIMIT 200`, [...mine, ...mine]);
      for (const r of rows) out.push({ ...r, kind: k });
    }
    res.json({ data: out.sort((a, b) => b.id - a.id) });
  } catch (e) { next(e); }
});

router.get('/service-orders/:id', authRequired, (req, res, next) => {
  try {
    const kind = String(req.query.kind || 'installation');
    const order = services.orderRow(kind, Number(req.params.id));
    if (!order) throw notFound('Service order');
    services.assertParty(req.user.id, order);
    res.json({ data: { ...order, kind, events: services.eventsOf(kind, order.id) } });
  } catch (e) { next(e); }
});

const statusSchema = z.object({
  status: z.string().min(2).max(30),
  note: z.string().max(2000).optional(),
  scheduled_for: z.string().max(40).optional(),
});
router.patch('/service-orders/:id/status', authRequired, validate(statusSchema), (req, res, next) => {
  try {
    const kind = String(req.query.kind || 'installation');
    const d = req.validated;
    const order = services.advanceStatus(req, kind, Number(req.params.id), d.status,
      { note: d.note ?? null, scheduledFor: d.scheduled_for ?? null });
    res.json({ data: { ...order, kind } });
  } catch (e) { next(e); }
});

module.exports = router;
