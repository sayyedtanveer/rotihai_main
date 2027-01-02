import { hybridForNewOrders } from "./businessSwitchState";
import { pilotRuntime } from "./hostedQaPolicy";
import {validCoordinates} from '@shared/addressLocation';
import {createHash,randomUUID} from 'node:crypto';
import {eq,and,sql} from 'drizzle-orm';
import {db} from '@shared/db';
import {checkoutQuotes,orders,users,coupons,couponUsages,deliveryAreas,type Chef,type Product,type ProductVariant} from '@shared/schema';
import {calculateDistance,calculateDelivery,getRoadAdjustedDistance,ordinaryDeliveryPricingVersion,ROAD_DISTANCE_MULTIPLIER,type DeliverySetting,type DeliveryPricingVersion,type DeliveryRateScope} from '@shared/deliveryUtils';
import {paise,platformFeePaise,buildBill,discountedUnitPricePaise} from '@shared/billing';
import {storage} from './storage';
import {hasVerifiedCustomerPhone,verifyToken} from './userAuth';
import {calculateOfferTiers} from '@shared/offerPricing';
import {getActiveOffersForProducts,recordOfferUsage,type OrderOfferPricing} from './services/offerService';
import type { HybridExecutionSnapshot } from '@shared/hybridDeliveryExecution';

const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
// JSONB does not preserve object-key order. Compare JSON values in a stable order.
function canonicalJson(value: unknown): string | undefined {
 return JSON.stringify(value, (key, entry) => {
  if (key === 'variantId' && entry === null) return undefined;
  if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
   return Object.fromEntries(Object.keys(entry).sort().map(key => [key, entry[key]]));
  }
  return entry;
 });
}
function sameBillingValue(left: unknown, right: unknown): boolean {
 return canonicalJson(left) === canonicalJson(right);
}

export class BillingError extends Error {constructor(public status:number,public code:string,message:string,public quote?:any,public details?:{reason:string;changedFields:string[]}){super(message);}}
export function billingOwner(req:any){
 const header=req.headers.authorization;
 if(header){const user=header.startsWith('Bearer ')?verifyToken(header.slice(7)):null;if(!user)throw new BillingError(401,'AUTH_REQUIRED','Your session expired. Please sign in again.');return user.userId;}
 return 'guest';
}
function verifiedReferralSession(req: any) {
 const header = req.headers.authorization;
 const user = typeof header === "string" && header.startsWith("Bearer ") ? verifyToken(header.slice(7)) : null;
 return user?.phoneVerified === true && hasVerifiedCustomerPhone(user) ? user : null;
}
export function pricingInput(body:any){return {
 chefId:body.chefId,items:(Array.isArray(body.items)?body.items:[]).map((i:any)=>({id:i.id,variantId:i.variantId||null,quantity:Number(i.quantity),specialInstructions:typeof i.specialInstructions==='string'?i.specialInstructions:undefined})),
 latitude:Number(body.customerLatitude),longitude:Number(body.customerLongitude),pincode:String(body.addressPincode||''),
 address:String(body.address||''),couponCode:String(body.couponCode||'').trim().toUpperCase(),
 useWallet:body.useWallet===true||Number(body.walletAmountUsed)>0,useBonus:body.useBonus===true||Number(body.bonusUsedAtCheckout)>0,

};}
async function reservedWallet(owner:string,tx:any=db,excludeOrder?:string){
 const result=await tx.execute(sql`SELECT COALESCE(SUM(wallet_amount_used),0) AS reserved FROM orders WHERE user_id=${owner} AND billing_snapshot IS NOT NULL AND payment_status='pending' AND status NOT IN ('cancelled','rejected','expired') AND expires_at>now() AND (${excludeOrder||''}='' OR id<>${excludeOrder||''})`);
 return paise(Number(result.rows[0]?.reserved||0));
}
type PricingChef = Pick<Chef, 'latitude' | 'longitude' | 'servicePincodes' | 'freeDeliveryThreshold' | 'isActive' | 'maxDeliveryDistanceKm'>;
type PricingContext = { pricingVersion: DeliveryPricingVersion; rateScope: DeliveryRateScope; policyRevision?: number };

export function globalDeliveryCutoverRequested() {
 return process.env.ROTIHAI_GLOBAL_DELIVERY_PRICING_ENABLED === 'true';
}

export async function ordinaryDeliveryPricing(connection: Pick<typeof db, 'select'> = db): Promise<PricingContext> {
 const pricingVersion = ordinaryDeliveryPricingVersion();
 if (pricingVersion === 2 && globalDeliveryCutoverRequested()) {
  const {effectiveCustomerPricingPolicy} = await import('./hybridDeliveryPolicyResolver');
  const policy = await effectiveCustomerPricingPolicy(connection);
  if (policy?.config.removeOrdinarySubtotalWaiver && policy.config.rateScope === 'global') {
   return { pricingVersion, rateScope: 'global', policyRevision: policy.version };
  }
 }
 return { pricingVersion, rateScope: 'pincode_first' };
}

export function configuredDeliveryPincodes(values: string[] | null | undefined) {
 return (values ?? []).map(value => String(value).trim()).filter(value => /^\d{6}$/.test(value));
}

export async function checkOrdinaryDeliveryCoverage(
 chef: Pick<PricingChef, 'isActive' | 'servicePincodes' | 'maxDeliveryDistanceKm'>, pincode: string, rawDistanceKm: number,
 connection: Pick<typeof db, 'select'> = db, areaId?: string,
) {
 if (!chef.isActive) throw new BillingError(400, 'KITCHEN_UNAVAILABLE', 'This kitchen is not accepting new orders.');
 if (chef.servicePincodes?.length && !chef.servicePincodes.map(String).includes(pincode)) {
  throw new BillingError(400, 'OUTSIDE_ZONE', 'This kitchen does not deliver to this pincode.');
 }
 if (rawDistanceKm > (chef.maxDeliveryDistanceKm ?? 5)) {
  throw new BillingError(400, 'OUTSIDE_ZONE', 'This point is outside the kitchen’s delivery radius.');
 }
 const active = await connection.select({ id: deliveryAreas.id, name: deliveryAreas.name, pincodes: deliveryAreas.pincodes })
  .from(deliveryAreas).where(eq(deliveryAreas.isActive, true));
 const area = active.find(row => (!areaId || areaId === row.id) && configuredDeliveryPincodes(row.pincodes).includes(pincode));
 if (!area) throw new BillingError(400, 'OUTSIDE_ZONE', 'This pincode is not configured for an active RotiHai delivery area.');
 return area;
}

