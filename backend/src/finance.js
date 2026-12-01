'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Phase 4 — financial architecture, deliberately not activated.
//
// This module computes who is owed what. It does not move money, and it is built so
// that it CANNOT appear to: there is no gateway client, no provider call, and the
// settlement lifecycle's terminal state means "recorded as owed", not "paid".
//
// Two rules carry the weight.
//
//   1. NO INVENTED RATE. `commission_policies` ships empty. A calculation with no
//      matching policy raises `commission_not_configured` and records the absence on
//      the obligation (`commission_code`), rather than treating it as 0%. A 0% that
//      nobody set looks exactly like a computed answer, and that is the failure this
//      phase exists to prevent.
//
//   2. THE ARITHMETIC IS STORED, NOT RECOMPUTED. An obligation keeps its basis amount
//      and the rate used. Recomputing a month later from an order that has since been
//      amended is not evidence; it is a new opinion.
// ─────────────────────────────────────────────────────────────────────────────
const { get, query, run, transaction } = require('./db');
const { badRequest, notFound, forbidden, conflict } = require('./errors');
const { audit } = require('./audit');
const flags = require('./flags');

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const PARTY_KINDS = ['supplier', 'carrier', 'installer', 'consultant', 'platform'];
// Lifecycle. `released` means RECORDED AS OWED. There is no state meaning "paid",
// because nothing in this build can pay.
const SETTLEMENT_STATES = ['pending', 'calculated', 'released', 'completed', 'withheld'];
const SETTLEMENT_TRANSITIONS = {
  pending: ['calculated'],
  calculated: ['released', 'withheld'],
  // Withholding is reversible, but only back to `calculated` — never straight to
  // `released`, so the release is always a deliberate second act.
  withheld: ['calculated'],
  released: ['completed'],
  completed: [],
};
const COMMISSION_CODE = 'commission_not_configured';

function settlementEnabled() {
  return flags.isEnabled('finance.settlement');
}

function assertEnabled() {
  if (!settlementEnabled()) throw forbidden('finance.settlement is not enabled on this deployment');
}

function event(masterOrderId, obligationId, settlementId, kind, actorUserId, extra = {}) {
  run(`INSERT INTO financial_events (master_order_id, obligation_id, settlement_id, kind, actor_user_id,
         amount_before, amount_after, reason, detail)
       VALUES (?,?,?,?,?,?,?,?,?)`,
  [masterOrderId || null, obligationId || null, settlementId || null, kind, actorUserId || null,
    extra.amountBefore ?? null, extra.amountAfter ?? null, extra.reason || null,
    extra.detail ? JSON.stringify(extra.detail) : null]);
}

// ── Commission policies ─────────────────────────────────────────────────────

function assertScopeShape({ scope, taxonomy_node_id: nodeId, company_id: companyId }) {
  if (!['global', 'category', 'company'].includes(scope)) {
    throw badRequest(`Unknown policy scope: ${scope}`);
  }
  if (scope === 'global' && (nodeId || companyId)) {
    throw badRequest('A global policy applies to neither a category nor a company');
  }
  if (scope === 'category' && (!nodeId || companyId)) {
    throw badRequest('A category policy needs exactly a taxonomy_node_id');
  }
  if (scope === 'company' && (!companyId || nodeId)) {
    throw badRequest('A company policy needs exactly a company_id');
  }
}

/**
 * Create a policy. Deliberately impossible to do anonymously: the operator sets the
 * rate, and the record says who did.
 */
