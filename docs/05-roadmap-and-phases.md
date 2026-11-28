# INDUSTRIX — Roadmap & Phase Status

| Phase | Scope | Status |
|---|---|---|
| 1 — Audit & requirements | `00-repository-audit.md` | ✅ Done |
| 2 — Architecture / DB / API | `01`, `02`, `04` + migrations + seed | ✅ Done (SQLite dev; PG-ready SQL) |
| 3 — Design system | `03` + `design-tokens.json` + contrast tests | ✅ Done |
| 4 — Backend | Auth/RBAC, all domain routes, validation, audit, files, search | ✅ Done (see `backend/README.md`) |
| 5 — Web platform | Responsive AR/EN + light/dark, real API flows | ✅ Done (`web/`) |
| 6 — Flutter app | Clean Architecture, theme, l10n, API client, core screens | ✅ Complete: `flutter analyze` clean, 14 tests pass, **release APKs built, verified and published** by the `Flutter APK` workflow. iOS build pending macOS |
| 7 — Admin dashboard | Stats, users, companies, taxonomy, products, RFQ/orders, audit | ✅ Done (`admin/`) |
| 8 — DB integration | PG provisioning + prod migrations + seed | 🔶 Prep done: portable SQL (`CURRENT_TIMESTAMP`, `ON CONFLICT`), `docker-compose.yml` (PG16), `backend/db/PG-CUTOVER.md`; live PG cutover pending infra |
| 9 — Testing & QA | API tests, contrast tests, Flutter widget tests, RTL/LTR checklists | ✅ 27 API/contrast tests + 14 Flutter unit/widget tests pass in CI; physical-device QA still pending |
| 10 — Deployment & docs | Prod env, backups, monitoring, API/DB docs | 🔶 `Dockerfile` + CI (`.github/workflows/ci.yml`) + runbook done; prod infra pending |

## Acceptance checklist (mapped to brief §14)

- [x] Backend unified, single DB, centralized rules/RBAC/validation
- [x] Web platform + admin dashboard (real data, no dead buttons)
- [x] Flutter app builds and installs — release APKs published per commit (arm64-v8a / armeabi-v7a / x86_64); debug-keystore signed
- [x] AR/EN + RTL/LTR + light/dark on web/admin (Flutter scaffolded identically)
- [x] Brand identity from logo; contrast AA-verified by test
- [x] Users/companies/RBAC, 6-scheme taxonomy, dynamic attributes, supply vs services split
- [x] RFQ → quotes → compare → orders → shipments (OTP proof), search, notifications, files, audit, reports
- [ ] Production DB live + payments (optional module, off by default) — Phase 8/10

## How to run (dev)

```bash
cd backend && npm install && npm run migrate && npm run seed && npm start
# → API http://localhost:4000/api/v1 · Web http://localhost:4000/ · Admin http://localhost:4000/admin
cd backend && npm test   # API + contrast tests
```
