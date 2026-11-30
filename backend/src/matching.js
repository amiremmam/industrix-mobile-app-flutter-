'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Matching Engine.
//
// DESIGN CONSTRAINT: every point of every score must be attributable. A supplier
// that is not matched, and a supplier that is matched, both need an answer to
// "why". That is why this returns `reasons` alongside `score`, and why the
// weights live in one table that a test asserts sums to 100.
//
// ELIGIBILITY BEFORE SCORING. The gates below (availability, opt-out, verification,
// quantity, geography) run first and produce a hard exclusion with a stated
// reason. A score never overrides a gate: a perfect taxonomy match does not make
// an unavailable supplier a candidate.
//
// This is intentionally NOT a text LIKE query. The taxonomy axis is a walk up the
// tree (a supplier interested in "pumps" matches a request for "centrifugal
// pumps"), which a flat keyword match cannot express.
// ─────────────────────────────────────────────────────────────────────────────
const { query, run, transaction } = require('./db');

const WEIGHTS = {
  taxonomy: 40,
  brand_spec: 20,
  geography: 15,
  capacity: 10,
  verification: 10,
  service: 5,
};

// Platform policy: may an unverified supplier receive a commercial request?
// Default "yes" keeps the platform usable before verification is widespread, but
// it is a single named constant so the policy is visible and testable rather
// than buried in a condition.
const POLICY = {
  requireVerifiedSupplier: false,
  // What to do when a supplier serves no governorate at all: treat as
  // "does not deliver there" (false) or "unspecified, allow" (true).
  allowUnstatedGeography: false,
};

const AVAILABILITY_SCORE = { available: 1, limited: 0.5, unavailable: 0 };

// COMPONENTS THAT MUST BE NON-ZERO FOR A MATCH TO EXIST AT ALL.
// The weights alone were not enough: a company with a completely unrelated
// category still scored 35 (geography 15 + verification 10 + neutral brand/
// capacity defaults 15), so it appeared as a "low-ranked match" and would have
// received a commercial request it cannot possibly serve. Geography and
// verification are confidence signals about a supplier that is already a
// candidate — they are not evidence of fit. Taxonomy is. Found by
// test/matching.test.js; the score decomposition made it obvious.
const REQUIRED_COMPONENTS = ['taxonomy'];

/** Ancestors of a node, inclusive: [node, parent, grandparent, …]. */
function taxonomyPath(nodeId) {
  const path = [];
  let current = nodeId;
  const guard = new Set();
  while (current != null && !guard.has(Number(current))) {
    guard.add(Number(current));
    const row = query('SELECT id, parent_id FROM taxonomy_nodes WHERE id = ?', [current])[0];
    if (!row) break;
    path.push(Number(row.id));
    current = row.parent_id;
  }
  return path;
}

/**
 * Taxonomy score. Exact node = full marks. A direct ancestor/descendant = 80%.
 * Anything else in the same tree = 0 (a supplier interested in "cement" is not a
 * match for "electrical panels" merely because both are level-1 nodes).
 */
function taxonomyComponent(requestNodeId, interestNodeIds) {
  if (!interestNodeIds.length) return { ratio: 0, reason: 'no taxonomy interest declared' };
  const requestPath = taxonomyPath(requestNodeId);
  if (interestNodeIds.includes(Number(requestNodeId))) {
    return { ratio: 1, reason: `supplies the exact category (node ${requestNodeId})` };
  }
  // The supplier's node is an ancestor of the request (they cover the subtree).
  for (const interest of interestNodeIds) {
    if (requestPath.includes(Number(interest))) {
      return { ratio: 0.8, reason: `covers the parent category of node ${requestNodeId} (node ${interest})` };
    }
    // The request's node is an ancestor of the interest (they sell a subtype).
    const interestPath = taxonomyPath(interest);
    if (interestPath.includes(Number(requestNodeId))) {
      return { ratio: 0.8, reason: `supplies a sub-category of node ${requestNodeId} (node ${interest})` };
    }
  }
  return { ratio: 0, reason: 'no taxonomy interest covers this category' };
}

