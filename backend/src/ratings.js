'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Ratings and disputes — the rules a foreign key cannot express.
//
// The database refuses a rating on an uncompleted order by itself (no row in
// `completed_orders` means no row in `order_ratings`), and refuses a self-rating and
// a duplicate side on its own. What is left is the question "is this caller a party
// to this order, and therefore which company is it rating?" — that depends on the
// caller's role on THIS order, so it is decided here and nowhere else.
//
// The cardinal rule: nothing in the request decides who is being rated. The body
// carries a rating and a comment. Everything else is read from the order.
// ─────────────────────────────────────────────────────────────────────────────
const { get, query, run, transaction } = require('./db');
const { badRequest, notFound, forbidden, conflict } = require('./errors');
const { audit, notify } = require('./audit');

const ROLE_OF_COLUMN = {
  buyer: { own: 'buyer_company_id', subject: 'supplier_company_id' },
  supplier: { own: 'supplier_company_id', subject: 'buyer_company_id' },
};
const ROLES = Object.keys(ROLE_OF_COLUMN);

const DISPUTE_STATUSES = ['open', 'under_review', 'resolved', 'rejected'];
const DISPUTE_TRANSITIONS = {
  open: ['under_review', 'resolved', 'rejected'],
  under_review: ['resolved', 'rejected'],
  resolved: [],
  rejected: [],
};

/** Companies the user belongs to. Membership, not officer status: a member may rate. */
function companiesOf(userId) {
  return query('SELECT company_id FROM company_members WHERE user_id = ?', [userId])
    .map((r) => Number(r.company_id));
}

/**
 * Notify every member of a company. `notify` writes one row per USER, and the
 * outbox tolerates a failure, so a company with no members simply produces nothing.
 */
function notifyCompanyMembers(companyId, kind, titleAr, titleEn, bodyAr, bodyEn, refKind, refId) {
  const members = query('SELECT user_id FROM company_members WHERE company_id = ?', [companyId]);
  for (const m of members) {
    notify(Number(m.user_id), kind, titleAr, titleEn, bodyAr, bodyEn, refKind, refId);
  }
}

/**
 * Which company is the caller rating, on this order?
 * Returns { role, authorCompanyId, subjectCompanyId } or throws.
 * A caller in BOTH companies of the same order is ambiguous, so it is refused
 * rather than resolved by a guess.
 */
function resolveSides(order, userId) {
  const mine = companiesOf(userId);
  const buyer = Number(order.buyer_company_id);
  const supplier = Number(order.supplier_company_id);
  const isBuyer = mine.includes(buyer);
  const isSupplier = mine.includes(supplier);
  if (isBuyer && isSupplier) {
    throw conflict('You belong to both parties of this order, so there is no counterparty to rate');
  }
  if (!isBuyer && !isSupplier) throw notFound('Order');
  const role = isBuyer ? 'buyer' : 'supplier';
  return {
    role,
    authorCompanyId: isBuyer ? buyer : supplier,
    subjectCompanyId: isBuyer ? supplier : buyer,
  };
}

/**
 * Record that an order completed. Called at the one transition that reaches it.
 * Idempotent, because a retried status change must not fail on the certificate.
 */
function certifyCompleted(order) {
  if (!order || order.status !== 'completed') return false;
  run(`INSERT INTO completed_orders (order_id, buyer_company_id, supplier_company_id)
       SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM completed_orders WHERE order_id = ?)`,
  [order.id, order.buyer_company_id, order.supplier_company_id, order.id]);
  return true;
}

/**
 * Create a rating. Throws with the reason on every refusal, so a client that is
 * refused learns which of the four rules it broke rather than a bare 400.
 */
