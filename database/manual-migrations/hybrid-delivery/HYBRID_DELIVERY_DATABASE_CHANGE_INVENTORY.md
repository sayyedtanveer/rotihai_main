# RotiHai Hybrid Delivery database change inventory

## Scope and counts

These are package definitions for the supported legacy baseline. The number actually created or widened depends on the catalog on the chosen target. No existing development or production database was inspected.

| Object or operation | Count in the package |
| --- | ---: |
| New tables | 12, including 4 billing and gateway prerequisites |
| Existing tables altered | 8, including 2 tables that receive only triggers |
| Columns added to existing tables | 6 |
| Columns defined within new tables | 104 |
| Existing columns widened | 12, all to `numeric(14,2)` |
| Existing columns renamed or deleted | 0 |
| Standalone indexes | 20, including 2 order uniqueness requirements that can reuse existing equivalent indexes |
| Internal indexes backing primary/unique constraints | 19 |
| Primary key, foreign key, unique and check constraints | 73, comprising 12 primary keys, 13 foreign keys, 7 unique constraints and 41 checks |
| Functions and triggers | 11 functions and 13 triggers, including 1 deferred constraint trigger |
| Required seed rows, historical backfill rows and destructive operations | 0 |

No enum, view, sequence or extension is created. Lifecycle enum definitions are preserved and checked as prerequisites. New logical policy classes are rows and JSON values under an approved Admin workflow. No hybrid pricing or settlement rate is supplied by SQL.

## Source migration disposition

The ordered manual package is the execution source for this handoff. Existing migration files remain evidence for their original intent and are not known to be applied to any target.

| Source | Status in this handoff | Runtime dependency |
| --- | --- | --- |
| `20261115_billing_quotes.sql` | Existing. Consolidated with exact numeric prechecks, alternate equivalent order-key recognition and a catalog check for the bill guard. The source trigger-replacement statements are omitted. | Billing and recovery, immutable payable, paise precision, persisted quote and order reference. |
| `20261124_payment_receipts.sql` | Existing. Canonical payment evidence shape. The same-named table from `scripts/create-missing-tables.sql` is incompatible. | Verified receipt processing, Admin verification, saved payment and gateway refund ceiling. |
| `20261201_sandbox_gateway.sql` | Existing. Empty schema included for the sandbox evidence lane. Runtime configuration remains manual. | Idempotent provider attempts and gateway refunds. No provider calls or credentials are created. |
| `20261203_admin_hybrid_delivery.sql` | Existing. Consolidated. | Phase 2 draft, approval and disabled policy version history. |
| `20261203_hybrid_delivery_runtime.sql` | Existing. Consolidated with data validation for existing Rider coverage. | Phase 4 enrollment, assignment, offer outbox and immutable financial/operational events. |
| `20261202_delivery_claim_push.sql` | Existing. Consolidated. | Phase 5 Rider token registration and Home Chef/legacy queue. |
| `20261203_phase7_subscription_rider_settlement.sql` | Existing source. **Superseded for this handoff** by the corrected definition in 02. PostgreSQL 17 rejected the original `IF ... - CASE ... END THEN` in `verify_subscription_rider_event`. Parenthesizing `CASE` preserves the exact approved amount formula. | Phase 7 funded agreements, per-drop earnings, paid and reversed entries, coverage guards, and case-insensitive reference uniqueness. |
| `20261204_delivery_claim_push_receipts.sql` | Existing. Consolidated. Supersedes the earlier Phase 8 report’s no-DDL finding specifically for real push closure. | Correlates Expo send tickets and delayed receipts, limits receipt attempts and stores token and registration digests. |
| `02_ALL_HYBRID_DELIVERY_SCHEMA_CHANGES.sql` and accompanying inspection scripts | Newly prepared. Manual execution. | One reviewed transaction plus read-only compatibility and integrity checks. |
| `06_OPTIONAL_DESTRUCTIVE_CHANGES.sql` | Newly prepared. No approved destructive operations. | Operational reference only. |

The source migrations and audit evidence are in [migrations](../../../migrations), [Hybrid Delivery reports](../../../docs/hybrid-delivery), [initial Admin inventory](../../../docs/HYBRID_DELIVERY_PHASE_2_ADMIN_CONFIGURATION.md) and [Phase 1 design](../../../docs/HYBRID_DELIVERY_PHASE_1_AUDIT_AND_DESIGN.md).

## Existing settings and runtime cross-check

