/**
 * Voice Product Search Service
 * Finds products matching extracted voice intent and keywords
 */

import { db, products, productCuisines, productDietaryClassifications, productSpiceLevels, productIngredients, productAliases, cuisines, dietaryClassifications, spiceLevels } from "@shared/db";
import { sql, and, eq, ilike, inArray } from "drizzle-orm";
import { VoiceSearchIntent, VoiceSearchResult, type Product } from "@shared/schema";

/**
 * Search products by extracted voice intent
 * Filters by: cuisine, spice level, dietary requirements, price, availability
 */
export async function searchProductsByIntent(intent: VoiceSearchIntent, limit: number = 20): Promise<VoiceSearchResult> {
  const startTime = Date.now();

  try {
    // Build filters based on intent
    let baseQuery = db.select().from(products).where(eq(products.isAvailable, true));

    // TODO: Phase 2 - Implement proper M:M joins for filtering
    // For now, use simple category-based search
    
    // Filter by cuisine if specified
    if (intent.cuisine) {
      const cuisineRecord = await db.query.cuisines.findFirst({
        where: ilike(cuisines.name, `%${intent.cuisine}%`),
      });

      if (cuisineRecord) {
        // Would need to join with product_cuisines table
        // This is placeholder for Phase 2 implementation
      }
    }

    // Get all available products (Phase 1 simplified)
    const allProducts = await db.query.products.findMany({
      limit,
      where: eq(products.isAvailable, true),
    });

    const result: VoiceSearchResult = {
      status: "success",
      intent,
      products: (allProducts as Product[]) || [],
      totalCount: allProducts?.length || 0,
      executionTimeMs: Date.now() - startTime,
    };

    return result;
  } catch (error) {
    console.error("[PRODUCT-SEARCH] Error:", error);
    return {
      status: "error",
      intent,
      products: [],
      totalCount: 0,
      executionTimeMs: Date.now() - startTime,
    };
  }
}

/**
 * Fuzzy search products by keyword using pg_trgm
 */
export async function searchProductsMultilingual(
  keyword: string,
  chefId?: string,
  language: string = "en",
  limit: number = 20
): Promise<{ products: Product[]; totalCount: number; executionTimeMs: number }> {
  const startTime = Date.now();

  try {
    // TODO: Phase 2 - Implement actual pg_trgm fuzzy matching
    // For Phase 1, use simple ILIKE search on product names and aliases

    let query = db.query.products.findMany({
      limit,
      where: and(eq(products.isAvailable, true), ilike(products.name, `%${keyword}%`)),
    });

    const foundProducts = await query;

    return {
      products: (foundProducts as Product[]) || [],
      totalCount: foundProducts?.length || 0,
      executionTimeMs: Date.now() - startTime,
    };
  } catch (error) {
    console.error("[MULTILINGUAL-SEARCH] Error:", error);
    return {
      products: [],
      totalCount: 0,
      executionTimeMs: Date.now() - startTime,
    };
  }
}

/**
 * Get product variants for a matched product
 */
export async function getProductVariants(productId: string) {
  try {
    const variants = await db.query.productVariants.findMany({
      where: eq(productVariants.productId, productId),
    });
    return variants || [];
  } catch (error) {
    console.error("[GET-VARIANTS] Error:", error);
    return [];
  }
}
