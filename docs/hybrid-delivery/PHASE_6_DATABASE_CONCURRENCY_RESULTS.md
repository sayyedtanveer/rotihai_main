# Phase 6 PostgreSQL concurrency results

**BLOCKED.** No disposable PostgreSQL target was explicitly authorized. No PostgreSQL server was launched or contacted, and no migration or fixture SQL was executed. The existing reducer tests are database-free. The engine adapter serializes an in-memory fixture, which cannot demonstrate independent PostgreSQL connections, lock behavior, privileges, constraints or rollback.

## Migration dependency review

| Order | Source and static result |
| --- | --- |
| 1. Billing and quote foundation | The migration requires existing orders, users, payment verification, payment settings and wallet tables. It converts rupee fields to two-decimal numeric values and may acquire table locks. It adds the quote table, unique order quote and idempotency indexes, and a trigger protecting the reviewed bill. The unique order quote field has no FK to the quote table. Preserve consumed quotes and test restore/replay before approving cleanup. [Billing SQL](../../migrations/20261115_billing_quotes.sql) · [Order billing adapter](../../server/billing.ts#L291) |
| 2. Admin policies | The composite primary key and unique policy identity/version constrain revisions. The trigger rejects UPDATE, DELETE and TRUNCATE. Check constraints cover approval fields and JSON structure, while the application validates role, scope, effective date and pinned dependencies. [Policy SQL](../../migrations/20261203_admin_hybrid_delivery.sql) · [Admin policies](../../server/adminHybridDelivery.ts) · [Policy resolver](../../server/hybridDeliveryPolicyResolver.ts) |
| 3. Hybrid runtime | Executions reference orders with delete restriction, enforce route/deadline and revision shape, preserve the snapshot, and are checked at order enrollment commit. Events reference execution with delete restriction and enforce per-order revision and operation uniqueness, plus global financial-reference uniqueness. The only historical event update sets the publication timestamp. The legacy Chef payout guard rejects managed orders. [Runtime SQL](../../migrations/20261203_hybrid_delivery_runtime.sql) · [Transaction adapter](../../server/hybridDeliveryEngine.ts#L164) |
| 4. Payment/refund dependencies | Payment receipts enforce one confirmed receipt per order. Gateway refunds reference an order attempt and preserve unique refund identifiers and positive paise. The adapter requires a successful same-order gateway refund of at least the amount recorded, and guards mixed gateway and merchant sources. An adjustment changes reversal accounting without rewriting the saved bill. [Payment receipt SQL](../../migrations/20261124_payment_receipts.sql) · [Gateway SQL](../../migrations/20261201_sandbox_gateway.sql) · [Refund evidence validation](../../server/hybridDeliveryEngine.ts#L258) |

The migrations do not define production grants. Verify the actual runtime, operator and migration roles on the approved database. Confirm the runtime role is neither an owner of the protected tables nor able to disable triggers or truncate history. The order guard's transaction-local custom setting is a compatibility guard for application code. It does not replace restricting direct write access because a SQL role can set custom settings. The reducer checks assignment revision, recipient, permissions, proof status and financial limits. Include saved quotes, immutable executions, policy revisions and gateway references in backup and restore tests.

## Required real PostgreSQL checks

Record committed revision, assignment revision, payout/adjustment, saved bill, rider status and event count before and after each run. The values below are the expected invariants.

| Case | Status | Operations and required result |
| --- | --- | --- |
| A. Two riders claim | BLOCKED | Open an approved funded `platform_offer`. Submit `claim` from two different active covered riders at the same revision with distinct operation IDs. One succeeds and one conflicts. A single revision, assignment and pending entitlement survive. |
| B. Admin races a rider | BLOCKED | At the same offer revision race Admin `assign_rider` targeting one eligible rider against a different rider's `claim`. Only one assignment remains current and only the winner becomes busy. |
| C. Hotel races deadline | BLOCKED | On a committed `hotel_pending` order, race owning partner `confirm_hotel` with a commitment against system `timeout`. Hold both at the order lock until the actual five-minute database deadline. Verify a single resulting route, and repeat with confirmation committed before the deadline as the control. |
| D. Rider reassignment | BLOCKED | Claim with A, save the assignment revision, then Admin assigns B before pickup. Try A's accept, pickup and deliver against the latest execution revision using A's old assignment revision. Each conflicts without payout. B can continue through pickup and completion. |
| E. Repeated Delivered | BLOCKED | Pick up with the current accepted rider, then race two `deliver` commands with the same expected and assignment revisions and distinct operation IDs. Verify one event, one counter increment and one earning. The exact winner replay has no new effect. Reusing its ID with a different command conflicts. |
| F. Completion route exclusivity | BLOCKED | On a picked-up hotel fixture, race `complete_hotel` with `deliver` at the same revision. On a separate picked-up platform fixture, race the inverse control with the actual assignment revision. In both cases only the active route completes or earns. |
| G. Reconciliation references | BLOCKED | Complete two synthetic orders. Race one identical verified `bank:` reference across the two orders. One record wins and one conflicts. Repeat with eligible refund references, check exact-operation replay and verify only one adjustment, no double reversal and no saved-bill change. Also test wrong-order, failed and mixed-source refund evidence. |
| H. Mid-transaction fault | BLOCKED | Force an event INSERT failure after an otherwise valid rider claim using the test-only probe below. The rider, order and execution updates roll back together. Remove the probe and retry the same request. Separately fail execution insertion after a checkout order insert and validate both rows roll back. |
| I. Placement replay | BLOCKED | Obtain a real isolated V2 quote. Submit the same body and `Idempotency-Key` twice concurrently to `POST /api/orders`, then repeat after restart. Both requests resolve to the original order with one quote/order link, one execution and one saved bill. A changed basket using the same key conflicts. |
| J. Disable enrollment mid-order | BLOCKED | Enroll under approved test flags, save hotel-pending and platform-assigned fixtures, turn the runtime flag off and restart. New orders must follow eligibility without enrollment; old managed orders retain their state and can still finish through the managed path. Check retry and deadline/outbox behavior separately. |

The scheduled last-slot retry had a source-proven ordering defect. Both requests could miss the preliminary replay read, and the second could observe the now-full slot before the billing transaction checked for an existing order. The slot lock now stays in the existing order transaction while billing invokes the capacity check only for a new order. The focused fixture passed for two concurrent admissions, quote replay, changed-basket conflict and a new order rejected at capacity. This verifies the adapter behavior with mock transactions. Scenario I remains blocked on real PostgreSQL. [Scheduled branch](../../server/routes.ts#L2454) · [Billing adapter](../../server/billing.ts#L341) · [Regression](../../tests/billing-sync.test.cjs#L90)

With the Phase 5 scheduler configuration, restarting with the runtime flag off stops automatic deadline and outbox processing. Existing authorized Admin commands still allow timeout, expiry and retry. Validate a controlled drain before approving rollback. [Worker and Admin routes](../../server/hybridDeliveryRoutes.ts#L151)

## Commands for an authorized disposable target

Bind only the separately approved database's libpq environment or credential file. Set `PHASE6_APPROVED_DISPOSABLE_DATABASE` to its approved actual name. Use different approved migration and runtime identities where the deployment does. Confirm name, host, port and role before any mutating command. Keep provider notifications, real payment providers, SMS and email disabled. Run from the primary repository.

```powershell
if (!$env:PHASE6_APPROVED_DISPOSABLE_DATABASE -or !$env:PGHOST -or !$env:PGUSER -or
    $env:PGDATABASE -ne $env:PHASE6_APPROVED_DISPOSABLE_DATABASE) {
  throw 'Bind the approved disposable host, database and role first.'
}
psql -X -w -v ON_ERROR_STOP=1 -c 'SELECT current_database(),current_user,inet_server_addr(),inet_server_port()'
```

Inspect the preflight block of [the existing review SQL](PHASE_4_DATABASE_REVIEW_ONLY.sql) first. Verify the base schema and the applied migration set, including preparation and payer fields. The following is the dependency-ordered command for a disposable target whose base exists and all five listed versions are absent. Remove already-applied entries after review.

```powershell
$phase6MissingMigrations = @(
  'migrations/20261115_billing_quotes.sql',
  'migrations/20261203_admin_hybrid_delivery.sql',
  'migrations/20261203_hybrid_delivery_runtime.sql',
  'migrations/20261124_payment_receipts.sql',
  'migrations/20261201_sandbox_gateway.sql'
)
foreach ($migration in $phase6MissingMigrations) {
  psql -X -w -v ON_ERROR_STOP=1 -f $migration
  if ($LASTEXITCODE -ne 0) { throw "Stopped at $migration" }
}
psql -X -w -v ON_ERROR_STOP=1 -f docs/hybrid-delivery/PHASE_4_DATABASE_REVIEW_ONLY.sql
```

Load approved synthetic test policy and pricing data through existing Admin operations. Set the four existing flags only for isolated enrollment. Place an untouched managed fixture on a V2 quote; then run the existing rollback-only database assertions. Switch to the approved runtime role when validating actual application permissions.

```powershell
psql -X -w -v ON_ERROR_STOP=1 -v "approved_disposable_database=$env:PHASE6_APPROVED_DISPOSABLE_DATABASE" -f docs/proposals/HYBRID_DELIVERY_PHASE_2_ISOLATED_DB_TEST.sql
psql -X -w -v ON_ERROR_STOP=1 -v "approved_disposable_database=$env:PHASE6_APPROVED_DISPOSABLE_DATABASE" -v "disposable_managed_order_id=$env:PHASE6_UNTOUCHED_ORDER_ID" -f docs/hybrid-delivery/PHASE_4_DISPOSABLE_DB_TEST.sql
```

### Run concurrent operations

The [engine driver](../../tests/phase6-hybrid-disposable-driver.mjs) calls the actual database adapter and skips WebSocket, provider and scheduler entry points. Bind the separately approved disposable `DATABASE_URL` explicitly in each terminal. Set the same approved synthetic order ID and the observed current execution revision in both. Example for contender A follows. Contender B uses its separate fixture rider ID and operation ID. For the Admin side of B use actor role `admin` and command `{"type":"assign_rider","riderId":"fixture-rider-b","reason":"Disposable race"}`.

```powershell
$env:NODE_ENV = 'test'
$env:PHASE6_ORDER_ID = '<synthetic-order-id>'
$env:PHASE6_ENGINE_REQUEST_JSON = '{"actor":{"role":"rider","id":"fixture-rider-a"},"command":{"type":"claim"},"expectedRevision":1,"operationId":"phase6-claim-fixture-a"}'
node --import tsx tests/phase6-hybrid-disposable-driver.mjs
```

Hold the same order in a third psql session, started with `-v fixture_order=<synthetic-id>`. Submit both contenders before releasing the row. Confirm their lock waits from the holder session and commit. Use the persisted deadline and `clock_timestamp()` for C.

```sql
BEGIN;
SELECT id FROM public.orders WHERE id = :'fixture_order' FOR UPDATE;
SELECT pid, wait_event_type, wait_event, pg_blocking_pids(pid)
FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock';
COMMIT;
```

Capture a persisted before/after result using the actual synthetic order IDs in the psql variable.

```sql
SELECT o.id, o.status, o.assigned_to, o.payment_status, o.delivery_fee, o.total,
       o.billing_quote_id, e.revision, e.deadline_at, e.state->>'route' AS route,
       e.state->>'assignmentRevision' AS assignment_revision, e.state->'entitlement' AS entitlement,
       e.state->>'refundedDeliveryPaise' AS refund_paise
FROM public.orders o JOIN public.hybrid_delivery_executions e ON e.order_id = o.id
WHERE o.id = :'fixture_order';
SELECT revision, operation_id, actor->>'role' AS role, command->>'type' AS command_type,
       financial_reference IS NOT NULL AS recorded_financial_reference
FROM public.hybrid_delivery_events WHERE order_id = :'fixture_order' ORDER BY revision;
SELECT count(*) AS legacy_payout_rows FROM public.payout_transactions WHERE order_id = :'fixture_order';
```

### Fault probe for H

Use the migration owner on the authorized disposable target only. The `fixture_order` and `fixture_op` variables must identify the specific synthetic claim to fail. Install the probe, run the claim in the application-role terminal, record the rollback, remove the probe and run the identical claim again.

```sql
BEGIN;
CREATE FUNCTION public.phase6_fail_fixture_event() RETURNS trigger LANGUAGE plpgsql AS $phase6$
BEGIN
  IF NEW.order_id = TG_ARGV[0] AND NEW.operation_id = TG_ARGV[1] THEN
    RAISE EXCEPTION 'Phase 6 fixture event failure' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$phase6$;
CREATE TRIGGER phase6_fail_fixture_event BEFORE INSERT ON public.hybrid_delivery_events
FOR EACH ROW EXECUTE FUNCTION public.phase6_fail_fixture_event(:'fixture_order', :'fixture_op');
COMMIT;
-- Run the fixture claim and capture the unchanged rows before cleanup.
BEGIN;
DROP TRIGGER phase6_fail_fixture_event ON public.hybrid_delivery_events;
DROP FUNCTION public.phase6_fail_fixture_event();
COMMIT;
```

### Checkout replay probe for I and J

Supply `PHASE6_SYNTHETIC_ORDER_JSON` as the path to a disposable fixture request with the eligible synthetic kitchen, products, delivery address and slot. Set `PHASE6_ISOLATED_API_ORIGIN` to the loopback origin of the application process bound only to the approved disposable database. Optionally supply a synthetic customer session through `PHASE6_FIXTURE_TOKEN`. The application must use its mock provider and blocked notification transports. Run once with one place available in the selected scheduled slot.

```powershell
$phase6Api = $env:PHASE6_ISOLATED_API_ORIGIN
if ($phase6Api -notmatch '^http://(127\.0\.0\.1|localhost):[0-9]+

## Existing database-free evidence

[Reducer tests](../../tests/hybrid-delivery-execution.test.cjs) exercise deadlines, stale assignments, exclusive completion and reversals. [Engine adapter tests](../../tests/hybrid-delivery-engine.test.cjs) exercise transaction flow through mocked storage. [Billing fixtures](../../tests/billing-sync.test.cjs) cover quote and order persistence contracts, and the [Rider browser fixture](../../tests/hybrid-rider-browser.cjs) exercises a claim conflict against a synthetic endpoint. None changes the A–J PostgreSQL results.
) {
  throw 'Bind the authorized isolated loopback service first.'
}
$phase6Order = Get-Content -Raw -LiteralPath $env:PHASE6_SYNTHETIC_ORDER_JSON | ConvertFrom-Json -AsHashtable
$phase6Headers = @{ 'Idempotency-Key' = 'phase6-' + [guid]::NewGuid().ToString() }
if ($env:PHASE6_FIXTURE_TOKEN) { $phase6Headers.Authorization = 'Bearer ' + $env:PHASE6_FIXTURE_TOKEN }
$phase6Quote = Invoke-RestMethod -Method Post -Uri "$phase6Api/api/checkout/quote" -Headers $phase6Headers -ContentType application/json -Body ($phase6Order | ConvertTo-Json -Depth 15 -Compress)
$phase6Order.quoteId = $phase6Quote.quoteId
$phase6Body = $phase6Order | ConvertTo-Json -Depth 15 -Compress
$phase6Placed = 1..2 | ForEach-Object -Parallel {
  Invoke-RestMethod -Method Post -Uri "$using:phase6Api/api/orders" -Headers $using:phase6Headers -ContentType application/json -Body $using:phase6Body
}
if ($phase6Placed.Count -ne 2 -or !$phase6Placed[0].id -or $phase6Placed[0].id -ne $phase6Placed[1].id) {
  throw 'Concurrent placement did not replay a single order.'
}
if ([decimal]$phase6Placed[0].total * 100 -ne [decimal]$phase6Quote.bill.payablePaise) {
  throw 'Stored order payable differs from the quote.'
}
# Repeat the exact POST after restarting that isolated process with the runtime enrollment flag off.
# Compare the first result and the replay with the persisted inspection SQL and complete any
# previously enrolled synthetic delivery through its existing managed route.
```

When finished, restore the test flags to off and discard the disposable environment according to its approved lifecycle.

## Existing database-free evidence

[Reducer tests](../../tests/hybrid-delivery-execution.test.cjs) exercise deadlines, stale assignments, exclusive completion and reversals. [Engine adapter tests](../../tests/hybrid-delivery-engine.test.cjs) exercise transaction flow through mocked storage. [Billing fixtures](../../tests/billing-sync.test.cjs) cover quote and order persistence contracts, and the [Rider browser fixture](../../tests/hybrid-rider-browser.cjs) exercises a claim conflict against a synthetic endpoint. None changes the A–J PostgreSQL results.

