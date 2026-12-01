'use strict';
// Check actual repository calls rather than a hand-written sample. phase0.test
// separately checks the generated list against the mounted Express routers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const meta = require('../src/meta');

test('mobile repository calls resolve to registered methods and generated paths', () => {
  const root = path.join(__dirname, '..', '..');
  const source = fs.readFileSync(path.join(root, 'mobile/lib/core/api/repositories.dart'), 'utf8');
  const generated = fs.readFileSync(path.join(root, 'mobile/lib/core/api/generated_paths.dart'), 'utf8');
  const routes = meta.allRoutes();
  const calls = [...source.matchAll(/_api\.(getEnvelope|uploadFile|get|post|put|patch|delete)\s*\(/g)];
  assert.ok(calls.length >= 40, 'repository scan unexpectedly found too few calls');
  for (const call of calls) {
    const rest = source.slice(call.index + call[0].length).trimStart();
    const literal = rest.match(/^'((?:\$\{[^}]*\}|[^'])*)'/);
    assert.ok(literal, `non-literal URL at offset ${call.index} needs review`);
    let url = literal[1].replace(/\$\{[^}]*\}/g, (part) => part.includes('?') ? '' : ':param').split('?')[0].replace(/\$[A-Za-z_]\w*/g, ':param');
    url = url.replace(/:param$/, (m, offset) => offset > 0 && url[offset - 1] !== '/' ? '' : m);
    const method = call[1] === 'getEnvelope' ? 'GET' : call[1] === 'uploadFile' ? 'POST' : call[1].toUpperCase();
    const candidate = routes.find((r) => {
      const pattern = r.path.slice(meta.API_PREFIX.length).replace(/:[^/]+/g, ':param');
      return pattern === url && (r.methods.includes(method) || r.methods.includes('_ALL'));
    });
    assert.ok(candidate, `${method} ${literal[1]} (normalized ${url}) has no registered route`);
    assert.ok(generated.includes(`'${candidate.path.slice(meta.API_PREFIX.length)}'`),
      `${candidate.path} missing from generated paths`);
  }
});
