BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog, public;
SELECT current_database() AS database_name, current_user AS review_role,
  current_setting('server_version') AS postgres_version, 'public' AS schema_name;
SELECT t.name AS relation, r.relkind, pg_get_userbyid(r.relowner) AS owner, r.relrowsecurity AS has_rls
FROM unnest(ARRAY['admin_users', 'categories', 'chefs', 'products', 'product_variants', 'orders', 'delivery_personnel', 'delivery_settings', 'delivery_partner_payouts', 'payout_transactions', 'subscriptions', 'subscription_plans', 'subscription_delivery_logs', 'pending_broadcasts', 'push_subscriptions', 'payment_settings', 'payment_verification_log', 'users', 'wallet_transactions', 'checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts']) AS t(name)
LEFT JOIN pg_class r ON r.oid=to_regclass(format('public.%I',t.name)) ORDER BY t.name;

SELECT r.relname AS table_name, a.attname AS column_name, format_type(a.atttypid,a.atttypmod) AS type,
  a.attnotnull, pg_get_expr(d.adbin,d.adrelid) AS column_default
FROM pg_class r JOIN pg_attribute a ON a.attrelid=r.oid
LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('admin_users', 'categories', 'chefs', 'products', 'product_variants', 'orders', 'delivery_personnel', 'delivery_settings', 'delivery_partner_payouts', 'payout_transactions', 'subscriptions', 'subscription_plans', 'subscription_delivery_logs', 'pending_broadcasts', 'push_subscriptions', 'payment_settings', 'payment_verification_log', 'users', 'wallet_transactions', 'checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts')
  AND a.attnum>0 AND NOT a.attisdropped ORDER BY r.relname,a.attnum;

SELECT r.relname AS table_name, c.conname, c.contype, c.convalidated, c.condeferrable,
  c.condeferred, pg_get_constraintdef(c.oid) AS definition
FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid
WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('admin_users', 'categories', 'chefs', 'products', 'product_variants', 'orders', 'delivery_personnel', 'delivery_settings', 'delivery_partner_payouts', 'payout_transactions', 'subscriptions', 'subscription_plans', 'subscription_delivery_logs', 'pending_broadcasts', 'push_subscriptions', 'payment_settings', 'payment_verification_log', 'users', 'wallet_transactions', 'checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts') ORDER BY r.relname,c.conname;

SELECT r.relname AS table_name, x.relname AS index_name, i.indisready, i.indisvalid, pg_get_indexdef(x.oid) AS definition
FROM pg_index i JOIN pg_class r ON r.oid=i.indrelid JOIN pg_class x ON x.oid=i.indexrelid
WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('admin_users', 'categories', 'chefs', 'products', 'product_variants', 'orders', 'delivery_personnel', 'delivery_settings', 'delivery_partner_payouts', 'payout_transactions', 'subscriptions', 'subscription_plans', 'subscription_delivery_logs', 'pending_broadcasts', 'push_subscriptions', 'payment_settings', 'payment_verification_log', 'users', 'wallet_transactions', 'checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts') ORDER BY r.relname,x.relname;

SELECT r.relname AS table_name,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger t JOIN pg_class r ON r.oid=t.tgrelid
WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('admin_users', 'categories', 'chefs', 'products', 'product_variants', 'orders', 'delivery_personnel', 'delivery_settings', 'delivery_partner_payouts', 'payout_transactions', 'subscriptions', 'subscription_plans', 'subscription_delivery_logs', 'pending_broadcasts', 'push_subscriptions', 'payment_settings', 'payment_verification_log', 'users', 'wallet_transactions', 'checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts') AND NOT t.tgisinternal ORDER BY r.relname,t.tgname;

SELECT p.proname,pg_get_functiondef(p.oid) AS definition FROM pg_proc p
WHERE p.pronamespace='public'::regnamespace AND p.pronargs=0 AND p.prokind='f' AND p.proname IN ('protect_order_bill', 'reject_hybrid_delivery_policy_revision_changes', 'protect_hybrid_delivery_execution', 'protect_hybrid_delivery_event', 'reject_hybrid_delivery_truncate', 'protect_hybrid_delivery_order', 'require_hybrid_delivery_execution', 'protect_managed_legacy_chef_payout', 'protect_subscription_rider_history', 'guard_subscription_rider_completion', 'verify_subscription_rider_event') ORDER BY p.proname;

SELECT t.typname,e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
WHERE t.typnamespace='public'::regnamespace AND t.typname IN ('payment_status','delivery_personnel_status','delivery_log_status','fulfillment_mode','subscription_status')
ORDER BY t.typname,e.enumsortorder;

SELECT table_schema,table_name FROM information_schema.tables WHERE table_name IN ('__drizzle_migrations','schema_migrations')
ORDER BY table_schema,table_name;
DO $journal$
DECLARE item record; amount bigint;
BEGIN
  FOR item IN SELECT table_schema,table_name FROM information_schema.tables
      WHERE table_type='BASE TABLE' AND table_name IN ('__drizzle_migrations','schema_migrations') LOOP
    EXECUTE format('SELECT count(*) FROM %I.%I',item.table_schema,item.table_name) INTO amount;
    RAISE NOTICE 'Migration journal %.% contains % rows. Manually applied DDL may be absent.',item.table_schema,item.table_name,amount;
  END LOOP;
END;
$journal$;
-- The Drizzle journal uses id/hash/created_at. Execute the applicable read-only query separately if the table exists.
-- SELECT id,hash,created_at FROM drizzle.__drizzle_migrations ORDER BY id;
-- SELECT id,hash,created_at FROM public.__drizzle_migrations ORDER BY id;
ROLLBACK;
