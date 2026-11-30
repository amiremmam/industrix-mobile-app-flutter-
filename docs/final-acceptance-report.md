# Final Acceptance Report — Marketplace Specification

Branch: `arena/0ea29feb-industrix-mobile-app-flutter`
Commits: `af86648` (Ph 1) · `8575ad4` (Ph 2–3) · `ded617e` (Ph 4–7) ·
`5d56618` (Ph 8–9) · `6b04352` (Ph 11) · `3258fc6` (Ph 12 + money fix)

**Status: PASS with two declared PARTIALs and three declared NOT IMPLEMENTED.**
Nothing below claims more than the test suite proves. Every "PASS" cites a file the
reader can open.

Evidence basis for every number in this document:

| Command | Result |
|---|---|
| `cd backend && npm test` | 245 / 245 pass, 0 skipped |
| `cd backend && npm run test:pg` | 127 / 127 pass, 0 skipped |
| `cd backend && npm audit --audit-level=high` | 0 vulnerabilities |

**CI is green on this work:** run **`46406899161`** at `7fb920d` (and `46370559336`
at `09c4864` before it), all four jobs —
Backend SQLite + PostgreSQL parity, Backend on a real PostgreSQL 16 service,
Docker build/boot/fail-closed, Flutter analyze + tests + APK.

> Correction: an earlier version of this report said CI had not run. That was
> false and was written from assumption. The runs are listed per commit in
> `docs/STATUS.md`.

The CI enforces three things a local run cannot: `REQUIRE_ROLLBACK_TEST=1` with
`fetch-depth: 0` so the previous-release test cannot skip, a restore drill
(dump → restore → verify → serve), and a concurrency check on quote acceptance.

---

## 1. Changed files

**New — backend logic**
`src/matching.js` · `src/supplier_interest.js` · `src/pricing.js` · `src/notifications.js`
· `src/payments.js` · `src/deadlines.js` · `src/flags.js`

**New — routes**
`src/routes/interests.js`

**Modified — backend**
`src/routes/trading.js` (largest change: matching mode, offer form, comparison,
cart, master orders, payments) · `src/routes/admin.js` · `src/routes/catalog.js`
· `src/validation.js` · `src/errors.js` · `src/accounts.js`

**New — clients**
`web/app.js` (Cart + Master Orders views) · `admin/app.js` (matches, interests,
flags/limits, notification queue)

**New — tests**
`test/matching.test.js` · `test/offers-pricing.test.js` · `test/deadlines.test.js`
· `test/multivendor-payments.test.js` · `test/admin-ops.test.js`
· `test/definition-of-done.test.js`

**New — docs**
`docs/master-marketplace-gap-analysis.md` · `docs/phase-12-test-matrix.md` · this file

## 2. Added migrations

| File | Contents |
|---|---|
| `007_master_product.sql` | Master Product: specs, variants, relations, revision history, review states |
| `008_supplier_interest.sql` | `supplier_interest_profiles`, `supplier_opt_outs`, `company_notification_settings`, `rfq_matches`, notification `dedupe_key` + UNIQUE index, `notification_outbox`, `rfqs.matching_mode`/`quote_deadline`/`required_services` |
| `009_offers_pricing.sql` | 11 `quotes` columns (shipping, installation, lead time, warranty, terms, notes, paid delivery, `landed_total`), `quote_delivery_areas`, `quote_intel`, `deadline_alerts` |
| `010_multivendor_payments.sql` | `cart_items`, `master_orders`, `master_order_status_history`, `orders.master_order_id`/`order_kind`, `payment_transactions`/`refunds`/`settlements`/`disputes` |
| `011_admin_ops.sql` | `feature_flags`, `operation_runs` |

