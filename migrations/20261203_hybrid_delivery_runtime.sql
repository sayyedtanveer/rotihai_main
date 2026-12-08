-- Phase 4 Hybrid Delivery operational foundation. Manual review only.
-- Prerequisite: 20261115_billing_quotes.sql, then 20261203_admin_hybrid_delivery.sql.
-- Leave all rollout flags off. No existing order is enrolled by this migration.
BEGIN;

ALTER TABLE public.delivery_personnel ADD COLUMN hybrid_service_pincodes text[];
ALTER TABLE public.delivery_personnel ADD CONSTRAINT hybrid_rider_coverage_chk
  CHECK (hybrid_service_pincodes IS NULL OR (
    array_ndims(hybrid_service_pincodes) <= 1
    AND cardinality(hybrid_service_pincodes) <= 1000
    AND array_position(hybrid_service_pincodes, NULL) IS NULL
    AND array_to_string(hybrid_service_pincodes, '|') ~ '^([0-9]{6}([|][0-9]{6})*)?$'
  ));
CREATE INDEX hybrid_rider_coverage_idx ON public.delivery_personnel USING gin (hybrid_service_pincodes)
  WHERE is_active;

CREATE TABLE public.hybrid_delivery_executions (
  order_id varchar PRIMARY KEY REFERENCES public.orders(id) ON DELETE RESTRICT,
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'
    AND state->>'route' IS NOT NULL AND state->>'route' IN ('pending','hotel_pending','hotel_confirmed','platform_offer','platform_assigned','exception','completed','cancelled')),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  deadline_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((state->>'route' IN ('hotel_pending','platform_offer')) = (deadline_at IS NOT NULL))
);
CREATE INDEX hybrid_delivery_due_idx ON public.hybrid_delivery_executions(deadline_at, order_id)
  WHERE deadline_at IS NOT NULL;

CREATE TABLE public.hybrid_delivery_events (
  order_id varchar NOT NULL REFERENCES public.hybrid_delivery_executions(order_id) ON DELETE RESTRICT,
  revision integer NOT NULL CHECK (revision > 0),
  operation_id varchar(160) NOT NULL CHECK (length(operation_id) >= 8),
  fingerprint text NOT NULL,
  actor jsonb NOT NULL CHECK (jsonb_typeof(actor) = 'object'),
  command jsonb NOT NULL CHECK (jsonb_typeof(command) = 'object'),
  state_after jsonb NOT NULL CHECK (jsonb_typeof(state_after) = 'object'),
  publish_offer boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  financial_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(order_id, revision),
  CONSTRAINT hybrid_delivery_event_operation_uq UNIQUE(order_id, operation_id),
  CHECK (published_at IS NULL OR publish_offer)
);
CREATE UNIQUE INDEX hybrid_delivery_financial_reference_uq
  ON public.hybrid_delivery_events(financial_reference) WHERE financial_reference IS NOT NULL;
CREATE INDEX hybrid_delivery_offer_outbox_idx ON public.hybrid_delivery_events(created_at, order_id)
  WHERE publish_offer AND published_at IS NULL;

CREATE FUNCTION public.protect_hybrid_delivery_execution() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Hybrid execution cannot be removed' USING ERRCODE = '23514';
  END IF;
  IF NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.snapshot IS DISTINCT FROM OLD.snapshot
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.revision <> OLD.revision + 1 THEN
    RAISE EXCEPTION 'Hybrid execution snapshot is immutable and revision must advance once' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hybrid_delivery_execution_immutable BEFORE UPDATE OR DELETE ON public.hybrid_delivery_executions
  FOR EACH ROW EXECUTE FUNCTION public.protect_hybrid_delivery_execution();

CREATE FUNCTION public.protect_hybrid_delivery_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Hybrid event is append-only' USING ERRCODE = '23514';
  END IF;
  IF NOT OLD.publish_offer OR OLD.published_at IS NOT NULL OR NEW.published_at IS NULL
     OR (to_jsonb(NEW) - 'published_at') IS DISTINCT FROM (to_jsonb(OLD) - 'published_at') THEN
    RAISE EXCEPTION 'Only confirming offer publication is allowed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hybrid_delivery_event_immutable BEFORE UPDATE OR DELETE ON public.hybrid_delivery_events
  FOR EACH ROW EXECUTE FUNCTION public.protect_hybrid_delivery_event();

