BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog, public;
SELECT current_database() AS database_name, current_user AS review_role,
  current_setting('server_version') AS postgres_version, 'public' AS schema_name;
-- Check types of existing application objects which these migrations reuse.
DO $baseline$
DECLARE missing text;
BEGIN
  IF current_setting('server_version_num')::integer < 150000 THEN
    RAISE EXCEPTION 'PostgreSQL 15 or newer is required by the migration checks';
  END IF;
  WITH expected(relation_name, column_name, type_name) AS (VALUES
    ('admin_users', 'id', 'varchar'),
    ('categories', 'id', 'varchar'),
    ('chefs', 'id', 'text'),
    ('chefs', 'chef_type', 'text'),
    ('chefs', 'category_id', 'text'),
    ('chefs', 'free_delivery_threshold', 'integer'),
    ('chefs', 'max_delivery_distance_km', 'integer'),
    ('chefs', 'fulfillment_mode', 'public.fulfillment_mode'),
    ('products', 'id', 'text'),
    ('products', 'hotel_price', 'integer'),
    ('product_variants', 'id', 'text'),
    ('product_variants', 'hotel_price', 'integer'),
    ('orders', 'id', 'varchar'),
    ('orders', 'items', 'jsonb'),
    ('orders', 'status', 'text'),
    ('orders', 'payment_status', 'public.payment_status'),
    ('orders', 'chef_id', 'text'),
    ('orders', 'chef_name', 'text'),
    ('orders', 'is_reassigned', 'boolean'),
    ('orders', 'assigned_to', 'text'),
    ('orders', 'assigned_at', 'timestamp'),
    ('orders', 'delivery_person_name', 'text'),
    ('orders', 'delivery_person_phone', 'text'),
    ('orders', 'delivery_accepted_at', 'timestamptz'),
    ('orders', 'prepared_at', 'timestamptz'),
    ('orders', 'picked_up_at', 'timestamp'),
    ('orders', 'delivered_at', 'timestamp'),
    ('orders', 'delivery_partner_payout', 'integer'),
    ('delivery_personnel', 'id', 'varchar'),
    ('delivery_personnel', 'is_active', 'boolean'),
    ('delivery_personnel', 'status', 'public.delivery_personnel_status'),
    ('delivery_settings', 'id', 'varchar'),
    ('delivery_settings', 'name', 'text'),
    ('delivery_settings', 'pincode', 'varchar'),
    ('delivery_settings', 'price', 'integer'),
    ('delivery_settings', 'min_distance', 'numeric'),
    ('delivery_settings', 'max_distance', 'numeric'),
    ('delivery_settings', 'is_active', 'boolean'),
    ('delivery_settings', 'min_order_amount', 'integer'),
    ('delivery_partner_payouts', 'id', 'varchar'),
    ('delivery_partner_payouts', 'pincode', 'varchar'),
    ('delivery_partner_payouts', 'min_distance', 'numeric'),
    ('delivery_partner_payouts', 'max_distance', 'numeric'),
    ('delivery_partner_payouts', 'payout_amount', 'integer'),
    ('delivery_partner_payouts', 'is_active', 'boolean'),
    ('payout_transactions', 'id', 'varchar'),
    ('payout_transactions', 'order_id', 'varchar'),
    ('subscriptions', 'id', 'varchar'),
    ('subscriptions', 'is_paid', 'boolean'),
    ('subscriptions', 'final_amount', 'integer'),
    ('subscriptions', 'remaining_deliveries', 'integer'),
    ('subscriptions', 'next_delivery_date', 'timestamp'),
    ('subscriptions', 'last_delivery_date', 'timestamp'),
    ('subscriptions', 'delivery_history', 'jsonb'),
    ('subscriptions', 'updated_at', 'timestamp'),
    ('subscriptions', 'status', 'public.subscription_status'),
    ('subscription_plans', 'id', 'varchar'),
    ('subscription_plans', 'category_id', 'varchar'),
    ('subscription_plans', 'price', 'integer'),
    ('subscription_delivery_logs', 'id', 'varchar'),
    ('subscription_delivery_logs', 'subscription_id', 'varchar'),
    ('subscription_delivery_logs', 'delivery_person_id', 'varchar'),
    ('subscription_delivery_logs', 'date', 'timestamp'),
    ('subscription_delivery_logs', 'time', 'text'),
    ('subscription_delivery_logs', 'status', 'public.delivery_log_status'),
    ('subscription_delivery_logs', 'updated_at', 'timestamp'),
    ('pending_broadcasts', 'id', 'varchar'),
    ('pending_broadcasts', 'recipient_id', 'varchar'),
    ('pending_broadcasts', 'recipient_type', 'varchar'),
    ('pending_broadcasts', 'event_type', 'varchar'),
    ('pending_broadcasts', 'payload', 'jsonb'),
    ('pending_broadcasts', 'is_delivered', 'boolean'),
    ('push_subscriptions', 'id', 'varchar'),
    ('push_subscriptions', 'user_id', 'varchar'),
    ('push_subscriptions', 'user_type', 'varchar'),
    ('push_subscriptions', 'is_active', 'boolean'),
    ('payment_settings', 'id', 'varchar'),
    ('payment_verification_log', 'id', 'varchar'),
    ('users', 'id', 'varchar'),
    ('wallet_transactions', 'id', 'varchar')
  ), actual AS (
    SELECT e.*, r.oid AS relation_oid, r.relkind, a.atttypid, a.atttypmod, t.typtype
    FROM expected e
    LEFT JOIN pg_class r ON r.oid=to_regclass(format('public.%I',e.relation_name))
    LEFT JOIN pg_attribute a ON a.attrelid=r.oid AND a.attname=e.column_name AND a.attnum>0 AND NOT a.attisdropped
    LEFT JOIN pg_type t ON t.oid=a.atttypid
  ), checks AS (
    SELECT a.*, CASE
      WHEN relation_oid IS NULL THEN 'missing public table'
      WHEN relkind <> 'r' THEN format('relation kind %s',relkind)
      WHEN atttypid IS NULL THEN 'missing column'
      WHEN atttypid=to_regtype(type_name)::oid THEN NULL
      -- The existing string IDs use compatible equality, including foreign keys and varchar[] queries.
      WHEN type_name IN ('text','varchar') AND atttypid IN ('text'::regtype,'varchar'::regtype) THEN NULL
      -- The existing browser push ID is opaque and has no Hybrid Delivery foreign key.
      WHEN relation_name='push_subscriptions' AND column_name='id' AND atttypid='uuid'::regtype THEN NULL
      -- Older subscription schemas use string statuses and store plan prices as decimal rupees.
      WHEN type_name IN ('public.subscription_status','public.delivery_log_status')
        AND (atttypid IN ('text'::regtype,'varchar'::regtype) OR typtype='e') THEN NULL
      WHEN relation_name='subscription_plans' AND column_name='price' AND atttypid='numeric'::regtype THEN NULL
      ELSE format_type(atttypid,atttypmod)
    END AS issue
    FROM actual a
  ) SELECT string_agg(format('%I.%I: found %s, expected %s',relation_name,column_name,issue,type_name),
      E'\n' ORDER BY relation_name,column_name)
    INTO missing FROM checks WHERE issue IS NOT NULL;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Missing or incompatible application prerequisites'
      USING DETAIL=missing, HINT='Resolve the listed schema differences before running 02. The inspection file is read-only.';
  END IF;
  SELECT string_agg(t.name, ', ') INTO missing FROM unnest(ARRAY['orders', 'admin_users', 'delivery_personnel', 'subscriptions', 'subscription_delivery_logs', 'pending_broadcasts']) t(name)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
      WHERE c.conrelid=to_regclass(format('public.%I',t.name)) AND c.contype='p' AND c.convalidated
        AND cardinality(c.conkey)=1 AND a.attname='id'
    );
  IF missing IS NOT NULL THEN RAISE EXCEPTION 'Missing id primary key on: %', missing; END IF;
  SELECT string_agg(format('%I.%I (%s) lacks %L',l.relation_name,l.column_name,format_type(a.atttypid,a.atttypmod),l.label),
      E'\n' ORDER BY l.relation_name,l.column_name,l.label) INTO missing
  FROM (VALUES
    ('orders','payment_status','pending'),('orders','payment_status','pending_verification'),
    ('orders','payment_status','paid'),('orders','payment_status','confirmed'),
    ('delivery_personnel','status','available'),('delivery_personnel','status','busy'),('delivery_personnel','status','offline'),
    ('subscription_delivery_logs','status','scheduled'),('subscription_delivery_logs','status','preparing'),
    ('subscription_delivery_logs','status','prepared'),('subscription_delivery_logs','status','accepted_by_delivery'),
    ('subscription_delivery_logs','status','out_for_delivery'),('subscription_delivery_logs','status','delivered'),
    ('subscription_delivery_logs','status','missed'),('subscription_delivery_logs','status','skipped'),
    ('subscriptions','status','active'),('subscriptions','status','paused'),('subscriptions','status','cancelled'),
    ('subscriptions','status','expired')
  ) AS l(relation_name,column_name,label)
  JOIN pg_attribute a ON a.attrelid=to_regclass(format('public.%I',l.relation_name))
    AND a.attname=l.column_name AND a.attnum>0 AND NOT a.attisdropped
  JOIN pg_type t ON t.oid=a.atttypid AND t.typtype='e'
  WHERE NOT EXISTS (SELECT 1 FROM pg_enum e WHERE e.enumtypid=a.atttypid AND e.enumlabel=l.label);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'An existing lifecycle enum is missing required values' USING DETAIL=missing;
  END IF;
