'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Supplier Interest Profile + Matching endpoints.
//
// AUTHORISATION: every route resolves the company from the URL and then proves
// the caller belongs to it. A company id in the path is never trusted — editing
// another company's interests answers 404, not 403, so ids cannot be probed.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const { z, validate } = require('../validation');
const { get, query } = require('../db');
const { authRequired, requirePermission } = require('../auth');
const { notFound, forbidden } = require('../errors');
const { audit } = require('../audit');
const interests = require('../supplier_interest');
const matching = require('../matching');
const flags = require('../flags');
const { notifyMatchedSuppliers } = require('../notifications');

const router = express.Router();

const profileBody = z.object({
  expected_snapshot: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  min_qty: z.number().nonnegative().nullable().optional(),
  max_qty: z.number().nonnegative().nullable().optional(),
  monthly_capacity: z.number().nonnegative().nullable().optional(),
  lead_days: z.number().int().nonnegative().nullable().optional(),
  provides_shipping: z.boolean().optional(),
  provides_installation: z.boolean().optional(),
  provides_maintenance: z.boolean().optional(),
  provides_consulting: z.boolean().optional(),
  availability: z.enum(interests.AVAILABILITY).optional(),
  accepting_requests: z.boolean().optional(),
  brands: z.string().max(2000).optional(),
  models: z.string().max(2000).optional(),
  notes: z.string().max(4000).optional(),
  taxonomy_node_ids: z.array(z.number().int().positive()).max(200).optional(),
  primary_node_id: z.number().int().positive().optional(),
  governorate_ids: z.array(z.number().int().positive()).max(50).optional(),
  opt_out_node_ids: z.array(z.number().int().positive()).max(200).optional(),
  notifications: z.object({
    matched_requests: z.boolean().optional(),
    quote_updates: z.boolean().optional(),
    order_updates: z.boolean().optional(),
  }).optional(),
});

/** Resolve :id and prove the caller is a member (read) or owner (write). */
function requireMember(req) {
  const companyId = Number(req.params.id);
  if (!Number.isInteger(companyId) || companyId <= 0) throw notFound('Company');
  interests.assertCompanyMember(req, companyId);
  return companyId;
}
function requireOwner(req) {
  const companyId = Number(req.params.id);
  if (!Number.isInteger(companyId) || companyId <= 0) throw notFound('Company');
  interests.assertCompanyOwner(req, companyId);
  return companyId;
}

// ── Read ─────────────────────────────────────────────────────────────────────
router.get('/companies/:id/interests', authRequired, (req, res, next) => {
  try {
    res.json({ data: interests.getProfile(requireMember(req)) });
  } catch (e) { next(e); }
});

// ── Write ────────────────────────────────────────────────────────────────────
router.put('/companies/:id/interests', authRequired, validate(profileBody), (req, res, next) => {
  try {
    const companyId = requireOwner(req);
    const profile = interests.saveProfile(companyId, req.validated, req.user.id, req.ip);
    res.json({ data: profile });
  } catch (e) { next(e); }
});

router.patch('/companies/:id/interests', authRequired, validate(profileBody.partial()), (req, res, next) => {
  try {
    const companyId = requireOwner(req);
    const profile = interests.saveProfile(companyId, req.validated, req.user.id, req.ip);
    res.json({ data: profile });
  } catch (e) { next(e); }
});

// ── Matching preview ─────────────────────────────────────────────────────────
// "If I requested this product in this governorate, who would be matched?"
// Never persists and never notifies: a preview must have no side effects.
router.get('/companies/:id/interests/preview', authRequired, (req, res, next) => {
  try {
    const companyId = requireMember(req);
    const taxonomyNodeId = req.query.taxonomy_node_id ? Number(req.query.taxonomy_node_id) : null;
    if (!taxonomyNodeId) return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'taxonomy_node_id is required' } });

    // Build a synthetic request and run the same matcher the RFQ path uses, so
    // the preview cannot drift from the real behaviour.
    const request = {
      taxonomy_node_id: taxonomyNodeId,
      brand_name: req.query.brand || null,
      model: null,
      delivery_governorate_id: req.query.governorate_id ? Number(req.query.governorate_id) : null,
      qty: req.query.qty ? Number(req.query.qty) : null,
      services: [],
    };
    const suppliers = interests.matchingCandidates();
    const rows = [];
    for (const s of suppliers) {
      if (Number(s.company_id) === companyId) continue;
      const reason = matching.exclusionReason(request, s);
      if (reason) { rows.push({ company_id: Number(s.company_id), name_ar: s.name_ar, score: 0, excluded: reason }); continue; }
      const nodes = query('SELECT taxonomy_node_id FROM company_specializations WHERE company_id = ?', [s.company_id]).map((r) => Number(r.taxonomy_node_id));
      const served = query('SELECT governorate_id FROM company_service_areas WHERE company_id = ?', [s.company_id]).map((r) => Number(r.governorate_id));
      const scored = matching.scoreSupplier(request, s, served, nodes);
      rows.push({ company_id: Number(s.company_id), name_ar: s.name_ar, score: scored.score, reasons: scored.reasons, lead_days: s.lead_days });
    }
    rows.sort((a, b) => (b.score || 0) - (a.score || 0));
    res.json({ data: { request, candidates: rows, weights: matching.WEIGHTS } });
  } catch (e) { next(e); }
});

