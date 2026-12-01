'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Supplier Interest Profile: what a company is willing and able to supply.
//
// A profile belongs to a COMPANY, not a user: a company owner may edit it, a
// mere member may read it, and no company may ever touch another's.
// ─────────────────────────────────────────────────────────────────────────────
const { get, run, query, transaction } = require('./db');
const crypto = require('node:crypto');
const { ApiError, notFound, badRequest, conflict, forbidden } = require('./errors');
const { audit } = require('./audit');

const AVAILABILITY = ['available', 'limited', 'unavailable'];

const profileSchema = {
  min_qty: 'number', max_qty: 'number', monthly_capacity: 'number', lead_days: 'integer',
  provides_shipping: 'boolean', provides_installation: 'boolean',
  provides_maintenance: 'boolean', provides_consulting: 'boolean',
  availability: 'enum', accepting_requests: 'boolean',
  brands: 'text', models: 'text', notes: 'text',
};

function emptyProfile(companyId) {
  return {
    company_id: Number(companyId),
    min_qty: null, max_qty: null, monthly_capacity: null, lead_days: null,
    provides_shipping: 0, provides_installation: 0, provides_maintenance: 0, provides_consulting: 0,
    availability: 'available', accepting_requests: 1,
    brands: null, models: null, notes: null,
  };
}

/** Whether the caller may act on behalf of the company. Owner only, like every
 *  other commitment the platform lets a company make on the supplier side. */
function assertCompanyOwner(req, companyId) {
  if (req.roles.includes('super_admin')) return;
  const member = get('SELECT role_in_company FROM company_members WHERE user_id = ? AND company_id = ?',
    [req.user.id, Number(companyId)]);
  if (!member) throw notFound('Company');
  if (member.role_in_company !== 'owner') throw forbidden('Only the company owner can change its interest profile');
}

function assertCompanyMember(req, companyId) {
  if (req.roles.includes('super_admin')) return;
  const member = get('SELECT 1 AS x FROM company_members WHERE user_id = ? AND company_id = ?',
    [req.user.id, Number(companyId)]);
  if (!member) throw notFound('Company');
}

/** Full profile + taxonomy interests + optimisations + notification settings. */
function getProfile(companyId) {
  return transaction(() => {
  // One lock shared by all writers of the interest profile and service areas.
  if (!run('UPDATE companies SET id = id WHERE id = ? AND deleted_at IS NULL', [companyId]).changes) throw notFound('Company');
  const company = get('SELECT id, name_ar, name_en, type, verification_status FROM companies WHERE id = ? AND deleted_at IS NULL',
    [companyId]);
  if (!company) throw notFound('Company');

  const profile = get('SELECT * FROM supplier_interest_profiles WHERE company_id = ?', [companyId]) || emptyProfile(companyId);
  const taxonomy = query(
    `SELECT cs.taxonomy_node_id, cs.is_primary, t.name_ar, t.name_en, t.level
       FROM company_specializations cs
       JOIN taxonomy_nodes t ON t.id = cs.taxonomy_node_id
      WHERE cs.company_id = ? ORDER BY cs.is_primary DESC, t.name_ar`, [companyId]);
  const areas = query(
    `SELECT sa.governorate_id, g.name_ar, g.name_en
       FROM company_service_areas sa JOIN governorates g ON g.id = sa.governorate_id
      WHERE sa.company_id = ? ORDER BY g.name_ar`, [companyId]);
  const optOuts = query(
    `SELECT oo.taxonomy_node_id, oo.reason, t.name_ar
       FROM supplier_opt_outs oo JOIN taxonomy_nodes t ON t.id = oo.taxonomy_node_id
      WHERE oo.company_id = ? ORDER BY t.name_ar`, [companyId]);
  const notifications = get('SELECT * FROM company_notification_settings WHERE company_id = ?', [companyId])
    || { company_id: Number(companyId), matched_requests: 1, quote_updates: 1, order_updates: 1 };

  // Hash only editable values and stable IDs, not timestamps or localized labels.
  const scalar = Object.keys(profileSchema).map((key) => profile[key] ?? null);
  const pairs = taxonomy.map((r) => [Number(r.taxonomy_node_id), Number(r.is_primary)]).sort((a, b) => a[0] - b[0]);
  const areaIds = areas.map((r) => Number(r.governorate_id)).sort((a, b) => a - b);
  const optOutIds = optOuts.map((r) => Number(r.taxonomy_node_id)).sort((a, b) => a - b);
  const notify = ['matched_requests', 'quote_updates', 'order_updates'].map((key) => Number(notifications[key]));
  const snapshot = crypto.createHash('sha256').update(JSON.stringify([Number(companyId), scalar, pairs, areaIds, optOutIds, notify])).digest('hex');
  return {
    snapshot,
    company,
    profile,
    taxonomy_nodes: taxonomy.map((r) => Number(r.taxonomy_node_id)),
    taxonomy_detail: taxonomy,
    governorate_ids: areas.map((r) => Number(r.governorate_id)),
    governorates: areas,
    opt_out_node_ids: optOuts.map((r) => Number(r.taxonomy_node_id)),
    opt_outs: optOuts,
    notifications,
    completeness: completeness({ profile, taxonomy, areas }),
  };
  });
}

