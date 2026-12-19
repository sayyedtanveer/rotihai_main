-- Manual after 09 + 10. Additive. No legacy repricing, invoice issue or provider activation.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL search_path=public,pg_catalog;
CREATE TABLE wa_commerce_profiles (
 connection_id uuid PRIMARY KEY REFERENCES wa_connections(id),
 dispatch_after timestamptz NOT NULL DEFAULT '-infinity', recipient_slots jsonb NOT NULL DEFAULT '{}',
 nonce uuid, nonce_actor text, nonce_until timestamptz,
 verified_number text CHECK(verified_number ~ '^[1-9][0-9]{6,14}$'),
 validated_at timestamptz, expires_at timestamptz, demo boolean NOT NULL DEFAULT false,
 revision integer NOT NULL DEFAULT 0, preferences jsonb NOT NULL DEFAULT '{}',
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE wa_plan_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),connection_id uuid NOT NULL REFERENCES wa_connections(id),
 terms jsonb NOT NULL, effective_at timestamptz NOT NULL,actor text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(connection_id,effective_at)
);
CREATE TABLE wa_usage (
 connection_id uuid NOT NULL REFERENCES wa_connections(id),
 kind text NOT NULL, source text NOT NULL, category text NOT NULL DEFAULT 'unknown',
 conversation_id uuid, amount_paise bigint NOT NULL DEFAULT 0, cost_paise bigint CHECK(cost_paise>=0),
 occurred_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(connection_id,kind,source)
);
CREATE INDEX wa_usage_period ON wa_usage(connection_id,occurred_at,kind);
CREATE TABLE wa_invoice_previews (
 id uuid PRIMARY KEY,connection_id uuid NOT NULL REFERENCES public.wa_connections(id),
 actor text NOT NULL,request_hash text NOT NULL,snapshot jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wa_invoice_preview_history ON wa_invoice_previews(connection_id,created_at DESC);
CREATE TABLE wa_preview_entries (
 id uuid PRIMARY KEY,connection_id uuid NOT NULL REFERENCES wa_connections(id),
 period date NOT NULL,kind text NOT NULL CHECK(kind IN ('payment','credit','refund','cost')),
 paise bigint NOT NULL CHECK(paise>0),actor text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wa_preview_history ON wa_preview_entries(connection_id,period);
-- Capture usage atomically before the existing privacy retention sweep. No text or contact details.
CREATE FUNCTION wa_capture_usage() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='wa_messages' THEN
   IF NEW.direction='in' OR NEW.status IN ('sent','delivered','read') THEN
     INSERT INTO public.wa_usage(connection_id,kind,source,category,conversation_id)
       VALUES(NEW.connection_id,NEW.direction,NEW.id::text,NEW.kind,NEW.conversation_id) ON CONFLICT DO NOTHING;
   END IF;
 ELSIF TG_TABLE_NAME='wa_conversations' THEN
   IF NEW.journey_state IN ('CATEGORY_SELECTION','CART_REVIEW','CHECKOUT_QUOTE','HUMAN_HANDOVER') THEN
     INSERT INTO public.wa_usage(connection_id,kind,source,conversation_id)
       VALUES(NEW.connection_id,NEW.journey_state,NEW.id::text,NEW.id) ON CONFLICT DO NOTHING;
   END IF;
 ELSIF TG_TABLE_NAME='order_gateway_refunds' THEN
   IF NEW.state='success' THEN
     INSERT INTO public.wa_usage(connection_id,kind,source,amount_paise,conversation_id)
       SELECT connection_id,'refund',NEW.refund_id::text,NEW.amount_paise,conversation_id FROM public.wa_checkouts
       WHERE order_id=NEW.order_id ON CONFLICT DO NOTHING;
   END IF;
 ELSE
   IF TG_TABLE_NAME='wa_checkouts' THEN
     IF NEW.order_id IS NULL THEN RETURN NEW; END IF;
     INSERT INTO public.wa_usage(connection_id,kind,source,conversation_id,amount_paise)
       SELECT NEW.connection_id,'order',o.id,NEW.conversation_id,round(o.total*100)
       FROM public.orders o JOIN public.wa_connections c ON c.chef_id=o.chef_id AND c.id=NEW.connection_id
       WHERE o.id=NEW.order_id AND o.user_id=NEW.customer_id AND o.billing_snapshot->>'orderSource'='WHATSAPP'
       ON CONFLICT DO NOTHING;
   ELSIF NEW.billing_snapshot->>'orderSource'='WHATSAPP' THEN
     INSERT INTO public.wa_usage(connection_id,kind,source,conversation_id,amount_paise)
       SELECT w.connection_id,x.kind,NEW.id,w.conversation_id,round(NEW.total*100)
       FROM public.wa_checkouts w JOIN public.wa_connections c ON c.id=w.connection_id AND c.chef_id=NEW.chef_id
       CROSS JOIN LATERAL (VALUES
         ('paid',NEW.payment_status::text='confirmed'),
         ('completed',NEW.payment_status::text='confirmed' AND NEW.status::text='delivered' AND NEW.delivered_at IS NOT NULL),
         ('cancelled',NEW.status::text IN ('cancelled','rejected','expired'))
       ) x(kind,eligible)
       WHERE w.order_id=NEW.id AND w.customer_id=NEW.user_id AND x.eligible ON CONFLICT DO NOTHING;
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER wa_measure_message AFTER INSERT OR UPDATE OF status ON wa_messages FOR EACH ROW EXECUTE FUNCTION wa_capture_usage();
CREATE TRIGGER wa_measure_session AFTER UPDATE OF journey_state ON wa_conversations FOR EACH ROW EXECUTE FUNCTION wa_capture_usage();
CREATE TRIGGER wa_measure_order AFTER INSERT OR UPDATE OF order_id ON wa_checkouts FOR EACH ROW EXECUTE FUNCTION wa_capture_usage();
CREATE TRIGGER wa_measure_completion AFTER UPDATE OF status,payment_status,delivered_at ON orders FOR EACH ROW WHEN (NEW.billing_snapshot->>'orderSource'='WHATSAPP') EXECUTE FUNCTION wa_capture_usage();
CREATE TRIGGER wa_measure_refund AFTER INSERT OR UPDATE OF state ON order_gateway_refunds FOR EACH ROW WHEN (NEW.state='success') EXECUTE FUNCTION wa_capture_usage();
DO $$ DECLARE t text; r text;
BEGIN
 FOREACH t IN ARRAY ARRAY['wa_commerce_profiles','wa_plan_versions','wa_usage','wa_preview_entries','wa_invoice_previews'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t);
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
   IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON public.%I FROM %I',t,r); END IF;
  END LOOP;
 END LOOP;
END $$;
COMMIT;
