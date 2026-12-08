# Business Operations master SQL manifest

Execution history on existing development and production databases is unknown. The read-only inventories and DBA deployment records determine applicability. Never apply the dated raw Hybrid source files on top of their consolidated equivalents. Each write file owns its transaction. Use an authorized SQL client with stop-on-error and run the files individually in the following order.

| Order | Manual file | Purpose |
| --- | --- | --- |
| 1 | [00_CURRENT_SCHEMA_INSPECTION.sql](../../database/manual-migrations/hybrid-delivery/00_CURRENT_SCHEMA_INSPECTION.sql) | Read-only inventory of the base RotiHai schema. |
| 2 | [01_PRE_MIGRATION_CHECKS.sql](../../database/manual-migrations/hybrid-delivery/01_PRE_MIGRATION_CHECKS.sql) | Confirm compatible base schema and resolve duplicates/precision discrepancies. |
| 3 | [02_ALL_HYBRID_DELIVERY_SCHEMA_CHANGES.sql](../../database/manual-migrations/hybrid-delivery/02_ALL_HYBRID_DELIVERY_SCHEMA_CHANGES.sql) | Canonical existing Hybrid package, including billing, payment evidence, runtime and Phase 7 Rider ledgers and Phase 8 push claims/receipts. |
| 4 | [03_REQUIRED_SEED_DATA.sql](../../database/manual-migrations/hybrid-delivery/03_REQUIRED_SEED_DATA.sql) | Review required configuration without manufacturing policy. |
| 5 | [04_DATA_BACKFILL.sql](../../database/manual-migrations/hybrid-delivery/04_DATA_BACKFILL.sql) | Review legacy and managed counts. |
| 6 | [05_POST_MIGRATION_VALIDATION.sql](../../database/manual-migrations/hybrid-delivery/05_POST_MIGRATION_VALIDATION.sql) | Verify canonical constraints, triggers and reconciliation. |
| 7 | [00_PREFLIGHT.sql](../../database/manual-migrations/business-operations/00_PREFLIGHT.sql) | Inventory current operations schema, master rows and legacy exceptions. |
| 8 | [01_SECURITY_AND_PRIVACY_SCHEMA.sql](../../database/manual-migrations/business-operations/01_SECURITY_AND_PRIVACY_SCHEMA.sql) | Named scopes, bank evidence and immutable approval. |
| 9 | [02_PARTNER_ONBOARDING.sql](../../database/manual-migrations/business-operations/02_PARTNER_ONBOARDING.sql) | Case/event reuse, Partner state, invites, evidence, agreements and audit. |
| 10 | [03_RIDER_ONBOARDING.sql](../../database/manual-migrations/business-operations/03_RIDER_ONBOARDING.sql) | Rider activation marker and dispatch constraints for orders/drop assignments. |
| 11 | [04_BACKFILL_AND_LEGACY_TRANSITION.sql](../../database/manual-migrations/business-operations/04_BACKFILL_AND_LEGACY_TRANSITION.sql) | Read-only inventory of unresolved legacy cases and active records. |
| 12 | [05_REQUIRED_SEEDS.sql](../../database/manual-migrations/business-operations/05_REQUIRED_SEEDS.sql) | Read-only named permission inventory. |
| 13 | [06_POSTFLIGHT.sql](../../database/manual-migrations/business-operations/06_POSTFLIGHT.sql) | Verify managed activation, audits and approval consistency. |
| 14 | [08_FINANCE_AND_GST.sql](../../database/manual-migrations/business-operations/08_FINANCE_AND_GST.sql) | Permissions, GST versions/approvals, effective index and overlap guard. |
| 15 | [09_INVOICES.sql](../../database/manual-migrations/business-operations/09_INVOICES.sql) | Approved series and counter, immutable invoice/note snapshots, identity uniqueness, order/original FKs and exception index. |
| 16 | [10_SETTLEMENT_STATEMENTS.sql](../../database/manual-migrations/business-operations/10_SETTLEMENT_STATEMENTS.sql) | Frozen period headers, unique source links and audit revisions, plus immutable payout runs and unique statement membership. |
| 17 | [11_FINANCE_POSTFLIGHT.sql](../../database/manual-migrations/business-operations/11_FINANCE_POSTFLIGHT.sql) | Validate Finance relations, independent decisions, overlap, invoice sequence and source links. |
| 18 | [12_SETTLEMENT_CONTROLS.sql](../../database/manual-migrations/business-operations/12_SETTLEMENT_CONTROLS.sql) | Permission enum, immutable payout-run approvals, source owner and predecessor FKs, and initial-period uniqueness. |
| 19 | [13_ONBOARDING_RETENTION.sql](../../database/manual-migrations/business-operations/13_ONBOARDING_RETENTION.sql) | Retention grant, legal-hold FK, nullable encrypted payload with purge timestamp, and one-way history trigger. |
| 20 | [14_INVOICE_ARTIFACTS.sql](../../database/manual-migrations/business-operations/14_INVOICE_ARTIFACTS.sql) | Partial unique order/issuer index, archived PDF bytes and SHA-256 linked to an invoice, and archive immutability. |
| 21 | [15_GAP_CLOSURE_POSTFLIGHT.sql](../../database/manual-migrations/business-operations/15_GAP_CLOSURE_POSTFLIGHT.sql) | Read-only checks for lineage, maker/checker separation, per-issuer uniqueness and retention. |
| 22 | [09_HYBRID_PARTNER_CONSENT_AND_READINESS.sql](../../database/manual-migrations/hybrid-delivery/09_HYBRID_PARTNER_CONSENT_AND_READINESS.sql) | Hotel agreement policy binding, Partner acceptance and append-only delivery readiness events. Requires the canonical Hybrid and O1 schema. Apply when these objects are missing. |

