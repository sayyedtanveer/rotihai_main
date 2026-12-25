import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,createHmac} from "node:crypto";
import {decode,verifyPilotBatch} from "../server/direct/protocol";

const secret=randomBytes(32).toString("hex");
const timestamp=String(Math.floor(Date.now()/1000));
const sender="15550100001";
const routes=["A","B"].map((hotel,i)=>({hotel,account:"123456",phone:String(100000+i),
  active:true,recipients:new Set([sender])}));
const event=(i:number)=>({field:"messages",value:{metadata:{phone_number_id:routes[i].phone},
  messages:[{id:"m"+i,from:sender,timestamp,type:"text",text:{body:"Hi"}}]}});
const pack=(...changes:unknown[])=>Buffer.from(JSON.stringify({object:"whatsapp_business_account",
  entry:[{id:"123456",changes}]}));
const raw=pack(event(0),event(1));
const sign=(b:Buffer)=>"sha256="+createHmac("sha256",secret).update(b).digest("hex");

test("same customer reaches two separate hotels by destination with no selector",()=>{
  assert.deepEqual(verifyPilotBatch(raw,sign(raw),secret,routes).events.map(x=>[x.hotel,x.event.input?.text]),
    [["A","Hi"],["B","Hi"]]);
  assert.throws(()=>decode(raw));
});
test("signature covers original bytes before parsing",()=>{
  assert.throws(()=>verifyPilotBatch(Buffer.concat([raw,Buffer.from(" ")]),sign(raw),secret,routes),/Unverified/);
  assert.throws(()=>verifyPilotBatch(raw,sign(raw),"",routes),/Unverified/);
});
test("deny entire mixed batch on ambiguity, revocation, WABA mismatch or unknown recipient",()=>{
  const [a,b]=routes;
  for(const list of [[a],[a,b,b],[a,{...b,active:false}],[a,{...b,account:"789"}],
    [a,{...b,recipients:new Set<string>()}]]){
    assert.throws(()=>verifyPilotBatch(raw,sign(raw),secret,list),/Unauthorized/);
  }
});
test("button, list, location, image reference and delivery receipts",()=>{
  const value={metadata:event(0).value.metadata,messages:[
    {type:"interactive",interactive:{type:"button_reply",button_reply:{id:"select"}}},
    {type:"interactive",interactive:{type:"list_reply",list_reply:{id:"dish"}}},
    {type:"location",location:{latitude:19,longitude:72}},
    {type:"image",image:{id:"media1"}}
  ].map((v,i)=>({...v,timestamp,id:"msg"+i,from:sender})),
  statuses:["sent","delivered","read","failed"].map(status=>({recipient_id:sender,status,timestamp,id:"out"}))};
  const b=pack({field:"messages",value});
  const {events}=verifyPilotBatch(b,sign(b),secret,routes);
  assert.deepEqual(events.slice(0,4).map(x=>x.event.input),
    [{token:"select"},{token:"dish"},{point:[19,72]},{media:"media1"}]);
  assert.deepEqual(events.slice(4).map(x=>x.event.kind),["sent","delivered","read","failed"]);
});
import express from "express";
import {once} from "node:events";
import {createPilot} from "../server/direct/pilot";
import {installWebhook} from "../server/direct/routes";
import {digest} from "../server/direct/protocol";
import {accept,dispatch} from "../server/direct/store";
import {MetaCloud} from "../server/direct/provider";
import {notificationStage} from "../server/direct/checkoutPolicy";

const cid="10000000-0000-4000-8000-000000000001",mobile="919000000001";
const target={account:"123456",phone:"100000",hotel:"RH-DIRECT-TEST-A",connection:cid,
  tokenRef:"DIRECT_META_ACCESS_A",recipients:[mobile],templates:[
    {name:"ready_en",stage:"paid",locale:"en",language:"en",status:"approved",id:"456789"},
    {name:"pending_hi",stage:"pending",locale:"hi",language:"hi",status:"pending"}]};
