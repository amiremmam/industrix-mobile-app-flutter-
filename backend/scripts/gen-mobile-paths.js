#!/usr/bin/env node
'use strict';
// Generate mobile/lib/core/api/generated_paths.dart from the LIVE route table.
//
// Why generate rather than hand-write: a hand-maintained list is the thing that
// drifts. The mobile client reached 11 of 103 endpoints and nothing noticed, which is
// the failure this file exists to make impossible — the list can only be stale if CI
// is red.
//
// Run: npm run gen:mobile-paths
// The output is committed, and backend/test/phase0.test.js fails when the committed
// file differs from a fresh generation.
const fs = require('node:fs');
const path = require('node:path');
const meta = require('../src/meta');

const out = path.join(__dirname, '..', '..', 'mobile', 'lib', 'core', 'api', 'generated_paths.dart');
const routes = meta.allRoutes();

const lines = [
  '// GENERATED FILE — do not edit by hand.',
  '// Source: backend/src/meta.js (the live Express route table).',
  '// Regenerate: cd backend && npm run gen:mobile-paths',
  '//',
  '// Verified by backend/test/phase0.test.js: the committed copy must equal a fresh',
  '// generation, so a route added on the server without regenerating fails CI.',
  '',
  'class ApiRoutes {',
  "  static const String prefix = '" + meta.API_PREFIX + "';",
  '',
  '  /// Every path the backend serves, without the /api/v1 prefix.',
  '  static const List<String> all = <String>[',
  ...routes.map((r) => `    '${r.path.slice(meta.API_PREFIX.length)}',`),
  '  ];',
  '',
  '  /// Every METHOD path pair, which is the granularity the server registers at.',
  `  static const int methodRegistrations = ${routes.reduce((n, r) => n + r.methods.length, 0)};`,
  `  static const int distinctPaths = ${routes.length};`,
  '}',
  '',
];

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, lines.join('\n'));
console.log(`wrote ${out} (${routes.length} paths, ${lines.length - 1} lines)`);
