'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Account resolution + progressive onboarding.
//
// Firebase owns the *credential*. PostgreSQL owns the *account*: the users row,
// its roles, its company memberships and its verification state. A Firebase UID
// is linked to exactly one users row through users.firebase_uid.
//
// Onboarding is progressive: a new account starts as `profile_incomplete` and can
// browse, search and save. Each business action asks for the fields it actually
// needs (see REQUIREMENTS below) instead of a single 20-field signup form.
// ─────────────────────────────────────────────────────────────────────────────
const { get, run, query, transaction } = require('./db');
const { unauthorized, forbidden, badRequest, conflict, notFound } = require('./errors');
const { audit } = require('./audit');

const STATES = ['new', 'profile_incomplete', 'pending_verification', 'verified', 'rejected', 'suspended'];
const BUSINESS_TYPES = ['factory', 'supplier', 'maintenance', 'technician', 'shipping', 'buyer'];

// What a given feature actually requires. Keep this the single source of truth:
// routes check it, and GET /onboarding/requirements tells the app what to ask for.
const REQUIREMENTS = {
  browse: [],
  search: [],
  save_product: [],
  create_rfq: ['company', 'primary_address'],
  submit_quote: ['company', 'supplier_documents'],
  publish_product: ['company', 'supplier_documents'],
  purchase_order: ['company', 'invoice_data'],
  full_verification: ['company', 'commercial_register', 'tax_card', 'supplier_documents'],
};

function accountState(user) {
  if (!user) return 'new';
  if (user.account_state && STATES.includes(user.account_state)) return user.account_state;
  // Derive for rows created before account_state existed.
  if (user.status === 'suspended') return 'suspended';
  return user.is_verified ? 'verified' : 'profile_incomplete';
}

/**
 * Find the local users row for a Firebase identity, optionally creating it.
 * Email/phone collisions are refused rather than silently merged: merging two
 * identities is a support action, never an automatic one.
 */
