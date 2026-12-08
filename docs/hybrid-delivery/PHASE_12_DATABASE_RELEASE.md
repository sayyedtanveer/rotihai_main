# Phase 12 database release

**BLOCKED for release.** The review found no additional migration necessary for the scoped notification and refund corrections. The billing, payment receipt, Rider device, policy, managed execution and subscription rider migrations remain independently reviewed, pending an authorized live rehearsal.

## Ordered execution checklist

Use an explicitly approved target and least-privilege separate runtime and migration roles. Verify the database identity, schema inventory, active constraints, replication health, restore procedure and compatible application revision. Inventory base subscription and order prerequisites. Preserve linked checkout quotes and evidence.

1. Review order numeric transformations and locking in [billing quote and snapshot](../../migrations/20261115_billing_quotes.sql). Rehearse with representative row/volume data and an agreed maintenance window. Existing wallet and order tables are dependencies.
2. Review [existing payment receipts](../../migrations/20261124_payment_receipts.sql). When the authorized rehearsal includes sandbox tooling, add [gateway sandbox](../../migrations/20261201_sandbox_gateway.sql) in dependency order.
3. Apply reviewed [Rider push persistence](../../migrations/20261202_delivery_claim_push.sql) when its backend is authorized.
4. Apply [approved policy history](../../migrations/20261203_admin_hybrid_delivery.sql), then [runtime execution and events](../../migrations/20261203_hybrid_delivery_runtime.sql).
5. Before Phase 7, check normalized historical reference collisions without modifying them. Apply [subscription settlement and normalized references](../../migrations/20261203_phase7_subscription_rider_settlement.sql) only after conflict review.
6. Use separately selected blocks from [read-only preflight and postflight](PHASE_12_DB_RELEASE_CHECKS_READ_ONLY.sql). Confirm required tables, constraints, triggers, expected grants and zero reconciliation anomalies. Some blocks require Phase 4 or Phase 7 objects. Run the [real concurrency suite](PHASE_8_POSTGRES_CONCURRENCY_REPORT.md) only on a disposable fixture.

Use signed-off backup and tested restore before any later release. Lock-heavy schema changes and unique-index scans must be scheduled. On failure, keep flags off, stop the affected step, inspect SQLSTATE and resume with an approved forward-fix. Keep financial records immutable and preserve compatible code until active managed orders drain. No destructive rollback SQL is proposed. [Phase 8 migration audit](PHASE_8_MIGRATION_REVIEW.md)
