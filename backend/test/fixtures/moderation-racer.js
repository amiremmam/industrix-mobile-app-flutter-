'use strict';
// Child process for the real-Postgres concurrency test. Connections are independent;
// the parent releases both children together only after both database drivers connect.
const db = require('../../src/db');
const moderation = require('../../src/moderation');
const [ratingId, actorId] = process.argv.slice(2).map(Number);
db.get('SELECT 1 AS ready');
process.send({ ready: true });
process.once('message', () => {
  let result;
  try {
    moderation.decide(actorId, {
      target_kind: 'rating', target_id: ratingId, action: 'hid', reason: 'concurrent review',
    }, '127.0.0.1');
    result = { status: 201 };
  } catch (e) {
    result = { status: e.status || 500, message: e.message };
  }
  db.close();
  process.send(result, () => process.disconnect());
});
