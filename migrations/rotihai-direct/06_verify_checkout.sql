-- Read-only. Select just section A for preflight. Run the entire file after 05.
-- A. Run on the authorized local server only.
BEGIN READ ONLY;
SELECT current_database(),inet_server_addr(),inet_server_port(),environment,enabled,
       to_regclass('public.wa_checkouts') AS checkout_table
FROM public.wa_settings;
SELECT dependency,to_regclass('public.'||dependency) AS installed
FROM unnest(ARRAY['wa_connections','wa_conversations','wa_inbox_events','wa_outbox','users',
  'checkout_quotes','orders','order_gateway_attempts','order_gateway_refunds','payment_receipts']) AS deps(dependency);
SELECT table_name,column_name,data_type FROM information_schema.columns
WHERE table_schema='public' AND (
  (table_name='wa_connections' AND column_name IN ('id','journey_config','journey_revision')) OR
  (table_name='wa_conversations' AND column_name IN ('id','connection_id','version','cart_revision',
    'sealed_session','journey_state','quote_ref','quote_until','cart_until','journey_revision')) OR
  (table_name IN ('users','checkout_quotes','orders') AND column_name='id') OR
  (table_name='orders' AND column_name IN ('billing_snapshot','billing_quote_id','billing_idempotency_key','billing_request_hash'))
) ORDER BY 1,2;
SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public'
 AND tablename IN ('orders','wa_conversations') AND indexdef LIKE 'CREATE UNIQUE%'
 AND (indexdef LIKE '%billing_quote_id%' OR indexdef LIKE '%billing_idempotency_key%' OR indexdef LIKE '%connection_id, id%');
ROLLBACK;

-- B. Post-install checks. Use the backend role to validate effective access.
BEGIN READ ONLY;
SELECT relrowsecurity, row_security_active(oid) AS rls_filters_current_role,
       has_table_privilege(current_user,oid,'SELECT') AND has_table_privilege(current_user,oid,'INSERT')
       AND has_table_privilege(current_user,oid,'UPDATE') AND has_table_privilege(current_user,oid,'DELETE') AS all_dml
FROM pg_class WHERE oid='public.wa_checkouts'::regclass;
SELECT count(*) AS client_grants FROM pg_class c
 CROSS JOIN LATERAL aclexplode(c.relacl) a LEFT JOIN pg_roles r ON r.oid=a.grantee
WHERE c.oid='public.wa_checkouts'::regclass AND (a.grantee=0 OR r.rolname IN ('anon','authenticated'));
SELECT count(*) AS unexpected_policies FROM pg_policies WHERE schemaname='public' AND tablename='wa_checkouts';
SELECT conname,contype,convalidated,pg_get_constraintdef(oid) FROM pg_constraint
WHERE conrelid='public.wa_checkouts'::regclass ORDER BY contype,conname;
SELECT indexrelid::regclass,indisvalid,indisready,pg_get_indexdef(indexrelid) FROM pg_index
WHERE indrelid='public.wa_checkouts'::regclass;
SELECT count(*) AS total_rows,count(*) FILTER(WHERE order_id IS NULL AND expires_at<=now()) AS expired_unsubmitted
FROM public.wa_checkouts;
SELECT count(*) AS invalid_links FROM public.wa_checkouts w
LEFT JOIN public.orders o ON o.id=w.order_id
LEFT JOIN public.wa_connections c ON w.connection_id=c.id
LEFT JOIN public.checkout_quotes q ON q.id=w.review_id
WHERE (w.review_id IS NOT NULL AND q.owner IS DISTINCT FROM w.customer_id)
 OR (w.order_id IS NOT NULL AND (o.chef_id IS DISTINCT FROM c.chef_id OR o.user_id IS DISTINCT FROM w.customer_id
 OR o.billing_quote_id IS DISTINCT FROM w.review_id OR o.billing_snapshot->>'orderSource' IS DISTINCT FROM 'WHATSAPP'
 OR o.billing_snapshot->>'directReference' IS DISTINCT FROM w.id::text OR o.billing_idempotency_key IS NULL));
ROLLBACK;
