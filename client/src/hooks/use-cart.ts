import { create } from "zustand";
import { persist } from "zustand/middleware";
import { calculateDistance, calculateDelivery, getRoadAdjustedDistance, type DeliverySetting } from "@shared/deliveryUtils";
import apiClient from "@/lib/apiClient";

import type { CartItem } from "@/types/cartItem";
import { previewOfferCart, type CatalogOffer } from "@shared/offerPricing";

interface CategoryCart {
  categoryId: string;
  categoryName: string;
  chefId: string;
  chefName: string;
  chefLatitude?: number;
  chefLongitude?: number;
  chefFreeDeliveryThreshold?: number;
  items: CartItem[];
  total?: number;
  deliveryFee?: number;
  distance?: number;
  billingDistance?: number;
  freeDeliveryEligible?: boolean;
  amountForFreeDelivery?: number;
  deliveryRangeName?: string;
  minOrderAmount?: number;
  pricingUnavailable?: boolean;
  chefIsActive?: boolean;
  isFeeFinal?: boolean;
}

interface ChefStatus {
  chefId: string;
  isActive: boolean;
}

interface CartStore {
  carts: CategoryCart[];
  userLatitude: number | null;
  userLongitude: number | null;
  isLocationExact: boolean; // New flag for location precision
  deliverySettings: DeliverySetting[];
  paymentSettings: {
    enableRoadDistanceMultiplier: boolean;
    roadDistanceMultiplier: string;
  };
  deliveryPricingVersion?: 1 | 2;
  chefStatuses: Record<string, boolean>;
  setUserLocation: (lat: number | null, lon: number | null, isExact?: boolean) => void;
  setDeliverySettings: (settings: DeliverySetting[]) => void;
  fetchDeliverySettings: () => Promise<void>;
  fetchPaymentSettings: () => Promise<void>;
  updateChefStatus: (chefId: string, isActive: boolean) => void;
  setChefStatuses: (statuses: ChefStatus[]) => void;
  fetchChefStatuses: () => Promise<void>;
  addToCart: (
    item: Omit<CartItem, "quantity">,
    categoryName: string,
    chefLatitude?: number,
    chefLongitude?: number,
    chefFreeDeliveryThreshold?: number
  ) => boolean;
  removeFromCart: (categoryId: string, itemId: string, chefId?: string, variantId?: string | null) => void;
  updateQuantity: (categoryId: string, itemId: string, quantity: number, chefId?: string, variantId?: string | null) => void;
  clearCart: (categoryId: string, chefId?: string) => void;
  clearAllCarts: () => void;
  refreshOffers: (products: Array<{ id: string; offer?: CatalogOffer | null }>) => void;
  getTotalItems: (categoryId?: string, chefId?: string) => number;
  getTotalPrice: (categoryId: string, chefId?: string) => number;
  getCart: (categoryId: string, chefId?: string) => CategoryCart | undefined;
  getAllCarts: () => CategoryCart[];
  getAllCartsWithDelivery: (pincode?: string) => CategoryCart[];
  canAddItem: (
    item: Omit<CartItem, "quantity">
  ) => { canAdd: boolean; conflictReason?: string };
  // New helper: return all carts for a given category
  getCartsByCategory: (categoryId: string) => CategoryCart[];
  updateSpecialInstructions: (categoryId: string, itemId: string, instructions: string, chefId?: string, variantId?: string | null) => void;
}

