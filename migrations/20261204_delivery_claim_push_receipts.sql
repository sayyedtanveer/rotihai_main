-- Apply after 20261202_delivery_claim_push.sql and before enabling the updated Rider sender.
-- Receipt history contains digests in place of Expo tokens and revocation secrets.
BEGIN;

CREATE TABLE IF NOT EXISTS delivery_claim_push_receipts (
  project_id text NOT NULL,
  order_id varchar NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  offer_id text NOT NULL,
  token_hash text NOT NULL,
  registration_hash text NOT NULL,
  ticket_id text,
  state text NOT NULL CHECK (state IN ('pending', 'provider_accepted', 'failed')),
  error_code text,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 8),
  retry_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, offer_id, token_hash),
  UNIQUE (project_id, ticket_id),
  CHECK (state = 'failed' OR ticket_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS delivery_claim_push_receipts_due
  ON delivery_claim_push_receipts(project_id, retry_at) WHERE state = 'pending';
CREATE INDEX IF NOT EXISTS delivery_claim_push_receipts_retention
  ON delivery_claim_push_receipts(project_id, created_at) WHERE state <> 'pending';
CREATE INDEX IF NOT EXISTS delivery_claim_push_receipts_order
  ON delivery_claim_push_receipts(order_id);

COMMIT;
