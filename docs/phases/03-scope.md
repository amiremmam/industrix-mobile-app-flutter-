# Phase 3 — RFQ depth

**Migration:** `migrations/017_rfq_depth.sql`
**Gate:** existing flag `rfq.negotiation` for clarifications and revisions, and the
existing permission `offers.manage`. **No new permission and no new flag.**
**Diagram:** 08 (clarification, revision, negotiation, withdrawal, rejection, closure
without award).

---

## What exists, and what is missing

`quotes.status ∈ {draft, submitted, accepted, rejected, withdrawn}` and RFQ
`open → quoted → awarded | closed | cancelled`. Rejection and withdrawal exist as
*states* but are not reachable by any endpoint that a supplier or buyer can call, and
neither is "closed without award". Versions, clarifications and negotiation history do
not exist at all.

So this phase is not "add three tables". It is: make the states that are already
declared reachable, and make the *history* of a price immutable.

## Data

| Table | Purpose |
|---|---|
| `rfq_clarifications` | a question, and its answer. `quote_id` nullable = addressed to every recipient; set = addressed to one supplier only |
| `quote_versions` | the **immutable** snapshot: quote id, version, full JSON of the offer at that version, who wrote it, when |
| `quote_negotiation_events` | append-only trail: `clarify` \| `answer` \| `revise` \| `withdraw` \| `reject` \| `accept` \| `close_without_award`, with actor and note |
| `rfq_participants` | which companies may respond, and with what capability — so a service RFQ can be answered by an installer who is not a supplier |

`quotes` gains `current_version` by `ADD COLUMN` only (default 1). History lives in
`quote_versions`, so an existing quote keeps working: version 1 is auto-created the
first time it is revised, from the row as it stood.

## Visibility — the rule that is easy to get wrong

A clarification addressed to one supplier is **invisible to the others**, in both
directions: they cannot read the question and they cannot read the answer. This is not
politeness — a question like "can you do 500 units at 190?" leaks a competitor's price
to everyone who can read it, and that is the whole point of a private negotiation.

`rfq_participants` decides who sees the thread; `quote_id` decides who sees a message.

## Immutability — what "a historical version" means

1. Every revision writes a `quote_versions` row **before** the head changes, containing
   the offer as it was. Nothing ever updates a `quote_versions` row.
2. `quotes` remains the head: the comparison and the accept path read the head, as today.
3. An **accepted** quote cannot be revised (409, with the reason), and neither can a
   withdrawn or rejected one. A price you can change after it is accepted is not a
   contract.
4. A revision recomputes the published comparison (so the ladder reflects the new head)
   but never rewrites a snapshot, so "what they offered on Tuesday" stays answerable.

## Endpoints

| Method | Path | Who |
|---|---|---|
| POST | `/rfqs/:id/clarifications` | buyer (to all, or to one supplier) |
| GET | `/rfqs/:id/clarifications` | buyer sees all; a supplier sees only threads addressed to it or to all |
| POST | `/clarifications/:id/answer` | the addressed supplier (or any recipient, when addressed to all) |
| POST | `/quotes/:id/revise` | the quoting supplier, head only, with `expected_version` |
| GET | `/quotes/:id/versions` | buyer on the RFQ, the quoting supplier, admin |
| POST | `/quotes/:id/withdraw` | the quoting supplier, before award |
| POST | `/quotes/:id/reject` | the buyer, with a reason |
| POST | `/rfqs/:id/close` | the buyer: closes without awarding |
| GET | `/rfqs/:id/negotiation` | buyer and each supplier, scoped to what it may see |

## Acceptance criteria

1. **Visibility:** a clarification scoped to supplier A is unreadable by supplier B —
   list, detail and answer all refuse it; and B cannot answer A's question.
2. **Versions:** revise twice; the buyer reads three versions (initial + two), the head
   is the latest, and every earlier snapshot is byte-identical to what it was.
3. **Immutable after decision:** an accepted quote cannot be revised; a withdrawn one
   cannot either; a revision by a non-supplier is refused.
