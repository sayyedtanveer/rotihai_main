-- Apply before new writers. Keep existing records private and legacy usage immutable.
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS qualifying_minimum integer,
 ADD COLUMN IF NOT EXISTS qualifying_referrer_order_id varchar,
 ADD COLUMN IF NOT EXISTS referrer_reversed_at timestamp;
ALTER TABLE public.coupons ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false;
ALTER TABLE public.coupon_usages ALTER COLUMN user_id DROP NOT NULL,
 ADD COLUMN IF NOT EXISTS state text NOT NULL DEFAULT 'legacy',
 ADD COLUMN IF NOT EXISTS changed_at timestamptz;
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.coupon_usages'::regclass AND conname='rh_usage_state') THEN
 ALTER TABLE public.coupon_usages ADD CONSTRAINT rh_usage_state CHECK
   (state='legacy' OR (order_id IS NOT NULL AND state IN ('reserved','consumed','released','restored')));
 END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS rh_coupon_order ON public.coupon_usages(order_id) WHERE state<>'legacy';
CREATE INDEX IF NOT EXISTS rh_coupon_held ON public.coupon_usages(coupon_id) WHERE state='reserved';
CREATE INDEX IF NOT EXISTS rh_referrer_basis ON public.referrals(qualifying_referrer_order_id) WHERE qualifying_referrer_order_id IS NOT NULL;

-- Order first, then coupon, then usage. Never let a late receipt resurrect a released discount.
CREATE OR REPLACE FUNCTION public.rh_coupon_transition() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,public AS $$
DECLARE oid varchar; o public.orders%ROWTYPE; u public.coupon_usages%ROWTYPE;
 next_state text; delta integer:=0; failed boolean:=false; reviewing boolean:=false;
BEGIN
 IF TG_TABLE_NAME='orders' THEN
   oid:=NEW.id; reviewing:=OLD.payment_status::text='pending_verification';
 ELSIF TG_TABLE_NAME='order_gateway_attempts' THEN
   IF NEW.last_payment_state IS NULL OR NEW.last_payment_state NOT IN ('failed','abandoned') THEN RETURN NEW; END IF;
   oid:=NEW.order_id; failed:=true;
 ELSE
   IF NEW.state<>'success' THEN RETURN NEW; END IF;
   oid:=NEW.order_id;
 END IF;
 SELECT * INTO o FROM public.orders WHERE id=oid FOR UPDATE;
 IF NOT FOUND OR o.coupon_code IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO u FROM public.coupon_usages WHERE order_id=oid AND state<>'legacy';
 IF NOT FOUND THEN RETURN NEW; END IF;
 PERFORM 1 FROM public.coupons WHERE id=u.coupon_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Missing coupon for reserved order'; END IF;
 IF o.payment_status::text IN ('paid','confirmed') THEN
   IF u.state='released' OR (u.state='reserved' AND (o.status IN ('cancelled','expired','rejected') OR (o.expires_at < now() AND NOT reviewing))) THEN
     RAISE EXCEPTION 'Released coupon requires payment review' USING ERRCODE='23514', CONSTRAINT='released_coupon_payment';
   ELSIF u.state='reserved' THEN
     next_state:='consumed'; delta:=1;
   END IF;
 ELSIF u.state='reserved' AND (failed OR o.status IN ('cancelled','rejected','expired','failed') OR o.payment_status::text IN ('failed','abandoned')) THEN
   next_state:='released';
 END IF;
 -- A refund of only the external component of a mixed tender is not a full reversal.
 IF u.state='consumed' AND o.status IN ('cancelled','rejected') AND o.total>0 AND o.wallet_amount_used=0
    AND (SELECT COALESCE(SUM(amount_paise),0) FROM public.order_gateway_refunds WHERE order_id=oid AND state='success')>=o.total*100 THEN
   next_state:='restored'; delta:=-1;
 END IF;
 IF next_state IS NOT NULL THEN
   UPDATE public.coupon_usages SET state=next_state, changed_at=clock_timestamp() WHERE id=u.id AND state=u.state;
   IF FOUND AND delta<>0 THEN
     UPDATE public.coupons SET used_count=used_count+delta WHERE id=u.coupon_id AND used_count+delta>=0;
     IF NOT FOUND THEN RAISE EXCEPTION 'Coupon usage reconciliation required'; END IF;
   END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS rh_coupon_order_event ON public.orders;
CREATE TRIGGER rh_coupon_order_event AFTER UPDATE OF status,payment_status ON public.orders
 FOR EACH ROW WHEN (NEW.coupon_code IS NOT NULL) EXECUTE FUNCTION public.rh_coupon_transition();
DROP TRIGGER IF EXISTS rh_coupon_gateway_event ON public.order_gateway_attempts;
CREATE TRIGGER rh_coupon_gateway_event AFTER INSERT OR UPDATE OF last_payment_state ON public.order_gateway_attempts
 FOR EACH ROW EXECUTE FUNCTION public.rh_coupon_transition();
DROP TRIGGER IF EXISTS rh_coupon_refund_event ON public.order_gateway_refunds;
CREATE TRIGGER rh_coupon_refund_event AFTER INSERT OR UPDATE OF state ON public.order_gateway_refunds
 FOR EACH ROW EXECUTE FUNCTION public.rh_coupon_transition();
COMMIT;
