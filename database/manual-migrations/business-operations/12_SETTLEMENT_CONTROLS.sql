BEGIN;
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
COMMIT;
