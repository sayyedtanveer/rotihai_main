-- Operator template, not a migration. Only after 15/16, dedicated QA ownership,
-- category eligibility, Meta authorization and one-time isolation review.
-- Enter IDs from the verified QA connection, not a phone number or secret.
DO $$
DECLARE
  connection_ref uuid := NULL;
  partner_ref text := NULL;
  waba_ref text := NULL;
  phone_ref text := NULL;
  business_ref text := NULL;
  catalog_ref text := NULL;
  category_refs text[] := '{}';
  evidence text := NULL;
BEGIN
  IF cardinality(category_refs)=0 OR evidence IS NULL OR
     EXISTS(SELECT 1 FROM public.wa_settings WHERE environment <> 'qa') THEN
    RAISE EXCEPTION 'Missing reviewed QA authorization';
  END IF;
  INSERT INTO public.wa_catalog_bindings
   (connection_id,chef_id,waba,phone,business,catalog,authorization_ref,eligible_categories,enabled,showcase)
  SELECT c.id,c.chef_id,c.business_account_id,c.phone_number_id,business_ref,catalog_ref,evidence,category_refs,true,false
  FROM public.wa_connections c JOIN public.chefs h ON h.id=c.chef_id
  WHERE c.id=connection_ref AND c.chef_id=partner_ref AND c.business_account_id=waba_ref
   AND c.phone_number_id=phone_ref AND c.environment='qa' AND c.provider='meta_qa'
   AND c.shared_qa AND c.status='active' AND c.revoked_at IS NULL AND h.is_active AND h.is_verified
   AND EXISTS (SELECT 1 FROM public.wa_qa_tester_routes t WHERE t.connection_id=c.id);
  IF NOT FOUND THEN RAISE EXCEPTION 'QA mapping not confirmed'; END IF;
END $$;
