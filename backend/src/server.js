'use strict';
const { assertProductionConfig, resolveApiUrl, NODE_ENV } = require('./config');
const { logger } = require('./logging');

// Validate configuration BEFORE touching the database or opening a port:
// a production deploy with a weak/missing secret, wildcard CORS, SQLite instead
// of managed PostgreSQL or a localhost API URL must not start.
let config;
try {
  config = assertProductionConfig();
} catch (err) {
  logger.error('boot.refused', { error: err.message, code: err.code });
  console.error(`[industrix] ${err.message}`);
  process.exit(1);
}

const app = require('./app');
const { getDriver, close, dialect } = require('./db');

const port = Number(process.env.PORT || 4000);
getDriver(); // open the configured database (migrations run separately: `npm run migrate`)

const server = app.listen(port, '0.0.0.0', () => {
  logger.info('server.listening', {
    port,
    env: NODE_ENV,
    dialect: dialect(),
    apiPublicUrl: resolveApiUrl(),
  });
});

server.on('error', (err) => {
  logger.error('server.error', { error: err.message, code: err.code });
  process.exit(1);
});

// Graceful shutdown so Cloud Run does not drop in-flight requests.
let shuttingDown = false;
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('server.shutdown', { signal: sig });
    server.close(() => {
      try { close(); } catch { /* already closed */ }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 9000).unref();
  });
}

process.on('unhandledRejection', (reason) => {
  logger.error('process.unhandledRejection', { error: reason instanceof Error ? reason.message : String(reason) });
});
process.on('uncaughtException', (err) => {
  logger.error('process.uncaughtException', { error: err.message, stack: err.stack });
  process.exit(1);
});
