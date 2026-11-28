#!/usr/bin/env node
'use strict';
// A small, honest latency measurement over the real HTTP API.
//
// WHAT THIS IS: a single process, loopback, on whatever machine runs it, against
// SQLite or PostgreSQL. It is a REGRESSION GUARD — if a change makes a list
// endpoint 20x slower, this notices.
//
// WHAT THIS IS NOT: a load test, a capacity figure, or a production prediction.
// There is one client, no concurrency beyond what is stated, no TLS, no proxy, no
// network latency, and no managed database. Do not quote these numbers as
// performance of the deployed product.
//
// Usage: node scripts/measure-latency.js [--requests N]
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const argN = process.argv.indexOf('--requests');
const REQUESTS = argN > -1 ? Number(process.argv[argN + 1]) : 60;
const backendDir = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-lat-'));

process.env.DATABASE_PATH = path.join(tmp, 'bench.db');
process.env.JWT_SECRET = 'latency-measurement-secret';
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.RATE_LIMIT_SIGNUP = '1000';
process.env.RATE_LIMIT_WRITE = '1000';
process.env.RATE_LIMIT_LOGIN = '1000';
process.env.RATE_LIMIT_UPLOAD = '1000';
process.env.LOG_LEVEL = 'error';

for (const script of ['db/migrate.js', 'db/seed.js']) {
  const r = spawnSync('node', [script], { cwd: backendDir, env: process.env, stdio: 'pipe' });
  if (r.status !== 0) { console.error(r.stderr.toString()); process.exit(1); }
}

const app = require('../src/app');
const db = require('../src/db');

function percentile(sorted, p) {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

(async () => {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;

  const login = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'factory@demo.local', password: 'Factory123!' }),
  }).then((r) => r.json());
  const token = login.data.accessToken;
  const auth = { Authorization: `Bearer ${token}` };

  const endpoints = [
    ['GET /health (no auth, no database)', '/health', null],
    ['GET /products (catalog list)', '/products?limit=20', null],
    ['GET /rfqs (authenticated list)', '/rfqs?limit=20', auth],
    ['GET /orders (authenticated list)', '/orders?limit=20', auth],
    ['GET /companies (projection + membership)', '/companies?limit=20', auth],
  ];

  const engine = process.env.DATABASE_URL ? 'PostgreSQL' : 'SQLite';
  console.log(`engine: ${engine}`);
  console.log(`machine: ${os.platform()} ${os.arch()}, ${os.cpus().length} cpus, node ${process.version}`);
  console.log(`requests per endpoint: ${REQUESTS} (sequential, one client, loopback — not a load test)\n`);
  console.log('endpoint                                    p50      p95      max      429s');

  for (const [label, url, headers] of endpoints) {
    // Warm up so the first request does not carry lazy-require cost.
    for (let i = 0; i < 5; i += 1) await fetch(base + url, { headers: headers || {} });
    const times = [];
    let throttled = 0;
    for (let i = 0; i < REQUESTS; i += 1) {
      const t0 = process.hrtime.bigint();
      const res = await fetch(base + url, { headers: headers || {} });
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      if (res.status === 429) { throttled += 1; continue; }
      if (res.status >= 400) { console.error(`${label} returned ${res.status}`); process.exit(1); }
      await res.arrayBuffer();
      times.push(ms);
    }
    times.sort((a, b) => a - b);
    const f = (n) => `${n.toFixed(1)}ms`.padStart(8);
    console.log(
      `${label.padEnd(42)} ${f(percentile(times, 50))} ${f(percentile(times, 95))} ${f(times[times.length - 1])} ${String(throttled).padStart(8)}`,
    );
  }

  server.close();
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\nNo result above is a capacity figure. See docs/12-performance-baseline.md.');
})().catch((e) => { console.error(e); process.exit(1); });
