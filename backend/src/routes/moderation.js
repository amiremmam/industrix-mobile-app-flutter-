'use strict';
// Phase 6 — moderation and integrity routes.
//
// Two audiences, two shapes:
//   * any user may FILE a report (it is the only route here without content.moderate)
//   * a moderator reads the queue, decides, and reads the signal numbers
// Every decision route answers 404 for a target that does not exist and 403 only for a
// missing capability, so the two refusals stay distinguishable in a support ticket.
const express = require('express');
const { z, validate, pagination, paged } = require('../validation');
const { get, query } = require('../db');
const { authRequired, requirePermission, userPermissions } = require('../auth');
const moderation = require('../moderation');

const router = express.Router();
const moderate = requirePermission('content.moderate');

const fileReportSchema = z.object({
  target_kind: z.string().min(1),
  target_id: z.number().int().positive(),
  reason: z.string().min(3).max(1000),
  severity: z.enum(['low', 'normal', 'high']).optional(),
});
const decisionSchema = z.object({
  target_kind: z.enum(moderation.TARGET_KINDS),
  target_id: z.number().int().positive(),
  action: z.enum(moderation.ACTIONS),
  reason: z.string().min(3).max(500),
});
const resolveSchema = z.object({
  status: z.enum(moderation.REPORT_STATUSES),
  resolution: z.string().max(1000).optional(),
});

// ── Reporting ────────────────────────────────────────────────────────────────
router.post('/reports', authRequired, validate(fileReportSchema), (req, res, next) => {
  try {
    res.status(201).json({ data: moderation.fileReport(req.user.id, req.validated, req.ip) });
  } catch (e) { next(e); }
});

// A reporter may see its own report and what was decided about it. The reporter of a
// report is not a party to the moderation log, but a person who complains deserves to
// know their complaint was handled — without learning the moderator's identity.
router.get('/reports/:id', authRequired, (req, res, next) => {
  try {
    const report = get('SELECT * FROM reports WHERE id = ?', [Number(req.params.id)]);
    const isModerator = Boolean(req.roles && req.roles.includes('super_admin'))
      || userPermissions(req.user.id).includes('content.moderate');
    if (!report) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Report not found' } });
    if (!isModerator && Number(report.reporter_user_id) !== Number(req.user.id)) {
      // 404, not 403: another person's complaint is not the caller's business.
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Report not found' } });
    }
    if (isModerator) return res.json({ data: moderation.getReport(Number(req.params.id)) });
    return res.json({
      data: {
        id: Number(report.id),
        target_kind: report.target_kind,
        target_id: Number(report.target_id),
        reason: report.reason,
        status: report.status,
        resolution: report.resolution,
        severity: report.severity,
        created_at: report.created_at,
        updated_at: report.updated_at,
      },
    });
  } catch (e) { next(e); }
});

// ── The queue and the decisions ──────────────────────────────────────────────
router.get('/admin/reports', authRequired, moderate, (req, res, next) => {
  try {
    const { page, limit, offset } = pagination(req);
    const rows = moderation.reportQueue({ status: req.query.status, limit, offset });
    const total = Number(get('SELECT COUNT(*) c FROM reports WHERE status = ?',
      [moderation.REPORT_STATUSES.includes(req.query.status) ? req.query.status : 'open']).c);
    paged(res, rows, total, page, limit);
  } catch (e) { next(e); }
});

router.post('/admin/moderation/decisions', authRequired, moderate, validate(decisionSchema), (req, res, next) => {
  try {
    res.status(201).json({ data: moderation.decide(req.user.id, req.validated, req.ip) });
  } catch (e) { next(e); }
});

// Moderation history includes actor identities and is restricted to moderators.
router.get('/moderation/:kind/:id', authRequired, moderate, (req, res, next) => {
  try {
    res.json({ data: moderation.historyFor(req.params.kind, req.params.id) });
  } catch (e) { next(e); }
});

router.patch('/admin/reports/:id', authRequired, moderate, validate(resolveSchema), (req, res, next) => {
  try {
    res.json({ data: moderation.resolveReport(req.user.id, req.params.id, req.validated, req.ip) });
  } catch (e) { next(e); }
});

// Product archive retains the separate editorial authority as well as moderation.
router.post('/admin/reports/:id/archive-product', authRequired, moderate, requirePermission('products.review'),
  validate(z.object({ resolution: z.string().min(3).max(1000) })), (req, res, next) => {
    try {
      res.json({ data: moderation.archiveReportedProduct(req.user.id, req.params.id, req.validated.resolution, req.ip) });
    } catch (e) { next(e); }
  });

// ── Signals ──────────────────────────────────────────────────────────────────
router.get('/admin/integrity/companies/:id', authRequired, moderate, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    res.json({ data: { account: moderation.accountSignals(id), ratings: moderation.ratingSignals(id) } });
  } catch (e) { next(e); }
});

router.get('/admin/integrity/ratings', authRequired, moderate, (req, res, next) => {
  try {
    // The worst offenders first, by flag count then by volume — an operator with ten
    // minutes should not have to read the whole table to find the top of the list.
    const rows = query(
      `SELECT c.id, c.name_ar, c.name_en, COUNT(r.id) AS ratings
         FROM companies c JOIN order_ratings r ON r.subject_company_id = c.id
        GROUP BY c.id, c.name_ar, c.name_en ORDER BY ratings DESC LIMIT 200`);
    const data = rows.map((r) => {
      const signals = moderation.ratingSignals(Number(r.id));
      return { ...signals, name_ar: r.name_ar, name_en: r.name_en, ratings: Number(r.ratings) };
    }).sort((a, b) => b.flags.length - a.flags.length || b.ratings - a.ratings);
    res.json({ data });
  } catch (e) { next(e); }
});

module.exports = router;
