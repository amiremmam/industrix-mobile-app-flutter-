'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Proves the production database is not reachable through Supabase's REST API.
//
// The audit found no Row Level Security anywhere: Supabase grants `anon` and
// `authenticated` full access to every table in `public` by default, and this
// application never uses PostgREST. So the exposure is pure attack surface.
//
// This script answers one question with evidence rather than assumption:
// "can a client holding only the public anon key read our tables?"
//
// Usage:
//   SUPABASE_URL=https://<ref>.supabase.co \
//   SUPABASE_ANON_KEY=<public anon key> \
//   node backend/scripts/harden-supabase.js
//
// Exit code 0 = locked down, 1 = reachable (act now), 2 = could not check.
//
// It is deliberately READ-ONLY against Supabase: it issues one SELECT per
// sensitive table through the REST API and reports what came back. Nothing is
// written, and it never needs the service-role key.
// ─────────────────────────────────────────────────────────────────────────────

const TABLES = ['users', 'sessions', 'companies', 'orders', 'files', 'audit_logs'];

const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const anonKey = process.env.SUPABASE_ANON_KEY || '';

function fail(msg) {
  console.error(`  ✗ ${msg}`);
}

async function main() {
  if (!url || !anonKey) {
    console.error(
      'SUPABASE_URL and SUPABASE_ANON_KEY are required.\n' +
      'The anon key is public (it ships to browsers) — that is precisely why this check matters:\n' +
      'if it can read these tables, so can anyone who opens the app.',
    );
    process.exit(2);
  }

  console.log(`probing ${url}/rest/v1 with the PUBLIC anon key\n`);

  let exposed = 0;
  let unreadable = 0;
  let indeterminate = 0;

  for (const table of TABLES) {
    let res;
    try {
      res = await fetch(`${url}/rest/v1/${table}?select=*&limit=1`, {
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      });
    } catch (e) {
      fail(`${table}: request failed (${e.message}) — cannot conclude`);
      indeterminate += 1;
      continue;
    }

    const body = await res.text();
    if (res.status === 200) {
      let count = null;
      try {
        const parsed = JSON.parse(body);
        count = Array.isArray(parsed) ? parsed.length : null;
      } catch { /* not an array: still a 200 */ }
      fail(`${table}: READABLE by anon — HTTP 200, ${count === null ? 'rows' : `${count} row(s)`} returned`);
      exposed += 1;
    } else if (res.status === 401 || res.status === 403) {
      console.log(`  ✓ ${table}: denied (HTTP ${res.status})`);
      unreadable += 1;
    } else if (res.status === 404) {
      // PostgREST answers 404 for a table it cannot see; also the answer when
      // the Data API is switched off entirely.
      console.log(`  ✓ ${table}: not exposed (HTTP 404)`);
      unreadable += 1;
    } else if (res.status === 400 || res.status === 42501) {
      console.log(`  ✓ ${table}: refused (HTTP ${res.status})`);
      unreadable += 1;
    } else {
      fail(`${table}: unexpected HTTP ${res.status} — ${body.slice(0, 120)}`);
      indeterminate += 1;
    }
  }

  console.log('');
  if (exposed > 0) {
    console.error(`FAIL: ${exposed} of ${TABLES.length} tables are readable with the public anon key.`);
    console.error('Apply backend/db/hardening/supabase-lockdown.sql, then run this again.');
    process.exit(1);
  }
  if (indeterminate > 0) {
    console.error(`INCONCLUSIVE: ${indeterminate} table(s) could not be checked. Do not treat this as a pass.`);
    process.exit(2);
  }
  console.log(`PASS: all ${unreadable} probed tables are unreachable with the public anon key.`);
  process.exit(0);
}

main().catch((e) => {
  console.error('harden-supabase: unexpected failure —', e.message);
  process.exit(2);
});
