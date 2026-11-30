-- ─────────────────────────────────────────────────────────────────────────────
-- 013 — Phase 10: ratings that require a completed transaction, and disputes.
--
--
-- THE DEFECT THIS CLOSES
--
-- 005 created:
--     reviews(id, company_id, reviewer_user_id, rating, comment, created_at)
-- with no link to any business event. Nothing wrote to it (zero references in
-- src/), so it was dead — but a ratings endpoint built on it would let any
-- registered user rate any company in the marketplace, repeatedly, without ever
-- trading with it. That is a review-bombing hole, and the specification says
-- ratings are "possible only after a completed eligible business event".
--
--
-- WHY THE OLD TABLE IS NOT DROPPED HERE
--
-- My first version of this migration was `DROP TABLE IF EXISTS reviews` and the
-- repository refused it — `test/migrations.rollback.test.js` forbids DROP TABLE,
-- DROP COLUMN, TRUNCATE and RENAME in any migration, because the previous release
-- must still be able to serve on today's schema. The guard is right and was not
-- relaxed for me.
--
-- So this migration is EXPAND-only:
--   * the ratable shape is a new table, `order_ratings`;
--   * the old `reviews` table is left in place, unread and unwritten;
--   * `reviews_retired` makes that explicit, and a test asserts it is empty so the
--     contradiction cannot be discovered later by whoever writes a ratings UI
--     against the wrong table.
-- The old table may be dropped in a later release once no deployed version reads it
-- (the "contract" half), which is exactly what the rule is protecting.
--
--
-- TWO RATINGS PER ORDER
--
-- An order has two parties and both are being evaluated: the buyer wants to know
-- whether the supplier delivers, the supplier wants to know whether the buyer pays.
-- One `rating` on the order would record one side and lose the other. So
-- `author_role` ('buyer' | 'supplier') is part of the identity of a rating:
-- unique(order_id, author_role) lets each side rate once, and "rate your own
-- company" becomes impossible to express rather than merely rejected, because the
-- subject is the counterparty implied by the role, never a value from the request.
--
--
-- ELIGIBILITY, AND THE TWO WRONG WAYS TO DO IT
--
-- `REFERENCES orders(id)` proves only that the order EXISTS, not that it completed.
-- Two attempts failed before this one, both caught by running the DDL rather than
-- reading it:
--
--   1. A trigger keeping a mirror table in step. SQLite's `BEGIN ... END` trigger
--      bodies are not valid PostgreSQL, and the migration translator does not
--      rewrite them: the migration was SQLite-only while appearing portable.
--   2. A composite foreign key over (order_id, buyer, supplier, status) against a
--      mirror of the CURRENT status. This accepted a rating on a 'confirmed' order,
--      because the status claimed ('confirmed') matched the status that was real
--      ('confirmed'). It proved "you said what is true", never "the deal finished".
--      A deliberate probe refused the third combination and allowed the first, which
--      is how it was found.
--
-- This version makes the parent row a COMPLETION CERTIFICATE: a row in
-- `completed_orders` exists only if that order reached 'completed', and
-- `order_ratings.order_id` is a foreign key to it. No certificate, no rating — the
-- database refuses, and no code path can insert around it.
--
-- It cannot go stale: `ORDER_TRANSITIONS` in src/routes/trading.js ends at
-- `completed: []` (terminal) and has no admin bypass, so a certified order can never
-- become anything else. The certificate is written at that one transition.
--
--
-- WHICH LAYER ENFORCES WHAT — stated precisely, because "the database enforces it"
-- is easy to claim and easy to be wrong about:
--
--   completion      FOREIGN KEY -> completed_orders(order_id).
--   one per side    UNIQUE (order_id, author_role).
--   no self-rating  CHECK (author_company_id <> subject_company_id).
--   rating range    CHECK (rating BETWEEN 1 AND 5).
--   correct party   application logic (src/ratings.js): the author must own a
--                   company on THIS order, and the subject is then the other one.
--                   A bare foreign key cannot portably express "the buyer column or
--                   the supplier column, depending on a third value".
--
-- Portable DDL only: CREATE TABLE/INDEX IF NOT EXISTS. No ADD COLUMN, no trigger.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── The completion certificate ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS completed_orders (
  order_id INTEGER PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  buyer_company_id INTEGER NOT NULL REFERENCES companies(id),
  supplier_company_id INTEGER NOT NULL REFERENCES companies(id),
  completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- A key a foreign key may point at (the primary key is already one; this index also
-- gives the parties a lookup path for "everything this company completed").
CREATE INDEX IF NOT EXISTS ix_completed_orders_supplier ON completed_orders(supplier_company_id);
CREATE INDEX IF NOT EXISTS ix_completed_orders_buyer ON completed_orders(buyer_company_id);

-- ── Ratings ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS order_ratings (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES completed_orders(order_id),
  author_role TEXT NOT NULL,
  author_user_id INTEGER NOT NULL REFERENCES users(id),
  author_company_id INTEGER NOT NULL REFERENCES companies(id),
  -- The counterparty. Derived from author_role on the server, never from the body.
  subject_company_id INTEGER NOT NULL REFERENCES companies(id),
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (author_company_id <> subject_company_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_order_rating_side ON order_ratings(order_id, author_role);
CREATE INDEX IF NOT EXISTS ix_order_rating_subject ON order_ratings(subject_company_id);
CREATE INDEX IF NOT EXISTS ix_order_rating_author ON order_ratings(author_user_id);

-- ── The retired table, marked as retired ─────────────────────────────────────
-- `reviews` still exists (see the header: dropping it would break rollback). This
-- table records that it is dead, so a future contributor finds the fact in the
-- database rather than in a commit message, and a test asserts it has no rows.
CREATE TABLE IF NOT EXISTS reviews_retired (
  retired_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  replaced_by TEXT NOT NULL,
  reason TEXT NOT NULL
);
INSERT INTO reviews_retired (replaced_by, reason)
  SELECT 'order_ratings', 'reviews had no order link, so a rating could not be tied to a completed transaction; the shape is preserved for rollback but must not be written'
  WHERE NOT EXISTS (SELECT 1 FROM reviews_retired);

-- ── Disputes ─────────────────────────────────────────────────────────────────
-- The specification asks for "a business entity, status, evidence, and audit trail".
-- `reports` (005) is a generic abuse-report box with no entity link and no history,
-- so it is not reused: a dispute is opened by a party to a specific order.
CREATE TABLE IF NOT EXISTS disputes (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  opened_by_user_id INTEGER NOT NULL REFERENCES users(id),
  opened_by_company_id INTEGER NOT NULL REFERENCES companies(id),
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  resolution TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_disputes_order ON disputes(order_id);
CREATE INDEX IF NOT EXISTS ix_disputes_status ON disputes(status);

-- Evidence is a list, not a free-text field: a pointer to an uploaded file, or a
-- note, plus who added it.
CREATE TABLE IF NOT EXISTS dispute_evidence (
  id INTEGER PRIMARY KEY,
  dispute_id INTEGER NOT NULL REFERENCES disputes(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'file',
  file_id INTEGER REFERENCES files(id),
  note TEXT,
  added_by_user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_dispute_evidence_dispute ON dispute_evidence(dispute_id);

-- Append-only audit trail: no UPDATE or DELETE path exists in the API. One row per
-- state change.
CREATE TABLE IF NOT EXISTS dispute_events (
  id INTEGER PRIMARY KEY,
  dispute_id INTEGER NOT NULL REFERENCES disputes(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_user_id INTEGER NOT NULL REFERENCES users(id),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_dispute_events_dispute ON dispute_events(dispute_id);
