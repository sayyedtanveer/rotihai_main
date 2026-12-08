-- Manual upgrade for a populated RotiHai base with Hybrid Delivery present and Business Operations absent.
-- First validate Hybrid with hybrid-delivery/05_POST_MIGRATION_VALIDATION.sql on the intended target.
-- Rehearse on an approved clone. Set the exact target name in the guard below.
-- Keeps existing active kitchens and riders. New records use the managed onboarding defaults.
BEGIN;
SET LOCAL search_path=pg_catalog,public;
SET LOCAL lock_timeout='5s';

DO $upgrade_guard$
DECLARE
  expected_database constant text := 'REPLACE_WITH_DATABASE_NAME';
  installed text;
  absent text;
BEGIN
  IF expected_database='REPLACE_WITH_' || 'DATABASE_NAME' OR current_database()<>expected_database THEN
    RAISE EXCEPTION 'Set the exact database name in the guard. Connected database is %.',current_database();
  END IF;
  IF current_setting('server_version_num')::integer<150000 THEN
    RAISE EXCEPTION 'PostgreSQL 15 or newer is required.';
  END IF;
  SELECT string_agg(name, ', ' ORDER BY name) INTO absent FROM (VALUES
    ('admin_users'),('chefs'),('delivery_personnel'),('orders'),('partner_users'),
    ('payout_transactions'),('subscription_delivery_logs'),('payment_receipts'),
    ('order_gateway_refunds'),('hybrid_delivery_policy_revisions'),('hybrid_delivery_executions'),
    ('hybrid_delivery_events'),('subscription_rider_events'),('delivery_claim_push_receipts')
  ) AS required(name) WHERE to_regclass('public.' || name) IS NULL;
  IF absent IS NOT NULL THEN
    RAISE EXCEPTION 'Required base or Hybrid tables are missing. Review the migration manifest: %',absent;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public'
      AND table_name='orders' AND column_name='billing_snapshot' AND udt_name='jsonb') THEN
    RAISE EXCEPTION 'The Hybrid order billing snapshot prerequisite is missing or incompatible.';
  END IF;
  SELECT string_agg(name, ', ' ORDER BY name) INTO installed FROM (VALUES
    ('business_finance_exceptions'),
    ('business_finance_permissions'),
    ('business_gst_approvals'),
    ('business_gst_rules'),
    ('business_invoice_artifacts'),
    ('business_invoice_series'),
    ('business_invoice_series_authorizations'),
    ('business_invoices'),
    ('business_onboarding_acceptances'),
    ('business_onboarding_agreement_versions'),
    ('business_onboarding_cases'),
    ('business_onboarding_events'),
    ('business_onboarding_evidence'),
    ('business_onboarding_invites'),
    ('business_onboarding_retention_holds'),
    ('business_onboarding_reviews'),
    ('business_onboarding_security_events'),
    ('business_onboarding_submissions'),
    ('business_operations_permissions'),
    ('business_payout_evidence'),
    ('business_payout_permissions'),
    ('business_payout_run_approvals'),
    ('business_payout_run_members'),
    ('business_payout_runs'),
    ('business_settlement_events'),
    ('business_settlement_sources'),
    ('business_settlement_statements')
  ) AS operations(name) WHERE to_regclass('public.' || name) IS NOT NULL;
  IF installed IS NOT NULL OR EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name IN ('chefs','delivery_personnel') AND column_name='onboarding_required') THEN
    RAISE EXCEPTION 'Business Operations is partially or fully installed. Review the exact remaining files instead: %',
      coalesce(installed,'an onboarding_required column already exists');
  END IF;
END $upgrade_guard$;

-- Source: 00_PREFLIGHT.sql
SET LOCAL search_path=public,pg_catalog;
SELECT current_database(), current_user, current_schema();
SELECT table_name, column_name, data_type, column_default
FROM information_schema.columns
WHERE table_schema='public' AND table_name IN
  ('chefs','partner_users','delivery_personnel','orders','subscription_delivery_logs',
   'admin_users','payout_transactions','business_onboarding_cases')
  AND column_name IN ('id','chef_id','is_active','assigned_to','delivery_person_id',
    'onboarding_required','approval_state','amount','status','transaction_id')
ORDER BY table_name,column_name;