function setup(){
  const env:NodeJS.ProcessEnv={ROTIHAI_HOSTED_QA:"true",RENDER_GIT_BRANCH:"qa",DIRECT_META_QA:"true",
    DIRECT_META_VERSION:"v25.0",DIRECT_META_ROUTES:JSON.stringify([target]),DIRECT_META_ACCESS_A:secret};
  const calls:any[]=[];
  const transport:typeof fetch=async(url,init)=>{
    calls.push({url,init});
    return Response.json({messages:[{id:"sent1"}],id:target.phone});
  };
  const pilot=createPilot(env,secret,transport,p=>p===mobile);
  return {env,calls,transport,pilot};
}
test("QA only, dual allowlists, exact hotel/subject and revocation",()=>{
  const {env,transport,pilot}=setup();
  for(const diff of [{RENDER_GIT_BRANCH:"main"},{DIRECT_META_QA:"false"},{DIRECT_META_VERSION:"v1.0"}])
    assert.throws(()=>createPilot({...env,...diff},secret,transport,()=>true));
  assert.throws(()=>createPilot(env,secret,transport,()=>false));
  const hash=digest(secret,cid+":"+mobile);
  assert.ok(pilot.owns(cid,hash,mobile.slice(2)));
  assert.ok(!pilot.owns(cid,hash,"9000000002"));
  assert.equal(pilot.recipient("wrong",hash),undefined);
  assert.ok(!pilot.matches(cid,"other",target.account,target.phone));
  env.DIRECT_META_QA="false";
  assert.equal(pilot.recipient(cid,hash),undefined);
});
test("no live default, access rotation, static approved template and health",async()=>{
  const {env,pilot,calls}=setup();
  const msg={phoneId:target.phone,recipient:mobile,body:"test",intent:"order"};
  assert.equal(await pilot.health(cid),"disabled");
  assert.equal((await pilot.provider.send(msg)).kind,"permanent");
  assert.equal(calls.length,0);
  env.DIRECT_META_SEND="true";
  const template=pilot.approvedTemplate(cid,"paid","en");
  assert.equal(pilot.approvedTemplate(cid,"pending","hi"),undefined);
  assert.equal(pilot.approvedTemplate(cid,"paid","hi"),undefined);
  assert.equal((await pilot.provider.send({...msg,template})).kind,"sent");
  assert.equal(JSON.parse(calls[0].init.body).template.name,"ready_en");
  env.DIRECT_META_ACCESS_A=randomBytes(32).toString("hex");
  env.DIRECT_META_HEALTH="true";
  assert.equal(await pilot.health(cid),"reachable");
  assert.ok(calls[0].init.headers.Authorization!==calls[1].init.headers.Authorization);
  delete env.DIRECT_META_ACCESS_A;
  assert.equal((await pilot.provider.send(msg)).kind,"permanent");
  assert.equal(calls.length,2);
});
test("provider rejections distinguish throttling from invalid token and ambiguous outcomes",async()=>{
  for(const [code,status,result] of [[130429,400,"transient"],[131056,400,"transient"],[190,401,"permanent"],[0,503,"uncertain"]] as const){
    const cloud=new MetaCloud("v25.0",async()=>secret,async()=>Response.json({error:{code}},{status}));
    assert.equal((await cloud.send({phoneId:target.phone,recipient:mobile,body:"hi",intent:"x"})).kind,result);
  }
  assert.equal(notificationStage("delivered","confirmed"),"delivered");
  assert.equal(notificationStage("rejected","refunded",undefined,"success"),"refunded");
});
test("HTTP challenge, raw signature, allowlisted intake, durable acknowledgement and mock Graph outbox",async()=>{
  const {env,pilot,calls}=setup();
  const app=express();
  const inserted:any[]=[],updated:any[]=[];
  const result=(...rows:any[])=>({rows,rowCount:rows.length});
  const sender_key=digest(secret,cid+":"+mobile);
  const db={release(){},async query(sql:string,args:any[]){
    if(sql.startsWith("SELECT c.id,"))return result({id:cid,chef_id:target.hotel});
    if(sql.startsWith("INSERT INTO wa_inbox")){inserted.push(args);return result({});}
    if(sql.startsWith("SELECT o.*"))return result({id:1,message_id:2,connection_id:cid,sender_key,
      settings_revision:1,session_state:"OPEN",last_inbound_at:new Date(),attempts:0,intent_key:"welcome:1"});
    if(sql.startsWith("SELECT s.welcome"))return result({welcome:"Hi",revision:1,phone_number_id:target.phone,
      chef_id:target.hotel,business_account_id:target.account});
    if(sql.startsWith("UPDATE wa_outbox SET state=$2")){updated.push(args);return result({});}
    return result();
  }};
  const rt={pilot,key:secret,allowed:()=>true,env:"qa" as const,journey:true,pool:{connect:async()=>db} as any};
  installWebhook(app,{verify:"challenge",sign:secret},rt.allowed,(events,id)=>accept(rt,events,id),pilot);
  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  const url="http://127.0.0.1:"+(server.address() as any).port+"/api/webhooks/whatsapp";
  try {
    const challenge=await fetch(url+"?hub.mode=subscribe&hub.challenge=123&hub.verify_token=challenge");
    assert.equal(await challenge.text(),"123");
    const body=Buffer.from(pack(event(0)).toString().replace(sender,mobile));
    const post=(signature:string)=>fetch(url,{method:"POST",headers:{"content-type":"application/json","x-hub-signature-256":signature},body});
    assert.equal((await post("invalid")).status,401);
    assert.equal(inserted.length,0);
    assert.equal((await post(sign(body))).status,200);
    assert.equal(inserted[0][4],sender_key);
    assert.ok(!JSON.stringify(inserted).includes(mobile));
    env.DIRECT_META_SEND="true";
    await dispatch(rt);
    assert.equal(updated[0][1],"sent");
    assert.equal(JSON.parse(calls[0].init.body).to,mobile);
  } finally {server.closeAllConnections();server.close();}
});

