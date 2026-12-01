'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Hub consolidation: receiving, inspection, storage, consolidation, dispatch.
//
// The single idea this file is built around:
//
//     quantity_on_hand is a CACHE of SUM(hub_stock_movements.quantity_delta)
//
// Every operation that changes stock writes a movement row *and* updates the cache in
// the same transaction. `reconcileLot()` recomputes from the ledger, and the tests
// assert the two agree — so a drift is a detected bug, not a number that quietly
// becomes wrong.
//
// Two rules that are easy to get wrong, and are therefore explicit:
//
//   * reserved stock is not available stock. Dispatching more than
//     (on_hand - reserved) is refused, and the refusal is a compare-and-set so two
//     concurrent dispatches of the last unit cannot both succeed.
//   * damaged goods were still received. They are accounted for, then moved out of
//     available stock by their own ledger row. Hiding them would make the receipt
//     disagree with the packing list.
// ─────────────────────────────────────────────────────────────────────────────
const crypto = require('node:crypto');
const { get, query, run, transaction } = require('./db');
const { badRequest, notFound, forbidden, conflict } = require('./errors');
const { audit, notify } = require('./audit');
const flags = require('./flags');

const MOVEMENT_KINDS = ['receive', 'reserve', 'release', 'consolidate', 'dispatch', 'damage', 'quarantine', 'write_off', 'adjust'];
const RECEIPT_FLOW = {
  expected: ['arrived', 'rejected'],
  arrived: ['inspecting', 'rejected'],
  inspecting: ['accepted', 'rejected'],
  accepted: [],
  rejected: [],
};
const CONSOLIDATION_FLOW = {
  draft: ['ready', 'cancelled'],
  ready: ['dispatched', 'cancelled'],
  dispatched: ['delivered'],
  delivered: [],
  cancelled: [],
};

function enabled() {
  return flags.isEnabled('hub.consolidation');
}

function companiesOf(userId) {
  return query('SELECT company_id FROM company_members WHERE user_id = ?', [userId]).map((r) => Number(r.company_id));
}

// ── Hubs ────────────────────────────────────────────────────────────────────

function createHub(userId, body, ip) {
  const { id } = run(
    `INSERT INTO hub_locations (company_id, name_ar, name_en, governorate_id, address, operating_hours, capacity_units)
     VALUES (?,?,?,?,?,?,?)`,
    [body.company_id, body.name_ar, body.name_en || null, body.governorate_id || null,
      body.address || null, body.operating_hours || null, body.capacity_units || null]);
  audit(userId, 'hub.create', 'hub_location', id, null, { company_id: body.company_id }, ip);
  return get('SELECT * FROM hub_locations WHERE id = ?', [id]);
}

function hubOf(userId, hubId) {
  const hub = get('SELECT * FROM hub_locations WHERE id = ?', [hubId]);
  if (!hub) throw notFound('Hub');
  // Company membership, not the permission, decides WHICH hub: `hub.operate` says you
  // may run a hub, it does not say you may run everyone's.
  if (!companiesOf(userId).includes(Number(hub.company_id))) throw notFound('Hub');
  return hub;
}

// ── The ledger ──────────────────────────────────────────────────────────────

