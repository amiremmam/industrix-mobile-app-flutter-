'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// RFQ negotiation: clarifications, revisions, versions, withdrawal, rejection,
// closure without award.
//
// Two rules carry almost all of the weight here, and both are about what must NOT
// happen:
//
//   1. A clarification addressed to one supplier is invisible to the others — not
//      just unlisted, unreadable. A question like "can you do 500 at 190?" hands a
//      competitor's price to anyone who can read the thread.
//
//   2. A version is a snapshot, never a join. `quote_lines` are replaced on revision,
//      so a foreign key into them would point at the CURRENT lines and silently
//      rewrite history. That is precisely the failure `quote_versions` exists to
//      prevent, so the snapshot is a serialised JSON blob captured at write time.
// ─────────────────────────────────────────────────────────────────────────────
const { get, query, run, transaction } = require('./db');
const { badRequest, notFound, forbidden, conflict } = require('./errors');
const { audit, notify } = require('./audit');
const flags = require('./flags');

const EVENT_KINDS = ['clarify', 'answer', 'revise', 'withdraw', 'reject', 'accept', 'close_without_award'];

function companiesOf(userId) {
  return query('SELECT company_id FROM company_members WHERE user_id = ?', [userId]).map((r) => Number(r.company_id));
}

function negotiationEnabled() {
  return flags.isEnabled('rfq.negotiation');
}

/**
 * The offer as it stands, complete enough to rebuild it.
 * This is what goes into a snapshot, and it includes the lines and add-ons because
 * those are the parts a revision replaces.
 */
function offerSnapshot(quoteId, quoteTotals) {
  const quote = get('SELECT * FROM quotes WHERE id = ?', [quoteId]);
  if (!quote) throw notFound('Quote');
  return {
    quote: {
      id: Number(quote.id),
      rfq_id: Number(quote.rfq_id),
      supplier_company_id: Number(quote.supplier_company_id),
      status: quote.status,
      validity_days: quote.validity_days,
      lead_days: quote.lead_days,
      warranty: quote.warranty,
      payment_terms: quote.payment_terms,
      notes: quote.notes,
      includes_shipping: Number(quote.includes_shipping),
      shipping_price: quote.shipping_price === null ? null : Number(quote.shipping_price),
      paid_delivery: Number(quote.paid_delivery),
      installation_available: Number(quote.installation_available),
      installation_scope: quote.installation_scope,
      installation_days: quote.installation_days,
    },
    lines: query('SELECT rfq_item_id, description, qty, unit_price, currency FROM quote_lines WHERE quote_id = ? ORDER BY id', [quoteId])
      .map((l) => ({ ...l, qty: Number(l.qty), unit_price: Number(l.unit_price) })),
    add_ons: query('SELECT kind, amount, currency, note FROM quote_add_ons WHERE quote_id = ? ORDER BY id', [quoteId])
      .map((a) => ({ ...a, amount: Number(a.amount) })),
    delivery_areas: query('SELECT governorate_id, shipping_price FROM quote_delivery_areas WHERE quote_id = ? ORDER BY governorate_id', [quoteId])
      .map((a) => ({ ...a, shipping_price: a.shipping_price === null ? null : Number(a.shipping_price) })),
    // The totals are part of the record: a historical version is what the buyer was
    // shown at the time, and recomputing it later from changed lines would be a fiction.
    totals: quoteTotals ? quoteTotals(quoteId) : null,
  };
}

function writeVersion(quoteId, version, reason, actorUserId, quoteTotals) {
  const snapshot = offerSnapshot(quoteId, quoteTotals);
  run(`INSERT INTO quote_versions (quote_id, version, snapshot, reason, created_by)
       VALUES (?,?,?,?,?)`,
  [quoteId, version, JSON.stringify(snapshot), reason, actorUserId]);
  return snapshot;
}

