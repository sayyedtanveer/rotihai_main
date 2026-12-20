-- Only before first reservation. Otherwise disable new writes and retain reader, ledger and keys.
BEGIN;
LOCK TABLE public.rh_document_objects IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS(SELECT FROM public.rh_document_objects) OR EXISTS(SELECT FROM public.business_onboarding_evidence WHERE sealed_data->>'provider'='r2')
THEN RAISE EXCEPTION 'Preserve R2 history and use application rollback'; END IF; END $$;
DROP TRIGGER rh_document_retention ON public.business_onboarding_evidence;
DROP FUNCTION public.rh_queue_document_removal();
DROP TABLE public.rh_document_objects;
COMMIT;
