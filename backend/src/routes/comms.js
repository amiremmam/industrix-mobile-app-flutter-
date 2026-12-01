'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Phase 5 HTTP surface: threads, messages, unread counts.
//
// Note what is ABSENT: no route takes a participant, and no body mentions one. A
// `counterparty_company_id` may be named when OPENING a thread about an entity, and it
// is validated against the entity's actual parties — it can select among them, never add
// to them. That is the difference between a scoping parameter and an authorisation hole.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const { z } = require('zod');
const { authRequired } = require('../auth');
const { validate } = require('../validation');
const comms = require('../comms');
const disclosure = require('../disclosure');
const flags = require('../flags');
const { forbidden, notFound } = require('../errors');

const router = express.Router();

const requireFlag = (key) => (req, res, next) => {
  if (!flags.isEnabled(key)) return next(forbidden(`${key} is not enabled on this deployment`));
  return next();
};

const entityKinds = z.enum(['rfq', 'quote', 'order', 'shipment', 'service_order']);

router.get('/conversations', authRequired, requireFlag('comms.threads'), (req, res, next) => {
  try {
    res.json({ data: comms.listThreads(req.user.id) });
  } catch (e) { next(e); }
});

/**
 * Open (or find) the thread about an entity.
 *
 * `counterparty_company_id` selects among the entity's parties. Naming a company that is
 * not a party is a 404 — a request for something that does not exist, not a permission
 * refusal, because "you may not message that company" would confirm they exist.
 */
router.post('/conversations', authRequired, requireFlag('comms.threads'),
  validate(z.object({
    entity_kind: entityKinds,
    entity_id: z.number().int().positive(),
    counterparty_company_id: z.number().int().positive().optional(),
  })), (req, res, next) => {
    try {
      const d = req.validated;
      res.status(201).json({
        data: comms.openThread(req.user.id, d.entity_kind, d.entity_id,
          { counterpartyCompanyId: d.counterparty_company_id ?? null }, req.ip),
      });
    } catch (e) { next(e); }
  });

/** Who can be talked to about an entity, and which threads already exist (mine only). */
router.get('/entities/:kind/:id/conversations', authRequired, requireFlag('comms.threads'),
  (req, res, next) => {
    try {
      const kind = req.params.kind;
      if (!comms.ENTITY_KINDS.includes(kind)) throw notFound('Entity');
      res.json({ data: comms.entityThreads(req.user.id, kind, Number(req.params.id)) });
    } catch (e) { next(e); }
  });

router.get('/conversations/:id', authRequired, requireFlag('comms.threads'), (req, res, next) => {
  try {
    // The budget is charged by the number of messages the response will carry. A thread
    // is a disclosure surface of its own: it holds prices, dates and commitments.
    const thread = comms.getThread(req.user.id, Number(req.params.id), {
      markRead: req.query.mark_read !== 'false',
      budgetCharge: (count) => {
        if (count > 0) disclosure.charge(req, 'comms.thread', count, { detail: 'thread read' });
      },
    });
    res.json({ data: thread });
  } catch (e) { next(e); }
});

router.post('/conversations/:id/messages', authRequired, requireFlag('comms.threads'),
  validate(z.object({ body: z.string().min(1).max(4000) })), (req, res, next) => {
    try {
      const msg = comms.sendMessage(req.user.id, Number(req.params.id), req.validated.body, req.ip);
      res.status(201).json({ data: msg });
    } catch (e) { next(e); }
  });

// There is deliberately NO PATCH and NO DELETE on a message. Append-only is expressed by
// not having the route, which is stronger than expressing it in a handler: a client
// cannot discover a way to edit history because there is nothing to discover.
router.all('/conversations/:id/messages/:messageId', authRequired, (req, res, next) => {
  next(notFound('Route'));
});

module.exports = router;
