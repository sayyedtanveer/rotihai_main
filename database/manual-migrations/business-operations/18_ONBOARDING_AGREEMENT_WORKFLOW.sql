BEGIN;
SET LOCAL lock_timeout = '5s';

-- Existing agreement versions and acceptance rows remain the published record.
CREATE TABLE public.business_onboarding_agreement_drafts (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('partner','rider')),
  terms text NOT NULL CHECK (char_length(btrim(terms)) BETWEEN 40 AND 20000),
  content_digest text NOT NULL CHECK (content_digest ~ '^[0-9a-f]{64}$'),
  effective_from timestamptz NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  approved_at timestamptz,
  approved_by text,
  approval_reference text CHECK (char_length(btrim(approval_reference)) BETWEEN 3 AND 250),
  published_at timestamptz,
  published_by text,
  published_id uuid UNIQUE REFERENCES public.business_onboarding_agreement_versions(id),
  CHECK ((approved_at IS NULL) = (approved_by IS NULL) AND
         (approved_at IS NULL) = (approval_reference IS NULL)),
  CHECK (approved_at IS NULL OR (submitted_at IS NOT NULL AND created_by <> approved_by)),
  CHECK ((published_at IS NULL) = (published_by IS NULL) AND
         (published_at IS NULL) = (published_id IS NULL)),
  CHECK (published_at IS NULL OR (approved_at IS NOT NULL AND published_id = id))
);

CREATE FUNCTION public.protect_onboarding_agreement_workflow() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Agreement workflow history is retained' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.revision <> 1 OR NEW.submitted_at IS NOT NULL OR NEW.approved_at IS NOT NULL OR NEW.published_at IS NOT NULL THEN
      RAISE EXCEPTION 'An agreement must begin as a draft' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.published_at IS NOT NULL OR NEW.revision <> OLD.revision + 1 OR
     ROW(NEW.id, NEW.kind, NEW.created_by, NEW.created_at) IS DISTINCT FROM
     ROW(OLD.id, OLD.kind, OLD.created_by, OLD.created_at) OR
     (OLD.submitted_at IS NOT NULL AND ROW(NEW.terms, NEW.content_digest, NEW.effective_from, NEW.submitted_at)
      IS DISTINCT FROM ROW(OLD.terms, OLD.content_digest, OLD.effective_from, OLD.submitted_at)) OR
     (OLD.approved_at IS NOT NULL AND ROW(NEW.approved_at, NEW.approved_by, NEW.approval_reference)
      IS DISTINCT FROM ROW(OLD.approved_at, OLD.approved_by, OLD.approval_reference)) OR
     (OLD.submitted_at IS NULL AND NEW.approved_at IS NOT NULL) OR
     (OLD.approved_at IS NULL AND NEW.published_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Agreement workflow history cannot be rewritten or skipped' USING ERRCODE = '23514';
  END IF;
  IF NEW.published_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.business_onboarding_agreement_versions AS v
    WHERE v.id = NEW.published_id AND v.kind = NEW.kind AND v.terms = NEW.terms
      AND v.content_digest = NEW.content_digest AND v.effective_from = NEW.effective_from
      AND v.approved_by = NEW.approved_by
  ) THEN
    RAISE EXCEPTION 'Publication must match the approved agreement' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER business_agreement_workflow_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.business_onboarding_agreement_drafts
FOR EACH ROW EXECUTE FUNCTION public.protect_onboarding_agreement_workflow();

-- Require an approved, linked workflow record even if an older API process is still running.
-- Existing records are untouched. Hotel Hybrid agreement publication is independent.
CREATE FUNCTION public.require_onboarding_publication_history() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind IN ('partner','rider') AND NOT EXISTS (
    SELECT 1 FROM public.business_onboarding_agreement_drafts d
    WHERE d.published_id = NEW.id AND d.approved_at IS NOT NULL AND d.published_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Onboarding agreement publication requires the approved workflow record' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER business_agreement_publication_guard
AFTER INSERT ON public.business_onboarding_agreement_versions
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
EXECUTE FUNCTION public.require_onboarding_publication_history();

REVOKE ALL ON public.business_onboarding_agreement_drafts FROM PUBLIC;
COMMIT;
