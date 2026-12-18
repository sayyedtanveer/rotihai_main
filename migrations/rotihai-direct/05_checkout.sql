-- P3 manual, one-time additive install. Stop if wa_checkouts already exists.
-- Review 06 first. No backfill, payment activation or edits to existing business rows.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
CREATE TABLE public.wa_checkouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES public.wa_connections(id),
  conversation_id uuid NOT NULL,
  cart_revision integer NOT NULL CHECK (cart_revision >= 0),
  session_version integer NOT NULL CHECK (session_version > 0),
  capability_hash text NOT NULL UNIQUE CHECK (capability_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
  customer_id varchar REFERENCES public.users(id),
  review_id varchar UNIQUE REFERENCES public.checkout_quotes(id),
  order_id varchar UNIQUE REFERENCES public.orders(id),
  consent_at timestamptz,
  last_notice text,
  checked_at timestamptz,
  UNIQUE (conversation_id, cart_revision),
  FOREIGN KEY (connection_id, conversation_id)
    REFERENCES public.wa_conversations(connection_id, id),
  CONSTRAINT wa_claim_pair CHECK ((customer_id IS NULL) = (review_id IS NULL)),
  CONSTRAINT wa_order_consent CHECK (
    (order_id IS NULL AND consent_at IS NULL) OR
    (order_id IS NOT NULL AND customer_id IS NOT NULL AND consent_at IS NOT NULL
      AND consent_at < expires_at)
  )
);
ALTER TABLE public.wa_checkouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.wa_checkouts FROM PUBLIC;
-- Match P1 when a local installation has client roles with default privileges.
DO $acl$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.wa_checkouts FROM %I',r);
    END IF;
  END LOOP;
END
$acl$;
CREATE INDEX wa_checkout_owner ON public.wa_checkouts(customer_id,id);
CREATE INDEX wa_checkout_events ON public.wa_checkouts(checked_at NULLS FIRST)
  WHERE order_id IS NOT NULL;
CREATE INDEX wa_checkout_expiry ON public.wa_checkouts(expires_at)
  WHERE order_id IS NULL;
COMMIT;
