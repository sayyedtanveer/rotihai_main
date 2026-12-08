# GST manual SQL migrations

The checkout changes reuse the existing Business Operations Finance schema. Official-source check history requires [22_GST_OFFICIAL_SOURCE_CHECKS.sql](../../database/manual-migrations/business-operations/22_GST_OFFICIAL_SOURCE_CHECKS.sql). Run only after review in the intended local development database through pgAdmin or another PostgreSQL query editor. The file uses SQL statements without psql meta-commands. Earlier Finance migrations are prerequisites. Use the existing Business Operations preflight when they are missing.

## Read-only preflight

```sql
SELECT current_database() AS database_name, current_schema() AS target_schema,
       inet_server_addr() AS server_address, inet_server_port() AS server_port,
       pg_is_in_recovery() AS is_replica;

SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name LIKE 'business_%'
  AND (table_name LIKE '%gst%' OR table_name LIKE '%finance%')
ORDER BY table_name;
```

Confirm the target is the intended local development instance before opening the reviewed migration file. Leave operational rates empty until the business classification and approval workflow supplies the actual rules.

## Read-only postflight

```sql
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'business_gst_source_checks'
ORDER BY ordinal_position;
```

A newly installed source-check table can legitimately be empty. Leave it in place during code rollback to preserve evidence. Disable the source checks before rolling back the route, and keep both GST pilot flags disabled until verification is complete.
