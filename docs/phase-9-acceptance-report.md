# Phase 9 — Acceptance report

**Date:** 2026-11-27
**Branch:** `arena/0ea29feb-industrix-mobile-app-flutter`
**Verdict:** **Phase not accepted — security or isolation gap remains.**

That verdict is deliberate and literal. Phase 9 is the security phase, and this
run **found twenty-three real defects** in the trading cycle — ten in the first
pass, seven more after an external audit of `f54a3bb` challenged the first report,
six more from a second external audit aimed at shipping and delivery, and six more
from a third audit of the Flutter client. All are fixed and covered by permanent tests, which
is why the phase is close — but a phase that is still missing the per-environment
and device evidence listed at the bottom cannot be called accepted. The phrase
above is the required wording, and it stays until those items are closed.

The second pass matters as a lesson: the first pass built every fixture as a user
that *owns a company*, so it could never see what a user with no membership was
shown. A test suite is only as strong as the shapes of account it creates.

Status labels: **code exists** / **passed locally** / **passed CI** / **tested on
live Staging** / **tested on real production device** / **pending owner resource**.

---

## 9.1 What was broken, and what it means

Before this run, any active authenticated account could, using only its own
token:

| # | Endpoint | What an outsider could do | Fixed |
|---|---|---|---|
| 1 | `GET /rfqs/:id` | read any RFQ with its items, recipients and **every supplier's quote** | yes |
| 2 | `GET /rfqs/:id/compare` | read the full bid comparison of a rival's negotiation | yes |
| 3 | `POST /rfqs/:id/quotes` | submit a quote on an RFQ it was never addressed on | yes |
| 4 | `GET /orders/:id` | read any order, its line items, history and shipments | yes |
| 5 | `PATCH /orders/:id/status` | move any order in the system to `delivered` | yes |
| 6 | `POST /orders/:id/shipments` | attach a carrier to anyone's order | yes |
| 7 | `POST /shipments/:id/events`, `/proof` | advance or complete anyone's delivery, writing `delivery_proofs` rows | yes |
| 8 | `GET /shipments` | list every shipment in the system | yes |
| 9 | `GET /rfqs/:id`, `GET /rfqs/:id/compare` | as an **addressed supplier**, read every rival supplier's price and quote lines on the same RFQ | yes |

**Second pass — found by an external audit of `f54a3bb`, all reproduced:**

| # | Defect | Impact |
|---|---|---|
| 10 | `GET /rfqs` and `GET /orders` filtered only `if (!isAdmin && mine.length)` | a user with **no company membership** received the entire table — reproduced: 6 RFQs, 4 orders |
| 11 | accepting two **different** quotes on one RFQ | two orders, one RFQ awarded twice (201/201) |
| 12 | `PATCH /rfqs/:id/status` accepted any enum value | an awarded RFQ could be reopened; `awarded` could be set without an order |
| 13 | `PATCH /orders/:id/status` accepted any enum value | `confirmed` → `completed`, skipping shipment and delivery |
| 14 | blind RFQ hid `supplier_ar` but not `supplier_company_id`/`created_by` | the bidder was re-identifiable from the payload |
| 15 | recipients array returned to a recipient | a supplier learned which competitors were invited |
| 16 | membership, not role, was the only requirement | any member could accept a quote or change an order — spending the company's money |
| 17 | `rfq_item_id` not validated against the RFQ | a quote line could link to another request's item |

**Third pass — shipping and delivery, from a second external audit:**

| # | Defect | Impact |
|---|---|---|
| 18 | `delivered` publishable via the free-form events endpoint | any party, carrier included, could declare a delivery and skip the OTP entirely |
| 19 | `carrier_company_id` never validated | a nonexistent id gave a 500; a *supplier* could be registered as carrier and inherit its read/write rights |
| 20 | the OTP was returned to whoever booked | a supplier could book transport and receive the code proving its own goods arrived |
| 21 | a failed OTP inserted `delivery_proofs(verified=0)` then threw | every wrong guess left a durable row that looked like evidence, unaudited |
| 22 | any party, including the carrier, could present the OTP | the recipient's proof of receipt was not the recipient's |
| 23 | order steps were not attributed to a role | a buyer could not prepare/ship, and a supplier could not run its own fulfilment (a regression introduced while fixing an earlier finding) |

