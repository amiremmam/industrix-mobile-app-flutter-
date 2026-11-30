'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Service orders: installation and consultation, with independent providers.
//
// The rules that live here are the ones a database constraint cannot express:
// who may act on a given transition, whether a company is eligible to receive work,
// and what a state change implies for the money already collected.
//
// The design decision worth restating: a supplier is NOT the assumed provider. The
// assignment records how the provider was chosen (`source`), so supplier-bundled
// installation is one value rather than an assumption. When the supplier cannot
// install, the request stays OPEN — the paid service is never silently dropped.
// ─────────────────────────────────────────────────────────────────────────────
const { get, query, run, transaction } = require('./db');
const { badRequest, notFound, forbidden, conflict } = require('./errors');
const { audit, notify } = require('./audit');
const flags = require('./flags');

const CAPABILITIES = ['installation', 'consultation'];

// Page 11 of the blueprint, verbatim.
const INSTALLATION_TRANSITIONS = {
  pending: ['accepted', 'cancelled'],
  accepted: ['scheduled', 'cancelled'],
  scheduled: ['in_progress', 'cancelled'],
  in_progress: ['tech_receipt', 'cancelled'],
  tech_receipt: ['warranty'],
  warranty: ['completed'],
  completed: [],
  cancelled: [],
};
const CONSULTATION_TRANSITIONS = {
  pending: ['accepted', 'cancelled'],
  accepted: ['in_progress', 'cancelled'],
  in_progress: ['delivered'],
  delivered: ['approved'],
  approved: ['closed'],
  closed: [],
  cancelled: [],
};

/**
 * WHO performs each transition. Derived from the caller's company on THIS order, not
 * from a global role — the same user is a buyer on one order and a provider on another.
 */
const PROVIDER_STEPS = ['accepted', 'scheduled', 'in_progress', 'warranty'];
const BUYER_STEPS = ['tech_receipt', 'approved'];
const TERMINAL = ['completed', 'closed', 'cancelled'];

function transitionsFor(kind) {
  return kind === 'consultation' ? CONSULTATION_TRANSITIONS : INSTALLATION_TRANSITIONS;
}

function companiesOf(userId) {
  return query('SELECT company_id FROM company_members WHERE user_id = ?', [userId])
    .map((r) => Number(r.company_id));
}

function isAdmin(req) {
  return Boolean(req.roles && req.roles.includes('super_admin'));
}

// ── Settings with no invented defaults ──────────────────────────────────────
/**
 * A setting, or null. Called for values the project has NOT decided (OD-09 warranty
 * period). Returning a made-up number here would put a guarantee on real installations
 * that nobody agreed to, so the callers refuse instead.
 */
function setting(key) {
  const row = get('SELECT value FROM settings WHERE key = ?', [key]);
  return row && row.value !== '' ? row.value : null;
}

// ── Capability ──────────────────────────────────────────────────────────────

/** Declare or update this company's capability. Declaring does not activate it. */
function declareCapability(userId, companyId, { capability, leadDays, certifications, notes }, ip) {
  if (!CAPABILITIES.includes(capability)) {
    throw badRequest(`capability must be one of ${CAPABILITIES.join(', ')}`);
  }
  // OWNERSHIP. A member may read; only an owner commits the company to a capability.
  const member = get("SELECT * FROM company_members WHERE user_id = ? AND company_id = ? AND role_in_company = 'owner'",
    [userId, companyId]);
  if (!member && !isAdmin({ roles: [] })) throw forbidden('Only an owner of the company can declare a capability');

  const existing = get('SELECT * FROM service_provider_profiles WHERE company_id = ? AND capability = ?',
    [companyId, capability]);
  if (existing) {
    run(`UPDATE service_provider_profiles
            SET lead_days = ?, certifications = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`, [leadDays ?? existing.lead_days, certifications ?? existing.certifications,
      notes ?? existing.notes, existing.id]);
    // A previously REJECTED profile re-enters review when re-declared; an ACTIVE one
    // stays active, because editing a lead time must not silently de-list a provider.
    if (existing.status === 'rejected') {
      run("UPDATE service_provider_profiles SET status = 'pending_review' WHERE id = ?", [existing.id]);
    }
    audit(userId, 'provider.update', 'provider_profile', existing.id, existing, { capability }, ip);
    return get('SELECT * FROM service_provider_profiles WHERE id = ?', [existing.id]);
  }
  const { id } = run(
    `INSERT INTO service_provider_profiles (company_id, capability, status, lead_days, certifications, notes)
     VALUES (?,?,?,?,?,?)`,
    [companyId, capability, 'pending_review', leadDays ?? null, certifications ?? null, notes ?? null]);
  audit(userId, 'provider.declare', 'provider_profile', id, null, { companyId, capability }, ip);
  return get('SELECT * FROM service_provider_profiles WHERE id = ?', [id]);
}

