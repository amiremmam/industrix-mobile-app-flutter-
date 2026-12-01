'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Moderation — the difference between hiding something and unwriting it.
//
// Three rules, each of which exists because the obvious alternative is a lie:
//
//   1. NOTHING IS DELETED. A hidden rating keeps every column it had. Hiding is a
//      visible state, not an absence — the public average changes, the row does not.
//
//   2. EVERY DECISION IS A ROW. The current state of a target is the newest row in
//      `moderation_actions` for it. There is no `hidden` column to drift out of step
//      with the log, because there is no column.
//
//   3. A REASON IS REQUIRED. An unexplained hide is indistinguishable from a bug,
//      and the author is entitled to know which. `reason` is NOT NULL in the schema
//      and re-checked here so the error names the field rather than the constraint.
//
// The aggregate is the part that is easy to get wrong: `ratingsForCompany` shares
// its SQL with the public company profile, so a filter added in one place and not
// the other produces two different averages for the same company on the same day.
// The public list and average share a single SQL visibility predicate in ratings.js.
// ─────────────────────────────────────────────────────────────────────────────
const { get, query, run, transaction } = require('./db');
const { badRequest, notFound, conflict, forbidden } = require('./errors');
const { audit, notify } = require('./audit');
const flags = require('./flags');

const TARGET_KINDS = ['rating'];
const ACTIONS = ['hid', 'restored'];
const REPORT_STATUSES = ['open', 'under_review', 'resolved', 'dismissed'];
// A report moves forward or is dismissed; a resolved report may be reopened by a
// second report, not by setting the status backwards by hand.
const REPORT_TRANSITIONS = {
  open: ['under_review', 'resolved', 'dismissed'],
  under_review: ['resolved', 'dismissed'],
  resolved: [],
  dismissed: [],
};
const REPORT_TARGET_KINDS = ['rating', 'product'];

/** Absolute URLs, `../` walks and control characters: nothing a client should ever send. */
function assertSafeText(value, field, { max = 1000, required = true } = {}) {
  if (value == null || String(value).trim() === '') {
    if (required) throw badRequest(`${field} is required`);
    return null;
  }
  const s = String(value).trim();
  if (s.length > max) throw badRequest(`${field} must be at most ${max} characters`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s)) {
    throw badRequest(`${field} contains control characters`);
  }
  if (/(https?:)?\/\//i.test(s)) throw badRequest(`${field} must be text, not a link`);
  if (s.includes('../')) throw badRequest(`${field} must be text, not a path`);
  return s;
}

/** Phase 6 gate. Filing a report is always open; DECIDING is what the gate covers. */
function moderationEnabled() { return flags.isEnabled('moderation.enabled'); }
function assertEnabled() {
  if (!moderationEnabled()) throw forbidden('moderation.enabled is not enabled on this deployment');
}

function assertTargetKind(kind) {
  if (!TARGET_KINDS.includes(kind)) throw badRequest(`target_kind must be one of ${TARGET_KINDS.join(', ')}`);
}

/** The newest decision for a target, or null when no decision was ever taken. */
function latestAction(kind, id) {
  return get(
    'SELECT * FROM moderation_actions WHERE target_kind = ? AND target_id = ? ORDER BY id DESC LIMIT 1',
    [kind, id],
  ) || null;
}

/** Is this target currently hidden? The single predicate the whole system reads. */
function isHidden(kind, id) {
  const last = latestAction(kind, id);
  return Boolean(last && last.action === 'hid');
}

/**
 * The ids of every rating currently hidden.
 *
 * Returned as an array so callers can interpolate it into `NOT IN (...)`; SQLite and
 * Postgres both accept the empty-array case through the caller's guard, which is
 * spelled out in the SQL rather than left to chance (see ratings.js).
 */
