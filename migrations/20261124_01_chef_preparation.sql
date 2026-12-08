-- Review-only. The existing domain stores one occurrence per subscription/day.
BEGIN;
-- Abort if historical duplicates exist. Resolve each conflicting row with operations first.
CREATE UNIQUE INDEX subscription_delivery_one_per_service_day
  ON subscription_delivery_logs (subscription_id, (date::date));
CREATE TABLE chef_preparation_outbox (
  occurrence_id varchar NOT NULL,
  status text NOT NULL CHECK (status IN ('preparing','prepared')),
  chef_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  PRIMARY KEY (occurrence_id,status)
);
CREATE INDEX chef_preparation_pending ON chef_preparation_outbox(created_at) WHERE delivered_at IS NULL;
COMMIT;
