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
import { eq, and, lte, gte, sql } from "drizzle-orm";

export interface OfferCalculation {
  offerId: string;
  productId: string;
  originalPrice: number;        // Product base price from DB
  effectivePrice: number;       // Original with product discount applied (paise)
  promotionalPrice: number;     // Offer promotional price (paise)
  maxDiscountedQuantity: number;
  quantity: number;
  
  // Calculated breakdown
  discountedQuantity: number;   // MIN(quantity, maxDiscountedQuantity)
  regularQuantity: number;      // quantity - discountedQuantity
  lineTotal: number;            // Final total (paise)
  lineDiscount: number;         // Platform cost (paise)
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
}

/**
 * Calculates effective selling price for a product
 * Applies existing product discount (offerPercentage)
 * 
 * Formula: price × (1 - offerPercentage / 100), rounded
 */
function calculateEffectivePrice(
  basePrice: number,
  offerPercentage: number
): number {
  return Math.round(basePrice * (1 - offerPercentage / 100));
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
  const result = await db.query.productOffers.findFirst({
    where: and(
      eq(productOffers.productId, productId),
      eq(productOffers.isActive, true),
      lte(productOffers.validFrom, atTime),
      gte(productOffers.validUntil, atTime)
    ),
  });

  if (!result) return null;

  return {
    id: result.id,
    productId: result.productId,
    name: result.name,
    promotionalPrice: result.promotionalPrice,
    maxDiscountedQuantity: result.maxDiscountedQuantity,
    maxOrderQuantity: result.maxOrderQuantity || undefined,
    validFrom: result.validFrom,
    validUntil: result.validUntil,
  };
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

  // Calculate effective price (with existing product discount applied)
  const effectivePrice = calculateEffectivePrice(
    product.price,
    product.offerPercentage || 0
  );

  // Apply offer tiering
  const discountedQuantity = Math.min(quantity, offer.maxDiscountedQuantity);
  const regularQuantity = quantity - discountedQuantity;

  // Calculate line total
  const discountedTotal = discountedQuantity * offer.promotionalPrice;
  const regularTotal = regularQuantity * effectivePrice;
  const lineTotal = discountedTotal + regularTotal;

  // Calculate platform discount (what platform is funding)
  const totalIfNoOffer = quantity * effectivePrice;
  const lineDiscount = totalIfNoOffer - lineTotal;

  // Format breakdown for display
  const breakdown =
    regularQuantity > 0
      ? `${discountedQuantity}×₹${offer.promotionalPrice / 100} + ${regularQuantity}×₹${effectivePrice / 100}`
      : `${discountedQuantity}×₹${offer.promotionalPrice / 100}`;

  return {
    offerId: offer.id,
    productId,
    originalPrice: product.price,
    effectivePrice,
    promotionalPrice: offer.promotionalPrice,
    maxDiscountedQuantity: offer.maxDiscountedQuantity,
    quantity,
    discountedQuantity,
    regularQuantity,
    lineTotal,
    lineDiscount,
    breakdown,
  };
}

/**
 * Validate offer constraints before applying to order
 * 
 * Checks:
 * - Offer still exists and is active
 * - Offer hasn't expired
 * - Offer redemption limit not exceeded
 * - Order quantity doesn't exceed maxOrderQuantity (if set)
 * 
 * Throws error if validation fails
 */
export async function validateOfferApplicability(
  offerId: string,
  quantity: number,
  atTime: Date = new Date()
): Promise<ActiveOffer> {
  const offer = await db.query.productOffers.findFirst({
    where: eq(productOffers.id, offerId),
  });

  if (!offer) {
    throw new Error(`Offer not found: ${offerId}`);
  }

  if (!offer.isActive) {
    throw new Error(`Offer is not active: ${offer.name}`);
  }

  if (atTime < offer.validFrom) {
    throw new Error(`Offer has not started yet: ${offer.name}`);
  }

  if (atTime > offer.validUntil) {
    throw new Error(`Offer has expired: ${offer.name}`);
  }

  // Check redemption limit
  if (offer.maxRedemptions && offer.redemptionCount >= offer.maxRedemptions) {
    throw new Error(
      `Offer redemption limit reached: ${offer.name} (${offer.redemptionCount}/${offer.maxRedemptions})`
    );
  }

  // Check order quantity limit
  if (offer.maxOrderQuantity && quantity > offer.maxOrderQuantity) {
    throw new Error(
      `Quantity exceeds offer maximum: ${quantity} > ${offer.maxOrderQuantity}`
    );
  }

  return {
    id: offer.id,
    productId: offer.productId,
    name: offer.name,
    promotionalPrice: offer.promotionalPrice,
    maxDiscountedQuantity: offer.maxDiscountedQuantity,
    maxOrderQuantity: offer.maxOrderQuantity || undefined,
    validFrom: offer.validFrom,
    validUntil: offer.validUntil,
  };
}

/**
 * Record offer usage (when order is created with offer pricing)
 * 
 * Increments redemption counter and creates offer_usages record
 * for audit trail and cost tracking
 */
export async function recordOfferUsage(
  offerId: string,
  orderId: string,
  calculation: OfferCalculation
): Promise<void> {
  await db.transaction(async (tx) => {
    // Insert usage record
    await tx.insert(offerUsages).values({
      offerId,
      orderId,
      productId: calculation.productId,
      orderedQuantity: calculation.quantity,
      discountedQuantity: calculation.discountedQuantity,
      regularQuantity: calculation.regularQuantity,
      promotionalPrice: calculation.promotionalPrice,
      regularPrice: calculation.effectivePrice,
      lineDiscount: calculation.lineDiscount,
      lineTotal: calculation.lineTotal,
    });

    // Increment redemption counter
    await tx
      .update(productOffers)
      .set({
        redemptionCount: sql`${productOffers.redemptionCount} + 1`,
      })
      .where(eq(productOffers.id, offerId));
  });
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
  });

  return await query;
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
  if (promotionalPrice < 0) {
    return { valid: false, error: "Promotional price cannot be negative" };
  }

  if (promotionalPrice >= product.price) {
    return {
      valid: false,
      error: `Promotional price (₹${promotionalPrice}) must be less than original price (₹${product.price})`,
    };
  }

  // Max discounted quantity validation
  if (maxDiscountedQuantity < 1) {
    return { valid: false, error: "Max discounted quantity must be at least 1" };
  }

  // Date validation
  if (validFrom >= validUntil) {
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
      totalRedemptions: sql<number>`COUNT(*)`,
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

/**
 * Format price for display
 */
export function formatPrice(paise: number): string {
  return `₹${(paise / 100).toFixed(0)}`;
}

/**
 * Format price with decimals for display
 */
export function formatPriceDetailed(paise: number): string {
  const rupees = paise / 100;
  return rupees % 1 === 0 ? `₹${rupees}` : `₹${rupees.toFixed(2)}`;
}
