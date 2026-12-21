-- Optional QA performance indexes only. No entitlement, tax rule or business data changes.
-- Check existing indexes for equivalent definitions before scheduling. Run outside a transaction.
-- Dependencies: published onboarding and Finance migrations 02, 08-12, 14, 23 and 26.
-- CREATE INDEX CONCURRENTLY must be submitted as an individual statement in the SQL editor.
CREATE INDEX CONCURRENTLY IF NOT EXISTS business_checkout_partner_scope_idx
  ON public.business_gst_rules ((facts->'checkout'->>'chefId'),valid_from,valid_until);

-- Optional rollback, only if this index was newly created by this release:
-- DROP INDEX CONCURRENTLY public.business_checkout_partner_scope_idx;
-- An interrupted concurrent build can leave an invalid index. Verify with 29 before retrying.