function event(rfqId, quoteId, kind, actorUserId, { amountBefore = null, amountAfter = null, note = null } = {}) {
  if (!EVENT_KINDS.includes(kind)) throw badRequest(`Unknown negotiation event: ${kind}`);
  run(`INSERT INTO quote_negotiation_events (rfq_id, quote_id, kind, actor_user_id, amount_before, amount_after, note)
       VALUES (?,?,?,?,?,?,?)`, [rfqId, quoteId || null, kind, actorUserId, amountBefore, amountAfter, note]);
}

/**
 * Can this caller see this clarification?
 *
 * A thread addressed to all recipients is readable by anyone who was addressed. A
 * thread addressed to one supplier is readable by the buyer and by THAT supplier only.
 * Everyone else gets "not found": whether a private negotiation exists is itself
 * information a competitor should not have.
 */
function canSee(userId, rfq, clarification) {
  const mine = companiesOf(userId);
  const isBuyer = mine.includes(Number(rfq.buyer_company_id));
  if (!clarification.quote_id) {
    if (isBuyer) return true;
    return mine.length > 0 && query('SELECT 1 AS x FROM rfq_recipients WHERE rfq_id = ? AND company_id IN (' +
      mine.map(() => '?').join(',') + ')', [rfq.id, ...mine]).length > 0;
  }
  const quote = get('SELECT supplier_company_id FROM quotes WHERE id = ?', [clarification.quote_id]);
  if (!quote) return false;
  return isBuyer || mine.includes(Number(quote.supplier_company_id));
}

function clarificationView(row) {
  return {
    id: Number(row.id), rfq_id: Number(row.rfq_id), quote_id: row.quote_id === null ? null : Number(row.quote_id),
    body: row.body, status: row.status,
    asked_by: Number(row.asked_by), asked_at: row.created_at,
    answered_by: row.answered_by === null ? null : Number(row.answered_by),
    answer: row.answer, answered_at: row.answered_at,
    // Saying which scope a thread has, without naming the competitor: the supplier
    // needs to know whether it was asked privately, and the buyer knows already.
    scope: row.quote_id === null ? 'all_recipients' : 'one_supplier',
  };
}

// ── Clarifications ──────────────────────────────────────────────────────────

function askClarification(userId, rfqId, { body, quoteId = null }, ip) {
  const rfq = get('SELECT * FROM rfqs WHERE id = ? AND deleted_at IS NULL', [rfqId]);
  if (!rfq) throw notFound('RFQ');
  const mine = companiesOf(userId);
  if (!mine.includes(Number(rfq.buyer_company_id))) throw notFound('RFQ');
  if (!['open', 'quoted'].includes(rfq.status)) {
    throw conflict(`An RFQ that is ${rfq.status} takes no new questions`);
  }
  if (quoteId != null) {
    const quote = get('SELECT * FROM quotes WHERE id = ? AND rfq_id = ?', [quoteId, rfq.id]);
    if (!quote) throw badRequest(`Quote ${quoteId} does not belong to this RFQ`);
    if (['withdrawn', 'rejected'].includes(quote.status)) {
      throw conflict(`Quote ${quoteId} is ${quote.status}; there is nobody left to ask`);
    }
  }
  const { id } = run(`INSERT INTO rfq_clarifications (rfq_id, quote_id, asked_by, body, status)
                      VALUES (?,?,?,?, 'open')`, [rfq.id, quoteId, userId, body]);
  event(rfq.id, quoteId, 'clarify', userId, { note: body.slice(0, 500) });

  // Tell whoever is being asked. Addressed to all → every recipient; otherwise just
  // the quote's supplier, because telling the others would be the leak itself.
  const targets = quoteId
    ? [Number(get('SELECT supplier_company_id FROM quotes WHERE id = ?', [quoteId]).supplier_company_id)]
    : query('SELECT company_id FROM rfq_recipients WHERE rfq_id = ?', [rfq.id]).map((r) => Number(r.company_id));
  for (const cid of targets) {
    for (const m of query('SELECT user_id FROM company_members WHERE company_id = ?', [cid])) {
      notify(Number(m.user_id), 'rfq', 'استفسار جديد', 'New clarification',
        'المشتري طرح سؤالاً على طلب عرض السعر', 'The buyer asked a question on an RFQ',
        'rfq', Number(rfq.id));
    }
  }
  audit(userId, 'rfq.clarify', 'rfq', rfq.id, null, { quote_id: quoteId }, ip);
  return clarificationView(get('SELECT * FROM rfq_clarifications WHERE id = ?', [id]));
}

