'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Notification service.
//
// SCOPE, STATED HONESTLY: this delivers IN-APP notifications only. Rows are
// written to `notifications` and read by the client. Push (FCM) and email are
// NOT delivered — there is no provider credential in this environment — so the
// `notification_outbox` table records the intent and leaves the delivery state
// as 'pending_provider'. Nothing in this file claims otherwise.
//
// DEDUPLICATION: a `dedupe_key` makes an event idempotent. Re-running a match,
// or two concurrent requests racing to notify about the same quote, produces one
// row. The UNIQUE constraint is the enforcement, not an application-level check,
// because a check-then-insert races.
// ─────────────────────────────────────────────────────────────────────────────
const crypto = require('node:crypto');
const { get, run, query, transaction } = require('./db');
const { logger } = require('./logging');

const CHANNELS = {
  in_app: { enabled: true, provider: 'database' },
  // Neither of these has a provider here. `enabled:false` is read by the sender,
  // so no code path can believe it delivered a push.
  push: { enabled: false, provider: null, reason: 'no FCM server credential configured' },
  email: { enabled: false, provider: null, reason: 'no SMTP credential configured' },
};

/** Whether an out-of-band channel actually has a provider behind it. */
function outboundChannels() {
  return Object.entries(CHANNELS)
    .filter(([k]) => k !== 'in_app')
    .map(([channel, cfg]) => ({
      channel,
      configured: Boolean(cfg.enabled && cfg.provider),
      reason: cfg.reason || (cfg.enabled ? null : 'disabled'),
    }));
}

function hashKey(parts) {
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 40);
}

/**
 * Create one notification for one user, idempotently.
 * Returns { id, created } — `created:false` means the dedupe key already existed.
 */
function push(userId, { kind, titleAr, titleEn, bodyAr, bodyEn, refKind, refId, deepLink, dedupeKey, companyId }) {
  const key = dedupeKey || hashKey([kind, refKind || '', String(refId ?? ''), String(userId)]);
  const existing = get('SELECT id FROM notifications WHERE dedupe_key = ?', [key]);
  if (existing) return { id: existing.id, created: false };

  const { id } = run(
    `INSERT INTO notifications (user_id, kind, title_ar, title_en, body_ar, body_en, ref_kind, ref_id,
       deep_link, dedupe_key, delivery_status, company_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,'delivered',?)`,
    [userId, kind, titleAr, titleEn || titleAr, bodyAr || titleAr, bodyEn || titleEn || titleAr,
      refKind || null, refId || null, deepLink || null, key, companyId || null],
  );

  // Record the out-of-band intents without pretending they were delivered.
  for (const channel of ['push', 'email']) {
    if (CHANNELS[channel].enabled) continue;
    run(`INSERT INTO notification_outbox (notification_id, channel, state, reason, dedupe_key)
         VALUES (?,?,?,?,?)`, [id, channel, 'pending_provider', CHANNELS[channel].reason, key]);
  }
  return { id, created: true };
}

/** Every member of a company, skipping anyone who muted this kind of alert. */
function membersOf(companyId, { kind = null } = {}) {
  const rows = query('SELECT user_id FROM company_members WHERE company_id = ?', [companyId]);
  const out = [];
  for (const r of rows) {
    if (kind) {
      const prefs = get('SELECT orders, rfqs FROM notification_preferences WHERE user_id = ?', [r.user_id]);
      if (prefs) {
        if (kind === 'order' && Number(prefs.orders) === 0) continue;
        if (kind === 'rfq' && Number(prefs.rfqs) === 0) continue;
      }
    }
    out.push(Number(r.user_id));
  }
  return out;
}

/**
 * Notify the suppliers a matching run selected. Returns how many notifications
 * were actually created (dedupe may make it zero on a re-run).
 */
function notifyMatchedSuppliers(rfq, matched, actorUserId) {
  let created = 0;
  transaction(() => {
    for (const m of matched) {
      const recipients = membersOf(m.company_id, { kind: 'rfq' });
      for (const userId of recipients) {
        const r = push(userId, {
          kind: 'rfq.matched',
          titleAr: 'طلب مطابق جديد',
          titleEn: 'New matched request',
          bodyAr: rfq.title,
          bodyEn: rfq.title,
          refKind: 'rfq',
          refId: rfq.id,
          deepLink: `/rfqs/${rfq.id}`,
          // One notification per (rfq, user) no matter how often the matcher runs.
          dedupeKey: hashKey(['rfq.matched', String(rfq.id), String(userId)]),
          companyId: m.company_id,
        });
        if (r.created) created += 1;
      }
      run('UPDATE rfq_matches SET notified_at = CURRENT_TIMESTAMP WHERE rfq_id = ? AND company_id = ?',
        [rfq.id, m.company_id]);
    }
  });
  logger.info('notifications.matched', { rfqId: rfq.id, matched: matched.length, created, actorUserId });
  return created;
}

/** Notify the buyer that a quote arrived, and whether it is the new lowest. */
function notifyQuoteReceived(rfq, quote, { isLowest, totals }) {
  const recipients = membersOf(rfq.buyer_company_id, { kind: 'rfq' });
  let created = 0;
  for (const userId of recipients) {
    const base = {
      refKind: 'rfq', refId: rfq.id, deepLink: `/rfqs/${rfq.id}`,
      companyId: rfq.buyer_company_id,
    };
    const q = push(userId, {
      ...base,
      kind: 'quote.received',
      titleAr: 'عرض سعر جديد',
      titleEn: 'New quote received',
      bodyAr: `${rfq.title} — ${totals.grand} EGP`,
      bodyEn: `${rfq.title} — ${totals.grand} EGP`,
      dedupeKey: hashKey(['quote.received', String(rfq.id), String(quote.id), String(userId)]),
    });
    if (q.created) created += 1;
    if (isLowest) {
      const l = push(userId, {
        ...base,
        kind: 'quote.lower_price',
        titleAr: 'سعر أقل',
        titleEn: 'Lower price received',
        bodyAr: `${rfq.title} — ${totals.grand} EGP${totals.delta != null
          ? ` (أقل بـ ${totals.delta}${totals.percent != null ? ` · ${totals.percent}%` : ''})` : ''}`,
        bodyEn: `${rfq.title} — ${totals.grand} EGP${totals.delta != null
          ? ` (${totals.delta} lower${totals.percent != null ? ` · ${totals.percent}%` : ''})` : ''}`,
        dedupeKey: hashKey(['quote.lower_price', String(rfq.id), String(quote.id), String(userId)]),
      });
      if (l.created) created += 1;
    }
  }
  return created;
}

function unreadCount(userId) {
  return Number(get('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0', [userId]).c);
}

module.exports = {
  outboundChannels,
  CHANNELS, push, membersOf, notifyMatchedSuppliers, notifyQuoteReceived, unreadCount, hashKey,
};
