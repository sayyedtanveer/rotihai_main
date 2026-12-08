# RotiHai Hybrid Delivery migration guide

This package extends an existing RotiHai schema in `public`. The consolidated file contains the Phase 2–8 closure DDL and the billing, payment evidence and sandbox gateway dependencies identified in Phase 12. Phase 3 and Phase 9 use the existing configuration and JSON records. Phases 10–12 added no schema. [Database change inventory](HYBRID_DELIVERY_DATABASE_CHANGE_INVENTORY.md)

PostgreSQL 15 is the minimum version for the catalog checks. The reference definitions and rehearsal use PostgreSQL 17.5. Rehearse on the target major version to account for differences in catalog output and lock behavior.

## Before running SQL

- Rehearse with a restorable backup or a production-shaped clone. Include orders and their linked checkout quotes, payment receipts, gateway evidence, prepaid subscriptions and drops, wallet balances and transactions, pending operations, policy history, execution events, subscription rider ledgers and role grants. Check the restore procedure and preserve writes made after the backup point.
- Confirm the database, server, `public` schema and role in the PostgreSQL client. Start from the existing RotiHai schema, including the normal order lifecycle and subscription enumerations. Use the inventory to resolve any missing baseline objects before continuing.
- Use a migration role with `USAGE` and `CREATE` on `public`, permission to reference existing parent tables and owner rights on the existing tables receiving changes or protection triggers. The role also needs permission to inspect the affected data. When the canonical ledger ACLs already exist, ensure the migration role can verify or apply the `PUBLIC` revocation. A superuser is unnecessary when ownership and grants are in place.
- Use a dedicated SQL client session with stop-on-error and no outer transaction. With `psql`, use `-X -v ON_ERROR_STOP=1`. The SQL files also work in a PostgreSQL GUI that executes the whole file and stops on its first error. Keep ordinary pricing V2, Admin Hybrid configuration, new managed enrollment, prerequisite attestation and Rider push activation off for the migration. Keep already-enrolled orders on compatible code and plan for their approved drain path before changing runtime flags.
- Allow for locks and table rewrites on `orders`, `users`, `wallet_transactions` and `payment_verification_log` when changing monetary type. Index builds and FK validation can also scan tables and block writers. Rehearse on representative data, allow capacity for WAL and replication lag, and arrange a quiet change window. The schema file uses a five-second lock timeout and one transaction. An existing `numeric(14,2)` column avoids a rewrite.

## Standard manual order

| Order | File | Expected operation and result |
| --- | --- | --- |
| 1 | [00_CURRENT_SCHEMA_INSPECTION.sql](00_CURRENT_SCHEMA_INSPECTION.sql) | Read-only inventory of current schema, roles, indexes, triggers, enums and journals. Match the intended target. The manual migration files need not appear in Drizzle history. |
| 2 | [01_PRE_MIGRATION_CHECKS.sql](01_PRE_MIGRATION_CHECKS.sql) | Read-only prerequisite, duplicate, precision, quote, Rider coverage and pricing checks. Resolve errors before DDL. Review rate and orphan notices before relying on affected records for settlement or V2. |
| 3 | [02_ALL_HYBRID_DELIVERY_SCHEMA_CHANGES.sql](02_ALL_HYBRID_DELIVERY_SCHEMA_CHANGES.sql) | Run the consolidated file once. It orders dependencies, creates missing structures, reuses equivalent order uniqueness, converts only amounts proven exact and validates its catalog before `COMMIT`. |
| 4 | [03_REQUIRED_SEED_DATA.sql](03_REQUIRED_SEED_DATA.sql) | Read-only confirmation. Empty policy and agreement tables are expected on a fresh application. Existing records remain. |
| 5 | [04_DATA_BACKFILL.sql](04_DATA_BACKFILL.sql) | Read-only legacy and managed evidence counts. Historic orders, payments, referrals, wallets, entitlements and subscriptions receive no backfill. Missing evidence requires recovery. |
| 6 | [05_POST_MIGRATION_VALIDATION.sql](05_POST_MIGRATION_VALIDATION.sql) | Read-only catalog validation and reconciliation. Expect the catalog-success result and zero rows in the issue grid. Archive the results with the change record. |

