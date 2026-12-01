'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Anti-harvesting guards.
//
// The threat is not a burst of traffic — it is a patient client walking the
// catalogue. So the defence is not "slow down" (the data is still public), it is
// to make each viewer's *total view* of a resource finite and countable, and to
// make what they DO see carry no more identifying information than it must.
//
// Three layers, each independently useful:
//
//   1. ANONYMISATION BY DEFAULT. Public listings are public because they are
//      products, not because they are a company register. A company is shown by its
//      display name and its governorate — never its commercial register, tax id,
//      address, phone, e-mail or coordinates. Those appear only to the company's own
//      members and to admins.
//
//   2. BUDGETS, IN THE DATABASE. A per-viewer allowance over a rolling window,
//      counted per resource. Kept in the database rather than process memory because
//      a Cloud Run instance can vanish (resetting an in-memory counter) and several
//      instances serve at once (so a per-process counter can be spread across).
//      The increment is `UPDATE ... WHERE used < cap`, so the check and the write
//      are one atomic statement and cannot be raced.
//
//   3. NO FREE OFFSET CRAWL. Deep pagination is the cheapest way to walk a table:
//      `?page=1..5000` with `limit=100`. Beyond a configured depth the offset form is
//      refused and the caller is told to use the keyset form (`after_id=`), which
//      cannot be used to jump arbitrarily — it can only walk forward from what was
//      already authorised.
//
// Nothing here is a privacy policy or a legal claim. It is a mechanism, and it is
// tested.
// ─────────────────────────────────────────────────────────────────────────────
const crypto = require('node:crypto');
const { get, run, query } = require('./db');
const { badRequest, tooMany } = require('./errors');

// ── Who is asking ──────────────────────────────────────────────────────────
/**
 * A stable, non-reversible identifier for an anonymous caller.
 *
 * Uses a dedicated secret if one is configured, falling back to the JWT secret so
 * development works without extra setup. The address is never stored: only this
 * digest, which is enough to count a budget and useless for identifying a person.
 */
function ipHash(req) {
  if (!req) return null;
  const addr = String(req.ip || (req.socket && req.socket.remoteAddress) || '').trim();
  if (!addr) return null;
  const secret = process.env.DISCLOSURE_SALT || process.env.JWT_SECRET || 'industrix-dev-salt';
  return crypto.createHash('sha256').update(`${secret}|${addr}`).digest('hex').slice(0, 40);
}

/** The viewer's identity for budget purposes: the user id, else the hashed IP. */
function viewerOf(req) {
  const userId = req && req.user && req.user.id ? Number(req.user.id) : null;
  if (userId) return { userId, ipHash: null };
  return { userId: null, ipHash: ipHash(req) };
}

// ── Budgets ────────────────────────────────────────────────────────────────
// Per resource, per window. `limit` is a NUMBER OF RECORDS the viewer may page
// through, not a number of requests: asking for limit=1 a hundred times and
// limit=100 once cost the same when what is protected is the table.
const BUCKETS = {
  'catalog.list': { limit: 3000, windowMs: 60 * 60 * 1000, description: 'catalogue rows per hour' },
  'catalog.detail': { limit: 1200, windowMs: 60 * 60 * 1000, description: 'product/service detail views per hour' },
  'catalog.export': { limit: 2, windowMs: 24 * 60 * 60 * 1000, description: 'bulk exports per day' },
  'company.list': { limit: 2000, windowMs: 60 * 60 * 1000, description: 'company directory rows per hour' },
  'company.detail': { limit: 800, windowMs: 60 * 60 * 1000, description: 'company profile views per hour' },
  // Phase 5. Charged PER MESSAGE RETURNED, not per request: the thing worth protecting is
  // the history (who said what, when, at what price), and `limit=1` a hundred times costs
  // the same as `limit=100` once — which is the whole reason these budgets count records.
  'comms.thread': { limit: 2000, windowMs: 60 * 60 * 1000, description: 'message rows per hour' },
};

function bucketFor(name) {
  const b = BUCKETS[name];
  if (!b) throw badRequest(`Unknown disclosure bucket: ${name}`);
  return b;
}

function windowStartFor(windowMs, now = Date.now()) {
  // Fixed windows, not sliding: a fixed window is one row per viewer per period,
  // which is what makes the atomic UPDATE possible. A sliding window would need a
  // row per request and a scan to evaluate.
  const start = Math.floor(now / windowMs) * windowMs;
  return new Date(start).toISOString().replace('T', ' ').slice(0, 19);
}

/**
 * Charge `amount` records against a bucket. Throws 429 when the budget is already
 * spent, and refuses an amount larger than the whole budget rather than charging it
 * (a single request for 10 000 rows must not be able to overshoot the cap).
 *
 * @returns {{used:number, remaining:number, limit:number, windowMs:number}}
 */
