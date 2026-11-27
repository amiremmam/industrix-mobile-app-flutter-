# INDUSTRIX — B2B Industrial Platform

Industrial B2B ecosystem (Egypt-first): factories ↔ suppliers ↔ service providers ↔ logistics, with RFQ → quotes → compare → orders → shipments.

## Structure
- `backend/` — unified Node API (`/api/v1`), SQLite dev / PostgreSQL-ready. Run: `cd backend && npm install && npm run migrate && npm run seed && npm start`
- `web/` — responsive web platform (served at `/`)
- `admin/` — admin dashboard (served at `/admin`)
- `mobile/` — Flutter app (Clean Architecture; requires Flutter SDK to build)
- `docs/` — audit, architecture, database (ERD), design system, API contract, roadmap
- `design-tokens.json` — single source of truth for brand colors/type/space
- `index.html` / `app.js` / `styles.css` / `industrix.db` / `industrx-professional-logo.png` — legacy prototype + reference data (preserved)

## Docs
- [Repository audit](docs/00-repository-audit.md) · [Architecture](docs/01-architecture.md) · [Database](docs/02-database-design.md) · [Design system](docs/03-design-system.md) · [API contract](docs/04-api-contract.md) · [Roadmap](docs/05-roadmap-and-phases.md)