**Fourth pass — the Flutter client, from a third external audit:**

| # | Defect | Impact |
|---|---|---|
| 24 | the startup gate probed the API **before** restoring the session | a user with a valid session who lost connectivity was sent to the sign-in form instead of the app |
| 25 | "Check again" on the server-probe sheet only set a flag | the spinner ran forever and no request was ever made |
| 26 | the profile error card had no retry | `/me` failing was a dead end, unlike every other screen |
| 27 | onboarding hardcoded the company type to `supplier` | a factory that signed up and pressed continue was filed as a supplier; stored types were also not read back (`installer`/`logistics` were never reversed) |
| 28 | the client could compare quotes but not accept one | no order could be created from the app at all |
| 29 | the account type never reached the signed-in shell | a carrier was offered buyer-only actions |

**Fifth pass — authentication and data exposure, from a fourth external audit:**

| # | Defect | Impact |
|---|---|---|
| 30 | `POST /auth/register` accepted `role` as a free string | **anyone could self-register as `super_admin`**; reproduced: `201`, then `GET /admin/audit` and `GET /users` both `200` |
| 31 | `GET /companies/:id` needed no authentication and listed member emails | anonymous read of every member's email; the list also exposed `tax_id`/`commercial_reg` |
| 32 | uploads trusted `entity_kind`/`entity_id` from the request body | a file could be attached to another company's record |
| 33 | `db/seed.js` had no `NODE_ENV` guard | demo rows could be written into any reachable database |
| 34 | session rotation read then revoked | concurrent refreshes of one token could all succeed |
| 35 | Flutter stored only the access token | no client could ever renew; every session died at 15 minutes |
| 36 | demo credentials in the web hint and admin form | a published default login |

The audit that produced this pass stated its fixes were "in a working copy only, no
GitHub upload". No such branch or patch exists here: all seven findings were live
on this branch (except the Flutter model, where the field was absent but the
refresh path had a separate, working store write). Each was reproduced first —
`super_admin` self-registration, anonymous company detail with member emails, and
six concurrent refreshes all returning `200` — then fixed, then re-run.

**One claim was checked and rejected:** the same audit says production web/admin
sign-in is impossible under `AUTH_MODE=firebase`. That is **true and still open**
(see 9.5), and it is *not* one of the seven above, because the honest fix is
Firebase Web SDK integration, not a patch. Relaxing `AUTH_MODE` was rejected.

**The same pass produced a CI-only defect, and it was mine.** The new file-linking
test asserted `COUNT(*) FROM files WHERE original_name = 'att.pdf'` without scoping
it to the rows it had just written. `ci.yml` runs `npm run test:pg` **twice in a
row against one database** to prove order independence, so the second run matched
the first run's row and the PostgreSQL job failed (run `46130956743`) while the
one-shot local run passed. Reproduced deliberately: the committed version fails on
its second run and passes again once that single row is deleted. Fixed by windowing
every count on `MAX(files.id)` and deleting the rows the test creates, so the file
can run any number of times against a shared database. Verified by re-running the
PostgreSQL suite twice against one database (42/42 and 42/42) and again with three
pre-existing `att.pdf` rows planted by an unrelated user (33/33).

This is the second time CI found something the sandbox could not — the first was a
Flutter regression. It is recorded rather than amended because "green locally"
is exactly the claim that keeps turning out to be insufficient.

**Seventh pass — three defects introduced by the work in this report, found only
because CI came back:**