END;
$baseline$;

-- Reject incompatible pre-existing definitions before attempting DDL.
-- Absent package tables and package-added columns on baseline tables are expected on first application.
DO $existing_shape$
DECLARE drift text;
BEGIN
  WITH expected(kind,relation_name,name,definition) AS (VALUES
    ('column', 'checkout_quotes', 'created_at', 'timestamp without time zone/true/now()'),
    ('column', 'checkout_quotes', 'data', 'jsonb/true/-'),
    ('column', 'checkout_quotes', 'expires_at', 'timestamp without time zone/true/-'),
    ('column', 'checkout_quotes', 'id', 'character varying/true/-'),
    ('column', 'checkout_quotes', 'input_hash', 'text/true/-'),
    ('column', 'checkout_quotes', 'owner', 'text/true/-'),
    ('column', 'delivery_claim_push_jobs', 'attempts', 'integer/true/0'),
    ('column', 'delivery_claim_push_jobs', 'expires_at', 'timestamp with time zone/true/-'),
    ('column', 'delivery_claim_push_jobs', 'order_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_jobs', 'retry_at', 'timestamp with time zone/true/now()'),
    ('column', 'delivery_claim_push_jobs', 'rider_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_jobs', 'token', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'attempts', 'integer/true/0'),
    ('column', 'delivery_claim_push_receipts', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'delivery_claim_push_receipts', 'error_code', 'text/false/-'),
    ('column', 'delivery_claim_push_receipts', 'offer_id', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'order_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_receipts', 'project_id', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'registration_hash', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'retry_at', 'timestamp with time zone/true/(now() + ''00:15:00''::interval)'),
    ('column', 'delivery_claim_push_receipts', 'state', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'ticket_id', 'text/false/-'),
    ('column', 'delivery_claim_push_receipts', 'token_hash', 'text/true/-'),
    ('column', 'delivery_push_devices', 'active_until', 'timestamp with time zone/true/-'),
    ('column', 'delivery_push_devices', 'project_id', 'text/true/-'),
    ('column', 'delivery_push_devices', 'revoke_hash', 'text/true/-'),
    ('column', 'delivery_push_devices', 'rider_id', 'character varying/true/-'),
    ('column', 'delivery_push_devices', 'token', 'text/true/-'),
    ('column', 'hybrid_delivery_events', 'actor', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_events', 'command', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_events', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_events', 'financial_reference', 'text/false/-'),
    ('column', 'hybrid_delivery_events', 'fingerprint', 'text/true/-'),
    ('column', 'hybrid_delivery_events', 'operation_id', 'character varying(160)/true/-'),
    ('column', 'hybrid_delivery_events', 'order_id', 'character varying/true/-'),
    ('column', 'hybrid_delivery_events', 'publish_offer', 'boolean/true/false'),
    ('column', 'hybrid_delivery_events', 'published_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_events', 'revision', 'integer/true/-'),
    ('column', 'hybrid_delivery_events', 'state_after', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_executions', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_executions', 'deadline_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_executions', 'order_id', 'character varying/true/-'),
    ('column', 'hybrid_delivery_executions', 'revision', 'integer/true/0'),
    ('column', 'hybrid_delivery_executions', 'snapshot', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_executions', 'state', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'approved_by', 'character varying/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'config', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_policy_revisions', 'effective_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'kind', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_id', 'uuid/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_key', 'character varying(150)/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_references', 'jsonb/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'reason', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'status', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'updated_by', 'character varying/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'version', 'integer/true/-'),
    ('column', 'order_gateway_attempts', 'amount_paise', 'bigint/true/-'),
    ('column', 'order_gateway_attempts', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'order_gateway_attempts', 'expires_at', 'timestamp with time zone/true/-'),
    ('column', 'order_gateway_attempts', 'last_event_at', 'timestamp with time zone/false/-'),
    ('column', 'order_gateway_attempts', 'last_payment_state', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'merchant_order_id', 'text/true/-'),
    ('column', 'order_gateway_attempts', 'order_id', 'character varying/true/-'),
    ('column', 'order_gateway_attempts', 'payment_session_id', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'provider', 'text/true/-'),
    ('column', 'order_gateway_attempts', 'provider_order_id', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'request_key', 'uuid/true/-'),
    ('column', 'order_gateway_refunds', 'amount_paise', 'bigint/true/-'),
    ('column', 'order_gateway_refunds', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'order_gateway_refunds', 'order_id', 'character varying/true/-'),
    ('column', 'order_gateway_refunds', 'provider_refund_id', 'text/false/-'),
    ('column', 'order_gateway_refunds', 'refund_id', 'uuid/true/-'),
    ('column', 'order_gateway_refunds', 'state', 'text/true/''created''::text'),
    ('column', 'payment_receipts', 'amount_paise', 'bigint/true/-'),
    ('column', 'payment_receipts', 'currency', 'text/true/-'),
    ('column', 'payment_receipts', 'order_id', 'character varying/true/-'),
    ('column', 'payment_receipts', 'outcome', 'text/true/''received''::text'),
    ('column', 'payment_receipts', 'provider', 'text/true/-'),
    ('column', 'payment_receipts', 'reason', 'text/false/-'),
    ('column', 'payment_receipts', 'recorded_at', 'timestamp with time zone/true/now()'),
    ('column', 'payment_receipts', 'resolved_at', 'timestamp with time zone/false/-'),
    ('column', 'payment_receipts', 'settled_at', 'timestamp with time zone/true/-'),
    ('column', 'payment_receipts', 'transaction_id', 'text/true/-'),
    ('column', 'payment_receipts', 'verified_by', 'character varying/false/-'),
    ('column', 'subscription_rider_agreements', 'approval_reference', 'text/true/-'),
    ('column', 'subscription_rider_agreements', 'approved_by', 'character varying/true/-'),
    ('column', 'subscription_rider_agreements', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'subscription_rider_agreements', 'effective_date', 'date/true/-'),
    ('column', 'subscription_rider_agreements', 'funded_drops', 'integer/true/-'),
    ('column', 'subscription_rider_agreements', 'funding_paise', 'bigint/true/-'),
    ('column', 'subscription_rider_agreements', 'payout_paise', 'integer/true/-'),
    ('column', 'subscription_rider_agreements', 'plan_paid_paise', 'bigint/true/-'),
    ('column', 'subscription_rider_agreements', 'subscription_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'actor_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'amount_paise', 'integer/true/-'),
    ('column', 'subscription_rider_events', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'subscription_rider_events', 'drop_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'kind', 'text/true/-'),
    ('column', 'subscription_rider_events', 'operation_id', 'character varying(160)/true/-'),
    ('column', 'subscription_rider_events', 'reason', 'text/false/-'),
    ('column', 'subscription_rider_events', 'reference', 'text/false/-'),
    ('column', 'subscription_rider_events', 'rider_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'subscription_id', 'character varying/true/-'),
    ('table', 'checkout_quotes', '-', 'r/p'),
    ('table', 'delivery_claim_push_jobs', '-', 'r/p'),
    ('table', 'delivery_claim_push_receipts', '-', 'r/p'),
    ('table', 'delivery_push_devices', '-', 'r/p'),
    ('table', 'hybrid_delivery_events', '-', 'r/p'),
    ('table', 'hybrid_delivery_executions', '-', 'r/p'),
    ('table', 'hybrid_delivery_policy_revisions', '-', 'r/p'),
    ('table', 'order_gateway_attempts', '-', 'r/p'),
    ('table', 'order_gateway_refunds', '-', 'r/p'),
    ('table', 'payment_receipts', '-', 'r/p'),
    ('table', 'subscription_rider_agreements', '-', 'r/p'),
    ('table', 'subscription_rider_events', '-', 'r/p')
  ) SELECT string_agg(format('%s %I.%I',e.kind,e.relation_name,e.name), ', ' ORDER BY e.kind,e.relation_name,e.name) INTO drift
    FROM expected e JOIN pg_class r ON r.oid=to_regclass(format('public.%I',e.relation_name))
    LEFT JOIN pg_attribute a ON a.attrelid=r.oid AND a.attname=e.name AND a.attnum>0 AND NOT a.attisdropped
    LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
    WHERE (e.kind='table' AND (r.relkind::text || '/' || r.relpersistence::text) IS DISTINCT FROM e.definition)
       OR (e.kind='column' AND (format_type(a.atttypid,a.atttypmod) || '/' || a.attnotnull || '/' || COALESCE(pg_get_expr(d.adbin,d.adrelid),'-')) IS DISTINCT FROM e.definition);
  IF drift IS NOT NULL THEN RAISE EXCEPTION 'Existing Hybrid Delivery table or column must be reconciled: %', drift; END IF;
END;
$existing_shape$;

-- Check every amount for exact, lossless conversion, including negative balances.
DO $paise$
DECLARE
  relation_name text;
  columns_to_check text[];
  column_name text;
  current_type oid;
  type_label text;
  conditions text[];
  transformations text[];
  bad boolean;
BEGIN
  FOR relation_name, columns_to_check IN SELECT m.relation_name,array_agg(m.column_name ORDER BY m.column_name) FROM (VALUES
    ('orders', 'subtotal'),
    ('orders', 'delivery_fee'),
    ('orders', 'discount'),
    ('orders', 'platform_fee'),
    ('orders', 'wallet_amount_used'),
    ('orders', 'total'),
    ('payment_verification_log', 'expected_amount'),
    ('payment_verification_log', 'actual_amount'),
    ('users', 'wallet_balance'),
    ('wallet_transactions', 'amount'),
    ('wallet_transactions', 'balance_before'),
    ('wallet_transactions', 'balance_after')
  ) AS m(relation_name,column_name) GROUP BY m.relation_name ORDER BY m.relation_name LOOP
    conditions := ARRAY[]::text[];
    transformations := ARRAY[]::text[];
    FOREACH column_name IN ARRAY columns_to_check LOOP
      SELECT a.atttypid, format_type(a.atttypid,a.atttypmod) INTO current_type,type_label
      FROM pg_attribute a WHERE a.attrelid=to_regclass(format('public.%I',relation_name))
        AND a.attname=column_name AND a.attnum>0 AND NOT a.attisdropped;
      IF NOT FOUND OR current_type NOT IN ('smallint'::regtype,'integer'::regtype,'bigint'::regtype,'numeric'::regtype) THEN
        RAISE EXCEPTION 'Unexpected money column type for %.% (%). Review the original amount representation.',relation_name,column_name,type_label;
      END IF;
      IF type_label='numeric(14,2)' THEN CONTINUE; END IF;
      conditions := array_append(conditions,format($condition$(%1$I::text IN ('NaN','Infinity','-Infinity')
        OR abs(%1$I::numeric)>999999999999.99 OR %1$I::numeric<>round(%1$I::numeric,2))$condition$,column_name));
    END LOOP;
    IF cardinality(conditions)=0 THEN CONTINUE; END IF;
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE %s)',relation_name,array_to_string(conditions,' OR ')) INTO bad;
    IF bad THEN RAISE EXCEPTION 'Converting money columns on % would lose financial precision or overflow',relation_name; END IF;
  END LOOP;
END;
$paise$;

-- Evaluate key conflicts only for columns/tables already present. Report counts without disclosing references.
DO $duplicates$
DECLARE rule record; collisions bigint; problems text := '';
BEGIN
  FOR rule IN SELECT * FROM (VALUES
    ('orders','billing_quote_id','billing_quote_id', 'billing_quote_id IS NOT NULL'),
    ('orders','billing_idempotency_key','billing_idempotency_key','billing_idempotency_key IS NOT NULL'),
    ('hybrid_delivery_events','financial_reference','lower(financial_reference)','financial_reference IS NOT NULL'),
    ('hybrid_delivery_events','operation_id','order_id, operation_id','true'),
    ('hybrid_delivery_events','revision','order_id, revision','true'),
    ('hybrid_delivery_policy_revisions','version','kind, policy_key, version','true'),
    ('hybrid_delivery_policy_revisions','policy_id','policy_id, version','true'),
    ('payment_receipts','outcome','order_id','outcome = ''confirmed'''),
    ('subscription_rider_agreements','approval_reference','approval_reference','true'),
    ('subscription_rider_events','operation_id','drop_id, operation_id','true'),
    ('subscription_rider_events','kind','drop_id','kind = ''earned'''),
    ('subscription_rider_events','reference','lower(reference)','reference IS NOT NULL'),
    ('delivery_claim_push_receipts','ticket_id','project_id, ticket_id','ticket_id IS NOT NULL'),
    ('delivery_claim_push_receipts','offer_id','project_id, offer_id, token_hash','true')
  ) r(relation_name, marker, group_by, predicate) LOOP
    IF to_regclass(format('public.%I',rule.relation_name)) IS NULL THEN CONTINUE; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',rule.relation_name))
      AND attname=rule.marker AND attnum>0 AND NOT attisdropped) THEN CONTINUE; END IF;
    EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM public.%I WHERE %s GROUP BY %s HAVING count(*)>1) d',
      rule.relation_name,rule.predicate,rule.group_by) INTO collisions;
    IF collisions>0 THEN problems := problems || format('%s [%s] = %s group(s); ',rule.relation_name,rule.group_by,collisions); END IF;
  END LOOP;
  IF to_regclass('public.subscription_rider_events') IS NOT NULL AND to_regclass('public.hybrid_delivery_events') IS NOT NULL THEN
    SELECT count(*) INTO collisions FROM public.subscription_rider_events s JOIN public.hybrid_delivery_events e
      ON lower(e.financial_reference)=CASE s.kind WHEN 'paid' THEN 'record_paid:'||lower(s.reference)
        WHEN 'reversed' THEN 'record_refund:'||lower(s.reference) END;
    IF collisions>0 THEN problems := problems || format('order and subscription settlement share %s reference(s); ',collisions); END IF;
  END IF;
  IF problems<>'' THEN RAISE EXCEPTION 'Duplicate groups require a reviewed correction: %', problems; END IF;