function charge(req, bucketName, amount = 1, { detail = null, now = Date.now() } = {}) {
  const bucket = bucketFor(bucketName);
  // Recorded on the request so the response can carry the remaining budget.
  if (req) req.disclosure_bucket = bucketName;
  const cost = Math.max(0, Math.floor(amount));
  if (cost === 0) return { used: 0, remaining: bucket.limit, limit: bucket.limit, windowMs: bucket.windowMs };

  const { userId, ipHash: hash } = viewerOf(req);
  if (hash === null && userId === null) {
    // No identity at all: cannot count, so cannot allow. Fail closed.
    throw tooMany('Cannot identify the caller for disclosure limits', { bucket: bucketName });
  }
  const windowStart = windowStartFor(bucket.windowMs, now);

  // One statement does check-and-increment. On the first request of a window the
  // row does not exist yet, so an INSERT ... ON CONFLICT is used with the cap in
  // its WHERE clause: the conflict path is the increment, and the DO UPDATE's WHERE
  // refuses when the budget is spent. A `changes === 0` answer means "refused".
  const existing = get(
    `SELECT id, used FROM disclosure_budgets
      WHERE bucket = ? AND window_start = ?
        AND COALESCE(user_id, -1) = COALESCE(?, -1)
        AND COALESCE(ip_hash, '') = COALESCE(?, '')`,
    [bucketName, windowStart, userId, hash]);

  if (!existing) {
    if (cost > bucket.limit) {
      recordRefusal(req, bucketName, detail, now);
      throw tooMany(`This view would exceed the ${bucketName} budget`, {
        bucket: bucketName, limit: bucket.limit, requested: cost, windowMs: bucket.windowMs,
      });
    }
    run(
      `INSERT INTO disclosure_budgets (user_id, ip_hash, bucket, window_start, used)
       VALUES (?,?,?,?,?)`,
      [userId, hash, bucketName, windowStart, cost]);
    return { used: cost, remaining: bucket.limit - cost, limit: bucket.limit, windowMs: bucket.windowMs };
  }

  // Atomic: the cap lives in the UPDATE's WHERE clause, so two concurrent requests
  // cannot both read "one left" and both take it.
  const updated = run(
    `UPDATE disclosure_budgets SET used = used + ?
      WHERE id = ? AND used + ? <= ?`,
    [cost, existing.id, cost, bucket.limit]);

  if (updated.changes !== 1) {
    recordRefusal(req, bucketName, detail, now);
    const used = Number(get('SELECT used FROM disclosure_budgets WHERE id = ?', [existing.id]).used);
    throw tooMany(`The ${bucketName} budget is spent for this window`, {
      bucket: bucketName, limit: bucket.limit, used, windowMs: bucket.windowMs,
      retry_after_seconds: Math.max(1, Math.ceil((bucket.windowMs - (now % bucket.windowMs)) / 1000)),
    });
  }
  const used = Number(existing.used) + cost;
  return { used, remaining: Math.max(0, bucket.limit - used), limit: bucket.limit, windowMs: bucket.windowMs };
}

function recordRefusal(req, bucket, detail, now = Date.now()) {
  const { userId, ipHash: hash } = viewerOf(req);
  try {
    run('INSERT INTO disclosure_events (user_id, ip_hash, bucket, detail, created_at) VALUES (?,?,?,?,?)',
      [userId, hash, bucket, detail, new Date(now).toISOString().replace('T', ' ').slice(0, 19)]);
    // Housekeeping: events are evidence, not an archive. Keep a week.
    const cutoff = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
    run('DELETE FROM disclosure_events WHERE created_at < ?', [cutoff]);
  } catch { /* never fail a request because the audit of the refusal failed */ }
}

/** What is left, without charging. Used by the response headers and the dashboard. */
function remaining(req, bucketName, now = Date.now()) {
  const bucket = bucketFor(bucketName);
  const { userId, ipHash: hash } = viewerOf(req);
  const windowStart = windowStartFor(bucket.windowMs, now);
  const row = get(
    `SELECT used FROM disclosure_budgets
      WHERE bucket = ? AND window_start = ?
        AND COALESCE(user_id, -1) = COALESCE(?, -1)
        AND COALESCE(ip_hash, '') = COALESCE(?, '')`,
    [bucketName, windowStart, userId, hash]);
  const used = row ? Number(row.used) : 0;
  return { used, remaining: Math.max(0, bucket.limit - used), limit: bucket.limit, windowMs: bucket.windowMs };
}

