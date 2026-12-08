BEGIN;

CREATE TABLE public.subscription_rider_agreements (
  subscription_id varchar PRIMARY KEY REFERENCES public.subscriptions(id) ON DELETE RESTRICT,
  effective_date date NOT NULL,
  payout_paise integer NOT NULL CHECK (payout_paise > 0),
  funded_drops integer NOT NULL CHECK (funded_drops > 0),
  funding_paise bigint NOT NULL CHECK (funding_paise > 0),
  plan_paid_paise bigint NOT NULL CHECK (plan_paid_paise > 0),
  approval_reference text NOT NULL UNIQUE CHECK (length(approval_reference) BETWEEN 8 AND 120),
  approved_by varchar NOT NULL CHECK (length(approved_by) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (payout_paise::bigint * funded_drops <= funding_paise AND funding_paise <= plan_paid_paise)
);

CREATE TABLE public.subscription_rider_events (
  drop_id varchar NOT NULL REFERENCES public.subscription_delivery_logs(id) ON DELETE RESTRICT,
  subscription_id varchar NOT NULL REFERENCES public.subscription_rider_agreements(subscription_id) ON DELETE RESTRICT,
  rider_id varchar NOT NULL,
  operation_id varchar(160) NOT NULL CHECK (length(operation_id) >= 8),
  kind text NOT NULL CHECK (kind IN ('earned', 'paid', 'reversed')),
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  reference text,
  actor_id varchar NOT NULL CHECK (length(actor_id) > 0),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (drop_id, operation_id),
  CHECK ((kind = 'earned' AND reference IS NULL) OR (kind <> 'earned' AND reference IS NOT NULL)),
  CHECK (kind <> 'reversed' OR NULLIF(trim(reason), '') IS NOT NULL)
);

CREATE UNIQUE INDEX subscription_rider_one_earning ON public.subscription_rider_events(drop_id) WHERE kind = 'earned';
CREATE UNIQUE INDEX subscription_rider_reference_uq ON public.subscription_rider_events(lower(reference)) WHERE reference IS NOT NULL;
CREATE INDEX subscription_rider_account_history ON public.subscription_rider_events(rider_id, created_at);
CREATE INDEX subscription_rider_agreement_history ON public.subscription_rider_events(subscription_id, drop_id);
CREATE UNIQUE INDEX hybrid_delivery_normalized_financial_reference_uq
  ON public.hybrid_delivery_events(lower(financial_reference)) WHERE financial_reference IS NOT NULL;

CREATE FUNCTION public.protect_subscription_rider_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Subscription rider financial history is append-only' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER subscription_rider_agreement_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
  ON public.subscription_rider_agreements FOR EACH STATEMENT EXECUTE FUNCTION public.protect_subscription_rider_history();
CREATE TRIGGER subscription_rider_event_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
  ON public.subscription_rider_events FOR EACH STATEMENT EXECUTE FUNCTION public.protect_subscription_rider_history();

CREATE FUNCTION public.guard_subscription_rider_completion() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE covered boolean;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM public.subscription_rider_events WHERE drop_id = OLD.id AND kind = 'earned') THEN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'An earned subscription delivery is immutable' USING ERRCODE = '23514';
      END IF;
      IF (NEW.status, NEW.delivery_person_id, NEW.date, NEW.time, NEW.subscription_id) IS DISTINCT FROM
         (OLD.status, OLD.delivery_person_id, OLD.date, OLD.time, OLD.subscription_id) THEN
        RAISE EXCEPTION 'Use subscription rider reconciliation to correct an earned delivery' USING ERRCODE = '23514';
      END IF;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  END IF;
  SELECT EXISTS (SELECT 1 FROM public.subscription_rider_agreements
    WHERE subscription_id = NEW.subscription_id AND effective_date <= NEW.date::date) INTO covered;
  IF covered AND TG_OP = 'UPDATE' THEN
    IF OLD.status = 'out_for_delivery' AND
       (NEW.delivery_person_id, NEW.date, NEW.time, NEW.subscription_id) IS DISTINCT FROM
       (OLD.delivery_person_id, OLD.date, OLD.time, OLD.subscription_id) THEN
      RAISE EXCEPTION 'Resolve the in-progress subscription assignment before changing its rider or schedule' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.status <> 'delivered' THEN RETURN NEW; END IF;
  IF covered THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'Complete an assigned subscription delivery through the rider workflow' USING ERRCODE = '23514';
    END IF;
    IF OLD.status <> 'delivered' AND (
      OLD.status <> 'out_for_delivery' OR NEW.delivery_person_id IS NULL
      OR NEW.delivery_person_id IS DISTINCT FROM OLD.delivery_person_id
      OR current_setting('rotihai.subscription_rider_completion', true) IS DISTINCT FROM NEW.id
    ) THEN
      RAISE EXCEPTION 'Complete an assigned subscription delivery through the rider workflow' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER subscription_rider_completion_guard BEFORE INSERT OR UPDATE OR DELETE
  ON public.subscription_delivery_logs FOR EACH ROW EXECUTE FUNCTION public.guard_subscription_rider_completion();

CREATE FUNCTION public.verify_subscription_rider_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  approved public.subscription_rider_agreements%ROWTYPE;
  delivered public.subscription_delivery_logs%ROWTYPE;
  earned bigint;
  paid bigint;
  reversed bigint;
BEGIN
  PERFORM 1 FROM public.subscriptions WHERE id = NEW.subscription_id FOR UPDATE;
  SELECT * INTO approved FROM public.subscription_rider_agreements WHERE subscription_id = NEW.subscription_id;
  SELECT * INTO delivered FROM public.subscription_delivery_logs WHERE id = NEW.drop_id FOR UPDATE;
  IF approved.subscription_id IS NULL OR delivered.id IS NULL OR delivered.subscription_id <> NEW.subscription_id
     OR delivered.delivery_person_id IS DISTINCT FROM NEW.rider_id OR delivered.status <> 'delivered'
     OR delivered.date::date < approved.effective_date THEN
    RAISE EXCEPTION 'Subscription rider event does not match a covered delivered assignment' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'earned' THEN
    IF NEW.amount_paise <> approved.payout_paise
       OR current_setting('rotihai.subscription_rider_completion', true) IS DISTINCT FROM NEW.drop_id
       OR (SELECT count(*) FROM public.subscription_rider_events
           WHERE subscription_id = NEW.subscription_id AND kind = 'earned') >= approved.funded_drops THEN
      RAISE EXCEPTION 'Subscription rider earning exceeds its approved funding or completion scope' USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT COALESCE(sum(amount_paise) FILTER (WHERE kind = 'earned'), 0),
           COALESCE(sum(amount_paise) FILTER (WHERE kind = 'paid'), 0),
           COALESCE(sum(amount_paise) FILTER (WHERE kind = 'reversed'), 0)
    INTO earned, paid, reversed FROM public.subscription_rider_events WHERE drop_id = NEW.drop_id;
    IF NEW.amount_paise > earned - reversed - CASE WHEN NEW.kind = 'paid' THEN paid ELSE 0 END THEN
      RAISE EXCEPTION 'Subscription rider entry exceeds its remaining liability' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER subscription_rider_event_guard BEFORE INSERT ON public.subscription_rider_events
  FOR EACH ROW EXECUTE FUNCTION public.verify_subscription_rider_event();

REVOKE ALL ON public.subscription_rider_agreements, public.subscription_rider_events FROM PUBLIC;

COMMIT;
