-- Manual, additive schema for the assisted draft phase.
-- Run only after scope and role verification. Contains no legacy-record migration.
BEGIN;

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
COMMIT;
