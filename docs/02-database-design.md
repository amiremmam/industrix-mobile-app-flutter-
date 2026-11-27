# INDUSTRIX — Database Design (Phase 2)

## 1. Database choice — comparison & recommendation

| Criterion | PostgreSQL (relational) | Firestore (NoSQL) | Hybrid (PG + doc store) |
|---|---|---|---|
| Relations (RFQ→quotes→order→shipment) | Native FKs, joins, transactions | Denormalization, no joins, consistency burden | Best, but two systems to operate |
| Integrity (prices, statuses, uniqueness) | CHECK/UNIQUE/FK enforced | App-enforced only | Enforced in PG |
| Search (AR/EN, specs, typo tolerance) | FTS + trigram built-in | Limited; needs external engine | PG FTS now, engine later |
| Scale (10k companies, 100k products/offers) | Comfortable; partition/index later | Scales horizontally, query limits bite | Scales best |
| Security / RBAC / audit | RLS + app RBAC + audit tables | Rules engine (complex at this depth) | Same as PG |
| Ops cost | Low (single managed PG) | Usage-based, unpredictable at catalog scale | Higher |
| Team / tooling | SQL, migrations, ORMs, backups — mature | Fast start, lock-in, harder migrations | More moving parts |

**Recommendation: PostgreSQL as the single primary store; SQLite only for local dev/test; object storage (S3-compatible) for files; optional Redis/Meilisearch later.** Firestore is rejected as primary because INDUSTRIX is fundamentally relational (companies↔members, products↔offers↔quotes↔orders↔shipments, taxonomy trees) with strict money/status invariants. The schema below is written in PG-compatible SQL and runs unchanged on SQLite for development.

## 2. Entity model (core)

**Identity & orgs:** `users` (individual account) ↔ `companies` (business entity) via `company_members` (role inside company). A user may belong to many companies; a company has many users. `roles` + `permissions` + `role_permissions` + `user_roles` implement RBAC (platform roles: super_admin, staff, factory, supplier, installer, logistics, freelancer, buyer). `sessions` (hashed refresh tokens) + `devices`.

**Geo:** `countries` → `governorates` → `cities`. Companies, RFQs, services, shipments all reference geo FKs.

**Taxonomy (6 schemes, one table):** `taxonomy_schemes` (`product`, `service`, `sector`, `activity`, `specialization`, `requirement`) + `taxonomy_nodes` (parent, code, level, `name_ar`/`name_en`, status, sort, `source_ref` for ISIC/UNSPSC/GS1 mapping). Legacy 654-node tree migrates as `product` scheme. Admin-editable without code changes.

**Dynamic attributes:** `attribute_definitions` (per scheme/node: key, label_ar/en, type, unit, required, filterable) + `attribute_options` + `product_attribute_values` (EAV with typed columns). Example: motor (power, voltage, current, speed, poles, IP) vs inverter (power, phases, control) vs pump (flow, head, ports) vs cable (cross-section, cores, insulation, voltage).

**Catalog & supply:** `brands`, `products` (bilingual, SKU, model, origin, status), `supply_offers` (supplier company + product + price + currency + MOQ + stock + lead time + warranty + validity + delivery place), `price_tiers`, `offer_add_ons` (shipping/install/commissioning — **optional**, never required for an offer to exist).

**Services (independent of supply):** `services` (provider company, type, specialization, scope, coverage, pricing mode, duration, warranty), `service_coverage` (geo), `service_pricing`. A service provider need not be a product supplier.

**Trading:** `rfqs` (buyer company, type product/service/logistics, blind/opt-in, delivery geo, deadline, status) + `rfq_items` + `rfq_recipients` + `rfq_attachments`; `quotes` (supplier, RFQ, validity, status) + `quote_lines` + `quote_add_ons`; `orders` (from accepted quote, totals split product/VAT/shipping/services/discounts) + `order_items` + `order_status_history`. Payments are an optional `payments` module (off by default in Phase 1).

**Logistics:** `vehicles`, `shipments` (order, carrier company, pickup/drop geo, cargo, status, OTP hash) + `shipment_events` + `delivery_proofs`.

**Engagement & platform:** `notifications` + `notification_preferences`, `conversations` + `messages`, `reviews`, `reports`, `files` + `file_links` (storage abstraction), `audit_logs`, `settings`, `translations` (admin-managed UI strings), `content_banners`.

## 3. ERD (Mermaid)

