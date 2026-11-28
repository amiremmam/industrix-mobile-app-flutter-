'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Structured logging + request correlation.
//
// One JSON object per line, which is what Cloud Logging indexes. Secrets never
// reach a log line: the redaction list below is applied to every field.
// ─────────────────────────────────────────────────────────────────────────────
const crypto = require('node:crypto');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[(process.env.LOG_LEVEL || 'info').toLowerCase()] || LEVELS.info;

const REDACT = [
  'password', 'password_hash', 'new_password', 'current_password', 'token', 'idtoken',
  'id_token', 'access_token', 'refresh_token', 'refreshtoken', 'accesstoken', 'authorization',
  'cookie', 'secret', 'jwt_secret', 'service_account', 'private_key', 'api_key', 'apikey',
  'commercial_reg', 'tax_id', 'document', 'document_url', 'card',
];

function isSensitive(key) {
  const k = String(key).toLowerCase();
  return REDACT.some((r) => k === r || k.includes(r));
}

/** Deep-copy with sensitive values replaced; never returns the original object. */
function redact(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > 6) return '[depth]';
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    if (value instanceof Error) return { name: value.name, message: value.message, code: value.code };
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = isSensitive(k) ? '[redacted]' : redact(v, depth + 1);
    return out;
  }
  if (typeof value === 'string' && value.length > 2000) return `${value.slice(0, 2000)}…`;
  return value;
}

function write(level, message, fields = {}) {
  if (LEVELS[level] < threshold) return;
  const line = {
    severity: level.toUpperCase(),
    time: new Date().toISOString(),
    message,
    ...redact(fields),
  };
  const out = level === 'error' || level === 'warn' ? process.stderr : process.stdout;
  out.write(`${JSON.stringify(line)}\n`);
}

const logger = {
  debug: (m, f) => write('debug', m, f),
  info: (m, f) => write('info', m, f),
  warn: (m, f) => write('warn', m, f),
  error: (m, f) => write('error', m, f),
  redact,
};

/** Accept an upstream request id (Cloud Run / load balancer) or mint one. */
function requestId(req) {
  const candidate = (value) => {
    if (!value) return null;
    const raw = String(value);
    // Cloud Run sends `traceId/spanId;o=1` — keep only the trace id.
    const trace = raw.includes('/') ? raw.split('/')[0] : raw;
    return /^[A-Za-z0-9._:-]{8,200}$/.test(trace) ? trace : null;
  };
  return candidate(req.headers['x-request-id']) || candidate(req.headers['x-cloud-trace-context']) || crypto.randomUUID();
}

/** Attach an id, log one line per completed request, and expose it to handlers. */
function requestLogger(req, res, next) {
  req.id = requestId(req);
  res.setHeader('X-Request-Id', req.id);
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    write(level, 'http.request', {
      requestId: req.id,
      method: req.method,
      path: req.originalUrl ? req.originalUrl.split('?')[0] : req.path,
      status: res.statusCode,
      durationMs: Math.round(ms),
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      userId: req.user ? req.user.id : undefined,
    });
  });
  next();
}

module.exports = { logger, requestLogger, redact, requestId };
