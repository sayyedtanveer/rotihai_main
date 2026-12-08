// Monetary fields in this contract are integer paise; legacy order fields remain rupees.
export type Bill = {gstAdditionalPaise?:number;subtotalPaise:number;deliveryFeePaise:number;platformFeePaise:number;discountPaise:number;walletCreditPaise:number;bonusCreditPaise:number;payablePaise:number};
export const paise=(value:unknown)=>{const n=Number(value);if(value==null||value===''||!Number.isFinite(n)||n<0||!Number.isSafeInteger(Math.round(n*100)))throw new Error('Invalid monetary value');return Math.round(n*100);};
export function platformFeePaise(subtotal:number,c:any){
 if(!c?.platformFeeEnabled||subtotal>=paise(c.platformFeeWaiverThreshold||200))return 0;
 return paise((subtotal<10000?c.platformFeeBelow100:subtotal<20000?c.platformFeeBelow200:c.platformFeeAbove200)||0);
}
export function buildBill(subtotalPaise:number,deliveryFeePaise:number,platformFeePaise:number,discountPaise:number,walletCreditPaise:number,bonusCreditPaise=0,gstAdditionalPaise=0):Bill{
 for(const n of [subtotalPaise,deliveryFeePaise,platformFeePaise,discountPaise,walletCreditPaise,bonusCreditPaise,gstAdditionalPaise])if(!Number.isSafeInteger(n)||n<0)throw new Error('Invalid bill');
 const beforeWallet=Math.max(0,subtotalPaise+deliveryFeePaise+platformFeePaise+gstAdditionalPaise-discountPaise-bonusCreditPaise);
 if(walletCreditPaise>beforeWallet)throw new Error('Wallet exceeds payable amount');
 return {...(gstAdditionalPaise ? {gstAdditionalPaise} : {}),subtotalPaise,deliveryFeePaise,platformFeePaise,discountPaise,walletCreditPaise,bonusCreditPaise,payablePaise:beforeWallet-walletCreditPaise};
}
export function billRows(b:Bill){return [['Item total',b.subtotalPaise],['Delivery fee',b.deliveryFeePaise],['Platform Fee',b.platformFeePaise],['Coupon discount',-b.discountPaise],['Wallet credit',-b.walletCreditPaise],['Checkout bonus',-b.bonusCreditPaise],['Total to pay',b.payablePaise]] as const;}

export function savedSubscriptionAmount(record:any):number {
 const value=record?.finalAmount;
 if(value==null||value===''||!Number.isFinite(Number(value))||Number(value)<0)throw new Error('The saved subscription payable amount is unavailable. Please refresh or contact support.');
 return paise(value)/100;
}

// The existing offerPercentage / offer_percentage field stores a fixed rupee discount.
export function discountedUnitPricePaise(price: unknown, discountAmount: number): number {
 return Math.max(0, paise(price) - paise(discountAmount));
}