export function priceDeliveryAtDistance(
 raw: number,
 pincode: string,
 subtotalPaise: number,
 chefFreeDeliveryThreshold: number,
 settings: DeliverySetting[],
 payment: { enableRoadDistanceMultiplier?: boolean | null; roadDistanceMultiplier?: string | number | null } | undefined,
 {pricingVersion, rateScope}: PricingContext,
) {
 const configuredMultiplier = payment?.roadDistanceMultiplier;
 const multiplier = payment?.enableRoadDistanceMultiplier === false ? 1 : Number(
  pricingVersion === 2 ? configuredMultiplier ?? ROAD_DISTANCE_MULTIPLIER : configuredMultiplier || ROAD_DISTANCE_MULTIPLIER,
 );
 if (!Number.isFinite(multiplier) || multiplier <= 0) {
  throw new BillingError(503, 'PRICING_UNAVAILABLE', 'Delivery settings are invalid.');
 }
 const delivery = calculateDelivery(raw, subtotalPaise / 100, settings, multiplier, chefFreeDeliveryThreshold, pincode, { pricingVersion, rateScope });
 if (delivery.pricingConflict) {
  throw new BillingError(503, 'PRICING_UNAVAILABLE', 'Delivery rates overlap for this address. Please try again later.');
 }
 if (delivery.pricingError === 'outside_zone') {
  throw new BillingError(400, 'OUTSIDE_ZONE', 'Delivery pricing is unavailable for this address.');
 }
 if (delivery.pricingError) {
  throw new BillingError(503, 'PRICING_UNAVAILABLE', 'Delivery pricing is temporarily unavailable for this address.');
 }
 if (!delivery.deliveryRangeName || pricingVersion === 1 && /outside|no .*settings/i.test(delivery.deliveryRangeName)) {
  throw new BillingError(400, 'OUTSIDE_ZONE', 'Delivery pricing is unavailable for this address.');
 }
 return { multiplier, billingDistanceKm: getRoadAdjustedDistance(raw,multiplier), delivery };
}

export async function estimateOrdinaryDelivery(latitude: unknown, longitude: unknown, pincode: unknown, chef: PricingChef) {
 if (!validCoordinates(latitude, longitude) || typeof pincode !== 'string' || !/^\d{6}$/.test(pincode)) {
  throw new BillingError(400, 'INVALID_ADDRESS', 'A valid delivery address and coordinates are required.');
 }
 if (!validCoordinates(chef.latitude, chef.longitude)) {
  throw new BillingError(400, 'KITCHEN_UNAVAILABLE', 'Kitchen delivery coordinates are unavailable.');
 }
 if (chef.servicePincodes?.length && !chef.servicePincodes.map(String).includes(pincode)) {
  throw new BillingError(400, 'OUTSIDE_ZONE', 'This kitchen does not deliver to this pincode.');
 }
 const raw = calculateDistance(Number(latitude), Number(longitude), Number(chef.latitude), Number(chef.longitude));
 const pricing = await ordinaryDeliveryPricing();
 if (pricing.rateScope === 'global') await checkOrdinaryDeliveryCoverage(chef,pincode,raw);
 const [settings, payment] = await Promise.all([storage.getDeliverySettings(), db.query.paymentSettings.findFirst()]);
 const { delivery } = priceDeliveryAtDistance(raw, pincode, 0, chef.freeDeliveryThreshold ?? 0,
  settings.map((setting) => ({ ...setting, minOrderAmount: setting.minOrderAmount ?? undefined })), payment, { ...pricing, pricingVersion: 2 });
 return {
  distance: raw,
  deliveryFee: delivery.deliveryFee,
  deliveryRangeName: delivery.deliveryRangeName,
  freeDeliveryEligible: false,
  amountForFreeDelivery: 0,
  deliveryPricingVersion: 2 as const,
  ...(pricing.rateScope === 'global' ? { deliveryRateScope: pricing.rateScope } : {}),
 };
}

