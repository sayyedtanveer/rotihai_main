# Phase 8 PostgreSQL concurrency

**BLOCKED.** No explicitly approved disposable host, database, runtime grants or synthetic seed manifest was supplied. No PostgreSQL process was started and no database was contacted. In-memory sequencing proves expected transitions, not lock or constraint behavior.

The new [opt-in runner](../../tests/phase8-postgres-concurrency.mjs) uses public production paths with fixture-only records. It holds the order or subscription row in a third connection, observes both waiting sessions via `pg_blocking_pids`, releases the barrier and then asserts the exact outcomes, event count, revisions, payout components and unchanged bill. Every plan uses a reviewed fixture row, operation IDs and integer paise. The runner passed Node syntax validation and a mismatched disposable database was rejected before connecting. The concurrency path has not run. For cross-order reference collisions use the [two-order Phase 6 protocol](PHASE_6_DATABASE_CONCURRENCY_RESULTS.md) in addition to the same-row cases.

| Plan scenario | Required expectation | Real result |
| --- | --- | --- |
| `two_riders` | One claim wins, other 409, one assignment and event | BLOCKED |
| `exact_claim_replay` | Same rider and operation fingerprint, one write and one replay | BLOCKED |
| `hotel_decisions` | Confirmation vs eligible fallback or timeout, one resulting route | BLOCKED |
| `claim_vs_assignment` | Competing claim and Admin assignment at same revision, one winner | BLOCKED |
| `stale_pickup` | Old assignment cannot pick up after replacement, valid new action alone can progress | BLOCKED |
| `duplicate_delivered` | One completion/earning, exact replay changes neither | BLOCKED |
| `duplicate_hotel_food` | One food posting, duplicate rejected | BLOCKED |
| `duplicate_hotel_delivery` | One delivery posting, retry cannot add another | BLOCKED |
| `duplicate_rider_paid` | One payout for the current completing rider | BLOCKED |
| `concurrent_subscription_delivery` | One delivered log, one decrement, one earned event | BLOCKED |
| `duplicate_subscription_earning` | Prior Delivered log replay leaves the covered earning unchanged | BLOCKED |
| `cancel_vs_settlement` | Unqualified liability is never paid. Verify race on eligible cancellable and already-completed fixtures separately | BLOCKED |
| `concurrent_refund` | One winning mutation at a shared revision, further allocation cannot pass the remaining component and tender caps | BLOCKED |
| `rollback_after_event_failure` | Both attempts fail with injected audit-write error, revision, saved bill and payable remain unchanged | BLOCKED |

## Reproduction on the approved target

Apply the reviewed prerequisites, prepare distinct fixtures for each row, and use the matching commands in [Phase 4 contracts](PHASE_4_API_CONTRACTS.md), [Phase 6 scenarios](PHASE_6_DATABASE_CONCURRENCY_RESULTS.md) and [Phase 7 settlement](PHASE_7_DATABASE_MIGRATION_REVIEW.md). For the rollback scenario use the Phase 6 fixture trigger and its cleanup. Keep payment and notification providers stubbed. Do not submit unknown outcomes as assertions.

```powershell
$env:NODE_ENV='test'
$env:DATABASE_URL=$approvedDisposableDsn
$env:PHASE8_APPROVED_DATABASE=$approvedDisposableDatabaseName
$env:PHASE8_APPROVED_HOST=$approvedDisposableHostAndPort
$env:PHASE8_SCENARIO_FILE=$reviewedSyntheticScenarioJson
node --import tsx tests/phase8-postgres-concurrency.mjs
```

Minimal example of the plan shape. Replace these IDs and expected revision with actual fixture values.

```json
{"scenario":"exact_claim_replay","scope":"order","id":"synthetic-order","attempts":[{"actor":{"role":"rider","id":"synthetic-rider"},"command":{"type":"claim"},"operationId":"synthetic-claim-01","expectedRevision":5},{"actor":{"role":"rider","id":"synthetic-rider"},"command":{"type":"claim"},"operationId":"synthetic-claim-01","expectedRevision":5}],"outcomes":["applied","replayed"],"after":{"revisionDelta":1,"eventDelta":1,"operationCount":1,"assignment":"synthetic-rider","route":"platform_assigned"}}
```

For subscription cases use `scope: "subscription"`, the drop ID in `id`, a `subscriptionId` and two attempts with `riderId`. Exact replays currently return the same delivered log with no replay marker, so assert two `applied` replies with exactly one earning. For rollback and reversal use starting and final ledger totals and check rider counters/locks using the existing [review SQL](PHASE_4_DATABASE_REVIEW_ONLY.sql).
