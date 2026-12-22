-- Run manually on the approved QA database after 32_WORKFORCE_EMAIL_OTP.sql.
-- Taking an email-first application does not reserve an unverified phone number.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'public.delivery_personnel'::regclass
    AND conname = 'delivery_contact_required_for_operations') THEN
    ALTER TABLE public.delivery_personnel ADD CONSTRAINT delivery_contact_required_for_operations
      CHECK (phone IS NOT NULL OR (onboarding_required IS TRUE AND is_active IS FALSE));
  END IF;
END $$;

ALTER TABLE public.delivery_personnel ALTER COLUMN phone DROP NOT NULL;

COMMIT;
