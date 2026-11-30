-- 008: Supplier Interest Profile — what a supplier company is willing and able
-- to be matched against.
--
-- WHY A NEW TABLE AND NOT `company_specializations`
-- `company_specializations` (001_core.sql:102) is a two-column join of
-- company→taxonomy and nothing writes it. An interest profile needs capacity,
-- lead time, service flags, quantity bands, availability and opt-outs — those are
-- properties of the COMPANY, not of a taxonomy pair, and scattering them across
-- four join tables would make every read a six-way join.
--
-- `company_specializations` is therefore kept and reused for the taxonomy axis
-- (no new taxonomy table), extended with the commercial attributes that were
-- missing. `company_service_areas` is reused the same way for geography.
--
-- PORTABILITY: CREATE TABLE IF NOT EXISTS + ALTER TABLE ADD COLUMN only.

-- ── The profile (one row per company) ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS supplier_interest_profiles (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL UNIQUE REFERENCES companies(id) ON DELETE CASCADE,

  -- Commercial capability. NULL means "not stated", which the matcher scores as
  -- neutral rather than as a failure — an unstated capacity must not exclude a
  -- supplier that is otherwise a perfect fit.
  min_qty REAL,
  max_qty REAL,
  monthly_capacity REAL,
  lead_days INTEGER,

  -- Services the company actually provides.
  provides_shipping INTEGER NOT NULL DEFAULT 0,
  provides_installation INTEGER NOT NULL DEFAULT 0,
  provides_maintenance INTEGER NOT NULL DEFAULT 0,
  provides_consulting INTEGER NOT NULL DEFAULT 0,

  -- Availability state the supplier controls.
  availability TEXT NOT NULL DEFAULT 'available',
  accepting_requests INTEGER NOT NULL DEFAULT 1,

  -- Brand and model scope, comma-separated. Free text on purpose: a supplier's
  -- brand list is messy in reality and the matcher treats it as a soft signal.
  brands TEXT,
  models TEXT,

  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ── Categories the supplier refuses ─────────────────────────────────────────
-- A negative signal needs its own row: "receive everything except X" cannot be
-- expressed by absence in the interest list, because absent means "not stated".
CREATE TABLE IF NOT EXISTS supplier_opt_outs (
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  taxonomy_node_id INTEGER NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (company_id, taxonomy_node_id)
);

-- ── Commercial attributes on the existing taxonomy link ─────────────────────
-- `company_specializations` becomes the interest taxonomy axis. `is_primary`
-- lets a supplier say "this is what I mostly do", which the matcher weights.
ALTER TABLE company_specializations ADD COLUMN is_primary INTEGER NOT NULL DEFAULT 0;
ALTER TABLE company_specializations ADD COLUMN created_at TEXT;

-- ── Notification preferences ────────────────────────────────────────────────
-- The existing table is per USER and was never written by anything. A supplier's
-- decision to receive matched requests is commercial, so it belongs to the
-- company; per-user delivery preferences stay on the existing table and are now
-- finally honoured by the notification sender.
CREATE TABLE IF NOT EXISTS company_notification_settings (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  matched_requests INTEGER NOT NULL DEFAULT 1,
  quote_updates INTEGER NOT NULL DEFAULT 1,
  order_updates INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ── Matching results ───────────────────────────────────────────────────────
-- One row per (rfq, company): either matched with a score and its reasons, or
-- suppressed with the single reason that excluded it. Storing the suppressed
-- rows too is what makes "why did supplier X not receive this?" answerable
-- instead of a support ticket.
CREATE TABLE IF NOT EXISTS rfq_matches (
  id INTEGER PRIMARY KEY,
  rfq_id INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  score REAL NOT NULL DEFAULT 0,
  reasons_json TEXT,
  matched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'matched',
  suppression_reason TEXT,
  notified_at TEXT,
  UNIQUE(rfq_id, company_id)
);
CREATE INDEX IF NOT EXISTS ix_rfq_matches_rfq ON rfq_matches(rfq_id, status);
CREATE INDEX IF NOT EXISTS ix_rfq_matches_company ON rfq_matches(company_id);

-- ── Notifications: dedupe, deep link, delivery state (Phase 5) ──────────────
-- The existing table has kind/ref/is_read. Missing: an idempotency key (so a
-- re-run cannot notify twice), a deep link the client can route, and an honest
-- delivery state. `delivered` here means "stored in the database and readable by
-- the client" — it does NOT mean a push was sent.
ALTER TABLE notifications ADD COLUMN dedupe_key TEXT;
ALTER TABLE notifications ADD COLUMN deep_link TEXT;
ALTER TABLE notifications ADD COLUMN delivery_status TEXT NOT NULL DEFAULT 'delivered';
ALTER TABLE notifications ADD COLUMN company_id INTEGER REFERENCES companies(id);
-- UNIQUE on a nullable column: SQLite and PostgreSQL both allow many NULLs, so
-- pre-existing rows (which have no key) do not collide.
CREATE UNIQUE INDEX IF NOT EXISTS ux_notifications_dedupe ON notifications(dedupe_key);

-- Provider-agnostic delivery queue. Rows exist for push/email intents that have
-- no provider, so "not delivered" is recorded rather than assumed.
CREATE TABLE IF NOT EXISTS notification_outbox (
  id INTEGER PRIMARY KEY,
  notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending_provider',
  reason TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  dedupe_key TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_outbox_state ON notification_outbox(state, channel);

CREATE INDEX IF NOT EXISTS ix_interest_availability ON supplier_interest_profiles(availability, accepting_requests);
CREATE INDEX IF NOT EXISTS ix_opt_outs_node ON supplier_opt_outs(taxonomy_node_id);

-- ── Request mode (Phase 4) ─────────────────────────────────────────────────
-- 'manual' is the pre-existing behaviour and stays the default, so every RFQ
-- created today keeps working exactly as before.
ALTER TABLE rfqs ADD COLUMN matching_mode TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE rfqs ADD COLUMN quote_deadline TEXT;
ALTER TABLE rfqs ADD COLUMN required_services TEXT;
