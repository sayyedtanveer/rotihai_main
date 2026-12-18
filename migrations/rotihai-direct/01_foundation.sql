-- Fresh install only. For P1 acceptance use local rotihai. Existing installs run 02 only.
-- Duplicate objects deliberately abort the transaction. Never run individual statements.
-- The database name supplies the initial label only. Direct starts disabled.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '3s';

CREATE TABLE public.wa_settings (
 environment text PRIMARY KEY CHECK (environment IN ('local','qa')),
 singleton boolean NOT NULL DEFAULT true UNIQUE CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false,
 welcome varchar(400) NOT NULL DEFAULT 'Welcome! This is a test conversation. Ordering is unavailable.',
 revision integer NOT NULL DEFAULT 0,
 heartbeat timestamptz
);
INSERT INTO public.wa_settings(environment) VALUES (CASE current_database()
  WHEN 'rotihai' THEN 'local'
  WHEN 'postgres' THEN 'qa'
END);

CREATE TABLE public.wa_connections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 environment text NOT NULL REFERENCES public.wa_settings(environment),
 chef_id text NOT NULL REFERENCES public.chefs(id),
 provider text NOT NULL DEFAULT 'mock' CHECK(provider='mock'),
 business_account_id text NOT NULL CHECK(business_account_id ~ '^test-[a-z0-9-]{1,48}$'),
 phone_number_id text NOT NULL CHECK(phone_number_id ~ '^test-[a-z0-9-]{1,48}$'),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','paused','revoked')),
 approved_at timestamptz, revoked_at timestamptz,
 revision integer NOT NULL DEFAULT 0,
 UNIQUE(environment,provider,phone_number_id),
 UNIQUE(environment,provider,business_account_id),
 CHECK(status <> 'active' OR approved_at IS NOT NULL)
);
CREATE UNIQUE INDEX wa_one_pilot ON public.wa_connections(environment,chef_id) WHERE status <> 'revoked';

CREATE TABLE public.wa_inbox_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 connection_id uuid NOT NULL REFERENCES public.wa_connections(id),
 event_key text NOT NULL, correlation uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('text','unsupported','sent','delivered','read','failed')),
 sender_key text NOT NULL, message_key text NOT NULL,
 occurred_at timestamptz NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','done','dead')),
 attempts int NOT NULL DEFAULT 0 CHECK(attempts>=0), next_attempt_at timestamptz NOT NULL DEFAULT now(),
 error_code text, UNIQUE(connection_id,event_key)
);
CREATE INDEX wa_in_due ON public.wa_inbox_events(state,next_attempt_at,id);
CREATE INDEX wa_in_scope ON public.wa_inbox_events(connection_id,sender_key,state,id);
CREATE INDEX wa_in_age ON public.wa_inbox_events(received_at);

CREATE TABLE public.wa_conversations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 connection_id uuid NOT NULL REFERENCES public.wa_connections(id),
 sender_key text NOT NULL, state text NOT NULL DEFAULT 'NEW' CHECK(state IN ('NEW','OPEN','EXPIRED')),
 version integer NOT NULL DEFAULT 1, last_inbound_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>last_inbound_at), UNIQUE(connection_id,id)
);
CREATE UNIQUE INDEX wa_one_active ON public.wa_conversations(connection_id,sender_key) WHERE state <> 'EXPIRED';
CREATE INDEX wa_expiry ON public.wa_conversations(expires_at);

CREATE TABLE public.wa_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 connection_id uuid NOT NULL, conversation_id uuid NOT NULL,
 direction text NOT NULL CHECK(direction IN ('in','out')),
 kind text NOT NULL, provider_key text, status text NOT NULL,
 correlation uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(connection_id,conversation_id) REFERENCES public.wa_conversations(connection_id,id),
 UNIQUE(connection_id,provider_key), UNIQUE(connection_id,conversation_id,id)
);
CREATE INDEX wa_history ON public.wa_messages(connection_id,conversation_id,created_at);

CREATE TABLE public.wa_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), connection_id uuid NOT NULL,
 conversation_id uuid NOT NULL, message_id uuid NOT NULL, intent_key text NOT NULL,
 correlation uuid NOT NULL, settings_revision integer NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','sent','dead','uncertain')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0), next_attempt_at timestamptz NOT NULL DEFAULT now(),
 lease_until timestamptz, error_code text, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(connection_id,conversation_id,message_id) REFERENCES public.wa_messages(connection_id,conversation_id,id),
 CHECK(state<>'sending' OR lease_until IS NOT NULL),
 UNIQUE(connection_id,intent_key), UNIQUE(message_id)
);
CREATE INDEX wa_out_due ON public.wa_outbox(state,next_attempt_at,lease_until);
CREATE INDEX wa_out_lease ON public.wa_outbox(lease_until) WHERE state='sending';
CREATE INDEX wa_out_age ON public.wa_outbox(created_at) WHERE state IN ('sent','dead');
CREATE INDEX wa_message_age ON public.wa_messages(created_at);
CREATE TABLE public.wa_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor text NOT NULL,
 connection_id uuid REFERENCES public.wa_connections(id), action text NOT NULL,
 correlation uuid NOT NULL UNIQUE, occurred_at timestamptz NOT NULL DEFAULT now(),
 before_state text, after_state text, request_hash text NOT NULL
);
CREATE INDEX wa_audit_history ON public.wa_audit(connection_id,occurred_at DESC);
REVOKE ALL ON public.wa_settings,public.wa_connections,public.wa_inbox_events,public.wa_conversations,
 public.wa_messages,public.wa_outbox,public.wa_audit FROM PUBLIC;
-- Block auto-exposure through Supabase public schema. Existing trusted backend owner
-- must own these tables. No browser/anon policies.
DO $$ DECLARE t text; r text;
BEGIN
 FOREACH t IN ARRAY ARRAY['wa_settings','wa_connections','wa_inbox_events','wa_conversations','wa_messages','wa_outbox','wa_audit'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
   FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
     IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
       EXECUTE format('REVOKE ALL ON public.%I FROM %I',t,r);
     END IF;
   END LOOP;
 END LOOP;
 FOREACH t IN ARRAY ARRAY[pg_get_serial_sequence('public.wa_inbox_events','id'),
                          pg_get_serial_sequence('public.wa_audit','id')] LOOP
   EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC',t);
   FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
     IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
       EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM %I',t,r);
     END IF;
   END LOOP;
 END LOOP;
END $$;
COMMIT;
