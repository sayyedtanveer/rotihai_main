SELECT relname,relrowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace
 AND relname IN ('wa_usage','wa_commerce_profiles','wa_preview_entries','wa_invoice_previews','wa_plan_versions') ORDER BY relname;
SELECT tgname,tgenabled FROM pg_trigger WHERE tgfoid='public.wa_capture_usage()'::regprocedure ORDER BY tgname;
SELECT count(*) invalid FROM public.wa_usage WHERE amount_paise<0 OR cost_paise<0;