| Phase | Runtime and persistence | Migration decision |
| --- | --- | --- |
| 1–2 | The `chefs` delivery fields, `delivery_settings`, `delivery_partner_payouts`, subscriptions and plans. | Preserve `chef_type`, `max_delivery_distance_km`, `free_delivery_threshold` and `fulfillment_mode`. Missing legacy columns should be reconciled against the base ORM before running this overlay. Vendor minimums, scope, funding ceilings and approvals are in `hybrid_delivery_policy_revisions.config` and `policy_references`. |
| 3 | `server/billing.ts`, `server/checkoutRecovery.ts` and `shared/deliveryUtils.ts` read current slabs and payout rates, store V1/V2 quote data and keep linked private cost evidence. | Reuse billing dependency and existing `products.hotel_price` and `product_variants.hotel_price`. No delivery pricing version column or retrospective repricing. |
| 4 | `server/hybridDeliveryPolicyResolver.ts` and `server/hybridDeliveryEngine.ts` use the order marker, approved policies, `delivery_personnel.hybrid_service_pincodes`, executions, revisions, operation IDs, deadlines, offers and legacy payout guard. | All durable columns and exact gate/index names are included. A JSON state revision and event protect the claim and settlement, with no separate assignment table. |
| 5–6 | Rider and Partner surfaces use existing `pending_broadcasts` and web `push_subscriptions`, the execution outbox, and Rider-only push devices and legacy jobs. | Check the existing browser notification schema. Preserve the distinct Customer/Partner push infrastructure and its independent migrations. |
| 7 | `server/subscriptionRiderSettlement.ts` posts covered per-drop earnings and corrections, using the existing subscription balance and delivery log. `shared/hybridDeliveryExecution.ts` records Hotel food/delivery and platform Rider liabilities as distinct JSON components. | Install agreement/event ledgers and triggers. The Hotel settlement ledger is the existing execution/event state. Reference comparisons and advisory locks span the relevant order and subscription lanes. |
| 8 closure | `server/deliveryClaimPush.ts` uses `delivery_push_devices`, `delivery_claim_push_jobs` and `delivery_claim_push_receipts`. | Coverage eligibility, stable offer keys and delayed receipt tracking are represented. Plain Expo tokens remain confined to the existing registration and legacy queue tables. |
| 9 | Combined food and delivery refunds use saved bill tender, `command.amountPaise` and `command.foodRefundPaise`, the execution’s cumulative reversals and gateway/merchant evidence. | No new refund-allocation columns. `order_gateway_refunds` is the existing provider evidence; business allocation is retained in managed events and state. Unreadable historic tender requires review. |
| 10–12 | End-to-end operations, pilot gates, rollout and emergency drain use the same schema. | No additional DDL. Retain immutable history and review runtime permissions, checkout compatibility and state before production activation. |

Runtime queries were cross-checked against the [ORM schema](../../../shared/schema.ts), [Hybrid execution engine](../../../server/hybridDeliveryEngine.ts), [subscription settlement](../../../server/subscriptionRiderSettlement.ts), [Rider push worker](../../../server/deliveryClaimPush.ts), [payment receipts](../../../server/services/paymentReceipts.ts) and [gateway storage](../../../server/services/orderGateway.ts).

## Conflicts, duplicates and prerequisites

- The alternate `payment_receipts` initializer specifies `id` as the key, a globally unique `transaction_id`, `integer` paise and `varchar(3)` currency, and lacks `recorded_at`, `outcome`, `reason`, and `resolved_at`. Runtime requires the canonical composite key `(provider, transaction_id)`, `bigint` paise, `text` currency, lifecycle fields and foreign keys. The package rejects the alternate shape. If a target has it, review and reconcile actual evidence before selecting a separate migration. Do not classify historical captures by guessing an outcome. [Alternate initializer](../../../scripts/create-missing-tables.sql) · [Canonical payment receipt migration](../../../migrations/20261124_payment_receipts.sql)
- The ORM uses alternate names for the two order one-column unique keys. 02 adopts valid compatible definitions so the same invariant is not indexed twice. The original exact and Phase 7 normalized managed financial-reference indexes serve overlapping uniqueness purposes. The resolver and error handling still reference the exact index, so both remain. [Order schema](../../../shared/schema.ts) · [Resolver gate](../../../server/hybridDeliveryPolicyResolver.ts)
- Manual SQL owns the execution, event/outbox, subscription rider, Rider push, gateway and payment receipt definitions that the ORM does not fully declare. A successful Drizzle export or push alone is insufficient. The journal names `0001_sour_vance_astro`, `0002_gigantic_blackheart` and `0005_bumpy_wallow` without matching files here. The older `020_create_subscription_delivery_logs.ts` uses unsupported `CREATE TYPE IF NOT EXISTS ... AS ENUM` and its enum omits current preparation statuses. Existing subscription tables and current enum values are checked. [Journal](../../../migrations/meta/_journal.json) · [Old initializer](../../../migrations/020_create_subscription_delivery_logs.ts)
- Legacy reset, seed and generic schema-sync scripts are outside this migration sequence. The repository contains `TRUNCATE`/cascading-drop SQL intended for other workflows. They would destroy data if used for this upgrade. [Legacy reset](../../../reset-db-compact.sql) · [Legacy bulk reset](../../../DATABASE_MIGRATION_SCRIPT.sql)
- No required unused schema object or sanctioned destructive cleanup was found in scope. Prepared Chef or Customer push schemas, preparation outbox, legacy pricing and data-loading scripts remain independent baseline or service migrations. A shared case-insensitive settlement reference collision, an unreadable tender record, or missing managed evidence requires operational and Finance review. [Database release report](../../../docs/hybrid-delivery/PHASE_12_DATABASE_RELEASE.md) · [Production readiness](../../../docs/hybrid-delivery/PHASE_12_FINAL_READINESS.md)

## Validation evidence

**Static review passed. Disposable PostgreSQL 17.5 validation passed on 4 December 2026.** The rehearsal used a new localhost-only cluster. It built a pre-Hybrid fixture from the repository’s Drizzle export with the older integer money types and without the overlay. It also tested the current ORM export and a baseline with the original migrations plus the narrow Phase 7 parser correction. All three reached the required schema. Reapplication preserved the catalog and reused the two existing order uniqueness constraints. Sample order totals, wallet values, payouts and the existing configurable fee-waiver value were preserved.

| Check | Result |
| --- | --- |
| Schema contract | 249 catalog entries checked, plus the two order unique keys by shape. Tables, types, defaults, constraints, index definitions and trigger definitions matched. |
| Migration safety | Unsafe precision conversion, an incompatible existing checkout column, the alternate receipt initializer, and duplicate case-folded historical references were rejected. The synthetic data remained intact. |
| Managed and financial invariants | Deferred enrollment, immutable bills and events, revision checks, legacy payout guard, unique claim operation and external references, funded subscription completion, overpayment rejection, gateway evidence and Rider receipt retry limits passed. |
| Post-migration reconciliation | A valid combined food and delivery refund passed. A deliberately mismatched execution refund total appeared in the issues grid. |
| Role check | A separate disposable non-owner role with ledger read and insert grants could read its scope and could not rewrite a stored event. Production role grants remain a target-specific review. |
| Backend regressions | 39 tests passed across pricing compatibility, policy resolution, managed execution and subscription settlement. |

