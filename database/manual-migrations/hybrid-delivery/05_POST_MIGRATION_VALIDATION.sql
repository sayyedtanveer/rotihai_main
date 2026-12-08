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

-- Catalog expectations deparsed from the reviewed PostgreSQL 17 reference.
-- Order money defaults are retained from the target. Only their types are migrated.
DO $catalog_validation$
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
    ('column', 'delivery_personnel', 'hybrid_service_pincodes', 'text[]/false/-'),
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
    ('column', 'orders', 'billing_idempotency_key', 'text/false/-'),
    ('column', 'orders', 'billing_quote_id', 'character varying/false/-'),
    ('column', 'orders', 'billing_request_hash', 'text/false/-'),
    ('column', 'orders', 'billing_snapshot', 'jsonb/false/-'),
    ('column', 'orders', 'delivery_fee', 'numeric(14,2)/true/-'),
    ('column', 'orders', 'discount', 'numeric(14,2)/true/0'),
    ('column', 'orders', 'platform_fee', 'numeric(14,2)/true/0'),
    ('column', 'orders', 'subtotal', 'numeric(14,2)/true/-'),
    ('column', 'orders', 'total', 'numeric(14,2)/true/-'),
    ('column', 'orders', 'wallet_amount_used', 'numeric(14,2)/true/0'),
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
    ('column', 'payment_settings', 'platform_fee_waiver_threshold', 'integer/true/200'),
    ('column', 'payment_verification_log', 'actual_amount', 'numeric(14,2)/false/-'),
    ('column', 'payment_verification_log', 'expected_amount', 'numeric(14,2)/false/-'),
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
    ('column', 'users', 'wallet_balance', 'numeric(14,2)/true/0'),
    ('column', 'wallet_transactions', 'amount', 'numeric(14,2)/true/-'),
    ('column', 'wallet_transactions', 'balance_after', 'numeric(14,2)/true/-'),
    ('column', 'wallet_transactions', 'balance_before', 'numeric(14,2)/true/-'),
    ('constraint', 'checkout_quotes', 'p', 'PRIMARY KEY (id)/true'),
    ('constraint', 'delivery_claim_push_jobs', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE/true'),
    ('constraint', 'delivery_claim_push_jobs', 'f', 'FOREIGN KEY (token) REFERENCES delivery_push_devices(token) ON DELETE CASCADE/true'),
    ('constraint', 'delivery_claim_push_jobs', 'p', 'PRIMARY KEY (order_id, token)/true'),
    ('constraint', 'delivery_claim_push_receipts', 'c', 'CHECK (((attempts >= 0) AND (attempts <= 8)))/true'),
    ('constraint', 'delivery_claim_push_receipts', 'c', 'CHECK (((state = ''failed''::text) OR (ticket_id IS NOT NULL)))/true'),
    ('constraint', 'delivery_claim_push_receipts', 'c', 'CHECK ((state = ANY (ARRAY[''pending''::text, ''provider_accepted''::text, ''failed''::text])))/true'),
    ('constraint', 'delivery_claim_push_receipts', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE/true'),
    ('constraint', 'delivery_claim_push_receipts', 'p', 'PRIMARY KEY (project_id, offer_id, token_hash)/true'),
    ('constraint', 'delivery_claim_push_receipts', 'u', 'UNIQUE (project_id, ticket_id)/true'),
    ('constraint', 'delivery_personnel', 'hybrid_rider_coverage_chk', 'CHECK (((hybrid_service_pincodes IS NULL) OR ((array_ndims(hybrid_service_pincodes) <= 1) AND (cardinality(hybrid_service_pincodes) <= 1000) AND (array_position(hybrid_service_pincodes, NULL::text) IS NULL) AND (array_to_string(hybrid_service_pincodes, ''|''::text) ~ ''^([0-9]{6}([|][0-9]{6})*)?$''::text))))/true'),
    ('constraint', 'delivery_push_devices', 'f', 'FOREIGN KEY (rider_id) REFERENCES delivery_personnel(id) ON DELETE CASCADE/true'),
    ('constraint', 'delivery_push_devices', 'p', 'PRIMARY KEY (token)/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK (((published_at IS NULL) OR publish_offer))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((jsonb_typeof(actor) = ''object''::text))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((jsonb_typeof(command) = ''object''::text))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((jsonb_typeof(state_after) = ''object''::text))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((length((operation_id)::text) >= 8))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((revision > 0))/true'),
    ('constraint', 'hybrid_delivery_events', 'f', 'FOREIGN KEY (order_id) REFERENCES hybrid_delivery_executions(order_id) ON DELETE RESTRICT/true'),
    ('constraint', 'hybrid_delivery_events', 'hybrid_delivery_event_operation_uq', 'UNIQUE (order_id, operation_id)/true'),
    ('constraint', 'hybrid_delivery_events', 'p', 'PRIMARY KEY (order_id, revision)/true'),
    ('constraint', 'hybrid_delivery_executions', 'c', 'CHECK ((((state ->> ''route''::text) = ANY (ARRAY[''hotel_pending''::text, ''platform_offer''::text])) = (deadline_at IS NOT NULL)))/true'),
    ('constraint', 'hybrid_delivery_executions', 'c', 'CHECK (((jsonb_typeof(state) = ''object''::text) AND ((state ->> ''route''::text) IS NOT NULL) AND ((state ->> ''route''::text) = ANY (ARRAY[''pending''::text, ''hotel_pending''::text, ''hotel_confirmed''::text, ''platform_offer''::text, ''platform_assigned''::text, ''exception''::text, ''completed''::text, ''cancelled''::text]))))/true'),
    ('constraint', 'hybrid_delivery_executions', 'c', 'CHECK ((jsonb_typeof(snapshot) = ''object''::text))/true'),
    ('constraint', 'hybrid_delivery_executions', 'c', 'CHECK ((revision >= 0))/true'),
    ('constraint', 'hybrid_delivery_executions', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT/true'),
    ('constraint', 'hybrid_delivery_executions', 'p', 'PRIMARY KEY (order_id)/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK ((((status = ''approved''::text) AND (approved_by IS NOT NULL) AND (effective_at IS NOT NULL)) OR ((status <> ''approved''::text) AND (approved_by IS NULL))))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK (((jsonb_typeof(config) = ''object''::text) AND ((policy_references IS NULL) OR (jsonb_typeof(policy_references) = ''object''::text))))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK (((length(btrim((policy_key)::text)) > 0) AND ((kind <> ALL (ARRAY[''customerPricing''::text, ''riderFunding''::text])) OR ((policy_key)::text = ''default''::text))))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK (((length(btrim(reason)) >= 1) AND (length(btrim(reason)) <= 500)))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK ((kind = ANY (ARRAY[''businessType''::text, ''customerPricing''::text, ''hotelPayout''::text, ''riderFunding''::text, ''vendor''::text])))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK ((status = ANY (ARRAY[''draft''::text, ''approved''::text, ''disabled''::text])))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK ((version > 0))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'p', 'PRIMARY KEY (kind, policy_key, version)/true'),
    ('constraint', 'order_gateway_attempts', 'c', 'CHECK ((amount_paise > 0))/true'),
    ('constraint', 'order_gateway_attempts', 'c', 'CHECK ((last_payment_state = ANY (ARRAY[''pending''::text, ''failed''::text, ''abandoned''::text])))/true'),
    ('constraint', 'order_gateway_attempts', 'c', 'CHECK ((provider = ANY (ARRAY[''cashfree_sandbox''::text, ''mock''::text])))/true'),
    ('constraint', 'order_gateway_attempts', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id)/true'),
    ('constraint', 'order_gateway_attempts', 'p', 'PRIMARY KEY (order_id)/true'),
    ('constraint', 'order_gateway_attempts', 'u', 'UNIQUE (merchant_order_id)/true'),
    ('constraint', 'order_gateway_attempts', 'u', 'UNIQUE (provider_order_id)/true'),
    ('constraint', 'order_gateway_attempts', 'u', 'UNIQUE (request_key)/true'),
    ('constraint', 'order_gateway_refunds', 'c', 'CHECK ((amount_paise > 0))/true'),
    ('constraint', 'order_gateway_refunds', 'c', 'CHECK ((state = ANY (ARRAY[''created''::text, ''pending''::text, ''success''::text, ''failed''::text])))/true'),
    ('constraint', 'order_gateway_refunds', 'f', 'FOREIGN KEY (order_id) REFERENCES order_gateway_attempts(order_id)/true'),
    ('constraint', 'order_gateway_refunds', 'p', 'PRIMARY KEY (refund_id)/true'),
    ('constraint', 'order_gateway_refunds', 'u', 'UNIQUE (provider_refund_id)/true'),
    ('constraint', 'payment_receipts', 'c', 'CHECK ((amount_paise >= 0))/true'),
    ('constraint', 'payment_receipts', 'c', 'CHECK ((outcome = ANY (ARRAY[''received''::text, ''confirmed''::text, ''review_required''::text, ''suspicious''::text])))/true'),
    ('constraint', 'payment_receipts', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id)/true'),
    ('constraint', 'payment_receipts', 'f', 'FOREIGN KEY (verified_by) REFERENCES admin_users(id)/true'),
    ('constraint', 'payment_receipts', 'p', 'PRIMARY KEY (provider, transaction_id)/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK (((((payout_paise)::bigint * funded_drops) <= funding_paise) AND (funding_paise <= plan_paid_paise)))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK (((length(approval_reference) >= 8) AND (length(approval_reference) <= 120)))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((funded_drops > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((funding_paise > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((length((approved_by)::text) > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((payout_paise > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((plan_paid_paise > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'f', 'FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE RESTRICT/true'),
    ('constraint', 'subscription_rider_agreements', 'p', 'PRIMARY KEY (subscription_id)/true'),
    ('constraint', 'subscription_rider_agreements', 'u', 'UNIQUE (approval_reference)/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((((kind = ''earned''::text) AND (reference IS NULL)) OR ((kind <> ''earned''::text) AND (reference IS NOT NULL))))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK (((kind <> ''reversed''::text) OR (NULLIF(TRIM(BOTH FROM reason), ''''::text) IS NOT NULL)))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((amount_paise > 0))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((kind = ANY (ARRAY[''earned''::text, ''paid''::text, ''reversed''::text])))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((length((actor_id)::text) > 0))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((length((operation_id)::text) >= 8))/true'),
    ('constraint', 'subscription_rider_events', 'f', 'FOREIGN KEY (drop_id) REFERENCES subscription_delivery_logs(id) ON DELETE RESTRICT/true'),
    ('constraint', 'subscription_rider_events', 'f', 'FOREIGN KEY (subscription_id) REFERENCES subscription_rider_agreements(subscription_id) ON DELETE RESTRICT/true'),
    ('constraint', 'subscription_rider_events', 'p', 'PRIMARY KEY (drop_id, operation_id)/true'),
    ('function', 'public', 'guard_subscription_rider_completion', '6828706e6703f06556bff5eb1a21c7e8'),
    ('function', 'public', 'protect_hybrid_delivery_event', '3e416113d9926d4cf02bc7345955f1f5'),
    ('function', 'public', 'protect_hybrid_delivery_execution', 'd92b9a93f2a212bd95b7849f64a797e8'),
    ('function', 'public', 'protect_hybrid_delivery_order', 'e06fbda363bf238f03f3e5cf1b85b6b7'),
    ('function', 'public', 'protect_managed_legacy_chef_payout', '0dd58e1bc1630ee14c65f52979aa5b3d'),
    ('function', 'public', 'protect_order_bill', '58368a03d60b30b13692b87f1d34ba5d'),
    ('function', 'public', 'protect_subscription_rider_history', '7ead076bd20ab3eda6bba6d23597ac95'),
    ('function', 'public', 'reject_hybrid_delivery_policy_revision_changes', 'cc198e15afd43cdab91283de60cecbe3'),
    ('function', 'public', 'reject_hybrid_delivery_truncate', '55cb2cd8a6259d249d1405db4f20e2d1'),
    ('function', 'public', 'require_hybrid_delivery_execution', '6cdb24820c824bb9a82d0da77ad8d67e'),
    ('function', 'public', 'verify_subscription_rider_event', '1bc324d22bde6f1682a7a21121256fe4'),
    ('index', 'checkout_quotes', 'checkout_quotes_expiry_idx', 'CREATE INDEX checkout_quotes_expiry_idx ON public.checkout_quotes USING btree (expires_at)/true'),
    ('index', 'delivery_claim_push_jobs', 'delivery_claim_push_retry', 'CREATE INDEX delivery_claim_push_retry ON public.delivery_claim_push_jobs USING btree (retry_at)/true'),
    ('index', 'delivery_claim_push_receipts', 'delivery_claim_push_receipts_due', 'CREATE INDEX delivery_claim_push_receipts_due ON public.delivery_claim_push_receipts USING btree (project_id, retry_at) WHERE (state = ''pending''::text)/true'),
    ('index', 'delivery_claim_push_receipts', 'delivery_claim_push_receipts_order', 'CREATE INDEX delivery_claim_push_receipts_order ON public.delivery_claim_push_receipts USING btree (order_id)/true'),
    ('index', 'delivery_claim_push_receipts', 'delivery_claim_push_receipts_retention', 'CREATE INDEX delivery_claim_push_receipts_retention ON public.delivery_claim_push_receipts USING btree (project_id, created_at) WHERE (state <> ''pending''::text)/true'),
    ('index', 'delivery_personnel', 'hybrid_rider_coverage_idx', 'CREATE INDEX hybrid_rider_coverage_idx ON public.delivery_personnel USING gin (hybrid_service_pincodes) WHERE is_active/true'),
    ('index', 'hybrid_delivery_events', 'hybrid_delivery_financial_reference_uq', 'CREATE UNIQUE INDEX hybrid_delivery_financial_reference_uq ON public.hybrid_delivery_events USING btree (financial_reference) WHERE (financial_reference IS NOT NULL)/true'),
    ('index', 'hybrid_delivery_events', 'hybrid_delivery_normalized_financial_reference_uq', 'CREATE UNIQUE INDEX hybrid_delivery_normalized_financial_reference_uq ON public.hybrid_delivery_events USING btree (lower(financial_reference)) WHERE (financial_reference IS NOT NULL)/true'),
    ('index', 'hybrid_delivery_events', 'hybrid_delivery_offer_outbox_idx', 'CREATE INDEX hybrid_delivery_offer_outbox_idx ON public.hybrid_delivery_events USING btree (created_at, order_id) WHERE (publish_offer AND (published_at IS NULL))/true'),
    ('index', 'hybrid_delivery_executions', 'hybrid_delivery_due_idx', 'CREATE INDEX hybrid_delivery_due_idx ON public.hybrid_delivery_executions USING btree (deadline_at, order_id) WHERE (deadline_at IS NOT NULL)/true'),
    ('index', 'hybrid_delivery_policy_revisions', 'hybrid_policy_identity_version_uq', 'CREATE UNIQUE INDEX hybrid_policy_identity_version_uq ON public.hybrid_delivery_policy_revisions USING btree (policy_id, version)/true'),
    ('index', 'order_gateway_refunds', 'order_gateway_refunds_order_idx', 'CREATE INDEX order_gateway_refunds_order_idx ON public.order_gateway_refunds USING btree (order_id)/true'),
    ('index', 'payment_receipts', 'payment_receipts_one_confirmation', 'CREATE UNIQUE INDEX payment_receipts_one_confirmation ON public.payment_receipts USING btree (order_id) WHERE (outcome = ''confirmed''::text)/true'),
    ('index', 'payment_receipts', 'payment_receipts_review_queue', 'CREATE INDEX payment_receipts_review_queue ON public.payment_receipts USING btree (outcome, recorded_at)/true'),
    ('index', 'subscription_rider_events', 'subscription_rider_account_history', 'CREATE INDEX subscription_rider_account_history ON public.subscription_rider_events USING btree (rider_id, created_at)/true'),
    ('index', 'subscription_rider_events', 'subscription_rider_agreement_history', 'CREATE INDEX subscription_rider_agreement_history ON public.subscription_rider_events USING btree (subscription_id, drop_id)/true'),
    ('index', 'subscription_rider_events', 'subscription_rider_one_earning', 'CREATE UNIQUE INDEX subscription_rider_one_earning ON public.subscription_rider_events USING btree (drop_id) WHERE (kind = ''earned''::text)/true'),
    ('index', 'subscription_rider_events', 'subscription_rider_reference_uq', 'CREATE UNIQUE INDEX subscription_rider_reference_uq ON public.subscription_rider_events USING btree (lower(reference)) WHERE (reference IS NOT NULL)/true'),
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
    ('table', 'subscription_rider_events', '-', 'r/p'),
    ('trigger', 'hybrid_delivery_events', 'hybrid_delivery_event_immutable', 'CREATE TRIGGER hybrid_delivery_event_immutable BEFORE DELETE OR UPDATE ON public.hybrid_delivery_events FOR EACH ROW EXECUTE FUNCTION protect_hybrid_delivery_event()/true'),
    ('trigger', 'hybrid_delivery_events', 'hybrid_delivery_event_no_truncate', 'CREATE TRIGGER hybrid_delivery_event_no_truncate BEFORE TRUNCATE ON public.hybrid_delivery_events FOR EACH STATEMENT EXECUTE FUNCTION reject_hybrid_delivery_truncate()/true'),
    ('trigger', 'hybrid_delivery_executions', 'hybrid_delivery_execution_immutable', 'CREATE TRIGGER hybrid_delivery_execution_immutable BEFORE DELETE OR UPDATE ON public.hybrid_delivery_executions FOR EACH ROW EXECUTE FUNCTION protect_hybrid_delivery_execution()/true'),
    ('trigger', 'hybrid_delivery_executions', 'hybrid_delivery_execution_no_truncate', 'CREATE TRIGGER hybrid_delivery_execution_no_truncate BEFORE TRUNCATE ON public.hybrid_delivery_executions FOR EACH STATEMENT EXECUTE FUNCTION reject_hybrid_delivery_truncate()/true'),
    ('trigger', 'hybrid_delivery_policy_revisions', 'hybrid_policy_revisions_append_only', 'CREATE TRIGGER hybrid_policy_revisions_append_only BEFORE DELETE OR UPDATE OR TRUNCATE ON public.hybrid_delivery_policy_revisions FOR EACH STATEMENT EXECUTE FUNCTION reject_hybrid_delivery_policy_revision_changes()/true'),
    ('trigger', 'orders', 'hybrid_delivery_enrollment_guard', 'CREATE CONSTRAINT TRIGGER hybrid_delivery_enrollment_guard AFTER INSERT ON public.orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.billing_snapshot -> ''hybridDeliveryVersion''::text) = ''1''::jsonb)) EXECUTE FUNCTION require_hybrid_delivery_execution()/true'),
    ('trigger', 'orders', 'hybrid_delivery_order_guard', 'CREATE TRIGGER hybrid_delivery_order_guard BEFORE DELETE OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION protect_hybrid_delivery_order()/true'),
    ('trigger', 'orders', 'protect_order_bill_trigger', 'CREATE TRIGGER protect_order_bill_trigger BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION protect_order_bill()/true'),
    ('trigger', 'payout_transactions', 'hybrid_delivery_legacy_payout_guard', 'CREATE TRIGGER hybrid_delivery_legacy_payout_guard BEFORE INSERT OR UPDATE ON public.payout_transactions FOR EACH ROW EXECUTE FUNCTION protect_managed_legacy_chef_payout()/true'),
    ('trigger', 'subscription_delivery_logs', 'subscription_rider_completion_guard', 'CREATE TRIGGER subscription_rider_completion_guard BEFORE INSERT OR DELETE OR UPDATE ON public.subscription_delivery_logs FOR EACH ROW EXECUTE FUNCTION guard_subscription_rider_completion()/true'),
    ('trigger', 'subscription_rider_agreements', 'subscription_rider_agreement_immutable', 'CREATE TRIGGER subscription_rider_agreement_immutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.subscription_rider_agreements FOR EACH STATEMENT EXECUTE FUNCTION protect_subscription_rider_history()/true'),
    ('trigger', 'subscription_rider_events', 'subscription_rider_event_guard', 'CREATE TRIGGER subscription_rider_event_guard BEFORE INSERT ON public.subscription_rider_events FOR EACH ROW EXECUTE FUNCTION verify_subscription_rider_event()/true'),
    ('trigger', 'subscription_rider_events', 'subscription_rider_event_immutable', 'CREATE TRIGGER subscription_rider_event_immutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.subscription_rider_events FOR EACH STATEMENT EXECUTE FUNCTION protect_subscription_rider_history()/true')
  ), observed AS (
SELECT 'table' AS kind, r.relname::text AS relation_name, '-'::text AS name, r.relkind::text || '/' || r.relpersistence::text AS definition
  FROM pg_class r WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts')
UNION ALL
SELECT 'column', r.relname, a.attname, format_type(a.atttypid,a.atttypmod) || '/' || a.attnotnull || '/' || COALESCE(pg_get_expr(d.adbin,d.adrelid),'-')
  FROM pg_attribute a JOIN pg_class r ON r.oid=a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
  WHERE r.relnamespace='public'::regnamespace AND a.attnum>0 AND NOT a.attisdropped
    AND (r.relname IN ('checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts') OR (r.relname,a.attname) IN (
    ('orders', 'billing_snapshot'),
    ('orders', 'billing_quote_id'),
    ('orders', 'billing_idempotency_key'),
    ('orders', 'billing_request_hash'),
    ('payment_settings', 'platform_fee_waiver_threshold'),
    ('delivery_personnel', 'hybrid_service_pincodes'),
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
    ))
UNION ALL
SELECT 'constraint', r.relname,
    CASE WHEN c.conname IN ('hybrid_delivery_event_operation_uq','hybrid_rider_coverage_chk') THEN c.conname::text ELSE c.contype::text END,
    pg_get_constraintdef(c.oid) || '/' || c.convalidated
  FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid WHERE r.relnamespace='public'::regnamespace
    AND (r.relname IN ('checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts') OR (r.relname='delivery_personnel' AND c.conname='hybrid_rider_coverage_chk'))
UNION ALL
SELECT 'index', r.relname, x.relname, pg_get_indexdef(x.oid) || '/' || (i.indisready AND i.indisvalid AND i.indislive)
  FROM pg_index i JOIN pg_class r ON r.oid=i.indrelid JOIN pg_class x ON x.oid=i.indexrelid
  WHERE r.relnamespace='public'::regnamespace AND x.relname IN ('checkout_quotes_expiry_idx', 'payment_receipts_one_confirmation', 'payment_receipts_review_queue', 'order_gateway_refunds_order_idx', 'hybrid_policy_identity_version_uq', 'hybrid_rider_coverage_idx', 'hybrid_delivery_due_idx', 'hybrid_delivery_financial_reference_uq', 'hybrid_delivery_offer_outbox_idx', 'delivery_claim_push_retry', 'subscription_rider_one_earning', 'subscription_rider_reference_uq', 'subscription_rider_account_history', 'subscription_rider_agreement_history', 'hybrid_delivery_normalized_financial_reference_uq', 'delivery_claim_push_receipts_due', 'delivery_claim_push_receipts_retention', 'delivery_claim_push_receipts_order')
UNION ALL
SELECT 'function', 'public', p.proname, md5(regexp_replace(btrim(pg_get_functiondef(p.oid)), '[[:space:]]+', ' ', 'g'))
  FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.pronargs=0 AND p.prokind='f'
    AND p.proname IN ('protect_order_bill', 'reject_hybrid_delivery_policy_revision_changes', 'protect_hybrid_delivery_execution', 'protect_hybrid_delivery_event', 'reject_hybrid_delivery_truncate', 'protect_hybrid_delivery_order', 'require_hybrid_delivery_execution', 'protect_managed_legacy_chef_payout', 'protect_subscription_rider_history', 'guard_subscription_rider_completion', 'verify_subscription_rider_event')
UNION ALL
SELECT 'trigger', r.relname, t.tgname, pg_get_triggerdef(t.oid) || '/' || (t.tgenabled IN ('O','A'))
  FROM pg_trigger t JOIN pg_class r ON r.oid=t.tgrelid WHERE r.relnamespace='public'::regnamespace AND NOT t.tgisinternal
    AND (r.relname,t.tgname) IN (
    ('orders', 'protect_order_bill_trigger'),
    ('hybrid_delivery_policy_revisions', 'hybrid_policy_revisions_append_only'),
    ('hybrid_delivery_executions', 'hybrid_delivery_execution_immutable'),
    ('hybrid_delivery_events', 'hybrid_delivery_event_immutable'),
    ('hybrid_delivery_executions', 'hybrid_delivery_execution_no_truncate'),
    ('hybrid_delivery_events', 'hybrid_delivery_event_no_truncate'),
    ('orders', 'hybrid_delivery_order_guard'),
    ('orders', 'hybrid_delivery_enrollment_guard'),
    ('payout_transactions', 'hybrid_delivery_legacy_payout_guard'),
    ('subscription_rider_agreements', 'subscription_rider_agreement_immutable'),
    ('subscription_rider_events', 'subscription_rider_event_immutable'),
    ('subscription_delivery_logs', 'subscription_rider_completion_guard'),
    ('subscription_rider_events', 'subscription_rider_event_guard')
    )
  ) SELECT string_agg(format('%s %s.%s',e.kind,e.relation_name,e.name), ', ' ORDER BY e.kind,e.relation_name,e.name) INTO drift
    FROM expected e WHERE NOT EXISTS (
      SELECT 1 FROM observed o WHERE (o.kind,o.relation_name,o.name)=(e.kind,e.relation_name,e.name)
        AND (o.definition=e.definition OR (e.kind='column' AND (e.relation_name,e.name) IN (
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
        ) AND split_part(o.definition,'/',1)='numeric(14,2)'))
    );
  IF drift IS NOT NULL THEN RAISE EXCEPTION 'Migration catalog is missing or incompatible: %', drift; END IF;
  IF EXISTS (SELECT 1 FROM (VALUES ('billing_quote_id','orders_billing_quote_unique'), ('billing_idempotency_key','orders_billing_idempotency_unique')) k(column_name,index_name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid
      WHERE a.attname=k.column_name AND i.indrelid='public.orders'::regclass AND i.indnkeyatts=1 AND i.indnatts=1
      AND i.indkey[0]=a.attnum AND i.indisunique AND i.indimmediate AND i.indisvalid AND i.indisready AND i.indislive
      AND NOT i.indnullsnotdistinct AND i.indpred IS NULL AND i.indexprs IS NULL
      AND i.indcollation[0]=a.attcollation AND EXISTS (SELECT 1 FROM pg_opclass op WHERE op.oid=i.indclass[0] AND op.opcdefault))
  ) THEN RAISE EXCEPTION 'Missing valid, immediate unique order quote/idempotency key'; END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class r ON r.oid=a.attrelid
    WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts')
      AND a.attnum>0 AND NOT a.attisdropped AND a.attnotnull AND NOT a.atthasdef AND a.attidentity=''
      AND (r.relname,a.attname) NOT IN (
    ('checkout_quotes', 'created_at'),
    ('checkout_quotes', 'data'),
    ('checkout_quotes', 'expires_at'),
    ('checkout_quotes', 'id'),
    ('checkout_quotes', 'input_hash'),
    ('checkout_quotes', 'owner'),
    ('delivery_claim_push_jobs', 'attempts'),
    ('delivery_claim_push_jobs', 'expires_at'),
    ('delivery_claim_push_jobs', 'order_id'),
    ('delivery_claim_push_jobs', 'retry_at'),
    ('delivery_claim_push_jobs', 'rider_id'),
    ('delivery_claim_push_jobs', 'token'),
    ('delivery_claim_push_receipts', 'attempts'),
    ('delivery_claim_push_receipts', 'created_at'),
    ('delivery_claim_push_receipts', 'error_code'),
    ('delivery_claim_push_receipts', 'offer_id'),
    ('delivery_claim_push_receipts', 'order_id'),
    ('delivery_claim_push_receipts', 'project_id'),
    ('delivery_claim_push_receipts', 'registration_hash'),
    ('delivery_claim_push_receipts', 'retry_at'),
    ('delivery_claim_push_receipts', 'state'),
    ('delivery_claim_push_receipts', 'ticket_id'),
    ('delivery_claim_push_receipts', 'token_hash'),
    ('delivery_push_devices', 'active_until'),
    ('delivery_push_devices', 'project_id'),
    ('delivery_push_devices', 'revoke_hash'),
    ('delivery_push_devices', 'rider_id'),
    ('delivery_push_devices', 'token'),
    ('hybrid_delivery_events', 'actor'),
    ('hybrid_delivery_events', 'command'),
    ('hybrid_delivery_events', 'created_at'),
    ('hybrid_delivery_events', 'financial_reference'),
    ('hybrid_delivery_events', 'fingerprint'),
    ('hybrid_delivery_events', 'operation_id'),
    ('hybrid_delivery_events', 'order_id'),
    ('hybrid_delivery_events', 'publish_offer'),
    ('hybrid_delivery_events', 'published_at'),
    ('hybrid_delivery_events', 'revision'),
    ('hybrid_delivery_events', 'state_after'),
    ('hybrid_delivery_executions', 'created_at'),
    ('hybrid_delivery_executions', 'deadline_at'),
    ('hybrid_delivery_executions', 'order_id'),
    ('hybrid_delivery_executions', 'revision'),
    ('hybrid_delivery_executions', 'snapshot'),
    ('hybrid_delivery_executions', 'state'),
    ('hybrid_delivery_policy_revisions', 'approved_by'),
    ('hybrid_delivery_policy_revisions', 'config'),
    ('hybrid_delivery_policy_revisions', 'created_at'),
    ('hybrid_delivery_policy_revisions', 'effective_at'),
    ('hybrid_delivery_policy_revisions', 'kind'),
    ('hybrid_delivery_policy_revisions', 'policy_id'),
    ('hybrid_delivery_policy_revisions', 'policy_key'),
    ('hybrid_delivery_policy_revisions', 'policy_references'),
    ('hybrid_delivery_policy_revisions', 'reason'),
    ('hybrid_delivery_policy_revisions', 'status'),
    ('hybrid_delivery_policy_revisions', 'updated_by'),
    ('hybrid_delivery_policy_revisions', 'version'),
    ('order_gateway_attempts', 'amount_paise'),
    ('order_gateway_attempts', 'created_at'),
    ('order_gateway_attempts', 'expires_at'),
    ('order_gateway_attempts', 'last_event_at'),
    ('order_gateway_attempts', 'last_payment_state'),
    ('order_gateway_attempts', 'merchant_order_id'),
    ('order_gateway_attempts', 'order_id'),
    ('order_gateway_attempts', 'payment_session_id'),
    ('order_gateway_attempts', 'provider'),
    ('order_gateway_attempts', 'provider_order_id'),
    ('order_gateway_attempts', 'request_key'),
    ('order_gateway_refunds', 'amount_paise'),
    ('order_gateway_refunds', 'created_at'),
    ('order_gateway_refunds', 'order_id'),
    ('order_gateway_refunds', 'provider_refund_id'),
    ('order_gateway_refunds', 'refund_id'),
    ('order_gateway_refunds', 'state'),
    ('payment_receipts', 'amount_paise'),
    ('payment_receipts', 'currency'),
    ('payment_receipts', 'order_id'),
    ('payment_receipts', 'outcome'),
    ('payment_receipts', 'provider'),
    ('payment_receipts', 'reason'),
    ('payment_receipts', 'recorded_at'),
    ('payment_receipts', 'resolved_at'),
    ('payment_receipts', 'settled_at'),
    ('payment_receipts', 'transaction_id'),
    ('payment_receipts', 'verified_by'),
    ('subscription_rider_agreements', 'approval_reference'),
    ('subscription_rider_agreements', 'approved_by'),
    ('subscription_rider_agreements', 'created_at'),
    ('subscription_rider_agreements', 'effective_date'),
    ('subscription_rider_agreements', 'funded_drops'),
    ('subscription_rider_agreements', 'funding_paise'),
    ('subscription_rider_agreements', 'payout_paise'),
    ('subscription_rider_agreements', 'plan_paid_paise'),
    ('subscription_rider_agreements', 'subscription_id'),
    ('subscription_rider_events', 'actor_id'),
    ('subscription_rider_events', 'amount_paise'),
    ('subscription_rider_events', 'created_at'),
    ('subscription_rider_events', 'drop_id'),
    ('subscription_rider_events', 'kind'),
    ('subscription_rider_events', 'operation_id'),
    ('subscription_rider_events', 'reason'),
    ('subscription_rider_events', 'reference'),
    ('subscription_rider_events', 'rider_id'),
    ('subscription_rider_events', 'subscription_id')
      )
  ) THEN RAISE EXCEPTION 'A package table has an unexpected required column without a default'; END IF;
END;
$catalog_validation$;

-- Any rows printed here are reconciliation blockers. There are no repair writes in this package.
WITH refund_components AS (
  SELECT order_id, financial_reference,
    CASE WHEN jsonb_typeof(command->'amountPaise')='number' THEN (command->>'amountPaise')::numeric END AS delivery_paise,
    CASE WHEN NOT (command ? 'foodRefundPaise') THEN 0::numeric
         WHEN jsonb_typeof(command->'foodRefundPaise')='number' THEN (command->>'foodRefundPaise')::numeric END AS food_paise
  FROM public.hybrid_delivery_events WHERE command->>'type'='record_refund'
), refund_totals AS (
  SELECT order_id,sum(delivery_paise) AS delivery_paise,sum(food_paise) AS food_paise,
    bool_or(COALESCE(financial_reference LIKE 'record_refund:gateway:%',false)) AS gateway,
    bool_or(COALESCE(financial_reference LIKE 'record_refund:merchant:%',false)) AS merchant,
    bool_or(delivery_paise IS NULL OR food_paise IS NULL OR delivery_paise<0 OR food_paise<0
      OR delivery_paise<>trunc(delivery_paise) OR food_paise<>trunc(food_paise)) AS malformed
  FROM refund_components GROUP BY order_id
), issues AS (
  SELECT 'managed order missing/mismatched execution or quote' AS issue, count(*) AS violations
  FROM public.orders o LEFT JOIN public.hybrid_delivery_executions e ON e.order_id=o.id
  LEFT JOIN public.checkout_quotes q ON q.id=o.billing_quote_id
  WHERE o.billing_snapshot->'hybridDeliveryVersion'='1'::jsonb AND (
    e.order_id IS NULL OR q.id IS NULL OR e.snapshot->>'chefId' IS DISTINCT FROM o.chef_id
    OR e.snapshot->>'quoteId' IS DISTINCT FROM o.billing_quote_id
    OR (e.snapshot->'customerFeePaise') IS DISTINCT FROM to_jsonb(o.delivery_fee*100)
    OR (e.snapshot->'customerPayablePaise') IS DISTINCT FROM to_jsonb(o.total*100))
  UNION ALL
  SELECT 'execution without managed marker', count(*) FROM public.hybrid_delivery_executions e
  JOIN public.orders o ON o.id=e.order_id WHERE o.billing_snapshot->'hybridDeliveryVersion' IS DISTINCT FROM '1'::jsonb
  UNION ALL
  SELECT 'execution/event revision disagreement', count(*) FROM public.hybrid_delivery_executions e
  LEFT JOIN (SELECT order_id,count(*) AS event_count,max(revision) AS last_revision FROM public.hybrid_delivery_events GROUP BY order_id) h USING (order_id)
  WHERE e.revision<>COALESCE(h.last_revision,0) OR e.revision<>COALESCE(h.event_count,0)
  UNION ALL
  SELECT 'managed order has a legacy vendor payout', count(*) FROM public.payout_transactions p
  JOIN public.orders o ON o.id=p.order_id WHERE o.billing_snapshot->'hybridDeliveryVersion'='1'::jsonb
  UNION ALL
  SELECT 'policy revision history has gaps or changing ID', count(*) FROM (
    SELECT kind,policy_key FROM public.hybrid_delivery_policy_revisions GROUP BY kind,policy_key
    HAVING max(version)<>count(*) OR count(DISTINCT policy_id)<>1
  ) p
  UNION ALL
  SELECT 'covered rider entries disagree with delivered drop or earned liability', count(*) FROM (
    SELECT e.drop_id FROM public.subscription_rider_events e JOIN public.subscription_delivery_logs d ON d.id=e.drop_id
    JOIN public.subscription_rider_agreements a ON a.subscription_id=e.subscription_id
    GROUP BY e.drop_id
    HAVING count(*) FILTER (WHERE e.kind='earned')<>1
      OR NOT bool_and(d.status='delivered' AND d.subscription_id=a.subscription_id
        AND d.delivery_person_id IS NOT DISTINCT FROM e.rider_id AND d.date::date>=a.effective_date
        AND (e.kind<>'earned' OR e.amount_paise=a.payout_paise))
      OR COALESCE(sum(e.amount_paise) FILTER (WHERE e.kind='reversed'),0) > max(a.payout_paise)
      OR COALESCE(sum(e.amount_paise) FILTER (WHERE e.kind='paid'),0) > max(a.payout_paise)
  ) e
  UNION ALL
  SELECT 'covered Rider funding cap exceeded', count(*) FROM (
    SELECT a.subscription_id FROM public.subscription_rider_agreements a
    LEFT JOIN public.subscription_rider_events e ON e.subscription_id=a.subscription_id AND e.kind='earned'
    GROUP BY a.subscription_id,a.funded_drops,a.funding_paise
    HAVING count(e.drop_id)>a.funded_drops OR COALESCE(sum(e.amount_paise),0)>a.funding_paise
  ) a
  UNION ALL
  SELECT 'covered Delivered drop lacks a Rider earning', count(*)
  FROM public.subscription_delivery_logs d JOIN public.subscription_rider_agreements a ON a.subscription_id=d.subscription_id
  WHERE d.status='delivered' AND d.date::date>=a.effective_date AND NOT EXISTS (
    SELECT 1 FROM public.subscription_rider_events e WHERE e.drop_id=d.id AND e.kind='earned'
  )
  UNION ALL
  SELECT 'external reference reused across order and subscription lanes', count(*) FROM public.subscription_rider_events s
  JOIN public.hybrid_delivery_events e ON lower(e.financial_reference)=
    CASE s.kind WHEN 'paid' THEN 'record_paid:'||lower(s.reference) WHEN 'reversed' THEN 'record_refund:'||lower(s.reference) END
  UNION ALL
  SELECT 'gateway refund reservation exceeds verified capture', count(*) FROM (
    SELECT g.order_id FROM public.order_gateway_refunds g
    LEFT JOIN public.payment_receipts p ON p.order_id=g.order_id AND p.outcome='confirmed'
    WHERE g.state IN ('created','pending','success')
    GROUP BY g.order_id HAVING max(p.amount_paise) IS NULL OR sum(g.amount_paise)>max(p.amount_paise)
  ) g
  UNION ALL
  SELECT 'managed refund allocation or saved tender needs reconciliation', count(*)
  FROM refund_totals r JOIN public.hybrid_delivery_executions e USING (order_id) JOIN public.orders o ON o.id=r.order_id
  CROSS JOIN LATERAL (SELECT
    CASE WHEN jsonb_typeof(o.billing_snapshot#>'{bill,payablePaise}')='number'
      THEN (o.billing_snapshot#>>'{bill,payablePaise}')::numeric END AS external_paise,
    CASE WHEN jsonb_typeof(o.billing_snapshot#>'{bill,walletCreditPaise}')='number'
      THEN (o.billing_snapshot#>>'{bill,walletCreditPaise}')::numeric END AS wallet_paise
  ) tender
  WHERE r.malformed OR (r.gateway AND r.merchant)
     OR to_jsonb(r.delivery_paise) IS DISTINCT FROM e.state->'refundedDeliveryPaise'
     OR to_jsonb(r.food_paise) IS DISTINCT FROM COALESCE(e.state->'refundedFoodPaise','0'::jsonb)
     OR r.delivery_paise>o.delivery_fee*100
     OR (r.food_paise>0 AND (tender.external_paise IS NULL OR tender.wallet_paise IS NULL))
     OR (r.delivery_paise+r.food_paise>0 AND r.delivery_paise+r.food_paise>
       tender.external_paise + CASE WHEN r.gateway THEN 0 ELSE tender.wallet_paise END)
  UNION ALL
  SELECT 'subscription settlement table grants access to PUBLIC', count(*) FROM pg_class r
  CROSS JOIN LATERAL aclexplode(COALESCE(r.relacl,acldefault('r',r.relowner))) a
  WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('subscription_rider_events','subscription_rider_agreements') AND a.grantee=0
)
SELECT issue,violations FROM issues WHERE violations<>0 ORDER BY issue;

SELECT 'Expected indexes, constraints and triggers verified' AS catalog_result;
ROLLBACK;