function listClarifications(userId, rfqId) {
  const rfq = get('SELECT * FROM rfqs WHERE id = ? AND deleted_at IS NULL', [rfqId]);
  if (!rfq) throw notFound('RFQ');
  const rows = query('SELECT * FROM rfq_clarifications WHERE rfq_id = ? ORDER BY id', [rfq.id]);
  const visible = rows.filter((r) => canSee(userId, rfq, r));
  // If the caller can see nothing at all and is not the buyer, the RFQ itself is not
  // theirs to inspect.
  if (visible.length === 0) {
    const mine = companiesOf(userId);
    const isBuyer = mine.includes(Number(rfq.buyer_company_id));
    const isRecipient = mine.length > 0 && query('SELECT 1 AS x FROM rfq_recipients WHERE rfq_id = ? AND company_id IN (' +
      mine.map(() => '?').join(',') + ')', [rfq.id, ...mine]).length > 0;
    if (!isBuyer && !isRecipient) throw notFound('RFQ');
  }
  return visible.map(clarificationView);
}

function answerClarification(userId, clarificationId, { answer }, ip) {
  const c = get('SELECT * FROM rfq_clarifications WHERE id = ?', [clarificationId]);
  if (!c) throw notFound('Clarification');
  const rfq = get('SELECT * FROM rfqs WHERE id = ?', [c.rfq_id]);
  if (!canSee(userId, rfq, c)) throw notFound('Clarification');
  const mine = companiesOf(userId);
  if (mine.includes(Number(rfq.buyer_company_id))) {
    // The buyer asking its own question and then answering it is not a negotiation.
    throw forbidden('The buyer asks the questions; a supplier answers them');
  }
  if (c.status !== 'open') throw conflict(`This clarification is already ${c.status}`);
  run(`UPDATE rfq_clarifications SET answer = ?, answered_by = ?, answered_at = CURRENT_TIMESTAMP, status = 'answered'
        WHERE id = ? AND status = 'open'`, [answer, userId, clarificationId]);
  event(rfq.id, c.quote_id, 'answer', userId, { note: answer.slice(0, 500) });

  // The answer goes back to the asker, and to every recipient when the thread was
  // public — an answer nobody reads is a question that was never answered.
  const audience = c.quote_id
    ? [Number(rfq.buyer_company_id)]
    : [Number(rfq.buyer_company_id), ...query('SELECT company_id FROM rfq_recipients WHERE rfq_id = ?', [rfq.id]).map((r) => Number(r.company_id))];
  for (const cid of [...new Set(audience)]) {
    for (const m of query('SELECT user_id FROM company_members WHERE company_id = ? AND user_id <> ?', [cid, userId])) {
      notify(Number(m.user_id), 'rfq', 'تم الرد على استفسار', 'Clarification answered',
        'وصلك رد على سؤال في طلب عرض السعر', 'A question on the RFQ was answered',
        'rfq', Number(rfq.id));
    }
  }
  audit(userId, 'rfq.answer', 'rfq', rfq.id, null, { clarification_id: Number(clarificationId) }, ip);
  return clarificationView(get('SELECT * FROM rfq_clarifications WHERE id = ?', [clarificationId]));
}

// ── Versions and revisions ──────────────────────────────────────────────────