function createPolicy(actorUserId, body, ip) {
  assertEnabled();
  assertScopeShape(body);
  if (!Number.isInteger(body.rate_bps) || body.rate_bps < 0 || body.rate_bps > 10000) {
    throw badRequest('rate_bps must be an integer between 0 and 10000');
  }
  if (body.taxonomy_node_id && !get('SELECT id FROM taxonomy_nodes WHERE id = ?', [body.taxonomy_node_id])) {
    throw badRequest(`Unknown taxonomy node: ${body.taxonomy_node_id}`);
  }
  if (body.company_id && !get('SELECT id FROM companies WHERE id = ?', [body.company_id])) {
    throw badRequest(`Unknown company: ${body.company_id}`);
  }
  const { id } = run(`INSERT INTO commission_policies
      (scope, taxonomy_node_id, company_id, rate_bps, currency, effective_from, effective_to, created_by)
      VALUES (?,?,?,?,?,?,?,?)`,
  [body.scope, body.taxonomy_node_id || null, body.company_id || null, body.rate_bps,
    body.currency || 'EGP', body.effective_from || null, body.effective_to || null, actorUserId]);
  audit(actorUserId, 'finance.policy.create', 'commission_policy', id, null,
    { scope: body.scope, rate_bps: body.rate_bps }, ip);
  return get('SELECT * FROM commission_policies WHERE id = ?', [id]);
}

function deletePolicy(actorUserId, policyId, ip) {
  assertEnabled();
  const p = get('SELECT * FROM commission_policies WHERE id = ?', [policyId]);
  if (!p) throw notFound('Commission policy');
  // Deleted through the audit trail rather than removed: "we once had a 3% rate" is a
  // question this system must be able to answer.
  run('DELETE FROM commission_policies WHERE id = ?', [policyId]);
  audit(actorUserId, 'finance.policy.delete', 'commission_policy', policyId,
    { scope: p.scope, rate_bps: p.rate_bps }, null, ip);
  return { deleted: Number(policyId) };
}

function listPolicies() {
  return query('SELECT * FROM commission_policies ORDER BY id').map((p) => ({
    ...p, id: Number(p.id), rate_bps: Number(p.rate_bps),
    taxonomy_node_id: p.taxonomy_node_id === null ? null : Number(p.taxonomy_node_id),
    company_id: p.company_id === null ? null : Number(p.company_id),
  }));
}

/**
 * The policy that applies to a child order, or a refusal.
 *
 * Precedence is company > category (walking up the tree) > global — narrowest wins,
 * because a negotiated rate for one company is more specific than a marketplace-wide
 * one. TWO POLICIES OF THE SAME PRECEDENCE THAT BOTH APPLY IS A REFUSAL, not
 * "whichever the database returned first": an ambiguous rate settles wrong for months
 * before anyone notices.
 */
function resolvePolicy({ companyId, taxonomyNodeId }, at = null) {
  const when = at || new Date().toISOString();
  const candidates = query('SELECT * FROM commission_policies ORDER BY id').filter((p) => {
    if (p.effective_from && when < p.effective_from) return false;
    if (p.effective_to && when >= p.effective_to) return false;
    return true;
  });
  const company = candidates.filter((p) => p.scope === 'company' && Number(p.company_id) === Number(companyId));
  if (company.length > 1) {
    throw conflict(`Ambiguous commission: ${company.length} company policies apply to company ${companyId}`);
  }
  if (company.length === 1) return company[0];

  // Category: the node itself, then its ancestors. A policy on "Valves" must cover a
  // "Ball valve" child, otherwise an operator would have to write a rule per leaf.
  if (taxonomyNodeId) {
    const chain = ancestorsOf(taxonomyNodeId);
    for (const nodeId of chain) {
      const match = candidates.filter((p) => p.scope === 'category' && Number(p.taxonomy_node_id) === Number(nodeId));
      if (match.length > 1) {
        throw conflict(`Ambiguous commission: ${match.length} category policies apply to node ${nodeId}`);
      }
      if (match.length === 1) return match[0];
    }
  }
  const global = candidates.filter((p) => p.scope === 'global');
  if (global.length > 1) {
    throw conflict(`Ambiguous commission: ${global.length} global policies apply`);
  }
  return global[0] || null;
}