Keep [06_OPTIONAL_DESTRUCTIVE_CHANGES.sql](06_OPTIONAL_DESTRUCTIVE_CHANGES.sql) outside the standard sequence. [07_ROLLBACK_AND_RECOVERY.sql](07_ROLLBACK_AND_RECOVERY.sql) is a read-only recovery aid, used only when appropriate.

## Data and application dependencies

The migration uses the existing `chefs` radius, customer fee waiver and fulfillment settings, `delivery_settings` customer fee slabs, `delivery_partner_payouts` company rider rates, `products` and `product_variants` hotel-cost basis, and subscription plans and delivery logs. The existing `free_delivery_threshold` remains the customer waiver. Hotel delivery minimums and compensation use approved policy JSON. Subscription funding and payout require an authentic agreement with a future effective date through the existing Admin flow.

`orders.billing_snapshot`, `orders.billing_quote_id` and `checkout_quotes.data` preserve the bill, tender and private quote basis. Hotel food and delivery payout, Rider entitlement, and refund allocations use the managed JSON execution and event records. A gateway refund uses existing sandbox evidence when that lane is separately enabled. The consolidated file provisions those two empty gateway tables and leaves sandbox mode and credentials to the existing configuration. Retain linked quotes beyond expiry.

SQL never synthesizes customer payments, historical rider earnings, vendor agreements, rates, identities, or scope approvals. Once the package is installed and verified, use the existing Admin screens and their actual approval process for category/business policies, vendor eligibility, covered pincodes and funded subscriptions. Positive fee coverage, valid ranges, approved Hotel Self-Delivery/Hybrid configuration and operational readiness remain separate from successful DDL.

The backend uses its existing runtime role. Verify `SELECT` and `INSERT` on policy history, the smallest required set of reads and writes on quote, gateway, execution, outbox, and push tables, and the existing reads/writes on associated orders and subscription drops. Subscription agreements and events require `SELECT`/`INSERT` by the authorized runtime role. Their history triggers reject rewriting and the migration revokes access from `PUBLIC`. Apply local role-specific grants through the normal database ACL process. There is no guessed role name or default grant in this package.

## Recovery and compatibility

If any SQL statement fails before commit, the schema transaction is aborted. In the same client session, issue `ROLLBACK` if the transaction is still open. Record the first SQLSTATE and inspect the relevant table or money column. Common causes include missing baseline objects, case-folded reference collisions, non-lossless money casts, incompatible definitions, permissions, and locks. Resolve the cause on a clone, rerun 00 and 01, then retry 02. The consolidated file checks table columns, defaults, validated constraints, index predicates and trigger/function definitions. Arbitrary partial or manually modified layouts must be reconciled before retrying.

If 01 identifies a `payment_receipts` definition with `id` as its key and no `outcome`, preserve that table and inventory its evidence before proceeding. The old helper lacks the information needed to classify historical payment outcomes. A separate migration requires a verified mapping of each receipt or an approved review queue. [Receipt schema comparison](HYBRID_DELIVERY_DATABASE_CHANGE_INVENTORY.md#conflicts-duplicates-and-prerequisites)

After commit, preserve the new storage and protections. Roll back enrollment and feature activation through the existing application controls. Keep compatible processing available for already-managed obligations and reconcile them before any code rollback that would prevent drain. If a committed schema correction is needed, use a reviewed forward fix. Restoring a backup requires a separately rehearsed plan that accounts for intervening customer orders, payouts, subscription drops and payments. Avoid narrowing numeric precision, dropping ledgers, disabling guards, or clearing migration history as a recovery shortcut.

If a read-only preflight error leaves the session in an aborted transaction, execute `ROLLBACK;` in that session before retrying. The baseline checks in 01, 02 and 05 accept compatible `text` and `varchar` columns, numeric legacy plan prices, and text or compatible enum subscription statuses. They also accept a native UUID for the existing browser push key `push_subscriptions.id`. These settings stay in their existing types. The `DETAIL` section identifies the actual type, missing column, missing table or missing enum label when the schema needs attention.

The base Drizzle journal is not a complete bootstrap for the current worktree. Several listed generated tags have no corresponding SQL file, and the current ORM deliberately omits several manual triggers, ledger and push objects. Confirm the base schema with the catalog files rather than using an ORM push or journal replay as a migration substitute. The older subscription log initializer uses enum DDL that requires review on PostgreSQL. The package checks the current lifecycle enum and table shape as prerequisites and never resets or seeds subscriptions.
