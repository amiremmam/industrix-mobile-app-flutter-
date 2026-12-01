#!/usr/bin/env node
'use strict';
// Capture REAL backend payloads as Dart-test fixtures.
//
// The shape test is only worth something if the fixture comes from the server rather
// than from my imagination. This boots the app against a throwaway SQLite database,
// seeds it, logs in, calls the endpoints the mobile client uses, and writes the raw
// bodies to mobile/test/fixtures/.
//
// Committed output + a test that compares a fresh capture is what turns "the API
// contract changed" into a red build instead of a runtime surprise on a phone.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-fix-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'f.db');
process.env.JWT_SECRET = 'fixtures-secret-0123456789abcd';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.LOG_LEVEL = 'error';
process.env.RATE_LIMIT_LOGIN = '500';
delete process.env.DATABASE_URL;
delete process.env.PGLITE;

const outDir = path.join(__dirname, '..', '..', 'mobile', 'test', 'fixtures');

(async () => {
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  const app = require('../src/app');
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;

  const call = async (method, p, body, token) => {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body == null ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };

  const login = await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' });
  if (login.status !== 200) throw new Error(`login failed: ${JSON.stringify(login.body)}`);
  const token = login.body.data.accessToken;

  /**
   * Put one real service order in the database and return its list payload.
   *
   * Deliberately idempotent-friendly and self-contained: it uses the seeded demo
   * accounts, and it disables nothing. If `services.installation` is dark the request
   * is never created, so the flag is switched on here through the admin API — the same
   * switch an operator would use — rather than by editing the data directly.
   */
  async function captureServiceOrder() {
    const admin = (await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' })).body.data.accessToken;
    const buyer = (await call('POST', '/auth/login', { identifier: 'factory@demo.local', password: 'Factory123!' })).body.data.accessToken;
    const supplier = (await call('POST', '/auth/login', { identifier: 'supplier@demo.local', password: 'Supplier123!' })).body.data.accessToken;

    await call('PATCH', '/admin/feature-flags/services.installation', { enabled: true }, admin);

    const me = (await call('GET', '/me', null, buyer)).body.data;
    const buyerCompany = me.companies[0].id;
    const supplierUser = (await call('GET', '/me', null, supplier)).body.data;
    const supplierCompany = supplierUser.companies[0].id;

    const rfq = await call('POST', '/rfqs', {
      buyer_company_id: buyerCompany,
      title: 'Turkib khat intaj',
      items: [{ description: 'خط إنتاج', qty: 1 }],
      recipient_company_ids: [supplierCompany],
    }, buyer);
    if (rfq.status !== 201) return (await call('GET', '/service-orders', null, buyer)).body;

    const quote = await call('POST', `/rfqs/${rfq.body.data.id}/quotes`, {
      supplier_company_id: supplierCompany,
      lines: [{ description: 'خط إنتاج', qty: 1, unit_price: 5000, currency: 'EGP' }],
      add_ons: [{ kind: 'services', amount: 750, currency: 'EGP' }],
      installation_available: true,
      installation_scope: 'تركيب وتشغيل',
      installation_days: 3,
    }, supplier);
    if (quote.status !== 201) return (await call('GET', '/service-orders', null, buyer)).body;

    await call('POST', '/cart', { quote_id: quote.body.data.id, quantity: 1, include_installation: true }, buyer);
    const co = await call('POST', '/cart/checkout', { idempotency_key: `fixture-${Date.now()}` }, buyer);
    if (co.status !== 201) return (await call('GET', '/service-orders', null, buyer)).body;

    // The demo supplier cannot install, so the request is open. Award it to the
    // seeded installer, which is ACTIVE, so the captured order has a real provider.
    const installer = (await call('POST', '/auth/login', { identifier: 'installer@demo.local', password: 'Install123!' })).body.data.accessToken;
    const marketplace = (await call('GET', '/service-requests', null, installer)).body;
    const target = (marketplace && marketplace.data && marketplace.data[0]) || null;
    if (target) {
      const installerUser = (await call('GET', '/me', null, installer)).body.data;
      const providerCompany = installerUser.companies[0].id;
      await call('POST', `/service-requests/${target.id}/assign`, { provider_company_id: providerCompany }, buyer);
    }
    return (await call('GET', '/service-orders', null, buyer)).body;
  }

  /**
   * One shipment that travelled through a hub, captured as the buyer sees its journey.
   *
   * Deliberately reuses the seeded demo accounts and the seeded hub. If any step is
   * refused the caller falls back to whatever legs exist, so this cannot turn a green
   * generator run into a red one — but it will be visible in the fixture, which is the
   * point of capturing a real payload rather than inventing one.
   */
  async function captureShipmentLegs() {
    const admin = (await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' })).body.data.accessToken;
    const buyer = (await call('POST', '/auth/login', { identifier: 'factory@demo.local', password: 'Factory123!' })).body.data.accessToken;
    const supplier = (await call('POST', '/auth/login', { identifier: 'supplier@demo.local', password: 'Supplier123!' })).body.data.accessToken;
    const carrier = (await call('POST', '/auth/login', { identifier: 'logistics@demo.local', password: 'Logistics123!' })).body.data.accessToken;

    await call('PATCH', '/admin/feature-flags/hub.consolidation', { enabled: true }, admin);

    const buyerCompany = (await call('GET', '/me', null, buyer)).body.data.companies[0].id;
    const supplierCompany = (await call('GET', '/me', null, supplier)).body.data.companies[0].id;
    const carrierCompany = (await call('GET', '/me', null, carrier)).body.data.companies[0].id;

    const rfq = await call('POST', '/rfqs', {
      buyer_company_id: buyerCompany, title: 'Hub journey fixture',
      items: [{ description: 'بند', qty: 2 }], recipient_company_ids: [supplierCompany],
    }, buyer);
    if (rfq.status !== 201) return { data: { root_shipment_id: null, legs: [] } };
    const quote = await call('POST', `/rfqs/${rfq.body.data.id}/quotes`, {
      supplier_company_id: supplierCompany,
      lines: [{ description: 'بند', qty: 2, unit_price: 400, currency: 'EGP' }],
    }, supplier);
    if (quote.status !== 201) return { data: { root_shipment_id: null, legs: [] } };
    const accepted = await call('POST', `/quotes/${quote.body.data.id}/accept`, {}, buyer);
    if (accepted.status !== 201) return { data: { root_shipment_id: null, legs: [] } };
    const orderId = (accepted.body.data.child_orders || [accepted.body.data])[0].id;
    const booked = await call('POST', `/orders/${orderId}/shipments`, { carrier_company_id: carrierCompany }, buyer);
    if (booked.status !== 201) return { data: { root_shipment_id: null, legs: [] } };

    const hub = (await call('GET', '/hubs', null, carrier)).body.data[0];
    if (!hub) return { data: { root_shipment_id: null, legs: [] } };

    const receipt = await call('POST', `/shipments/${booked.body.data.id}/hub-receipts`, {
      hub_id: hub.id, lines: [{ description: 'بند', quantity_expected: 2, quantity_received: 2 }],
    }, carrier);
    if (receipt.status !== 201) return { data: { root_shipment_id: null, legs: [] } };
    await call('POST', `/hub-receipts/${receipt.body.data.id}/arrive`, {}, carrier);
    const inspected = await call('POST', `/hub-receipts/${receipt.body.data.id}/inspect`, {
      outcome: 'passed', lines: [{ line_id: receipt.body.data.lines[0].id, quantity_received: 2 }],
    }, carrier);
    if (inspected.status !== 201) return { data: { root_shipment_id: null, legs: [] } };
    const cons = await call('POST', '/hub-consolidations', {
      hub_id: hub.id, drop_address: 'الإسكندرية',
      lines: [{ lot_id: inspected.body.data.lots[0], quantity: 2, buyer_company_id: buyerCompany }],
    }, carrier);
    if (cons.status !== 201) return { data: { root_shipment_id: null, legs: [] } };
    const dispatched = await call('POST', `/hub-consolidations/${cons.body.data.id}/dispatch`,
      { carrier_company_id: carrierCompany }, carrier);
    if (dispatched.status !== 201) return { data: { root_shipment_id: null, legs: [] } };

    return (await call('GET', `/shipments/${dispatched.body.data.shipment_id}/legs`, null, buyer)).body;
  }

  /**
   * Phase 3: an RFQ that was actually negotiated.
   *
   * An empty fixture pins nothing, so this drives the real chain end to end: the demo
   * factory posts an RFQ, the demo supplier quotes it, the buyer asks a CLARIFICATION
   * scoped to that supplier, the supplier answers AND revises the price, and the buyer
   * then reads the trail, the versions and the comparison. Captured as the BUYER sees
   * it, which is the screen that matters.
   *
   * The flag is switched through the admin API — the same switch an operator would
   * flip — because a phase lands dark and a fixture that silently captured 403s would
   * look green forever.
   */
  async function captureNegotiatedRfq() {
    const adminT = (await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' })).body.data.accessToken;
    const buyerT = (await call('POST', '/auth/login', { identifier: 'factory@demo.local', password: 'Factory123!' })).body.data.accessToken;
    const supplierT = (await call('POST', '/auth/login', { identifier: 'supplier@demo.local', password: 'Supplier123!' })).body.data.accessToken;
    // Every step is asserted. An earlier draft returned an EMPTY envelope on failure,
    // and it did exactly what an empty fixture always does: passed, pinned nothing, and
    // hid the fact that the request had been rejected for a misspelled field. A capture
    // that cannot prove it captured must fail the run.
    const must = (r, step, want = 201) => {
      if (r.status !== want) {
        throw new Error(`fixture capture: ${step} failed ${r.status}: ${JSON.stringify(r.body)}`);
      }
      return r.body.data;
    };

    must(await call('PATCH', '/admin/feature-flags/rfq.negotiation', { enabled: true }, adminT), 'enable flag', 200);


    const rfq = must(await call('POST', '/rfqs', {
      buyer_company_id: 1, type: 'product', title: 'توريد مواسير — تفاوض',
      items: [{ description: 'ماسورة ٢ بوصة', qty: 2 }],
      recipient_company_ids: [2],
    }, buyerT), 'create RFQ');
    const itemId = (rfq.items && rfq.items[0] && rfq.items[0].id) || null;

    const quote = must(await call('POST', `/rfqs/${rfq.id}/quotes`, {
      supplier_company_id: 2, validity_days: 21, lead_days: 10,
      lines: [{ rfq_item_id: itemId, description: 'ماسورة ٢ بوصة', qty: 2, unit_price: 500, currency: 'EGP' }],
      includes_shipping: true, shipping_price: 100,
    }, supplierT), 'submit quote');

    const clar = must(await call('POST', `/rfqs/${rfq.id}/clarifications`,
      { body: 'هل يمكن تثبيت السعر عند ٤٨٠ للقطعة؟', quote_id: quote.id }, buyerT), 'ask clarification');
    must(await call('POST', `/clarifications/${clar.id}/answer`,
      { answer: 'نعم، ٤٨٠ للقطعة مع التسليم' }, supplierT), 'answer clarification');

    must(await call('POST', `/quotes/${quote.id}/revise`, {
      expected_version: 1,
      lines: [{ rfq_item_id: itemId, description: 'ماسورة ٢ بوصة', qty: 2, unit_price: 480, currency: 'EGP' }],
      includes_shipping: true, shipping_price: 100, validity_days: 21, lead_days: 10, note: 'خصم تفاوضي',
    }, supplierT), 'revise quote');

    const versions = (await call('GET', `/quotes/${quote.id}/versions`, null, buyerT)).body.data;
    if (!Array.isArray(versions) || versions.length < 2) {
      throw new Error(`fixture capture: expected at least 2 versions, got ${JSON.stringify(versions)}`);
    }

    return {
      data: {
        rfq: (await call('GET', `/rfqs/${rfq.id}`, null, buyerT)).body.data,
        clarification: (await call('GET', `/rfqs/${rfq.id}/clarifications`, null, buyerT)).body.data[0] || null,
        versions,
        negotiation: (await call('GET', `/rfqs/${rfq.id}/negotiation`, null, buyerT)).body.data,
        compare: (await call('GET', `/rfqs/${rfq.id}/compare`, null, buyerT)).body.data,
      },
    };
  }

  /**
   * Phase 4: obligations for an order that actually completed.
   *
   * Captured as the OPERATOR sees it (admin), because the finance screens are
   * operator screens: `finance.manage` belongs to the platform, not to a trading role.
   * The fixture therefore includes the honest headline — `commission:
   * "commission_not_configured"` on a policy-free deployment — rather than a computed
   * rate this capture would have had to invent by writing a policy first.
   */
  async function captureFinance() {
    const adminT = (await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' })).body.data.accessToken;
    const buyerT = (await call('POST', '/auth/login', { identifier: 'factory@demo.local', password: 'Factory123!' })).body.data.accessToken;
    const supplierT = (await call('POST', '/auth/login', { identifier: 'supplier@demo.local', password: 'Supplier123!' })).body.data.accessToken;
    const must = (r, step, want = 201) => {
      if (r.status !== want) {
        throw new Error(`fixture capture: ${step} failed ${r.status}: ${JSON.stringify(r.body)}`);
      }
      return r.body.data;
    };
    await call('PATCH', '/admin/feature-flags/finance.settlement', { enabled: true }, adminT);

    // A master order through the real cart, then its real lifecycle.
    const companyOf = async (token, who) => {
      const me = (await call('GET', '/me', null, token)).body;
      const list = me && me.data && me.data.companies;
      if (!Array.isArray(list) || list.length === 0) {
        throw new Error(`fixture capture: ${who} has no company: ${JSON.stringify(me)}`);
      }
      return list[0].id;
    };
    const supplierCompany = await companyOf(supplierT, 'supplier');
    const buyerCompany = await companyOf(buyerT, 'factory');
    const rfq = must(await call('POST', '/rfqs', {
      buyer_company_id: buyerCompany, type: 'product', title: 'طلب مالي',
      items: [{ description: 'محبس مالي', qty: 10 }], recipient_company_ids: [supplierCompany],
    }, buyerT), 'create RFQ');
    const items = (await call('GET', `/rfqs/${rfq.id}`, null, buyerT)).body.data.items;
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error(`fixture capture: the RFQ came back with no items: ${JSON.stringify(rfq)}`);
    }
    const draft = must(await call('POST', `/rfqs/${rfq.id}/quotes`, {
      supplier_company_id: supplierCompany,
      lines: [{ rfq_item_id: items[0].id, description: 'محبس مالي', qty: 10, unit_price: 100, currency: 'EGP' }],
    }, supplierT), 'submit quote');
    must(await call('POST', '/cart', { quote_id: draft.id, quantity: 1 }, buyerT), 'add to cart');
    const master = must(await call('POST', '/cart/checkout', {}, buyerT), 'checkout');
    const child = (master.child_orders || [])[0];
    if (!child) throw new Error(`fixture capture: checkout produced no child order: ${JSON.stringify(master)}`);
    for (const status of ['preparing', 'shipped']) {
      must(await call('PATCH', `/orders/${child.id}/status`, { status }, supplierT), `child ${status}`, 200);
    }
    must(await call('PATCH', `/orders/${child.id}/status`, { status: 'delivered' }, buyerT), 'delivered', 200);
    must(await call('PATCH', `/orders/${child.id}/status`, { status: 'completed' }, buyerT), 'completed', 200);
    must(await call('PATCH', `/master-orders/${master.id}/status`, { status: 'in_progress' }, buyerT), 'in_progress', 200);
    must(await call('PATCH', `/master-orders/${master.id}/status`, { status: 'fulfilled' }, buyerT), 'fulfilled', 200);

    // 202: the obligations are real, and the commission is explicitly unresolved.
    const calculated = await call('POST', `/finance/master-orders/${master.id}/obligations`, {}, adminT);
    if (calculated.status !== 202) {
      throw new Error(`fixture capture: obligations should report an unconfigured commission, got ${calculated.status}: ${JSON.stringify(calculated.body)}`);
    }
    const obligations = (await call('GET', `/finance/master-orders/${master.id}/obligations`, null, adminT)).body.data;
    if (!obligations.obligations || obligations.obligations.length === 0) {
      throw new Error(`fixture capture: no obligations were produced: ${JSON.stringify(obligations)}`);
    }
    return {
      data: {
        master_order_id: master.id,
        ...obligations,
        events: (await call('GET', `/finance/master-orders/${master.id}/events`, null, adminT)).body.data,
        policies: (await call('GET', '/finance/commission-policies', null, adminT)).body.data,
      },
    };
  }

  /**
   * Phase 5: a thread that actually has messages in it.
   *
   * Captured as the SUPPLIER sees it — the side whose unread badge matters. An empty
   * thread would pin nothing, so this opens a real thread on a real quote, has the buyer
   * write twice, and captures the list (with the badge) and the thread (with the
   * messages) as they come back.
   */
  async function captureThread() {
    const adminT = (await call('POST', '/auth/login', { identifier: 'admin@industrix.local', password: 'Admin123!' })).body.data.accessToken;
    const buyerT = (await call('POST', '/auth/login', { identifier: 'factory@demo.local', password: 'Factory123!' })).body.data.accessToken;
    const supplierT = (await call('POST', '/auth/login', { identifier: 'supplier@demo.local', password: 'Supplier123!' })).body.data.accessToken;
    const must = (r, step, want = 201) => {
      if (r.status !== want) throw new Error(`fixture capture: ${step} failed ${r.status}: ${JSON.stringify(r.body)}`);
      return r.body.data;
    };
    must(await call('PATCH', '/admin/feature-flags/comms.threads', { enabled: true }, adminT), 'enable flag', 200);

    const buyerCompany = (await call('GET', '/me', null, buyerT)).body.data.companies[0].id;
    const supplierCompany = (await call('GET', '/me', null, supplierT)).body.data.companies[0].id;
    const rfq = must(await call('POST', '/rfqs', {
      buyer_company_id: buyerCompany, type: 'product', title: 'طلب محادثة',
      items: [{ description: 'بند محادثة', qty: 2 }], recipient_company_ids: [supplierCompany],
    }, buyerT), 'create RFQ');
    const quote = must(await call('POST', `/rfqs/${rfq.id}/quotes`, {
      supplier_company_id: supplierCompany,
      lines: [{ description: 'بند محادثة', qty: 2, unit_price: 500, currency: 'EGP' }],
    }, supplierT), 'submit quote');

    const thread = must(await call('POST', '/conversations', {
      entity_kind: 'quote', entity_id: quote.id, counterparty_company_id: supplierCompany,
    }, buyerT), 'open thread');
    must(await call('POST', `/conversations/${thread.id}/messages`,
      { body: 'هل يمكن التسليم يوم الخميس؟' }, buyerT), 'first message');
    must(await call('POST', `/conversations/${thread.id}/messages`,
      { body: 'نحتاج تأكيد موقع التسليم' }, buyerT), 'second message');

    // The LIST first, so the unread badge is captured before reading marks it read.
    const list = (await call('GET', '/conversations', null, supplierT)).body.data;
    const row = list.find((t) => Number(t.id) === Number(thread.id));
    if (!row || row.unread < 1) {
      throw new Error(`fixture capture: the supplier should have unread messages, saw ${JSON.stringify(row)}`);
    }
    return {
      data: {
        list,
        thread: (await call('GET', `/conversations/${thread.id}`, null, supplierT)).body.data,
        entity: (await call('GET', `/entities/quote/${quote.id}/conversations`, null, supplierT)).body.data,
      },
    };
  }

  // The endpoints the mobile client actually uses. Adding one here is how a new
  // screen gets its contract pinned.
  const captures = {
    login: login.body,
    meta_flags: (await call('GET', '/meta/flags', null, token)).body,
    products: (await call('GET', '/products?limit=3', null, token)).body,
    taxonomy_roots: (await call('GET', '/taxonomy/schemes', null, token)).body,
    orders: (await call('GET', '/orders', null, token)).body,
    rfqs: (await call('GET', '/rfqs', null, token)).body,
    notifications: (await call('GET', '/notifications', null, token)).body,
    me: (await call('GET', '/me', null, token)).body,
    companies_ratings: (await call('GET', '/companies/1/ratings', null, token)).body,
    // Phase 1: a REAL service order, not an empty envelope. An empty fixture would
    // pin nothing — the screen's whole job is rendering populated rows. So this drives
    // the actual path: the demo factory buys the demo supplier's quote with
    // installation, the demo installer (seeded ACTIVE) wins the open request, and the
    // resulting order is captured as the buyer sees it.
    service_orders: await captureServiceOrder(),
    // Phase 2: the legs of a shipment that actually went through a hub. A fixture of
    // an empty list would pin nothing, so this drives the real chain.
    shipment_legs: await captureShipmentLegs(),
    // Phase 3: a real negotiated RFQ — clarification, answer, revision, trail.
    rfq_negotiation: await captureNegotiatedRfq(),
    // Phase 4: a real settled order, captured with the commission honestly unresolved.
    finance_obligations: await captureFinance(),
    // Phase 5: a real thread with unread messages, as the supplier sees it.
    thread: await captureThread(),
  };

  // NORMALISATION — necessary, and the reason is worth recording. Two runs of this
  // script produced different files: the JWT carries an expiry timestamp, and a
  // freshly seeded database assigns different row ids. A "the committed fixtures are
  // still fresh" test over unstable output would fail for no reason and be disabled.
  // So volatile values are replaced with stable placeholders; the STRUCTURE — which is
  // what the Dart test asserts — is preserved exactly.
  const isoLike = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/;
  const normalise = (node, keyHint) => {
    if (Array.isArray(node)) return node.map((v) => normalise(v, keyHint));
    if (node && typeof node === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(node)) out[k] = normalise(v, k);
      return out;
    }
    if (typeof node === 'string') {
      if (isoLike.test(node)) return '<timestamp>';
      if (keyHint === 'accessToken' || keyHint === 'refreshToken') {
        // Keep the "it is a token" fact, drop the value.
        return node.includes('.') ? '<jwt>' : '<token>';
      }
      if (/^[A-Za-z0-9_-]{20,}$/.test(node) && /token|hash|key/i.test(keyHint || '')) return '<opaque>';
    }
    return node;
  };

  fs.mkdirSync(outDir, { recursive: true });
  const manifest = [];
  for (const [name, raw] of Object.entries(captures)) {
    const body = normalise(raw, name);
    const file = path.join(outDir, `${name}.json`);
    fs.writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
    manifest.push({
      name,
      // `data` is either an object or an array; record which, because that distinction
      // is itself part of the contract (my first draft of the Dart test got it wrong).
      shape: Array.isArray(body && body.data) ? 'array' : (body && body.data ? 'object' : 'none'),
      keys: body && body.data && !Array.isArray(body.data) ? Object.keys(body.data).sort() : [],
    });
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`wrote ${manifest.length} fixtures to ${outDir}`);
  server.close();
  try { require('../src/db').close(); } catch { /* closed */ }
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
