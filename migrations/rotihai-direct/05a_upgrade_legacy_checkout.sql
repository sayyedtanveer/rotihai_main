-- Only for the earlier 05 with three CHECK constraints. Do not run after current 05.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
ALTER TABLE public.wa_checkouts
 ADD CONSTRAINT wa_checkout_session_positive CHECK (session_version>0),
 ADD CONSTRAINT wa_checkout_finite CHECK (isfinite(expires_at)),
 ADD CONSTRAINT wa_checkout_hex CHECK (capability_hash ~ '^[0-9a-f]{64}$'),
 ADD CONSTRAINT wa_claim_pair CHECK ((customer_id IS NULL) = (review_id IS NULL)),
 ADD CONSTRAINT wa_order_consent CHECK (
   (order_id IS NULL AND consent_at IS NULL) OR
   (order_id IS NOT NULL AND customer_id IS NOT NULL AND consent_at IS NOT NULL AND consent_at<expires_at)
 );
-- Retain the two redundant earlier checks for a strictly additive upgrade.
REVOKE ALL ON TABLE public.wa_checkouts FROM PUBLIC;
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
COMMIT;
