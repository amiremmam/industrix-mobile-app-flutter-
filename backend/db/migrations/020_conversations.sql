-- ─────────────────────────────────────────────────────────────────────────────
-- 020 — Phase 5: conversations linked to a business entity.
--
-- WHY THE EXISTING TABLES CANNOT BE EXTENDED (the plan changed, and this is why)
--
-- The intent was to extend `conversations` (005) rather than add a second messaging
-- table, for the reason Phase 4 extended settlements: two live sources of truth are how
-- a schema rots. That is impossible here.
--
-- `conversations` carries `UNIQUE(company_a_id, company_b_id)` — a table constraint, not
-- a standalone index. SQLite refuses to drop it ("index associated with UNIQUE or PRIMARY
-- KEY constraint cannot be dropped") and this repository's portability rule forbids the
-- 12-step rebuild. The constraint is not a nuisance either; it makes the phase's central
-- invariant UNSTATISFIABLE:
--
--   * two suppliers on one RFQ need two threads — (buyer, A) and (buyer, B) — and the
--     constraint rejects the second;
--   * the same pair must get a fresh thread per entity, and the constraint rejects that
--     too.
--
-- So the old pair-keyed tables are RETIRED — marked in the database, the way 013 retired
-- `reviews` — and the new tables are the only live ones. There is still exactly one
-- source of truth; it is simply the new one, and the marker says so where a future
-- contributor will find it.
-- Portable DDL: CREATE TABLE/INDEX IF NOT EXISTS only, plus one INSERT ... WHERE NOT EXISTS.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── The retirement marker ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS conversations_retired (
  table_name TEXT PRIMARY KEY,
  retired_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  replaced_by TEXT NOT NULL,
  reason TEXT NOT NULL
);
INSERT INTO conversations_retired (table_name, replaced_by, reason)
  SELECT 'conversations', 'threads',
    'keyed on a company PAIR, so every order, RFQ and complaint between two companies would share one stream; UNIQUE(company_a_id, company_b_id) cannot be dropped portably and rejects two threads for one pair'
  WHERE NOT EXISTS (SELECT 1 FROM conversations_retired WHERE table_name = 'conversations');
INSERT INTO conversations_retired (table_name, replaced_by, reason)
  SELECT 'messages', 'thread_messages',
    'hangs off conversations, so it inherits the pair keying; retained for rollback and must not be written'
  WHERE NOT EXISTS (SELECT 1 FROM conversations_retired WHERE table_name = 'messages');

-- ── A thread knows what it is about, and who is on each side ───────────────
-- entity_kind ∈ rfq | quote | order | shipment | service_order.
-- Both sides are stored explicitly and symmetrically, so opening the thread from either
-- end finds the same row — the legacy table could not do that at all.
CREATE TABLE IF NOT EXISTS threads (
  id INTEGER PRIMARY KEY,
  entity_kind TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  -- The two companies, stored SORTED (low id first) so uniqueness is symmetric by
  -- construction rather than by a lookup that must check both orderings.
  company_low_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  company_high_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Denormalised so the thread list sorts without scanning messages.
  last_message_at TEXT
);
-- One thread per entity per PAIR. Two suppliers on one RFQ therefore get two threads,
-- and the same pair gets a fresh thread for the next entity.
CREATE UNIQUE INDEX IF NOT EXISTS ux_thread_entity_pair
  ON threads(entity_kind, entity_id, company_low_id, company_high_id);
CREATE INDEX IF NOT EXISTS ix_thread_low ON threads(company_low_id);
CREATE INDEX IF NOT EXISTS ix_thread_high ON threads(company_high_id);

-- ── Membership is evidence, not a request field ────────────────────────────
CREATE TABLE IF NOT EXISTS thread_members (
  id INTEGER PRIMARY KEY,
  thread_id INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- buyer | supplier | carrier | hub | provider. Recorded so a screen can say which side
  -- a participant is on without inferring it from company type, which changes.
  side TEXT,
  -- Per MEMBER, not per thread: "3 unread" means three this person has not read.
  last_read_at TEXT,
  added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_thread_member
  ON thread_members(thread_id, company_id, user_id);
CREATE INDEX IF NOT EXISTS ix_thread_member_company ON thread_members(company_id);
CREATE INDEX IF NOT EXISTS ix_thread_member_user ON thread_members(user_id);

-- ── Messages are append-only ───────────────────────────────────────────────
-- No edited_at and no deleted_at, on purpose: a message that can be changed or removed
-- after the fact is not a record of a conversation. The absence of the columns is what
-- makes "append-only" a property rather than a convention — and the missing PATCH/DELETE
-- routes make it true of the API as well.
CREATE TABLE IF NOT EXISTS thread_messages (
  id INTEGER PRIMARY KEY,
  thread_id INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  sender_user_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  -- text | system. A system line ("order shipped") is written by the engine, not a person.
  kind TEXT NOT NULL DEFAULT 'text',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_thread_message_thread ON thread_messages(thread_id, id);

-- ── The read watermark is an ID, not a clock ───────────────────────────────
-- Counting unread by `created_at > last_read_at` loses every message sent in the same
-- SECOND as the read, because the columns have one-second resolution. Ids are monotonic,
-- so the watermark is the newest message id the member has seen. `last_read_at` is kept
-- for humans reading the table; it is no longer the thing the count depends on.
ALTER TABLE thread_members ADD COLUMN last_read_message_id INTEGER;
