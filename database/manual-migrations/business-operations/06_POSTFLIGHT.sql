BEGIN READ ONLY;
SELECT event_object_table, trigger_name, action_timing, event_manipulation
FROM information_schema.triggers WHERE trigger_schema='public' AND trigger_name LIKE 'business_%'
ORDER BY event_object_table,trigger_name,event_manipulation;

SELECT id,'partner' AS kind FROM public.chefs c WHERE onboarding_required AND is_active
  AND NOT EXISTS (SELECT 1 FROM public.business_onboarding_cases a WHERE a.chef_id=c.id AND a.approval_state='active')
UNION ALL
SELECT id,'rider' FROM public.delivery_personnel r WHERE onboarding_required AND is_active
  AND NOT EXISTS (SELECT 1 FROM public.business_onboarding_cases a WHERE a.rider_id=r.id AND a.approval_state='active');

SELECT reference FROM public.business_payout_evidence
WHERE checker_id IS NOT NULL AND (checker_id=maker_id OR checked_at IS NULL);
SELECT table_name,column_name FROM information_schema.columns
WHERE table_schema='public' AND table_name LIKE 'business_%' ORDER BY table_name,ordinal_position;
COMMIT;