/**
 * Can this company receive work of this capability?
 * Pure, and exported, because this is the rule that policy will keep re-tuning.
 */
function isEligible(companyId, capability, governorateId = null) {
  const profile = get(`SELECT * FROM service_provider_profiles
                        WHERE company_id = ? AND capability = ? AND status = 'active'`,
  [companyId, capability]);
  if (!profile) return { eligible: false, reason: 'no active capability for this service' };
  if (governorateId != null) {
    const covered = get('SELECT 1 AS x FROM company_service_areas WHERE company_id = ? AND governorate_id = ?',
      [companyId, Number(governorateId)]);
    if (!covered) return { eligible: false, reason: 'the site governorate is outside this company\'s coverage' };
  }
  const company = get('SELECT id, deleted_at, verification_status FROM companies WHERE id = ?', [companyId]);
  if (!company || company.deleted_at) return { eligible: false, reason: 'unknown or deleted company' };
  return { eligible: true, profile };
}

/** Providers an operator could hand work to, for a capability and a governorate. */
function eligibleProviders(capability, governorateId = null) {
  const rows = query(`SELECT p.*, c.name_ar, c.name_en, c.verification_status
                        FROM service_provider_profiles p
                        JOIN companies c ON c.id = p.company_id
                        JOIN company_service_areas a ON a.company_id = p.company_id
                       WHERE p.capability = ? AND p.status = 'active' AND c.deleted_at IS NULL
                       ${governorateId != null ? 'AND a.governorate_id = ?' : ''}
                       GROUP BY p.id, c.name_ar, c.name_en, c.verification_status
                       ORDER BY p.lead_days IS NULL, p.lead_days, p.id`,
  governorateId != null ? [capability, Number(governorateId)] : [capability]);
  return rows;
}

// ── Requests ────────────────────────────────────────────────────────────────

/**
 * Create a request for a paid service. Called from checkout, inside its transaction.
 * Returns null when the flag is off, so checkout keeps behaving exactly as before.
 */
function createRequestForCartLine({ masterOrderId, orderId, buyerCompanyId, capability, scope, amount, currency = 'EGP', governorateId = null }) {
  if (!flags.isEnabled(`services.${capability}`)) return null;
  const { id } = run(
    `INSERT INTO service_requests (master_order_id, order_id, buyer_company_id, capability, scope, site_governorate_id, amount, currency)
     VALUES (?,?,?,?,?,?,?,?)`,
    [masterOrderId, orderId || null, buyerCompanyId, capability, scope || null,
      governorateId || null, amount || 0, currency]);
  return get('SELECT * FROM service_requests WHERE id = ?', [id]);
}

/**
 * Assign a provider and materialise the order.
 *
 * `source` is not cosmetic: 'supplier_bundled' means the quoting supplier is doing the
 * work, 'marketplace_offer' means an independent provider won it, 'admin_assigned'
 * means an operator decided. It is recorded so "the initial workflow was supplier-only"
 * is a queryable fact later, not a lost detail.
 */
