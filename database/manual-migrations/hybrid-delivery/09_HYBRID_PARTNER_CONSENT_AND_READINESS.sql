-- Review and execute manually after the Hybrid and O1 Business Operations schema.
BEGIN;

DO $check$
BEGIN
  IF to_regclass('public.hybrid_delivery_policy_revisions') IS NULL
    OR to_regclass('public.business_onboarding_agreement_versions') IS NULL
    OR to_regclass('public.business_onboarding_acceptances') IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.chefs'::regclass
      AND attname = 'onboarding_required' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'Install and verify the Hybrid and O1 Partner schema first';
  END IF;
END
$check$;

ALTER TABLE public.business_onboarding_agreement_versions
  DROP CONSTRAINT business_onboarding_agreement_versions_kind_check,
  ADD COLUMN hybrid_chef_id text REFERENCES public.chefs(id),
  ADD COLUMN hybrid_policy_digest text,
  ADD COLUMN hybrid_terms jsonb,
  ADD COLUMN hybrid_publication_reason text,
  ADD CONSTRAINT business_onboarding_agreements_scope CHECK (
    (kind IN ('partner','rider') AND hybrid_chef_id IS NULL AND hybrid_policy_digest IS NULL AND hybrid_terms IS NULL AND hybrid_publication_reason IS NULL)
    OR (kind = 'hybrid_delivery' AND hybrid_chef_id IS NOT NULL AND policy_reference IS NOT NULL
      AND hybrid_policy_digest IS NOT NULL AND hybrid_policy_digest ~ '^[0-9a-f]{64}$'
      AND hybrid_terms IS NOT NULL AND jsonb_typeof(hybrid_terms) = 'object'
      AND hybrid_publication_reason IS NOT NULL AND length(btrim(hybrid_publication_reason)) BETWEEN 8 AND 500)
  );

CREATE INDEX hybrid_o1_agreement_vendor_idx
  ON public.business_onboarding_agreement_versions(hybrid_chef_id, version DESC)
  WHERE kind = 'hybrid_delivery';

-- The invite-only O1 acceptance has a mandatory invite FK and a mandatory
-- legal-identity submission FK. Authenticated existing partners need their own
-- signer evidence without fabricating either prerequisite.
CREATE TABLE public.hybrid_delivery_partner_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chef_id text NOT NULL REFERENCES public.chefs(id),
  agreement_id uuid REFERENCES public.business_onboarding_agreement_versions(id),
  kind text NOT NULL CHECK (kind IN ('accepted','approved','revoked','available','paused')),
  actor_role text NOT NULL CHECK (actor_role IN ('partner','admin')),
  actor_id text NOT NULL,
  case_id uuid REFERENCES public.business_onboarding_cases(id),
  identity_revision integer CHECK (identity_revision > 0),
  content_digest text CHECK (content_digest ~ '^[0-9a-f]{64}$'),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((kind IN ('accepted','approved','revoked')) = (agreement_id IS NOT NULL)),
  CHECK ((kind IN ('approved','revoked')) = (actor_role = 'admin')),
  CHECK ((kind = 'accepted') = (content_digest IS NOT NULL)),
  CHECK ((case_id IS NULL) = (identity_revision IS NULL))
);
CREATE INDEX hybrid_partner_latest_event_idx
  ON public.hybrid_delivery_partner_events(chef_id, kind, id DESC);
CREATE INDEX hybrid_partner_agreement_event_idx
  ON public.hybrid_delivery_partner_events(agreement_id, id DESC)
  WHERE agreement_id IS NOT NULL;

CREATE FUNCTION public.protect_hybrid_partner_event() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Hybrid Partner events are append-only';
  END IF;
  IF NEW.agreement_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.business_onboarding_agreement_versions a
    WHERE a.id = NEW.agreement_id AND a.kind = 'hybrid_delivery' AND a.hybrid_chef_id = NEW.chef_id
      AND (NEW.kind <> 'accepted' OR a.content_digest = NEW.content_digest)
  ) THEN
    RAISE EXCEPTION 'Hybrid event scope or agreement digest does not match';
  END IF;
  RETURN NEW;
END
$body$;
CREATE TRIGGER hybrid_partner_event_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.hybrid_delivery_partner_events
  FOR EACH ROW EXECUTE FUNCTION public.protect_hybrid_partner_event();

COMMIT;
