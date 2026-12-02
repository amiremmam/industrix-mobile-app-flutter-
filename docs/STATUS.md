# INDUSTRIX — single status document

> **Current Phase 6 status (supersedes older snapshots below):** in progress on
> `arena/0ea29feb-industrix-mobile-app-flutter`. CI run `46687127201` at
> `e5d3feb` passed all four jobs, including the real Flutter-widget-to-disposable-
> backend product, rating and dispute journeys. See `docs/phases/06-scope.md` for current
> evidence, limitations, and remaining acceptance work. Mandatory snapshot follow-up
> passed SQLite 342/342 runnable tests (2 skipped); CI `46730663670` at `e387397`
> passed all four jobs, including real PostgreSQL and Flutter. The web admin
> dispute workflow has since been repaired and covered by simulated-DOM and HTTP
> tests; CI `46801745431` at `b7657ff` passed all four jobs. Older counts and claims
> below are historical, not the present branch state.

**Last updated:** 2026-11-27 (Phase 5 — conversations; CI of record `46559367244` at `a958f6c`, 4/4)
**Branch of record:** `arena/0ea29feb-industrix-mobile-app-flutter`
**Commit of record:** `7ec6cc3` on the branch
**CI evidence of record:** run **`46556397407`** at `7ec6cc3` — **all four jobs
green** (Backend SQLite + PostgreSQL parity · Backend on a real PostgreSQL 16
service · Docker build/boot/fail-closed · Flutter analyze + tests + APK).
**Local test evidence:** `npm test` **310/310**, `npm run test:pg` **192/192**
(real PostgreSQL 16.16),
`npm audit --audit-level=high` **0 vulnerabilities**, zero skips.

Every marketplace commit has its own green run:

| Commit | CI run | Jobs |
|---|---|---|
| `ded617e` | `46337133383` | 4/4 |
| `5d56618` | `46338830007` | 4/4 |
| `6b04352` | `46350536571` | 4/4 |
| `3258fc6` | `46370446519` | cancelled — superseded minutes later by `09c4864`; its tree was green in that run |
| `09c4864` | `46370559336` | 4/4 |
| `e99ef58` | `46401687527` | 4/4 |
| `7fb920d` | `46406899161` | 4/4 |
| `7fb920d` | *none — fixed in `aef8798`* | red: `limits.test.js` failed on a docs-only commit; see below |
| `9c2d5cf` | `46411831999` | 4/4 |
| `123e25e` | `46424321030` | 4/4 (rollback test genuinely executed — full history) |
| `4da5a30` | `46454782946` | red: Flutter analyze, unused helper in my new contract test |
| `f997d94` | `46455524126` | 4/4 — Flutter job green including the new contract tests |
| `d6b3050` | `46498826289` | red: Flutter analyze (a nullable set literal in my new sheet) **and** backend red — see the intermittent-failure note below |
| `fd5a8ca` | `46502913088` | Flutter 4/4 green; backend red *reproducibly*, which is how the real cause was found |
| `b3c1025` | `46504240506` | red — but this run is the one that made the backend failure legible |
| `ffade52` | `46504970359` | red: the same failure, in a *different* file — evidence of interference, not logic |
| `7d51046` | `46505999757` | 4/4 — backend serialised; all four green |
| `54ce349` | `46507425077` | 4/4 — the docs commit, re-verified rather than assumed green |
| `ddc5302` | `46513316522` | red: Flutter (a sheet test asserting Arabic without pinning a locale) |
| `2640183` | `46514254164` | red: same test; the annotation now carried the failing finder |
| `f6777d6` | `46515204435` | red: two sheets' tests, and backend `ECONNRESET` — see below |
| `283a6d6` | `46519245223` | backend 4/4 green; Flutter red at the **APK** step (Gradle download) |
| `eb04a19` | `46520234155` | 4/4 — analyze, 45 tests and the APK all green |
| `fa18f3d` | `46521656807` | 4/4 — the docs commit, verified rather than assumed |
| `bcb806c` | `46548299827` | backend 3/3 green; Flutter red — the widget test tapped below the fold |
| `aa0ac0b` | `46549212312` | 4/4 — the fix, plus CI now emits the full exception block |
| `24697dd` | `46550043506` | 4/4 — the docs commit, verified rather than assumed |
| `5233f52` | `46554126742` | backend 3/3 green; Flutter red — the finance test asserted Arabic wording a bare `MaterialApp` cannot resolve |
| `969254c` | `46554798247` | 4/4 — the fix, plus a localisation lesson re-learned and recorded |
| `c29b2ff` | `46555638393` | 4/4 — the docs commit, verified rather than assumed |
| `7ec6cc3` | `46556397407` | 4/4 — the docs commit, verified rather than assumed |

