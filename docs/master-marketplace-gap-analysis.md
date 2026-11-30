# Master Marketplace — Phase 0 Gap Analysis

**Status:** Phase 0 deliverable. No production code has been changed for this
phase yet.

**Branch of record:** `arena/0ea29feb-industrix-mobile-app-flutter`
**Base commit:** `1ea27fe`
**Date:** 2026-11-28

---

## 1. What actually exists today (verified, not assumed)

**59 tables** across `backend/db/migrations/001..006`. **4 route modules**,
**9.3k lines** of backend. Clients: `web/` (5 views), `admin/` (10 views),
`mobile/` (7 feature folders).

### 1.1 Implemented and working (verified by 139 SQLite + 52 PostgreSQL tests)

| Area | Where | Notes |
|---|---|---|
| Auth | `src/routes/auth.js`, `src/firebase.js`, `src/accounts.js` | Firebase ID token verified server-side (checkRevoked), backend JWT, refresh rotation, progressive onboarding |
| RBAC | `src/auth.js` | `requirePermission`, `requireRole`, permissions read from DB |
| Company isolation | `src/routes/trading.js:113,155,190` | per-object `isParticipant` / `assertParticipant`, 404 (not 403) on foreign objects |
| Companies | `trading.js` companies block | projection hides `commercial_reg`/`tax_id` from non-members |
| Catalog | `routes/catalog.js` | taxonomy, brands, products, services, supply offers, price tiers |
| RFQ | `trading.js` RFQ block | manual recipients, blind RFQ, legal transitions |
| Quotes | `trading.js` quotes block | lines, add-ons, totals, single-award concurrency guard |
| Comparison | `GET /rfqs/:id/compare` | totals per quote, blind-RFQ supplier masking |
| Orders | `trading.js` orders block | status machine, per-role step authority |
| Shipments + OTP | `trading.js:513-628` | carrier validation, OTP hashed, buyer-only reveal, no `delivered` via events |
| Audit | `src/audit.js` | before/after JSON, now logs failures structurally |
| Notifications | `005_logistics_engagement.sql:40` | **in-app only**, table-backed, `kind` + `ref_kind`/`ref_id` |

### 1.2 Tables that exist but are **dead** — no route reads or writes them

`conversations`, `messages`, `reviews`, `reports`, `payments`, `content_banners`,
`company_specializations`, `company_service_areas`, `notification_preferences`
(written by nobody), `vehicles` (read only for existence check).

This matters: Phase 9 asks for a "future-ready payment model". `payments`
already exists (`004_trading.sql:100`) and nothing uses it. Building a second
payment schema next to a dead one would be duplication, so Phase 9 will
**extend** the existing table rather than create a new one.

---

## 2. What is missing against the specification

| Spec phase | Requirement | Gap |
|---|---|---|
| 1 | Master Product ≠ supplier offer | `products` is already platform-owned and separate from `supply_offers` — **the separation exists**. Missing: the review lifecycle (`review`/`approved`/`rejected`/`archived`), `approved_by`, revision history, arbitrary variants, compatible/alternative links |
| 1.3 | Admin create/draft/submit/approve/reject with reason | `POST /products` exists and accepts `status` from the client — **it bypasses approval entirely**. There is no review workflow and no audit of approval |
| 2 | Supplier Interest Profile | **nothing**. Only `company_specializations` + `company_service_areas` exist, both dead, and neither carries capacity, lead time, opt-outs or notification preferences |
| 3 | Matching Engine | **nothing**. RFQ recipients are a hand-entered id list (`rfq_recipients`), no scoring, no eligibility rules |
| 4 | `matching_mode` | **nothing**. `rfqs` has no such column |
| 5 | Notification dedup + deep link + delivery status | `notifications` has `kind`, `ref_kind`, `ref_id`, `is_read`. Missing: `dedupe_key`, `deep_link`, `delivery_status`, provider abstraction |
| 5.2 | Push/Email abstraction | `devices` registry exists (now ownership-safe). No sender, no provider abstraction, no feature flag |
| 6 | Full offer form (installation, delivery areas, attachments) | `quotes` + `quote_lines` + `quote_add_ons` cover price/qty/lead/warranty/currency/payment_terms/validity. Missing: installation scope/duration as structured fields, delivery areas per quote |
| 7 | Price intelligence (landed cost, % delta, best value) | `GET /rfqs/:id/compare` returns totals only. No landed cost, no delta, no best-value scoring, no lower-price notification |
| 8 | Multi-vendor cart → master order → supplier orders | **nothing**. `orders` is strictly one buyer + one supplier per row (`orders.supplier_company_id NOT NULL`) |
| 9 | Payment domain | `payments` table exists, unused, no states, no idempotency key |
| 11 | Admin operations screens | 10 admin views exist but all are read-mostly; no master-product review queue, no matching preview, no failed-notification queue |
| 12 | Tests | 139+52 exist. **None** cover matching, interest profiles, notification dedup, multi-vendor split or price intelligence, because none of those exist |

