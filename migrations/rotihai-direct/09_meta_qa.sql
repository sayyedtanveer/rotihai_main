-- Manual, after 01-08. Verify names using 10 before applying. No seed or enablement.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.wa_connections
  DROP CONSTRAINT wa_connections_provider_check,
  DROP CONSTRAINT wa_connections_business_account_id_check,
  DROP CONSTRAINT wa_connections_phone_number_id_check,
  DROP CONSTRAINT wa_connections_environment_provider_business_account_id_key,
  ADD CONSTRAINT wa_provider_scope CHECK (
    (provider='mock' AND business_account_id ~ '^test-[a-z0-9-]{1,48}$'
      AND phone_number_id ~ '^test-[a-z0-9-]{1,48}$')
    OR (provider='meta_qa' AND environment='qa' AND chef_id LIKE 'RH-DIRECT-TEST-%'
      AND business_account_id ~ '^[1-9][0-9]{4,23}$'
      AND phone_number_id ~ '^[1-9][0-9]{4,23}$'));
-- Multiple numbers may share a WABA. Retain the original phone uniqueness constraint.
CREATE UNIQUE INDEX wa_mock_account ON public.wa_connections(environment,business_account_id)
  WHERE provider='mock';
COMMIT;
