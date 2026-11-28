# INDUSTRIX — System Architecture (Phase 2)

## 1. Decision summary

| Layer | Choice | Why |
|---|---|---|
| Backend | **Node.js 22 + Express 4**, REST `/api/v1`, modular monolith | Zero native deps for dev (built-in `node:sqlite`); production runs the same code on managed PostgreSQL through the `pg` driver. |
| Primary DB (production) | **PostgreSQL 15+** (tested on 16 and 19) | Relations, transactions, constraints, JSONB dynamic attributes, FTS with Arabic, RLS, migrations. SQLite is dev/test only and is refused in production. |
| Dev/test DB | **SQLite via `node:sqlite`** (same SQL, same migrations) | Runs anywhere with no install; schema is written PG-compatible. |
| Auth | **JWT access + hashed refresh tokens** (bcrypt), RBAC | Centralized; no sensitive logic in clients. |
| Web platform | **Responsive vanilla JS SPA** (`web/`) — no build step | Runs immediately; shares tokens + API with admin. |
| Admin dashboard | **Vanilla JS SPA** (`admin/`) on the same API | RBAC-gated routes; real counts, no mock numbers. |
| Mobile | **Flutter** (`mobile/`, Clean Architecture) | Android-first, iOS-ready structure; consumes the same API. |
| Files | **Storage abstraction** (local disk now, S3/GCS interface ready) | No vendor lock-in. |
| Search | **PostgreSQL FTS** now (tsvector, Arabic + English, typo-tolerant via trigram) | No extra service until volume demands it (Meilisearch later). |
| Cache/queue | Deferred (Redis/BullMQ) — documented, not required for MVP scale | Avoid premature ops cost. |

**Firebase/Firestore was evaluated and rejected as the primary store** (see `02-database-design.md` §2): weak relational integrity for RFQ→quote→order chains, limited multi-field queries/joins, security-rules complexity, and cost unpredictability at catalog scale. The storage abstraction keeps a future Firebase Storage swap possible without touching business logic.

## 2. Monorepo layout

```
industrix/
├── design-tokens.json          # Single source of truth for color/type/space (all clients)
├── docs/                       # Audit, architecture, DB, design system, API, roadmap
├── backend/                    # Node API (modular monolith)
│   ├── src/                    #   app, db, auth, rbac, validation, audit, files, search
│   │   └── routes/             #   one router per domain (auth, companies, products, rfqs…)
│   ├── db/migrations/          #   ordered SQL migrations (SQLite + PG compatible)
│   ├── db/seed.js              #   imports legacy taxonomy/brands + demo seed
│   └── test/                   #   node:test API tests (real HTTP, ephemeral DB)
├── web/                        # Public web platform (served by backend at /)
├── admin/                      # Admin dashboard (served at /admin)
├── mobile/                     # Flutter app (Clean Architecture)
└── index.html / app.js / …     # Legacy prototype (preserved, reference only)
```

## 3. Backend module map (modular monolith)

`identity` (users, roles, sessions) · `organizations` (companies, members, verification) · `geo` (countries/governorates/cities) · `taxonomy` (6 schemes + dynamic attributes) · `catalog` (brands, products) · `supply` (offers, tiers, add-ons) · `services` (service listings, coverage, pricing) · `trading` (RFQ, quotes, compare, orders) · `logistics` (vehicles, shipments, OTP proof) · `engagement` (notifications, messages, reviews, reports) · `platform` (files, audit, settings, translations, reports).

Each module = `routes/<domain>.js` + shared `db.js`/`auth.js`/`rbac.js`/`validation.js`. Business rules live **only** in the backend; clients render + call the API. Repository pattern is expressed as data-access functions per module (no ORM lock-in), so SQLite (dev/test) and PostgreSQL (production) run the same route code — the driver is selected by `DATABASE_URL` alone.

## 4. Cross-cutting concerns

- **API versioning:** `/api/v1/…`; breaking changes → `/api/v2`.
- **Validation:** `zod` schemas at the edge; DB constraints as second line.
- **Errors:** `{ error: { code, message, details? } }` with stable codes; never leak stack traces.
- **Audit:** `audit_logs` on every mutating admin/trading action (actor, entity, before/after, IP).
- **Security:** helmet, CORS allowlist, rate limiting (auth + RFQ), bcrypt(12), JWT (15 min) + rotating refresh (30 d, hashed), file type/size validation, parameterized SQL only.
- **Config:** env vars only (`.env.example`); secrets never in code or mobile bundles.
- **Logging:** structured JSON logs with request IDs.
- **Pagination:** `?page=&limit=` (default 20, max 100) + `total` in every list response.
- **i18n:** `Accept-Language` + `?lang=ar|en`; all user-facing strings from centralized dictionaries (web/admin `app.js`, Flutter `app_strings.dart`, backend error messages bilingual).
- **Themes:** token-driven light/dark on every client; persisted user preference; system default.

## 5. Data flow (happy path)

Factory creates **RFQ** (items + specs + delivery + deadline) → backend matches suppliers by taxonomy/activities → suppliers submit **quotes** (price split: product / VAT / shipping / install / commissioning / discounts) → factory **compares** (side-by-side totals, no hidden costs) → accepts → **order** created → supplier confirms → **shipment** (carrier quote → vehicle → OTP-gated delivery proof) → optional **service order** (install/maintenance) → reviews + notifications throughout. Every transition writes `audit_logs` + `notifications`.

## 6. Environments & deployment

- **Dev:** `node src/server.js` (SQLite file `backend/data/industrix.db`), web at `/`, admin at `/admin`, API at `/api/v1`.
- **Test:** ephemeral SQLite + `node --test`.
- **Prod (Phase 10):** managed PostgreSQL + private object storage (Supabase, replaceable driver) + Cloud Run behind Google-managed TLS; migrations run as a Cloud Run Job before the new revision takes traffic; backups via the provider with a documented, still-unexecuted restore drill. See `docs/10-secrets-and-environments.md` and `docs/11-runbook.md`.
