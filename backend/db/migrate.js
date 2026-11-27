'use strict';
// Applies db/migrations/*.sql in order; tracks versions in schema_migrations.
const fs = require('node:fs');
const path = require('node:path');
const { getDb, close } = require('../src/db');
const dir = path.join(__dirname, 'migrations');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
const db = getDb();
db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP));`);
for (const f of files) {
  const version = f.replace(/\.sql$/, '');
  const done = db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get(version);
  if (done) { console.log('skip', f); continue; }
  const sql = fs.readFileSync(path.join(dir, f), 'utf8');
  db.exec('BEGIN');
  try {
    db.exec(sql);
    db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version);
    db.exec('COMMIT');
    console.log('applied', f);
  } catch (e) { db.exec('ROLLBACK'); console.error('FAILED', f, e.message); process.exit(1); }
}
console.log('migrations complete');
close();
