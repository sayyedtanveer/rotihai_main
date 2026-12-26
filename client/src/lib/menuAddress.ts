import {savedAddress} from "@shared/addressLocation";

export function completeForPin(a:ReturnType<typeof savedAddress>,pin:string){
  return !!(a?.building && a.street && a.area && a.pincode===pin && /^\d{6}$/.test(pin));
}

// GET /api/orders returns newest first. Never borrow another account's or PIN's location.
export function previousMenuAddress(orders:unknown,userId:string,pin:string){
  if(!Array.isArray(orders)||!userId)return null;
  for(const order of orders){
    if(order?.userId!==userId || /cancel|reject|failed/i.test(order.status))continue;
    const a=savedAddress(order);
    if(completeForPin(a,pin))return a;
  }
  return null;
}
