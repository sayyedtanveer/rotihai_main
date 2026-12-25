import {randomBytes,randomUUID} from "node:crypto";
import type {Express} from "express";
import type {PoolClient} from "pg";
import {sql} from "drizzle-orm";
import {z} from "zod";
import {db} from "@shared/db";
import {issueQuote,prepareBilling,insertBilledOrder,BillingError} from "../billing";
import {storage} from "../storage";
import {requireUser,type AuthenticatedUserRequest} from "../userAuth";
import {gatewayConfig,startGatewaySession,reconcileGatewayOrder} from "../services/orderGateway";
import {transaction,workerSubjects,type Runtime} from "./store";
import {enqueue} from "./session";
import {digest,openWindow} from "./protocol";
import {unseal} from "./seal";
import {configSchema,validCart,type Session,type Reply} from "./journey";
import {catalog} from "./catalog";
import {limiter} from "./routes";
import {CheckoutConflict,checkSession,checkoutBody,methods,notice,notificationStage,ownedLink,assertReview} from "./checkoutPolicy";

function checkoutUrl(rt:Runtime){
  if(rt.env==="local")return "http://127.0.0.1:5002/direct/checkout";
  const cfg=gatewayConfig();
  if(cfg.mode!=="cashfree_sandbox"||!cfg.returnOrigin)throw denied();
  return new URL("/direct/checkout",cfg.returnOrigin).href;
}
export async function offer(client:PoolClient,rt:Runtime,c:string,v:string,version:number,s:Session,reply:Reply){
  const token=randomBytes(32).toString("hex");
  const result=await client.query(`INSERT INTO wa_checkouts(connection_id,conversation_id,cart_revision,session_version,capability_hash,expires_at)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(conversation_id,cart_revision) DO UPDATE SET
    capability_hash=excluded.capability_hash,session_version=excluded.session_version,expires_at=excluded.expires_at,
    review_id=NULL,customer_id=NULL WHERE wa_checkouts.order_id IS NULL RETURNING id`,
    [c,v,s.rev,version,digest(rt.key,"checkout:"+token),new Date(Math.min(s.until,s.quote!.expires))]);
  if(result.rowCount){
    const link="\nSecure checkout · "+checkoutUrl(rt)+"#"+token;
    reply.body=reply.body.slice(0,1024-link.length)+link;
  }
}
const base=z.object({token:z.string().regex(/^[0-9a-f]{64}$/)});
const bodySchema=z.discriminatedUnion("action",[
  base.extend({action:z.literal("review")}).strict(),
  base.extend({action:z.literal("confirm"),review:z.string().length(64),amount:z.number().int().positive(),
    method:z.literal("online"),addressConfirmed:z.literal(true),updates:z.literal(true)}).strict(),
  z.object({action:z.enum(["pay","track"]),reference:z.string().uuid()}).strict()
]);
function mode(){try{return gatewayConfig().mode;}catch{return undefined;}}
const denied=()=>new CheckoutConflict("UNAVAILABLE",404);
export function installCheckout(app:Express,rt:Runtime){
 app.post("/api/direct/checkout",limiter(45),requireUser(),async(req:AuthenticatedUserRequest,res)=>{
  res.set("Cache-Control","private, no-store");
  try{
    if(!rt.checkout||!rt.allowed())throw denied();
    const local=rt.verification?rt:undefined;
    const paymentMode=local?"mock":mode();
    if(local)await (await import("./localVerification")).assertFixtures(rt,rt.verification!);
    const auth=req.authenticatedUser!;
    const user=await storage.getUser(auth.userId);
    if(!user||user.phone!==auth.phone||!auth.phoneVerified)throw denied();
    const input=bodySchema.parse(req.body);
    if("reference" in input){
      const {rows:[ref]}=await rt.pool.query(`SELECT w.order_id,c.chef_id,c.provider,c.id AS cid,c.business_account_id,c.phone_number_id,v.sender_key,
       ${rt.hybridSchema?"(SELECT state FROM hybrid_delivery_executions WHERE order_id=w.order_id)":"NULL"} AS delivery,
       (SELECT state FROM order_gateway_refunds WHERE order_id=w.order_id AND state IN ('success','created','pending')
        ORDER BY (state='success') LIMIT 1) AS refund FROM wa_checkouts w
       JOIN wa_connections c ON c.id=w.connection_id JOIN wa_settings g USING(environment)
       JOIN wa_conversations v ON v.id=w.conversation_id AND v.connection_id=w.connection_id
       WHERE w.id=$1 AND w.consent_at>now()-interval '24 hours' AND w.customer_id=$2 AND c.environment=$3 AND c.status='active' AND g.enabled`,[input.reference,user.id,rt.env]);
      if(!ref?.order_id || ref.provider!==(rt.pilot?"meta_qa":"mock"))throw denied();
      if(rt.pilot && (!rt.pilot.matches(ref.cid,ref.chef_id,ref.business_account_id,ref.phone_number_id) ||
        !rt.pilot.owns(ref.cid,ref.sender_key,user.phone)))throw denied();
      if(local)await (await import('./localVerification')).localOperation(rt,ref.order_id);
      const order=await storage.getOrderById(ref.order_id);
      if(!order||!ownedLink(user.id,user.id,ref.chef_id,order)||
        (order.billingSnapshot as any)?.orderSource!=="WHATSAPP")throw denied();
      if(input.action==="pay"){
        if(!paymentMode)throw new CheckoutConflict("GATEWAY_DISABLED");
        const current=await reconcileGatewayOrder(order,local);
        if(!["created","pending","failed","abandoned"].includes(current.state))return res.json({state:current.state});
        return res.json(await startGatewaySession(order,local));
      }
      const result=paymentMode?await reconcileGatewayOrder(order,local):undefined;
      return res.json({progress:notice(order.status,order.paymentStatus,result?.state,ref.refund,ref.delivery,(order.billingSnapshot as any).directLocale),reference:input.reference,orderId:order.id,mode:paymentMode,localMock:!!local,status:order.status,payment:result?.state??order.paymentStatus,
        amount:(order.billingSnapshot as any).bill.payablePaise,expiresAt:order.expiresAt});
    }
    const hash=digest(rt.key,"checkout:"+input.token);
    const response=await db.transaction(async tx=>{
      const [w]=(await tx.execute(sql`SELECT w.*,v.sender_key,v.version,v.sealed_session,v.journey_revision,v.last_inbound_at,
        c.chef_id,c.business_account_id,c.phone_number_id,c.journey_config,c.journey_revision AS config_rev
        FROM wa_checkouts w JOIN wa_conversations v ON (w.connection_id,w.conversation_id)=(v.connection_id,v.id)
        JOIN wa_connections c ON c.id=w.connection_id JOIN wa_settings g USING(environment)
        JOIN chefs h ON c.chef_id=h.id
        WHERE w.capability_hash=${hash} AND c.environment=${rt.env} AND g.enabled AND c.status='active'
        AND c.provider=${rt.pilot?"meta_qa":"mock"} AND h.is_verified AND h.is_active AND (${!!rt.pilot} OR h.id LIKE 'RH-DIRECT-TEST-%')
        AND EXISTS(SELECT 1 FROM partner_users WHERE chef_id=h.id)
        FOR UPDATE OF v,w FOR SHARE OF c,g,h`)).rows as any[];
      if(!w||!ownedLink(user.id,w.customer_id,w.chef_id))throw denied();
      if(rt.pilot && (!rt.pilot.matches(w.connection_id,w.chef_id,w.business_account_id,w.phone_number_id) ||
        !rt.pilot.owns(w.connection_id,w.sender_key,user.phone)))throw denied();
      if(rt.verification && !(await import("./localProfile")).matchBinding(rt.verification,rt.key,w.connection_id,w.chef_id,w.sender_key,user.id,user.phone))throw denied();
      if(w.order_id)return {reference:w.id};
      if(!w.sealed_session||w.journey_revision!==w.config_rev||!openWindow(new Date(w.last_inbound_at))||
        Date.parse(w.expires_at)<=Date.now())throw new CheckoutConflict("REVIEW_AGAIN");
      const s=unseal<Session>(rt.key,w.connection_id+":"+w.conversation_id,w.sealed_session);
      const {quote}=checkSession(s,w.version,w.cart_revision,w.session_version);
      const config=configSchema.parse(w.journey_config);
      if(rt.commerce){
        const [prefs]=(await tx.execute(sql`SELECT preferences FROM wa_commerce_profiles WHERE connection_id=${w.connection_id}`)).rows as any[];
        if(!(await import("./schedule")).schedule(config,prefs?.preferences).ordering)throw new CheckoutConflict("CART_CHANGED");
      }
      const ctx=await catalog(w.chef_id,config,hash,w.conversation_id);
      if(rt.verification && s.cart.some(l=>l.id!==w.chef_id+"-P2"||l.variantId!==w.chef_id+"-V2"))throw denied();
      if(!config.ordering||!ctx.open||!validCart(s.cart,ctx)||ctx.catalog.some(i=>s.cart.some(l=>l.id===i.id)&&/roti/i.test(i.category)))throw new CheckoutConflict("CART_CHANGED");
      const body=checkoutBody(s,w.chef_id,user.phone,user.name);
      const proof=(id:string)=>digest(rt.key,JSON.stringify([w.id,user.id,id,w.session_version]));
      if(input.action==="review"){
        const q=await issueQuote(body,user.id);
        await tx.execute(sql`UPDATE wa_checkouts SET customer_id=${user.id},review_id=${q.quoteId} WHERE id=${w.id}`);
        return {review:proof(q.quoteId),hotel:config.name,address:body.address,bill:q.bill,original:q.originalSubtotalPaise,savings:q.productSavingsPaise,
          lines:q.items.map(i=>({name:i.name,size:i.variantName,quantity:i.quantity,total:i.lineTotalPaise})),
          changed:JSON.stringify(q.bill)!==JSON.stringify(quote.bill),expiresAt:w.expires_at,
          methods:methods(paymentMode,q.bill.payablePaise)};
      }
      if(!w.review_id||w.customer_id!==user.id)throw denied();
      const reviewed=await prepareBilling({headers:req.headers,body:{...body,quoteId:w.review_id},get:()=>"direct:"+w.id});
      if(reviewed.existing||!reviewed.quote||!reviewed.values)throw new CheckoutConflict("REVIEW_AGAIN");
      const amount=reviewed.quote.bill.payablePaise;
      assertReview(proof(w.review_id),input.review,amount,input.amount);
      if(!methods(paymentMode,amount).includes(input.method))throw new CheckoutConflict("METHOD_DISABLED");
      const payout=await storage.calculateDeliveryPartnerPayout(reviewed.quote.distance.billingDistanceKm,body.addressPincode);
      const {customerLatitude,customerLongitude,locationConfirmed,...details}=body;
      const items=await Promise.all(reviewed.quote.items.map(async (item:{id:string})=>{
        const product=await storage.getProductById(item.id,true);
        if(!product||product.chefId!==w.chef_id)throw new CheckoutConflict("CART_CHANGED");
        return {...item,hotelPrice:product.hotelPrice||0};
      }));
      const saved=await insertBilledOrder({...details,...reviewed.values,items,userId:user.id,id:randomUUID(),
        paymentSource:paymentMode,expectedPayerPhone:user.phone,expiresAt:new Date(Date.now()+30*60000),
        status:"pending",paymentStatus:"pending",chefName:config.name,deliveryPartnerPayout:payout,
        billingSnapshot:{...reviewed.values.billingSnapshot,orderSource:"WHATSAPP",directReference:w.id,
          directLocale:s.lang,verificationRun:rt.verification?.run,paymentMethod:input.method}},tx,false,async()=>{
            if(Date.now()>=Date.parse(w.expires_at)||!rt.allowed())throw new CheckoutConflict("REVIEW_AGAIN");
          });
      if(saved.userId!==user.id||saved.chefId!==w.chef_id||saved.billingQuoteId!==w.review_id)throw denied();
      await tx.execute(sql`UPDATE wa_checkouts SET order_id=${saved.id},consent_at=now() WHERE id=${w.id}`);
      await tx.execute(sql`UPDATE wa_conversations SET sealed_session=NULL,cart_units=0,version=version+1,
        journey_state='ORDER_PLACED',quote_ref=NULL,quote_until=NULL WHERE id=${w.conversation_id}`);
      return {reference:w.id};
    });
    return res.json(response);
  }catch(e){
    if(e instanceof z.ZodError)return res.status(400).json({code:"INVALID_REQUEST"});
    if(e instanceof CheckoutConflict)return res.status(e.status).json({code:e.code});
    if(e instanceof BillingError)return res.status(e.status).json({code:e.code});
    return res.status(503).json({code:"CHECK_STATUS"});
  }
 });
}

