'use strict';
const { z } = require('zod');
const { badRequest } = require('./errors');
function validate(schema) {
  return (req, res, next) => {
    const r = schema.safeParse(req.body);
    if (!r.success) return next(badRequest('Validation failed', r.error.flatten().fieldErrors));
    req.validated = r.data;
    return next();
  };
}
function pagination(req) {
  const page = Math.max(1, parseInt(req.query.page || '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '20', 10) || 20));
  return { page, limit, offset: (page - 1) * limit };
}
// `extra` lets a paged list carry a summary beside the page (e.g. outbox counts by
// channel). Passed explicitly rather than assigned to res.locals, which the JSON
// response never reads — that mistake loses the summary silently.
function paged(res, rows, total, page, limit, extra = null) {
  return res.json(extra ? { data: rows, page, limit, total, ...extra } : { data: rows, page, limit, total });
}
const email = z.string().email('Invalid email');
const password = z.string().min(8, 'Password must be at least 8 characters');
const money = z.number().nonnegative();
const currency = z.string().length(3).default('EGP');
module.exports = { validate, pagination, paged, z, email, password, money, currency };