END;
$duplicates$;

DO $coverage_check$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.delivery_personnel'::regclass
      AND attname='hybrid_service_pincodes' AND attnum>0 AND NOT attisdropped) THEN
    IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.delivery_personnel'::regclass
      AND attname='hybrid_service_pincodes' AND atttypid<>'text[]'::regtype AND attnum>0 AND NOT attisdropped) THEN
      RAISE EXCEPTION 'delivery_personnel.hybrid_service_pincodes must be text[]';
    END IF;
    IF EXISTS (SELECT 1 FROM public.delivery_personnel WHERE CASE
      WHEN array_ndims(hybrid_service_pincodes)>1 THEN true
      ELSE (hybrid_service_pincodes IS NULL OR (
      array_ndims(hybrid_service_pincodes) <= 1
      AND cardinality(hybrid_service_pincodes) <= 1000
      AND array_position(hybrid_service_pincodes, NULL) IS NULL
      AND array_to_string(hybrid_service_pincodes, '|') ~ '^([0-9]{6}([|][0-9]{6})*)?$'
    )) IS FALSE END) THEN
      RAISE EXCEPTION 'Invalid Rider coverage arrays require manual reconciliation';
    END IF;
  END IF;
END;
$coverage_check$;

-- Optional Stage 3 V2 policy review. A zero is a business decision, never a seed or automatic rewrite.
WITH slabs AS (
  SELECT id,NULLIF(btrim(pincode),'') AS pincode,min_distance,max_distance,price FROM public.delivery_settings WHERE is_active
) SELECT count(*) AS active_slabs, count(*) FILTER (WHERE price>0) AS positive_slabs,
    count(*) FILTER (WHERE pincode IS NULL AND price>0) AS positive_global_slabs,
    count(*) FILTER (WHERE price=0) AS zero_slabs, count(*) FILTER (WHERE price<0 OR min_distance<0 OR max_distance<min_distance
      OR min_distance::text IN ('NaN','Infinity','-Infinity') OR max_distance::text IN ('NaN','Infinity','-Infinity')
      OR pincode !~ '^[0-9]{6}$') AS invalid_slabs FROM slabs;
