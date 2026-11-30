'use strict';
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { get, run, transaction } = require('./db');
const { unauthorized } = require('./errors');

const { resolveJwtSecret } = require('./config');
// Production requires a strong explicit secret (see config.assertProductionConfig);
// development/test may fall back to the documented dev secret.
const JWT_SECRET = resolveJwtSecret(process.env, process.env.NODE_ENV === 'production');
const ACCESS_TTL = process.env.JWT_ACCESS_TTL || '15m';
const REFRESH_DAYS = Number(process.env.JWT_REFRESH_TTL_DAYS || 30);

async function hashPassword(pw) { return bcrypt.hash(pw, 12); }
async function verifyPassword(pw, hash) { return bcrypt.compare(pw, hash); }
function signAccess(user) {
  return jwt.sign({ sub: user.id, email: user.email }, JWT_SECRET, { expiresIn: ACCESS_TTL });
}
function verifyAccess(token) {
  try { return jwt.verify(token, JWT_SECRET); }
  catch { throw unauthorized('Invalid or expired token'); }
}
function createSession(userId, req) {
  const crypto = require('node:crypto');
  const raw = crypto.randomBytes(32).toString('hex');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  const expires = new Date(Date.now() + REFRESH_DAYS * 864e5).toISOString();
  run('INSERT INTO sessions (user_id, refresh_token_hash, device_info, ip, expires_at) VALUES (?,?,?,?,?)',
    [userId, hash, (req && req.headers['user-agent']) || null, req && req.ip, expires]);
  return raw;
}
function rotateSession(rawToken, req) {
  const crypto = require('node:crypto');
  const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
  return transaction(() => {
    const s = get('SELECT * FROM sessions WHERE refresh_token_hash = ? AND revoked_at IS NULL', [hash]);
    if (!s || new Date(s.expires_at) < new Date()) throw unauthorized('Invalid or expired session');
    // Claim the row atomically. The previous read-then-revoke left a window where
    // two concurrent requests carrying the same refresh token both passed the
    // check and both minted a new session: one token, two valid sessions. The
    // conditional UPDATE makes rotation single-use; the loser changes 0 rows.
    // PostgreSQL blocks the second writer on the row lock, SQLite serialises.
    const claimed = run(
      'UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND revoked_at IS NULL', [s.id]);
    if (claimed.changes !== 1) throw unauthorized('Invalid or expired session');
    const user = get('SELECT id, email, full_name, status FROM users WHERE id = ?', [s.user_id]);
    if (!user || user.status !== 'active') throw unauthorized('Account inactive');
    const fresh = createSession(user.id, req);
    return { user, refreshToken: fresh };
  });
}
function revokeSession(rawToken) {
  const crypto = require('node:crypto');
  const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
  run('UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE refresh_token_hash = ?', [hash]);
}
function authRequired(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return next(unauthorized('Missing token'));
  try {
    const payload = verifyAccess(token);
    const user = get('SELECT id, email, phone, full_name, status, locale, theme FROM users WHERE id = ? AND deleted_at IS NULL', [payload.sub]);
    if (!user || user.status !== 'active') return next(unauthorized('Account inactive'));
    req.user = user;
    req.roles = queryRoles(user.id);
    return next();
  } catch (e) { return next(e); }
}
/**
 * Identify the caller if they present a valid token, and otherwise continue as an
 * anonymous visitor. Needed by the PUBLIC catalogue: it is public, so no token is
 * required, but a signed-in visitor must still be counted against their OWN
 * disclosure budget rather than pooled with every anonymous caller behind the same
 * address. Without this, a signed-in user and an unrelated crawler on one NAT share
 * a budget, which is both unfair and useless as a control.
 *
 * A bad or expired token is treated as anonymous rather than an error: the resource
 * is public, so refusing would break a legitimate visitor whose session lapsed while
 * they browsed.
 */
function authOptional(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return next();
  try {
    const payload = verifyAccess(token);
    const user = get('SELECT id, email, phone, full_name, status, locale, theme FROM users WHERE id = ? AND deleted_at IS NULL', [payload.sub]);
    if (user && user.status === 'active') {
      req.user = user;
      req.roles = queryRoles(user.id);
    }
  } catch { /* expired or forged: treat as anonymous, do not fail a public read */ }
  return next();
}
function queryRoles(userId) {
  return getDbRoles(userId);
}
function getDbRoles(userId) {
  const { query } = require('./db');
  return query('SELECT r.key FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = ?', [userId]).map(r => r.key);
}
function userPermissions(userId) {
  const { query } = require('./db');
  return query(`SELECT DISTINCT p.key FROM permissions p
    JOIN role_permissions rp ON rp.permission_id = p.id
    JOIN user_roles ur ON ur.role_id = rp.role_id WHERE ur.user_id = ?`, [userId]).map(r => r.key);
}
function requirePermission(perm) {
  return (req, res, next) => {
    if (!req.user) return next(unauthorized());
    const perms = userPermissions(req.user.id);
    if (!perms.includes(perm) && !req.roles.includes('super_admin')) {
      const { forbidden } = require('./errors');
      return next(forbidden(`Missing permission: ${perm}`));
    }
    return next();
  };
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(unauthorized());
    if (req.roles.includes('super_admin') || roles.some(r => req.roles.includes(r))) return next();
    const { forbidden } = require('./errors');
    return next(forbidden('Insufficient role'));
  };
}
module.exports = { hashPassword, verifyPassword, signAccess, verifyAccess, createSession, rotateSession, revokeSession, authRequired, requirePermission, requireRole, userPermissions,
  authOptional,
};
