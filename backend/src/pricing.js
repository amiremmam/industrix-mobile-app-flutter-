'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Price intelligence (Phase 7).
//
// THE RULE THIS FILE EXISTS TO ENFORCE: landed cost and best value are DERIVED
// from the offer's own parts, never taken from the request. A buyer compares
// these numbers and awards money on them, so a client that could post its own
// `landed_total` could win an award by lying about it.
//
// "Lowest price" and "best value" are deliberately different:
//   lowest  — cheapest landed cost, a fact
//   best    — cheapest landed cost adjusted by lead time, verification, warranty
//             and service fit. A ranking that ran on price alone is exactly what
//             the spec forbids, so the two are reported separately and the UI can
//             show the trade-off instead of hiding it.
// ─────────────────────────────────────────────────────────────────────────────
const { get, run, query } = require('./db');

// Value scoring weights. Sum is irrelevant here (it is a relative score, not a
// percentage) but the components are fixed so two quotes are comparable.
const VALUE = {
  priceWeight: 0.60,
  leadWeight: 0.20,
  verifiedBonus: 0.10,
  warrantyBonus: 0.05,
  serviceBonus: 0.05,
};

function round2(n) { return Math.round(Number(n) * 100) / 100; }

/**
 * Landed cost = goods + shipping + installation + any positive add-ons, before
 * VAT is treated separately. VAT is reported but NOT part of what the buyer
 * ranks on, because it is a pass-through to the tax authority.
 */
function landedCost(quote, totals) {
  const net = Number(totals.net || 0);
  const shipping = quote.includes_shipping ? Number(quote.shipping_price || totals.shipping || 0) : Number(totals.shipping || 0);
  const installation = quote.installation_available && quote.installation_scope
    ? Number(totals.services || 0)
    : Number(totals.services || 0);
  return round2(net + shipping + installation);
}

/**
 * Value score, lower is better (it is a cost-like number so the ordering matches
 * the price column and the UI does not have to invert anything).
 */
function valueScore(quote, landed, context) {
  const { minLanded, maxLead, supplierVerified } = context;
  // Normalised price position in [0,1]; guard the degenerate single-quote case.
  const pricePart = minLanded > 0 ? (landed - minLanded) / minLanded : 0;
  const lead = quote.lead_days == null ? 1 : Number(quote.lead_days);
  const leadPart = maxLead > 0 ? lead / maxLead : 0;
  const warrantyPart = quote.warranty ? 0 : 1;
  const servicePart = quote.installation_available ? 0 : 1;

  return round2(
    (pricePart * VALUE.priceWeight) +
    (leadPart * VALUE.leadWeight) +
    (warrantyPart * VALUE.warrantyBonus) +
    (servicePart * VALUE.serviceBonus) +
    (supplierVerified ? 0 : VALUE.verifiedBonus),
  );
}

/**
 * Recompute intelligence for every submitted/accepted quote on an RFQ.
 * Returns { ladder, lowest, best } where `ladder` is sorted by landed cost.
 */
