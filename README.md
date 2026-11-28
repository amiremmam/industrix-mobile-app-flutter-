# INDUSTRIX — B2B Industrial Platform

Industrial B2B ecosystem (Egypt-first): factories ↔ suppliers ↔ service providers ↔ logistics, with RFQ → quotes → compare → orders → shipments.

## Status (read this first)

The **production foundation is implemented and verified in CI**, but the product is
**not commercially launched**: it has never been deployed to a live environment,
never run on a physical device, and no signed store artifact exists.

**→ [docs/STATUS.md](docs/STATUS.md) is the single source of truth** for what is
done, what was verified and where, and what is still pending owner action. It uses
six explicit evidence labels and separates "code exists" from "deployed".

The phase-by-phase narrative is in
[docs/08-production-foundation-report.md](docs/08-production-foundation-report.md),
with per-phase acceptance in
[docs/phase-8-acceptance-report.md](docs/phase-8-acceptance-report.md),
[docs/phase-9-acceptance-report.md](docs/phase-9-acceptance-report.md) (verdict:
**not accepted**) and
[docs/phase-10-deployment-readiness.md](docs/phase-10-deployment-readiness.md).

Do not describe this project as production-ready until step 5 of
[docs/11-runbook.md](docs/11-runbook.md) has been completed by a human against the
real staging deployment.

## Architecture (mandatory, do not change casually)

- **Firebase Authentication** owns accounts, email verification, password reset,
  FCM and App Check. Never passwords in our database.
- The **Node backend** owns every business rule, permission and trading flow.
- **Managed PostgreSQL (Supabase)** is the production source of truth; SQLite is
  for development and tests only.
- **Supabase Storage** (private bucket, signed URLs) behind a replaceable driver.
- **Docker on Google Cloud Run**, separate staging and production services.
- **Never Firestore** for RFQ, prices, quotes, orders or shipments.

## Structure
- `backend/` — unified Node API (`/api/v1`) on SQLite (dev) or PostgreSQL (deployed).
  `cd backend && npm ci && cp .env.example .env && npm run migrate && npm run seed && npm start`
- `web/` — responsive web platform (served at `/`)
- `admin/` — admin dashboard (served at `/admin`)
- `mobile/` — Flutter app (Clean Architecture; requires Flutter SDK to build)
- `docs/` — `STATUS.md` first, then audit, architecture, database (ERD), design system, API contract, roadmap, secrets, runbook
- `design-tokens.json` — single source of truth for brand colors/type/space
- `index.html` / `app.js` / `styles.css` / `industrix.db` / `industrx-professional-logo.png` — legacy prototype + reference data (preserved)

## Quick commands

```bash
# Backend (118 tests: SQLite suite, real-PostgreSQL suite, isolation matrix, Firebase identity, uploads, logging)
cd backend && npm ci && npm run migrate && npm run seed && npm test

# Flutter (analyze + widget tests + dev APK)
cd mobile && flutter pub get && flutter analyze --no-fatal-infos && flutter test
flutter build apk --debug --flavor dev --dart-define=API_BASE_URL=http://10.0.2.2:4000/api/v1
```

## Docs
- [Production foundation report](docs/08-production-foundation-report.md) · [Legacy replacement map](docs/09-legacy-replacement.md) · [Secrets & environments](docs/10-secrets-and-environments.md) · [Deployment runbook](docs/11-runbook.md)
- [Repository audit](docs/00-repository-audit.md) · [Architecture](docs/01-architecture.md) · [Database](docs/02-database-design.md) · [Design system](docs/03-design-system.md) · [API contract](docs/04-api-contract.md) · [Roadmap](docs/05-roadmap-and-phases.md)
