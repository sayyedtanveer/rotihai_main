import type {Order} from '@shared/schema';
// One kitchen projection for GET, action responses and existing event channels.
export function calculatePartnerOrderTotal(order: { items: unknown }): number | null {
  if (!Array.isArray(order.items) || !order.items.length) return null;
  let total = 0;
  for (const item of order.items) {
    if (!Number.isSafeInteger(item?.hotelPrice) || item.hotelPrice <= 0 ||
        !Number.isSafeInteger(item.quantity) || item.quantity <= 0) return null;
    total += item.hotelPrice * item.quantity;
  }
  return Number.isSafeInteger(total) ? total : null;
}
export const partnerOrderView = (order:Order) => {
        const {
          phone, address, email, addressBuilding, addressStreet, addressArea, addressCity, addressPincode,
          billingSnapshot, billingQuoteId, billingIdempotencyKey, billingRequestHash,
          paymentVerificationKey, expectedPayerPhone, gpayTransactionId, phoneMatch, amountMatch, referenceMatch,
          paymentVerifiedBy, verificationAttempts, paymentSource, deliveryInstructions, ...safeOrder
        } = order;
        if ((billingSnapshot as {orderSource?:string}|null)?.orderSource==="WHATSAPP")
          {
            Object.assign(safeOrder,{orderSource:"WHATSAPP"});
            delete (safeOrder as Record<string,unknown>).userId;
          }
        // Also remove legacy/untyped coordinate fields if present in an adapter response.
        delete (safeOrder as Record<string, unknown>)['customerLatitude'];
        delete (safeOrder as Record<string, unknown>)['customerLongitude'];
        const managed = (billingSnapshot as { hybridDeliveryVersion?: number } | null)?.hybridDeliveryVersion === 1 ||
          (safeOrder as { hybridDeliveryVersion?: number }).hybridDeliveryVersion === 1;
        if (managed) {
          const {
            items, subtotal, deliveryFee, discount, platformFee, couponCode, referralCode,
            walletAmountUsed, total, paymentQrShown, ...kitchenOrder
          } = safeOrder;
          const display = kitchenOrder as Record<string, unknown>;
          for (const key of ["partnerTotal", "deliveryPartnerPayout", "userId"]) delete display[key];
          return {
            ...kitchenOrder,
            hybridDeliveryVersion: 1 as const,
            items: Array.isArray(items) ? items.map(({ id, name, quantity, variantName, specialInstructions }) => ({
              id, name, quantity, variantName, specialInstructions,
            })) : [],
          };
        }
        return {
          ...safeOrder,
          ...(Array.isArray(order.items) ? {partnerTotal:calculatePartnerOrderTotal(order)} : {}),
        };
      };
export function partnerOrderEvent(eventType:string,value:unknown,depth=0):unknown {
 if(!['new_order','order_update'].includes(eventType)||!value||typeof value!=='object'||Array.isArray(value)||depth>5)return value;
 const input=value as Record<string,unknown>;
 if(input.id&&input.status&&'chefId' in input)return partnerOrderView(input as Order);
 const output={...input};
 for(const key of ['data','order','payload','metadata'])if(key in input)output[key]=partnerOrderEvent(eventType,input[key],depth+1);
 return output;
}
