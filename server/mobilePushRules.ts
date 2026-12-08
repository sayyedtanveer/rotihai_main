export function validMobileToken(token:unknown):token is string{return typeof token==='string'&&/^(ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]{10,200}\]$/.test(token);}
export const mobileOrderEvents:Record<string,{event:string;title:string;body:string}>={
 pending:{event:'ORDER_PLACED',title:'Order Placed',body:'Your RotiHai order has been placed successfully.'},
 confirmed:{event:'ORDER_CONFIRMED',title:'Order Confirmed',body:'Your order is confirmed.'},
 accepted_by_chef:{event:'CHEF_ACCEPTED',title:'Chef Accepted',body:'Your kitchen has accepted your order.'},
 preparing:{event:'PREPARING',title:'Preparing Your Food',body:'Your food is being prepared.'},
 prepared:{event:'FOOD_READY',title:'Food Is Ready',body:'Your order is ready for pickup.'},
 accepted_by_delivery:{event:'DELIVERY_ASSIGNED',title:'Delivery partner assigned',body:'Your order is ready for its journey.'},
 out_for_delivery:{event:'OUT_FOR_DELIVERY',title:'On the Way',body:'Your food is on the way!'},
 delivered:{event:'DELIVERED',title:'Order Delivered',body:'Your order has been delivered.'},
 cancelled:{event:'CANCELLED',title:'Order Cancelled',body:'Open RotiHai for your order details.'},
 rejected:{event:'REJECTED',title:'Order could not be accepted',body:'Open RotiHai for your order details.'},
};
export function mobileOrderEvent(status:string){return mobileOrderEvents[status==='completed'?'delivered':status];}
export function mobileOrderMessage(order:{id:string;userId?:string|null;status:string}){
 const message=mobileOrderEvent(order.status);if(!order.userId||!message)return null;
 return {title:message.title,body:message.body,sound:'default',channelId:'orders',priority:'high',
 data:{eventId:`order:${order.id}:${order.userId}:${message.event}`,event:message.event,orderId:order.id,userId:order.userId,status:order.status},ttl:3600};
}
export function mobilePushFailure(error:unknown){
 const code=String((error as any)?.code||'PROVIDER_UNAVAILABLE');
 return ['DeviceNotRegistered','MessageTooBig','InvalidCredentials','MismatchSenderId','MessageRateExceeded','RECEIPT_TIMEOUT','PROVIDER_UNAVAILABLE'].includes(code)?code:'PROVIDER_UNAVAILABLE';
}
export function mobilePushRetry(attempts:number){return Math.min(3600,30*2**Math.min(attempts,7));}
