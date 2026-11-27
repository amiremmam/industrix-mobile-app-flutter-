'use strict';
const { run } = require('./db');
function audit(actorUserId, action, entityKind, entityId, before, after, ip) {
  try {
    run('INSERT INTO audit_logs (actor_user_id, action, entity_kind, entity_id, before_json, after_json, ip) VALUES (?,?,?,?,?,?,?)',
      [actorUserId || null, action, entityKind, entityId || null,
       before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, ip || null]);
  } catch (e) { console.error('[audit]', e.message); }
}
function notify(userId, kind, titleAr, titleEn, bodyAr, bodyEn, refKind, refId) {
  run('INSERT INTO notifications (user_id, kind, title_ar, title_en, body_ar, body_en, ref_kind, ref_id) VALUES (?,?,?,?,?,?,?,?)',
    [userId, kind, titleAr, titleEn || titleAr, bodyAr || titleAr, bodyEn || titleEn || titleAr, refKind || null, refId || null]);
}
module.exports = { audit, notify };