---

## 3. Reuse decisions (do not duplicate entities)

1. **`products` stays the Master Product table.** It is already platform-owned,
   already linked to taxonomy/brand/unit, and `supply_offers` already points at
   it. Phase 1 **extends** it (workflow columns + revision table) rather than
   creating `master_products` and migrating, which would break `rfq_items`,
   `supply_offers`, `price_tiers` and 12 catalog tests for no behavioural gain.
2. **Variants are new** (`product_variants`), because a variant is a real new
   entity: it hangs off a master product and supplier offers may target it.
3. **`quotes` stays the offer entity.** Phase 6 adds structured installation
   fields to `quotes` and delivery areas in a new `quote_delivery_areas`.
4. **`rfqs` gains `matching_mode`** and matched suppliers are materialised into
   `rfq_matches` (score, reasons, status) — `rfq_recipients` remains the manual
   path so the existing flow is untouched.
5. **`orders` stays single-supplier.** Multi-vendor is modelled with a new
   `master_orders` parent; each existing `orders` row becomes a *supplier
   order* with a nullable `master_order_id`. This keeps every existing order
   test valid.
6. **`payments` is extended**, not replaced.
7. **`notification_preferences` is finally used**, extended with per-company
   (not only per-user) scope, since a supplier's opt-out is commercial.

---

## 4. New tables (Phase 1–9)

| Table | Purpose |
|---|---|
| `product_variants` | model/configuration variation of a master product |
| `product_revisions` | spec history: who changed what, when, and the approval decision |
| `product_relations` | compatible / alternative / superseded links |
| `supplier_interest_profiles` | one row per company: capacity, lead time, services, availability |
| `supplier_interest_taxonomy` | which taxonomy nodes the company wants |
| `supplier_interest_brands` | which brands |
| `supplier_opt_outs` | categories the company refuses |
| `rfq_matches` | matching result: score, reasons, status, suppression reason |
| `cart_items` | buyer cart lines against supply offers |
| `master_orders` | parent of N supplier orders |
| `service_orders` | installation/consulting order |
| `notification_outbox` | provider-agnostic delivery queue (in-app is `delivered` immediately; push/email rows wait for a provider) |

Extended columns: `products` (+workflow), `rfqs` (+matching_mode, quote_deadline),
`quotes` (+installation, +landed cost inputs), `orders` (+master_order_id),
`payments` (+state machine, +idempotency_key), `notifications` (+dedupe_key,
+deep_link, +delivery_status).

**All 12 are additive**: `CREATE TABLE` and `ALTER TABLE … ADD COLUMN` only.
No `DROP`, `RENAME`, or type change — `backend/test/migrations.rollback.test.js`
enforces this and rejects the build otherwise.

---

## 5. New endpoints

