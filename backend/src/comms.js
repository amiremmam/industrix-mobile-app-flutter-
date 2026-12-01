'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Phase 5 — conversations linked to a business entity.
// ─────────────────────────────────────────────────────────────────────────────
const { get, query, run, transaction } = require('./db');
const { badRequest, notFound, forbidden, conflict } = require('./errors');
const { audit, notify } = require('./audit');
const flags = require('./flags');

const ENTITY_KINDS = ['rfq', 'quote', 'order', 'shipment', 'service_order'];

function threadsEnabled() { return flags.isEnabled('comms.threads'); }
function assertEnabled() {
  if (!threadsEnabled()) throw forbidden('comms.threads is not enabled on this deployment');
}

function companiesOf(userId) {
  return query('SELECT company_id FROM company_members WHERE user_id = ?', [userId]).map((r) => Number(r.company_id));
}

/**
 * The parties of an entity as `{ companyId, side }`, or null when it does not exist.
 *
 * This function IS the authorisation model; everything else reads it.
 */
function partiesOf(entityKind, entityId) {
  if (!ENTITY_KINDS.includes(entityKind)) throw badRequest(`Unknown entity kind: ${entityKind}`);

  if (entityKind === 'rfq') {
    const rfq = get('SELECT * FROM rfqs WHERE id = ? AND deleted_at IS NULL', [entityId]);
    if (!rfq) return null;
    return [{ companyId: Number(rfq.buyer_company_id), side: 'buyer' }];
  }

  if (entityKind === 'quote') {
    const q = get('SELECT * FROM quotes WHERE id = ?', [entityId]);
    if (!q) return null;
    const rfq = get('SELECT buyer_company_id FROM rfqs WHERE id = ?', [q.rfq_id]);
    if (!rfq) return null;
    return [
      { companyId: Number(rfq.buyer_company_id), side: 'buyer' },
      { companyId: Number(q.supplier_company_id), side: 'supplier' },
    ];
  }

  if (entityKind === 'order') {
    const o = get('SELECT * FROM orders WHERE id = ?', [entityId]);
    if (!o) return null;
    const parties = [
      { companyId: Number(o.buyer_company_id), side: 'buyer' },
      { companyId: Number(o.supplier_company_id), side: 'supplier' },
    ];
    for (const sh of query('SELECT carrier_company_id FROM shipments WHERE order_id = ?', [o.id])) {
      parties.push({ companyId: Number(sh.carrier_company_id), side: 'carrier' });
    }
    return parties;
  }

  if (entityKind === 'shipment') {
    const sh = get('SELECT * FROM shipments WHERE id = ?', [entityId]);
    if (!sh) return null;
    // A shipment has NO sender/recipient columns: those live on the order it carries, and
    // a hub leg carries none (order_id NULL by design — one of Phase 2's own defects). So
    // the parties are derived, and a hub appears only if it handled THIS shipment.
    const parties = [{ companyId: Number(sh.carrier_company_id), side: 'carrier' }];
    if (sh.order_id) {
      const o = get('SELECT buyer_company_id, supplier_company_id FROM orders WHERE id = ?', [sh.order_id]);
      if (o) {
        parties.push({ companyId: Number(o.buyer_company_id), side: 'buyer' });
        parties.push({ companyId: Number(o.supplier_company_id), side: 'supplier' });
      }
    }
    // Evidence of handling, not company type: "it is a logistics company" says nothing
    // about whether it touched these goods. That is criterion 6.
    for (const r of query(`SELECT DISTINCT hl.company_id FROM hub_receipts hr
                             JOIN hub_locations hl ON hl.id = hr.hub_id
                            WHERE hr.shipment_id = ?`, [sh.id])) {
      if (r.company_id) parties.push({ companyId: Number(r.company_id), side: 'hub' });
    }
    return parties;
  }

  const so = get('SELECT * FROM service_orders WHERE id = ?', [entityId]);
  if (!so) return null;
  return [
    { companyId: Number(so.buyer_company_id), side: 'buyer' },
    { companyId: Number(so.provider_company_id), side: 'provider' },
  ];
}

/** Deduplicated parties, buyer first. */
function uniqueParties(entityKind, entityId) {
  const parties = partiesOf(entityKind, entityId);
  if (!parties) return null;
  const seen = new Map();
  for (const p of parties) {
    if (!seen.has(p.companyId)) seen.set(p.companyId, p);
    else if (seen.get(p.companyId).side !== 'buyer' && p.side === 'buyer') seen.set(p.companyId, p);
  }
  return [...seen.values()].sort((a, b) => (a.side === 'buyer' ? -1 : b.side === 'buyer' ? 1 : a.companyId - b.companyId));
}

function assertParty(entityKind, entityId, userId) {
  const mine = companiesOf(userId);
  if (mine.length === 0) throw notFound('Thread');
  const parties = uniqueParties(entityKind, entityId);
  if (!parties) throw notFound('Thread');
  const seat = parties.find((p) => mine.includes(p.companyId));
  // 404, not 403: whether a thread about an entity exists is itself information.
  if (!seat) throw notFound('Thread');
  return { seat, parties };
}

