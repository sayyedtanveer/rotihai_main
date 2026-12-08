# Local QA resume and recovery

The target is PostgreSQL 17.5, `rotihai.public` on local port 5432, reached by the normal backend on 5002. The verified full backup is `C:\Users\sayye\AppData\Local\RotiHai\LocalQA\private-backup-20261206-132203\rotihai-full.dump` in an owner-only directory outside the worktree. The 452,070-byte archive listed 795 entries and decoded successfully without a restore. SHA-256 is `909a5facd1de425aee71b4a53e0990dc379f88abe449a07364c789c3790f7e83`.

## Manual schema preflight

Run in pgAdmin on the authorized local database. The following statements are read-only.

```sql
BEGIN TRANSACTION READ ONLY;

SELECT current_database() AS database_name, current_schema() AS schema_name,
       inet_server_port() AS database_port, pg_is_in_recovery() AS standby;

SELECT to_regclass('public.business_onboarding_cases') AS cases,
       to_regclass('public.business_onboarding_events') AS events,
       to_regclass('public.business_onboarding_notification_reads') AS notification_reads,
       to_regclass('public.business_onboarding_email_deliveries') AS email_delivery;

SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'products'
  AND column_name IN ('partner_catalog_state', 'partner_catalog_revision',
                      'partner_preparation_minutes', 'partner_catalog_pending')
ORDER BY column_name;

SELECT tgname, tgenabled
FROM pg_trigger
WHERE NOT tgisinternal
  AND tgname IN ('business_chef_guard_activation', 'business_rider_guard_activation',
                 'business_guard_order_dispatch', 'business_guard_subscription_dispatch',
                 'partner_pickup_revision_guard', 'partner_managed_kitchen_order_guard')
ORDER BY tgname;

SELECT kind, count(*) AS effective_agreements
FROM public.business_onboarding_agreement_versions
WHERE effective_from <= now()
GROUP BY kind;

SELECT permission, count(DISTINCT admin_id) AS admins
FROM public.business_operations_permissions
GROUP BY permission
ORDER BY permission;

COMMIT;
```

The owner applied migrations 16 and 17. The live postflight matched all schema checks, including the product constraints and notification keys. These migrations are already applied. [16 Partner self-service](../../database/manual-migrations/business-operations/16_PARTNER_SELF_SERVICE.sql) · [17 onboarding notifications](../../database/manual-migrations/business-operations/17_ONBOARDING_NOTIFICATIONS.sql)

## Resume on the same backend

1. The normal services are running. If restarting them, run `node scripts/local-acceptance-preflight.cjs web` and `node scripts/local-acceptance-preflight.cjs api-acceptance <verified-backup-directory>` in separate local terminals. The `api` option uses the same target in read-only preflight mode. Verify `/api/health?db_check=true` shows `connected` through ports 5002 and 5174.
2. The launcher loads the evidence key from the owner-only backup folder and excludes external provider credentials. Use an approved local OTP configuration and an authorized QA image provider before testing submission. The fixture-only shared static OTP is restricted to the disposable database. For payment, use an approved test tender supported by the existing rules. The existing gateway configuration excludes PostgreSQL port 5432.
3. Assign named review and approval permissions only after the owner identifies each authorized local account and approves its scope. Then publish approved terms using the [Agreements instructions](ADMIN_PARTNER_RIDER_APPROVAL_RESULTS.md).
4. The USB reverse mappings for handset 5173 → backend 5002 and handset 5174 → Web 5174 are verified. Confirm them again after a device reconnect. Use actual installed app screens and tester-supplied information.
5. After submission, record each new ID and open the exact item from Kiro. Test notification deduplication and read state. Restart the normal backend on the same database, reopen the same items and verify the statuses from both clients and PostgreSQL. Complete the [QA record inventory](LOCAL_QA_TEST_RECORDS.md) with observed IDs and evidence.

## Existing onboarding grants

The control table has zero grants. The database owner can use the following PostgreSQL transaction after confirming the two authorized usernames and recording their permitted duties. Replace both placeholder values in pgAdmin. The transaction refuses the wrong database, wrong port, missing accounts or a shared reviewer and approver. Its default approver scope covers publication and the existing approval and activation APIs. Review the maker scopes and omit any that were not authorized.

```sql
BEGIN;

DO $$
DECLARE
  reviewer_name text := 'APPROVED_LOCAL_REVIEWER_USERNAME';
  approver_name text := 'APPROVED_LOCAL_APPROVER_USERNAME';
  reviewer_id text;
  approver_id text;
BEGIN
  IF current_database() <> 'rotihai' OR current_schema() <> 'public'
     OR inet_server_port() IS DISTINCT FROM 5432
     OR COALESCE(inet_server_addr()::inet <<= '127.0.0.0/8'::inet
                 OR inet_server_addr()::inet = '::1'::inet, false) IS FALSE
     OR pg_is_in_recovery() THEN
    RAISE EXCEPTION 'Use the verified local rotihai database on port 5432';
  END IF;

  SELECT id INTO STRICT reviewer_id FROM public.admin_users
  WHERE username = reviewer_name AND role::text IN ('manager', 'super_admin');
  SELECT id INTO STRICT approver_id FROM public.admin_users
  WHERE username = approver_name AND role::text IN ('manager', 'super_admin');
  IF reviewer_id = approver_id THEN
    RAISE EXCEPTION 'Use separate authorized reviewer and approver accounts';
  END IF;

  INSERT INTO public.business_operations_permissions (admin_id, permission)
  VALUES (reviewer_id, 'invite'), (reviewer_id, 'scan'), (reviewer_id, 'read_evidence'),
         (reviewer_id, 'review'), (approver_id, 'approve')
  ON CONFLICT DO NOTHING;
END
$$;

COMMIT;
```

This transaction was prepared for the account owner. It was not executed in the acceptance run. After the named grant is approved, reload [Business Operations → Agreements](http://localhost:5174/admin/onboarding-drafts?view=agreements).

## Recovery

Stop at the last confirmed application revision if a workflow fails. Resume through the same draft or retry operation key. Keep original rows and evidence history. If an authorized QA case needs cleanup, use existing cancellation, suspension or retention workflows and record the reason against the QA ID. Full database restore is a separate owner-approved operation. Never restore the disposable harness over the existing Kiro database.
