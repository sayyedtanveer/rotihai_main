BEGIN;
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS reset_digest text,
  ADD COLUMN IF NOT EXISTS reset_expires_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS admin_users_reset_digest_idx ON public.admin_users(reset_digest) WHERE reset_digest IS NOT NULL;
CREATE OR REPLACE FUNCTION public.invalidate_admin_recovery_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.reset_digest := NULL;
  NEW.reset_expires_at := NULL;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS invalidate_admin_recovery_code ON public.admin_users;
CREATE TRIGGER invalidate_admin_recovery_code BEFORE UPDATE OF password_hash, session_version, email ON public.admin_users
  FOR EACH ROW EXECUTE FUNCTION public.invalidate_admin_recovery_code();
COMMIT;

