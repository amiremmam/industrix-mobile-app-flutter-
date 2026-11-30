# Phase 12 — Mandatory Test Matrix

Every row below was produced by reading the **actual test names** in the repository,
not by recalling what I intended to write. Where a requirement is only partly covered,
it says so and names the gap.

Evidence for the whole document:

| Command | Result | Skips |
|---|---|---|
| `cd backend && npm test` | **226 / 226 pass** | 0 |
| `cd backend && npm run test:pg` | **108 / 108 pass** | 0 |
| `cd backend && npm audit --audit-level=high` | **0 vulnerabilities** | — |
| `cd backend && npm run test:e2e` | included in `npm test` | 0 |

Local runs. **Not** CI: the last green CI run is `46199297951` at `0b6fdde`; the
commits from this work have not been through CI.

---

## Backend / API tests required by the spec

| # | Requirement | Test that proves it | File |
|---|---|---|---|
| 1 | Admin creates a Master Product | `master product: a created product is invisible in the public catalog until approved` · `master product: a client cannot publish by setting status in the body` | `master-product.test.js` |
| 2 | Supplier creates and edits its own interest profile | `interests: a supplier saves its own profile and reads it back` | `matching.test.js` |
| 3 | Supplier cannot edit another company's profile | `interests: another company cannot edit or read your profile` · `interests: a non-owner member may read but not edit` | `matching.test.js` |
| 4 | Matching returns only eligible suppliers | `matching: a matching supplier is returned and a non-matching one is excluded` · `matching: an out-of-area supplier is excluded by the geographic policy` | `matching.test.js` |
| 5 | A non-matching supplier receives no request | `phase4: a matched request auto-addresses exactly the eligible suppliers` (asserts `rfq_recipients` contains only eligible) · Definition of Done §5 | `offers-pricing.test.js` · `definition-of-done.test.js` |
| 6 | A matched supplier receives an In-App Notification | `matching: a matched supplier receives one in-app notification with a working deep link` | `matching.test.js` |
| 7 | Duplicate notifications are prevented | `matching: re-running the match does not duplicate notifications` | `matching.test.js` |
| 8 | Supplier opens the correct product/RFQ deep link | `matching: a matched supplier receives one in-app notification with a working deep link` (asserts `deep_link === /rfqs/:id`) · Definition of Done §6 (the buyer fetches that link and gets 200) | `matching.test.js` · `definition-of-done.test.js` |
| 9 | Supplier submits an offer | `phase6: the offer carries shipping, installation, lead time and warranty` · `phase6: priced delivery per governorate is accepted and lands in the area table` | `offers-pricing.test.js` |
| 10 | Buyer receives a quote notification | `notifications: quote submission notifies buyer members` | `phase9.test.js` |
| 11 | Lower-price alert generated only when appropriate | `phase7: a strictly lower quote raises a lower-price alert; an equal one does not` (the equal-price case is the "only when appropriate" proof) | `offers-pricing.test.js` |
| 12 | Buyer sees all authorized quotes | `phase7: the comparison ladder carries landed cost, delta, percentage and best value` · Definition of Done §11 (two quotes visible to the buyer) | `offers-pricing.test.js` · `definition-of-done.test.js` |
| 13 | Supplier sees only its own quote | `phase7: a supplier sees only its own quote and never a competitor price` · `confidentiality: a supplier never sees a rival bid on the same RFQ` | `offers-pricing.test.js` · `isolation.test.js` |
| 14 | Blind RFQ hides supplier identity according to policy | `phase7: a blind RFQ hides supplier identity from the buyer but still compares prices` · `blind RFQ: the supplier identity is removed, not just the display name` | `offers-pricing.test.js` · `isolation.test.js` |
| 15 | Lowest and best-value calculations are correct | `phase7: value scoring rewards speed and warranty, not price alone` · `matching: the weights sum to 100, so a score is a percentage` · Definition of Done §11 (**lowest = C, best value = A**, two different answers) | `offers-pricing.test.js` · `matching.test.js` · `definition-of-done.test.js` |
| 16 | Accepting one quote rejects other submitted quotes | `isolation.test.js:523` asserts exactly one `rejected` row after an award · Definition of Done §14 | `isolation.test.js` · `definition-of-done.test.js` |
| 17 | Multi-vendor order splitting is atomic | `phase8: checkout is atomic — an unusable line leaves no master and no orphans` · `phase8: a cart spanning two suppliers produces one master order and two child orders` | `multivendor-payments.test.js` |
| 18 | Cross-company IDOR attempts fail safely | `isolation: a non-recipient company cannot read an RFQ` · `isolation: an outsider cannot quote, and no quote row is created` · `isolation: an authenticated user with NO company membership owns nothing` · `phase8: a supplier cannot put its own offer in a cart, nor touch another buyer cart` | `isolation.test.js` · `multivendor-payments.test.js` |
| 19 | Concurrent award cannot create two orders | `award: one RFQ can be awarded only once, even to two different quotes` · `isolation: a quote cannot be accepted twice, and the second attempt writes no order` | `isolation.test.js` |
| 20 | Notification read state is scoped to the correct user | `isolation: notifications are per user, and marking read is scoped` · `matching: notifications are readable only by their own recipient` | `isolation.test.js` · `matching.test.js` |

**All 20 covered.**

---

## UI / E2E tests required by the spec

The spec asks for the ten-step UI flow "through the actual UI". The honest position:

| Step | Status | Evidence |
|---|---|---|
| 1–10 (the whole chain, at API level) | **Covered** | `definition-of-done.test.js` — one test walking all ten steps against the real HTTP API and real database |
| The same chain **driven by a browser** | **NOT IMPLEMENTED** | No Playwright/Puppeteer suite exists in this repository |

What exists instead, and why it is not the same thing:

* `web/app.js` and `admin/app.js` are verified for CSP compliance (no inline
  handlers), syntax, and — for the Phase 8–11 screens — that the fields they render
  match the real API response shape (this caught a wrong payload assumption in the
  admin interest view).
* No test drives a browser. Claiming "E2E UI" would be false.

**This is the largest honest gap in Phase 12.** Closing it needs a Playwright
suite plus a Firebase web config, which is external to this repository.

---

## Tests added during this work, by phase

| File | Tests | Phase |
|---|---|---|
| `master-product.test.js` | 12 | 1 (pre-existing) |
| `matching.test.js` | 19 | 2–3 |
| `offers-pricing.test.js` | 18 | 4, 6, 7 |
| `deadlines.test.js` | 8 | 5 |
| `multivendor-payments.test.js` | 14 | 8–9 |
| `admin-ops.test.js` | 15 | 11 |
| `definition-of-done.test.js` | 1 | 12 (the whole scenario) |

---

## Regression tests

```
npm test                  226/226 pass, 0 skipped
npm run test:pg           108/108 pass, 0 skipped
npm audit --audit-level=high   0 vulnerabilities
```

No test is skipped. One test (`migrations: the previous release still serves traffic
on today's schema`) needs commit `eac353b` and a **full** clone; the sandbox
re-shallows the repository between sessions, so `git fetch --unshallow` is required
or that test self-skips with an explicit message. That is an environment property,
documented in the test itself, not a tolerated skip.