| # | Defect | How it surfaced |
|---|---|---|
| 37 | `nextStatus` was `static` on the private State class, so `ShipmentActionsSheet.nextStatus` did not exist | three `undefined_method` errors in the app and its test |
| 38 | the carrier directory called `TradingRepository.companies()`, which does not exist (`CatalogRepository` owns it) | `undefined_method` in analyze |
| 39 | untracking `industrix.db` removed 654 taxonomy nodes and 271 brands from every fresh clone | `expected >=15 taxonomy nodes, got 0` |

Defect 39 is the instructive one. Removing a tracked database is correct for a
public repository, and the file itself contained only fabricated demo data — but
the **seed imported the catalogue from it**, so the "safe" cleanup quietly
emptied the product taxonomy for anyone cloning. The fix keeps both properties:
`db/legacy-fixture.db` is committed (three tables, 112 KB, no users, no password
hashes, no company contacts) and the full local file is preferred when present.

It is the clearest illustration in this report of why a green local suite is not
enough: every one of these three was compiled and reasoned about here, and all
three needed a real analyzer and a real PostgreSQL job to appear.

Defect 24's fix introduced a regression of its own — the ordinary first-run path
(reachable, no session, show sign-in) was deleted with the duplicated block, so a
new user saw a spinner forever. **CI caught it; the sandbox could not**, because no
Flutter SDK is installed there. It is recorded here rather than quietly amended
because it is the honest answer to "how much does CI actually cover?".

A further defect was a race, not a permission hole: accepting the same quote twice
created **two orders**. It is now a conditional `UPDATE … WHERE status =
'submitted'` claim, so the second attempt gets `409` and writes nothing.

### Why these are not merely "403 vs 404" nits

Items 1–4 are read leaks of commercial data — prices, suppliers, volumes. Items
5–7 are worse: they allow *state* changes on another company's contract. Item 7
additionally wrote a `delivery_proofs` row on every attempt, including failed OTP
attempts, so an outsider could pollute the audit trail of a delivery it was not
part of.

### The design used to fix them

- Authorisation is decided **before** any row detail is returned.
- Checks are **per object**, not per role: `assertRfqVisible`, `assertOrderParty`,
  `assertShipmentParty`, `assertParticipant`.
- A caller that is not a party gets **404**, not 403, so identifiers cannot be
  probed for existence.
- `super_admin` is the single explicit bypass, and it is the audited admin role.
- Rejected writes are asserted to leave **no database row behind**, not just to
  return the right status code.

## 9.2 The isolation matrix

`backend/test/isolation.test.js` — 33 tests. It builds **its own** users and
companies for each scenario through the public API and completes real progressive
onboarding (company → address → business data + uploaded document). It never
reuses `factory@demo.local` or any other shared demo account, because shared
fixtures hide exactly this class of bug: demo company A reading demo company B
looks normal when both are seeded.

