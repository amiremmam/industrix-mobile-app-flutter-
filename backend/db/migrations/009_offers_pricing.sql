-- 009: Supplier offer workflow (Phase 6) + price intelligence inputs (Phase 7).
--
-- WHY EXTEND `quotes` AGAIN
-- A quote is already the offer entity (price lines + add-ons + totals, accepted
-- atomically into an order). What Phase 6 adds is structure the free-form
-- add-on rows could not carry: shipping as a priced component, installation as
-- scope+duration, per-governorate delivery areas, and attachments. Modelling a
-- second offer table would fork the award transaction, which is the one place
-- where a bug costs real money.
--
-- PORTABILITY: ALTER TABLE ADD COLUMN and CREATE TABLE IF NOT EXISTS only.

-- ── Structured commercial terms on an offer ─────────────────────────────────
-- Nullable on purpose: existing quotes (and any supplier that omits them) keep
-- working, and the comparator treats NULL as "not offered" rather than as zero.
ALTER TABLE quotes ADD COLUMN includes_shipping INTEGER NOT NULL DEFAULT 0;
ALTER TABLE quotes ADD COLUMN shipping_price NUMERIC(14,2);
ALTER TABLE quotes ADD COLUMN lead_days INTEGER;
ALTER TABLE quotes ADD COLUMN warranty TEXT;
ALTER TABLE quotes ADD COLUMN payment_terms TEXT;
ALTER TABLE quotes ADD COLUMN notes TEXT;
ALTER TABLE quotes ADD COLUMN paid_delivery INTEGER NOT NULL DEFAULT 0;
ALTER TABLE quotes ADD COLUMN installation_available INTEGER NOT NULL DEFAULT 0;
ALTER TABLE quotes ADD COLUMN installation_scope TEXT;
ALTER TABLE quotes ADD COLUMN installation_days INTEGER;
-- Landed cost is derived, never client-supplied: it is the number the buyer
-- compares, so it must be computed from the quote's own parts.
ALTER TABLE quotes ADD COLUMN landed_total NUMERIC(14,2);

-- ── Delivery areas per offer ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS quote_delivery_areas (
  id INTEGER PRIMARY KEY,
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  governorate_id INTEGER NOT NULL REFERENCES governorates(id),
  shipping_price NUMERIC(14,2),
  UNIQUE(quote_id, governorate_id)
);
CREATE INDEX IF NOT EXISTS ix_quote_areas_quote ON quote_delivery_areas(quote_id);

-- ── Price intelligence: the record of why an alert was raised ───────────────
-- Phase 7 requires storing the reason an offer is considered lower or better.
-- `quote_intel` is recomputed on every new quote; the history keeps the alerts
-- auditable ("we told you it was cheaper, here is the comparison we used").
CREATE TABLE IF NOT EXISTS quote_intel (
  id INTEGER PRIMARY KEY,
  rfq_id INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  landed_total NUMERIC(14,2) NOT NULL,
  is_lowest INTEGER NOT NULL DEFAULT 0,
  is_best_value INTEGER NOT NULL DEFAULT 0,
  value_score REAL,
  delta_from_lowest NUMERIC(14,2),
  percent_from_lowest REAL,
  ladder_position INTEGER,
  computed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(quote_id)
);
CREATE INDEX IF NOT EXISTS ix_quote_intel_rfq ON quote_intel(rfq_id, is_best_value);

-- ── Deadline sweeps (Phase 5) ───────────────────────────────────────────────
-- A dead-line reminder is an event that must fire once, not on every read, so
-- the sweep records what it has already said. Keyed by (rfq, user, kind).
CREATE TABLE IF NOT EXISTS deadline_alerts (
  id INTEGER PRIMARY KEY,
  rfq_id INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(rfq_id, user_id, kind)
);