function agreedHotelUnitPaise(value: unknown): number | null {
 // Existing hotel prices are rupees. An explicit positive decimal is the only usable catalog basis.
 if (typeof value !== 'number' && typeof value !== 'string') return null;
 const parts = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
 if (!parts) return null;
 const amount = Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0'));
 return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

type PrivatePricingLine = {
 productId: string;
 variantId: string | null;
 quantity: number;
 source: 'variant' | 'product';
 agreedUnitPricePaise: number | null;
 agreedLinePricePaise: number | null;
 originalCustomerLinePaise: number;
 soldCustomerLinePaise: number;
 menuMarkupPaise: number | null;
};

export function hotelMinimumEligibility(hotelSubtotalPaise: number | null, minimumOrderPaise: number) {
 if (hotelSubtotalPaise === null || !Number.isSafeInteger(hotelSubtotalPaise) || hotelSubtotalPaise < 0 ||
     !Number.isSafeInteger(minimumOrderPaise) || minimumOrderPaise <= 0) return 'unavailable';
 return hotelSubtotalPaise >= minimumOrderPaise ? 'met' : 'below_minimum';
}

type QuotePreviewCatalog = {
 chef: PricingChef & Pick<Chef, 'id' | 'chefType'>;
 product: Pick<Product, 'id' | 'chefId' | 'name' | 'categoryId' | 'price' | 'hotelPrice' | 'offerPercentage' | 'isAvailable' | 'hasVariants' | 'stockQuantity'>;
 variant?: Pick<ProductVariant, 'id' | 'productId' | 'name' | 'price' | 'hotelPrice' | 'isActive' | 'isAvailable' | 'stockQuantity'>;
};

export async function calculateQuote(body:any,owner:string,connection:Pick<typeof db,"select"|"query"|"insert"|"execute">=db,lockOffers=false){
 return calculateQuoteFromCatalog(body, owner, connection, lockOffers);
}

async function calculateQuoteFromCatalog(body:any,owner:string,connection:Pick<typeof db,"select"|"query"|"insert"|"execute">,lockOffers:boolean,preview?:QuotePreviewCatalog){
 const input=pricingInput(body);
 const pricing = await ordinaryDeliveryPricing(connection);
 const deliveryPricingVersion = pricing.pricingVersion;
 if(!Number.isFinite(input.latitude)||!Number.isFinite(input.longitude)||Math.abs(input.latitude)>90||Math.abs(input.longitude)>180||body.customerLatitude==null||body.customerLongitude==null||!/^\d{6}$/.test(input.pincode))throw new BillingError(400,'INVALID_ADDRESS','A valid delivery address and coordinates are required.');
 if (pricing.rateScope === 'global' && ![body.customerLatitude, body.customerLongitude].every(
  value => typeof value === 'number' || typeof value === 'string' && value.trim().length > 0,
 )) throw new BillingError(400,'INVALID_ADDRESS','A valid delivery address and coordinates are required.');
 if(!Array.isArray(body.items)||!input.items.length||input.items.length>100)throw new BillingError(400,'INVALID_CART','Choose valid order items.');

 const chef=preview ? preview.chef : await storage.getChefById(input.chefId,true);
 if(!chef||!validCoordinates(chef.latitude,chef.longitude))throw new BillingError(400,'KITCHEN_UNAVAILABLE','Kitchen delivery coordinates are unavailable.');
 if(chef.servicePincodes?.length&&!chef.servicePincodes.map(String).includes(input.pincode))throw new BillingError(400,'OUTSIDE_ZONE','This kitchen does not deliver to this pincode.');
 const raw = calculateDistance(input.latitude,input.longitude,Number(chef.latitude),Number(chef.longitude));
 if(pricing.rateScope==='global')await checkOrdinaryDeliveryCoverage(chef,input.pincode,raw,connection);
 const quantities = new Map<string, number>();
 for (const item of input.items) {
  if (typeof item.id !== 'string' || !Number.isSafeInteger(item.quantity) || item.quantity < 1) {
   throw new BillingError(400,'INVALID_CART','Update the quantities in your basket.');
  }
  quantities.set(item.id, (quantities.get(item.id) ?? 0) + item.quantity);
 }
 const offers = preview ? new Map() : await getActiveOffersForProducts([...quantities.keys()], connection, new Date(), lockOffers);
 const allocated = new Map<string, number>();
 const seen=new Set<string>();let subtotal=0;let originalSubtotal=0;let promotionalSubtotal=0;const items=[];
 const privateLines: PrivatePricingLine[] = [];
 for(const i of input.items){
  const key=i.id+':'+i.variantId;if(seen.has(key))throw new BillingError(400,'INVALID_CART','Combine duplicate items.');seen.add(key);
  const p=preview ? (i.id === preview.product.id ? preview.product : undefined) : await storage.getProductById(i.id,true);
  if(!p||p.chefId!==chef.id||!p.isAvailable||!Number.isSafeInteger(i.quantity)||i.quantity<1)throw new BillingError(400,'ITEM_UNAVAILABLE','An item is unavailable. Update your basket.');
  const v=i.variantId ? (preview ? (preview.variant?.id === i.variantId ? preview.variant : null) : await storage.getVariantById(i.variantId)) : null;
  if(((p.hasVariants || i.variantId) && !v)||(v&&(v.productId!==p.id||!v.isActive||!v.isAvailable))||i.quantity>Number(v?.stockQuantity??p.stockQuantity))throw new BillingError(400,'ITEM_UNAVAILABLE','An item size or quantity is unavailable.');
  const originalPrice = paise(v?.price ?? p.price);
  const price = discountedUnitPricePaise(v?.price ?? p.price, Number(p.offerPercentage || 0));
  const offer = offers.get(p.id);
  const promoPrice = offer ? paise(offer.promotionalPrice) : 0;
  let promotion: OrderOfferPricing | undefined;
  let lineTotalPaise = price * i.quantity;
  if (offer && promoPrice < price) {
   const productQuantity = quantities.get(p.id) ?? i.quantity;
   if (offer.maxOrderQuantity != null && productQuantity > offer.maxOrderQuantity) {
    throw new BillingError(409, 'OFFER_QUANTITY_LIMIT',
      `This offer allows up to ${offer.maxOrderQuantity} units of ${p.name} per order.`);
   }
   const consumed = allocated.get(p.id) ?? 0;
   const tiers = calculateOfferTiers(i.quantity, price, promoPrice, offer.maxDiscountedQuantity - consumed, undefined);
   allocated.set(p.id, consumed + tiers.discountedQuantity);
   promotion = {
    offerId: offer.id, regularUnitPricePaise: price, promotionalUnitPricePaise: promoPrice,
    promotionalQuantity: tiers.discountedQuantity, regularQuantity: tiers.regularQuantity,
    promotionalSubtotalPaise: tiers.discountedQuantity * promoPrice,
    regularSubtotalPaise: tiers.regularQuantity * price, savingsPaise: tiers.lineDiscount,
    maxDiscountedQuantity: offer.maxDiscountedQuantity, maxOrderQuantity: offer.maxOrderQuantity,
   };
   promotionalSubtotal += promotion.promotionalSubtotalPaise;
   lineTotalPaise = tiers.lineTotal;
  }
  subtotal += lineTotalPaise;
  const originalCustomerLinePaise = originalPrice * i.quantity;
  originalSubtotal += originalCustomerLinePaise;
  if ((deliveryPricingVersion === 2 || preview) && chef.chefType === 'restaurant') {
   // A selected variant has its own agreement basis. Missing override is unverified.
   const agreedUnitPricePaise = agreedHotelUnitPaise(v ? v.hotelPrice : p.hotelPrice);
   const lineValue = agreedUnitPricePaise === null ? null : agreedUnitPricePaise * i.quantity;
   const agreedLinePricePaise = lineValue !== null && Number.isSafeInteger(lineValue) ? lineValue : null;
   privateLines.push({
    productId: p.id,
    variantId: v?.id ?? null,
    quantity: i.quantity,
    source: v ? 'variant' : 'product',
    agreedUnitPricePaise,
    agreedLinePricePaise,
    originalCustomerLinePaise,
    soldCustomerLinePaise: lineTotalPaise,
    menuMarkupPaise: agreedLinePricePaise === null ? null : originalCustomerLinePaise - agreedLinePricePaise,
   });
  }
  items.push({...i,variantId:i.variantId ?? undefined,name:p.name,originalPrice:originalPrice/100,
   price:price/100,lineTotalPaise,promotion,variantName:v?.name,chefId:p.chefId,categoryId:p.categoryId});
 }
 const settings = await storage.getDeliverySettings(false, connection);
 const payment = await connection.query.paymentSettings.findFirst();
 const walletSettings = await connection.query.walletSettings.findFirst();
 const { multiplier, billingDistanceKm, delivery } = priceDeliveryAtDistance(raw,input.pincode,subtotal,chef.freeDeliveryThreshold??0,
  settings.map((setting) => ({ ...setting, minOrderAmount: setting.minOrderAmount ?? undefined })), payment, pricing);
 const platform=platformFeePaise(subtotal,payment);const deliveryFee=paise(delivery.freeDeliveryEligible?0:delivery.deliveryFee);
 const hasPromotion = items.some(item => (item.promotion?.promotionalQuantity ?? 0) > 0);
 const couponSubtotal = subtotal - promotionalSubtotal;
 let discount=0;
 if(input.couponCode){
  if(couponSubtotal<=0)throw new BillingError(400,"COUPON_INELIGIBLE","Coupons require at least one regular-priced item. Promotional units are excluded.");
  try{
   const coupon=await storage.verifyCoupon(input.couponCode,couponSubtotal/100,owner==="guest"?undefined:owner,connection);
   discount=Math.min(paise(coupon?.discountAmount??0),hasPromotion?couponSubtotal:subtotal+deliveryFee);
   if(discount<=0)throw new Error("This coupon offers no savings.");
  }catch(error:any){
   if(error.code||error.cause)throw error;
   throw new BillingError(400,"COUPON_INELIGIBLE",error.message);
  }
 }
 const promotionPolicy = hasPromotion ? {
  couponMessage: input.couponCode ? 'Coupons apply only to regular-priced items.' : null,
  bonusMessage: null,
 } : undefined;
 const bonus=0;
 const tax=await (async () => {
  const { calculateCheckoutTax, CheckoutTaxUnavailable, PendingFeeTax, indiaGstDay }=await import('./businessCheckoutTax');
  const now=new Date();
  const requestedDay=typeof body.deliveryDate==='string' ? body.deliveryDate.slice(0,10) : '';
  try {
   return await calculateCheckoutTax(connection,{
    chefId:chef.id,pincode:input.pincode,items,deliveryFee,platformFee:platform,discount,
    deliveryProvider:chef.chefType==="restaurant"&&hybridForNewOrders(process.env.ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED==='true')?undefined:'company',
    deferred:!!requestedDay && requestedDay!==indiaGstDay(now),
    needsHybridFinanceReview:chef.chefType==='restaurant' && hybridForNewOrders(process.env.ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED==='true'),
    promoWithCoupon:hasPromotion && discount>0,
   },now);
  } catch(error) {
   if(error instanceof PendingFeeTax) {
    const failure=new BillingError(409,'GST_CONFIGURATION_REQUIRED',error.message);
    throw Object.assign(failure,{feeEstimate:error.estimate});
   }
   throw new BillingError(409,'GST_CONFIGURATION_REQUIRED',error instanceof CheckoutTaxUnavailable ? error.message :
    'The authorized GST configuration could not be verified. Please retry or contact support.');
  }
 })();
 const before=Math.max(0,subtotal+deliveryFee+platform+(tax?.additionalPaise ?? 0)-discount);
 const walletEnabled = walletSettings?.isActive === true;
 const walletLimit = paise(walletSettings?.maxUsagePerOrder ?? 0);
 const walletMinimum = paise(walletSettings?.minOrderAmount ?? 0);
 let walletAvailable = 0;
 if (owner !== 'guest' && walletEnabled) {
  const user = await storage.getUser(owner);
  walletAvailable = Math.max(0, paise(user?.walletBalance || 0) - await reservedWallet(owner));
 }
 const walletEligible = owner !== 'guest' && walletEnabled && before >= walletMinimum;
 const walletMaximum = walletEligible ? Math.min(walletAvailable, walletLimit, before) : 0;
 const credit = input.useWallet ? walletMaximum : 0;
 const walletReason = !walletEnabled ? 'Wallet use is currently disabled.'
  : owner === 'guest' ? 'Sign in to use wallet credit.'
  : before < walletMinimum ? 'The order does not meet the minimum for wallet use.'
  : walletLimit === 0 ? 'Wallet use is disabled for this order.'
  : walletAvailable === 0 ? 'No unreserved wallet credit is available.' : null;

 const bill=buildBill(subtotal,deliveryFee,platform,discount,credit,bonus,tax?.additionalPaise);
 const completeHotelBasis = privateLines.length === items.length &&
  privateLines.every((line) => line.agreedLinePricePaise !== null);
 const agreedTotal = completeHotelBasis ? privateLines.reduce((total, line) => total + line.agreedLinePricePaise!, 0) : null;
 const hotelSubtotalPaise = agreedTotal !== null && Number.isSafeInteger(agreedTotal) ? agreedTotal : null;
 const privatePricing = deliveryPricingVersion === 2 || preview ? {
  schemaVersion: 1,
  businessType: chef.chefType ?? null,
  hotelSubtotalPaise,
  lines: privateLines,
  taxComponents: null, // Existing order billing does not itemize a separate tax component.
 } : undefined;

 return {version:1,
 ...(privatePricing ? { privatePricing } : {}),...(tax ? { tax } : {}),promotionPolicy,couponEligibleSubtotalPaise:couponSubtotal,originalSubtotalPaise:originalSubtotal,productSavingsPaise:originalSubtotal-subtotal,wallet:{enabled:walletEnabled,eligible:walletEligible&&walletMaximum>0,availablePaise:walletAvailable,maxUsagePerOrderPaise:walletLimit,minOrderAmountPaise:walletMinimum,maxApplicablePaise:walletMaximum,appliedPaise:credit,reason:walletReason},input,pricingVersion:digest({settings,payment,walletSettings,items,bill,tax}),inputHash:digest(input),owner,items,bill,
 distance:{method:'haversine_multiplier',rawDistanceKm:raw,billingDistanceKm,multiplier,estimated:true},
 platformFeeExplanation:platform>0?`Small-order Platform Fee. Waived on item totals of INR ${payment?.platformFeeWaiverThreshold||200} or more.`:'No Platform Fee on this order.',
 delivery:{slab:delivery.deliveryRangeName,pricingVersion:deliveryPricingVersion,freeDeliveryEligible:delivery.freeDeliveryEligible,
  ...(pricing.rateScope === 'global' ? { rateScope: pricing.rateScope, policyRevision: pricing.policyRevision } : {}),
  amountForFreeDeliveryPaise:paise(delivery.amountForFreeDelivery||0),...(delivery.appliedRate ? { rate: delivery.appliedRate } : {})}};
}
// Admin-only LOCAL QA scenario. No product, quote, order or payout row is created.
export async function previewLocalHotelQuote(input: {
 agreedPrice: number; customerPrice: number; quantity: number;
 pickupLatitude: number; pickupLongitude: number; latitude: number; longitude: number; pincode: string;
 size?: { agreedPrice: number; customerPrice: number }; variantId?: string;
}) {
 const id = 'local-qa-pricing-preview';
 const catalog: QuotePreviewCatalog = {
  chef: { id, chefType: 'restaurant', latitude: input.pickupLatitude, longitude: input.pickupLongitude,
   servicePincodes: [input.pincode], isActive: true, maxDeliveryDistanceKm: 5, freeDeliveryThreshold: 0 },
  product: { id, chefId: id, name: 'LOCAL QA pricing preview', categoryId: 'local-qa', price: input.customerPrice,
   hotelPrice: input.agreedPrice, isAvailable: true, hasVariants: !!input.size, stockQuantity: 100, offerPercentage: 0 },
  variant: input.size && { id: 'local-qa-size', productId: id, name: 'LOCAL QA size', price: input.size.customerPrice,
   hotelPrice: input.size.agreedPrice, isActive: true, isAvailable: true, stockQuantity: 100 },
 };
 const { bill, tax, distance, delivery, items, privatePricing } = await calculateQuoteFromCatalog({
  chefId: id, items: [{ id, quantity: input.quantity, variantId: input.variantId }],
  customerLatitude: input.latitude, customerLongitude: input.longitude, addressPincode: input.pincode,
 }, 'guest', db, false, catalog);
 return { mode: 'LOCAL QA', bill, tax, distance, delivery, items, privatePricing };
}

export async function issueQuote(body:any,owner:string,directPreview?:string){
 if(directPreview && owner!=='guest') throw new BillingError(403,'INVALID_OWNER','Preview requires guest pricing.');
 const data=await calculateQuote(body,owner);const quoteId=randomUUID(),expiresAt=new Date(Date.now()+5*60*1000);
 const gateway = process.env.ROTIHAI_ORDER_PAYMENT_PROVIDER;
 const paymentAccessToken = !directPreview && owner === "guest" && ["cashfree_sandbox","mock"].includes(gateway ?? "") &&
  pilotRuntime() ? randomUUID()+randomUUID() : undefined;
 const values={id:quoteId,owner:directPreview?'direct-preview:'+directPreview:owner,inputHash:data.inputHash,
  data:{...data,...(data.tax?.lines.some(line=>line.policy)?{taxCalculation:{calculatedAt:new Date().toISOString(),rounding:"half-up per line in paise, state or UT receives split remainder"}}:{}),...(paymentAccessToken ? {guestPaymentHash:digest(paymentAccessToken)} : {})},expiresAt};
 if (data.delivery.rateScope === 'global' && data.privatePricing && hybridForNewOrders(process.env.ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED === 'true')) {
  await db.transaction(async tx => {
   await resolveQuotedHybrid(tx,quoteId,data);
   await tx.insert(checkoutQuotes).values(values);
  });
 } else await db.insert(checkoutQuotes).values(values);
 const { privatePricing: _privatePricing, ...publicQuote } = data;
 return {...publicQuote,quoteId,expiresAt:expiresAt.toISOString(),...(paymentAccessToken ? {paymentAccessToken} : {})};
}

async function resolveQuotedHybrid(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], quoteId: string,
 quote: Parameters<typeof import('./hybridDeliveryPolicyResolver').resolveHybridForOrder>[2], onPlatformAlternative?: (reason:string)=>void) {
 const resolver = await import('./hybridDeliveryPolicyResolver');
 try { return await resolver.resolveHybridForOrder(tx,quoteId,quote,onPlatformAlternative); }
 catch (error) {
  if (error instanceof resolver.HybridRuntimeError) throw new BillingError(error.status,error.code,error.message);
  throw error;
 }
}
function promotionsChanged(stored: any, fresh: any): boolean {
 return !sameBillingValue(stored.items?.map((item: any) => item.promotion ?? null),
  fresh.items?.map((item: any) => item.promotion ?? null));
}