function createRating(userId, orderId, { rating, comment } = {}, ip) {
  const order = get('SELECT * FROM orders WHERE id = ?', [orderId]);
  // A non-party gets 404, not 403: whether an order exists is itself not their
  // business.
  if (!order) throw notFound('Order');
  const sides = resolveSides(order, userId);

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw badRequest('rating must be a whole number from 1 to 5');
  }
  if (order.status !== 'completed') {
    throw conflict(`This order is "${order.status}"; it can be rated only once completed`);
  }
  const existing = get('SELECT id FROM order_ratings WHERE order_id = ? AND author_role = ?',
    [orderId, sides.role]);
  if (existing) throw conflict(`You have already rated this order as the ${sides.role}`);

  // The certificate is the database's own precondition; make sure it exists before
  // relying on the foreign key to check it. If this insert is missing, the rating
  // insert below fails — which is the intended failure mode, not a silent success.
  certifyCompleted(order);

  const { id } = run(
    `INSERT INTO order_ratings (order_id, author_role, author_user_id, author_company_id, subject_company_id, rating, comment)
     VALUES (?,?,?,?,?,?,?)`,
    [orderId, sides.role, userId, sides.authorCompanyId, sides.subjectCompanyId, rating, comment || null]);
  audit(userId, 'rating.create', 'order', orderId, null,
    { role: sides.role, subject_company_id: sides.subjectCompanyId, rating }, ip);
  // Tell the people who run the rated company. `notify` addresses a USER, not a
  // company, so the company has to be expanded into its members: passing a company
  // id here would have written a notification to an unrelated user whose id happened
  // to match, or failed the foreign key.
  notifyCompanyMembers(sides.subjectCompanyId, 'rating.received',
    'تم تقييم شركتك', 'Your company was rated',
    `حصلت شركتك على تقييم ${rating}/5 على الأوردر #${orderId}`,
    `Your company received ${rating}/5 on order #${orderId}`,
    'order', orderId);
  return get('SELECT * FROM order_ratings WHERE id = ?', [id]);
}

/**
 * The ratings a company received, with an honest aggregate.
 *
 * Moderated ratings are excluded from BOTH the list and the average, by one shared
 * predicate (moderation.hiddenRatingIds) rather than by two copies of a WHERE clause.
 * Two copies is how a company ends up with one average on its profile and a different
 * one in the comparison screen.
 *
 * The count that was excluded is reported separately: a marketplace that quietly
 * shrinks its own numbers is indistinguishable from one that is hiding something.
 */
function ratingsForCompany(companyId) {
  const notHidden = `AND NOT EXISTS (SELECT 1 FROM moderation_actions a
    WHERE a.target_kind = 'rating' AND a.target_id = r.id AND a.action = 'hid'
    AND a.id = (SELECT MAX(b.id) FROM moderation_actions b
                WHERE b.target_kind = 'rating' AND b.target_id = r.id))`;
  const rows = query(
    `SELECT r.id, r.rating, r.comment, r.created_at, r.author_role
       FROM order_ratings r
      WHERE r.subject_company_id = ? ${notHidden}
      ORDER BY r.id DESC`, [companyId]);
  const agg = get(
    `SELECT COUNT(*) AS count, AVG(rating) AS average FROM order_ratings r
      WHERE r.subject_company_id = ? ${notHidden}`,
    [companyId]);
  const all = get('SELECT COUNT(*) AS count FROM order_ratings WHERE subject_company_id = ?', [companyId]);
  const total = Number(all ? all.count : 0);
  const shown = Number(agg ? agg.count : 0);
  return {
    ratings: rows,
    // Rounded for display, with the raw count beside it: an average from two
    // ratings and an average from two hundred are not the same claim.
    average: shown ? Math.round(Number(agg.average) * 100) / 100 : null,
    count: shown,
    hidden_count: total - shown,
  };
}

