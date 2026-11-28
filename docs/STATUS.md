# INDUSTRIX — single status document

**Last updated:** 2026-11-27
**Branch of record:** `arena/0ea29feb-industrix-mobile-app-flutter`
**Commit of record:** `ad74ab9` · **CI run:** `46128859965` (all three jobs green)
**Read this instead of trusting any other summary.** `docs/05-roadmap-and-phases.md`
holds the phase table; this file holds the *truth* about each claim.

---

## The one-paragraph answer

The backend, the database portability, the security model, the CI pipeline and the
deployment pipeline are **implemented and verified by automated tests running in
CI against a real PostgreSQL 16 server**. The platform has **never been deployed
to a live environment**, **never run on a physical device**, and **never produced a
signed store artifact**. Those are owner actions that require credentials and paid
resources this work does not have. Nothing below records them as done.

## Label legend

| Label | Means |
|---|---|
| **code exists** | written and in the repo; nothing more |
| **passed locally** | executed in the sandbox on this branch; command given |
| **passed CI** | executed by GitHub Actions on a named commit |
| **tested on live Staging** | executed against a deployed staging URL |
| **tested on real production device** | executed on physical hardware |
| **pending owner resource** | needs an account, credential, payment or authorisation |

## The three distinctions that matter

1. **Code exists ≠ deployed.** The deploy workflow has never run. No URL exists.
2. **CI green ≠ device acceptance.** CI builds a **dev-flavor APK** signed with a
   debug key. That is not a store AAB and it has not been installed on a phone.
3. **PGlite ≠ managed PostgreSQL.** PGlite is an in-process fake and is labelled as
   one. Acceptance evidence is the `postgres:16.4` service container in CI. The
   difference is not academic: `GROUP_CONCAT` passed on PGlite and returned **500
   on real PostgreSQL** until it was fixed.

## Status by area

| Area | Status | Where the evidence is |
|---|---|---|
| Backend API (`/api/v1`) | **passed CI** — 118 tests on SQLite | `Backend (SQLite + PostgreSQL parity)` |
| PostgreSQL portability | **passed CI** — 37 tests on a real PG 16.4 server | `Backend on a real PostgreSQL 16 service` |
| Migrations | **passed CI** — apply to empty DB, then `0 applied, 6 skipped` | same job, step 7 |
| Seed | **passed CI** — re-runnable, imports 0 nodes on second run | same job, step 8 |
| Data durability | **passed CI** — survives a backend restart, read back over HTTP | same job, step 10 |
| Double-accept race | **passed CI** — 8 concurrent accepts → 1 order + 7 × 409 | same job, step 11 |
| Authorisation / isolation | **passed CI** — 13-case matrix, per-object, DB side effects asserted | `backend/test/isolation.test.js` |
| Production config guards | **passed CI** — refuses insecure config at boot, incl. storage driver | `backend/test/config.test.js` |
| Dependency audit | **passed CI** — `npm audit --audit-level=high` | backend job |
| Flutter analyze + widget tests | **passed CI** — 10 widget tests, analyze clean | `Flutter (analyze + tests + dev APK)` |
| Flutter installable artifact | **passed CI** — *dev-flavor APK, debug-signed* | artifact `app-dev-debug.apk` |
| Signed release AAB | **code exists** — manual workflow, never produced | `release-android.yml` |
| Docker image | **code exists** — never built in CI, never run | `backend/Dockerfile` |
| Deploy pipeline | **code exists** — fail-closed, pinned secrets, migrate-before-traffic | `deploy-backend.yml` |
| Live Staging | **pending owner resource** — no URL | — |
| Production | **pending owner resource** — needs explicit authorisation | — |
| Backup/restore drill | **NOT EXECUTED** | — |
| Real-device test | **pending owner resource** | — |
| iOS | **pending owner resource** — needs macOS | — |
| Load / soak test | **NOT EXECUTED** — no numbers claimed | — |
| Penetration test | **NOT EXECUTED** — an automated suite is not a pentest | — |

## Phase verdicts

| Phase | Verdict |
|---|---|
| 1 Audit & requirements | ✅ accepted |
| 2 Architecture / DB / API | ✅ accepted |
| 3 Design system | ✅ accepted |
| 4 Backend | ✅ accepted (inside phase 3 scope) |
| 5 Web platform | ✅ accepted |
| 6 Flutter app | ✅ code complete — **device acceptance pending** |
| 7 Admin dashboard | ✅ accepted |
| 8 DB integration | ✅ accepted for code/local/CI — see `phase-8-acceptance-report.md`; cloud instance + restore drill **pending owner** |
| 9 Testing & QA | 🔴 **Phase not accepted — security or isolation gap remains** — see `phase-9-acceptance-report.md` |
| 10 Deployment | 🔶 pipeline complete, **no live deploy** — see `phase-10-deployment-readiness.md` |

## Security findings from this run

