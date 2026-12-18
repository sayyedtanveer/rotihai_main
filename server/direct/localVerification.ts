import type {Express,RequestHandler} from "express";
import {attest,matchBinding,readRun,localRequest,type LocalRun} from "./localProfile";
import {verifyGatewaySignature} from "../services/gatewayProvider";
import {applyGatewayWebhook,requestGatewayRefund} from "../services/orderGateway";
import type {Runtime} from "./store";
import {limiter} from "./routes";

export async function assertFixtures(rt:Runtime,run:LocalRun){
 if(rt.env!=="local"||!rt.allowed()||!rt.checkout||run.until<=Date.now())throw Error("Local run disabled");
 await attest(rt.pool,run);
 for(const f of run.fixtures){
  const result=await rt.pool.query(`SELECT 1 FROM wa_connections c JOIN partner_users p ON p.chef_id=c.chef_id
   JOIN chefs h ON h.id=c.chef_id JOIN users u ON u.id=$4
   WHERE c.environment='local' AND c.provider='mock' AND c.status='active' AND c.id=$1 AND c.chef_id=$2
   AND h.name=h.id AND h.is_verified AND h.is_active AND p.id=$3 AND p.username=p.id
   AND u.name=u.id AND u.phone=$5 AND NOT EXISTS(SELECT 1 FROM users WHERE phone=$5 AND id<>u.id)`,
   [f.connection,f.chef,f.partner,f.customer,f.phone]);
  if(result.rowCount!==1)throw Error("Missing local test identities");
 }
}
export async function localOperation(rt:Runtime,orderId:string){
 const run=rt.verification;
 if(!run||readRun()?.run!==run.run)throw Error("Missing attestation");
 await assertFixtures(rt,run);
 const {rows:[o]}=await rt.pool.query(`SELECT w.connection_id,v.sender_key,u.phone,o.chef_id,o.user_id
  FROM wa_checkouts w JOIN orders o ON o.id=w.order_id AND o.user_id=w.customer_id AND o.billing_quote_id=w.review_id
  JOIN users u ON u.id=o.user_id JOIN wa_conversations v ON (v.connection_id,v.id)=(w.connection_id,w.conversation_id)
  JOIN wa_connections c ON c.id=w.connection_id AND c.chef_id=o.chef_id JOIN wa_settings g USING(environment)
  WHERE o.id=$1 AND g.enabled AND o.payment_source='mock' AND o.billing_snapshot->>'orderSource'='WHATSAPP'
   AND o.billing_snapshot->>'directReference'=w.id::text AND o.billing_snapshot->>'verificationRun'=$2
   AND w.consent_at IS NOT NULL`,[orderId,run.run]);
 if(!o||!matchBinding(run,rt.key,o.connection_id,o.chef_id,o.sender_key,o.user_id,o.phone))throw Error("Out of scope");
 return {mode:"mock" as const,secret:run.secret};
}
export function installVerification(app:Express,rt:Runtime,admin:RequestHandler){
 const run=rt.verification!;
 const root="/api/direct/local-payments";
 app.post(root+"/webhook",limiter(60),async(req,res)=>{
  try{
   const stamp=req.get("x-webhook-timestamp")??"";
   if(!localRequest(req)||!Buffer.isBuffer(req.rawBody)||Math.abs(Date.now()-Number(stamp))>300000||
     !verifyGatewaySignature(req.rawBody,stamp,req.get("x-webhook-signature")??"",run.secret))return res.sendStatus(401);
   const event=req.body;
   if(event?.type==="REFUND_STATUS_WEBHOOK"){
    const refund=event.data?.refund;
    if(!refund||!["PENDING","SUCCESS","FAILED"].includes(refund.refund_status)||
      !String(refund.cf_refund_id??"").startsWith("test_"+run.run+"_"))return res.sendStatus(400);
    const {rows:[attempt]}=await rt.pool.query(`SELECT r.order_id FROM order_gateway_refunds r
      JOIN order_gateway_attempts a ON a.order_id=r.order_id
      WHERE r.refund_id::text=$1 AND a.provider='mock' AND a.merchant_order_id=$2
      AND (r.provider_refund_id IS NULL OR r.provider_refund_id=$3)`,
      [refund.refund_id,refund.order_id,refund.cf_refund_id]);
    if(!attempt)return res.sendStatus(404);
    await applyGatewayWebhook(await localOperation(rt,attempt.order_id),event);
    return res.sendStatus(200);
   }
   const merchant=event?.data?.order?.order_id;
   if(!["PAYMENT_SUCCESS_WEBHOOK","PAYMENT_USER_DROPPED_WEBHOOK","PAYMENT_FAILED_WEBHOOK"].includes(event?.type)||
      !/^rh_[a-f0-9-]{36}$/.test(merchant)||event.data.payment?.order_id!==merchant||
      !String(event.data.payment.cf_payment_id??"").startsWith("test_"+run.run+"_"))return res.sendStatus(400);
   const {rows:[a]}=await rt.pool.query("SELECT order_id,provider_order_id FROM order_gateway_attempts WHERE provider='mock' AND merchant_order_id=$1",[merchant]);
   if(!a||!a.provider_order_id||a.provider_order_id!==event.data.order.cf_order_id)return res.sendStatus(404);
   const config=await localOperation(rt,a.order_id);
   await applyGatewayWebhook(config,event);
   return res.sendStatus(200);
  }catch{return res.sendStatus(409);}
 });
 app.post(root+"/refund",limiter(20),admin,async(req,res)=>{
  try{
   if(!localRequest(req))return res.sendStatus(403);
   const {orderId,refundId,amountPaise}=req.body;
   await localOperation(rt,orderId);
   return res.json(await requestGatewayRefund(orderId,refundId,amountPaise,rt));
  }catch{return res.sendStatus(409);}
 });
}
