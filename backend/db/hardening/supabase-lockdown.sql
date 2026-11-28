-- INDUSTRIX — Supabase lockdown (run ONCE against the production project).
--
-- WHY THIS IS NOT A MIGRATION
-- It cannot be. The migration runner executes every file against SQLite and
-- against PGlite in CI, and neither has the `anon` / `authenticated` roles that
-- Supabase creates. A migration that references them fails every CI run. This
-- file is therefore applied by a human, exactly once, with a verification step
-- afterwards (backend/scripts/harden-supabase.js).
--
-- THE THREAT
-- Supabase exposes every table in the `public` schema over PostgREST at
-- https://<ref>.supabase.co/rest/v1/ and grants `anon` and `authenticated`
-- SELECT/INSERT/UPDATE/DELETE on them by default. This application does not use
-- PostgREST at all — the only database client is backend/src/db.js — so that
-- exposure is pure attack surface: with the (public) anon key anyone could read
-- `users`, `companies` (commercial_reg, tax_id), `orders` and `sessions`.
--
-- WHAT THIS DOES
--   1. Revokes every privilege on every table, sequence and function in `public`
--      from `anon` and `authenticated`.
--   2. Revokes the same on the `public` schema itself, so new objects are not
--      reachable either.
--   3. Changes the default privileges so tables created later by the owner are
--      not granted to those roles automatically.
--   4. Enables ROW LEVEL SECURITY on the sensitive tables with NO policies,
--      which denies everything to any non-owner role. Belt and braces: step 1
--      already removes the privilege.
--
-- WHY THIS DOES NOT BREAK THE APPLICATION
-- The backend connects with DATABASE_URL as the schema owner (`postgres`). A
-- table owner is not subject to its own RLS policies, and privileges are only
-- revoked from `anon`/`authenticated`, so the application's own reads and
-- writes are unaffected. This is the one assumption to verify before running:
-- if DATABASE_URL ever points at a restricted role, RLS will apply to it and
-- the API will start returning 500s. backend/scripts/harden-supabase.js checks
-- the connecting role is the owner first and refuses otherwise.

DO $$
DECLARE
  t text;
BEGIN
  -- Supabase-only. On any other PostgreSQL these roles do not exist and there
  -- is nothing to lock down.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    RAISE NOTICE 'no anon/authenticated roles: not a Supabase database, nothing to do';
    RETURN;
  END IF;

  -- 1. Tables.
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated', t);
  END LOOP;

  -- 2. Sequences (a readable sequence leaks row counts and lets a caller mint ids).
  FOR t IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'public' LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES ON SEQUENCE public.%I FROM anon, authenticated', t);
  END LOOP;

  -- 3. Functions (SECURITY DEFINER functions would otherwise stay callable).
  FOR t IN SELECT p.proname FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES ON FUNCTION public.%I FROM anon, authenticated', t);
  END LOOP;

  -- 4. The schema itself and the default privileges for objects created later.
  REVOKE ALL PRIVILEGES ON SCHEMA public FROM anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;

  -- 5. Row level security with no policy: deny-all for non-owners. The tables
  --    listed are the ones holding personal, commercial or credential data.
  FOREACH t IN ARRAY ARRAY[
    'users', 'sessions', 'devices', 'audit_logs',
    'companies', 'company_members', 'company_documents',
    'files', 'file_links',
    'rfqs', 'rfq_recipients', 'rfq_items', 'quotes', 'quote_lines', 'quote_add_ons',
    'orders', 'order_items', 'order_status_history',
    'shipments', 'shipment_events', 'delivery_proofs',
    'notifications', 'settings'
  ] LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    END IF;
  END LOOP;

  RAISE NOTICE 'supabase lockdown applied';
END $$;
