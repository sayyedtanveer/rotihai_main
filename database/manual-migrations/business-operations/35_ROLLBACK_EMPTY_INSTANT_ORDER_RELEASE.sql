-- Disable enrolment before rollback. If any decisions exist, retain the table.
BEGIN;
LOCK TABLE public.instant_order_release IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.instant_order_release) THEN
    RAISE EXCEPTION 'Rollback blocked: order decisions must be retained';
  END IF;
END;
$$;
DROP TRIGGER guard_instant_order_release ON public.orders;
DROP FUNCTION public.guard_instant_order_release();
DROP TABLE public.instant_order_events;
DROP TABLE public.instant_order_release;
COMMIT;
