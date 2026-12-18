import {directQaEnabled} from "../server/direct/qaGate";
import {replaceChoices} from "../server/businessSwitchState";
import test from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {randomUUID} from "node:crypto";
import express from "express";
import {change,installControls,installWebhook,limiter} from "../server/direct/routes";
import {accept,consume,dispatch} from "../server/direct/store";
import {decode,digest,openWindow,retry,scope,advances} from "../server/direct/protocol";
import {MetaCloud,MockProvider} from "../server/direct/provider";

const key=randomUUID(),verify=randomUUID(),hook="/api/webhooks/whatsapp";
const now=Math.floor(Date.now()/1000).toString();
function envelope(id="msg1",phone="test-number",account="test-account",status=""){
  const value={metadata:{phone_number_id:phone},...(status?
    {statuses:[{id,recipient_id:"test-sender",timestamp:now,status}]}:
    {messages:[{from:"test-sender",timestamp:now,id,type:"text",text:{body:"private fixture"}}]})};
  return JSON.stringify({object:"whatsapp_business_account",entry:[{id:account,changes:[{field:"messages",value}]}]});
}
const events=(...args:string[])=>decode(Buffer.from(envelope(...args))).events;
// Narrow query double for exercising transaction orchestration, not a PostgreSQL emulator.
function fixture(){
  const inbox:any[]=[],messages:any[]=[],out:any[]=[],sessions=new Map<string,any>();
  let global=true,hotel=true;
  const db={release(){},async query(sql:string,a:any[]=[]){
    const rows=(...rows:any[])=>({rows,rowCount:rows.length});
    if(/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|SET LOCAL)/.test(sql)) return rows();
    if(sql.startsWith("SELECT c.id FROM wa_connections")){
      if(!global || !hotel || a[1]!=="test-account" || a[2]!=="test-number") return rows();
      return rows({id:"hotel"});
    }
    if(sql.startsWith("INSERT INTO wa_inbox")){
      if(inbox.some(i=>i.event_key===a[1]))return rows();
      inbox.push({connection_id:a[0],event_key:a[1],correlation:a[2],kind:a[3],sender_key:a[4],
        message_key:a[5],occurred_at:a[6],id:inbox.length,attempts:0});
      return rows({});
    }
    if(sql.startsWith("SELECT pg_advisory_xact_lock"))return rows();
    if(sql.startsWith("SELECT action,occurred_at FROM wa_audit"))return rows();
    if(sql.startsWith("SELECT i.*"))return rows(...inbox.filter(i=>!i.done));
    if(sql.startsWith("SELECT s.revision") || sql.startsWith("SELECT s.welcome"))
      return hotel && global?rows({revision:1,welcome:"Welcome to the mock hotel",phone_number_id:"test-number"}):rows();
    if(sql.startsWith("UPDATE wa_conversations SET state='EXPIRED'")) return rows();
    if(sql.startsWith("INSERT INTO wa_conversations")){
      const k=a[0]+a[1];
      if(!sessions.has(k)) sessions.set(k,{id:k,state:"NEW",last_inbound_at:a[2],sender_key:a[1]});
      return rows(sessions.get(k));
    }
    if(sql.startsWith("INSERT INTO wa_messages")){
      const m={id:messages.length,direction:sql.includes("'in'")?"in":"out",status:"queued"};
      messages.push(m);return rows(m);
    }
    if(sql.startsWith("INSERT INTO wa_outbox")){
      out.push({id:out.length,connection_id:a[0],conversation_id:a[1],message_id:a[2],intent_key:a[3],
        correlation:a[4],settings_revision:a[5],attempts:0,state:"pending"});return rows();
    }
    if(sql.startsWith("UPDATE wa_conversations SET state='OPEN'")){sessions.get(a[0]).state="OPEN";return rows();}
    if(sql.startsWith("UPDATE wa_inbox_events SET state='done'")){inbox[a[0]].done=true;return rows();}
    if(sql.startsWith("SELECT o.*"))return rows(...out.filter(o=>o.state==="pending").map(o=>{
      const v=sessions.get(o.conversation_id);
      return {...o,last_inbound_at:v.last_inbound_at,sender_key:v.sender_key,session_state:v.state};
    }));
    if(sql.startsWith("UPDATE wa_outbox SET state='sending'")){out[a[0]].state="sending";out[a[0]].attempts++;return rows();}
    if(sql.startsWith("UPDATE wa_outbox SET state=$2")){out[a[0]].state=a[1];return rows({});}
    if(sql.startsWith("UPDATE wa_messages SET provider_key")){Object.assign(messages[a[0]],{key:a[1],status:a[2]});return rows();}
    if(sql.startsWith("SELECT m.id,m.status"))return rows(...messages.filter(m=>m.key===a[1]));
    if(sql.startsWith("UPDATE wa_messages SET status=$2")){messages[a[0]].status=a[1];return rows();}
    if(sql.startsWith("SELECT c.status FROM wa_connections"))return a[1]==="hotel" && a[2]==="p"?rows({status:"active"}):rows();
    throw Error("Unexpected query shape");
  }};
  const rt={pool:{connect:async()=>db,query:db.query} as any,env:"local" as const,key,allowed:()=>true};
  return {rt,inbox,messages,sessions,out,disable:(what:string)=>{if(what==="hotel")hotel=false;else global=false;}};
}