/**
 * How usable this profile is for matching. Deliberately explicit: an empty
 * profile is not "no interests", it is "not configured", and the matcher must
 * treat the two differently — one is a choice, the other is ignorance.
 */
function completeness({ profile, taxonomy, areas }) {
  const missing = [];
  if (!taxonomy.length) missing.push('taxonomy');
  if (!areas.length) missing.push('governorates');
  if (profile.lead_days == null) missing.push('lead_days');
  if (profile.max_qty == null && profile.monthly_capacity == null) missing.push('capacity');
  return { missing, usable: taxonomy.length > 0 && areas.length > 0 };
}

/** Call under the company lock. All writers must prove they edited this version. */
function assertSnapshot(companyId, expected) {
  if (expected == null) {
    throw new ApiError(428, 'INTERESTS_PRECONDITION_REQUIRED', 'Read the interest profile and provide expected_snapshot before saving');
  }
  if (typeof expected !== 'string' || !/^[0-9a-f]{64}$/.test(expected)) throw badRequest('Invalid expected_snapshot');
  if (expected !== getProfile(companyId).snapshot) {
    throw new ApiError(409, 'INTERESTS_STALE', 'Interest profile changed; reload and review before saving');
  }
}

/** Create or replace the profile. Taxonomy, geography and opt-outs are replaced
 *  wholesale in the same transaction as the scalar fields. */