> **Correction of an earlier entry in this file.** It said CI had not run on the
> marketplace work. That was wrong: the workflows fire on every push and the runs
> above are real. The claim was written from assumption instead of a `gh run list`,
> which is exactly the failure mode this document exists to prevent. The numbers in
> the table are from the GitHub API, not from a local shell.

The CI also enforces what a local run cannot: `REQUIRE_ROLLBACK_TEST=1` with
`fetch-depth: 0`, so the previous-release compatibility test cannot silently skip;
a restore drill (dump → restore into a new database → verify → serve); and a
concurrency check that a quote can only be accepted once.

Marketplace implementation, phase by phase:

| Commit | Phases | Local evidence |
|---|---|---|
| `af86648` | 1 — Master Product | — |
| `8575ad4` | 2–3 — interest profile, matching engine | 170/170 · 52/52 |
| `ded617e` | 4, 6, 7 + 5 (deadline sweeps) | 195/195 · 77/77 |
| `5d56618` | 8–9 — multi-vendor cart, payments model | 209/209 · 91/91 |
| `6b04352` | 11 — flags, operation limits, notification ops | 224/224 · 106/106 |
| `3258fc6` | 12 — Definition of Done + two money fixes | 226/226 · 108/108 |
| `7fb920d` | anti-harvesting: budgets, keyset paging, anonymised projections | 245/245 · 127/127 |
| `123e25e` | Phase 10: ratings backed by a completed transaction, disputes | 260/260 · 142/142 |

Full verdict per area: **`docs/final-acceptance-report.md`**.
Requirement → test mapping: **`docs/phase-12-test-matrix.md`**.

Honest gaps, stated up front: no browser-driven E2E suite; Phase 10
(ratings/chat/disputes) not implemented; Push and Email have no provider (outbox
rows are `pending_provider`); payments record intent only and never reach
`successful`; the Flutter app was not extended for the new features.

The security findings table below is from the earlier pre-launch review and still
applies: **F-4 remains open and unfixable from this session**; F-5 is now fixed for
the disclosure budgets (the storage is in the database) but still open for the
general HTTP buckets; F-8, F-9 and F-10 remain open and documented.

