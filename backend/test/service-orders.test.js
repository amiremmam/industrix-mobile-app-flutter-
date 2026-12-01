'use strict';
// Private database when a Postgres URL is configured (see test/pg-isolate.js).
require('./pg-isolate')('service_orders');
// ─────────────────────────────────────────────────────────────────────────────
// Phase 1 — installation and consultation orders, with independent providers.
//
// The defect being closed: `include_installation` is priced into services_total and
// therefore grand_total, and nothing writes an installation order. Money is collected
// for a service with no record, no owner and no state.
//
// ORDER OF TESTS MATTERS HERE. The first test pins today's totals for a cart WITHOUT
// installation. It was written before the checkout change (risk R2 in the roadmap) so
// that "the totals did not move" is proven, not hoped.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-svc-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 's.db');
process.env.JWT_SECRET = 'service-orders-secret-0123456789';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.RATE_LIMIT_SIGNUP = '500';
process.env.RATE_LIMIT_WRITE = '500';
process.env.RATE_LIMIT_LOGIN = '500';
delete process.env.DATABASE_URL;
delete process.env.PGLITE;

let server; let base; let db; let flags; let seq = 0;
const A = {};

async function call(method, p, body, token) {
  if (method === 'POST' && p === '/providers/me' && body && body.governorate_ids !== undefined && body.expected_snapshot === undefined) {
    const me = await fetch(base + '/me', { headers: { Authorization: `Bearer ${token}` } });
    if (me.ok) {
      const info = (await me.json()).data;
      const companyId = body.company_id ?? info.companies.find((c) => c.role_in_company === 'owner')?.id;
      if (companyId) {
        const r = await fetch(`${base}/companies/${companyId}/interests`, { headers: { Authorization: `Bearer ${token}` } });
        if (r.ok) body = { ...body, expected_snapshot: (await r.json()).data.snapshot };
      }
    }
  }
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body == null ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}

