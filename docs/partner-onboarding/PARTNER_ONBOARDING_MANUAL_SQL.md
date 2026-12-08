# Partner onboarding manual SQL

The implementation adds [16_PARTNER_SELF_SERVICE.sql](../../database/manual-migrations/business-operations/16_PARTNER_SELF_SERVICE.sql). It uses additional private revision fields on `products`, an index for pending review, managed marking for inactive Chefs with open cases, and a new-order trigger. The migration has an O1 activation prerequisite and executes in a transaction.

## Preflight and order

1. Confirm database, role, and schema. Compare installed objects with the existing [O1 and Hybrid inventory](../business-operations/ADMIN_DATABASE_MIGRATION_REQUIREMENTS.md).
2. Run the [read-only preflight](PARTNER_ONBOARDING_PREFLIGHT.sql). Confirm `business_chef_guard_activation` is present and enabled. Review duplicate contact groups and record the expected count of inactive legacy records to be marked managed.
3. Have the DBA review and manually execute migration 16 after Operations 01–03. Hybrid consent follows its existing migration plan. Test tooling can apply the SQL only inside an explicitly launched disposable cluster.
4. Run the [read-only postflight](PARTNER_ONBOARDING_POSTFLIGHT.sql). Verify four catalog columns, the pending index, the activation, order-admission and pickup-revision triggers, and the managed marking of the expected legacy records. Check `GET /api/admin/business-operations/status` with an authorized operator. Test private catalog filtering and named grants before opening intake.

## Recovery

If the manual transaction fails, roll it back and review schema and grants before retrying. If problems appear after writes begin, disable intake, preserve the pending revisions and evidence, and inventory affected products, cases, and orders. Preserve the catalog filters and activation guards until the integrity of those rows is verified. Any rollback that drops new columns or unmarks Chefs needs a separately reviewed backup and recovery plan.
