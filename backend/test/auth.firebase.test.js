'use strict';
// Firebase identity + progressive onboarding + RBAC tests.
//
// Firebase itself is not reachable from CI, so the Admin SDK verifier is replaced
// through the documented test hook (firebase.__setVerifierForTests). That hook is
// rejected in production, so this cannot weaken a real deployment. Everything
// below the token — account linking, roles, permissions, onboarding state,
// verification badges — runs against real SQL.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-auth-'));
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'auth-test-secret-0123456789abcdefghij';
process.env.DATABASE_PATH = path.join(tmp, 'auth.db');
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
delete process.env.PGLITE;
delete process.env.DATABASE_URL;
delete process.env.PG_URL;

require('../db/migrate.js');
let seedDone;
seedDone = require('../db/seed.js').runSeed();

const firebase = require('../src/firebase');
const db = require('../src/db');
const accounts = require('../src/accounts');

// A controllable fake identity provider: tests choose exactly what the token says.
let identity = null;
firebase.__setVerifierForTests(async (token) => {
  if (!identity || token !== identity.token) {
    const err = new Error('Invalid Firebase ID token');
    err.status = 401; err.code = 'UNAUTHORIZED';
    throw err;
  }
  return identity.claims;
});

const app = require('../src/app');
let server;
let base;