async function newActor(role, companyType) {
  seq += 1;
  const email = `svc-${Date.now()}-${seq}@services.test`;
  const reg = await call('POST', '/auth/register', { email, password: 'SvcTest!2345', full_name: `Service ${seq}`, role });
  assert.equal(reg.status, 201, JSON.stringify(reg.json));
  const token = reg.json.data.accessToken;
  const co = await call('POST', '/onboarding/company', {
    name_ar: `شركة خدمة ${seq}`, name_en: `Service Co ${seq}`, type: companyType,
    address: `${seq} Service Street`, governorate_id: 1,
  }, token);
  assert.equal(co.status, 201, JSON.stringify(co.json));
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4 fixture')], { type: 'application/pdf' }), `reg-${seq}.pdf`);
  form.append('purpose', 'document');
  const up = await fetch(`${base}/files`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const uploaded = await up.json();
  assert.equal(up.status, 201, JSON.stringify(uploaded));
  const biz = await call('PATCH', '/onboarding/business', {
    commercial_reg: `CR-SVC-${seq}`, tax_id: `TX-SVC-${seq}`, document_file_ids: [uploaded.data.id],
  }, token);
  assert.equal(biz.status, 200, JSON.stringify(biz.json));
  return { email, token, companyId: co.json.data.company_id, role, fileId: uploaded.data.id };
}

/** A quote on a fresh RFQ, optionally offering installation. */
async function newQuote({ buyer, supplier, installation = false, lines = [{ description: 'بند', qty: 2, unit_price: 500 }], services = 300 }) {
  const rfq = await call('POST', '/rfqs', {
    buyer_company_id: buyer.companyId, title: `Svc RFQ ${Date.now()}`,
    items: [{ description: 'بند', qty: 2 }], recipient_company_ids: [supplier.companyId],
  }, buyer.token);
  assert.equal(rfq.status, 201, JSON.stringify(rfq.json));
  const body = {
    supplier_company_id: supplier.companyId,
    lines: lines.map((l) => ({ ...l, currency: 'EGP' })),
    add_ons: services ? [{ kind: 'services', amount: services, currency: 'EGP' }] : [],
  };
  if (installation) {
    body.installation_available = true;
    body.installation_scope = 'تركيب واختبار';
    body.installation_days = 2;
  }
  const q = await call('POST', `/rfqs/${rfq.json.data.id}/quotes`, body, supplier.token);
  assert.equal(q.status, 201, JSON.stringify(q.json));
  return q.json.data;
}

before(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  db = require('../src/db');
  flags = require('../src/flags');
  const app = require('../src/app');
  await new Promise((r) => { server = app.listen(0, '0.0.0.0', r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  A.buyer = await newActor('factory', 'factory');
  A.supplier = await newActor('supplier', 'supplier');
  A.installer = await newActor('installer', 'installer');
  A.otherInstaller = await newActor('installer', 'installer');

  // Declared but NOT activated: every test below starts from the same state, so the
  // order the tests run in cannot decide whether they pass.
  for (const actor of [A.installer, A.otherInstaller]) {
    const d = await call('POST', '/providers/me', {
      capability: 'installation', lead_days: 5, governorate_ids: [1],
    }, actor.token);
    assert.equal(d.status, 201, JSON.stringify(d.json));
    assert.equal(d.json.data.status, 'pending_review', 'declaring does not activate');
  }
});

after(() => {
  if (server) server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ── 1. THE REGRESSION BASELINE (written before the change) ───────────────────
test('regression: a cart WITHOUT installation totals exactly what it does today', async () => {
  // Pinned before the checkout change. If adding service orders moves these numbers,
  // buyers are invoiced differently and this fails.
  const quote = await newQuote({ buyer: A.buyer, supplier: A.supplier, installation: false });
  const add = await call('POST', '/cart', { quote_id: quote.id, quantity: 1 }, A.buyer.token);
  assert.equal(add.status, 201, JSON.stringify(add.json));

  const cart = await call('GET', '/cart', null, A.buyer.token);
  assert.equal(cart.status, 200);
  const d = cart.json.data;
  // 2 × 500 net, 300 services, no shipping, no VAT.
  assert.equal(d.summary.net, 1000, 'net total must not move');
  assert.equal(d.summary.installation, 0, 'a cart with no installation charges nothing for it');
  assert.equal(d.items[0].line_installation, 0);

  const checkout = await call('POST', '/cart/checkout', { idempotency_key: `reg-${Date.now()}` }, A.buyer.token);
  assert.equal(checkout.status, 201, JSON.stringify(checkout.json));
  const master = checkout.json.data;
  assert.equal(Number(master.net_total), 1000);
  assert.equal(Number(master.services_total), 300);
  assert.equal(Number(master.grand_total), 1300, 'grand total must not move');
  // And no service request was invented for a cart that asked for none.
  assert.equal(db.get('SELECT COUNT(*) c FROM service_requests WHERE master_order_id = ?', [master.id]).c, 0);
});

// ── 2. Capability is a provider record, not a supplier attribute ────────────
test('provider: a company declares a capability, and it defaults to inactive', async () => {
  const fresh = await newActor('installer', 'installer');
  const before_ = await call('GET', '/providers/me', null, fresh.token);
  assert.equal(before_.status, 200);
  assert.equal(before_.json.data, null, 'a fresh company has no capability record');

  const declared = await call('POST', '/providers/me', {
    capability: 'installation',
    lead_days: 5,
    governorate_ids: [1],
    certifications: 'شهادة تركيب',
  }, fresh.token);
  assert.equal(declared.status, 201, JSON.stringify(declared.json));
  // Declaring is not the same as being eligible: an operator activates it. Otherwise a
  // company self-certifies into the marketplace.
  assert.equal(declared.json.data.status, 'pending_review');
});

// ── helpers used below ─────────────────────────────────────────────────────
async function adminToken() {
  const r = await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.data.accessToken;
}
async function enableFlag(admin, key, enabled) {
  const r = await call('PATCH', `/admin/feature-flags/${key}`, { enabled }, admin);
  assert.equal(r.status, 200, JSON.stringify(r.json));
}
async function activate(admin, companyId) {
  // Idempotent: several tests need the same provider active, and being already active
  // is not a reason to fail.
  const profile = db.get("SELECT * FROM service_provider_profiles WHERE company_id = ? AND capability = 'installation'",
    [companyId]);
  assert.ok(profile, `company ${companyId} declared no installation capability`);
  if (profile.status === 'active') return profile.id;
  const pending = await call('GET', '/providers/pending', null, admin);
  assert.equal(pending.status, 200, JSON.stringify(pending.json));
  assert.ok(pending.json.data.some((p) => Number(p.id) === Number(profile.id)),
    'an operator can see the capability awaiting review');
  const r = await call('PATCH', `/providers/${profile.id}/review`, { status: 'active' }, admin);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.data.status, 'active');
  return profile.id;
}
/** buyer + supplier whose quote offers installation; returns the checkout result. */
async function buyWithInstallation({ supplier = A.supplier, key = `co-${Date.now()}-${Math.random()}` } = {}) {
  const quote = await newQuote({ buyer: A.buyer, supplier, installation: true, services: 300 });
  const add = await call('POST', '/cart', { quote_id: quote.id, quantity: 1, include_installation: true }, A.buyer.token);
  assert.equal(add.status, 201, JSON.stringify(add.json));
  const co = await call('POST', '/cart/checkout', { idempotency_key: key }, A.buyer.token);
  assert.equal(co.status, 201, JSON.stringify(co.json));
  return { quote, master: co.json.data };
}

// ── 3. Criterion 1: the charged service has an owner and a state ───────────
test('criterion 1: installation charged at checkout produces a service order with an owner and a state', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'services.installation', true);
  const before_ = await call('GET', '/providers/pending', null, admin);
  assert.equal(before_.status, 200, 'an operator can list capabilities awaiting review');

  const { master } = await buyWithInstallation();
  // The money is still collected exactly as before.
  assert.equal(Number(master.services_total), 300);
  assert.equal(Number(master.grand_total), 1300);

  const requests = db.query('SELECT * FROM service_requests WHERE master_order_id = ?', [master.id]);
  assert.equal(requests.length, 1, 'the installation the buyer paid for has a record');
  assert.equal(Number(requests[0].amount), 300, 'the request carries the money that was collected');
  assert.equal(requests[0].status, 'open', 'the supplier here has no active capability, so nothing is assigned yet');

  const orders = await call('GET', '/service-orders', null, A.buyer.token);
  assert.equal(orders.status, 200);
  assert.equal(orders.json.data.length, 0, 'nothing is assigned, so there is no order yet — only an open request');

  // Assigned work, read back by the buyer: owner and state both present.
  await activate(admin, A.installer.companyId);
  const assign = await call('POST', `/service-requests/${requests[0].id}/assign`,
    { provider_company_id: A.installer.companyId }, A.buyer.token);
  assert.equal(assign.status, 201, JSON.stringify(assign.json));
  assert.equal(assign.json.data.kind, 'installation');

  const after_ = await call('GET', `/service-orders/${assign.json.data.orderId}?kind=installation`, null, A.buyer.token);
  assert.equal(after_.status, 200, JSON.stringify(after_.json));
  assert.equal(Number(after_.json.data.provider_company_id), A.installer.companyId, 'has an owner');
  assert.equal(after_.json.data.status, 'pending', 'has a state');
  assert.equal(after_.json.data.events.length, 1, 'the assignment is on the trail');
});

// ── 4. Criterion 2: a third-party provider works the whole job ─────────────
test('criterion 2: a third-party installer lists, offers, wins and advances the work', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'services.installation', true);
  await activate(admin, A.installer.companyId);

  const { master } = await buyWithInstallation();
  const request = db.get('SELECT * FROM service_requests WHERE master_order_id = ?', [master.id]);
  assert.equal(request.status, 'open');

  // Listed: the request appears in the provider's marketplace view.
  const market = await call('GET', '/service-requests', null, A.installer.token);
  assert.equal(market.status, 200, JSON.stringify(market.json));
  assert.ok(market.json.data.some((r) => Number(r.id) === Number(request.id)), 'the open request is listed');

  // Another installer is NOT eligible, and does not see it.
  const otherMarket = await call('GET', '/service-requests', null, A.otherInstaller.token);
  assert.ok(!otherMarket.json.data.some((r) => Number(r.id) === Number(request.id)),
    'a company with no active capability does not see demand it cannot serve');

  const offer = await call('POST', `/service-requests/${request.id}/offers`,
    { amount: 280, lead_days: 3, note: 'جاهز خلال ٣ أيام' }, A.installer.token);
  assert.equal(offer.status, 201, JSON.stringify(offer.json));
  // A second live offer from the same company is refused.
  const dup = await call('POST', `/service-requests/${request.id}/offers`, { amount: 270 }, A.installer.token);
  assert.equal(dup.status, 400, JSON.stringify(dup.json));

  const assign = await call('POST', `/service-requests/${request.id}/assign`,
    { provider_company_id: A.installer.companyId, offer_id: offer.json.data.id }, A.buyer.token);
  assert.equal(assign.status, 201, JSON.stringify(assign.json));

  // `source='marketplace_offer'` is derived from the offer, not claimed by the buyer.
  const assignment = db.get('SELECT * FROM service_order_assignments WHERE id = ?', [assign.json.data.assignmentId]);
  assert.equal(assignment.source, 'marketplace_offer');
  const orderId = assign.json.data.orderId;

  // The provider advances the work; the buyer receives it.
  for (const [status, actor] of [['accepted', A.installer], ['scheduled', A.installer], ['in_progress', A.installer]]) {
    const r = await call('PATCH', `/service-orders/${orderId}/status?kind=installation`, { status }, actor.token);
    assert.equal(r.status, 200, `${status}: ${JSON.stringify(r.json)}`);
  }
  const receipt = await call('PATCH', `/service-orders/${orderId}/status?kind=installation`,
    { status: 'tech_receipt' }, A.buyer.token);
  assert.equal(receipt.status, 200, JSON.stringify(receipt.json));
  assert.equal(receipt.json.data.status, 'tech_receipt');

  // OD-09: no warranty period has been configured, so the warranty step refuses
  // rather than inventing one.
  const refused = await call('PATCH', `/service-orders/${orderId}/status?kind=installation`,
    { status: 'warranty' }, A.installer.token);
  assert.equal(refused.status, 409, JSON.stringify(refused.json));
  assert.equal(refused.json.error.details.code, 'warranty_not_configured',
    'the refusal names the missing setting');
  assert.equal(db.get('SELECT warranty_until FROM installation_orders WHERE id = ?', [orderId]).warranty_until, null,
    'no warranty date was invented');

  // Once an operator sets the period, the step goes through and dates the warranty.
  const set = await call('PATCH', '/settings', { key: 'service_warranty_days', value: '365' }, admin);
  assert.equal(set.status, 200, JSON.stringify(set.json));
  const warranty = await call('PATCH', `/service-orders/${orderId}/status?kind=installation`,
    { status: 'warranty' }, A.installer.token);
  assert.equal(warranty.status, 200, JSON.stringify(warranty.json));
  assert.ok(warranty.json.data.warranty_until, 'the warranty date is set only once a period exists');
  const done = await call('PATCH', `/service-orders/${orderId}/status?kind=installation`,
    { status: 'completed' }, A.buyer.token);
  assert.equal(done.status, 200, JSON.stringify(done.json));

  const trail = await call('GET', `/service-orders/${orderId}?kind=installation`, null, A.buyer.token);
  assert.deepEqual(trail.json.data.events.map((e) => e.to_status),
    ['pending', 'accepted', 'scheduled', 'in_progress', 'tech_receipt', 'warranty', 'completed'],
    'every transition is on the trail, in order');
});

