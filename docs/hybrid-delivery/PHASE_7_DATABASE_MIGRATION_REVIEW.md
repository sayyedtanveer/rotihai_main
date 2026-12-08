# Phase 7 PostgreSQL migration review

**Status: BLOCKED.** No approved disposable database target was supplied. The [Phase 7 migration](../../migrations/20261203_phase7_subscription_rider_settlement.sql) was prepared for review. It follows the Phase 2 and Phase 4 prerequisites in the [Phase 6 database review](PHASE_6_DATABASE_CONCURRENCY_RESULTS.md) and the existing subscription/log schema. It makes no historical order or subscription update.

The migration adds one immutable agreement per subscription and an append-only rider event history per drop. Foreign keys restrict deletion of related records. One partial unique index covers an earning per drop, and case-normalized indexes defend reference uniqueness. Existing managed payout and subscription paths take the same transaction-scoped advisory lock for a shared external reference. The completion trigger prevents an approved drop from using a legacy Delivered shortcut and blocks changes to earned drop date, rider, delivery status or subscription. The application locks relevant rows around lifecycle and posting. Validate least-privilege runtime grants and execute scope on the disposable target. Do not use the schema owner as an application role.

## Approved-target execution order

1. Follow [Phase 6 setup](PHASE_6_DATABASE_CONCURRENCY_RESULTS.md) with the approved DSN, synthetic identities and actual schema prerequisites. Run the Phase 7 migration only on that authorized target. Inspect duplicate case-normalized historical references before the new index. A duplicate aborts the migration for review.
2. Execute the existing real claim, assign, confirmation, competing completion, duplicate Delivered, stale assignment, immutable bill and rollback scenarios from Phase 6 using its guarded driver in independent processes. Use a locked order row as barrier.
3. On a test order with verified selected variant and `hotelSubtotalPaise=18000`, complete via hotel pickup and reviewed completion. Under the same starting revision race `record_vendor_paid` from two Admin actors for food 18000 and delivery 2500. Require one payment and one conflict, unique reference, no legacy payout row and original payable. Replay the exact winner and reuse its reference on another fixture order. The replay must have no extra event, and cross-order reference reuse must conflict.
4. Repeat with platform rider completion. Require hotel food and rider delivery liabilities, no hotel delivery compensation, and one current assignment. Verify verified partial refunds and reversal caps while preserving the original bill. Inject a trigger failure before the final event insert in the fixture transaction and confirm the complete rollback.
5. On a synthetic paid subscription, approve a 2200 paise per-drop agreement, with at least two eligible scheduled drops and documented included funding. Run the [Phase 7 guarded drop driver](../../tests/phase7-disposable-subscription.mjs) with the command below to submit two independent concurrent transactions for one assigned drop. Verify one earned event, one decrement, one Delivered history entry, unchanged subscription final amount, and one successful exact replay. Compare pending/missed/pre-dispatch rescheduled fixtures. Competing Admin payments on one drop must serialize, and duplicate cross-scope references must be rejected.
6. With enrollment off, restart the isolated development worker with verified prerequisites and automatic drain enabled. Verify the pre-existing marked order still reaches timed fallback/expiry and emits only a mocked outbox offer. Verify zero new enrollment. Rehearse the explicit automatic-drain stop and manual Admin command path.

| Required real check | Phase 7 result |
| --- | --- |
| Two riders, Admin vs rider, timeout vs confirmation, hotel vs rider completion | BLOCKED |
| Duplicate Delivered, hotel food payment, subscription rider earning, concurrent settlement | BLOCKED |
| Stale assignment, immutable snapshots, refund/reversal cap, injected transaction rollback | BLOCKED |
| Enrollment-off drain, repeated manual reference, exact selected-variant amount | BLOCKED |

### Guarded fixture command

From the primary repository, supply a fresh fixture before invoking the driver. It verifies the database name before importing the execution service and uses the PostgreSQL pool for separate transactions.

```powershell
$env:NODE_ENV='test'
$env:DATABASE_URL=$approvedDisposableDsn
$env:PHASE7_APPROVED_DISPOSABLE_DATABASE=$approvedDisposableName
$env:PHASE7_SUBSCRIPTION_ID=$syntheticPaidSubscriptionId
$env:PHASE7_DROP_ID=$freshAssignedOutForDeliveryDropId
$env:PHASE7_RIDER_ID=$approvedSyntheticRiderId
node --import tsx tests/phase7-disposable-subscription.mjs
```
