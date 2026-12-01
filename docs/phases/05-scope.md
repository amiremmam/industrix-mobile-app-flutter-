# Phase 5 — Conversations (diagram 09)

**Migration:** `migrations/020_conversations.sql`
**Gate:** existing flag `comms.threads` (declared, default OFF) — **no new flag**.
**Permissions:** none new. Membership is derived from the entity, never granted.

---

## The problem with what exists

`conversations (company_a_id, company_b_id)` and `messages` have been in the schema
since 005 with **zero references** in `src/`. The shape is wrong for what the reviews
asked for, and it is wrong in three specific ways:

1. **A thread per PAIR OF COMPANIES is not a thread about anything.** "Messages with
   supplier A" accumulates every order, every RFQ and every complaint into one stream.
   The review's requirement is a thread linked to an *entity*.
2. **`UNIQUE(company_a_id, company_b_id)` is not symmetric.** `(1,2)` and `(2,1)` are two
   different rows, so the same pair can end up with two conversations depending on who
   spoke first — and a lookup has to check both orderings or miss half the history.
3. **Nothing enforces who may join.** There is no notion of membership at all, so the only
   possible implementation would be "the caller names itself".

## Decision: extend, do not add a second table

The same call as Phase 4's settlements, for the same reason: a second messaging table
next to an unused one is how a schema ends up with two sources of truth.

- `conversations` keeps its shape (a rollback must still be able to read it) and gains
  `entity_kind`, `entity_id`, `last_message_at`.
- `conversation_members` is new: `(conversation_id, company_id, user_id, added_at)`, with
  a unique index per member. Membership is **derived** from the entity's parties when the
  thread is created and never accepted from a request body.
- A partial-free unique index on `(entity_kind, entity_id, company_id)` keeps a thread
  unique per entity **per company**: two different suppliers on the same RFQ each get
  their own thread with the buyer, which is the whole point of the scoping.

**`company_a_id` / `company_b_id` become vestigial.** They are `NOT NULL`, so a thread
must write them; the engine writes the same company into both for an entity thread and
the code says in one place why. Stated here so the next reader does not infer that the
pair still means something.

## What an entity is

`entity_kind ∈ {rfq, quote, order, shipment, service_order}`. The parties are derived:

| Entity | Parties |
|---|---|
| `rfq` | buyer + each addressed supplier |
| `quote` | buyer + that quote's supplier |
| `order` | buyer + supplier (+ carrier when a shipment exists) |
| `shipment` | sender, recipient, carrier, and any hub operator that handled it |
| `service_order` | buyer + provider |

## The rules that must hold

1. **An outsider gets 404, and passing a company id does nothing.** There is no field in
   which to ask to join, and the engine ignores any membership suggestion in the body.
2. **A hub operator gets the thread of a shipment it carried and no other.** Membership is
   evidence of involvement, not of role.
3. **Messages are append-only.** No edit, no delete: a message that can be changed after
   the fact is not a record.
4. **The disclosure budget applies to threads**, so a thread cannot be used to dump a
   party's contact list or a whole catalogue of history in one call.
5. **Unread counts are per member**, not per thread — "3 unread" means three the *caller*
   has not read.

## Acceptance criteria

1. A party reads its thread; a non-party gets 404 for list, read and send.
2. Passing `company_id` in the body does not join a thread, and an outsider who guesses a
   conversation id gets 404 rather than a message.
3. Two suppliers on the same RFQ have **different** threads with the buyer, and neither
   can read the other's.
4. The same pair of companies gets a fresh thread per entity, not one growing stream.
5. A message cannot be edited or deleted — there is no route, and a direct attempt at a
   hypothetical route is a 404, not a silent no-op.
6. A hub operator reads the shipment it carried; a hub operator that did not handle it
   gets 404.
7. Sending a message notifies the other members, and increments their unread count only.
8. Mobile: a thread list with unread badges and a reading/sending screen, wired to the
   API and pinned by a captured fixture.

## Out of scope, stated

- No attachments, no typing indicators, no read receipts beyond a per-member counter.
- No moderation UI: the existing `reports` table is the mechanism, and wiring it is a
  separate piece of work.
- No email or push delivery. In-app notification only, which is what exists.

---

## Outcome (and the plan that had to change)

**Status: complete. Backend 319/319 on SQLite, 201/201 on real PostgreSQL 16.16.**

### The extend-don't-add plan was impossible, and saying so is part of the work

The scope above promised to extend `conversations` rather than add a second messaging
table. **That plan cannot be carried out**, and the reason is structural:

`conversations` carries `UNIQUE(company_a_id, company_b_id)` — a *table constraint*.
SQLite refuses to drop it (`index associated with UNIQUE or PRIMARY KEY constraint cannot
be dropped`), and this repository's portability rule forbids the 12-step rebuild. Worse,
the constraint makes the phase's own invariant **unsatisfiable**: two suppliers on one RFQ
need two threads, and it rejects the second; the same pair needs a fresh thread per entity,
and it rejects that too.

So `conversations` and `messages` are **retired in the database**, the way 013 retired
`reviews` — `conversations_retired` records what replaced them and why, and a test asserts
the marker exists. There is still exactly one source of truth; it is the new one, and the
marker says so where a future contributor will find it. The alternative — keeping two
messaging tables and hoping nobody writes to the old one — is the failure mode this whole
engagement has been finding.

### What the tests caught

1. **Unread was always zero.** `created_at` has one-second resolution, so a message sent in
   the same second as `last_read_at` compared as *not newer*. And the open path was
   stamping `last_read_at` at creation, swallowing the first message for everyone. The
   count is now by message **id** (`last_read_message_id`), which is monotonic and has no
   resolution to lose.
2. **A test measured unread through the endpoint that clears it.** `GET /conversations/:id`
   marks read by design, so asserting "2 unread" on its response was asserting against
   state the request had just destroyed. Unread is measured through the LIST, which must
   not mark anything read — and a second list call now proves it does not.
3. **A GET with a body.** Two calls passed `{}` to a GET; `fetch` refuses, and the error
   named the request rather than the feature.
4. **Three buttons in a `Row`** would overflow a narrow phone once Phase 4 and 5 each added
   one; the row is now a `Wrap`.

### Authentication is the model, and it was mutation-tested

Five mutations against the access control, **five caught**:

| Mutation | Caught by |
|---|---|
| drop the membership check on read | criteria 1, 3 |
| drop it on send | criteria 1, 2 |
| treat any caller as the buyer | criteria 1, 2 + the entity listing |
| accept any company as counterparty | criteria 1, 2 |
| stop sorting the pair key | criterion 4 (symmetry) |

### Evidence

- `backend/test/comms.test.js` — 9 tests: criteria 1–7, the flag-off refusal, and the hub
  operator case built on a **real** hub receipt through Phase 2's endpoints.
- SQLite **319/319**, real PostgreSQL 16.16 **201/201**, zero skips.
- Mobile: `thread.json` captured from a real thread with two messages (unread 2 in the list,
  0 in the thread after reading); a contract test on that payload and a widget test that
  requires a badge of `2` and the **absence** of a `0` badge; 165 translation keys per
  locale, symmetric; 131 generated paths.

### Not built, deliberately

- No attachments, typing indicators, or read receipts beyond the per-member watermark.
- No moderation UI: `reports` exists and wiring it is separate work.
- No email or push. In-app notification only.
