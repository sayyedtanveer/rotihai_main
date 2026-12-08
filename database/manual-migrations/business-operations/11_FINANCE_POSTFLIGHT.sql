BEGIN READ ONLY;
SELECT table_name,constraint_name,constraint_type FROM information_schema.table_constraints
WHERE table_schema='public' AND (table_name LIKE 'business_gst_%' OR table_name LIKE 'business_invoice%'
  OR table_name LIKE 'business_settlement_%' OR table_name LIKE 'business_payout_run%' OR table_name IN ('business_finance_exceptions','business_finance_permissions'))
ORDER BY table_name,constraint_name;

SELECT r.id AS conflicting_rule, later.id AS other_rule FROM public.business_gst_rules r
JOIN public.business_gst_approvals a ON a.rule_id=r.id
JOIN public.business_gst_rules later ON later.id>r.id AND later.supply_key=r.supply_key
  AND daterange(r.valid_from,r.valid_until,'[)') && daterange(later.valid_from,later.valid_until,'[)')
JOIN public.business_gst_approvals b ON b.rule_id=later.id;

SELECT id FROM public.business_invoices WHERE issued_at IS NOT NULL
  AND (invoice_number IS NULL OR issued_by=prepared_by);
SELECT id FROM public.business_settlement_statements s
WHERE NOT EXISTS (SELECT 1 FROM public.business_settlement_sources p WHERE p.statement_id=s.id)
  OR NOT EXISTS (SELECT 1 FROM public.business_settlement_events e WHERE e.statement_id=s.id AND revision=1 AND state='frozen');
SELECT id FROM public.business_payout_runs r WHERE NOT EXISTS
  (SELECT 1 FROM public.business_payout_run_members m WHERE m.run_id=r.id);
SELECT permission,count(*) FROM public.business_finance_permissions GROUP BY permission ORDER BY permission;
COMMIT;
