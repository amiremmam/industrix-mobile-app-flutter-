'use strict';
const { assertProductionConfig } = require('./config');

// Validate configuration BEFORE touching the database or opening a port:
// a production deploy with a weak/missing secret or wildcard CORS must not start.
try {
  assertProductionConfig();
} catch (err) {
  console.error(`[industrix] ${err.message}`);
  process.exit(1);
}

const app = require('./app');
const { getDriver } = require('./db');
const port = Number(process.env.PORT || 4000);
getDriver(); // open the configured database (migrations run separately: `npm run migrate`)
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`INDUSTRIX API listening on http://0.0.0.0:${port}/api/v1`);
  console.log(`Web: http://0.0.0.0:${port}/  Admin: http://0.0.0.0:${port}/admin`);
});

// Graceful shutdown so containers/orchestrators don't drop in-flight requests.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    console.log(`[industrix] ${sig} received, closing`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