CREATE FUNCTION public.reject_hybrid_delivery_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Hybrid delivery history cannot be truncated' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER hybrid_delivery_execution_no_truncate BEFORE TRUNCATE ON public.hybrid_delivery_executions
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_hybrid_delivery_truncate();
CREATE TRIGGER hybrid_delivery_event_no_truncate BEFORE TRUNCATE ON public.hybrid_delivery_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_hybrid_delivery_truncate();

CREATE FUNCTION public.protect_hybrid_delivery_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE next_revision integer; next_state jsonb;
BEGIN
  IF OLD.billing_snapshot->'hybridDeliveryVersion' IS DISTINCT FROM '1'::jsonb THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Managed delivery orders must retain their audit history' USING ERRCODE = '23514';
  END IF;
  IF (NEW.chef_id, NEW.chef_name, NEW.is_reassigned, NEW.assigned_to, NEW.assigned_at,
      NEW.delivery_person_name, NEW.delivery_person_phone, NEW.delivery_accepted_at,
      NEW.prepared_at, NEW.picked_up_at, NEW.delivered_at, NEW.delivery_partner_payout, NEW.items)
     IS DISTINCT FROM
     (OLD.chef_id, OLD.chef_name, OLD.is_reassigned, OLD.assigned_to, OLD.assigned_at,
      OLD.delivery_person_name, OLD.delivery_person_phone, OLD.delivery_accepted_at,
      OLD.prepared_at, OLD.picked_up_at, OLD.delivered_at, OLD.delivery_partner_payout, OLD.items)
     OR (
       NEW.status IS DISTINCT FROM OLD.status
       AND NOT (OLD.status = 'pending' AND OLD.assigned_to IS NULL
         AND (NEW.status = 'confirmed' AND NEW.payment_status IN ('paid','confirmed')
           OR NEW.status IN ('cancelled','expired') AND NEW.payment_status IN ('pending','pending_verification')))
     ) THEN
    IF current_setting('rotihai.managed_delivery_order', true) IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Use the managed delivery workflow for this order' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF OLD.status = 'pending' AND NEW.status IN ('cancelled','expired')
     AND NEW.payment_status IN ('pending','pending_verification')
     AND current_setting('rotihai.managed_delivery_order', true) IS DISTINCT FROM OLD.id THEN
    -- The existing unpaid expiry path must close the connected execution too.
    UPDATE public.hybrid_delivery_executions
    SET revision = revision + 1,
        state = state || jsonb_build_object('route', 'cancelled',
          'cancellation', jsonb_build_object('reason', 'Unpaid order closed', 'afterPickup', false))
    WHERE order_id = OLD.id AND state->>'route' = 'pending'
    RETURNING revision, state INTO next_revision, next_state;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Unpaid managed order has no pending execution' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.hybrid_delivery_events
      (order_id, revision, operation_id, fingerprint, actor, command, state_after)
    VALUES (OLD.id, next_revision, 'unpaid-close:' || next_revision, 'unpaid-close',
      '{"role":"system","id":"unpaid-order-expiry"}'::jsonb,
      '{"type":"cancel","reason":"Unpaid order closed"}'::jsonb, next_state);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hybrid_delivery_order_guard BEFORE UPDATE OR DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.protect_hybrid_delivery_order();

CREATE FUNCTION public.require_hybrid_delivery_execution() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.hybrid_delivery_executions e
    WHERE e.order_id = NEW.id
      AND e.snapshot->>'chefId' = NEW.chef_id
      AND e.snapshot->>'quoteId' = NEW.billing_quote_id
      AND (e.snapshot->>'customerFeePaise')::numeric = NEW.delivery_fee * 100
      AND (e.snapshot->>'customerPayablePaise')::numeric = NEW.total * 100
  ) THEN
    RAISE EXCEPTION 'Managed order must have a matching durable delivery snapshot' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER hybrid_delivery_enrollment_guard AFTER INSERT ON public.orders
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.billing_snapshot->'hybridDeliveryVersion' = '1'::jsonb)
  EXECUTE FUNCTION public.require_hybrid_delivery_execution();

CREATE FUNCTION public.protect_managed_legacy_chef_payout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.orders WHERE id = NEW.order_id
    AND billing_snapshot->'hybridDeliveryVersion' = '1'::jsonb) THEN
    RAISE EXCEPTION 'Use managed financial reconciliation for this order' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hybrid_delivery_legacy_payout_guard BEFORE INSERT OR UPDATE ON public.payout_transactions
  FOR EACH ROW EXECUTE FUNCTION public.protect_managed_legacy_chef_payout();

COMMIT;
