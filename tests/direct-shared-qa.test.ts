import test from "node:test";
import assert from "node:assert/strict";
import {createHmac,randomBytes,randomUUID} from "node:crypto";
import type {Pool} from "pg";
import {HOSTED_QA_PROJECT_REF as ref} from "../server/hostedQaPolicy";
import {digest} from "../server/direct/protocol";
import {sharedQaSender} from "../server/direct/sharedQa";

const key="fixture-subject-key";
const secret="fixture-webhook-signature-key";
const phones=["9000000001","9000000002","9000000003","9000000004","9000000005"];
const env={
  NODE_ENV:"production", RENDER:"true", ENABLE_VITE:"false", ROTIHAI_HOSTED_QA:"true",
  ROTIHAI_QA_FEATURES_ENABLED:"true", RENDER_GIT_BRANCH:"qa", ROTIHAI_QA_SUPABASE_REF:ref,
  ROTIHAI_PRODUCTION_SUPABASE_REFS:"b".repeat(20), ROTIHAI_QA_FRONTEND_ORIGINS:"https://qa.example.org",
  JWT_SECRET:randomBytes(40).toString("base64"),
  DATABASE_URL:"postgresql://postgres:fixture@db."+ref+".supabase.co:5432/postgres?sslmode=verify-full",
  DIRECT_META_QA:"true", DIRECT_META_SEND:"true", DIRECT_META_HEALTH:"true",
  DIRECT_META_SHARED_QA_SENDER:JSON.stringify({account:"123456",displayNumber:"+15550000001"}),
  WHATSAPP_PHONE_NUMBER_ID:"123457", WHATSAPP_API_TOKEN:"test-credential-not-a-real-token-1234",
  ROTIHAI_QA_TEST_PHONES:phones.join(",")
};
const rows=phones.map((phone,index)=>({
  id:randomUUID(),chef_id:"existing-kitchen-"+index,tester_key:digest(key,"shared-qa-tester:91"+phone)
}));
const db={async query(){return {rows};}} as unknown as Pool;
const incoming=(selected:string[],account="123456")=>Buffer.from(JSON.stringify({
  object:"whatsapp_business_account",entry:[{id:account,changes:[{field:"messages",value:{
    metadata:{phone_number_id:"123457"},
    messages:selected.map((from,i)=>({
      id:"message-"+i,from,timestamp:String(Math.floor(Date.now()/1000)),type:"text",text:{body:"Hi"}
    }))
  }}]}]
}));
const sign=(body:Buffer)=>"sha256="+createHmac("sha256",secret).update(body).digest("hex");

test("one Meta sender routes five signed tester messages to five existing QA kitchens",async()=>{
  const requests:RequestInit[]=[];
  const qa=sharedQaSender(db,key,env,async(url,options)=>{
    assert.match(String(url),/\/123457/);
    requests.push(options!);
    return Response.json({id:"123457",display_phone_number:"+1 (555) 000-0001",messages:[{id:"sent1"}]});
  });
  await qa.refresh(true);
  assert.deepEqual(qa.testers().map(t=>t.connection),rows.map(r=>r.id));
  assert.ok(qa.testers().every(t=>!("number" in t)));
  const body=incoming([...phones.map(p=>"91"+p),"919000000099"]);
  const valid=qa.pilot.decode(body,sign(body),secret);
  assert.equal(valid.ignored,1);
  assert.deepEqual(valid.events.map(e=>qa.pilot.inboundConnection(e)),rows.map(r=>r.id));
  assert.equal(qa.pilot.inboundConnection({...valid.events[0],account:"999999"}),undefined);
  assert.throws(()=>qa.pilot.decode(body,"sha256=invalid",secret),/Unverified/);
  const subject=digest(key,rows[0].id+":91"+phones[0]);
  assert.equal(qa.pilot.owns(rows[1].id,subject,phones[0]),false);
  assert.equal(await qa.pilot.health(rows[0].id),"reachable");
  const send=await qa.pilot.provider.send({phoneId:"123457",recipient:"91"+phones[1],body:"Hi",intent:"test"});
  assert.equal(send.kind,"sent");
  assert.ok(requests.every(r=>(r.headers as Record<string,string>).Authorization==="Bearer "+env.WHATSAPP_API_TOKEN));
});

test("shared sender cannot start in production or add a sixth tester",()=>{
  const transport:typeof fetch=async()=>{throw Error("Unexpected request");};
  assert.throws(()=>sharedQaSender(db,key,{...env,RENDER_GIT_BRANCH:"main"},transport),/restricted/);
  assert.throws(()=>sharedQaSender(db,key,{...env,ROTIHAI_QA_TEST_PHONES:env.ROTIHAI_QA_TEST_PHONES+",9000000006"},transport),/one to five/);
});

test("Admin mapping refuses an unapproved tester and an unsafe reassignment",async()=>{
  const qa=sharedQaSender(db,key,env,async()=>{throw Error("Unexpected provider request");});
  await qa.refresh(true);
  const queries:string[]=[];
  const session={
    async query(sql:string){
      queries.push(sql);
      if(sql.includes("SELECT r.connection_id"))return {rows:[{connection_id:rows[0].id,chef_id:rows[0].chef_id,status:"active"}]};
      throw Error("Unexpected assignment query");
    }
  } as unknown as import("pg").PoolClient;
  assert.equal(await qa.assign(session,rows[1].chef_id,"f".repeat(64)),undefined);
  assert.equal(queries.length,0);
  assert.equal(await qa.assign(session,rows[1].chef_id,qa.testers()[0].key),undefined);
  assert.equal(queries.length,1);
});
test("typing uses the approved shared sender and never sends a message to an unknown tester",async()=>{
 const calls:string[]=[];
 const qa=sharedQaSender(db,key,env,async(_,options)=>{calls.push(String(options?.body));return Response.json({success:true})});
 await qa.refresh(true);
 const raw=incoming(["91"+phones[0]]);
 const [e]=qa.pilot.decode(raw,sign(raw),secret).events;
 await qa.pilot.typing({...e,sender:"919000000099"});
 await qa.pilot.typing(e);
 assert.deepEqual(calls.map(x=>JSON.parse(x)),[{messaging_product:"whatsapp",status:"read",message_id:e.message,typing_indicator:{type:"text"}}]);
});