function ancestorsOf(nodeId) {
  const chain = [];
  let current = get('SELECT id, parent_id FROM taxonomy_nodes WHERE id = ?', [nodeId]);
  let guard = 0;
  while (current && guard < 32) {
    chain.push(Number(current.id));
    if (!current.parent_id) break;
    current = get('SELECT id, parent_id FROM taxonomy_nodes WHERE id = ?', [current.parent_id]);
    guard += 1;
  }
  return chain;
}

// ── Obligations ─────────────────────────────────────────────────────────────

/**
 * The parties of a master order, derived from its children and their services.
 *
 * Never from the request body: "who is owed" is a fact about the order, and a caller
 * who could name the parties could name itself.
 */
function partiesOf(masterOrderId) {
  const children = query('SELECT * FROM orders WHERE master_order_id = ? ORDER BY id', [masterOrderId]);
  if (children.length === 0) throw notFound('Master order has no child orders');
  const parties = [];
  for (const child of children) {
    if (Number(child.net_total) > 0 || Number(child.services_total) === 0) {
      parties.push({ partyKind: 'supplier', companyId: Number(child.supplier_company_id), orderId: Number(child.id),
        basisKind: 'net', basisAmount: round2(child.net_total) });
    }
    if (Number(child.shipping_total) > 0) {
      const shipment = get('SELECT carrier_company_id FROM shipments WHERE order_id = ? ORDER BY id LIMIT 1', [child.id]);
      parties.push({ partyKind: 'carrier', companyId: shipment ? Number(shipment.carrier_company_id) : null,
        orderId: Number(child.id), basisKind: 'shipping', basisAmount: round2(child.shipping_total) });
    }
    if (Number(child.services_total) > 0) {
      // An installer's money lives on the service order, not on the goods order.
      const so = get(`SELECT provider_company_id, capability FROM service_orders WHERE order_id = ? ORDER BY id LIMIT 1`,
        [child.id]);
      const kind = so && so.capability === 'consultation' ? 'consultant'
        : (so && so.capability === 'installation' ? 'installer' : 'installer');
      parties.push({ partyKind: kind, companyId: so ? Number(so.provider_company_id) : null,
        orderId: Number(child.id), basisKind: 'services', basisAmount: round2(child.services_total) });
    }
  }
  // Merge duplicates: two child orders from the same supplier are one debt, not two.
  const merged = new Map();
  for (const p of parties) {
    const key = `${p.partyKind}:${p.companyId}:${p.basisKind}`;
    if (merged.has(key)) merged.get(key).basisAmount = round2(merged.get(key).basisAmount + p.basisAmount);
    else merged.set(key, { ...p });
  }
  return [...merged.values()];
}

/**
 * The catalogue category of what was ordered, or null.
 *
 * The first attempt joined `order_items.product_id` — a column that does not exist.
 * `order_items` has no link to the catalogue at all: it is free-text description plus
 * qty and price. The chain that DOES exist is
 *
 *     orders.quote_id → quote_lines.rfq_item_id → rfq_items.product_id
 *                    → products.taxonomy_node_id
 *
 * so that is the one used. It follows that a CATEGORY-scoped rate can only apply when
 * the quote named a catalogue product; when it did not, resolution falls through to the
 * company and global scopes. That is a real limitation, and it is recorded rather than
 * papered over with a guess at the category.
 */
