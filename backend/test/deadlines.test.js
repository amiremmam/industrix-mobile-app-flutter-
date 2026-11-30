'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('deadlines');
// ─────────────────────────────────────────────────────────────────────────────
// Phase 5: deadline sweeps.
//
// The claim being tested is not "a notification was created" but "a sweep run
// twice sends nothing twice". A reminder job that duplicates on every run is worse
// than no reminder job: suppliers mute it, and the buyer loses the deadline.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-deadline-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'd.db');
process.env.JWT_SECRET = 'deadline-secret-0123456789abcdefg';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
delete process.env.DATABASE_URL;
delete process.env.PGLITE;

let server; let base; let db; let deadlines;
const tok = {};
const fx = {};
const HOUR = 60 * 60 * 1000;

async function call(method, p, body, token) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}

function makeCompanyWithOwner(name, type, governorateId, email) {
  const { id: companyId } = db.run(
    'INSERT INTO companies (name_ar, type, governorate_id, commercial_reg, tax_id, address, verification_status, status) VALUES (?,?,?,?,?,?,?,?)',
    [name, type, governorateId, `CR-${name}`, `TX-${name}`, 'Cairo', 'verified', 'active']);
  const { id: userId } = db.run('INSERT INTO users (email, password_hash, full_name) VALUES (?,?,?)',
    [email, 'firebase-managed', `${name} owner`]);
  db.run("INSERT INTO company_members (company_id, user_id, role_in_company) VALUES (?,?,'owner')", [companyId, userId]);
  const token = jwt.sign({ sub: userId, email }, process.env.JWT_SECRET, { expiresIn: '15m' });
  return { companyId: Number(companyId), userId: Number(userId), token };
}

/** An RFQ from the buyer to `recipients`, with a deadline offset from now. */
function makeRfq({ hoursFromNow, recipients, title }) {
  const deadline = new Date(Date.now() + hoursFromNow * HOUR).toISOString();
  const { id: rfqId } = db.run(
    `INSERT INTO rfqs (buyer_company_id, type, title, status, quote_deadline, matching_mode)
     VALUES (?,?,?,'open',?,'manual')`,
    [fx.buyerCompany, 'product', title, deadline]);
  for (const r of recipients) {
    db.run('INSERT INTO rfq_recipients (rfq_id, company_id) VALUES (?,?)', [rfqId, r.companyId]);
  }
  return Number(rfqId);
}

function alertsFor(rfqId) {
  return db.query('SELECT user_id, kind FROM deadline_alerts WHERE rfq_id = ? ORDER BY user_id, kind', [rfqId]);
}

before(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  deadlines = require('../src/deadlines');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  for (const [key, identifier, password] of [
    ['admin', 'admin@industrix.local', 'Admin123!'],
    ['buyer', 'supplier@demo.local', 'Supplier123!'],
  ]) {
    const r = await call('POST', '/auth/login', { identifier, password });
    assert.equal(r.status, 200, `login ${key}: ${JSON.stringify(r.json)}`);
    tok[key] = r.json.data.accessToken;
  }

  const gov = db.get('SELECT id FROM governorates ORDER BY id LIMIT 1');
  fx.gov = Number(gov.id);
  fx.buyerCompany = Number(db.get("SELECT cm.company_id FROM company_members cm JOIN users u ON u.id=cm.user_id WHERE u.email='supplier@demo.local'").company_id);
  fx.a = makeCompanyWithOwner('مورد أ', 'supplier', fx.gov, 'da@vendors.example');
  fx.b = makeCompanyWithOwner('مورد ب', 'supplier', fx.gov, 'db@vendors.example');
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a deadline inside the window alerts each supplier once, and only once', () => {
  const rfqId = makeRfq({ hoursFromNow: 10, recipients: [fx.a, fx.b], title: 'طلب قريب' });

  const first = deadlines.sweepDeadlines();
  assert.equal(first.soon, 2, JSON.stringify(first));
  const after1 = alertsFor(rfqId);
  assert.equal(after1.length, 2, 'one soon alert per addressed supplier');
  assert.ok(after1.every((r) => r.kind === 'deadline_soon'));

  // The whole point of the sweep: a second run must be a no-op.
  const second = deadlines.sweepDeadlines();
  assert.equal(second.soon, 0, JSON.stringify(second));
  assert.equal(alertsFor(rfqId).length, 2, 'no duplicate alert rows');
});

