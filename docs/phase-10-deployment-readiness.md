# Phase 10 — Deployment readiness

**Date:** 2026-11-27
**Branch:** `arena/0ea29feb-industrix-mobile-app-flutter`
**Commit of record:** `0b8c18c` (CI run `46125034736` — all three jobs green)
**Verdict:** **Deployment pipeline is code-complete and CI-verified. No live
deployment has been performed. Nothing below claims otherwise.**

Status labels: **code exists** / **passed locally** / **passed CI** / **tested on
live Staging** / **tested on real production device** / **pending owner resource**.

---

## 10.1 What is ready

| Item | Status | Evidence |
|---|---|---|
| CI: backend on SQLite | **passed CI** | `Backend (SQLite + PostgreSQL parity)`, run `46119834793` |
| CI: backend on a real PostgreSQL 16.4 service | **passed CI** | `Backend on a real PostgreSQL 16 service`, same run, 11/11 steps |
| CI: migration idempotency, seed re-runnability | **passed CI** | same job, steps 7–8 |
| CI: restart persistence + concurrency | **passed CI** | same job, steps 10–11 |
| CI: dependency audit (`npm audit --audit-level=high`) | **passed CI** | backend job |
| CI: production boot guard refuses an insecure config | **passed CI** | backend job, two boot steps |
| CI: Flutter analyze + tests + dev APK | **passed CI** | `Flutter (analyze + tests + dev APK)` |
| Manual signed AAB workflow (per flavor) | **code exists** | `.github/workflows/release-android.yml` |
| Cloud Run deploy workflow, manual production gate | **code exists** | `.github/workflows/deploy-backend.yml` |
| Dockerfile + `docker-compose.yml` | **code exists**; image **not built or run** in CI | see 10.6 |
| Live Staging deploy | **pending owner resource** | no URL exists |
| Production deploy | **pending owner resource**, and requires explicit authorisation | — |

CI is wired to `push` and `pull_request` only. **The deploy workflow is never
triggered by this branch**: it runs on `workflow_dispatch` or a push to `main`, and
this work lives on `arena/0ea29feb-industrix-mobile-app-flutter`.

## 10.2 Pipeline ordering

The order in `deploy-backend.yml` is deliberate, and each step must fail closed:

1. **Refuse production from a push** — production only via manual dispatch.
2. **Authenticate** with Workload Identity Federation (no long-lived key).
3. **Preflight** — every variable the revision *and* the migration job consume
   must be non-empty. This now includes `SUPABASE_URL` and
   `SUPABASE_SERVICE_ROLE_KEY`, which the deploy step passed but the preflight did
   not check. That omission let a deploy succeed, pass readiness, and then fail on
   the first file upload.
4. **Verify the production config contract** — runs `assertProductionConfig()`
   with the values that will be deployed. A SQLite `DATABASE_URL`, a dev host in
   `CORS_ORIGIN`, a short `JWT_SECRET`, a `local` storage driver or half a Supabase
   credential pair fails the **job**, not the revision.
5. **Build and push** the image, tagged with the commit sha.
6. **Migrate** as a one-shot Cloud Run Job *before* the new revision takes
   traffic. If it fails, the old revision keeps serving.
7. **Deploy** the revision.
8. **Smoke test** `/api/v1/ready` (DB + migrations) and `/api/v1/health`.

## 10.3 Secrets and versions

Secret Manager versions are **pinned** through a required `SECRET_VERSION`
repository/environment variable. `:latest` was used before, which meant a redeploy
could silently run different credentials than the reviewer approved. Secret
**names** are unchanged.

Variables are read from the selected GitHub **Environment** (`staging` or
`production`); there is no fallback to another environment's values, and no
usable default anywhere. Production must additionally have **required reviewers**
configured on the `production` environment — that is a repository setting the
owner must confirm in the GitHub UI, and it is **not** verifiable from this
sandbox.

Changing `JWT_SECRET` invalidates every access token immediately (they are signed
with it) and forces re-authentication; refresh tokens survive because they are
hashed in the `sessions` table, not derived from the secret. Rotation guidance and
the per-variable owner table live in `docs/10-secrets-and-environments.md`.

