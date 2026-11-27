'use strict';
const app = require('./app');
const { getDb } = require('./db');
const port = Number(process.env.PORT || 4000);
getDb(); // ensure DB file exists (migrations run separately via `npm run migrate`)
app.listen(port, '0.0.0.0', () => {
  console.log(`INDUSTRIX API listening on http://0.0.0.0:${port}/api/v1`);
  console.log(`Web: http://0.0.0.0:${port}/  Admin: http://0.0.0.0:${port}/admin`);
});
