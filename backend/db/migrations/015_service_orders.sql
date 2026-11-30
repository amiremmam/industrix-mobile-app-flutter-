-- ─────────────────────────────────────────────────────────────────────────────
-- 015 — Service orders with independent providers (Phase 1).
--
--
-- THE DEFECT THIS CLOSES
--
-- `include_installation` on a quote is priced into `services_total` and therefore into
-- `grand_total` (src/pricing.js, src/routes/trading.js). Nothing wrote an installation
-- order. A buyer paid for a service that had no record, no owner and no state — the one
-- place in this codebase where revenue is collected against nothing.
--
--
-- WHY A PROVIDER IS NOT A SUPPLIER
--
-- The review that produced the roadmap imposed two things on this design:
--
--   1. A supplier must not be the only possible installer.
--   2. Third-party providers must be architecturally supported even while the first
--      workflow is supplier-provided.
--
-- A column on `supplies_offers` or a flag on the quote would have made "supplier does
-- the installation" structural. Instead a provider is a COMPANY WITH A CAPABILITY
-- (`service_provider_profiles`), and the assignment records HOW it was chosen:
--
--     source = 'supplier_bundled'  the quoting supplier is the provider
--              'marketplace_offer' an independent provider won the work
--              'admin_assigned'    an operator decided
--
-- That makes supplier-provided installation one value of a column rather than an
-- assumption baked into the schema — which is what "the initial workflow" should mean.
--
--
-- A REQUEST CAN EXIST WITH NO ASSIGNMENT
--
-- `service_requests` is separate from the orders, and `assignment_id` on the order is
-- what ties them. A request with no assignment is the exact state a paid-for service
-- enters when the supplier cannot install: it stays OPEN and visible to the provider
-- marketplace instead of being silently dropped. That state is the reason the two
-- tables are not one.
--
--
-- SEVERAL SMALL TABLES RATHER THAN ONE WITH A `kind` COLUMN
--
-- Installation and consultation have different terminal states (page 11 of the V4
-- diagram: `tech_receipt → warranty → completed` versus `delivered → approved →
-- closed`) and different required fields (warranty_until versus deliverables). One
-- table with a discriminator would have to make both sets nullable, which permits an
-- installation with no warranty and a consultation with a warranty period. Two tables
-- make those states unrepresentable.
--
-- Portable DDL only: CREATE TABLE/INDEX IF NOT EXISTS, no DROP/TRUNCATE/RENAME, no
-- ALTER COLUMN. Verified by test/migrations.rollback.test.js, unmodified.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── Provider capability ─────────────────────────────────────────────────────
-- Deliberately NOT a column on `companies`: a company is a company, and what it is
-- able to *do* is a separate fact with its own review state and its own evidence.
CREATE TABLE IF NOT EXISTS service_provider_profiles (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  -- installation | consultation
  capability TEXT NOT NULL,
  -- pending_review | active | suspended | rejected
  -- A company does not self-certify into the marketplace: declaring a capability makes
  -- it reviewable, and an operator activates it.
  status TEXT NOT NULL DEFAULT 'pending_review',
  lead_days INTEGER,
  certifications TEXT,
  notes TEXT,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- One profile per company per capability: a company may install AND consult, but not
-- declare installation twice.
CREATE UNIQUE INDEX IF NOT EXISTS ux_provider_capability
  ON service_provider_profiles(company_id, capability);
CREATE INDEX IF NOT EXISTS ix_provider_lookup
  ON service_provider_profiles(capability, status);
-- Coverage reuses company_service_areas (company_id, governorate_id), which already
-- exists from 003. No second coverage table is created.

-- ── The request (may be unassigned) ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS service_requests (
  id INTEGER PRIMARY KEY,
  master_order_id INTEGER NOT NULL REFERENCES master_orders(id) ON DELETE CASCADE,
  -- The child order whose cart line asked for the service, when there is one. NULL for
  -- a service added to a master order outside a supplier line.
  order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
  buyer_company_id INTEGER NOT NULL REFERENCES companies(id),
  capability TEXT NOT NULL,
  scope TEXT,
  site_governorate_id INTEGER REFERENCES governorates(id),
  -- open | assigned | cancelled
  status TEXT NOT NULL DEFAULT 'open',
  -- The amount already charged for this service, taken from the quote's services total.
  -- Recorded so the request carries the money, not just the intent.
  amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'EGP',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_service_request_open
  ON service_requests(capability, status);
CREATE INDEX IF NOT EXISTS ix_service_request_master
  ON service_requests(master_order_id);

-- ── Offers from providers ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS service_offers (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
  provider_company_id INTEGER NOT NULL REFERENCES companies(id),
  amount NUMERIC(14,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EGP',
  lead_days INTEGER,
  note TEXT,
  -- submitted | withdrawn | accepted | rejected
  status TEXT NOT NULL DEFAULT 'submitted',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- One live offer per provider per request: a provider revises by withdrawing, so a
-- comparison is never between two prices from the same company.
CREATE UNIQUE INDEX IF NOT EXISTS ux_service_offer_provider
  ON service_offers(request_id, provider_company_id);
CREATE INDEX IF NOT EXISTS ix_service_offer_request ON service_offers(request_id);

-- ── The assignment (how the provider was chosen) ────────────────────────────
CREATE TABLE IF NOT EXISTS service_order_assignments (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
  provider_company_id INTEGER NOT NULL REFERENCES companies(id),
  offer_id INTEGER REFERENCES service_offers(id),
  -- supplier_bundled | marketplace_offer | admin_assigned
  source TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'EGP',
  assigned_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- One assignment per request: awarding twice is a conflict, not a second owner.
CREATE UNIQUE INDEX IF NOT EXISTS ux_service_assignment_request
  ON service_order_assignments(request_id);

-- ── Installation orders (page 11 states, verbatim) ──────────────────────────
CREATE TABLE IF NOT EXISTS installation_orders (
  id INTEGER PRIMARY KEY,
  master_order_id INTEGER NOT NULL REFERENCES master_orders(id) ON DELETE CASCADE,
  request_id INTEGER NOT NULL REFERENCES service_requests(id),
  assignment_id INTEGER NOT NULL REFERENCES service_order_assignments(id),
  buyer_company_id INTEGER NOT NULL REFERENCES companies(id),
  provider_company_id INTEGER NOT NULL REFERENCES companies(id),
  -- pending | accepted | scheduled | in_progress | tech_receipt | warranty | completed | cancelled
  status TEXT NOT NULL DEFAULT 'pending',
  -- Set at tech_receipt from the configured warranty period. NULL until then, and the
  -- receipt is refused while no period is configured (OD-09) rather than guessed.
  warranty_until TEXT,
  scheduled_for TEXT,
  currency TEXT NOT NULL DEFAULT 'EGP',
  amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_installation_provider ON installation_orders(provider_company_id, status);
CREATE INDEX IF NOT EXISTS ix_installation_master ON installation_orders(master_order_id);

-- ── Consultation orders ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS consultation_orders (
  id INTEGER PRIMARY KEY,
  master_order_id INTEGER NOT NULL REFERENCES master_orders(id) ON DELETE CASCADE,
  request_id INTEGER NOT NULL REFERENCES service_requests(id),
  assignment_id INTEGER NOT NULL REFERENCES service_order_assignments(id),
  buyer_company_id INTEGER NOT NULL REFERENCES companies(id),
  provider_company_id INTEGER NOT NULL REFERENCES companies(id),
  -- pending | accepted | in_progress | delivered | approved | closed | cancelled
  status TEXT NOT NULL DEFAULT 'pending',
  deliverables TEXT,
  delivered_at TEXT,
  currency TEXT NOT NULL DEFAULT 'EGP',
  amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_consultation_provider ON consultation_orders(provider_company_id, status);
CREATE INDEX IF NOT EXISTS ix_consultation_master ON consultation_orders(master_order_id);

-- ── Append-only trail ───────────────────────────────────────────────────────
-- Which order table a row belongs to is explicit rather than inferred, because the two
-- have different state vocabularies.
CREATE TABLE IF NOT EXISTS service_events (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,               -- installation | consultation
  order_id INTEGER NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_user_id INTEGER NOT NULL REFERENCES users(id),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_service_events_order ON service_events(kind, order_id);
