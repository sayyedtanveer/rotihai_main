# Business Operations and Hybrid Delivery migration order

**Status: the combined 17-file sequence, including Phase 8 push receipts, passed on a disposable PostgreSQL database initialized from the repository schema. Production migration remains BLOCKED pending target preflight and DBA approval.**

Run each listed file individually from an authorized SQL client with stop-on-error. Preserve audit data and do not replay historical raw files alongside their consolidated equivalents. No script is connected to application startup.

| Order | Manual file | Purpose |
| --- | --- | --- |
| 1 | [Hybrid 00 current schema](../../database/manual-migrations/hybrid-delivery/00_CURRENT_SCHEMA_INSPECTION.sql) | Read-only inventory of the base RotiHai schema. |
| 2 | [Hybrid 01 prechecks](../../database/manual-migrations/hybrid-delivery/01_PRE_MIGRATION_CHECKS.sql) | Confirm compatible base schema and resolve duplicates/precision discrepancies. |
| 3 | [Hybrid 02 consolidated DDL](../../database/manual-migrations/hybrid-delivery/02_ALL_HYBRID_DELIVERY_SCHEMA_CHANGES.sql) | Canonical existing Hybrid package, including billing, payment evidence, runtime and Phase 7 Rider ledgers and Phase 8 push claims/receipts. |
| 4 | [Hybrid 03 seed review](../../database/manual-migrations/hybrid-delivery/03_REQUIRED_SEED_DATA.sql) | Review required configuration without manufacturing policy. |
| 5 | [Hybrid 04 backfill inventory](../../database/manual-migrations/hybrid-delivery/04_DATA_BACKFILL.sql) | Review legacy and managed counts. |
| 6 | [Hybrid 05 validation](../../database/manual-migrations/hybrid-delivery/05_POST_MIGRATION_VALIDATION.sql) | Verify canonical constraints, triggers and reconciliation. |
| 7 | [Operations 00 preflight](../../database/manual-migrations/business-operations/00_PREFLIGHT.sql) | Inventory current operations schema, master rows and legacy exceptions. |
| 8 | [Operations 01 security and privacy](../../database/manual-migrations/business-operations/01_SECURITY_AND_PRIVACY_SCHEMA.sql) | Named scopes, bank evidence and immutable approval. |
| 9 | [Operations 02 Partner](../../database/manual-migrations/business-operations/02_PARTNER_ONBOARDING.sql) | Case/event reuse, Partner state, invites, evidence, agreements and audit. |
| 10 | [Operations 03 Rider](../../database/manual-migrations/business-operations/03_RIDER_ONBOARDING.sql) | Rider activation marker and dispatch constraints for orders/drop assignments. |
| 11 | [Operations 04 transition](../../database/manual-migrations/business-operations/04_BACKFILL_AND_LEGACY_TRANSITION.sql) | Read-only inventory of unresolved legacy cases and active records. |
| 12 | [Operations 05 seeds](../../database/manual-migrations/business-operations/05_REQUIRED_SEEDS.sql) | Read-only named permission inventory. |
| 13 | [Operations 06 postflight](../../database/manual-migrations/business-operations/06_POSTFLIGHT.sql) | Verify managed activation, audits and approval consistency. |
| 14 | [Operations 08 Finance/GST](../../database/manual-migrations/business-operations/08_FINANCE_AND_GST.sql) | Permissions, GST versions/approvals, effective index and overlap guard. |
| 15 | [Operations 09 invoices](../../database/manual-migrations/business-operations/09_INVOICES.sql) | Approved series and counter, immutable invoice/note snapshots, identity uniqueness, order/original FKs and exception index. |
| 16 | [Operations 10 statements](../../database/manual-migrations/business-operations/10_SETTLEMENT_STATEMENTS.sql) | Frozen period headers, unique source links and audit revisions, plus immutable payout runs and unique statement membership. |
| 17 | [Operations 11 Finance postflight](../../database/manual-migrations/business-operations/11_FINANCE_POSTFLIGHT.sql) | Validate Finance relations, independent decisions, overlap, invoice sequence and source links. |

The original GST prototype introduced no SQL. Earlier O0 draft-only scripts are superseded for fresh installation by Operations 02, which reuses prior case/event tables when compatible. For a target already at Operations 03, inspect previously applied objects and run only outstanding manual scripts. Existing Hybrid dated files 20261203 Admin/runtime/Phase 7, 20261202 delivery claim push and 20261204 delivery claim push receipts are source revisions behind the consolidated package, with billing/payment/sandbox dependencies in its inventory. Phases 9–12 introduced review and release work without a new financial ledger. Hybrid optional destructive and recovery scripts are excluded from the standard forward sequence. [Hybrid inventory](../../database/manual-migrations/hybrid-delivery/HYBRID_DELIVERY_DATABASE_CHANGE_INVENTORY.md)

Never seed named role grants, legal issuers, tax approvals, receipts or verified entities from fixture values. DBA configures authorized Finance roles and approved issuer/year/series rows with the Finance decision reference on the approved target. No data backfill is needed for the new empty financial documents. Review rollback instructions before the window and retain committed ledgers if recovery is necessary. [Operations recovery guide](../../database/manual-migrations/business-operations/07_RECOVERY_GUIDE.md)
