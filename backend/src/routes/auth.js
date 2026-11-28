'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Authentication + onboarding API.
//
// Credentials are Firebase's job: the app signs in with the Firebase SDK, gets an
// ID token, and sends it here as `Authorization: Bearer <idToken>`. This router
// verifies that token server-side, resolves (or creates) the PostgreSQL account
// and issues the backend's own short-lived access token. Roles and permissions
// are always read from PostgreSQL.
//
// POST /auth/register is the only endpoint that keeps a password: it exists for
// the legacy web/admin clients and is disabled in production once Firebase-only
// authentication is enforced (AUTH_MODE=firebase).
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const { z, validate } = require('../validation');
const { get, run, query } = require('../db');
const { hashPassword, verifyPassword, signAccess, createSession, rotateSession, revokeSession, authRequired } = require('../auth');
const { badRequest, conflict, unauthorized, forbidden } = require('../errors');
const { audit } = require('../audit');
const firebase = require('../firebase');
const accounts = require('../accounts');
const { NODE_ENV } = require('../config');

const router = express.Router();

const loginSchema = z.object({
  identifier: z.string().min(3),
  password: z.string().min(1),
});
// Roles a person may claim for themselves at sign-up. Administrative roles are
// deliberately absent: previously `role` was any string, so anyone could register
// as `super_admin` and read the audit log and user list. Privileged roles are
// granted by an existing admin, never by self-service.
const SELF_SERVICE_ROLES = ['buyer', 'factory', 'supplier', 'installer', 'logistics', 'technician', 'freelancer', 'trader', 'contractor'];

const registerSchema = z.object({
  email: z.string().email().optional(),
  phone: z.string().min(8).optional(),
  password: z.string().min(8),
  full_name: z.string().min(2),
  role: z.enum(SELF_SERVICE_ROLES).default('buyer'),
}).refine((d) => d.email || d.phone, { message: 'Email or phone required' });

const firebaseLoginSchema = z.object({
  idToken: z.string().min(10, 'Firebase ID token required'),
  account_type: z.enum(accounts.BUSINESS_TYPES).optional(),
  create: z.boolean().default(false),
});

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    full_name: user.full_name,
    status: user.status,
    account_type: user.account_type,
    account_state: accounts.accountState(user),
    email_verified: Boolean(user.email_verified) || Boolean(user.is_verified),
    locale: user.locale,
    theme: user.theme,
  };
}

function sessionPayload(user, req) {
  const roles = accounts.rolesFor(user.id);
  return {
    user: { ...publicUser(user), roles },
    accessToken: signAccess(user),
    refreshToken: createSession(user.id, req),
  };
}

