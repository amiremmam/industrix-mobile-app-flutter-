'use strict';
const express = require('express');
const { z, pagination, paged } = require('../validation');
const { get, run, query } = require('../db');
const { authRequired, requirePermission } = require('../auth');
const { notFound, badRequest } = require('../errors');
const { audit } = require('../audit');
const deadlines = require('../deadlines');
const flags = require('../flags');
const notificationsMod = require('../notifications');
const disclosure = require('../disclosure');
const { upload, storeFile, filePath, getFileOr404, signedUrlFor, readAuthorised, storageStatus } = require('../files');

const router = express.Router();

// Files (validated upload; storage abstraction in files.js)
// Upload: validated by content, stored in a private bucket. Returns metadata plus
// a short-lived access URL (never a permanent public link).
router.post('/files', authRequired, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: { code: 'NO_FILE', message: 'file field required' } });
    const purpose = ['document', 'avatar'].includes(req.body.purpose) ? req.body.purpose : 'document';
    const row = await storeFile(req.file, req.user.id, {
      kind: req.body.kind || 'attachment',
      purpose,
      entity: req.body.entity_kind && req.body.entity_id
        ? { kind: req.body.entity_kind, id: Number(req.body.entity_id) } : null,
    });
    const signed = await signedUrlFor(req.user, row);
    res.status(201).json({
      data: {
        id: row.id, original_name: row.original_name, mime_type: row.mime_type,
        size_bytes: row.size_bytes, url: signed.url, expiresIn: signed.expiresIn,
      },
    });
  } catch (e) { next(e); }
});

// Metadata + a fresh signed URL. Authorisation is per file, not merely "logged in".
router.get('/files/:id', authRequired, async (req, res, next) => {
  try {
    const row = getFileOr404(req.params.id);
    const signed = await signedUrlFor(req.user, row);
    res.json({
      data: {
        id: row.id, original_name: row.original_name, mime_type: row.mime_type,
        size_bytes: row.size_bytes, url: signed.url, expiresIn: signed.expiresIn,
      },
    });
  } catch (e) { next(e); }
});

// Local development only: stream the bytes after the same authorisation check.
// In production the client follows the signed bucket URL instead.
router.get('/files/:id/content', authRequired, async (req, res, next) => {
  try {
    const row = getFileOr404(req.params.id);
    const buffer = await readAuthorised(req.user, row);
    res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(row.original_name || 'file')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  } catch (e) { next(e); }
});

