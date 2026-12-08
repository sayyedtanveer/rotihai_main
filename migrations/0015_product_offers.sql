-- Dynamic Product Offers Migration
-- Creates tables for quantity-based promotional offers on products
-- Phase 2 implementation for Rotihai

-- Create product_offers table
CREATE TABLE IF NOT EXISTS product_offers (
  id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  
  -- Product relationship (chef-independent in Phase 1)
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  
  -- Offer metadata
  name TEXT NOT NULL,
  description TEXT,
  
  -- Promotional pricing
  promotional_price INTEGER NOT NULL,          -- Whole rupees (₹5 = 5)
  max_discounted_quantity INTEGER NOT NULL,   -- First N units at promo price
  max_order_quantity INTEGER,                 -- Optional: max per order
  
  -- Timeline
  valid_from TIMESTAMP WITH TIME ZONE NOT NULL,
  valid_until TIMESTAMP WITH TIME ZONE NOT NULL,
  
  -- Status tracking
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  activated_at TIMESTAMP WITH TIME ZONE,
  deactivated_at TIMESTAMP WITH TIME ZONE,
  
  -- Redemption limits (for platform cost tracking)
  max_redemptions INTEGER,                    -- Optional: max uses
  redemption_count INTEGER NOT NULL DEFAULT 0,
  
  -- Audit
  created_by_admin_id VARCHAR(36),
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- Unique constraint: only one active offer per product (Phase 1)
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_offers_active_product 
  ON product_offers(product_id, is_active) 
  WHERE is_active = TRUE;

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_product_offers_product_id ON product_offers(product_id);
CREATE INDEX IF NOT EXISTS idx_product_offers_active ON product_offers(is_active);
CREATE INDEX IF NOT EXISTS idx_product_offers_validity ON product_offers(valid_from, valid_until);
CREATE INDEX IF NOT EXISTS idx_product_offers_created ON product_offers(created_at);

-- Create offer_usages table (tracks each redemption)
CREATE TABLE IF NOT EXISTS offer_usages (
  id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  
  -- Relationships
  offer_id VARCHAR(36) NOT NULL REFERENCES product_offers(id) ON DELETE CASCADE,
  order_id VARCHAR(36) NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  
  -- Order details (snapshot)
  ordered_quantity INTEGER NOT NULL,
  discounted_quantity INTEGER NOT NULL,      -- MIN(orderedQty, maxDiscountedQty)
  regular_quantity INTEGER NOT NULL,         -- orderedQty - discountedQty
  
  -- Pricing snapshot (for historical accuracy and audit)
  promotional_price INTEGER NOT NULL,        -- Snapshot of offer price
  regular_price INTEGER NOT NULL,            -- Snapshot of product regular price
  line_discount INTEGER NOT NULL,            -- Platform cost of discount
  line_total INTEGER NOT NULL,               -- Final line total
  
  -- Audit
  used_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- Indexes for queries
CREATE INDEX IF NOT EXISTS idx_offer_usages_offer_id ON offer_usages(offer_id);
CREATE INDEX IF NOT EXISTS idx_offer_usages_order_id ON offer_usages(order_id);
CREATE INDEX IF NOT EXISTS idx_offer_usages_product_id ON offer_usages(product_id);
CREATE INDEX IF NOT EXISTS idx_offer_usages_created ON offer_usages(used_at);

-- Unique: one offer usage per offer per order
CREATE UNIQUE INDEX IF NOT EXISTS uq_offer_usages_offer_order 
  ON offer_usages(offer_id, order_id);

-- Add comment documenting the business rules
COMMENT ON TABLE product_offers IS 'Quantity-based promotional offers for products. Platform-funded discounts. One active offer per product (Phase 1). Promotional price applies to first N units, regular price to additional units.';
COMMENT ON TABLE offer_usages IS 'Tracks every redemption of an offer. Used for limit enforcement, cost reporting, and audit trail.';
COMMENT ON COLUMN product_offers.promotional_price IS 'Promotional unit price in whole rupees. Example: ₹5 = 5.';
COMMENT ON COLUMN product_offers.max_discounted_quantity IS 'Maximum number of units that can receive promotional pricing per order.';
COMMENT ON COLUMN product_offers.max_order_quantity IS 'Optional: Maximum total quantity customer can order for this offer per order. If NULL, no maximum.';
COMMENT ON COLUMN product_offers.redemption_count IS 'Current number of times this offer has been redeemed. Used to enforce maxRedemptions limit.';
COMMENT ON COLUMN offer_usages.line_discount IS 'Platform cost: the discount amount given to customer. Used for cost reporting and reconciliation.';
