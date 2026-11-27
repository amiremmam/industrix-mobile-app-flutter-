# PostgreSQL cutover (Phase 8) — honest status

**Current:** SQLite via `node:sqlite` (sync). **Target:** PostgreSQL 16.

## What is already portable
- All 5 migrations use portable SQL (`CURRENT_TIMESTAMP`, `ON CONFLICT DO NOTHING`, standard types).
- Seed uses `ON CONFLICT DO NOTHING` (SQLite + PG).
- Routes never import the driver — only `src/db.js` helpers (`query/get/run/exec/transaction`).

## What the cutover requires (one focused change)
1. `npm i pg` and replace `src/db.js` with a `pg` Pool exposing **async** `query/get/run`.
2. Add `await` to route handlers (mechanical change; handlers are already isolated per route).
3. Translate 3 SQLite-isms: `AUTOINCREMENT` → `GENERATED ALWAYS AS IDENTITY`, `?` placeholders → `$1..$n`, `GROUP_CONCAT` → `string_agg`.
4. Set `DATABASE_URL=postgres://…` and run `node db/migrate.js && node db/seed.js` against PG.
5. Re-run `npm test` (tests use ephemeral SQLite and stay green).

`docker-compose.yml` (repo root) already provisions PostgreSQL 16 for cutover testing.