```mermaid
erDiagram
  USERS ||--o{ COMPANY_MEMBERS : belongs
  COMPANIES ||--o{ COMPANY_MEMBERS : has
  USERS ||--o{ SESSIONS : owns
  USERS ||--o{ USER_ROLES : assigned
  ROLES ||--o{ USER_ROLES : grants
  ROLES ||--o{ ROLE_PERMISSIONS : includes
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : maps
  COUNTRIES ||--o{ GOVERNORATES : has
  GOVERNORATES ||--o{ CITIES : has
  COMPANIES }o--|| CITIES : located
  TAXONOMY_SCHEMES ||--o{ TAXONOMY_NODES : defines
  TAXONOMY_NODES ||--o{ TAXONOMY_NODES : parent
  TAXONOMY_NODES ||--o{ ATTRIBUTE_DEFINITIONS : describes
  ATTRIBUTE_DEFINITIONS ||--o{ ATTRIBUTE_OPTIONS : has
  BRANDS ||--o{ PRODUCTS : brands
  TAXONOMY_NODES ||--o{ PRODUCTS : classifies
  PRODUCTS ||--o{ PRODUCT_ATTRIBUTE_VALUES : has
  ATTRIBUTE_DEFINITIONS ||--o{ PRODUCT_ATTRIBUTE_VALUES : typed-by
  COMPANIES ||--o{ SUPPLY_OFFERS : offers
  PRODUCTS ||--o{ SUPPLY_OFFERS : offered-as
  SUPPLY_OFFERS ||--o{ PRICE_TIERS : tiered
  SUPPLY_OFFERS ||--o{ OFFER_ADD_ONS : bundles
  COMPANIES ||--o{ SERVICES : provides
  SERVICES ||--o{ SERVICE_COVERAGE : covers
  COMPANIES ||--o{ RFQS : requests
  RFQS ||--o{ RFQ_ITEMS : contains
  RFQS ||--o{ RFQ_RECIPIENTS : sent-to
  RFQS ||--o{ QUOTES : receives
  COMPANIES ||--o{ QUOTES : submits
  QUOTES ||--o{ QUOTE_LINES : lines
  QUOTES ||--o{ QUOTE_ADD_ONS : extras
  QUOTES ||--o{ ORDERS : converts-to
  ORDERS ||--o{ ORDER_ITEMS : contains
  ORDERS ||--o{ ORDER_STATUS_HISTORY : tracked
  ORDERS ||--o{ SHIPMENTS : shipped-as
  COMPANIES ||--o{ SHIPMENTS : carries
  SHIPMENTS ||--o{ SHIPMENT_EVENTS : events
  USERS ||--o{ NOTIFICATIONS : receives
  USERS ||--o{ AUDIT_LOGS : acts
  FILES ||--o{ FILE_LINKS : attached-to
```

## 4. Key design rules

- **PKs:** `INTEGER PRIMARY KEY` (PG: `BIGINT GENERATED ALWAYS AS IDENTITY` — same migration SQL with a dialect note). **FKs** everywhere; `ON DELETE RESTRICT` for trading data, `CASCADE` only for junction rows. **Soft delete** (`deleted_at`) for companies/products/RFQs; hard delete only for sessions/audit retention.
- **Uniqueness:** `users(email)`, `users(phone)`, `products(sku)`, `taxonomy_nodes(scheme_id, code)`, `company_members(company_id, user_id)`, `price_tiers(offer_id, min_qty)`.
- **Indexes:** FKs, `products(status, taxonomy_node_id)`, `supply_offers(product_id, company_id)`, `rfqs(status, buyer_company_id)`, `quotes(rfq_id)`, `orders(status)`, FTS on `products(name_ar, name_en, description)`.
- **Money:** `NUMERIC(14,2)` + `currency` (ISO 4217) + `unit` FK; totals always split (net / VAT / shipping / services / discount / grand) — never a single opaque number.
- **Bilingual:** `*_ar` / `*_en` columns on all user-facing entities; UI strings in `translations` (admin-editable).
- **Audit:** `created_at/updated_at` on all tables; `audit_logs` for mutations; `order_status_history` + `shipment_events` for lifecycle.
- **Migrations:** ordered `db/migrations/NNN_*.sql`, tracked in `schema_migrations`; seed via `db/seed.js` (idempotent).

## 5. Data dictionary (summary)

Full column-level dictionary is generated from the migrations (`backend/db/migrations/*.sql` are the authoritative dictionary). Highlights:

| Table | Purpose | Key columns |
|---|---|---|
| `users` | Individual accounts | email/phone unique, password_hash (bcrypt), status, is_verified |
| `companies` | Business entities (12 types) | name_ar/en, legal_name, type, geo FKs, commercial_reg, tax_id, verification_status |
| `company_members` | Multi-user companies | company_id, user_id, role_in_company (owner/admin/member) |
| `taxonomy_nodes` | 6-scheme tree | scheme_id, parent_id, code, level, name_ar/en, status, sort_order, source_ref |
| `products` | Catalog | sku unique, taxonomy_node_id, brand_id, model, origin_country, status |
| `supply_offers` | Supplier offers | company_id, product_id, price, currency, moq, stock_qty, lead_days, warranty, valid_until |
| `services` | Service listings | company_id, service_type, specialization, pricing_mode, duration_days |
| `rfqs` / `quotes` / `orders` | Trading core | status enums, blind flag, totals split, deadline/validity |
| `shipments` | Logistics | carrier_company_id, pickup/drop geo, otp_hash, status |
| `audit_logs` | Compliance | actor_id, action, entity, entity_id, before/after JSON, ip |

## 6. Migration from legacy `industrix.db`

`taxonomy_nodes` (654) → `taxonomy_nodes` (scheme `product`, codes preserved) · `brands` (271) → `brands` · `products` (7) + JS `PRODUCTS` (13) → `products` + `supply_offers` (dev seed) · `user_types` (11) → `roles` (mapped) · `companies` (4) → `companies` (dev seed). Legacy `users` are **not** migrated (weak hashes) — demo users are re-created with bcrypt.
