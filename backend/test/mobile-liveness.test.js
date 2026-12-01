'use strict';
// Check calls from repositories AND screens/services. Dynamic forwarding is
// allowed only for the two explicitly inspected dispatchers below.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const meta = require('../src/meta');

function dartFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? dartFiles(full) : entry.name.endsWith('.dart') ? [full] : [];
  });
}

test('mobile API calls resolve to registered methods and generated paths', () => {
  const root = path.join(__dirname, '..', '..');
  const lib = path.join(root, 'mobile/lib');
  const generated = fs.readFileSync(path.join(lib, 'core/api/generated_paths.dart'), 'utf8');
  const routes = meta.allRoutes();
  function check(method, raw, where) {
    let url = raw.replace(/\$\{[^}]*\}/g, (part) => part.includes('?') ? '' : ':param')
      .split('?')[0].replace(/\$[A-Za-z_]\w*/g, ':param');
    url = url.replace(/:param$/, (m, offset) => offset > 0 && url[offset - 1] !== '/' ? '' : m);
    const candidate = routes.find((r) => {
      const pattern = r.path.slice(meta.API_PREFIX.length).replace(/:[^/]+/g, ':param');
      return pattern === url && (r.methods.includes(method) || r.methods.includes('_ALL'));
    });
    assert.ok(candidate, `${where}: ${method} ${raw} (normalized ${url}) has no registered route`);
    assert.ok(generated.includes(`'${candidate.path.slice(meta.API_PREFIX.length)}'`),
      `${candidate.path} missing from generated paths`);
  }

  let count = 0;
  const dynamic = [];
  for (const file of dartFiles(lib)) {
    const source = fs.readFileSync(file, 'utf8');
    const relative = path.relative(lib, file);
    const calls = [...source.matchAll(/(?:_api|widget\.api)\.(getEnvelope|uploadFile|get|post|put|patch|delete)\s*\(/g)];
    for (const call of calls) {
      const rest = source.slice(call.index + call[0].length).trimStart();
      const literal = rest.match(/^'((?:\$\{[^}]*\}|[^'])*)'/);
      if (!literal) {
        dynamic.push(`${relative}:${call[1]}`);
        continue;
      }
      count++;
      const method = call[1] === 'getEnvelope' ? 'GET' : call[1] === 'uploadFile' ? 'POST' : call[1].toUpperCase();
      check(method, literal[1], relative);
    }
  }
  assert.ok(count >= 50, 'mobile scan unexpectedly found too few literal API calls');
  assert.deepEqual(dynamic.sort(), [
    'core/auth/auth_repository.dart:post',
    'features/auth/onboarding_screen.dart:patch',
    'features/auth/onboarding_screen.dart:post',
  ], 'a new dynamic URL must be traced to its call sites');

  // These wrappers accept a path argument: assert all literal call sites and
  // their methods rather than pretending the forwarding call is a URL.
  const auth = fs.readFileSync(path.join(lib, 'core/auth/auth_repository.dart'), 'utf8');
  const authPaths = [...auth.matchAll(/_postAuth\(\s*'([^']+)'/g)].map((m) => m[1]);
  assert.equal(authPaths.length, 3);
  authPaths.forEach((p) => check('POST', p, '_postAuth'));
  const onboarding = fs.readFileSync(path.join(lib, 'features/auth/onboarding_screen.dart'), 'utf8');
  const submissions = [...onboarding.matchAll(/_submit\(\(\) \{\},\s*'([^']+)'[\s\S]*?\}\s*(,\s*patch:\s*true)?\s*\)/g)];
  assert.equal(submissions.length, 2, 'onboarding call sites must be accounted for');
  submissions.forEach((m) => check(m[2] ? 'PATCH' : 'POST', m[1], '_submit'));
});
