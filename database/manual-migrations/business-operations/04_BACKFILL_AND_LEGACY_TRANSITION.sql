-- Inventory only. No verified or active state is manufactured by this script.
BEGIN READ ONLY;
SELECT id, category_id, is_active, compliance_status, fssai_verified
FROM public.chefs WHERE NOT onboarding_required ORDER BY is_active DESC,id;
SELECT id, is_active, status, total_deliveries
FROM public.delivery_personnel WHERE NOT onboarding_required ORDER BY is_active DESC,id;
SELECT id, chef_id, rider_id, state, approval_state
FROM public.business_onboarding_cases ORDER BY updated_at DESC;
COMMIT;
