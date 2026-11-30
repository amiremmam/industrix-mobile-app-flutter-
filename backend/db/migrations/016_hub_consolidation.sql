-- ─────────────────────────────────────────────────────────────────────────────
-- 016 — Hub consolidation (Phase 2).
--
--
-- THE INVARIANT THIS MIGRATION EXISTS TO MAKE TRUE
--
--     lot.quantity_on_hand  ==  SUM(hub_stock_movements.quantity_delta)
--
-- `quantity_on_hand` is a CACHE. It is never the source of truth. The ledger is.
--
-- The reason is not purity. A stock counter that any code path can UPDATE will drift
-- the first time a path is forgotten, and nothing will announce it: the number simply
-- becomes wrong, and every decision built on it is quietly wrong too. An append-only
-- ledger can be recomputed, so a drift is *detectable* — `reconcileLot()` in
-- src/hubs.js recomputes it, and a test asserts the two agree after a full scenario.
--
--
-- WHY A HUB MOVEMENT IS TWO LEGS OF ONE SHIPMENT
--
-- `shipments.parent_shipment_id` (ADD COLUMN only, so 015-era rows are unaffected and
-- the column is constant NULL for them) lets one shipment have several legs. A hub
-- movement is then: leg 1 supplier → hub, leg 2 hub → buyer, sharing a parent. The
-- alternative — a second, unrelated shipment — would break the buyer's tracking, the
-- OTP proof, and the question "where is my order".
--
--
-- WHY DAMAGE IS RECEIVED AND THEN MOVED OUT
--
-- A damaged unit was physically delivered to the hub. Pretending it did not arrive
-- makes the receipt disagree with the packing list, and the dispute becomes about
-- arithmetic instead of the goods. So it is received (accounted for) and then moved
-- out of on-hand by its own ledger row (not sellable). Both facts stay visible:
-- `received_damaged` on the line, and a negative movement on the lot.
--
-- Portable DDL only: CREATE TABLE/INDEX IF NOT EXISTS and ADD COLUMN. No
-- DROP/TRUNCATE/RENAME/ALTER COLUMN, verified by test/migrations.rollback.test.js.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── The physical hub ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hub_locations (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  governorate_id INTEGER REFERENCES governorates(id),
  address TEXT,
  -- Operating window as free text on purpose: "07:00-19:00, closed Friday" is a
  -- schedule, not a data model, and inventing a slot table nobody reads would be
  -- schema for its own sake.
  operating_hours TEXT,
  capacity_units INTEGER,
  -- active | suspended
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_hub_location_company ON hub_locations(company_id, status);

-- ── Receiving ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hub_receipts (
  id INTEGER PRIMARY KEY,
  hub_id INTEGER NOT NULL REFERENCES hub_locations(id),
  -- The inbound leg. A receipt without a shipment is a claim with no evidence.
  shipment_id INTEGER NOT NULL REFERENCES shipments(id),
  order_id INTEGER REFERENCES orders(id),
  -- expected | arrived | inspecting | accepted | rejected
  status TEXT NOT NULL DEFAULT 'expected',
  received_by INTEGER REFERENCES users(id),
  arrived_at TEXT,
  decided_at TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- One receipt per shipment per hub: receiving the same truck twice is a data error,
-- not a second receipt.
CREATE UNIQUE INDEX IF NOT EXISTS ux_hub_receipt_shipment ON hub_receipts(shipment_id, hub_id);
CREATE INDEX IF NOT EXISTS ix_hub_receipt_status ON hub_receipts(hub_id, status);

CREATE TABLE IF NOT EXISTS hub_receipt_lines (
  id INTEGER PRIMARY KEY,
  receipt_id INTEGER NOT NULL REFERENCES hub_receipts(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  quantity_expected INTEGER NOT NULL DEFAULT 0,
  -- What actually came off the truck.
  quantity_received INTEGER NOT NULL DEFAULT 0,
  quantity_damaged INTEGER NOT NULL DEFAULT 0,
  -- What inspection held back. Quarantined stock is neither sellable nor written off:
  -- it is waiting for a decision, and a decision that has not been made yet is a state.
  quantity_quarantined INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_hub_receipt_lines ON hub_receipt_lines(receipt_id);

CREATE TABLE IF NOT EXISTS hub_inspections (
  id INTEGER PRIMARY KEY,
  receipt_id INTEGER NOT NULL REFERENCES hub_receipts(id) ON DELETE CASCADE,
  -- passed | partial | quarantined | rejected
  outcome TEXT NOT NULL,
  notes TEXT,
  evidence_file_id INTEGER REFERENCES files(id),
  inspected_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_hub_inspection_receipt ON hub_inspections(receipt_id);

-- ── Storage ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hub_stock_lots (
  id INTEGER PRIMARY KEY,
  hub_id INTEGER NOT NULL REFERENCES hub_locations(id),
  receipt_line_id INTEGER REFERENCES hub_receipt_lines(id),
  description TEXT NOT NULL,
  bin TEXT,
  -- CACHED. The ledger below is the truth; reconcileLot() proves they agree.
  quantity_on_hand INTEGER NOT NULL DEFAULT 0,
  quantity_reserved INTEGER NOT NULL DEFAULT 0,
  -- available | reserved | dispatched | quarantined | written_off
  status TEXT NOT NULL DEFAULT 'available',
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_hub_lot_hub ON hub_stock_lots(hub_id, status);
CREATE INDEX IF NOT EXISTS ix_hub_lot_line ON hub_stock_lots(receipt_line_id);

-- ── The ledger: append-only, the actual truth ───────────────────────────────
CREATE TABLE IF NOT EXISTS hub_stock_movements (
  id INTEGER PRIMARY KEY,
  lot_id INTEGER NOT NULL REFERENCES hub_stock_lots(id) ON DELETE CASCADE,
  -- receive | reserve | release | consolidate | dispatch | damage | write_off | adjust
  kind TEXT NOT NULL,
  -- Signed: + in, - out. SUM(quantity_delta) for a lot IS its on-hand quantity.
  quantity_delta INTEGER NOT NULL,
  -- What caused it: a receipt line, a consolidation, an inspection. Nullable because
  -- an operator adjustment legitimately has none.
  ref_kind TEXT,
  ref_id INTEGER,
  actor_user_id INTEGER NOT NULL REFERENCES users(id),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_hub_movement_lot ON hub_stock_movements(lot_id);

-- ── Consolidation and dispatch ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hub_consolidations (
  id INTEGER PRIMARY KEY,
  hub_id INTEGER NOT NULL REFERENCES hub_locations(id),
  -- draft | ready | dispatched | delivered | cancelled
  status TEXT NOT NULL DEFAULT 'draft',
  drop_address TEXT,
  drop_governorate_id INTEGER REFERENCES governorates(id),
  -- The outbound leg. Two legs, one shipment: see the header.
  outbound_shipment_id INTEGER REFERENCES shipments(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  dispatched_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_hub_consolidation_hub ON hub_consolidations(hub_id, status);

CREATE TABLE IF NOT EXISTS hub_consolidation_lines (
  id INTEGER PRIMARY KEY,
  consolidation_id INTEGER NOT NULL REFERENCES hub_consolidations(id) ON DELETE CASCADE,
  lot_id INTEGER NOT NULL REFERENCES hub_stock_lots(id),
  quantity INTEGER NOT NULL,
  -- The buyer whose goods these are. Kept per line because one consolidated dispatch
  -- carries several buyers' goods, and "whose delivery is this" must be answerable
  -- line by line, not assumed from the shipment.
  buyer_company_id INTEGER REFERENCES companies(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_hub_cons_line ON hub_consolidation_lines(consolidation_id);

-- ── The leg structure ───────────────────────────────────────────────────────
-- ADD COLUMN only: every existing shipment keeps NULL and behaves exactly as before
-- (pinned by the first test in test/hub-consolidation.test.js, written before this).
ALTER TABLE shipments ADD COLUMN parent_shipment_id INTEGER REFERENCES shipments(id);
ALTER TABLE shipments ADD COLUMN leg_number INTEGER;
ALTER TABLE shipments ADD COLUMN hub_id INTEGER REFERENCES hub_locations(id);