function brandComponent(request, profile) {
  // Brand is a soft signal: an unstated brand list is neutral, not a failure.
  const wanted = request.brand_name ? String(request.brand_name).toLowerCase().trim() : null;
  const listed = profile.brands ? profile.brands.toLowerCase() : '';
  const modelWanted = request.model ? String(request.model).toLowerCase().trim() : null;
  const models = profile.models ? profile.models.toLowerCase() : '';

  if (!wanted && !modelWanted) return { ratio: 0.5, reason: 'no brand or model specified in the request' };
  if (wanted && listed.includes(wanted)) return { ratio: 1, reason: `carries brand ${request.brand_name}` };
  if (modelWanted && models.includes(modelWanted)) return { ratio: 1, reason: `carries model ${request.model}` };
  if (!listed && !models) return { ratio: 0.5, reason: 'brand/model scope not stated' };
  return { ratio: 0, reason: 'brand/model not in the supplier scope' };
}

function geographyComponent(requestGovernorateId, servedGovernorateIds) {
  if (!requestGovernorateId) return { ratio: 0.5, reason: 'request has no delivery governorate' };
  if (!servedGovernorateIds.length) {
    // Unstated is a policy question, not a fact: it never hard-disqualifies.
    return POLICY.allowUnstatedGeography
      ? { ratio: 0.5, reason: 'supplier serves no stated area (allowed by policy)' }
      : { ratio: 0, reason: 'supplier serves no stated area', hard: true };
  }
  if (servedGovernorateIds.includes(Number(requestGovernorateId))) {
    return { ratio: 1, reason: 'delivers to the requested governorate' };
  }
  return { ratio: 0, reason: 'does not deliver to the requested governorate', hard: true };
}

function capacityComponent(qty, profile) {
  if (qty == null) return { ratio: 0.5, reason: 'no quantity in the request' };
  if (profile.max_qty != null && Number(qty) > Number(profile.max_qty)) {
    return { ratio: 0, reason: `requested ${qty} exceeds the stated maximum ${profile.max_qty}`, hard: true };
  }
  if (profile.min_qty != null && Number(qty) < Number(profile.min_qty)) {
    // Below MOQ the supplier will not transact at that volume.
    return { ratio: 0, reason: `requested ${qty} is below the stated minimum ${profile.min_qty}`, hard: true };
  }
  const capacity = profile.availability ? AVAILABILITY_SCORE[profile.availability] ?? 0.5 : 0.5;
  if (profile.max_qty != null || profile.min_qty != null || profile.monthly_capacity != null) {
    return { ratio: capacity, reason: `quantity within range (availability: ${profile.availability || 'unstated'})` };
  }
  return { ratio: 0.5, reason: 'capacity not stated' };
}

function verificationComponent(verificationStatus) {
  if (verificationStatus === 'verified') return { ratio: 1, reason: 'verified company' };
  if (verificationStatus === 'pending') return { ratio: 0.5, reason: 'verification pending' };
  return { ratio: 0, reason: `verification ${verificationStatus || 'unknown'}` };
}

function serviceComponent(requestServices, profile) {
  const wanted = requestServices || [];
  if (!wanted.length) return { ratio: 0.5, reason: 'no services requested' };
  const provided = {
    shipping: profile.provides_shipping,
    installation: profile.provides_installation,
    maintenance: profile.provides_maintenance,
    consulting: profile.provides_consulting,
  };
  const covered = wanted.filter((s) => Boolean(provided[s]));
  const ratio = covered.length / wanted.length;
  return {
    ratio,
    reason: covered.length === wanted.length
      ? `provides every requested service (${wanted.join(', ')})`
      : `provides ${covered.length}/${wanted.length} requested services (${wanted.join(', ')})`,
  };
}

/**
 * Score one supplier against one request. Pure apart from the taxonomy walk and
 * the profile it is handed, so a test can call it directly with fixtures.
 */