export const useCart = create<CartStore>()(
  persist(
    (set, get) => ({
      carts: [],
      userLatitude: null,
      userLongitude: null,
      isLocationExact: false, // Default to false (approximate)
      deliverySettings: [],
          // Payment settings from admin (road distance multiplier + enable flag)
          paymentSettings: {
            enableRoadDistanceMultiplier: true,
            roadDistanceMultiplier: "1.50",
          },
      chefStatuses: {},

      setUserLocation: (lat: number | null, lon: number | null, isExact = false) => {
        set({ userLatitude: lat, userLongitude: lon, isLocationExact: isExact });
      },

      setDeliverySettings: (settings: DeliverySetting[]) => {
        set({ deliverySettings: settings });
      },

      fetchDeliverySettings: async () => {
        try {
          const response = await apiClient.get("/api/delivery-settings");
          if (response.status === 200) {
            set({ deliverySettings: response.data });
          }
        } catch (error) {
          console.error("Failed to fetch delivery settings:", error);
        }
      },

      // Fetch admin payment settings (multiplier) so UI calculations match server
      fetchPaymentSettings: async () => {
        set({ deliveryPricingVersion: undefined });
        try {
          const response = await apiClient.get("/api/payment-settings");
          if (response.status === 200 && response.data) {
            set({
              paymentSettings: response.data,
              deliveryPricingVersion: response.data.deliveryPricingVersion === 2 ? 2 : 1,
            });
          }
        } catch (error) {
          console.error("Failed to fetch payment settings:", error);
        }
      },

      updateChefStatus: (chefId: string, isActive: boolean) => {
        set((state) => {
          const newStatuses = { ...state.chefStatuses, [chefId]: isActive };
          // Force a re-render by creating a new object reference
          return { chefStatuses: newStatuses };
        });
      },

      setChefStatuses: (statuses: ChefStatus[]) => {
        const newStatuses: Record<string, boolean> = {};
        statuses.forEach(s => newStatuses[s.chefId] = s.isActive);
        set({ chefStatuses: newStatuses });
      },

      fetchChefStatuses: async () => {
        try {
          const response = await apiClient.get("/api/chefs");
          if (response.status === 200) {
            const chefs = response.data;
            const statuses: ChefStatus[] = chefs.map((chef: { id: string; isActive: boolean; isCurrentlyOpen?: boolean }) => ({
              chefId: chef.id,
              // Prefer computed isCurrentlyOpen (schedule + manual override) over raw DB isActive
              isActive: chef.isCurrentlyOpen !== undefined ? chef.isCurrentlyOpen : (chef.isActive ?? true),
            }));
            get().setChefStatuses(statuses);
          }
        } catch (error) {
          console.error("Failed to fetch chef statuses:", error);
        }
      },

      // ✅ Check if item can be added. We now allow multi-chef carts (one per chef+category),
      // but we must enforce ONE FULFILLMENT MODE per cart (cannot mix instant and preorder).
      canAddItem: (item) => {
        const { carts } = get();
        
        // Find the specific cart this item would be added to
        const chefKey = item.chefId || "";
        const targetCart = carts.find(
          (cart) => cart.categoryId === item.categoryId && cart.chefId === chefKey
        );

        if (!targetCart) return { canAdd: true };
        
        // Check mode conflict WITHIN the target cart
        const itemMode = item.effectiveMode || 'both';
        if (itemMode !== 'both') {
          for (const existing of targetCart.items) {
            const existingMode = existing.effectiveMode || 'both';
            if (existingMode !== 'both' && existingMode !== itemMode) {
              return { 
                canAdd: false, 
                conflictReason: `This item is strictly ${itemMode}. Your cart for this chef already has ${existingMode} items. Please clear them to switch modes.` 
              };
            }
          }
        }
        
        return { canAdd: true };
      },

      // Return all carts for a given category (useful for UI to show multiple carts)
      getCartsByCategory: (categoryId: string) => {
        const { carts } = get();
        return carts.filter((c) => c.categoryId === categoryId);
      },

      // ✅ Add item to specific category cart
      addToCart: (item, categoryName, chefLatitude, chefLongitude, chefFreeDeliveryThreshold) => {
        const { carts, canAddItem } = get();

        // Safety check
        if (!item.categoryId) {
          console.warn("Attempted to add item without categoryId:", item);
          return false;
        }

        const checkResult = canAddItem(item);
        if (!checkResult.canAdd) {
          console.warn(`Cannot add item: ${checkResult.conflictReason}`);
          return false;
        }

        // Find cart matching both categoryId and chefId. If not found create a new
        // cart scoped to this (categoryId, chefId) pair so users can have multiple
        // carts for the same category from different chefs.
        const chefKey = item.chefId || "";
        const categoryCartIndex = carts.findIndex(
          (cart) => cart.categoryId === item.categoryId && cart.chefId === chefKey
        );

        // ✅ No cart yet → create new category cart
        if (categoryCartIndex === -1) {
          const newCart: CategoryCart = {
            categoryId: item.categoryId,
            categoryName,
            chefId: item.chefId || "",
            chefName: item.chefName || "",
            chefLatitude,
            chefLongitude,
            chefFreeDeliveryThreshold,
            items: [{ ...item, quantity: 1 }],
          };
          set({ carts: [...carts, newCart] });
          return true;
        }

        // ✅ Existing cart → update or add item
        const categoryCart = carts[categoryCartIndex];
        
        // 🆕 For multi-variant products, match both id AND variantId
        // For single-price products, just match id
        const existingItemIndex = categoryCart.items.findIndex(
          (i) => i.id === item.id && i.variantId === item.variantId
        );

        const updatedCarts = [...carts];
        if (existingItemIndex !== -1) {
          // Increment quantity
          const updatedItems = [...categoryCart.items];
          updatedItems[existingItemIndex] = {
            ...updatedItems[existingItemIndex],
            quantity: updatedItems[existingItemIndex].quantity + 1,
          };
          updatedCarts[categoryCartIndex] = {
            ...categoryCart,
            items: updatedItems,
          };
        } else {
          // Add new item (including Half and Full as separate lines)
          updatedCarts[categoryCartIndex] = {
            ...categoryCart,
            items: [...categoryCart.items, { ...item, quantity: 1 }],
          };
        }

        set({ carts: updatedCarts });
        return true;
      },

      // ✅ Remove item from cart. If multiple carts exist for the same category,
      // this will remove from the first matching cart unless `chefId` is provided
      // (backwards-compatible).
      removeFromCart: (categoryId, itemId, chefId, variantId) => {
        const { carts } = get();
        const updatedCarts = carts
          .map((cart) => {
            if (cart.categoryId === categoryId && (chefId ? cart.chefId === chefId : true)) {
              const updatedItems = cart.items.filter(
                (item) => item.id !== itemId || (variantId !== undefined && (item.variantId ?? null) !== variantId)
              );
              return { ...cart, items: updatedItems };
            }
            return cart;
          })
          .filter((cart) => cart.items.length > 0); // Remove empty carts

        set({ carts: updatedCarts });
      },

      // ✅ Update quantity (auto-removes if quantity <= 0)
      updateQuantity: (categoryId, itemId, quantity, chefId, variantId) => {
        if (quantity <= 0) {
          get().removeFromCart(categoryId, itemId, chefId, variantId);
          return;
        }

        const { carts } = get();
        const updatedCarts = carts.map((cart) => {
          if (cart.categoryId === categoryId && (chefId ? cart.chefId === chefId : true)) {
            const updatedItems = cart.items.map((item) =>
              item.id === itemId && (variantId === undefined || (item.variantId ?? null) === variantId) ? { ...item, quantity } : item
            );
            return { ...cart, items: updatedItems };
          }
          return cart;
        });

        set({ carts: updatedCarts });
      },

      // ✅ Clear carts by category and optional chefId. If chefId omitted, clears
      // all carts for the category (legacy behavior).
      clearCart: (categoryId: string, chefId?: string) => {
        const { carts } = get();
        const updatedCarts = carts.filter(
          (cart) => !(cart.categoryId === categoryId && (chefId ? cart.chefId === chefId : true))
        );
        set({ carts: updatedCarts });
      },

      // ✅ Clear all carts (for logout or full reset)
      clearAllCarts: () => {
        set({ carts: [] });
      },

      // ✅ Update special cooking instructions for a specific cart item
      updateSpecialInstructions: (categoryId, itemId, instructions, chefId, variantId) => {
        const { carts } = get();
        const updatedCarts = carts.map((cart) => {
          if (cart.categoryId === categoryId && (chefId ? cart.chefId === chefId : true)) {
            const updatedItems = cart.items.map((item) =>
              item.id === itemId && (variantId === undefined || (item.variantId ?? null) === variantId)
                ? { ...item, specialInstructions: instructions || undefined } : item
            );
            return { ...cart, items: updatedItems };
          }
          return cart;
        });
        set({ carts: updatedCarts });
      },

      // ✅ Get total number of items
      getTotalItems: (categoryId?: string, chefId?: string) => {
        const { carts } = get();
        if (categoryId) {
          const cart = carts.find((c) => c.categoryId === categoryId && (chefId ? c.chefId === chefId : true));
          return cart
            ? cart.items.reduce((total, item) => total + item.quantity, 0)
            : 0;
        }

        return carts.reduce(
          (total, cart) =>
            total +
            cart.items.reduce((sum, item) => sum + item.quantity, 0),
          0
        );
      },

      refreshOffers: (products) => {
        const offers = new Map(products.map(product => [product.id, product.offer ?? null]));
        set(({ carts }) => ({ carts: carts.map(cart => ({ ...cart, items: cart.items.map(item =>
          offers.has(item.id) ? { ...item, offer: offers.get(item.id) } : item) })) }));
      },

      // ✅ Get total price for one category (optionally scoped to a chef)
      getTotalPrice: (categoryId: string, chefId?: string) => {
        const { carts } = get();
        const cart = carts.find((c) => c.categoryId === categoryId && (chefId ? c.chefId === chefId : true));
        return cart
          ? previewOfferCart(cart.items).reduce((sum, item) => sum + item.lineTotalPaise, 0) / 100
          : 0;
      },

      // ✅ Get cart by categoryId and optional chefId (returns first match)
      getCart: (categoryId: string, chefId?: string) => {
        return get().carts.find((cart) => cart.categoryId === categoryId && (chefId ? cart.chefId === chefId : true));
      },

      // ✅ Helper to get all carts (useful for debugging or analytics)
      getAllCarts: () => {
        return get().carts;
      },

      // ✅ Get all carts with delivery fee calculation
      getAllCartsWithDelivery: (pincode) => {
        const { carts, userLatitude, userLongitude, isLocationExact, deliverySettings, paymentSettings, deliveryPricingVersion, chefStatuses } = get();
        const canEstimate = deliveryPricingVersion === 1 || (deliveryPricingVersion === 2 && Boolean(pincode?.trim()));

        return carts.map((cart) => {
          const items = previewOfferCart(cart.items);
          const subtotal = items.reduce((sum, item) => sum + item.lineTotalPaise, 0) / 100;

          // Calculate distance and delivery fee (all dynamic from admin settings)
          let distance: number | undefined;
          let billingDistance: number | undefined;
          let deliveryFee: number | undefined;
          let pricingUnavailable = false;
          let freeDeliveryEligible = false;
          let amountForFreeDelivery: number | undefined;
          let deliveryRangeName: string | undefined;
          let minOrderAmount: number | undefined;

          if (canEstimate && userLatitude && userLongitude && cart.chefLatitude && cart.chefLongitude) {
            // Calculate distance using shared utility
            distance = calculateDistance(
              userLatitude,
              userLongitude,
              cart.chefLatitude,
              cart.chefLongitude
            );

            // Calculate delivery fee using shared utility with admin settings
            const multiplier = paymentSettings?.enableRoadDistanceMultiplier === false
              ? 1.0
              : Number(paymentSettings?.roadDistanceMultiplier || "1.50");

            const deliveryCalc = calculateDelivery(distance, subtotal, deliverySettings, multiplier,
              cart.chefFreeDeliveryThreshold ?? 0, pincode, { pricingVersion: deliveryPricingVersion });
            pricingUnavailable = Boolean(deliveryCalc.pricingError);
            if (Number.isFinite(multiplier) && multiplier > 0) billingDistance = getRoadAdjustedDistance(distance, multiplier);
            deliveryFee = pricingUnavailable ? undefined : deliveryCalc.deliveryFee;
            freeDeliveryEligible = deliveryCalc.freeDeliveryEligible;
            amountForFreeDelivery = deliveryCalc.amountForFreeDelivery;
            deliveryRangeName = deliveryCalc.deliveryRangeName;
            minOrderAmount = deliveryCalc.minOrderAmount;
          } else {
            // No location data available
            deliveryRangeName = "Location required for delivery fee";
          }

          // Get chef active status from Record (default to true if not found)
          const chefIsActive = cart.chefId in chefStatuses ? chefStatuses[cart.chefId] : true;

          return {
            ...cart,
            items,
            total: subtotal,
            deliveryFee,
            distance,
            billingDistance,
            freeDeliveryEligible,
            amountForFreeDelivery,
            deliveryRangeName,
            minOrderAmount,
            pricingUnavailable,
            chefIsActive,
            isFeeFinal: deliveryPricingVersion === 1 && isLocationExact && distance !== undefined,
          };
        });
      },
    }),
    {
      name: "cart-storage", // persistent cart in localStorage
      partialize: ({ deliveryPricingVersion: _deliveryPricingVersion, carts, ...state }) => ({
        ...state,
        carts: carts.map(({ chefLatitude: _latitude, chefLongitude: _longitude, ...cart }) => cart),
      }),
      // 🆕 DATA MIGRATION: Clean up invalid variant items when loading from storage
      // This removes any cart items that have product.hasVariants but no variantId
      // (legacy items added before variant validation was implemented)
      onRehydrateStorage: () => (state) => {
        if (!state?.carts) return;
        
        // Sanitize each cart: remove variant products without variantId
        state.carts = state.carts.map(({ chefLatitude: _latitude, chefLongitude: _longitude, ...cart }) => ({
          ...cart,
          items: cart.items.filter((item) => {
            // Keep non-variant products always
            // Remove variant products without variantId (invalid state)
            const isVariantProduct = (item as any).hasVariants === true;
            const hasVariantId = (item as any).variantId !== undefined && (item as any).variantId !== null;
            
            if (isVariantProduct && !hasVariantId) {
              console.warn(`[CART-SANITIZE] Removing invalid variant item: ${item.name} (no variantId)`);
              return false; // Remove this item
            }
            return true; // Keep valid items
          }),
        })).filter((cart) => cart.items.length > 0); // Remove empty carts
      },
    }
  )
);
