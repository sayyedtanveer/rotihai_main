/**
 * Shared delivery calculation utilities
 * Used by cart hook, checkout dialog, and order processing
 */

export interface DeliverySetting {
  id: string;
  name: string;
  minDistance: string;
  maxDistance: string;
  price: number;
  minOrderAmount?: number;
  isActive: boolean;
  pincode?: string | null;
}

// Default multiplier - will be overridden by admin settings from database
// DO NOT CHANGE THIS - Update via Admin Panel instead
export const ROAD_DISTANCE_MULTIPLIER = 1.5; // Default, can be overridden by admin

export function getRoadAdjustedDistance(rawDistance: number, customMultiplier?: number): number {
  const multiplier = customMultiplier ?? ROAD_DISTANCE_MULTIPLIER;
  return Number((rawDistance * multiplier).toFixed(2));
}

// Haversine formula to calculate distance between two coordinates in kilometers
export function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371; // Earth's radius in kilometers
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
    Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) *
    Math.sin(dLon / 2);

  const c = 2 * Math.asin(Math.sqrt(a));
  const distance = R * c;

  return parseFloat(distance.toFixed(2));
}

export type DeliveryPricingVersion = 1 | 2;
export type DeliveryRateScope = "pincode_first" | "global";
export type DeliveryPricingError =
  | "missing_rates" | "invalid_rates" | "outside_zone" | "conflicting_rates" | "zero_rate_review";

export function ordinaryDeliveryPricingVersion(): DeliveryPricingVersion {
  return typeof process !== "undefined" && process.env.ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED === "true" ? 2 : 1;
}

export interface DeliveryCalculation {
  distance: number;
  deliveryFee: number;
  freeDeliveryEligible: boolean;
  amountForFreeDelivery?: number;
  deliveryRangeName?: string;
  minOrderAmount?: number; // Add minimum order for this distance range
  pricingConflict?: boolean;
  pricingError?: DeliveryPricingError;
  appliedRate?: Pick<DeliverySetting, "id" | "name" | "minDistance" | "maxDistance" | "price" | "pincode">;
}

/**
 * Calculate delivery fee based on admin-configured delivery settings
 * All pricing is dynamic and controlled by admin settings
 */
