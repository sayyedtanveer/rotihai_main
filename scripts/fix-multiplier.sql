-- Script to check and fix the road distance multiplier
-- 
-- Issue: Distance multiplier is set too high (3.05x instead of 1.5x)
-- This causes: Checkout shows 0.80 km but Admin shows 2.44 km (0.80 × 3.05)
--
-- How to run:
-- 1. Connect to your PostgreSQL database
-- 2. Copy-paste this entire script
-- 3. Run it

-- Step 1: Check current multiplier settings
SELECT 
  id,
  "enableRoadDistanceMultiplier",
  "roadDistanceMultiplier",
  "platformFeeEnabled"
FROM payment_settings
LIMIT 1;

-- Step 2: Fix the multiplier to 1.50
UPDATE payment_settings 
SET "roadDistanceMultiplier" = '1.50'
WHERE "roadDistanceMultiplier" > '1.60' OR "roadDistanceMultiplier" IS NULL;

-- Step 3: Verify the fix
SELECT 
  id,
  "enableRoadDistanceMultiplier",
  "roadDistanceMultiplier"
FROM payment_settings
LIMIT 1;

-- Done! The multiplier should now be 1.50 for all new orders
-- Old orders with wrong distances can be recalculated using the populate-adjusted-distances script
