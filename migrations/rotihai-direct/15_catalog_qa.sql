-- Optional, manual QA only after 14. No connection is authorized by this migration.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.wa_settings WHERE environment='qa') OR
    EXISTS(SELECT 1 FROM public.wa_settings WHERE environment<>'qa') THEN
  RAISE EXCEPTION 'Direct QA only';
 END IF;
END $$;
CREATE TABLE public.wa_catalog_bindings(
 connection_id uuid PRIMARY KEY REFERENCES public.wa_connections(id),
 chef_id text NOT NULL UNIQUE REFERENCES public.chefs(id),
 waba text NOT NULL UNIQUE CHECK(waba ~ '^[1-9][0-9]{4,23}$'),
 phone text NOT NULL UNIQUE CHECK(phone ~ '^[1-9][0-9]{4,23}$'),
 business text NOT NULL CHECK(business ~ '^[1-9][0-9]{4,23}$'),
 catalog text NOT NULL UNIQUE CHECK(catalog ~ '^[1-9][0-9]{4,23}$'),
 address_flow text CHECK(address_flow ~ '^[1-9][0-9]{4,23}$'),
 authorization_ref text NOT NULL CHECK(length(trim(authorization_ref)) BETWEEN 5 AND 180),
 enabled boolean NOT NULL DEFAULT false,
 eligible_categories text[] NOT NULL DEFAULT '{}',
 showcase boolean NOT NULL DEFAULT false,
 synced_at timestamptz, checked_at timestamptz, due_at timestamptz NOT NULL DEFAULT now(),
 failures int NOT NULL DEFAULT 0, result text NOT NULL DEFAULT 'pending',
 item_count int NOT NULL DEFAULT 0, fingerprint text, lease uuid
);
ALTER TABLE public.wa_catalog_bindings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wa_catalog_bindings FROM PUBLIC;
COMMIT;
-- Rollback: disable the worker flag, leave this table in place for audit.
