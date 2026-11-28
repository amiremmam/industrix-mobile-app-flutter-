'use strict';
// PostgreSQL execution worker. Owns the async connection and exposes it to the
// synchronous bridge in src/db.js through a SharedArrayBuffer command channel.
//
// Only this file ever holds a database credential; nothing here is logged.
const { parentPort, workerData } = require('node:worker_threads');

const HEADER_WORDS = 4;
const HEADER_BYTES = HEADER_WORDS * 4;
const COMMANDS = { query: 1, get: 2, run: 3, exec: 4, begin: 5, commit: 6, rollback: 7, close: 8, ping: 9 };

let client;
let sab;
let control;
let data;
let signal;

/** pg returns NUMERIC/BIGINT as strings; convert plain numbers for JSON parity with SQLite. */
function normalize(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) && v.length <= 15) {
      out[k] = Number(v);
    } else if (v instanceof Date) {
      out[k] = v.toISOString();
    } else {
      out[k] = v;
    }
  }
  return out;
}

function respond(ok, payload) {
  const bytes = Buffer.from(JSON.stringify(payload ?? null), 'utf8');
  const limit = data.length;
  const clipped = bytes.length > limit ? Buffer.from(JSON.stringify({ error: 'payload too large' }), 'utf8') : bytes;
  data.set(clipped);
  Atomics.store(control, 1, clipped.length);
  Atomics.store(control, 2, ok ? 1 : 0);
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0);
}

async function connect() {
  if (workerData.usePglite) {
    const { PGlite } = require('@electric-sql/pglite');
    const db = await PGlite.create();
    return {
      dialect: 'pglite',
      async query(text, values) {
        const res = await db.query(text, values);
        return { rows: res.rows || [], rowCount: res.affectedRows ?? res.rows?.length ?? 0 };
      },
      async end() { await db.close(); },
    };
  }

  const { Client } = require('pg');
  const client_ = new Client({ connectionString: workerData.url, statement_timeout: 120000 });
  await client_.connect();
  return {
    dialect: 'postgres',
    async query(text, values) {
      const res = await client_.query(text, values);
      return { rows: res.rows || [], rowCount: res.rowCount ?? res.rows?.length ?? 0 };
    },
    async end() { await client_.end(); },
  };
}

/**
 * Multi-statement DDL (migration files) cannot use a prepared statement, and PGlite
 * has no simple-query protocol. Split on statement boundaries (quote-aware), then
 * run each statement in order inside the caller's transaction.
 */
function splitStatements(sql) {
  const statements = [];
  let current = '';
  let quote = null;
  let lineComment = false;
  let blockComment = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (lineComment) { if (ch === '\n') { lineComment = false; current += ch; } continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i++; } continue; }
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '-' && next === '-') { lineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i++; continue; }
    if (ch === "'" || ch === '"') { quote = ch; current += ch; continue; }
    if (ch === ';') {
      if (current.trim()) statements.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

async function execScript(sql) {
  const statements = splitStatements(sql);
  for (const stmt of statements) {
    await client.query(stmt);
  }
  return statements.length;
}

async function handle(msg) {
  const command = Atomics.load(control, 0);
  const len = Atomics.load(control, 1);
  const raw = len ? Buffer.from(data.buffer, HEADER_BYTES, len).toString('utf8') : '{}';
  const { sql, params } = JSON.parse(raw);

  switch (command) {
    case COMMANDS.query: {
      const res = await client.query(sql, params);
      respond(true, res.rows.map(normalize));
      break;
    }
    case COMMANDS.get: {
      const res = await client.query(sql, params);
      respond(true, res.rows.slice(0, 1).map(normalize));
      break;
    }
    case COMMANDS.run: {
      const upper = sql.trim().toUpperCase();
      const wantsId = /\bRETURNING\b/.test(upper);
      const text = wantsId ? sql : `${sql} RETURNING *`;
      const res = await client.query(text, params);
      const row = res.rows[0] || null;
      const idKeys = ['id', 'quote_id', 'order_id', 'rfq_id'];
      let id = null;
      if (row) {
        for (const k of idKeys) {
          if (row[k] != null) { id = Number(row[k]); break; }
        }
        if (id == null && row.id != null) id = Number(row.id);
      }
      respond(true, { id, changes: res.rowCount ?? res.rows.length });
      break;
    }
    case COMMANDS.exec: {
      await execScript(sql, params);
      respond(true, null);
      break;
    }
    case COMMANDS.begin:
      await client.query('BEGIN');
      respond(true, null);
      break;
    case COMMANDS.commit:
      await client.query('COMMIT');
      respond(true, null);
      break;
    case COMMANDS.rollback:
      await client.query('ROLLBACK');
      respond(true, null);
      break;
    case COMMANDS.close:
      await client.end();
      respond(true, null);
      break;
    default:
      respond(false, { error: `Unknown command ${command}` });
  }
}

(async () => {
  try {
    ({ sab, signal: signalBuffer } = workerData);
  } catch { /* noop */ }

  parentPort.on('message', async (msg) => {
    sab = msg.sab;
    control = new Int32Array(sab, 0, HEADER_WORDS);
    data = new Uint8Array(sab, HEADER_BYTES);
    signal = new Int32Array(msg.signalBuf);

    if (!client) {
      try {
        client = await connect();
        respond(true, { ready: true });
      } catch (err) {
        respond(false, { error: err.message });
        return;
      }
      return;
    }

    try {
      await handle(msg);
    } catch (err) {
      respond(false, { error: err.message });
    }
  });
})();