test('a supplier who already quoted is not chased', () => {
  const rfqId = makeRfq({ hoursFromNow: 5, recipients: [fx.a, fx.b], title: 'طلب مع عرض' });
  db.run(`INSERT INTO quotes (rfq_id, supplier_company_id, created_by, status)
          VALUES (?,?,?,'submitted')`, [rfqId, fx.a.companyId, fx.a.userId]);

  const run = deadlines.sweepDeadlines();
  const rows = alertsFor(rfqId);
  assert.equal(rows.length, 1, JSON.stringify(run));
  assert.equal(Number(rows[0].user_id), fx.b.userId);
});

test('a withdrawn quote does not count as having quoted', () => {
  const rfqId = makeRfq({ hoursFromNow: 5, recipients: [fx.a], title: 'طلب مسحوب' });
  db.run(`INSERT INTO quotes (rfq_id, supplier_company_id, created_by, status)
          VALUES (?,?,?,'withdrawn')`, [rfqId, fx.a.companyId, fx.a.userId]);

  deadlines.sweepDeadlines();
  const rows = alertsFor(rfqId);
  assert.equal(rows.length, 1, 'a withdrawn offer still owes a quote');
  assert.equal(rows[0].kind, 'deadline_soon');
});

test('a passed deadline closes rather than warns', () => {
  const rfqId = makeRfq({ hoursFromNow: -2, recipients: [fx.b], title: 'طلب منتهي' });
  deadlines.sweepDeadlines();
  const rows = alertsFor(rfqId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'deadline_closed', 'a passed deadline is not a "soon" alert');
});

test('the alert is In-App only and says so; nothing claims to be delivered by push', () => {
  const rfqId = makeRfq({ hoursFromNow: 6, recipients: [fx.b], title: 'طلب داخلي' });
  deadlines.sweepDeadlines();

  const note = db.get(`SELECT * FROM notifications WHERE ref_kind = 'rfq' AND ref_id = ? AND user_id = ?`,
    [rfqId, fx.b.userId]);
  assert.ok(note, 'the in-app notification exists');
  assert.equal(note.delivery_status, 'delivered', 'in-app delivery is real and is recorded as such');

  // The out-of-band channels must be recorded as unconfigured, never as sent.
  const outbox = db.query('SELECT channel, state FROM notification_outbox WHERE notification_id = ?', [note.id]);
  assert.ok(outbox.length >= 1);
  assert.ok(outbox.every((r) => ['push', 'email'].includes(r.channel)), JSON.stringify(outbox));
  assert.ok(outbox.every((r) => r.state !== 'sent' && r.state !== 'delivered'), JSON.stringify(outbox));
});

test('a muted supplier preference is respected by the sweep', () => {
  const rfqId = makeRfq({ hoursFromNow: 4, recipients: [fx.a], title: 'طلب مكتوم' });
  db.run(`INSERT INTO notification_preferences (user_id, rfqs, orders) VALUES (?,0,1)
          ON CONFLICT (user_id) DO UPDATE SET rfqs = 0`, [fx.a.userId]);

  deadlines.sweepDeadlines();
  assert.equal(alertsFor(rfqId).length, 0, 'someone who muted RFQ alerts is not alerted');
});

test('a closed request is not swept at all', () => {
  const rfqId = makeRfq({ hoursFromNow: -30, recipients: [fx.b], title: 'مغلق' });
  db.run("UPDATE rfqs SET status = 'closed' WHERE id = ?", [rfqId]);
  deadlines.sweepDeadlines();
  assert.equal(alertsFor(rfqId).length, 0, 'a closed request owes nobody a reminder');
});

test('the scheduler endpoint is admin-only and idempotent across calls', async () => {
  makeRfq({ hoursFromNow: 8, recipients: [fx.a], title: 'طلب للمشرف' });

  const anon = await call('POST', '/admin/jobs/deadline-sweep', {});
  assert.equal(anon.status, 401, JSON.stringify(anon.json));

  const supplier = await call('POST', '/admin/jobs/deadline-sweep', {}, fx.a.token);
  assert.equal(supplier.status, 403, JSON.stringify(supplier.json));

  const first = await call('POST', '/admin/jobs/deadline-sweep', {}, tok.admin);
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const second = await call('POST', '/admin/jobs/deadline-sweep', {}, tok.admin);
  assert.equal(second.status, 200, JSON.stringify(second.json));
  assert.equal(second.json.data.soon, 0, 'a repeat call sends nothing new');
});
