-- Hosted QA only. Apply after 09 and the Direct checkout and commerce migrations.
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.wa_settings WHERE environment = 'qa')
     OR EXISTS (SELECT 1 FROM public.wa_settings WHERE environment <> 'qa') THEN
    RAISE EXCEPTION 'A hosted Direct QA database is required';
  END IF;
END
$$;

ALTER TABLE public.wa_connections
  ADD COLUMN shared_qa boolean NOT NULL DEFAULT false,
  DROP CONSTRAINT wa_provider_scope,
  DROP CONSTRAINT wa_connections_environment_provider_phone_number_id_key,
  ADD CONSTRAINT wa_provider_scope CHECK (
    (provider = 'mock' AND NOT shared_qa
       AND business_account_id ~ '^test-[a-z0-9-]{1,48}$'
       AND phone_number_id ~ '^test-[a-z0-9-]{1,48}$')
    OR (provider = 'meta_qa' AND environment = 'qa'
       AND (shared_qa OR chef_id LIKE 'RH-DIRECT-TEST-%')
       AND business_account_id ~ '^[1-9][0-9]{4,23}$'
       AND phone_number_id ~ '^[1-9][0-9]{4,23}$')
  ),
  ADD CONSTRAINT wa_connection_shared_qa_key UNIQUE (id, shared_qa);

CREATE UNIQUE INDEX wa_nonshared_phone
  ON public.wa_connections (environment, provider, phone_number_id)
  WHERE NOT shared_qa;

-- Tester identifiers are generated from the QA allowlist and the existing subject key.
-- One current connection per tester. Reject inbound messages dated before its assignment.
CREATE TABLE public.wa_qa_tester_routes (
  tester_key text PRIMARY KEY CHECK (tester_key ~ '^[a-f0-9]{64}$'),
  connection_id uuid NOT NULL,
  shared_qa boolean NOT NULL DEFAULT true CHECK (shared_qa),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (connection_id, shared_qa) REFERENCES public.wa_connections (id, shared_qa)
);
ALTER TABLE public.wa_qa_tester_routes ENABLE ROW LEVEL SECURITY;
COMMIT;
