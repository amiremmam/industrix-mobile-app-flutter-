'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// /meta — read-only introspection.
//
// Two endpoints, both authenticated:
//
//   GET /meta/routes  the route table the server actually serves. Used by the
//                     contract harness to generate the mobile path list, and by an
//                     operator asking "is this endpoint deployed?".
//   GET /meta/flags   effective feature-flag values, without the operator fields.
//                     A client needs to know a feature is OFF so it can hide a
//                     button; it does not need to know who flipped the flag.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const { authRequired } = require('../auth');
const meta = require('../meta');
const flags = require('../flags');

const router = express.Router();

router.get('/meta/routes', authRequired, (req, res) => {
  const routes = meta.allRoutes();
  res.json({
    data: {
      prefix: meta.API_PREFIX,
      // Counted both ways on purpose: 103 registrations over 86 distinct paths is not
      // a discrepancy, and reporting only one number invites the misreading.
      distinct_paths: routes.length,
      method_registrations: routes.reduce((n, r) => n + r.methods.length, 0),
      routes,
    },
  });
});

router.get('/meta/flags', authRequired, (req, res) => {
  // `source` is kept (a client may want to distinguish a default from a decision)
  // and `updated_at` is dropped: who changed a flag is operator information.
  res.json({
    data: flags.list().map(({ key, enabled, source, description }) => ({ key, enabled, source, description })),
  });
});

module.exports = router;
