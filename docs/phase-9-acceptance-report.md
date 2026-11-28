# Phase 9 — Acceptance report

**Date:** 2026-11-27
**Branch:** `arena/0ea29feb-industrix-mobile-app-flutter`
**Verdict:** **Phase not accepted — security or isolation gap remains.**

That verdict is deliberate and literal. Phase 9 is the security phase, and this
run **found seven real object-level authorisation holes** in the trading cycle.
They are fixed and covered by a permanent test, which is why the phase is close —
but a phase that is still missing the per-environment and device evidence listed
at the bottom cannot be called accepted. The phrase above is the required
wording, and it stays until those items are closed.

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

`backend/test/isolation.test.js` — 13 tests. It builds **its own** users and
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

Result: **13/13 on SQLite and 13/13 on real PostgreSQL 19.**

## 9.3 Test, audit and analysis status

| Check | Status | Evidence |
|---|---|---|
| Backend suite | **passed locally** | `cd backend && rm -rf data && npm run migrate && npm run seed && npm test` → **103 pass / 0 fail** |
| Backend on real PostgreSQL | **passed locally** | `DATABASE_URL=… npm run test:pg` → 22/22 |
| Backend suite in CI | **passed CI** | `Backend (SQLite + PostgreSQL parity)` and `Backend on a real PostgreSQL 16 service` |
| Dependency audit | **passed CI** | `npm audit --audit-level=high` |
| Flutter analyze + tests | **passed CI** | `Flutter (analyze + tests + dev APK)` |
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
   - `AuthRepository._persist()` does not persist a rotated refresh token.
   - Notification deep links only surface the payload.

> **Phase not accepted — security or isolation gap remains.**
>
> The identified gaps are closed and regression-tested, but the phase cannot be
> called accepted while the per-environment and device evidence has not been
> produced. Overstating this phase would be the single most damaging thing this
> report could do.