| Scenario | Assertion |
|---|---|
| Fixture sanity | every scenario company has a distinct id, all accounts are `@isolation.test` |
| RFQ read | buyer 200, addressed supplier 200, other supplier **404**, other buyer **404**, admin 200; absent from the outsider's list |
| Quote submit | outsider 404 and **no `quotes`/`quote_lines` row**; spoofing another company's id → 403 |
| Closed RFQ | a `closed` RFQ accepts no new quote, no row written |
| Compare | parties 200, outsider 404 |
| Order read/mutate | parties 200, outsiders 404, `orders.status` unchanged, **no `order_status_history` row forged** |
| Double accept | second call 409, still exactly one order; a non-party buyer gets 403 and no order exists |
| Shipments | non-party booking 404 and no row; non-party event 404 and status unchanged; carrier may progress; non-party `proof` 404 and **no `delivery_proofs` row**; list is scoped (outsider 0, carrier 1) |
| Notifications | another user's notification cannot be marked read (the `UPDATE` is scoped, so the row stays unread); never listed to the outsider |
| Admin surfaces | `/admin/stats`, `/admin/audit`, `/users`, `/admin/reports/geo` are 403 for a company and 200 for admin; a company cannot verify itself |
| Anonymous / suspended | all trading lists 401 anonymously; a suspended account's existing token is rejected |
| Bid confidentiality | a supplier sees only its own quote and the bid *count*, never a rival's price (the rival's price is asserted absent from the raw payload); a blind RFQ (`is_blind`) hides supplier identity from the buyer until the award |
| Files | a file uploaded by one company is not readable by another (neither metadata nor bytes) |
| No membership | a registered account that never created a company sees 0 RFQs, 0 orders, 0 shipments *while the tables are demonstrably non-empty* |
| Single award | two different quotes on one RFQ: second accept 409, exactly one order, loser marked `rejected` |
| Intra-company role | a non-owner member can read but gets 403 on accept and on order-status change; no order is created |
| State machine | `confirmed → completed` 409; `closed → open` 409; `awarded` via PATCH 409; the legal path `confirmed → preparing → shipped → delivered → completed` still works and is recorded in history in order |
| Blind identity | on a blind RFQ the buyer sees the price but `supplier_ar`, `supplier_company_id` and `created_by` are all null, and the company id/name are absent from the raw JSON |
| Recipients | the buyer sees both invitees, a recipient sees `[]` |
| Item linkage | a quote line pointing at another RFQ's item is 400 and writes nothing; a genuine item is accepted |
| Carrier validation | a nonexistent carrier id is 400 with no row; a supplier company used as carrier is 400 with no row; a real logistics company is accepted |
| OTP confidentiality | the supplier books the transport and receives **no** `delivery_otp`; the buyer does |
| Delivery proof gate | `delivered` via `/events` is 400 and the status stays `booked`; skipping `booked → out_for_delivery` is 409; the graph must be walked, then only `/proof` completes it |
| OTP attempts | a wrong code is 400, writes **zero** `delivery_proofs` rows and emits one audited `shipment.proof_failed`; success is idempotent (one proof row for two calls) |
| OTP actor | carrier and supplier get 403 on `/proof`; only the receiving company may confirm |
| Order actor matrix | buyer 403 on preparing/shipping; supplier 200 on both, 403 on declaring delivery; buyer 200 on delivered/completed |
| **Self-registration** | `super_admin`, `staff`, `admin`, `moderator` all **400**, and **no user row** is created by any attempt; `supplier` still `201`, gets `roles:["supplier"]`, and is `403` on `/admin/audit` |
| **Company detail** | anonymous **401**; a member sees the record and its member list; a foreign company sees neither `commercial_reg`, `tax_id`, nor `members` (asserted against the raw JSON), and the owner's email is absent |
| **File linking** | linking an upload to another company is **400** *and leaves no `files` row*; an unsupported `entity_kind` is `400`; a company the user belongs to is `201` |
| **Seed guard** | `NODE_ENV=production node db/seed.js` exits **1** and writes **no database file** |
| **Refresh rotation** | six simultaneous refreshes with one token → **exactly one 200, five 401**; the original is dead afterwards |

Result: **33/33 on SQLite and 33/33 on PGlite** (the CI PostgreSQL job runs the same
file against a real server).

Concurrency is asserted in two shapes, because they fail differently: eight
simultaneous accepts of **one** quote (exactly one order), and two **different**
quotes accepted simultaneously (exactly one award, 201 + 409). Both run in the CI
`postgres` job and were reproduced locally against PostgreSQL 19.

## 9.3 Test, audit and analysis status

