-- P2, manual local review only. Run once after P1. No P1 connection opts in automatically.
BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE public.wa_connections ADD COLUMN journey_config jsonb,
 ADD COLUMN journey_revision integer NOT NULL DEFAULT 0;
ALTER TABLE public.wa_inbox_events ADD COLUMN sealed_input text;
ALTER TABLE public.wa_conversations
 ADD COLUMN journey_state text,
 ADD COLUMN sealed_session text,
 ADD COLUMN cart_units integer NOT NULL DEFAULT 0 CHECK(cart_units>=0),
 ADD COLUMN cart_revision integer NOT NULL DEFAULT 0,
 ADD COLUMN cart_until timestamptz,
 ADD COLUMN assigned_partner varchar REFERENCES public.partner_users(id),
 ADD COLUMN last_problem text,
 ADD COLUMN quote_ref varchar REFERENCES public.checkout_quotes(id),
 ADD COLUMN quote_until timestamptz,
 ADD COLUMN journey_revision integer,
 ADD CONSTRAINT wa_support_owner CHECK(assigned_partner IS NULL OR journey_state IS NOT DISTINCT FROM 'HUMAN_HANDOVER');
ALTER TABLE public.wa_outbox ADD COLUMN sealed_reply text,
 ADD COLUMN reply_revision integer, ADD COLUMN journey_revision integer;
CREATE INDEX wa_journey_activity ON public.wa_conversations(connection_id,journey_state,last_inbound_at DESC)
 WHERE journey_state IS NOT NULL;
CREATE INDEX wa_cart_deadline ON public.wa_conversations(cart_until) WHERE cart_units>0;
CREATE INDEX wa_assignee ON public.wa_conversations(assigned_partner) WHERE assigned_partner IS NOT NULL;
CREATE UNIQUE INDEX wa_direct_quote ON public.wa_conversations(quote_ref) WHERE quote_ref IS NOT NULL;
COMMIT;
