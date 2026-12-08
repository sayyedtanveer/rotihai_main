# QA empty-database bootstrap proposal

**Review only. No database was contacted. Do not execute this manifest yet.**

The original `0005_bumpy_wallow.sql` was recovered from local commit `d8c8a2d`, blob `943eddf79da49b18c01d2e7c1e4b084a713fa432`. Snapshot 0005 links to 0004 and records the same chef fulfillment default and three new columns. Its prerequisites include the existing chefs, chef_preorder_settings and orders tables. The exact `0001_sour_vance_astro.sql` and `0002_gigantic_blackheart.sql` were not found in local refs. Keep the historical journal unchanged.

## Proposed order

1. Provision a dedicated empty QA project; verify its identity and role ownership manually. Confirm `gen_random_uuid()` availability; review required extensions against manual SQL. No copied business data or production connection.
2. Review `qa-baseline.PROPOSAL.sql`, generated offline by Drizzle from `shared/schema.ts`. It defines 44 application tables, enums, indexes and declared references. It is an alternative **new** root, not a journal repair. Do not run it together with the old journal or the alternate `BASE_SCHEMA.sql` / empty installer.
3. Reconcile manual-only objects before any replay. Review admin RBAC and recovery/role templates in `database/manual-migrations/admin-setup`; then business operations security, Partner/Rider onboarding and agreements, GST/invoices and settlement DDL in `business-operations`. Review the hybrid DDL and partner consent in `hybrid-delivery` after onboarding identity tables. Finally reconcile the dated gateway, receipt, preparation, delivery-claim and settlement migrations against those definitions and existing base columns. Skip legacy backfills, optional destructive scripts and real admin provisioning unless independently approved. Exact executable addenda remain blocked by overlap and dependency review; do not apply directories alphabetically.
4. After schema proof on a disposable empty project, seed only synthetic roles, catalog, coverage, billing settings and QA identities. No provider or dispatch credentials, real merchants, bank details or user records.
5. Verify project/database identity, enum/table/column/index inventory, constraints and role grants; compare against the reviewed schema and check missing manual objects before any browser smoke. Roll back by discarding the disposable QA project/schema and replaying the approved baseline, never by reversing historical SQL against production.
