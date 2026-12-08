import type { Chef, ChefPreorderSettings } from "@shared/schema";

type CatalogChef = Chef & { preorderSettings?: ChefPreorderSettings | null };

// A vendor master contains private operational data. New fields must be selected explicitly.
export function publicChefView(chef: CatalogChef) {
  const {
    id, name, description, image, rating, reviewCount, categoryId, addressArea, addressCity,
    isActive, isVerified, fssaiVerified, fssaiNumber, chefType, defaultDeliveryFee,
    deliveryFeePerKm, freeDeliveryThreshold, maxDeliveryDistanceKm, servicePincodes,
    autoScheduleEnabled, openingTime, closingTime, fulfillmentMode, preorderSettings,
  } = chef;
  return {
    id, name, description, image, rating, reviewCount, categoryId, addressArea, addressCity,
    isActive, isVerified, fssaiVerified, fssaiNumber: fssaiVerified ? fssaiNumber : null, chefType,
    defaultDeliveryFee, deliveryFeePerKm, freeDeliveryThreshold, maxDeliveryDistanceKm,
    servicePincodes, autoScheduleEnabled, openingTime, closingTime, fulfillmentMode,
    ...(preorderSettings === undefined ? {} : {
      preorderSettings: preorderSettings && {
        lunchEnabled: preorderSettings.lunchEnabled,
        lunchMinNoticeHours: preorderSettings.lunchMinNoticeHours,
        dinnerEnabled: preorderSettings.dinnerEnabled,
        dinnerMinNoticeHours: preorderSettings.dinnerMinNoticeHours,
        nextDayPreorderOpensAt: preorderSettings.nextDayPreorderOpensAt,
      },
    }),
  };
}
