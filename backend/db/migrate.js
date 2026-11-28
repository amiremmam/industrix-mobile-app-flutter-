'use strict';
// Applies db/migrations/*.sql in order; records applied versions in schema_migrations.
// Runs on SQLite (dev) or PostgreSQL (production) through the same sync driver.
const fs = require('node:fs');
const path = require('node:path');
const { getDriver, query, exec, close, dialect } = require('../src/db');

const dir = path.join(__dirname, 'migrations');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

getDriver(); // fail fast if the database cannot be reached
exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)');

const applied = new Set(query('SELECT version FROM schema_migrations').map((r) => r.version));
let ran = 0;

for (const file of files) {
  const version = file.replace(/\.sql$/, '');
  if (applied.has(version)) {
    console.log('skip   ', file);
    continue;
  }
  const sql = fs.readFileSync(path.join(dir, file), 'utf8');
  // Each migration is atomic: a failure leaves the database untouched.
  exec('BEGIN');
  try {
    exec(sql);
    exec(`INSERT INTO schema_migrations (version) VALUES ('${version}')`);
    exec('COMMIT');
    ran += 1;
    console.log('applied', file);
  } catch (err) {
    exec('ROLLBACK');
    console.error(`FAILED ${file}: ${err.message}`);
    console.error('Database left unchanged (transaction rolled back). Fix the migration and re-run.');
    close();
    process.exit(1);
  }
}

const summary = { dialect: dialect(), applied: ran, skipped: files.length - ran };
if (require.main === module) console.log(`migrations complete on ${summary.dialect} (${summary.applied} applied, ${summary.skipped} skipped)`);
module.exports = { runMigrations: () => summary };
if (require.main === module) close();
