BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.business_onboarding_agreement_drafts
  ALTER COLUMN effective_from DROP NOT NULL,
  ADD COLUMN superseded_scheduled_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  ADD CONSTRAINT business_agreement_schedule_targets_check CHECK (
    array_position(superseded_scheduled_ids, NULL::uuid) IS NULL
    AND (effective_from IS NULL OR cardinality(superseded_scheduled_ids) = 0)
  );

CREATE OR REPLACE FUNCTION public.protect_onboarding_agreement_workflow() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  pending_ids uuid[];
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
     (OLD.submitted_at IS NOT NULL AND
      ROW(NEW.terms, NEW.content_digest, NEW.effective_from, NEW.superseded_scheduled_ids, NEW.submitted_at)
      IS DISTINCT FROM ROW(OLD.terms, OLD.content_digest, OLD.effective_from, OLD.superseded_scheduled_ids, OLD.submitted_at)) OR
     (OLD.approved_at IS NOT NULL AND ROW(NEW.approved_at, NEW.approved_by, NEW.approval_reference)
      IS DISTINCT FROM ROW(OLD.approved_at, OLD.approved_by, OLD.approval_reference)) OR
     (OLD.submitted_at IS NULL AND NEW.approved_at IS NOT NULL) OR
     (OLD.approved_at IS NULL AND NEW.published_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Agreement workflow history cannot be rewritten or skipped' USING ERRCODE = '23514';
  END IF;
  IF NEW.published_id IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('rotihai:onboarding-agreement:' || NEW.kind, 0));
  IF NOT EXISTS (
    SELECT 1 FROM public.business_onboarding_agreement_versions AS v
    WHERE v.id = NEW.published_id AND v.kind = NEW.kind AND v.terms = NEW.terms
      AND v.content_digest = NEW.content_digest
      AND v.effective_from = coalesce(NEW.effective_from, NEW.published_at)
      AND v.effective_from >= NEW.approved_at AND v.approved_by = NEW.approved_by
  ) THEN
    RAISE EXCEPTION 'Publication must match the approved agreement' USING ERRCODE = '23514';
  END IF;

  IF NEW.effective_from IS NULL THEN
    SELECT coalesce(array_agg(v.id ORDER BY v.id), '{}'::uuid[])
    INTO pending_ids
    FROM public.business_onboarding_agreement_versions v
    WHERE v.kind = NEW.kind AND v.id <> NEW.published_id AND v.effective_from > NEW.published_at
      AND NOT EXISTS (
        SELECT 1 FROM public.business_onboarding_agreement_drafts other
        WHERE other.published_id IS NOT NULL AND v.id = ANY(other.superseded_scheduled_ids)
      );
    IF NEW.superseded_scheduled_ids IS DISTINCT FROM pending_ids THEN
      RAISE EXCEPTION 'The schedule changed since the reviewed draft was submitted' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
