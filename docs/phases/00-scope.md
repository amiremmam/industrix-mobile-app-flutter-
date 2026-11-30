# Phase 0 — Gates (scope document)

Written **before** the phase's first migration, per mandate 6.

| | |
|---|---|
| Gate feature flags | `contract.tests` (default **on** — it is a build-time guarantee, not a product feature) |
| Backward compatibility | No existing table altered. Two new tables and rows in two existing ones. Every current behaviour is untouched and pinned by the existing 260/260 + 142/142 suites. |

## Tables

| Table | Change |
|---|---|
| `contract_test_status` | **new** — generated at test time, records when the mobile path list was last verified against the live router |
| `permissions` | **rows added** only: `services.provide`, `hub.operate`, `finance.view`, `finance.settle`, `finance.refund`. No schema change, no deletion |
| `role_permissions` | **rows added** only, mapping the new permissions to the roles that should hold them. Existing grants untouched |

## Migration

`db/migrations/014_phase0_gates.sql` — expand-only. No `DROP`, no `TRUNCATE`, no
`RENAME`, no `ALTER COLUMN … TYPE`. Verified by the existing guard in
`test/migrations.rollback.test.js`, which was not modified.

## Endpoints

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/meta/routes` | `authRequired` | The live route table, for the contract harness and for operators |
| GET | `/api/v1/meta/flags` | `authRequired` | Alias surface of the existing `/admin/feature-flags`, for non-admin clients that must know a feature is off (returns keys and effective values only, never `updated_by`) |

No new product endpoint. Both are read-only.

## Permissions added

| Key | Granted to (explicit rows) | Why now |
|---|---|---|
| `services.provide` | `installer`, `freelancer` | Phase 1 gates provider actions on it |
| `hub.operate` | `logistics` | Phase 2 gates hub actions on it |
| `finance.view` | `staff` (read), `super_admin` | Phase 4 |
| `finance.settle` | `super_admin` | Phase 4 — releasing a settlement is not a staff action |
| `finance.refund` | `super_admin` | Phase 4 — a refund moves money out |

`super_admin` also ends up holding every one of these keys, because the seed grants it
every permission (`rolePerms.super_admin = perms.map(...)`). That is pre-existing
behaviour, kept as is: `requirePermission` short-circuits on the role anyway, so the
row is redundant rather than wrong. The test asserts the explicit grants above **plus**
`super_admin`, which is the truthful expectation — my first draft of both this file and
the test claimed the opposite, and the test caught it.

## State transitions

None. P0 adds no entity with a lifecycle.

## Dependent modules

| File | Change |
|---|---|
| `src/meta.js` | **new** — route enumeration and the flag surface |
| `src/routes/meta.js` | **new** — the two endpoints |
| `src/app.js` | mounts the router |
| `src/flags.js` | six new entries in `DEFAULTS`, all default **off** |
| `db/seed.js` | inserts the five permissions and their role grants idempotently |
| `backend/scripts/gen-mobile-paths.js` | **new** — emits `mobile/lib/core/api/generated_paths.dart` |
| `backend/test/contract.test.js` | **new** — liveness + drift |
| `mobile/test/contract_test.dart` | **new** — shape tests against real payloads |
| `backend/test/phase0.test.js` | **new** — flags off, permissions present, scope-doc guard |

## Tests

| Kind | Test |
|---|---|
| End-to-end | generate the path list, boot the app, assert every path is registered |
| Authorization | `/meta/routes` refuses an anonymous caller; a plain user can read flags but `/admin/feature-flags` still refuses them |
| Failure | a path added to the app and removed from `src/routes/` fails the liveness test; a renamed field fails the Dart shape test |
| Regression | the existing 260/260 + 142/142 suites, unchanged |

## Acceptance

1. `npm run gen:mobile-paths` produces a Dart file whose contents match a fresh
   enumeration of the live Express router.
2. Deleting a route from a `src/routes/*.js` file makes `contract.test.js` fail with the
   path named.
3. The six new flags read as **off** and appear in `GET /api/v1/meta/flags`; an unknown
   flag still throws (existing behaviour preserved).
4. The five permissions exist and are granted to the roles named above; a `logistics`
   user gets 403 on a `finance.settle`-gated handler.
5. A migration numbered ≥ 014 without `docs/phases/NN-scope.md` fails the guard test.
6. `flutter test` passes offline.
7. CI run id recorded in `docs/STATUS.md`.

## What building it actually found (recorded, not tidied away)

Four defects, three of them mine:

1. **`src/meta.js` read `API_PREFIX` from config, which does not exist.** It silently
   produced 86 of 103 routes with no error — a quiet wrongness of exactly the kind the
   harness exists to catch. The prefix is now a constant, asserted against `app.js`.
2. **The same module swallowed a module-load failure in a `try/catch`.** A router that
   failed to `require` looked identical to a router with no routes. Load failures are
   now hard errors.
3. **My Dart test assumed `/products` returns `{items: [...]}`.** It returns
   `{data: [...], page, limit, total}`, and `ApiClient.get()` unwraps `data` entirely —
   only `getEnvelope()` keeps the paging metadata. Caught by capturing a real payload
   instead of trusting my reading of the client.
4. **My grant test expected `super_admin` to hold no explicit row for the new keys.**
   The seed grants it every permission, so it holds all five. The data was right and the
   test (and a comment in the migration) were wrong; both were corrected to the truth.

And one process defect that would have hidden the whole phase: **`test/phase0.test.js`
was not added to `package.json`**, so the 13 new tests never ran in the suite that CI
calls. The total stayed at 260 — the number that made it visible. Now 273.

A **fifth** issue was design-level rather than a bug: the first fixture capture was not
deterministic (JWTs carry an expiry, seeded ids differ), so a "fixtures are fresh" test
would have failed every run and been disabled. Values are now normalised while the
structure — the part the Dart test asserts — is preserved byte for byte.

## Known limitation, stated up front

This is a **contract** harness, not a device test. There is no emulator in this
environment: `flutter test` runs the Dart VM. "Works on a phone" is not claimed and is
not claimed by CI either — CI builds a debug APK and runs widget tests.