export function calculateDelivery(
  distance: number,
  subtotal: number,
  deliverySettings?: DeliverySetting[],
  customMultiplier?: number,
  chefFreeDeliveryThreshold?: number,
  pincode?: string,
  options?: { pricingVersion: DeliveryPricingVersion; rateScope?: DeliveryRateScope },
): Omit<DeliveryCalculation, 'distance'> {
  const strict = options?.pricingVersion === 2;
  const failure = (pricingError: DeliveryPricingError, deliveryRangeName: string) => ({
    deliveryFee: 0,
    freeDeliveryEligible: false,
    amountForFreeDelivery: 0,
    deliveryRangeName,
    pricingError,
  });
  let deliveryFee: number = 0;
  let freeDeliveryEligible = false;
  let amountForFreeDelivery: number | undefined;
  let deliveryRangeName: string | undefined;

  // Require admin-configured settings
  if (!deliverySettings || deliverySettings.length === 0) {
    if (strict) return failure("missing_rates", "No delivery settings configured");
    // No settings configured - return zero fee with warning message
    console.warn("No delivery settings configured by admin");
    return {
      deliveryFee: 0,
      freeDeliveryEligible: false,
      amountForFreeDelivery: undefined,
      deliveryRangeName: "No delivery settings configured",
    };
  }

  const activeSettings = deliverySettings.filter(({ isActive, pincode: ratePincode }) =>
    isActive && (options?.rateScope !== "global" || ratePincode == null || typeof ratePincode === "string" && ratePincode.trim() === ""));

  if (activeSettings.length === 0) {
    if (strict) return failure("missing_rates", "No active delivery settings");
    console.warn("No active delivery settings found");
    return {
      deliveryFee: 0,
      freeDeliveryEligible: false,
      amountForFreeDelivery: undefined,
      deliveryRangeName: "No active delivery settings",
    };
  }

  const adjustedDistance = getRoadAdjustedDistance(distance, customMultiplier);

  // Find matching delivery range based on adjusted road distance
  // console.log(`[Delivery Calc] Adjusted road distance for slabs: ${adjustedDistance}km`);
  // console.log(`[Delivery Calc] Distance: ${distance}km, Subtotal: ₹${subtotal}`);
  // console.log(`[Delivery Calc] Active settings:`, activeSettings.map(s =>
  //   `${s.name}: ${s.minDistance}-${s.maxDistance}km = ₹${s.price}`
  // ));

  const scope = pincode?.trim();
  if (strict && (
    !Number.isFinite(adjustedDistance) || adjustedDistance < 0 ||
    !Number.isFinite(distance) || distance < 0 ||
    (customMultiplier !== undefined && (!Number.isFinite(customMultiplier) || customMultiplier <= 0)) ||
    activeSettings.some((setting) => {
      if (setting.pincode != null && typeof setting.pincode !== "string") return true;
      const settingPincode = setting.pincode?.trim();
      if (settingPincode && !/^\d{6}$/.test(settingPincode)) return true;
      if (settingPincode && settingPincode !== scope) return false;
      const minDistance = Number(setting.minDistance);
      const maxDistance = Number(setting.maxDistance);
      return !/^\d+(?:\.\d+)?$/.test(String(setting.minDistance).trim()) ||
        !/^\d+(?:\.\d+)?$/.test(String(setting.maxDistance).trim()) ||
        !Number.isFinite(minDistance) || !Number.isFinite(maxDistance) || maxDistance < minDistance;
    })
  )) return failure("invalid_rates", "Invalid delivery rates");

  const distanceMatches = activeSettings.filter(setting =>
    adjustedDistance >= Number(setting.minDistance) && adjustedDistance <= Number(setting.maxDistance));
  const localMatches = scope ? distanceMatches.filter(setting => setting.pincode?.trim() === scope) : [];
  const matches = localMatches.length ? localMatches : distanceMatches.filter(setting => !setting.pincode?.trim());
  // Older ranges may touch at one inclusive endpoint. Keep that point in the lower range.
  const lower = matches.find(setting => Number(setting.minDistance) < adjustedDistance && Number(setting.maxDistance) === adjustedDistance);
  const upper = matches.find(setting => Number(setting.minDistance) === adjustedDistance && Number(setting.maxDistance) > adjustedDistance);
  const matchingSetting = matches.length === 1 ? matches[0] : matches.length === 2 && lower && upper ? lower : undefined;
  if (!matchingSetting && matches.length > 1) {
    if (strict) return { ...failure("conflicting_rates", "Conflicting delivery ranges"), pricingConflict: true };
    return { deliveryFee: 0, freeDeliveryEligible: false, deliveryRangeName: "Conflicting delivery ranges", pricingConflict: true };
  }

  if (strict) {
    if (!matchingSetting) return failure("outside_zone", "Outside delivery zone");
    const { id, name, minDistance, maxDistance, price, pincode } = matchingSetting;
    if (!id || !name?.trim() || typeof price !== "number" ||
        !Number.isSafeInteger(Math.round(price * 100)) || price < 0) {
      return failure("invalid_rates", "Invalid delivery rate");
    }
    if (price === 0) return failure("zero_rate_review", "Zero delivery rate requires review");
    if (Math.round(price * 100) <= 0 || Number(price.toFixed(2)) !== price) {
      return failure("invalid_rates", "Invalid delivery rate");
    }
    return {
      deliveryFee: price,
      freeDeliveryEligible: false,
      amountForFreeDelivery: 0,
      deliveryRangeName: name,
      appliedRate: { id, name, minDistance, maxDistance, price, pincode: pincode ?? null },
    };
  }

  if (matchingSetting) {
    deliveryFee = matchingSetting.price;
    deliveryRangeName = matchingSetting.name;

    // Get minimum order amount for this distance range
    const minOrderForRange = matchingSetting.minOrderAmount || 0;

    // Effective threshold = MAX(slab minimum, chef-specific free delivery threshold)
    // Chef threshold of 0/undefined means chef has no override → slab value wins
    const effectiveThreshold = Math.max(minOrderForRange, chefFreeDeliveryThreshold ?? 0);

    // Free delivery logic: fee is 0 in settings, OR subtotal meets the effective threshold
    if (deliveryFee === 0 || (effectiveThreshold > 0 && subtotal >= effectiveThreshold)) {
      freeDeliveryEligible = true;
      deliveryFee = 0;
    } else {
      // Calculate how much more is needed for free delivery
      if (effectiveThreshold > 0) {
        amountForFreeDelivery = effectiveThreshold - subtotal;
      }
      freeDeliveryEligible = false;
    }

    const result = {
      deliveryFee,
      freeDeliveryEligible,
      amountForFreeDelivery,
      deliveryRangeName,
      minOrderAmount: effectiveThreshold,
    };

    // console.log(`[Delivery Calc] Final result:`, result);
    return result;
  } else {
    // No matching range found - outside delivery zone
    deliveryFee = 0;
    deliveryRangeName = "Outside delivery zone";

    const result = {
      deliveryFee,
      freeDeliveryEligible,
      amountForFreeDelivery,
      deliveryRangeName,
      minOrderAmount: 0,
    };

    // console.log(`[Delivery Calc] Final result:`, result);
    return result;
  }
}

