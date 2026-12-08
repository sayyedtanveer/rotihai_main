# Phase 8 migration review

No migration was applied. Phase 8 adds no database schema. Native foreground presentation and the tender check only use existing fields and APIs.

| Order | Migration or base requirement | Reason |
| --- | --- | --- |
| 1 | Existing order, rider, subscription/log, legacy payout, wallet and payment schema | Foreign keys and existing contracts must resolve. Preserve existing role ownership. |
| 2 | [20261115 billing quotes](../../migrations/20261115_billing_quotes.sql) | Saved quote and immutable bill evidence. |
| 3 | [20261201 sandbox gateway](../../migrations/20261201_sandbox_gateway.sql) where approved, and [20261202 Rider push](../../migrations/20261202_delivery_claim_push.sql) for the provider path | Gateway references and rider registration/outbox. Sandbox credentials remain separate. |
| 4 | [20261203 Admin policy](../../migrations/20261203_admin_hybrid_delivery.sql) | Append-only approved policy revisions. |
| 5 | [20261203 runtime](../../migrations/20261203_hybrid_delivery_runtime.sql) | Execution and delivery audit events, coverage and integrity triggers. |
| 6 | [20261203 Phase 7 settlement](../../migrations/20261203_phase7_subscription_rider_settlement.sql) | Contract funding and one earning per covered drop, normalized reference protection and immutable history. |

Check billing quote retention, legacy compatibility, normalized duplicate references and runtime grants before rehearsal. Inspect indexes and triggers afterwards and prepare backup/restore independently. Keep feature flags off and preserve active order ledgers. [Phase 7 review](PHASE_7_DATABASE_MIGRATION_REVIEW.md) · [Phase 12 release plan](PHASE_12_DATABASE_RELEASE.md)