router.get('/storage/status', authRequired, (req, res) => res.json({ data: storageStatus() }));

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
    run('UPDATE users SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [status, req.params.id]);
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
    run('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP', [key, value]);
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

// ── Feature flags ──────────────────────────────────────────────────────────
// Readable by anyone with reports.view so the UI can hide features that are off;
// writable only by settings.manage. An unknown key is a 400, not a silent insert:
// a flag that nothing reads would be a switch that does nothing.
router.get('/admin/feature-flags', authRequired, requirePermission('reports.view'), (req, res) => {
  res.json({ data: flags.list(), limits: flags.LIMITS });
});

router.patch('/admin/feature-flags/:key', authRequired, requirePermission('settings.manage'), (req, res, next) => {
  try {
    const key = req.params.key;
    if (!flags.isKnown(key)) {
      return next(badRequest(`Unknown feature flag: ${key}`, { known: Object.keys(flags.DEFAULTS) }));
    }
    const enabled = Boolean(req.body && req.body.enabled);
    const before = flags.list().find((f) => f.key === key);
    run(`INSERT INTO feature_flags (key, enabled, description, updated_by, updated_at)
         VALUES (?,?,?,?,CURRENT_TIMESTAMP)
         ON CONFLICT (key) DO UPDATE SET enabled = excluded.enabled,
           updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [key, enabled ? 1 : 0, flags.DEFAULTS[key].description, req.user.id]);
    audit(req.user.id, 'feature_flag.update', 'feature_flag', null,
      { enabled: before.enabled }, { enabled }, req.ip);
    res.json({ data: flags.list().find((f) => f.key === key) });
  } catch (e) { next(e); }
});

// ── Notification audit and the provider queue ──────────────────────────────
// Push and email have no provider in this build. That is not hidden: the queue
// view exists precisely so an operator can see every intent that is waiting on a
// provider, with the reason, rather than assuming delivery happened.
router.get('/admin/notifications', authRequired, requirePermission('reports.view'), (req, res) => {
  const { page, limit } = pagination(req);
  const channel = req.query.channel;
  const state = req.query.state;
  const where = [];
  const params = [];
  if (channel) { where.push('o.channel = ?'); params.push(channel); }
  if (state) { where.push('o.state = ?'); params.push(state); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = query(`SELECT COUNT(*) AS c FROM notification_outbox o ${clause}`, params)[0].c;
  const rows = query(
    `SELECT o.*, n.kind, n.title_ar, n.user_id, n.created_at AS notified_at
       FROM notification_outbox o JOIN notifications n ON n.id = o.notification_id
       ${clause} ORDER BY o.id DESC LIMIT ? OFFSET ?`,
    [...params, limit, (page - 1) * limit]);
  // The counts are what make this an operations view: how much is stuck, by channel.
  const byChannel = query(`SELECT channel, state, COUNT(*) AS c FROM notification_outbox GROUP BY channel, state`);
  paged(res, rows, total, page, limit, { by_channel: byChannel });
});

// Separate endpoint for the stuck subset, so "failed queue" is one call, not a filter
// an operator has to remember to apply.
router.get('/admin/notifications/failed', authRequired, requirePermission('reports.view'), (req, res) => {
  const rows = query(
    `SELECT o.*, n.kind, n.title_ar, n.user_id
       FROM notification_outbox o JOIN notifications n ON n.id = o.notification_id
      WHERE o.state IN ('failed','pending_provider') ORDER BY o.id DESC LIMIT 200`);
  const pendingByChannel = query(
    `SELECT channel, COUNT(*) AS c FROM notification_outbox WHERE state = 'pending_provider' GROUP BY channel`);
  // Derived from CHANNEL CONFIGURATION, not from the rows. `[].every(...)` is
  // vacuously true, so an empty queue used to report provider_configured: true —
  // i.e. "delivery works" precisely when nothing had been sent yet.
  const channels = notificationsMod.outboundChannels();
  res.json({
    data: rows,
    summary: {
      provider_configured: channels.every((c) => c.configured),
      channels,
      pending_by_channel: pendingByChannel,
    },
  });
});

// ── Disclosure limits: who is pushing, and where the caps are ──────────────
// This is the operator's view of the anti-harvesting layer. It deliberately shows
// HASHED identities only: an operator needs to correlate and act, not to learn where
// a visitor lives. The refusal count is the useful signal, and it is per bucket.
router.get('/admin/disclosure', authRequired, requirePermission('reports.view'), (req, res) => {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
  const refusals = query(
    `SELECT bucket, COUNT(*) AS refusals, COUNT(DISTINCT COALESCE(CAST(user_id AS TEXT), ip_hash)) AS viewers
       FROM disclosure_events WHERE created_at >= ? GROUP BY bucket ORDER BY refusals DESC`, [since]);
  const topViewers = query(
    `SELECT COALESCE(CAST(user_id AS TEXT), ip_hash) AS viewer, bucket, COUNT(*) AS refusals
       FROM disclosure_events WHERE created_at >= ?
      GROUP BY viewer, bucket ORDER BY refusals DESC LIMIT 20`, [since]);
  const live = query(
    `SELECT bucket, SUM(used) AS used_now, COUNT(*) AS viewers
       FROM disclosure_budgets WHERE window_start = ? GROUP BY bucket`,
    [new Date(Math.floor(Date.now() / 60000) * 60000).toISOString().replace('T', ' ').slice(0, 19)]);
  res.json({
    data: {
      buckets: Object.entries(disclosure.BUCKETS).map(([key, b]) => ({
        bucket: key, limit: b.limit, window_ms: b.windowMs, description: b.description,
        refusals_24h: Number((refusals.find((r) => r.bucket === key) || {}).refusals || 0),
        viewers_refused_24h: Number((refusals.find((r) => r.bucket === key) || {}).viewers || 0),
      })),
      max_offset_rows: disclosure.MAX_OFFSET_ROWS,
      top_refused_viewers: topViewers,
      live_windows: live,
      // Stated so nobody mistakes the hashes for identities.
      identity_note: 'Viewers are a user id or a salted hash of the address. Raw addresses are never stored.',
    },
  });
});

// ── Expensive-operation usage ──────────────────────────────────────────────
router.get('/admin/operations', authRequired, requirePermission('reports.view'), (req, res) => {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
  res.json({
    data: {
      limits: flags.LIMITS,
      last_24h: query(
        `SELECT operation, COUNT(*) AS c FROM operation_runs WHERE ran_at >= ? GROUP BY operation`,
        [since]),
      recent: query(
        `SELECT operation, user_id, detail, ran_at FROM operation_runs ORDER BY id DESC LIMIT 50`),
    },
  });
});

// ── Scheduled work ─────────────────────────────────────────────────────────
// Cloud Run has no long-lived scheduler: an instance that slept overnight must not
// be expected to fire a timer. So the sweep is an endpoint a Cloud Scheduler job
// calls (with a super_admin service account), and it is safe to call at any
// frequency because deadline_alerts is unique per (rfq, user, kind).
router.post('/admin/jobs/deadline-sweep', authRequired, requirePermission('settings.manage'), (req, res, next) => {
  try {
    const now = req.body && req.body.now ? Date.parse(req.body.now) : Date.now();
    const result = deadlines.sweepDeadlines({ now: Number.isNaN(now) ? Date.now() : now });
    audit(req.user.id, 'job.deadline_sweep', 'rfq', null, null, result, req.ip);
    res.json({ data: { ...result, ranAt: new Date().toISOString() } });
  } catch (e) { next(e); }
});

module.exports = router;
