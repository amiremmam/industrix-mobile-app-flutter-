# INDUSTRIX Backend

Unified REST API (`/api/v1`) for web, admin, and Flutter.

Node 22 + Express. One synchronous data interface (`src/db.js`) over three drivers:

| `DATABASE_URL` | Driver | Role |
|---|---|---|
| `postgres://…` | `pg` (worker thread) | production, staging, PostgreSQL test suite |
| unset + `PGLITE=1` | PGlite | dialect tests with no server |
| unset | `node:sqlite` | local development, default test suite |

Production **refuses to start on SQLite** (`src/config.js`). See `db/PG-CUTOVER.md`
for the portability shim, the evidence table, and the rollback policy.

## Run
```bash
npm install
npm run migrate   # apply db/migrations/*.sql
npm run seed      # roles, Egypt geo, legacy taxonomy/brands import, demo data
npm start         # http://localhost:4000/api/v1 · web / · admin /admin
npm test          # 112 tests on SQLite (API, security, isolation, config, files, logging)
npm run test:pg   # parity + isolation suites against $DATABASE_URL (real PostgreSQL)
```

## Demo accounts (seed)
| Email | Password | Role |
|---|---|---|
| admin@industrix.local | Admin123! | super_admin |
| factory@demo.local | Factory123! | factory |
| supplier@demo.local | Supplier123! | supplier |
| installer@demo.local | Install123! | installer |
| logistics@demo.local | Logistics123! | logistics |

## Production
No code change is needed to run on PostgreSQL: set `DATABASE_URL` and the driver
follows. The deploy workflow (`.github/workflows/deploy-backend.yml`) runs the
migrations as a Cloud Run Job **before** the new revision takes traffic, then
probes `/api/v1/ready`.

Required in production (every one is validated at boot — a missing value stops the
process instead of failing on the first request):

- `DATABASE_URL` (managed PostgreSQL), `JWT_SECRET` (≥32 chars, not the dev value)
- `CORS_ORIGIN`, `API_PUBLIC_URL` (no localhost / `10.0.2.2` / `.example` hosts)
- `FIREBASE_PROJECT_ID`, `AUTH_MODE=firebase`
- `STORAGE_BUCKET`, `STORAGE_DRIVER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`

Only variable **names** belong here. Where to enter each value, and who owns it,
is `docs/10-secrets-and-environments.md`.
