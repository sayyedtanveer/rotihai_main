SELECT c.relrowsecurity AS rls,
 EXISTS (SELECT FROM pg_trigger WHERE tgrelid=c.oid AND tgname='company_tax_history' AND tgenabled='O') AS immutable,
 position('rotihai.qa_gst_rule' in pg_get_functiondef('public.guard_business_gst_approval()'::regprocedure))>0 AS scoped_guard,
 NOT has_table_privilege('anon',c.oid,'SELECT') AND NOT has_table_privilege('authenticated',c.oid,'SELECT') AS private
 FROM pg_class c WHERE c.oid='public.business_company_tax_profiles'::regclass;
