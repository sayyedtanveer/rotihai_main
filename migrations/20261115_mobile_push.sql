-- Mobile-only push storage. Apply explicitly before MOBILE_PUSH_ENABLED=true.
CREATE TABLE IF NOT EXISTS mobile_push_devices (
 token text PRIMARY KEY, user_id varchar NOT NULL, platform text NOT NULL CHECK(platform IN ('android','ios')),
 active boolean NOT NULL DEFAULT true, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mobile_push_devices_owner ON mobile_push_devices(user_id,active);
CREATE TABLE IF NOT EXISTS mobile_push_deliveries (
 id bigserial PRIMARY KEY, token text NOT NULL, user_id varchar NOT NULL, order_id varchar NOT NULL,
 status text NOT NULL, payload jsonb NOT NULL, attempts integer NOT NULL DEFAULT 0,
 state text NOT NULL DEFAULT 'queued', next_attempt timestamptz NOT NULL DEFAULT now(),
 ticket text, created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT mobile_push_deliveries_device_order_status UNIQUE(token,user_id,order_id,status)
);
