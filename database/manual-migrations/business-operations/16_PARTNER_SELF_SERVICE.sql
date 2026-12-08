BEGIN;

-- Preflight. Check for existing duplicate contact numbers before opening registration.
DO $$
BEGIN
  IF to_regclass('public.business_onboarding_cases') IS NULL OR NOT EXISTS (
    SELECT FROM pg_trigger WHERE tgname='business_chef_guard_activation'
      AND tgrelid='public.chefs'::regclass AND tgenabled <> 'D'
  ) THEN
    RAISE EXCEPTION 'Install and verify the O1 activation schema first';
  END IF;
END
$$;

ALTER TABLE public.products
  ADD COLUMN partner_catalog_state text NOT NULL DEFAULT 'published'
    CHECK (partner_catalog_state IN ('private','published')),
  ADD COLUMN partner_catalog_revision integer NOT NULL DEFAULT 0 CHECK (partner_catalog_revision >= 0),
  ADD COLUMN partner_preparation_minutes integer CHECK (partner_preparation_minutes BETWEEN 1 AND 1440),
  ADD COLUMN partner_catalog_pending jsonb,
  ADD CONSTRAINT partner_catalog_pending_record CHECK (
    partner_catalog_pending IS NULL OR jsonb_typeof(partner_catalog_pending) = 'object'
  );

CREATE INDEX partner_review_products ON public.products(chef_id, id) WHERE partner_catalog_pending IS NOT NULL;

UPDATE public.chefs chef SET onboarding_required=true
WHERE NOT chef.is_active AND NOT chef.onboarding_required
  AND EXISTS (SELECT 1 FROM public.business_onboarding_cases c WHERE c.chef_id=chef.id AND c.state<>'rejected');

-- Preserve previously recorded orders. New order admission locks a managed kitchen's state.
CREATE FUNCTION public.guard_managed_kitchen_order_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE managed boolean;
DECLARE active boolean;
BEGIN
  SELECT onboarding_required,is_active INTO managed,active FROM public.chefs
    WHERE id=NEW.chef_id FOR SHARE;
  IF managed IS TRUE AND active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'The kitchen is not eligible for new orders' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER partner_managed_kitchen_order_guard BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_managed_kitchen_order_insert();

CREATE FUNCTION public.guard_partner_pickup_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.onboarding_required AND
     ROW(OLD.address,OLD.address_building,OLD.address_street,OLD.address_area,OLD.address_city,
         OLD.address_pincode,OLD.latitude,OLD.longitude)
       IS DISTINCT FROM
     ROW(NEW.address,NEW.address_building,NEW.address_street,NEW.address_area,NEW.address_city,
         NEW.address_pincode,NEW.latitude,NEW.longitude) AND EXISTS (
       SELECT 1 FROM public.business_onboarding_cases c
       JOIN public.business_onboarding_reviews r ON r.case_id=c.id
       WHERE c.chef_id=OLD.id AND c.approval_state='active'
         AND r.requirement='verified_mobile' AND r.reviewer_id='partner_phone_otp'
     ) THEN
    RAISE EXCEPTION 'Suspend and re-review onboarding before changing the approved pickup address'
      USING ERRCODE='23514', CONSTRAINT='partner_pickup_revision_guard';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER partner_pickup_revision_guard BEFORE UPDATE OF
  address,address_building,address_street,address_area,address_city,address_pincode,latitude,longitude ON public.chefs
  FOR EACH ROW EXECUTE FUNCTION public.guard_partner_pickup_revision();

COMMIT;