WITH active AS (
  SELECT id,NULLIF(btrim(pincode),'') AS pincode,min_distance,max_distance FROM public.delivery_settings WHERE is_active
) SELECT count(*) AS overlap_pairs FROM active a JOIN active b ON a.id<b.id AND a.pincode IS NOT DISTINCT FROM b.pincode
  WHERE a.min_distance<=b.max_distance AND b.min_distance<=a.max_distance AND NOT (
    a.min_distance<a.max_distance AND b.min_distance<b.max_distance AND (a.max_distance=b.min_distance OR b.max_distance=a.min_distance)
  );

-- Preserve the original evidence for already marked orders.
DO $enrollment$
DECLARE marked bigint; drift bigint; orphaned bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.orders'::regclass AND attname='billing_snapshot' AND attnum>0 AND NOT attisdropped) THEN
    SELECT count(*) INTO marked FROM public.orders WHERE billing_snapshot->'hybridDeliveryVersion'='1'::jsonb;
    IF marked>0 AND (to_regclass('public.hybrid_delivery_executions') IS NULL OR to_regclass('public.hybrid_delivery_events') IS NULL) THEN
      RAISE EXCEPTION '% marked orders exist without their Hybrid Delivery tables. Recover the original audit records.',marked;
    END IF;
    IF marked>0 THEN
      SELECT count(*) INTO drift FROM public.orders o LEFT JOIN public.hybrid_delivery_executions e ON e.order_id=o.id
        WHERE o.billing_snapshot->'hybridDeliveryVersion'='1'::jsonb AND e.order_id IS NULL;
      IF drift>0 THEN RAISE EXCEPTION '% marked orders lack their original executions',drift; END IF;
    END IF;
  END IF;
  IF to_regclass('public.checkout_quotes') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid='public.orders'::regclass AND attname='billing_quote_id' AND attnum>0 AND NOT attisdropped) THEN
    SELECT count(*) INTO orphaned FROM public.orders o LEFT JOIN public.checkout_quotes q ON q.id=o.billing_quote_id
      WHERE o.billing_quote_id IS NOT NULL AND q.id IS NULL;
    RAISE NOTICE 'Quote links without stored quote: %. Reconcile before using affected orders for settlement.',orphaned;
  END IF;
END;
$enrollment$;
ROLLBACK;
