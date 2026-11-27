# INDUSTRIX Backend

Unified REST API (`/api/v1`) for web, admin, and Flutter. Node 22 + Express + `node:sqlite` (dev/test). SQL is PostgreSQL-compatible for Phase 8.

## Run
```bash
npm install
npm run migrate   # apply db/migrations/*.sql
npm run seed      # roles, Egypt geo, legacy taxonomy/brands import, demo data
npm start         # http://localhost:4000/api/v1 · web / · admin /admin
npm test          # node:test API + contrast tests
```

## Demo accounts (seed)
| Email | Password | Role |
|---|---|---|
| admin@industrix.local | Admin123! | super_admin |
| factory@demo.local | Factory123! | factory |
| supplier@demo.local | Supplier123! | supplier |
| installer@demo.local | Install123! | installer |
| logistics@demo.local | Logistics123! | logistics |

## Production (Phase 8/10)
1. Provision PostgreSQL 15+; set `DATABASE_PATH` to a `postgres://` URL and swap `src/db.js` for a `pg` Pool (same helper interface).
2. Run migrations + seed on PG. 3. Set strong `JWT_SECRET`, `CORS_ORIGIN`, `UPLOAD_DIR` (or S3 via `src/files.js`). 4. Reverse-proxy + TLS (nginx), nightly `pg_dump` backups, structured logs to stdout.
