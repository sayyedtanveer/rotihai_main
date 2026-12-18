BEGIN READ ONLY;
SELECT current_database(),inet_server_addr(),inet_server_port(),environment,enabled FROM public.wa_settings;
SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema='public'
 AND table_name IN ('wa_connections','wa_inbox_events','wa_conversations','wa_outbox')
 AND column_name IN ('journey_config','journey_revision','sealed_input','journey_state','sealed_session','cart_units',
 'cart_revision','cart_until','assigned_partner','last_problem','quote_ref','quote_until','sealed_reply','reply_revision')
 ORDER BY 1,2;
SELECT conname,pg_get_constraintdef(oid),convalidated FROM pg_constraint
 WHERE conrelid='public.wa_conversations'::regclass;
SELECT indexname FROM pg_indexes WHERE schemaname='public'
 AND indexname IN ('wa_journey_activity','wa_cart_deadline','wa_assignee','wa_direct_quote');
SELECT count(*) FILTER(WHERE journey_config IS NOT NULL) AS configured FROM public.wa_connections;
ROLLBACK;
