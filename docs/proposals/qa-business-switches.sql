-- QA only. Use the postgres role in the verified QA project's SQL Editor.
-- Replace the placeholder with the project ID copied from the dashboard you have open.
-- Run the entire file. No previous feature-management scripts are required.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
DO $$
DECLARE
  confirmed_id text := 'PASTE_PROJECT_ID_HERE';
  endpoint text := current_setting('app.settings.api_url',true);
BEGIN
  IF confirmed_id <> 'sxbkqyuhmpvvnybvtttc' OR current_database()<>'postgres' OR current_user<>'postgres'
      OR (endpoint ~ '^https://[a-z0-9]+[.]supabase[.]co(/|$)' AND split_part(split_part(endpoint,'/',3),'.',1)<>confirmed_id)
      OR to_regclass('public.admin_users') IS NULL THEN
    RAISE EXCEPTION 'Stop. Check the open QA project ID, database and role.';
  END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS qa_business;
REVOKE ALL ON SCHEMA qa_business FROM PUBLIC;
CREATE TABLE IF NOT EXISTS qa_business.switches(
  id text PRIMARY KEY, enabled boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 0 CHECK(revision>=0)
);
CREATE TABLE IF NOT EXISTS qa_business.history(
  request_id uuid PRIMARY KEY, id text NOT NULL REFERENCES qa_business.switches(id),
  actor text NOT NULL, previous boolean NOT NULL, enabled boolean NOT NULL,
  revision integer NOT NULL, changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(id,revision)
);
REVOKE ALL ON ALL TABLES IN SCHEMA qa_business FROM PUBLIC;
CREATE OR REPLACE FUNCTION qa_business.keep_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Read-only history'; END $$;
CREATE OR REPLACE TRIGGER keep_history BEFORE UPDATE OR DELETE OR TRUNCATE ON qa_business.history
FOR EACH STATEMENT EXECUTE FUNCTION qa_business.keep_history();
INSERT INTO qa_business.switches(id) VALUES
 ('customerCode'),('partnerCode'),('riderCode'),('partnerJoin'),('riderJoin'),('whatsapp'),
 ('email'),('push'),('hybrid'),('analytics'),('agreements'),('finance'),('invoices')
ON CONFLICT(id) DO NOTHING;
COMMIT;
SELECT id AS feature, CASE WHEN enabled THEN 'ON' ELSE 'OFF' END AS choice FROM qa_business.switches ORDER BY id;