**A flaky red job, and what it turned out to be.** Run `46407723701` failed
`test/limits.test.js` on a commit that changed only Markdown. Rather than call it
flaky, I installed a real PostgreSQL 16 locally and ran the job's own commands. Two
defects, both mine to fix:

  1. Every Postgres test file shared ONE database while `node --test` ran the files in
     parallel, and four of the eleven re-seed it at import. Commit `73526c96` had
     already fixed this hazard for a single file ("webauth must not inherit the CI
     job's DATABASE_URL") and the class was left latent for the next file. Each file
     now gets its own database (`test/pg-isolate.js`). My first version of that helper
     set `PG_URL` as well as `DATABASE_URL` and pinned files that deliberately wanted
     SQLite onto an unseeded Postgres — 71 pass / 56 fail. That regression is mine and
     is recorded here rather than quietly re-run away.
  2. The failure moved to a different test between runs, which points at load: eleven
     seeded databases on a two-vCPU runner. The suite now runs serially — measured at
     no wall-clock cost (52s serial against 41-51s parallel), because each file pays a
     full seed either way.

   Both are stated as what they are: `aef8798` removes a defect visible in the code,
   `9c2d5cf` removes contention and is not a proven cure for a failure I could not
   reproduce locally in any configuration. The honest test is the next run: it was
   green at `9c2d5cf` (4/4), and the step now prints the whole TAP failure block
   instead of only the test's name, so a recurrence is diagnosable from the check run.

**Phase 0 (gates) — done, and what it already caught.** The contract harness enumerates
the live Express routers (`src/meta.js`), generates `mobile/lib/core/api/generated_paths.dart`,
and captures real backend payloads into `mobile/test/fixtures/`; three tests fail if any
of them drifts. Six roadmap flags default to **off**, five permissions exist as expand-only
rows (migration 014), and a migration from 014 onward must be named by a file in
`docs/phases/` or the suite fails. Building it found five defects, four of them mine —
including a `package.json` that never ran the new test file (the totals stayed at 260,
which is what exposed it) and a CI Flutter failure from an unused helper. All recorded in
`docs/phases/00-scope.md`.

**Phase 10 (ratings and disputes) — the defect and what enforces the rule.** `reviews`
had no order link, so a rating could not be tied to a completed transaction; it is now
`order_ratings`, keyed to a `completed_orders` certificate by foreign key. `reviews`
itself is **not dropped** — the rollback guard in `test/migrations.rollback.test.js`
forbids DROP TABLE in a migration, correctly, so 013 is expand-only and the dead table
is marked retired and asserted inert. Two earlier designs were discarded after being
run rather than reasoned about: a trigger (SQLite-only — `BEGIN … END` is not valid
PostgreSQL) and a composite key over the *current* status, which **accepted a rating
on a confirmed order** because 'confirmed' matched 'confirmed'. Details in
`backend/db/migrations/013_ratings_disputes.sql`. Chat/messaging is **not** implemented
(the `conversations`/`messages` tables remain unreferenced); disputes are, with an
evidence list and an append-only event trail.

**Anti-harvesting (requested after the marketplace work).** The public catalogue is
budgeted per viewer per hour, charged in rows, with the counters in the database so
they survive an instance change; deep offset pagination is refused past a ceiling and
replaced by `after_id`; and public projections are whitelists, so a company row
carries no commercial register, tax id, address or contact, and an offer carries an
availability bucket instead of an exact stock figure. Mechanism, limits and the
operator view are in `docs/final-acceptance-report.md` §7b. It raises the cost of
harvesting; it does not make a public catalogue private, and it is not a legal
privacy claim.

**Pre-launch security review — findings fixed on 2026-11-28 (8th pass).**

| # | Finding | Status |
|---|---|---|
| F-1 | No RLS; Supabase exposes `public` to `anon`/`authenticated` by default | **artefact ready, owner must apply** — `backend/db/hardening/supabase-lockdown.sql` + `backend/scripts/harden-supabase.js` (probes the live REST API with the public anon key and exits non-zero if anything is readable) |
| F-2 | CSP blocked the Firebase Web SDK → web/admin sign-in dead in production | **fixed** — `app.js` CSP + `web/app.js` inline handlers; pinned by `backend/test/csp.test.js` |
| F-3 | `.env` was absent from `.gitignore` | **fixed** — `.env`, `.env.*`, `*.env`, per-app paths; `!.env.example` kept |
| F-4 | `refs/pull/1/head` still serves the old `industrix.db` | **open, not fixable from this session** |
| F-6 | `POST /devices` moved a push token to any caller | **fixed** — 409 unless the caller owns it or the owner released it |
| F-7 | A failed audit write was swallowed by `console.error` | **fixed** — `audit.write_failed` structured log line |
| F-5 | per-process rate-limit store (the express-rate-limit buckets) | **partly fixed** — the *disclosure* budgets (catalogue/company harvesting) are persisted in `disclosure_budgets` and survive a cold start or an instance change, pinned by `test/disclosure.test.js`. The general HTTP buckets in `app.js` are still in-memory per process |
| F-8, F-9, F-10 | OTP has no attempt counter, 4 major versions behind, LIKE full scans | **open** (documented) |

RLS deliberately does **not** live in a migration: the runner executes every file
against SQLite and PGlite in CI, where the `anon` role does not exist, so a
migration would fail every run. `backend/test/hardening.test.js` enforces that the
lockdown file keeps covering the schema instead.
**History was rewritten on 2026-11-28** to purge `industrix.db` from every commit
(`git-filter-repo`). **All commits before this line have different hashes**; the
CI runs named later in this file refer to the old ids — the run above supersedes them.
**Repository visibility:** public since 2026-11-28 (free Actions minutes).

**What the purge achieved, verified against the server:**

| Ref | Contains the file |
|---|---|
| `refs/heads/main` | **0 commits** |
| `refs/heads/arena/0ea29feb-…` | **0 commits** |
| the three `apk-*` tags | **0 commits** (force-pushed to the rewritten objects) |
| `refs/pull/1/head` | **112 commits** — still reachable (see below) |

**One leak remains and cannot be closed from this session.** GitHub keeps
`refs/pull/1/head` pinned to the pre-rewrite commit, refuses to let anyone delete
a hidden pull ref (`deny updating a hidden ref`), and PR #1 is already closed.
Fetching that ref still yields the original 270,336-byte database by blob hash.
Closing the gap requires the owner either to **delete PR #1** (removes only the
discussion; GitHub may retain the ref) or to **delete and re-create the
repository**. Neither is something this session can or should do unilaterally.

