-- MANUAL ONLY. Back up users and test against a staging copy before application rollout.
-- Run this additive migration BEFORE starting the updated backend. No historical orders are touched.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS address_building text,
  ADD COLUMN IF NOT EXISTS address_street text,
  ADD COLUMN IF NOT EXISTS address_area text,
  ADD COLUMN IF NOT EXISTS address_city text,
  ADD COLUMN IF NOT EXISTS address_pincode text,
  ADD COLUMN IF NOT EXISTS address_landmark text,
  ADD COLUMN IF NOT EXISTS location_source text,
  ADD COLUMN IF NOT EXISTS location_precision text,
  ADD COLUMN IF NOT EXISTS location_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS location_confirmed_at timestamptz;

-- A temporary parser makes malformed/plain-text legacy addresses safe to skip.
CREATE OR REPLACE FUNCTION pg_temp.rotihai_address_json(value text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
  RETURN CASE WHEN jsonb_typeof(value::jsonb) = 'object' THEN value::jsonb ELSE NULL END;
EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;
END $$;
WITH legacy AS (
  SELECT id, pg_temp.rotihai_address_json(address) AS a FROM users
  WHERE address IS NOT NULL
    AND address_building IS NULL AND address_street IS NULL AND address_area IS NULL
    AND address_city IS NULL AND address_pincode IS NULL AND address_landmark IS NULL
)
UPDATE users AS u SET
  address_building = COALESCE(NULLIF(btrim(a->>'building'),''),NULLIF(btrim(a->>'houseNumber'),''),NULLIF(btrim(a->>'addressBuilding'),'')),
  address_street = COALESCE(NULLIF(btrim(a->>'street'),''),NULLIF(btrim(a->>'addressStreet'),'')),
  address_area = COALESCE(NULLIF(btrim(a->>'area'),''),NULLIF(btrim(a->>'areaName'),''),NULLIF(btrim(a->>'addressArea'),'')),
  address_city = COALESCE(NULLIF(btrim(a->>'city'),''),NULLIF(btrim(a->>'addressCity'),'')),
  address_pincode = CASE WHEN COALESCE(a->>'pincode',a->>'addressPincode') ~ '^[0-9]{6}$' THEN COALESCE(a->>'pincode',a->>'addressPincode') END,
  address_landmark = NULLIF(btrim(a->>'landmark'),''),
  location_source = COALESCE(u.location_source,'legacy'),
  location_precision = COALESCE(u.location_precision,'legacy')
FROM legacy WHERE u.id=legacy.id AND a IS NOT NULL;
-- Legacy text and coordinates are retained unchanged. Never infer customer confirmation.
COMMIT;
-- Review counts only (no customer details):
SELECT count(*) FILTER (WHERE address_building IS NOT NULL) AS structured,
       count(*) FILTER (WHERE address IS NOT NULL AND address_building IS NULL) AS legacy_review,
       count(*) FILTER (WHERE location_confirmed) AS confirmed FROM users;
-- Rollback application version if necessary; keep additive columns and preserved legacy address.
