CREATE TABLE IF NOT EXISTS delivery_push_devices (
  token text PRIMARY KEY,
  rider_id varchar NOT NULL REFERENCES delivery_personnel(id) ON DELETE CASCADE,
  project_id text NOT NULL,
  revoke_hash text NOT NULL,
  active_until timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS delivery_claim_push_jobs (
  order_id varchar NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  token text NOT NULL REFERENCES delivery_push_devices(token) ON DELETE CASCADE,
  rider_id varchar NOT NULL,
  expires_at timestamptz NOT NULL,
  retry_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  PRIMARY KEY(order_id,token)
);
CREATE INDEX IF NOT EXISTS delivery_claim_push_retry ON delivery_claim_push_jobs(retry_at);
