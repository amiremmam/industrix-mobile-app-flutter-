'use strict';
const { run } = require('./db');
const { logger } = require('./logging');

/**
 * Record what changed, who changed it and when.
 *
 * A failed audit write used to be swallowed by console.error, which is not
 * structured and not queryable: a status change or a quote acceptance would
 * succeed on the business tables while leaving no audit row, and nothing in
 * Cloud Logging would show it. The write still does not fail the request (the
 * audit trail must not be able to take the API down on a transient error), but
 * the failure is now a first-class, redacted log line that an alert can match.
 */
function audit(actorUserId, action, entityKind, entityId, before, after, ip) {
  try {
    run('INSERT INTO audit_logs (actor_user_id, action, entity_kind, entity_id, before_json, after_json, ip) VALUES (?,?,?,?,?,?,?)',
      [actorUserId || null, action, entityKind, entityId || null,
       before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, ip || null]);
  } catch (e) {
    logger.error('audit.write_failed', {
      action, entityKind, entityId: entityId || null, actorUserId: actorUserId || null, ip: ip || null,
      error: e.message,
    });
  }
}
function notify(userId, kind, titleAr, titleEn, bodyAr, bodyEn, refKind, refId) {
  run('INSERT INTO notifications (user_id, kind, title_ar, title_en, body_ar, body_en, ref_kind, ref_id) VALUES (?,?,?,?,?,?,?,?)',
    [userId, kind, titleAr, titleEn || titleAr, bodyAr || titleAr, bodyEn || titleEn || titleAr, refKind || null, refId || null]);
}
module.exports = { audit, notify };
