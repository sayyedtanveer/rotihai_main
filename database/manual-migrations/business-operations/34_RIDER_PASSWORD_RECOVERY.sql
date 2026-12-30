-- Apply manually on the intended database after reviewing 32_WORKFORCE_EMAIL_OTP.sql.
-- Existing Rider rows are unchanged.
BEGIN;
ALTER TABLE public.delivery_personnel
  ADD COLUMN IF NOT EXISTS password_reset_at timestamptz;
COMMIT;