function hiddenRatingIds() {
  return query(
    `SELECT a.target_id AS id
       FROM moderation_actions a
      WHERE a.target_kind = 'rating'
        AND a.action = 'hid'
        AND a.id = (SELECT MAX(b.id) FROM moderation_actions b
                     WHERE b.target_kind = 'rating' AND b.target_id = a.target_id)`,
  ).map((r) => Number(r.id));
}

function assertVisibleTarget(kind, id) {
  if (kind === 'rating') {
    if (!get('SELECT id FROM order_ratings WHERE id = ?', [id])) throw notFound('Rating');
    return;
  }
  if (!get('SELECT id FROM reports WHERE id = ?', [id])) throw notFound('Report');
}

/**
 * Hide or restore a target. Idempotent in the sense that matters: repeating the same
 * decision is refused rather than logged twice, because two identical rows in an audit
 * log make "who hid this and when" ambiguous.
 */
function decide(actorUserId, { target_kind: kind, target_id: targetId, action, reason }, ip) {
  assertEnabled();
  assertTargetKind(kind);
  const id = Number(targetId);
  if (!Number.isInteger(id) || id <= 0) throw badRequest('target_id must be a positive integer');
  if (!ACTIONS.includes(action)) throw badRequest(`action must be one of ${ACTIONS.join(', ')}`);
  const why = assertSafeText(reason, 'reason', { max: 500 });
  return transaction(() => {
  // Acquire the target's write lock before reading the latest decision. The same
  // lock serializes concurrent moderators on both supported database engines.
  if (!run('UPDATE order_ratings SET id = id WHERE id = ?', [id]).changes) throw notFound('Rating');

  const current = isHidden(kind, id);
  if (action === 'hid' && current) throw conflict('This target is already hidden');
  if (action === 'restored' && !current) throw conflict('This target is not hidden, so there is nothing to restore');

  const { id: actionId } = run(
    `INSERT INTO moderation_actions (target_kind, target_id, action, reason, actor_user_id)
     VALUES (?,?,?,?,?)`,
    [kind, id, action, why, actorUserId],
  );
  audit(actorUserId, `moderation.${action}`, kind, id, null, { reason: why, action_id: actionId }, ip);

  // The author of a hidden rating is told. Being silently removed from a public
  // profile is the kind of thing a person discovers months later and cannot explain.
  if (kind === 'rating') {
    const rating = get('SELECT * FROM order_ratings WHERE id = ?', [id]);
    if (rating && action === 'hid') {
      notify(Number(rating.author_user_id), 'rating.hidden',
        'تم إخفاء تقييمك', 'Your rating was hidden',
        `أُخفي تقييمك على الأوردر #${rating.order_id}: ${why}`,
        `Your rating on order #${rating.order_id} was hidden: ${why}`,
        'order', Number(rating.order_id));
    }
  }
  return { target_kind: kind, target_id: id, action, reason: why, hidden: action === 'hid' };
  });
}

/** The whole decision history of a target, oldest first: the appeal record. */
function historyFor(kind, id) {
  assertTargetKind(kind);
  return {
    target_kind: kind,
    target_id: Number(id),
    hidden: isHidden(kind, Number(id)),
    actions: query(
      `SELECT a.id, a.action, a.reason, a.actor_user_id, u.full_name AS actor, a.created_at
         FROM moderation_actions a LEFT JOIN users u ON u.id = a.actor_user_id
        WHERE a.target_kind = ? AND a.target_id = ? ORDER BY a.id`,
      [kind, Number(id)],
    ),
  };
}

// ── Reports: the intake side ────────────────────────────────────────────────

/**
 * File a report. A reporter is a person, and the target is described by kind + id —
 * never by a URL and never by a name, so a report cannot be a vector for a link.
 */