| Check | Status | Evidence |
|---|---|---|
| Backend suite | **passed locally + passed CI** | `cd backend && rm -rf data && npm run migrate && npm run seed && npm test` → **123 pass / 0 fail**; run `46131853470` |
| Backend on PostgreSQL | **passed locally + passed CI** | 42/42 on PGlite; 42/42 twice on a real PostgreSQL 19 against one database; run `46131853470` covers PG 16.4 |
| Production-mode auth boundary | **passed locally** | a server booted with `NODE_ENV=production AUTH_MODE=firebase` answers `/auth/login` and `/auth/register` with `400` — see 9.5 |
| Backend suite in CI | **passed CI** | `Backend (SQLite + PostgreSQL parity)` and `Backend on a real PostgreSQL 16 service` |
| Dependency audit | **passed CI** | `npm audit --audit-level=high` |
| Flutter analyze + tests | **passed CI** | `Flutter (analyze + tests + dev APK)`, run `46131853470` — includes 3 new unit tests for the refresh-token session model |
| Staging environment test | **pending owner resource** | no deployed staging URL exists |
| iOS build / test | **pending owner resource** | no macOS runner or device |
| Physical Android device | **pending owner resource** | — |

## 9.4 What this is not

**A single automated test suite is not a penetration test.** The matrix above
proves that the specific, enumerated authorisation rules hold. It does not prove
the absence of other vulnerability classes. Nothing in this report should be read
as "zero vulnerabilities":

- No pentest, no fuzzing, no third-party security review has been performed.
- `npm audit` covers npm advisories for **npm dependencies only**; it says nothing
  about the Dart/Flutter dependency tree beyond what `flutter pub` reports, nor
  about Android Gradle dependencies.
- No DAST, no rate-limit or brute-force testing, no TLS configuration review.
- No load, stress or soak testing of any kind.
- No multi-tenant data-volume test; the fixtures are small by design.

## 9.5 Open items blocking acceptance

1. **Staging deployment and a test run against it** — pending owner resource
   (cloud project + secrets).
2. **Real-device run of the Flutter client against staging** — pending owner resource.
3. **iOS build** — pending owner resource.
4. **A scope agreement for an actual penetration test** — owner decision.
5. Known-unfixed, carried over, and listed rather than hidden:
   - Accepting a **foreign** quote answers `403` (from the company check) where the
     rest of the object layer answers `404`. The write is blocked and no order is
     created, but the status code is inconsistent with the no-probing rule.
   - The Flutter order sheet now lists shipments, can confirm a delivery, and the
     RFQ sheet can accept a quote. There is still no screen for **booking** a
     carrier or driving shipment events (picked_up → in_transit → …); those exist
     in the API and repository only.
   - No payment step exists in the client, and none exists in the API either. That
     is an unbuilt feature, not a gap in the client.
   - Shipment events have no per-role attribution: a carrier, buyer or supplier may
     publish any legal event. Restricting *who* may publish *which* event needs a
     product decision, and is left open rather than guessed.
   - There is no `is_blind` visibility rule for the RFQ **author** on historical
     awards; the mask is applied at read time only.
   - **Web and admin production sign-in — code now exists, not yet proven.**
     `AUTH_MODE=firebase` is mandatory and the backend disables password
     endpoints in that mode (verified against a real production-mode server:
     `400` on both). `web/firebase-auth.js` now signs in with the Firebase Web SDK
     and exchanges the ID token at `/api/v1/auth/firebase` — the same path the
     Flutter client uses — and both clients load that one shared file. With no
     public web config present they show an explicit "not configured" message
     rather than an unexplained `400`; the bridge refuses to invent a config, and
     a test asserts no apiKey is hardcoded.
     **Not proven:** that a real Firebase project accepts the sign-in. That needs
     the owner's web config (`web/firebase-config.example.json` documents the
     shape) and a browser. **pending owner resource.**
   - `otp_hash` remains in the `SELECT *` shipment read and is not stripped.
   - `filePath()` returns a local path, not an expiring signed URL.
   - Tokens live in `localStorage` on web/admin; rate limiting is per-instance.
     Both are **unproven, not disproven**, and are architecture changes.
   - `industrix.db` is still tracked in Git; the owner must decide.
   - Notification deep links only surface the payload.

> **Phase not accepted — security or isolation gap remains.**
>
> The identified gaps are closed and regression-tested, but the phase cannot be
> called accepted while the per-environment and device evidence has not been
> produced. Overstating this phase would be the single most damaging thing this
> report could do.
