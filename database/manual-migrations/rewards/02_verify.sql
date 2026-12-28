SELECT count(*) FILTER (WHERE tgenabled='O') AS enabled_triggers
FROM pg_trigger WHERE tgfoid='public.rh_coupon_transition()'::regprocedure;
SELECT state,count(*) FROM public.coupon_usages GROUP BY state;
SELECT count(*) AS broken_links FROM public.coupon_usages u
LEFT JOIN public.orders o ON o.id=u.order_id LEFT JOIN public.coupons c ON c.id=u.coupon_id
WHERE u.state<>'legacy' AND (c.id IS NULL OR o.id IS NULL);
SELECT count(*) AS public_codes FROM public.coupons WHERE is_public;