function saveProfile(companyId, d, actorUserId, reqIp) {
  if (d.availability !== undefined && !AVAILABILITY.includes(d.availability)) {
    throw badRequest(`availability must be one of ${AVAILABILITY.join(', ')}`);
  }
  return transaction(() => {
    if (!run('UPDATE companies SET id = id WHERE id = ? AND deleted_at IS NULL', [companyId]).changes) throw notFound('Company');
    assertSnapshot(companyId, d.expected_snapshot);
    const before = get('SELECT * FROM supplier_interest_profiles WHERE company_id = ?', [companyId]);
    const effectiveMin = d.min_qty !== undefined ? d.min_qty : before?.min_qty;
    const effectiveMax = d.max_qty !== undefined ? d.max_qty : before?.max_qty;
    if (effectiveMin != null && effectiveMax != null && Number(effectiveMin) > Number(effectiveMax)) {
      throw badRequest('min_qty cannot exceed max_qty');
    }

    // Validate the taxonomy/geography ids BEFORE writing anything: a bad id must
    // not leave a half-applied profile behind.
    const nodes = (d.taxonomy_node_ids || []).map(Number);
    for (const id of nodes) {
      if (!Number.isInteger(id) || id <= 0) throw badRequest(`Invalid taxonomy_node_id: ${id}`);
      if (!get('SELECT id FROM taxonomy_nodes WHERE id = ?', [id])) throw badRequest(`Unknown taxonomy node: ${id}`);
    }
    const goros = (d.governorate_ids || []).map(Number);
    for (const id of goros) {
      if (!Number.isInteger(id) || id <= 0) throw badRequest(`Invalid governorate_id: ${id}`);
      if (!get('SELECT id FROM governorates WHERE id = ?', [id])) throw badRequest(`Unknown governorate: ${id}`);
    }
    const optOuts = (d.opt_out_node_ids || []).map(Number);
    for (const id of optOuts) {
      if (!get('SELECT id FROM taxonomy_nodes WHERE id = ?', [id])) throw badRequest(`Unknown opt-out node: ${id}`);
    }
    // A category cannot be both wanted and refused.
    const contradiction = optOuts.filter((id) => nodes.includes(id));
    if (contradiction.length) {
      throw conflict(`A category cannot be both an interest and an opt-out: ${contradiction.join(', ')}`);
    }

    const fields = {
      min_qty: d.min_qty !== undefined ? d.min_qty : (before?.min_qty ?? null),
      max_qty: d.max_qty !== undefined ? d.max_qty : (before?.max_qty ?? null),
      monthly_capacity: d.monthly_capacity !== undefined ? d.monthly_capacity : (before?.monthly_capacity ?? null),
      lead_days: d.lead_days !== undefined ? d.lead_days : (before?.lead_days ?? null),
      provides_shipping: boolOr(d.provides_shipping, before?.provides_shipping, 0),
      provides_installation: boolOr(d.provides_installation, before?.provides_installation, 0),
      provides_maintenance: boolOr(d.provides_maintenance, before?.provides_maintenance, 0),
      provides_consulting: boolOr(d.provides_consulting, before?.provides_consulting, 0),
      availability: d.availability ?? before?.availability ?? 'available',
      accepting_requests: boolOr(d.accepting_requests, before?.accepting_requests, 1),
      brands: d.brands ?? before?.brands ?? null,
      models: d.models ?? before?.models ?? null,
      notes: d.notes ?? before?.notes ?? null,
    };

    if (before) {
      run(`UPDATE supplier_interest_profiles SET min_qty=?, max_qty=?, monthly_capacity=?, lead_days=?,
            provides_shipping=?, provides_installation=?, provides_maintenance=?, provides_consulting=?,
            availability=?, accepting_requests=?, brands=?, models=?, notes=?, updated_at=CURRENT_TIMESTAMP
           WHERE company_id=?`,
        [fields.min_qty, fields.max_qty, fields.monthly_capacity, fields.lead_days,
          fields.provides_shipping, fields.provides_installation, fields.provides_maintenance,
          fields.provides_consulting, fields.availability, fields.accepting_requests,
          fields.brands, fields.models, fields.notes, companyId]);
    } else {
      run(`INSERT INTO supplier_interest_profiles (min_qty, max_qty, monthly_capacity, lead_days,
            provides_shipping, provides_installation, provides_maintenance, provides_consulting,
            availability, accepting_requests, brands, models, notes, company_id)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [fields.min_qty, fields.max_qty, fields.monthly_capacity, fields.lead_days,
          fields.provides_shipping, fields.provides_installation, fields.provides_maintenance,
          fields.provides_consulting, fields.availability, fields.accepting_requests,
          fields.brands, fields.models, fields.notes, companyId]);
    }

    // Replace the child collections only when the caller sent them: a PATCH that
    // only changes lead_days must not silently wipe the taxonomy list.
    if (d.taxonomy_node_ids !== undefined) {
      run('DELETE FROM company_specializations WHERE company_id = ?', [companyId]);
      for (const id of nodes) {
        run('INSERT INTO company_specializations (company_id, taxonomy_node_id, is_primary, created_at) VALUES (?,?,?,CURRENT_TIMESTAMP)',
          [companyId, id, id === Number(d.primary_node_id) ? 1 : 0]);
      }
    }
    if (d.governorate_ids !== undefined) {
      run('DELETE FROM company_service_areas WHERE company_id = ?', [companyId]);
      for (const id of goros) run('INSERT INTO company_service_areas (company_id, governorate_id) VALUES (?,?)', [companyId, id]);
    }
    if (d.opt_out_node_ids !== undefined) {
      run('DELETE FROM supplier_opt_outs WHERE company_id = ?', [companyId]);
      for (const id of optOuts) {
        run('INSERT INTO supplier_opt_outs (company_id, taxonomy_node_id, reason, created_at) VALUES (?,?,?,CURRENT_TIMESTAMP)',
          [companyId, id, null]);
      }
    }
    if (d.notifications && typeof d.notifications === 'object') {
      const n = d.notifications;
      const existing = get('SELECT * FROM company_notification_settings WHERE company_id = ?', [companyId]);
      if (existing) {
        run(`UPDATE company_notification_settings SET matched_requests=?, quote_updates=?, order_updates=?,
              updated_at=CURRENT_TIMESTAMP WHERE company_id=?`,
          [boolOr(n.matched_requests, existing.matched_requests, 1),
            boolOr(n.quote_updates, existing.quote_updates, 1),
            boolOr(n.order_updates, existing.order_updates, 1), companyId]);
      } else {
        run('INSERT INTO company_notification_settings (company_id, matched_requests, quote_updates, order_updates) VALUES (?,?,?,?)',
          [companyId, boolOr(n.matched_requests, undefined, 1), boolOr(n.quote_updates, undefined, 1),
            boolOr(n.order_updates, undefined, 1)]);
      }
    }

    audit(actorUserId, 'company.interests.update', 'company', companyId,
      before ? { lead_days: before.lead_days, availability: before.availability } : null,
      { availability: fields.availability, taxonomy: nodes.length, governorates: goros.length, opt_outs: optOuts.length }, reqIp);
    return getProfile(companyId);
  });
}

/** undefined/null → keep the previous value; otherwise coerce to 0/1. */
function boolOr(value, previous, fallback) {
  if (value === undefined || value === null) return previous === undefined || previous === null ? fallback : Number(previous);
  return value ? 1 : 0;
}

/** Companies that opted in to being matched at all. */
function matchingCandidates() {
  return query(`
    SELECT c.id AS company_id, c.name_ar, c.type, c.verification_status, c.governorate_id,
           p.id AS profile_id, p.availability, p.accepting_requests, p.lead_days,
           p.min_qty, p.max_qty, p.monthly_capacity,
           p.provides_shipping, p.provides_installation, p.provides_maintenance, p.provides_consulting,
           p.brands, p.models
      FROM companies c
      LEFT JOIN supplier_interest_profiles p ON p.company_id = c.id
     WHERE c.deleted_at IS NULL AND c.status = 'active'`);
}

module.exports = {
  AVAILABILITY, assertCompanyOwner, assertCompanyMember,
  getProfile, saveProfile, assertSnapshot, completeness, matchingCandidates, emptyProfile,
};
