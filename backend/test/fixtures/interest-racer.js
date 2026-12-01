'use strict';
const db = require('../../src/db');
const interests = require('../../src/supplier_interest');
const [companyId, userId, snapshot, amount] = process.argv.slice(2);
db.get('SELECT 1 AS ready');
process.send({ ready: true });
process.once('message', () => {
  let result;
  try {
    interests.saveProfile(Number(companyId), { expected_snapshot: snapshot, monthly_capacity: Number(amount) }, Number(userId));
    result = { status: 200 };
  } catch (e) { result = { status: e.status || 500, message: e.message }; }
  db.close();
  process.send(result, () => process.disconnect());
});
