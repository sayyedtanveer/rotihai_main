-- Review hosted schema and roles before applying. No enrolment or backfill.
BEGIN;
CREATE TABLE public.instant_order_release (
  order_id text PRIMARY KEY REFERENCES public.orders(id) ON DELETE RESTRICT,
  business_type text NOT NULL,
  admin_required boolean NOT NULL,
  payment_reported_at timestamptz,
  payment_verified_at timestamptz,
  payment_verified_by text,
  payment_rejected_at timestamptz,
  payment_rejected_by text,
  partner_decision text NOT NULL DEFAULT 'waiting'
    CHECK (partner_decision IN ('waiting', 'accepted', 'rejected', 'expired')),
  partner_decided_at timestamptz,
  partner_decided_by text,
  admin_approved_at timestamptz,
  admin_approved_by text,
  released_at timestamptz,
  reconciliation_required boolean NOT NULL DEFAULT false,
  CHECK (released_at IS NULL OR (
    payment_reported_at IS NOT NULL AND payment_verified_at IS NOT NULL
    AND payment_rejected_at IS NULL AND partner_decision = 'accepted'
    AND (NOT admin_required OR admin_approved_at IS NOT NULL)
  ))
);
ALTER TABLE public.instant_order_release ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.instant_order_release FROM PUBLIC;
CREATE TABLE public.instant_order_events (
  order_id text NOT NULL REFERENCES public.instant_order_release(order_id),
  event_type text NOT NULL CHECK (event_type IN ('reported', 'released')),
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  PRIMARY KEY (order_id, event_type)
);
ALTER TABLE public.instant_order_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.instant_order_events FROM PUBLIC;
CREATE FUNCTION public.guard_instant_order_release() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.status NOT IN ('pending', 'cancelled', 'rejected')
      OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
      OR NEW.chef_id IS DISTINCT FROM OLD.chef_id)
    AND EXISTS (SELECT 1 FROM public.instant_order_release
                WHERE order_id=OLD.id AND released_at IS NULL) THEN
    RAISE EXCEPTION 'Order is waiting for fulfilment release' USING ERRCODE = '23514';
  END IF;
  IF NEW.status IN ('cancelled', 'rejected') AND NEW.status IS DISTINCT FROM OLD.status THEN
    UPDATE public.instant_order_release SET reconciliation_required=true
    WHERE order_id=OLD.id AND payment_reported_at IS NOT NULL AND released_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_instant_order_release BEFORE UPDATE OF status, assigned_to, chef_id
  ON public.orders FOR EACH ROW EXECUTE FUNCTION public.guard_instant_order_release();
COMMIT;