**Risk assessment of the leaked file:** it holds four fabricated companies
(sequential placeholder registry numbers, `0100000000x` phones, `@demo.com`
addresses), seven demo products and six accounts with identical unsalted SHA-256
hashes. No real customer data, no credentials to any system.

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
| Backend API (`/api/v1`) | **passed CI** — 133 tests on SQLite (118 before the fifth pass) | `Backend (SQLite + PostgreSQL parity)` |
| PostgreSQL portability | **passed CI** — 37 tests on a real PG 16.4 server, run twice against one database; 42/42 on PGlite locally | `Backend on a real PostgreSQL 16 service` |
| Migrations | **passed CI** — apply to empty DB, then `0 applied, 6 skipped` | same job, step 7 |
| Seed | **passed CI** — re-runnable, imports 0 nodes on second run | same job, step 8 |
| Data durability | **passed CI** — survives a backend restart, read back over HTTP | same job, step 10 |
| Double-accept race | **passed CI** — 8 concurrent accepts → 1 order + 7 × 409 | same job, step 11 |
| Authorisation / isolation | **passed CI** — 34 cases (28 before the fifth pass), per-object, DB side effects asserted | `backend/test/isolation.test.js` |
| Production config guards | **passed CI** — refuses insecure config at boot, incl. storage driver | `backend/test/config.test.js` |
| Dependency audit | **passed CI** — `npm audit --audit-level=high` | backend job |
| Flutter analyze + tests | **passed CI** — 10 widget tests + 3 new unit tests, analyze clean | `Flutter (analyze + tests + dev APK)` |
| Flutter installable artifact | **passed CI** — *dev-flavor APK, debug-signed* | artifact `app-dev-debug.apk` |
| Signed release AAB | **code exists** — manual workflow, never produced | `release-android.yml` |
| Docker image | **passed CI** — built, booted, non-root, and proven fail-closed on every push | `Docker image (build, boot, fail-closed)` |
| Restore drill | **passed CI** — dump → restore → 59 tables compared → app serves from the restored copy | `postgres` job, *Restore drill* step |
| Rollback safety | **passed CI** — previous release boots and serves on today's schema | `backend/test/migrations.rollback.test.js` |
| Rate limiting | **passed locally + CI** — 429 behaviour, forged header rejected, one-hop trust asserted | `backend/test/limits.test.js` |
| Latency baseline | **passed locally** — p50/p95 measured on SQLite and PostgreSQL; **not a capacity figure** | `docs/12-performance-baseline.md` |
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

**Forty-one defects** were found and fixed — ten in the first pass, seven more
after an external read-only audit of `f54a3bb`, six more from a second audit aimed
at shipping and delivery, six more from a third audit of the Flutter client, and
eight more from a fourth audit aimed at authentication and data exposure.
Every claim in all four audits was reproduced before being accepted — and the
earlier "29" in this file was itself an off-by-one: the list already ran to item 30.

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

**Fifth pass** (authentication, company data, file linking, seed, session rotation
— from a fourth external audit. That audit said the fixes were "in a working copy
only, not uploaded"; nothing had been merged here, so every finding was live in
this repo and is now genuinely closed here):

31. `POST /auth/register` took `role` as a free string: anyone could self-register
    as `super_admin` and read `/admin/audit` and `/users` (demonstrated: `201`,
    then `200` on both)
32. `GET /companies/:id` required no authentication and returned every member's
    email; the list leaked `tax_id` and `commercial_reg`
33. an upload could be linked to any `entity_kind`/`entity_id` from the request
    body, including a company the uploader does not belong to
34. `db/seed.js` had no environment guard: it started against any database and
    only stopped when the host failed to resolve
35. refresh-token rotation read the row and then revoked it, leaving a race in
    which concurrent refreshes could all succeed
36. the Flutter `AuthSession` never captured `refreshToken`, so the client could
    never renew a session — every login died at the 15-minute access-token expiry
37. demo credentials were printed in the web hint and pre-filled in the admin
    login form

**Sixth pass** (the OTP hash, found while closing a known-unfixed item):

38. every shipment read used `SELECT *` / `SELECT s.*` and returned `otp_hash`.
    A six-digit OTP under unsalted sha256 is recoverable by brute force in well
    under a second, so this was equivalent to publishing the delivery code. Fixed
    with `projectShipment()` on all six read paths; the test that proves it fails
    against the previous code.

**Seventh pass** — three defects found by CI the moment it ran again after the
repository was published. All three were mine, introduced in the work above, and
none could be seen without a real CI run (`flutter analyze` and the PostgreSQL
job do not exist in this sandbox):