// ── 5. Criterion 3: a supplier that cannot install does not swallow the job ─
test('criterion 3: a supplier without the capability leaves the request open', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'services.installation', true);
  // A.supplier has no provider profile at all.
  const engine = require('../src/services');
  assert.equal(engine.isEligible(A.supplier.companyId, 'installation').eligible, false);

  const { master } = await buyWithInstallation();
  const request = db.get('SELECT * FROM service_requests WHERE master_order_id = ?', [master.id]);
  assert.ok(request, 'the request exists even though nobody could take it');
  assert.equal(request.status, 'open', 'it stays open, not silently dropped');
  assert.equal(db.get('SELECT COUNT(*) c FROM service_order_assignments WHERE request_id = ?', [request.id]).c, 0);
});

// ── 6. Criterion 4: authorization ──────────────────────────────────────────
test('authorization: foreign providers, wrong side, missing permission, illegal transitions', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'services.installation', true);
  await activate(admin, A.installer.companyId);
  const { master } = await buyWithInstallation();
  const request = db.get('SELECT * FROM service_requests WHERE master_order_id = ?', [master.id]);
  const assign = await call('POST', `/service-requests/${request.id}/assign`,
    { provider_company_id: A.installer.companyId }, A.buyer.token);
  assert.equal(assign.status, 201, JSON.stringify(assign.json));
  const orderId = assign.json.data.orderId;

  // Another provider gets 404, not 403: existence is not an outsider's business.
  await activate(admin, A.otherInstaller.companyId);
  const foreign = await call('GET', `/service-orders/${orderId}?kind=installation`, null, A.otherInstaller.token);
  assert.equal(foreign.status, 404, JSON.stringify(foreign.json));

  // Each refusal is tested at a state where the transition IS legal, so what fails is
  // the caller's standing and not the state machine. A test that trips over the state
  // check would prove nothing about authorization.

  // pending -> accepted is legal; the buyer may not do it.
  const buyerWrong = await call('PATCH', `/service-orders/${orderId}/status?kind=installation`,
    { status: 'accepted' }, A.buyer.token);
  assert.equal(buyerWrong.status, 403, JSON.stringify(buyerWrong.json));
  await call('PATCH', `/service-orders/${orderId}/status?kind=installation`, { status: 'accepted' }, A.installer.token);

  // accepted -> in_progress skips "scheduled": refused on the state machine (409).
  const skip = await call('PATCH', `/service-orders/${orderId}/status?kind=installation`,
    { status: 'in_progress' }, A.installer.token);
  assert.equal(skip.status, 409, JSON.stringify(skip.json));

  await call('PATCH', `/service-orders/${orderId}/status?kind=installation`, { status: 'scheduled' }, A.installer.token);
  await call('PATCH', `/service-orders/${orderId}/status?kind=installation`, { status: 'in_progress' }, A.installer.token);

  // in_progress -> tech_receipt is legal; only the buyer may sign the receipt.
  const providerWrong = await call('PATCH', `/service-orders/${orderId}/status?kind=installation`,
    { status: 'tech_receipt' }, A.installer.token);
  assert.equal(providerWrong.status, 403, JSON.stringify(providerWrong.json));

  // Without `services.provide` the provider endpoints are 403.
  const buyerOffers = await call('POST', `/service-requests/${request.id}/offers`, { amount: 10 }, A.buyer.token);
  assert.equal(buyerOffers.status, 403, 'a buyer has no services.provide');
  const buyerLists = await call('GET', '/service-requests', null, A.buyer.token);
  assert.equal(buyerLists.status, 403);

  // A cancelled order cannot be advanced.
  await call('PATCH', `/service-orders/${orderId}/status?kind=installation`, { status: 'cancelled' }, A.installer.token);
  const after = await call('PATCH', `/service-orders/${orderId}/status?kind=installation`,
    { status: 'accepted' }, A.installer.token);
  assert.equal(after.status, 409, 'a cancelled order is terminal');
});