SELECT table_name, constraint_name, constraint_type
FROM information_schema.table_constraints
WHERE table_schema='public'
  AND (table_name LIKE 'business_%' OR table_name IN ('chefs','delivery_personnel','payout_transactions'))
ORDER BY table_name,constraint_name;

SELECT lower(transaction_id) AS normalized_reference, count(*) AS uses
FROM public.payout_transactions
WHERE status='paid' AND transaction_id IS NOT NULL
GROUP BY lower(transaction_id) HAVING count(*) > 1;

SELECT count(*) FILTER (WHERE fssai_verified AND compliance_status='verified') AS flags_requiring_evidence_review,
  count(*) FILTER (WHERE is_active AND NOT (fssai_verified AND compliance_status='verified')) AS active_partner_exceptions
FROM public.chefs;
SELECT count(*) FILTER (WHERE is_active) AS active_riders_for_transition_inventory FROM public.delivery_personnel;

-- Source: 01_SECURITY_AND_PRIVACY_SCHEMA.sql
SET LOCAL search_path=public,pg_catalog;
CREATE TABLE public.business_payout_permissions (
  admin_id text NOT NULL,
  permission text NOT NULL CHECK (permission IN ('maker','checker','post')),
  PRIMARY KEY (admin_id,permission)
);

CREATE TABLE public.business_payout_evidence (
  reference text PRIMARY KEY CHECK (reference ~ '^bank:[a-z0-9._-]{8,100}$'),
  scope text NOT NULL CHECK (scope IN ('legacy_payout','hybrid_vendor','hybrid_rider','subscription_rider')),
  source_id text NOT NULL,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  settled_at timestamptz NOT NULL,
  statement_digest text NOT NULL CHECK (statement_digest ~ '^[0-9a-f]{64}$'),
  maker_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  checker_id text,
  checked_at timestamptz,
  CHECK ((checker_id IS NULL AND checked_at IS NULL)
     OR (checker_id IS NOT NULL AND checker_id <> maker_id AND checked_at IS NOT NULL))
);
CREATE INDEX business_payout_evidence_source_idx
  ON public.business_payout_evidence(scope,source_id) WHERE checker_id IS NOT NULL;

CREATE FUNCTION public.prevent_payout_evidence_overwrite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Bank evidence is retained for audit' USING ERRCODE='23514';
  END IF;
  IF OLD.checker_id IS NOT NULL OR NEW.checker_id IS NULL
     OR (to_jsonb(NEW) - 'checker_id' - 'checked_at') IS DISTINCT FROM
        (to_jsonb(OLD) - 'checker_id' - 'checked_at') THEN
    RAISE EXCEPTION 'Bank evidence and decisions cannot be overwritten' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_payout_evidence_immutable
  BEFORE UPDATE OR DELETE ON public.business_payout_evidence
  FOR EACH ROW EXECUTE FUNCTION public.prevent_payout_evidence_overwrite();

CREATE TABLE public.business_operations_permissions (
  admin_id text NOT NULL,
  permission text NOT NULL CHECK (permission IN ('invite','scan','read_evidence','review','approve')),
  PRIMARY KEY (admin_id,permission)
);
REVOKE ALL ON public.business_payout_permissions, public.business_payout_evidence,
  public.business_operations_permissions FROM PUBLIC;

-- Source: 02_PARTNER_ONBOARDING.sql
SET LOCAL search_path=public,pg_catalog;
-- Manual, additive schema for the assisted draft phase.
-- Run only after scope and role verification. Contains no legacy-record migration.