39. `nextStatus` was declared `static` on the private `_ShipmentActionsSheetState`
    class, so `ShipmentActionsSheet.nextStatus` did not exist — three
    `undefined_method` errors in both the app and its test
40. the carrier directory was fetched with `TradingRepository.companies()`, which
    does not exist; `companies()` lives on `CatalogRepository`
41. untracking `industrix.db` silently removed the 654 taxonomy nodes and 271
    brands that `db/seed.js` imported from it, so **every fresh clone and every
    CI run lost its catalogue** (`expected >=15 taxonomy nodes, got 0`). Fixed by
    committing `backend/db/legacy-fixture.db` (112 KB, three tables, no users, no
    hashes, no company contacts) with the full local database still preferred
    when present.

A fourth failure was a test defect, not a product defect: `webauth.test.js` set
`DATABASE_PATH` but never deleted `DATABASE_URL`, so under CI it ran against the
shared seeded PostgreSQL database instead of its own fixture.

Items 11–24 are covered by `backend/test/isolation.test.js` (now 34 cases), which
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
- **The OTP proof endpoint has no dedicated rate-limit bucket** (it shares the
  600/min general budget). Changing auth limits is a product decision, so it is
  recorded rather than silently tightened — `docs/12-performance-baseline.md` §12.2.
- **Web and admin production sign-in: code exists, unproven.** `AUTH_MODE=firebase`
  is mandatory and refuses the password endpoints with `400` (verified against a
  real production-mode server). Both clients now load one shared bridge,
  `web/firebase-auth.js`, which signs in with the Firebase Web SDK and exchanges
  the ID token at `/api/v1/auth/firebase`; with no public web config they say so
  explicitly instead of failing obscurely. **Not proven:** a real Firebase project
  accepting the sign-in — that needs the owner's web config.
  Deliberately **not** "fixed" by relaxing `AUTH_MODE`.
- `filePath()` returns a local disk path; it is not a signed, expiring URL.
- Web and admin keep tokens in `localStorage`; rate limiting is per instance, not
  shared. Both are design changes, not patches, and are **unproven rather than
  fixed**.
- `industrix.db` remains tracked in Git pending a decision by its data owner.
- Notification deep links only surface the payload; FCM/APNs delivery is not wired.
- The Docker image has never been built by CI, so a Dockerfile defect would be
  found during the first real deploy.
- Branch protection / required reviewers on the `production` environment cannot be
  verified from this sandbox; the owner must confirm them in the GitHub UI.

## Phase 5 — conversations linked to an entity

**Scope:** `docs/phases/05-scope.md` · **Migration:** `020_conversations.sql` ·
**Engine:** `backend/src/comms.js` · **Gate:** existing flag `comms.threads` (default OFF).

### The plan had to change, and that is the finding

The scope promised to extend `conversations` (005) rather than introduce a second
messaging table — two live sources of truth is how a schema rots. **It is impossible.**
The table carries `UNIQUE(company_a_id, company_b_id)` as a *table constraint*: SQLite
will not drop it, the portability rule forbids the rebuild, and the constraint makes the
phase's own invariant **unsatisfiable** — two suppliers on one RFQ need two threads, and it
rejects the second.

So the old pair-keyed tables are **retired in the database** (`conversations_retired`),
the way 013 retired `reviews`, and `threads` / `thread_members` / `thread_messages` are the
only live ones. One source of truth, named in the database rather than in a commit message.

### Membership is derived, and that is the whole security model

There is no route that takes a participant and no `members` field in any body. Every read
resolves "is this caller a party to this entity?" first; an outsider gets **404**, not 403,
because whether a private thread exists is itself information. A hub operator is a party
only if a receipt proves it handled *that* shipment.

Five mutations of the access control were tried — dropping the membership check on read, on
send, treating any caller as the buyer, accepting any company as counterparty, and
un-sorting the pair key — **five caught, each by its own criterion**.

### Defects the work surfaced

| # | Defect | Consequence |
|---|---|---|
| 1 | unread counted by `created_at >` | one-second resolution: a message in the same second was never counted, so badges read 0 |
| 2 | the open path stamped `last_read_at` at creation | the first message in a new thread was unread for nobody |
| 3 | a test measured unread through the endpoint that **clears** it | asserted against state the request had just destroyed |

Unread is now by message **id**, and is measured through the LIST, which must not mark
anything read — a second list call proves it does not.

### Evidence

- `backend/test/comms.test.js` — 9 tests, including criterion 6 built on a **real** hub
  receipt through Phase 2's endpoints.
