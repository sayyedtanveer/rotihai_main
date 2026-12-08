/**
 * Offer Service
 * 
 * Centralized business logic for Dynamic Product Offers.
 * Reusable across cart, checkout, order creation, and reporting.
 * 
 * Business Rules:
 * 1. Promotional units use discounted price (absolute, no stacking)
 * 2. Regular units use product's effective selling price (with existing discount applied)
 * 3. No double-discounting of product discount
 * 4. Platform funds the discount (not deducted from chef)
 * 5. One active offer per product (Phase 1)
 */

import { db } from "@shared/db";
import {
  productOffers,
  offerUsages,
  products,
} from "@shared/schema";
import { eq, and, lte, gte, inArray, sql } from "drizzle-orm";
import { discountedUnitPricePaise } from "@shared/billing";
import { calculateOfferTiers, hasOfferEndedOrReachedLimit } from "@shared/offerPricing";

export interface OfferCalculation {
  offerId: string;
  productId: string;
  originalPrice: number;        // Product base price from DB
  effectivePrice: number;       // Original with product discount applied (rupees)
  promotionalPrice: number;     // Offer promotional price (rupees)
  maxDiscountedQuantity: number;
  quantity: number;
  
  // Calculated breakdown
  discountedQuantity: number;   // MIN(quantity, maxDiscountedQuantity)
  regularQuantity: number;      // quantity - discountedQuantity
  lineTotal: number;            // Final total (rupees)
  lineDiscount: number;         // Platform cost (rupees)
  breakdown: string;            // Display: "5×₹5 + 2×₹108"
}

export interface ActiveOffer {
  id: string;
  productId: string;
  name: string;
  promotionalPrice: number;
  maxDiscountedQuantity: number;
  maxOrderQuantity?: number;
  validFrom: Date;
  validUntil: Date;
  isActive: true;
}

/**
 * Calculates effective selling price for a product
 * Applies the current fixed-rupee product discount.
 */
function calculateEffectivePrice(
  basePrice: number,
  offerPercentage: number
): number {
  return discountedUnitPricePaise(basePrice, offerPercentage) / 100;
}

/**
 * Get active offer for a product at a specific time (or now)
 * 
 * Returns null if:
 * - No offer exists for product
 * - Offer is not active
 * - Offer has expired
 * - Offer hasn't started yet
 */
export async function getActiveOfferForProduct(
  productId: string,
  atTime: Date = new Date()
): Promise<ActiveOffer | null> {
  return (await getActiveOffersForProducts([productId], db, atTime)).get(productId) ?? null;
}

type OfferConnection = Pick<typeof db, "select" | "query" | "insert">;

export async function getActiveOffersForProducts(
  productIds: string[],
  connection: OfferConnection = db,
  atTime = new Date(),
  lock = false,
): Promise<Map<string, ActiveOffer>> {
  if (productIds.length === 0) return new Map();
  const where = and(inArray(productOffers.productId, productIds), eq(productOffers.isActive, true));
  if (lock) {
    // Lock in the same order across checkouts, then take a fresh read of campaign usage.
    await connection.select({ id: productOffers.id }).from(productOffers)
      .where(where).orderBy(productOffers.id).for("update");
    atTime = new Date();
  }
  const rows = await connection.query.productOffers.findMany({
    where: and(where, lte(productOffers.validFrom, atTime), gte(productOffers.validUntil, atTime)),
    extras: table => ({ usedRedemptions: sql<number>`offer_redemptions_in_use(${table.id})`.as("used_redemptions") }),
  });
  return new Map(rows
    .filter(offer => !hasOfferEndedOrReachedLimit({ ...offer, redemptionCount: offer.usedRedemptions }, atTime))
    .map(offer => [offer.productId, {
      id: offer.id, productId: offer.productId, name: offer.name,
      promotionalPrice: offer.promotionalPrice, maxDiscountedQuantity: offer.maxDiscountedQuantity,
      maxOrderQuantity: offer.maxOrderQuantity ?? undefined,
      validFrom: offer.validFrom, validUntil: offer.validUntil, isActive: true,
    }]));
}

export function isOptionalOfferLimit(value: unknown): boolean {
  return value == null || (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 2147483647);
}

export async function attachCatalogOffers<T extends {
  id: string; price: number; offerPercentage?: number; isAvailable?: boolean;
  hasVariants?: boolean; variants?: Array<{ price: number; isActive?: boolean; isAvailable?: boolean }>;
}>(catalog: T[]): Promise<Array<T & { offer: ActiveOffer | null }>> {
  const offers = await getActiveOffersForProducts(catalog.map(product => product.id));
  return catalog.map(product => {
    const offer = offers.get(product.id) ?? null;
    const prices = product.hasVariants
      ? (product.variants ?? []).filter(variant => variant.isActive !== false && variant.isAvailable !== false).map(variant => variant.price)
      : [product.price];
    const eligible = offer && product.isAvailable !== false &&
      prices.some(price => offer.promotionalPrice < calculateEffectivePrice(price, product.offerPercentage ?? 0));
    return { ...product, offer: eligible ? offer : null };
  });
}

