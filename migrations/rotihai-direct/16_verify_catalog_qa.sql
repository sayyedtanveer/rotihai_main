SELECT c.relrowsecurity AS protected,
 (SELECT count(*) FROM public.wa_catalog_bindings b LEFT JOIN public.wa_connections w
 ON w.id=b.connection_id AND w.chef_id=b.chef_id AND w.business_account_id=b.waba AND w.phone_number_id=b.phone
 AND w.environment='qa' AND w.provider='meta_qa' AND w.shared_qa
 AND w.status='active' AND w.revoked_at IS NULL
 WHERE (b.enabled AND (w.id IS NULL OR cardinality(b.eligible_categories)=0))
 OR (b.showcase AND NOT b.enabled)) AS invalid_bindings,
 (SELECT count(*) FROM public.wa_catalog_bindings WHERE enabled) AS enabled_bindings,
 (SELECT count(*) FROM public.wa_catalog_bindings WHERE showcase) AS native_menus
 FROM pg_class c WHERE c.oid='public.wa_catalog_bindings'::regclass;
