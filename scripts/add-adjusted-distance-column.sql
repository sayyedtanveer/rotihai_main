-- Migration: Add adjustedDistance column to orders table
-- Purpose: Store the distance after road multiplier is applied
-- This allows admin to see both raw and adjusted distances
-- 
-- Usage:
--   1. Connect to your RotiHai database
--   2. Copy-paste this entire script
--   3. Run it in your SQL client (pgAdmin, DBeaver, psql, etc.)
--   4. Verify: SELECT COUNT(*) FROM information_schema.columns WHERE table_name='orders' AND column_name='adjusted_distance';
--
-- Backward Compatibility:
--   - Column is NULLABLE, so old orders won't break
--   - Existing queries won't break
--   - Old orders can have NULL value, new orders will have the value

-- Step 1: Add the column if it doesn't exist
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "adjusted_distance" DECIMAL(5, 2);

-- Step 2: Add comment explaining the column
COMMENT ON COLUMN "orders"."adjusted_distance" IS 'Distance after road distance multiplier is applied (e.g., 0.8 km raw becomes 1.2 km with 1.5x multiplier). NULL for orders created before this migration.';

-- Step 3: Verify the column was added
SELECT 
  table_name,
  column_name,
  data_type,
  is_nullable,
  column_default
FROM information_schema.columns 
WHERE table_name = 'orders' 
AND column_name IN ('distance', 'adjusted_distance')
ORDER BY ordinal_position;

-- Output should show:
-- Table: orders
-- Column: distance | Type: numeric | Nullable: YES
-- Column: adjusted_distance | Type: numeric | Nullable: YES

-- Done! The column is ready to use.
-- New orders will automatically populate both distance and adjustedDistance
-- Old orders will have adjustedDistance as NULL (this is fine and expected)
