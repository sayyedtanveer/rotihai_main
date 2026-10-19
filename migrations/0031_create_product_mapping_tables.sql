-- Phase 1: Create product mapping tables for AI attributes
-- M:M junction tables linking products to AI reference tables
-- Tables: product_cuisines, product_dietary_classifications, product_spice_levels, product_ingredients

CREATE TABLE IF NOT EXISTS product_cuisines (
  id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  cuisine_id VARCHAR(36) NOT NULL REFERENCES cuisines(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(product_id, cuisine_id)
);

CREATE TABLE IF NOT EXISTS product_dietary_classifications (
  id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  dietary_classification_id VARCHAR(36) NOT NULL REFERENCES dietary_classifications(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(product_id, dietary_classification_id)
);

CREATE TABLE IF NOT EXISTS product_spice_levels (
  id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  spice_level_id VARCHAR(36) NOT NULL REFERENCES spice_levels(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(product_id, spice_level_id)
);

CREATE TABLE IF NOT EXISTS product_ingredients (
  id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  ingredient_id VARCHAR(36) NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(product_id, ingredient_id)
);

-- Create indexes for join performance
CREATE INDEX IF NOT EXISTS idx_product_cuisines_product_id ON product_cuisines(product_id);
CREATE INDEX IF NOT EXISTS idx_product_cuisines_cuisine_id ON product_cuisines(cuisine_id);
CREATE INDEX IF NOT EXISTS idx_product_dietary_product_id ON product_dietary_classifications(product_id);
CREATE INDEX IF NOT EXISTS idx_product_dietary_classification_id ON product_dietary_classifications(dietary_classification_id);
CREATE INDEX IF NOT EXISTS idx_product_spice_product_id ON product_spice_levels(product_id);
CREATE INDEX IF NOT EXISTS idx_product_spice_spice_id ON product_spice_levels(spice_level_id);
CREATE INDEX IF NOT EXISTS idx_product_ingredients_product_id ON product_ingredients(product_id);
CREATE INDEX IF NOT EXISTS idx_product_ingredients_ingredient_id ON product_ingredients(ingredient_id);
