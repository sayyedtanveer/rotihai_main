# Business operations migration inventory

## Source inventory

| Repository SQL | Scope |
| --- | --- |
| migrations/fssai_compliance.sql and Drizzle meta snapshots | Existing optional FSSAI, vendor type and compliance status columns. |
| migrations/20261115_billing_quotes.sql | Billing quotes and saved order/idempotency evidence. |
| migrations/20261201_sandbox_gateway.sql | Existing gateway sandbox/payment integration. |
| migrations/20261202_delivery_claim_push.sql | Rider claim push records. |
| migrations/20261203_admin_hybrid_delivery.sql | Hybrid configuration and policy revision storage. |
| migrations/20261203_hybrid_delivery_runtime.sql | Hybrid delivery executions, history and source identity. |
| migrations/20261203_phase7_subscription_rider_settlement.sql | Existing subscription Rider terms and exactly-once earnings index. |
| migrations/20261204_delivery_claim_push_receipts.sql | Push provider tickets and receipts. |

## Manually executable draft migration

| Order | File | Review |
| --- | --- | --- |
| 010 | [Onboarding preflight](010_ONBOARDING_PREFLIGHT.sql) | Read-only schema/identity check. Verify both new objects are absent and required master keys and active data types match source. |
| 020 | [Draft schema](020_ONBOARDING_DRAFTS.sql) | Transactional additive tables, exclusive typed master link, open-case uniqueness, event sequence/revision, idempotency and allowed transitions. Review the effective application role and cross-schema privileges. |
| 030 | [Onboarding postflight](030_ONBOARDING_POSTFLIGHT.sql) | Read-only counts, key/index inventory and mismatch queries. Both mismatch results should be empty. |

There is no data backfill or seed for this pilot. The draft service requires an existing inactive master and writes no legacy status. Grant the app role only SELECT/INSERT/UPDATE on draft cases and SELECT/INSERT on event history as needed when the app role differs from the migration owner. No tables are installed through application startup. The preview server needs NODE_ENV development/test with ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED=true. The development client link is independently enabled by VITE_ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED=true.

## Recovery and release review

If DDL fails within 020, roll back the transaction, inspect the reported prerequisite and rerun preflight. If pilot verification fails after commit, switch off both preview settings, stop intake, preserve the case and event history securely, and run the postflight mismatches. Fix forward after review. Any later removal of the pilot tables requires recorded disposition of history and explicit approval.

Full field/evidence storage, genuine bank verification, legal agreement acceptance, approval, tax registry, invoice numbering/PDF, payout run links and export persistence require acceptance validation on a specifically authorized disposable PostgreSQL target and policy inputs. There is no runnable SQL for the undecided live structures. The existing Hybrid precedents and role/issuer decisions are recorded in [O0 database change plan](00_DATABASE_CHANGE_PLAN.md).