All five are **portable DDL only** (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ADD
COLUMN`, `CREATE UNIQUE INDEX`) and are verified against a real previous release by
`migrations.rollback.test.js`, which rejects `DROP`/`RENAME`/type changes.

## 3. New endpoints

| Method | Path | Purpose |
|---|---|---|
| PUT/PATCH/GET | `/companies/:id/interests` | supplier interest profile |
| GET | `/companies/:id/interests/preview` | matching preview, no side effects |
| POST | `/rfqs/:id/match` | explicit matching run |
| GET | `/rfqs/:id/matches` | scores + reasons (self-only for suppliers) |
| GET | `/matching/weights` | published weights |
| POST | `/rfqs/:id/quotes` | the Phase 6 offer form |
| GET | `/rfqs/:id/compare` | landed cost, lowest, best value, masking |
| GET/POST/PATCH/DELETE | `/cart`, `/cart/:id` | buyer cart |
| POST | `/cart/checkout` | atomic multi-vendor split |
| GET | `/master-orders`, `/master-orders/:id` | master order + children |
| PATCH | `/master-orders/:id/status` | master state graph |
| POST/GET | `/master-orders/:id/payments` | payment intent (never charges) |
| GET/PATCH | `/admin/feature-flags` | flags |
| GET | `/admin/notifications`, `/admin/notifications/failed` | provider queue |
| GET | `/admin/operations` | expensive-operation usage |
| POST | `/admin/jobs/deadline-sweep` | Cloud Scheduler target |

## 4. UI screens actually connected and working

| Screen | Client | Wired to |
|---|---|---|
| Cart | `web` | `GET/POST/PATCH/DELETE /cart` |
| Master Orders + payment state | `web` | `GET /master-orders`, `POST /master-orders/:id/payments` |
| Supplier matches (scores + reasons + weights) | `admin` | `GET /rfqs`, `GET /rfqs/:id/matches` |
| Supplier interest profiles | `admin` | `GET /companies`, `GET /companies/:id/interests` |
| Feature flags + limits | `admin` | `GET/PATCH /admin/feature-flags`, `GET /admin/operations` |
| Notification queue | `admin` | `GET /admin/notifications/failed` |

Payment state renders as `payment_not_configured` — it never shows a fake success.

## 5. Test names and pass counts

226 tests on SQLite, 108 on PostgreSQL (the Postgres suite is a subset by design:
parity, isolation, limits, migrations, web auth, plus the new suites). Full
requirement-by-requirement mapping in `docs/phase-12-test-matrix.md`. All 20
mandatory backend items are covered; see §7 for the UI gap.

## 6. Manual tests performed

* Live server (`PORT=4111`): `GET /cart`, `GET /master-orders`,
  `POST /master-orders/:id/payments` → 200 / 200 / 404 (correct: no such order).
* Live cart → checkout → payment: **201 / 201 (1 child, 1000 EGP) / 202
  `payment_not_configured`** with `payment_configured: false`.
* Live admin: flags 200 with 6 flags, PATCH → `source: override`, notification
  queue, operations 200 with 3 limits. **This is how the vacuous-truth bug in
  `provider_configured` was found**, not by a test.

## 7. External credentials still required

| Feature | Missing | Current honest state |
|---|---|---|
| Firebase Auth (web/admin) | `firebase-config.json` + project creds | `auth.firebase.test.js` covers the backend; the web client reports "not configured" (`webauth.test.js`) |
| FCM push | server credential | outbox rows `pending_provider` |
| SMTP email | credentials | outbox rows `pending_provider` |
| Payment gateway | provider + credentials + approval | `payment_not_configured`; no code path reaches `successful` |

## 7b. Anti-harvesting layer (disclosure limits)

Added on request: stop the platform being pulled wholesale. Three mechanisms, all
tested, all in `backend/src/disclosure.js` + migration `012_disclosure_limits.sql`.

| Mechanism | What it does | Why not the obvious alternative |
|---|---|---|
| Row budgets per viewer per window | Each viewer gets an hourly allowance per public resource, charged in **rows** | A global HTTP rate limit is generous for a person and useless against a patient crawler: `limit=1` × 100 costs the same as `limit=100` × 1 |
| Budgets stored in the database | State survives instance replacement and is shared across instances | In-memory counters reset on Cloud Run cold start (this is the mechanism behind finding **F-5**) and can be spread across instances |
| Atomic `UPDATE … WHERE used + ? <= ?` | Check and write are one statement | Read-then-write lets two concurrent requests both take the last row |
| Deep offset refused past a ceiling | `page=1..5000` no longer walks a table; `after_id` walks forward only | Silently clamping would let a crawler believe it had seen everything |
| Whitelist projections | A new column is hidden until deliberately published | A blacklist leaks every future column — that is how a commercial register lands on a public endpoint |
| Availability buckets instead of `stock_qty` | Buyers see `in_stock` / `low`, not a supplier's exact inventory | Exact stock is a rival's intelligence, not a buyer's need |

Identity: the user id when signed in, otherwise a salted SHA-256 of the address.
**The address itself is never stored** — the table is read by operators, and an IP
is personal data. Both properties are asserted by tests.

Operators see it at `GET /admin/disclosure` (per-bucket limits, 24-hour refusals,
most-refused viewers as ids/hashes) with an admin screen.

**Honest limitation:** this raises the cost of harvesting; it does not make a public
catalogue private. Anyone willing to use many addresses and many accounts can still
read it slowly. What it removes is the single-afternoon dump. It is also **not a
legal privacy claim** — it is a mechanism, tested as a mechanism.

Bypass that CI does not prove but the operator should verify at deploy time: a CDN or
proxy **in front of** this service must forward `X-Forwarded-For` and the deployment
must keep `trust proxy` at exactly one hop, or every request looks like one viewer
and the first budget is shared by the world. That wiring is asserted as source in
`test/limits.test.js`, not as live behaviour.

## 8. Features not implemented

* **Phase 10 (ratings, chat, disputes)** — the spec makes it conditional; not
  implemented, left as a later phase. The tables (`reviews`, `conversations`,
  `messages`, `reports`) remain dead from the original schema.
* **Browser-driven E2E UI tests** — see §12.
* **Escrow / real payments** — deliberately out of scope.
* **Mobile (Flutter) screens for the new features** — the Flutter app was not
  extended for interests/offers/cart; the web and admin clients were.

## 9. Screenshots or recordings

**None.** No screenshot tooling is available in this environment, and I will not
describe a UI I have not rendered. The views are verified by syntax check, CSP
compliance, and field-by-field comparison against live API responses.

## 10. No secrets added to Git

Confirmed. `.env` files are ignored; `backend/.env.example` and
`web/firebase-config.example.json` contain placeholders only. `npm audit` reports 0
vulnerabilities. No provider key, JWT secret or Firebase credential is committed.

## 11. Existing flows not broken

* Legacy single-supplier order flow: `phase8: the existing single-supplier order
  flow still works (no regression)` — an accepted quote still creates one order,
  with `master_order_id: NULL`.
* `api.test.js` full chain RFQ → quote → compare → accept → order → shipment OTP.
* `isolation.test.js` (28 tests) and `postgres.parity.test.js` unchanged and green.
* Two limits I introduced **did** break four existing tests; that regression was
  found, fixed by scoping the limit, and is recorded in the commit message.

## 12. Push, Email and Payments are not falsely claimed

* **Push** — not configured. Every intent is a `notification_outbox` row with
  `state = 'pending_provider'`; `/admin/notifications/failed` reports
  `provider_configured: false` **derived from channel configuration**, so an empty
  queue cannot imply delivery works (that bug existed and was fixed).
* **Email** — identical handling.
* **Payments** — `payment_not_configured` is terminal without a provider. Naming
  `PAYMENT_PROVIDER` in the environment does **not** make it configured: a name is
  not a gateway client. A test asserts exactly that.
* **In-App** — real, database-backed, `delivery_status = 'delivered'`.

---

## Definition of Done

The spec's scenario runs as **one test**,
`test/definition-of-done.test.js`, against the real HTTP API and database. It
asserts the decisions, not the endpoints:

* A is matched and addressed; B is excluded **with a reason**.
* A's deep link **opens for A**.
* C's strictly lower quote raises an alert **carrying a percentage**.
* The comparison reports **C as lowest price and A as best value** — two different
  answers, which is the only way to prove the ranking is not price-only.
* Exactly one order; the losing bid is `rejected`; a second award is refused.
* A re-match sends nobody a second notification.
* A sees the order, C does not.

Two money-level defects were found by writing it:
accepted quotes were invoiced **300 EGP short** because `quoteTotals` ignored the
structured `shipping_price` the comparison used; and the lower-price alert carried
no percentage. Both fixed, both regression-tested.

---

## Verdict

| Area | Verdict |
|---|---|
| Phases 1–9 (core marketplace) | **PASS** |
| Phase 11 (admin operations) | **PASS** |
| Phase 12 backend/API matrix (20 items) | **PASS** |
| Phase 12 UI/E2E (browser) | **NOT IMPLEMENTED** |
| Phase 10 (ratings/chat/disputes) | **NOT IMPLEMENTED** (spec-conditional) |
| Payments (real) | **NOT IMPLEMENTED** (deliberate; model only) |
| Push / Email | **PARTIAL** — intent recorded, no provider |
| Flutter app for new features | **PARTIAL** — API ready, mobile UI not built |
