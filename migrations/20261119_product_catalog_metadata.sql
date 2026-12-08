-- Additive only. No backfill, claims, prices, indexes or existing rows changed.
-- Prepared for review; do not run against a shared/production DB without approval.
BEGIN;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS catalog_metadata jsonb;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
    AND table_name = 'products' AND column_name = 'catalog_metadata'
    AND data_type = 'jsonb' AND is_nullable = 'YES') THEN
    RAISE EXCEPTION 'catalog_metadata conflicts with expected nullable JSONB';
  END IF;
END $$;
COMMIT;
