# Roadmap v2 — from the current build to the V4 blueprint

**Status: for review. No implementation has started on this revision.**

Target: `INDUSTRIX_Complete_Ecosystem_V4.html` (12 diagram pages).
Revision 2 replaces revision 1 (`6d88f1a`) after a review that imposed ten mandatory
requirements. §7 answers them one by one, including what changed as a result.

Everything below was checked against the repository, not recalled: `grep` over
`backend/src/`, `PRAGMA table_info`, the 103 registered routes, and the 11 endpoints
the mobile app actually calls. Where a claim rests on a design decision rather than on
code, it says so.

---

## 1. Baseline (so "done" is measurable)

| | Value |
|---|---|
| Backend routes on `/api/v1` | 105 registrations over 88 distinct paths (after Phase 0) |
| Tables | 88 |
| Unread tables (no reference in `src/`) | `conversations`, `messages`, `payment_settlements`, `payment_disputes`, `reviews`, `reports` |
| `npm test` (SQLite) | 273 / 273 (after Phase 0) |
| `npm run test:pg` (PostgreSQL 16.16) | 155 / 155 (after Phase 0) |
| CI | run `46428907878`, 4/4 — commit `6d88f1a` |
| Mobile endpoints used | 11 of 88 distinct paths — now *measured*, by the generated list, instead of noticed by hand |
| Mobile client testability | `ApiClient({http.Client? client})` — a mock `http.Client` can be injected, so repository-level tests against real payloads are possible today without new dependencies (`mobile/pubspec.yaml` has only `flutter_test`; CI runs `flutter test` and builds a debug APK) |

---

## 2. Phase 0 — Gates (no product behaviour)

Every requirement in the review is a property of *how* phases are built, not a feature.
If the harness does not exist before the first feature, it will not be added afterwards
— that is the history of this repository (`73526c96` fixed a test hazard for one file
and left it for the next).