/** Who this seat may address about this entity: the buyer→anyone, anyone→the buyer. */
function counterpartiesFor(entityKind, entityId, viewerCompany) {
  const parties = uniqueParties(entityKind, entityId);
  if (!parties) return null;
  const viewer = parties.find((p) => p.companyId === Number(viewerCompany));
  if (!viewer) return null;
  return viewer.side === 'buyer'
    ? parties.filter((p) => p.companyId !== viewer.companyId)
    : parties.filter((p) => p.side === 'buyer');
}

function pairKey(a, b) {
  const [low, high] = [Number(a), Number(b)].sort((x, y) => x - y);
  return { low, high };
}

/**
 * Unread messages for one member.
 *
 * COUNTED BY ID, NOT BY TIMESTAMP, and that is deliberate. `created_at` has one-second
 * resolution, so a message sent in the same second as `last_read_at` compared as NOT
 * newer — and a buyer who writes twice in a second leaves the supplier at zero unread.
 * That is exactly what the first version of this function did, and the test that
 * asserted "2 unread" caught it. Ids are monotonic within a table, so `id >` is the
 * correct comparison and has no resolution to lose.
 */
function unreadCount(threadId, userId, member) {
  let sinceId = 0;
  if (member && member.last_read_message_id != null) {
    sinceId = Number(member.last_read_message_id);
  } else if (member && member.last_read_at) {
    // Fallback for a member whose watermark predates the id column: the newest message
    // that existed at that instant. `>=` because the stamp is coarse.
    const row = get('SELECT MAX(id) AS m FROM thread_messages WHERE thread_id = ? AND created_at <= ?',
      [threadId, member.last_read_at]);
    sinceId = row && row.m ? Number(row.m) : 0;
  }
  const row = get(`SELECT COUNT(*) AS c FROM thread_messages
                    WHERE thread_id = ? AND id > ? AND sender_user_id <> ?`,
  [threadId, sinceId, userId]);
  return Number(row.c);
}

/** The current head of the thread, used as the read watermark. */
function headMessageId(threadId) {
  const row = get('SELECT MAX(id) AS m FROM thread_messages WHERE thread_id = ?', [threadId]);
  return row && row.m ? Number(row.m) : 0;
}

function threadView(row, userId) {
  const members = query(`SELECT company_id, side FROM thread_members WHERE thread_id = ?
                          GROUP BY company_id, side`, [row.id]);
  const mine = get('SELECT * FROM thread_members WHERE thread_id = ? AND user_id = ?', [row.id, userId]);
  return {
    id: Number(row.id), entity_kind: row.entity_kind, entity_id: Number(row.entity_id),
    created_at: row.created_at, last_message_at: row.last_message_at,
    members: members.map((m) => ({ company_id: Number(m.company_id), side: m.side })),
    my_side: mine ? mine.side : null,
    unread: mine ? unreadCount(row.id, userId, mine) : 0,
  };
}

// ── Opening and finding ─────────────────────────────────────────────────────

/**
 * Open (or find) the thread between the caller's company and `counterpartyCompanyId`.
 *
 * The counterparty is resolved FROM THE ENTITY, so this is not "start a conversation with
 * whoever I like": naming a company that is not a party is a 404 — a request for
 * something that does not exist, not a permission refusal that would confirm it does.
 */
function openThread(userId, entityKind, entityId, { counterpartyCompanyId = null } = {}, ip) {
  assertEnabled();
  const { seat, parties } = assertParty(entityKind, entityId, userId);

  const candidates = counterpartiesFor(entityKind, entityId, seat.companyId) || [];
  if (candidates.length === 0) throw conflict('There is nobody on the other side of this entity to talk to yet');
  let other;
  if (counterpartyCompanyId != null) {
    other = candidates.find((c) => c.companyId === Number(counterpartyCompanyId));
    if (!other) throw notFound('Counterparty');
  } else if (candidates.length === 1) {
    other = candidates[0];
  } else {
    throw badRequest(`This ${entityKind} has ${candidates.length} counterparties; name one`);
  }

  const { low, high } = pairKey(seat.companyId, other.companyId);
  const existing = get(`SELECT * FROM threads WHERE entity_kind = ? AND entity_id = ?
                         AND company_low_id = ? AND company_high_id = ?`, [entityKind, entityId, low, high]);
  if (existing) return threadView(existing, userId);

  const id = transaction(() => {
    const created = run(`INSERT INTO threads (entity_kind, entity_id, company_low_id, company_high_id)
                         VALUES (?,?,?,?)`, [entityKind, entityId, low, high]);
    for (const p of [seat, other]) {
      for (const m of query('SELECT user_id FROM company_members WHERE company_id = ?', [p.companyId])) {
        run('INSERT INTO thread_members (thread_id, company_id, user_id, side) VALUES (?,?,?,?)',
          [created.id, p.companyId, m.user_id, p.side]);
      }
    }
    return created.id;
  });
  audit(userId, 'comms.open', 'thread', id, null, { entity_kind: entityKind, entity_id: Number(entityId) }, ip);
  // A brand-new thread carries NO watermark: nothing has been read, so the first message
  // to arrive must show as unread. Stamping `last_read_at` at creation — which the first
  // version did — silently swallowed that first message for everyone.
  return threadView(get('SELECT * FROM threads WHERE id = ?', [id]), userId);
}

