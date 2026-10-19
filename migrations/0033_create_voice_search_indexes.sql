-- Phase 1: Create search performance indexes for voice ordering
-- Composite indexes for efficient filtering by multiple attributes
-- Supports rapid product discovery from voice intent extraction

-- Composite index: product_cuisines + product_spice_levels for common filter combos
CREATE INDEX IF NOT EXISTS idx_product_search_cuisine_spice 
  ON products(id) 
  WHERE is_available = true;

-- Fast lookup for products by price range (common voice filter: "budget" or "premium")
CREATE INDEX IF NOT EXISTS idx_products_price 
  ON products(price) 
  WHERE is_available = true;

-- Fast lookup for veg/non-veg (common voice filter)
CREATE INDEX IF NOT EXISTS idx_products_veg 
  ON products(is_veg) 
  WHERE is_available = true;

-- Chef-product filtering (voice search scoped to specific chef)
CREATE INDEX IF NOT EXISTS idx_products_chef_id 
  ON products(chef_id) 
  WHERE is_available = true;

-- Combined index for intent-based search: chef + cuisine
CREATE INDEX IF NOT EXISTS idx_products_chef_cuisine 
  ON products(chef_id, category_id) 
  WHERE is_available = true;

-- Index for rating-based sorting (user might ask: "best rated paneer dishes")
CREATE INDEX IF NOT EXISTS idx_products_rating 
  ON products(rating DESC, review_count DESC) 
  WHERE is_available = true;

-- Rate limiting & audit trail index (track API calls per user)
CREATE TABLE IF NOT EXISTS voice_api_calls (
  id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint VARCHAR(100) NOT NULL,
  call_type VARCHAR(50) NOT NULL, -- 'transcribe', 'extract_intent', 'product_search'
  cost_tokens INTEGER,
  response_time_ms INTEGER,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_voice_api_calls_user_id ON voice_api_calls(user_id);
CREATE INDEX IF NOT EXISTS idx_voice_api_calls_created_at ON voice_api_calls(created_at);
CREATE INDEX IF NOT EXISTS idx_voice_api_calls_user_date 
  ON voice_api_calls(user_id, DATE(created_at));
