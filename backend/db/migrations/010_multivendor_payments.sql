-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 8 + 9: multi-vendor cart and orders, and a payments domain that is
-- deliberately inert.
--
-- The blocker recorded in the Phase 0 gap analysis was `orders.supplier_company_id
-- NOT NULL`: one order, one supplier, so a cart spanning two suppliers had nowhere
-- to live. The fix is NOT to drop that constraint — a supplier order legitimately
-- has exactly one supplier, and weakening it would let a supplier see, and act on,
-- another supplier's lines.
--
-- Instead the Master Order is a new PARENT. A master order belongs to the buyer and
-- has no supplier; the existing orders table keeps its one-supplier shape and each
-- row becomes a CHILD of the master. Checkout splits one cart into N child orders
-- inside a single transaction, so the existing order flow, transitions, history and
-- authorisation continue to work untouched.
--
-- Portable DDL only: CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS and
-- ALTER TABLE ADD COLUMN. Nothing is dropped, renamed or retyped.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── Cart ───────────────────────────────────────────────────────────────────
-- A cart line points at a supplier's QUOTE, not at a product: the price the buyer
-- sees in the cart must be an offer they were actually given, not a catalogue
-- price that may have moved since. `include_installation` is part of the identity
-- of a line because the same offer with and without installation are two
-- commercial options, not the same item twice.
CREATE TABLE IF NOT EXISTS cart_items (
  id INTEGER PRIMARY KEY,
  buyer_company_id INTEGER NOT NULL REFERENCES companies(id),
  created_by INTEGER REFERENCES users(id),
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  quantity REAL NOT NULL DEFAULT 1,
  include_installation INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_cart_items_buyer ON cart_items(buyer_company_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_cart_items_line
  ON cart_items(buyer_company_id, quote_id, include_installation);

-- ── Master order ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS master_orders (
  id INTEGER PRIMARY KEY,
  buyer_company_id INTEGER NOT NULL REFERENCES companies(id),
  created_by INTEGER REFERENCES users(id),
  currency TEXT NOT NULL DEFAULT 'EGP',
  net_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  vat_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  shipping_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  services_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  grand_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'placed',
  -- Set when the client supplies an idempotency key: a second checkout with the
  -- same key returns the original master order instead of buying twice.
  checkout_key TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_master_orders_buyer ON master_orders(buyer_company_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_master_orders_checkout_key ON master_orders(checkout_key);

CREATE TABLE IF NOT EXISTS master_order_status_history (
  id INTEGER PRIMARY KEY,
  master_order_id INTEGER NOT NULL REFERENCES master_orders(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by INTEGER REFERENCES users(id),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Child orders. `order_kind` distinguishes the three legs the spec asks for:
--   supplier     — goods from one supplier (the pre-existing shape, the default)
--   installation — a service/installation leg
--   shipment     — a logistics leg, whose supplier_company_id is the carrier
-- A child order with a master_order_id is part of a multi-vendor purchase; a NULL
-- master_order_id is a standalone order created the old way, which keeps every
-- existing order working unchanged.
ALTER TABLE orders ADD COLUMN master_order_id INTEGER;
ALTER TABLE orders ADD COLUMN order_kind TEXT NOT NULL DEFAULT 'supplier';
CREATE INDEX IF NOT EXISTS ix_orders_master ON orders(master_order_id);
CREATE INDEX IF NOT EXISTS ix_orders_kind ON orders(order_kind);

-- ── Payments: a domain model, not a payment system ─────────────────────────
-- Every table below is written only by src/payments.js, which refuses to move a
-- transaction out of `payment_not_configured` unless a provider is configured.
-- There is no provider SDK in this repository and no credentials; the honest state
-- is "not configured", and it is stored, not inferred.
CREATE TABLE IF NOT EXISTS payment_transactions (
  id INTEGER PRIMARY KEY,
  master_order_id INTEGER REFERENCES master_orders(id),
  order_id INTEGER REFERENCES orders(id),
  buyer_company_id INTEGER NOT NULL REFERENCES companies(id),
  provider TEXT NOT NULL DEFAULT 'none',
  provider_reference TEXT,
  amount NUMERIC(14,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EGP',
  status TEXT NOT NULL DEFAULT 'payment_not_configured',
  failure_reason TEXT,
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- The idempotency key is the whole anti-double-charge mechanism: a retried POST
-- returns the original transaction instead of creating a second one. It must be a
-- real constraint, not a read-then-insert check that two requests can race past.
CREATE UNIQUE INDEX IF NOT EXISTS ux_payment_tx_idempotency ON payment_transactions(idempotency_key);
CREATE INDEX IF NOT EXISTS ix_payment_tx_master ON payment_transactions(master_order_id);

CREATE TABLE IF NOT EXISTS payment_refunds (
  id INTEGER PRIMARY KEY,
  transaction_id INTEGER NOT NULL REFERENCES payment_transactions(id) ON DELETE CASCADE,
  amount NUMERIC(14,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EGP',
  reason TEXT,
  provider_reference TEXT,
  status TEXT NOT NULL DEFAULT 'payment_not_configured',
  requested_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payment_settlements (
  id INTEGER PRIMARY KEY,
  transaction_id INTEGER NOT NULL REFERENCES payment_transactions(id) ON DELETE CASCADE,
  amount NUMERIC(14,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EGP',
  provider_reference TEXT,
  settled_at TEXT,
  status TEXT NOT NULL DEFAULT 'payment_not_configured',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payment_disputes (
  id INTEGER PRIMARY KEY,
  transaction_id INTEGER NOT NULL REFERENCES payment_transactions(id) ON DELETE CASCADE,
  opened_by INTEGER REFERENCES users(id),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  resolution TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
