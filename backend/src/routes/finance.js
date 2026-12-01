'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Phase 4 HTTP surface: commission policies, obligations, settlements, refunds.
//
// Reading is gated by the EXISTING `finance.view` permission. Writing is gated by a
// NEW `finance.manage` permission that no company role is granted — it belongs to the
// platform operator, and the seed says so. That distinction is the whole reason this
// file has two gates rather than one.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const { z } = require('zod');
const { authRequired, requirePermission } = require('../auth');
const { validate } = require('../validation');
const finance = require('../finance');
const flags = require('../flags');
const { forbidden } = require('../errors');
const { audit } = require('../audit');

const router = express.Router();

/** The phase switch. A phase lands dark; `finance.view` is not the same question. */
const requireFlag = (key) => (req, res, next) => {
  if (!flags.isEnabled(key)) return next(forbidden(`${key} is not enabled on this deployment`));
  return next();
};

const policySchema = z.object({
  scope: z.enum(['global', 'category', 'company']),
  taxonomy_node_id: z.number().int().positive().optional(),
  company_id: z.number().int().positive().optional(),
  rate_bps: z.number().int().min(0).max(10000),
  currency: z.string().length(3).optional(),
  effective_from: z.string().optional(),
  effective_to: z.string().optional(),
});

router.post('/finance/commission-policies', authRequired, requirePermission('finance.manage'),
  requireFlag('finance.settlement'), validate(policySchema), (req, res, next) => {
    try {
      res.status(201).json({ data: finance.createPolicy(req.user.id, req.validated, req.ip) });
    } catch (e) { next(e); }
  });

router.get('/finance/commission-policies', authRequired, requirePermission('finance.view'),
  requireFlag('finance.settlement'), (req, res, next) => {
    try {
      res.json({ data: finance.listPolicies() });
    } catch (e) { next(e); }
  });

router.delete('/finance/commission-policies/:id', authRequired, requirePermission('finance.manage'),
  requireFlag('finance.settlement'), (req, res, next) => {
    try {
      res.json({ data: finance.deletePolicy(req.user.id, Number(req.params.id), req.ip) });
    } catch (e) { next(e); }
  });

/**
 * Calculate obligations for a completed master order.
 *
 * Returns 202 with `commission: 'commission_not_configured'` rather than failing: the
 * supplier's obligation is real and recorded. The caller is told plainly that the fee
 * was never set, and the settlement path refuses until it is.
 */
router.post('/finance/master-orders/:id/obligations', authRequired, requirePermission('finance.manage'),
  requireFlag('finance.settlement'), (req, res, next) => {
    try {
      const out = finance.calculateObligations(req.user.id, Number(req.params.id), req.ip);
      res.status(out.commission ? 202 : 201).json({ data: out });
    } catch (e) { next(e); }
  });

router.get('/finance/master-orders/:id/obligations', authRequired, requirePermission('finance.view'),
  requireFlag('finance.settlement'), (req, res, next) => {
    try {
      res.json({ data: {
        master_order_id: Number(req.params.id),
        obligations: finance.listObligations(Number(req.params.id)),
        settlements: finance.listSettlements(Number(req.params.id)),
      } });
    } catch (e) { next(e); }
  });

router.get('/finance/master-orders/:id/events', authRequired, requirePermission('finance.view'),
  requireFlag('finance.settlement'), (req, res, next) => {
    try {
      res.json({ data: finance.listEvents(Number(req.params.id)) });
    } catch (e) { next(e); }
  });

router.post('/finance/settlements', authRequired, requirePermission('finance.manage'),
  requireFlag('finance.settlement'), validate(z.object({ obligation_id: z.number().int().positive() })),
  (req, res, next) => {
    try {
      const out = finance.createSettlement(req.user.id, req.validated.obligation_id, req.ip);
      res.status(out.created ? 201 : 200).json({ data: out.settlement });
    } catch (e) { next(e); }
  });

router.post('/finance/settlements/:id/advance', authRequired, requirePermission('finance.manage'),
  requireFlag('finance.settlement'),
  validate(z.object({
    to: z.enum(['pending', 'calculated', 'released', 'completed', 'withheld']),
    reason: z.string().max(1000).optional(),
  })), (req, res, next) => {
    try {
      res.json({ data: finance.advanceSettlement(req.user.id, Number(req.params.id), req.validated.to,
        { reason: req.validated.reason ?? null, ip: req.ip }) });
    } catch (e) { next(e); }
  });

router.post('/finance/refunds', authRequired, requirePermission('finance.manage'),
  requireFlag('finance.settlement'),
  validate(z.object({
    transaction_id: z.number().int().positive(),
    amount: z.number().positive(),
    kind: z.enum(['full', 'partial']).default('partial'),
    reason: z.string().max(1000).optional(),
  })), (req, res, next) => {
    try {
      const out = finance.adjustForRefund(req.user.id, {
        transactionId: req.validated.transaction_id, amount: req.validated.amount,
        kind: req.validated.kind, reason: req.validated.reason ?? null, ip: req.ip,
      });
      res.status(201).json({ data: { refund: out.refund, obligations: out.obligations } });
    } catch (e) { next(e); }
  });

// ── What the app reads ─────────────────────────────────────────────────────
/**
 * The caller's own money position, across the orders they are party to.
 *
 * Scoped by company membership, not by a query parameter: a caller cannot ask to see
 * somebody else's obligations, because there is no field in which to ask.
 */
router.get('/finance/me', authRequired, requirePermission('finance.view'),
  requireFlag('finance.settlement'), (req, res, next) => {
    try {
      const companies = finance.companiesOf(req.user.id);
      if (companies.length === 0) {
        return res.json({ data: { obligations: [], settlements: [], totals: { owed: 0, receivable: 0 } } });
      }
      const marks = companies.map(() => '?').join(',');
      const obligations = finance.listObligationsForCompanies(companies);
      const settlements = finance.listSettlementsForCompanies(companies);
      const owed = obligations.reduce((a, o) => a + (o.party_company_id !== null && companies.includes(o.party_company_id) ? o.amount : 0), 0);
      audit(req.user.id, 'finance.me', 'company', null, null, { obligations: obligations.length }, req.ip);
      res.json({ data: {
        obligations, settlements,
        totals: {
          // What this company is owed, and what it owes the platform. Two numbers, never
          // one net figure: a marketplace that shows a supplier a single "balance" is
          // hiding which side of it they are on.
          receivable: finance.round2(owed),
          payable: finance.round2(obligations.filter((o) => o.party_kind === 'platform').reduce((a, o) => a + o.amount, 0)),
        },
      } });
    } catch (e) { next(e); }
  });

module.exports = router;