```
Master products (admin)      POST/PATCH /products, /products/:id/review, /products/:id/revisions
Variants                     POST/PATCH /products/:id/variants
Relations                    POST/DELETE /products/:id/relations
Interest profile             GET/PUT /companies/:id/interests, GET /companies/:id/interests/preview
Matching                     POST /rfqs/:id/match (admin/buyer preview), GET /rfqs/:id/matches
Matched pricing request      POST /rfqs with matching_mode
Comparison v2                GET /rfqs/:id/compare  (extended payload)
Cart                         GET/POST/PATCH/DELETE /cart
Checkout                     POST /cart/checkout -> master order + supplier orders (atomic)
Notifications                GET /notifications (dedup/deep-link fields), PATCH read
Payment intent (stub)        POST /orders/:id/payment-intent -> payment_not_configured
```

Every one is authorised per-object with the existing `assertParticipant` /
`myCompanyIds` helpers. No new auth model.

---

## 6. Migration and backward-compatibility risks

| Risk | Mitigation |
|---|---|
| Adding `master_order_id` to `orders` while `supplier_company_id` stays `NOT NULL` | nullable column; existing rows stay valid, single-supplier checkout keeps the old path |
| `products.status` gains new values (`review`, `approved`, `rejected`, `archived`) | existing `draft`/`active`/`inactive` rows still valid; catalog reads `status='active'` and the review pass sets that only on approval |
| `POST /products` currently accepts `status` from the client | **behaviour change**: publishing now requires `products.approve`; the old direct `status:'active'` path is closed. This is a fix, and the spec asks for it, but it is the only intentional behaviour change |
| Refresh/rotation and RBAC untouched | no changes to `auth.js`, `accounts.js` |
| Migration runner executes each file twice (SQLite + PGlite) | all new DDL is portable; no dialect conditionals, no `anon` role references |

---

## 7. Test plan

Backend (`node --test`, SQLite + PGlite parity):

- master product: draft → review → approved by an admin; a non-admin is refused;
  approval writes an audit row; a rejected product keeps its reason.
- interest profile: a supplier edits its own; a foreign company gets 404.
- matching: match returned / non-match excluded / out-of-area per policy /
  opted-out suppressed / unverified excluded when policy demands verification /
  score components sum and `match_reasons` explains each.
- notification: matched supplier gets exactly one row for one event; a second
  match event does not duplicate (`dedupe_key`); read state is per user.
- quote: lower-price alert fires only when strictly lower; best-value change
  fires on recompute; landed cost and % delta arithmetic.
- multi-vendor: checkout creates one master order + N supplier orders in one
  transaction; a failure rolls all of them back; concurrent checkout of the same
  cart cannot double-create.
- IDOR: every new endpoint rejects a foreign id with 404.
- regression: the whole existing 139 + 52 suite still passes.

UI: the web client gets a matched-request flow and a comparison v2 table; the
admin gets a review queue. Both must call the real API — no static cards.

---

## 8. Explicitly NOT in this phase

| Item | Why |
|---|---|
| Real payments / escrow | no provider, no credentials, no approval. `payments` stays `payment_not_configured`; no code path can fake success |
| FCM delivery | no Firebase server credentials in CI. Provider abstraction + `notification_outbox` rows are built and flagged; **delivery is not claimed** |
| Email | same — no SMTP credentials |
| Ratings, chat, disputes (Phase 10) | `conversations`/`messages`/`reviews` are dead tables and the spec makes Phase 10 conditional. Documented as a later phase rather than half-built |
| Hub consolidation in Phase 8 | shipment hub routing needs a hub entity that does not exist; left out and stated |

---

## 9. Sequencing and why

Phase 1 → 2 → 3 must be in this order: matching cannot be scored without an
interest profile, and a profile cannot reference a product that has no review
lifecycle. Phases 4–7 sit on top of matching. Phase 8 depends on the cart, which
depends on offers. Phase 9 is a model-only stub and can land last.

Each phase lands with its own migration, endpoints, UI wiring, and tests, on
this branch, without breaking the existing suite at any commit.
