-- For an error before 02 commits, issue ROLLBACK in that same migration session if it remains open.
-- For a committed migration, use the operational rollback and forward-repair guide. Preserve every ledger.
-- A restore must be rehearsed and account for payments and writes after the backup point. Do not restore over live state blindly.
BEGIN READ ONLY;
SELECT current_database() AS database_name, current_user AS review_role,
  state, count(*) AS migration_sessions
FROM pg_stat_activity
WHERE datname=current_database() AND pid<>pg_backend_pid() AND state='idle in transaction (aborted)'
GROUP BY state;

SELECT 'Before commit: roll back the failed transaction. After commit: retain history and forward-fix.' AS recovery_action;
ROLLBACK;
