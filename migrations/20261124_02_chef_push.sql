-- Review-only. Run after 20261124_01_chef_preparation.sql.
BEGIN;
CREATE TABLE chef_push_devices (
  id uuid PRIMARY KEY,
  partner_id varchar NOT NULL,
  chef_id text NOT NULL,
  project_id uuid NOT NULL,
  platform text NOT NULL CHECK (platform IN ('android','ios')),
  token_ciphertext text NOT NULL,
  token_fingerprint text NOT NULL,
  revocation_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  active_until timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE UNIQUE INDEX chef_push_token_active ON chef_push_devices(project_id,token_fingerprint) WHERE revoked_at IS NULL;
CREATE INDEX chef_push_device_owner ON chef_push_devices(project_id,chef_id,active_until) WHERE revoked_at IS NULL;
CREATE TABLE chef_push_events (
  id bigserial PRIMARY KEY,
  source_id varchar NOT NULL,
  revision bigint NOT NULL,
  chef_id text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('new','cancelled','assigned','refresh','subscription_assigned')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(source_id,revision,chef_id,kind)
);
CREATE INDEX chef_push_recent_events ON chef_push_events(created_at);
CREATE TABLE chef_push_deliveries (
  event_id bigint NOT NULL REFERENCES chef_push_events(id),
  device_id uuid NOT NULL REFERENCES chef_push_devices(id),
  state text NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0,
  next_attempt timestamptz NOT NULL DEFAULT now(),
  ticket text,
  last_error text,
  PRIMARY KEY(event_id,device_id)
);
CREATE INDEX chef_push_due ON chef_push_deliveries(next_attempt) WHERE state IN ('queued','receipt');
ALTER TABLE orders ADD COLUMN chef_push_revision bigint NOT NULL DEFAULT 0;
ALTER TABLE subscription_delivery_logs ADD COLUMN chef_push_revision bigint NOT NULL DEFAULT 0;

-- Capture from the authoritative write. Failed business transactions leave no events.
CREATE FUNCTION capture_chef_order_push() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_actionable boolean := false; moved boolean := false; new_actionable boolean;
BEGIN
  new_actionable:=NEW.status='confirmed' AND NEW.payment_status='confirmed' AND NEW.chef_id IS NOT NULL;
  IF TG_OP='UPDATE' THEN
    IF ROW(NEW.status,NEW.payment_status,NEW.chef_id) IS NOT DISTINCT FROM ROW(OLD.status,OLD.payment_status,OLD.chef_id) THEN RETURN NEW; END IF;
    NEW.chef_push_revision:=OLD.chef_push_revision+1;
    old_actionable:=OLD.status='confirmed' AND OLD.payment_status='confirmed' AND OLD.chef_id IS NOT NULL;
    moved:=NEW.chef_id IS DISTINCT FROM OLD.chef_id;
    IF moved AND OLD.chef_id IS NOT NULL THEN
      INSERT INTO chef_push_events(source_id,revision,chef_id,kind) VALUES(NEW.id,NEW.chef_push_revision,OLD.chef_id,'refresh');
    END IF;
  END IF;
  IF new_actionable AND (NOT old_actionable OR moved) THEN
    INSERT INTO chef_push_events(source_id,revision,chef_id,kind) VALUES(NEW.id,NEW.chef_push_revision,NEW.chef_id,CASE WHEN moved THEN 'assigned' ELSE 'new' END);
  ELSIF TG_OP='UPDATE' AND NEW.status='cancelled' AND NEW.chef_id IS NOT NULL AND OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO chef_push_events(source_id,revision,chef_id,kind) VALUES(NEW.id,NEW.chef_push_revision,NEW.chef_id,'cancelled');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER chef_order_push_capture BEFORE INSERT OR UPDATE OF status,payment_status,chef_id
ON orders FOR EACH ROW EXECUTE FUNCTION capture_chef_order_push();

-- Existing admin action establishes the reassigned occurrence. No scheduled-event inference.
CREATE FUNCTION capture_chef_subscription_push() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.chef_override_id,NEW.status,NEW.skip_reason) IS NOT DISTINCT FROM ROW(OLD.chef_override_id,OLD.status,OLD.skip_reason) THEN RETURN NEW; END IF;
  NEW.chef_push_revision:=OLD.chef_push_revision+1;
  IF NEW.chef_override_id IS NOT NULL AND NEW.chef_override_id IS DISTINCT FROM OLD.chef_override_id
    AND NEW.status='scheduled' AND NEW.skip_reason IS NULL THEN
    INSERT INTO chef_push_events(source_id,revision,chef_id,kind) VALUES(NEW.id,NEW.chef_push_revision,NEW.chef_override_id,'subscription_assigned');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER chef_subscription_push_capture BEFORE UPDATE OF chef_override_id,status,skip_reason
ON subscription_delivery_logs FOR EACH ROW EXECUTE FUNCTION capture_chef_subscription_push();
COMMIT;