function scoreSupplier(request, supplier, servedGovernorateIds, interestNodeIds) {
  const profile = {
    brands: supplier.brands, models: supplier.models,
    min_qty: supplier.min_qty, max_qty: supplier.max_qty,
    monthly_capacity: supplier.monthly_capacity, availability: supplier.availability,
    provides_shipping: supplier.provides_shipping, provides_installation: supplier.provides_installation,
    provides_maintenance: supplier.provides_maintenance, provides_consulting: supplier.provides_consulting,
  };

  const parts = {
    taxonomy: taxonomyComponent(request.taxonomy_node_id, interestNodeIds),
    brand_spec: brandComponent(request, profile),
    geography: geographyComponent(request.delivery_governorate_id, servedGovernorateIds),
    capacity: capacityComponent(request.qty, profile),
    verification: verificationComponent(supplier.verification_status),
    service: serviceComponent(request.services, profile),
  };

  let score = 0;
  const reasons = [];
  for (const [key, weight] of Object.entries(WEIGHTS)) {
    const part = parts[key];
    const points = Math.round(part.ratio * weight * 10) / 10;
    score += points;
    reasons.push({
      component: key, weight, required: REQUIRED_COMPONENTS.includes(key),
      ratio: Math.round(part.ratio * 100) / 100, points, reason: part.reason,
    });
  }

  const failed = Object.keys(WEIGHTS).filter((key) =>
    (REQUIRED_COMPONENTS.includes(key) && parts[key].ratio === 0) ||
    (parts[key].ratio === 0 && parts[key].hard === true));
  return {
    score: Math.round(score * 10) / 10,
    reasons,
    parts,
    eligible: failed.length === 0,
    disqualifiers: failed.map((key) => ({ component: key, reason: parts[key].reason })),
  };
}

/**
 * Eligibility gates. Returns null when eligible, or the reason for exclusion.
 * These run BEFORE scoring and cannot be overridden by a high score.
 */
function exclusionReason(request, supplier) {
  if (supplier.accepting_requests != null && Number(supplier.accepting_requests) === 0) {
    return 'not accepting requests';
  }
  if (supplier.availability === 'unavailable') return 'marked unavailable';

  const optOuts = query('SELECT taxonomy_node_id FROM supplier_opt_outs WHERE company_id = ?',
    [supplier.company_id]).map((r) => Number(r.taxonomy_node_id));
  if (optOuts.length) {
    // Opting out of a parent category also refuses its children: that is what a
    // supplier means by "I do not do pumps".
    const requestPath = taxonomyPath(request.taxonomy_node_id);
    const hit = optOuts.find((id) => requestPath.includes(id));
    if (hit) return `opted out of category ${hit}`;
  }

  if (POLICY.requireVerifiedSupplier && supplier.verification_status !== 'verified') {
    return 'supplier is not verified and platform policy requires verification';
  }

  const notifications = query('SELECT matched_requests FROM company_notification_settings WHERE company_id = ?',
    [supplier.company_id])[0];
  if (notifications && Number(notifications.matched_requests) === 0) {
    return 'disabled matched-request notifications';
  }
  return null;
}

/**
 * Run the matcher for one RFQ. Returns a stored, explainable result set.
 * `persist` is false for a preview ("who would be matched?") which must not
 * create rows or send notifications.
 */
