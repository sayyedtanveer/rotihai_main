-- QA only. Run once as the same owner as 08. No backfill. Existing finance rows are immutable.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.business_finance_drafts (
  actor_id text NOT NULL, operation text NOT NULL, revision integer NOT NULL CHECK(revision>0),
  sealed jsonb NOT NULL CHECK(jsonb_typeof(sealed)='object'), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(actor_id,operation)
);
CREATE TABLE public.business_gst_reviews (
  rule_id uuid NOT NULL REFERENCES public.business_gst_rules(id), actor_id text NOT NULL,
  decision text NOT NULL CHECK(decision IN ('reviewing','rejected','cancelled')),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 250),
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(rule_id,decision)
);
CREATE UNIQUE INDEX gst_final_review ON public.business_gst_reviews(rule_id) WHERE decision IN ('rejected','cancelled');
CREATE TABLE public.business_finance_evidence (
  id uuid PRIMARY KEY, rule_id uuid UNIQUE REFERENCES public.business_gst_rules(id),
  invoice_id uuid UNIQUE REFERENCES public.business_invoices(id), actor_id text NOT NULL,
  sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'), sealed jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), CHECK(num_nonnulls(rule_id,invoice_id)=1)
);
CREATE FUNCTION public.check_gst_review_transition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE maker text;
BEGIN
  SELECT prepared_by INTO STRICT maker FROM public.business_gst_rules WHERE id=NEW.rule_id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.business_gst_reviews WHERE rule_id=NEW.rule_id AND decision IN ('rejected','cancelled')) THEN
    RAISE EXCEPTION 'GST review closed' USING ERRCODE='23514';
  END IF;
  IF TG_TABLE_NAME='business_gst_reviews' THEN
    IF (NEW.decision='cancelled') IS DISTINCT FROM (NEW.actor_id=maker) OR
      EXISTS(SELECT 1 FROM public.business_gst_approvals WHERE rule_id=NEW.rule_id) THEN
      RAISE EXCEPTION 'Invalid reviewer or terminal state' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER gst_review_transition BEFORE INSERT ON public.business_gst_reviews FOR EACH ROW EXECUTE FUNCTION public.check_gst_review_transition();
CREATE TRIGGER gst_closed_guard BEFORE INSERT ON public.business_gst_approvals FOR EACH ROW EXECUTE FUNCTION public.check_gst_review_transition();
CREATE TRIGGER gst_review_immutable BEFORE UPDATE OR DELETE ON public.business_gst_reviews FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER finance_evidence_immutable BEFORE UPDATE OR DELETE ON public.business_finance_evidence FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
ALTER TABLE public.business_finance_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_gst_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_finance_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_finance_drafts,public.business_gst_reviews,public.business_finance_evidence FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON public.business_finance_drafts,public.business_gst_reviews,public.business_finance_evidence FROM %I',r);
    END IF;
  END LOOP;
END $$;
COMMIT;