**P0-1 · Contract harness (mandate 5).** A generated `mobile/lib/core/api/generated_paths.dart`
listing every backend route, plus two automated tests:
- **liveness** — every path in the generated list is registered on the live Express app
  (drives the app's own route table, so it cannot drift);
- **shape** — Dart fixtures produced by a script that calls the real backend, replayed
  through `MockClient`; a changed response shape fails the Dart test.

Honest limit: this is a contract test, not a device test. There is no emulator in this
environment, so "the app works on a phone" remains unproven by me and stays listed as
such — CI builds the debug APK and runs widget tests, nothing more.

**P0-2 · Permissions that do not exist yet.** New keys, added as rows (no destructive
DDL): `services.provide`, `hub.operate`, `finance.view`, `finance.settle`,
`finance.refund`. Named now because every later phase gates on them.

**P0-3 · Feature flags for each new subsystem**, off by default, following the existing
`feature_flags` pattern: `services.installation`, `services.consultation`, `hub.consolidation`,
`rfq.negotiation`, `finance.settlement`, `comms.threads`. A phase lands dark and is
switched on when its end-to-end test is green — this is how "table exists ≠ done" is
enforced mechanically rather than by promise.

**P0-4 · The per-phase pre-work document (mandate 6).** `docs/phases/NN-scope.md`,
written and committed *before* the phase's first migration, containing: tables touched,
migration file and number, endpoints, permissions, state transitions, dependent
modules, backward-compatibility statement, and the test list. Template included here in
§6. Optional guard: a test that every migration `0NN_*.sql` from 014 onward has a
matching scope doc (001–013 allowlisted as legacy).

**P0 acceptance:** the liveness test fails when I add a route and forget to regenerate;
the shape test fails when I rename a field; each new flag defaults to off; the scope-doc
guard is green for existing migrations.

**P0 risk:** the generated-path artefact is a maintenance step. Mitigation: generate in
CI (`npm run gen:mobile-paths`) and treat the generated file as committed, so a stale
file fails rather than drifts.

---

## 3. Phase 1 — Service orders with independent providers (diagram 04, 05)

### 3.1 Why this is still first, and what changed

Revision 1 put installation first because it is the only place where **money is
collected for an entity that does not exist**: `include_installation` is priced into
`services_total` and `grand_total` (`pricing.js`, `trading.js`), and nothing writes an
installation order. The review did not dispute that; it rejected two things about the
design — that a supplier is the only possible provider, and that the app can wait.

### 3.2 Architecture: providers are their own entity, not a supplier attribute

A provider is a company with a **capability record**, so the supplier-only case is one
row of data, not a structural assumption:

| Table | Purpose | Why not the existing table |
|---|---|---|
| `service_provider_profiles` | company_id, capability (`installation` \| `consultation`), certification refs, lead time, service radius, status | `services` is a **listing/pricing** row; a provider can be certified and have no listing yet. `company_service_areas` already holds governorate coverage — reused, not duplicated |
| `service_requests` | master_order_id, order_id, capability, scope, site address, requested window, status | a request can exist before any provider is assigned, which is exactly the third-party case |
| `service_order_assignments` | request → provider company, quoted amount, currency, accepted_at, **source** (`supplier_bundled` \| `marketplace_offer` \| `admin_assigned`) | `source` is what makes "supplier-supplied is only the initial workflow" a queryable fact rather than a comment |
| `installation_orders` | master_order_id, assignment_id, status, warranty_until | page 11's state list, verbatim |
| `consultation_orders` | master_order_id, assignment_id, status, deliverables | page 11's state list, verbatim |

`companies.type` is **not** validated against a list today (`BUSINESS_TYPES` validates
`account_type` on the *user*; the schema accepts any string for a company). Phase 1
adds validation as an application-layer check plus a data audit, **without** a `CHECK`
constraint on an existing table — a constraint that existing rows violate would be a
destructive migration on live data.

### 3.3 The two workflows, one code path

- **Initial (supplier bundled):** checkout sees `include_installation`, and creates a
  `service_request` + assignment with `source='supplier_bundled'` to the quoting supplier
  *if* that company has an active `installation` capability. If it does not, the
  checkout **creates the request unassigned** rather than silently dropping the paid
  service — that is the difference between the two workflows being supported and one
  being hardcoded.
- **Third-party (marketplace):** `GET /service-requests?capability=installation&open=true`
  returns requests to eligible providers (capability active, governorate covered,
  verified). A provider submits an offer; the buyer accepts; the assignment is created
  with `source='marketplace_offer'`. Admin can assign with `source='admin_assigned'`.

Eligibility resolution is a pure function with its own tests, because it is the part
that will be re-tuned by policy.

### 3.4 State machines (page 11, as printed)

```
installation:  pending → accepted → scheduled → in_progress → tech_receipt → warranty → completed
               (cancelled reachable from pending/accepted/scheduled)
consultation:  pending → accepted → in_progress → delivered → approved → closed
               (cancelled reachable from pending/accepted)
```

Warranty is terminal-with-clock: `warranty_until` is set at `tech_receipt`, and a
defect inside the window reopens a dispute, not the order.

### 3.5 Mobile — in this phase, not later (mandate 5)

This is where the review's requirement bites hardest, because the installation flow
*starts at checkout* and the app cannot reach checkout at all. So Phase 1 ships:
product detail → cart → checkout → master order → service orders → track. Without the
first three screens, the feature this phase builds is unreachable from the app and
"the app follows the flowchart" stays false.

### 3.6 Acceptance (end-to-end, not unit)

1. A buyer adds a quote with installation, checks out, and **reads back a service order
   with an owner and a state** — through HTTP.
2. A provider that is **not** the supplier can list, offer on, be awarded, and advance
   that request (`source='marketplace_offer'`).
3. A supplier **without** the capability cannot be auto-assigned; the request is created
   and remains open.
4. Authorization: another provider cannot advance an assignment it does not own (404,
   not 403); a buyer cannot advance a state reserved for the provider.
5. Failure: state skip refused; cancel from a terminal state refused; a cancelled master
   order cannot leave a live service order.
6. Backward compatibility: a cart **without** installation produces byte-identical
   totals to today (pinned by a regression test written *before* the change).
7. Mobile: cart→checkout→service-order screens covered by the P0 shape tests; the
   liveness test is green.
8. CI run id recorded in `docs/STATUS.md`.

---

## 4. Phase 2 — Hub Consolidation, complete (diagram 03)

Revision 1 named only "Hub stock". The requirement is the whole chain: **receiving →
inspection → temporary storage → inventory tracking → consolidation → dispatch → final
proof of delivery.**

### 4.1 Data

| Table | Purpose |
|---|---|
| `hub_locations` | hub company, address, governorate, operating window, capacity |
| `hub_receipts` | inbound leg, expected vs received lines, received_by, condition |
| `hub_receipt_lines` | item, qty expected, qty received, qty damaged |
| `hub_inspections` | receipt, outcome (`passed` \| `quarantined` \| `partial`), notes, evidence file |
| `hub_stock_lots` | lot per receipt line: qty on hand, location bin, reserved qty, ageing |
| `hub_consolidations` | planned dispatch: target shipment, lines pulled from lots |
| `shipment_legs` | `parent_shipment_id` + leg sequence, so a hub movement is **two legs of one shipment**, not a second shipment pretending to be a first |

`shipments.order_id` is nullable today, so legs hang off `parent_shipment_id` via
`ADD COLUMN` — expand-only, and constant `NULL` for every existing row, so nothing
that reads shipments changes behaviour.

### 4.2 The invariant that makes inventory trustworthy

`hub_stock_lots.quantity_on_hand = received − dispatched − written_off`, enforced by an
append-only `hub_stock_movements` ledger rather than by updating a counter. Every
operation (receive, inspect, reserve, consolidate, dispatch, damage, adjust) writes a
movement row. The lot balance is derived and reconciled by a test; a counter that can
be PATCHed is a counter that will be wrong.

### 4.3 Proof of delivery, final leg

The existing shipment OTP flow is reused for the last leg: the recipient's OTP confirms
delivery, and `delivery_proofs` (already present) records it. Hub-to-hub legs are
confirmed by a hub operator signature record, not by OTP, because there is no external
recipient.

### 4.4 Acceptance

1. Receive a shipment into a hub, inspect it partially damaged, store it, consolidate it
   with a second inbound, dispatch it, and confirm delivery — one HTTP test, end to end.
2. **Inventory honesty:** for every lot, `sum(movements) == quantity_on_hand` after that
   scenario; a concurrent dispatch of the last unit cannot double-allocate.
3. Damaged quantity never becomes available stock.
4. Authorization: a hub operator cannot act on another hub's lot; the carrier cannot
   inspect; the buyer sees state but cannot write.
5. A hub failure (rejected receipt) leaves the parent shipment and the receiving order
   in a defined state, and both are asserted.
6. Existing direct shipments (no hub) behave exactly as today.
7. Mobile: hub status is visible to the buyer as part of shipment tracking.

---

## 5. Phase 3 — RFQ depth (diagram 08)

Required: clarification requests, revised quotations, negotiation history, quotation
versions, rejection, withdrawal, closure without award.

Current code has `quotes.status ∈ {draft, submitted, accepted, rejected, withdrawn}`
and RFQ `open → quoted → closed` with `awarded` reachable only by accepting a quote.
So rejection, withdrawal and "closed without award" are *partially* present but
unexposed and untested; versions, clarifications and history do not exist.

| Table | Purpose |
|---|---|
| `rfq_clarifications` | rfq_id, quote_id (nullable = addressed to all), asked_by, body, answered_by, answer, visibility |
| `quote_versions` | quote_id, version, snapshot (`json`), created_by, created_at — the **immutable** record; `quotes` stays the current head |
| `quote_negotiation_events` | quote_id, actor, kind (`clarify` \| `revise` \| `withdraw` \| `reject` \| `accept`), amount delta, note |
| `rfq_participants` | rfq_id, company_id, capability — resolves installers/consultants as RFQ responders for services |

`quotes` is augmented by `ADD COLUMN current_version` only; history lives in
`quote_versions`, so an existing quote keeps working with version 1 auto-created on
first revision.

### Acceptance

1. Buyer asks a clarification scoped to one supplier; a **different** supplier cannot
   read it (visibility is per-recipient).
2. Supplier revises a quote twice; the buyer can read all versions and the head is the
   latest; an accepted quote cannot be revised (refused with a reason).
3. Withdrawal before award, rejection by the buyer, and closing an RFQ **without
   awarding** each leave a defined state and an audited event.
4. A revised quote changes the published comparison but never rewrites a historical
   version.
5. Mobile: quote comparison shows versions and the negotiation trail.

---

## 6. Phase 4 — Financial architecture, deliberately not activated (diagram 06)

The review is explicit: build and test records, configurable commission, settlements,
partial refunds and obligations — **without** inventing rates or moving real money.

### 6.1 What already exists vs what is new

`payment_transactions` (state machine complete, stops at `payment_not_configured`),
`payment_settlements` (table, **0 references**), `payment_refunds` (table, 1 reference),
`payment_disputes` (table, 0 references). Nothing computes commission (`grep commission` → 0).

| Table | Purpose |
|---|---|
| `commission_policies` | scope (global / category / company), rate basis points, effective window, **no default row** |
| `financial_obligations` | who is owed what, per master order per party (supplier, carrier, installer, consultant, platform), basis, status |
| settlements (existing) | lifecycle: `pending → calculated → released → completed` / `withheld` |
| refunds (existing) | add `kind` (`full` \| `partial`), `approved_by`, and the obligation adjustments a refund implies |
| `financial_events` | append-only audit of every money-adjacent decision |

### 6.2 The "no invented rate" rule, made mechanical

`commission_policies` has **no seeded row**. A settlement calculation with no matching
policy throws `commission_not_configured` — the same shape as
`payment_not_configured` in `payments.js`, which already refuses to fake a provider.
An operator sets a rate through the admin screen; until then, nothing computes. A test
asserts that a settlement attempt on a clean database fails with exactly that code, so
"we did not invent a rate" is a green test, not a promise.

Money never moves: `released` means **recorded as owed**. No gateway is called; the
transaction state machine's terminal reachable state remains `payment_not_configured`
unless credentials exist.

### 6.3 Acceptance

1. A completed master order generates obligations for each party with a stated basis;
   with no policy configured, the commission line is **explicitly absent and flagged**,
   never zero-filled as if computed.
2. Setting a policy, then recalculating, produces a settlement with the arithmetic
   shown and matched against a hand-computed expectation.
3. Partial refund: refunding 30% reduces obligations proportionally, records the
   adjustment, and cannot exceed what was paid (refused).
4. Withholding a settlement is possible, reversible only through defined transitions,
   and audited.
5. **No test, anywhere, asserts a successful card charge** — because no gateway exists.

---

## 7. Phase 5 — Conversations (diagram 09)

Deferred to here in revision 1 for a defensible reason that the review accepted
implicitly: a thread is linked to an entity, and the entity set is only complete after
phases 1–3. `conversations` and `messages` exist with **0** references — they will be
used, or retired via `reviews_retired`-style marking, never duplicated.

Thread per `(entity_kind, entity_id)`; membership **derived** from the entity's parties
(never from the request body); append-only messages; unread counts; disclosure budgets
reused so a thread cannot be dumped; notification on new message.

**Acceptance:** a party reads; an outsider gets 404; passing a company id does not join
a thread; a hub operator gets the thread of a shipment it is carrying and no other.

---

## 8. Phase 6 — App spine remainder and hardening

Remaining screens (offers, interests, ratings, disputes, supplier console), moderation
of reviews and content, fake-account and fake-rating detection, Hub stock views for
admin. Last because these need data that only accumulates once 1–5 are live.

**Acceptance:** every screen calls a registered endpoint (liveness test); moderation
hides a review without deleting it; a rating that follows a cancelled order is refused
(already true, pinned again here).

---

## 9. Dependency map

```
P0 gates ──────────────────────────────┬──> every phase (flags, permissions, contract tests)
                                       │
P1 services + independent providers ───┼──> P2 hub (a hub consolidates shipments that
   │                                   │         may include service legs)
   │                                   ├──> P3 RFQ participants (installers/consultants
   │                                   │         become RFQ responders)
   │                                   └──> P4 obligations (installer/consultant payees)
   │
P2 hub ────────────────────────────────┼──> P4 obligations (hub fee!)
   │                                   └──> P5 conversations (shipment threads)
P3 RFQ depth ──────────────────────────┴──> P5 conversations (RFQ + quote threads)
P4 finance ────────────────────────────┴──> P6 admin finance reporting
P5 comms ──────────────────────────────┴──> P6 moderation signals
```

**Hard blockers:** P1 before P2 (hub needs service legs to be meaningful), P1 before
P3's participants table, P1+P2 before P4's payee list. **Soft preference:** P3 before P5
so a thread has a negotiation trail to sit beside; P4 before P6.

**Parallelism available:** P3 can run before P2. Nothing can run before P0.

---

## 10. Implementation risks

| # | Risk | Consequence if ignored | Mitigation |
|---|---|---|---|
| R1 | Migration 014 collides with the rollback guard (`DROP TABLE` forbidden) | A red CI job and a broken rollback story | Expand-only by construction; the guard stays; retire old shapes by marking, as 013 did with `reviews` |
| R2 | `include_installation` currently priced with **no** entity; touching checkout risks changing totals | Buyers invoiced differently | Regression test written **first** that pins today's totals for a cart without installation |
| R3 | Hub inventory drifts (a counter that is updated, not derived) | Stock that exists in the system and not in the warehouse | Append-only movements ledger with a reconciliation test; no PATCH on balances |
| R4 | Third-party provider work is invisible without the mobile cart | Feature built, unreachable — the exact failure the review objected to | P1 includes cart/checkout screens; liveness test enforces wiring |
| R5 | I invent a commission rate while "making it work" | Real suppliers charged real money on my guess | No seeded policy; `commission_not_configured` is a tested outcome |
| R6 | Contract tests give false confidence about the real app | "Tested" that is not tested | Stated plainly: no emulator here; contract + widget tests only; device verification stays open |
| R7 | Phases land dark and are never switched on | Six flags off, no product | Each phase's acceptance requires the flag **on** in a test environment with the end-to-end test |
| R8 | Scope documents become paperwork that drifts from reality | Mandate 6 satisfied on paper only | The doc is the phase's *entry* gate and its test list is copied into the test file headers; the migration-guard test checks presence |
| R9 | Permissions added but not enforced | An endpoint that any authenticated user can call | Every phase's authorization tests are named per role; `requirePermission` on every admin path |
| R10 | PostgreSQL/real-service job flakes again (`46407723701`) | Red CI that hides real failures | The per-file database isolation and serial run from `aef8798`/`9c2d5cf` stay; failure reporting now prints the full TAP block |
| R11 | OD decisions arrive late | P4 stalls | P4 is config-driven and can land dark; the open decisions (OD-01, 03, 04, 06, 09, 10) are named in §11 so they can be decided in parallel |

---

## 11. What I need from you (none of it blocks P0–P3)

These are the diagram's own open decisions. P1–P3 do not need them. P4 builds the
mechanism without them and stays dark until they exist.

| OD | Decision | Blocks |
|---|---|---|
| OD-01 | commission rate per category | settlement arithmetic (P4) |
| OD-03 | escrow mechanism and guarantor | hold/release semantics (P4) |
| OD-04 | cancellation / partial refund / fees policy | refund rules (P4) |
| OD-06 | Hub consolidation pricing | whether hub is a paid leg (P2 display, P4 obligation) |
| OD-08 | cargo insurance, carrier scoring | carrier eligibility (P2) |
| OD-09 | installation warranty period and liability | `warranty_until` default (P1 — I will use a **config value with no default** and refuse to certify `tech_receipt` until set, rather than pick a number) |
| OD-10 | internal arbitration or third party | dispute escalation (P5/P6) |

---

## 12. Per-phase scope template (mandate 6)

`docs/phases/NN-scope.md`, committed before the phase's first migration:

```
## Phase NN — <name>
Gate: feature flag <key> (default off)
Backward compatibility: <what existing behaviour is untouched, and how it is pinned>

Tables touched      existing: ...        new: ...
Migration           db/migrations/0NN_*.sql — expand-only (no DROP/TRUNCATE/RENAME)
Endpoints           METHOD /path — permission — purpose
Permissions         new keys, and which role grants them
State transitions   from → to, actor, refusal reason
Dependent modules   src/*.js files this changes, and who else calls them
Tests               end-to-end · authorization (per role) · failure · regression
Acceptance          numbered, each with an assertion
CI                  run id recorded after the phase lands
```

---

## 13. Requirement-by-requirement answer

| # | Requirement | Where it is answered | Change from revision 1 |
|---|---|---|---|
| 1 | Full Hub workflow, not stock | §4 — receive, inspect, store, track, consolidate, dispatch, POD | **New phase**, expanded from one line |
| 2 | Independent providers | §3.2 — capability profiles, `service_requests`, assignments with `source` | **Architecture changed**: supplier-bundled is one `source` value, not the model |
| 3 | Finance separate from activation | §6 — policies with no default, obligations, settlements, partial refunds, `commission_not_configured` | **Strengthened**: "no invented rate" is a test, not a promise |
| 4 | RFQ depth | §5 — clarifications, versions, history, rejection, withdrawal, closure without award | **New** (revision 1 had a single "negotiation absent" line) |
| 5 | Mobile not postponed | P0-1 harness; P1 includes cart/checkout; every phase ships its screens | **Reordered**: app spine moved into P1, not P5 |
| 6 | Pre-phase documentation | P0-4 + template in §12 | **New** |
| 7 | Backward compatibility, no destructive migrations | R1, R2; every phase's scope doc names what is untouched | **Made explicit** with a pinned regression test |
| 8 | Tests + authorization + failure + CI id | Every acceptance block names all four; §12 test line | **Systematised** |
| 9 | Table ≠ done | P0-3 flags off by default; acceptance requires an end-to-end test with the flag on | **Mechanised** |
| 10 | Revise roadmap + dependency map before coding | This document; §9 | **Done — this is that revision** |

---

## 14. Proposed execution order (one line each)

```
P0  gates: contract harness, permissions, flags, scope-doc guard
P1  installation + consultation orders, independent providers, cart→checkout→track
P2  hub: receive → inspect → store → consolidate → dispatch → POD
P3  RFQ: clarifications, versions, negotiation, rejection, withdrawal, close-without-award
P4  finance: policies (no default), obligations, settlements, partial refunds
P5  conversations linked to every entity that now exists
P6  remaining screens, moderation, fake-account/rating detection
```

P1 and P3 are independent and may swap; P2 without P1 is possible but consolidates
shipments that cannot yet include service legs, which is why it follows.
