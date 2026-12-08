# Phase 7 managed runtime drain

Enrollment still requires the independent runtime flag, ordinary pricing V2, verified prerequisites, approved policy and the nonproduction guard. Existing managed orders retain the marker, immutable snapshot and managed APIs even after enrollment is disabled.

In development with verified prerequisites, the [existing worker](../../server/hybridDeliveryRoutes.ts) processes already-enrolled deadlines and outbox offers independently of the enrollment flag. `ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED=false` explicitly pauses automatic drain. Existing authenticated Admin timeout, expiry, fallback and retry commands retain per-order revision protection. Production background activation remains outside this rollout. The dispatcher keeps a still-open, unpublished managed offer eligible for a retry when no rider is available.

## Rollback procedure

1. Turn off new enrollment and subscription agreement opt-in. Preserve the prior policy revisions and saved rate pins.
2. Keep compatible guarded code and schema for active records. Observe existing timer/outbox progress in the approved isolated environment. Disable automatic drain only during incident containment. Assign an operator to review exceptions individually through existing authenticated controls.
3. Reconcile saved assignment, delivery and financial references as active orders drain. Preserve existing events and old payment sessions. Keep linked checkout quotes.
4. Preserve the database migration and audit history until an approved retention/restore review. A code rollback that cannot read the managed marker, food balance or subscription liabilities is unsafe.
5. Confirm no active or unresolved managed record remains before any separately approved infrastructure change. The Phase 6 concurrency protocol and Phase 7 settlement driver must pass before pilot.
