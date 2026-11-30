# Roadmap: from the current build to the V4 blueprint

Source of truth for the target: `INDUSTRIX_Complete_Ecosystem_V4.html` (12 diagram
pages). This document is the gap between it and the code, and the order in which the
gap gets closed.

Every claim below was checked against the repository, not recalled. The evidence is
named so it can be re-run: `grep` over `backend/src/`, `PRAGMA table_info`, and the
103 routes registered on `/api/v1`.

---

## 1. Where the build actually stands

Page by page, against the diagram:

| Diagram page | State | Evidence |
|---|---|---|
| 01 Taxonomy | **done** | `taxonomy_nodes` tree, `product_attributes`, `product_relations` (alternatives) |
| 02 Supplier & Catalog | **mostly** — review cycle real, inventory is a single number | `products` / `product_variants` / `supply_offers` / `brands`; `supply_offers.stock_qty` is one integer, there is no inventory entity |
| 03 Logistics | **partial** — shipment exists, the *bidding* and *Hub* halves do not | `shipments` + OTP delivery proof work; `NO TABLE` for `bid`, `NO TABLE` for `hub` |
| 04 Installation & Consulting | **missing** | `NO TABLE` for `installation`, `NO TABLE` for `consultation`. Only a boolean on the offer (`installation_available`) and one cart line |
| 05 Buyer & Cart | **partial** — cart→master→supplier orders work; 3 of the 5 order types are never created | `trading.js` checkout writes `master_orders` + `orders(order_kind='supplier')` only |
| 06 Financial | **partial and deliberately frozen** | payment state machine complete but stops at `payment_not_configured`; `payment_settlements` and `payment_disputes` have **0** references in `src/`; `grep commission` → **0** |
| 07 Users & KYC | **done** | roles/permissions RBAC, company documents, verification state machine |
| 08 RFQ | **done** | create → match → quote → compare → award, with negotiation absent |
| 09 Comms/Ratings/Disputes | **ratings and disputes done (this branch); comms missing** | `conversations` and `messages`: **0** references in `src/` |
| 10 Admin | **mostly** | 16 real admin screens; content moderation and fake-account detection absent |
| 11 States & Data Model | **enforced for what exists** | `ORDER_TRANSITIONS`, `RFQ_TRANSITIONS`, `SHIPMENT_TRANSITIONS`, `MASTER_TRANSITIONS`, payment `TRANSITIONS` |

Two structural facts that decide the order of the work:

1. **The checkout collects money for a service it never creates an entity for.**
   `include_installation` is priced into `services_total` and appears in
   `grand_total`, but nothing writes an installation order. A buyer can pay for an
   installation that has no record, no owner and no state. This is not a missing
   feature, it is collected revenue attached to nothing.
2. **The app the user sees reaches 11 of 103 endpoints.** `mobile/lib/core/api/`
   calls `/me`, `/orders`, `/orders/:id`, `/products/:id`, `/rfqs`, `/rfqs/:id`,
   `/rfqs/:id/compare`, `/notifications/read-all`, `/orders/:id/shipments`,
   `/quotes/:id/accept`, `/shipments/:id/events`, `/shipments/:id/proof`. Nothing
   for `cart`, `checkout`, `offers`, `ratings`, `disputes`, `interests`.

So: the API is ahead of the app, and the diagram is ahead of the API in exactly two
places — **services (page 04)** and **money (page 06)**.

---

## 2. The order, and why this order

### Phase 1 — Installation & Consultation orders (page 04, and the 05 checkout)

**Why first.** It is the only gap where the platform takes money and records nothing.
Correctness before reach: everything else on this list is an absent feature, this one
is a present defect. It also unblocks the most downstream work, because page 09's
"conversation linked to an Installation Order" and page 11's state list both assume
these entities exist.

**What:**
- `installation_orders` and `consultation_orders`, each anchored on `master_order_id`,
  with the state machines printed on page 11:
  - installation: `pending → accepted → scheduled → in_progress → tech_receipt →
    warranty → completed`, plus `cancelled`
  - consultation: `pending → accepted → in_progress → delivered → approved → closed`,
    plus `cancelled`
- Checkout creates them: one per (master order × chosen service), alongside the
  supplier orders it already creates. The `include_installation` flag stops being a
  price and becomes an order.
- Acceptance is by an **installer** company (`companies.type`), which means
  `companies.type` must finally be validated against a list instead of being free
  text. Today `BUSINESS_TYPES` validates `account_type` on the user and nothing
  validates `companies.type` — the seed writes `installer` but the schema would
  accept `banana`.
- Provider-side endpoints: see the queue, accept, submit a scope/quote, update state,
  tech receipt, warranty window.
- Buyer-side: the installation order is visible on the master order, and a rating can
  be attached to it once complete (the rating machinery already exists and is
  order-scoped; this extends it to service orders).

**Definition of done.** A test that pays for a cart with installation and then reads
back an installation order with an owner and a state — driven through HTTP, both
engines. Plus: an installer from another order cannot advance it; a state cannot be
skipped; a cancelled master order cannot leave a live installation order.

