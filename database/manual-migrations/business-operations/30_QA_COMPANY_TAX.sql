-- Manual only. Supabase QA sxbkqyuhmpvvnybvtttc only. Never run in production.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.business_company_tax_profiles (
  revision integer PRIMARY KEY CHECK(revision>0), actor_id text NOT NULL,
  sealed jsonb NOT NULL CHECK(jsonb_typeof(sealed)='object'), created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.business_company_tax_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_company_tax_profiles FROM PUBLIC,anon,authenticated;
CREATE TRIGGER company_tax_history BEFORE UPDATE OR DELETE ON public.business_company_tax_profiles
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();

-- Same overlap lock and exclusion as 08. Only the two synthetic QA cases can opt in.
CREATE OR REPLACE FUNCTION public.guard_business_gst_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE candidate public.business_gst_rules%ROWTYPE;
BEGIN
  SELECT * INTO STRICT candidate FROM public.business_gst_rules WHERE id=NEW.rule_id;
  IF candidate.prepared_by=NEW.approved_by AND NOT coalesce((
    current_setting('rotihai.qa_gst_rule',true)=NEW.rule_id::text
    AND NEW.approval_reference LIKE 'QA SELF TEST: %'
    AND candidate.supply_key LIKE 'QA RH140 %'
    AND EXISTS(SELECT 1 FROM public.admin_users WHERE id::text=NEW.approved_by AND role::text='super_admin')
    AND EXISTS(SELECT 1 FROM public.business_onboarding_cases c
      WHERE c.id IN ('9a72877e-dbc2-4e5f-89fe-b1820247588d','f46cd14b-362e-4839-8403-07b9db488c00')
        AND c.chef_id=candidate.facts->'checkout'->>'chefId' AND c.approval_state='active')
  ),false) THEN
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
COMMIT;
-- Rollback: restore only guard_business_gst_approval from 08 using CREATE OR REPLACE.
-- Retain encrypted revisions and recorded decisions.
