/**
 * 🆕 Hook for fetching active offers
 * 
 * Provides utilities to fetch product offers from the backend
 * - useProductOffer: Get offer for a specific product
 * - useProductsWithOffers: Get list of products with their active offers
 */

import { useQuery } from "@tanstack/react-query";

interface ProductOffer {
  id: string;
  name: string;
  description?: string;
  promotionalPrice: number;
  maxDiscountedQuantity: number;
  maxOrderQuantity?: number | null;
  validFrom: string;
  validUntil: string;
  isActive: boolean;
  redemptionCount?: number;
  maxRedemptions?: number | null;
}

interface ProductWithOffer {
  id: string;
  name: string;
  price: number;
  offer: ProductOffer | null;
  [key: string]: any;
}

/**
 * Fetch active offer for a specific product
 * 
 * @param productId - Product ID to fetch offer for
 * @param options - React Query options
 * @returns { offer, isLoading, error, isError }
 */
export function useProductOffer(
  productId: string | null | undefined,
  options = {}
) {
  return useQuery({
    queryKey: ["product-offer", productId],
    queryFn: async () => {
      if (!productId) return { offer: null };
      
      const res = await fetch(`/api/products/${productId}/offer`);
      if (!res.ok) throw new Error("Failed to fetch product offer");
      return res.json() as Promise<{ offer: ProductOffer | null }>;
    },
    enabled: !!productId,
    staleTime: 5 * 60 * 1000, // 5 minutes
    ...options,
  });
}

/**
 * Fetch all products with their active offers
 * 
 * @param categoryId - Optional category ID to filter products
 * @param includeOfferDetails - Include full offer details (default: false)
 * @param options - React Query options
 * @returns { products, isLoading, error, isError }
 */
export function useProductsWithOffers(
  categoryId: string | null | undefined = null,
  includeOfferDetails = false,
  options = {}
) {
  const queryParams = new URLSearchParams();
  if (categoryId) queryParams.append("categoryId", categoryId);
  if (includeOfferDetails) queryParams.append("includeOfferDetails", "true");
  const query = queryParams.toString();

  return useQuery({
    queryKey: ["products-with-offers", categoryId, includeOfferDetails],
    queryFn: async () => {
      const url = `/api/products/with-offers${query ? "?" + query : ""}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("Failed to fetch products with offers");
      return res.json() as Promise<{ products: ProductWithOffer[] }>;
    },
    staleTime: 5 * 60 * 1000, // 5 minutes
    ...options,
  });
}

/**
 * Utility function to check if a product has an active offer
 */
export function hasActiveOffer(offer: ProductOffer | null | undefined): boolean {
  if (!offer) return false;
  const now = new Date();
  return offer.isActive && new Date(offer.validUntil) >= now;
}

/**
 * Utility function to calculate discount percentage for an offer
 */
export function calculateOfferDiscount(
  originalPrice: number,
  promotionalPrice: number
): number {
  if (originalPrice === 0) return 0;
  return Math.round(((originalPrice - promotionalPrice) / originalPrice) * 100);
}

/**
 * Utility function to check if offer is about to expire (within 24 hours)
 */
export function isOfferExpiring(offer: ProductOffer): boolean {
  if (!offer || !hasActiveOffer(offer)) return false;
  const now = new Date();
  const validUntil = new Date(offer.validUntil);
  const hoursRemaining = (validUntil.getTime() - now.getTime()) / (1000 * 60 * 60);
  return hoursRemaining > 0 && hoursRemaining <= 24;
}

/**
 * Calculate tiered pricing for a cart item with offer
 * Mirrors offerService.calculateOfferPricing() from backend
 * 
 * @param quantity - Total quantity ordered
 * @param originalPrice - Regular price in paise
 * @param offer - Active offer object
 * @returns Pricing breakdown
 */
export interface PricingBreakdown {
  discountedQuantity: number;
  regularQuantity: number;
  discountedTotal: number;
  regularTotal: number;
  lineTotal: number;
  breakdown: string; // Human-readable: "2×₹5 + 3×₹10"
}

export function calculateTieredPricing(
  quantity: number,
  originalPrice: number,
  offer: ProductOffer | null | undefined
): PricingBreakdown {
  if (!offer || !hasActiveOffer(offer)) {
    // No offer: all units at regular price
    const lineTotal = quantity * originalPrice;
    return {
      discountedQuantity: 0,
      regularQuantity: quantity,
      discountedTotal: 0,
      regularTotal: lineTotal,
      lineTotal,
      breakdown: `${quantity}×₹${originalPrice}`, // No division - prices are in rupees
    };
  }

  // With offer: tiered pricing
  const discountedQty = Math.min(quantity, offer.maxDiscountedQuantity);
  const regularQty = quantity - discountedQty;

  const discountedTotal = discountedQty * offer.promotionalPrice;
  const regularTotal = regularQty * originalPrice;
  const lineTotal = discountedTotal + regularTotal;

  // Build readable breakdown
  let breakdown = "";
  if (discountedQty > 0) {
    breakdown += `${discountedQty}×₹${offer.promotionalPrice}`; // No division - prices are in rupees
  }
  if (regularQty > 0) {
    breakdown += (discountedQty > 0 ? " + " : "") + `${regularQty}×₹${originalPrice}`; // No division
  }

  return {
    discountedQuantity: discountedQty,
    regularQuantity: regularQty,
    discountedTotal,
    regularTotal,
    lineTotal,
    breakdown,
  };
}

/**
 * Calculate total cart price with tiered offers
 * For use in cart calculations where we need to apply offers per item
 * 
 * @param items - Cart items with pricing and optional offers
 * @param offersMap - Map of product ID to offer data
 * @returns Total cart subtotal with offers applied
 */
export function calculateCartTotalWithOffers(
  items: Array<{
    id: string;
    price: number;
    quantity: number;
  }>,
  offersMap: Record<string, ProductOffer | null>
): number {
  return items.reduce((total, item) => {
    const offer = offersMap[item.id];
    const pricing = calculateTieredPricing(item.quantity, item.price, offer);
    return total + pricing.lineTotal;
  }, 0);
}
