/** Offer amounts use whole rupees, matching the product catalog and Admin form. */
export function calculateOfferTiers(
  quantity: number,
  regularPrice: number,
  promotionalPrice: number,
  maxDiscountedQuantity: number,
  maxOrderQuantity: number | null | undefined,
) {
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw new RangeError("Quantity must be a positive integer");
  }
  if (maxOrderQuantity != null && quantity > maxOrderQuantity) {
    throw new RangeError("Quantity exceeds the maximum for this offer");
  }
  const discountedQuantity = Math.min(quantity, maxDiscountedQuantity);
  const regularQuantity = quantity - discountedQuantity;
  const lineTotal = discountedQuantity * promotionalPrice + regularQuantity * regularPrice;
  const lineDiscount = quantity * regularPrice - lineTotal;
  const promotionalBreakdown = `${discountedQuantity}×₹${promotionalPrice}`;
  const breakdown = regularQuantity
    ? `${promotionalBreakdown} + ${regularQuantity}×₹${regularPrice}`
    : promotionalBreakdown;

  return { discountedQuantity, regularQuantity, lineTotal, lineDiscount, breakdown };
}

export function hasOfferEndedOrReachedLimit(
  offer: {
    validFrom: Date;
    validUntil: Date;
    isActive: boolean;
    maxRedemptions: number | null;
    redemptionCount: number;
  },
  now: Date,
) {
  return !offer.isActive || now < offer.validFrom || now > offer.validUntil ||
    (offer.maxRedemptions != null && offer.redemptionCount >= offer.maxRedemptions);
}

export type CatalogOffer = {
  id: string;
  promotionalPrice: number;
  maxDiscountedQuantity: number;
  maxOrderQuantity?: number | null;
  validFrom: string;
  validUntil: string;
  isActive: boolean;
};

export function currentCatalogOffer(offer: CatalogOffer | null | undefined, now = Date.now()) {
  return offer?.isActive && Date.parse(offer.validFrom) <= now && Date.parse(offer.validUntil) >= now
    ? offer : null;
}

export function previewOfferCart<T extends { id: string; price: number; quantity: number; offer?: CatalogOffer | null }>(
  items: T[],
) {
  const used = new Map<string, number>();
  return items.map(item => {
    const offer = currentCatalogOffer(item.offer);
    const regularPrice = Math.round(item.price * 100);
    const promotionalPrice = Math.round((offer?.promotionalPrice ?? 0) * 100);
    if (!offer || promotionalPrice >= regularPrice) {
      return { ...item, lineTotalPaise: regularPrice * item.quantity, offerLabel: undefined };
    }
    const previouslyUsed = used.get(item.id) ?? 0;
    const tiers = calculateOfferTiers(item.quantity, regularPrice, promotionalPrice,
      Math.max(0, offer.maxDiscountedQuantity - previouslyUsed), undefined);
    used.set(item.id, previouslyUsed + tiers.discountedQuantity);
    return {
      ...item, lineTotalPaise: tiers.lineTotal,
      offerLabel: formatOfferQuantities(tiers.discountedQuantity, promotionalPrice, tiers.regularQuantity, regularPrice),
    };
  });
}

export function formatOfferQuantities(
  promotionalQuantity: number, promotionalPricePaise: number,
  regularQuantity: number, regularPricePaise: number,
): string | undefined {
  if (!promotionalQuantity) return undefined;
  const discounted = `${promotionalQuantity} × ₹${promotionalPricePaise / 100}`;
  return regularQuantity ? `${discounted} + ${regularQuantity} × ₹${regularPricePaise / 100}` : discounted;
}