- SQLite **319/319**, real PostgreSQL 16.16 **201/201**, zero skips.
- Mobile: captured fixture (unread 2 then 0), contract test, and a widget test requiring a
  `2` badge and the **absence** of a `0` badge; 165 keys per locale, symmetric; 131 paths.

## Phase 4 — financial architecture, deliberately not activated

**Scope:** `docs/phases/04-scope.md` · **Migrations:** `018_financial_architecture.sql`,
`019_financial_obligations.sql` · **Engine:** `backend/src/finance.js` · **Gate:** the
existing flag `finance.settlement` (default OFF) · **New permission:**
`finance.manage`, granted to no company role.

### The governing rule, and why it is negative

`commission_policies` ships **empty**. A calculation with no matching policy raises
`commission_not_configured` — the same shape as `payment_not_configured` — and records
the absence on the obligation. It does not treat the rate as 0%.

A 0% that nobody set is indistinguishable from a computed answer, which is exactly the
class of defect this whole engagement has been finding: a number that looks like
knowledge. The supplier's obligation is still recorded at its **full net**, because
nothing was deducted and recording 0 there would be a false statement about money.

### What "released" means, stated once

`pending → calculated → released → completed`, plus `withheld` from `calculated`,
reversible only back to `calculated` and only with a reason. **`released` means
recorded as owed.** The word "paid" does not appear in `src/finance.js`, and a test
scans the entire test tree to make sure no test claims otherwise.

### Criterion 5 checks the checks

The assertion "no test asserts a successful card charge" is a scan, and a scan that has
never failed is indistinguishable from a scan that cannot. So there is a companion test
that feeds it four real violations and four true negatives. It caught a violation
immediately — **in this phase's own criterion-3 test**, which had made a payment
`successful` with a direct `UPDATE` to exercise the refund arithmetic. The arithmetic
was extracted into a pure function instead, and the fabricated payment deleted.

### Defects the work surfaced

| # | Defect | Consequence if unshipped |
|---|---|---|
| 1 | `order_items` has no product link; the category chain runs through the quote, and **cart checkout sets no `quote_id`** | a category-scoped rate would silently never apply to any order a customer actually places |
| 2 | `payment_settlements` has no `master_order_id`; settlement events read it | every withholding/release decision was written with a NULL order and vanished from the trail |
| 3 | the `finance` router was mounted but **absent from `meta.ROUTE_MODULES`** | eight endpoints invisible to `/meta/routes` and to the generated mobile list; nothing failed |
| 4 | two `before()` hooks in one test file | every test ran against an `undefined` base URL |

Defect 3 is the instructive one. The route table is hand-maintained, so a new router is
invisible by default and *no test noticed* — a route the table does not know about does
not exist as far as generation is concerned. A test now requires `src/app.js` and
`ROUTE_MODULES` to agree in both directions.

### Evidence

- `backend/test/finance.test.js` — 13 tests: criteria 1–7, the flag-off refusal, the
  permission separation (staff has `finance.view`, not `finance.manage`), and the
  self-proving scan.
- **Seven mutations, seven caught** — after a first round left two survivors (the
  category-scope walk, and a currency mismatch check) which the suite could not see.
- SQLite **310/310**, real PostgreSQL 16.16 **192/192**, zero skips,
  `npm audit` **0 vulnerabilities**.
- Mobile: `finance_obligations.json` captured from a **real completed order**, read by a
  contract test; a widget test asserts an unset commission renders as "not set" and
  **never as 0.00**; 154 translation keys per locale, symmetric; 126 generated paths.

### Not built, deliberately

- No gateway client, no charge, no live money. `payment_disputes` gained a column and is
  still written by nothing — stated, not implied.

## Phase 3 — RFQ depth (clarifications, versions, negotiation history)

**Scope:** `docs/phases/03-scope.md` · **Migration:** `017_rfq_depth.sql` ·
**Engine:** `backend/src/negotiation.js` · **Gate:** existing flag `rfq.negotiation`
(no new flag, no new permission).

The phase was not "add three tables". `quotes.status` already declared `withdrawn` and
`rejected`, and RFQ already declared `closed`; **no endpoint reached any of them**. A
declared state with no transition into it is not a feature waiting for a UI — it is a
claim the code does not keep. And once a supplier can revise a price, "what did they
offer on Tuesday?" becomes unanswerable unless the answer is written down at the time.

### The two rules that carry the weight

1. **A scoped clarification is invisible, not merely unlisted.** A question like "can
   you do 500 at 190?" hands a competitor's price to anyone who can read it, so the
   addressee *is* the visibility (there is no separate `visibility` column that could
   disagree with it). A competitor gets **404, not 403**: whether a private negotiation
   exists is itself information.
