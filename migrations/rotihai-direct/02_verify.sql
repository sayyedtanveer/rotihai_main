-- Run on the installed database. No settings or rows are changed.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog, public;
SELECT current_database() AS database_name, inet_server_addr() AS host,
       inet_server_port() AS port, current_user AS inspection_role;
SELECT environment,enabled,revision,heartbeat FROM public.wa_settings;

-- Expected existing application columns and types.
SELECT table_name,column_name,data_type FROM information_schema.columns
WHERE table_schema='public' AND
 ((table_name='chefs' AND column_name IN ('id','is_active','is_verified','name'))
 OR (table_name='partner_users' AND column_name IN ('id','chef_id')))
ORDER BY table_name,column_name;

SELECT c.relname,pg_get_userbyid(c.relowner) AS table_owner,
       c.relowner=current_user::regrole AS inspector_is_owner,
       c.relrowsecurity AS rls_enabled,c.relforcerowsecurity AS force_rls,
       (SELECT count(*) FROM pg_policy WHERE polrelid=c.oid) AS policies
FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r'
AND c.relname IN ('wa_settings','wa_connections','wa_inbox_events','wa_conversations',
                  'wa_messages','wa_outbox','wa_audit') ORDER BY c.relname;

SELECT c.relname,k.conname,k.convalidated,pg_get_constraintdef(k.oid) AS definition
FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
WHERE c.relnamespace='public'::regnamespace AND left(c.relname,3)='wa_'
ORDER BY c.relname,k.conname;
SELECT c.relname,i.indexrelid::regclass AS index_name,i.indisvalid,i.indisready,
       pg_get_indexdef(i.indexrelid) AS definition
FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid
WHERE c.relnamespace='public'::regnamespace AND left(c.relname,3)='wa_'
ORDER BY c.relname,index_name;

-- Review non-owner grants including grants to Supabase roles and PUBLIC.
SELECT c.relname,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
       a.privilege_type
FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','S')
 AND left(c.relname,3)='wa_' AND a.grantee<>c.relowner ORDER BY 1,2,3;

-- Single-row summary for query tools showing only the final result.
WITH objects AS (
 SELECT c.* FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r'
 AND c.relname IN ('wa_settings','wa_connections','wa_inbox_events','wa_conversations',
                   'wa_messages','wa_outbox','wa_audit')
), active_duplicates AS (
 SELECT connection_id,sender_key FROM public.wa_conversations WHERE state<>'EXPIRED'
 GROUP BY connection_id,sender_key HAVING count(*)>1
)
SELECT current_database() AS database_name, inet_server_addr() AS host, inet_server_port() AS port,
 s.environment,s.enabled,s.revision,
 (SELECT count(*) FROM objects) AS tables,
 (SELECT count(*) FROM objects WHERE relrowsecurity) AS rls_tables,
 (SELECT count(*) FROM pg_constraint WHERE conrelid IN (SELECT oid FROM objects) AND contype='p') AS primary_keys,
 (SELECT count(*) FROM pg_constraint WHERE conrelid IN (SELECT oid FROM objects) AND contype='f') AS foreign_keys,
 (SELECT count(*) FROM pg_constraint WHERE conrelid IN (SELECT oid FROM objects) AND NOT convalidated) AS invalid_constraints,
 (SELECT count(*) FROM pg_index WHERE indrelid IN (SELECT oid FROM objects) AND NOT (indisready AND indisvalid)) AS invalid_indexes,
 (SELECT count(*) FROM pg_policy WHERE polrelid IN (SELECT oid FROM objects)) AS policies,
 (SELECT count(*) FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid
   WHERE i.indrelid IN (SELECT oid FROM objects) AND idx.relname IN
   ('wa_one_pilot','wa_in_due','wa_in_scope','wa_in_age','wa_one_active','wa_expiry','wa_history',
    'wa_out_due','wa_out_lease','wa_out_age','wa_message_age','wa_audit_history')) AS named_indexes,
 (SELECT count(*) FROM objects o CROSS JOIN LATERAL aclexplode(o.relacl) a
   WHERE a.grantee=0 OR a.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon','authenticated'))) AS public_or_client_grants,
 (SELECT count(*) FROM active_duplicates) AS duplicate_active,
 (SELECT count(*) FROM public.wa_connections) AS connections,
 (SELECT count(*) FROM public.wa_inbox_events WHERE state='pending') AS pending_inbox,
 (SELECT count(*) FROM public.wa_outbox WHERE state IN ('pending','sending','uncertain')) AS outstanding_outbox
FROM public.wa_settings s;
ROLLBACK;
