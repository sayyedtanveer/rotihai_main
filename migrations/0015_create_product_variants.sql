-- Create product_variants table for supporting multiple sizes/options per product
CREATE TABLE IF NOT EXISTS product_variants (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  
  -- Variant Identity
  name VARCHAR(100) NOT NULL,              -- "Half", "Full", "Regular", "Large", "Family", custom
  display_name VARCHAR(100),               -- Optional: Friendly display (e.g., "Half Plate")
  description TEXT,                        -- Optional: Variant description
  
  -- Pricing
  hotel_price INTEGER,                     -- Optional: Override parent hotel price (cost)
  price INTEGER NOT NULL,                  -- Variant selling price (₹)
  margin_percent DECIMAL(5,2),             -- Auto-calculated: ((price - hotel_price) / hotel_price) * 100
  
  -- Availability
  is_available BOOLEAN NOT NULL DEFAULT true,
  stock_quantity INTEGER NOT NULL DEFAULT 100,
  low_stock_threshold INTEGER NOT NULL DEFAULT 20,
  
  -- Ordering & Display
  sort_order INTEGER NOT NULL DEFAULT 0,   -- Lower = first in variant list
  
  -- Status
  is_active BOOLEAN NOT NULL DEFAULT true,
  
  -- Audit
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP NOT NULL DEFAULT now(),
  
  CONSTRAINT unique_variant_per_product UNIQUE(product_id, name),
  CONSTRAINT variant_sort_order CHECK(sort_order >= 0)
);

-- Create indexes for efficient querying
CREATE INDEX idx_product_variants_product_id ON product_variants(product_id);
CREATE INDEX idx_product_variants_active ON product_variants(product_id, is_active);
CREATE INDEX idx_product_variants_created ON product_variants(created_at);

-- Add has_variants column to products table for flag indicating variant usage
ALTER TABLE products ADD COLUMN IF NOT EXISTS has_variants BOOLEAN NOT NULL DEFAULT false;

-- Add index for querying variant products
CREATE INDEX IF NOT EXISTS idx_products_has_variants ON products(has_variants);

-- Add comment explaining backward compatibility
COMMENT ON COLUMN products.has_variants IS 
  'true = product has multiple variants (use product_variants table); 
   false = legacy single-price product (use price field directly)';

COMMENT ON TABLE product_variants IS 
  'Product variants table enables products to be sold in multiple sizes/options with different prices.
   Each product can have zero (single-price) or many variants (multi-size).
   Normalized design avoids product duplication and supports clean cart deduplication.';
