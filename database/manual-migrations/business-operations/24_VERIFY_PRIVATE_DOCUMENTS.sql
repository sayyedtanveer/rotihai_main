SELECT relrowsecurity AS rls_enabled FROM pg_class WHERE oid='public.rh_document_objects'::regclass;
SELECT tgname,tgenabled FROM pg_trigger WHERE tgrelid='public.business_onboarding_evidence'::regclass AND tgname='rh_document_retention';
SELECT state,count(*) FROM public.rh_document_objects GROUP BY state;
SELECT count(*) AS broken_links FROM public.rh_document_objects o LEFT JOIN public.business_onboarding_evidence e ON o.document_id=e.id
WHERE o.state='linked' AND (e.id IS NULL OR (e.case_id,e.requirement,e.revision,e.content_digest,e.sealed_data->>'key')
 IS DISTINCT FROM (o.case_id,o.requirement,o.revision,o.stored_hash,o.object_key));