test('cancelling a master order leaves no live service order', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'services.installation', true);
  await activate(admin, A.installer.companyId);
  const { master } = await buyWithInstallation();
  const request = db.get('SELECT * FROM service_requests WHERE master_order_id = ?', [master.id]);
  const assign = await call('POST', `/service-requests/${request.id}/assign`,
    { provider_company_id: A.installer.companyId }, A.buyer.token);
  const orderId = assign.json.data.orderId;

  const cancel = await call('PATCH', `/master-orders/${master.id}/status`, { status: 'cancelled' }, A.buyer.token);
  assert.equal(cancel.status, 200, JSON.stringify(cancel.json));

  assert.equal(db.get('SELECT status FROM installation_orders WHERE id = ?', [orderId]).status, 'cancelled');
  assert.equal(db.get('SELECT status FROM service_requests WHERE id = ?', [request.id]).status, 'cancelled');
  const live = db.get(`SELECT COUNT(*) c FROM installation_orders WHERE master_order_id = ? AND status NOT IN ('cancelled','completed')`, [master.id]);
  assert.equal(live.c, 0, 'no provider is left holding work for a cancelled sale');
});

test('flag off: checkout keeps its exact old behaviour and writes no service request', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'services.installation', false);
  const { master } = await buyWithInstallation();
  // The buyer was still charged, exactly as before — the flag gates the ORDER, not the price.
  assert.equal(Number(master.services_total), 300);
  assert.equal(db.get('SELECT COUNT(*) c FROM service_requests WHERE master_order_id = ?', [master.id]).c, 0);
  await enableFlag(admin, 'services.installation', true);
});