CREATE TABLE IF NOT EXISTS public.business_onboarding_cases (
  id uuid PRIMARY KEY,
  chef_id text REFERENCES public.chefs(id),
  rider_id varchar REFERENCES public.delivery_personnel(id),
  rider_mode text,
  requirements jsonb NOT NULL CHECK (jsonb_typeof(requirements) = 'array'),
  state text NOT NULL DEFAULT 'draft' CHECK (
    state IN ('draft', 'submitted', 'under_review', 'needs_correction', 'rejected')
  ),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (chef_id IS NOT NULL AND rider_id IS NULL AND rider_mode IS NULL) OR
    (chef_id IS NULL AND rider_id IS NOT NULL AND rider_mode IS NOT NULL
      AND rider_mode IN ('walking', 'bicycle', 'motor_vehicle'))
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS business_onboarding_open_chef
  ON public.business_onboarding_cases (chef_id)
  WHERE chef_id IS NOT NULL AND state <> 'rejected';
CREATE UNIQUE INDEX IF NOT EXISTS business_onboarding_open_rider
  ON public.business_onboarding_cases (rider_id)
  WHERE rider_id IS NOT NULL AND state <> 'rejected';
CREATE INDEX IF NOT EXISTS business_onboarding_recent
  ON public.business_onboarding_cases (updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS public.business_onboarding_events (
  case_id uuid NOT NULL REFERENCES public.business_onboarding_cases (id),
  revision integer NOT NULL CHECK (revision >= 1),
  action text NOT NULL,
  from_state text,
  to_state text NOT NULL,
  reason text,
  actor_id text NOT NULL CHECK (length(actor_id) > 0),
  operation_id uuid,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (case_id, revision),
  UNIQUE (case_id, operation_id),
  CHECK (
    (action = 'create' AND revision = 1 AND operation_id IS NULL AND
      from_state IS NULL AND to_state = 'draft')
    OR
    (revision > 1 AND operation_id IS NOT NULL AND from_state IS NOT NULL AND (
      (action = 'submit' AND from_state IN ('draft', 'needs_correction') AND to_state = 'submitted')
      OR (action = 'start_review' AND from_state = 'submitted' AND to_state = 'under_review')
      OR (action = 'request_correction' AND from_state = 'under_review' AND to_state = 'needs_correction')
      OR (action = 'reject' AND from_state = 'under_review' AND to_state = 'rejected')
    ))
  ),
  CHECK (
    (action NOT IN ('request_correction','reject') AND reason IS NULL)
    OR (action IN ('request_correction','reject') AND reason IS NOT NULL AND
      reason IN ('identity','business','compliance','banking','agreement','menu','delivery','vehicle','safety','other'))
  )
);

REVOKE ALL ON public.business_onboarding_cases, public.business_onboarding_events FROM PUBLIC;

ALTER TABLE public.chefs ADD COLUMN onboarding_required boolean NOT NULL DEFAULT false;
ALTER TABLE public.chefs ALTER COLUMN onboarding_required SET DEFAULT true;
ALTER TABLE public.chefs ALTER COLUMN is_active SET DEFAULT false;
ALTER TABLE public.business_onboarding_cases ADD COLUMN approval_state text NOT NULL DEFAULT 'pending'
  CHECK (approval_state IN ('pending','approved','active','suspended'));
ALTER TABLE public.business_onboarding_cases ADD COLUMN approved_by text;
ALTER TABLE public.business_onboarding_cases ADD COLUMN approved_at timestamptz;

CREATE TABLE public.business_onboarding_invites (
  token_digest text PRIMARY KEY CHECK (token_digest ~ '^[0-9a-f]{64}$'),
  case_id uuid NOT NULL REFERENCES public.business_onboarding_cases(id),
  issued_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX business_onboarding_invite_case_idx ON public.business_onboarding_invites(case_id);

CREATE TABLE public.business_onboarding_submissions (
  case_id uuid NOT NULL REFERENCES public.business_onboarding_cases(id),
  requirement text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  sealed_data jsonb NOT NULL,
  submitted_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(case_id,requirement,revision)
);

CREATE TABLE public.business_onboarding_evidence (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL,
  requirement text NOT NULL,
  revision integer NOT NULL,
  media_type text NOT NULL CHECK (media_type IN ('application/pdf','image/jpeg','image/png')),
  content_digest text NOT NULL CHECK (content_digest ~ '^[0-9a-f]{64}$'),
  sealed_data jsonb,
  state text NOT NULL DEFAULT 'quarantined' CHECK (state IN ('quarantined','clean','rejected','deleted')),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(case_id,requirement,revision)
    REFERENCES public.business_onboarding_submissions(case_id,requirement,revision),
  UNIQUE(case_id,requirement,revision),
  CHECK ((state='deleted') = (sealed_data IS NULL))
);

CREATE TABLE public.business_onboarding_reviews (
  case_id uuid NOT NULL,
  requirement text NOT NULL,
  revision integer NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('verified','correction_required','mismatch','rejected')),
  provenance text NOT NULL CHECK (provenance IN ('official_record','bank_statement','signed_record','operational_review')),
  reference_digest text NOT NULL CHECK (reference_digest ~ '^[0-9a-f]{64}$'),
  reviewer_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(case_id,requirement,revision),
  FOREIGN KEY(case_id,requirement,revision)
    REFERENCES public.business_onboarding_submissions(case_id,requirement,revision)
);

CREATE TABLE public.business_onboarding_agreement_versions (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('partner','rider')),
  version integer NOT NULL CHECK (version > 0),
  terms text NOT NULL,
  content_digest text NOT NULL CHECK (content_digest ~ '^[0-9a-f]{64}$'),
  effective_from timestamptz NOT NULL,
  approved_by text NOT NULL,
  policy_reference text,
  UNIQUE(kind,version),
  UNIQUE(kind,effective_from)
);
CREATE TABLE public.business_onboarding_acceptances (
  case_id uuid NOT NULL REFERENCES public.business_onboarding_cases(id),
  agreement_id uuid NOT NULL REFERENCES public.business_onboarding_agreement_versions(id),
  content_digest text NOT NULL CHECK (content_digest ~ '^[0-9a-f]{64}$'),
  signer_invite text NOT NULL REFERENCES public.business_onboarding_invites(token_digest),
  identity_revision integer NOT NULL CHECK (identity_revision > 0),
  identity_requirement text GENERATED ALWAYS AS ('legal_identity'::text) STORED,
  method text NOT NULL CHECK (method = 'invited_electronic_acceptance'),
  accepted_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(case_id,agreement_id,identity_revision),
  FOREIGN KEY(case_id,identity_requirement,identity_revision)
    REFERENCES public.business_onboarding_submissions(case_id,requirement,revision)
);
CREATE TABLE public.business_onboarding_security_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES public.business_onboarding_cases(id),
  action text NOT NULL,
  actor_id text NOT NULL,
  object_id text,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX business_onboarding_security_timeline
  ON public.business_onboarding_security_events(case_id,id);

CREATE FUNCTION public.reject_business_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Business operations evidence is append-only' USING ERRCODE='23514';
END $$;
CREATE TRIGGER business_submissions_immutable BEFORE UPDATE OR DELETE ON public.business_onboarding_submissions
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_reviews_immutable BEFORE UPDATE OR DELETE ON public.business_onboarding_reviews
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_agreements_immutable BEFORE UPDATE OR DELETE ON public.business_onboarding_agreement_versions
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_acceptances_immutable BEFORE UPDATE OR DELETE ON public.business_onboarding_acceptances
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_security_events_immutable BEFORE UPDATE OR DELETE ON public.business_onboarding_security_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
REVOKE ALL ON public.business_onboarding_invites, public.business_onboarding_submissions,
  public.business_onboarding_evidence, public.business_onboarding_reviews,
  public.business_onboarding_agreement_versions, public.business_onboarding_acceptances,
  public.business_onboarding_security_events FROM PUBLIC;

-- Source: 03_RIDER_ONBOARDING.sql
SET LOCAL search_path=public,pg_catalog;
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

-- Source: 04_BACKFILL_AND_LEGACY_TRANSITION.sql
SET LOCAL search_path=public,pg_catalog;
-- Inventory only. No verified or active state is manufactured by this script.

SELECT id, category_id, is_active, compliance_status, fssai_verified
FROM public.chefs WHERE NOT onboarding_required ORDER BY is_active DESC,id;
SELECT id, is_active, status, total_deliveries
FROM public.delivery_personnel WHERE NOT onboarding_required ORDER BY is_active DESC,id;
SELECT id, chef_id, rider_id, state, approval_state
FROM public.business_onboarding_cases ORDER BY updated_at DESC;

-- Source: 05_REQUIRED_SEEDS.sql
SET LOCAL search_path=public,pg_catalog;
-- Intentionally grants no permissions and writes no synthetic verification.
-- Assign named production identities only after recorded Operations and Finance authorization.
-- Grant makers, checkers, and posting rights deliberately; the database enforces a different checker on every payout.

SELECT permission, count(*) AS named_accounts FROM public.business_operations_permissions GROUP BY permission;
SELECT permission, count(*) AS named_accounts FROM public.business_payout_permissions GROUP BY permission;

-- Source: 06_POSTFLIGHT.sql
SET LOCAL search_path=public,pg_catalog;
SELECT event_object_table, trigger_name, action_timing, event_manipulation
FROM information_schema.triggers WHERE trigger_schema='public' AND trigger_name LIKE 'business_%'
ORDER BY event_object_table,trigger_name,event_manipulation;

SELECT id,'partner' AS kind FROM public.chefs c WHERE onboarding_required AND is_active
  AND NOT EXISTS (SELECT 1 FROM public.business_onboarding_cases a WHERE a.chef_id=c.id AND a.approval_state='active')
UNION ALL
SELECT id,'rider' FROM public.delivery_personnel r WHERE onboarding_required AND is_active
  AND NOT EXISTS (SELECT 1 FROM public.business_onboarding_cases a WHERE a.rider_id=r.id AND a.approval_state='active');

SELECT reference FROM public.business_payout_evidence
WHERE checker_id IS NOT NULL AND (checker_id=maker_id OR checked_at IS NULL);
SELECT table_name,column_name FROM information_schema.columns
WHERE table_schema='public' AND table_name LIKE 'business_%' ORDER BY table_name,ordinal_position;

-- Source: 08_FINANCE_AND_GST.sql
SET LOCAL search_path=public,pg_catalog;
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

-- Source: 09_INVOICES.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.business_invoice_series_authorizations (
  issuer_gstin text NOT NULL, financial_year integer NOT NULL CHECK (financial_year>=2017),
  series text NOT NULL CHECK (series ~ '^[A-Z0-9]{1,5}$'),
  approval_reference text NOT NULL, PRIMARY KEY(issuer_gstin,financial_year,series)
);
CREATE TABLE public.business_invoice_series (
  issuer_gstin text NOT NULL,
  financial_year integer NOT NULL CHECK (financial_year >= 2017),
  series text NOT NULL CHECK (series ~ '^[A-Z0-9]{1,5}$'),
  last_number integer NOT NULL CHECK (last_number BETWEEN 1 AND 999999),
  PRIMARY KEY (issuer_gstin,financial_year,series),
  FOREIGN KEY(issuer_gstin,financial_year,series) REFERENCES public.business_invoice_series_authorizations(issuer_gstin,financial_year,series)
);
CREATE TABLE public.business_invoices (
  id uuid PRIMARY KEY,
  order_id varchar NOT NULL REFERENCES public.orders(id),
  kind text NOT NULL CHECK (kind IN ('customer','commission','credit','debit')),
  source_key text NOT NULL UNIQUE,
  original_id uuid REFERENCES public.business_invoices(id),
  issuer_gstin text NOT NULL,
  financial_year integer,
  invoice_number text CHECK (invoice_number ~ '^[A-Z0-9/-]{1,16}$'),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  prepared_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  issued_by text,
  issued_at timestamptz,
  CHECK ((kind IN ('credit','debit'))=(original_id IS NOT NULL)),
  CHECK ((issued_at IS NULL AND issued_by IS NULL AND invoice_number IS NULL AND financial_year IS NULL) OR
    (issued_at IS NOT NULL AND issued_by IS NOT NULL AND issued_by<>prepared_by AND invoice_number IS NOT NULL AND financial_year IS NOT NULL)),
  UNIQUE (issuer_gstin, financial_year, invoice_number)
);
CREATE INDEX business_invoice_order_idx ON public.business_invoices(order_id,issued_at);
CREATE TABLE public.business_finance_exceptions (
  area text NOT NULL CHECK (area IN ('invoice','gst','settlement')),
  source_key text NOT NULL,
  code text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(area,source_key,code)
);
CREATE FUNCTION public.guard_business_invoice_issue() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Invoice history is retained' USING ERRCODE='23514'; END IF;
  IF OLD.issued_at IS NOT NULL OR NEW.issued_at IS NULL OR
    (to_jsonb(NEW)-'issued_at'-'issued_by'-'invoice_number'-'financial_year') IS DISTINCT FROM
    (to_jsonb(OLD)-'issued_at'-'issued_by'-'invoice_number'-'financial_year') THEN
    RAISE EXCEPTION 'Invoice snapshots are immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_invoice_immutable BEFORE UPDATE OR DELETE ON public.business_invoices
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_invoice_issue();
REVOKE ALL ON public.business_invoice_series_authorizations,public.business_invoice_series,public.business_invoices,public.business_finance_exceptions FROM PUBLIC;

-- Source: 10_SETTLEMENT_STATEMENTS.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.business_settlement_statements (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('partner','rider')),
  payee_id text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end > period_start),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='array'),
  total_paise bigint NOT NULL CHECK (total_paise > 0),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(kind,payee_id,period_start,period_end)
);
CREATE TABLE public.business_settlement_sources (
  statement_id uuid NOT NULL REFERENCES public.business_settlement_statements(id),
  source_kind text NOT NULL CHECK (source_kind IN ('legacy_payout','hybrid_vendor','hybrid_rider','subscription_rider')),
  source_id text NOT NULL,
  PRIMARY KEY(source_kind,source_id)
);
CREATE INDEX business_settlement_statement_idx ON public.business_settlement_sources(statement_id);
CREATE TABLE public.business_settlement_events (
  statement_id uuid NOT NULL REFERENCES public.business_settlement_statements(id),
  revision integer NOT NULL CHECK (revision > 0),
  state text NOT NULL CHECK (state IN ('frozen','approved','held','failed','paid')),
  actor_id text NOT NULL,
  reference text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(statement_id,revision)
);
CREATE TRIGGER business_statement_immutable BEFORE UPDATE OR DELETE ON public.business_settlement_statements
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_statement_source_immutable BEFORE UPDATE OR DELETE ON public.business_settlement_sources
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_statement_event_immutable BEFORE UPDATE OR DELETE ON public.business_settlement_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TABLE public.business_payout_runs (
  id uuid PRIMARY KEY,
  run_reference text NOT NULL UNIQUE,
  maker_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.business_payout_run_members (
  run_id uuid NOT NULL REFERENCES public.business_payout_runs(id),
  statement_id uuid PRIMARY KEY REFERENCES public.business_settlement_statements(id)
);
CREATE INDEX business_payout_run_members_idx ON public.business_payout_run_members(run_id);
CREATE TRIGGER business_payout_runs_immutable BEFORE UPDATE OR DELETE ON public.business_payout_runs
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_payout_run_members_immutable BEFORE UPDATE OR DELETE ON public.business_payout_run_members
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
REVOKE ALL ON public.business_settlement_statements,public.business_settlement_sources,public.business_settlement_events,
  public.business_payout_runs,public.business_payout_run_members FROM PUBLIC;

-- Source: 11_FINANCE_POSTFLIGHT.sql
SET LOCAL search_path=public,pg_catalog;
SELECT table_name,constraint_name,constraint_type FROM information_schema.table_constraints
WHERE table_schema='public' AND (table_name LIKE 'business_gst_%' OR table_name LIKE 'business_invoice%'
  OR table_name LIKE 'business_settlement_%' OR table_name LIKE 'business_payout_run%' OR table_name IN ('business_finance_exceptions','business_finance_permissions'))
ORDER BY table_name,constraint_name;

SELECT r.id AS conflicting_rule, later.id AS other_rule FROM public.business_gst_rules r
JOIN public.business_gst_approvals a ON a.rule_id=r.id
JOIN public.business_gst_rules later ON later.id>r.id AND later.supply_key=r.supply_key
  AND daterange(r.valid_from,r.valid_until,'[)') && daterange(later.valid_from,later.valid_until,'[)')
JOIN public.business_gst_approvals b ON b.rule_id=later.id;

SELECT id FROM public.business_invoices WHERE issued_at IS NOT NULL
  AND (invoice_number IS NULL OR issued_by=prepared_by);
SELECT id FROM public.business_settlement_statements s
WHERE NOT EXISTS (SELECT 1 FROM public.business_settlement_sources p WHERE p.statement_id=s.id)
  OR NOT EXISTS (SELECT 1 FROM public.business_settlement_events e WHERE e.statement_id=s.id AND revision=1 AND state='frozen');
SELECT id FROM public.business_payout_runs r WHERE NOT EXISTS
  (SELECT 1 FROM public.business_payout_run_members m WHERE m.run_id=r.id);
SELECT permission,count(*) FROM public.business_finance_permissions GROUP BY permission ORDER BY permission;

-- Source: 12_SETTLEMENT_CONTROLS.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='5s';

ALTER TABLE public.business_finance_permissions DROP CONSTRAINT business_finance_permissions_permission_check;
ALTER TABLE public.business_finance_permissions ADD CONSTRAINT business_finance_permissions_permission_check
  CHECK (permission IN ('tax_prepare','tax_approve','invoice_prepare','invoice_issue','invoice_read',
    'settlement_prepare','settlement_approve','payout_run_approve'));

ALTER TABLE public.business_settlement_statements
  ADD COLUMN supersedes_id uuid UNIQUE REFERENCES public.business_settlement_statements(id),
  ADD COLUMN source_owner_id uuid REFERENCES public.business_settlement_statements(id),
  ADD CONSTRAINT business_statement_source_lineage CHECK ((supersedes_id IS NULL)=(source_owner_id IS NULL));
DO $$
DECLARE period_constraint name;
BEGIN
  SELECT conname INTO STRICT period_constraint FROM pg_constraint
  WHERE conrelid='public.business_settlement_statements'::regclass
    AND pg_get_constraintdef(oid)='UNIQUE (kind, payee_id, period_start, period_end)';
  EXECUTE format('ALTER TABLE public.business_settlement_statements DROP CONSTRAINT %I', period_constraint);
END $$;
CREATE UNIQUE INDEX business_settlement_initial_period_idx ON public.business_settlement_statements(kind,payee_id,period_start,period_end)
  WHERE supersedes_id IS NULL;
ALTER TABLE public.business_settlement_events DROP CONSTRAINT business_settlement_events_state_check;
ALTER TABLE public.business_settlement_events ADD CONSTRAINT business_settlement_events_state_check
  CHECK (state IN ('frozen','approved','held','failed','paid','superseded'));

CREATE TABLE public.business_payout_run_approvals (
  run_id uuid PRIMARY KEY REFERENCES public.business_payout_runs(id),
  checker_id text NOT NULL,
  reference text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION public.guard_business_payout_run_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.business_payout_runs WHERE id=NEW.run_id AND maker_id=NEW.checker_id) THEN
    RAISE EXCEPTION 'Payout run must be approved by a different operator' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_payout_run_approval_guard BEFORE INSERT ON public.business_payout_run_approvals
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_payout_run_approval();
CREATE TRIGGER business_payout_run_approval_immutable BEFORE UPDATE OR DELETE ON public.business_payout_run_approvals
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
REVOKE ALL ON public.business_payout_run_approvals FROM PUBLIC;

-- Source: 13_ONBOARDING_RETENTION.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='5s';
ALTER TABLE public.business_operations_permissions DROP CONSTRAINT business_operations_permissions_permission_check;
ALTER TABLE public.business_operations_permissions ADD CONSTRAINT business_operations_permissions_permission_check
  CHECK (permission IN ('invite','scan','read_evidence','review','approve','retention'));

ALTER TABLE public.business_onboarding_submissions ALTER COLUMN sealed_data DROP NOT NULL;
ALTER TABLE public.business_onboarding_submissions ADD COLUMN purged_at timestamptz;
ALTER TABLE public.business_onboarding_submissions ADD CONSTRAINT business_onboarding_submission_purge_state
  CHECK ((sealed_data IS NULL)=(purged_at IS NOT NULL));
CREATE TABLE public.business_onboarding_retention_holds (
  case_id uuid PRIMARY KEY REFERENCES public.business_onboarding_cases(id),
  reference text NOT NULL CHECK (length(btrim(reference))>=6),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.business_onboarding_retention_holds FROM PUBLIC;
CREATE FUNCTION public.lock_business_retention_case() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM public.business_onboarding_cases WHERE id=NEW.case_id FOR UPDATE;
  RETURN NEW;
END $$;
CREATE TRIGGER business_retention_case_lock BEFORE INSERT ON public.business_onboarding_retention_holds
  FOR EACH ROW EXECUTE FUNCTION public.lock_business_retention_case();

CREATE FUNCTION public.guard_business_submission_retention() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    PERFORM 1 FROM public.business_onboarding_cases WHERE id=OLD.case_id FOR UPDATE;
  END IF;
  IF TG_OP='UPDATE' AND OLD.purged_at IS NULL AND NEW.purged_at IS NOT NULL AND NEW.sealed_data IS NULL
    AND (to_jsonb(OLD)-'purged_at'-'sealed_data') = (to_jsonb(NEW)-'purged_at'-'sealed_data')
    AND EXISTS (SELECT 1 FROM public.business_onboarding_cases c WHERE c.id=OLD.case_id
      AND c.state='rejected' AND c.approval_state='pending')
    AND NOT EXISTS (SELECT 1 FROM public.business_onboarding_retention_holds h WHERE h.case_id=OLD.case_id) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Application submission history can only be purged under its approved retention policy' USING ERRCODE='23514';
END $$;
DROP TRIGGER business_submissions_immutable ON public.business_onboarding_submissions;
CREATE TRIGGER business_submissions_immutable BEFORE UPDATE OR DELETE ON public.business_onboarding_submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_submission_retention();

-- Source: 14_INVOICE_ARTIFACTS.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='5s';
CREATE UNIQUE INDEX business_customer_invoice_order_issuer_idx ON public.business_invoices(order_id,issuer_gstin) WHERE kind='customer';
CREATE TABLE public.business_invoice_artifacts (
  invoice_id uuid PRIMARY KEY REFERENCES public.business_invoices(id),
  pdf_bytes bytea NOT NULL CHECK (octet_length(pdf_bytes) BETWEEN 5 AND 10485760 AND substring(pdf_bytes FROM 1 FOR 5)=decode('255044462d','hex')),
  pdf_sha256 text NOT NULL CHECK (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER business_invoice_artifact_immutable BEFORE UPDATE OR DELETE ON public.business_invoice_artifacts
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
REVOKE ALL ON public.business_invoice_artifacts FROM PUBLIC;

-- Source: 15_GAP_CLOSURE_POSTFLIGHT.sql
SET LOCAL search_path=public,pg_catalog;
SELECT s.id AS inconsistent_replacement
FROM public.business_settlement_statements s
JOIN public.business_settlement_statements parent ON parent.id=s.supersedes_id
WHERE s.source_owner_id<>coalesce(parent.source_owner_id,parent.id)
  OR (s.kind,s.payee_id,s.period_start,s.period_end) IS DISTINCT FROM
     (parent.kind,parent.payee_id,parent.period_start,parent.period_end)
  OR NOT EXISTS (SELECT 1 FROM public.business_settlement_events e
    WHERE e.statement_id=parent.id AND e.state='superseded')
  OR EXISTS (SELECT 1 FROM public.business_settlement_sources original
    WHERE original.statement_id=s.source_owner_id AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(s.snapshot) line
      WHERE line->>'id'=original.source_id AND line->>'kind'=original.source_kind))
  OR EXISTS (SELECT 1 FROM jsonb_array_elements(s.snapshot) line WHERE NOT EXISTS (
    SELECT 1 FROM public.business_settlement_sources original WHERE original.statement_id=s.source_owner_id
      AND original.source_id=line->>'id' AND original.source_kind=line->>'kind'));

SELECT a.run_id AS self_approved_payout_run FROM public.business_payout_run_approvals a
JOIN public.business_payout_runs r ON a.run_id=r.id WHERE a.checker_id=r.maker_id;

SELECT order_id,issuer_gstin,count(*) AS duplicate_customer_invoices FROM public.business_invoices
WHERE kind='customer' GROUP BY order_id,issuer_gstin HAVING count(*)>1;

SELECT s.case_id,s.requirement,s.revision AS incorrect_purge FROM public.business_onboarding_submissions s
JOIN public.business_onboarding_cases c ON c.id=s.case_id
WHERE s.purged_at IS NOT NULL AND (s.sealed_data IS NOT NULL OR c.state<>'rejected' OR c.approval_state<>'pending');

SELECT conrelid::regclass AS relation,conname,pg_get_constraintdef(oid)
FROM pg_constraint WHERE conrelid IN ('public.business_settlement_statements'::regclass,
  'public.business_payout_run_approvals'::regclass,'public.business_onboarding_retention_holds'::regclass,
  'public.business_onboarding_submissions'::regclass)
ORDER BY 1,2;

COMMIT;

SELECT current_database() AS upgraded_database,'Business Operations schema installed' AS result;
