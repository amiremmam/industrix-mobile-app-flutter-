# INDUSTRIX — Roadmap & Phase Status

| Phase | Scope | Status |
|---|---|---|
| 1 — Audit & requirements | `00-repository-audit.md` | ✅ Done |
| 2 — Architecture / DB / API | `01`, `02`, `04` + migrations + seed | ✅ Done (SQLite dev/test; one interface over SQLite/PostgreSQL) |
| 3 — Design system | `03` + `design-tokens.json` + contrast tests | ✅ Done |
| 4 — Backend | Auth/RBAC, all domain routes, validation, audit, files, search | ✅ Done (see `backend/README.md`) |
| 5 — Web platform | Responsive AR/EN + light/dark, real API flows | ✅ Done (`web/`) |
| 6 — Flutter app | Clean Architecture, theme, l10n, API client, core screens | ✅ Code complete: `flutter analyze` clean, widget tests pass, and CI builds a **dev-flavor APK** (not a store AAB). Signed AAB requires the manual `release-android` workflow with owner secrets. iOS build pending macOS |
| 7 — Admin dashboard | Stats, users, companies, taxonomy, products, RFQ/orders, audit | ✅ Done (`admin/`) |
| 8 — DB integration | PG provisioning + prod migrations | ✅ Code + CI verified: migrations, idempotency, seed re-run, parity and isolation suites all run against a **real `postgres:16.4` service container**; restart persistence and concurrency proven. Managed cloud instance + backup/restore drill **pending owner**. See `phase-8-acceptance-report.md` |
| 9 — Testing & QA | API, E2E, security, isolation, contrast, Flutter tests | 🔶 **103 backend tests** (incl. a 13-case isolation/BOLA matrix, live-server E2E, production config guards) + Flutter tests, all green in CI. **Phase not accepted — security or isolation gap remains**: seven BOLA holes were found and fixed, but staging/device/iOS evidence is missing. See `phase-9-acceptance-report.md` |
| 10 — Deployment & docs | Prod env, backups, monitoring, API/DB docs | 🔶 Pipeline code-complete and CI-verified: fail-closed preflight, pinned secret versions, migrate-before-traffic, smoke test, rollback policy. **No live deploy performed**; image never built in CI. See `phase-10-deployment-readiness.md` |

## Acceptance checklist (mapped to brief §14)

- [x] Backend unified, single DB, centralized rules/RBAC/validation
- [x] Web platform + admin dashboard (real data, no dead buttons)
- [x] Flutter app builds — CI produces a dev-flavor APK per commit; **a signed store AAB is manual and has not been produced**
- [x] AR/EN + RTL/LTR + light/dark on web/admin (Flutter scaffolded identically)
- [x] Brand identity from logo; contrast AA-verified by test
- [x] Users/companies/RBAC, 6-scheme taxonomy, dynamic attributes, supply vs services split
- [x] RFQ → quotes → compare → orders → shipments (OTP proof), search, notifications, files, audit, reports
- [x] Security baseline: fail-fast prod config, CORS allowlist, `npm audit --audit-level=high` clean, tokens in platform secure storage. **This is not a claim of zero vulnerabilities** — see the Phase 9 report's scope section
- [x] Release signing path implemented and verified in CI (secrets provisioning pending)
- [ ] Production DB live + payments (optional module, off by default) — Phase 8/10

## How to run (dev)

```bash
cd backend && npm install && npm run migrate && npm run seed && npm start
# → API http://localhost:4000/api/v1 · Web http://localhost:4000/ · Admin http://localhost:4000/admin
cd backend && npm test      # 103 tests (SQLite)
cd backend && npm run test:pg   # parity + isolation on $DATABASE_URL
```
