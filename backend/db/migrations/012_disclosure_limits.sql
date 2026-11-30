-- ─────────────────────────────────────────────────────────────────────────────
-- 012 — Anti-harvesting: per-viewer disclosure limits.
--
-- The requirement: a public catalogue must be genuinely browsable, and must not be
-- a database dump one HTTP client can pull in an afternoon. A global HTTP rate
-- limit cannot express that — 600 requests/minute is generous for a human and
-- catastrophic for a script, because the damage is cumulative, not bursty.
--
-- So the limits here are BUDGETS OVER A WINDOW, counted per viewer per resource,
-- and they are stored in the database for two reasons:
--
--   * a Cloud Run instance can be replaced at any moment, so an in-memory counter
--     would reset on every cold start (this is finding F-5 in the status file);
--   * several instances serve traffic at once, so a per-process counter would let
--     a harvester simply spread requests across instances.
--
-- Portable DDL only: CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS.
-- ─────────────────────────────────────────────────────────────────────────────

-- One row per (viewer, bucket, window). `used` is incremented atomically with an
-- UPDATE ... WHERE used < cap, so the check and the write cannot be raced apart.
CREATE TABLE IF NOT EXISTS disclosure_budgets (
  id INTEGER PRIMARY KEY,
  -- A signed-in user, or NULL for an anonymous caller identified by hashed IP.
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  -- sha256 of the caller's address. Never the address itself: this table is read
  -- by operators, and an IP is personal data.
  ip_hash TEXT,
  bucket TEXT NOT NULL,
  window_start TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- The identity of a budget row: one per viewer per bucket per window.
CREATE UNIQUE INDEX IF NOT EXISTS ux_disclosure_budget_row
  ON disclosure_budgets(bucket, window_start, user_id, ip_hash);
CREATE INDEX IF NOT EXISTS ix_disclosure_budget_window ON disclosure_budgets(window_start);

-- Records that a caller hit a limit, so the ops dashboard can show WHO is pushing
-- and how often. Deliberately separate from the budget rows themselves: those get
-- pruned, these are the evidence.
CREATE TABLE IF NOT EXISTS disclosure_events (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  ip_hash TEXT,
  bucket TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_disclosure_events_time ON disclosure_events(created_at);
