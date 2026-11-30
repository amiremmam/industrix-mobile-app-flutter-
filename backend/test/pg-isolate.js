'use strict';
// One PostgreSQL database per test file.
//
// `node --test` runs test FILES in parallel processes. On SQLite and PGlite that is
// harmless — each test file already gets its own private database. On the CI
// Postgres job it is not: every file talks to the SAME database, and several of them
// seed it at import time, while others delete rows. Two files running at once can
// therefore see each other's fixtures and each other's deletions, and the symptom is
// an intermittent red job that passes on re-run.
//
// That is not theoretical here: commit 73526c96 was a fix for one test file that
// inherited the job's DATABASE_URL and had to be taught to delete it, and run
// 46407723701 failed `test/limits.test.js` on a commit that changed only Markdown.
// The lesson recorded in that commit's message was applied to one file; this applies
// it structurally, so a new test file cannot forget.
//
// Usage, as the FIRST line of a test file that must run against Postgres:
//     require('./pg-isolate')('limits');
// It is a no-op when no Postgres URL is configured, so the SQLite/PGlite runs are
// untouched.
const { execFileSync } = require('node:child_process');

const CREATE_IF_MISSING = `
const { Client } = require('pg');
const [adminUrl, dbName] = process.argv.slice(1);
(async () => {
  const c = new Client({ connectionString: adminUrl });
  await c.connect();
  try {
    // Postgres has no CREATE DATABASE IF NOT EXISTS. 42P04 = duplicate_database,
    // which is the normal outcome when a previous run created it.
    await c.query('CREATE DATABASE "' + dbName + '"');
  } catch (e) {
    if (e.code !== '42P04') throw e;
  }
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
`;

module.exports = function isolateDatabase(name) {
  const base = process.env.PG_URL || process.env.DATABASE_URL || '';
  if (!base) return null;

  const dbName = `ix_test_${name.replace(/[^a-z0-9_]/gi, '_')}`;
  if (new URL(base).pathname === `/${dbName}`) return dbName;

  const adminUrl = new URL(base);
  adminUrl.pathname = '/postgres';

  execFileSync(process.execPath, ['-e', CREATE_IF_MISSING, adminUrl.toString(), dbName], {
    stdio: 'pipe',
    env: process.env,
  });

  const target = new URL(base);
  target.pathname = `/${dbName}`;
  const url = target.toString();

  // Set exactly the variables that were already set, and nothing more.
  //
  // This is not cosmetic. Several test files deliberately `delete
  // process.env.DATABASE_URL` to force themselves onto SQLite even when CI provides
  // a Postgres URL; `src/db.js` resolves `PG_URL || DATABASE_URL`, so setting PG_URL
  // here would pin those files to an unseeded Postgres instead — which is exactly
  // what this helper did on its first attempt, turning a clean run into 56 failures.
  // If only DATABASE_URL is present, only DATABASE_URL is rewritten, and a file that
  // deletes it still falls back to SQLite as it intended.
  if (process.env.DATABASE_URL) process.env.DATABASE_URL = url;
  if (process.env.PG_URL) process.env.PG_URL = url;
  return dbName;
};