function quoteChanges(stored: any, fresh: any): string[] {
 const fields: string[] = [];
 const storedVersion = stored.delivery?.pricingVersion ?? 1;
 const freshVersion = fresh.delivery?.pricingVersion ?? 1;
 if (storedVersion !== freshVersion) fields.push('delivery.pricingVersion');
 if (stored.delivery?.rateScope !== fresh.delivery?.rateScope) fields.push('delivery.rateScope');
 if (stored.delivery?.policyRevision !== fresh.delivery?.policyRevision) fields.push('delivery.policyRevision');
 if (freshVersion === 2 && !sameBillingValue(stored.delivery?.rate, fresh.delivery?.rate)) fields.push('delivery.rate');
 for (const key of Object.keys(fresh.bill)) {
  if (!sameBillingValue(stored.bill?.[key], fresh.bill[key])) fields.push('bill.' + key);
 }
 if (!sameBillingValue(stored.tax, fresh.tax)) fields.push('tax');
 if (!sameBillingValue(stored.bill?.gstAdditionalPaise, fresh.bill?.gstAdditionalPaise) && !fields.includes('bill.gstAdditionalPaise')) {
  fields.push('bill.gstAdditionalPaise');
 }
 if (!sameBillingValue(stored.items, fresh.items)) fields.push('items');
 if (!sameBillingValue(stored.distance, fresh.distance)) fields.push('distance');
 return fields;
}