**Does not do:** matchmaking of installers (page 04 asks for scoped competition; phase
1 assigns the work to the supplier that quoted it, and the "request quotes from N
installers" flow is Phase 2b).

---

### Phase 2 — The catalogue depth the diagram assumes

**Why second.** Pages 02 and 05 describe a storefront and an inventory the code does
not have. Inventory is the reason "available quantity" is currently an integer a
supplier types, and a storefront is the reason a buyer can only browse a flat list.

**What:**
- `supplier_inventory` per (offer × warehouse × quantity), with reservations;
  `supply_offers.stock_qty` kept as the rolled-up figure so nothing that reads it
  breaks.
- `supplier_storefronts` (slug, banner, published flag) and a public
  `GET /stores/:slug`.
- Shipping **bidding** (page 03): `shipment_bids`, a bidding window, comparison for
  the buyer. Today a shipment is booked against one carrier chosen by the buyer, which
  is the "direct" branch of the diagram — the "no direct carrier, open bidding" branch
  is absent.

**Definition of done:** inventory reservation cannot oversell under concurrency (two
buyers, one unit, one order); a storefront shows only active offers; a bid can be
accepted once.

---

### Phase 3 — Conversations (page 09)

**Why third, not earlier.** A conversation has to be *linked to an entity*, and the
set of entities is only complete after Phase 1–2. Building it now would mean writing
the thread table twice. `conversations` and `messages` already exist in `005` with
zero references — they will be used or retired, not duplicated.

**What:** thread per (entity_kind, entity_id), membership derived from the parties of
that entity (not from a request), append-only messages, unread counts, and the same
disclosure budget the catalogue uses so a thread cannot be dumped. Notifications on
new message.

**Definition of done:** a party can read, an outsider gets 404, and the party list is
derived — a test tries to join a thread by passing a company id.

---

### Phase 4 — Money (page 06): commission, settlements, refunds

**This phase is blocked on business decisions, not on engineering.** The diagram
itself marks them as open (OD-01 … OD-10):

| OD | Decision | Needed for |
|---|---|---|
| OD-01 | commission % per category | settlement calculation |
| OD-03 | escrow mechanics and the guarantor party | hold/release |
| OD-04 | cancellation, partial refund, fees | refund flow |
| OD-05 | admin authority to change prices / cancel offers | admin surface |
| OD-06 | Hub consolidation pricing | page 03 Hub |
| OD-08 | cargo insurance, carrier scoring | carrier acceptance |
| OD-09 | installation warranty period and liability | phase 1's `warranty` state |
| OD-10 | arbitration: internal or third party | dispute escalation |

I will not invent a commission percentage. A number I make up becomes a number that
charges real suppliers real money. So Phase 4 is built **config-driven** — the rate is
a setting with no default that silently applies, and settlement is refused with a
named reason until it is set, the same way `payments.js` refuses to pretend a provider
exists.

**What:** `payment_settlements` (recipient, amount, basis, status `pending →
calculated → released → completed/withheld`), commission as an explicit invoice line,
refund against `payment_refunds`. Released means *recorded as owed*; with no provider
configured nothing can actually move money, and the state must say so.

---

### Phase 5 — The app (this is what "the app follows the flowchart" finally means)

**Why not first, and why not last.** Not first, because screens built before the
endpoints are mockups — which the spec explicitly forbids. Not last, because the app is
the only place the flowchart reaches a human.

Phases 1–4 each ship their screens as part of the same phase, so this phase is only
the **missing spine**: catalog → product → **cart** → **checkout** → **orders** →
**trace** → **rate/dispute**, plus **interests** and **offers** for suppliers.

Today `mobile/` has screens for auth, home, catalog, orders, rfq, profile. Missing:
cart, checkout, product detail as its own screen, offers, interests, ratings, disputes,
installation/consultation tracking.

**Definition of done:** every screen calls a real endpoint; a repo test asserts the
mobile client references no path the backend does not register (a list-diff test, cheap
and it prevents exactly the drift that produced the 11-of-103 number).

---

### Phase 6 — Admin and moderation (page 10 remainder)

Content moderation (page 09's "review of reviews"), fake-account and fake-rating
detection, Hub stock. Last because each of these needs data that only starts
accumulating once the earlier phases are live.

---

## 3. What I will not do, whatever the order

- No real payments, no escrow rail, no invented commission number.
- No screen that is not wired to a registered endpoint.
- No migration with `DROP TABLE`/`DROP COLUMN` (the rollback guard stays; page 11's
  `Reviews` entity is the retired table, recorded in `reviews_retired`).
- No claim that a phase is done on the strength of "tests pass locally". Each phase
  lands with a CI run id.

## 4. Current baseline, so progress is measurable

| | Value |
|---|---|
| Backend routes registered | 103 |
| Tables | 88 (6 of them unread: `conversations`, `messages`, `payment_settlements`, `payment_disputes`, `reviews`, `reports`) |
| `npm test` (SQLite) | 260 / 260 |
| `npm run test:pg` (PostgreSQL 16) | 142 / 142 |
| CI | run `46425345485`, 4/4 — commit `16d2ac8` |
| Mobile endpoints used | 11 of 103 |
