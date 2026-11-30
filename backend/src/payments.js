'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Phase 9 — payments as a future-ready model, not a payment system.
//
// There is no provider SDK in this repository and no credentials. Rather than
// pretend, every transaction this module creates is persisted in the explicit
// state `payment_not_configured`, and the state machine refuses every transition
// out of it while no provider is configured. A caller cannot reach `successful`
// by asking for it: the only way in is a verified provider callback, and there is
// no provider to send one.
//
// The two things here that are real, and tested, are:
//   * idempotency — a retried request returns the original transaction rather
//     than creating a second one, enforced by a UNIQUE index, not a read-check;
//   * arithmetic — what is owed is derived server-side from the order totals.
// ─────────────────────────────────────────────────────────────────────────────
const { get, run, query } = require('./db');
const { badRequest, conflict, notFound } = require('./errors');
const { audit } = require('./audit');

// Explicit states, as the spec names them. `payment_not_configured` is not a
// placeholder for "pending": it is the truthful state of a system with no
// provider, and it is terminal until configuration exists.
const STATES = [
  'payment_not_configured',
  'pending', 'processing', 'successful', 'failed',
  'refunded', 'partially_refunded',
];
const TRANSITIONS = {
  payment_not_configured: [], // requires a provider; nothing can move it
  pending: ['processing', 'failed'],
  processing: ['successful', 'failed'],
  successful: ['refunded', 'partially_refunded', 'failed'],
  failed: ['pending'],
  refunded: [],
  partially_refunded: ['refunded'],
};
const FINAL = ['refunded', 'payment_not_configured'];

/**
 * The configured provider, or null. Configuration is read from the environment
 * only — never from a request — so a caller cannot claim a provider exists.
 */
function providerConfig() {
  const name = String(process.env.PAYMENT_PROVIDER || '').trim().toLowerCase();
  const key = String(process.env.PAYMENT_PROVIDER_KEY || '').trim();
  if (!name || !key) return { configured: false, provider: 'none', reason: 'No payment provider credentials are configured' };
  // Even with a name and key, this build has no gateway client. Saying so is the
  // honest answer; wiring one is a separate, approved piece of work.
  return { configured: false, provider: name, reason: 'A provider is named but no gateway client is implemented in this build' };
}

function assertTransition(from, to) {
  if (!TRANSITIONS[from]) throw badRequest(`Unknown payment state: ${from}`);
  if (!TRANSITIONS[from].includes(to)) {
    throw conflict(`Illegal payment transition: ${from} -> ${to}`);
  }
}

/** What the buyer owes for a master order, derived from its child orders. */
function amountForMaster(masterOrderId) {
  const children = query('SELECT grand_total, net_total, vat_total, shipping_total, services_total FROM orders WHERE master_order_id = ?', [masterOrderId]);
  if (children.length === 0) throw notFound('Master order has no child orders');
  const sum = (k) => children.reduce((acc, r) => acc + Number(r[k] || 0), 0);
  return {
    net: round2(sum('net_total')),
    vat: round2(sum('vat_total')),
    shipping: round2(sum('shipping_total')),
    services: round2(sum('services_total')),
    grand: round2(sum('grand_total')),
  };
}

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

/**
 * Create a payment intent. This never results in money moving: with no provider
 * the transaction is stored as `payment_not_configured` and that is returned to
 * the caller as a first-class outcome, not an error the UI might swallow.
 */
function createTransaction({ masterOrderId = null, orderId = null, buyerCompanyId, amount = null, currency = 'EGP', idempotencyKey, actorUserId = null, ip = null }) {
  if (!idempotencyKey || String(idempotencyKey).length < 8) {
    throw badRequest('idempotency_key of at least 8 characters is required');
  }
  // Idempotency before anything else: a retry must return the first answer even
  // if the amount has changed since, otherwise the caller is charged twice.
  const existing = get('SELECT * FROM payment_transactions WHERE idempotency_key = ?', [idempotencyKey]);
  if (existing) return { transaction: existing, created: false };

  const due = masterOrderId ? amountForMaster(masterOrderId) : amountFromOrder(orderId);
  // The amount is never taken from the request body. A client-supplied amount is
  // how an order gets paid for 1 EGP.
  if (amount !== null && round2(amount) !== due.grand) {
    throw badRequest(`Amount ${round2(amount)} does not match the order total ${due.grand}`);
  }

  const cfg = providerConfig();
  const status = cfg.configured ? 'pending' : 'payment_not_configured';
  const { id } = run(
    `INSERT INTO payment_transactions (master_order_id, order_id, buyer_company_id, provider,
       amount, currency, status, idempotency_key)
     VALUES (?,?,?,?,?,?,?,?)`,
    [masterOrderId, orderId, buyerCompanyId, cfg.provider, due.grand, currency, status, idempotencyKey],
  );
  audit(actorUserId, 'payment.create', 'payment_transaction', id, null,
    { amount: due.grand, status, provider: cfg.provider }, ip);
  return { transaction: get('SELECT * FROM payment_transactions WHERE id = ?', [id]), created: true, reason: cfg.configured ? null : cfg.reason };
}

