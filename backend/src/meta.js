'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// The live route table.
//
// The contract harness needs the set of paths the server ACTUALLY serves. A
// hand-maintained list would be the very thing that drifts, so this enumerates the
// mounted Express routers themselves: the app's own `_router.stack` is the source of
// truth, and every route module is mounted exactly once on /api/v1.
//
// Why this exists at all: the mobile client reached 11 of 103 endpoints, and nothing
// noticed for several phases. A generated list plus a test that compares it to the
// router turns "the app drifted from the API" from a discovery into a red build.
// ─────────────────────────────────────────────────────────────────────────────
// Every router the app mounts, by module name. This list being handwritten is the whole
// problem: `finance` was added to src/app.js and NOT here, so its eight routes were
// invisible to /meta/routes, to the generated mobile path list, and to every test that
// reads them. Nothing failed — a route the table does not know about simply does not
// exist as far as generation is concerned. test/phase0.test.js now asserts that this
// list and the mounts in app.js agree.
const ROUTE_MODULES = [
  'catalog', 'trading', 'admin', 'ratings', 'interests', 'auth', 'meta', 'services', 'hubs', 'finance', 'comms', 'moderation',
];

/** Every path a router module registers, with its methods. */
function routesOf(router) {
  const out = [];
  for (const layer of (router.stack || [])) {
    if (!layer.route) continue;
    const path = layer.route.path;
    const methods = Object.keys(layer.route.methods)
      .filter((m) => layer.route.methods[m])
      .map((m) => m.toUpperCase());
    out.push({ path, methods });
  }
  return out;
}

/**
 * All API routes, fully prefixed. Read from the loaded modules, so a route cannot be
 * served without appearing here.
 */
// The prefix the app mounts every router on. Not written as a config lookup: the
// first version read `API_PREFIX` from config, which does not exist, and silently
// produced 86 of the 103 routes with no error — the exact class of quiet wrongness
// this harness is meant to catch. It is asserted against app.js by a test instead.
const API_PREFIX = '/api/v1';

function allRoutes() {
  const seen = new Map();
  for (const name of ROUTE_MODULES) {
    // Not a try/catch: swallowing a load failure is what produced the 86-vs-103
    // confusion on the first attempt — a module that failed to require looked
    // identical to a module with no routes. A missing router is a hard error.
    const router = require(`./routes/${name}`);
    for (const r of routesOf(router)) {
      const full = `${API_PREFIX}${r.path}`;
      const prev = seen.get(full) || new Set();
      r.methods.forEach((m) => prev.add(m));
      seen.set(full, prev);
    }
  }
  return [...seen.entries()]
    .map(([path, methods]) => ({ path, methods: [...methods].sort() }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Stable text form, used to generate the Dart file and to diff it. */
function routesAsLines() {
  return allRoutes().map((r) => `${r.methods.join('|')} ${r.path}`);
}

module.exports = { allRoutes, routesAsLines, routesOf, ROUTE_MODULES, API_PREFIX };