// ── Firebase sign-in ────────────────────────────────────────────────────────
// The app calls this right after Firebase signUp / signInWithEmailAndPassword.
// `create: true` is the signup step: it only succeeds once the email is verified.
router.post('/auth/firebase', validate(firebaseLoginSchema), async (req, res, next) => {
  try {
    const claims = await firebase.verifyIdToken(req.validated.idToken);
    let user;
    try {
      user = accounts.resolveAccount(claims, { create: req.validated.create, type: req.validated.account_type || 'buyer' });
    } catch (e) {
      // An unverified identity asking to be created is a normal, expected state:
      // answer 403 with a machine-readable code so the app shows "verify email".
      if (req.validated.create && e.status === 403) {
        return res.status(403).json({
          error: {
            code: 'EMAIL_NOT_VERIFIED',
            message: 'Verify your email address before creating the account',
            details: { uid: claims.uid, email: claims.email },
          },
        });
      }
      throw e;
    }
    if (claims.emailVerified && !user.email_verified) {
      run('UPDATE users SET email_verified = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [user.id]);
      user = get('SELECT * FROM users WHERE id = ?', [user.id]);
    }
    run('UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?', [user.id]);
    audit(user.id, req.validated.create ? 'account.signup' : 'auth.login', 'user', user.id, null,
      { provider: claims.signInProvider || 'firebase' }, req.ip);
    res.json({ data: { ...sessionPayload(user, req), onboarding: accounts.onboardingStatus(user) } });
  } catch (e) { next(e); }
});

// ── Who am I (Firebase session bootstrap) ───────────────────────────────────
// Called on app start with a possibly-stale local token: verifies the Firebase ID
// token and returns the local account, its roles and its onboarding progress.
router.get('/auth/session', firebase.firebaseAuthRequired, (req, res, next) => {
  try {
    const user = accounts.resolveAccount(req.firebase, { create: false });
    res.json({
      data: {
        user: { ...publicUser(user), roles: accounts.rolesFor(user.id) },
        permissions: accounts.permissionsFor(user.id),
        companies: accounts.companiesFor(user.id),
        onboarding: accounts.onboardingStatus(user),
      },
    });
  } catch (e) { next(e); }
});

// ── Progressive onboarding ──────────────────────────────────────────────────
router.get('/onboarding', authRequired, (req, res) => {
  const user = get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  res.json({ data: accounts.onboardingStatus(user) });
});

const companySchema = z.object({
  name_ar: z.string().min(2),
  name_en: z.string().optional(),
  type: z.enum(['factory', 'supplier', 'maintenance', 'installer', 'technician', 'logistics', 'shipping', 'buyer']),
  governorate_id: z.number().int().positive().optional(),
  address: z.string().min(5).optional(),
  phone: z.string().min(8).optional(),
  email: z.string().email().optional(),
});

// Step 2 of onboarding: the company + primary address, asked only for actions
// that trade (RFQ, quote, publish product, purchase order).
router.post('/onboarding/company', authRequired, validate(companySchema), (req, res, next) => {
  try {
    const d = req.validated;
    const existing = get('SELECT id FROM company_members WHERE user_id = ?', [req.user.id]);
    if (existing) throw conflict('A company is already linked to this account');
    const dbType = ({ maintenance: 'installer', technician: 'freelancer', shipping: 'logistics' })[d.type] || d.type;
    const { id } = run(
      `INSERT INTO companies (name_ar, name_en, type, governorate_id, address, phone, email, verification_status)
       VALUES (?,?,?,?,?,?,?, 'pending')`,
      [d.name_ar, d.name_en || null, dbType, d.governorate_id || null, d.address || null, d.phone || null, d.email || null],
    );
    run('INSERT INTO company_members (company_id, user_id, role_in_company) VALUES (?,?,?)', [id, req.user.id, 'owner']);
    run('UPDATE users SET account_state = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', ['pending_verification', req.user.id]);
    audit(req.user.id, 'onboarding.company', 'company', id, null, { type: dbType }, req.ip);
    const user = get('SELECT * FROM users WHERE id = ?', [req.user.id]);
    res.status(201).json({ data: { company_id: id, onboarding: accounts.onboardingStatus(user) } });
  } catch (e) { next(e); }
});

const businessSchema = z.object({
  commercial_reg: z.string().min(3).optional(),
  tax_id: z.string().min(3).optional(),
  activity_taxonomy_node_id: z.number().int().positive().optional(),
  document_file_ids: z.array(z.number().int().positive()).max(10).optional(),
});

// Step 3: verified-business data. Never required to browse, search or save.
router.patch('/onboarding/business', authRequired, validate(businessSchema), (req, res, next) => {
  try {
    const d = req.validated;
    const membership = get('SELECT company_id FROM company_members WHERE user_id = ?', [req.user.id]);
    if (!membership) throw forbidden('Create the company profile first');
    const companyId = membership.company_id;
    const before = get('SELECT * FROM companies WHERE id = ?', [companyId]);
    run(`UPDATE companies SET commercial_reg = COALESCE(?, commercial_reg), tax_id = COALESCE(?, tax_id),
         updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [d.commercial_reg || null, d.tax_id || null, companyId]);
    if (d.activity_taxonomy_node_id) {
      const node = get('SELECT id FROM taxonomy_nodes WHERE id = ?', [d.activity_taxonomy_node_id]);
      if (!node) throw badRequest('Unknown activity category');
      if (!get('SELECT 1 AS x FROM company_activities WHERE company_id = ? AND taxonomy_node_id = ?',
        [companyId, node.id])) {
        run('INSERT INTO company_activities (company_id, taxonomy_node_id) VALUES (?,?)', [companyId, node.id]);
      }
    }
    for (const fileId of d.document_file_ids || []) {
      run('INSERT INTO company_documents (company_id, kind, file_id, status) VALUES (?,?,?,?)',
        [companyId, 'business_document', fileId, 'pending']);
    }
    const after = get('SELECT * FROM companies WHERE id = ?', [companyId]);
    // Never log document contents or numbers in full.
    audit(req.user.id, 'onboarding.business', 'company', companyId,
      { commercial_reg: before.commercial_reg ? 'set' : 'unset' },
      { commercial_reg: after.commercial_reg ? 'set' : 'unset', documents: (d.document_file_ids || []).length }, req.ip);
    const user = get('SELECT * FROM users WHERE id = ?', [req.user.id]);
    res.json({ data: accounts.onboardingStatus(user) });
  } catch (e) { next(e); }
});

// ── Push device registry ────────────────────────────────────────────────────
// Firebase Cloud Messaging owns delivery; this row only records which device
// belongs to which account so the backend can address a notification.
const deviceSchema = z.object({
  push_token: z.string().min(20).max(4096),
  platform: z.string().max(40).optional(),
  model: z.string().max(120).optional(),
});

router.post('/devices', authRequired, validate(deviceSchema), (req, res, next) => {
  try {
    const d = req.validated;
    // A push token identifies one installation, and an installation belongs to
    // the account that registered it. This used to move the token to whoever
    // sent it last: any signed-in user who learned another user's token could
    // take over that device's notifications (including the delivery OTP and
    // order updates). Re-registering therefore only refreshes YOUR OWN token;
    // taking a token from another account requires that account to log out
    // first (DELETE /devices), which is what actually happens on device handover.
    const existing = get('SELECT id, user_id FROM devices WHERE push_token = ?', [d.push_token]);
    if (existing && Number(existing.user_id) !== Number(req.user.id)) {
      throw conflict('This device is registered to another account');
    }
    if (existing) {
      run('UPDATE devices SET platform = ?, model = ?, last_seen_at = CURRENT_TIMESTAMP WHERE id = ?',
        [d.platform || null, d.model || null, existing.id]);
    } else {
      run('INSERT INTO devices (user_id, platform, model, push_token, last_seen_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)',
        [req.user.id, d.platform || null, d.model || null, d.push_token]);
    }
    res.status(201).json({ data: { ok: true } });
  } catch (e) { next(e); }
});

router.delete('/devices', authRequired, (req, res, next) => {
  try {
    const token = String((req.body || {}).push_token || '');
    if (!token) throw badRequest('push_token required');
    run('DELETE FROM devices WHERE push_token = ? AND user_id = ?', [token, req.user.id]);
    res.json({ data: { ok: true } });
  } catch (e) { next(e); }
});

// ── Session endpoints ───────────────────────────────────────────────────────
router.post('/auth/refresh', (req, res, next) => {
  try {
    const { refreshToken } = req.body || {};
    if (!refreshToken) throw badRequest('refreshToken required');
    const { user, refreshToken: fresh } = rotateSession(refreshToken, req);
    res.json({ data: { user: publicUser(user), accessToken: signAccess(user), refreshToken: fresh } });
  } catch (e) { next(e); }
});

router.post('/auth/logout', authRequired, (req, res, next) => {
  try {
    const { refreshToken } = req.body || {};
    if (refreshToken) revokeSession(refreshToken);
    audit(req.user.id, 'logout', 'user', req.user.id, null, null, req.ip);
    res.json({ data: { ok: true } });
  } catch (e) { next(e); }
});

router.get('/me', authRequired, (req, res) => {
  const roles = accounts.rolesFor(req.user.id);
  const companies = accounts.companiesFor(req.user.id);
  res.json({
    data: {
      ...req.user,
      roles,
      permissions: accounts.permissionsFor(req.user.id),
      companies,
      account_state: accounts.accountState(req.user),
      onboarding: accounts.onboardingStatus(get('SELECT * FROM users WHERE id = ?', [req.user.id])),
    },
  });
});

router.patch('/me', authRequired, (req, res, next) => {
  try {
    const s = z.object({
      full_name: z.string().min(2).optional(),
      locale: z.enum(['ar', 'en']).optional(),
      theme: z.enum(['light', 'dark', 'system']).optional(),
    }).parse(req.body);
    // Never snapshot credentials: log only the fields this endpoint can change.
    const pick = (u) => ({ full_name: u.full_name, locale: u.locale, theme: u.theme });
    const before = pick(get('SELECT * FROM users WHERE id = ?', [req.user.id]));
    run(`UPDATE users SET full_name = COALESCE(?, full_name), locale = COALESCE(?, locale),
         theme = COALESCE(?, theme), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [s.full_name || null, s.locale || null, s.theme || null, req.user.id]);
    const after = pick(get('SELECT * FROM users WHERE id = ?', [req.user.id]));
    audit(req.user.id, 'profile.update', 'user', req.user.id, before, after, req.ip);
    res.json({ data: after });
  } catch (e) { next(e); }
});

// ── Legacy password auth (web/admin clients only) ───────────────────────────
// Disabled when AUTH_MODE=firebase so production has exactly one identity source.
const passwordAuthEnabled = () => (process.env.AUTH_MODE || 'hybrid') !== 'firebase';

router.post('/auth/login', validate(loginSchema), async (req, res, next) => {
  try {
    if (!passwordAuthEnabled()) {
      return next(badRequest('Password sign-in is disabled; use Firebase Authentication (POST /auth/firebase)'));
    }
    const { identifier, password } = req.validated;
    const user = get('SELECT * FROM users WHERE email = ? OR phone = ?', [identifier, identifier]);
    if (!user || user.deleted_at) throw unauthorized('Invalid credentials');
    if (user.status !== 'active') throw unauthorized('Account inactive');
    if (!user.password_hash || user.password_hash === 'firebase-managed') {
      throw unauthorized('This account signs in with Firebase');
    }
    if (!(await verifyPassword(password, user.password_hash))) throw unauthorized('Invalid credentials');
    run('UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?', [user.id]);
    res.json({ data: sessionPayload(user, req) });
  } catch (e) { next(e); }
});

router.post('/auth/register', validate(registerSchema), async (req, res, next) => {
  try {
    if (!passwordAuthEnabled()) {
      return next(badRequest('Sign-up is handled by Firebase; send the ID token to POST /auth/firebase'));
    }
    const { email, phone, password, full_name, role } = req.validated;
    if (email && get('SELECT id FROM users WHERE email = ?', [email])) throw conflict('Email already registered');
    if (phone && get('SELECT id FROM users WHERE phone = ?', [phone])) throw conflict('Phone already registered');
    const roleRow = get('SELECT id FROM roles WHERE key = ?', [role]);
    if (!roleRow) throw badRequest(`Unknown role: ${role}`);
    const hash = await hashPassword(password);
    const { id } = run('INSERT INTO users (email, phone, password_hash, full_name) VALUES (?,?,?,?)',
      [email || null, phone || null, hash, full_name]);
    run('INSERT INTO user_roles (user_id, role_id) VALUES (?,?)', [id, roleRow.id]);
    const user = get('SELECT * FROM users WHERE id = ?', [id]);
    audit(id, 'register', 'user', id, null, { role }, req.ip);
    res.status(201).json({ data: sessionPayload(user, req) });
  } catch (e) { next(e); }
});

// ── Pointers for account deletion / data export (Play & App Store policies) ──
router.post('/auth/request-deletion', authRequired, (req, res, next) => {
  try {
    run(`INSERT INTO audit_logs (actor_user_id, action, entity_kind, entity_id, after_json, ip)
         VALUES (?,?,?,?,?,?)`,
      [req.user.id, 'account.deletion_requested', 'user', req.user.id, JSON.stringify({ at: new Date().toISOString() }), req.ip]);
    res.status(202).json({ data: { ok: true, message: 'Deletion request recorded; support will confirm within 30 days' } });
  } catch (e) { next(e); }
});

module.exports = router;
module.exports.NODE_ENV = NODE_ENV;