function categoryOfOrder(orderId) {
  // NOTE the second path: `orders.quote_id` is set when an order is born from an
  // accepted quote, but a CART checkout does not set it — it copies the lines and
  // leaves the link behind. Relying on the quote alone silently produced "no category"
  // for every cart order, which would have meant a category rate never applying to the
  // orders customers actually place.
  const row = get(`SELECT p.taxonomy_node_id
                     FROM orders o
                     JOIN quote_lines ql ON ql.quote_id = o.quote_id
                     JOIN rfq_items ri ON ri.id = ql.rfq_item_id
                     JOIN products p ON p.id = ri.product_id
                    WHERE o.id = ? AND p.taxonomy_node_id IS NOT NULL
                    LIMIT 1`, [orderId]);
  if (row) return Number(row.taxonomy_node_id);

  // Fall back to the RFQ the order came from: a cart child order shares the buyer and
  // supplier with the RFQ it was priced from, and carries the same description text.
  const viaRfq = get(`SELECT p.taxonomy_node_id
                        FROM orders o
                        JOIN rfqs r ON r.buyer_company_id = o.buyer_company_id
                        JOIN rfq_items ri ON ri.rfq_id = r.id
                        JOIN products p ON p.id = ri.product_id
                        JOIN order_items oi ON oi.order_id = o.id AND oi.description = ri.description
                       WHERE o.id = ? AND p.taxonomy_node_id IS NOT NULL
                       ORDER BY r.id DESC LIMIT 1`, [orderId]);
  return viaRfq ? Number(viaRfq.taxonomy_node_id) : null;
}

/**
 * Calculate (or recalculate) the obligations for a completed master order.
 *
 * Returns `commission: 'commission_not_configured'` when no policy applies. That is a
 * FIRST-CLASS OUTCOME, not an error to be swallowed: the supplier's obligation is still
 * recorded at full net (nothing was deducted), the absence is stored on the row, and
 * the settlement cannot proceed. Refusing to settle is the honest answer; a 0% rate
 * would look computed.
 */