export async function prepareBilling(req:any, allowGuestReferral = false){
 const owner=billingOwner(req),body=req.body,key=req.get('Idempotency-Key')||body.idempotencyKey||(body.checkoutId?'legacy:'+body.checkoutId:undefined);
 if (body.referralCode != null && (typeof body.referralCode !== "string" || body.referralCode.length > 64)) {
  throw new BillingError(400, "REFERRAL_INELIGIBLE", "Enter a valid referral code.");
 }
 const referralCode = typeof body.referralCode === "string" ? body.referralCode.trim().toUpperCase() : "";

 if(key&&(!/^[a-zA-Z0-9:_-]{8,160}$/.test(key)))throw new BillingError(400,'INVALID_KEY','Invalid order request key.');
 const inputHash=digest({...pricingInput(body),deliveryDate:body.deliveryDate||null,deliverySlotId:body.deliverySlotId||null,phone:body.phone||null,customerName:body.customerName||null,instructions:body.deliveryInstructions||null}),idempotencyKey=key?digest({owner,key}):null;
 if(idempotencyKey){const existing=await db.query.orders.findFirst({where:eq(orders.billingIdempotencyKey,idempotencyKey)});if(existing){if(existing.billingRequestHash!==inputHash || (existing.referralCode || "") !== referralCode)throw new BillingError(409,'IDEMPOTENCY_CONFLICT','This request key belongs to a different basket.');return {existing};}}
 let quote:any;
 if(body.quoteId){
  const stored=await db.query.checkoutQuotes.findFirst({where:and(eq(checkoutQuotes.id,body.quoteId),eq(checkoutQuotes.owner,owner))});
  if(!stored||stored.inputHash!==digest(pricingInput(body)))throw new BillingError(409,'QUOTE_INPUT_CHANGED','Review a fresh bill for this basket.',await issueQuote(body,owner));
  const prior=await db.query.orders.findFirst({where:eq(orders.billingQuoteId,body.quoteId)});if(prior){if(prior.billingRequestHash!==inputHash || (prior.referralCode || "") !== referralCode)throw new BillingError(409,'IDEMPOTENCY_CONFLICT','This quote was already used for another request.');return {existing:prior};}
  const fresh=await calculateQuote(body,owner);
  const expired = stored.expiresAt.getTime() <= Date.now();
  const changedFields = quoteChanges(stored.data, fresh);
  if (expired || changedFields.length > 0) {
   const offerChanged = promotionsChanged(stored.data, fresh);
   const reason = offerChanged ? 'OFFER_CHANGED' : expired ? 'QUOTE_EXPIRED' : 'QUOTE_VALUES_CHANGED';
   console.warn('[billing-validation]', JSON.stringify({reason, changedFields}));
   throw new BillingError(409, offerChanged ? 'OFFER_CHANGED' : expired ? 'QUOTE_EXPIRED' : 'PRICE_CHANGED',
    offerChanged ? 'A promotional offer changed. Review the updated bill and place your order again.'
     : expired ? 'Your bill expired. Review the refreshed bill and place your order again.'
     : 'Your bill was updated. Review the refreshed charges and place your order again.',
    await issueQuote(body, owner), {reason, changedFields});
  }
  const guestPaymentHash = owner === "guest" ? (stored.data as {guestPaymentHash?: string})?.guestPaymentHash : undefined;
  // Keep internal vendor prices in the original persisted quote, linked by billingQuoteId.
  const { privatePricing: _privatePricing, ...publicQuote } = fresh;
  quote={...publicQuote,quoteId:stored.id,...(guestPaymentHash ? {guestPaymentHash} : {})};
 }else{
  quote=await issueQuote(body,owner);
  if(quote.tax || quote.delivery.pricingVersion===2)throw new BillingError(409,'QUOTE_REQUIRED','Review the current bill before placing your order.',quote);
  if(paise(body.total)!==quote.bill.payablePaise)throw new BillingError(409,'PRICE_CHANGED','Please review the updated bill.',quote);
 }
 if (quote.delivery.rateScope === 'global' && body.locationConfirmed !== true) {
  const saved = owner !== 'guest' ? await storage.getUser(owner) : undefined;
  if (!saved?.locationConfirmed || saved.addressPincode !== quote.input.pincode ||
    Number(saved.latitude) !== quote.input.latitude || Number(saved.longitude) !== quote.input.longitude) {
   throw new BillingError(400,'DELIVERY_PIN_NOT_CONFIRMED','Review and confirm the delivery pin before placing your order.');
  }
 }
 const referralSession = verifiedReferralSession(req);
 const referralIdentityVerified = !!referralSession;
 const guestReferral = Boolean(referralCode && owner === "guest" && allowGuestReferral);
 if (referralCode && owner === "guest" && !guestReferral) {
  throw new BillingError(401, "AUTH_REQUIRED", "Sign in to use referral benefits.");
 }
 if (referralCode && !guestReferral && !referralIdentityVerified) {
  throw new BillingError(403, "REFERRAL_IDENTITY_REQUIRED", "Verify your mobile number to use referral benefits.");
 }
 const b=quote.bill;
 const {paymentAccessToken: _paymentAccessToken,...snapshot} = quote;
 return {quote,idempotencyKey,inputHash,referralCode,guestReferral,values:{items:quote.items,couponCode:quote.bill.discountPaise>0?quote.input.couponCode:null,subtotal:b.subtotalPaise/100,deliveryFee:b.deliveryFeePaise/100,platformFee:b.platformFeePaise/100,discount:b.discountPaise/100,walletAmountUsed:b.walletCreditPaise/100,total:b.payablePaise/100,billingSnapshot:{...snapshot,referralIdentityVerified,referralSignupVerified:referralIdentityVerified,referralPolicy:"delivered-wallet"},billingQuoteId:quote.quoteId,billingIdempotencyKey:idempotencyKey,billingRequestHash:inputHash,distance:String(quote.distance.billingDistanceKm)}};
}
export async function insertBilledOrder(payload:any,connection?:any, guestReferral = false, validateNewOrder?: () => Promise<void>, instantBuyer?: string){
 const run=async(tx:any)=>{
  let hybridSnapshot: HybridExecutionSnapshot | undefined;
  if(payload.billingIdempotencyKey){
   await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${payload.billingIdempotencyKey},0))`);
   const existing=await tx.query.orders.findFirst({where:eq(orders.billingIdempotencyKey,payload.billingIdempotencyKey)});
   if(existing){if(existing.billingRequestHash!==payload.billingRequestHash || (existing.referralCode || "") !== (payload.referralCode || ""))throw new BillingError(409,'IDEMPOTENCY_CONFLICT','This request key belongs to another order.');return {...existing,_billingReplay:true};}
  }
  if (payload.userId) await tx.execute(sql`SELECT pg_advisory_xact_lock(21702, hashtext(${payload.userId}))`);
  if(payload.billingSnapshot){
   // Serialize consumption of a quote across processes and verify expiry at insertion, after slot checks.
   const [q]=await tx.select().from(checkoutQuotes).where(eq(checkoutQuotes.id,payload.billingQuoteId)).for('update');
   if(!q)throw new BillingError(409,'QUOTE_EXPIRED','Your bill expired. Please refresh checkout.');
   const prior=await tx.query.orders.findFirst({where:eq(orders.billingQuoteId,payload.billingQuoteId)});
   if(prior){
    if(prior.billingRequestHash!==payload.billingRequestHash || (prior.referralCode || "") !== (payload.referralCode || ""))throw new BillingError(409,'IDEMPOTENCY_CONFLICT','This quote was already used for another request.');
    return {...prior,_billingReplay:true};
   }
   if(q.expiresAt.getTime()<=Date.now())throw new BillingError(409,'QUOTE_EXPIRED','Your bill expired. Please refresh checkout.');
   if (ordinaryDeliveryPricingVersion() === 2 && globalDeliveryCutoverRequested()) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtextextended('rh-admin-hybrid-delivery-v1', 0))`);
    await tx.execute(sql`LOCK TABLE delivery_settings IN SHARE MODE`);
   }
   const data=q.data as any;
   const fresh=await calculateQuote({chefId:data.input.chefId,items:payload.items,customerLatitude:data.input.latitude,customerLongitude:data.input.longitude,addressPincode:data.input.pincode,address:data.input.address,couponCode:data.input.couponCode,useWallet:data.input.useWallet,useBonus:data.input.useBonus},data.owner,tx,true);
   const changedFields = quoteChanges(data, fresh);
   if (changedFields.length > 0) {
    const offerChanged = promotionsChanged(data, fresh);
    console.warn('[billing-validation]', JSON.stringify({reason:offerChanged?'OFFER_CHANGED':'ORDER_VALUES_CHANGED',changedFields}));
    throw new BillingError(409,offerChanged?'OFFER_CHANGED':'PRICE_CHANGED',
     offerChanged?'A promotional offer changed. Refresh and review the updated bill.':'Your bill was updated. Refresh checkout and review the charges.',
     undefined,{reason:offerChanged?'OFFER_CHANGED':'ORDER_VALUES_CHANGED',changedFields});
   }
   if (hybridForNewOrders(process.env.ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED === 'true')) {
    hybridSnapshot = await resolveQuotedHybrid(tx,q.id,data, reason => {
     payload = { ...payload, billingSnapshot: { ...payload.billingSnapshot, hybridPlatformReason: reason } };
    });
    if (hybridSnapshot) {
     payload = { ...payload, id: payload.id || randomUUID(),
      billingSnapshot: { ...payload.billingSnapshot, hybridDeliveryVersion: 1 },
      deliveryPartnerPayout: null };
    }
   }
   // Match settlement lock order before locking the buyer's wallet row.
   if(payload.referralCode) await tx.execute(sql`SELECT pg_advisory_xact_lock(21701, 1)`);
   if(payload.walletAmountUsed>0){
    const [user]=await tx.select().from(users).where(eq(users.id,payload.userId)).for('update');
    if(!user||paise(user.walletBalance)<paise(payload.walletAmountUsed)+await reservedWallet(payload.userId,tx))throw new BillingError(409,'WALLET_CHANGED','Wallet credit changed. Refresh and review your bill.');
   }
  }
  await validateNewOrder?.();
  if (payload.referralCode && (guestReferral || (payload.userId && payload.billingSnapshot?.owner === payload.userId))) {
   payload = { ...payload, id: payload.id || randomUUID() };
   try {
    if (guestReferral) {
     const buyer = await storage.reserveGuestReferralCustomer(payload.phone, tx);
     payload = { ...payload, userId: buyer.id, phone: buyer.phone,
      billingSnapshot: { ...payload.billingSnapshot, guestReferralAccountId: buyer.id } };
    } else if (payload.billingSnapshot.referralIdentityVerified !== true) {
     throw new BillingError(403, "REFERRAL_IDENTITY_REQUIRED", "Verify your mobile number to use referral benefits.");
    }
    await storage.applyReferralBonus(payload.referralCode, payload.userId, payload.subtotal, { connection: tx, orderId: payload.id, signupVerified: guestReferral || payload.billingSnapshot.referralSignupVerified === true });
   } catch (error) {
    if (error instanceof BillingError) throw error;
    throw new BillingError(400, "REFERRAL_INELIGIBLE", (error as Error).message);
   }
  }
  // Both order insertion paths enroll inside the existing billing transaction.
  const createOrder = async () => {
   const [order] = await tx.insert(orders).values(payload).returning();
   if (hybridSnapshot) {
    const { enrollHybridDelivery } = await import('./hybridDeliveryEngine');
    await enrollHybridDelivery(tx, order.id, hybridSnapshot);
   } else if (instantBuyer && !guestReferral) {
    const { enrolInstantOrder } = await import('./services/instantOrderEnrollment');
    await enrolInstantOrder(tx, order, instantBuyer);
   }
   return order;
  };
  if(payload.couponCode&&payload.billingSnapshot){
   const couponUserId = payload.billingSnapshot.owner === "guest" ? null : payload.userId;
   const [coupon]=await tx.select().from(coupons).where(eq(coupons.code,String(payload.couponCode).toUpperCase())).for('update');
   if(!coupon)throw new BillingError(409,"COUPON_CHANGED","Coupon no longer available.");
   const snapshot=payload.billingSnapshot;
   try{
    const checked=await storage.evaluateCoupon(coupon,snapshot.couponEligibleSubtotalPaise/100,couponUserId??undefined,tx);
    const cap=snapshot.promotionPolicy ? snapshot.couponEligibleSubtotalPaise : snapshot.bill.subtotalPaise+snapshot.bill.deliveryFeePaise;
    if(Math.min(cap,paise(checked.discountAmount))!==snapshot.bill.discountPaise)throw new Error("Coupon savings changed. Refresh your bill.");
   }catch(e:any){
    if(e.code||e.cause)throw e;
    throw new BillingError(409,"COUPON_CHANGED",e.message);
   }
   // Create the order before recording its coupon usage, in this same transaction.
   const order=await createOrder();
   await recordOfferUsage(tx, order.id, payload.billingSnapshot.items);
   await tx.insert(couponUsages).values({id:randomUUID(),couponId:coupon.id,userId:couponUserId,orderId:order.id,state:"reserved",changedAt:new Date()});
   return order;
  }
  const order=await createOrder();
  if(payload.billingSnapshot)await recordOfferUsage(tx, order.id, payload.billingSnapshot.items);
  return order;
 };
 try{return connection?await run(connection):await db.transaction(run);}catch(e:any){
  if((e.constraint ?? e.cause?.constraint)==='offer_redemption_limit')throw new BillingError(409,'OFFER_CHANGED','The offer is no longer available. Refresh and review the updated bill.');
  if(e.code==='23505'&&payload.billingIdempotencyKey&&!connection){const prior=await db.query.orders.findFirst({where:eq(orders.billingIdempotencyKey,payload.billingIdempotencyKey)});if(prior&&prior.billingRequestHash===payload.billingRequestHash&&(prior.referralCode||"")===(payload.referralCode||""))return {...prior,_billingReplay:true};}
  throw e;
 }
}
export async function billingFailure(res: any, error: any, request?: any) {
 if (!(error instanceof BillingError) && /^[0-9A-Z]{5}$/.test(error.code ?? error.cause?.code ?? '')) {
  return res.status(503).json({ code:'BILLING_UNAVAILABLE', message:'Pricing is temporarily unavailable. Please retry.' });
 }
 let quote = error.quote;
 if (request && !quote && ['OFFER_CHANGED','PRICE_CHANGED','QUOTE_EXPIRED'].includes(error.code)) {
  try {
   quote = await issueQuote(request.reviewedBillingInput ?? request.body, billingOwner(request));
  } catch {
   // The current basket may require correction before a replacement quote can be issued.
  }
 }
 return res.status(error instanceof BillingError ? error.status : 400).json({
  code:error.code || 'BILLING_ERROR', message:error.message || 'Billing unavailable',
  quote, details:error.details, billingValidationVersion:2,
 });
}

