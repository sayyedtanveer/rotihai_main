-- QA only. Read-only audit, no private registration fields or document contents.
BEGIN READ ONLY;
SELECT i.indisvalid AS valid,i.indisready AS ready,pg_get_indexdef(i.indexrelid) AS definition
FROM pg_index i WHERE i.indexrelid=to_regclass('public.business_checkout_partner_scope_idx');

SELECT count(*) AS invalid_policy_links
FROM public.business_gst_rules r
LEFT JOIN public.business_gst_rules p ON p.id::text=r.facts#>>'{binding,policyId}'
LEFT JOIN public.business_gst_approvals a ON a.rule_id=p.id
WHERE r.facts ? 'binding' AND (a.rule_id IS NULL OR NOT (p.facts ? 'policy')
  OR p.version::text IS DISTINCT FROM (r.facts#>>'{binding,policyVersion}')
  OR r.valid_from<p.valid_from OR (p.valid_until IS NOT NULL AND (r.valid_until IS NULL OR r.valid_until>p.valid_until))
  OR NOT (r.facts ? 'checkout') OR COALESCE(r.facts#>>'{binding,profileVersion}','') !~ '^[a-f0-9]{64}$');

SELECT count(*) AS self_approvals
FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON a.rule_id=r.id
WHERE a.approved_by=r.prepared_by;

SELECT p.chef_type, count(*) AS active_partners,
  count(*) FILTER (WHERE c.approval_state='active' AND t.outcome='verified') AS reviewed_declarations
FROM public.chefs p LEFT JOIN public.business_onboarding_cases c ON c.chef_id=p.id AND c.state<>'rejected'
LEFT JOIN LATERAL (
 SELECT r.outcome FROM public.business_onboarding_submissions s
 LEFT JOIN public.business_onboarding_reviews r USING (case_id,requirement,revision)
 WHERE s.case_id=c.id AND s.requirement='tax_profile' ORDER BY s.revision DESC LIMIT 1
) t ON true WHERE p.is_active GROUP BY p.chef_type;
COMMIT;
