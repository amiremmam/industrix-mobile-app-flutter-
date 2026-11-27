# INDUSTRIX — Design System (Phase 3)

Source: `industrx-professional-logo.png` — geometric IX monogram (navy / blue / sky on white), bold INDUSTRIX wordmark, letterspaced "B2B INDUSTRIAL PLATFORM". Tokens live in `design-tokens.json` (single source of truth for web, admin, Flutter).

## 1. Color (from the logo, not invented)

| Token | Hex | Role |
|---|---|---|
| `brand.navy` | `#0A2A5E` | Primary dark — headers, hero, footer. White text 13.95:1 ✓ |
| `brand.navy2` | `#124A8C` | Gradient partner. White text 8.81:1 ✓ |
| `brand.blue` | `#0066BB` | Primary action / links. White text 5.80:1 ✓ · blue text on white 5.80:1 ✓ |
| `brand.sky` | `#22BBFF` | Accent **on navy/dark only** (6.39:1 on navy ✓). White-on-sky 2.18:1 ✗ — never body text. |
| Light bg / surface / border | `#F3F5F9` / `#FFFFFF` / `#E5E9F0` | App background / cards / dividers |
| Light text / secondary | `#0F172A` / `#475569` | 17.85:1 / 7.58:1 on white ✓ (legacy `#64748B` on `#F3F5F9` = 4.36:1 ✗ — corrected) |
| Dark bg / surface / border | `#0C1526` / `#131F36` / `#22314E` | Dark theme |
| Dark text / secondary | `#E8EEF8` / `#93A5C4` | 14.11:1 / 6.59:1 on dark surface ✓ |
| Success / warning / danger / info | `#15803D` / `#B45309` / `#B91C1C` / `#0369A1` (+ tinted bgs with dark text 6–8:1 ✓) | Always paired with icon + label, never color alone |

**Hard rules:** no white text on light/sky backgrounds; no dark text on dark backgrounds; text over gradients/images needs a scrim; every status = color + icon + text. All pairs above meet **WCAG 2.2 AA** (verified by script — see `backend/test/contrast.test.js`).

## 2. Typography, spacing, shape

- **Font:** Cairo (Arabic + Latin) everywhere; system fallback. Scale: display 28 / title 20 / heading 16 / body 14 (lh 1.7 for Arabic readability) / caption 12 / small 11.
- **Spacing:** 4pt base (4/8/12/16/20/24/32/40/48). **Radius:** 8/12/16/24/pill. **Shadows:** navy-tinted sm/md/lg. Touch targets ≥ 44px.

## 3. Components (shared across web / admin / Flutter)

Buttons (primary/ghost/danger, loading + disabled states) · inputs/selects/textarea (label + error text) · cards (product, company, offer, RFQ, order, shipment) · data tables (admin) · dialogs/sheets · toasts · badges/status chips (icon+text) · pagination · empty/error/loading/skeleton states · bottom nav (mobile) / sidebar+topbar (web/admin).

**Layout discipline:** tables/filters for dense data (admin, compare), cards only where content is heterogeneous (catalog). No card-walls without reason.

## 4. Light / Dark / AR / EN

- **Themes:** full token swap (not just background). Toggle in header/profile; persisted (`ix_theme`); system default; every screen verified in both.
- **Languages:** `ar` (RTL, default for Egypt) ↔ `en` (LTR). `dir` + `lang` switch on `<html>`; layout mirrors (nav, tables, sheets); numbers/dates locale-formatted; all strings from centralized dictionaries — zero hardcoded UI strings in views.
- **Contrast in both modes** is part of acceptance (automated test + manual checklist in `05-roadmap-and-phases.md`).

## 5. Brand usage

Logo on white/navy only (never on sky or busy backgrounds); clear space = height of "I"; minimum size 24px (icon) / 120px (lockup). Industrial, technical, restrained — no stock-photo clichés, no emoji-as-icon in production UI (legacy prototype emojis are replaced by a proper icon set in web/admin/Flutter).