test("reject unauthorized recipient, unapproved template and rapid repeat before transport",async()=>{
  const {env,pilot,calls}=setup();
  env.DIRECT_META_SEND="true";
  const msg={phoneId:target.phone,recipient:mobile,body:"Hi",intent:"bot"};
  assert.equal((await pilot.provider.send({...msg,recipient:"919000000002"})).kind,"permanent");
  assert.equal((await pilot.provider.send({...msg,template:{name:"pending_hi",language:"hi"}})).kind,"permanent");
  assert.equal((await pilot.provider.send(msg)).kind,"sent");
  assert.equal((await pilot.provider.send(msg)).kind,"transient");
  assert.equal(calls.length,1);
});

test("an existing QA kitchen requires explicit authorization and a display number", () => {
  const {env,transport}=setup();
  const hotel="ExistingKitchen123";
  const route={...target,hotel,displayNumber:"+15551390821"};
  env.DIRECT_META_ROUTES=JSON.stringify([route]);
  const build=()=>createPilot(env,secret,transport,()=>true);
  assert.throws(build,/not explicitly authorized/);
  env.DIRECT_META_APPROVED_QA_KITCHEN=hotel;
  const pilot=build();
  assert.equal(pilot.hotels[0].displayNumber,route.displayNumber);
  assert.ok(pilot.matches(cid,hotel,target.account,target.phone));
  assert.ok(!pilot.matches(cid,"OtherKitchen",target.account,target.phone));
  env.DIRECT_META_ROUTES=JSON.stringify([route,{
    ...target,connection:"10000000-0000-4000-8000-000000000002"
  }]);
  assert.throws(build,/Duplicate binding/);
});
