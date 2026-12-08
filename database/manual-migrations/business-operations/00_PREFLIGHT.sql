BEGIN READ ONLY;
SELECT current_database(), current_user, current_schema();
SELECT table_name, column_name, data_type, column_default
FROM information_schema.columns
WHERE table_schema='public' AND table_name IN
  ('chefs','partner_users','delivery_personnel','orders','subscription_delivery_logs',
   'admin_users','payout_transactions','business_onboarding_cases')
  AND column_name IN ('id','chef_id','is_active','assigned_to','delivery_person_id',
    'onboarding_required','approval_state','amount','status','transaction_id')
ORDER BY table_name,column_name;

SELECT table_name, constraint_name, constraint_type
FROM information_schema.table_constraints
WHERE table_schema='public'
  AND (table_name LIKE 'business_%' OR table_name IN ('chefs','delivery_personnel','payout_transactions'))
ORDER BY table_name,constraint_name;

SELECT lower(transaction_id) AS normalized_reference, count(*) AS uses
FROM public.payout_transactions
WHERE status='paid' AND transaction_id IS NOT NULL
GROUP BY lower(transaction_id) HAVING count(*) > 1;

SELECT count(*) FILTER (WHERE fssai_verified AND compliance_status='verified') AS flags_requiring_evidence_review,
  count(*) FILTER (WHERE is_active AND NOT (fssai_verified AND compliance_status='verified')) AS active_partner_exceptions
FROM public.chefs;
SELECT count(*) FILTER (WHERE is_active) AS active_riders_for_transition_inventory FROM public.delivery_personnel;
COMMIT;