2. **A version is a snapshot, never a join.** `quote_lines` are replaced on revision, so
   a foreign key into them would point at the *current* lines and silently rewrite
   history — exactly the failure the table exists to prevent. The snapshot is JSON
   captured at write time, and the test re-reads older versions after a later revision
   and compares them **as strings**.

### Defects the work surfaced

| # | Defect | How it was caught |
|---|---|---|
| 1 | The six new routes were gated with `requireFeature` — an *account type* check, not the phase switch — so the phase would have shipped **on** | writing the flag-off test |
| 2 | `GET /quotes/:id/versions` omitted the head, making "version 2 of 2" unanswerable | reading criterion 2 against the response |
| 3 | The head version could carry `totals: null` — the one version a buyer would act on, with no price on it | inspecting the captured fixture |
| 4 | The **fixture capture silently produced an empty fixture** on failure (guessed payload fields) and the run went green | the generated file itself |

Defect 4 is the one worth remembering. A capture helper that returns an empty envelope
on error does what every empty fixture does: passes, pins nothing, and hides the
rejection. Every step in `gen-mobile-fixtures.js` now throws on a non-201 and the
capture refuses to finish with fewer than two versions.

### Two defects in the test apparatus, found the hard way

1. **The widget test tapped a button below the fold.** The RFQ detail sheet is 0.75
   height and its content is taller than the 800×600 test window, so `tap` on the
   history button warned and then hit whatever *was* at that offset. The sheet never
   opened and the failure read `Found 0 widgets of type "CircleAvatar"` — a message
   that points at the versions list when the real problem is the tap. Fixed with
   `ensureVisible` first.
2. **CI could not describe its own failure.** The Flutter step emitted only the
   first/last five lines matching `Expected:|Actual:`, so the real failure arrived as
   an `Expected: exactly one matching candidate` with **no finder and no widget tree**.
   Artifact downloads from the blob host were unreachable from this environment, so
   there was nothing to fall back on. The step now emits the full first exception block
   (45 lines) as annotations. Worth stating plainly: the log was diagnosable only after
   fixing the log.

### Evidence

- `backend/test/rfq-depth.test.js` — 7 tests, criterion 7 (regression) written **first**
  and green before the engine existed. 4 mutations tried against the engine
  (clarification leak, snapshot-after-mutate, no version CAS, close leaving dangling
  quotes) — **4 caught, each by its own test**.
- SQLite **297/297**, real PostgreSQL 16.16 **179/179**, zero skips.
- Mobile: `rfq_negotiation.json` is a **captured** fixture (post → quote → clarify →
  answer → revise), read by a contract test and by a widget test for the sheet; 135
  translation keys per locale, symmetric; 118 generated API paths.

### Not built, deliberately

- **No counter-offer object.** A buyer replying with a number is a different
  negotiation model (offer/counter-offer rounds).
- **No fees/escrow on a revised price** — OD-01 and OD-03 are open decisions.
- **`rfq_participants` is written by nothing yet.** It exists for service RFQs answered
  by an installer who is not a supplier. Saying so is better than implying it is in use.

## Phase 2 — hub consolidation

The chain, not a stock table: receive → inspect → store → track → consolidate →
dispatch → final proof. Tables in `016_hub_consolidation.sql`, rules in `src/hubs.js`,
HTTP in `src/routes/hubs.js`, gated by the existing `hub.operate` permission and the
existing `hub.consolidation` flag — no new permission, no new flag.

**The invariant:** `lot.quantity_on_hand == SUM(hub_stock_movements.quantity_delta)`.
The column is a cache; the append-only ledger is the truth; `reconcileLot()` recomputes
it and the stock endpoint returns `ledger_consistent` per lot, so a drift is visible
rather than silently wrong.

`shipments` gained `parent_shipment_id`, `leg_number` and `hub_id` by `ADD COLUMN` only,
so a hub movement is two legs of one shipment. The direct-shipment regression was
written before any hub code and still passes.

### Defects the acceptance tests found (fixed in the engine, not the test)

1. **The outbound leg had no OTP**, so the final delivery could never be signed for.
2. **Hub legs were invisible to the companies whose goods they carried.**
   `assertShipmentParty` and the proof rule resolved parties from `order_id`, which is
   NULL by design on a consolidated leg (one vehicle, several buyers). Buyers could
   neither see the shipment nor confirm it. Both rules now resolve consignees from the
   consolidation lines.