function memberRow(threadId, userId) {
  return get('SELECT * FROM thread_members WHERE thread_id = ? AND user_id = ?', [threadId, userId]);
}

// ── Reading and writing ────────────────────────────────────────────────────

function listThreads(userId) {
  assertEnabled();
  const mine = query('SELECT thread_id FROM thread_members WHERE user_id = ?', [userId])
    .map((r) => Number(r.thread_id));
  if (mine.length === 0) return [];
  return query(`SELECT * FROM threads WHERE id IN (${mine.map(() => '?').join(',')})
                 ORDER BY COALESCE(last_message_at, created_at) DESC`, mine)
    .map((r) => threadView(r, userId));
}

function getThread(userId, threadId, { markRead = false, budgetCharge = null } = {}) {
  assertEnabled();
  const row = get('SELECT * FROM threads WHERE id = ?', [threadId]);
  const member = row ? memberRow(threadId, userId) : null;
  // 404, not 403: the existence of a private thread between two other companies is not
  // something a caller should be able to probe for.
  if (!row || !member) throw notFound('Thread');

  const messages = query('SELECT * FROM thread_messages WHERE thread_id = ? ORDER BY id', [threadId]);
  if (budgetCharge) budgetCharge(messages.length);

  if (markRead) {
    // Stamp the WATERMARK, not a wall clock: the newest message id the member has seen.
    // A timestamp would be coarse enough to lose a message sent in the same second.
    run(`UPDATE thread_members SET last_read_at = CURRENT_TIMESTAMP, last_read_message_id = ?
          WHERE id = ?`, [headMessageId(threadId), member.id]);
  }
  return {
    ...threadView(row, userId),
    messages: messages.map((m) => ({
      id: Number(m.id), sender_user_id: Number(m.sender_user_id), body: m.body,
      kind: m.kind, created_at: m.created_at,
    })),
  };
}

function sendMessage(userId, threadId, body, ip) {
  assertEnabled();
  const row = get('SELECT * FROM threads WHERE id = ?', [threadId]);
  const member = row ? memberRow(threadId, userId) : null;
  if (!row || !member) throw notFound('Thread');

  const text = String(body || '').trim();
  if (!text) throw badRequest('A message needs a body');

  const id = transaction(() => {
    const msg = run('INSERT INTO thread_messages (thread_id, sender_user_id, body) VALUES (?,?,?)',
      [threadId, userId, text]);
    run('UPDATE threads SET last_message_at = CURRENT_TIMESTAMP WHERE id = ?', [threadId]);
    // The sender has read their own message by definition; without this, sending would
    // increment your own unread count.
    run(`UPDATE thread_members SET last_read_at = CURRENT_TIMESTAMP, last_read_message_id = ?
          WHERE id = ?`, [msg.id, member.id]);
    return msg.id;
  });

  // Notify the OTHER members only. A notification to the sender is noise; one to a
  // non-member would be the leak this module exists to prevent.
  for (const o of query(`SELECT DISTINCT user_id FROM thread_members
                          WHERE thread_id = ? AND user_id <> ?`, [threadId, userId])) {
    notify(Number(o.user_id), 'message', 'رسالة جديدة', 'New message',
      'وصلتك رسالة في محادثة', 'You have a new message', 'thread', Number(threadId));
  }
  audit(userId, 'comms.send', 'thread', threadId, null, { message: Number(id) }, ip);
  return get('SELECT * FROM thread_messages WHERE id = ?', [id]);
}

/** Who can be talked to about an entity, and the threads this caller already has. */
function entityThreads(userId, entityKind, entityId) {
  assertEnabled();
  const { seat } = assertParty(entityKind, entityId, userId);
  const candidates = counterpartiesFor(entityKind, entityId, seat.companyId) || [];
  const existing = query('SELECT * FROM threads WHERE entity_kind = ? AND entity_id = ?',
    [entityKind, entityId]).filter((t) => memberRow(t.id, userId));
  return {
    entity_kind: entityKind,
    entity_id: Number(entityId),
    my_company_id: seat.companyId,
    counterparties: candidates.map((c) => ({ company_id: c.companyId, side: c.side })),
    // Only the threads this caller is a member of: a buyer sees every thread on its own
    // entity, a supplier only its own — criterion 3.
    threads: existing.map((t) => threadView(t, userId)),
  };
}

module.exports = {
  ENTITY_KINDS, threadsEnabled, assertEnabled, companiesOf, partiesOf, uniqueParties,
  counterpartiesFor, assertParty, openThread, listThreads, getThread, sendMessage,
  entityThreads, threadView, memberRow, unreadCount, headMessageId, pairKey,
};