// ── 7. The supplier may do the work — but only if it can ───────────────────
// This is the non-obvious branch: the supplier already holds the sale, yet the
// request must not be handed to it merely because it is the seller.
test('a capable supplier is assigned its own installation; an incapable one is not', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'services.installation', true);

  // A.supplier has no capability. Its bundled installation stays unowned.
  const incapable = await buyWithInstallation();
  const openReq = db.get('SELECT * FROM service_requests WHERE master_order_id = ?', [incapable.master.id]);
  assert.equal(openReq.status, 'open');
  assert.equal(db.get("SELECT COUNT(*) c FROM installation_orders WHERE request_id = ?", [openReq.id]).c, 0,
    'selling the product does not make a company an installer');

  // Give A.supplier the capability, and the same purchase is assigned to it.
  const declared = await call('POST', '/providers/me', { capability: 'installation' }, A.supplier.token);
  assert.equal(declared.status, 201, JSON.stringify(declared.json));
  await activate(admin, A.supplier.companyId);

  const capable = await buyWithInstallation();
  const req2 = db.get('SELECT * FROM service_requests WHERE master_order_id = ?', [capable.master.id]);
  assert.equal(req2.status, 'assigned');
  const assignment = db.get('SELECT * FROM service_order_assignments WHERE request_id = ?', [req2.id]);
  assert.equal(assignment.source, 'supplier_bundled', 'the supplier was chosen as provider, and it is recorded as such');
  const order = db.get('SELECT * FROM installation_orders WHERE request_id = ?', [req2.id]);
  assert.equal(order.status, 'pending', 'assigned work starts pending, not silently in progress');
  assert.equal(Number(order.provider_company_id), A.supplier.companyId);

  // The job is visible on the provider's own list with no buyer action. This endpoint
  // needs only authentication: the buyer must be able to list the same orders, so the
  // permission gate belongs on the marketplace endpoints (`/service-requests`), which
  // test 6 checks, while authority over an order is decided per company per order.
  const jobs = await call('GET', '/service-orders?kind=installation', null, A.supplier.token);
  assert.equal(jobs.status, 200, JSON.stringify(jobs.json));
  assert.ok(jobs.json.data.some((o) => Number(o.id) === Number(order.id)), 'the job is on the provider\'s list');
});

