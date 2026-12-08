BEGIN;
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
COMMIT;