4. **Stale revision refused:** revising with a wrong `expected_version` is a 409, not a
   silent overwrite (two people revising at once must not lose one's work).
5. **Withdrawal / rejection / closure:** each leaves a defined state, an audited event,
   and — for closure without award — every submitted quote is left in a terminal state
   rather than dangling.
6. **The comparison does not regress:** the published ladder still ranks by landed cost
   after a revision, and acceptance still builds the order from the head.
7. **Regression pinned first:** existing quote submission, comparison and acceptance
   behave identically for a quote that is never revised.
8. Mobile: the negotiation trail and the versions are readable from the RFQ screen;
   screens connected to the API, with a real captured fixture.

## Out of scope

- Counter-offers from the buyer as a first-class object (the clarification thread carries
  the conversation; a structured counter-offer changes the award model and belongs with
  the financial phase).
- Any fee, commission or escrow (OD-01/OD-03 remain undecided).

---

## Outcome (what was actually built, and what went wrong on the way)

**Status: complete. Backend 297/297 on SQLite, 179/179 on real PostgreSQL 16.16.**

| Criterion | Where it is proven |
|---|---|
| 1. a scoped clarification is unreadable/unanswerable by the competitor | `test/rfq-depth.test.js` — B lists nothing, gets **404** (not 403) answering A's thread; an unaddressed outsider gets 404 on the list |
| 2. three versions, head last, earlier ones byte-identical | re-reads versions 1–2 **as JSON strings** after a fourth revision and compares them for equality |
| 3. accepted/withdrawn/rejected quotes cannot be revised; non-supplier refused | one test, three refusals, plus 404 for the competitor |
| 4. stale `expected_version` → 409, nothing written | asserts `quote_versions` count is still 0 after the refused attempt |
| 5. defined states, no dangling `submitted` quotes | closing an RFQ with two live quotes leaves `quotes.submitted == 0`, and the closed RFQ then refuses an award |
| 6. the ladder does not regress; the trail is scoped | re-ranking after a revision, `is_lowest` moves, and a supplier's trail contains **no** competitor quote ids |
| 7. revision-free quotes behave exactly as before | written first, before any engine existed, and it passed |
| 8. mobile reads the trail and the versions | `mobile/test/contract_test.dart` over a **captured** fixture + a widget test for the sheet |

### Defects the work surfaced

1. **The flag gate was the wrong gate.** My first draft of the six new routes used
   `requireFeature(...)`, which decides whether an *account type* may do a kind of
   thing. It is not the phase switch. The phase would have shipped **on** by default,
   which is the opposite of "a phase lands dark". Caught by writing the flag-off test;
   the routes now use an explicit `requireFlag('rfq.negotiation')`.
2. **`listVersions` did not return the head.** Criterion 2 asks the buyer to read three
   versions; the listing returned only the two historical snapshots, so "version 2 of
   2" was unanswerable from the endpoint. The head is now serialised on read and marked
   `current` — and only once, because an accepted/withdrawn quote's head is already
   frozen as a version.
3. **A version could carry `totals: null`.** The head snapshot was serialised without
   the totals function, so the version a buyer would act on was the one version with no
   price on it. Found while inspecting the captured fixture, then pinned with a
   per-version assertion that runs over *every* entry.
4. **The fixture capture lied.** My first capture helper returned an **empty envelope**
   when a step failed, and the run went green: it wrote a fixture containing `null`s
   that would have pinned nothing forever. It had guessed the RFQ payload field names
   (`supplier_company_ids` for `recipient_company_ids`, no `buyer_company_id`). Every
   step in the capture is now asserted and throws on a non-201, and the capture also
   refuses to finish with fewer than two versions.

### Deliberate non-goals

- **No buyer counter-offer object.** A buyer rejecting a price with a number attached
  is a different negotiation model (offer/counter-offer rounds). Adding a
  half-implemented counter-offer would be worse than clarifications + revisions.
- **No fees, escrow or commission** on a revised price — those are open decisions
  (OD-01, OD-03) and pre-empting them in a phase about history would be a mistake.
- **`rfq_participants` is created and written by nothing yet.** It exists so a service
  RFQ can be answered by an installer who is not a supplier (the separation Phase 1
  introduced). Saying so plainly is better than implying the table is in use.
