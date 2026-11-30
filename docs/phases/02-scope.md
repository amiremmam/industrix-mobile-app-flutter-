# Phase 2 — Hub consolidation

**Migration:** `migrations/016_hub_consolidation.sql`
**Gate:** existing permission `hub.operate` (granted to `logistics` and `super_admin`)
and existing flag `hub.consolidation`. **No new permission and no new flag.**
**Diagram:** 03 (receiving → inspection → storage → tracking → consolidation →
dispatch → final proof of delivery).

---

## The chain, not a stock table

Revision 1 named this phase "hub stock". The requirement is the whole chain, and each
step is a distinguishable failure if it is missing:

| Step | What breaks without it |
|---|---|
| Receiving | There is no record that goods physically arrived, so "the hub has it" is a claim with no evidence |
| Inspection | Damaged goods silently become sellable stock |
| Storage | There is no answer to "where is this specific item" |
| Consolidation | Two orders cannot travel as one dispatch, so the hub is only a warehouse |
| Dispatch | Stock leaves the ledger without anyone responsible |
| Final proof | The last leg has no recipient confirmation, so delivery is a promise |

## Data

| Table | Purpose |
|---|---|
| `hub_locations` | hub company, governorate, operating window, capacity; one row per physical hub |
| `hub_receipts` | inbound leg: which shipment, which hub, expected vs received, who received, when |
| `hub_receipt_lines` | per line: description, qty expected, qty received, qty damaged, qty quarantined |
| `hub_inspections` | outcome (`passed` \| `partial` \| `quarantined`), notes, evidence |
| `hub_stock_lots` | one lot per accepted receipt line: bin, on-hand, reserved, ageing |
| `hub_stock_movements` | **append-only ledger**: every receive, reserve, release, consolidate, dispatch, damage, write-off, adjust |
| `hub_consolidations` | planned dispatch: target shipment, the lots/lines it pulls |
| `hub_consolidation_lines` | lot, qty pulled |

`shipments` gains `parent_shipment_id` by `ADD COLUMN` only, so a hub movement is **two
legs of one shipment**, not a second shipment pretending to be a first. The column is
constant `NULL` for every pre-existing row, so nothing that reads shipments changes
behaviour.

## The invariant that makes inventory trustworthy

```
lot.quantity_on_hand == SUM(hub_stock_movements.quantity_delta for that lot)
```

The on-hand column is **derived and cached**, and a reconciliation function recomputes
it from the ledger. It is never the source of truth: an integer that can be `PATCH`ed
is an integer that will be wrong, and nobody will know when. Every operation writes a
movement row; a test asserts the two agree after the full scenario.

Two consequences that are easy to get wrong and are therefore explicitly specified:

1. **Damaged quantity never becomes available stock.** It is received (so it is
   accounted for), then moved straight out of on-hand into `damaged` by a movement — it
   exists, it is not sellable, and both facts are visible.
2. **The last unit cannot be double-allocated.** Reserving and dispatching use
   `UPDATE … WHERE quantity_on_hand - quantity_reserved >= ?` and check the affected
   row count, so a concurrent dispatch of the last unit loses the race instead of
   silently going negative.

## States

Receipt: `expected → arrived → inspecting → accepted | rejected`
Lot: `available → reserved → dispatched`, plus `quarantined`, `written_off`
Consolidation: `draft → ready → dispatched → delivered | cancelled`

A rejected receipt must leave **both** the parent shipment and the receiving order in a
defined state; §4.4.5 asks for both to be asserted, not just the hub's own table.

## Endpoints

| Method | Path | Permission |
|---|---|---|
| GET | `/hub-locations` | authenticated (a hub's existence is public) |
| POST/GET | `/hubs` | `hub.operate` |
| GET | `/hub-receipts`, `/hub-receipts/:id` | `hub.operate` (hub side) or the shipment's parties |
| POST | `/shipments/:id/hub-receipts` | `hub.operate` |
| POST | `/hub-receipts/:id/inspect` | `hub.operate` |
| POST | `/hub-receipts/:id/store` | `hub.operate` |
| GET | `/hub-stock` | `hub.operate` |
| POST | `/hub-consolidations` | `hub.operate` |
| POST | `/hub-consolidations/:id/dispatch` | `hub.operate` |
| GET | `/shipments/:id/legs` | shipment party |

## Acceptance criteria

1. Receive → partially damaged inspection → store → consolidate with a second inbound →
   dispatch → confirm delivery, as **one HTTP end-to-end test**.
2. **Inventory honesty:** after that scenario, `SUM(movements) == on_hand` for every
   lot; a concurrent dispatch of the last unit cannot double-allocate.
3. Damaged quantity never appears as available stock, and is still accounted for.
4. Authorization: a hub operator cannot act on another hub's lot; the carrier cannot
   inspect; the buyer sees state but cannot write.
5. A rejected receipt leaves the parent shipment **and** the receiving order in a
   defined, asserted state.
6. Existing direct shipments (no hub) behave exactly as today — **regression pinned
   first, before any code**.
7. Mobile: hub status visible to the buyer within shipment tracking; screens connected
   to the API, with a real captured fixture.

## Out of scope for this phase

- Hub pricing / fees (OD-06) — undecided, so no rate is invented and no money moves.
- Insurance (OD-08), arbitration (OD-10).
- Cross-border or multi-currency consolidation.