async function http(fn:(base:string,f:ReturnType<typeof fixture>)=>Promise<void>,mode="ready"){
  const app=express(),f=fixture();
  if(mode==="qa-mock"){
    replaceChoices(new Map([["whatsapp",false]]));
    Object.assign(f.rt,{env:"qa",allowed:()=>directQaEnabled(true,false)});
  }
  installWebhook(app,{verify,sign:key},()=>mode!=="off" && f.rt.allowed(),async(data,id)=>{
    if(mode==="error") throw Error("private");
    return accept(f.rt,data,id);
  });
  app.use(express.json());
  installControls(app,f.rt,(req,res,next)=>{(req as any).admin={adminId:"x",role:"manager"};next();},
    (req,res,next)=>{(req as any).partner={chefId:"hotel",partnerId:"p"};next();});
  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  try {await fn("http://127.0.0.1:"+(server.address() as any).port,f);}
  finally {server.closeAllConnections();server.close();}
}
const post=(base:string,body:string,signed=body)=>fetch(base+hook,{method:"POST",body,headers:{
  "Content-Type":"application/json","X-Hub-Signature-256":"sha256="+digest(key,signed)}});
test("challenge requires subscription token",()=>http(async base=>{
  const url=base+hook+"?hub.mode=subscribe&hub.challenge=312&hub.verify_token=";
  assert.equal(await (await fetch(url+verify)).text(),"312");
  assert.equal((await fetch(url+"wrong")).status,403);
}));
test("raw signature rejection precedes JSON and persistence",()=>http(async(base,f)=>{
  assert.equal((await post(base,"{","bad")).status,401);
  assert.equal((await post(base,envelope()+" ",envelope())).status,401);
  assert.equal((await post(base,"{")).status,400);
  assert.equal(f.inbox.length,0);
}));
test("size limit",()=>http(async base=>{assert.equal((await post(base,"a".repeat(140000))).status,413);}));
test("no ACK on persistence error",()=>http(async base=>{assert.equal((await post(base,envelope())).status,503);},"error"));
test("infrastructure off",()=>http(async base=>{assert.equal((await post(base,envelope())).status,503);},"off"));
test("signed concurrent duplicate and tenant mismatch",()=>http(async(base,f)=>{
  const result=await Promise.all([envelope(),envelope(),envelope("b","test-other"),envelope("c","test-number","test-other")].map(b=>post(base,b)));
  assert.ok(result.every(r=>r.status===200));
  assert.equal(f.inbox.length,1);
  assert.doesNotMatch(JSON.stringify(f.inbox),/test-sender|private fixture/);
}));
for(const gate of ["global","hotel"]) test(gate+" disabled",async()=>{
  const f=fixture();f.disable(gate);
  assert.equal(await accept(f.rt,events(),randomUUID()),0);
});
test("single conversation, welcome, mock send and correlated delivery",async()=>{
  const f=fixture();
  for(const id of ["a","b"]){
    await accept(f.rt,events(id),randomUUID());
    await consume(f.rt);
  }
  assert.equal(f.sessions.size,1);
  assert.equal(f.messages.length,3);
  assert.equal(f.out.length,1);
  let welcome="";
  const mock=new MockProvider();
  await dispatch(f.rt,{send:async req=>{welcome=req.body;return mock.send(req);}});
  assert.equal(welcome,"Welcome to the mock hotel");
  assert.equal(await dispatch(f.rt),false);
  const sent=await mock.send({intent:f.out[0].intent_key,body:welcome,phoneId:"test-number",recipient:"subject:x"});
  assert.ok(sent.kind==="sent");
  await accept(f.rt,events(sent.id,"test-number","test-account","delivered"),randomUUID());
  await consume(f.rt);
  assert.equal(f.messages[1].status,"delivered");
  console.info("Mock demo: 2 incoming → 1 session → "+welcome+" → delivered");
});
for(const kind of ["transient","permanent","uncertain"] as const)test(kind+" send policy",async()=>{
  const f=fixture();
  await accept(f.rt,events(),randomUUID());await consume(f.rt);
  await dispatch(f.rt,{send:async()=>({kind})});
  assert.equal(f.out[0].state,kind==="transient"?"pending":kind==="uncertain"?"uncertain":"dead");
  assert.equal(retry("transient",5),"dead");
});
test("window and receipt monotonicity",()=>{
  assert.ok(openWindow(new Date(1),86400000));
  assert.ok(!openWindow(new Date(0),86400000));
  assert.ok(!advances("read","delivered"));
  assert.ok(!advances("delivered","failed"));
});
test("reject real sender and ignore unrelated event",()=>{
  assert.throws(()=>decode(Buffer.from(envelope().replace("test-sender","1234567890"))));
  assert.equal(decode(Buffer.from(envelope().replace('"field":"messages"','"field":"account"'))).ignored,1);
});
test("manager denied and partner cannot select a foreign hotel",()=>http(async base=>{
  assert.equal((await fetch(base+"/api/admin/whatsapp/connections")).status,403);
  assert.equal((await fetch(base+"/api/partner/whatsapp/status?chefId=other")).status,403);
  assert.equal((await fetch(base+"/api/partner/whatsapp/status")).status,200);
}));
test("production and unverified runtime denied",()=>{
  assert.equal(scope({NODE_ENV:"production"}),undefined);
  assert.equal(scope({RENDER:"true",RENDER_GIT_BRANCH:"main",ROTIHAI_HOSTED_QA:"true"}),undefined);
  assert.equal(scope({RENDER:"true",RENDER_GIT_BRANCH:"qa",ROTIHAI_HOSTED_QA:"true"}),"qa");
  assert.equal(scope({NODE_ENV:"development",ROTIHAI_LOCAL_QA_MODE:"preflight"}),undefined);
});
test("Meta adapter uses injected transport, version, safe classification",async()=>{
  const req={phoneId:"12345678",recipient:"123456789",body:"fixture",intent:"id"};
  for(const [code,expected] of [[200,"sent"],[429,"transient"],[403,"permanent"],[503,"uncertain"]] as const){
    const adapter=new MetaCloud("v20.0",async()=>key,async url=>{
      assert.ok(String(url).endsWith("/v20.0/12345678/messages"));
      return Response.json({messages:[{id:"test"}]},{status:code});
    });
    const result=await adapter.send(req);
    assert.equal(result.kind,expected);
    assert.ok(!JSON.stringify(result).includes(key));
  }
  const slow=new MetaCloud("v20.0",async()=>key,async(_,init)=>new Promise((_,reject)=>{
    init!.signal!.addEventListener("abort",()=>reject(Error("private")));
  }),5);
  assert.equal((await slow.send(req)).kind,"uncertain");
});

