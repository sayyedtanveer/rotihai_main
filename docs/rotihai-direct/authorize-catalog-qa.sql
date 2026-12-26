-- Operator template, not a migration. Only after 15/16, dedicated QA ownership,
-- category eligibility, Meta authorization and one-time isolation review.
-- DO NOT execute while the asset mismatch is unresolved. Run only the SELECT first.
-- Confirm that its single result matches Admin preflight. No tester IDs or secrets.
SELECT c.id AS connection_ref,c.chef_id,c.business_account_id,c.phone_number_id,
 EXISTS(SELECT 1 FROM public.wa_qa_tester_routes t WHERE t.connection_id=c.id) AS has_route
FROM public.wa_connections c
WHERE c.chef_id='NLIjWWk8BowQeSFqJNTlk' AND c.environment='qa' AND c.provider='meta_qa'
 AND c.shared_qa AND c.status='active' AND c.revoked_at IS NULL;

-- Separate authorization step. Never infer compliance or catalog from its name.
DO $$
DECLARE
  connection_ref uuid := NULL;
  partner_ref text := 'NLIjWWk8BowQeSFqJNTlk';
  waba_ref text := '1062909810155142';
  phone_ref text := '1487363457788833';
  business_ref text := '377895647609003';
  catalog_ref text := NULL;
  -- Observed menu category only. Supply approval evidence separately.
  category_refs text[] := ARRAY['ce4cbd16-a9ef-4e8b-94fa-9cf1548062b8'];
  evidence text := NULL;
BEGIN
  IF connection_ref IS NULL OR catalog_ref IS NULL OR evidence IS NULL OR
     NOT EXISTS(SELECT 1 FROM public.wa_settings WHERE environment='qa') OR
     cardinality(category_refs)=0 OR EXISTS(SELECT 1 FROM unnest(category_refs) AS a(category)
       WHERE NOT EXISTS(SELECT 1 FROM public.products p WHERE p.chef_id=partner_ref AND p.category_id=a.category)) OR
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