/**
 * Calculate promotional pricing for a product with active offer
 * 
 * Returns pricing breakdown showing:
 * - How many units at promotional price
 * - How many at regular price
 * - Final total
 * - Platform discount cost
 * 
 * Core Formula:
 * discountedQty = MIN(quantity, maxDiscountedQuantity)
 * regularQty = quantity - discountedQty
 * lineTotal = (discountedQty × promotionalPrice) + (regularQty × effectivePrice)
 * lineDiscount = (quantity × effectivePrice) - lineTotal
 */
export async function calculateOfferPricing(
  productId: string,
  quantity: number,
  atTime: Date = new Date()
): Promise<OfferCalculation | null> {
  // Get product
  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
  });

  if (!product) {
    throw new Error(`Product not found: ${productId}`);
  }

  // Get active offer
  const offer = await getActiveOfferForProduct(productId, atTime);
  if (!offer) {
    return null; // No active offer for this product
  }

  return previewOfferPricing(product, offer, quantity);
}

export function previewOfferPricing(
  product: Pick<typeof products.$inferSelect, "id" | "price" | "offerPercentage">,
  offer: Pick<ActiveOffer, "id" | "promotionalPrice" | "maxDiscountedQuantity"> & {
    maxOrderQuantity?: number | null;
  },
  quantity: number,
): OfferCalculation | null {
  const effectivePrice = calculateEffectivePrice(product.price, product.offerPercentage || 0);
  if (offer.promotionalPrice >= effectivePrice) return null;

  return {
    offerId: offer.id,
    productId: product.id,
    originalPrice: product.price,
    effectivePrice,
    promotionalPrice: offer.promotionalPrice,
    maxDiscountedQuantity: offer.maxDiscountedQuantity,
    quantity,
    ...calculateOfferTiers(
      quantity, effectivePrice, offer.promotionalPrice,
      offer.maxDiscountedQuantity, offer.maxOrderQuantity
    ),
  };
}

export type OrderOfferPricing = {
  offerId: string;
  regularUnitPricePaise: number;
  promotionalUnitPricePaise: number;
  promotionalQuantity: number;
  regularQuantity: number;
  promotionalSubtotalPaise: number;
  regularSubtotalPaise: number;
  savingsPaise: number;
  maxDiscountedQuantity: number;
  maxOrderQuantity?: number;
};

export async function recordOfferUsage(
  connection: OfferConnection,
  orderId: string,
  items: Array<{ id: string; quantity: number; promotion?: OrderOfferPricing }>,
) {
  const usages = new Map<string, typeof offerUsages.$inferInsert>();
  for (const { id, quantity, promotion } of items) {
    if (!promotion) continue;
    const usage = usages.get(promotion.offerId) ?? {
      offerId: promotion.offerId, orderId, productId: id,
      orderedQuantity: 0, discountedQuantity: 0, regularQuantity: 0,
      promotionalPrice: promotion.promotionalUnitPricePaise / 100,
      regularPrice: promotion.regularUnitPricePaise / 100,
      lineDiscount: 0, lineTotal: 0,
    };
    usage.orderedQuantity += quantity;
    usage.discountedQuantity += promotion.promotionalQuantity;
    usage.regularQuantity += promotion.regularQuantity;
    if (usage.regularPrice !== promotion.regularUnitPricePaise / 100) usage.regularPrice = null;
    usage.lineDiscount += promotion.savingsPaise / 100;
    usage.lineTotal += (promotion.promotionalSubtotalPaise + promotion.regularSubtotalPaise) / 100;
    usages.set(promotion.offerId, usage);
  }
  for (const usage of [...usages.values()].sort((a, b) => a.offerId.localeCompare(b.offerId))) {
    await connection.insert(offerUsages).values(usage);
  }
}

/**
 * Get all offers (for admin listing)
 * 
 * Filters by status (active, expired, scheduled, all)
 */
export async function getOffers(
  status: "active" | "expired" | "scheduled" | "all" = "all",
  limit: number = 50,
  offset: number = 0
): Promise<any[]> {
  const now = new Date();
  let whereCondition: any = undefined;

  if (status === "active") {
    whereCondition = and(
      eq(productOffers.isActive, true),
      lte(productOffers.validFrom, now),
      gte(productOffers.validUntil, now)
    );
  } else if (status === "expired") {
    whereCondition = sql`${productOffers.validUntil} < ${now}`;
  } else if (status === "scheduled") {
    whereCondition = sql`${productOffers.validFrom} > ${now}`;
  }

  const query = db.query.productOffers.findMany({
    where: whereCondition,
    limit,
    offset,
    orderBy: (table) => [sql`${table.createdAt} DESC`],
    extras: table => ({ usedRedemptions: sql<number>`offer_redemptions_in_use(${table.id})`.as("used_redemptions") }),
  });

  return (await query).map(offer => ({ ...offer, redemptionCount: offer.usedRedemptions }));
}

/**
 * Get offer details with product information
 */
