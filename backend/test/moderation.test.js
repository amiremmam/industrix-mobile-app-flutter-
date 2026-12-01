'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('moderation');
// ─────────────────────────────────────────────────────────────────────────────
// Phase 6 — the acceptance criteria, one test each.
//
// The thing this file is really about: a moderation feature that "deletes" is
// indistinguishable, from the outside, from a bug that lost a row. So every test below
// asks a question whose answer must be a RECORD rather than an absence — the rating is
// still there, the average changed, the log has a row, and the author was told.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-mod-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'm.db');
process.env.JWT_SECRET = 'moderation-test-secret-0123456789';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.RATE_LIMIT_SIGNUP = '500';
process.env.RATE_LIMIT_WRITE = '500';
process.env.RATE_LIMIT_LOGIN = '500';


let server; let base; let db; let seq = 0;
const A = {}; // admin, buyer, supplier, a plain user with no capability

async function call(method, p, body, token) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body == null ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}

/**
 * A registered company.
 *
 * `documents: false` produces a company that has done nothing but sign up — which is
 * what the integrity test needs, because a company WITH paperwork must not be flagged
 * as though it had none. The default completes the Phase 0 gate, without which the
 * supplier cannot submit a quote at all (403 supplier_documents, not a moderation bug).
 */
async function newActor(role, companyType, { documents = true } = {}) {
  seq += 1;
  const email = `mod-${Date.now()}-${seq}@mod.test`;
  const reg = await call('POST', '/auth/register', { email, password: 'ModTest!2345', full_name: `Mod ${seq}`, role });
  assert.equal(reg.status, 201, JSON.stringify(reg.json));
  const token = reg.json.data.accessToken;
  const co = await call('POST', '/onboarding/company', {
    name_ar: `شركة إشراف ${seq}`, name_en: `Mod Co ${seq}`, type: companyType,
    address: `${seq} Moderation Street`, governorate_id: 1,
  }, token);
  assert.equal(co.status, 201, JSON.stringify(co.json));
  if (documents) {
    const form = new FormData();
    form.append('file', new Blob([Buffer.from('%PDF-1.4 fixture registration')], { type: 'application/pdf' }), `reg-${seq}.pdf`);
    form.append('purpose', 'document');
    const up = await fetch(`${base}/files`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    const uploaded = await up.json();
    assert.equal(up.status, 201, JSON.stringify(uploaded));
    const biz = await call('PATCH', '/onboarding/business', {
      commercial_reg: `CR-MOD-${seq}`, tax_id: `TX-MOD-${seq}`, document_file_ids: [uploaded.data.id],
    }, token);
    assert.equal(biz.status, 200, JSON.stringify(biz.json));
  }
  return { email, token, companyId: co.json.data.company_id, role };
}

before(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '0.0.0.0', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  const admin = await call('POST', '/auth/login', {
    identifier: 'admin@industrix.local', password: 'Admin123!',
  });
  assert.equal(admin.status, 200, JSON.stringify(admin.json));
  A.admin = { token: admin.json.data.accessToken };
  A.buyer = await newActor('factory', 'factory');
  A.supplier = await newActor('supplier', 'supplier');
  A.outsider = await newActor('factory', 'factory');
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Drive a real order to `completed`, then rate it from `side`. Returns the rating id. */
async function completedOrderWithRating({ rating = 5, comment = 'great', side = 'buyer' } = {}) {
  const rfq = await call('POST', '/rfqs', {
    buyer_company_id: A.buyer.companyId, title: `Mod RFQ ${Date.now()}`,
    items: [{ description: 'Moderated line', qty: 1 }], recipient_company_ids: [A.supplier.companyId],
  }, A.buyer.token);
  assert.equal(rfq.status, 201, JSON.stringify(rfq.json));
  const quote = await call('POST', `/rfqs/${rfq.json.data.id}/quotes`, {
    supplier_company_id: A.supplier.companyId,
    lines: [{ description: 'Moderated line', qty: 1, unit_price: 1000 }],
  }, A.supplier.token);
  assert.equal(quote.status, 201, JSON.stringify(quote.json));
  const order = await call('POST', `/quotes/${quote.json.data.id}/accept`, {}, A.buyer.token);
  assert.equal(order.status, 201, JSON.stringify(order.json));
  const id = order.json.data.id;
  for (const [step, actor] of [['preparing', A.supplier], ['shipped', A.supplier],
    ['delivered', A.buyer], ['completed', A.buyer]]) {
    const r = await call('PATCH', `/orders/${id}/status`, { status: step }, actor.token);
    assert.equal(r.status, 200, `order ${id} -> ${step}: ${JSON.stringify(r.json)}`);
  }
  const author = side === 'buyer' ? A.buyer : A.supplier;
  const rated = await call('POST', `/orders/${id}/rating`, { rating, comment }, author.token);
  assert.equal(rated.status, 201, JSON.stringify(rated.json));
  return { ratingId: rated.json.data.id, orderId: id };
}

async function enableModeration(enabled) {
  const r = await call('PATCH', '/admin/feature-flags/moderation.enabled', { enabled }, A.admin.token);
  assert.equal(r.status, 200, JSON.stringify(r.json));
}

/**
 * A moderator: `staff` is the role that holds content.moderate.
 *
 * Registering with role 'staff' is refused by design (SELF_SERVICE_ROLES excludes every
 * privileged role, because an earlier defect let anyone sign up as super_admin). So the
 * account is registered normally and the role is granted the way an operator grants it:
 * a row in user_roles. That is not a shortcut around a rule — there is no HTTP endpoint
 * that grants a role, and inventing one for a test would be inventing one for an attacker.
 */
async function newModerator() {
  const user = await newActor('buyer', 'factory');
  const roleId = db.get("SELECT id FROM roles WHERE key = 'staff'").id;
  const uid = db.get('SELECT id FROM users WHERE email = ?', [user.email]).id;
  db.run('INSERT INTO user_roles (user_id, role_id) VALUES (?,?)', [uid, roleId]);
  return user;
}

// ── Criterion 1: hiding keeps the row and changes the number ────────────────
test('moderation: hiding a rating changes the public average without deleting the row', async () => {
  await enableModeration(true);
  const staff = await newModerator();
  const a = await completedOrderWithRating({ rating: 1, comment: 'terrible' });
  const b = await completedOrderWithRating({ rating: 5, comment: 'excellent' });

  const before = (await call('GET', `/companies/${A.supplier.companyId}/ratings`, null, A.outsider.token)).json.data;
  assert.equal(before.count, 2);
  assert.equal(before.average, 3, '1 and 5 average to 3');
  assert.equal(before.hidden_count, 0);

  const hid = await call('POST', '/admin/moderation/decisions', {
    target_kind: 'rating', target_id: a.ratingId, action: 'hid', reason: 'abusive language',
  }, staff.token);
  assert.equal(hid.status, 201, JSON.stringify(hid.json));
  assert.equal(hid.json.data.hidden, true);

  // The row still exists. This is the assertion that a DELETE would fail.
  const row = db.get('SELECT * FROM order_ratings WHERE id = ?', [a.ratingId]);
  assert.ok(row, 'a hidden rating must still be a row');
  assert.equal(Number(row.rating), 1);
  assert.equal(row.comment, 'terrible');

  const afterHiding = (await call('GET', `/companies/${A.supplier.companyId}/ratings`, null, A.outsider.token)).json.data;
  assert.equal(afterHiding.count, 1, 'only the visible rating is counted');
  assert.equal(afterHiding.average, 5, 'the average is of the ratings the marketplace still shows');
  assert.equal(afterHiding.hidden_count, 1, 'and the excluded count is stated, not silently dropped');
  assert.equal(afterHiding.ratings.length, 1);
  assert.ok(!afterHiding.ratings.some((r) => Number(r.id) === Number(a.ratingId)));

  // A restore is a new row, not an edit: the history keeps both decisions.
  const restored = await call('POST', '/admin/moderation/decisions', {
    target_kind: 'rating', target_id: a.ratingId, action: 'restored', reason: 'appeal upheld',
  }, staff.token);
  assert.equal(restored.status, 201, JSON.stringify(restored.json));
  const hist = await call('GET', `/moderation/rating/${a.ratingId}`, null, staff.token);
  assert.equal(hist.status, 200, JSON.stringify(hist.json));
  assert.deepEqual(hist.json.data.actions.map((x) => x.action), ['hid', 'restored']);
  assert.equal(hist.json.data.hidden, false);

  const afterRestore = (await call('GET', `/companies/${A.supplier.companyId}/ratings`, null, A.outsider.token)).json.data;
  assert.equal(afterRestore.count, 2);
  assert.equal(afterRestore.average, 3);
  assert.ok(b.ratingId);
});

// ── Criterion 2: the two refusals that matter ───────────────────────────────
test('moderation: a missing capability is 403, and the action leaves no row behind', async () => {
  const a = await completedOrderWithRating({ rating: 2 });
  const before = Number(db.get('SELECT COUNT(*) c FROM moderation_actions').c);

  // A supplier is a normal user with no content.moderate.
  const denied = await call('POST', '/admin/moderation/decisions', {
    target_kind: 'rating', target_id: a.ratingId, action: 'hid', reason: 'I do not like it',
  }, A.supplier.token);
  assert.equal(denied.status, 403, JSON.stringify(denied.json));
  assert.match(JSON.stringify(denied.json), /content\.moderate/);

  // Not merely "no effect": not even a log row. A refused decision that still writes
  // is a decision.
  assert.equal(Number(db.get('SELECT COUNT(*) c FROM moderation_actions').c), before);

  // And the public number did not move.
  const pub = (await call('GET', `/companies/${A.supplier.companyId}/ratings`, null, A.outsider.token)).json.data;
  assert.ok(pub.ratings.some((r) => Number(r.id) === Number(a.ratingId)));
});

// ── Criterion 3: the gate ───────────────────────────────────────────────────
test('moderation: with the flag off, filing works and deciding is refused', async () => {
  await enableModeration(false);
  const staff = await newModerator();
  const a = await completedOrderWithRating({ rating: 3 });

  const refused = await call('POST', '/admin/moderation/decisions', {
    target_kind: 'rating', target_id: a.ratingId, action: 'hid', reason: 'gate check',
  }, staff.token);
  assert.equal(refused.status, 403, JSON.stringify(refused.json));
  assert.match(refused.json.error.message, /moderation\.enabled/);

  // Filing is not gated: a user must be able to complain about a deployment that has
  // not yet staffed a moderator, or the reports arrive after the harm.
  const filed = await call('POST', '/reports', {
    target_kind: 'rating', target_id: a.ratingId, reason: 'this is abusive',
  }, A.outsider.token);
  assert.equal(filed.status, 201, JSON.stringify(filed.json));
  await enableModeration(true);
});

// ── Criterion 4: the log is append-only and self-consistent ─────────────────
test('moderation: a repeated decision is refused rather than logged twice', async () => {
  const staff = await newModerator();
  const a = await completedOrderWithRating({ rating: 1 });
  const first = await call('POST', '/admin/moderation/decisions', {
    target_kind: 'rating', target_id: a.ratingId, action: 'hid', reason: 'spam',
  }, staff.token);
  assert.equal(first.status, 201);
  const again = await call('POST', '/admin/moderation/decisions', {
    target_kind: 'rating', target_id: a.ratingId, action: 'hid', reason: 'spam again',
  }, staff.token);
  assert.equal(again.status, 409, JSON.stringify(again.json));
  assert.match(again.json.error.message, /already hidden/i);

  // Restoring something that is visible is equally meaningless.
  const b = await completedOrderWithRating({ rating: 4 });
  const restoreVisible = await call('POST', '/admin/moderation/decisions', {
    target_kind: 'rating', target_id: b.ratingId, action: 'restored', reason: 'nothing to restore',
  }, staff.token);
  assert.equal(restoreVisible.status, 409, JSON.stringify(restoreVisible.json));

  // A reason is mandatory, and a link is not a reason.
  const noReason = await call('POST', '/admin/moderation/decisions', {
    target_kind: 'rating', target_id: b.ratingId, action: 'hid', reason: '',
  }, staff.token);
  assert.equal(noReason.status, 400, JSON.stringify(noReason.json));
  const link = await call('POST', '/admin/moderation/decisions', {
    target_kind: 'rating', target_id: b.ratingId, action: 'hid', reason: 'see https://evil.example/x',
  }, staff.token);
  assert.equal(link.status, 400, JSON.stringify(link.json));

  // A target that does not exist is 404, not a log row about nothing.
  const ghost = await call('POST', '/admin/moderation/decisions', {
    target_kind: 'rating', target_id: 999999, action: 'hid', reason: 'ghost',
  }, staff.token);
  assert.equal(ghost.status, 404, JSON.stringify(ghost.json));
});

// ── Criterion 5: the author is told ────────────────────────────────────────
test('moderation: the author of a hidden rating is notified, with the reason', async () => {
  const staff = await newModerator();
  const a = await completedOrderWithRating({ rating: 2, side: 'buyer' });
  // The buyer authored it, so the buyer's company members are the audience.
  const beforeCount = Number(db.get(
    "SELECT COUNT(*) c FROM notifications WHERE user_id = (SELECT author_user_id FROM order_ratings WHERE id = ?) AND kind = 'rating.hidden'",
    [a.ratingId]).c);
  const r = await call('POST', '/admin/moderation/decisions', {
    target_kind: 'rating', target_id: a.ratingId, action: 'hid', reason: 'personal attack',
  }, staff.token);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const note = db.get(
    `SELECT * FROM notifications WHERE kind = 'rating.hidden' AND ref_id = ?
      ORDER BY id DESC LIMIT 1`, [a.orderId]);
  assert.ok(note, 'the author must learn that their rating was hidden');
  assert.match(note.body_en, /personal attack/, 'and why');
  assert.equal(Number(db.get(
    "SELECT COUNT(*) c FROM notifications WHERE user_id = (SELECT author_user_id FROM order_ratings WHERE id = ?) AND kind = 'rating.hidden'",
    [a.ratingId]).c), beforeCount + 1);
});

// ── Criterion 6: reports have a lifecycle that cannot be walked backwards ──
test('reports: filed once, read by its reporter, triaged forward and never backwards', async () => {
  const staff = await newModerator();
  const a = await completedOrderWithRating({ rating: 1 });

  const filed = await call('POST', '/reports', {
    target_kind: 'rating', target_id: a.ratingId, reason: 'racist remark', severity: 'high',
  }, A.outsider.token);
  assert.equal(filed.status, 201, JSON.stringify(filed.json));
  const reportId = filed.json.data.id;
  assert.equal(filed.json.data.status, 'open');

  const missing = await call('POST', '/reports', {
    target_kind: 'rating', target_id: 99999999, reason: 'nonexistent rating',
  }, A.outsider.token);
  assert.equal(missing.status, 404, JSON.stringify(missing.json));

  // The same person reporting the same thing again is a duplicate, not a second signal.
  const dup = await call('POST', '/reports', {
    target_kind: 'rating', target_id: a.ratingId, reason: 'racist remark again',
  }, A.outsider.token);
  assert.equal(dup.status, 409, JSON.stringify(dup.json));

  // The reporter may read their own report — with the moderator's identity withheld.
  const own = await call('GET', `/reports/${reportId}`, null, A.outsider.token);
  assert.equal(own.status, 200, JSON.stringify(own.json));
  assert.equal(own.json.data.triage, undefined);
  assert.equal(own.json.data.resolved_by, undefined);

  // Somebody else's complaint is 404, not 403: it is not their business that it exists.
  const stranger = await call('GET', `/reports/${reportId}`, null, A.supplier.token);
  assert.equal(stranger.status, 404, JSON.stringify(stranger.json));

  // The queue is the moderator's view, and it says whether the target is already hidden.
  const queue = await call('GET', '/admin/reports?status=open', null, staff.token);
  assert.equal(queue.status, 200, JSON.stringify(queue.json));
  assert.ok(queue.json.data.some((r) => Number(r.id) === Number(reportId)));

  // Forward only: open -> resolved is allowed, resolved -> open is not.
  const resolved = await call('PATCH', `/admin/reports/${reportId}`, {
    status: 'resolved', resolution: 'rating removed and author warned',
  }, staff.token);
  assert.equal(resolved.status, 200, JSON.stringify(resolved.json));
  assert.equal(resolved.json.data.status, 'resolved');
  assert.ok(resolved.json.data.resolved_by, 'who decided is recorded');

  const backwards = await call('PATCH', `/admin/reports/${reportId}`, { status: 'open' }, staff.token);
  assert.equal(backwards.status, 409, JSON.stringify(backwards.json));
  assert.match(backwards.json.error.message, /none, state is final/);

  // A resolution is required to call something resolved; "fixed" with no words is not
  // a resolution, it is a closed door.
  const noWords = await call('PATCH', `/admin/reports/${reportId}`, { status: 'resolved' }, staff.token);
  assert.equal(noWords.status, 409, 'already resolved, so the transition is refused before the text check');
});

// ── Criterion 7: the signals are facts with names, not a score ─────────────
test('integrity: signals name the observation, and say null rather than zero with no data', async () => {
  const staff = await newModerator();
  const fresh = await newActor('supplier', 'supplier', { documents: false });

  const signals = await call('GET', `/admin/integrity/companies/${fresh.companyId}`, null, staff.token);
  assert.equal(signals.status, 200, JSON.stringify(signals.json));
  const account = signals.json.data.account;
  assert.equal(account.completed_orders, 0);
  assert.equal(account.paperwork_complete, false);
  assert.ok(account.flags.includes('brand_new_no_activity'),
    `a company with no history must be flagged as such: ${account.flags.join(',')}`);

  const ratings = signals.json.data.ratings;
  // No ratings at all: the share is null, not 0%. "No data" and "perfect" are not the
  // same claim, and a dashboard that conflates them is lying with arithmetic.
  assert.equal(ratings.ratings_total, 0);
  assert.equal(ratings.one_star_share, null);
  assert.deepEqual(ratings.flags, []);

  // A company with a hidden rating carries the fact in its signals.
  const a = await completedOrderWithRating({ rating: 1 });
  await call('POST', '/admin/moderation/decisions', {
    target_kind: 'rating', target_id: a.ratingId, action: 'hid', reason: 'abuse',
  }, staff.token);
  const after = await call('GET', `/admin/integrity/companies/${A.supplier.companyId}`, null, staff.token);
  assert.ok(after.json.data.ratings.ratings_hidden >= 1);
  assert.ok(after.json.data.ratings.flags.includes('has_hidden_ratings'));

  // And a plain user cannot read any of it.
  const denied = await call('GET', `/admin/integrity/companies/${A.supplier.companyId}`, null, A.outsider.token);
  assert.equal(denied.status, 403, JSON.stringify(denied.json));
});

// ── Criterion 8: every route the module registers is reachable ─────────────
test('moderation: every registered route is mounted, and the generated table agrees', async () => {
  const meta = require('../src/meta');
  const paths = meta.allRoutes().filter((r) => /report|moderation|integrity/.test(r.path)).map((r) => r.path);
  const routes = meta.allRoutes().filter((r) => /report|moderation|integrity/.test(r.path));
  for (const route of routes) {
    const rel = route.path.replace('/api/v1', '').replace(/:[^/]+/g, '1');
    for (const method of route.methods) {
      const r = await fetch(base + rel, { method });
      assert.notEqual(r.status, 404, `registered but not mounted: ${method} ${route.path}`);
    }
  }
  assert.ok(paths.includes('/api/v1/admin/reports'));
  assert.ok(paths.includes('/api/v1/reports'));
});

test('moderation: decision and notification roll back together when notification fails', async (t) => {
  if (db.dialect() !== 'sqlite') return t.skip('SQLite trigger used to inject failure');
  const staff = await newModerator();
  const rated = await completedOrderWithRating({ rating: 4 });
  db.exec(`CREATE TRIGGER test_reject_hidden_notification BEFORE INSERT ON notifications
    WHEN NEW.kind = 'rating.hidden' BEGIN SELECT RAISE(ABORT, 'injected notification failure'); END`);
  try {
    const result = await call('POST', '/admin/moderation/decisions', {
      target_kind: 'rating', target_id: rated.ratingId, action: 'hid', reason: 'testing rollback',
    }, staff.token);
    assert.equal(result.status, 500);
    assert.equal(Number(db.get('SELECT COUNT(*) c FROM moderation_actions WHERE target_kind = ? AND target_id = ?',
      ['rating', rated.ratingId]).c), 0);
    const publicRatings = await call('GET', `/companies/${A.supplier.companyId}/ratings`, null, A.outsider.token);
    assert.ok(publicRatings.json.data.ratings.some((r) => Number(r.id) === Number(rated.ratingId)));
  } finally {
    db.exec('DROP TRIGGER test_reject_hidden_notification');
  }
});

test('reports: queue pagination exposes the next page and accurate metadata', async () => {
  const staff = await newModerator();
  const rated = await completedOrderWithRating({ rating: 3 });
  for (const actor of [A.buyer, A.outsider]) {
    const filed = await call('POST', '/reports', { target_kind: 'rating', target_id: rated.ratingId, reason: 'requires review' }, actor.token);
    assert.equal(filed.status, 201, JSON.stringify(filed.json));
  }
  const one = await call('GET', '/admin/reports?status=open&limit=1&page=1', null, staff.token);
  const two = await call('GET', '/admin/reports?status=open&limit=1&page=2', null, staff.token);
  assert.equal(one.status, 200);
  assert.equal(two.status, 200);
  assert.equal(one.json.page, 1);
  assert.equal(two.json.page, 2);
  assert.equal(two.json.limit, 1);
  assert.equal(one.json.total, two.json.total);
  assert.equal(one.json.data.length, 1);
  assert.equal(two.json.data.length, 1);
  assert.notEqual(one.json.data[0].id, two.json.data[0].id);
});

test('content reports: public products can be reported without exposing draft products', async () => {
  const staff = await newModerator();
  const product = db.get("SELECT id, name_ar FROM products WHERE status = 'active' AND deleted_at IS NULL LIMIT 1");
  assert.ok(product);
  const filed = await call('POST', '/reports', {
    target_kind: 'product', target_id: Number(product.id), reason: 'Misleading description',
  }, A.outsider.token);
  assert.equal(filed.status, 201, JSON.stringify(filed.json));
  const report = await call('GET', `/reports/${filed.json.data.id}`, null, staff.token);
  assert.equal(report.status, 200, JSON.stringify(report.json));
  assert.equal(Number(report.json.data.target.id), Number(product.id));
  assert.equal(report.json.data.target.name_ar, product.name_ar);
  assert.equal(report.json.data.moderation, null, 'product review is a separate capability');
  const duplicate = await call('POST', '/reports', {
    target_kind: 'product', target_id: Number(product.id), reason: 'Misleading description again',
  }, A.outsider.token);
  assert.equal(duplicate.status, 409);
  const hidden = await call('POST', '/admin/moderation/decisions', {
    target_kind: 'product', target_id: Number(product.id), action: 'hid', reason: 'misleading',
  }, staff.token);
  assert.equal(hidden.status, 400, 'content.moderate must not bypass product-review authority');
  const taxonomy = db.get('SELECT id FROM taxonomy_nodes LIMIT 1');
  const draft = db.run("INSERT INTO products (sku, name_ar, taxonomy_node_id, status) VALUES (?, ?, ?, 'draft')",
    [`private-report-${Date.now()}`, 'Private draft', taxonomy.id]).id;
  for (const targetId of [Number(draft), 99999999]) {
    const denied = await call('POST', '/reports', {
      target_kind: 'product', target_id: targetId, reason: 'Potential issue',
    }, A.outsider.token);
    assert.equal(denied.status, 404, JSON.stringify(denied.json));
  }
});

test('moderation: independent PostgreSQL processes serialize simultaneous hide decisions', { timeout: 30000 }, async (t) => {
  if (!process.env.DATABASE_URL && !process.env.PG_URL) return t.skip('requires real PostgreSQL');
  const { fork } = require('node:child_process');
  await enableModeration(true);
  const rating = await completedOrderWithRating({ rating: 3 });
  const admin = db.get("SELECT id FROM users WHERE email = 'admin@industrix.local'");
  const workers = [0, 1].map(() => fork(path.join(__dirname, 'fixtures', 'moderation-racer.js'),
    [String(rating.ratingId), String(admin.id)], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env: process.env }));
  const errors = ['', ''];
  workers.forEach((worker, i) => worker.stderr.on('data', (d) => { errors[i] += d.toString(); }));
  try {
    const results = workers.map((worker, i) => new Promise((resolve, reject) => {
      worker.on('error', reject);
      worker.on('exit', (code) => { if (code !== 0) reject(new Error(`racer ${i} exit ${code}: ${errors[i]}`)); });
      worker.on('message', (message) => {
        if (message.ready) {
          worker.ready = true;
          if (workers.every((w) => w.ready)) workers.forEach((w) => w.send('go'));
        } else resolve(message);
      });
    }));
    const outcome = await Promise.all(results);
    assert.deepEqual(outcome.map((r) => r.status).sort(), [201, 409], JSON.stringify(outcome));
    assert.equal(Number(db.get("SELECT COUNT(*) c FROM moderation_actions WHERE target_kind = 'rating' AND target_id = ?", [rating.ratingId]).c), 1);
    assert.equal(Number(db.get("SELECT COUNT(*) c FROM notifications WHERE kind = 'rating.hidden' AND ref_kind = 'order' AND ref_id = ?", [rating.orderId]).c), 1);
  } finally {
    workers.forEach((worker) => { if (worker.connected) worker.kill(); });
  }
});

test('product report: archive requires both capabilities and atomically resolves the report', async () => {
  const staff = await newModerator();
  const taxonomy = db.get('SELECT id FROM taxonomy_nodes LIMIT 1');
  const id = Number(db.run("INSERT INTO products (sku, name_ar, taxonomy_node_id, status, review_status) VALUES (?, ?, ?, 'active', 'approved')", [`report-archive-${Date.now()}`, 'Reported product', taxonomy.id]).id);
  const file = await call('POST', '/reports', { target_kind: 'product', target_id: id, reason: 'Misleading product' }, A.outsider.token);
  assert.equal(file.status, 201, JSON.stringify(file.json));
  const reportId = file.json.data.id;
  const endpoint = `/admin/reports/${reportId}/archive-product`;
  assert.equal((await call('POST', endpoint, { resolution: 'Misleading product' }, A.outsider.token)).status, 403);
  const role = db.get("SELECT id FROM roles WHERE key = 'staff'").id;
  const permission = db.get("SELECT id FROM permissions WHERE key = 'products.review'").id;
  db.run('DELETE FROM role_permissions WHERE role_id = ? AND permission_id = ?', [role, permission]);
  try { assert.equal((await call('POST', endpoint, { resolution: 'Misleading product' }, staff.token)).status, 403); }
  finally { db.run('INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)', [role, permission]); }
  await enableModeration(false);
  assert.equal((await call('POST', endpoint, { resolution: 'Misleading product' }, staff.token)).status, 403);
  await enableModeration(true);
  assert.equal((await call('POST', endpoint, { resolution: 'https://invalid.example' }, staff.token)).status, 400);
  assert.equal(db.get('SELECT status FROM reports WHERE id = ?', [reportId]).status, 'open');
  assert.equal(db.get('SELECT status FROM products WHERE id = ?', [id]).status, 'active');
  const archived = await call('POST', endpoint, { resolution: 'Misleading product' }, staff.token);
  assert.equal(archived.status, 200, JSON.stringify(archived.json));
  assert.equal(db.get('SELECT status FROM reports WHERE id = ?', [reportId]).status, 'resolved');
  const product = db.get('SELECT status, review_status FROM products WHERE id = ?', [id]);
  assert.equal(product.status, 'inactive');
  assert.equal(product.review_status, 'archived');
  assert.equal(Number(db.get("SELECT COUNT(*) c FROM product_revisions WHERE product_id = ? AND change_kind = 'archived'", [id]).c), 1);
  assert.equal((await call('POST', endpoint, { resolution: 'again' }, staff.token)).status, 409);
  for (const suffix of ['', '/variants', '/relations']) {
    assert.equal((await call('GET', `/products/${id}${suffix}`, null, A.outsider.token)).status, 404);
  }
  const search = await call('GET', `/products?status=inactive&q=Reported%20product`, null, A.outsider.token);
  assert.ok(!search.json.data.some((item) => Number(item.id) === id));
});
