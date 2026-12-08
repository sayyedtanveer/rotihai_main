-- Manual only. Apply after 20261115_mobile_push.sql, before deploying the new worker.
-- No order values, payments or historical balances are modified.
BEGIN;
ALTER TABLE mobile_push_devices ADD COLUMN IF NOT EXISTS revocation_hash text;
ALTER TABLE mobile_push_devices ADD COLUMN IF NOT EXISTS active_until timestamptz;
ALTER TABLE mobile_push_deliveries ADD COLUMN IF NOT EXISTS event_id text;
ALTER TABLE mobile_push_deliveries ADD COLUMN IF NOT EXISTS lease_owner text;
ALTER TABLE mobile_push_deliveries ADD COLUMN IF NOT EXISTS lease_until timestamptz;
ALTER TABLE mobile_push_deliveries ADD COLUMN IF NOT EXISTS last_error text;
CREATE INDEX IF NOT EXISTS mobile_push_delivery_due ON mobile_push_deliveries(next_attempt) WHERE state IN ('queued','receipt');
CREATE UNIQUE INDEX IF NOT EXISTS mobile_push_delivery_event ON mobile_push_deliveries(token,user_id,event_id) WHERE event_id IS NOT NULL;
-- Event journal of this same outbox; delivery rows remain per-device provider attempts.
CREATE TABLE IF NOT EXISTS mobile_push_events (
 id bigserial PRIMARY KEY, event_id text NOT NULL UNIQUE, user_id varchar NOT NULL,
 order_id varchar NOT NULL, status text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mobile_push_events_owner ON mobile_push_events(user_id,id DESC);
CREATE TABLE IF NOT EXISTS mobile_push_capture_config (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), since timestamptz NOT NULL DEFAULT now()
);
INSERT INTO mobile_push_capture_config(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION mobile_push_event_kind(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE value WHEN 'pending' THEN 'ORDER_PLACED' WHEN 'confirmed' THEN 'ORDER_CONFIRMED'
 WHEN 'accepted_by_chef' THEN 'CHEF_ACCEPTED' WHEN 'preparing' THEN 'PREPARING'
 WHEN 'prepared' THEN 'FOOD_READY' WHEN 'accepted_by_delivery' THEN 'DELIVERY_ASSIGNED'
 WHEN 'out_for_delivery' THEN 'OUT_FOR_DELIVERY' WHEN 'delivered' THEN 'DELIVERED'
 WHEN 'completed' THEN 'DELIVERED' WHEN 'cancelled' THEN 'CANCELLED' WHEN 'rejected' THEN 'REJECTED' END
$$;
CREATE OR REPLACE FUNCTION capture_mobile_order_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE kind text;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id THEN RETURN NEW; END IF;
 END IF;
 kind:=mobile_push_event_kind(NEW.status);
 IF NEW.user_id IS NULL OR kind IS NULL THEN RETURN NEW; END IF;
 INSERT INTO mobile_push_events(event_id,user_id,order_id,status)
 VALUES('order:'||NEW.id||':'||NEW.user_id||':'||kind,NEW.user_id,NEW.id,NEW.status)
 ON CONFLICT(event_id) DO NOTHING;
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN
 -- Push capture must never reject a valid business write. Worker reconciliation repairs current state.
 RAISE WARNING 'mobile push event capture failed (%); reconciliation required',SQLSTATE;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS mobile_order_event_capture ON orders;
CREATE TRIGGER mobile_order_event_capture AFTER INSERT OR UPDATE OF status,user_id ON orders
 FOR EACH ROW EXECUTE FUNCTION capture_mobile_order_event();
COMMIT;
