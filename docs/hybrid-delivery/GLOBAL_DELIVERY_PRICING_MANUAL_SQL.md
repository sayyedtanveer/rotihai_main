# Global delivery pricing manual SQL

This change needs no new SQL migration, seed, data backfill, index or constraint. Reuse the current schema and record the pricing revision through the Admin policy editor so approval metadata remains in the existing history. If a target is missing the underlying Hybrid delivery schema, apply the existing, separately reviewed Hybrid migration sequence according to that target's preflight results. All statements below are PostgreSQL SQL suitable for the pgAdmin Query Tool.

## Schema preflight

Run against an authorized target. Continue to the inventory only when the required relations exist.

```sql
SELECT current_database() AS database_name,
       current_user AS database_user,
       to_regclass('public.delivery_areas') AS coverage_master,
       to_regclass('public.delivery_settings') AS fee_schedule,
       to_regclass('public.delivery_partner_payouts') AS rider_schedule,
       to_regclass('public.hybrid_delivery_policy_revisions') AS pricing_policy,
       to_regclass('public.checkout_quotes') AS reviewed_quotes,
       to_regclass('public.orders') AS saved_orders;
```

## Coverage, rates and revision inventory

```sql
BEGIN TRANSACTION READ ONLY;

SELECT a.id, a.name, a.is_active, COUNT(DISTINCT btrim(p.pincode)) AS valid_pincode_count,
       ARRAY_REMOVE(ARRAY_AGG(DISTINCT btrim(p.pincode)), NULL) AS valid_pincodes
FROM public.delivery_areas AS a
LEFT JOIN LATERAL unnest(a.pincodes) AS p(pincode) ON btrim(p.pincode) ~ '^[0-9]{6}$'
GROUP BY a.id, a.name, a.is_active
ORDER BY a.name;

SELECT id, name, min_distance, max_distance, price AS fee_rupees,
       min_order_amount AS legacy_waiver_minimum_rupees, pincode, is_active
FROM public.delivery_settings
ORDER BY NULLIF(btrim(pincode), '') NULLS FIRST, min_distance, max_distance, id;

SELECT id, name, min_distance, max_distance, payout_amount AS payout_rupees, pincode, is_active
FROM public.delivery_partner_payouts
ORDER BY NULLIF(btrim(pincode), '') NULLS FIRST, min_distance, max_distance, id;

SELECT version, status, effective_at, created_at,
       COALESCE(config->>'rateScope', 'pincode_first') AS rate_scope,
       config->>'removeOrdinarySubtotalWaiver' AS remove_subtotal_waiver
FROM public.hybrid_delivery_policy_revisions
WHERE kind = 'customerPricing' AND policy_key = 'default'
ORDER BY version DESC;

COMMIT;
```

## Slab readiness

```sql
WITH global_slabs AS (
  SELECT id, name, min_distance, max_distance, price,
         row_number() OVER (ORDER BY min_distance, max_distance, id) AS position,
         lag(min_distance) OVER (ORDER BY min_distance, max_distance, id) AS previous_min,
         lag(max_distance) OVER (ORDER BY min_distance, max_distance, id) AS previous_max
  FROM public.delivery_settings
  WHERE is_active AND NULLIF(btrim(pincode), '') IS NULL
)
SELECT name, min_distance, max_distance, price,
       CASE
         WHEN position = 1 AND min_distance <> 0 THEN 'First slab must start at 0.00 km'
         WHEN min_distance < 0 OR max_distance < min_distance OR price <= 0 THEN 'Invalid distance or fee'
         WHEN min_distance < previous_max OR
              (min_distance = previous_max AND (min_distance = max_distance OR previous_min = previous_max)) THEN 'Overlap'
         WHEN min_distance > previous_max + 0.01 THEN 'Gap before slab'
         ELSE 'OK'
       END AS check_result
FROM global_slabs
ORDER BY position;
```

Verify the query returns at least one active slab and covers the approved chargeable-distance range. Use the Admin proposed preview to check each boundary and each vendor radius. Environment flags come from deployment configuration. SQL inventory alone cannot establish the live pricing mode.