export function registerBillingQuoteRoute(app:any){
 app.post("/api/checkout/coupons",async(req:any,res:any)=>{
  try{
   res.setHeader("Cache-Control","no-store");
   const owner=billingOwner(req);
   const basket=await calculateQuote({...req.body,couponCode:""},owner);
   const offers=await db.query.coupons.findMany({where:and(eq(coupons.isPublic,true),eq(coupons.isActive,true))});
   const results=[];
   for(const offer of offers){
    const details={code:offer.code,minOrderAmount:offer.minOrderAmount,validUntil:offer.validUntil,
     restrictions:"Promotional units are excluded."};
    try{
     const result=await storage.evaluateCoupon(offer,basket.couponEligibleSubtotalPaise/100,owner==="guest"?undefined:owner);
     const cap=basket.promotionPolicy?basket.couponEligibleSubtotalPaise:basket.bill.subtotalPaise+basket.bill.deliveryFeePaise;
     const savingsPaise=Math.min(cap,paise(result.discountAmount));
     if(savingsPaise<=0)throw new Error("No eligible items.");
     if(basket.promotionPolicy && basket.tax)throw new Error("Coupon and promotion cannot be combined on this bill.");
     results.push({...details,savingsPaise});
    }catch(e:any){
     if(e.code||e.cause)throw e;
     results.push({...details,savingsPaise:0,reason:e.message});
    }
   }
   res.json(results);
  }catch(e){await billingFailure(res,e);}
 });
 app.post('/api/checkout/quote',async(req:any,res:any)=>{
  try{res.setHeader('Cache-Control','no-store');res.json(await issueQuote(req.body,billingOwner(req)));}
  catch(e){
   if(e instanceof BillingError && 'feeEstimate' in e) return res.status(409).json({code:e.code,message:e.message,estimate:e.feeEstimate,billingValidationVersion:2});
   billingFailure(res,e);
  }
 });
}
