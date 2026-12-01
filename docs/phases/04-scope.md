# Phase 4 — Financial architecture, deliberately not activated

**Migrations:** `migrations/018_financial_architecture.sql` (adds columns) and
`migrations/019_financial_obligations.sql` (new tables)
**Gate:** existing flag `finance.settlement` (declared, default OFF) — **no new flag**.
**Permissions:** existing `finance.view` to read. **One new permission,
`finance.manage`,** for setting a commission policy and releasing a settlement —
stated here rather than smuggled in. No company role is granted it: it belongs to the
platform operator alone.
**Diagram:** 06 (commission, obligations, settlement, refund).

---

## What exists, and why none of it settles anything

| Table | References in `src/` | Truth |
|---|---|---|
| `payment_transactions` | 9 | complete state machine, terminal state `payment_not_configured` |
| `payment_settlements` | **0** | a table nobody has ever written a row to |
| `payment_refunds` | 3 | request path exists, no approval, no adjustment |
| `payment_disputes` | **0** | never written |
| commission | **0** anywhere | `grep commission` finds nothing |

So the review's summary holds: the money model can record an intent and honestly say
"not configured", and it can do nothing else. Phase 4 builds the *records* — who is
owed what, on what basis — and stops there.

## The rule that makes this phase honest: no invented rate

`commission_policies` ships with **no row**. A settlement calculation with no matching
policy throws **`commission_not_configured`** — the same shape as
`payment_not_configured`, which already refuses to fake a provider. An operator sets a
rate through the admin API; until then nothing computes.

The acceptance test that matters is Criterion 5, and it is a test of the **test
suite**: *no test anywhere asserts a successful card charge*. A phase that claims to
have built a financial architecture while quietly simulating a gateway is worse than
one that built nothing. So the guard is a scan over `test/`.

## Data

| Table | Purpose |
|---|---|
| `commission_policies` | scope (`global` \| `category` \| `company`), `rate_bps`, effective window, `created_by`. **No default row.** |
| `financial_obligations` | who is owed what: `master_order_id`, `party_kind` (`supplier`\|`carrier`\|`installer`\|`consultant`\|`platform`), `party_company_id`, `basis_kind`, `basis_amount`, `rate_bps`, `amount`, `status` |
| `financial_events` | append-only audit of every money-adjacent decision: kind, actor, before/after, note |

`payment_refunds` gains `kind`, `approved_by`, `approved_at`, `status` transitions.
`payment_settlements` gains `party_company_id`, `party_kind`, `obligation_id`,
`withheld_reason`, `released_by`, `released_at`.

**Why `payment_settlements` is extended, not replaced.** It has a `transaction_id NOT
NULL` and zero rows. The tempting move is a fresh `financial_settlements` table with
the right shape and to leave the old one "unused". That is how a schema ends up with
two settlement tables and no answer to which one is true. The existing table is
extended by `ADD COLUMN` and reused; `transaction_id` stays as the link to the payment
it settles when there is one. Recorded here because the alternative was considered and
rejected.

## The arithmetic, and what "basis" means

An obligation is **derived from the order's own totals**, never from a request body:

- supplier: `net_total` of its child order → `amount = net`, platform commission is
  **deducted**, so `payable = net − round(net × rate_bps / 10000)`.
- carrier / installer / consultant: their own order's `services_total`/`shipping_total`.
- platform: the sum of the deducted commissions.

Rounding is `round2` at each step, and a policy is only honoured if
`effective_from <= now < effective_to` (or `effective_to IS NULL`). Two policies that
both match at the same precedence is a **refusal**, not "the last one wins": an
ambiguous rate is exactly the sort of thing that settles wrong for months.

## Settlement lifecycle

`pending → calculated → released → completed`, plus `withheld` from
`calculated`. `released` means **recorded as owed**. It does not mean paid, and no
gateway is called. A settlement can only be created from `calculated`, and `withheld`
is reversible only through `calculated`, with a reason recorded in
`financial_events`.

## Refunds

A partial refund reduces the affected obligations **proportionally**, records an
adjustment event, and cannot exceed what was actually paid. Because no payment can
reach `successful` without a provider, "cannot exceed what was paid" is tested through
`payments.js`'s own rule and the sum of `successful` transactions — which, in this
build, is zero, and the refusal is the honest answer.

## Acceptance criteria

1. A completed master order generates one obligation per party, each with a stated
   `basis_kind` and `basis_amount`; with no policy configured the commission line is
   **absent and flagged** (`commission_not_configured`), never zero-filled.
2. Setting a policy then recalculating produces a settlement whose arithmetic matches
   a hand-computed expectation to the piastre.
