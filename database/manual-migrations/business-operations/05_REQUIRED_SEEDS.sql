-- Intentionally grants no permissions and writes no synthetic verification.
-- Assign named production identities only after recorded Operations and Finance authorization.
-- Grant makers, checkers, and posting rights deliberately; the database enforces a different checker on every payout.
BEGIN READ ONLY;
SELECT permission, count(*) AS named_accounts FROM public.business_operations_permissions GROUP BY permission;
SELECT permission, count(*) AS named_accounts FROM public.business_payout_permissions GROUP BY permission;
COMMIT;
