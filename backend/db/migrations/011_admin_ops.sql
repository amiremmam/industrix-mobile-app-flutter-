-- ─────────────────────────────────────────────────────────────────────────────
-- Phase 11: admin operations — feature flags and limits for expensive work.
--
-- Both tables exist so the dashboard shows something that actually changes
-- behaviour. A flag that nothing reads, or a limit that nothing enforces, would be
-- a static card pretending to be an operations tool.
--
-- Portable DDL only: CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS.
-- ─────────────────────────────────────────────────────────────────────────────

-- Feature flags. Defaults live in src/flags.js so that a flag which has never been
-- touched still has a defined value; this table stores only deliberate overrides.
-- That order matters: an empty table must mean "everything at its default", not
-- "everything off", otherwise a fresh deploy silently disables the marketplace.
CREATE TABLE IF NOT EXISTS feature_flags (
  key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  description TEXT,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Limits for expensive operations. A global HTTP rate limit cannot express
-- "a matching run costs real time, do not let one user start twelve of them", so
-- expensive work is counted per user per operation in a sliding window.
-- Rows are pruned by the operation itself; the table is a working set, not a log.
CREATE TABLE IF NOT EXISTS operation_runs (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  operation TEXT NOT NULL,
  detail TEXT,
  ran_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_operation_runs_window ON operation_runs(operation, user_id, ran_at);
