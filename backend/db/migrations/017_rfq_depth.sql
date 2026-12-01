-- ─────────────────────────────────────────────────────────────────────────────
-- 017 — RFQ depth: clarifications, versions, negotiation trail (Phase 3).
--
--
-- THE PROBLEM THIS SOLVES IS NOT "MISSING SCREENS"
--
-- `quotes.status` already declares `withdrawn` and `rejected`, and RFQ already
-- declares `closed`. None of those states was reachable by any endpoint. A declared
-- state with no transition into it is not a feature waiting for a UI; it is a claim
-- the code does not keep.
--
-- The second problem is subtler. Once a supplier can revise a price, "what did they
-- offer on Tuesday?" becomes a question the system cannot answer unless the answer is
-- written down at the time. `quotes` is the HEAD. `quote_versions` is the history, and
-- it is append-only: nothing in this codebase updates a row there.
--
--
-- WHY A CLARIFICATION HAS A NULLABLE quote_id
--
--   quote_id IS NULL  →  addressed to every recipient of the RFQ (a specification
--                        question: "what pipe diameter?").
--   quote_id = N      →  addressed to one supplier only.
--
-- The second case is why `visibility` is not a column here: the addressee IS the
-- visibility, and a separate field could disagree with it. A question like "can you do
-- 500 at 190?" leaks a competitor's price to anyone who can read it, so the rule that a
-- scoped thread is invisible to other suppliers is enforced in code and covered by a
-- test that tries to read it as the wrong supplier.
--
-- Portable DDL only: CREATE TABLE/INDEX IF NOT EXISTS and ADD COLUMN. No
-- DROP/TRUNCATE/RENAME/ALTER COLUMN, verified by test/migrations.rollback.test.js.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── Who may respond, and as what ────────────────────────────────────────────
-- `rfq_recipients` already records who was addressed. This records what capability a
-- responder answers with, so a service RFQ can be answered by an installer who is not
-- a supplier — the same separation Phase 1 made for providers.
CREATE TABLE IF NOT EXISTS rfq_participants (
  id INTEGER PRIMARY KEY,
  rfq_id INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  -- supplier | installer | consultant
  capability TEXT NOT NULL DEFAULT 'supplier',
  invited_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_rfq_participant
  ON rfq_participants(rfq_id, company_id);

-- ── Clarifications ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS rfq_clarifications (
  id INTEGER PRIMARY KEY,
  rfq_id INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  -- NULL = addressed to all recipients; set = addressed to that quote's supplier only.
  quote_id INTEGER REFERENCES quotes(id) ON DELETE CASCADE,
  asked_by INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  answered_by INTEGER REFERENCES users(id),
  answer TEXT,
  answered_at TEXT,
  -- open | answered | withdrawn
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_clarification_rfq ON rfq_clarifications(rfq_id, id);
CREATE INDEX IF NOT EXISTS ix_clarification_quote ON rfq_clarifications(quote_id);

-- ── Versions: the immutable record ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS quote_versions (
  id INTEGER PRIMARY KEY,
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  -- The whole offer at that version, serialised. Deliberately a snapshot rather than a
  -- join back to quote_lines: lines are replaced on revision, so a foreign key would
  -- point at the CURRENT lines and silently rewrite history — the exact failure this
  -- table exists to prevent.
  snapshot TEXT NOT NULL,
  -- why this version exists: submitted | revised | withdrawn | rejected
  reason TEXT NOT NULL DEFAULT 'revised',
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- One row per version per quote: a duplicate version number would make "the previous
-- version" ambiguous.
CREATE UNIQUE INDEX IF NOT EXISTS ux_quote_version ON quote_versions(quote_id, version);

-- ── The negotiation trail ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS quote_negotiation_events (
  id INTEGER PRIMARY KEY,
  rfq_id INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  quote_id INTEGER REFERENCES quotes(id) ON DELETE CASCADE,
  -- clarify | answer | revise | withdraw | reject | accept | close_without_award
  kind TEXT NOT NULL,
  actor_user_id INTEGER NOT NULL REFERENCES users(id),
  -- The money side of the event, when there is one: a revision records the delta so
  -- "how much did they come down?" is a query, not a diff of JSON blobs.
  amount_before NUMERIC(14,2),
  amount_after NUMERIC(14,2),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_negotiation_rfq ON quote_negotiation_events(rfq_id, id);
CREATE INDEX IF NOT EXISTS ix_negotiation_quote ON quote_negotiation_events(quote_id);

-- ── The head's version counter ──────────────────────────────────────────────
-- ADD COLUMN only. Existing quotes are version 1 and their history is empty until the
-- first revision, which writes the "before" snapshot on the way through.
ALTER TABLE quotes ADD COLUMN current_version INTEGER NOT NULL DEFAULT 1;