function resolveAccount(claims, { create = false, type = 'buyer' } = {}) {
  if (!claims || !claims.uid) throw unauthorized('Invalid identity');
  let user = get('SELECT * FROM users WHERE firebase_uid = ? AND deleted_at IS NULL', [claims.uid]);

  if (!user) {
    // A legacy/local account with the same verified email can be linked once.
    if (claims.email && claims.emailVerified) {
      const byEmail = get('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL', [claims.email]);
      if (byEmail && !byEmail.firebase_uid) {
        run('UPDATE users SET firebase_uid = ?, auth_provider = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [claims.uid, claims.signInProvider || 'firebase', byEmail.id]);
        user = get('SELECT * FROM users WHERE id = ?', [byEmail.id]);
      }
    }
  }

  if (!user && create) {
    if (!claims.emailVerified) throw forbidden('Email must be verified before the account is created');
    user = createAccount(claims, type);
  }

  if (!user) throw unauthorized('No INDUSTRIX account for this identity');
  if (user.status === 'suspended') throw forbidden('Account suspended');
  return user;
}

function createAccount(claims, type = 'buyer') {
  if (!BUSINESS_TYPES.includes(type)) throw badRequest(`Unknown account type: ${type}`);
  const email = claims.email ? String(claims.email).toLowerCase() : null;
  if (email && get('SELECT id FROM users WHERE email = ?', [email])) throw conflict('Email already registered');
  if (claims.phone && get('SELECT id FROM users WHERE phone = ?', [claims.phone])) throw conflict('Phone already registered');

  return transaction(() => {
    const { id } = run(
      `INSERT INTO users (firebase_uid, auth_provider, email, phone, password_hash, full_name, account_type, account_state)
       VALUES (?,?,?,?,?,?,?,?)`,
      [claims.uid, claims.signInProvider || 'firebase', email, claims.phone || null,
        'firebase-managed', claims.name || (email ? email.split('@')[0] : 'INDUSTRIX user'), type, 'profile_incomplete'],
    );
    const role = get('SELECT id FROM roles WHERE key = ?', [roleForType(type)]);
    if (role) run('INSERT INTO user_roles (user_id, role_id) VALUES (?,?)', [id, role.id]);
    audit(id, 'account.create', 'user', id, null, { type, provider: claims.signInProvider || 'firebase' }, null);
    return get('SELECT * FROM users WHERE id = ?', [id]);
  });
}

function roleForType(type) {
  return ({ factory: 'factory', supplier: 'supplier', maintenance: 'installer', technician: 'freelancer',
    shipping: 'logistics', buyer: 'buyer' })[type] || 'buyer';
}

/** Roles always come from PostgreSQL — never from the client or the token. */
function rolesFor(userId) {
  return query('SELECT r.key FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = ?', [userId])
    .map((r) => r.key);
}

function permissionsFor(userId) {
  return query(
    `SELECT DISTINCT p.key FROM permissions p
     JOIN role_permissions rp ON rp.permission_id = p.id
     JOIN user_roles ur ON ur.role_id = rp.role_id
     WHERE ur.user_id = ?`, [userId],
  ).map((r) => r.key);
}

function companiesFor(userId) {
  return query(
    `SELECT c.*, cm.role_in_company FROM companies c
     JOIN company_members cm ON cm.company_id = c.id
     WHERE cm.user_id = ? AND c.deleted_at IS NULL`, [userId],
  );
}

/** The onboarding checklist the app renders: what is done, what is missing, why. */
function onboardingStatus(user) {
  const companies = companiesFor(user.id);
  const company = companies[0] || null;
  // What counts as an accepted document: approved by a reviewer, or an upload that
  // actually stored bytes (file_id set) and was not rejected.
  const documents = company
    ? query(`SELECT d.kind, d.status FROM company_documents d
             WHERE d.company_id = ?
               AND (d.status = 'approved' OR (d.file_id IS NOT NULL AND d.status <> 'rejected'))`,
      [company.id])
    : [];
  const hasAddress = Boolean(company && (company.address || company.governorate_id));
  const missing = [];
  if (!company) missing.push('company');
  if (company && !hasAddress) missing.push('primary_address');
  if (company && !company.commercial_reg) missing.push('commercial_register');
  if (company && !company.tax_id) { missing.push('tax_card'); missing.push('invoice_data'); }
  // Verification paperwork is required for the quote/publish/verification features
  // (checked by REQUIREMENTS when those are used), not to receive an RFQ.
  if (company && documents.length === 0) missing.push('supplier_documents');

  return {
    state: accountState(user),
    accountType: user.account_type || 'buyer',
    profileComplete: user.full_name && (user.email || user.phone) ? true : false,
    company: company ? {
      id: company.id,
      name_ar: company.name_ar,
      type: company.type,
      verification_status: company.verification_status,
      role_in_company: company.role_in_company,
    } : null,
    documents: documents.map((d) => ({ kind: d.kind, status: d.status })),
    missing,
    requirements: REQUIREMENTS,
    // A company is only ever presented as verified when the DB says so.
    verifiedBadge: Boolean(company && company.verification_status === 'verified'),
  };
}

/** Throw 403 unless the account satisfies what `feature` needs. */
function assertFeatureAccess(user, feature) {
  const needs = REQUIREMENTS[feature];
  if (!needs) throw badRequest(`Unknown feature: ${feature}`);
  if (needs.length === 0) return;
  const status = onboardingStatus(user);
  const blocking = needs.filter((n) => status.missing.includes(n));
  if (blocking.length) {
    const err = forbidden(`This action needs more account details: ${blocking.join(', ')}`);
    err.details = { feature, missing: blocking };
    throw err;
  }
  if (feature === 'full_verification' && status.company && status.company.verification_status !== 'verified') {
    const err = forbidden('Verification is pending review');
    err.details = { verification_status: status.company.verification_status };
    throw err;
  }
}

/** Transition helper — only valid state changes are allowed. */
const TRANSITIONS = {
  new: ['profile_incomplete', 'suspended'],
  profile_incomplete: ['pending_verification', 'suspended'],
  pending_verification: ['verified', 'rejected', 'suspended'],
  rejected: ['profile_incomplete', 'pending_verification', 'suspended'],
  verified: ['suspended'],
  suspended: ['profile_incomplete'],
};

function setAccountState(userId, next, actorId, reason) {
  if (!STATES.includes(next)) throw badRequest(`Unknown account state: ${next}`);
  const user = get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', [userId]);
  if (!user) throw notFound('User');
  const current = accountState(user);
  if (current === next) return user;
  if (!TRANSITIONS[current].includes(next)) {
    throw badRequest(`Cannot move account from ${current} to ${next}`);
  }
  run('UPDATE users SET account_state = ?, is_verified = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [next, next === 'verified' ? 1 : 0, userId]);
  audit(actorId, 'account.state', 'user', userId, { state: current }, { state: next, reason: reason || null }, null);
  return get('SELECT * FROM users WHERE id = ?', [userId]);
}

/** Express middleware: treat the feature requirement as a precondition. */
function requireFeature(feature) {
  return (req, res, next) => {
    try {
      if (!req.user) throw unauthorized();
      assertFeatureAccess(req.user, feature);
      return next();
    } catch (e) { return next(e); }
  };
}

module.exports = {
  requireFeature,
  STATES, BUSINESS_TYPES, REQUIREMENTS, TRANSITIONS,
  accountState, resolveAccount, createAccount, rolesFor, permissionsFor, companiesFor,
  onboardingStatus, assertFeatureAccess, setAccountState, roleForType,
};