/**
 * Calculate full delivery details given user and chef coordinates
 */
export function calculateFullDelivery(
  userLat: number,
  userLon: number,
  chefLat: number,
  chefLon: number,
  subtotal: number,
  deliverySettings?: DeliverySetting[],
  customMultiplier?: number
): DeliveryCalculation {
  const distance = calculateDistance(userLat, userLon, chefLat, chefLon);
  const delivery = calculateDelivery(distance, subtotal, deliverySettings, customMultiplier);

  return {
    distance,
    ...delivery,
  };
}

// Restaurant/store default location (you can change this)
export const STORE_LOCATION = {
  latitude: 28.6139, // Example: New Delhi
  longitude: 77.2090,
  address: "Main Store, Connaught Place, New Delhi"
};

// ── PRE-ORDER CONFIGURATION & CLASSIFICATION ─────────────────────────────────

export interface PreorderBoundaries {
  lunchStart: string;
  lunchEnd: string;
  dinnerStart: string;
  dinnerEnd: string;
}

/**
 * Validates that Admin-configured Lunch/Dinner boundaries are properly ordered and non-overlapping.
 * @returns An error message if invalid, or null if valid.
 */
export function validateMealPeriodBoundaries(boundaries: PreorderBoundaries): string | null {
  const parseTime = (timeStr: string) => {
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + (m || 0);
  };

  const ls = parseTime(boundaries.lunchStart);
  const le = parseTime(boundaries.lunchEnd);
  const ds = parseTime(boundaries.dinnerStart);
  const de = parseTime(boundaries.dinnerEnd);

  if (ls >= le) return "Lunch start time must be before lunch end time.";
  if (ds >= de) return "Dinner start time must be before dinner end time.";
  if (le > ds) return "Lunch period cannot overlap with or extend into Dinner period.";

  return null; // Valid
}

/**
 * Classifies a slot into 'lunch', 'dinner', or 'none' based on its startTime and the admin boundaries.
 */
export function classifySlotMealPeriod(
  slotStartTime: string,
  boundaries: PreorderBoundaries
): 'lunch' | 'dinner' | 'none' {
  const parseTime = (timeStr: string) => {
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + (m || 0);
  };

  const slotMinutes = parseTime(slotStartTime);
  const ls = parseTime(boundaries.lunchStart);
  const le = parseTime(boundaries.lunchEnd);
  const ds = parseTime(boundaries.dinnerStart);
  const de = parseTime(boundaries.dinnerEnd);

  // A slot must fall STRICTLY within the boundaries
  if (slotMinutes >= ls && slotMinutes < le) {
    return 'lunch';
  }
  if (slotMinutes >= ds && slotMinutes < de) {
    return 'dinner';
  }

  return 'none';
}

/**
 * Calculates the effective cutoff Date given the delivery date-time, global rule, and chef rule.
 * The EARLIER cutoff wins (stricter wins).
 */
export function calculateEffectiveCutoff(
  deliveryDateTime: Date,
  globalCutoffHoursBefore: number,
  chefMinNoticeHours: number
): Date {
  const globalCutoff = new Date(deliveryDateTime.getTime() - globalCutoffHoursBefore * 60 * 60 * 1000);
  const chefCutoff = new Date(deliveryDateTime.getTime() - chefMinNoticeHours * 60 * 60 * 1000);
  
  return globalCutoff < chefCutoff ? globalCutoff : chefCutoff;
}

