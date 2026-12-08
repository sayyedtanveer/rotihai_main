BEGIN;
SET LOCAL lock_timeout = '5s';

-- Only the local authenticated QA workflow can enroll a case.
-- This immutable marker never constitutes regulatory approval.
CREATE TABLE public.business_onboarding_local_qa (
  case_id uuid PRIMARY KEY REFERENCES public.business_onboarding_cases(id),
  enrolled_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
REVOKE ALL ON public.business_onboarding_local_qa FROM PUBLIC;

CREATE TRIGGER business_local_qa_enrollment_immutable
BEFORE UPDATE OR DELETE ON public.business_onboarding_local_qa
FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();

CREATE FUNCTION public.guard_business_local_qa_eligibility() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'business_onboarding_cases' THEN
    IF EXISTS (SELECT 1 FROM public.business_onboarding_local_qa q WHERE q.case_id=OLD.id)
      AND (NEW.approval_state IN ('approved','active')
        OR ROW(NEW.chef_id, NEW.rider_id) IS DISTINCT FROM ROW(OLD.chef_id, OLD.rider_id)) THEN
      RAISE EXCEPTION 'Local QA cases cannot receive production approval or change applicant' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.business_onboarding_cases c
    JOIN public.business_onboarding_local_qa q ON q.case_id=c.id
    WHERE (TG_TABLE_NAME='chefs' AND c.chef_id=NEW.id)
       OR (TG_TABLE_NAME='delivery_personnel' AND c.rider_id=NEW.id)
  ) THEN
    IF NEW.is_active IS TRUE THEN
      RAISE EXCEPTION 'Local QA accounts cannot become operational' USING ERRCODE='23514';
    END IF;
    IF TG_TABLE_NAME = 'delivery_personnel' THEN
      IF NEW.status IS DISTINCT FROM 'offline' THEN
        RAISE EXCEPTION 'Local QA Riders must remain offline' USING ERRCODE='23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER business_local_qa_case_guard
BEFORE UPDATE OF approval_state, chef_id, rider_id ON public.business_onboarding_cases
FOR EACH ROW EXECUTE FUNCTION public.guard_business_local_qa_eligibility();

CREATE TRIGGER business_local_qa_partner_guard
BEFORE UPDATE OF is_active ON public.chefs
FOR EACH ROW EXECUTE FUNCTION public.guard_business_local_qa_eligibility();

CREATE TRIGGER business_local_qa_rider_guard
BEFORE UPDATE OF is_active, status ON public.delivery_personnel
FOR EACH ROW EXECUTE FUNCTION public.guard_business_local_qa_eligibility();

COMMIT;