## 10.4 Rollback policy

- **Image rollback:** re-point the Cloud Run service at the previous revision.
  Because migrations are forward-only and additive, the newer schema is a superset
  of the older one and the previous image still works against it.
- **Schema rollback is not part of a routine rollback.** Any future destructive
  change must follow expand → migrate → contract across two releases.
- **Migration failure:** the job stops before traffic moves; rollback is a no-op.
- **Smoke-test failure after deploy:** roll traffic back to the previous revision
  (the documented manual step), then investigate.

### 10.4.1 The policy is now tested, not just written

| Claim | Status |
|---|---|
| Every migration is non-destructive | **passed locally + passed CI** — `backend/test/migrations.rollback.test.js` rejects `DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, `RENAME` and `ALTER COLUMN … TYPE` in any migration file |
| The previous release still works on the new schema | **passed CI** — commit `81084a4` is extracted from git, booted against a schema built by today's migrations, seeded, and driven through login, `/me`, `/rfqs`, `/orders`, `/companies`, `/notifications` and `/admin/stats` |
| The test can actually fail | **verified locally** — renaming `users.email` makes login fail; renaming `users.account_type` leaves every status at `200` while the field silently disappears, which is why the payload shape is asserted too |
| Rollback exercised against a live service | **pending owner resource** |

The second row matters more than it looks. A rename does not always raise: SQLite
can return `NULL` and the serialiser then drops the field, so a status-code-only
check would have passed a schema change that silently broke a client. The first
version of this test did exactly that and was only caught by deliberately
sabotaging the migration.

CI includes `fetch-depth: 0` for this reason, and sets `REQUIRE_ROLLBACK_TEST=1`
so the test cannot silently skip if full history is ever unavailable.

## 10.5 The image is now built and booted in CI

`deploy-backend.yml` builds the image, but that workflow has never run — so until
now a Dockerfile defect would have surfaced during the first real deploy. The
`docker` job in `ci.yml` closes that gap on every push:

| Check | Status |
|---|---|
| Image builds from the repository root, as the deploy does | **passed CI** |
| Runs as non-root uid `10001` | **passed CI** |
| Dev dependencies absent (and the check can distinguish *absent* from *probe failed*) | **passed CI** |
| `NODE_ENV=production` with no configuration exits non-zero with a config refusal | **passed CI** — verified locally first (`exit 1`) |
| Container serves `/api/v1/health` `200` while `/ready` answers `503` on an unreachable database | **passed CI** — verified locally first |
| Image pushed to Artifact Registry / runs on Cloud Run | **pending owner resource** |

A `NODE_ENV=production` container with a *dead* database still boots and serves
`/health`, which is deliberate: Cloud Run uses `/ready` for traffic gating, so a
database outage must not get every revision killed. That split is now a test
rather than a comment.

## 10.6 Not executed — stated plainly

| Item | Why |
|---|---|
| Live staging deploy + acceptance against the URL | no cloud project or secrets |
| Production deploy | requires explicit owner authorisation, not granted |
| Docker image build/run | no Docker daemon in this environment |
| Backup/restore drill | no database instance |
| Load / soak test | no environment; no numbers are claimed |
| Real-device install of a signed build | no device |
| Play Store upload | no signing key or Play Console access |

## 10.7 Owner actions, in order

1. Provision **two** managed PostgreSQL instances (staging, production).
2. Create the GitHub Environments `staging` and `production`; enable **required
   reviewers** on `production`.
3. Fill every variable listed in `docs/10-secrets-and-environments.md` in the
   correct environment — as environment secrets/variables, never in the repo.
4. Create the Secret Manager secrets and set `SECRET_VERSION` to a concrete
   version number.
5. Configure Workload Identity Federation and grant the deploy service account
   the Cloud Run + Artifact Registry + Secret Accessor roles.
6. Run **Deploy backend** manually with `environment=staging` and complete the
   acceptance step in `docs/11-runbook.md` (step 5, first real login).
7. Only then consider production, with a separate authorisation.

Until step 6 produces a URL and a passing `/api/v1/ready` against it, the correct
status for this phase is **pending owner action**, not "deployed".
