import { sql } from "drizzle-orm";
import { chefs, products } from "@shared/schema";

// Read the optional rollout columns without requiring a migration on legacy installations.
export function publicKitchenCondition() {
  return sql`(COALESCE(to_jsonb(${chefs})->>'onboarding_required', 'false') <> 'true' OR ${chefs.isActive})`;
}

export function publicProductCondition(includeManagedUnavailable = false) {
  return sql`COALESCE(to_jsonb(${products})->>'partner_catalog_state', 'published') = 'published'
    AND NOT EXISTS (
      SELECT 1 FROM public.chefs AS owner
      WHERE owner.id = ${products.chefId}
        AND COALESCE(to_jsonb(owner)->>'onboarding_required', 'false') = 'true'
        AND (NOT owner.is_active OR
          (NOT ${includeManagedUnavailable} AND (NOT ${products.isAvailable} OR ${products.stockQuantity} <= 0)))
    )`;
}
