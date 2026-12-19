import express from "express";
import {randomBytes, randomUUID, createHmac} from "node:crypto";
import {once} from "node:events";
import {buildBill,paise} from "../../shared/billing";
import {initialHybridDeliveryState,transitionHybridDelivery,hybridDeliveryReconciliation,
 type HybridDeliveryActor,type HybridDeliveryCommand,type HybridExecutionSnapshot} from "../../shared/hybridDeliveryExecution";
import {nextDraftState,onboardingRequirements} from "../businessOnboardingPolicy";
import {gatewayProvider,verifyGatewaySignature} from "../services/gatewayProvider";
import {advance,validCart,type Session,type Context} from "./journey";
import {checkSession,checkoutBody,methods,assertReview,notice,ownedLink} from "./checkoutPolicy";
import {digest, type Event} from "./protocol";
import {MetaCloud,MockProvider} from "./provider";
import {issueWhatsAppChallenge,matchesWhatsAppProof} from "../services/customerOtp";
import {estimate,month,plan} from "./meter";
import type {installWebhook} from "./routes";
import type {Runtime} from "./store";

function ensure(value:unknown):asserts value {if(!value)throw Error("QA assertion failed");}
const name="Direct QA Test Hotel A";
// This transport has no network implementation, login route, identity lookup or token issuer.
async function verifyMockOtp(){
 const recipient="9000000001";
 let delivered="";
 const sink=new MetaCloud("v25.0",async()=>"fixture",async(_url,request)=>{
   const {to,template}=JSON.parse(String(request?.body));
   ensure(to==="91"+recipient && template.name==="rotihai_login_otp");
   const [body,button]=template.components;
   delivered=body.parameters[0].text;
   ensure(/^\d{6}$/.test(delivered) && button.parameters[0].text===delivered);
   return Response.json({messages:[{id:"mock."+randomUUID()}]});
 });
 const challenge=await issueWhatsAppChallenge(recipient,"123456",sink);
 const wrong=delivered==="000000"?"000001":"000000";
 ensure(!matchesWhatsAppProof(recipient,wrong,challenge));
 ensure(!matchesWhatsAppProof("9000000002",delivered,challenge));
 ensure(matchesWhatsAppProof(recipient,delivered,challenge));
}
export function mockScope(rt:Runtime) {
 return rt.env==="qa" && !rt.pilot && !rt.verification && rt.allowed();
}
// Only the existing named synthetic case is eligible. Never mutate the onboarding case or grant access.
export async function fixtureHotel(rt:Runtime){
 ensure(mockScope(rt));
 const {rows}=await rt.pool.query(`SELECT h.id,c.requirements FROM business_onboarding_cases c
 JOIN chefs h ON h.id=c.chef_id JOIN partner_users p ON p.chef_id=h.id
 JOIN wa_settings s ON s.environment='qa'
 WHERE h.name=$1 AND p.username='directqatesta' AND p.email='directqatesta@example.invalid'
 AND c.id='f4a82aa6-1874-4c0a-b05f-e8270db04c9f' AND c.state='draft'
 AND NOT h.is_active AND s.enabled AND s.heartbeat>now()-interval '90 seconds'`,[name]);
 ensure(rows.length===1);
 return rows[0] as {id:string;requirements:string[]};
}

