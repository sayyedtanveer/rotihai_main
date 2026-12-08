-- No historical backfill is required. Existing bills, wallet entries, refunds and earnings stay as recorded.
-- The only required monetary transformation is the exact type widening guarded in 02.
-- A missing source quote or execution must be recovered from evidence rather than reconstructed here.
BEGIN READ ONLY;
SELECT count(*) FILTER (WHERE o.billing_quote_id IS NOT NULL AND q.id IS NULL) AS order_quote_links_missing,
       count(*) FILTER (WHERE o.billing_snapshot->'hybridDeliveryVersion'='1'::jsonb
         AND (e.order_id IS NULL OR q.id IS NULL)) AS managed_orders_missing_evidence,
       count(*) FILTER (WHERE o.billing_snapshot->'hybridDeliveryVersion' IS DISTINCT FROM '1'::jsonb) AS legacy_orders
FROM public.orders o LEFT JOIN public.checkout_quotes q ON q.id=o.billing_quote_id
LEFT JOIN public.hybrid_delivery_executions e ON e.order_id=o.id;

SELECT 'No required historical updates. Recover missing records through approved reconciliation.' AS backfill_result;
ROLLBACK;
