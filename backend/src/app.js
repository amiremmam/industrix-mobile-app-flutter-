'use strict';
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { errorHandler } = require('./errors');
const { get } = require('./db');

const { resolveCorsOrigins, NODE_ENV, isProd } = require('./config');
const { rateLimit: rl } = require('express-rate-limit');

const app = express();
app.disable('x-powered-by');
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
app.use('/api/v1/auth', rl({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: true, legacyHeaders: false }));
app.use('/api/v1', rl({ windowMs: 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false }));

app.get('/api/v1/health', (req, res) => {
  try { get('SELECT 1 AS ok'); res.json({ data: { status: 'ok', db: 'ok', env: NODE_ENV } }); }
  catch { res.status(503).json({ error: { code: 'DB_DOWN', message: 'Database unavailable' } }); }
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
app.use(errorHandler);
module.exports = app;
