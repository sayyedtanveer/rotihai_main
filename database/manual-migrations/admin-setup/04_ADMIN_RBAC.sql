ALTER TYPE public.admin_role ADD VALUE IF NOT EXISTS 'managed';

BEGIN;
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS access_disabled_at timestamptz;
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS access_revision integer NOT NULL DEFAULT 0;
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS session_version integer NOT NULL DEFAULT 0;
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS access_managed boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.admin_access_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(80) NOT NULL CHECK (length(trim(name)) >= 3),
  description varchar(500) NOT NULL,
  permissions text[] NOT NULL,
  active boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS admin_access_roles_name_idx ON public.admin_access_roles (lower(name));
CREATE TABLE IF NOT EXISTS public.admin_access_assignments (
  admin_id varchar NOT NULL REFERENCES public.admin_users(id) ON DELETE RESTRICT,
  role_id text NOT NULL,
  PRIMARY KEY (admin_id, role_id)
);
CREATE INDEX IF NOT EXISTS admin_access_assignments_role_idx ON public.admin_access_assignments (role_id, admin_id);

CREATE TABLE IF NOT EXISTS public.admin_access_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reference uuid NOT NULL DEFAULT gen_random_uuid(),
  actor_id text,
  actor_name text NOT NULL,
  target_id text NOT NULL,
  target_name text NOT NULL,
  action text NOT NULL,
  reason varchar(500) NOT NULL,
  before_state jsonb,
  after_state jsonb,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS admin_access_events_target_idx ON public.admin_access_events (target_id, id DESC);
CREATE INDEX IF NOT EXISTS admin_access_events_actor_idx ON public.admin_access_events (actor_id, id DESC);

CREATE OR REPLACE FUNCTION public.admin_access_keep_events() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Admin access history is retained' USING ERRCODE = '23514';
END $$;
DROP TRIGGER IF EXISTS admin_access_keep_events ON public.admin_access_events;
CREATE TRIGGER admin_access_keep_events BEFORE UPDATE OR DELETE OR TRUNCATE
  ON public.admin_access_events FOR EACH STATEMENT EXECUTE FUNCTION public.admin_access_keep_events();

CREATE OR REPLACE FUNCTION public.admin_access_protect_super() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.role = 'super_admin' THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Super Admin accounts are protected' USING ERRCODE = '23514';
    END IF;
    IF NEW.role <> 'super_admin' OR NEW.access_disabled_at IS NOT NULL OR NEW.access_managed THEN
      RAISE EXCEPTION 'Super Admin accounts are protected' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_OP <> 'DELETE' AND NEW.role = 'super_admin' THEN
    IF coalesce(length(current_setting('rotihai.admin.bootstrap_reference', true)),0) NOT BETWEEN 6 AND 200 THEN
      RAISE EXCEPTION 'Use the verified operator bootstrap' USING ERRCODE = '23514';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('rotihai.admin.bootstrap', 0));
    IF EXISTS (SELECT FROM public.admin_users WHERE role = 'super_admin') THEN
      RAISE EXCEPTION 'The installation already has a Super Admin' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT FROM public.admin_access_events WHERE action='bootstrap') THEN
      RAISE EXCEPTION 'Super Admin initialization is closed' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.admin_access_events(actor_name,target_id,target_name,action,reason,after_state)
      VALUES(session_user,NEW.id,NEW.username,'bootstrap',
        current_setting('rotihai.admin.bootstrap_reference', true),'{"role":"super_admin"}'::jsonb);
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF NEW.access_managed IS DISTINCT FROM (NEW.role::text = 'managed') THEN
    RAISE EXCEPTION 'Managed accounts require the managed identity tier' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS admin_access_protect_super ON public.admin_users;
CREATE TRIGGER admin_access_protect_super BEFORE INSERT OR UPDATE OF role, access_disabled_at, access_managed OR DELETE
  ON public.admin_users FOR EACH ROW EXECUTE FUNCTION public.admin_access_protect_super();

REVOKE ALL ON public.admin_access_roles, public.admin_access_assignments, public.admin_access_events FROM PUBLIC;
COMMIT;
