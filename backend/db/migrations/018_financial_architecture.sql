-- ─────────────────────────────────────────────────────────────────────────────
-- 018 — Phase 4, part 1: make the existing money tables usable.
--
-- `payment_settlements` has existed since 010 with ZERO references in src/. It also
-- has a `transaction_id NOT NULL`, which is the wrong shape for a settlement of an
-- obligation that has no payment behind it (and in this build, none can have one).
--
-- THE TEMPTING MOVE, AND WHY IT IS WRONG
--
-- The obvious fix is a fresh `financial_settlements` table with the right columns and
-- to leave the old one "unused". That is how a schema ends up with two settlement
-- tables and no answer to which one is true — and it is exactly what this repository
-- keeps finding in review. So the existing table is EXTENDED, not replaced.
-- `transaction_id` stays: it is the link to the payment being settled when one exists.
--
-- Portable DDL only: ALTER TABLE ... ADD COLUMN and CREATE IF NOT EXISTS. No DROP,
-- RENAME, ALTER COLUMN, or partial indexes — verified by migrations.rollback.test.js.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── Settlements become per-party ───────────────────────────────────────────
-- A settlement is "this company is owed this much, on this basis". The payer side is
-- the buyer's payment, which may not exist yet; the payee side never did exist.
ALTER TABLE payment_settlements ADD COLUMN party_kind TEXT;
ALTER TABLE payment_settlements ADD COLUMN party_company_id INTEGER;
ALTER TABLE payment_settlements ADD COLUMN obligation_id INTEGER;
ALTER TABLE payment_settlements ADD COLUMN withheld_reason TEXT;
ALTER TABLE payment_settlements ADD COLUMN released_by INTEGER;
ALTER TABLE payment_settlements ADD COLUMN released_at TEXT;

CREATE INDEX IF NOT EXISTS ix_settlement_party ON payment_settlements(party_company_id);
CREATE INDEX IF NOT EXISTS ix_settlement_obligation ON payment_settlements(obligation_id);

-- ── Refunds become approvable ──────────────────────────────────────────────
-- A refund that anyone can create and nobody approves is a liability, not a record.
-- `kind` distinguishes a full cancellation from a negotiated partial one, because the
-- obligation adjustments differ.
ALTER TABLE payment_refunds ADD COLUMN kind TEXT NOT NULL DEFAULT 'full';
ALTER TABLE payment_refunds ADD COLUMN approved_by INTEGER;
ALTER TABLE payment_refunds ADD COLUMN approved_at TEXT;

-- ── Disputes get a resolution owner ────────────────────────────────────────
ALTER TABLE payment_disputes ADD COLUMN resolved_by INTEGER;
