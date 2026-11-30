# Phase 1 — Service orders with independent providers (scope document)

Written **before** the phase's first migration (mandate 6).

| | |
|---|---|
| Gate feature flags | `services.installation`, `services.consultation` — both default **off**; the phase lands dark and is switched on in its own acceptance test |
| Backward compatibility | Checkout totals for a cart **without** installation are pinned by a regression test written *before* any change (risk R2). No existing table is altered destructively; `companies.type` gains validation in the application layer only, never a `CHECK` that existing rows could violate |

## The defect this closes

`include_installation` is priced into `services_total` and therefore into `grand_total`
(`pricing.js`, `trading.js`), and **nothing writes an installation order**. A buyer pays
for a service that has no record, no owner and no state. That is collected revenue
attached to nothing — the only gap in this repository of that kind.

## Tables

| Table | Kind | Purpose |
|---|---|---|
| `service_provider_profiles` | **new** | A company's *capability*, separate from its *listing*. `capability` (`installation` \| `consultation`), certification refs, lead time, status. Coverage reuses the existing `company_service_areas` table |
| `service_requests` | **new** | A request can exist **unassigned** — that is the third-party case. `master_order_id`, `capability`, `scope`, `site_governorate_id`, `status` |
| `service_order_assignments` | **new** | request → provider, quoted amount, `source` (`supplier_bundled` \| `marketplace_offer` \| `admin_assigned`) |
| `installation_orders` | **new** | `master_order_id`, `assignment_id`, `status`, `warranty_until` |
| `consultation_orders` | **new** | `master_order_id`, `assignment_id`, `status`, `deliverables` |
| `service_events` | **new** | Append-only trail: who moved what, when, from → to |
| `companies` | untouched | `type` validated in `src/providers.js` against a list, applied to *new* writes only |

## Migration

`db/migrations/015_service_orders.sql` — expand-only. No `DROP`, `TRUNCATE`, `RENAME`,
no `ALTER COLUMN … TYPE`. Verified by the existing rollback guard, unmodified.

## Endpoints

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/providers` | public (authOptional) | Eligible providers for a capability, filtered by governorate |
| POST | `/providers/me` | `authRequired` + owner of the company | Declare/update this company's capability |
| GET | `/providers/me` | `authRequired` | My company's capability record |
| GET | `/service-requests` | `services.provide` | Open requests a provider may offer on |
| POST | `/service-requests/:id/offers` | `services.provide` | A provider's offer (amount, lead days, note) |
| POST | `/service-requests/:id/assign` | buyer party | Award an offer, or assign directly (supplier-bundled / admin) |
| GET | `/service-orders` | `authRequired` | Installation + consultation orders visible to the caller |
| GET | `/service-orders/:id` | party | One order with its event trail |
| PATCH | `/service-orders/:id/status` | state-dependent (below) | Advance |
| POST | `/service-orders/:id/receipt` | buyer | Technical receipt (installation only) |

## Permissions

`services.provide` (exists from Phase 0; `installer`, `freelancer`) gates every provider
action. No new permission is added in this phase — that is the point of Phase 0.

## State transitions

```
installation:  pending → accepted → scheduled → in_progress → tech_receipt → warranty → completed
               cancelled reachable from pending, accepted, scheduled
consultation:  pending → accepted → in_progress → delivered → approved → closed
               cancelled reachable from pending, accepted
```

Actor per transition is named in the source and asserted per role:

| Transition | Actor |
|---|---|
| `pending → accepted` | the assigned provider |
| `accepted → scheduled` | the assigned provider |
| `scheduled → in_progress` | the assigned provider |
| `in_progress → tech_receipt` | the **buyer** (receipt is the buyer's act) |
| `tech_receipt → warranty` | the provider, and refused until a warranty period is configured (OD-09) |
| `warranty → completed` | automatic on window expiry, or admin |
| any → `cancelled` | buyer or admin, from the states named above |

**OD-09 handling:** `service_warranty_days` is a setting with no default. Certifying a
`tech_receipt` is refused with `warranty_not_configured` until an operator sets it. I do
not pick a warranty period — the same rule as the commission rate in Phase 4.

## Dependent modules

| File | Change |
|---|---|
| `src/services.js` | **new** — capability resolution, eligibility, state machine, pricing hand-off |
| `src/routes/services.js` | **new** — the endpoints above |
| `src/routes/trading.js` | checkout creates `service_requests` for cart lines with `include_installation`; totals code untouched |
| `src/app.js` | mount |
| `src/accounts.js` | `company_types` list exported so `companies.type` can be validated |
| `db/seed.js` | a demo installer capability, and the `service_warranty_days` setting left unset |

## Tests

| Kind | Test |
|---|---|
| End-to-end | cart with installation → checkout → **read back a service order with an owner and a state** |
| End-to-end | a **third-party** installer (not the supplier) lists the request, offers, is awarded, and advances it (`source='marketplace_offer'`) |
| Authorization | another provider cannot advance an assignment it does not own (404); a buyer cannot perform a provider-only transition; a provider cannot perform the buyer's receipt |
| Authorization | `services.provide` is required — a supplier without it gets 403 on the provider queue |
| Failure | state skip refused; cancel from a terminal state refused; a cancelled master order leaves no live service order; `tech_receipt` refused with `warranty_not_configured` |
| Regression | **cart without installation produces byte-identical totals** — written first, before the change |
| Regression | a supplier **without** the capability is not auto-assigned; the request is created and stays open |

## Acceptance

1. A buyer checks out a cart with installation and reads back an installation order that
   has an owner and a state.
2. A provider that is not the supplier can win and advance that work.
3. A supplier without `installation` capability leaves the request open, not silently
   dropped.
4. All six authorization/failure cases above are green.
5. Totals for a cart without installation are unchanged, proven by a test written first.
6. Mobile: cart → checkout → service-order screens added, contract fixtures extended,
   liveness test green.
7. `npm test` and `npm run test:pg` green; CI run id recorded.

## Explicitly out of scope for this phase

- Installer **bidding windows** with multiple rounds (RFQ-style) — a single offer per
  provider per request here; the negotiation depth belongs to Phase 3.
- Consultation deliverables file review — recorded as text + attached file ids, not
  reviewed by an operator.
- Any payment for a service: `finance.settlement` is still off; the obligation only
  appears in Phase 4.
