'use strict';
// Logging + request-correlation tests: proves secrets never reach a log line and
// that request ids are propagated for tracing.
const { test } = require('node:test');
const assert = require('node:assert/strict');

// Request logs are INFO by design; a CI-wide LOG_LEVEL=warn must not silently
// turn this test into a no-op.
process.env.LOG_LEVEL = 'info';
const { redact, requestId } = require('../src/logging');

test('logging: credentials and document data are redacted at any depth', () => {
  const out = redact({
    password: 'hunter2',
    nested: { refreshToken: 'abc', authorization: 'Bearer x', ok: 'visible' },
    list: [{ idToken: 'tok', commercial_reg: 'CR-1' }],
    tax_id: 'TAX-9',
    jwt_secret: 'shh',
    file: { document_url: 'https://signed/…' },
  });
  const blob = JSON.stringify(out);
  for (const secret of ['hunter2', 'abc', 'Bearer x', 'tok', 'CR-1', 'TAX-9', 'shh', 'signed']) {
    assert.ok(!blob.includes(secret), `leaked: ${secret}`);
  }
  assert.equal(out.nested.ok, 'visible');
});

test('logging: an upstream request id is reused, an invalid one is replaced', () => {
  assert.equal(requestId({ headers: { 'x-request-id': 'trace-12345678' } }), 'trace-12345678');
  // Cloud Run does not forward a client-supplied X-Request-Id; it sends a trace.
  assert.equal(
    requestId({ headers: { 'x-cloud-trace-context': '4bf92f3577b34da6a3ce929d0e0e4736/0;o=1' } }),
    '4bf92f3577b34da6a3ce929d0e0e4736',
  );
  const minted = requestId({ headers: { 'x-request-id': 'bad id with spaces' } });
  assert.match(minted, /^[0-9a-f-]{36}$/);
});

test('logging: passwords are never logged by the running API', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ix-log-'));
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_PATH = path.join(tmp, 'log.db');
  process.env.JWT_SECRET = 'log-test-secret-0123456789abcdefghij';
  require('../db/migrate.js');
  await require('../db/seed.js').runSeed();
  const app = require('../src/app');
  const db = require('../src/db');

  const captured = [];
  const origOut = process.stdout.write.bind(process.stdout);
  const origErr = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk, ...rest) => { captured.push(String(chunk)); return true; };
  process.stderr.write = (chunk, ...rest) => { captured.push(String(chunk)); return true; };

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}/api/v1`;
    await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin@industrix.local', password: 'Admin123!' }),
    });
    await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'test-trace-987654321' },
      body: JSON.stringify({ identifier: 'admin@industrix.local', password: 'WrongPassword!' }),
    });
  } finally {
    server.close();
    process.stdout.write = origOut;
    process.stderr.write = origErr;
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const lines = captured.filter((l) => l.trim().startsWith('{'));
  assert.ok(lines.length >= 2, `expected structured log lines, got ${captured.length} writes`);
  const blob = lines.join('\n');
  assert.ok(!blob.includes('Admin123!'), 'a successful password was logged');
  assert.ok(!blob.includes('WrongPassword!'), 'a failed password was logged');
  const parsed = lines.map((l) => JSON.parse(l));
  const withTrace = parsed.find((l) => l.requestId === 'test-trace-987654321');
  assert.ok(withTrace, 'request id was not propagated to the log line');
  assert.equal(withTrace.path, '/api/v1/auth/login');
});