function fileReport(userId, { target_kind: kind, target_id: targetId, reason, severity } = {}, ip) {
  if (!REPORT_TARGET_KINDS.includes(kind)) {
    throw badRequest(`target_kind must be one of ${REPORT_TARGET_KINDS.join(', ')}`);
  }
  const id = Number(targetId);
  if (!Number.isInteger(id) || id <= 0) throw badRequest('target_id must be a positive integer');
  const why = assertSafeText(reason, 'reason', { max: 1000 });
  const sev = severity || 'normal';
  if (!['low', 'normal', 'high'].includes(sev)) throw badRequest('severity must be low, normal or high');

  return transaction(() => {
  // Serialize filings on the target before checking for an open duplicate.
  // Only published, non-deleted products are reportable: otherwise probing IDs
  // would disclose the existence of another user's unpublished catalog drafts.
  if (kind === 'rating') {
    if (!run('UPDATE order_ratings SET id = id WHERE id = ?', [id]).changes) throw notFound('Rating');
  } else {
    if (!run("UPDATE products SET id = id WHERE id = ? AND status = 'active' AND deleted_at IS NULL", [id]).changes) {
      throw notFound('Product');
    }
  }

  // Reporting the same thing twice is a duplicate, not a second signal — otherwise a
  // single annoyed user can make any target look like a crisis.
  const dup = get(
    `SELECT id FROM reports WHERE reporter_user_id = ? AND target_kind = ? AND target_id = ?
       AND status IN ('open','under_review')`, [userId, kind, id]);
  if (dup) throw conflict('You have already reported this, and it is still open');

  const { id: reportId } = run(
    `INSERT INTO reports (reporter_user_id, target_kind, target_id, reason, severity)
     VALUES (?,?,?,?,?)`, [userId, kind, id, why, sev]);
  audit(userId, 'report.file', kind, id, null, { report_id: reportId, severity: sev }, ip);
  return get('SELECT * FROM reports WHERE id = ?', [reportId]);
  });
}

function reportQueue({ status = 'open', limit = 50, offset = 0 } = {}) {
  const st = REPORT_STATUSES.includes(status) ? status : 'open';
  const rows = query(
    `SELECT r.*, u.full_name AS reporter
       FROM reports r LEFT JOIN users u ON u.id = r.reporter_user_id
      WHERE r.status = ? ORDER BY r.id DESC LIMIT ? OFFSET ?`, [st, Math.min(Number(limit) || 50, 200), Math.max(0, Number(offset) || 0)]);
  return rows.map((r) => ({ ...r, ...(r.target_kind === 'rating'
    ? { target_hidden: isHidden('rating', Number(r.target_id)) } : {}) }));
}

/**
 * The full report for a reviewer: the report, its target (so a rating is read in
 * context rather than by id alone), and the moderation trail.
 */
function getReport(reportId) {
  const r = get('SELECT * FROM reports WHERE id = ?', [reportId]);
  if (!r) throw notFound('Report');
  const out = {
    report: r,
    target: null,
    moderation: r.target_kind === 'rating' ? historyFor('rating', Number(r.target_id)) : null,
  };
  if (r.target_kind === 'rating') {
    out.target = get(
      `SELECT rt.*, c.name_ar AS author_company_ar, c.name_en AS author_company_en
         FROM order_ratings rt LEFT JOIN companies c ON c.id = rt.author_company_id
        WHERE rt.id = ?`, [Number(r.target_id)]);
  } else if (r.target_kind === 'product') {
    // Context is available to moderators, but an actual catalog review/archive
    // still requires the independent products.review capability.
    out.target = get(`SELECT id, sku, name_ar, name_en, description_ar, description_en, status
                        FROM products WHERE id = ?`, [Number(r.target_id)]) || null;
  }
  return out;
}

