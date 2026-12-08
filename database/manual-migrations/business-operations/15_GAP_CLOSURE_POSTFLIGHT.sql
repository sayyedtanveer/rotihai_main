BEGIN READ ONLY;
SELECT s.id AS inconsistent_replacement
FROM public.business_settlement_statements s
JOIN public.business_settlement_statements parent ON parent.id=s.supersedes_id
WHERE s.source_owner_id<>coalesce(parent.source_owner_id,parent.id)
  OR (s.kind,s.payee_id,s.period_start,s.period_end) IS DISTINCT FROM
     (parent.kind,parent.payee_id,parent.period_start,parent.period_end)
  OR NOT EXISTS (SELECT 1 FROM public.business_settlement_events e
    WHERE e.statement_id=parent.id AND e.state='superseded')
  OR EXISTS (SELECT 1 FROM public.business_settlement_sources original
    WHERE original.statement_id=s.source_owner_id AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(s.snapshot) line
      WHERE line->>'id'=original.source_id AND line->>'kind'=original.source_kind))
  OR EXISTS (SELECT 1 FROM jsonb_array_elements(s.snapshot) line WHERE NOT EXISTS (
    SELECT 1 FROM public.business_settlement_sources original WHERE original.statement_id=s.source_owner_id
      AND original.source_id=line->>'id' AND original.source_kind=line->>'kind'));

SELECT a.run_id AS self_approved_payout_run FROM public.business_payout_run_approvals a
JOIN public.business_payout_runs r ON a.run_id=r.id WHERE a.checker_id=r.maker_id;

SELECT order_id,issuer_gstin,count(*) AS duplicate_customer_invoices FROM public.business_invoices
WHERE kind='customer' GROUP BY order_id,issuer_gstin HAVING count(*)>1;

SELECT s.case_id,s.requirement,s.revision AS incorrect_purge FROM public.business_onboarding_submissions s
JOIN public.business_onboarding_cases c ON c.id=s.case_id
WHERE s.purged_at IS NOT NULL AND (s.sealed_data IS NOT NULL OR c.state<>'rejected' OR c.approval_state<>'pending');

SELECT conrelid::regclass AS relation,conname,pg_get_constraintdef(oid)
FROM pg_constraint WHERE conrelid IN ('public.business_settlement_statements'::regclass,
  'public.business_payout_run_approvals'::regclass,'public.business_onboarding_retention_holds'::regclass,
  'public.business_onboarding_submissions'::regclass)
ORDER BY 1,2;
COMMIT;
