'use strict';
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { errorHandler } = require('./errors');
const { get } = require('./db');

const { resolveCorsOrigins, NODE_ENV, isProd, resolveApiUrl } = require('./config');
const { requestLogger, logger } = require('./logging');
const { rateLimit: rl } = require('express-rate-limit');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', isProd ? 1 : false); // Cloud Run terminates TLS in front of us
app.use(requestLogger);
app.use(helmet({
  // The static clients are bundled locally and load no third-party scripts, so a
  // strict CSP is possible; inline handlers/styles were removed during the build.
  contentSecurityPolicy: isProd
    ? {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'", ...(/** @type {string[]} */ (Array.isArray(resolveCorsOrigins()) ? resolveCorsOrigins() : []))],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
        },
      }
    : false,
  crossOriginEmbedderPolicy: false,
}));

// Explicit origin allowlist in production; permissive only in dev/test.
const allowedOrigins = resolveCorsOrigins();
app.use(cors({
  origin: allowedOrigins === true
    ? true
    : (origin, cb) => {
        // Native apps send no Origin header — always allow those.
        if (!origin) return cb(null, true);
        if (allowedOrigins.includes(origin)) return cb(null, true);
        return cb(new Error(`Origin not allowed by CORS: ${origin}`));
      },
  credentials: false,
}));
app.use(express.json({ limit: '1mb' }));
// Separate buckets so an attacker hammering signup cannot exhaust the budget for
// normal browsing, and upload traffic cannot starve login.
const limiter = (windowMs, limit, name) => rl({
  windowMs, limit, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => req.ip,
  handler: (req, res) => res.status(429).json({
    error: { code: 'RATE_LIMITED', message: 'Too many requests, please retry later', details: { bucket: name } },
  }),
});
const SIGNUP_LIMIT = Number(process.env.RATE_LIMIT_SIGNUP || 10);
const LOGIN_LIMIT = Number(process.env.RATE_LIMIT_LOGIN || 20);
const WRITE_LIMIT = Number(process.env.RATE_LIMIT_WRITE || 60);
const UPLOAD_LIMIT = Number(process.env.RATE_LIMIT_UPLOAD || 30);

app.use('/api/v1/auth/firebase', limiter(15 * 60 * 1000, SIGNUP_LIMIT, 'signup'));
app.use('/api/v1/auth/login', limiter(15 * 60 * 1000, LOGIN_LIMIT, 'login'));
app.use('/api/v1/auth/register', limiter(15 * 60 * 1000, SIGNUP_LIMIT, 'signup'));
app.use('/api/v1/auth', limiter(15 * 60 * 1000, 100, 'auth'));
app.use('/api/v1/files', limiter(60 * 60 * 1000, UPLOAD_LIMIT, 'upload'));
app.use('/api/v1/rfqs', limiter(60 * 60 * 1000, WRITE_LIMIT, 'rfq'));
app.use('/api/v1', limiter(60 * 1000, 600, 'general'));

// Liveness: the process is up. Never touches the database, so a slow query or a
// brief database outage does not get the container killed by Cloud Run.
app.get('/api/v1/health', (req, res) => {
  res.json({ data: { status: 'ok', env: NODE_ENV, uptime: Math.round(process.uptime()), api: resolveApiUrl() } });
});

// Readiness: can this instance actually serve traffic (database reachable, schema
// migrated)? Cloud Run uses this to gate traffic on a new revision.
app.get('/api/v1/ready', (req, res) => {
  try {
    get('SELECT 1 AS ok');
    const migrations = require('./db').query('SELECT COUNT(*) AS n FROM schema_migrations')[0];
    res.json({ data: { status: 'ready', db: 'ok', migrations: Number(migrations.n || 0), env: NODE_ENV } });
  } catch (e) {
    logger.error('readiness.failed', { requestId: req.id, error: e.message });
    res.status(503).json({ error: { code: 'NOT_READY', message: 'Database unavailable or migrations missing' } });
  }
});

app.use('/api/v1', require('./routes/auth'));
app.use('/api/v1', require('./routes/catalog'));
app.use('/api/v1', require('./routes/trading'));
app.use('/api/v1', require('./routes/admin'));

// Static clients (web platform + admin dashboard)
const root = path.join(__dirname, '..', '..');
app.get('/industrx-professional-logo.png', (req, res) => res.sendFile(path.join(root, 'industrx-professional-logo.png')));
app.use('/', express.static(path.join(root, 'web')));
app.use('/admin', express.static(path.join(root, 'admin')));

app.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));
app.use((err, req, res, next) => {
  // One structured error line per failure, carrying the request id for tracing.
  if (!err.status || err.status >= 500) {
    logger.error('http.error', { requestId: req.id, code: err.code, error: err.message, path: req.originalUrl });
  }
  return errorHandler(err, req, res, next);
});
module.exports = app;
