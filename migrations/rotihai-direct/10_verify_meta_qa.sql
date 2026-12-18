SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
WHERE conrelid='public.wa_connections'::regclass ORDER BY conname;
SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='wa_connections';
SELECT environment,provider,status,count(*) FROM public.wa_connections GROUP BY 1,2,3;
SELECT count(*) AS invalid_routes FROM public.wa_connections WHERE provider='meta_qa'
  AND (environment<>'qa' OR chef_id NOT LIKE 'RH-DIRECT-TEST-%' OR
       (status='active' AND (approved_at IS NULL OR revoked_at IS NOT NULL OR journey_config IS NULL)));
