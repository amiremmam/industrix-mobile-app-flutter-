'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Ratings and disputes — the HTTP surface.
//
// The rules live in src/ratings.js and, where a constraint can express them, in
// migration 013. This file only maps them to status codes. Note what is NOT in a
// request body anywhere here: which company is being rated, and which side the
// caller is on. Both are derived from the order, so a crafted body cannot rate
// somebody else or rate itself.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const { z } = require('zod');
const { authRequired, requirePermission } = require('../auth');
const { validate, pagination, paged } = require('../validation');
const ratings = require('../ratings');

const router = express.Router();

const rateSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(2000).optional(),
});
router.post('/orders/:id/rating', authRequired, validate(rateSchema), (req, res, next) => {
  try {
    const row = ratings.createRating(req.user.id, Number(req.params.id), req.validated, req.ip);
    res.status(201).json({ data: row });
  } catch (e) { next(e); }
});

router.get('/orders/:id/rating', authRequired, (req, res, next) => {
  try {
    res.json({ data: ratings.ratingState(req.user.id, Number(req.params.id)) });
  } catch (e) { next(e); }
});

// Public: a buyer researching a supplier needs this before signing up, and it is
// derived data about a company that already advertises itself publicly.
router.get('/companies/:id/ratings', (req, res, next) => {
  try {
    res.json({ data: ratings.ratingsForCompany(Number(req.params.id)) });
  } catch (e) { next(e); }
});

const disputeSchema = z.object({
  reason: z.string().min(3).max(200),
  details: z.string().max(5000).optional(),
});
router.get('/orders/:id/disputes', authRequired, (req, res, next) => {
  try {
    res.json({ data: ratings.disputesForOrder(req.user.id, Number(req.params.id),
      { isAdmin: req.roles.includes('super_admin') }) });
  } catch (e) { next(e); }
});

router.post('/orders/:id/disputes', authRequired, validate(disputeSchema), (req, res, next) => {
  try {
    res.status(201).json({ data: ratings.openDispute(req.user.id, Number(req.params.id), req.validated, req.ip) });
  } catch (e) { next(e); }
});

router.get('/disputes/:id', authRequired, (req, res, next) => {
  try {
    const isAdmin = req.roles.includes('super_admin');
    res.json({ data: ratings.getDispute(req.user.id, Number(req.params.id), { isAdmin }) });
  } catch (e) { next(e); }
});

const evidenceSchema = z.object({
  kind: z.enum(['file', 'note']).default('file'),
  file_id: z.number().int().optional(),
  note: z.string().max(5000).optional(),
});
router.post('/disputes/:id/evidence', authRequired, validate(evidenceSchema), (req, res, next) => {
  try {
    const d = req.validated;
    res.status(201).json({
      data: ratings.addEvidence(req.user.id, Number(req.params.id),
        { kind: d.kind, fileId: d.file_id ?? null, note: d.note ?? null }, req.ip),
    });
  } catch (e) { next(e); }
});

const statusSchema = z.object({
  status: z.enum(['open', 'under_review', 'resolved', 'rejected']),
  resolution: z.string().max(5000).optional(),
});
router.patch('/disputes/:id/status', authRequired, validate(statusSchema), (req, res, next) => {
  try {
    res.json({ data: ratings.setDisputeStatus(req, Number(req.params.id), req.validated, req.ip) });
  } catch (e) { next(e); }
});

// ── Admin: the dispute queue ─────────────────────────────────────────────────
// Resolution is an operator action; it is gated on the same permission the rest of
// the admin panel uses for reports, not on company membership.
router.get('/admin/disputes', authRequired, requirePermission('reports.view'), (req, res, next) => {
  try {
    const status = req.query.status;
    if (status && !ratings.DISPUTE_STATUSES.includes(status)) throw require('../errors').badRequest('Invalid dispute status');
    const db = require('../db');
    const where = status ? ' WHERE status = ?' : '';
    const args = status ? [status] : [];
    // Preserve the historical response for existing consumers; the admin UI opts
    // into pagination, so older disputes are never silently hidden by a fixed cap.
    if (req.query.page === undefined && req.query.limit === undefined) {
      return res.json({ data: db.query(`SELECT * FROM disputes${where} ORDER BY id DESC LIMIT 200`, args) });
    }
    const { page, limit, offset } = pagination(req);
    const total = Number(db.get(`SELECT COUNT(*) AS c FROM disputes${where}`, args).c);
    const rows = db.query(`SELECT * FROM disputes${where} ORDER BY id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
    return paged(res, rows, total, page, limit);
  } catch (e) { next(e); }
});

module.exports = router;
