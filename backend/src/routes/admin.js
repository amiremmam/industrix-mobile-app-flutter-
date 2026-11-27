'use strict';
const express = require('express');
const { z, pagination, paged } = require('../validation');
const { get, run, query } = require('../db');
const { authRequired, requirePermission } = require('../auth');
const { notFound } = require('../errors');
const { audit } = require('../audit');
const { upload, storeFile, filePath, getFileOr404 } = require('../files');

const router = express.Router();

// Files (validated upload; storage abstraction in files.js)
router.post('/files', authRequired, upload.single('file'), (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: { code: 'NO_FILE', message: 'file field required' } });
    const row = storeFile(req.file, req.user.id, req.body.kind || 'attachment');
    const { entity_kind, entity_id } = req.body;
    if (entity_kind && entity_id) run('INSERT INTO file_links (file_id, entity_kind, entity_id) VALUES (?,?,?)', [row.id, entity_kind, Number(entity_id)]);
    res.status(201).json({ data: { id: row.id, original_name: row.original_name, mime_type: row.mime_type, size_bytes: row.size_bytes } });
  } catch (e) { next(e); }
});
router.get('/files/:id', authRequired, (req, res, next) => {
  try {
    const row = getFileOr404(req.params.id);
    res.download(filePath(row), row.original_name);
  } catch (e) { next(e); }
});

// Admin: users
router.get('/users', authRequired, requirePermission('users.manage'), (req, res) => {
  const { page, limit } = pagination(req);
  const total = query('SELECT COUNT(*) AS c FROM users WHERE deleted_at IS NULL')[0].c;
  const rows = query(`SELECT u.id, u.email, u.phone, u.full_name, u.status, u.is_verified, u.created_at,
    GROUP_CONCAT(r.key) AS roles FROM users u LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id
    WHERE u.deleted_at IS NULL GROUP BY u.id ORDER BY u.id DESC LIMIT ? OFFSET ?`, [limit, (page - 1) * limit]);
  paged(res, rows, total, page, limit);
});
router.patch('/users/:id/status', authRequired, requirePermission('users.manage'), (req, res, next) => {
  try {
    const { status } = z.object({ status: z.enum(['active', 'suspended', 'pending']) }).parse(req.body);
    const before = get('SELECT * FROM users WHERE id = ?', [req.params.id]);
    if (!before) throw notFound('User');
    run('UPDATE users SET status = ?, updated_at = datetime(\'now\') WHERE id = ?', [status, req.params.id]);
    audit(req.user.id, 'user.status', 'user', req.params.id, before, { status }, req.ip);
    res.json({ data: get('SELECT id, email, phone, full_name, status FROM users WHERE id = ?', [req.params.id]) });
  } catch (e) { next(e); }
});

// Admin: stats (real counts only)
router.get('/admin/stats', authRequired, requirePermission('reports.view'), (req, res) => {
  const c = (sql) => query(sql)[0].c;
  res.json({ data: {
    companies: c('SELECT COUNT(*) AS c FROM companies WHERE deleted_at IS NULL'),
    companies_verified: c("SELECT COUNT(*) AS c FROM companies WHERE verification_status='verified' AND deleted_at IS NULL"),
    suppliers: c("SELECT COUNT(*) AS c FROM companies WHERE type IN ('supplier','distributor','importer','trader') AND deleted_at IS NULL"),
    products: c('SELECT COUNT(*) AS c FROM products WHERE deleted_at IS NULL'),
    services: c('SELECT COUNT(*) AS c FROM services WHERE deleted_at IS NULL'),
    rfqs: c('SELECT COUNT(*) AS c FROM rfqs WHERE deleted_at IS NULL'),
    rfqs_open: c("SELECT COUNT(*) AS c FROM rfqs WHERE status='open' AND deleted_at IS NULL"),
    quotes: c('SELECT COUNT(*) AS c FROM quotes'),
    orders: c('SELECT COUNT(*) AS c FROM orders'),
    shipments_active: c("SELECT COUNT(*) AS c FROM shipments WHERE status NOT IN ('delivered','failed')"),
    users: c('SELECT COUNT(*) AS c FROM users WHERE deleted_at IS NULL'),
    notifications: c('SELECT COUNT(*) AS c FROM notifications'),
    response_rate: c('SELECT COUNT(*) AS c FROM quotes'),
  }});
});
router.get('/admin/audit', authRequired, requirePermission('audit.view'), (req, res) => {
  const { page, limit } = pagination(req);
  const total = query('SELECT COUNT(*) AS c FROM audit_logs')[0].c;
  const rows = query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ? OFFSET ?', [limit, (page - 1) * limit]);
  paged(res, rows, total, page, limit);
});
router.get('/admin/reports/geo', authRequired, requirePermission('reports.view'), (req, res) => {
  const rows = query(`SELECT g.name_ar, g.name_en, COUNT(c.id) AS companies FROM governorates g
    LEFT JOIN companies c ON c.governorate_id=g.id AND c.deleted_at IS NULL GROUP BY g.id ORDER BY companies DESC`);
  res.json({ data: rows });
});
router.get('/admin/reports/sectors', authRequired, requirePermission('reports.view'), (req, res) => {
  const rows = query(`SELECT t.name_ar, t.name_en, COUNT(p.id) AS products FROM taxonomy_nodes t
    LEFT JOIN products p ON p.taxonomy_node_id=t.id AND p.deleted_at IS NULL
    WHERE t.scheme_id=(SELECT id FROM taxonomy_schemes WHERE key='product') AND t.level=1
    GROUP BY t.id ORDER BY products DESC`);
  res.json({ data: rows });
});

// Settings + translations (admin-managed)
router.get('/settings', (req, res) => {
  res.json({ data: query('SELECT key, value FROM settings') });
});
router.patch('/settings', authRequired, requirePermission('settings.manage'), (req, res, next) => {
  try {
    const { key, value } = z.object({ key: z.string().min(1), value: z.string() }).parse(req.body);
    run('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime(\'now\')', [key, value]);
    audit(req.user.id, 'settings.update', 'setting', null, null, { key, value }, req.ip);
    res.json({ data: { key, value } });
  } catch (e) { next(e); }
});
router.get('/translations', (req, res) => {
  const lang = req.query.lang === 'en' ? 'en' : 'ar';
  const rows = query('SELECT namespace, key, ar, en FROM translations');
  const out = {};
  for (const r of rows) { out[r.namespace] = out[r.namespace] || {}; out[r.namespace][r.key] = lang === 'en' ? r.en : r.ar; }
  res.json({ data: out });
});

module.exports = router;