/** Append a movement and update the cached balance. One place, so none is forgotten. */
function move(lotId, kind, delta, actorUserId, { refKind = null, refId = null, note = null } = {}) {
  if (!MOVEMENT_KINDS.includes(kind)) throw badRequest(`Unknown stock movement: ${kind}`);
  if (!Number.isInteger(delta) || delta === 0) throw badRequest('A stock movement must be a non-zero integer');
  run(`INSERT INTO hub_stock_movements (lot_id, kind, quantity_delta, ref_kind, ref_id, actor_user_id, note)
       VALUES (?,?,?,?,?,?,?)`, [lotId, kind, delta, refKind, refId, actorUserId, note]);
  run('UPDATE hub_stock_lots SET quantity_on_hand = quantity_on_hand + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [delta, lotId]);
  return ledgerBalance(lotId);
}

/** What the ledger says a lot holds. This is the truth; the column is a cache. */
function ledgerBalance(lotId) {
  const row = get('SELECT COALESCE(SUM(quantity_delta), 0) AS total FROM hub_stock_movements WHERE lot_id = ?', [lotId]);
  return Number(row.total);
}

/** The cache, the ledger, and whether they agree. */
function reconcileLot(lotId) {
  const lot = get('SELECT * FROM hub_stock_lots WHERE id = ?', [lotId]);
  if (!lot) throw notFound('Stock lot');
  const ledger = ledgerBalance(lotId);
  return {
    lot_id: Number(lot.id),
    cached: Number(lot.quantity_on_hand),
    ledger,
    consistent: Number(lot.quantity_on_hand) === ledger,
    reserved: Number(lot.quantity_reserved),
  };
}

/** Available = on hand minus what is already promised away. Never negative. */
function available(lotId) {
  const lot = get('SELECT quantity_on_hand, quantity_reserved FROM hub_stock_lots WHERE id = ?', [lotId]);
  if (!lot) throw notFound('Stock lot');
  return Math.max(0, Number(lot.quantity_on_hand) - Number(lot.quantity_reserved));
}

/**
 * Take stock for a dispatch.
 *
 * The guard is a compare-and-set in SQL, not a read-then-write in JavaScript: with
 * two dispatchers and one unit left, a read-then-write lets both see 1 and both
 * proceed. `changes !== 1` means somebody else won the race, and the loser is told.
 */
function takeStock(lotId, quantity, actorUserId, { kind = 'dispatch', refKind = null, refId = null, fromReserved = 0 } = {}) {
  if (!Number.isInteger(quantity) || quantity <= 0) throw badRequest('Quantity must be a positive integer');
  if (fromReserved > quantity) throw badRequest('Cannot release more reserved stock than is being taken');
  // The guard is the invariant itself: on_hand - reserved >= quantity. Releasing the
  // reservation in the SAME statement is what makes dispatch possible at all — the
  // units being shipped are by definition the ones that were reserved, so leaving them
  // reserved would ask the lot to hold stock it no longer has.
  const changed = run(
    `UPDATE hub_stock_lots
        SET quantity_on_hand = quantity_on_hand - ?,
            quantity_reserved = CASE WHEN quantity_reserved > ? THEN quantity_reserved - ? ELSE 0 END,
            updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND quantity_on_hand - quantity_reserved + ? >= ?`,
    [quantity, fromReserved, fromReserved, lotId, fromReserved, quantity]);
  if (changed.changes !== 1) {
    const lot = get('SELECT id, quantity_on_hand, quantity_reserved FROM hub_stock_lots WHERE id = ?', [lotId]);
    if (!lot) throw notFound('Stock lot');
    throw conflict(`Lot ${lotId} cannot give ${quantity}: on hand ${lot.quantity_on_hand}, reserved ${lot.quantity_reserved}`);
  }
  // The balance was already moved by the guarded UPDATE above, so this row is recorded
  // without moving it a second time.
  run(`INSERT INTO hub_stock_movements (lot_id, kind, quantity_delta, ref_kind, ref_id, actor_user_id)
       VALUES (?,?,?,?,?,?)`, [lotId, kind, -quantity, refKind, refId, actorUserId]);
  return ledgerBalance(lotId);
}

// ── Receiving ───────────────────────────────────────────────────────────────

function assertReceiptParty(userId, receipt) {
  const hub = get('SELECT * FROM hub_locations WHERE id = ?', [receipt.hub_id]);
  if (!hub || !companiesOf(userId).includes(Number(hub.company_id))) throw notFound('Hub receipt');
}

/**
 * Receive an inbound shipment at a hub.
 * `lines` describes what the paperwork says should be there; quantity_received defaults
 * to the expected quantity until the truck is actually checked in.
 */
function receiveShipment(userId, shipmentId, body, ip) {
  if (!enabled()) throw forbidden('Hub consolidation is not enabled on this deployment');
  const shipment = get('SELECT * FROM shipments WHERE id = ?', [shipmentId]);
  if (!shipment) throw notFound('Shipment');
  const hub = hubOf(userId, body.hub_id);
  if (shipment.status === 'cancelled') throw conflict('A cancelled shipment cannot be received');
  if (get('SELECT id FROM hub_receipts WHERE shipment_id = ? AND hub_id = ?', [shipmentId, hub.id])) {
    throw conflict('This shipment was already received at this hub');
  }
  if (!body.lines || body.lines.length === 0) throw badRequest('A receipt needs at least one line');

  return transaction(() => {
    const { id } = run(
      `INSERT INTO hub_receipts (hub_id, shipment_id, order_id, status, note)
       VALUES (?,?,?,?,?)`, [hub.id, shipmentId, shipment.order_id || null, 'expected', body.note || null]);
    for (const l of body.lines) {
      run(`INSERT INTO hub_receipt_lines (receipt_id, description, quantity_expected, quantity_received, quantity_damaged)
           VALUES (?,?,?,?,?)`,
      [id, l.description, l.quantity_expected, l.quantity_received ?? 0, l.quantity_damaged ?? 0]);
    }
    audit(userId, 'hub.receipt.create', 'hub_receipt', id, null, { shipment_id: Number(shipmentId), hub_id: hub.id }, ip);
    return receiptView(id);
  });
}

function receiptView(id) {
  const receipt = get(`SELECT r.*, h.name_ar AS hub_ar, s.status AS shipment_status
                         FROM hub_receipts r
                         JOIN hub_locations h ON h.id = r.hub_id
                         JOIN shipments s ON s.id = r.shipment_id
                        WHERE r.id = ?`, [id]);
  if (!receipt) throw notFound('Hub receipt');
  receipt.lines = query('SELECT * FROM hub_receipt_lines WHERE receipt_id = ? ORDER BY id', [id]);
  receipt.inspections = query('SELECT * FROM hub_inspections WHERE receipt_id = ? ORDER BY id', [id]);
  return receipt;
}

function advanceReceipt(userId, receiptId, to, ip) {
  const receipt = get('SELECT * FROM hub_receipts WHERE id = ?', [receiptId]);
  if (!receipt) throw notFound('Hub receipt');
  assertReceiptParty(userId, receipt);
  const allowed = RECEIPT_FLOW[receipt.status] || [];
  if (!allowed.includes(to)) {
    throw conflict(`Illegal receipt transition: ${receipt.status} -> ${to} (allowed: ${allowed.length ? allowed.join(', ') : 'none, final'})`);
  }
  run("UPDATE hub_receipts SET status = ?, arrived_at = COALESCE(arrived_at, CASE WHEN ? = 'arrived' THEN CAST(CURRENT_TIMESTAMP AS TEXT) END), updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    [to, to, receiptId]);
  audit(userId, 'hub.receipt.status', 'hub_receipt', receiptId, { status: receipt.status }, { status: to }, ip);
  return receiptView(receiptId);
}

/**
 * Inspect and decide.
 *
 * Accepting creates the lots: one per line, holding what is actually sellable. The
 * arithmetic, spelled out because it is the whole point:
 *
 *     sellable = received - damaged - quarantined
 *
 * Damaged units are never in a lot's on-hand, so they can never be dispatched. They are
 * still recorded on the receipt line, so the goods are accounted for and the supplier
 * can be asked about them.
 */
function inspect(userId, receiptId, body, ip) {
  const receipt = get('SELECT * FROM hub_receipts WHERE id = ?', [receiptId]);
  if (!receipt) throw notFound('Hub receipt');
  assertReceiptParty(userId, receipt);
  if (!['arrived', 'inspecting'].includes(receipt.status)) {
    throw conflict(`A receipt is inspected after it arrives; this one is "${receipt.status}"`);
  }
  const lines = query('SELECT * FROM hub_receipt_lines WHERE receipt_id = ? ORDER BY id', [receiptId]);
  if (lines.length === 0) throw conflict('A receipt with no lines cannot be inspected');

  return transaction(() => {
    run(`INSERT INTO hub_inspections (receipt_id, outcome, notes, evidence_file_id, inspected_by)
         VALUES (?,?,?,?,?)`,
    [receiptId, body.outcome, body.notes || null, body.evidence_file_id || null, userId]);

    // Per-line overrides: inspection is where reality is recorded.
    if (body.lines) {
      for (const l of body.lines) {
        const line = lines.find((x) => Number(x.id) === Number(l.line_id));
        if (!line) throw badRequest(`Line ${l.line_id} does not belong to this receipt`);
        run(`UPDATE hub_receipt_lines SET quantity_received = ?, quantity_damaged = ?, quantity_quarantined = ?
              WHERE id = ?`, [l.quantity_received ?? line.quantity_received,
          l.quantity_damaged ?? line.quantity_damaged, l.quantity_quarantined ?? line.quantity_quarantined,
          line.id]);
      }
    }

    run("UPDATE hub_receipts SET status = ?, decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      ['accepted', receiptId]);

    const created = [];
    for (const line of query('SELECT * FROM hub_receipt_lines WHERE receipt_id = ? ORDER BY id', [receiptId])) {
      const received = Number(line.quantity_received);
      const damaged = Number(line.quantity_damaged);
      const quarantined = Number(line.quantity_quarantined);
      if (received < 0 || damaged < 0 || quarantined < 0) {
        throw badRequest(`Line ${line.id}: quantities cannot be negative`);
      }
      // The whole subtraction, in one place, so it cannot be done two different ways:
      //   sellable = received - damaged - quarantined
      // Anything else is a unit that arrived and then vanished.
      const sellable = received - damaged - quarantined;
      if (sellable < 0) {
        throw badRequest(`Line ${line.id}: received ${received} is less than damaged ${damaged} + quarantined ${quarantined}`);
      }
      if (received === 0) continue; // nothing came off the truck on this line, so no lot

      const lot = run(
        `INSERT INTO hub_stock_lots (hub_id, receipt_line_id, description, quantity_on_hand, status)
         VALUES (?,?,?,?,?)`,
        [receipt.hub_id, line.id, line.description, 0, 'available']);
      const lotId = Number(lot.id);
      // The ledger tells the whole story of what this lot is:
      //   + received, then - damaged, then - quarantined  =>  on hand == sellable
      // The intermediates are honestly recorded rather than folded into one number,
      // which is what lets "10 came in, 2 were broken, 1 is held" stay answerable.
      move(lotId, 'receive', received, userId, { refKind: 'hub_receipt_line', refId: Number(line.id) });
      if (damaged > 0) {
        move(lotId, 'damage', -damaged, userId,
          { refKind: 'hub_receipt_line', refId: Number(line.id), note: 'damaged on inspection' });
      }
      if (quarantined > 0) {
        move(lotId, 'quarantine', -quarantined, userId,
          { refKind: 'hub_receipt_line', refId: Number(line.id), note: 'held pending decision' });
      }
      // The invariant must hold immediately, not just eventually: a lot whose cache and
      // ledger disagree at creation would make every later reconciliation ambiguous.
      const check = reconcileLot(lotId);
      if (!check.consistent || check.cached !== sellable) {
        throw conflict(`Lot ${lotId} failed its own reconciliation: cached ${check.cached}, ledger ${check.ledger}, expected ${sellable}`);
      }
      if (sellable === 0) {
        run("UPDATE hub_stock_lots SET status = 'written_off' WHERE id = ?", [lotId]);
      }
      created.push(lotId);
    }
    audit(userId, 'hub.receipt.inspect', 'hub_receipt', receiptId, null,
      { outcome: body.outcome, lots: created }, ip);
    return { receipt: receiptView(receiptId), lots: created };
  });
}

/** Reject a receipt. The shipment and the order are left in a state the caller can read. */
function rejectReceipt(userId, receiptId, body, ip) {
  const receipt = get('SELECT * FROM hub_receipts WHERE id = ?', [receiptId]);
  if (!receipt) throw notFound('Hub receipt');
  assertReceiptParty(userId, receipt);
  if (['accepted', 'rejected'].includes(receipt.status)) {
    throw conflict(`A receipt that is already ${receipt.status} cannot be rejected`);
  }
  return transaction(() => {
    run(`INSERT INTO hub_inspections (receipt_id, outcome, notes, inspected_by) VALUES (?,?,?,?)`,
      [receiptId, 'rejected', body.reason || null, userId]);
    run("UPDATE hub_receipts SET status = 'rejected', decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [receiptId]);
    // Criterion 5: the parent shipment AND the receiving order must both end up in a
    // defined state. Without this the goods are refused by the hub while the order
    // still believes they are in transit — the exact "silently stuck" failure.
    run("UPDATE shipments SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?", [receipt.shipment_id]);
    run("INSERT INTO shipment_events (shipment_id, status, note, created_by) VALUES (?,?,?,?)",
      [receipt.shipment_id, 'cancelled', 'hub receipt rejected', userId]);
    if (receipt.order_id) {
      run("UPDATE orders SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status NOT IN ('delivered','completed','cancelled')",
        [receipt.order_id]);
      run("INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, note) VALUES (?,?,?,?,?)",
        [receipt.order_id, null, 'cancelled', userId, 'hub receipt rejected']);
    }
    audit(userId, 'hub.receipt.reject', 'hub_receipt', receiptId, { status: receipt.status }, { status: 'rejected' }, ip);
    return receiptView(receiptId);
  });
}

// ── Consolidation ───────────────────────────────────────────────────────────

function createConsolidation(userId, body, ip) {
  if (!enabled()) throw forbidden('Hub consolidation is not enabled on this deployment');
  const hub = hubOf(userId, body.hub_id);
  if (!body.lines || body.lines.length === 0) throw badRequest('A consolidation needs at least one lot');
  const ids = body.lines.map((l) => Number(l.lot_id));
  if (new Set(ids).size !== ids.length) throw badRequest('The same lot appears twice; sum it into one line');

  return transaction(() => {
    const { id } = run(
      `INSERT INTO hub_consolidations (hub_id, status, drop_address, drop_governorate_id, created_by)
       VALUES (?,?,?,?,?)`,
      [hub.id, 'draft', body.drop_address || null, body.drop_governorate_id || null, userId]);
    for (const l of body.lines) {
      const lot = get('SELECT * FROM hub_stock_lots WHERE id = ?', [l.lot_id]);
      if (!lot) throw badRequest(`Unknown lot ${l.lot_id}`);
      if (Number(lot.hub_id) !== Number(hub.id)) throw forbidden(`Lot ${l.lot_id} belongs to another hub`);
      // Reserved now, dispatched later: two drafts must not promise the same units.
      const changed = run(
        `UPDATE hub_stock_lots SET quantity_reserved = quantity_reserved + ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND quantity_on_hand - quantity_reserved >= ?`,
        [l.quantity, l.lot_id, l.quantity]);
      if (changed.changes !== 1) {
        throw conflict(`Lot ${l.lot_id} cannot reserve ${l.quantity}: available ${available(l.lot_id)}`);
      }
      run('INSERT INTO hub_stock_movements (lot_id, kind, quantity_delta, ref_kind, ref_id, actor_user_id) VALUES (?,?,?,?,?,?)',
        [l.lot_id, 'reserve', 0, 'hub_consolidation', Number(id), userId]);
      // A reservation does not move stock, so its ledger delta is 0. It is recorded so
      // that the reservation itself is auditable, and the balance stays untouched.
      run(`INSERT INTO hub_consolidation_lines (consolidation_id, lot_id, quantity, buyer_company_id)
           VALUES (?,?,?,?)`, [id, l.lot_id, l.quantity, l.buyer_company_id || null]);
    }
    audit(userId, 'hub.consolidation.create', 'hub_consolidation', id, null, { hub_id: hub.id }, ip);
    return consolidationView(id);
  });
}

function consolidationView(id) {
  const c = get(`SELECT c.*, h.name_ar AS hub_ar FROM hub_consolidations c
                  JOIN hub_locations h ON h.id = c.hub_id WHERE c.id = ?`, [id]);
  if (!c) throw notFound('Consolidation');
  c.lines = query('SELECT * FROM hub_consolidation_lines WHERE consolidation_id = ? ORDER BY id', [id]);
  return c;
}

/**
 * Dispatch: create the outbound leg, take the stock, and mark every line dispatched.
 *
 * The outbound shipment is leg 2 of the shipment that brought the goods in, so the
 * buyer's tracking shows one journey with a stop in the middle rather than two
 * unrelated journeys.
 */
function dispatch(userId, consolidationId, body, ip) {
  const c = get('SELECT * FROM hub_consolidations WHERE id = ?', [consolidationId]);
  if (!c) throw notFound('Consolidation');
  const hub = hubOf(userId, c.hub_id);
  // Dispatch is reachable from `draft` as well as `ready`: there is no separate
  // "ready" gate that means anything — the reservation made at creation already
  // guarantees the stock, so a second approval step would be ceremony, and a state
  // machine nobody can leave is a bug. `ready` stays a legal intermediate for callers
  // that want to mark a plan as final before the truck arrives.
  if (!['draft', 'ready'].includes(c.status)) {
    throw conflict(`A ${c.status} consolidation cannot be dispatched`);
  }
  const lines = query('SELECT * FROM hub_consolidation_lines WHERE consolidation_id = ?', [consolidationId]);

  const carrier = get('SELECT id, type, deleted_at FROM companies WHERE id = ?', [body.carrier_company_id]);
  if (!carrier || carrier.deleted_at) throw badRequest(`Unknown carrier company: ${body.carrier_company_id}`);
  if (!['logistics', 'freight'].includes(carrier.type)) throw badRequest(`Company ${carrier.id} is not a carrier`);

  return transaction(() => {
    // Take the stock first: if any line cannot be satisfied the whole dispatch rolls
    // back, so a partial dispatch never leaves the hub's ledger ahead of reality.
    // `fromReserved` is this line's own reservation, so dispatching consumes it rather
    // than stranding it: the units leave on-hand and leave the reservation together.
    for (const l of lines) {
      takeStock(Number(l.lot_id), Number(l.quantity), userId, {
        kind: 'dispatch', refKind: 'hub_consolidation', refId: Number(consolidationId), fromReserved: Number(l.quantity),
      });
      run("UPDATE hub_stock_lots SET status = 'dispatched', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND quantity_on_hand = 0",
        [l.lot_id]);
    }

    // The final leg needs its own delivery code, exactly like a direct shipment: §4.3
    // reuses the existing OTP proof, and a leg nobody can sign for is a delivery that
    // is only ever a promise. `crypto.randomInt` is uniform; Math.random is not
    // suitable for a code that authorises the release of goods.
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
    const outbound = run(
      `INSERT INTO shipments (order_id, carrier_company_id, drop_address, drop_governorate_id, cargo, status, hub_id, otp_hash)
       VALUES (?,?,?,?,?,?,?,?)`,
      [null, body.carrier_company_id, c.drop_address || body.drop_address || null,
        c.drop_governorate_id || body.drop_governorate_id || null,
        `consolidated dispatch from ${hub.name_ar}`, 'booked', hub.id, otpHash]);
    run('INSERT INTO shipment_events (shipment_id, status, note, created_by) VALUES (?,?,?,?)',
      [outbound.id, 'booked', `consolidation ${consolidationId}`, userId]);

    // Link the legs: the outbound shipment is a leg of whatever brought goods in.
    const inbound = query(
      `SELECT DISTINCT r.shipment_id FROM hub_receipts r
         JOIN hub_receipt_lines rl ON rl.receipt_id = r.id
         JOIN hub_stock_lots lot ON lot.receipt_line_id = rl.id
        WHERE r.hub_id = ? AND lot.id IN (${lines.map(() => '?').join(',')})`,
      [hub.id, ...lines.map((l) => Number(l.lot_id))]);
    const parentId = inbound.length ? Number(inbound[0].shipment_id) : null;
    if (parentId) {
      run('UPDATE shipments SET parent_shipment_id = ?, leg_number = 1 WHERE id = ? AND parent_shipment_id IS NULL',
        [parentId, parentId]);
      run('UPDATE shipments SET parent_shipment_id = ?, leg_number = 2 WHERE id = ?', [parentId, outbound.id]);
    } else {
      run('UPDATE shipments SET leg_number = 2 WHERE id = ?', [outbound.id]);
    }

    run(`UPDATE hub_consolidations SET status = 'dispatched', outbound_shipment_id = ?,
           dispatched_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [outbound.id, consolidationId]);
    audit(userId, 'hub.consolidation.dispatch', 'hub_consolidation', consolidationId,
      { status: c.status }, { status: 'dispatched', shipment: Number(outbound.id) }, ip);

    for (const l of lines) {
      if (!l.buyer_company_id) continue;
      for (const m of query('SELECT user_id FROM company_members WHERE company_id = ?', [l.buyer_company_id])) {
        // The code travels to the receiving company, not to the caller: the hub must
        // not be able to sign for goods it dispatched. In production this is an SMS or
        // a push; here the notification is the out-of-band channel, and it is never
        // written to a log.
        notify(Number(m.user_id), 'shipment', 'شحنة في الطريق إليك', 'Your goods are on the way',
          `تم تجميع شحنتك وشحنها من مركز ${hub.name_ar}. كود التسليم: ${otp}`,
          `Your goods were consolidated and dispatched. Delivery code: ${otp}`,
          'shipment', Number(outbound.id));
      }
    }
    return { consolidation: consolidationView(consolidationId), shipment_id: Number(outbound.id) };
  });
}

/** The legs of a shipment, for tracking: one journey, however many stops. */
function legsOf(shipmentId) {
  const s = get('SELECT * FROM shipments WHERE id = ?', [shipmentId]);
  if (!s) throw notFound('Shipment');
  const rootId = s.parent_shipment_id ? Number(s.parent_shipment_id) : Number(s.id);
  const legs = query(`SELECT id, leg_number, status, carrier_company_id, hub_id, parent_shipment_id,
                             pickup_governorate_id, drop_governorate_id, created_at
                        FROM shipments WHERE id = ? OR parent_shipment_id = ?
                       ORDER BY leg_number IS NULL, leg_number, id`, [rootId, rootId]);
  return { root_shipment_id: rootId, legs: legs.map((l) => ({ ...l, current: Number(l.id) === Number(shipmentId) })) };
}

module.exports = {
  MOVEMENT_KINDS, RECEIPT_FLOW, CONSOLIDATION_FLOW,
  enabled, companiesOf, createHub, hubOf,
  move, ledgerBalance, reconcileLot, available, takeStock,
  receiveShipment, receiptView, advanceReceipt, inspect, rejectReceipt,
  createConsolidation, consolidationView, dispatch, legsOf,
};
