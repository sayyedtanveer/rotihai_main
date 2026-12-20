-- Owner-run only. Requires onboarding and retention migrations 02, 03 and 13.
BEGIN;
SET LOCAL lock_timeout = '3s';
CREATE TABLE public.rh_document_objects (
  object_key text PRIMARY KEY CHECK (object_key ~ '^evidence/[0-9a-f-]{36}$'),
  provider text NOT NULL DEFAULT 'r2' CHECK(provider='r2'),
  document_id uuid UNIQUE REFERENCES public.business_onboarding_evidence(id),
  -- Pending reservations use a separate connection while the case is locked.
  -- Only linked objects reference evidence, which already references its case.
  case_id uuid NOT NULL,
  requirement text NOT NULL, revision integer NOT NULL CHECK (revision>0),
  audience text NOT NULL CHECK(audience IN ('partner','rider')),
  original_size integer NOT NULL CHECK(original_size BETWEEN 1 AND 5242880),
  stored_size integer NOT NULL CHECK(stored_size BETWEEN 1 AND original_size),
  compression_percent numeric GENERATED ALWAYS AS (round(100.0*(original_size-stored_size)/original_size,2)) STORED,
  original_mime text NOT NULL, stored_mime text NOT NULL,
  original_hash text NOT NULL CHECK(original_hash ~ '^[a-f0-9]{64}$'),
  stored_hash text NOT NULL CHECK(stored_hash ~ '^[a-f0-9]{64}$'),
  cipher_hash text NOT NULL CHECK(cipher_hash ~ '^[a-f0-9]{64}$'),
  optimization text NOT NULL, uploaded_by text NOT NULL, expires_on date,
  created_at timestamptz NOT NULL DEFAULT now(), uploaded_at timestamptz, deleted_at timestamptz,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','linked','purge','deleted')),
  CHECK(state IN ('pending','deleted') OR document_id IS NOT NULL)
);
ALTER TABLE public.rh_document_objects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rh_document_objects FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON public.rh_document_objects FROM anon; END IF;
  IF EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON public.rh_document_objects FROM authenticated; END IF;
END $$;
CREATE UNIQUE INDEX rh_docs_scoped_digest ON public.rh_document_objects(case_id,requirement,original_hash) WHERE state='linked';
CREATE INDEX rh_docs_cleanup ON public.rh_document_objects(state,created_at) WHERE state IN ('pending','purge');
-- Reviews and rejection reasons remain in business_onboarding_reviews and the encrypted review_note event.
-- Metadata only. Prior revisions are archived by the existing append-only submissions model.
CREATE FUNCTION public.rh_queue_document_removal() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF OLD.sealed_data->>'provider'='r2' AND NEW.state='deleted' THEN
    IF current_setting('rotihai.retention',true) IS DISTINCT FROM 'approved'
      OR EXISTS(SELECT FROM public.business_onboarding_acceptances WHERE case_id=OLD.case_id)
      OR EXISTS(SELECT FROM public.business_onboarding_retention_holds WHERE case_id=OLD.case_id)
      OR NOT EXISTS(SELECT FROM public.business_onboarding_cases WHERE id=OLD.case_id AND state='rejected' AND approval_state='pending')
      THEN RAISE EXCEPTION 'Protected document'; END IF;
    UPDATE public.rh_document_objects SET state='purge' WHERE document_id=OLD.id AND state='linked';
    IF NOT FOUND THEN RAISE EXCEPTION 'Missing private document reference'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rh_document_retention BEFORE UPDATE OF state ON public.business_onboarding_evidence
FOR EACH ROW EXECUTE FUNCTION public.rh_queue_document_removal();
COMMIT;
