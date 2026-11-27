'use strict';
// INDUSTRIX data-access layer. Uses node:sqlite (built-in, zero native deps).
// PostgreSQL swap path: replace this file with a `pg` Pool exposing the same
// helpers (query/get/all/run) — routes never import the driver directly.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, '..', 'data', 'industrix.db');
let db;
function getDb() {
  if (db) return db;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  return db;
}
function query(sql, params = []) {
  return getDb().prepare(sql).all(...params);
}
function get(sql, params = []) {
  return getDb().prepare(sql).get(...params);
}
function run(sql, params = []) {
  const r = getDb().prepare(sql).run(...params);
  return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
}
function exec(sql) { getDb().exec(sql); }
function transaction(fn) {
  const d = getDb();
  d.exec('BEGIN');
  try { const out = fn(); d.exec('COMMIT'); return out; }
  catch (e) { d.exec('ROLLBACK'); throw e; }
}
function close() { if (db) { db.close(); db = null; } }
module.exports = { getDb, query, get, run, exec, transaction, close, DB_PATH };
