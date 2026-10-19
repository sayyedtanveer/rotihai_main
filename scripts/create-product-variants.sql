-- ============================================================
-- Product Variants Database Objects
-- Run manually in production PostgreSQL database
-- ============================================================

-- Create product_variants table
CREATE TABLE IF NOT EXISTS product_variants (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  
  name VARCHAR(100) NOT NULL,
  display_name VARCHAR(100),
  description TEXT,
  
  hotel_price INTEGER,
  price INTEGER NOT NULL,
  margin_percent DECIMAL(5,2),
  
  is_available BOOLEAN NOT NULL DEFAULT true,
  stock_quantity INTEGER NOT NULL DEFAULT 100,
  low_stock_threshold INTEGER NOT NULL DEFAULT 20,
  
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP NOT NULL DEFAULT now(),
  
  CONSTRAINT unique_variant_per_product UNIQUE(product_id, name),
  CONSTRAINT variant_sort_order CHECK(sort_order >= 0)
);

-- Add indexes
CREATE INDEX IF NOT EXISTS idx_product_variants_product_id ON product_variants(product_id);
CREATE INDEX IF NOT EXISTS idx_product_variants_active ON product_variants(product_id, is_active);
CREATE INDEX IF NOT EXISTS idx_product_variants_created ON product_variants(created_at);

-- Add has_variants column to products table
ALTER TABLE products ADD COLUMN IF NOT EXISTS has_variants BOOLEAN NOT NULL DEFAULT false;

-- Add index for has_variants
CREATE INDEX IF NOT EXISTS idx_products_has_variants ON products(has_variants);

-- Done