/** Has this order been rated by the caller's side? Drives the mobile CTA. */
function ratingState(userId, orderId) {
  const order = get('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (!order) throw notFound('Order');
  let sides;
  try { sides = resolveSides(order, userId); } catch { return { eligible: false, reason: 'not_a_party' }; }
  const mine = get('SELECT id FROM order_ratings WHERE order_id = ? AND author_role = ?',
    [orderId, sides.role]);
  return {
    eligible: order.status === 'completed' && !mine,
    already_rated: Boolean(mine),
    order_status: order.status,
    role: sides.role,
  };
}

// ── Disputes ─────────────────────────────────────────────────────────────────

function assertDisputeParty(req, dispute) {
  if (req.roles && req.roles.includes('super_admin')) return;
  const mine = companiesOf(req.user.id);
  if (!mine.includes(Number(dispute.opened_by_company_id))) {
    // An admin panel reads disputes through its own permission check; a company may
    // only touch a dispute it opened. The counterparty is told about it through a
    // notification, not by gaining write access to it.
    throw notFound('Dispute');
  }
}

// Lists only disputes that the caller may open through getDispute: knowing an
// order is shared does not grant access to the other side's dispute or evidence.
function disputesForOrder(userId, orderId, { isAdmin = false } = {}) {
  const order = get('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (!order) throw notFound('Order');
  if (!isAdmin) resolveSides(order, userId);
  if (isAdmin) return query('SELECT id, order_id, reason, status, created_at FROM disputes WHERE order_id = ? ORDER BY id DESC LIMIT 200', [orderId]);
  const mine = companiesOf(userId);
  if (!mine.length) return [];
  return query(`SELECT id, order_id, reason, status, created_at FROM disputes
    WHERE order_id = ? AND opened_by_company_id IN (${mine.map(() => '?').join(',')})
    ORDER BY id DESC LIMIT 200`, [orderId, ...mine]);
}

function openDispute(userId, orderId, { reason, details } = {}, ip) {
  const order = get('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (!order) throw notFound('Order');
  const sides = resolveSides(order, userId);
  if (!reason || !String(reason).trim()) throw badRequest('reason is required');
  // A dispute is about performance, so it needs an order that got far enough to be
  // disputed: one still sitting at 'confirmed' has nothing to dispute yet.
  if (!['preparing', 'shipped', 'delivered', 'completed'].includes(order.status)) {
    throw conflict(`This order is "${order.status}"; there is nothing to dispute yet`);
  }
  const open = get(`SELECT id FROM disputes WHERE order_id = ? AND status IN ('open','under_review')`, [orderId]);
  if (open) throw conflict('This order already has an open dispute');
  const { id } = run(
    `INSERT INTO disputes (order_id, opened_by_user_id, opened_by_company_id, reason, details)
     VALUES (?,?,?,?,?)`, [orderId, userId, sides.authorCompanyId, String(reason).trim(), details || null]);
  run(`INSERT INTO dispute_events (dispute_id, from_status, to_status, actor_user_id, note)
       VALUES (?,?,?,?,?)`, [id, null, 'open', userId, 'opened']);
  audit(userId, 'dispute.open', 'order', orderId, null, { dispute_id: id, reason }, ip);
  for (const companyId of [order.buyer_company_id, order.supplier_company_id]) {
    notifyCompanyMembers(Number(companyId), 'dispute.opened',
      'نزاع مفتوح على أوردر', 'A dispute was opened',
      `تم فتح نزاع على الأوردر #${orderId}`, `A dispute was opened on order #${orderId}`,
      'order', orderId);
  }
  return getDispute(userId, id, { isAdmin: false });
}

function getDispute(userId, disputeId, { isAdmin = false } = {}) {
  const d = get('SELECT * FROM disputes WHERE id = ?', [disputeId]);
  if (!d) throw notFound('Dispute');
  const mine = companiesOf(userId);
  const isParty = mine.includes(Number(d.opened_by_company_id));
  if (!isAdmin && !isParty) throw notFound('Dispute');
  return {
    ...d,
    evidence: query('SELECT * FROM dispute_evidence WHERE dispute_id = ? ORDER BY id', [disputeId]),
    history: query('SELECT * FROM dispute_events WHERE dispute_id = ? ORDER BY id', [disputeId]),
  };
}

function addEvidence(userId, disputeId, { kind = 'file', fileId = null, note = null } = {}, ip) {
  return transaction(() => {
  // Share the same dispute lock with status transitions and competing retries.
  if (!run('UPDATE disputes SET id = id WHERE id = ?', [disputeId]).changes) throw notFound('Dispute');
  const d = get('SELECT * FROM disputes WHERE id = ?', [disputeId]);
  if (!d) throw notFound('Dispute');
  if (!companiesOf(userId).includes(Number(d.opened_by_company_id))) throw notFound('Dispute');
  if (kind === 'file') {
    if (!fileId) throw badRequest('file_id is required for kind="file"');
    // Only a file the caller uploaded, so a dispute cannot be used to attach a
    // document someone else owns to a record they can then read.
    const f = get('SELECT id, owner_user_id FROM files WHERE id = ?', [fileId]);
    if (!f) throw badRequest(`Unknown file: ${fileId}`);
    if (Number(f.owner_user_id) !== Number(userId)) throw forbidden('You can attach only your own uploaded files');
    // An acknowledgement may be lost after commit. Return the prior evidence even
    // after closure, but never allow a new attachment to a terminal dispute.
    const previous = get("SELECT * FROM dispute_evidence WHERE dispute_id = ? AND kind = 'file' AND file_id = ? AND added_by_user_id = ? ORDER BY id LIMIT 1", [disputeId, fileId, userId]);
    if (previous) return previous;
  } else if (kind === 'note') {
    if (!note || !String(note).trim()) throw badRequest('note is required for kind="note"');
  } else {
    throw badRequest('kind must be "file" or "note"');
  }
  if (d.status === 'resolved' || d.status === 'rejected') {
    throw conflict(`This dispute is ${d.status}; evidence can no longer be added`);
  }
  const { id } = run(
    `INSERT INTO dispute_evidence (dispute_id, kind, file_id, note, added_by_user_id) VALUES (?,?,?,?,?)`,
    [disputeId, kind, kind === 'file' ? fileId : null, note || null, userId]);
  audit(userId, 'dispute.evidence', 'dispute', disputeId, null, { kind, evidence_id: id }, ip);
  return get('SELECT * FROM dispute_evidence WHERE id = ?', [id]);
  });
}

/**
 * Move a dispute. The actor is either the opening company (may withdraw to
 * 'rejected') or an admin (may do anything the transition map allows). The map is
 * the same for both, so an admin cannot drive a terminal state onwards.
 */
function setDisputeStatus(req, disputeId, { status, resolution } = {}, ip) {
  return transaction(() => {
    // Lock the row before checking its state, so competing decisions cannot both
    // append transitions from the same stale status.
    if (!run('UPDATE disputes SET id = id WHERE id = ?', [disputeId]).changes) throw notFound('Dispute');
    const d = get('SELECT * FROM disputes WHERE id = ?', [disputeId]);
    const isAdmin = Boolean(req.roles && req.roles.includes('super_admin'));
    if (!isAdmin && !companiesOf(req.user.id).includes(Number(d.opened_by_company_id))) throw notFound('Dispute');
    if (!DISPUTE_STATUSES.includes(status)) throw badRequest(`status must be one of ${DISPUTE_STATUSES.join(', ')}`);
    const allowed = DISPUTE_TRANSITIONS[d.status] || [];
    if (!allowed.includes(status)) {
      throw conflict(`Illegal dispute transition: ${d.status} -> ${status} (allowed: ${allowed.length ? allowed.join(', ') : 'none, state is final'})`);
    }
    // `reports.view` grants queue visibility, not adjudication. The existing
    // administrative authority for dispute details and decisions is super_admin.
    if (!isAdmin && status !== 'rejected') throw forbidden('Only an administrator can review or resolve a dispute');
    const decision = isAdmin ? (resolution || d.resolution || null) : d.resolution;
    const eventNote = isAdmin ? (resolution || null) : 'withdrawn by opener';
    run('UPDATE disputes SET status = ?, resolution = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [status, decision, disputeId]);
    run(`INSERT INTO dispute_events (dispute_id, from_status, to_status, actor_user_id, note)
         VALUES (?,?,?,?,?)`, [disputeId, d.status, status, req.user.id, eventNote]);
    audit(req.user.id, 'dispute.status', 'dispute', disputeId, { status: d.status }, { status }, ip);
    return getDispute(req.user.id, disputeId, { isAdmin });
  });
}

module.exports = {
  ROLES, DISPUTE_STATUSES, DISPUTE_TRANSITIONS,
  companiesOf, resolveSides, certifyCompleted,
  createRating, ratingsForCompany, ratingState,
  disputesForOrder, openDispute, getDispute, addEvidence, setDisputeStatus,
};