3. **Dispatch was legal only from `ready`**, a state no endpoint could reach: a state
   machine with no exit.
4. **Dispatching stranded the reservation** — the first version failed every dispatch
   with "on hand 3, reserved 3" because taking stock did not release what it consumed.

### The intermittent backend failure, solved

For two phases a backend run would fail about half the time with the useless message
`fetch failed`. It is now understood and fixed: `phase0.test.js` regenerates the mobile
fixtures with `execFileSync`, which blocks the process — and that process is also the
HTTP server the other tests talk to. Blocking it for ~4s starves both sides' keep-alive
timers, and on resume the server closes the socket the client has just used
(`ECONNRESET`). Two earlier attempts treated the symptom (a login retry, a bind-address
change); the retry is kept only as a loud last resort. The generator is now awaited.

Reproduced at ~50% before the fix (3 failures in 6 runs), then 6/6 and three full-suite
runs clean after it.

### Two mobile defects the failing tests exposed

- `svc_$status` was used for shipment statuses, but `svc_*` is the service-order
  vocabulary and has no `in_transit` — an Arabic user would have seen a raw English key.
- That vocabulary was itself incomplete: `booked`, `delivered` and `cancelled` had no
  translation in either locale, so every shipment in those states leaked a key. ar/en
  are now symmetric at 113 keys, checked mechanically.

### Not built, deliberately

The hub **operator** screens (receiving, inspection, consolidation) are not in the app.
The buyer's journey view is. A screen for a demo account that cannot use it would be UI
claiming a capability that is not wired, which the standing constraints forbid.

## Phase 1 — service orders with independent providers

The defect closed: `include_installation` was priced into `services_total` and
therefore `grand_total`, and **nothing was written**. A buyer paid for an
installation that had no record, no owner and no state. It was the one place in this
codebase where revenue is collected against nothing.

Implementation: `015_service_orders.sql` (capability profiles, requests, offers,
assignments, two order tables, an event trail), `src/services.js` (eligibility and the
two state machines), `src/routes/services.js`, a checkout hook that writes the missing
record inside the sale's transaction, and a cancel cascade so cancelling a sale stops
the work it funded.

**The compliance baseline was written first**: a cart *without* installation must
total byte-identically (1000 net + 300 services = 1300). Four mutations were then
applied to confirm the tests actually bite — removing the checkout hook, removing the
eligibility check, allowing state skips, and inventing a warranty default. The
eligibility mutation initially **survived**, which exposed a genuine gap: awarding work
to an ineligible provider was untested. The gap was closed; the mutation was not
explained away. A fifth (accidental) mutation broke syntax and failed all 8 tests,
which is a weaker signal than a targeted one and is recorded as a defective experiment,
not a success.

OD-09 is honoured rather than filled in: `tech_receipt -> warranty` is refused with
`warranty_not_configured` until an operator sets `service_warranty_days`. The seed
leaves the key absent on purpose; a seeded default would be this project inventing a
guarantee period.

### What this phase fixed in the test system itself

Three defects in my own harness, each found by a failure it caused:

1. **A backend test failure was invisible from outside the runner.** The job ran
   `npm test` bare, so the check-run said only "exit code 1" and the full log lives on
   blob storage that is not reachable from every environment. `b3c1025` added an
   annotator; `ffade52` fixed the annotator itself, whose first version printed
   `not ok N - name` without the reason — useless for a failing `before()` hook.
2. **The suite was non-deterministically red.** On identical code CI failed all of
   `e2e.live.test.js` (a `before()` hook timing out after 25s), then later failed
   `phase0.test.js` with `fetch failed`. Files run in parallel processes and share the
   machine, not just the database. Serialising (`7d51046`) took the run from
   intermittent to green; measured cost in wall time: none (104s either way).
3. **One unexplained local failure.** A single SQLite run early in the phase reported
   1 failure in a log that was overwritten; it did not reproduce in 13 subsequent runs
   (8 of them a dedicated repeat loop) and CI has been green since the serialisation.
   Recorded as unexplained rather than claimed as fixed.

## Owner actions required before any "ready" claim

0. ~~Restore GitHub Actions billing.~~ **Resolved by making the repository public**
   (free minutes). CI ran again and immediately found three defects — see the
   seventh pass below. Still the owner's call: whether to rewrite history to
   remove `industrix.db` from earlier commits.
1. Decide what happens to the tracked `industrix.db` (owner, history cleaning,
   `gitignore`) and who signs in to web/admin before `AUTH_MODE=firebase` is live.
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