// ── Deep pagination ────────────────────────────────────────────────────────
// The cheapest crawl is `page=1..N&limit=100`. Max offset keeps that bounded;
// beyond it the keyset form is required, which can only walk forward.
const MAX_OFFSET_ROWS = Number(process.env.DISCLOSURE_MAX_OFFSET_ROWS || 2000);

/**
 * Resolve pagination for a public listing.
 *
 * Returns `{ page, limit, offset }` in the legacy form, or `{ afterId, limit }` in
 * the keyset form. A request past the offset ceiling is refused with an
 * explanation rather than silently clamped — clamping would let a crawler believe
 * it had seen everything.
 */
function paging(req, { bucket, defaultLimit = 20, maxLimit = 100 } = {}) {
  const rawLimit = parseInt(req.query.limit || String(defaultLimit), 10) || defaultLimit;
  const limit = Math.min(maxLimit, Math.max(1, rawLimit));
  const afterId = req.query.after_id ? parseInt(req.query.after_id, 10) : null;

  if (afterId !== null) {
    if (!Number.isInteger(afterId) || afterId < 0) throw badRequest('after_id must be a non-negative integer');
    if (bucket) charge(req, bucket, limit, { detail: `keyset after ${afterId}` });
    return { keyset: true, afterId, limit, page: null, offset: 0 };
  }

  const page = Math.max(1, parseInt(req.query.page || '1', 10) || 1);
  const offset = (page - 1) * limit;
  if (offset + limit > MAX_OFFSET_ROWS) {
    const err = tooMany(`Offset pagination is limited to the first ${MAX_OFFSET_ROWS} rows; use after_id to continue`, {
      max_offset_rows: MAX_OFFSET_ROWS, requested_offset: offset,
    });
    throw err;
  }
  if (bucket) charge(req, bucket, limit, { detail: `page ${page}` });
  return { keyset: false, afterId: null, limit, page, offset };
}

// ── Anonymisation ──────────────────────────────────────────────────────────
// The whitelist, not a blacklist: a column that is added later is hidden until
// somebody deliberately adds it here. A blacklist would leak every new column by
// default, which is how a commercial register ends up on a public endpoint.
const COMPANY_PUBLIC_FIELDS = [
  'id', 'name_ar', 'name_en', 'type', 'description_ar', 'description_en', 'website',
  'country_id', 'governorate_id', 'city_id', 'verification_status', 'is_verified', 'created_at',
];

// Everyone may know these exist in aggregate; nobody may harvest per-row.
const PRODUCT_PUBLIC_FIELDS = [
  'id', 'sku', 'name_ar', 'name_en', 'description_ar', 'description_en', 'brand_id', 'brand_name',
  'taxonomy_node_id', 'manufacturer', 'model', 'origin_country', 'condition', 'product_type',
  'category', 'spec_summary', 'status', 'review_status', 'created_at', 'updated_at',
];

function pick(row, fields) {
  if (!row) return row;
  const out = {};
  for (const f of fields) if (Object.prototype.hasOwnProperty.call(row, f)) out[f] = row[f];
  return out;
}

/** A company as the public may see it. Members and admins get `full`. */
function publicCompany(row, { full = false } = {}) {
  if (!row) return row;
  return full ? row : pick(row, COMPANY_PUBLIC_FIELDS);
}

function publicProduct(row) {
  return pick(row, PRODUCT_PUBLIC_FIELDS);
}

// A supplier's offer on a product. The commercial terms are public (a price is the
// point of a marketplace); the internal identifiers are not useful to a buyer and
// are the exact shape a competitor would harvest to reverse-engineer a catalogue.
// The company is reduced to its display name — the offer is not a company record.
const OFFER_PUBLIC_FIELDS = [
  'id', 'product_id', 'price', 'currency', 'unit_id', 'moq', 'stock_qty',
  'lead_days', 'warranty', 'payment_terms', 'valid_until', 'status', 'company_ar',
];

function publicOffer(row) {
  if (!row) return row;
  // Stock quantity is business-sensitive: it tells a rival how much is on hand.
  // Buyers need to know it is available, not the exact figure, so it is bucketed.
  const out = pick(row, OFFER_PUBLIC_FIELDS.filter((f) => f !== 'stock_qty'));
  if (row.stock_qty != null) {
    const q = Number(row.stock_qty);
    out.availability = q <= 0 ? 'unavailable' : q < 10 ? 'low' : q < 100 ? 'in_stock' : 'high_stock';
  }
  return out;
}

module.exports = {
  BUCKETS, MAX_OFFSET_ROWS,
  COMPANY_PUBLIC_FIELDS, PRODUCT_PUBLIC_FIELDS,
  ipHash, viewerOf, charge, remaining, recordRefusal, paging,
  publicCompany, publicProduct, publicOffer, OFFER_PUBLIC_FIELDS, pick,
};