function resolveReport(actorUserId, reportId, { status, resolution } = {}, ip) {
  return transaction(() => {
  if (!run('UPDATE reports SET id = id WHERE id = ?', [Number(reportId)]).changes) throw notFound('Report');
  const r = get('SELECT * FROM reports WHERE id = ?', [Number(reportId)]);
  if (!r) throw notFound('Report');
  if (!REPORT_STATUSES.includes(status)) throw badRequest(`status must be one of ${REPORT_STATUSES.join(', ')}`);
  const allowed = REPORT_TRANSITIONS[r.status] || [];
  if (!allowed.includes(status)) {
    throw conflict(`Illegal report transition: ${r.status} -> ${status} (allowed: ${allowed.length ? allowed.join(', ') : 'none, state is final'})`);
  }
  const note = assertSafeText(resolution, 'resolution', { max: 1000, required: status === 'resolved' });
  run(`UPDATE reports SET status = ?, resolution = ?, resolved_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [status, note, actorUserId, Number(reportId)]);
  audit(actorUserId, 'report.status', 'report', Number(reportId), { status: r.status }, { status, resolution: note }, ip);
  return get('SELECT * FROM reports WHERE id = ?', [Number(reportId)]);
  });
}

// Archive through the established product-review lifecycle, never by impersonating
// a rating decision. Caller must hold both capabilities; the route enforces them.
function archiveReportedProduct(actorUserId, reportId, resolution, ip) {
  assertEnabled();
  const note = assertSafeText(resolution, 'resolution', { max: 1000 });
  return transaction(() => {
    if (!run('UPDATE reports SET id = id WHERE id = ?', [Number(reportId)]).changes) throw notFound('Report');
    const report = get('SELECT * FROM reports WHERE id = ?', [Number(reportId)]);
    if (report.target_kind !== 'product') throw badRequest('Report target must be a product');
    if (!['open', 'under_review'].includes(report.status)) throw conflict('Report is already final');
    // Serialize against other report-driven archives before reading product state.
    if (!run('UPDATE products SET id = id WHERE id = ? AND deleted_at IS NULL', [Number(report.target_id)]).changes) throw notFound('Product');
    const product = require('./master_products').archiveProduct(Number(report.target_id), actorUserId);
    const resolved = resolveReport(actorUserId, reportId, { status: 'resolved', resolution: note }, ip);
    return { report: resolved, product };
  });
}

// ── Signals: the numbers an operator should have been able to see already ────

/**
 * Fake-rating signals for one company.
 *
 * Deliberately NOT a fraud score. Each figure is a fact with a name, and the client is
 * expected to show the facts to a human. A composite "trust score" would hide exactly
 * the reasoning an appeal needs. Zero ratings means every ratio is null, not 0% —
 * "no data" and "perfect" are not the same claim.
 */
function ratingSignals(companyId) {
  const id = Number(companyId);
  if (!get('SELECT id FROM companies WHERE id = ?', [id])) throw notFound('Company');
  const total = Number(get('SELECT COUNT(*) c FROM order_ratings WHERE subject_company_id = ?', [id]).c);
  const hidden = Number(get(
    `SELECT COUNT(*) c FROM order_ratings WHERE subject_company_id = ?
       AND id IN (SELECT target_id FROM moderation_actions WHERE target_kind = 'rating'
                    AND action = 'hid'
                    AND id = (SELECT MAX(b.id) FROM moderation_actions b
                               WHERE b.target_kind = 'rating' AND b.target_id = moderation_actions.target_id))`,
    [id]).c);
  const distinctAuthors = Number(get(
    'SELECT COUNT(DISTINCT author_company_id) c FROM order_ratings WHERE subject_company_id = ?', [id]).c);
  const extras = Number(get(
    `SELECT COUNT(*) c FROM (
       SELECT author_company_id FROM order_ratings WHERE subject_company_id = ?
        GROUP BY author_company_id HAVING COUNT(*) > 1) AS repeated_authors`, [id]).c);
  // Both sides rating each other on the same order, repeatedly, is the classic ring.
  const mutual = Number(get(
    `SELECT COUNT(*) c FROM order_ratings a
       JOIN order_ratings b ON b.order_id = a.order_id AND b.id <> a.id
      WHERE a.subject_company_id = ? AND b.subject_company_id = a.author_company_id`, [id]).c);
  const oneStar = Number(get(
    'SELECT COUNT(*) c FROM order_ratings WHERE subject_company_id = ? AND rating = 1', [id]).c);
  const oneStarShare = total ? Math.round((oneStar / total) * 10000) / 10000 : null;
  const concentrated = total ? Math.round((extras / Math.max(distinctAuthors, 1)) * 10000) / 10000 : null;
  return {
    company_id: id,
    ratings_total: total,
    ratings_hidden: hidden,
    distinct_authors: distinctAuthors,
    authors_with_multiple_ratings: extras,
    concentration: concentrated,
    mutual_pairs: mutual,
    one_star_share: oneStarShare,
    // Flags, not verdicts. Each names the observation it came from.
    flags: [
      ...(concentrated != null && concentrated >= 0.5 ? ['rating_concentration'] : []),
      ...(mutual >= 2 ? ['mutual_rating_pairs'] : []),
      ...(total >= 5 && oneStarShare >= 0.5 ? ['one_star_share_high'] : []),
      ...(hidden > 0 ? ['has_hidden_ratings'] : []),
    ],
  };
}

/**
 * Account signals for a company: how much of its paperwork is real, how new it is,
 * how much has been verified, and how it has behaved. Every value is read from a
 * table that already exists; nothing is inferred from names or addresses.
 */
function accountSignals(companyId) {
  const c = get('SELECT * FROM companies WHERE id = ?', [Number(companyId)]);
  if (!c) throw notFound('Company');
  const members = Number(get('SELECT COUNT(*) c FROM company_members WHERE company_id = ?', [c.id]).c);
  const verifiedMembers = Number(get(
    `SELECT COUNT(DISTINCT m.user_id) c FROM company_members m
       JOIN users u ON u.id = m.user_id WHERE m.company_id = ? AND u.email_verified = 1`, [c.id]).c);
  const docs = Number(get('SELECT COUNT(*) c FROM company_documents WHERE company_id = ? AND file_id IS NOT NULL', [c.id]).c);
  const completedOrders = Number(get(
    'SELECT COUNT(*) c FROM completed_orders WHERE buyer_company_id = ? OR supplier_company_id = ?', [c.id, c.id]).c);
  const disputesOpened = Number(get('SELECT COUNT(*) c FROM disputes WHERE opened_by_company_id = ?', [c.id]).c);
  const disputeShare = completedOrders ? Math.round((disputesOpened / completedOrders) * 10000) / 10000 : null;
  const timestamp = String(c.created_at).replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00');
  const created = Date.parse(/[zZ]|[+-]\d\d(?::?\d\d)?$/.test(timestamp) ? timestamp : `${timestamp}Z`);
  const age = Number.isFinite(created) ? Math.max(0, Math.floor((Date.now() - created) / 86400000)) : null;
  const paperwork = Boolean(c.commercial_reg && String(c.commercial_reg).trim() && c.tax_id && String(c.tax_id).trim());
  return {
    company_id: Number(c.id),
    name_ar: c.name_ar,
    verification_status: c.verification_status,
    age_days: age,
    // Presence only; these values are not proof of authenticity.
    paperwork_complete: paperwork,
    members,
    verified_members: verifiedMembers,
    all_members_unverified: members > 0 && verifiedMembers === 0,
    documents_on_file: docs,
    completed_orders: completedOrders,
    disputes_opened: disputesOpened,
    dispute_share: disputeShare,
    flags: [
      ...(age != null && age <= 1 && completedOrders === 0 ? ['brand_new_no_activity'] : []),
      ...(members > 0 && verifiedMembers === 0 ? ['no_verified_member'] : []),
      ...(disputeShare != null && disputeShare >= 0.5 ? ['dispute_share_high'] : []),
    ],
  };
}

module.exports = {
  TARGET_KINDS, ACTIONS, REPORT_STATUSES, REPORT_TRANSITIONS, REPORT_TARGET_KINDS,
  moderationEnabled, assertEnabled,
  assertSafeText, latestAction, isHidden, hiddenRatingIds,
  decide, historyFor, fileReport, reportQueue, getReport, resolveReport, archiveReportedProduct,
  ratingSignals, accountSignals,
};
