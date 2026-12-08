BEGIN;
CREATE TABLE payment_receipts (
  provider text NOT NULL,
  transaction_id text NOT NULL,
  order_id varchar NOT NULL REFERENCES orders(id),
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  currency text NOT NULL,
  verified_by varchar REFERENCES admin_users(id),
  settled_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  outcome text NOT NULL DEFAULT 'received' CHECK (outcome IN ('received','confirmed','review_required','suspicious')),
  reason text,
  resolved_at timestamptz,
  PRIMARY KEY (provider, transaction_id)
);
CREATE UNIQUE INDEX payment_receipts_one_confirmation ON payment_receipts(order_id) WHERE outcome='confirmed';
CREATE INDEX payment_receipts_review_queue ON payment_receipts(outcome,recorded_at);
COMMIT;