function assign(actorUserId, requestId, { providerCompanyId, source, offerId = null, amount = null, actorIp = null }) {
  const request = get('SELECT * FROM service_requests WHERE id = ?', [requestId]);
  if (!request) throw notFound('Service request');
  if (request.status !== 'open') throw conflict(`This request is already ${request.status}`);

  const check = isEligible(providerCompanyId, request.capability, request.site_governorate_id);
  if (!check.eligible) {
    // The reason is named: "not eligible" alone makes an operator guess.
    throw badRequest(`Provider ${providerCompanyId} is not eligible: ${check.reason}`);
  }

  return transaction(() => {
    const assigned = run(
      `INSERT INTO service_order_assignments (request_id, provider_company_id, offer_id, source, amount, currency, assigned_by)
       VALUES (?,?,?,?,?,?,?)`,
      [requestId, providerCompanyId, offerId, source, amount != null ? amount : request.amount, request.currency, actorUserId]);
    run("UPDATE service_requests SET status = 'assigned', updated_at = CURRENT_TIMESTAMP WHERE id = ?", [requestId]);

    const table = request.capability === 'consultation' ? 'consultation_orders' : 'installation_orders';
    const order = run(
      `INSERT INTO ${table} (master_order_id, request_id, assignment_id, buyer_company_id, provider_company_id, status, amount, currency)
       VALUES (?,?,?,?,?,?,?,?)`,
      [request.master_order_id, requestId, assigned.id, request.buyer_company_id, providerCompanyId,
        'pending', amount != null ? amount : request.amount, request.currency]);
    run(`INSERT INTO service_events (kind, order_id, from_status, to_status, actor_user_id, note)
         VALUES (?,?,?,?,?,?)`,
    [request.capability, order.id, null, 'pending', actorUserId, `assigned (${source})`]);
    audit(actorUserId, 'service.assign', 'service_request', requestId, null,
      { providerCompanyId, source, orderId: order.id }, actorIp);
    notifyParties(providerCompanyId, 'service.assigned', 'مهمة خدمة جديدة', 'New service job',
      `تم إسناد ${request.capability === 'consultation' ? 'استشارة' : 'تركيب'} إليك`,
      `A ${request.capability} job was assigned to you`, 'service_request', requestId);
    return { assignmentId: assigned.id, orderId: order.id, kind: request.capability };
  });
}

// ── Orders ──────────────────────────────────────────────────────────────────

function orderRow(kind, id) {
  const table = kind === 'consultation' ? 'consultation_orders' : 'installation_orders';
  return get(`SELECT o.*, c.name_ar AS provider_ar, b.name_ar AS buyer_ar
                FROM ${table} o
                JOIN companies c ON c.id = o.provider_company_id
                JOIN companies b ON b.id = o.buyer_company_id
               WHERE o.id = ?`, [id]);
}

function assertParty(userId, order) {
  const mine = companiesOf(userId);
  if (!mine.includes(Number(order.buyer_company_id)) && !mine.includes(Number(order.provider_company_id))) {
    // 404, not 403: whether an order exists is not an outsider's business.
    throw notFound('Service order');
  }
}

/** Which side of this order is the caller, if any. */
function sideOf(userId, order) {
  const mine = companiesOf(userId);
  if (mine.includes(Number(order.provider_company_id))) return 'provider';
  if (mine.includes(Number(order.buyer_company_id))) return 'buyer';
  return null;
}

/**
 * Advance a service order.
 *
 * Two refusals deserve their reasons spelled out because they are policy, not typos:
 *   * the wrong side calling — a buyer cannot declare work in progress;
 *   * `tech_receipt` with no warranty period configured (OD-09).
 */
