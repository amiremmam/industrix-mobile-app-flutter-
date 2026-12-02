# Phase 6 — App spine remainder and hardening (in progress)

Roadmap §8: offers, interests, ratings, disputes and supplier-console screens;
review/content moderation; advisory fake-account and fake-rating signals; admin hub
stock views. Acceptance includes route liveness, non-destructive moderation, and
refusal of ratings on cancelled orders.

## Current implementation (not yet accepted)

Migration `021_moderation.sql` adds an append-only moderation decision history and
report triage fields. The existing reports table is used. Ratings and active products can
be reported; a target must exist. A default-off flag gates hide/restore decisions.
The public ratings list and average exclude hidden ratings without deleting them.
Signals are observations, not fraud determinations or automatic enforcement.

This document was added **after** implementation started, not before it. The phase
is incomplete: a real mobile-to-server workflow, remaining screen scope, and
full acceptance review still need work. PostgreSQL multi-process decision
coverage and cross-engine verification were added in later increments. Decision, report filing, and triage writes now use transactions and target-row
write locks; SQLite failure injection verifies decision/notification rollback. The
repository liveness test checks every literal `_api` call against the registered
HTTP method and generated path, and uncovered a broken taxonomy route. Do not treat this document or the current changes as phase acceptance.

## Increment: platform hub stock

`GET /admin/hub-stock` is restricted to `reports.view`, paginated and includes
ledger reconciliation per lot. The mobile profile offers a paginated view to
users with that capability (or super-admin); the server remains authoritative.
Backend authorization and pagination tests pass on SQLite. Flutter analysis and
widget tests have not been run locally because the Flutter SDK is unavailable;
this is not evidence of a completed phase.

## Increment: interests and disputes (in progress)

The interests sheet reads a member's profile and lets owners change availability
and request acceptance without replacing categories or service areas. Nullable
quantity/lead fields can now be cleared, and partial quantity updates validate the
combined range. The later interest-editing increment adds category, geography and capacity controls.

The order disputes sheet lists only disputes opened by the caller's companies,
opens a dispute and shows its details. `GET /orders/:id/disputes` preserves the
existing opening-company-only visibility policy; the other order party sees an
empty list, and an outsider sees 404. Text and private-file evidence can be added to a non-terminal dispute. The mobile
upload flow supports PDF/JPG/PNG/WEBP up to 10 MB and retains an uploaded file ID
in the open screen if attachment fails, so the user can retry attachment without
a second upload. Pending file IDs now survive closing the screen, as described in the later increment.

**Dispute authority decision (user confirmed):** review and resolution are
restricted to `super_admin`, consistent with the pre-existing dispute detail
administrator check. The opening company can withdraw to `rejected`, without
supplying an administrative resolution. Transitions and history are transactional;
outsiders receive 404. The tests failed before the fix and now pass.

**Supply offer isolation:** creating an offer now requires membership in the named
company (or super-admin), in addition to `offers.manage`; the same scope protects
`GET /companies/:id/offers`. A supplier offer screen uses that endpoint and provides a searchable product picker
for creating a simple EGP offer.
The cross-company creation test failed before the fix and now passes. Broader
content moderation and the PostgreSQL concurrency increment are described below.

## Current verification

SQLite suite: 337 passed on commit `0b59fe8`. The real PostgreSQL 16 job passed;
the local test:pg run reported 221 passed and one SQLite-only failure-injection
test skipped, though some older test files intentionally force SQLite. Enabling genuine PG execution for hub and ratings
tests exposed a text/timestamp `COALESCE` mismatch and SQLite-only scalar `MAX`;
both were corrected and covered by the real-PG hub lifecycle tests. Flutter SDK is unavailable locally. CI run 46639241279 on `0b59fe8`
passed all four jobs, including Flutter analysis, widget tests and debug APK.


## Increment: evidence uploads and reporting

Mobile has a multipart upload with token-refresh replay, followed by attachment to
a dispute; it does not bypass the server's file ownership checks. The rating sheet
can submit a report through the registered `/reports` endpoint. A multipart replay
unit test and reporting widget test passed in the Flutter CI job. Product review/archive remains an existing separate moderation workflow;
new report-driven hide/restore currently applies to order ratings only.


## Liveness guard follow-up

The backend guard now scans direct `widget.api` calls and push/auth services in
addition to repository calls. It explicitly traces the dynamic auth and onboarding
forwarders to their literal call sites and rejects newly introduced dynamic API
calls until they are accounted for. This is static registration coverage, not a
claim that every authenticated workflow has been exercised end to end.

CI run 46640384635 on `1b470d2` concluded 4/4 after rerunning its failed
SQLite backend job. The first attempt failed all five e2e cases because the child
server did not answer within 25 seconds; its output was empty, so the cause is
unconfirmed. The identical failed job passed on rerun. This remains a flaky-test
risk, not a diagnosed or fixed defect. The Flutter and real-PostgreSQL jobs passed
on the first attempt.

