'use strict';
const express = require('express');
const { z, validate } = require('../validation');
const { get, run, query } = require('../db');
const { hashPassword, verifyPassword, signAccess, createSession, rotateSession, revokeSession, authRequired } = require('../auth');
const { badRequest, conflict, unauthorized } = require('../errors');
const { audit } = require('../audit');

const router = express.Router();
const registerSchema = z.object({
  email: z.string().email().optional(),
  phone: z.string().min(8).optional(),
  password: z.string().min(8),
  full_name: z.string().min(2),
  role: z.string().default('buyer'),
}).refine(d => d.email || d.phone, { message: 'Email or phone required' });
const loginSchema = z.object({
  identifier: z.string().min(3),
  password: z.string().min(1),
});

router.post('/auth/register', validate(registerSchema), async (req, res, next) => {
  try {
    const { email, phone, password, full_name, role } = req.validated;
    if (email && get('SELECT id FROM users WHERE email = ?', [email])) throw conflict('Email already registered');
    if (phone && get('SELECT id FROM users WHERE phone = ?', [phone])) throw conflict('Phone already registered');
    const roleRow = get('SELECT id FROM roles WHERE key = ?', [role]);
    if (!roleRow) throw badRequest(`Unknown role: ${role}`);
    const hash = await hashPassword(password);
    const { id } = run('INSERT INTO users (email, phone, password_hash, full_name) VALUES (?,?,?,?)', [email || null, phone || null, hash, full_name]);
    run('INSERT INTO user_roles (user_id, role_id) VALUES (?,?)', [id, roleRow.id]);
    const user = get('SELECT id, email, phone, full_name, status FROM users WHERE id = ?', [id]);
    const refreshToken = createSession(id, req);
    audit(id, 'register', 'user', id, null, { role }, req.ip);
    res.status(201).json({ data: { user, accessToken: signAccess(user), refreshToken } });
  } catch (e) { next(e); }
});

router.post('/auth/login', validate(loginSchema), async (req, res, next) => {
  try {
    const { identifier, password } = req.validated;
    const user = get('SELECT * FROM users WHERE email = ? OR phone = ?', [identifier, identifier]);
    if (!user || user.deleted_at) throw unauthorized('Invalid credentials');
    if (user.status !== 'active') throw unauthorized('Account inactive');
    if (!(await verifyPassword(password, user.password_hash))) throw unauthorized('Invalid credentials');
    run('UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?', [user.id]);
    const refreshToken = createSession(user.id, req);
    const roles = query('SELECT r.key FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=?', [user.id]).map(r => r.key);
    res.json({ data: { user: { id: user.id, email: user.email, phone: user.phone, full_name: user.full_name, status: user.status, roles }, accessToken: signAccess(user), refreshToken } });
  } catch (e) { next(e); }
});

router.post('/auth/refresh', (req, res, next) => {
  try {
    const { refreshToken } = req.body || {};
    if (!refreshToken) throw badRequest('refreshToken required');
    const { user, refreshToken: fresh } = rotateSession(refreshToken, req);
    res.json({ data: { user, accessToken: signAccess(user), refreshToken: fresh } });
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
  const roles = query('SELECT r.key FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=?', [req.user.id]).map(r => r.key);
  const companies = query(`SELECT c.* FROM companies c JOIN company_members cm ON cm.company_id=c.id WHERE cm.user_id=?`, [req.user.id]);
  res.json({ data: { ...req.user, roles, companies } });
});

router.patch('/me', authRequired, (req, res, next) => {
  try {
    const s = z.object({ full_name: z.string().min(2).optional(), locale: z.enum(['ar', 'en']).optional(), theme: z.enum(['light', 'dark', 'system']).optional() }).parse(req.body);
    const before = get('SELECT * FROM users WHERE id = ?', [req.user.id]);
    run('UPDATE users SET full_name = COALESCE(?, full_name), locale = COALESCE(?, locale), theme = COALESCE(?, theme), updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [s.full_name || null, s.locale || null, s.theme || null, req.user.id]);
    const after = get('SELECT id, email, phone, full_name, status, locale, theme FROM users WHERE id = ?', [req.user.id]);
    audit(req.user.id, 'profile.update', 'user', req.user.id, before, after, req.ip);
    res.json({ data: after });
  } catch (e) { next(e); }
});

module.exports = router;
