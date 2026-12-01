-- ─────────────────────────────────────────────────────────────────────────────
-- 021 — Moderation: hide, never delete.
--
-- Phase 6 asks for "moderation hides a review without deleting it". That sentence
-- has two halves and both are load-bearing:
--
--   * HIDDEN, not deleted. A deleted rating is evidence destroyed. The author can
--     no longer see why, the counterparty cannot contest it, and an auditor cannot
--     reconstruct what the marketplace showed on any given day.
--
--   * BY AN APPEND-ONLY LOG, not a column. A `hidden` boolean is a fact that
--     overwrites its own history: the row says "visible" and nothing says who
--     changed it, when, or why. Here every decision is a row, the current state is
--     the NEWEST row for that target, and a restore is a new row rather than an
--     edit — so the log and the state cannot disagree.
--
-- Everything is additive. No DROP, no RENAME, no ALTER COLUMN. The three ALTERs on
-- `reports` follow the same ADD COLUMN pattern as 006/007/018: existing rows take
-- the column default and behave exactly as before.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── The decision log ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS moderation_actions (
  id INTEGER PRIMARY KEY,
  -- 'rating' | 'report'. The CHECK is the list of things this log knows how to
  -- speak about; a new target kind is a migration, not a string.
  target_kind TEXT NOT NULL CHECK (target_kind IN ('rating', 'report')),
  target_id INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('hid', 'restored')),
  -- Required, because "hidden" without a reason is indistinguishable from a bug.
  reason TEXT NOT NULL,
  actor_user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- The lookup that everything else uses: newest decision per target.
CREATE INDEX IF NOT EXISTS ix_moderation_target ON moderation_actions(target_kind, target_id, id);
CREATE INDEX IF NOT EXISTS ix_moderation_actor ON moderation_actions(actor_user_id);

-- ── Reports get a lifecycle and a record of the decision ─────────────────────
-- `reports` (005) has had zero references since it was created: a table nobody
-- writes to is a promise nobody keeps. This is the phase that keeps it, so it is
-- given the columns a triage decision needs rather than a bare status flip.
ALTER TABLE reports ADD COLUMN resolution TEXT;
ALTER TABLE reports ADD COLUMN resolved_by INTEGER REFERENCES users(id);
ALTER TABLE reports ADD COLUMN updated_at TEXT;
-- How urgent an operator judged it. Default 'normal' so 005-era rows are unchanged.
ALTER TABLE reports ADD COLUMN severity TEXT NOT NULL DEFAULT 'normal';
CREATE INDEX IF NOT EXISTS ix_reports_status ON reports(status, id);

-- ── The capability to moderate ───────────────────────────────────────────────
-- Data, not DDL, exactly like 014: a permission row and a grant. `staff` is the
-- role that already holds products.review and reports.view; content moderation is
-- the same kind of job. super_admin short-circuits `requirePermission` regardless.
INSERT INTO permissions (key, name_ar, name_en)
SELECT 'content.moderate', 'إشراف على المحتوى', 'Moderate user-generated content'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE key = 'content.moderate');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.key = 'staff' AND p.key = 'content.moderate'
  AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);
