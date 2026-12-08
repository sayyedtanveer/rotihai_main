export function showCheckoutSlot(cart: {items?: Array<{effectiveMode?: string}>} | null | undefined,
  category: {requiresDeliverySlot?: boolean; name?: string} | null | undefined) {
  return !!cart?.items?.some(item => item.effectiveMode === "instant" || item.effectiveMode === "preorder") ||
    !!category?.requiresDeliverySlot || !!category?.name?.toLowerCase().includes("roti");
}
