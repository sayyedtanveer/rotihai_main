# Phase 5 database concurrency results

**BLOCKED.** No explicitly authorized disposable PostgreSQL target was supplied. This phase did not connect to an existing database or run migrations. Browser race fixtures, unit transitions, and mocked transaction adapters verify the input contract and expected outcomes. PostgreSQL transaction locks, indexes and trigger behavior still need verification.

| Required PostgreSQL scenario | Result | Required observation |
| --- | --- | --- |
| Two riders claim simultaneously | BLOCKED | One committed assignment and pending entitlement. The competing claimant receives a conflict. |
| Admin assignment races with rider claim | BLOCKED | Exactly one assignment/revision wins. |
| Hotel confirmation races with timeout | BLOCKED | A before-deadline confirmation or due timeout commits exactly once. |
| Duplicate Delivered operations | BLOCKED | One completion, one earned entitlement, and no second event on exact replay. |
| Stale assignment after reassignment | BLOCKED | Old assignment revision cannot accept, pick up or finish the current assignment. |
| Duplicate payout references | BLOCKED | The same verified external reference cannot settle two orders. |
| Order plus execution atomic creation | BLOCKED | Order, quote/idempotency and execution succeed or roll back together. |
| Financial snapshot immutability | BLOCKED | Revisions and correction events preserve persisted customer and policy snapshot amounts. |
| Hotel completion and entitlement finalization | BLOCKED | Admin-reviewed completion after confirmed pickup earns the hotel allocation once. Evidence dispute alone awards nothing. |
| Cancellation and refund reversal | BLOCKED | Cancellation voids pending exposure. Verified refund events reverse only the authorized amount and keep the saved bill. |

## Disposable test protocol

Use isolated fixture data and a uniquely named disposable database expressly approved for the test. Apply the reviewed SQL sequence from the [Phase 4 migration review](PHASE_4_MIGRATION_REVIEW.md) with provider activity mocked. Use the [preflight and inspection SQL](PHASE_4_DATABASE_REVIEW_ONLY.sql) and [fixture-only assertions](PHASE_4_DISPOSABLE_DB_TEST.sql). For races, hold the fixture order row from a separate connection while submitting the two actor requests with the same revision. Release the barrier, compare both outcomes, and inspect the order, execution, entitlement and audit events. Verify payout reference uniqueness across independent fixture orders and replay the exact winning operation ID. Close the test environment according to its authorized lifecycle.

The final database-free suite passed 222 cases and explicitly excluded the test that starts PostgreSQL. Code-level evidence lives in the [execution tests](../../tests/hybrid-delivery-execution.test.cjs), [engine adapter tests](../../tests/hybrid-delivery-engine.test.cjs), [rider route mocks](../../tests/hybrid-delivery-rider.test.cjs) and [Rider browser fixture](../../tests/hybrid-rider-browser.cjs). Production runtime remains off.
