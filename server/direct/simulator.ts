import {createHmac,randomUUID} from "node:crypto";
import type {Express,RequestHandler} from "express";
import {z} from "zod";
import {localRequest,readRun} from "./localProfile";
import {assertFixtures,localOperation} from "./localVerification";
import {limiter} from "./routes";
import {digest} from "./protocol";
import {unseal} from "./seal";
import type {Reply} from "./journey";
import type {Runtime} from "./store";

const origin="http://127.0.0.1:5002";
const input=z.object({
 hotel:z.enum(["A","B"]), action:z.enum(["start","text","choice","pin","review","confirm","pay","success","failed","track"]),
 session:z.string().uuid().optional(),value:z.string().trim().min(1).max(500).optional(),consent:z.literal(true).optional()
}).strict();
type Session={id:string;access:string;token?:string;review?:string;amount?:number;reference?:string;order?:string;attempt?:string};
function ensure(ok:unknown):asserts ok{if(!ok)throw Error("Unavailable");}

async function post(path:string,data:unknown,headers:Record<string,string>={}){
 const r=await fetch(origin+path,{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
 headers:{"Content-Type":"application/json","Idempotency-Key":randomUUID(),...headers},body:JSON.stringify(data)});
 ensure(r.ok);
 return r.json().catch(()=>null);
}
export function installSimulator(app:Express,rt:Runtime,admin:RequestHandler){
 const run=rt.verification!;
 const sessions=new Map<string,Session>(),busy=new Set<string>();
 app.post("/api/admin/whatsapp/simulator",admin,limiter(100),async(req,res)=>{
  res.set("Cache-Control","private, no-store");
  if(!localRequest(req)||req.get("origin")!==origin||!req.is("application/json"))return res.sendStatus(403);
  const parsed=input.safeParse(req.body);
  if(!parsed.success)return res.sendStatus(400);
  const {hotel,action,session,value,consent}=parsed.data;
  if(busy.has(hotel))return res.sendStatus(409);
  busy.add(hotel);
  try{
   ensure(readRun()?.run===run.run);
   await assertFixtures(rt,run);
   const f=run.fixtures.find(v=>v.chef==="RH-DIRECT-TEST-HOTEL-"+hotel)!;
   const {rows:[c]}=await rt.pool.query(`SELECT c.* FROM wa_connections c JOIN wa_settings g USING(environment)
    WHERE c.id=$1 AND g.enabled AND c.journey_config->>'ordering'='true'`,[f.connection]);
   ensure(c);
   if(action==="start"){
    const phone=f.phone;
    const challenge=await post("/api/user/otp/send",{phone});
    const verified=await post("/api/user/otp/verify",{phone,challengeId:challenge.challengeId,code:process.env.CUSTOMER_OTP_MOCK_CODE});
    ensure(verified.user.id===f.customer&&verified.accessToken);
    const id=randomUUID();
    sessions.set(hotel,{id,access:verified.accessToken});
    return res.json({session:id,until:run.until});
   }
   const s=sessions.get(hotel);
   ensure(s&&session===s.id);
   if(["text","choice","pin"].includes(action)){
    ensure(!s.reference&&(value||action==="pin"));
    const sender=digest(rt.key,c.id+":"+f.sender);
    const read=async()=> (await rt.pool.query(`SELECT v.id,v.version,v.journey_state,o.intent_key,o.sealed_reply
     FROM wa_conversations v LEFT JOIN wa_outbox o ON o.conversation_id=v.id AND o.reply_revision=v.version
      AND o.state='sent' AND o.intent_key LIKE 'bot:%'
     WHERE v.connection_id=$1 AND v.sender_key=$2 AND v.state='OPEN'`,[c.id,sender])).rows[0];
    const old=await read();
    const msg=action==="pin"?{type:"location",location:{latitude:19.071,longitude:72.881}}:
     action==="choice"?{type:"interactive",interactive:{type:"list_reply",list_reply:{id:value}}}:{type:"text",text:{body:value}};
    const event={object:"whatsapp_business_account",entry:[{id:c.business_account_id,changes:[{field:"messages",
     value:{metadata:{phone_number_id:c.phone_number_id},messages:[{...msg,id:randomUUID(),from:f.sender,timestamp:String(Math.floor(Date.now()/1000))}]}}]}]};
    await post("/api/webhooks/whatsapp",event,{"x-hub-signature-256":"sha256="+createHmac("sha256",process.env.DIRECT_MOCK_SIGNING_SECRET!).update(JSON.stringify(event)).digest("hex")});
    s.token=s.review=undefined;
    for(let i=0;i<65;i++){
     await new Promise(resolve=>setTimeout(resolve,200));
     const v=await read();
     if(!v?.sealed_reply||(old?.id===v.id&&old.version===v.version))continue;
     const reply=unseal<Reply>(rt.key,c.id+":"+v.intent_key,v.sealed_reply);
     const [body,token]=reply.body.split("\nSecure checkout · "+origin+"/direct/checkout#");
     s.token=token;
     return res.json({body,choices:reply.choices,state:v.journey_state,checkout:!!token});
    }
    throw Error();
   }
   const checkout=(data:unknown)=>post("/api/direct/checkout",data,{Authorization:"Bearer "+s.access});
   if(action==="review"){
    ensure(s.token&&!s.reference);
    const r=await checkout({action,token:s.token});
    ensure(r.review&&r.methods.includes("online"));
    s.review=r.review;s.amount=r.bill.payablePaise;
    return res.json({lines:r.lines,address:r.address,bill:r.bill,original:r.original,savings:r.savings,changed:r.changed});
   }
   if(action==="confirm"){
    ensure(s.review&&s.token&&consent&&!s.reference);
    const r=await checkout({action,token:s.token,review:s.review,amount:s.amount,method:"online",addressConfirmed:true,updates:true});
    ensure(r.reference);
    s.reference=r.reference;
    s.token=s.review=undefined;
   }
   ensure(s.reference);
   const track=()=>checkout({action:"track",reference:s.reference});
   if(action==="pay"){
    const status=await track();
    ensure(status.localMock&&status.status==="pending"&&["created","pending","failed","abandoned"].includes(status.payment));
    await localOperation(rt,status.orderId);
    await checkout({action:"pay",reference:s.reference});
    s.order=status.orderId;s.attempt=randomUUID();
   }
   if(action==="success"||action==="failed"){
    ensure(s.order&&s.attempt);
    const config=await localOperation(rt,s.order);
    const status=await track();
    ensure(status.localMock&&status.orderId===s.order&&status.status==="pending"&&["created","pending","failed","abandoned"].includes(status.payment));
    const {rows:[a]}=await rt.pool.query("SELECT * FROM order_gateway_attempts WHERE provider='mock' AND order_id=$1 AND expires_at>now()",[s.order]);
    ensure(a?.provider_order_id&&Number(a.amount_paise)===status.amount);
    const amount=status.amount/100,stamp=String(Date.now()),order_id=a.merchant_order_id;
    const event={type:"PAYMENT_"+action.toUpperCase()+"_WEBHOOK",event_time:new Date().toISOString(),data:{
     order:{order_id,cf_order_id:a.provider_order_id,order_currency:"INR",order_amount:amount},
     payment:{order_id,cf_payment_id:"test_"+run.run+"_"+s.attempt,payment_status:action.toUpperCase(),payment_currency:"INR",payment_amount:amount}}};
    await post("/api/direct/local-payments/webhook",event,{"x-webhook-timestamp":stamp,
     "x-webhook-signature":createHmac("sha256",config.secret).update(stamp).update(JSON.stringify(event)).digest("base64")});
    s.attempt=undefined;
   }
   const result=await track();
   ensure(result.localMock);
   return res.json({order:result.orderId,payment:result.payment,status:result.status,amount:result.amount,canSettle:!!s.attempt});
  }catch{return res.status(409).json({error:"Simulation unavailable"});}
  finally{busy.delete(hotel);}
 });
}