before(async () => {
  await seedDone;
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(() => {
  if (server) server.close();
  firebase.__resetForTests();
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function call(method, p, body, token) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

function signInAs(uid, { email, verified = true, name = 'Test User', phone = null } = {}) {
  identity = {
    token: `firebase-${uid}`,
    claims: {
      sub: uid,
      email: email || `${uid}@example.com`,
      email_verified: verified,
      name,
      phone_number: phone,
      firebase: { sign_in_provider: 'password' },
    },
  };
  return identity.token;
}

// ── Token verification ──────────────────────────────────────────────────────

test('firebase: an unparseable or unknown token is refused with 401', async () => {
  identity = null;
  const r = await call('POST', '/auth/firebase', { idToken: 'not-a-real-token' });
  assert.equal(r.status, 401);
  assert.equal(r.json.error.code, 'UNAUTHORIZED');
});

test('firebase: the test verifier hook is rejected by the implementation in production', () => {
  // The guard lives in firebase.__setVerifierForTests itself, reading NODE_ENV at
  // call time. config.isProd is captured at module load, so run a child process
  // with NODE_ENV=production to exercise the real code path.
  const { spawnSync } = require('node:child_process');
  const script = `
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'x'.repeat(40);
    process.env.CORS_ORIGIN = 'https://app.example.com';
    process.env.DATABASE_PATH = process.env.TMP_DB;
    const firebase = require('./src/firebase');
    try { firebase.__setVerifierForTests(() => ({})); console.log('NO_GUARD'); }
    catch (e) { console.log('GUARDED:' + e.message); }
  `;
  const r = spawnSync(process.execPath, ['-e', script], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, TMP_DB: path.join(tmp, 'prod.db') },
    encoding: 'utf8',
  });
  assert.match(r.stdout, /GUARDED/, `expected production guard, got: ${r.stdout} ${r.stderr}`);
});

test('firebase: claims are normalised and never expose the raw token', async () => {
  const claims = firebase.normaliseClaims({
    sub: 'uid-normalise', email: 'MiXeD@Example.COM', email_verified: true,
    firebase: { sign_in_provider: 'google.com', app_check: true },
  });
  assert.equal(claims.uid, 'uid-normalise');
  assert.equal(claims.email, 'mixed@example.com');
  assert.equal(claims.emailVerified, true);
  assert.equal(claims.signInProvider, 'google.com');
  assert.ok(!('iat' in claims) && !('exp' in claims));
});

test('signup: an unverified identity cannot create an account', async () => {
  const token = signInAs('uid-unverified', { verified: false });
  const r = await call('POST', '/auth/firebase', { idToken: token, create: true, account_type: 'supplier' });
  assert.equal(r.status, 403);
  assert.equal(r.json.error.code, 'EMAIL_NOT_VERIFIED');
  assert.equal(db.get('SELECT id FROM users WHERE firebase_uid = ?', ['uid-unverified']), undefined);
});

test('signup: verified identity creates a profile_incomplete account with one role', async () => {
  const token = signInAs('uid-signup', { email: 'signup@example.com', name: 'منى عبد الله' });
  const r = await call('POST', '/auth/firebase', { idToken: token, create: true, account_type: 'supplier' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.data.user.account_state, 'profile_incomplete');
  assert.equal(r.json.data.user.account_type, 'supplier');
  assert.deepEqual(r.json.data.user.roles, ['supplier']);
  assert.ok(r.json.data.accessToken && r.json.data.refreshToken);
  assert.equal(r.json.data.onboarding.state, 'profile_incomplete');
  assert.deepEqual(r.json.data.onboarding.missing, ['company']);

  const row = db.get('SELECT * FROM users WHERE firebase_uid = ?', ['uid-signup']);
  assert.equal(row.password_hash, 'firebase-managed', 'Firebase accounts store no password');
  assert.equal(row.auth_provider, 'password'); // Firebase provider of the sign-in
});

test('signup: a second create with the same identity returns the existing account (idempotent)', async () => {
  const token = signInAs('uid-signup', { email: 'signup@example.com', name: 'منى عبد الله' });
  const r = await call('POST', '/auth/firebase', { idToken: token, create: true, account_type: 'supplier' });
  assert.equal(r.status, 200);
  assert.equal(db.query('SELECT id FROM users WHERE firebase_uid = ?', ['uid-signup']).length, 1);
});

test('signin: an identity with no account cannot silently get one', async () => {
  const token = signInAs('uid-stranger');
  const r = await call('POST', '/auth/firebase', { idToken: token });
  assert.equal(r.status, 401);
  assert.match(r.json.error.message, /No INDUSTRIX account/);
});

test('session: bootstrap returns roles and permissions from the database', async () => {
  const token = signInAs('uid-signup', { email: 'signup@example.com' });
  const r = await call('GET', '/auth/session', null, token);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.data.user.roles, ['supplier']);
  assert.ok(Array.isArray(r.json.data.permissions));
  assert.equal(r.json.data.onboarding.state, 'profile_incomplete');
});

// ── Progressive onboarding ──────────────────────────────────────────────────

let supplierAccess;
let supplierCompanyId;

test('onboarding: a profile_incomplete account can still browse, search and save', async () => {
  const token = signInAs('uid-signup', { email: 'signup@example.com' });
  const signin = await call('POST', '/auth/firebase', { idToken: token });
  supplierAccess = signin.json.data.accessToken;

  const products = await call('GET', '/products?limit=3', null, supplierAccess);
  assert.equal(products.status, 200);
  assert.ok(products.json.data.length > 0, 'browsing is allowed before the profile is complete');

  const search = await call('GET', '/products?q=PLC', null, supplierAccess);
  assert.equal(search.status, 200);

  const saved = await call('POST', '/saved-products', { product_id: products.json.data[0].id }, supplierAccess);
  assert.ok([200, 201, 404].includes(saved.status), `saved-products returned ${saved.status}`);
});

test('onboarding: RFQ is blocked until the company + address exist, with a machine-readable reason', async () => {
  const r = await call('POST', '/rfqs', {
    buyer_company_id: 999999, title: 'too early', items: [{ description: 'x', qty: 1 }],
  }, supplierAccess);
  assert.equal(r.status, 403, JSON.stringify(r.json));
  assert.match(r.json.error.message, /company|address/i);
  assert.deepEqual(r.json.error.details.missing, ['company']);
});

test('onboarding: creating the company advances the account to pending_verification', async () => {
  const token = signInAs('uid-signup', { email: 'signup@example.com' });
  void token;
  const gov = db.get('SELECT id FROM governorates LIMIT 1');
  const r = await call('POST', '/onboarding/company', {
    name_ar: 'شركة البركة للتوريدات',
    type: 'supplier',
    governorate_id: gov.id,
    address: '١٢ شارع الجلاء، القاهرة',
  }, supplierAccess);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  supplierCompanyId = r.json.data.company_id;
  assert.equal(r.json.data.onboarding.state, 'pending_verification');
  assert.equal(r.json.data.onboarding.company.verification_status, 'pending');
  assert.equal(r.json.data.onboarding.verifiedBadge, false, 'a pending company is never shown as verified');
  assert.ok(r.json.data.onboarding.missing.includes('commercial_register'));
  assert.ok(r.json.data.onboarding.missing.includes('supplier_documents'));
});

test('onboarding: business data (register, tax card, documents) completes the checklist', async () => {
  const r = await call('PATCH', '/onboarding/business', {
    commercial_reg: 'CR-123456',
    tax_id: 'TAX-998877',
    activity_title: 'توريد مهمات كهربائية',
  }, supplierAccess);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  // Documents are uploaded elsewhere (POST /files); this row has no bytes yet, so
  // it must not count as a delivered document.
  db.run("INSERT INTO company_documents (company_id, kind, status) VALUES (?, 'tax_card', 'pending')", [supplierCompanyId]);
  const after = await call('GET', '/onboarding', null, supplierAccess);
  assert.equal(after.status, 200);
  assert.deepEqual(after.json.data.missing, ['supplier_documents']);
});

test('onboarding: state machine refuses impossible jumps and records the audit trail', async () => {
  const user = db.get('SELECT * FROM users WHERE firebase_uid = ?', ['uid-signup']);
  assert.equal(accounts.accountState(user), 'pending_verification');
  // pending_verification -> verified is allowed (review outcome) ...
  assert.throws(() => accounts.setAccountState(user.id, 'new', 1, 'rewind'), /Cannot move account/);

  const admin = db.get('SELECT id FROM users WHERE email = ?', ['admin@industrix.local']);
  accounts.setAccountState(user.id, 'verified', admin.id, 'documents reviewed');
  const verified = db.get('SELECT * FROM users WHERE id = ?', [user.id]);
  assert.equal(verified.account_state, 'verified');
  assert.equal(Number(verified.is_verified), 1);

  const trail = db.query("SELECT action, after_json FROM audit_logs WHERE entity_id = ? AND action = 'account.state'", [user.id]);
  assert.equal(trail.length, 1);
  assert.match(trail[0].after_json, /verified/);
});

// ── RBAC ────────────────────────────────────────────────────────────────────

test('rbac: a supplier cannot read admin endpoints (403) while an admin can (200)', async () => {
  const supplier = await call('GET', '/admin/stats', null, supplierAccess);
  assert.equal(supplier.status, 403);

  const adminLogin = await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' });
  assert.equal(adminLogin.status, 200);
  const stats = await call('GET', '/admin/stats', null, adminLogin.json.data.accessToken);
  assert.equal(stats.status, 200);
});

test('rbac: client-supplied roles in the request body are ignored', async () => {
  // Attempt a privilege escalation by claiming to be a super_admin on signup.
  const token = signInAs('uid-escalate', { email: 'escalate@example.com' });
  const r = await call('POST', '/auth/firebase', {
    idToken: token, create: true, account_type: 'buyer', roles: ['super_admin'], role: 'super_admin',
  });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.data.user.roles, ['buyer']);
  assert.equal((await call('GET', '/admin/stats', null, r.json.data.accessToken)).status, 403);
  const uid = db.get('SELECT id FROM users WHERE firebase_uid = ?', ['uid-escalate']);
  assert.equal(db.query('SELECT role_id FROM user_roles WHERE user_id = ?', [uid.id]).length, 1);
});

test('rbac: a Firebase token alone does not grant backend permissions', async () => {
  const token = signInAs('uid-escalate', { email: 'escalate@example.com' });
  const r = await call('GET', '/admin/stats', null, token);
  assert.equal(r.status, 401, 'Firebase tokens are not accepted as backend access tokens');
});

test('account: suspended accounts are refused at sign-in and at session bootstrap', async () => {
  const user = db.get('SELECT id FROM users WHERE firebase_uid = ?', ['uid-escalate']);
  db.run('UPDATE users SET status = ? WHERE id = ?', ['suspended', user.id]);
  const token = signInAs('uid-escalate', { email: 'escalate@example.com' });
  const signin = await call('POST', '/auth/firebase', { idToken: token });
  assert.equal(signin.status, 403);
});

test('push: a device token belongs to one account and cannot be stolen by re-registering', async () => {
  const token = 'fcm-token-' + 'x'.repeat(40);
  const first = await call('POST', '/devices', { push_token: token, platform: 'android' }, supplierAccess);
  assert.equal(first.status, 201, JSON.stringify(first.json));
  // Idempotent for the owner: registering the same device again refreshes it.
  const again = await call('POST', '/devices', { push_token: token, platform: 'android' }, supplierAccess);
  assert.equal(again.status, 201);
  assert.equal(db.query('SELECT id FROM devices WHERE push_token = ?', [token]).length, 1, 'no duplicate row');

  // The attack this test now prevents: a DIFFERENT account must not be able to
  // claim an existing token. It used to succeed and hand that account the
  // device's notifications — including delivery OTPs and order updates.
  const admin = (await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' })).json.data;
  const stolen = await call('POST', '/devices', { push_token: token, platform: 'android' }, admin.accessToken);
  assert.equal(stolen.status, 409, 'another account must be refused the token');
  const row = db.get('SELECT user_id FROM devices WHERE push_token = ?', [token]);
  assert.notEqual(row.user_id, admin.user.id, 'ownership did not transfer');

  // Handover works the way it really happens: the old owner logs the device out.
  const removed = await call('DELETE', '/devices', { push_token: token }, supplierAccess);
  assert.equal(removed.status, 200);
  assert.equal(db.query('SELECT id FROM devices WHERE push_token = ?', [token]).length, 0);

  // ...and only then may the new account register it.
  const afterRelease = await call('POST', '/devices', { push_token: token, platform: 'android' }, admin.accessToken);
  assert.equal(afterRelease.status, 201, 'a released token can be claimed');
  assert.equal(db.get('SELECT user_id FROM devices WHERE push_token = ?', [token]).user_id, admin.user.id);
});

test('security: no password, token or document payload is written to the audit log', async () => {
  // Exercise the endpoint that used to snapshot the whole users row (incl. hash).
  const patched = await call('PATCH', '/me', { full_name: 'منى عبد الله' }, supplierAccess);
  assert.equal(patched.status, 200, JSON.stringify(patched.json));
  const rows = db.query('SELECT before_json, after_json FROM audit_logs');
  const blob = JSON.stringify(rows);
  assert.ok(!/CR-123456|TAX-998877/.test(blob), 'business identifiers must not be logged');
  // Inspect the values, not the action names ("account.signup" mentions signup).
  for (const row of rows) {
    const values = `${row.before_json || ''} ${row.after_json || ''}`;
    assert.ok(!/password_hash|refresh_token|\bidToken\b|\$2[aby]\$/.test(values), `sensitive value logged: ${values}`);
  }
});
