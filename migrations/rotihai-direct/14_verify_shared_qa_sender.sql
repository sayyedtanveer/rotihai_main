SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'
  AND indexname IN ('wa_nonshared_phone','wa_one_pilot');
SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.wa_qa_tester_routes');
SELECT count(*) AS invalid_routes FROM public.wa_qa_tester_routes r
  JOIN public.wa_connections c ON c.id = r.connection_id
  WHERE c.environment <> 'qa' OR c.provider <> 'meta_qa' OR NOT c.shared_qa;
