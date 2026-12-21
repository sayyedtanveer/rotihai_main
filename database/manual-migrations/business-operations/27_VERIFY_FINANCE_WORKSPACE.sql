-- Expect 3 tables with RLS, 4 enabled triggers, zero approvals on closed rules.
SELECT (SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relrowsecurity
  AND relname IN ('business_finance_drafts','business_gst_reviews','business_finance_evidence')) AS protected_tables,
 (SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.business_gst_reviews'::regclass,'public.business_gst_approvals'::regclass,'public.business_finance_evidence'::regclass)
  AND tgname IN ('gst_review_transition','gst_closed_guard','gst_review_immutable','finance_evidence_immutable') AND tgenabled='O') AS enabled_triggers,
 (SELECT count(*) FROM public.business_gst_reviews r JOIN public.business_gst_approvals a USING(rule_id)
  WHERE r.decision IN ('cancelled','rejected')) AS conflicts;