// Observe committed outcomes only. Delivery attempts and retries belong to the P1 outbox.
export async function projectNotice(rt:Runtime){
 await transaction(rt.pool,async client=>{
   const {rows:[w]}=await client.query(`SELECT w.*,v.version,v.last_inbound_at,v.journey_state,
     c.journey_revision,g.revision,o.status,o.payment_status,o.billing_snapshot->>'directLocale' AS locale,
     ${rt.hybridSchema?"(SELECT state FROM hybrid_delivery_executions WHERE order_id=w.order_id)":"NULL"} AS delivery,
     a.last_payment_state,(SELECT r.state FROM order_gateway_refunds r WHERE r.order_id=o.id
       ORDER BY CASE WHEN r.state IN ('created','pending') THEN 0 WHEN r.state='success' THEN 1 ELSE 2 END LIMIT 1) AS refund
     FROM wa_checkouts w JOIN wa_conversations v ON v.id=w.conversation_id
     JOIN wa_connections c ON c.id=w.connection_id JOIN wa_settings g USING(environment)
     JOIN orders o ON o.id=w.order_id AND o.user_id=w.customer_id AND o.chef_id=c.chef_id
     LEFT JOIN order_gateway_attempts a ON a.order_id=o.id
     WHERE g.enabled AND c.provider='${rt.pilot?"meta_qa":"mock"}' AND c.status='active' AND c.environment=$1 AND w.consent_at IS NOT NULL AND o.billing_snapshot->>'orderSource'='WHATSAPP'
       AND ($2::text[] IS NULL OR v.connection_id::text||':'||v.sender_key=ANY($2))
       AND v.state='OPEN' AND v.journey_state<>'HUMAN_HANDOVER'
       ${rt.commerce?"AND NOT EXISTS(SELECT 1 FROM wa_commerce_profiles p WHERE p.connection_id=c.id AND p.preferences->>'notifications'='false')":""}
       AND w.consent_at>now()-interval '24 hours' AND (w.checked_at IS NULL OR w.checked_at<now()-interval '5 seconds')
     ORDER BY w.checked_at NULLS FIRST LIMIT 1 FOR UPDATE OF v,w SKIP LOCKED`,[rt.env,workerSubjects(rt)]);
   if(!w)return;
   const message=notice(w.status,w.payment_status,w.last_payment_state,w.refund,w.delivery,w.locale);
   if(message!==w.last_notice && openWindow(w.last_inbound_at)){
     await enqueue(client,rt,w.connection_id,w.conversation_id,w.version,w.journey_revision,w.revision,randomUUID(),
       {notification:rt.pilot?{stage:notificationStage(w.status,w.payment_status,w.last_payment_state,w.refund,w.delivery),locale:w.locale}:undefined,body:message+" · "+checkoutUrl(rt)+"#track="+w.id,label:"",choices:[]},"order",":"+randomUUID());
   }
   await client.query("UPDATE wa_checkouts SET checked_at=now(),last_notice=$2 WHERE id=$1",[w.id,message]);
 });
}
