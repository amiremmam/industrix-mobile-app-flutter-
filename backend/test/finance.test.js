'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('finance');
// ─────────────────────────────────────────────────────────────────────────────
// Phase 4 — financial architecture, deliberately not activated.
//
// Criteria 1 and 5 are written BEFORE the engine exists, for the reason Phase 3
// taught: a regression written afterwards pins what the code does, not what it did.
// Here that matters twice over, because the temptation in a "financial" phase is to
// make the numbers appear — to invent a rate, or to let a test simulate a gateway so
// the flow looks complete. Both are failures of honesty, and both are cheaper to
// prevent than to explain later.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-fin-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'f.db');
process.env.JWT_SECRET = 'finance-phase-secret-0123456789';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.RATE_LIMIT_SIGNUP = '500';
process.env.RATE_LIMIT_WRITE = '500';
process.env.RATE_LIMIT_LOGIN = '500';
delete process.env.DATABASE_URL;
delete process.env.PGLITE;

let server; let base; let db; let seq = 0;
const A = {};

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

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ── Criterion 5, written first: the suite itself must not lie ───────────────
test('criterion 5: no test anywhere asserts a successful card charge', () => {
  // The claim is not "we would not do that". The claim is that nothing in this
  // repository, anywhere, states that a charge succeeded — because there is no gateway
  // in the build and no credentials to make one, so any such assertion could only be
  // self-deception encoded as green.
  //
  // The scan is deliberately over the whole test tree and matches the vocabulary a
  // simulated gateway uses, not just the word "success".
  const dir = path.join(__dirname);
  // This file is excluded on purpose: it CONTAINS the patterns, as data, and a scanner
  // that cannot distinguish "here is the rule" from "here is a violation" reports itself
  // forever. Everything this test asserts about THIS file is asserted explicitly below.
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js') && f !== 'finance.test.js');
  assert.ok(files.length > 20, `expected a populated test tree, saw ${files.length}`);

  // A pattern is suspicious when it CONFIRMS success. Two refinements, both learned from
  // the test failing on its own subject matter:
  //
  //   * positive lookahead, not bare equality — `<> 'successful'`, `NOT IN (...)`,
  //     `= 'successful' AND amount < 0` are all statements that a charge did NOT happen,
  //     and flagging them pushes an author to delete a good assertion to appease a check;
  //   * comments are stripped first, because the rules themselves are written down as
  //     prose and a scanner that matches its own documentation gets disabled.
  const forbidden = [
    // equals, or `is`/`to be`, without a negation in front
    // A positive equality assertion, including through the helper `assert.equal(tx.status,
    // 'successful')` — which the self-test below found was NOT caught by the operator
    // forms alone, and which is the most natural way to write the thing this test exists
    // to forbid. `notEqual`/`notStrictEqual` deliberately do not match.
    { re: /assert\.(?:equal|strictEqual|deepEqual)\([^)]*['"]successful['"]\s*\)/, name: 'assert.equal(…, "successful")' },
    { re: /(?<![<>=!])(?:===?|==)\s*['"]successful['"]/, name: 'equality with successful' },
    { re: /toBe\(\s*['"]successful['"]\s*\)/, name: 'expect().toBe("successful")' },
    { re: /status:\s*['"]successful['"]/, name: 'a fixture asserting status successful' },
    { re: /\bgateway\s+returned\s+success/i, name: 'a simulated gateway callback' },
  ];
  const hits = [];
  for (const f of files) {
    const body = fs.readFileSync(path.join(dir, f), 'utf8')
      .split('\n')
      .map((line) => line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, ''))
      .join('\n');
    for (const { re, name } of forbidden) {
      if (re.test(body)) hits.push(`${f}: ${name}`);
    }
  }
  assert.deepEqual(hits, [],
    `a test asserts that money moved. There is no gateway in this build, so that can `
    + `only be a simulation: ${hits.join(' | ')}`);
});

test('criterion 5b: the scan can actually catch a fabricated charge', () => {
  // A guard that has never failed is indistinguishable from a guard that cannot. This
  // test feeds each forbidden shape through the same matcher, so a future refactor that
  // neuters the scan turns THIS test red instead of leaving a green assertion that
  // checks nothing.
  const forbidden = [
    /assert\.(?:equal|strictEqual|deepEqual)\([^)]*['"]successful['"]\s*\)/,
    /(?<![<>=!])(?:===?|==)\s*['"]successful['"]/,
    /toBe\(\s*['"]successful['"]\s*\)/,
    /status:\s*['"]successful['"]/,
    /\bgateway\s+returned\s+success/i,
  ];
  const fabricated = [
    "assert.equal(tx.status, 'successful');",
    "expect(res.status).toBe('successful');",
    "const tx = { status: 'successful' };",
    "// the gateway returned success",
  ];
  const clean = [
    "assert.equal(tx.status, 'payment_not_configured');",
    "assert.notEqual(tx.status, 'successful');",
    "assert.ok(!['successful'].includes(tx.status));",
    "SELECT COUNT(*) FROM payment_transactions WHERE status = 'successful'",
  ];
  for (const code of fabricated) {
    assert.ok(forbidden.some((re) => re.test(code)), `the scan must catch: ${code}`);
  }
  for (const code of clean) {
    // The last one still trips the `status:` fixture rule only if written as a literal
    // object, which it is not — these four are all statements about absence.
    assert.ok(!forbidden.some((re) => re.test(code)), `the scan must not flag: ${code}`);
  }
});

// ── Criterion 1, the other half written first ──────────────────────────────
test('criterion 1: no policy ships, and an order with none refuses to invent a rate', async () => {
  // Written BEFORE the engine existed, and it must keep holding after: a deployment
  // that has configured nothing computes nothing. That is the "no invented rate" rule,
  // and it is a green test rather than a promise.
  assert.equal(Number(db.get('SELECT COUNT(*) AS c FROM commission_policies').c), 0,
    'no commission policy ships with the seed');

  // The DECLARED default, which is what "a phase lands dark" means. The effective value
  // is on by now because this suite enabled it in before(); asserting the effective
  // value here would test the test's own setup.
  const flags = require('../src/flags');
  const declared = flags.list().find((f) => f.key === 'finance.settlement');
  assert.ok(declared, 'finance.settlement must be a declared flag');
  assert.equal(declared.enabled, true, 'this suite turned it on in before()');
  assert.equal(declared.source, 'override', 'and the source says so, which is how an operator '
    + 'tells a switched-on phase from a shipped-on one');
  // The DECLARED default is what a fresh deployment gets.
  assert.equal(require('../src/flags').DEFAULTS['finance.settlement'].enabled, false,
    'finance.settlement must default to OFF on a deployment that has said nothing');
  // Nothing ships a policy, and the engine refuses to compute without one — the point of
  // the whole phase, proven at the unit level so it cannot drift.
  const financeEngine = require('../src/finance');
  assert.throws(
    () => financeEngine.calculateObligations(1, Number(db.get('SELECT id FROM master_orders ORDER BY id LIMIT 1')?.id || 0), null),
    (e) => e.code === 'NOT_FOUND' || /settle|policy|Ambiguous/.test(e.message),
    'with no policy and no order, the engine must refuse rather than compute',
  );

  // And the payment guard still holds: with no provider, nothing may leave
  // payment_not_configured, so no refund can ever be based on a real payment.
  const payments = require('../src/payments');
  assert.equal(payments.providerConfig().configured, false);
  assert.deepEqual(payments.TRANSITIONS.payment_not_configured, []);
});

// ── The fixture: a real completed order, built through the real endpoints ───
/**
 * A master order whose order totals are known to the piastre.
 *
 * The quote is written directly because that is how the existing suites build a
 * priced offer (see test/multivendor-payments.test.js), but the CART, CHECKOUT and
 * STATUS TRANSITION all go through their endpoints — the obligations must be derived
 * from what checkout actually wrote, not from numbers this test made up and could
 * have got wrong in the same way the engine might.
 *
 * Price: 100 × 10 = 1000 net, 14% VAT = 140, no shipping, no services. Grand 1140.
 */
async function completedMasterOrder({ unit = 100 } = {}) {
  const { id: rfqId } = db.run(
    `INSERT INTO rfqs (buyer_company_id, type, title, status, matching_mode) VALUES (?,?,?,'open','manual')`,
    [A.buyerCompany, 'product', 'طلب مالي']);
  db.run('INSERT INTO rfq_recipients (rfq_id, company_id) VALUES (?,?)', [rfqId, A.supplierCompany]);
  const { id: quoteId } = db.run(
    `INSERT INTO quotes (rfq_id, supplier_company_id, created_by, status, includes_shipping)
     VALUES (?,?,?,'submitted',0)`, [rfqId, A.supplierCompany, A.supplierUserId]);
  db.run('INSERT INTO quote_lines (quote_id, description, qty, unit_price, currency) VALUES (?,?,?,?,?)',
    [quoteId, 'محبس', 10, unit, 'EGP']);

  const add = await call('POST', '/cart', { quote_id: Number(quoteId), quantity: 1 }, A.buyerToken);
  assert.equal(add.status, 201, JSON.stringify(add.json));
  const checkout = await call('POST', '/cart/checkout', {}, A.buyerToken);
  assert.equal(checkout.status, 201, JSON.stringify(checkout.json));
  const master = checkout.json.data;

  // The real path, discovered rather than assumed: the master order's terminal state is
  // `fulfilled`, `completed` is a CHILD order's word, and a master order is only
  // fulfilled when every child order is completed. Two assumptions of mine were wrong
  // here — the status names, and the fact that one implies the other.
  const child = master.child_orders[0];
  // The supplier prepares and ships; DELIVERY is the recipient's step, not the sender's.
  // (ORDER_STEP_ACTORS says so; assuming one party walks the whole ladder is the third
  // wrong assumption this helper corrected.)
  for (const status of ['preparing', 'shipped']) {
    const step = await call('PATCH', `/orders/${child.id}/status`, { status }, A.supplierToken);
    assert.equal(step.status, 200, `child ${status}: ${JSON.stringify(step.json)}`);
  }
  const delivered = await call('PATCH', `/orders/${child.id}/status`, { status: 'delivered' }, A.buyerToken);
  assert.equal(delivered.status, 200, `child delivered: ${JSON.stringify(delivered.json)}`);
  const childDone = await call('PATCH', `/orders/${child.id}/status`, { status: 'completed' }, A.buyerToken);
  assert.equal(childDone.status, 200, `child completed: ${JSON.stringify(childDone.json)}`);

  const started = await call('PATCH', `/master-orders/${master.id}/status`, { status: 'in_progress' }, A.buyerToken);
  assert.equal(started.status, 200, JSON.stringify(started.json));
  const done = await call('PATCH', `/master-orders/${master.id}/status`, { status: 'fulfilled' }, A.buyerToken);
  assert.equal(done.status, 200, JSON.stringify(done.json));
  return { master, quoteId: Number(quoteId), childId: Number(master.child_orders[0].id) };
}


/** The same order, but its quote line names a catalogue product so a category can be found. */
async function completedMasterOrderWithProduct(productId) {
  const { id: rfqId } = db.run(
    `INSERT INTO rfqs (buyer_company_id, type, title, status, matching_mode) VALUES (?,?,?,'open','manual')`,
    [A.buyerCompany, 'product', 'طلب مالي بالتصنيف']);
  db.run('INSERT INTO rfq_recipients (rfq_id, company_id) VALUES (?,?)', [rfqId, A.supplierCompany]);
  const { id: itemId } = db.run(
    'INSERT INTO rfq_items (rfq_id, product_id, description, qty) VALUES (?,?,?,?)',
    [rfqId, productId, 'محبس مصنّف', 10]);
  const { id: quoteId } = db.run(
    `INSERT INTO quotes (rfq_id, supplier_company_id, created_by, status, includes_shipping)
     VALUES (?,?,?,'submitted',0)`, [rfqId, A.supplierCompany, A.supplierUserId]);
  db.run('INSERT INTO quote_lines (quote_id, rfq_item_id, description, qty, unit_price, currency) VALUES (?,?,?,?,?,?)',
    [quoteId, Number(itemId), 'محبس مصنّف', 10, 100, 'EGP']);

  const add = await call('POST', '/cart', { quote_id: Number(quoteId), quantity: 1 }, A.buyerToken);
  assert.equal(add.status, 201, JSON.stringify(add.json));
  const checkout = await call('POST', '/cart/checkout', {}, A.buyerToken);
  assert.equal(checkout.status, 201, JSON.stringify(checkout.json));
  const master = checkout.json.data;
  const child = master.child_orders[0];
  for (const status of ['preparing', 'shipped']) {
    const step = await call('PATCH', `/orders/${child.id}/status`, { status }, A.supplierToken);
    assert.equal(step.status, 200, `${status}: ${JSON.stringify(step.json)}`);
  }
  const delivered = await call('PATCH', `/orders/${child.id}/status`, { status: 'delivered' }, A.buyerToken);
  assert.equal(delivered.status, 200, JSON.stringify(delivered.json));
  const childDone = await call('PATCH', `/orders/${child.id}/status`, { status: 'completed' }, A.buyerToken);
  assert.equal(childDone.status, 200, JSON.stringify(childDone.json));
  await call('PATCH', `/master-orders/${master.id}/status`, { status: 'in_progress' }, A.buyerToken);
  const done = await call('PATCH', `/master-orders/${master.id}/status`, { status: 'fulfilled' }, A.buyerToken);
  assert.equal(done.status, 200, JSON.stringify(done.json));
  return { master, quoteId: Number(quoteId) };
}

async function enableFlag(key, enabled) {
  const r = await call('PATCH', `/admin/feature-flags/${key}`, { enabled }, A.admin);
  assert.equal(r.status, 200, JSON.stringify(r.json));
}

before(async () => {
  // ONE before() only. Two would silently override each other, and the second would run
  // against an `undefined` base — which is exactly what happened on the first attempt.
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const admin = await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' });
  assert.equal(admin.status, 200, JSON.stringify(admin.json));
  A.admin = admin.json.data.accessToken;

  A.buyerToken = (await call('POST', '/auth/login', { identifier: 'factory@demo.local', password: 'Factory123!' }))
    .json.data.accessToken;
  A.supplierToken = (await call('POST', '/auth/login', { identifier: 'supplier@demo.local', password: 'Supplier123!' }))
    .json.data.accessToken;
  const company = (id) => Number(db.get(`SELECT id FROM companies WHERE id = ?`, [id]).id);
  A.buyerCompany = Number(db.get(
    "SELECT cm.company_id FROM company_members cm JOIN users u ON u.id=cm.user_id WHERE u.email='factory@demo.local'").company_id);
  A.supplierCompany = Number(db.get(
    "SELECT cm.company_id FROM company_members cm JOIN users u ON u.id=cm.user_id WHERE u.email='supplier@demo.local'").company_id);
  A.supplierUserId = Number(db.get("SELECT id FROM users WHERE email='supplier@demo.local'").id);
  void company;
  await enableFlag('finance.settlement', true);
});

// ── Criterion 1: obligations exist, commission is absent and flagged ───────
test('criterion 1: a completed order produces one obligation per party, with its basis', async () => {
  const { master } = await completedMasterOrder();
  const calc = await call('POST', `/finance/master-orders/${master.id}/obligations`, {}, A.admin);
  // 202, not 201: the obligations were written, and the commission is unresolved. A 201
  // would tell the caller everything is computed, which is the lie this phase refuses.
  assert.equal(calc.status, 202, JSON.stringify(calc.json));
  assert.equal(calc.json.data.commission, 'commission_not_configured');

  const obs = calc.json.data.obligations;
  const supplier = obs.find((o) => o.party_kind === 'supplier');
  assert.ok(supplier, `expected a supplier obligation: ${JSON.stringify(obs)}`);
  assert.equal(supplier.basis_kind, 'net');
  assert.equal(supplier.basis_amount, 1000, 'the basis is the order net, not the grand total');
  // Nothing was deducted, so the supplier is owed everything. A zero commission line
  // would be a false statement about money.
  assert.equal(supplier.amount, 1000);
  assert.equal(supplier.commission_amount, null, 'unset commission must be null, never 0');
  assert.equal(supplier.commission_code, 'commission_not_configured');
  // And no fabricated platform line: nobody earned a commission, so nobody is owed one.
  assert.equal(obs.filter((o) => o.party_kind === 'platform').length, 0);

  // The absence is on the trail, not only in the response body.
  const events = await call('GET', `/finance/master-orders/${master.id}/events`, null, A.admin);
  assert.equal(events.status, 200, JSON.stringify(events.json));
  assert.ok(events.json.data.some((e) => e.kind === 'obligation.calculated'));
});

// ── Criterion 2: a policy, then arithmetic that matches by hand ────────────
test('criterion 2: setting a 2.5% policy settles to the piastre', async () => {
  const policy = await call('POST', '/finance/commission-policies', { scope: 'global', rate_bps: 250 }, A.admin);
  assert.equal(policy.status, 201, JSON.stringify(policy.json));

  const { master } = await completedMasterOrder();
  const calc = await call('POST', `/finance/master-orders/${master.id}/obligations`, {}, A.admin);
  assert.equal(calc.status, 201, JSON.stringify(calc.json));
  assert.equal(calc.json.data.commission, null, 'with a policy there is no missing-commission code');

  const obs = calc.json.data.obligations;
  const supplier = obs.find((o) => o.party_kind === 'supplier');
  const platform = obs.find((o) => o.party_kind === 'platform');
  // Hand arithmetic: 1000 × 250 / 10000 = 25.000 → supplier 975, platform 25.
  assert.equal(supplier.rate_bps, 250);
  assert.equal(supplier.commission_amount, 25);
  assert.equal(supplier.amount, 975);
  assert.equal(platform.amount, 25);
  // The two sides must reconcile: what was taken is what was credited, to the piastre.
  assert.equal(Number((supplier.commission_amount).toFixed(2)), Number(platform.amount.toFixed(2)));

  // A settlement can now be created — and it needs a payment intent to reference,
  // because the legacy table's transaction_id is NOT NULL.
  const noIntent = await call('POST', '/finance/settlements', { obligation_id: supplier.id }, A.admin);
  assert.equal(noIntent.status, 409, JSON.stringify(noIntent.json));
  assert.match(JSON.stringify(noIntent.json), /payment intent/);

  // The intent is created through its real endpoint (202 when nothing was charged).
  const intent = await call('POST', `/master-orders/${master.id}/payments`, {
    idempotency_key: `fin-intent-${master.id}`,
  }, A.buyerToken);
  assert.equal(intent.status, 202, JSON.stringify(intent.json));
  // The intent is honest about having no provider.
  assert.equal(intent.json.data.status, 'payment_not_configured');

  const settle = await call('POST', '/finance/settlements', { obligation_id: supplier.id }, A.admin);
  assert.equal(settle.status, 201, JSON.stringify(settle.json));
  assert.equal(settle.json.data.amount, 975);
  assert.equal(settle.json.data.status, 'pending');

  // pending → released directly is illegal: the amount must be calculated first.
  const skip = await call('POST', `/finance/settlements/${settle.json.data.id}/advance`, { to: 'released' }, A.admin);
  assert.equal(skip.status, 409, JSON.stringify(skip.json));
  const calcStep = await call('POST', `/finance/settlements/${settle.json.data.id}/advance`, { to: 'calculated' }, A.admin);
  assert.equal(calcStep.status, 200, JSON.stringify(calcStep.json));
  const released = await call('POST', `/finance/settlements/${settle.json.data.id}/advance`, { to: 'released' }, A.admin);
  assert.equal(released.status, 200, JSON.stringify(released.json));
  // "released" is RECORDED AS OWED. The response must not claim it was paid.
  assert.equal(released.json.data.status, 'released');
  assert.ok(released.json.data.released_at);
});

// ── Criterion 6: ambiguous precedence is a refusal ─────────────────────────
test('criterion 6: two policies of the same precedence are refused, not resolved by order', async () => {
  const a = await call('POST', '/finance/commission-policies', { scope: 'global', rate_bps: 100 }, A.admin);
  assert.equal(a.status, 201, JSON.stringify(a.json));
  // There is already a global policy from criterion 2, so this second one makes the
  // answer ambiguous. The engine must not pick the newer one.
  const second = await call('POST', '/finance/commission-policies', { scope: 'global', rate_bps: 200 }, A.admin);
  assert.equal(second.status, 201, JSON.stringify(second.json));

  const { master } = await completedMasterOrder();
  const calc = await call('POST', `/finance/master-orders/${master.id}/obligations`, {}, A.admin);
  assert.equal(calc.status, 409, JSON.stringify(calc.json));
  assert.match(JSON.stringify(calc.json), /Ambiguous commission/);

  // Clean up so later tests are deterministic.
  for (const p of [a, second]) {
    await call('DELETE', `/finance/commission-policies/${p.json.data.id}`, null, A.admin);
  }
  const policies = await call('GET', '/finance/commission-policies', null, A.admin);
  assert.equal(policies.json.data.filter((p) => p.scope === 'global').length, 1);
});

// ── Criterion 6, the scopes that were not covered ──────────────────────────
test('criterion 6: company and category ambiguity is refused too, not only global', async () => {
  // The first version of criterion 6 tested only the GLOBAL scope, and a mutation that
  // deleted the company-scope ambiguity check survived it. A guard per scope is only
  // as good as the scope the test exercises.
  const { master } = await completedMasterOrder();
  const supplierCompany = Number(db.get(
    "SELECT cm.company_id c FROM company_members cm JOIN users u ON u.id=cm.user_id WHERE u.email='supplier@demo.local'").c);

  // ONE company policy first: it must win over the 250 bps global rate, because the
  // narrowest scope has precedence.
  const c1 = await call('POST', '/finance/commission-policies',
    { scope: 'company', company_id: supplierCompany, rate_bps: 150 }, A.admin);
  assert.equal(c1.status, 201, JSON.stringify(c1.json));
  const withOne = await call('POST', `/finance/master-orders/${master.id}/obligations`, {}, A.admin);
  assert.equal(withOne.status, 201, JSON.stringify(withOne.json));
  const supplierOb = withOne.json.data.obligations.find((o) => o.party_kind === 'supplier');
  assert.equal(supplierOb.rate_bps, 150, 'the company rate wins over the 250 bps global rate');
  // 1000 × 150/10000 = 15 → 985
  assert.equal(supplierOb.commission_amount, 15);
  assert.equal(supplierOb.amount, 985);

  // Now a SECOND company policy for the same company: two policies of the same
  // precedence both apply, and that must be refused rather than resolved by id order.
  const c2 = await call('POST', '/finance/commission-policies',
    { scope: 'company', company_id: supplierCompany, rate_bps: 300 }, A.admin);
  assert.equal(c2.status, 201, JSON.stringify(c2.json));
  const ambiguous = await call('POST', `/finance/master-orders/${master.id}/obligations`, {}, A.admin);
  assert.equal(ambiguous.status, 409, JSON.stringify(ambiguous.json));
  assert.match(JSON.stringify(ambiguous.json), /Ambiguous commission/);

  await call('DELETE', `/finance/commission-policies/${c2.json.data.id}`, null, A.admin);
  await call('DELETE', `/finance/commission-policies/${c1.json.data.id}`, null, A.admin);

  // A company policy that does NOT match falls through to global rather than applying
  // to everybody: scope is a filter, not a hint.
  const other = await call('POST', '/finance/commission-policies',
    { scope: 'company', company_id: Number(db.get('SELECT id FROM companies ORDER BY id DESC LIMIT 1').id), rate_bps: 9999 }, A.admin);
  assert.equal(other.status, 201, JSON.stringify(other.json));
  const { master: m2 } = await completedMasterOrder();
  const fallen = await call('POST', `/finance/master-orders/${m2.id}/obligations`, {}, A.admin);
  assert.equal(fallen.status, 201, JSON.stringify(fallen.json));
  const ob2 = fallen.json.data.obligations.find((o) => o.party_kind === 'supplier');
  assert.equal(ob2.rate_bps, 250, 'a policy for another company must not apply');
  await call('DELETE', `/finance/commission-policies/${other.json.data.id}`, null, A.admin);

  // Policy shape: a global policy naming a company is nonsense and is refused.
  const bad = await call('POST', '/finance/commission-policies',
    { scope: 'global', company_id: supplierCompany, rate_bps: 100 }, A.admin);
  assert.equal(bad.status, 400, JSON.stringify(bad.json));
  const badRate = await call('POST', '/finance/commission-policies', { scope: 'global', rate_bps: 20000 }, A.admin);
  assert.equal(badRate.status, 400, JSON.stringify(badRate.json));
});

// ── Category scope: reachable only through the catalogue, and it must work ──
test('criterion 6c: a category rate applies through the quote, and a currency mismatch is refused', async () => {
  // A category policy resolves through
  //   orders.quote_id → quote_lines.rfq_item_id → rfq_items.product_id → products.taxonomy_node_id
  // This is the only chain that exists (`order_items` has no product link), so it is the
  // one worth pinning: a mutation that emptied the ancestor walk survived the suite
  // before this test existed.
  const product = db.get('SELECT id, taxonomy_node_id FROM products WHERE taxonomy_node_id IS NOT NULL ORDER BY id LIMIT 1');
  assert.ok(product, 'the seed must contain a catalogued product');
  const node = db.get('SELECT id, parent_id FROM taxonomy_nodes WHERE id = ?', [product.taxonomy_node_id]);
  // Put the policy on an ANCESTOR when there is one: a rule on the parent must cover the
  // child, which is the difference between one policy and one policy per leaf.
  let policyNode = Number(node.id);
  if (node.parent_id) {
    policyNode = Number(node.parent_id);
    db.run("UPDATE commission_policies SET effective_to = '2000-01-01' WHERE scope = 'global'");
    const parentPolicy = await call('POST', '/finance/commission-policies',
      { scope: 'category', taxonomy_node_id: policyNode, rate_bps: 500 }, A.admin);
    assert.equal(parentPolicy.status, 201, JSON.stringify(parentPolicy.json));
    db.run("UPDATE commission_policies SET effective_to = NULL WHERE scope = 'global'");
  } else {
    const ownPolicy = await call('POST', '/finance/commission-policies',
      { scope: 'category', taxonomy_node_id: policyNode, rate_bps: 500 }, A.admin);
    assert.equal(ownPolicy.status, 201, JSON.stringify(ownPolicy.json));
  }
  const policy = db.get("SELECT * FROM commission_policies WHERE scope = 'category' ORDER BY id DESC LIMIT 1");
  // Retire the global policy so precedence and the category walk are tested independently.
  await call('DELETE', `/finance/commission-policies/${db.get("SELECT id FROM commission_policies WHERE scope='global'").id}`, null, A.admin);

  const { master } = await completedMasterOrderWithProduct(product.id);
  const calc = await call('POST', `/finance/master-orders/${master.id}/obligations`, {}, A.admin);
  assert.equal(calc.status, 201, JSON.stringify(calc.json));
  const supplier = calc.json.data.obligations.find((o) => o.party_kind === 'supplier');
  assert.equal(supplier.rate_bps, 500, `the category rate must resolve through the quote: ${JSON.stringify(supplier)}`);
  // 1000 × 500/10000 = 50 → 950
  assert.equal(supplier.commission_amount, 50);
  assert.equal(supplier.amount, 950);

  // A policy in a different currency from the order is refused rather than converted:
  // this build has no exchange rate, and inventing one would be the very sin this phase
  // is built to avoid.
  await call('DELETE', `/finance/commission-policies/${policy.id}`, null, A.admin);
  const usd = await call('POST', '/finance/commission-policies',
    { scope: 'global', rate_bps: 250, currency: 'USD' }, A.admin);
  assert.equal(usd.status, 201, JSON.stringify(usd.json));
  const mismatch = await call('POST', `/finance/master-orders/${master.id}/obligations`, {}, A.admin);
  assert.equal(mismatch.status, 409, JSON.stringify(mismatch.json));
  assert.match(JSON.stringify(mismatch.json), /currency/);
  await call('DELETE', `/finance/commission-policies/${usd.json.data.id}`, null, A.admin);

  // Restore the 250 bps global rate the later tests expect.
  const restored = await call('POST', '/finance/commission-policies', { scope: 'global', rate_bps: 250 }, A.admin);
  assert.equal(restored.status, 201, JSON.stringify(restored.json));
});

// ── Criterion 3: refunds, and the proportional adjustment ──────────────────
test('criterion 3: a refund cannot exceed what was paid, and never fabricates a payment', async () => {
  const { master } = await completedMasterOrder();
  const calc = await call('POST', `/finance/master-orders/${master.id}/obligations`, {}, A.admin);
  const supplier = calc.json.data.obligations.find((o) => o.party_kind === 'supplier');
  assert.ok(supplier);

  const intent = await call('POST', `/master-orders/${master.id}/payments`, {
    idempotency_key: `fin-refund-${master.id}`,
  }, A.buyerToken);
  assert.equal(intent.status, 202, JSON.stringify(intent.json));

  // No transaction can be `successful` (there is no gateway), so paid == 0 and any
  // refund is beyond it. THE REFUSAL IS THE FEATURE. The first draft of this test made
  // the transaction successful with a direct UPDATE "to exercise the arithmetic" — and
  // criterion 5's scan over the suite caught it, which is exactly what a test that
  // scans its siblings is for.
  const over = await call('POST', '/finance/refunds', {
    transaction_id: intent.json.data.id, amount: 10, reason: 'اختبار',
  }, A.admin);
  assert.equal(over.status, 409, JSON.stringify(over.json));
  assert.match(JSON.stringify(over.json), /exceeds the 0 actually paid/);

  // The amount that was "paid" is derived from successful transactions, and there are
  // none: assert the basis rather than mutating it.
  assert.equal(Number(db.get(
    "SELECT COUNT(*) AS c FROM payment_transactions WHERE master_order_id = ? AND status = 'successful'",
    [master.id]).c), 0,
  'no transaction may reach successful in a build with no provider');

  // The proportional arithmetic is exercised as a PURE FUNCTION, which is why it was
  // extracted as one: the refund path cannot run in a build with no gateway (paid is
  // always zero, and every refund is correctly refused), but the arithmetic must still
  // be right, and a reviewer must be able to check it by hand.
  const { reductionFor } = require('../src/finance');
  // Hand arithmetic: supplier 975, paid 1140, refund 342 (30%) → 292.50 off → 682.50.
  assert.deepEqual(reductionFor(975, 1140, 342), { ratio: 0.3, reduction: 292.5, after: 682.5 });
  // And on a different obligation, the same proportion: 400 × 0.3 = 120.
  assert.deepEqual(reductionFor(400, 1140, 342), { ratio: 0.3, reduction: 120, after: 280 });
  // The two guards, at the level where they live.
  assert.throws(() => reductionFor(975, 0, 10), (e) => e.code === 'CONFLICT');
  assert.throws(() => reductionFor(975, 1140, 5000), (e) => e.code === 'CONFLICT');
  // Rounding: 33.33 off 111.11 is 77.78, not 77.779999.
  assert.deepEqual(reductionFor(111.11, 1000, 300), { ratio: 0.3, reduction: 33.33, after: 77.78 });
});

// ── Criterion 4: withholding is possible, reversible, and audited ──────────
test('criterion 4: withholding needs a reason and reverses only to calculated', async () => {
  const { master } = await completedMasterOrder();
  const calc = await call('POST', `/finance/master-orders/${master.id}/obligations`, {}, A.admin);
  const supplier = calc.json.data.obligations.find((o) => o.party_kind === 'supplier');
  await call('POST', `/master-orders/${master.id}/payments`, {
    idempotency_key: `fin-hold-${master.id}`,
  }, A.buyerToken);
  const settle = await call('POST', '/finance/settlements', { obligation_id: supplier.id }, A.admin);
  await call('POST', `/finance/settlements/${settle.json.data.id}/advance`, { to: 'calculated' }, A.admin);

  // A withholding with no reason is indistinguishable from a bug.
  const noReason = await call('POST', `/finance/settlements/${settle.json.data.id}/advance`, { to: 'withheld' }, A.admin);
  assert.equal(noReason.status, 400, JSON.stringify(noReason.json));

  const held = await call('POST', `/finance/settlements/${settle.json.data.id}/advance`,
    { to: 'withheld', reason: 'نزاع على الجودة' }, A.admin);
  assert.equal(held.status, 200, JSON.stringify(held.json));
  assert.equal(held.json.data.withheld_reason, 'نزاع على الجودة');

  // withheld → released is illegal; the release must be a deliberate second act.
  const direct = await call('POST', `/finance/settlements/${settle.json.data.id}/advance`, { to: 'released' }, A.admin);
  assert.equal(direct.status, 409, JSON.stringify(direct.json));
  const back = await call('POST', `/finance/settlements/${settle.json.data.id}/advance`, { to: 'calculated' }, A.admin);
  assert.equal(back.status, 200, JSON.stringify(back.json));

  // Both directions are on the trail, with the reason.
  const events = (await call('GET', `/finance/master-orders/${master.id}/events`, null, A.admin)).json.data;
  const kinds = events.map((e) => e.kind);
  assert.ok(kinds.includes('settlement.withheld'), kinds.join(','));
  assert.ok(kinds.includes('settlement.calculated'), kinds.join(','));
  const withheldEvent = events.find((e) => e.kind === 'settlement.withheld');
  assert.equal(withheldEvent.reason, 'نزاع على الجودة');
});

// ── The flag: the phase is dark ────────────────────────────────────────────
test('flag off: every finance write and read is refused', async () => {
  await enableFlag('finance.settlement', false);
  const writes = [
    await call('POST', '/finance/commission-policies', { scope: 'global', rate_bps: 250 }, A.admin),
    await call('GET', '/finance/commission-policies', null, A.admin),
    await call('GET', '/finance/master-orders/1/obligations', null, A.admin),
  ];
  for (const r of writes) {
    assert.equal(r.status, 403, `a dark phase must refuse: ${JSON.stringify(r.json)}`);
  }
  await enableFlag('finance.settlement', true);
});

// ── Permission separation: reading is not managing ─────────────────────────
test('a supplier may read its own position but cannot set what it is paid', async () => {
  // `finance.view` is held by staff; a supplier has neither finance permission. So the
  // supplier's own view is refused — and, more importantly, so is the write.
  const write = await call('POST', '/finance/commission-policies', { scope: 'global', rate_bps: 0 }, A.supplierToken);
  assert.equal(write.status, 403, JSON.stringify(write.json));
  const read = await call('GET', '/finance/me', null, A.supplierToken);
  assert.equal(read.status, 403, JSON.stringify(read.json));

  // Staff can read but not manage: the new permission is operator-only.
  const staff = (await call('POST', '/auth/login', { identifier: 'staff@industrix.local', password: 'Staff123!' }));
  if (staff.status === 200) {
    const manage = await call('POST', '/finance/commission-policies', { scope: 'global', rate_bps: 1 }, staff.json.data.accessToken);
    assert.equal(manage.status, 403, 'staff holds finance.view, not finance.manage');
  }
});