function computeRfqIntelligence(rfqId, quoteTotals, { persist = true } = {}) {
  const quotes = query(
    `SELECT q.*, c.verification_status
       FROM quotes q JOIN companies c ON c.id = q.supplier_company_id
      WHERE q.rfq_id = ? AND q.status IN ('submitted', 'accepted')
      ORDER BY q.id`, [rfqId]);
  if (!quotes.length) return { ladder: [], lowest: null, best: null };

  const enriched = quotes.map((q) => {
    const totals = quoteTotals(q.id);
    return { quote: q, totals, landed: landedCost(q, totals) };
  });

  const minLanded = Math.min(...enriched.map((e) => e.landed));
  const maxLead = Math.max(...enriched.map((e) => (e.quote.lead_days == null ? 0 : Number(e.quote.lead_days))), 1);

  for (const e of enriched) {
    e.value = valueScore(e.quote, e.landed, {
      minLanded, maxLead, supplierVerified: e.quote.verification_status === 'verified',
    });
    e.delta = round2(e.landed - minLanded);
    e.percent = minLanded > 0 ? Math.round(((e.landed - minLanded) / minLanded) * 1000) / 10 : 0;
  }

  const byPrice = [...enriched].sort((a, b) => a.landed - b.landed || a.quote.id - b.quote.id);
  const best = [...enriched].sort((a, b) => a.value - b.value || a.landed - b.landed)[0];
  const lowest = byPrice[0];

  const ladder = byPrice.map((e, i) => ({
    quote_id: Number(e.quote.id),
    supplier_company_id: Number(e.quote.supplier_company_id),
    landed_total: e.landed,
    net: round2(e.totals.net),
    vat: round2(e.totals.vat),
    shipping: round2(e.totals.shipping),
    services: round2(e.totals.services),
    lead_days: e.quote.lead_days,
    warranty: e.quote.warranty || null,
    installation_available: Boolean(e.quote.installation_available),
    validity_days: e.quote.validity_days,
    verified: e.quote.verification_status === 'verified',
    is_lowest: Number(e.quote.id) === Number(lowest.quote.id),
    is_best_value: Number(e.quote.id) === Number(best.quote.id),
    value_score: e.value,
    delta_from_lowest: e.delta,
    percent_from_lowest: e.percent,
    ladder_position: i + 1,
    updated_at: e.quote.updated_at,
  }));

  if (persist) {
    for (const row of ladder) {
      const existing = get('SELECT id FROM quote_intel WHERE quote_id = ?', [row.quote_id]);
      if (existing) {
        run(`UPDATE quote_intel SET landed_total=?, is_lowest=?, is_best_value=?, value_score=?,
              delta_from_lowest=?, percent_from_lowest=?, ladder_position=?, computed_at=CURRENT_TIMESTAMP
             WHERE quote_id=?`,
          [row.landed_total, row.is_lowest ? 1 : 0, row.is_best_value ? 1 : 0, row.value_score,
            row.delta_from_lowest, row.percent_from_lowest, row.ladder_position, row.quote_id]);
      } else {
        run(`INSERT INTO quote_intel (rfq_id, quote_id, landed_total, is_lowest, is_best_value, value_score,
              delta_from_lowest, percent_from_lowest, ladder_position)
             VALUES (?,?,?,?,?,?,?,?,?)`,
          [rfqId, row.quote_id, row.landed_total, row.is_lowest ? 1 : 0, row.is_best_value ? 1 : 0,
            row.value_score, row.delta_from_lowest, row.percent_from_lowest, row.ladder_position]);
      }
      // Keep the denormalised column on the quote in step, since other reads
      // (orders, notifications) use it without joining quote_intel.
      run('UPDATE quotes SET landed_total = ? WHERE id = ?', [row.landed_total, row.quote_id]);
    }
  }
  return { ladder, lowest, best, minLanded };
}

/**
 * Was this new quote strictly cheaper than everything submitted before it?
 * "Strictly" matters: an equal price is not a lower price and must not alert.
 * `previous` is the intelligence ladder computed BEFORE this quote existed.
 */
function isNewLowest(landed, previousLadder) {
  if (!previousLadder.length) return { isLowest: false, firstQuote: true, previousLowest: null };
  const previousLowest = Math.min(...previousLadder.map((r) => Number(r.landed_total)));
  const delta = round2(previousLowest - landed);
  return {
    isLowest: landed < previousLowest,
    firstQuote: false,
    previousLowest,
    delta,
    // The spec asks for the delta AND its percentage: "1300 EGP" means something
    // very different on a 1500 EGP order than on a 50000 EGP one.
    percent: previousLowest > 0 ? round2((delta / previousLowest) * 100) : null,
  };
}

module.exports = { VALUE, landedCost, valueScore, computeRfqIntelligence, isNewLowest, round2 };