// ── RFQ matching ─────────────────────────────────────────────────────────────
// Re-run the matcher for an existing RFQ and, when `notify` is set, deliver the
// in-app notifications. Only the buying company (or an admin) may do this: a
// supplier must never be able to trigger a hunt for its competitors.
router.post('/rfqs/:id/match', authRequired, (req, res, next) => {
  try {
    const rfq = get('SELECT * FROM rfqs WHERE id = ? AND deleted_at IS NULL', [req.params.id]);
    if (!rfq) throw notFound('RFQ');
    const mine = query('SELECT company_id FROM company_members WHERE user_id = ?', [req.user.id]).map((r) => Number(r.company_id));
    if (!req.roles.includes('super_admin') && !mine.includes(Number(rfq.buyer_company_id))) throw notFound('RFQ');

    // A matching run is expensive; count it per user before doing the work.
    flags.consumeOperation(req.user.id, 'rfq.match', { detail: `rfq:${rfq.id}` });
    const result = matching.matchRfq(rfq.id, { persist: true });
    if (result.error) return res.status(400).json({ error: { code: 'BAD_REQUEST', message: result.error } });

    let notified = 0;
    if (req.body && req.body.notify && flags.isEnabled('matching.notify')) {
      flags.consumeOperation(req.user.id, 'rfq.notify_matched', { detail: `rfq:${rfq.id}` });
      notified = notifyMatchedSuppliers(rfq, result.matched, req.user.id);
    }
    audit(req.user.id, 'rfq.match', 'rfq', rfq.id, null,
      { matched: result.matched.length, excluded: result.excluded.length, notified }, req.ip);
    res.json({ data: { matched: result.matched, excluded: result.excluded, notified } });
  } catch (e) { next(e); }
});

router.get('/rfqs/:id/matches', authRequired, (req, res, next) => {
  try {
    const rfq = get('SELECT * FROM rfqs WHERE id = ? AND deleted_at IS NULL', [req.params.id]);
    if (!rfq) throw notFound('RFQ');
    const mine = query('SELECT company_id FROM company_members WHERE user_id = ?', [req.user.id]).map((r) => Number(r.company_id));
    const isBuyer = mine.includes(Number(rfq.buyer_company_id));
    const isAdmin = req.roles.includes('super_admin');
    // A matched supplier may see ITS OWN match row (that is how it learns it was
    // matched) but never the score or identity of a competitor.
    if (!isBuyer && !isAdmin) {
      const own = query('SELECT company_id FROM rfq_matches WHERE rfq_id = ?', [rfq.id])
        .map((r) => Number(r.company_id)).filter((id) => mine.includes(id));
      if (!own.length) throw notFound('RFQ');
      const row = query(`SELECT rfq_id, company_id, score, matched_at, status FROM rfq_matches
                          WHERE rfq_id = ? AND company_id IN (${own.map(() => '?').join(',')})`, [rfq.id, ...own]);
      return res.json({ data: row, self_only: true });
    }
    const rows = query(
      `SELECT m.*, c.name_ar
         FROM rfq_matches m JOIN companies c ON c.id = m.company_id
        WHERE m.rfq_id = ? ORDER BY m.score DESC, m.company_id`, [rfq.id]);
    res.json({
      data: rows.map((r) => ({ ...r, reasons: r.reasons_json ? JSON.parse(r.reasons_json) : [] })),
      weights: matching.WEIGHTS,
    });
  } catch (e) { next(e); }
});

// ── Matching weights, exposed read-only so the UI can explain a score ───────
router.get('/matching/weights', authRequired, (req, res) => {
  res.json({ data: { weights: matching.WEIGHTS, policy: matching.POLICY } });
});

module.exports = router;
