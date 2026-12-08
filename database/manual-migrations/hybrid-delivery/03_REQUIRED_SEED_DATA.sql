-- No required seed rows. Legacy defaults remain effective when approved policies are absent.
-- The DDL supplies the existing platform_fee_waiver_threshold default if adding that column.
-- Configure verified policy revisions and funded agreements through existing Admin workflows.
BEGIN READ ONLY;
SELECT kind, status, count(*) AS revisions
FROM public.hybrid_delivery_policy_revisions
GROUP BY kind,status ORDER BY kind,status;

SELECT count(*) AS funded_agreements FROM public.subscription_rider_agreements;
SELECT 'No required seed rows. Existing values and policies are preserved.' AS seed_result;
ROLLBACK;
