BEGIN;
ALTER TABLE public.delivery_personnel ADD COLUMN onboarding_required boolean NOT NULL DEFAULT false;
ALTER TABLE public.delivery_personnel ALTER COLUMN onboarding_required SET DEFAULT true;
ALTER TABLE public.delivery_personnel ALTER COLUMN is_active SET DEFAULT false;

CREATE FUNCTION public.guard_business_subject_activation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ready boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.onboarding_required AND NOT NEW.onboarding_required THEN
    RAISE EXCEPTION 'Managed onboarding cannot be removed' USING ERRCODE='23514';
  END IF;
  IF NOT NEW.onboarding_required OR NOT NEW.is_active THEN RETURN NEW; END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.business_onboarding_cases
    WHERE approval_state = 'active' AND
      ((TG_TABLE_NAME = 'chefs' AND chef_id = NEW.id) OR
       (TG_TABLE_NAME = 'delivery_personnel' AND rider_id = NEW.id))
  ) INTO ready;
  IF NOT ready THEN
    RAISE EXCEPTION 'Onboarding approval is required before activation' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_chef_guard_activation BEFORE INSERT OR UPDATE OF is_active,onboarding_required
  ON public.chefs FOR EACH ROW EXECUTE FUNCTION public.guard_business_subject_activation();
CREATE TRIGGER business_rider_guard_activation BEFORE INSERT OR UPDATE OF is_active,onboarding_required
  ON public.delivery_personnel FOR EACH ROW EXECUTE FUNCTION public.guard_business_subject_activation();

CREATE FUNCTION public.guard_business_job_dispatch() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target text;
DECLARE allowed boolean;
BEGIN
  IF TG_TABLE_NAME = 'orders' THEN
    IF TG_OP = 'INSERT' OR OLD.assigned_to IS DISTINCT FROM NEW.assigned_to THEN
      target := NEW.assigned_to;
    END IF;
    IF NEW.status::text = 'accepted_by_chef' AND
       (TG_OP = 'INSERT' OR OLD.status::text IN ('pending','confirmed')) THEN
      PERFORM 1 FROM public.chefs WHERE id = NEW.chef_id AND is_active FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'The kitchen is not eligible to accept orders' USING ERRCODE='23514';
      END IF;
    END IF;
  ELSE
    IF TG_OP = 'INSERT' OR OLD.delivery_person_id IS DISTINCT FROM NEW.delivery_person_id THEN
      target := NEW.delivery_person_id;
    END IF;
  END IF;
  IF target IS NOT NULL THEN
    SELECT is_active INTO allowed FROM public.delivery_personnel WHERE id = target FOR SHARE;
    IF allowed IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'The Rider is not eligible for new work' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_guard_order_dispatch BEFORE INSERT OR UPDATE OF assigned_to,status
  ON public.orders FOR EACH ROW EXECUTE FUNCTION public.guard_business_job_dispatch();
CREATE TRIGGER business_guard_subscription_dispatch BEFORE INSERT OR UPDATE OF delivery_person_id
  ON public.subscription_delivery_logs FOR EACH ROW EXECUTE FUNCTION public.guard_business_job_dispatch();
COMMIT;