// ── 8. A buyer cannot award work to a company that cannot do it ─────────────
// The checkout path picks the supplier for itself; this is the human path, where a
// buyer names the provider. Both must apply the same eligibility rule.
test('awarding to an ineligible or non-covering provider is refused', async () => {
  const admin = await adminToken();
  await enableFlag(admin, 'services.installation', true);
  // A seller of its own, so this test does not depend on whether an earlier test
  // happened to activate A.supplier: with a capable seller checkout assigns by itself
  // and there would be no open request left to award.
  const seller = await newActor('supplier', 'supplier');
  const { master } = await buyWithInstallation({ supplier: seller });
  const request = db.get('SELECT * FROM service_requests WHERE master_order_id = ?', [master.id]);
  assert.equal(request.status, 'open', 'an incapable seller leaves the request open to award');

  // A company that declared nothing at all.
  const stranger = await newActor('supplier', 'supplier');
  const noProfile = await call('POST', `/service-requests/${request.id}/assign`,
    { provider_company_id: stranger.companyId }, A.buyer.token);
  assert.ok(noProfile.status >= 400 && noProfile.status < 500, JSON.stringify(noProfile.json));
  assert.match(JSON.stringify(noProfile.json), /not eligible/,
    'the refusal says why, so an operator is not left guessing');

  // A company that declared but has not been activated.
  const pendingCo = await newActor('installer', 'installer');
  await call('POST', '/providers/me', { capability: 'installation', governorate_ids: [1] }, pendingCo.token);
  const notActive = await call('POST', `/service-requests/${request.id}/assign`,
    { provider_company_id: pendingCo.companyId }, A.buyer.token);
  assert.equal(notActive.status, 400, JSON.stringify(notActive.json));
  assert.match(JSON.stringify(notActive.json), /pending|no active capability/);

  // Nobody was assigned by any of those attempts.
  assert.equal(db.get('SELECT COUNT(*) c FROM service_order_assignments WHERE request_id = ?', [request.id]).c, 0);
  assert.equal(db.get('SELECT status FROM service_requests WHERE id = ?', [request.id]).status, 'open');

  // A party who is not the buyer cannot award someone else's request at all.
  const intruder = await call('POST', `/service-requests/${request.id}/assign`,
    { provider_company_id: A.installer.companyId }, A.otherInstaller.token);
  assert.equal(intruder.status, 403, JSON.stringify(intruder.json));
});