## Objects and compatibility

| SQL group | Objects, constraints, foreign keys and indexes |
| --- | --- |
| Hybrid 02 | Canonical base prerequisites and altered billing/payment, fulfillment/pickup, subscriptions and webhook fields. Includes the persistence and verification of managed policies, execution, order events, payment receipts, gateway refunds, Rider earning events, offer claims, Expo tickets and receipts. The SQL and [Hybrid change inventory](../../database/manual-migrations/hybrid-delivery/HYBRID_DELIVERY_DATABASE_CHANGE_INVENTORY.md) enumerate exact phase columns, constraints, FKs and indexes without replaying dated files. |
| Operations 01–03 | Named security, payout and onboarding permissions. Bank reference uniqueness and protected checker audit. Case, submissions, evidence, agreement, acceptance and timeline constraints with case/master and step revision FKs, plus Partner/Rider onboarding gates and dispatch triggers. |
| Operations 08–10 | Effective GST dates and keys with overlap/independence guard. Immutable invoices with order/original FKs, issuer/year/series approval and unique source. Statement, source, audit and payout-run membership FKs and keys. |
| Operations 12–14 | Unique predecessor, source owner, initial-period index and extra approval scope. Legal hold and protected purge fields and triggers. Unique customer invoice per order/issuer and archive FK. |

## Backfill and seeds

Hybrid 03/04 and Operations 04/05 supply the approved inventory, transition and seed checks. Preserve existing active master exceptions until Operations reviews them. The new ledgers are empty for a new installation. No real approvals, GST rates, role grants, series, bank records or evidence are seeded. Existing issued documents remain available via legacy PDF generation unless already archived.

## Execution and verification

Run preflight under the DBA reviewer and resolve all schema or data discrepancies. Apply only genuinely outstanding write files. Before the rollout, run Hybrid 05 and Operations 06, 11 and 15. Expect zero rows from conflict, inconsistent lineage, self-approval, duplicate invoice and incorrect purge queries. Review index/constraint inventory, role grant counts and intentional legacy exceptions. Record each result against the target release record.

Use `psql -X -v ON_ERROR_STOP=1 -f <absolute-file>` from an approved, already configured database session. The [recovery guide](../../database/manual-migrations/business-operations/07_RECOVERY_GUIDE.md) describes preservation of audit data and forward recovery.
