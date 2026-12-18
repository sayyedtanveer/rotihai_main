import type {Session} from "./journey";

export class CheckoutConflict extends Error {
  constructor(readonly code:string,readonly status=409){super(code);}
}
export function checkSession(s:Session,version:number,revision:number,expected:number,now=Date.now()){
  if(s.state!=="READY_FOR_CHECKOUT" || version!==expected || s.rev!==revision ||
     !s.address?.point || !s.quote || !s.cart.length || s.quote.expires<=now || s.until<=now)
    throw new CheckoutConflict("REVIEW_AGAIN");
  return {address:s.address,point:s.address.point,quote:s.quote};
}
export function checkoutBody(s:Session,chefId:string,phone:string,name:string){
  if(!s.address?.point)throw new CheckoutConflict("ADDRESS_REQUIRED");
  const [flat,building,street,area,city,pincode]=s.address.fields;
  return {chefId,phone,customerName:name,address:s.address.fields.join(", "),addressBuilding:[flat,building].join(", "),
    addressStreet:street,addressArea:area,addressCity:city,addressPincode:pincode,locationConfirmed:true,
    customerLatitude:s.address.point[0],customerLongitude:s.address.point[1],deliveryInstructions:s.note,
    items:s.cart.map(({id,variantId,quantity,specialInstructions})=>({id,variantId,quantity,specialInstructions}))};
}
export function methods(mode:string|undefined,amount:number){
  // No COD release or collection policy has been approved for Direct.
  return Number.isSafeInteger(amount)&&amount>=100&&(mode==="mock"||mode==="cashfree_sandbox")?["online"]:[];
}
export function notice(status:string,payment:string,attempt?:string,refund?:string){
  if(refund==="success")return "Refund recorded. Check the amount in your account";
  if(refund==="pending"||refund==="created")return "Refund initiated";
  if(status==="cancelled"||status==="rejected"||status==="expired")return "Order "+status;
  if(payment==="confirmed"||payment==="paid"){
    if(["accepted","preparing","prepared","delivered"].includes(status))return "Order "+status;
    return "Payment received";
  }
  if(["failed","abandoned"].includes(attempt??"")||payment==="failed")return "Payment failed. Check status before retrying";
  return "Order created. Payment pending";
}
export function ownedLink(customer:string|undefined,owner:string|null,chef:string,order?:{userId:string|null;chefId:string|null}){
 return !!customer && (!owner||customer===owner) && (!order||(owner===order.userId && chef===order.chefId));
}
export function assertReview(expected:string|null,provided:string|undefined,amount:number,confirmed:number|undefined){
 if(!expected || expected!==provided || !Number.isSafeInteger(amount) || amount!==confirmed)
   throw new CheckoutConflict("REVIEW_AGAIN");
}
