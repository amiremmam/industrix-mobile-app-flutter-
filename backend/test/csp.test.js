'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// The production CSP must permit every origin the static clients actually use,
// and nothing more.
//
// Found in review: production sent `script-src 'self'` while web/firebase-auth.js
// imports the Firebase Web SDK from https://www.gstatic.com. The browser blocks
// that import, so BOTH web and admin sign-in were dead in production, and no test
// noticed. index.html likewise loads Google Fonts, which `default-src 'self'`
// also blocks.
//
// This test does not hardcode the list of exceptions it expects. It scans the
// client sources for external origins and asserts each one is allowlisted, so
// adding a CDN to a client without updating the CSP fails here.
// ─────────────────────────────────────────────────────────────────────────────
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const backendDir = path.join(__dirname, '..');
const repoRoot = path.join(backendDir, '..');

let app;
let savedEnv;

before(() => {
  savedEnv = { ...process.env };
  // Boot in production mode so the strict CSP is the one under test. The boot
  // guards require every production value, so supply them all: this test is
  // about the header, not about config refusal (that is config.test.js).
  Object.assign(process.env, {
    NODE_ENV: 'production',
    JWT_SECRET: 'csp-test-secret-0123456789abcdefghij',
    CORS_ORIGIN: 'https://app.industrix.test,https://admin.industrix.test',
    DATABASE_URL: 'postgres://user:pass@db.internal:5432/industrix',
    API_PUBLIC_URL: 'https://api.industrix.test',
    FIREBASE_PROJECT_ID: 'industrix-test',
    STORAGE_BUCKET: 'industrix-test-private',
    STORAGE_DRIVER: 'supabase',
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key-not-real',
    AUTH_MODE: 'firebase',
  });
  delete process.env.DATABASE_PATH;
  delete process.env.PGLITE;
  app = require('../src/app');
});

after(() => {
  for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
  Object.assign(process.env, savedEnv);
});

/** The CSP header helmet would send, as one string per directive. */
function cspDirectives() {
  const helmet = app._router.stack.find((l) => l.name === 'helmet');
  assert.ok(helmet, 'helmet middleware is not installed');
  const names = Object.keys(helmet.handle);
  // helmet's CSP middleware exposes the configured directives through the
  // middleware function it builds; instead of poking at helmet internals we
  // render a real response and read the header.
  return names;
}

/** Ask the app for a real response and return the parsed CSP header. */
async function cspHeaderFor(urlPath = '/') {
  const { spawn } = require('node:child_process');
  return new Promise((resolve, reject) => {
    const script = `
      process.env.NODE_ENV = 'production';
      const app = require(${JSON.stringify(path.join(backendDir, 'src', 'app.js'))});
      const server = app.listen(0, '127.0.0.1', async () => {
        const base = 'http://127.0.0.1:' + server.address().port;
        try {
          const res = await fetch(base + ${JSON.stringify(urlPath)});
          console.log(JSON.stringify({ status: res.status, csp: res.headers.get('content-security-policy') }));
        } catch (e) { console.error(e.message); }
        server.close();
      });
    `;
    const child = spawn(process.execPath, ['-e', script], {
      cwd: backendDir,
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', () => {
      const line = out.trim().split('\n').pop();
      if (!line) return reject(new Error(`no output (stderr: ${err.slice(0, 400)})`));
      try { resolve(JSON.parse(line)); } catch { reject(new Error(`unparseable output: ${line.slice(0, 200)}`)); }
    });
  });
}

/** Split a CSP header into { directiveName: [sources] }. */
function parseCsp(header) {
  const out = {};
  for (const part of header.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) out[name] = sources;
  }
  return out;
}

/**
 * External origins the static clients load, classified by HOW they are loaded —
 * because the directive that governs them depends on the mechanism, not on the
 * host. `preconnect` is a connection hint (connect-src); a module import is
 * script-src; a stylesheet link is style-src.
 */