// Each run has private sender, order, gateway, webhook listener and settlement state.
// No caller-selected payloads, destinations, secrets, fees or operational approvals.
export async function simulate(fixture:{id:string;requirements:string[]},install:typeof installWebhook,allowed:()=>boolean){
 const run=randomUUID(), secret=()=>randomBytes(32).toString("hex"),sign=secret(),verify=secret();
 const requirements=onboardingRequirements({kind:"partner",subjectId:fixture.id});
 ensure(fixture.id && requirements.length===fixture.requirements.length && requirements.every(k=>fixture.requirements.includes(k)));
 // Mock evidence only. No writes to the readiness passport or agreement acceptances.
 const evidence=new Map(Object.entries({
   legal_identity:"sample partner",verified_mobile:"synthetic subject",bank_beneficiary:"mock beneficiary",
   agreement:"QA only",business_profile:name,tax_profile:"mock tax profile",confirmed_kitchen:"400070",
   fssai_standing:"sample only",permissions_review:"simulated",food_safety:"simulated",
   menu_readiness:"meal/full",delivery_configuration:"platform"
 }));
 ensure(requirements.every(k=>evidence.get(k)));
 const submitted=nextDraftState("draft","submit");
 ensure(submitted && nextDraftState(submitted,"start_review")==="under_review");
 const hotel="RH-DIRECT-TEST-"+run,phone="test-"+run,sender="test-"+randomUUID(),account="test-"+randomUUID();
 const customer=digest(sign,fixture.id+":"+sender);
 const inbound=new Set<string>(),trace:string[]=[];
 trace.push("mock_draft_submitted","mock_review_"+requirements.length+"_requirements","mock_hotel_connected");
 const provider=new MockProvider();
 const ctx:Context={
   config:{name,welcome:"QA only",minutes:30,support:true,languages:["en"],ordering:true},
   binding:run,now:Date.now(),chef:hotel,open:true,
   catalog:[{id:"meal",variantId:"full",chef:hotel,name:"Test thali",category:"Meals",description:"QA only",size:"Full",price:12000,stock:4}],
   quote:async(items,fields)=>{
    ensure(fields[5]==="400070" && validCart(items,ctx) && items.length===1);
    const original=items[0].quantity*ctx.catalog[0].price;
    return {original,savings:0,lines:["Test thali × "+items[0].quantity],ref:randomUUID(),version:"qa",expires:Date.now()+300000,
      bill:buildBill(original,3000,500,0,0)};
   }
 };
 let session:Session|undefined,replies=0;
 const app=express();
 const persist=async(events:Event[])=>{
   ensure(events.length===1);
   const e=events[0];
   ensure(e.phone===phone&&e.account===account&&e.sender===sender&&e.input);
   if(inbound.has(e.message))return 0;
   ctx.binding=digest(sign,e.message);
   const step=await advance(session,e.input,+e.at,ctx);
   ensure(step.reply&&!step.session.error);
   const sent=await provider.send({phoneId:phone,recipient:"subject:"+customer,body:step.reply.body,reply:step.reply,intent:e.message});
   ensure(sent.kind==="sent");replies++;
   session=step.session;inbound.add(e.message);trace.push(session.state);
   return 1;
 };
 install(app,{sign,verify},allowed,persist);
 const server=app.listen(0,"127.0.0.1");
 try{
   await once(server,"listening");
   const a=server.address();ensure(a&&typeof a!=="string");
   const url="http://127.0.0.1:"+a.port+"/api/webhooks/whatsapp";
   const options={redirect:"error" as const,signal:AbortSignal.timeout(10000)};
   const challenge=await fetch(url+"?hub.mode=subscribe&hub.challenge=12345&hub.verify_token="+verify,options);
   ensure(challenge.ok&&await challenge.text()==="12345");
   const send=async(payload:object,replay=false)=>{
    const message={id:randomUUID(),from:sender,timestamp:String(Math.floor(Date.now()/1000)),...payload};
    const body=JSON.stringify({object:"whatsapp_business_account",entry:[{id:account,changes:[{field:"messages",value:{metadata:{phone_number_id:phone},messages:[message]}}]}]});
    const post=async(signature:string)=>{
     const res=await fetch(url,{...options,method:"POST",body,headers:{"Content-Type":"application/json","X-Hub-Signature-256":signature}});
     await res.text();return res.status;
    };
    const signature="sha256="+digest(sign,body);
    const count=inbound.size;
    if(replay)ensure(await post("invalid")===401);
    ensure(await post(signature)===200);
    if(replay)ensure(await post(signature)===200);
    ensure(inbound.size===count+1);
   };
   const text=(body:string)=>send({type:"text",text:{body}},body==="Hi");
   const tap=(op:string)=>{
     const id=Object.entries(session?.buttons??{}).find(([,b])=>b.op===op)?.[0];ensure(id);
     return send({type:"interactive",interactive:{type:"button_reply",button_reply:{id}}});
   };
   await text("Hi");
   if(session?.state==="LANGUAGE_SELECTION")await tap("language");
   for(const op of ["browse","category","product","size"])await tap(op);
   await text("2");await tap("address");await tap("add");
   await text("10|Demo|Road|Kurla West|Mumbai|400070|Park");
   await send({type:"location",location:{latitude:19.0686,longitude:72.8766}});
   await tap("confirm");await tap("accept");
 } finally {server.close();server.closeAllConnections();}
 ensure(session&&allowed()&&replies===inbound.size);
 const {quote}=checkSession(session,inbound.size,session.rev,inbound.size);
 const order=checkoutBody(session,hotel,"9000000000","QA Customer");
 const amount=quote.bill.payablePaise;
 ensure(order.items.length===1&&order.items[0].quantity===2&&methods("mock",amount).includes("online"));
 const orderId="test-"+randomUUID(),paymentKey=secret();
 ensure(ownedLink(customer,digest(sign,fixture.id+":"+sender),hotel,{userId:customer,chefId:order.chefId}));
 assertReview(quote.ref,session.quote?.ref,amount,27500);
 const gateway=gatewayProvider({mode:"mock",secret:paymentKey},async()=>{throw Error("External gateway prohibited");});
 const intent=await gateway.create({merchantId:orderId,requestKey:randomUUID(),orderId,amountPaise:amount,phone:order.phone,expiresAt:new Date(quote.expires)});
 ensure(intent.order_id===orderId&&intent.order_amount===amount/100);
 const raw=Buffer.from(JSON.stringify({orderId: intent.order_id,amount:intent.order_amount,status:"SUCCESS"}));
 const timestamp=String(Date.now()),mac=createHmac("sha256",paymentKey).update(timestamp).update(raw).digest("base64");
 ensure(verifyGatewaySignature(raw,timestamp,mac,paymentKey)&&!verifyGatewaySignature(Buffer.from("{}"),timestamp,mac,paymentKey));
 const receipts=new Set<string>();
 const receive=(body:Buffer,signature:string)=>{
    if(!verifyGatewaySignature(body,timestamp,signature,paymentKey))return false;
    const payment=JSON.parse(body.toString("utf8"));
    if(payment.status!=="SUCCESS"||payment.orderId!==orderId||paise(payment.amount)!==amount||receipts.has(orderId))return false;
    receipts.add(orderId);return true;
 };
 ensure(!receive(Buffer.from("{}"),mac)&&receive(raw,mac)&&!receive(raw,mac)&&receipts.size===1);
 trace.push("mock_payment_verified","duplicate_receipt_ignored");
 const snapshot:HybridExecutionSnapshot={version:1,chefId:hotel,quoteId:quote.ref,mode:"hybrid",pincode:order.addressPincode,
 customerFeePaise:quote.bill.deliveryFeePaise,customerPayablePaise:amount,hotelSubtotalPaise:quote.original,
 hotelMinimumPaise:20000,hotelCompensationPaise:2500,confirmationTimeoutMinutes:5,
 platformFallback:{riderPayoutPaise:2200,maxShortfallPaise:0,payoutCeilingPaise:2200,sponsor:null},
 agreements:{},hotelBasis:null,customerRate:null,riderRate:null};
 const partner={role:"partner",id:"test-partner",chefId:hotel} as const, rider={role:"rider",id:"test-rider"} as const,admin={role:"admin",id:"test-admin"} as const;
 let state=initialHybridDeliveryState(),revision=0;
 function step(actor:HybridDeliveryActor,command:HybridDeliveryCommand){
  ensure(allowed());
  state=transitionHybridDelivery(snapshot,state,{actor,command,now:new Date(),revision:++revision}).state;
  trace.push(command.type);
 }
 step(partner,{type:"accept_food",route:"platform"});
 step(rider,{type:"claim"});step(rider,{type:"accept_rider",assignmentRevision:2});
 step(partner,{type:"ready"});step(rider,{type:"pickup",assignmentRevision:2});step(rider,{type:"deliver",assignmentRevision:2});
 ensure(state.route==="completed");
 const sent=await provider.send({phoneId:phone,recipient:"subject:"+customer,body:notice("delivered","paid"),intent:orderId});
 ensure(sent.kind==="sent");
 const due=hybridDeliveryReconciliation(snapshot,state);
 ensure(due.vendorOutstandingPaise!==null&&due.riderOutstandingPaise===2200);
 step(admin,{type:"record_vendor_paid",reference:orderId+"-hotel",foodPaise:due.vendorOutstandingPaise,deliveryPaise:0});
 step(admin,{type:"record_paid",reference:orderId+"-rider"});
 const final=hybridDeliveryReconciliation(snapshot,state);
 ensure(final.settlementStatus==="settled"&&!final.vendorOutstandingPaise&&!final.riderOutstandingPaise&&final.vendorPaidPaise===24000&&final.riderPaidPaise===2200);
 ensure(allowed());
 await verifyMockOtp();
 const period=month();
 const terms=plan.parse({name:"QA mock",effective:period,frequency:"monthly",status:"simulation",
   allowance:0,trialDays:0,base:1000,perOrder:125,perMessage:0,overage:"charge",features:["ordering"]});
 const fees=estimate(terms,period,{completed:1,out:replies+1},{payment:1125});
 ensure(fees.total===1125 && fees.state==="balanced" && fees.outstanding===0);
 return {orderId,checks:requirements.length,inbound:inbound.size,replies:replies+1,amount,hotel:final.vendorPaidPaise,rider:final.riderPaidPaise,status:final.settlementStatus,trace,
   mockOtpVerified:true,previewPaise:fees.total};
}
