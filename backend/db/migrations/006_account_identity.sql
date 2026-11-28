-- 006: Firebase-backed identity + progressive onboarding + company documents.
--
-- Firebase Authentication owns credentials (email verification, password reset,
-- FCM, App Check). PostgreSQL owns the account: this migration links the two and
-- records how far a company has progressed through verification.

-- ── identity link ────────────────────────────────────────────────────────────
ALTER TABLE users ADD COLUMN firebase_uid TEXT;
ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'password';
ALTER TABLE users ADD COLUMN account_type TEXT NOT NULL DEFAULT 'buyer';
ALTER TABLE users ADD COLUMN account_state TEXT NOT NULL DEFAULT 'profile_incomplete';
ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN onboarded_at TEXT;

-- One Firebase identity maps to exactly one account.
CREATE UNIQUE INDEX IF NOT EXISTS ix_users_firebase_uid ON users (firebase_uid);

-- ── company documents (private bucket; only metadata lives here) ─────────────
CREATE TABLE IF NOT EXISTS company_documents (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  file_id INTEGER REFERENCES files(id),
  status TEXT NOT NULL DEFAULT 'pending',
  review_note TEXT,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_company_documents_company ON company_documents (company_id, kind);

-- Company activity uses the existing company_activities join table from 001_core
-- (company_id + taxonomy_node_id). Nothing to add here.

-- Request IDs make audit rows traceable to a single HTTP request.
ALTER TABLE audit_logs ADD COLUMN request_id TEXT;
CREATE INDEX IF NOT EXISTS ix_audit_request ON audit_logs (request_id);
CREATE INDEX IF NOT EXISTS ix_audit_actor_created ON audit_logs (actor_user_id, created_at);

-- FCM device tokens belong to Firebase; only the registry lives here.
CREATE INDEX IF NOT EXISTS ix_devices_user ON devices (user_id);