test("rate limiter closes before business handler",()=>{
  const limit=limiter(1);
  let requests=0,status=0;
  for(let i=0;i<2;i++) limit({ip:"fixture"} as any,{sendStatus:(n:number)=>{status=n;}} as any,()=>{requests++;});
  assert.equal(requests,1);
  assert.equal(status,429);
});
test("unsupported inbound type does not send a reply",async()=>{
  const f=fixture();
  const data=decode(Buffer.from(envelope().replace('"type":"text"','"type":"audio"')));
  await accept(f.rt,data.events,randomUUID());await consume(f.rt);
  assert.equal(f.messages.length,1);
  assert.equal(f.out.length,0);
});
test("admin audit replay is bound to actor and normalized command",async()=>{
  const rt=fixture().rt;
  let writes=0,entry:any;
  rt.pool.connect=async()=>({release(){},async query(sql:string,a:any[]){
    if(sql.includes("FROM wa_settings"))return {rows:[{enabled:false,revision:0}]};
    if(sql.includes("FROM wa_audit"))return {rows:[entry],rowCount:entry?1:0};
    if(sql.includes("UPDATE wa_settings"))writes++;
    if(sql.includes("INSERT INTO wa_audit"))entry={actor:a[0],request_hash:a[6]};
    return {rows:[]};
  }});
  const cmd={action:"settings" as const,enabled:true,welcome:"synthetic",revision:0};
  const id=randomUUID();
  assert.equal(await change(rt,"admin",id,cmd),200);
  assert.equal(await change(rt,"admin",id,cmd),200);
  assert.equal(await change(rt,"other",id,cmd),409);
  assert.equal(await change(rt,"admin",id,{...cmd,welcome:"different"}),409);
  assert.equal(writes,1);
});
test("same provider message and sender derive different keys for two hotels",async()=>{
  const keys:string[][]=[];
  const rt=fixture().rt;
  rt.pool.connect=async()=>({release(){},async query(sql:string,a:any[]){
    if(sql.startsWith("SELECT c.id"))return {rows:[{id:a[1]}]};
    if(sql.startsWith("INSERT INTO wa_inbox"))keys.push(a);
    return {rows:[],rowCount:1};
  }});
  await accept(rt,[...events(),...events("msg1","test-b","test-other")],randomUUID());
  assert.equal(keys.length,2);
  for(const column of [1,4,5])assert.notEqual(keys[0][column],keys[1][column]);
});

test("QA mock signed ingress through delivery with live messaging disabled",()=>http(async(base,f)=>{
  assert.equal((await post(base,envelope(),"invalid")).status,401);
  assert.equal((await post(base,envelope())).status,200);
  await consume(f.rt);
  await dispatch(f.rt);
  assert.equal(f.out.length,1);
  const receipt=await new MockProvider().send({intent:f.out[0].intent_key,body:"",phoneId:"test-number",recipient:"subject:x"});
  assert.ok(receipt.kind==="sent");
  assert.equal((await post(base,envelope(receipt.id,"test-number","test-account","delivered"))).status,200);
  await consume(f.rt);
  assert.equal(f.messages[1].status,"delivered");
},"qa-mock"));