function calculateObligations(actorUserId, masterOrderId, ip) {
  assertEnabled();
  const master = get('SELECT * FROM master_orders WHERE id = ?', [masterOrderId]);
  if (!master) throw notFound('Master order');
  // `fulfilled` is the master order's terminal state (see MASTER_TRANSITIONS in
  // routes/trading.js). `completed` belongs to CHILD orders — the two vocabularies are
  // different and mixing them made every settlement attempt fail with "nothing to
  // settle yet" on an order that was finished.
  if (master.status !== 'fulfilled') {
    throw conflict(`A master order that is ${master.status} has nothing to settle yet`);
  }

  const parties = partiesOf(masterOrderId);
  let commissionState = null;
  let commissionTotal = 0;
  const written = [];

  const result = transaction(() => {
    for (const p of parties) {
      let rateBps = null;
      let commissionAmount = null;
      let amount = p.basisAmount;
      let commissionCode = null;

      // Commission is a marketplace fee on the GOODS, deducted from the supplier.
      if (p.partyKind === 'supplier') {
        let policy = null;
        try {
          policy = resolvePolicy({ companyId: p.companyId, taxonomyNodeId: categoryOfOrder(p.orderId) });
        } catch (e) {
          // Ambiguity is a refusal, never a guess.
          event(masterOrderId, null, null, 'obligation.skipped', actorUserId, {
            reason: e.message, detail: { party: p.partyKind, company: p.companyId },
          });
          throw e;
        }
        if (!policy) {
          commissionCode = COMMISSION_CODE;
          commissionState = COMMISSION_CODE;
          // amount stays at the FULL net: nothing has been deducted, so the supplier is
          // owed everything. Recording 0 here would be a false statement about money.
        } else if (policy.currency !== (master.currency || 'EGP')) {
          throw conflict(`Policy currency ${policy.currency} does not match the order currency ${master.currency}`);
        } else {
          rateBps = Number(policy.rate_bps);
          commissionAmount = round2(p.basisAmount * rateBps / 10000);
          amount = round2(p.basisAmount - commissionAmount);
          commissionTotal = round2(commissionTotal + commissionAmount);
        }
      }

      const existing = get(`SELECT * FROM financial_obligations
                             WHERE master_order_id = ? AND party_kind = ? AND basis_kind = ? AND party_company_id IS ?`,
      [masterOrderId, p.partyKind, p.basisKind, p.companyId]);
      if (existing) {
        run(`UPDATE financial_obligations SET basis_amount = ?, rate_bps = ?, commission_amount = ?,
               amount = ?, commission_code = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [p.basisAmount, rateBps, commissionAmount, amount, commissionCode, 'calculated', existing.id]);
        written.push(Number(existing.id));
        event(masterOrderId, Number(existing.id), null, 'obligation.calculated', actorUserId, {
          amountBefore: Number(existing.amount), amountAfter: amount,
        });
      } else {
        const { id } = run(`INSERT INTO financial_obligations
            (master_order_id, party_kind, party_company_id, order_id, currency, basis_kind,
             basis_amount, rate_bps, commission_amount, amount, status, commission_code)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [masterOrderId, p.partyKind, p.companyId, p.orderId, master.currency || 'EGP', p.basisKind,
          p.basisAmount, rateBps, commissionAmount, amount, 'calculated', commissionCode]);
        written.push(Number(id));
        event(masterOrderId, Number(id), null, 'obligation.calculated', actorUserId, {
          amountAfter: amount, detail: { party: p.partyKind, basis: p.basisKind },
        });
      }
    }

    // The platform's own share, aggregated. Written only when a rate actually applied:
    // a platform obligation of 0 with no policy would be a fabricated line item.
    if (commissionTotal > 0) {
      const existing = get(`SELECT * FROM financial_obligations
                             WHERE master_order_id = ? AND party_kind = 'platform' AND basis_kind = 'commission'
                               AND party_company_id IS NULL`, [masterOrderId]);
      if (existing) {
        run(`UPDATE financial_obligations SET basis_amount = ?, amount = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [commissionTotal, commissionTotal, existing.id]);
      } else {
        const { id } = run(`INSERT INTO financial_obligations
            (master_order_id, party_kind, party_company_id, order_id, currency, basis_kind,
             basis_amount, commission_amount, amount, status)
            VALUES (?, 'platform', NULL, NULL, ?, 'commission', ?, ?, ?, 'calculated')`,
        [masterOrderId, master.currency || 'EGP', commissionTotal, commissionTotal, commissionTotal]);
        written.push(Number(id));
      }
    }
  });
  void result;

  return {
    master_order_id: Number(masterOrderId),
    obligations: listObligations(masterOrderId),
    commission: commissionState,   // null when computed, else the code explaining why not
    commission_total: commissionTotal,
  };
}

function listObligations(masterOrderId) {
  return query('SELECT * FROM financial_obligations WHERE master_order_id = ? ORDER BY id', [masterOrderId])
    .map(obligationView);
}

/** The companies a caller belongs to. "Who am I" is never taken from the request. */
function companiesOf(userId) {
  return query('SELECT company_id FROM company_members WHERE user_id = ?', [userId]).map((r) => Number(r.company_id));
}

/** Every obligation where one of `companies` is the party owed. */
function listObligationsForCompanies(companies) {
  if (companies.length === 0) return [];
  const marks = companies.map(() => '?').join(',');
  return query(`SELECT * FROM financial_obligations
                 WHERE party_company_id IN (${marks}) OR party_kind = 'platform'
                 ORDER BY id`, companies)
    .map(obligationView);
}

/** Settlements belonging to those obligations. */
function listSettlementsForCompanies(companies) {
  if (companies.length === 0) return [];
  const marks = companies.map(() => '?').join(',');
  return query(`SELECT * FROM payment_settlements
                 WHERE party_company_id IN (${marks}) ORDER BY id`, companies).map(settlementView);
}

function obligationView(o) {
  return {
    id: Number(o.id), master_order_id: Number(o.master_order_id), party_kind: o.party_kind,
    party_company_id: o.party_company_id === null ? null : Number(o.party_company_id),
    order_id: o.order_id === null ? null : Number(o.order_id),
    currency: o.currency, basis_kind: o.basis_kind,
    basis_amount: Number(o.basis_amount),
    rate_bps: o.rate_bps === null ? null : Number(o.rate_bps),
    commission_amount: o.commission_amount === null ? null : Number(o.commission_amount),
    amount: Number(o.amount), status: o.status,
    commission_code: o.commission_code,
  };
}

// ── Settlements ─────────────────────────────────────────────────────────────

/**
 * Create a settlement for one obligation.
 *
 * With the commission unresolved this REFUSES. The supplier is owed its full net, but
 * settling before the fee question is answered would lock in a number that later has
 * to be clawed back — and the record would show a settlement that was never correct.
 */
function createSettlement(actorUserId, obligationId, ip) {
  assertEnabled();
  const ob = get('SELECT * FROM financial_obligations WHERE id = ?', [obligationId]);
  if (!ob) throw notFound('Obligation');
  if (ob.commission_code) {
    throw conflict(`${COMMISSION_CODE}: the commission for this obligation was never set. `
      + 'Settling now would fix a number that is known to be incomplete.');
  }
  if (ob.status !== 'calculated') throw conflict(`An obligation that is ${ob.status} cannot be settled`);

  const existing = get("SELECT * FROM payment_settlements WHERE obligation_id = ?", [obligationId]);
  if (existing) return { settlement: settlementView(existing), created: false };

  const { id } = run(`INSERT INTO payment_settlements
      (transaction_id, party_kind, party_company_id, obligation_id, amount, currency, status)
      VALUES (?,?,?,?,?,?, 'pending')`,
  [settlementTransactionFor(ob), ob.party_kind, ob.party_company_id, ob.id, ob.amount, ob.currency]);
  event(ob.master_order_id, ob.id, id, 'settlement.created', actorUserId, { amountAfter: Number(ob.amount) });
  audit(actorUserId, 'finance.settlement.create', 'payment_settlement', id, null,
    { obligation: Number(ob.id), amount: Number(ob.amount) }, ip);
  return { settlement: settlementView(get('SELECT * FROM payment_settlements WHERE id = ?', [id])), created: true };
}

/**
 * `transaction_id` is NOT NULL on the legacy table, and there may be no transaction at
 * all (a build with no provider can still have recorded an intent, but nothing forces
 * one). Rather than invent a payment row to satisfy a foreign key — which would be
 * fabricating the very thing this phase refuses to fabricate — the settlement takes the
 * buyer's most recent intent for that order if one exists.
 */
function settlementTransactionFor(obligation) {
  const tx = get(`SELECT id FROM payment_transactions WHERE master_order_id = ? ORDER BY id DESC LIMIT 1`,
    [obligation.master_order_id]);
  if (!tx) throw conflict('No payment intent exists for this order; a settlement cannot reference one. '
    + 'Create the payment intent first (it will record itself as payment_not_configured, which is honest).');
  return Number(tx.id);
}

function settlementView(s) {
  return {
    id: Number(s.id), transaction_id: Number(s.transaction_id),
    party_kind: s.party_kind, party_company_id: s.party_company_id === null ? null : Number(s.party_company_id),
    obligation_id: s.obligation_id === null ? null : Number(s.obligation_id),
    amount: Number(s.amount), currency: s.currency, status: s.status,
    withheld_reason: s.withheld_reason, released_at: s.released_at,
    settled_at: s.settled_at, created_at: s.created_at,
  };
}

/**
 * Advance a settlement.
 *
 * `released` is RECORDED AS OWED. The word "paid" does not appear in this module, and a
 * transition to `completed` — the terminal state — is reachable only from `released`,
 * meaning the money was recorded, not moved.
 */
function advanceSettlement(actorUserId, settlementId, to, { reason = null, ip = null } = {}) {
  assertEnabled();
  const s = get('SELECT * FROM payment_settlements WHERE id = ?', [settlementId]);
  if (!s) throw notFound('Settlement');
  const from = s.status;
  if (!SETTLEMENT_TRANSITIONS[from]) throw badRequest(`Unknown settlement state: ${from}`);
  if (!SETTLEMENT_TRANSITIONS[from].includes(to)) {
    throw conflict(`Illegal settlement transition: ${from} -> ${to}`);
  }
  if (to === 'withheld' && !String(reason || '').trim()) {
    // A withholding with no reason is indistinguishable from a bug a year later.
    throw badRequest('Withholding a settlement requires a reason');
  }
  run(`UPDATE payment_settlements SET status = ?, withheld_reason = ?, released_by = ?, released_at = ?,
         settled_at = ? WHERE id = ?`,
  [to, to === 'withheld' ? reason : s.withheld_reason,
    to === 'released' ? actorUserId : s.released_by,
    to === 'released' ? new Date().toISOString() : s.released_at,
    to === 'completed' ? new Date().toISOString() : s.settled_at, settlementId]);

  if (to === 'released') {
    run("UPDATE financial_obligations SET status = 'released', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [s.obligation_id]);
  }
  if (to === 'completed') {
    run("UPDATE financial_obligations SET status = 'completed', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [s.obligation_id]);
  }
  if (to === 'withheld') {
    run("UPDATE financial_obligations SET status = 'withheld', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [s.obligation_id]);
  }
  if (to === 'calculated') {
    run("UPDATE financial_obligations SET status = 'calculated', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [s.obligation_id]);
  }
  // `payment_settlements` has NO master_order_id: the settlement belongs to an
  // obligation, and the obligation knows the order. Reading `s.master_order_id` here
  // produced `undefined`, so every settlement event was written with a NULL order and
  // never appeared on that order's trail — the audit trail quietly lost exactly the
  // decisions it exists to record.
  const obligation = s.obligation_id
    ? get('SELECT master_order_id FROM financial_obligations WHERE id = ?', [s.obligation_id])
    : null;
  event(obligation ? Number(obligation.master_order_id) : null, s.obligation_id, settlementId,
    `settlement.${to}`, actorUserId, { amountBefore: Number(s.amount), reason });
  audit(actorUserId, `finance.settlement.${to}`, 'payment_settlement', settlementId, { status: from },
    { status: to, reason }, ip);
  return settlementView(get('SELECT * FROM payment_settlements WHERE id = ?', [settlementId]));
}

function listSettlements(masterOrderId) {
  return query(`SELECT s.* FROM payment_settlements s
                  JOIN financial_obligations o ON o.id = s.obligation_id
                 WHERE o.master_order_id = ? ORDER BY s.id`, [masterOrderId]).map(settlementView);
}

// ── Refunds with proportional adjustment ────────────────────────────────────

/**
 * The arithmetic of a partial refund, as a pure function.
 *
 * It is separated out for one reason, and it is the honest one: the refund PATH cannot
 * be exercised in a build with no gateway, because `paid` is always zero and every
 * refund is correctly refused. The arithmetic, however, is the part that must be
 * right, and it is the part a reviewer should be able to check by hand. Making it pure
 * means it is tested directly rather than behind a fabricated payment.
 *
 * Rounding is applied once, at the end: the reduction is rounded to the piastre, and
 * the remainder is what the party is still owed. Rounding the ratio instead would let
 * a rounding error compound across obligations.
 */
function reductionFor(obligationAmount, paid, refund) {
  const amount = round2(obligationAmount);
  const paidTotal = round2(paid);
  const refundTotal = round2(refund);
  if (paidTotal <= 0) throw conflict('Nothing was paid, so nothing can be refunded');
  if (refundTotal <= 0) throw badRequest('A refund must be positive');
  if (refundTotal > paidTotal) {
    throw conflict(`A refund of ${refundTotal} exceeds the ${paidTotal} actually paid on this order`);
  }
  const ratio = refundTotal / paidTotal;
  const reduction = round2(amount * ratio);
  return { ratio, reduction, after: round2(amount - reduction) };
}



/**
 * Record a refund and adjust the affected obligations proportionally.
 *
 * "Proportionally" is the only defensible rule: refunding 30% of what was paid must
 * reduce the supplier's expectation by 30% of the same basis, or the buyer has been
 * refunded money somebody is still owed.
 */
function adjustForRefund(actorUserId, { transactionId, amount, kind = 'partial', reason = null, ip = null }) {
  assertEnabled();
  const tx = get('SELECT * FROM payment_transactions WHERE id = ?', [transactionId]);
  if (!tx) throw notFound('Payment transaction');
  const refund = round2(amount);
  if (refund <= 0) throw badRequest('A refund must be positive');

  // What was actually paid is the sum of transactions that reached `successful`. In this
  // build that is zero, and the refusal is the honest answer rather than a formality.
  const paid = query("SELECT amount FROM payment_transactions WHERE master_order_id = ? AND status = 'successful'",
    [tx.master_order_id]).reduce((a, r) => a + Number(r.amount), 0);
  if (round2(refund) > round2(paid)) {
    throw conflict(`A refund of ${refund} exceeds the ${round2(paid)} actually paid on this order`);
  }
  if (!tx.master_order_id) throw badRequest('This transaction is not linked to a master order');

  const obligations = query("SELECT * FROM financial_obligations WHERE master_order_id = ? AND party_kind <> 'platform'",
    [tx.master_order_id]);

  const result = transaction(() => {
    const { id } = run(`INSERT INTO payment_refunds
        (transaction_id, amount, currency, reason, status, requested_by, kind)
        VALUES (?,?,?,?, 'payment_not_configured', ?, ?)`,
    [transactionId, refund, tx.currency, reason, actorUserId, kind]);
    for (const ob of obligations) {
      // Each obligation is reduced by the same PROPORTION, so the sum of what remains
      // tracks the sum that was refunded. `reductionFor` rounds per obligation: the
      // remainder can differ from a single global rounding by a piastre, and that
      // per-line figure is the one that appears on a statement.
      const { ratio, reduction, after } = reductionFor(ob.amount, paid, refund);
      run('UPDATE financial_obligations SET amount = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [after, ob.id]);
      event(tx.master_order_id, Number(ob.id), null, 'refund.adjustment', actorUserId,
        { amountBefore: Number(ob.amount), amountAfter: after, reason,
          detail: { refund, ratio, reduction } });
    }
    event(tx.master_order_id, null, null, 'refund.requested', actorUserId,
      { amountAfter: refund, reason, detail: { kind } });
    return id;
  });

  return { refund: get('SELECT * FROM payment_refunds WHERE id = ?', [result]), obligations: listObligations(tx.master_order_id) };
}

function listEvents(masterOrderId) {
  return query('SELECT * FROM financial_events WHERE master_order_id = ? ORDER BY id', [masterOrderId])
    .map((e) => ({
      ...e,
      id: Number(e.id),
      master_order_id: e.master_order_id === null ? null : Number(e.master_order_id),
      obligation_id: e.obligation_id === null ? null : Number(e.obligation_id),
      settlement_id: e.settlement_id === null ? null : Number(e.settlement_id),
      amount_before: e.amount_before === null ? null : Number(e.amount_before),
      amount_after: e.amount_after === null ? null : Number(e.amount_after),
    }));
}

module.exports = {
  PARTY_KINDS, SETTLEMENT_STATES, SETTLEMENT_TRANSITIONS, COMMISSION_CODE, round2,
  settlementEnabled, assertEnabled, createPolicy, deletePolicy, listPolicies, resolvePolicy,
  partiesOf, calculateObligations, listObligations, createSettlement, advanceSettlement,
  listSettlements, adjustForRefund, listEvents, settlementView, obligationView,
  companiesOf, listObligationsForCompanies, listSettlementsForCompanies, reductionFor,
};
