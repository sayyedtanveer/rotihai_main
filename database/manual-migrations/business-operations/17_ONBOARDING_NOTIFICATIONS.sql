BEGIN;

CREATE TABLE IF NOT EXISTS public.business_onboarding_notification_reads (
  admin_id text NOT NULL,
  event_key text NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (admin_id, event_key)
);

CREATE TABLE IF NOT EXISTS public.business_onboarding_email_deliveries (
  case_id uuid NOT NULL,
  revision integer NOT NULL,
  recipient text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  provider_id text,
  accepted_at timestamptz,
  PRIMARY KEY (case_id, revision, recipient),
  FOREIGN KEY (case_id, revision) REFERENCES public.business_onboarding_events(case_id, revision)
);

COMMIT;