**Twenty-nine defects** were found and fixed — ten in the first pass, seven more
after an external read-only audit of `f54a3bb`, six more from a second audit aimed
at shipping and delivery, and six more from a third audit of the Flutter client.
Every claim in all three audits was reproduced before being accepted.

**First pass:**

1. read any RFQ and every supplier's quote on it
2. read any bid comparison
3. quote on an RFQ never addressed to you
4. read any order (items, history, shipments)
5. change any order's status to `delivered`
6. book a carrier onto any order
7. advance/complete any shipment and write `delivery_proofs` rows
8. list every shipment in the system
9. as an addressed supplier, read **rival suppliers' prices**
10. accept one quote twice, creating two orders (race)

**Second pass** (audit-driven, each reproduced before fixing):

11. a user with **no company membership** received every RFQ and every order
    (the list filter was skipped when the membership list was empty)
12. one RFQ could be awarded twice by accepting two *different* quotes
13. `PATCH /rfqs/:id/status` accepted any value: an awarded RFQ could be reopened,
    and `awarded` could be set with no order behind it
14. `PATCH /orders/:id/status` accepted any value: `confirmed` → `completed`
15. a blind RFQ hid the supplier's name but leaked `supplier_company_id` and
    `created_by`
16. a recipient saw the full list of invited competitors
17. membership alone was enough: any member could accept a quote or move an order
18. a quote line could reference another RFQ's item

**Third pass** (shipping and delivery, audit-driven):

19. `delivered` could be published through the free-form events endpoint, skipping
    the OTP proof completely
20. `carrier_company_id` was never validated: a nonexistent id gave a 500, and a
    supplier could be registered as the carrier and inherit its rights
21. the delivery OTP was handed to whoever booked the shipment, so a supplier could
    receive the code that proves its own goods arrived
22. a failed OTP wrote a durable `delivery_proofs(verified=0)` row and was not
    audited
23. any party, including the carrier, could present the OTP — it is the recipient's
24. order steps had no actor model: requiring the buyer's owner for every step
    blocked a supplier from fulfilling its own order (a regression introduced while
    fixing an earlier finding)

**Fourth pass** (the Flutter client, audit-driven):

25. the startup gate probed the API before restoring the session, so losing
    connectivity signed a valid user out instead of letting them in
26. "Check again" on the server-probe sheet never issued a request: a spinner that
    ran forever
27. the profile error card had no retry, alone among all screens
28. onboarding hardcoded the company type to `supplier`, and never reversed the
    backend's `installer`/`logistics` mapping when reading data back
29. the client could compare quotes but not accept one — no order could be created
    from the app
30. the account type never reached the signed-in shell, so a carrier was offered
    buyer-only actions

Items 11–24 are covered by `backend/test/isolation.test.js` (28 cases), which
asserts the **database side effect** as well as the HTTP status, and which builds
its own companies per scenario rather than reusing demo accounts.

**Why the first pass missed them:** every fixture created a user that *owns a
company*. A suite can only find what its account shapes can reach. That is now
stated in the report rather than quietly fixed.

**CI covers what the sandbox cannot.** Fixing 25 introduced a regression that
removed the ordinary first-run path; no Flutter SDK exists here, so only the
workflow could catch it — and it did, in the widget tests. That is the case for
keeping `flutter analyze` + `flutter test` in CI rather than trusting a local
brace count.

**Why the third pass caught one of my own bugs:** the second audit asked "can a
supplier move its own order forward?" — a question my end-to-end test never asked,
because it always drove the order from the buyer's side. Two external audits found
eleven defects that 13 green tests did not.

**Scope of that claim:** these are the enumerated cases the suite tests. No
penetration test, fuzzing, DAST, rate-limit test or third-party review was run.
The correct reading is "these specific holes are closed", never "zero
vulnerabilities".

## Known-unfixed items, stated rather than hidden

- Accepting a **foreign** quote returns `403` where the object layer returns `404`.
  The write is blocked and no order exists, but the status is inconsistent.
- `AuthRepository._persist()` does not persist a rotated refresh token.
- Notification deep links only surface the payload; FCM/APNs delivery is not wired.
- The Docker image has never been built by CI, so a Dockerfile defect would be
  found during the first real deploy.
- Branch protection / required reviewers on the `production` environment cannot be
  verified from this sandbox; the owner must confirm them in the GitHub UI.

## Owner actions required before any "ready" claim

1. Provision two managed PostgreSQL instances (staging, production).
2. Create GitHub Environments `staging` and `production`; enable required reviewers
   on `production`.
3. Fill every variable in `docs/10-secrets-and-environments.md` in the correct
   environment — names only ever appear in the repo.
4. Create the Secret Manager secrets and set a concrete `SECRET_VERSION`.
5. Configure Workload Identity Federation and the deploy service account roles.
6. Run **Deploy backend** manually with `environment=staging`.
7. Complete step 5 of `docs/11-runbook.md` — the first real login against staging.
8. Only then discuss production, under a separate authorisation.
