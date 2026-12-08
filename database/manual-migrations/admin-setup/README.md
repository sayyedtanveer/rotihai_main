# Database setup and first Super Admin

Use the PostgreSQL SQL editor connected to your approved target. The setup files contain standard PostgreSQL statements and can also be run with `psql -v ON_ERROR_STOP=1 -f <file>`.

## 1. Check an existing database

Run [00_CHECK_TARGET.sql](00_CHECK_TARGET.sql) as written. The read-only check returns the database name with each finding, or a single `schema_ok` row. It reports missing tables, columns and type differences.

Use the [manual SQL manifest](../../../docs/business-operations/BUSINESS_OPERATIONS_MASTER_SQL_MANIFEST.md) to select pending Business Operations and Hybrid Delivery scripts. For Chef preparation and push, review `20261124_01_chef_preparation.sql` and `20261124_02_chef_push.sql` in order. Review partial migrations against the actual target data.

### Upgrade a Hybrid database with Business Operations absent

If the audit lists every Business Operations table and both onboarding-required columns as missing and the Hybrid tables exist, run [the Hybrid postflight](../hybrid-delivery/05_POST_MIGRATION_VALIDATION.sql) first.

Rehearse [03_INSTALL_BUSINESS_OPERATIONS_ON_EXISTING.sql](03_INSTALL_BUSINESS_OPERATIONS_ON_EXISTING.sql) on an approved clone and confirm its exact database name. It refuses a missing Hybrid dependency or partial Operations schema. It preserves active kitchens and riders. An absent Chef preparation outbox requires its own reviewed migration after inspecting the subscription/day uniqueness index and duplicates.

## 2. Install a new, empty database

Open [01_INSTALL_EMPTY_DATABASE.sql](01_INSTALL_EMPTY_DATABASE.sql). Replace `REPLACE_WITH_DATABASE_NAME` in `expected_database`. Run the whole file on a new PostgreSQL 15+ database. Its guard rejects a different database name or a nonempty public schema.

The file installs the base schema and reviewed Business Operations, Hybrid Delivery, Chef preparation and push objects in one transaction. Apply the outstanding individual scripts from the manifest on existing databases.

## 3. Configure Admin access

Apply the [Admin RBAC migration](04_ADMIN_RBAC.sql) after the base schema. Use the [first Super Admin and recovery guide](../../../docs/SUPER_ADMIN_BOOTSTRAP_GUIDE.md) to recognize the current authorized identity or initialize a new installation.

For editable predefined templates, manually run [07_ADMIN_ROLE_TEMPLATES.sql](07_ADMIN_ROLE_TEMPLATES.sql) after 04 on the verified target. It preserves assignment IDs, seeds the existing eleven assignable templates and adds an unassigned Agreement Approver custom role. A matching custom role keeps its settings. Review its permissions before assigning it.

On an existing database, [08_ADMIN_ONBOARDING_DEFAULTS.sql](08_ADMIN_ONBOARDING_DEFAULTS.sql) updates only the original untouched Admin template. Review the existing Admin assignments before applying it manually. For a customized template, open **Settings → Access Management → Permission Matrix → Admin → Edit permissions** and review the individual additions. Existing assignments and independent approval controls continue to apply.

Sign in through the Admin login and open **Settings → Access Management**. The [rollout guide](../../../docs/ADMIN_RBAC_ROLLOUT_ROLLBACK.md) covers verification and rollback. Business Operations and Finance still require their configured workflow controls.

## Disposable rehearsal

Run the harness only in an approved disposable PostgreSQL environment. It exercises migration replay, wrong-target rejection, single-account bootstrap, real login, role assignment concurrency, session revocation and access-history protection.

```powershell
node tests/business-operations-postgres.mjs 'C:/Program Files/PostgreSQL/17/bin' --combined --admin-setup
```

