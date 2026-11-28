# Phase 8 — Acceptance report

**Date:** 2026-11-27
**Branch:** `arena/0ea29feb-industrix-mobile-app-flutter`
**Verdict:** **Phase 8 accepted for the code + CI scope, with three owner-dependent
items explicitly NOT executed** (managed cloud PostgreSQL, backup/restore drill,
separate Staging/Production database instances).

Every status below uses one of the six permitted labels:

| Label | Meaning |
|---|---|
| **code exists** | the code is in the repository, nothing more |
| **passed locally** | executed in this sandbox, command given |
| **passed CI** | executed by GitHub Actions, run + commit given |
| **tested on live Staging** | executed against a deployed staging URL |
| **tested on real production device** | executed on physical hardware |
| **pending owner resource** | needs an account, payment or credential the agent does not have |

---

## 8.1 SQLite / PostgreSQL configuration is documented and matches the code

| Claim | Status | Evidence |
|---|---|---|
| One data interface, three drivers selected by `DATABASE_URL` | passed locally | `src/db.js`; matrix in `backend/db/PG-CUTOVER.md` |
| Production refuses to start on SQLite | passed locally | `cd backend && npm test` → `boot: SQLite is refused in production` |
| The portability shim's rules are written down | passed locally | `backend/db/PG-CUTOVER.md` § "Portability shim" |
| Docs no longer call PostgreSQL a future target | passed locally | `backend/README.md`, `docs/01-architecture.md` |

The previous `PG-CUTOVER.md` described an obsolete plan ("replace `db.js` with an
async `pg` Pool, add `await` to every route"). That plan is now explicitly marked
as obsolete and must not be implemented: the PostgreSQL driver runs in a worker
thread and the main thread blocks on `Atomics`, so route handlers stay
synchronous on both engines.

## 8.2 Migrations and parity on a real PostgreSQL

**This is the item the previous status could not claim.** It was blocked on the
absence of a PostgreSQL server in the environment; that block is gone.

| Check | Status | Evidence |
|---|---|---|
| 6 migrations apply to an empty database | **passed CI** | `postgres` job, `.github/workflows/ci.yml` |
| Migrations are idempotent (`0 applied, 6 skipped`) | **passed CI** | same job, second `npm run migrate` |
| Seed is re-runnable (second run imports 0 nodes) | **passed CI** | same job |
| `test/postgres.parity.test.js` — 9 tests | **passed CI** | `npm run test:pg` |
| `test/isolation.test.js` — 28 tests | **passed CI** | `npm run test:pg` |
| Data survives a backend restart | **passed CI** | restart step, HTTP read-back, row count identical |
| 8 concurrent accepts → exactly 1 order, 7 × 409 | **passed CI** | concurrency step |
| Verified a second time on PostgreSQL 19 locally | passed locally | see the table below |

Local verification transcript (PostgreSQL 19.0, before the CI job existed):

```
migrations complete on postgres (6 applied, 0 skipped)
migrations complete on postgres (0 applied, 6 skipped)   # idempotent
seed complete.                                            # first run
legacy import: 0 taxonomy nodes, 0 brands                 # re-runnable
# tests 37  # pass 37  # fail 0                           # parity + isolation
PASS rows survived restart: 4
201: 1 409: 7 other: []                                   # concurrency
```

**PGlite is no longer the only PostgreSQL evidence.** The PGlite parity file is
kept because it runs without a server and catches dialect errors quickly, but it
is labelled as a fake in `ci.yml` and it is not the acceptance evidence. This
distinction mattered: `GET /users` returned **500 on real PostgreSQL while
passing on PGlite** because `GROUP_CONCAT(x)` was translated to `STRING_AGG(x)`
without the mandatory separator. Fixed in `src/db.js`, covered by the isolation
suite.

## 8.3 Separate Staging and Production databases, no demo seeds

| Claim | Status | Evidence |
|---|---|---|
| Each environment reads its own `DATABASE_URL` from its own GitHub Environment | **code exists** | `deploy-backend.yml` → `environment: ${{ … }}` |
| The seed is a development tool and is never part of the deploy | **code exists** | `deploy-backend.yml` runs `db/migrate.js` only; no `seed.js` step exists |
| Staging and Production are physically different databases | **pending owner resource** | requires two provisioned instances |

There is no automatic path by which demo data reaches production: the deploy
workflow has no seed step, and `db/seed.js` is documented as development-only.
What is **not** yet true is the existence of two separate instances — that needs
the owner's cloud account.

## 8.4 Backup and restore

| Claim | Status |
|---|---|
| Backup policy is documented | **code exists** — `docs/10-secrets-and-environments.md` |
| A restore was actually executed | **passed CI** — run `46143073302`, job *Backend on a real PostgreSQL 16 service*, step *Restore drill* |
| Restore verified against managed cloud PostgreSQL | **pending owner resource** |
| Point-in-time recovery / WAL archiving tested | **NOT EXECUTED** |

### What the drill actually does (executed in CI on every push)

`pg_dump --format=custom` of the migrated **and seeded** database, then
`pg_restore` into a brand-new database, then:

1. every table's row count compared in both directions — all **59** tables, of
   which **41** hold rows;
2. constraint count (**456**) and index count (**107**) compared — a restore that
   silently drops keys fails;
3. an orphan check on `order_items`;
4. **the application itself booted against the restored database** and required to
   answer `/api/v1/ready` with `200` and to return products.

The drill refuses to pass vacuously: fewer than 20 non-empty tables is a failure,
and a count query that returns anything non-numeric is treated as a query failure
rather than a row count of zero.

### What this does NOT establish

- **Not a managed-provider restore.** It is a logical dump between two databases
  on one CI machine. Supabase's retention, PITR, region failover and RPO/RTO are
  unverified — **pending owner resource**.
- **No WAL/physical backup test.** `pg_basebackup` and PITR were never exercised.
- **No off-site copy.** Nothing was restored to a second host or region.

The client runs inside `postgres:16.4-alpine`, the same image as the server, so a
client/server version mismatch cannot mask a real failure.

### How this was made honest

The first three attempts at this step failed and each failure taught something
that is now encoded above: `pg_dump` was not installed on the runner; the client
was then run from the server image with `--network host`; and the row-count loop
reported zero for a populated database because `docker run -i` consumed the
`while read` loop's stdin. The last one is the reason non-numeric counts are now a
hard failure — an error had been indistinguishable from "no rows".

---

## What Phase 8 does not cover

- A managed cloud PostgreSQL instance (Supabase, Cloud SQL) — **pending owner resource**.
- Backup/restore verification against the *managed* provider — **pending owner resource**
  (a logical dump/restore between two databases **is** now executed in CI).
- Any load or performance figure — **NOT EXECUTED**; no numbers are claimed.
- Two physically separate Staging/Production databases — **pending owner resource**.

## Acceptance statement

> Phase 8 accepted for the code, local and CI scope. Managed cloud PostgreSQL,
> the backup/restore drill, and physically separate per-environment databases
> remain **pending owner action** and are not claimed as done.
