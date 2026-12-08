BEGIN;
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
COMMIT;
