-- Excluded from standard execution. No destructive change has been approved or found necessary.
-- The raw reference index is still used by the resolver and error handling alongside the normalized index.
-- Removing the ledgers, quote history, or provider evidence would lose audit data or break runtime behavior.
-- Any future removal requires a separate dependency review, a tested backup and explicit approval.
BEGIN READ ONLY;
SELECT 'No DROP, DELETE, or TRUNCATE operations are included.' AS destructive_changes;
ROLLBACK;
