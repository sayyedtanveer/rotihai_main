-- Run through an approved operator connection. Fill in the verified inputs locally.
BEGIN;
SET LOCAL search_path=pg_catalog,public;
SET LOCAL lock_timeout='5s';
DO $recovery$
DECLARE
  expected_database constant text := 'REPLACE_WITH_DATABASE_NAME';
  expected_server_port constant integer := 0;
  verified_account_id constant text := 'REPLACE_WITH_VERIFIED_ACCOUNT_ID';
  operator_reference constant text := 'REPLACE_WITH_VERIFIED_OPERATOR_REFERENCE';
  new_hash constant text := 'REPLACE_WITH_BCRYPT_HASH';
  account_name text;
BEGIN
  IF current_database() <> expected_database OR current_setting('port')::integer <> expected_server_port
     OR operator_reference LIKE 'REPLACE_WITH_%' OR length(operator_reference) NOT BETWEEN 6 AND 200 THEN
    RAISE EXCEPTION 'Verify the target database, server port and operator reference.';
  END IF;
  IF new_hash !~ '^[$]2[ab][$](10|11|12|13|14)[$][./A-Za-z0-9]{53}$' THEN
    RAISE EXCEPTION 'Supply an approved bcrypt password hash.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rotihai.admin.access', 0));
  UPDATE public.admin_users SET password_hash=new_hash,session_version=session_version+1,access_revision=access_revision+1
    WHERE id=verified_account_id AND role='super_admin' AND access_disabled_at IS NULL RETURNING username INTO account_name;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verified Super Admin account unavailable.'; END IF;
  INSERT INTO public.admin_access_events(actor_name,target_id,target_name,action,reason,after_state)
    VALUES (session_user,verified_account_id,account_name,'account_recovery',operator_reference,'{"sessionsRevoked":true}'::jsonb);
END $recovery$;
COMMIT;

