# P6 local runtime evidence

Run in a dedicated process with port 5002 free. The harness validates the approved development URL, exact loopback PostgreSQL endpoint, cluster, schema, local scope and mock-only providers. No live providers. Each invocation rolls back. Run separately with the same approved local env file.

~~~text
node --import tsx tests/direct-p4-linked.cjs --rollback <local-env-file> --commerce
node --import tsx tests/direct-p4-linked.cjs --rollback <local-env-file> --commerce --cancel
node --import tsx tests/direct-p4-linked.cjs --rollback <local-env-file> --commerce --reject
node --import tsx tests/direct-p4-linked.cjs --rollback <local-env-file> --commerce --missing-cost
node --import tsx tests/direct-p4-linked.cjs --rollback <local-env-file> --sustained
~~~

## Transaction evidence

The initial linked regression completed order e3fe9316. Updated run dd7fe8a3 passed signed webhook, menu, cart, pin, local test login, quote, failed payment, retry on the original order, one confirmed ₹259 payment, kitchen release, Partner acceptance, Rider delivery and customer notice. Hotel mock reconciliation ₹160 on statement 07c0f40b, rider accrued ₹10 and invoice TBD52/26/000001 generated a 2,037-byte PDF. No real transfer. The separate P6 preview totalled 1,125 paise across two lines. Credits, payments, refund and cost entries reconciled to zero balance. Replays and wrong rule category were rejected or reused as expected.

Unpaid cancellation 6ba74aa6 produced one cancellation. Rejection 2efa8628 refunded once after replay without payout. Missing-cost case 28e4c1cf held settlement. Each exercised two-hotel scheduling, transient recovery, uncertain-delivery hold and exhaustion after five failed attempts. Each checked rollback. Unrelated local hotel mappings were outside the signed run.

The profile exercise used the existing Partner authorization and an isolated test-only Admin router. A managed actor was refused on the real protected Admin route. New enrollment remained pending and outside the original signed pair. Profile onboarding and linked checkout used separate test steps. The test did not turn a brand-new live Meta registration into a payable order.

## Capacity boundaries

The updated SQL test attempted 20,000 inserts across two hotels. It retained 10,000 distinct usage records in 1,245 ms. The 95th percentile of 20 alternating statement reads was 26 ms. This is a local synthetic workload.

The first sustained attempt accumulated service savepoints inside one outer transaction. It passed 3,600 events but missed the ten-minute target and was stopped. The subsequent linked test confirmed rollback. The revised run bounds each outer transaction to 100 events and checks equal A/B processing, inbox completion, duplicate suppression and sent mock replies. It excludes HTTP, actual commits, provider latency and commerce DDL. Results apply to the service boundary only. The HTTP webhook still enforces a 300-request/minute per-IP limit. Test approved batched ingress and distributed worker capacity before making any pilot capacity claim.

A second bounded run passed at least 5,400 events before an unlabelled processing assertion failed. Rollback was verified. The failure did not identify which job returned false. The subsequent harness uses the same whole-second event times as the webhook decoder, reports the failing index and sanitized queue state, and retains the 6,000-event, duplicate, latency and completeness assertions. The exact cause of the prior interruption is unconfirmed.

## Final reconciliation rerun

Order 88522bee, statement c4848ea2, invoice T678C/26/000001. A ₹259 paid and delivered order matched all three recorded order events. A deliberately unmatched usage row under a savepoint produced one exception in the owning hotel and zero for the other. Five test adjustments appeared only for the correct hotel. Delivery, ₹160 simulated settlement, ₹10 rider accrual, ₹11.25 non-posting preview, invoice replay and rollback passed again. The usage insert exercise took 1,340 ms, with 35 ms p95 for 20 statement reads.

## Final load run

The instrumented run completed 6,000 unique inbound events in 599.963 seconds, split equally across the two authorized synthetic hotels. It rejected 120 duplicate submissions, confirmed 6,000 completed inbox entries and 6,000 sent mock replies across the checked batches, and verified rollback. Service acceptance p95 was 14 ms. Full processing through mock dispatch p95 was 83 ms. This used a single process and the pre-commerce schema with explicit consume and dispatch calls. It does not measure the production worker interval, the HTTP rate limiter or concurrent real Meta delivery. The separate linked commerce test covers the P6 worker order and outage cases.
