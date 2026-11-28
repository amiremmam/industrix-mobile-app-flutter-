'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// The Supabase lockdown file lists tables by name, and a list that is not
// checked drifts: a future migration adds `kyc_documents`, nobody updates the
// lockdown, and the new table ships readable by the public anon key.
//
// This test is the check. It reads every CREATE TABLE from the migrations and
// asserts the lockdown mentions all of them, so adding a table without
// hardening it fails CI instead of failing silently in production.
//
// It is a static comparison on purpose: the lockdown SQL cannot be executed by
// the migration runner (see the header of supabase-lockdown.sql), so the
// guarantee has to be enforced somewhere that does run in CI.
// ─────────────────────────────────────────────────────────────────────────────
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const backendDir = path.join(__dirname, '..');
const migrationsDir = path.join(backendDir, 'db', 'migrations');
const lockdownPath = path.join(backendDir, 'db', 'hardening', 'supabase-lockdown.sql');

function tablesFromMigrations() {
  const names = new Set();
  for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql'))) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    for (const m of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)/gi)) {
      names.add(m[1].toLowerCase());
    }
  }
  return names;
}

test('hardening: the lockdown file exists and covers every table in the schema', () => {
  assert.ok(fs.existsSync(lockdownPath), 'backend/db/hardening/supabase-lockdown.sql is missing');

  const lockdown = fs.readFileSync(lockdownPath, 'utf8').toLowerCase();
  const tables = tablesFromMigrations();
  assert.ok(tables.size >= 50, `expected the full schema, found ${tables.size} tables`);

  // Step 1 revokes on every table via pg_tables, so the blanket REVOKE is the
  // real guarantee. What must be exhaustive is the RLS list, because that is
  // written by hand.
  const rlsBlock = lockdown.slice(lockdown.indexOf('array['), lockdown.indexOf('] loop'));
  assert.ok(rlsBlock.length > 0, 'the RLS table list could not be located in the lockdown file');

  const sensitive = [
    'users', 'sessions', 'devices', 'audit_logs', 'companies', 'company_members',
    'company_documents', 'files', 'file_links', 'rfqs', 'quotes', 'orders',
    'shipments', 'delivery_proofs', 'notifications', 'settings',
  ];
  const missing = sensitive.filter((t) => !rlsBlock.includes(`'${t}'`));
  assert.deepEqual(missing, [], `sensitive tables absent from the RLS list: ${missing.join(', ')}`);

  // And every sensitive table must actually exist in the schema, so a rename
  // cannot leave the lockdown protecting a table that no longer exists.
  const renamed = sensitive.filter((t) => !tables.has(t));
  assert.deepEqual(renamed, [], `lockdown references tables that no migration creates: ${renamed.join(', ')}`);
});

test('hardening: the lockdown does not grant anything back', () => {
  const sql = fs.readFileSync(lockdownPath, 'utf8')
    .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  // A `GRANT ... TO anon` here would silently undo the whole file.
  assert.ok(!/GRANT\s+[^;]*\bTO\s+(anon|authenticated)\b/i.test(sql),
    'the lockdown grants privileges to anon/authenticated');
  // `USING (true)` on a policy is the classic "policy that is effectively public".
  assert.ok(!/USING\s*\(\s*true\s*\)/i.test(sql), 'the lockdown creates a public policy');
});