## Product reports and concurrent decisions (increment)

Active, non-deleted products can be reported from the catalog. Draft, deleted and
missing products return 404; repeated open reports by the same user return 409.
Moderators can see limited product context. Product decisions remain outside the
rating-only decision endpoint: catalog review/archive has separate authority and
was subsequently integrated with report triage, as described below. The product-report
widget test passed in Flutter CI; Flutter is not installed locally.

A PostgreSQL test starts two independent Node processes against the same rating
and releases them together. One hide succeeds, the other conflicts; exactly one
action and author notification remain. It is skipped on SQLite, so it does not
establish multi-process SQLite behavior. The current local SQLite suite passed
338 tests with one PostgreSQL-only skip. The test:pg run passed 224 with one
SQLite-only skip; some older files in that command still force SQLite.

**Historical evidence access gap:** addressed in the follow-up below; the counterparty
is intentionally not granted access to the other side's dispute.

## Dispute evidence and product moderation follow-up

File authorization now follows an attached dispute's opening-company membership
at read time, including existing evidence; revoked membership loses future access.
The uploader and super-admin retain access, while the other order party and an
outsider are denied. Both metadata/signed URL and local byte-content routes use the
same check. A previously issued storage signed URL remains usable until its normal
expiry; revocation cannot recall an already issued URL.

A moderator holding **both** `content.moderate` and `products.review` may use
`POST /admin/reports/:id/archive-product` with a required resolution while the
moderation flag is enabled. The report is locked, the established product-review
archive lifecycle records a revision, and the report resolves in the same database
transaction. This is terminal archive, not reversible rating hide/restore. Public
catalog detail and searches no longer return inactive products, and archived
products' variants/relations are not public. Existing supplier-private records
remain visible to their owners. The subsequent mobile moderation queue exposes these operations; see below.

Flutter CI run 46650882781 at `79c85d6` passed analysis, widget tests (including
the product-report dialog), and debug APK, as well as the other three jobs. The
current follow-up has no Flutter UI change apart from regenerating the API path
registry; a later CI run covers this follow-up. Focused SQLite tests passed
for moderation, disputes and product review; full SQLite before the final visibility
follow-up reported 340 passed and one PostgreSQL-only skip. Focused real PostgreSQL
reported 32 passed and one SQLite-only skip. These are not a claim that the entire
Phase 6 UI or moderation workflow has been end-to-end tested.

## Mobile moderation queue increment

The profile offers the moderation queue to `content.moderate` users or super-admins;
the server remains the authority for every call. The queue filters all four report
states, paginates, shows report and target context and rating decision history, and
allows rating hide/restore, report review/resolve/dismiss, and product archive for
users also holding `products.review`. Each decision requires a reason and product
archive has an explicit irreversible warning. Rating decisions and report status
are separate operations; product archive resolves the report transactionally.
The screen reports failures and allows retries; the default-off flag and permission
checks still apply on the server. Widget tests cover profile permission visibility, rating hide and report resolution,
product archive permission/confirmation, filter selection and retry. CI run
46658523983 on `2d93ef7` passed all four jobs, including Flutter analysis, tests
and dev APK, SQLite/parity, real PostgreSQL and Docker. Static mobile route
liveness plus Phase 0 tests passed 15/15 locally. This does not establish full
end-to-end human workflow coverage or complete Phase 6.


## Integrity observations and evidence retry follow-up

The moderation queue links to a company integrity lookup. It displays account
and rating observations, labels missing ratios as no data, and explains that the
signals are advisory rather than evidence of fraud; document presence is not
authentication. The backend still requires `content.moderate`.

Pending evidence IDs and filenames are saved in the existing secure store under a
backend/account/dispute-specific key. Reopening the detail restores retry state;
no file bytes or credentials are stored in that record. A user may discard the
local reference, which does not delete the private upload. Failed storage retains
the ID in memory while the sheet remains open. On the server, retrying the same
file is idempotent under the dispute row lock, even after closure; a new file
still cannot be attached after closure. Membership and file ownership are checked
on every retry. An upload whose response is lost, or a process terminated before
the upload ID is securely saved, may still leave an unattached private file.

Local SQLite suite on `658a49b`: 340 passed, one PG-only skipped. Real PostgreSQL
test:pg: 226 passed, one SQLite-only skipped; some legacy test files force SQLite.
CI run 46674159800 failed its initial Flutter widget test; a subsequent run
46676550430 on `c9a3a64` passed all four jobs including Flutter analysis, widget
tests and dev APK. The previous SQLite startup flake remains undiagnosed; the
later green runs do not establish its cause. The initial widget tests mock HTTP; the later live Flutter workflow and interest-editing increments are described below. Phase 6 is not accepted.


