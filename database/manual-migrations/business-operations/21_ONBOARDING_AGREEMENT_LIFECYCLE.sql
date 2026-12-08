BEGIN;
SET LOCAL lock_timeout = '5s';

-- Published terms, draft snapshots and acceptances remain in their existing tables.
CREATE TABLE public.business_onboarding_agreement_lifecycle_events (
  id uuid PRIMARY KEY,
  action text NOT NULL,
  draft_id uuid UNIQUE REFERENCES public.business_onboarding_agreement_drafts(id),
  version_id uuid UNIQUE REFERENCES public.business_onboarding_agreement_versions(id),
  successor_id uuid UNIQUE REFERENCES public.business_onboarding_agreement_drafts(id),
  source_revision integer CHECK (source_revision > 0),
  actor_id text NOT NULL,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  from_state text NOT NULL,
  to_state text NOT NULL,
  CHECK ((
    (action = 'cancel' AND draft_id IS NULL AND version_id IS NOT NULL
      AND successor_id IS NULL AND source_revision IS NULL
      AND from_state = 'Scheduled' AND to_state = 'Schedule cancelled')
    OR (draft_id IS NOT NULL AND version_id IS NULL AND source_revision IS NOT NULL AND (
      (action = 'discard' AND successor_id IS NULL AND from_state = 'Draft' AND to_state = 'Discarded')
      OR (action = 'withdraw' AND successor_id IS NOT NULL AND from_state = 'Under review' AND to_state = 'Withdrawn from review')
      OR (action = 'return_for_revision' AND successor_id IS NOT NULL AND from_state = 'Approved' AND to_state = 'Returned for revision')
    ))
  ) IS TRUE),
  CHECK (draft_id IS DISTINCT FROM successor_id OR successor_id IS NULL)
);
REVOKE ALL ON public.business_onboarding_agreement_lifecycle_events FROM PUBLIC;

CREATE FUNCTION public.onboarding_agreement_schedule_excluded(agreement_id uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.business_onboarding_agreement_lifecycle_events e WHERE e.version_id = agreement_id
  ) OR EXISTS (
    SELECT 1 FROM public.business_onboarding_agreement_drafts replacement
    WHERE replacement.published_id IS NOT NULL AND agreement_id = ANY(replacement.superseded_scheduled_ids)
  );
$$;

CREATE FUNCTION public.protect_onboarding_agreement_lifecycle_event() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  agreement public.business_onboarding_agreement_versions%ROWTYPE;
  source public.business_onboarding_agreement_drafts%ROWTYPE;
  successor public.business_onboarding_agreement_drafts%ROWTYPE;
  current_state text;
BEGIN
  IF NEW.action = 'cancel' THEN
    SELECT * INTO agreement FROM public.business_onboarding_agreement_versions WHERE id = NEW.version_id;
    IF NOT FOUND OR agreement.kind NOT IN ('partner','rider') THEN
      RAISE EXCEPTION 'Scheduled onboarding agreement not found' USING ERRCODE = '23514', CONSTRAINT = 'agreement_cancel_state';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('rotihai:onboarding-agreement:' || agreement.kind, 0));
    IF agreement.effective_from <= clock_timestamp()
      OR public.onboarding_agreement_schedule_excluded(agreement.id)
      OR EXISTS (SELECT 1 FROM public.business_onboarding_acceptances a WHERE a.agreement_id = agreement.id)
    THEN
      RAISE EXCEPTION 'Only an unused future schedule can be cancelled' USING ERRCODE = '23514', CONSTRAINT = 'agreement_cancel_state';
    END IF;
  ELSE
    SELECT * INTO source FROM public.business_onboarding_agreement_drafts WHERE id = NEW.draft_id FOR UPDATE;
    current_state := CASE WHEN source.published_id IS NOT NULL THEN 'Published'
      WHEN source.approved_at IS NOT NULL THEN 'Approved'
      WHEN source.submitted_at IS NOT NULL THEN 'Under review' ELSE 'Draft' END;
    IF NOT FOUND OR NEW.source_revision IS DISTINCT FROM source.revision OR NEW.from_state <> current_state THEN
      RAISE EXCEPTION 'Draft no longer has the requested state' USING ERRCODE = '23514', CONSTRAINT = 'agreement_archived';
    END IF;
    IF NEW.successor_id IS NOT NULL THEN
      SELECT * INTO successor FROM public.business_onboarding_agreement_drafts WHERE id = NEW.successor_id FOR UPDATE;
      IF NOT FOUND OR successor.revision <> 1 OR successor.submitted_at IS NOT NULL OR
        ROW(successor.kind, successor.created_by, successor.terms, successor.content_digest, successor.effective_from, successor.superseded_scheduled_ids)
        IS DISTINCT FROM
        ROW(source.kind, source.created_by, source.terms, source.content_digest, source.effective_from, source.superseded_scheduled_ids)
      THEN
        RAISE EXCEPTION 'A revision must begin as an editable copy of the prior draft' USING ERRCODE = '23514';
      END IF;
      IF EXISTS (SELECT 1 FROM public.business_onboarding_agreement_lifecycle_events e WHERE e.draft_id = NEW.successor_id) THEN
        RAISE EXCEPTION 'A revision must point to a new draft' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  NEW.occurred_at := clock_timestamp();
  IF NEW.action = 'cancel' AND agreement.effective_from <= NEW.occurred_at THEN
    RAISE EXCEPTION 'The schedule is already effective' USING ERRCODE = '23514', CONSTRAINT = 'agreement_cancel_state';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER business_agreement_lifecycle_event_guard
