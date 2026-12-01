'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Feature flags and limits for expensive operations (Phase 11).
//
// Two deliberate design choices, both because a flag system that lies is worse
// than no flag system:
//
//   1. Defaults are code, overrides are data. A flag nobody has touched reads as
//      its declared default. An empty table therefore means "normal behaviour",
//      not "everything disabled" — the failure mode of the reverse design is a
//      fresh deploy that silently turns the marketplace off.
//
//   2. An unknown flag throws instead of defaulting to off. A typo in a flag name
//      must be a loud error at development time, not a feature that quietly
//      disappears in production.
// ─────────────────────────────────────────────────────────────────────────────
const { get, run, query } = require('./db');
const { badRequest, forbidden, tooMany } = require('./errors');

// Every flag the running system consults, with the default it should have when
// nobody has said otherwise. Adding a flag here is what makes it known.
const DEFAULTS = {
  'matching.auto_match': { enabled: true, description: 'Create a pricing request runs the matcher automatically' },
  'matching.notify': { enabled: true, description: 'Matched suppliers receive an in-app notification' },
  'offers.lowest_price_alert': { enabled: true, description: 'Alert the buyer when a strictly lower quote arrives' },
  'deadlines.sweep': { enabled: true, description: 'The deadline sweep sends reminders' },
  'cart.multi_vendor': { enabled: true, description: 'Allow a cart spanning more than one supplier' },
  // True because the endpoint is honest without a provider: it records intent and
  // answers `payment_not_configured`. The flag exists to switch that off entirely
  // (e.g. a deployment that must not store any payment intent at all).
  'payments.enabled': { enabled: true, description: 'Accept payment intent requests (no money moves while no provider is configured)' },

  // ── Roadmap gates (docs/roadmap-to-flowchart-v4.md) ────────────────────────
  // Every one of these defaults to OFF. A phase lands dark and is switched on when
  // its end-to-end test is green, which is how "a table exists" is prevented from
  // being mistaken for "the feature works" — the promise is made by the default,
  // not by discipline.
  'services.installation': { enabled: false, description: 'Installation orders and independent installation providers' },
  'services.consultation': { enabled: false, description: 'Consultation orders and independent consultants' },
  'hub.consolidation': { enabled: false, description: 'Hub receiving, inspection, storage and consolidation' },
  'rfq.negotiation': { enabled: false, description: 'Clarifications, quote versions and negotiation history' },
  'finance.settlement': { enabled: false, description: 'Commission policies, obligations and settlements (records only; no money moves)' },
  'comms.threads': { enabled: false, description: 'Conversations linked to a business entity' },
  // Phase 6. Filing a report is open to everyone and harmless; acting on one is what this
  // gate covers. Default OFF so a deployment that has not staffed moderation does not
  // accumulate decisions nobody reviewed.
  'moderation.enabled': { enabled: false, description: 'Moderator decisions on reported content (hid / restored)' },
};

function isKnown(key) { return Object.prototype.hasOwnProperty.call(DEFAULTS, key); }

/** The effective value: a stored override if one exists, else the declared default. */
function isEnabled(key) {
  if (!isKnown(key)) throw badRequest(`Unknown feature flag: ${key}`);
  const row = get('SELECT enabled FROM feature_flags WHERE key = ?', [key]);
  if (row) return Number(row.enabled) === 1;
  return DEFAULTS[key].enabled;
}

/** Every known flag with its effective value and where that value came from. */
function list() {
  const rows = query('SELECT * FROM feature_flags');
  const overrides = new Map(rows.map((r) => [r.key, r]));
  return Object.keys(DEFAULTS).map((key) => {
    const o = overrides.get(key);
    return {
      key,
      enabled: o ? Number(o.enabled) === 1 : DEFAULTS[key].enabled,
      source: o ? 'override' : 'default',
      description: DEFAULTS[key].description,
      updated_at: o ? o.updated_at : null,
    };
  });
}

/**
 * Throw unless the flag is on. Used by routes so a disabled feature answers 403
 * with the flag name, instead of half-working.
 */
function requireFlag(key) {
  if (isEnabled(key)) return;
  const err = forbidden(`This feature is turned off: ${key}`);
  err.details = { feature_flag: key };
  throw err;
}

// ── Expensive operations ───────────────────────────────────────────────────
// Counted per user per operation in a sliding window. A matching run over a whole
// taxonomy costs real time, and the global HTTP limiter cannot distinguish it from
// a cheap GET.
const LIMITS = {
  'rfq.match': { max: 10, windowMs: 10 * 60 * 1000, description: 'Matching runs per user per 10 minutes' },
  'cart.checkout': { max: 20, windowMs: 10 * 60 * 1000, description: 'Checkouts per user per 10 minutes' },
  'rfq.notify_matched': { max: 5, windowMs: 60 * 60 * 1000, description: 'Matched-supplier notification blasts per hour' },
};

function limitFor(operation) {
  return LIMITS[operation] || null;
}

/**
 * Record a run and refuse when the caller is over the limit. Counted BEFORE the
 * work happens: recording after the fact lets the (n+1)th call start while the
 * first n are still running, which is exactly the stampede the limit exists for.
 */
function consumeOperation(userId, operation, { detail = null, now = Date.now() } = {}) {
  const limit = limitFor(operation);
  if (!limit) throw badRequest(`Unknown limited operation: ${operation}`);
  const since = new Date(now - limit.windowMs).toISOString().replace('T', ' ').slice(0, 19);
  const used = query(
    'SELECT COUNT(*) AS c FROM operation_runs WHERE operation = ? AND user_id = ? AND ran_at >= ?',
    [operation, userId, since])[0].c;
  if (Number(used) >= limit.max) {
    throw tooMany(
      `Too many ${operation} runs: limit is ${limit.max} per ${Math.round(limit.windowMs / 60000)} minutes`,
      { operation, limit: limit.max, windowMs: limit.windowMs });
  }
  run('INSERT INTO operation_runs (user_id, operation, detail) VALUES (?,?,?)', [userId, operation, detail]);
  // Housekeeping: the table is a working set, so drop anything older than the
  // widest window in use. Failures here must never fail the business operation.
  try {
    const widest = Math.max(...Object.values(LIMITS).map((l) => l.windowMs));
    const cutoff = new Date(now - widest * 2).toISOString().replace('T', ' ').slice(0, 19);
    run('DELETE FROM operation_runs WHERE ran_at < ?', [cutoff]);
  } catch { /* best effort */ }
  return { used: Number(used) + 1, remaining: limit.max - Number(used) - 1, limit: limit.max };
}

module.exports = { DEFAULTS, LIMITS, isKnown, isEnabled, list, requireFlag, limitFor, consumeOperation };