export async function getOfferDetails(offerId: string): Promise<any> {
  const offer = await db.query.productOffers.findFirst({
    where: eq(productOffers.id, offerId),
  });

  if (!offer) {
    throw new Error(`Offer not found: ${offerId}`);
  }

  // Get product info
  const product = await db.query.products.findFirst({
    where: eq(products.id, offer.productId),
  });

  return {
    offer,
    product,
  };
}

/**
 * Validate offer configuration before creation/update
 * 
 * Checks:
 * - Promotional price < original product price
 * - Promotional price >= 0
 * - maxDiscountedQuantity >= 1
 * - validFrom <= validUntil
 * - Product exists
 * - No other active offer for product (for creation only)
 */
export async function validateOfferConfig(
  productId: string,
  promotionalPrice: number,
  maxDiscountedQuantity: number,
  validFrom: Date,
  validUntil: Date,
  isCreating: boolean = true,
  existingOfferId?: string
): Promise<{ valid: boolean; error?: string }> {
  // Product exists
  const product = await db.query.products.findFirst({
    where: eq(products.id, productId),
  });

  if (!product) {
    return { valid: false, error: `Product not found: ${productId}` };
  }

  // Promotional price validation
  if (!Number.isSafeInteger(promotionalPrice) || promotionalPrice < 1) {
    return { valid: false, error: "Promotional price must be a positive whole-rupee amount" };
  }

  const effectivePrice = calculateEffectivePrice(product.price, product.offerPercentage || 0);
  if (promotionalPrice >= effectivePrice) {
    return {
      valid: false,
      error: `Promotional price (₹${promotionalPrice}) must be less than the current selling price (₹${effectivePrice})`,
    };
  }

  // Max discounted quantity validation
  if (!Number.isSafeInteger(maxDiscountedQuantity) || maxDiscountedQuantity < 1) {
    return { valid: false, error: "Max discounted quantity must be at least 1" };
  }

  // Date validation
  if (!Number.isFinite(validFrom.getTime()) || !Number.isFinite(validUntil.getTime()) || validFrom >= validUntil) {
    return {
      valid: false,
      error: "Valid from date must be before valid until date",
    };
  }

  // Check for conflicting active offers (Phase 1: one active per product)
  if (isCreating) {
    const existingActive = await db.query.productOffers.findFirst({
      where: and(
        eq(productOffers.productId, productId),
        eq(productOffers.isActive, true)
      ),
    });

    if (existingActive) {
      return {
        valid: false,
        error: `Product already has an active offer: ${existingActive.name}. Deactivate it first.`,
      };
    }
  } else if (existingOfferId) {
    // When updating, allow as long as it's the same offer
    const existingActive = await db.query.productOffers.findFirst({
      where: and(
        eq(productOffers.productId, productId),
        eq(productOffers.isActive, true),
        sql`id != ${existingOfferId}`
      ),
    });

    if (existingActive) {
      return {
        valid: false,
        error: `Another offer is already active for this product: ${existingActive.name}`,
      };
    }
  }

  return { valid: true };
}

/**
 * Deactivate an offer (when expired or manually deactivated)
 */
export async function deactivateOffer(offerId: string): Promise<void> {
  await db
    .update(productOffers)
    .set({
      isActive: false,
      deactivatedAt: new Date(),
    })
    .where(eq(productOffers.id, offerId));
}

/**
 * Activate an offer
 */
export async function activateOffer(offerId: string): Promise<void> {
  const offer = await db.query.productOffers.findFirst({
    where: eq(productOffers.id, offerId),
  });

  if (!offer) {
    throw new Error(`Offer not found: ${offerId}`);
  }

  // Validate config
  const validation = await validateOfferConfig(
    offer.productId,
    offer.promotionalPrice,
    offer.maxDiscountedQuantity,
    offer.validFrom,
    offer.validUntil,
    false,
    offerId
  );

  if (!validation.valid) {
    throw new Error(`Cannot activate offer: ${validation.error}`);
  }

  await db
    .update(productOffers)
    .set({
      isActive: true,
      activatedAt: new Date(),
    })
    .where(eq(productOffers.id, offerId));
}

/**
 * Get offer usage statistics (for admin dashboard)
 */
export async function getOfferUsageStats(offerId: string): Promise<any> {
  const stats = await db
    .select({
      totalRedemptions: sql<number>`offer_redemptions_in_use(${offerId}::varchar)`,
      totalDiscountGiven: sql<number>`SUM(line_discount)`,
      totalQuantitySold: sql<number>`SUM(ordered_quantity)`,
      totalUnitsAtPromo: sql<number>`SUM(discounted_quantity)`,
      avgOrderValue: sql<number>`AVG(line_total)`,
    })
    .from(offerUsages)
    .where(eq(offerUsages.offerId, offerId));

  return stats[0] || {
    totalRedemptions: 0,
    totalDiscountGiven: 0,
    totalQuantitySold: 0,
    totalUnitsAtPromo: 0,
    avgOrderValue: 0,
  };
}