function advanceStatus(req, kind, orderId, to, { note = null, scheduledFor = null } = {}) {
  const order = orderRow(kind, orderId);
  if (!order) throw notFound('Service order');
  assertParty(req.user.id, order);

  const map = transitionsFor(kind);
  const allowed = map[order.status] || [];
  if (!allowed.includes(to)) {
    throw conflict(`Illegal ${kind} transition: ${order.status} -> ${to} (allowed: ${allowed.length ? allowed.join(', ') : 'none, state is final'})`);
  }

  const side = sideOf(req.user.id, order);
  const admin = isAdmin(req);
  if (!admin) {
    if (to === 'cancelled') {
      if (!['pending', 'accepted', 'scheduled'].includes(order.status)) {
        throw conflict(`A ${order.status} order can no longer be cancelled`);
      }
    } else if (PROVIDER_STEPS.includes(to) && side !== 'provider') {
      throw forbidden(`Only the provider can mark this order "${to}"`);
    } else if (BUYER_STEPS.includes(to) && side !== 'buyer') {
      throw forbidden(`Only the buyer can mark this order "${to}"`);
    }
  }

  // OD-09: no warranty period is configured, so no warranty date can be promised.
  let warrantyUntil = order.warranty_until || null;
  if (kind === 'installation' && to === 'warranty') {
    const days = setting('service_warranty_days');
    if (!days || !Number.isFinite(Number(days)) || Number(days) <= 0) {
      const err = conflict('No installation warranty period is configured; an operator must set service_warranty_days before a receipt can become a warranty');
      err.details = { setting: 'service_warranty_days', code: 'warranty_not_configured' };
      throw err;
    }
    const from = order.updated_at || new Date().toISOString();
    const d = new Date(from);
    d.setDate(d.getDate() + Number(days));
    warrantyUntil = d.toISOString().replace('T', ' ').slice(0, 19);
  }

  return transaction(() => {
    const table = kind === 'consultation' ? 'consultation_orders' : 'installation_orders';
    const sets = ['status = ?', 'updated_at = CURRENT_TIMESTAMP'];
    const params = [to];
    if (warrantyUntil && warrantyUntil !== order.warranty_until) { sets.push('warranty_until = ?'); params.push(warrantyUntil); }
    if (scheduledFor && to === 'scheduled') { sets.push('scheduled_for = ?'); params.push(scheduledFor); }
    if (kind === 'consultation' && to === 'delivered') { sets.push('delivered_at = CURRENT_TIMESTAMP'); }
    params.push(orderId);
    run(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, params);
    run(`INSERT INTO service_events (kind, order_id, from_status, to_status, actor_user_id, note)
         VALUES (?,?,?,?,?,?)`, [kind, orderId, order.status, to, req.user.id, note]);
    audit(req.user.id, 'service.status', kind === 'consultation' ? 'consultation_order' : 'installation_order',
      orderId, { status: order.status }, { status: to }, req.ip);

    // The buyer is told about provider-side moves; the provider about buyer-side ones.
    const target = side === 'buyer' ? order.provider_company_id : order.buyer_company_id;
    notifyParties(Number(target), 'service.status', 'تحديث حالة الخدمة', 'Service status updated',
      `الأوردر #${orderId}: ${order.status} ← ${to}`, `Order #${orderId}: ${order.status} -> ${to}`,
      'service_order', orderId);
    return orderRow(kind, orderId);
  });
}

/** The trail, for the order detail screen. */
function eventsOf(kind, orderId) {
  return query('SELECT * FROM service_events WHERE kind = ? AND order_id = ? ORDER BY id', [kind, orderId]);
}

function notifyParties(companyId, kind, titleAr, titleEn, bodyAr, bodyEn, refKind, refId) {
  const members = query('SELECT user_id FROM company_members WHERE company_id = ?', [companyId]);
  for (const m of members) notify(Number(m.user_id), kind, titleAr, titleEn, bodyAr, bodyEn, refKind, refId);
}

module.exports = {
  CAPABILITIES, INSTALLATION_TRANSITIONS, CONSULTATION_TRANSITIONS,
  PROVIDER_STEPS, BUYER_STEPS, TERMINAL,
  transitionsFor, setting, companiesOf,
  declareCapability, isEligible, eligibleProviders,
  createRequestForCartLine, assign,
  orderRow, assertParty, sideOf, advanceStatus, eventsOf,
};
