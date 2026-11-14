/**
 * Mock offer data for Phase 1 UI development
 * This will be replaced with real API calls in Phase 2
 */

export interface MockProductOffer {
  id: string;
  productId: string;
  productName: string;
  originalPrice: number; // in paise (₹10 = 1000)
  discountedPrice: number; // in paise (₹5 = 500)
  maxDiscountedQuantity: number; // max 5 units at discounted price
  minQualifyingQuantity: number;
  validFrom: string; // ISO date
  validUntil: string; // ISO date
  isActive: boolean;
  createdAt: string;
  description?: string;
}

// Sample mock offers
export const mockOffers: MockProductOffer[] = [
  {
    id: "offer-001",
    productId: "roti-001",
    productName: "Butter Roti",
    originalPrice: 1000, // ₹10
    discountedPrice: 500, // ₹5
    maxDiscountedQuantity: 5,
    minQualifyingQuantity: 1,
    validFrom: "2026-11-01",
    validUntil: "2026-11-30",
    isActive: true,
    createdAt: "2026-11-01T10:00:00Z",
    description: "Special promotional pricing",
  },
  {
    id: "offer-002",
    productId: "paneer-001",
    productName: "Paneer Butter Masala",
    originalPrice: 3000, // ₹30
    discountedPrice: 2000, // ₹20
    maxDiscountedQuantity: 3,
    minQualifyingQuantity: 1,
    validFrom: "2026-11-05",
    validUntil: "2026-11-15",
    isActive: true,
    createdAt: "2026-11-05T12:00:00Z",
    description: "Diwali special offer",
  },
  {
    id: "offer-003",
    productId: "dal-001",
    productName: "Dal Makhani",
    originalPrice: 2500, // ₹25
    discountedPrice: 1500, // ₹15
    maxDiscountedQuantity: 2,
    minQualifyingQuantity: 1,
    validFrom: "2026-10-01",
    validUntil: "2026-10-31",
    isActive: false,
    createdAt: "2026-10-01T08:00:00Z",
    description: "October flash sale",
  },
];

// Mock products for selection dropdown
export const mockProducts = [
  { id: "roti-001", name: "Butter Roti", price: 1000 },
  { id: "paneer-001", name: "Paneer Butter Masala", price: 3000 },
  { id: "dal-001", name: "Dal Makhani", price: 2500 },
  { id: "naan-001", name: "Tandoori Naan", price: 1200 },
  { id: "biryani-001", name: "Chicken Biryani", price: 3500 },
];

/**
 * Calculate tiered pricing for an offer with existing product discount consideration
 * 
 * PRICING HIERARCHY:
 * - First maxDiscountedQty units: use discountedPrice (promotional price)
 * - Additional units: use effective regular price (original price with offerPercentage applied)
 * - This prevents discount stacking while preserving existing product discount
 * 
 * @param quantity - Total quantity
 * @param originalPrice - Original/base product price from DB
 * @param discountedPrice - Promotional price for first N units
 * @param maxDiscountedQty - Max units eligible for promotional price
 * @param offerPercentage - Existing product discount percentage (0-100)
 * @returns Pricing breakdown with quantities, totals, and display string
 */
export function calculateOfferedPrice(
  quantity: number,
  originalPrice: number,
  discountedPrice: number,
  maxDiscountedQty: number,
  offerPercentage: number = 0
): {
  discountedQty: number;
  regularQty: number;
  totalPrice: number;
  totalDiscount: number;
  breakdown: string;
} {
  const discountedQty = Math.min(quantity, maxDiscountedQty);
  const regularQty = quantity - discountedQty;

  // Calculate effective regular price: apply existing product discount to base price
  // This prevents double-discounting on additional units beyond the promotional tier
  const effectiveRegularPrice = Math.round(
    originalPrice * (1 - offerPercentage / 100)
  );

  const discountedTotal = discountedQty * discountedPrice;
  const regularTotal = regularQty * effectiveRegularPrice;
  const totalPrice = discountedTotal + regularTotal;

  // Savings calculation compares against the effective regular price (not original)
  // to accurately reflect what customer saves with the promotional offer
  const totalIfNoOffer = quantity * effectiveRegularPrice;
  const totalDiscount = totalIfNoOffer - totalPrice;

  // Format breakdown string for UI display
  const regularPriceDisplay = effectiveRegularPrice / 100;
  const breakdown =
    regularQty > 0
      ? `${discountedQty}×₹${discountedPrice / 100} + ${regularQty}×₹${regularPriceDisplay}`
      : `${discountedQty}×₹${discountedPrice / 100}`;

  return {
    discountedQty,
    regularQty,
    totalPrice,
    totalDiscount,
    breakdown,
  };
}

/**
 * Format price in paise to rupees (for legacy code using paise)
 */
export function formatPrice(paise: number): string {
  return `₹${(paise / 100).toFixed(0)}`;
}

/**
 * Format price already in rupees (no conversion - for offers/new pricing)
 */
export function formatRupees(rupees: number): string {
  return `₹${rupees}`;
}

/**
 * Format price with decimals
 */
export function formatPriceDetailed(paise: number): string {
  const rupees = paise / 100;
  return rupees % 1 === 0 ? `₹${rupees}` : `₹${rupees.toFixed(2)}`;
}
