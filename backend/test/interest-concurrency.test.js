'use strict';
require('./pg-isolate')('interest_concurrency');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fork } = require('node:child_process');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-interest-race-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(tmp, 'i.db');
process.env.JWT_SECRET = 'interest-race-secret-0123456789';
let db;
before(async () => { require('../db/migrate'); await require('../db/seed').runSeed(); db = require('../src/db'); });
after(() => { if (db) db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('independent PostgreSQL writers cannot both commit from one interest snapshot', { timeout: 30000 }, async (t) => {
  if (!process.env.DATABASE_URL && !process.env.PG_URL) return t.skip('requires real PostgreSQL');
  const user = db.get("SELECT id FROM users WHERE email = 'supplier@demo.local'");
  const member = db.get("SELECT company_id FROM company_members WHERE user_id = ? AND role_in_company = 'owner' LIMIT 1", [user.id]);
  const interests = require('../src/supplier_interest');
  // Guarantee that both candidate values differ from the initial state.
  const startSnapshot = interests.getProfile(Number(member.company_id)).snapshot;
  interests.saveProfile(Number(member.company_id), { expected_snapshot: startSnapshot, monthly_capacity: null }, Number(user.id));
  const snapshot = interests.getProfile(Number(member.company_id)).snapshot;
  const workers = [11, 22].map((amount) => fork(path.join(__dirname, 'fixtures', 'interest-racer.js'),
    [String(member.company_id), String(user.id), snapshot, String(amount)], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env: process.env }));
  const errors = ['', ''];
  workers.forEach((w, i) => w.stderr.on('data', (chunk) => { errors[i] += chunk.toString(); }));
  try {
    const promises = workers.map((worker, i) => new Promise((resolve, reject) => {
      worker.on('error', reject);
      worker.on('exit', (code) => { if (code !== 0) reject(new Error(`racer ${i} exited ${code}: ${errors[i]}`)); });
      worker.on('message', (message) => {
        if (message.ready) {
          worker.ready = true;
          if (workers.every((w) => w.ready)) workers.forEach((w) => w.send('go'));
        } else resolve(message);
      });
    }));
    const outcomes = await Promise.all(promises);
    assert.deepEqual(outcomes.map((r) => r.status).sort(), [200, 409], JSON.stringify(outcomes));
    assert.ok([11, 22].includes(Number(interests.getProfile(Number(member.company_id)).profile.monthly_capacity)));
  } finally { workers.forEach((w) => { if (w.connected) w.kill(); }); }
});