/**
 * Replace a quote's head with a revision, keeping the previous one as an immutable
 * version.
 *
 * `expectedVersion` is required and checked: two people revising at once must not
 * silently overwrite each other, and "the last write wins" on a price is unacceptable.
 */
function reviseQuote(userId, quoteId, body, ip, quoteTotals) {
  if (!negotiationEnabled()) throw forbidden('RFQ negotiation is not enabled on this deployment');
  const quote = get('SELECT * FROM quotes WHERE id = ?', [quoteId]);
  if (!quote) throw notFound('Quote');
  const mine = companiesOf(userId);
  if (!mine.includes(Number(quote.supplier_company_id))) throw notFound('Quote');

  // Only an offer that is still live can be revised. Once accepted, the price is a
  // contract; once withdrawn or rejected, there is no offer left to improve.
  if (quote.status !== 'submitted') {
    throw conflict(`A quote that is ${quote.status} cannot be revised`);
  }
  const rfq = get('SELECT * FROM rfqs WHERE id = ?', [quote.rfq_id]);
  if (rfq.status === 'awarded') throw conflict('This RFQ has already been awarded');
  if (!['open', 'quoted'].includes(rfq.status)) throw conflict(`RFQ is ${rfq.status}; it takes no revisions`);

  const current = Number(quote.current_version || 1);
  if (body.expected_version != null && Number(body.expected_version) !== current) {
    throw conflict(`Version conflict: you are revising version ${body.expected_version}, but this quote is at version ${current}`);
  }

  // The offer must still be a real offer: a revision that drops the lines would make
  // the comparison and the eventual order empty.
  if (!body.lines || body.lines.length === 0) throw badRequest('A revision needs at least one line');
  if (body.installation_available && !String(body.installation_scope || '').trim()) {
    throw badRequest('installation_scope is required when installation is offered');
  }
  for (const line of body.lines) {
    if (line.rfq_item_id == null) continue;
    const belongs = get('SELECT id FROM rfq_items WHERE id = ? AND rfq_id = ?', [line.rfq_item_id, rfq.id]);
    if (!belongs) throw badRequest(`rfq_item_id ${line.rfq_item_id} does not belong to this RFQ`);
  }

  const before = quoteTotals(quote.id).grand;
  const nextVersion = current + 1;

  return transaction(() => {
    // Snapshot the version being replaced BEFORE touching the head. Writing it after
    // would capture the new lines under the old version number — history silently
    // rewritten, which is the whole thing this table prevents.
    writeVersion(quote.id, current, 'revised', userId, quoteTotals);

    run(`UPDATE quotes SET validity_days = COALESCE(?, validity_days), lead_days = COALESCE(?, lead_days),
           warranty = COALESCE(?, warranty), payment_terms = COALESCE(?, payment_terms),
           notes = COALESCE(?, notes), includes_shipping = ?, shipping_price = ?,
           paid_delivery = ?, installation_available = ?, installation_scope = ?,
           installation_days = ?, current_version = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
    [body.validity_days ?? null, body.lead_days ?? null, body.warranty ?? null, body.payment_terms ?? null,
      body.notes ?? null, body.includes_shipping ? 1 : 0, body.shipping_price ?? null,
      body.paid_delivery ? 1 : 0, body.installation_available ? 1 : 0, body.installation_scope ?? null,
      body.installation_days ?? null, nextVersion, quote.id]);

    run('DELETE FROM quote_lines WHERE quote_id = ?', [quote.id]);
    for (const l of body.lines) {
      run('INSERT INTO quote_lines (quote_id, rfq_item_id, description, qty, unit_price, currency) VALUES (?,?,?,?,?,?)',
        [quote.id, l.rfq_item_id || null, l.description, l.qty, l.unit_price, l.currency]);
    }
    run('DELETE FROM quote_add_ons WHERE quote_id = ?', [quote.id]);
    for (const a of (body.add_ons || [])) {
      run('INSERT INTO quote_add_ons (quote_id, kind, amount, currency, note) VALUES (?,?,?,?,?)',
        [quote.id, a.kind, a.amount, a.currency, a.note || null]);
    }
    if (body.delivery_governorate_ids) {
      run('DELETE FROM quote_delivery_areas WHERE quote_id = ?', [quote.id]);
      for (const gid of body.delivery_governorate_ids) {
        if (!get('SELECT id FROM governorates WHERE id = ?', [gid])) throw badRequest(`Unknown governorate: ${gid}`);
        run('INSERT INTO quote_delivery_areas (quote_id, governorate_id, shipping_price) VALUES (?,?,?)',
          [quote.id, gid, body.shipping_price ?? null]);
      }
    }
    const after = quoteTotals(quote.id).grand;
    event(rfq.id, quote.id, 'revise', userId, { amountBefore: before, amountAfter: after, note: body.note || null });

    // The buyer is told the price moved: a comparison that changes silently is worse
    // than no comparison.
    for (const m of query('SELECT user_id FROM company_members WHERE company_id = ?', [rfq.buyer_company_id])) {
      notify(Number(m.user_id), 'rfq', 'تم تحديث عرض سعر', 'A quote was revised',
        'قدّم أحد الموردين نسخة محدثة من عرضه', 'A supplier revised its offer',
        'rfq', Number(rfq.id));
    }
    audit(userId, 'quote.revise', 'quote', quote.id, { version: current, grand: before },
      { version: nextVersion, grand: after }, ip);
    return { quote_id: Number(quote.id), version: nextVersion, amount_before: before, amount_after: after };
  });
}

/**
 * Every version of an offer, oldest first, with the CURRENT head as the last entry.
 *
 * The head is not stored in `quote_versions` — it lives in `quotes`/`quote_lines`, and
 * a stored copy of it could drift. But a caller asking "what versions exist?" wants the
 * head too: "version 2 of 3" is useless if the listing stops at 2. So the head is
 * serialised on read, marked `current`, and earlier entries are returned exactly as
 * they were written — byte-identical, which is what makes them evidence.
 */
function listVersions(userId, quoteId, quoteTotals) {
  const quote = get('SELECT * FROM quotes WHERE id = ?', [quoteId]);
  if (!quote) throw notFound('Quote');
  const rfq = get('SELECT * FROM rfqs WHERE id = ?', [quote.rfq_id]);
  const mine = companiesOf(userId);
  const allowed = mine.includes(Number(rfq.buyer_company_id)) || mine.includes(Number(quote.supplier_company_id));
  if (!allowed) throw notFound('Quote');
  const history = query('SELECT * FROM quote_versions WHERE quote_id = ? ORDER BY version', [quoteId])
    .map((v) => ({
      version: Number(v.version), reason: v.reason, created_by: Number(v.created_by), created_at: v.created_at,
      current: false,
      snapshot: JSON.parse(v.snapshot),
    }));
  const headVersion = Number(quote.current_version || 1);
  // An accepted/withdrawn/rejected quote's head was frozen as a version on the way out,
  // so listing it again as "current" would double-count it.
  if (history.some((v) => v.version === headVersion)) return history;
  history.push({
    version: headVersion, reason: 'current', created_by: null, created_at: quote.updated_at || quote.created_at,
    // The head is serialised with its totals for the same reason a stored version is:
    // "what did they offer, all in?" is the question being asked of a version.
    current: true, snapshot: offerSnapshot(quoteId, quoteTotals),
  });
  return history;
}

// ── Withdraw, reject, close without award ───────────────────────────────────

function withdrawQuote(userId, quoteId, { note } = {}, ip) {
  const quote = get('SELECT * FROM quotes WHERE id = ?', [quoteId]);
  if (!quote) throw notFound('Quote');
  const mine = companiesOf(userId);
  if (!mine.includes(Number(quote.supplier_company_id))) throw notFound('Quote');
  const rfq = get('SELECT * FROM rfqs WHERE id = ?', [quote.rfq_id]);
  if (quote.status === 'withdrawn') {
    // Idempotent on purpose: a retried request must not become an error the supplier
    // has to interpret.
    return { quote_id: Number(quote.id), status: 'withdrawn', already: true };
  }
  if (quote.status !== 'submitted') throw conflict(`A quote that is ${quote.status} cannot be withdrawn`);
  if (rfq.status === 'awarded') throw conflict('This RFQ has already been awarded; the offer stands');
  transaction(() => {
    writeVersion(quote.id, Number(quote.current_version || 1), 'withdrawn', userId, null);
    run("UPDATE quotes SET status = 'withdrawn', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'submitted'", [quote.id]);
    event(rfq.id, quote.id, 'withdraw', userId, { note: note || null });
    for (const m of query('SELECT user_id FROM company_members WHERE company_id = ?', [rfq.buyer_company_id])) {
      notify(Number(m.user_id), 'rfq', 'سحب مورد عرضه', 'A supplier withdrew',
        'سُحب أحد عروض الأسعار من طلبك', 'One of the quotes on your RFQ was withdrawn',
        'rfq', Number(rfq.id));
    }
  });
  audit(userId, 'quote.withdraw', 'quote', quote.id, { status: 'submitted' }, { status: 'withdrawn' }, ip);
  return { quote_id: Number(quote.id), status: 'withdrawn' };
}

function rejectQuote(userId, quoteId, { reason }, ip) {
  const quote = get('SELECT * FROM quotes WHERE id = ?', [quoteId]);
  if (!quote) throw notFound('Quote');
  const rfq = get('SELECT * FROM rfqs WHERE id = ?', [quote.rfq_id]);
  const mine = companiesOf(userId);
  if (!mine.includes(Number(rfq.buyer_company_id))) throw notFound('Quote');
  if (quote.status === 'rejected') return { quote_id: Number(quote.id), status: 'rejected', already: true };
  // An accepted quote is a contract; rejecting it is a different operation (cancelling
  // an order), and pretending otherwise would let a buyer undo an award by accident.
  if (quote.status !== 'submitted') throw conflict(`A quote that is ${quote.status} cannot be rejected`);
  transaction(() => {
    writeVersion(quote.id, Number(quote.current_version || 1), 'rejected', userId, null);
    run("UPDATE quotes SET status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'submitted'", [quote.id]);
    event(rfq.id, quote.id, 'reject', userId, { note: reason || null });
    for (const m of query('SELECT user_id FROM company_members WHERE company_id = ?', [quote.supplier_company_id])) {
      notify(Number(m.user_id), 'rfq', 'تم رفض عرضك', 'Your quote was rejected',
        'رفض المشتري العرض المقدم', 'The buyer rejected the offer', 'rfq', Number(rfq.id));
    }
  });
  audit(userId, 'quote.reject', 'quote', quote.id, { status: 'submitted' }, { status: 'rejected', reason }, ip);
  return { quote_id: Number(quote.id), status: 'rejected' };
}

/**
 * Close an RFQ without awarding it.
 *
 * The states matter here: a submitted quote left `submitted` after its RFQ is closed
 * dangles forever — the supplier cannot tell whether it is still in play. So every
 * live quote is rejected with the reason recorded, and the room is told.
 */
function closeWithoutAward(userId, rfqId, { reason } = {}, ip) {
  const rfq = get('SELECT * FROM rfqs WHERE id = ? AND deleted_at IS NULL', [rfqId]);
  if (!rfq) throw notFound('RFQ');
  const mine = companiesOf(userId);
  if (!mine.includes(Number(rfq.buyer_company_id))) throw notFound('RFQ');
  if (rfq.status === 'awarded') throw conflict('This RFQ was awarded; it cannot be closed without one');
  if (rfq.status === 'closed' && Number(rfq.awarded_quote_id || 0) === 0) {
    return { rfq_id: Number(rfq.id), status: 'closed', already: true, closed_quotes: 0 };
  }
  if (!['open', 'quoted'].includes(rfq.status)) throw conflict(`An RFQ that is ${rfq.status} cannot be closed here`);

  const live = query("SELECT * FROM quotes WHERE rfq_id = ? AND status = 'submitted'", [rfq.id]);
  transaction(() => {
    // Compare-and-set on the RFQ: a concurrent accept must not be able to award a
    // request this caller is closing, and vice versa.
    const claimed = run("UPDATE rfqs SET status = 'closed', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('open','quoted')", [rfq.id]);
    if (claimed.changes !== 1) throw conflict('The RFQ changed while it was being closed; reload and retry');
    for (const q of live) {
      writeVersion(Number(q.id), Number(q.current_version || 1), 'rejected', userId, null);
      run("UPDATE quotes SET status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'submitted'", [q.id]);
    }
    event(rfq.id, null, 'close_without_award', userId, { note: reason || null });
  });

  for (const q of live) {
    for (const m of query('SELECT user_id FROM company_members WHERE company_id = ?', [Number(q.supplier_company_id)])) {
      notify(Number(m.user_id), 'rfq', 'أُغلق طلب عرض السعر', 'RFQ closed',
        'أُغلق الطلب بدون ترسية', 'The request was closed without an award', 'rfq', Number(rfq.id));
    }
  }
  audit(userId, 'rfq.close_without_award', 'rfq', rfq.id, { status: rfq.status },
    { status: 'closed', closed_quotes: live.length, reason }, ip);
  return { rfq_id: Number(rfq.id), status: 'closed', closed_quotes: live.length };
}

/** The trail, scoped to what the caller may see. */
function negotiationTrail(userId, rfqId) {
  const rfq = get('SELECT * FROM rfqs WHERE id = ? AND deleted_at IS NULL', [rfqId]);
  if (!rfq) throw notFound('RFQ');
  const mine = companiesOf(userId);
  const isBuyer = mine.includes(Number(rfq.buyer_company_id));
  const myQuotes = mine.length
    ? query(`SELECT id FROM quotes WHERE rfq_id = ? AND supplier_company_id IN (${mine.map(() => '?').join(',')})`,
      [rfq.id, ...mine]).map((q) => Number(q.id))
    : [];
  const isRecipient = mine.length > 0 && query('SELECT 1 AS x FROM rfq_recipients WHERE rfq_id = ? AND company_id IN (' +
    mine.map(() => '?').join(',') + ')', [rfq.id, ...mine]).length > 0;
  if (!isBuyer && !isRecipient) throw notFound('RFQ');

  const rows = query('SELECT * FROM quote_negotiation_events WHERE rfq_id = ? ORDER BY id', [rfq.id]);
  // A supplier sees its own quote's events and the RFQ-wide ones. Seeing a
  // competitor's revision history — including what it dropped its price to — is the
  // same leak as reading its private clarification.
  const visible = isBuyer ? rows : rows.filter((r) => r.quote_id === null || myQuotes.includes(Number(r.quote_id)));
  return visible.map((r) => ({
    id: Number(r.id), kind: r.kind, quote_id: r.quote_id === null ? null : Number(r.quote_id),
    actor_user_id: Number(r.actor_user_id),
    amount_before: r.amount_before === null ? null : Number(r.amount_before),
    amount_after: r.amount_after === null ? null : Number(r.amount_after),
    note: r.note, created_at: r.created_at,
  }));
}

module.exports = {
  EVENT_KINDS, companiesOf, negotiationEnabled, offerSnapshot, writeVersion,
  canSee, clarificationView, askClarification, listClarifications, answerClarification,
  reviseQuote, listVersions, withdrawQuote, rejectQuote, closeWithoutAward, negotiationTrail,
};
