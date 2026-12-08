BEGIN;

-- Each order reserves one redemption per offer. Paid orders keep that redemption.
CREATE FUNCTION offer_order_uses_redemption(
  payment text, order_status text, payment_deadline timestamp, at_time timestamp
) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT payment IN ('paid', 'confirmed')
    OR (order_status NOT IN ('cancelled', 'rejected', 'expired') AND payment_deadline > at_time);
$$;

CREATE FUNCTION offer_redemptions_in_use(offer_key varchar) RETURNS integer LANGUAGE sql VOLATILE AS $$
  SELECT count(*)::integer
  FROM offer_usages AS usage
  JOIN orders AS customer_order ON customer_order.id = usage.order_id
  WHERE usage.offer_id = offer_key
    AND offer_order_uses_redemption(customer_order.payment_status::text,
      customer_order.status::text, customer_order.expires_at, timezone('UTC', clock_timestamp()));
$$;

-- A usage can combine variants with different regular unit prices.
ALTER TABLE offer_usages ALTER COLUMN regular_price DROP NOT NULL;

CREATE FUNCTION enforce_offer_redemption_limit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE campaign product_offers%ROWTYPE;
BEGIN
  SELECT * INTO STRICT campaign FROM product_offers WHERE id = NEW.offer_id FOR UPDATE;
  IF NOT campaign.is_active OR campaign.valid_from > clock_timestamp()
     OR campaign.valid_until < clock_timestamp()
     OR (campaign.max_redemptions IS NOT NULL
         AND offer_redemptions_in_use(campaign.id) >= campaign.max_redemptions) THEN
    RAISE EXCEPTION 'Promotional offer is no longer available' USING ERRCODE = 'P0001', CONSTRAINT = 'offer_redemption_limit';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER offer_redemption_limit
  BEFORE INSERT ON offer_usages FOR EACH ROW EXECUTE FUNCTION enforce_offer_redemption_limit();

-- Expired or cancelled unpaid reservations have returned capacity. A late receipt needs
-- manual reconciliation through the existing payment review path.
CREATE FUNCTION protect_released_offer_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.payment_status::text NOT IN ('paid', 'confirmed')
     AND NEW.payment_status::text IN ('paid', 'confirmed') THEN
    PERFORM campaign.id FROM product_offers AS campaign
      JOIN offer_usages AS usage ON usage.offer_id = campaign.id
      WHERE usage.order_id = OLD.id ORDER BY campaign.id FOR UPDATE OF campaign;
    IF FOUND AND NOT offer_order_uses_redemption(OLD.payment_status::text, OLD.status::text,
       OLD.expires_at, timezone('UTC', clock_timestamp())) THEN
      RAISE EXCEPTION 'The promotional reservation expired before payment confirmation'
        USING ERRCODE = 'P0001', CONSTRAINT = 'released_offer_payment';
    END IF;
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER offer_payment_reservation
  BEFORE UPDATE OF payment_status ON orders FOR EACH ROW EXECUTE FUNCTION protect_released_offer_order();

CREATE FUNCTION protect_promotional_order_items() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.items IS DISTINCT FROM OLD.items
     AND EXISTS (SELECT 1 FROM offer_usages WHERE order_id = OLD.id) THEN
    RAISE EXCEPTION 'Promotional order items are immutable';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER offer_order_price_snapshot
  BEFORE UPDATE OF items ON orders FOR EACH ROW EXECUTE FUNCTION protect_promotional_order_items();

COMMIT;
