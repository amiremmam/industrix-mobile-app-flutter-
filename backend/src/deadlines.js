'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Deadline sweeps.
//
// A quote deadline is only useful if somebody is told about it. This module runs
// the sweep that turns `rfqs.quote_deadline` into notifications:
//
//   * `deadline_soon`  — the deadline is close and the supplier has not quoted.
//   * `deadline_closed`— the deadline passed while the request was still open.
//
// The sweep is *idempotent by construction*: `deadline_alerts` has a UNIQUE
// (rfq_id, user_id, kind) constraint, so running it twice — which happens
// whenever two instances overlap, or when an operator re-runs it by hand — sends
// nothing twice. The insert is attempted first and a conflict means "already
// sent"; there is no check-then-insert window to race in.
//
// Delivery is In-App only. Push/Email remain unconfigured (notifications.push
// records `pending_provider`), so an alert that lands here is a row the app can
// show, not an outbound message. This is deliberate, not an omission.
// ─────────────────────────────────────────────────────────────────────────────
const { run, query } = require('./db');
const notifications = require('./notifications');
const flags = require('./flags');

const HOUR = 60 * 60 * 1000;
// How far ahead "soon" looks. Wide enough that a once-hourly sweep never misses a
// deadline, narrow enough that suppliers are not nagged about a distant one.
const SOON_MS = 48 * HOUR;

/** A single alert row is also the dedupe token: false means it already existed. */
function claimAlert(rfqId, userId, kind) {
  try {
    run('INSERT INTO deadline_alerts (rfq_id, user_id, kind) VALUES (?,?,?)', [rfqId, userId, kind]);
    return true;
  } catch (e) {
    // The UNIQUE constraint is the only expected failure. Anything else is real.
    if (/UNIQUE|duplicate key/i.test(String(e && e.message))) return false;
    throw e;
  }
}

function deadlineOf(rfq) {
  if (!rfq.quote_deadline) return null;
  const t = Date.parse(String(rfq.quote_deadline).replace(' ', 'T'));
  return Number.isNaN(t) ? null : t;
}

/**
 * Sweep open requests and alert the people who still owe a quote.
 *
 * @param {object} [opts]
 * @param {number} [opts.now]  injectable clock, so tests need not sleep
 * @returns {{soon:number, closed:number, considered:number}}
 */
function sweepDeadlines({ now = Date.now() } = {}) {
  // The flag is checked here rather than at the endpoint so every caller — the
  // admin job, a test, a future scheduler — obeys the same switch.
  if (!flags.isEnabled('deadlines.sweep')) return { soon: 0, closed: 0, considered: 0, disabled: true };
  const rfqs = query(
    `SELECT id, buyer_company_id, quote_deadline, status, title
       FROM rfqs
      WHERE deleted_at IS NULL
        AND quote_deadline IS NOT NULL
        AND status IN ('open','quoted')`,
  );

  let soon = 0;
  let closed = 0;

  for (const rfq of rfqs) {
    const due = deadlineOf(rfq);
    if (due === null) continue;

    // Who owes a quote: everyone addressed by the request who has not quoted yet.
    // Someone who already quoted needs no reminder to quote.
    const owed = query(
      `SELECT r.company_id
         FROM rfq_recipients r
        WHERE r.rfq_id = ?
          AND NOT EXISTS (
            SELECT 1 FROM quotes q
             WHERE q.rfq_id = r.rfq_id AND q.supplier_company_id = r.company_id
               AND q.status <> 'withdrawn')`,
      [rfq.id],
    );
    const isClosed = due <= now;
    const isSoon = !isClosed && due - now <= SOON_MS;
    if (!isSoon && !isClosed) continue;

    const kind = isClosed ? 'deadline_closed' : 'deadline_soon';
    for (const row of owed) {
      // Notify the company's members who have not muted RFQ alerts: any one of
      // them may quote. membersOf() returns plain user ids and applies the
      // notification_preferences.rfqs opt-out.
      for (const userId of notifications.membersOf(row.company_id, { kind: 'rfq' })) {
        const claimed = claimAlert(rfq.id, userId, kind);
        if (!claimed) continue;
        notifications.push(userId, {
          kind: isClosed ? 'rfq_deadline_closed' : 'rfq_deadline_soon',
          titleAr: isClosed ? 'انتهى موعد تقديم العرض' : 'موعد تقديم العرض يقترب',
          titleEn: isClosed ? 'Quote deadline passed' : 'Quote deadline approaching',
          bodyAr: isClosed
            ? `انتهى موعد تقديم العروض على الطلب «${rfq.title || rfq.id}».`
            : `باقي أقل من 48 ساعة لتقديم عرضك على الطلب «${rfq.title || rfq.id}».`,
          bodyEn: isClosed
            ? `The quote deadline for "${rfq.title || rfq.id}" has passed.`
            : `Less than 48 hours left to quote on "${rfq.title || rfq.id}".`,
          refKind: 'rfq',
          refId: rfq.id,
          deepLink: `/rfqs/${rfq.id}`,
          dedupeKey: `deadline:${rfq.id}:${userId}:${kind}`,
        });
        if (isClosed) closed += 1; else soon += 1;
      }
    }
  }

  return { soon, closed, considered: rfqs.length };
}

module.exports = { sweepDeadlines, claimAlert, SOON_MS, HOUR };