function amountFromOrder(orderId) {
  const o = get('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (!o) throw notFound('Order');
  return {
    net: round2(o.net_total), vat: round2(o.vat_total), shipping: round2(o.shipping_total),
    services: round2(o.services_total), grand: round2(o.grand_total),
  };
}

/**
 * Advance a transaction. With no provider configured this always refuses: the
 * point is that there is no code path from this function to `successful`.
 */
function advance(transactionId, to, { actorUserId = null, providerReference = null, failureReason = null, ip = null } = {}) {
  const tx = get('SELECT * FROM payment_transactions WHERE id = ?', [transactionId]);
  if (!tx) throw notFound('Payment transaction');
  const cfg = providerConfig();
  if (!cfg.configured && to !== tx.status) {
    throw conflict(`Payments are not configured: ${cfg.reason}. A transaction cannot move from "${tx.status}" to "${to}" without a provider.`);
  }
  assertTransition(tx.status, to);
  run(`UPDATE payment_transactions SET status = ?, provider_reference = COALESCE(?, provider_reference),
         failure_reason = COALESCE(?, failure_reason), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [to, providerReference, failureReason, transactionId]);
  audit(actorUserId, 'payment.transition', 'payment_transaction', transactionId,
    { status: tx.status }, { status: to }, ip);
  return get('SELECT * FROM payment_transactions WHERE id = ?', [transactionId]);
}

function requestRefund(transactionId, { amount, reason = null, actorUserId = null, ip = null }) {
  const tx = get('SELECT * FROM payment_transactions WHERE id = ?', [transactionId]);
  if (!tx) throw notFound('Payment transaction');
  const cfg = providerConfig();
  const { id } = run(
    `INSERT INTO payment_refunds (transaction_id, amount, currency, reason, status, requested_by)
     VALUES (?,?,?,?,?,?)`,
    [transactionId, round2(amount), tx.currency, reason, cfg.configured ? 'pending' : 'payment_not_configured', actorUserId],
  );
  audit(actorUserId, 'payment.refund_request', 'payment_refund', id, null, { amount: round2(amount) }, ip);
  return get('SELECT * FROM payment_refunds WHERE id = ?', [id]);
}

/** A one-glance summary of where the money stands for a master order. */
function paymentStatusFor(masterOrderId) {
  const cfg = providerConfig();
  const rows = query('SELECT * FROM payment_transactions WHERE master_order_id = ? ORDER BY id', [masterOrderId]);
  const refunds = rows.length
    ? query(`SELECT * FROM payment_refunds WHERE transaction_id IN (${rows.map(() => '?').join(',')})`,
      rows.map((r) => r.id))
    : [];
  const paid = rows.filter((r) => r.status === 'successful').reduce((a, r) => a + Number(r.amount), 0);
  return {
    configured: cfg.configured,
    // The truthful headline state: with no provider, nothing is "pending"; it is
    // simply not configured, and the UI must say that rather than show a spinner.
    state: cfg.configured
      ? (paid > 0 ? 'paid' : (rows.some((r) => ['pending', 'processing'].includes(r.status)) ? 'processing' : 'unpaid'))
      : 'payment_not_configured',
    reason: cfg.reason,
    paid_total: round2(paid),
    transactions: rows.length,
    refunds: refunds.length,
  };
}

module.exports = {
  paymentStatusFor,
  STATES, TRANSITIONS, FINAL, providerConfig, createTransaction, advance, requestRefund,
  amountForMaster, amountFromOrder, round2,
};