The rehearsal establishes SQL behavior on the repository’s schema and synthetic data. Target schema, job volume, real payment evidence and production permissions still require the manual preflight and post-migration steps. [Execution guide](08_MIGRATION_EXECUTION_GUIDE.md)

A follow-up rehearsal covered the 15 reported prerequisite mismatches using the repository’s legacy types. Inspection, preflight, consolidated DDL and post-validation passed with `text` IDs, text subscription statuses and a `numeric(10,2)` plan price. This verified that the migration can retain the legacy types and values. The baseline diagnostics now show the actual incompatible type or missing object. [Legacy schema source](../../../reset-db-compact.sql)

## Schema object details

### Tables and columns

| Phase | Table | Operation | Column/Object | Data Type | Source Migration |
| --- | --- | --- | --- | --- | --- |
| 3 dependency | `checkout_quotes` | CREATE TABLE | `checkout_quotes` | Ordinary logged table | `20261115_billing_quotes.sql` |
| 3 dependency | `checkout_quotes` | Column definition | `created_at` | `timestamp without time zone` NOT NULL DEFAULT `now()` | `20261115_billing_quotes.sql` |
| 3 dependency | `checkout_quotes` | Column definition | `data` | `jsonb` NOT NULL | `20261115_billing_quotes.sql` |
| 3 dependency | `checkout_quotes` | Column definition | `expires_at` | `timestamp without time zone` NOT NULL | `20261115_billing_quotes.sql` |
| 3 dependency | `checkout_quotes` | Column definition | `id` | `character varying` NOT NULL | `20261115_billing_quotes.sql` |
| 3 dependency | `checkout_quotes` | Column definition | `input_hash` | `text` NOT NULL | `20261115_billing_quotes.sql` |
| 3 dependency | `checkout_quotes` | Column definition | `owner` | `text` NOT NULL | `20261115_billing_quotes.sql` |
| 7 dependency | `payment_receipts` | CREATE TABLE | `payment_receipts` | Ordinary logged table | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | Column definition | `amount_paise` | `bigint` NOT NULL | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | Column definition | `currency` | `text` NOT NULL | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | Column definition | `order_id` | `character varying` NOT NULL | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | Column definition | `outcome` | `text` NOT NULL DEFAULT `'received'::text` | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | Column definition | `provider` | `text` NOT NULL | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | Column definition | `reason` | `text` NULL permitted | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | Column definition | `recorded_at` | `timestamp with time zone` NOT NULL DEFAULT `now()` | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | Column definition | `resolved_at` | `timestamp with time zone` NULL permitted | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | Column definition | `settled_at` | `timestamp with time zone` NOT NULL | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | Column definition | `transaction_id` | `text` NOT NULL | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | Column definition | `verified_by` | `character varying` NULL permitted | `20261124_payment_receipts.sql` |
| 7/9 dependency | `order_gateway_attempts` | CREATE TABLE | `order_gateway_attempts` | Ordinary logged table | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | Column definition | `amount_paise` | `bigint` NOT NULL | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | Column definition | `created_at` | `timestamp with time zone` NOT NULL DEFAULT `now()` | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | Column definition | `expires_at` | `timestamp with time zone` NOT NULL | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | Column definition | `last_event_at` | `timestamp with time zone` NULL permitted | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | Column definition | `last_payment_state` | `text` NULL permitted | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | Column definition | `merchant_order_id` | `text` NOT NULL | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | Column definition | `order_id` | `character varying` NOT NULL | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | Column definition | `payment_session_id` | `text` NULL permitted | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | Column definition | `provider` | `text` NOT NULL | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | Column definition | `provider_order_id` | `text` NULL permitted | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | Column definition | `request_key` | `uuid` NOT NULL | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_refunds` | CREATE TABLE | `order_gateway_refunds` | Ordinary logged table | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_refunds` | Column definition | `amount_paise` | `bigint` NOT NULL | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_refunds` | Column definition | `created_at` | `timestamp with time zone` NOT NULL DEFAULT `now()` | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_refunds` | Column definition | `order_id` | `character varying` NOT NULL | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_refunds` | Column definition | `provider_refund_id` | `text` NULL permitted | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_refunds` | Column definition | `refund_id` | `uuid` NOT NULL | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_refunds` | Column definition | `state` | `text` NOT NULL DEFAULT `'created'::text` | `20261201_sandbox_gateway.sql` |
| 2 | `hybrid_delivery_policy_revisions` | CREATE TABLE | `hybrid_delivery_policy_revisions` | Ordinary logged table | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | Column definition | `approved_by` | `character varying` NULL permitted | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | Column definition | `config` | `jsonb` NOT NULL | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | Column definition | `created_at` | `timestamp with time zone` NOT NULL DEFAULT `now()` | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | Column definition | `effective_at` | `timestamp with time zone` NULL permitted | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | Column definition | `kind` | `text` NOT NULL | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | Column definition | `policy_id` | `uuid` NOT NULL | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | Column definition | `policy_key` | `character varying(150)` NOT NULL | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | Column definition | `policy_references` | `jsonb` NULL permitted | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | Column definition | `reason` | `text` NOT NULL | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | Column definition | `status` | `text` NOT NULL | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | Column definition | `updated_by` | `character varying` NOT NULL | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | Column definition | `version` | `integer` NOT NULL | `20261203_admin_hybrid_delivery.sql` |
| 4 | `hybrid_delivery_executions` | CREATE TABLE | `hybrid_delivery_executions` | Ordinary logged table | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | Column definition | `created_at` | `timestamp with time zone` NOT NULL DEFAULT `now()` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | Column definition | `deadline_at` | `timestamp with time zone` NULL permitted | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | Column definition | `order_id` | `character varying` NOT NULL | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | Column definition | `revision` | `integer` NOT NULL DEFAULT `0` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | Column definition | `snapshot` | `jsonb` NOT NULL | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | Column definition | `state` | `jsonb` NOT NULL | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | CREATE TABLE | `hybrid_delivery_events` | Ordinary logged table | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | Column definition | `actor` | `jsonb` NOT NULL | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | Column definition | `command` | `jsonb` NOT NULL | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | Column definition | `created_at` | `timestamp with time zone` NOT NULL DEFAULT `now()` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | Column definition | `financial_reference` | `text` NULL permitted | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | Column definition | `fingerprint` | `text` NOT NULL | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | Column definition | `operation_id` | `character varying(160)` NOT NULL | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | Column definition | `order_id` | `character varying` NOT NULL | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | Column definition | `publish_offer` | `boolean` NOT NULL DEFAULT `false` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | Column definition | `published_at` | `timestamp with time zone` NULL permitted | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | Column definition | `revision` | `integer` NOT NULL | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | Column definition | `state_after` | `jsonb` NOT NULL | `20261203_hybrid_delivery_runtime.sql` |
| 5 | `delivery_push_devices` | CREATE TABLE | `delivery_push_devices` | Ordinary logged table | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_push_devices` | Column definition | `active_until` | `timestamp with time zone` NOT NULL | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_push_devices` | Column definition | `project_id` | `text` NOT NULL | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_push_devices` | Column definition | `revoke_hash` | `text` NOT NULL | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_push_devices` | Column definition | `rider_id` | `character varying` NOT NULL | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_push_devices` | Column definition | `token` | `text` NOT NULL | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_claim_push_jobs` | CREATE TABLE | `delivery_claim_push_jobs` | Ordinary logged table | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_claim_push_jobs` | Column definition | `attempts` | `integer` NOT NULL DEFAULT `0` | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_claim_push_jobs` | Column definition | `expires_at` | `timestamp with time zone` NOT NULL | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_claim_push_jobs` | Column definition | `order_id` | `character varying` NOT NULL | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_claim_push_jobs` | Column definition | `retry_at` | `timestamp with time zone` NOT NULL DEFAULT `now()` | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_claim_push_jobs` | Column definition | `rider_id` | `character varying` NOT NULL | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_claim_push_jobs` | Column definition | `token` | `text` NOT NULL | `20261202_delivery_claim_push.sql` |
| 7 | `subscription_rider_agreements` | CREATE TABLE | `subscription_rider_agreements` | Ordinary logged table | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | Column definition | `approval_reference` | `text` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | Column definition | `approved_by` | `character varying` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | Column definition | `created_at` | `timestamp with time zone` NOT NULL DEFAULT `now()` | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | Column definition | `effective_date` | `date` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | Column definition | `funded_drops` | `integer` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | Column definition | `funding_paise` | `bigint` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | Column definition | `payout_paise` | `integer` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | Column definition | `plan_paid_paise` | `bigint` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | Column definition | `subscription_id` | `character varying` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | CREATE TABLE | `subscription_rider_events` | Ordinary logged table | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | Column definition | `actor_id` | `character varying` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | Column definition | `amount_paise` | `integer` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | Column definition | `created_at` | `timestamp with time zone` NOT NULL DEFAULT `now()` | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | Column definition | `drop_id` | `character varying` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | Column definition | `kind` | `text` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | Column definition | `operation_id` | `character varying(160)` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | Column definition | `reason` | `text` NULL permitted | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | Column definition | `reference` | `text` NULL permitted | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | Column definition | `rider_id` | `character varying` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | Column definition | `subscription_id` | `character varying` NOT NULL | `20261203_phase7_subscription_rider_settlement.sql` |
| 8 closure | `delivery_claim_push_receipts` | CREATE TABLE | `delivery_claim_push_receipts` | Ordinary logged table | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | Column definition | `attempts` | `integer` NOT NULL DEFAULT `0` | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | Column definition | `created_at` | `timestamp with time zone` NOT NULL DEFAULT `now()` | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | Column definition | `error_code` | `text` NULL permitted | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | Column definition | `offer_id` | `text` NOT NULL | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | Column definition | `order_id` | `character varying` NOT NULL | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | Column definition | `project_id` | `text` NOT NULL | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | Column definition | `registration_hash` | `text` NOT NULL | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | Column definition | `retry_at` | `timestamp with time zone` NOT NULL DEFAULT `(now() + '00:15:00'::interval)` | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | Column definition | `state` | `text` NOT NULL | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | Column definition | `ticket_id` | `text` NULL permitted | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | Column definition | `token_hash` | `text` NOT NULL | `20261204_delivery_claim_push_receipts.sql` |
| 3 dependency | `orders` | ADD COLUMN | `billing_snapshot` | `jsonb` NULL permitted | `20261115_billing_quotes.sql` |
| 3 dependency | `orders` | ADD COLUMN | `billing_quote_id` | `character varying` NULL permitted | `20261115_billing_quotes.sql` |
| 3 dependency | `orders` | ADD COLUMN | `billing_idempotency_key` | `text` NULL permitted | `20261115_billing_quotes.sql` |
| 3 dependency | `orders` | ADD COLUMN | `billing_request_hash` | `text` NULL permitted | `20261115_billing_quotes.sql` |
| 3 dependency | `payment_settings` | ADD COLUMN | `platform_fee_waiver_threshold` | `integer` NOT NULL DEFAULT `200` | `20261115_billing_quotes.sql` |
| 4 | `delivery_personnel` | ADD COLUMN | `hybrid_service_pincodes` | `text[]` NULL permitted | `20261203_hybrid_delivery_runtime.sql` |
| 3 dependency | `orders` | ALTER COLUMN TYPE | `subtotal` | `numeric(14,2)` with existing nullability and default preserved | `20261115_billing_quotes.sql` |
| 3 dependency | `orders` | ALTER COLUMN TYPE | `delivery_fee` | `numeric(14,2)` with existing nullability and default preserved | `20261115_billing_quotes.sql` |
| 3 dependency | `orders` | ALTER COLUMN TYPE | `discount` | `numeric(14,2)` with existing nullability and default preserved | `20261115_billing_quotes.sql` |
| 3 dependency | `orders` | ALTER COLUMN TYPE | `platform_fee` | `numeric(14,2)` with existing nullability and default preserved | `20261115_billing_quotes.sql` |
| 3 dependency | `orders` | ALTER COLUMN TYPE | `wallet_amount_used` | `numeric(14,2)` with existing nullability and default preserved | `20261115_billing_quotes.sql` |
| 3 dependency | `orders` | ALTER COLUMN TYPE | `total` | `numeric(14,2)` with existing nullability and default preserved | `20261115_billing_quotes.sql` |
| 3 dependency | `payment_verification_log` | ALTER COLUMN TYPE | `expected_amount` | `numeric(14,2)` with existing nullability and default preserved | `20261115_billing_quotes.sql` |
| 3 dependency | `payment_verification_log` | ALTER COLUMN TYPE | `actual_amount` | `numeric(14,2)` with existing nullability and default preserved | `20261115_billing_quotes.sql` |
| 3 dependency | `users` | ALTER COLUMN TYPE | `wallet_balance` | `numeric(14,2)` with existing nullability and default preserved | `20261115_billing_quotes.sql` |
| 3 dependency | `wallet_transactions` | ALTER COLUMN TYPE | `amount` | `numeric(14,2)` with existing nullability and default preserved | `20261115_billing_quotes.sql` |
| 3 dependency | `wallet_transactions` | ALTER COLUMN TYPE | `balance_before` | `numeric(14,2)` with existing nullability and default preserved | `20261115_billing_quotes.sql` |
| 3 dependency | `wallet_transactions` | ALTER COLUMN TYPE | `balance_after` | `numeric(14,2)` with existing nullability and default preserved | `20261115_billing_quotes.sql` |

### Constraints and indexes

All constraints below are validated. The ordinary primary and unique constraints each have a supporting index. Foreign-key actions are shown where they differ from PostgreSQL’s default `NO ACTION`. Ordinary auto-generated constraint names can vary with migration history. The managed event operation key and Rider coverage check use their canonical names.

| Phase | Table | Operation | Column/Object | Data Type | Source Migration |
| --- | --- | --- | --- | --- | --- |
| 3 dependency | `checkout_quotes` | PRIMARY KEY | `(id)` | Validated | `20261115_billing_quotes.sql` |
| 5 | `delivery_claim_push_jobs` | FOREIGN KEY | `(order_id) REFERENCES orders(id) ON DELETE CASCADE` | Validated relation reference | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_claim_push_jobs` | FOREIGN KEY | `(token) REFERENCES delivery_push_devices(token) ON DELETE CASCADE` | Validated relation reference | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_claim_push_jobs` | PRIMARY KEY | `(order_id, token)` | Validated | `20261202_delivery_claim_push.sql` |
| 8 closure | `delivery_claim_push_receipts` | CHECK | `(((attempts >= 0) AND (attempts <= 8)))` | Validated | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | CHECK | `(((state = 'failed'::text) OR (ticket_id IS NOT NULL)))` | Validated | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | CHECK | `((state = ANY (ARRAY['pending'::text, 'provider_accepted'::text, 'failed'::text])))` | Validated | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | FOREIGN KEY | `(order_id) REFERENCES orders(id) ON DELETE CASCADE` | Validated relation reference | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | PRIMARY KEY | `(project_id, offer_id, token_hash)` | Validated | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | UNIQUE | `(project_id, ticket_id)` | Validated | `20261204_delivery_claim_push_receipts.sql` |
| 4 | `delivery_personnel` | CHECK | `hybrid_rider_coverage_chk` | `CHECK (((hybrid_service_pincodes IS NULL) OR ((array_ndims(hybrid_service_pincodes) <= 1) AND (cardinality(hybrid_service_pincodes) <= 1000) AND (array_position(hybrid_service_pincodes, NULL::text) IS NULL) AND (array_to_string(hybrid_service_pincodes, '\\|'::text) ~ '^([0-9]{6}([\\|][0-9]{6})*)?$'::text))))` | `20261203_hybrid_delivery_runtime.sql` |
| 5 | `delivery_push_devices` | FOREIGN KEY | `(rider_id) REFERENCES delivery_personnel(id) ON DELETE CASCADE` | Validated relation reference | `20261202_delivery_claim_push.sql` |
| 5 | `delivery_push_devices` | PRIMARY KEY | `(token)` | Validated | `20261202_delivery_claim_push.sql` |
| 4 | `hybrid_delivery_events` | CHECK | `(((published_at IS NULL) OR publish_offer))` | Validated | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | CHECK | `((jsonb_typeof(actor) = 'object'::text))` | Validated | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | CHECK | `((jsonb_typeof(command) = 'object'::text))` | Validated | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | CHECK | `((jsonb_typeof(state_after) = 'object'::text))` | Validated | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | CHECK | `((length((operation_id)::text) >= 8))` | Validated | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | CHECK | `((revision > 0))` | Validated | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | FOREIGN KEY | `(order_id) REFERENCES hybrid_delivery_executions(order_id) ON DELETE RESTRICT` | Validated relation reference | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | UNIQUE | `hybrid_delivery_event_operation_uq` | `UNIQUE (order_id, operation_id)` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | PRIMARY KEY | `(order_id, revision)` | Validated | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | CHECK | `((((state ->> 'route'::text) = ANY (ARRAY['hotel_pending'::text, 'platform_offer'::text])) = (deadline_at IS NOT NULL)))` | Validated | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | CHECK | `(((jsonb_typeof(state) = 'object'::text) AND ((state ->> 'route'::text) IS NOT NULL) AND ((state ->> 'route'::text) = ANY (ARRAY['pending'::text, 'hotel_pending'::text, 'hotel_confirmed'::text, 'platform_offer'::text, 'platform_assigned'::text, 'exception'::text, 'completed'::text, 'cancelled'::text]))))` | Validated | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | CHECK | `((jsonb_typeof(snapshot) = 'object'::text))` | Validated | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | CHECK | `((revision >= 0))` | Validated | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | FOREIGN KEY | `(order_id) REFERENCES orders(id) ON DELETE RESTRICT` | Validated relation reference | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | PRIMARY KEY | `(order_id)` | Validated | `20261203_hybrid_delivery_runtime.sql` |
| 2 | `hybrid_delivery_policy_revisions` | CHECK | `((((status = 'approved'::text) AND (approved_by IS NOT NULL) AND (effective_at IS NOT NULL)) OR ((status <> 'approved'::text) AND (approved_by IS NULL))))` | Validated | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | CHECK | `(((jsonb_typeof(config) = 'object'::text) AND ((policy_references IS NULL) OR (jsonb_typeof(policy_references) = 'object'::text))))` | Validated | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | CHECK | `(((length(btrim((policy_key)::text)) > 0) AND ((kind <> ALL (ARRAY['customerPricing'::text, 'riderFunding'::text])) OR ((policy_key)::text = 'default'::text))))` | Validated | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | CHECK | `(((length(btrim(reason)) >= 1) AND (length(btrim(reason)) <= 500)))` | Validated | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | CHECK | `((kind = ANY (ARRAY['businessType'::text, 'customerPricing'::text, 'hotelPayout'::text, 'riderFunding'::text, 'vendor'::text])))` | Validated | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | CHECK | `((status = ANY (ARRAY['draft'::text, 'approved'::text, 'disabled'::text])))` | Validated | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | CHECK | `((version > 0))` | Validated | `20261203_admin_hybrid_delivery.sql` |
| 2 | `hybrid_delivery_policy_revisions` | PRIMARY KEY | `(kind, policy_key, version)` | Validated | `20261203_admin_hybrid_delivery.sql` |
| 7/9 dependency | `order_gateway_attempts` | CHECK | `((amount_paise > 0))` | Validated | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | CHECK | `((last_payment_state = ANY (ARRAY['pending'::text, 'failed'::text, 'abandoned'::text])))` | Validated | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | CHECK | `((provider = ANY (ARRAY['cashfree_sandbox'::text, 'mock'::text])))` | Validated | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | FOREIGN KEY | `(order_id) REFERENCES orders(id)` | Validated relation reference | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | PRIMARY KEY | `(order_id)` | Validated | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | UNIQUE | `(merchant_order_id)` | Validated | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | UNIQUE | `(provider_order_id)` | Validated | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_attempts` | UNIQUE | `(request_key)` | Validated | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_refunds` | CHECK | `((amount_paise > 0))` | Validated | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_refunds` | CHECK | `((state = ANY (ARRAY['created'::text, 'pending'::text, 'success'::text, 'failed'::text])))` | Validated | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_refunds` | FOREIGN KEY | `(order_id) REFERENCES order_gateway_attempts(order_id)` | Validated relation reference | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_refunds` | PRIMARY KEY | `(refund_id)` | Validated | `20261201_sandbox_gateway.sql` |
| 7/9 dependency | `order_gateway_refunds` | UNIQUE | `(provider_refund_id)` | Validated | `20261201_sandbox_gateway.sql` |
| 7 dependency | `payment_receipts` | CHECK | `((amount_paise >= 0))` | Validated | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | CHECK | `((outcome = ANY (ARRAY['received'::text, 'confirmed'::text, 'review_required'::text, 'suspicious'::text])))` | Validated | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | FOREIGN KEY | `(order_id) REFERENCES orders(id)` | Validated relation reference | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | FOREIGN KEY | `(verified_by) REFERENCES admin_users(id)` | Validated relation reference | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | PRIMARY KEY | `(provider, transaction_id)` | Validated | `20261124_payment_receipts.sql` |
| 7 | `subscription_rider_agreements` | CHECK | `(((((payout_paise)::bigint * funded_drops) <= funding_paise) AND (funding_paise <= plan_paid_paise)))` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | CHECK | `(((length(approval_reference) >= 8) AND (length(approval_reference) <= 120)))` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | CHECK | `((funded_drops > 0))` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | CHECK | `((funding_paise > 0))` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | CHECK | `((length((approved_by)::text) > 0))` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | CHECK | `((payout_paise > 0))` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | CHECK | `((plan_paid_paise > 0))` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | FOREIGN KEY | `(subscription_id) REFERENCES subscriptions(id) ON DELETE RESTRICT` | Validated relation reference | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | PRIMARY KEY | `(subscription_id)` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | UNIQUE | `(approval_reference)` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | CHECK | `((((kind = 'earned'::text) AND (reference IS NULL)) OR ((kind <> 'earned'::text) AND (reference IS NOT NULL))))` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | CHECK | `(((kind <> 'reversed'::text) OR (NULLIF(TRIM(BOTH FROM reason), ''::text) IS NOT NULL)))` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | CHECK | `((amount_paise > 0))` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | CHECK | `((kind = ANY (ARRAY['earned'::text, 'paid'::text, 'reversed'::text])))` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | CHECK | `((length((actor_id)::text) > 0))` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | CHECK | `((length((operation_id)::text) >= 8))` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | FOREIGN KEY | `(drop_id) REFERENCES subscription_delivery_logs(id) ON DELETE RESTRICT` | Validated relation reference | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | FOREIGN KEY | `(subscription_id) REFERENCES subscription_rider_agreements(subscription_id) ON DELETE RESTRICT` | Validated relation reference | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | PRIMARY KEY | `(drop_id, operation_id)` | Validated | `20261203_phase7_subscription_rider_settlement.sql` |
| 3 dependency | `checkout_quotes` | CREATE INDEX | `checkout_quotes_expiry_idx` | `btree (expires_at)` | `20261115_billing_quotes.sql` |
| 5 | `delivery_claim_push_jobs` | CREATE INDEX | `delivery_claim_push_retry` | `btree (retry_at)` | `20261202_delivery_claim_push.sql` |
| 8 closure | `delivery_claim_push_receipts` | CREATE INDEX | `delivery_claim_push_receipts_due` | `btree (project_id, retry_at) WHERE (state = 'pending'::text)` | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | CREATE INDEX | `delivery_claim_push_receipts_order` | `btree (order_id)` | `20261204_delivery_claim_push_receipts.sql` |
| 8 closure | `delivery_claim_push_receipts` | CREATE INDEX | `delivery_claim_push_receipts_retention` | `btree (project_id, created_at) WHERE (state <> 'pending'::text)` | `20261204_delivery_claim_push_receipts.sql` |
| 4 | `delivery_personnel` | CREATE INDEX | `hybrid_rider_coverage_idx` | `gin (hybrid_service_pincodes) WHERE is_active` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | CREATE UNIQUE INDEX | `hybrid_delivery_financial_reference_uq` | `btree (financial_reference) WHERE (financial_reference IS NOT NULL)` | `20261203_hybrid_delivery_runtime.sql` |
| 7 | `hybrid_delivery_events` | CREATE UNIQUE INDEX | `hybrid_delivery_normalized_financial_reference_uq` | `btree (lower(financial_reference)) WHERE (financial_reference IS NOT NULL)` | `20261203_phase7_subscription_rider_settlement.sql` |
| 4 | `hybrid_delivery_events` | CREATE INDEX | `hybrid_delivery_offer_outbox_idx` | `btree (created_at, order_id) WHERE (publish_offer AND (published_at IS NULL))` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | CREATE INDEX | `hybrid_delivery_due_idx` | `btree (deadline_at, order_id) WHERE (deadline_at IS NOT NULL)` | `20261203_hybrid_delivery_runtime.sql` |
| 2 | `hybrid_delivery_policy_revisions` | CREATE UNIQUE INDEX | `hybrid_policy_identity_version_uq` | `btree (policy_id, version)` | `20261203_admin_hybrid_delivery.sql` |
| 7/9 dependency | `order_gateway_refunds` | CREATE INDEX | `order_gateway_refunds_order_idx` | `btree (order_id)` | `20261201_sandbox_gateway.sql` |
| 7 dependency | `payment_receipts` | CREATE UNIQUE INDEX | `payment_receipts_one_confirmation` | `btree (order_id) WHERE (outcome = 'confirmed'::text)` | `20261124_payment_receipts.sql` |
| 7 dependency | `payment_receipts` | CREATE INDEX | `payment_receipts_review_queue` | `btree (outcome, recorded_at)` | `20261124_payment_receipts.sql` |
| 7 | `subscription_rider_events` | CREATE INDEX | `subscription_rider_account_history` | `btree (rider_id, created_at)` | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | CREATE INDEX | `subscription_rider_agreement_history` | `btree (subscription_id, drop_id)` | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | CREATE UNIQUE INDEX | `subscription_rider_one_earning` | `btree (drop_id) WHERE (kind = 'earned'::text)` | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | CREATE UNIQUE INDEX | `subscription_rider_reference_uq` | `btree (lower(reference)) WHERE (reference IS NOT NULL)` | `20261203_phase7_subscription_rider_settlement.sql` |
| 3 dependency | `orders` | CREATE OR ADOPT UNIQUE INDEX | `orders_billing_quote_unique` | Global immediate uniqueness of `billing_quote_id` | `20261115_billing_quotes.sql` |
| 3 dependency | `orders` | CREATE OR ADOPT UNIQUE INDEX | `orders_billing_idempotency_unique` | Global immediate uniqueness of `billing_idempotency_key` | `20261115_billing_quotes.sql` |

