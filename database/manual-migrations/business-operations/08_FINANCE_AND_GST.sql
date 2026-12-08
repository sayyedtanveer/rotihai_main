BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.business_finance_permissions (
  admin_id text NOT NULL,
  permission text NOT NULL CHECK (permission IN ('tax_prepare','tax_approve','invoice_prepare','invoice_issue','invoice_read','settlement_prepare','settlement_approve')),
  PRIMARY KEY (admin_id,permission)
);
CREATE TABLE public.business_gst_rules (
  id uuid PRIMARY KEY,
  supply_key text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  valid_from date NOT NULL,
  valid_until date CHECK (valid_until > valid_from),
  facts jsonb NOT NULL CHECK (jsonb_typeof(facts)='object'),
  prepared_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(supply_key,version)
);
CREATE TABLE public.business_gst_approvals (
  rule_id uuid PRIMARY KEY REFERENCES public.business_gst_rules(id),
  approved_by text NOT NULL,
  approval_reference text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_gst_effective_idx ON public.business_gst_rules(supply_key,valid_from,valid_until);
CREATE FUNCTION public.guard_business_gst_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE candidate business_gst_rules%ROWTYPE;
BEGIN
  SELECT * INTO STRICT candidate FROM public.business_gst_rules WHERE id=NEW.rule_id;
  IF candidate.prepared_by=NEW.approved_by THEN
    RAISE EXCEPTION 'Tax approval requires a different reviewer' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(52710,hashtext(candidate.supply_key));
  IF EXISTS (
    SELECT 1 FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON a.rule_id=r.id
    WHERE r.supply_key=candidate.supply_key AND daterange(r.valid_from,r.valid_until,'[)') &&
      daterange(candidate.valid_from,candidate.valid_until,'[)')
  ) THEN RAISE EXCEPTION 'Effective tax periods overlap' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_gst_guard_approval BEFORE INSERT ON public.business_gst_approvals
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_gst_approval();
CREATE TRIGGER business_gst_rules_immutable BEFORE UPDATE OR DELETE ON public.business_gst_rules
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_gst_approvals_immutable BEFORE UPDATE OR DELETE ON public.business_gst_approvals
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
REVOKE ALL ON public.business_finance_permissions,public.business_gst_rules,public.business_gst_approvals FROM PUBLIC;
COMMIT;
