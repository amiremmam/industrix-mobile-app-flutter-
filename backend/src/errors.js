'use strict';
class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status; this.code = code; this.details = details;
  }
}
const notFound = (what = 'Resource') => new ApiError(404, 'NOT_FOUND', `${what} not found`);
const forbidden = (msg = 'Forbidden') => new ApiError(403, 'FORBIDDEN', msg);
const unauthorized = (msg = 'Unauthorized') => new ApiError(401, 'UNAUTHORIZED', msg);
const badRequest = (msg, details) => new ApiError(400, 'BAD_REQUEST', msg, details);
const conflict = (msg) => new ApiError(409, 'CONFLICT', msg);
// 429 for a limit on expensive operations (and reserved for rate limits).
const tooMany = (msg = 'Too many requests', details) => new ApiError(429, 'TOO_MANY_REQUESTS', msg, details);
function errorHandler(err, req, res, next) {
  // Route handlers that parse inline (instead of using validate()) throw a
  // ZodError. Without this it surfaced as an unhandled 500 for what is plainly a
  // client mistake — a 400 is the correct answer.
  if (err && err.name === 'ZodError' && Array.isArray(err.issues)) {
    const details = {};
    for (const issue of err.issues) {
      const key = (issue.path || []).join('.') || '_';
      (details[key] = details[key] || []).push(issue.message);
    }
    return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Validation failed', details } });
  }
  if (err instanceof ApiError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details || null } });
  }
  if (err && typeof err.message === 'string' && err.message.startsWith('Origin not allowed by CORS')) {
    return res.status(403).json({ error: { code: 'CORS_FORBIDDEN', message: 'Origin not allowed' } });
  }
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: { code: 'FILE_TOO_LARGE', message: 'File too large' } });
  }
  console.error('[api]', err);
  return res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
}
module.exports = { ApiError, notFound, forbidden, unauthorized, badRequest, conflict, tooMany, errorHandler };
