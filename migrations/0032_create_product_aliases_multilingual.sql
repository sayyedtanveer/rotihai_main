-- Phase 1: Create product_aliases table for multilingual search support
-- Enables fuzzy matching and aliases (e.g., "butter chicken" = "murgh makhani")
-- Supports full-text search via pg_trgm extension

-- First, create the extension if it doesn't exist
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS product_aliases (
  id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  alias_name TEXT NOT NULL,
  language VARCHAR(10) DEFAULT 'en',
  alias_type VARCHAR(50) DEFAULT 'synonym',
  created_at TIMESTAMP DEFAULT NOW()
);

-- Create indexes for fast text search and fuzzy matching
CREATE INDEX IF NOT EXISTS idx_product_aliases_product_id ON product_aliases(product_id);
CREATE INDEX IF NOT EXISTS idx_product_aliases_language ON product_aliases(language);

-- GIN index for full-text search (supports LIKE and trigram matching)
CREATE INDEX IF NOT EXISTS idx_product_aliases_name_trgm ON product_aliases 
  USING gin(alias_name gin_trgm_ops);

-- Standard index for exact alias lookup
CREATE INDEX IF NOT EXISTS idx_product_aliases_alias_name ON product_aliases(alias_name);

-- Unique constraint: one product can have multiple aliases, but same alias per product/language only
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_aliases_unique 
  ON product_aliases(product_id, alias_name, language);