3. A partial refund of 30% reduces obligations proportionally, records the adjustment,
   and a refund beyond the paid amount is **refused**.
4. Withholding is possible, reversible only `withheld → calculated` with a reason, and
   both transitions appear in `financial_events`.
5. **No test anywhere asserts a successful card charge**; the scan is the test.
6. Two overlapping policies of equal precedence are refused, not resolved by order.
7. Mobile reads obligations in the local currency and shows a withheld settlement as
   withheld — never as zero.

## Out of scope, stated

- No gateway client, no live charge, no real money movement of any kind.
- No tax engine beyond the VAT already computed on the order.
- No multi-currency conversion: an obligation is in the order's currency, and a
  mismatch is refused.

---

## Outcome (what was built, and what the tests caught)

**Status: complete. Backend 310/310 on SQLite, 192/192 on real PostgreSQL 16.16.**

| Criterion | Where it is proven |
|---|---|
| 1. one obligation per party with its basis; an unset commission is absent and flagged | `test/finance.test.js` — `commission_amount` is `null` (never 0), `commission_code` is `commission_not_configured`, and **no** platform obligation is fabricated |
| 2. a policy, then arithmetic to the piastre | 2.5% of 1000 → supplier 975, platform 25, both asserted exactly |
| 3. a refund beyond what was paid is refused | the refusal *is* the feature: no transaction can be `successful`, so paid is 0 and any refund is refused; the proportion is proven on the extracted pure function |
| 4. withholding needs a reason; reverses only to `calculated`; audited | `withheld → released` is a 409, both directions land in `financial_events` with the reason |
| 5. no test asserts a successful charge | a scan over the whole test tree, **plus** a test that proves the scan can fail |
| 6. ambiguous precedence is refused | global *and* company *and* category scopes, each tested after a mutation showed the first version covered only global |
| 7. the app shows an unset commission as unset | widget test: a chip saying so, and an explicit assertion that no `0.00` commission line is rendered |

### Defects the work surfaced

1. **A `before()` that silently overrode another.** Two hooks in one file: the second ran
   against an `undefined` base and every test failed with `Failed to parse URL from
   undefined/auth/login`. Nothing was wrong with the code under test.
2. **`order_items` has no product link.** My category lookup joined a column that does not
   exist. The chain that does exist is
   `orders.quote_id → quote_lines.rfq_item_id → rfq_items.product_id → products.taxonomy_node_id`
   — and **cart checkout sets no `quote_id`**, so every cart order had "no category" and a
   category rate would never have applied to an order a customer actually placed.
3. **`payment_settlements` has no `master_order_id`.** Settlement events read
   `s.master_order_id`, which is `undefined`, so every settlement decision was written with
   a NULL order and never appeared on the trail it was supposed to be the trail *of*.
4. **The finance router was invisible.** `src/app.js` mounted it; `meta.ROUTE_MODULES` did
   not list it. Eight real endpoints were absent from `/meta/routes`, from the generated
   mobile path list, and from every test that reads them — and nothing failed, because a
   route the table does not know about simply does not exist as far as generation is
   concerned. A new test now requires `app.js` and `ROUTE_MODULES` to agree in both
   directions.
5. **Criterion 5 caught this phase's own test.** Criterion 3's first draft made a payment
   `successful` with a direct `UPDATE` "to exercise the arithmetic". The scan flagged it.
   The arithmetic was then extracted as a pure function, and the fabricated payment deleted
   — the guard did its job on the person who wrote it.
6. **The scan matched its own subject matter.** It flagged a comment that said the pattern
   must not appear, and then an assertion of *absence*
   (`SELECT COUNT(*) … WHERE status = 'successful'`) read as a claim of success. It now
   strips comments, requires positive equality (not `<>` or `NOT IN`), and skips its own
   file — and a companion test feeds it four real violations and four true negatives, so a
   refactor that neuters it turns that test red instead of leaving a green no-op.

### Mutation results

Seven mutations, each targeting a rule the phase exists to enforce. The first round left
**two survivors** — deleting the category-scope walk, and ignoring a currency mismatch —
both of which the suite could not see. Tests were added for each; the second round caught
all seven. Reported rather than quietly re-run, because a survivor is information: it says
which rule was documentation rather than a guard.

### Deliberate non-goals

- **No gateway, no charge, no money movement.** `released` means *recorded as owed*; the
  word "paid" does not appear in `src/finance.js`.
- **No multi-currency conversion.** A policy whose currency differs from the order's is
  refused rather than converted at a rate this build does not have.
- **No default commission rate, and no seed row.** The absence is the feature.
- **`payment_disputes` is still written by nothing.** It gained a `resolved_by` column and
  remains unused; stating that is better than implying dispute handling exists.
