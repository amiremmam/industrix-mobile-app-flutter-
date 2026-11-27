# INDUSTRIX — API Contract v1 (Phase 2)

Base: `/api/v1` · Auth: `Authorization: Bearer <JWT>` · Errors: `{ "error": { "code": "…", "message": "…", "details": {} } }` · Lists: `{ "data": [], "page": 1, "limit": 20, "total": 0 }` · Lang: `?lang=ar|en` or `Accept-Language`.

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /health` | — | Liveness + DB check |
| `POST /auth/register` · `POST /auth/login` · `POST /auth/refresh` · `POST /auth/logout` | — / ✓ | Account + JWT + rotating refresh |
| `GET /me` · `PATCH /me` | ✓ | Profile |
| `GET /users` · `GET /users/:id` · `PATCH /users/:id/status` | admin | User management |
| `GET /companies` · `POST /companies` · `GET /companies/:id` · `PATCH /companies/:id/verify` | ✓ / admin | Companies + verification workflow |
| `GET /geo/governorates` · `GET /geo/cities?governorate_id=` | — | Egypt geo (27 governorates) |
| `GET /taxonomy/schemes` · `GET /taxonomy/nodes?scheme=&parent_id=` · `POST /taxonomy/nodes` (admin) | — / admin | 6-scheme taxonomy, admin-editable |
| `GET /brands` · `GET /products` (search/filter/paginate) · `GET /products/:id` · `POST /products` (admin/staff) | — / staff+ | Catalog + FTS search |
| `GET /products/:id/offers` · `POST /offers` | — / supplier | Supply offers + tiers + optional add-ons |
| `GET /services` · `POST /services` | — / provider | Independent service listings |
| `POST /rfqs` · `GET /rfqs` · `GET /rfqs/:id` · `PATCH /rfqs/:id/status` | ✓ | RFQ lifecycle (blind/opt-in) |
| `POST /rfqs/:id/quotes` · `GET /rfqs/:id/quotes` · `GET /rfqs/:id/compare` | supplier / buyer | Quotes + side-by-side comparison (split totals) |
| `POST /quotes/:id/accept` → creates order · `GET /orders` · `GET /orders/:id` · `PATCH /orders/:id/status` | ✓ | Orders + status history |
| `POST /orders/:id/shipments` · `GET /shipments` · `POST /shipments/:id/events` · `POST /shipments/:id/proof` (OTP) | carrier/buyer | Logistics + OTP delivery proof |
| `GET /notifications` · `PATCH /notifications/:id/read` | ✓ | Notifications |
| `POST /files` (multipart) · `GET /files/:id` | ✓ | File upload/download (validated) |
| `GET /admin/stats` · `GET /admin/audit` · `GET /admin/reports/*` | admin | Dashboard stats, audit, reports (real counts) |

**Status enums** (stable, bilingual labels in clients): RFQ `draft→open→quoted→awarded→closed|cancelled`; quote `submitted→accepted|rejected|expired`; order `confirmed→preparing→shipped→delivered→completed|cancelled`; shipment `booked→picked→in_transit→out_for_delivery→delivered|failed`.
