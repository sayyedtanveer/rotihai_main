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
type DeliveryProgress={route?:string;prepared?:boolean;pickedUpAt?:string|null;riderId?:string|null};
const stages={
 pending:["Order created. Payment pending","ऑर्डर मिला। भुगतान बाकी है","Order mila. Payment baaki hai"],
 failed:["Payment failed. Check status before retrying","भुगतान विफल। दोबारा कोशिश करने से पहले स्थिति देखें","Payment fail hua. Retry se pehle status dekhein"],
 paid:["Payment received","भुगतान मिला","Payment mil gaya"],
 accepted:["Hotel accepted your order","होटल ने ऑर्डर स्वीकार किया","Hotel ne order accept kiya"],
 preparing:["Food is being prepared","खाना बन रहा है","Khana ban raha hai"],
 ready:["Ready for pickup","पिकअप के लिए तैयार","Pickup ke liye ready"],
 hotel:["Hotel will deliver","होटल डिलीवरी करेगा","Hotel delivery karega"],
 assigned:["Delivery rider assigned","राइडर नियुक्त हुआ","Rider assign hua"],
 transit:["Picked up and out for delivery","पिकअप हुआ, ऑर्डर रास्ते में है","Pickup hua, order raaste mein hai"],
 delivered:["Order delivered","ऑर्डर पहुँच गया","Order deliver hua"],
 cancelled:["Order cancelled","ऑर्डर रद्द हुआ","Order cancel hua"],
 rejected:["Order rejected","ऑर्डर अस्वीकार हुआ","Order reject hua"],
 expired:["Order expired","ऑर्डर की अवधि समाप्त","Order expire hua"],
 review:["Delivery needs review","डिलीवरी की जाँच जारी है","Delivery review mein hai"],
 refund:["Refund initiated","रिफ़ंड शुरू हुआ","Refund shuru hua"],
 refunded:["Refund recorded. Check the amount in your account","रिफ़ंड दर्ज हुआ। खाता जाँचें","Refund record hua. Account check karein"]
};
function noticeParts(status:string,payment:string,attempt?:string,refund?:string,delivery?:DeliveryProgress,lang="en",keys=false){
  const label=(key:keyof typeof stages)=>keys?key:stages[key][lang==="hi"?1:lang==="hinglish"?2:0];
  const progress=()=>{
    if(status==="cancelled"||status==="rejected"||status==="expired")return label(status);
    if(payment!=="confirmed" && payment!=="paid")
      return label(["failed","abandoned"].includes(attempt??"")||payment==="failed"?"failed":"pending");
    if(status==="delivered")return label("delivered");
    if(delivery?.route==="exception")return label("review");
    if(status==="out_for_delivery"||delivery?.pickedUpAt)return label("transit");
    const food=delivery?.prepared||status==="prepared"?"ready":status==="preparing"?"preparing":
      ["accepted","accepted_by_chef"].includes(status)?"accepted":"paid";
    const route=delivery?.route==="hotel_confirmed"?"hotel":delivery?.route==="platform_assigned"||status==="accepted_by_delivery"?"assigned":null;
    return route?label(food)+" · "+label(route):label(food);
  };
  const refundStage=refund==="success"?"refunded":refund==="pending"||refund==="created"?"refund":null;
  if(refundStage && payment==="refunded" && !["cancelled","rejected"].includes(status))return label(refundStage);
  return progress()+(refundStage?" · "+label(refundStage):"");
}
export function ownedLink(customer:string|undefined,owner:string|null,chef:string,order?:{userId:string|null;chefId:string|null}){
 return !!customer && (!owner||customer===owner) && (!order||(owner===order.userId && chef===order.chefId));
}
export function assertReview(expected:string|null,provided:string|undefined,amount:number,confirmed:number|undefined){
 if(!expected || expected!==provided || !Number.isSafeInteger(amount) || amount!==confirmed)
   throw new CheckoutConflict("REVIEW_AGAIN");
}

export function notice(status:string,payment:string,attempt?:string,refund?:string,delivery?:DeliveryProgress,lang="en"){
  return noticeParts(status,payment,attempt,refund,delivery,lang);
}

export function notificationStage(status:string,payment:string,attempt?:string,refund?:string,delivery?:DeliveryProgress){
  const parts=noticeParts(status,payment,attempt,refund,delivery,"en",true).split(" · ");
  return parts.at(-1)!;
}
