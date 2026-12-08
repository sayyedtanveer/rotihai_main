BEGIN;
CREATE TABLE order_gateway_attempts (
  order_id varchar PRIMARY KEY REFERENCES orders(id),
  provider text NOT NULL CHECK (provider IN ('cashfree_sandbox', 'mock')),
  merchant_order_id text NOT NULL UNIQUE,
  request_key uuid NOT NULL UNIQUE,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  expires_at timestamptz NOT NULL,
  provider_order_id text UNIQUE,
  payment_session_id text,
  last_payment_state text CHECK (last_payment_state IN ('pending', 'failed', 'abandoned')),
  last_event_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE order_gateway_refunds (
  refund_id uuid PRIMARY KEY,
  order_id varchar NOT NULL REFERENCES order_gateway_attempts(order_id),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  state text NOT NULL DEFAULT 'created' CHECK (state IN ('created', 'pending', 'success', 'failed')),
  provider_refund_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_gateway_refunds_order_idx ON order_gateway_refunds(order_id);
COMMIT;
