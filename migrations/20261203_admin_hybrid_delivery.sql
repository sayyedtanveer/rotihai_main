-- Admin-only hybrid delivery configuration. Review and apply manually after approval.
-- This creates no active policy rows and makes no changes to existing tables.
BEGIN;

CREATE TABLE public.hybrid_delivery_policy_revisions (
  policy_id uuid NOT NULL,
  kind text NOT NULL,
  policy_key varchar(150) NOT NULL,
  version integer NOT NULL,
  status text NOT NULL,
  effective_at timestamptz,
  reason text NOT NULL,
  config jsonb NOT NULL,
  updated_by varchar NOT NULL,
  approved_by varchar,
  policy_references jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hybrid_policy_revision_pk PRIMARY KEY (kind, policy_key, version),
  CONSTRAINT hybrid_policy_kind_chk CHECK (kind IN ('businessType', 'customerPricing', 'hotelPayout', 'riderFunding', 'vendor')),
  CONSTRAINT hybrid_policy_status_chk CHECK (status IN ('draft', 'approved', 'disabled')),
  CONSTRAINT hybrid_policy_version_chk CHECK (version > 0),
  CONSTRAINT hybrid_policy_approver_chk CHECK (
    (status = 'approved' AND approved_by IS NOT NULL AND effective_at IS NOT NULL)
    OR (status <> 'approved' AND approved_by IS NULL)
  ),
  CONSTRAINT hybrid_policy_config_chk CHECK (
    jsonb_typeof(config) = 'object' AND (policy_references IS NULL OR jsonb_typeof(policy_references) = 'object')
  ),
  CONSTRAINT hybrid_policy_reason_chk CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  CONSTRAINT hybrid_policy_key_chk CHECK (
    length(btrim(policy_key)) > 0 AND (kind NOT IN ('customerPricing', 'riderFunding') OR policy_key = 'default')
  )
);

-- The primary key supports current/history reads. Pin financial versions by stable policy ID.
CREATE UNIQUE INDEX hybrid_policy_identity_version_uq
  ON public.hybrid_delivery_policy_revisions (policy_id, version);

CREATE FUNCTION public.reject_hybrid_delivery_policy_revision_changes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Hybrid delivery policy history is append-only';
END;
$$;

CREATE TRIGGER hybrid_policy_revisions_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON public.hybrid_delivery_policy_revisions
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_hybrid_delivery_policy_revision_changes();

COMMIT;
