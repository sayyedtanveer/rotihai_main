import { calculateOfferTiers, hasOfferEndedOrReachedLimit } from "@shared/offerPricing";

describe("product offer rules", () => {
  it.each([[1, 35, 45], [5, 55, 25], [7, 65, 15]])(
    "applies ₹%d to the first five units",
    (price, lineTotal, lineDiscount) => {
      expect(calculateOfferTiers(8, 10, price, 5, null)).toEqual({
        discountedQuantity: 5,
        regularQuantity: 3,
        lineTotal,
        lineDiscount,
        breakdown: `5×₹${price} + 3×₹10`,
      });
    },
  );

  it("charges every unit at the offer price within the tier", () => {
    expect(calculateOfferTiers(2, 10, 5, 5, null)).toMatchObject({
      discountedQuantity: 2, regularQuantity: 0, lineTotal: 10,
    });
  });

  it("rejects quantities over the order maximum and fractional quantities", () => {
    expect(() => calculateOfferTiers(6, 10, 1, 3, 5)).toThrow(RangeError);
    expect(() => calculateOfferTiers(1.5, 10, 1, 3, null)).toThrow(RangeError);
    expect(calculateOfferTiers(5, 10, 1, 3, 5).lineTotal).toBe(23);
  });

  it("excludes disabled, future, expired and exhausted offers", () => {
    const now = new Date("2026-11-23T12:00:00Z");
    const offer = {
      validFrom: new Date("2026-11-23T00:00:00Z"),
      validUntil: new Date("2026-11-23T23:59:59Z"),
      isActive: true,
      maxRedemptions: 2,
      redemptionCount: 1,
    };
    expect(hasOfferEndedOrReachedLimit(offer, now)).toBe(false);
    expect(hasOfferEndedOrReachedLimit({ ...offer, isActive: false }, now)).toBe(true);
    expect(hasOfferEndedOrReachedLimit({ ...offer, redemptionCount: 2 }, now)).toBe(true);
    expect(hasOfferEndedOrReachedLimit(offer, new Date("2026-11-22"))).toBe(true);
    expect(hasOfferEndedOrReachedLimit(offer, new Date("2026-11-24"))).toBe(true);
    expect(hasOfferEndedOrReachedLimit(offer, offer.validUntil)).toBe(false);
  });
});