function matchRfq(rfqId, { persist = true } = {}) {
  const rfq = query('SELECT * FROM rfqs WHERE id = ?', [rfqId])[0];
  if (!rfq) return { error: 'RFQ not found' };

  const item = query('SELECT product_id, qty FROM rfq_items WHERE rfq_id = ? ORDER BY id LIMIT 1', [rfqId])[0];
  const product = item && item.product_id
    ? query(`SELECT p.id, p.taxonomy_node_id, p.brand_id, p.model, b.name AS brand_name
               FROM products p LEFT JOIN brands b ON b.id = p.brand_id WHERE p.id = ?`, [item.product_id])[0]
    : null;

  const request = {
    rfq_id: Number(rfqId),
    taxonomy_node_id: product ? product.taxonomy_node_id : null,
    brand_name: product ? product.brand_name : null,
    model: product ? product.model : null,
    delivery_governorate_id: rfq.delivery_governorate_id,
    qty: item ? Number(item.qty) : null,
    services: parseServices(rfq),
  };

  if (!request.taxonomy_node_id) {
    return { error: 'The RFQ has no product line with a taxonomy category, so nothing can be matched', request };
  }

  const suppliers = query(`
    SELECT c.id AS company_id, c.name_ar, c.name_en, c.type, c.verification_status,
           p.availability, p.accepting_requests, p.lead_days, p.min_qty, p.max_qty,
           p.monthly_capacity, p.brands, p.models,
           p.provides_shipping, p.provides_installation, p.provides_maintenance, p.provides_consulting
      FROM companies c
      LEFT JOIN supplier_interest_profiles p ON p.company_id = c.id
     WHERE c.deleted_at IS NULL AND c.status = 'active' AND c.id <> ?`, [rfq.buyer_company_id]);

  const matched = [];
  const excluded = [];
  for (const supplier of suppliers) {
    const reason = exclusionReason(request, supplier);
    if (reason) {
      excluded.push({ company_id: Number(supplier.company_id), name_ar: supplier.name_ar, reason });
      continue;
    }
    const interestNodeIds = query('SELECT taxonomy_node_id FROM company_specializations WHERE company_id = ?',
      [supplier.company_id]).map((r) => Number(r.taxonomy_node_id));
    const served = query('SELECT governorate_id FROM company_service_areas WHERE company_id = ?',
      [supplier.company_id]).map((r) => Number(r.governorate_id));

    const scored = scoreSupplier(request, supplier, served, interestNodeIds);
    const { score, reasons } = scored;
    // Not a fit is an exclusion with a stated reason, never a low-ranked match.
    if (!scored.eligible) {
      excluded.push({
        company_id: Number(supplier.company_id),
        name_ar: supplier.name_ar,
        reason: scored.disqualifiers.map((d) => d.reason).join('; '),
      });
      continue;
    }
    matched.push({
      company_id: Number(supplier.company_id),
      name_ar: supplier.name_ar,
      score,
      reasons,
      lead_days: supplier.lead_days,
      verified: supplier.verification_status === 'verified',
    });
  }

  matched.sort((a, b) => b.score - a.score || a.company_id - b.company_id);

  if (persist) {
    transaction(() => {
      run('DELETE FROM rfq_matches WHERE rfq_id = ?', [rfqId]);
      for (const m of matched) {
        run(`INSERT INTO rfq_matches (rfq_id, company_id, score, reasons_json, matched_at, status)
             VALUES (?,?,?,?,CURRENT_TIMESTAMP,'matched')`,
          [rfqId, m.company_id, m.score, JSON.stringify(m.reasons)]);
      }
      for (const e of excluded) {
        run(`INSERT INTO rfq_matches (rfq_id, company_id, score, reasons_json, matched_at, status, suppression_reason)
             VALUES (?,?,0,?,CURRENT_TIMESTAMP,'suppressed',?)`,
          [rfqId, e.company_id, JSON.stringify([]), e.reason]);
      }
    });
  }

  return { request, matched, excluded };
}

function parseServices(rfq) {
  // `rfqs.required_services` is the explicit channel (migration 008). An RFQ that
  // also carries service line items implies a service need even when the table
  // does not name it, so that is used as a fallback.
  const VALID = ['shipping', 'installation', 'maintenance', 'consulting'];
  const out = new Set();
  if (rfq.required_services) {
    for (const s of String(rfq.required_services).split(',')) {
      const k = s.trim().toLowerCase();
      if (VALID.includes(k)) out.add(k);
    }
  }
  if (!out.size) {
    const hasServiceLine = query('SELECT 1 AS x FROM rfq_items WHERE rfq_id = ? AND service_id IS NOT NULL', [rfq.id]).length > 0;
    if (hasServiceLine) out.add('installation');
  }
  return [...out];
}

module.exports = {
  WEIGHTS, POLICY, AVAILABILITY_SCORE,
  taxonomyPath, taxonomyComponent, brandComponent, geographyComponent, capacityComponent,
  verificationComponent, serviceComponent, scoreSupplier, exclusionReason, matchRfq, parseServices,
};
