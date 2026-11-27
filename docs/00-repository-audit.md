# INDUSTRIX — Repository Audit (Phase 1)

**Date:** 2026-11-27 · **Branch:** `arena/0ea29feb-industrix-mobile-app-flutter` (from `main@07b6155`) · **Auditor:** Agent Mode

## 1. Repository contents (verified by direct inspection)

| File | Size / lines | What it actually is |
|---|---|---|
| `README.md` | 31 bytes | Only the repo title. No docs, no setup, no architecture. |
| `index.html` | 110 lines | Mobile-width (430px) single-page shell: splash, auth screen, Leaflet map picker, topbar, bottom nav, cart FAB. Arabic RTL, Cairo font. |
| `styles.css` | 335 lines | Design tokens in `:root` (navy/blue/sky + light/dark via `body.dark`). Partial dark coverage. |
| `app.js` | 4,455 lines / ~336 KB | Entire application logic + hardcoded mock data. No modules, no build, no tests. |
| `industrix.db` | 270 KB SQLite | 11 tables (see §3). **Not read by `app.js` at all** — orphaned reference DB. |
| `industrx-professional-logo.png` | 1.9 MB, 1920×1920 | Official logo: geometric "IX" monogram + INDUSTRIX wordmark + "B2B INDUSTRIAL PLATFORM" tagline. |

**There is no Flutter code, no backend, no API, no admin dashboard, no `pubspec.yaml`, no `package.json`, no tests, no CI, no `.gitignore`, no env config, no migrations.** The repo name says "flutter" but the content is a vanilla-JS web prototype.

## 2. Current project status

A **functional UX prototype (v3.0.0 / 3.5.0)** of a B2B industrial procurement app, not a production system:

- **Roles:** factory (buyer) + supplier portals, plus technician/consultant/logistics concepts, demo quick-login, role switching.
- **Flows implemented in JS:** product catalog (13 hardcoded products, 4 tracks: parts/MRO/raw/machines), multi-supplier offers with price tiers, mixed cart, quote comparison table, RFQ list, purchase orders with step tracking, shipping trips with courier + OTP gate, technician visit stages, notifications, chat sheet, settings (dark mode, AR/EN toggle, demo mode), Leaflet map picker + Nominatim/Photon geocoding.
- **Data:** 100% `localStorage` (`ix_db_*`) + hardcoded constants (`PRODUCTS`, `SUPPLIER_LEADS`, `RFQS`, `ORDERS`, `TECHNICIANS`, `MACHINE_TREE`, `AXES`…). Nothing is persisted server-side; nothing survives across devices/users.
- **Auth:** plain password field, no hashing in JS, session in `localStorage`, demo accounts (`DEMO_ACCOUNTS`). No JWT, no refresh, no RBAC enforcement (a `PERMS` map exists in JS but is client-side only).

## 3. The SQLite reference DB (`industrix.db`)

Tables: `user_types` (11 rows), `companies` (4), `users` (6), `brands` (271), `taxonomy_nodes` (654), `taxonomy_node_brands` (996), `products` (7), `product_offers` (4), `user_interests` (5), `notifications` (3).

**Valuable:** the taxonomy tree (15 roots, 5 levels, bilingual `label_ar`/`label_en`, hierarchical `code` like `1.1.1.1.1`) and the 271-brand list are real, structured seed data. The 7 products / 4 offers are coherent demo data (PLC, cable, pump, valve, gear oil, steel plate…).

**Problems:**
- Single product-only taxonomy. No separation of sectors / activities / services / specializations / requirements as required.
- `users.password_hash` is unsalted SHA-256 and **identical for all 6 users** — must never be reused.
- `companies` is minimal (no geo FKs, no verification workflow, no members, no activities).
- No services, RFQ, quotes, orders, shipments, files, audit, roles/permissions, currencies, units, dynamic attributes, translations, or geo tables. The entire trading core (RFQ → quote → order → shipment) exists only in JS mock objects.
- No `PRAGMA foreign_keys` guarantee, no migrations, no indexes beyond a few, `status` values are free text.

## 4. Reusable components (keep / migrate)

| Asset | Decision |
|---|---|
| Logo + brand colors (navy `#0A2A5E`, blue `#0066BB`, sky `#22BBFF`) | **Keep.** Extracted to `design-tokens.json`. Logo pixel analysis confirms navy/blue/sky on white. |
| Cairo font, RTL-first Arabic UX | **Keep** as the Arabic typeface; add proper EN/LTR layout. |
| Taxonomy seed (654 nodes) + brands (271) | **Migrate** as `product` scheme seed (see `backend/db/seed.js`). |
| Domain rules in `app.js` (blind RFQ, opt-in leads, tiered pricing, VAT 14%, mixed cart, compare, OTP delivery gate, technician stages, shipping leads) | **Port to backend** as business rules; UI logic stays out of the API. |
| `user_types` concept (11 types) | **Refine** into RBAC roles + company types (see `02-database-design.md`). |
| Dark-mode + i18n skeleton (`body.dark`, `TR`/`I18N`, `ix_lang`/`ix_dark`) | **Rebuild properly** as a theme system + centralized localization (no hardcoded strings in views). |

## 5. Conflicts & problems found

1. **No Flutter / backend / admin** despite the brief — greenfield build required.
2. **Two disconnected data worlds:** JS mock data (13 products) vs SQLite (7 products). Neither is authoritative. → New backend DB is the single source; both seeds are migrated as *dev seed only*.
3. **Security:** client-only permissions, unsalted hashes, `localStorage` sessions, demo login, direct Nominatim calls from the browser, no input validation, no rate limiting, no audit trail. → Centralized auth/RBAC/validation/audit in backend.
4. **Contrast defect in legacy CSS:** `--mut:#64748B` on `--bg:#F3F5F9` = **4.36:1 — fails WCAG AA** for body text. Fixed in tokens (`textSecondary #475569` = 7.58:1 on white). Sky `#22BBFF` with white text = 2.18:1 — sky is restricted to dark surfaces.
5. **i18n is partial:** many Arabic strings hardcoded in templates; EN coverage incomplete; no RTL/LTR mirroring system. → Centralized `ar`/`en` dictionaries + `dir` switching.
6. **Dark mode is partial:** many hardcoded colors (e.g. `.topbar` navy, `.sheet` white) bypass tokens. → Full token-driven themes.
7. **No scalability:** single 4,455-line file, no pagination, no search index, no file handling, no error/empty/loading states system.
8. **Egypt scope:** legacy data is 10th-of-Ramadan-centric; geo model must cover all 27 governorates + cities from day one.

## 6. Missing requirements (gap list)

Backend/API · Flutter app · responsive web platform · admin dashboard · real auth + RBAC · companies with members/verification · 6-way taxonomy · dynamic product attributes · independent supply offers & services · full RFQ/quote/compare/order lifecycle · logistics/shipments · search engine · notifications + messaging · file storage abstraction · audit log · reports · tests · deployment docs. **All are built in this delivery** (see `05-roadmap-and-phases.md` for phase mapping).

## 7. Preservation decision

Legacy files (`index.html`, `app.js`, `styles.css`, `industrix.db`, logo) are **preserved untouched** at repo root as the reference prototype. New system lives in `backend/`, `web/`, `admin/`, `mobile/`, `docs/`. Nothing was deleted. The legacy prototype remains runnable by opening `index.html` (it needs internet for fonts/Leaflet).
