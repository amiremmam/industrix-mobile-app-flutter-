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
function errorHandler(err, req, res, next) {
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
module.exports = { ApiError, notFound, forbidden, unauthorized, badRequest, conflict, errorHandler };
