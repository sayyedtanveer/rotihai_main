-- Review and run manually on the intended QA database before enabling workforce email OTP.
-- Existing emails are left unverified. Email changes remove the previous verification.
BEGIN;

ALTER TABLE public.partner_users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
ALTER TABLE public.delivery_personnel ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS partner_users_verified_email_idx
  ON public.partner_users (lower(btrim(email))) WHERE email_verified_at IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS delivery_personnel_verified_email_idx
  ON public.delivery_personnel (lower(btrim(email))) WHERE email_verified_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.reset_workforce_email_verification()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF lower(btrim(NEW.email)) IS DISTINCT FROM lower(btrim(OLD.email)) THEN
    NEW.email_verified_at := NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS reset_partner_email_verification ON public.partner_users;
CREATE TRIGGER reset_partner_email_verification BEFORE UPDATE OF email ON public.partner_users
  FOR EACH ROW EXECUTE FUNCTION public.reset_workforce_email_verification();

DROP TRIGGER IF EXISTS reset_rider_email_verification ON public.delivery_personnel;
CREATE TRIGGER reset_rider_email_verification BEFORE UPDATE OF email ON public.delivery_personnel
  FOR EACH ROW EXECUTE FUNCTION public.reset_workforce_email_verification();

COMMIT;