### Functions, triggers and permissions

| Phase | Table | Operation | Column/Object | Data Type | Source Migration |
| --- | --- | --- | --- | --- | --- |
| 7 | `subscription_delivery_logs` | CREATE FUNCTION | `public.guard_subscription_rider_completion()` | PL/pgSQL RETURNS `trigger` | `20261203_phase7_subscription_rider_settlement.sql` |
| 4 | `hybrid_delivery_events` | CREATE FUNCTION | `public.protect_hybrid_delivery_event()` | PL/pgSQL RETURNS `trigger` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | CREATE FUNCTION | `public.protect_hybrid_delivery_execution()` | PL/pgSQL RETURNS `trigger` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `orders` | CREATE FUNCTION | `public.protect_hybrid_delivery_order()` | PL/pgSQL RETURNS `trigger` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `payout_transactions` | CREATE FUNCTION | `public.protect_managed_legacy_chef_payout()` | PL/pgSQL RETURNS `trigger` | `20261203_hybrid_delivery_runtime.sql` |
| 3 dependency | `orders` | CREATE FUNCTION | `public.protect_order_bill()` | PL/pgSQL RETURNS `trigger` | `20261115_billing_quotes.sql` |
| 7 | `subscription_rider_agreements / subscription_rider_events` | CREATE FUNCTION | `public.protect_subscription_rider_history()` | PL/pgSQL RETURNS `trigger` | `20261203_phase7_subscription_rider_settlement.sql` |
| 2 | `hybrid_delivery_policy_revisions` | CREATE FUNCTION | `public.reject_hybrid_delivery_policy_revision_changes()` | PL/pgSQL RETURNS `trigger` | `20261203_admin_hybrid_delivery.sql` |
| 4 | `hybrid_delivery_executions / hybrid_delivery_events` | CREATE FUNCTION | `public.reject_hybrid_delivery_truncate()` | PL/pgSQL RETURNS `trigger` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `orders` | CREATE FUNCTION | `public.require_hybrid_delivery_execution()` | PL/pgSQL RETURNS `trigger` | `20261203_hybrid_delivery_runtime.sql` |
| 7 | `subscription_rider_events` | CREATE FUNCTION | `public.verify_subscription_rider_event()` | PL/pgSQL RETURNS `trigger` | `20261203_phase7_subscription_rider_settlement.sql` |
| 4 | `hybrid_delivery_events` | CREATE TRIGGER | `hybrid_delivery_event_immutable` | `BEFORE DELETE OR UPDATE ON public.hybrid_delivery_events FOR EACH ROW EXECUTE FUNCTION protect_hybrid_delivery_event()` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_events` | CREATE TRIGGER | `hybrid_delivery_event_no_truncate` | `BEFORE TRUNCATE ON public.hybrid_delivery_events FOR EACH STATEMENT EXECUTE FUNCTION reject_hybrid_delivery_truncate()` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | CREATE TRIGGER | `hybrid_delivery_execution_immutable` | `BEFORE DELETE OR UPDATE ON public.hybrid_delivery_executions FOR EACH ROW EXECUTE FUNCTION protect_hybrid_delivery_execution()` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `hybrid_delivery_executions` | CREATE TRIGGER | `hybrid_delivery_execution_no_truncate` | `BEFORE TRUNCATE ON public.hybrid_delivery_executions FOR EACH STATEMENT EXECUTE FUNCTION reject_hybrid_delivery_truncate()` | `20261203_hybrid_delivery_runtime.sql` |
| 2 | `hybrid_delivery_policy_revisions` | CREATE TRIGGER | `hybrid_policy_revisions_append_only` | `BEFORE DELETE OR UPDATE OR TRUNCATE ON public.hybrid_delivery_policy_revisions FOR EACH STATEMENT EXECUTE FUNCTION reject_hybrid_delivery_policy_revision_changes()` | `20261203_admin_hybrid_delivery.sql` |
| 4 | `orders` | CREATE DEFERRED CONSTRAINT TRIGGER | `hybrid_delivery_enrollment_guard` | `AFTER INSERT ON public.orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.billing_snapshot -> 'hybridDeliveryVersion'::text) = '1'::jsonb)) EXECUTE FUNCTION require_hybrid_delivery_execution()` | `20261203_hybrid_delivery_runtime.sql` |
| 4 | `orders` | CREATE TRIGGER | `hybrid_delivery_order_guard` | `BEFORE DELETE OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION protect_hybrid_delivery_order()` | `20261203_hybrid_delivery_runtime.sql` |
| 3 dependency | `orders` | CREATE TRIGGER | `protect_order_bill_trigger` | `BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION protect_order_bill()` | `20261115_billing_quotes.sql` |
| 4 | `payout_transactions` | CREATE TRIGGER | `hybrid_delivery_legacy_payout_guard` | `BEFORE INSERT OR UPDATE ON public.payout_transactions FOR EACH ROW EXECUTE FUNCTION protect_managed_legacy_chef_payout()` | `20261203_hybrid_delivery_runtime.sql` |
| 7 | `subscription_delivery_logs` | CREATE TRIGGER | `subscription_rider_completion_guard` | `BEFORE INSERT OR DELETE OR UPDATE ON public.subscription_delivery_logs FOR EACH ROW EXECUTE FUNCTION guard_subscription_rider_completion()` | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | CREATE TRIGGER | `subscription_rider_agreement_immutable` | `BEFORE DELETE OR UPDATE OR TRUNCATE ON public.subscription_rider_agreements FOR EACH STATEMENT EXECUTE FUNCTION protect_subscription_rider_history()` | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | CREATE TRIGGER | `subscription_rider_event_guard` | `BEFORE INSERT ON public.subscription_rider_events FOR EACH ROW EXECUTE FUNCTION verify_subscription_rider_event()` | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | CREATE TRIGGER | `subscription_rider_event_immutable` | `BEFORE DELETE OR UPDATE OR TRUNCATE ON public.subscription_rider_events FOR EACH STATEMENT EXECUTE FUNCTION protect_subscription_rider_history()` | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_agreements` | REVOKE | `PUBLIC` | Existing ACL boundary | `20261203_phase7_subscription_rider_settlement.sql` |
| 7 | `subscription_rider_events` | REVOKE | `PUBLIC` | Existing ACL boundary | `20261203_phase7_subscription_rider_settlement.sql` |