## Supplier interests and real Flutter-to-server workflow

Owners can search and select product categories, choose a primary category, edit
service governorates, and edit or clear minimum and maximum quantities, monthly
capacity, and whole-day lead time. Unchanged collections and numeric fields are
omitted from PATCH. Members see read-only controls; server membership and owner
checks remain authoritative. Selection saves replace the corresponding collection. The later snapshot guard
protects updated mobile clients from stale writes, subject to the legacy-client
limitation described below.
The widget tests cover editing, read-only presentation and range validation; API
matching and route liveness focused tests passed 21/21 locally.

CI run 46681863971 on `54b9cde` passed all four jobs, including a Flutter widget
test against a real disposable Node/SQLite server: a real logged-in user files a
product report through the report dialog, a real admin views it in the queue and
archives it through the UI, and the test checks access denial, report resolution
and public product removal. The test sets up authentication directly through the
API and opens the widgets directly; it is not a device, production, full-catalog
navigation, or real rating hide/restore test. The initial versions of this live
test failed on widget timing and pending HTTP-client timers before fixes; the cited
run is green. SQLite CI reported 340 passed, one PG-only skip.

The live backend startup test now records the last failed health probe, child PID
and early process-exit details, with bounded requests. The intermittent CI startup
failure has not been reproduced or explained; these diagnostics are not a fix.

Pending acceptance work remains: broader end-to-end journeys (including rating
hide/restore and disputes) and final per-screen/requirement review. Phase 6 remains
in progress; no claim of full device or production readiness is made.


## Concurrent interest edits and expanded live journeys

Interest reads return a SHA-256 snapshot of the editable profile, categories,
service areas, exclusions and notification settings. Updated mobile clients send
it on save; the server serializes writers on the company row and rejects stale
versions with `INTERESTS_STALE` (409). The screen retains the draft and requires
an explicit reload that discards it. Provider-coverage writes share that lock,
because they use the same service-area table. A real PostgreSQL test releases two
independent Node processes with one snapshot and verifies exactly one succeeds.
Originally the snapshot was optional for older clients. The follow-up now requires
it on every interest PUT/PATCH and on provider POST whenever governorate_ids is
present (including an empty array). Missing tokens return 428
`INTERESTS_PRECONDITION_REQUIRED`; stale tokens return 409 `INTERESTS_STALE`.
Clients must first GET `/companies/:id/interests`, then send `expected_snapshot`;
this is a breaking API change for older clients. Provider writes without geography
remain compatible. Both paths check under the company lock. This does not assert
coverage of arbitrary direct database writers. SQLite multiprocess behavior is not
proven. Local SQLite follow-up: 342 passed, two skipped. CI run 46730663670 at
`e387397` passed all four jobs: SQLite/parity, real PostgreSQL 16, Flutter
analysis/tests/live backend/APK, and Docker.

**Admin dispute follow-up:** the admin queue now reads the correct API envelope,
uses server pagination and status filtering, and opens details with evidence and
append-only history. Super-admins can start review or resolve/reject with a required
reason and confirmation; terminal disputes show no action. API authorization remains
authoritative. Local private files download through an authenticated content request;
external signed links do not receive the bearer token. Failed decisions retain the
reason. Existing unpaginated API consumers keep the former response shape and limit.
Node UI-handler tests exercise the actual view code using a simulated DOM/API, and
HTTP tests cover pagination, filtering and authorization; this is not a real browser
or physical-device test. Full local SQLite: 348 passed, two PostgreSQL-only skipped.
CI run 46801745431 at `b7657ff` passed all four jobs including real PostgreSQL 16,
Flutter tests/live backend/APK, SQLite/parity and Docker. Phase 6 acceptance remains
a broader review.

CI run 46687127201 at `e5d3feb` passed all four jobs including Flutter analysis,
widget tests, debug APK, SQLite, real PostgreSQL and Docker. The disposable real
backend Flutter test now also reports a rating, hides and restores it, verifies
that the hidden row remains accessible to the moderator and absent publicly,
opens a dispute, adds a note, checks counterparty denial and resolves it as admin.
The order fixtures are inserted directly; login and admin dispute resolution use
the API, and widgets are opened directly, not via full application navigation or
a physical device. Initial live-test attempts exposed test synchronization and
nested-sheet issues, corrected before the cited green run.

Local SQLite: 341 passed and two PostgreSQL-only skipped. The `test:pg` command
reported 227 passed and one SQLite-only skipped; some legacy files still force
SQLite. The earlier flaky CI startup remains undiagnosed. Final requirements and
screen-coverage review is still needed; this does not by itself accept Phase 6.
