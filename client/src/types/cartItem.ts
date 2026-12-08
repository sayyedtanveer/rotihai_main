import type { CatalogOffer } from "@shared/offerPricing";

export
  interface CartItem {
  id: string;
  name: string;
  price: number;
  originalPrice?: number;
  offer?: CatalogOffer | null;
  lineTotalPaise?: number;
  offerLabel?: string;
  quantity: number;
  image: string | null;
  chefId?: string;
  chefName?: string;
  categoryId?: string;
  variantId?: string; // 🆕 Variant ID for multi-variant products
  variantName?: string; // 🆕 Variant name (e.g., "Half", "Full")
  offerPercentage?: number; // Add offer percentage
  specialInstructions?: string; // Optional cooking instructions
  effectiveMode?: 'instant' | 'preorder' | 'both';
}
