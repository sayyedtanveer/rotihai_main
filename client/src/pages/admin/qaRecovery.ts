// Only the QA operator may execute this in a signed-in SQL editor. No API accepts this script.
export const qaEditor = "https://supabase.com/dashboard/project/sxbkqyuhmpvvnybvtttc/sql/new";

export function isQaRecoverySite(origin: string, api?: string) {
  return origin === "https://rotihai-qa-frontend.onrender.com" &&
    api?.replace(/\/$/, "") === "https://rotihai-main-uzjl.onrender.com";
}

export function validQaUsername(value: string) {
  return /^[a-zA-Z0-9_.@+-]{1,50}$/.test(value);
}

// Require the approved project in the dashboard as well as the QA-only schema markers.
const qaTarget = `current_database() = 'postgres' AND current_user = 'postgres'
    AND current_setting('port')::integer = 5432
    AND EXISTS (SELECT 1 FROM public.wa_settings WHERE environment = 'qa')
    AND EXISTS (SELECT 1 FROM qa_business.switches WHERE id = 'customerCode')`;

export const qaUsernameQuery = `-- Read only. Verify QA project sxbkqyuhmpvvnybvtttc first.
SELECT username FROM public.admin_users
WHERE role = 'super_admin' AND access_disabled_at IS NULL AND NOT access_managed
  AND ${qaTarget}
ORDER BY username;`;

// QA variant of database/manual-migrations/admin-setup/05_RECOVER_SUPER_ADMIN.sql.
// Only allow literal-safe values. Never interpolate a plaintext password.
export function qaRecoverySql(username: string, hash: string, reference: string, issuedAt: number) {
  if (!validQaUsername(username) || !/^\$2[ab]\$12\$[./A-Za-z0-9]{53}$/.test(hash) ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(reference) ||
      !Number.isSafeInteger(issuedAt)) throw new Error("Invalid recovery input");
  const issued = new Date(issuedAt).toISOString();
  return `-- Private. Review and run only in QA project sxbkqyuhmpvvnybvtttc.
-- Reset the active Super Admin named ${username}. Revoke existing sessions.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';
DO $recovery$
DECLARE
  target_name constant text := '${username}';
  verified_id text;
  event_ref constant uuid := '${reference}';
  prepared constant timestamptz := '${issued}';
BEGIN
  IF NOT (${qaTarget}) THEN
    RAISE EXCEPTION 'Check the QA project and operator role.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rotihai.admin.access', 0));
  IF clock_timestamp() NOT BETWEEN prepared - interval '1 minute' AND prepared + interval '10 minutes'
     OR EXISTS (SELECT 1 FROM public.admin_access_events e WHERE e.reference = event_ref) THEN
    RAISE EXCEPTION 'Reset expired or already applied. Prepare a fresh request.';
  END IF;
  SELECT a.id INTO STRICT verified_id FROM public.admin_users a
    WHERE a.username = target_name AND a.role = 'super_admin'
      AND a.access_disabled_at IS NULL AND NOT a.access_managed FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.admin_access_events e WHERE e.target_id = verified_id
             AND e.created_at >= prepared AND e.action IN ('password_changed', 'account_recovery')) THEN
    RAISE EXCEPTION 'Password changed since preparation. Prepare a fresh request.';
  END IF;
  UPDATE public.admin_users SET password_hash = '${hash}',
    session_version = session_version + 1, access_revision = access_revision + 1
    WHERE id = verified_id;
  INSERT INTO public.admin_access_events
    (reference,actor_name,target_id,target_name,action,reason,after_state)
    VALUES (event_ref,session_user,verified_id,target_name,'account_recovery',
            'QA operator recovery','{"sessionsRevoked":true}'::jsonb);
END $recovery$;
COMMIT;`;
}
