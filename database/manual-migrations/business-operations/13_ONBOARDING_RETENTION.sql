BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE public.business_operations_permissions DROP CONSTRAINT business_operations_permissions_permission_check;
ALTER TABLE public.business_operations_permissions ADD CONSTRAINT business_operations_permissions_permission_check
  CHECK (permission IN ('invite','scan','read_evidence','review','approve','retention'));

ALTER TABLE public.business_onboarding_submissions ALTER COLUMN sealed_data DROP NOT NULL;
ALTER TABLE public.business_onboarding_submissions ADD COLUMN purged_at timestamptz;
ALTER TABLE public.business_onboarding_submissions ADD CONSTRAINT business_onboarding_submission_purge_state
  CHECK ((sealed_data IS NULL)=(purged_at IS NOT NULL));
CREATE TABLE public.business_onboarding_retention_holds (
  case_id uuid PRIMARY KEY REFERENCES public.business_onboarding_cases(id),
  reference text NOT NULL CHECK (length(btrim(reference))>=6),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.business_onboarding_retention_holds FROM PUBLIC;
CREATE FUNCTION public.lock_business_retention_case() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM public.business_onboarding_cases WHERE id=NEW.case_id FOR UPDATE;
  RETURN NEW;
END $$;
CREATE TRIGGER business_retention_case_lock BEFORE INSERT ON public.business_onboarding_retention_holds
  FOR EACH ROW EXECUTE FUNCTION public.lock_business_retention_case();

CREATE FUNCTION public.guard_business_submission_retention() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    PERFORM 1 FROM public.business_onboarding_cases WHERE id=OLD.case_id FOR UPDATE;
  END IF;
  IF TG_OP='UPDATE' AND OLD.purged_at IS NULL AND NEW.purged_at IS NOT NULL AND NEW.sealed_data IS NULL
    AND (to_jsonb(OLD)-'purged_at'-'sealed_data') = (to_jsonb(NEW)-'purged_at'-'sealed_data')
    AND EXISTS (SELECT 1 FROM public.business_onboarding_cases c WHERE c.id=OLD.case_id
      AND c.state='rejected' AND c.approval_state='pending')
    AND NOT EXISTS (SELECT 1 FROM public.business_onboarding_retention_holds h WHERE h.case_id=OLD.case_id) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Application submission history can only be purged under its approved retention policy' USING ERRCODE='23514';
END $$;
DROP TRIGGER business_submissions_immutable ON public.business_onboarding_submissions;
CREATE TRIGGER business_submissions_immutable BEFORE UPDATE OR DELETE ON public.business_onboarding_submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_submission_retention();
COMMIT;