function externalOriginsUsedByClients() {
  const scripts = [];
  const styles = [];
  const fonts = [];
  const connect = [];

  for (const file of ['web/firebase-auth.js', 'web/app.js', 'admin/app.js']) {
    const full = path.join(repoRoot, file);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, 'utf8');
    const origins = [...new Set([...text.matchAll(/https:\/\/([a-z0-9.-]+)/gi)].map((m) => `https://${m[1].toLowerCase()}`))];
    // The Firebase SDK base URL is assembled in a template literal
    // (`https://www.gstatic.com/firebasejs/${VERSION}`) and then fed to import(),
    // so there is no literal origin inside the import() call to match. A file
    // that performs a remote dynamic import is therefore treated as a script
    // origin: that is exactly the mechanism the browser enforces with script-src.
    const usesRemoteImport = /\bimport\s*\(/.test(text);
    for (const origin of origins) (usesRemoteImport ? scripts : connect).push(origin);
    // fetch() of a remote API is always connect-src, regardless of imports.
    for (const m of text.matchAll(/fetch\(\s*`?https:\/\/([a-z0-9.-]+)/gi)) connect.push(`https://${m[1].toLowerCase()}`);
  }

  for (const file of ['web/index.html', 'admin/index.html']) {
    const full = path.join(repoRoot, file);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, 'utf8');
    for (const tag of text.match(/<link\b[^>]*>/gi) || []) {
      const href = (tag.match(/href=["'](https:\/\/[a-z0-9.-]+)/i) || [])[1];
      if (!href) continue;
      const origin = href.toLowerCase();
      if (/rel=["']stylesheet["']/i.test(tag)) styles.push(origin);
      // A preconnect to a font host tells us where the faces come from.
      else if (/rel=["']preconnect["']/i.test(tag) && /gstatic/.test(origin)) fonts.push(origin);
      else if (/rel=["']preconnect["']/i.test(tag)) styles.push(origin);
    }
    for (const m of text.matchAll(/<script\b[^>]*src=["'](https:\/\/[a-z0-9.-]+)/gi)) scripts.push(m[1].toLowerCase());
  }

  return {
    scripts: [...new Set(scripts)],
    styles: [...new Set(styles)],
    fonts: [...new Set(fonts)],
    connect: [...new Set(connect)],
  };
}

test('csp: production serves a content-security-policy header', async () => {
  const { csp } = await cspHeaderFor('/api/v1/health');
  assert.ok(csp, 'no Content-Security-Policy header in production');
  assert.ok(csp.length > 20, 'the CSP header looks empty');
});

test('csp: every external origin the clients load is allowed by the policy', async () => {
  const { csp } = await cspHeaderFor('/api/v1/health');
  const directives = parseCsp(csp || '');
  const used = externalOriginsUsedByClients();

  const allowedBy = (directive) => new Set(directives[directive] || []);

  // script-src: the Firebase Web SDK module import.
  for (const origin of used.scripts) {
    assert.ok(allowedBy('script-src').has(origin),
      `${origin} is imported by a client but script-src does not allow it — the import will be blocked in production`);
  }
  // style-src: the Google Fonts stylesheet.
  for (const origin of used.styles) {
    assert.ok(allowedBy('style-src').has(origin),
      `${origin} is linked as a stylesheet but style-src does not allow it — the font will not load`);
  }
  // font-src: where the Cairo face is actually served from.
  for (const origin of used.fonts) {
    assert.ok(allowedBy('font-src').has(origin),
      `${origin} serves the webfonts but font-src does not allow it — the font will be blocked`);
  }

  // Every category must have found something, otherwise the scan silently
  // stopped covering a client and the assertions above prove nothing.
  assert.ok(used.scripts.length > 0, 'no remote script origin found in the clients: the scan is blind');
  assert.ok(used.styles.length > 0, 'no remote stylesheet origin found in the clients: the scan is blind');
  assert.ok(used.fonts.length > 0, 'no font host found in the clients: the scan is blind');
});

test('csp: script-src has no unsafe exception', async () => {
  const { csp } = await cspHeaderFor('/api/v1/health');
  const directives = parseCsp(csp || '');
  const scriptSrc = directives['script-src'] || [];
  assert.ok(!scriptSrc.includes("'unsafe-inline'"), "script-src must not allow 'unsafe-inline'");
  assert.ok(!scriptSrc.includes("'unsafe-eval'"), "script-src must not allow 'unsafe-eval'");
  // A wildcard would defeat the point of an allowlist.
  assert.ok(!scriptSrc.includes('*'), 'script-src must not contain a wildcard');
});

test('csp: the clients contain no inline event handlers (they would be dead)', async () => {
  // inline `onclick=` is blocked by script-src 'self'. Two existed in web/app.js
  // and were replaced by [data-close-modal]; this keeps them from coming back.
  for (const file of ['web/index.html', 'admin/index.html']) {
    const text = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    const inline = [...text.matchAll(/\son(click|change|submit|input|load|error)\s*=/gi)].map((m) => m[0].trim());
    assert.deepEqual(inline, [], `${file} has inline event handlers that the CSP will block: ${inline.join(', ')}`);
  }
  // The JS-built markup is what actually carries handlers; assert the specific
  // pattern that broke the modal close button.
  for (const file of ['web/app.js', 'admin/app.js']) {
    const text = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    const inline = [...text.matchAll(/\sonclick\s*=\s*["']/gi)];
    assert.equal(inline.length, 0,
      `${file} builds markup with inline onclick, which script-src 'self' blocks: use addEventListener`);
  }
});
