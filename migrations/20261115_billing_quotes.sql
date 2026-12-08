-- Additive migration. Run through the normal reviewed deployment process, never against live data from tests.
BEGIN;
ALTER TABLE payment_verification_log ALTER COLUMN expected_amount TYPE numeric(14,2) USING expected_amount::numeric(14,2), ALTER COLUMN actual_amount TYPE numeric(14,2) USING actual_amount::numeric(14,2);
-- Preserve existing rupee values exactly while allowing paise from percentage discounts.
-- These type changes can acquire table locks; measure on a staging copy before a production rollout.
ALTER TABLE users ALTER COLUMN wallet_balance TYPE numeric(14,2) USING wallet_balance::numeric(14,2);
ALTER TABLE orders ALTER COLUMN subtotal TYPE numeric(14,2) USING subtotal::numeric(14,2), ALTER COLUMN delivery_fee TYPE numeric(14,2) USING delivery_fee::numeric(14,2), ALTER COLUMN discount TYPE numeric(14,2) USING discount::numeric(14,2), ALTER COLUMN platform_fee TYPE numeric(14,2) USING platform_fee::numeric(14,2), ALTER COLUMN wallet_amount_used TYPE numeric(14,2) USING wallet_amount_used::numeric(14,2), ALTER COLUMN total TYPE numeric(14,2) USING total::numeric(14,2);
ALTER TABLE wallet_transactions ALTER COLUMN amount TYPE numeric(14,2) USING amount::numeric(14,2), ALTER COLUMN balance_before TYPE numeric(14,2) USING balance_before::numeric(14,2), ALTER COLUMN balance_after TYPE numeric(14,2) USING balance_after::numeric(14,2);

ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS platform_fee_waiver_threshold integer NOT NULL DEFAULT 200;
CREATE TABLE IF NOT EXISTS checkout_quotes (id varchar PRIMARY KEY, owner text NOT NULL, input_hash text NOT NULL, data jsonb NOT NULL, expires_at timestamp NOT NULL, created_at timestamp NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS checkout_quotes_expiry_idx ON checkout_quotes(expires_at);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS billing_snapshot jsonb;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS billing_quote_id varchar;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS billing_idempotency_key text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS billing_request_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS orders_billing_quote_unique ON orders(billing_quote_id);
CREATE UNIQUE INDEX IF NOT EXISTS orders_billing_idempotency_unique ON orders(billing_idempotency_key);
CREATE OR REPLACE FUNCTION protect_order_bill() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.billing_snapshot IS NOT NULL AND OLD.payment_status IN ('paid','confirmed') AND NEW.payment_status='pending' THEN
 RAISE EXCEPTION 'Recorded payment cannot be reset to pending';
 END IF;
 IF OLD.billing_snapshot IS NOT NULL AND (NEW.billing_snapshot IS DISTINCT FROM OLD.billing_snapshot OR NEW.subtotal IS DISTINCT FROM OLD.subtotal OR NEW.delivery_fee IS DISTINCT FROM OLD.delivery_fee OR NEW.platform_fee IS DISTINCT FROM OLD.platform_fee OR NEW.discount IS DISTINCT FROM OLD.discount OR NEW.wallet_amount_used IS DISTINCT FROM OLD.wallet_amount_used OR NEW.total IS DISTINCT FROM OLD.total OR NEW.billing_quote_id IS DISTINCT FROM OLD.billing_quote_id) THEN
 RAISE EXCEPTION 'Reviewed order billing is immutable';
 END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS protect_order_bill_trigger ON orders;
CREATE TRIGGER protect_order_bill_trigger BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION protect_order_bill();
COMMIT;