BEFORE INSERT ON public.business_onboarding_agreement_lifecycle_events
FOR EACH ROW EXECUTE FUNCTION public.protect_onboarding_agreement_lifecycle_event();

CREATE TRIGGER business_agreement_lifecycle_events_immutable
BEFORE UPDATE OR DELETE ON public.business_onboarding_agreement_lifecycle_events
FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();

CREATE TRIGGER business_agreement_lifecycle_events_no_truncate
BEFORE TRUNCATE ON public.business_onboarding_agreement_lifecycle_events
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_business_audit_change();

CREATE TRIGGER business_acceptance_history_no_truncate
BEFORE TRUNCATE ON public.business_onboarding_acceptances
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_business_audit_change();

-- Prevent a stale applicant process from accepting a cancelled schedule during rollout.
CREATE FUNCTION public.protect_onboarding_acceptance_schedule() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  audience text;
BEGIN
  SELECT kind INTO audience FROM public.business_onboarding_agreement_versions WHERE id = NEW.agreement_id;
  IF audience IN ('partner','rider') THEN
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('rotihai:onboarding-agreement:' || audience, 0));
    IF public.onboarding_agreement_schedule_excluded(NEW.agreement_id) THEN
      RAISE EXCEPTION 'This agreement schedule was cancelled or replaced' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER business_acceptance_schedule_guard
BEFORE INSERT ON public.business_onboarding_acceptances
FOR EACH ROW EXECUTE FUNCTION public.protect_onboarding_acceptance_schedule();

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
  IF EXISTS (SELECT 1 FROM public.business_onboarding_agreement_lifecycle_events e WHERE e.draft_id = OLD.id) THEN
    RAISE EXCEPTION 'This draft has been archived' USING ERRCODE = '23514', CONSTRAINT = 'agreement_archived';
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

  IF NEW.effective_from IS NOT NULL AND (
    NEW.effective_from <= clock_timestamp() OR EXISTS (
      SELECT 1 FROM public.business_onboarding_agreement_versions v
      WHERE v.kind = NEW.kind AND v.id <> NEW.published_id AND v.effective_from >= NEW.effective_from
        AND NOT public.onboarding_agreement_schedule_excluded(v.id)
    )
  ) THEN
    RAISE EXCEPTION 'Publication schedule is no longer available' USING ERRCODE = '23514', CONSTRAINT = 'agreement_schedule_changed';
  END IF;

  IF NEW.effective_from IS NULL THEN
    SELECT coalesce(array_agg(v.id ORDER BY v.id), '{}'::uuid[])
    INTO pending_ids
    FROM public.business_onboarding_agreement_versions v
    WHERE v.kind = NEW.kind AND v.id <> NEW.published_id AND v.effective_from > NEW.published_at
      AND NOT public.onboarding_agreement_schedule_excluded(v.id);
    IF NEW.superseded_scheduled_ids IS DISTINCT FROM pending_ids THEN
      RAISE EXCEPTION 'The schedule changed since the reviewed draft was submitted' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
