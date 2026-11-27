'use strict';
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { errorHandler } = require('./errors');
const { get } = require('./db');

const app = express();
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: process.env.CORS_ORIGIN || true }));
app.use(express.json({ limit: '1mb' }));
app.use('/api/v1/auth', rateLimit({ windowMs: 15 * 60 * 1000, max: 100, standardHeaders: true, legacyHeaders: false }));
app.use('/api/v1', rateLimit({ windowMs: 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false }));

app.get('/api/v1/health', (req, res) => {
  try { get('SELECT 1 AS ok'); res.json({ data: { status: 'ok', db: 'ok' } }); }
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
