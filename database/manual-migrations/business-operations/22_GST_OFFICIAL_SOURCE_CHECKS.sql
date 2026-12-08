BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.business_gst_source_checks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_key text NOT NULL CHECK (length(source_key) BETWEEN 1 AND 100),
  official_url text NOT NULL CHECK (official_url LIKE 'https://%'),
  state text NOT NULL CHECK (state IN ('baseline','unchanged','changed','unavailable')),
  content_sha256 text CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  checked_by text NOT NULL CHECK (length(checked_by)>0),
  checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((state='unavailable')=(content_sha256 IS NULL))
);
CREATE INDEX business_gst_source_checks_recent ON public.business_gst_source_checks(source_key,id DESC);
CREATE TRIGGER business_gst_source_checks_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
ON public.business_gst_source_checks FOR EACH STATEMENT EXECUTE FUNCTION public.reject_business_audit_change();
REVOKE ALL ON public.business_gst_source_checks FROM PUBLIC;

COMMIT;
