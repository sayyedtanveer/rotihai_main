// Explicitly opt in only after owner approval of schema AND tagged local writes.
import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {Pool} from "pg";
import {accept,consume,dispatch} from "../server/direct/store";
import {scope,digest} from "../server/direct/protocol";

test("approved local P1 duplicate race and status evidence",{
  skip:process.env.DIRECT_APPROVED_LOCAL_TEST!=="P1_LOCAL_WRITES"
},async()=>{
  assert.equal(scope(process.env),"local");
  const url=new URL(process.env.DATABASE_URL!);
  assert.equal(url.protocol,"postgresql:");
  assert.equal(url.searchParams.get("options"),"-c search_path=public");
  assert.equal(url.searchParams.get("application_name"),"rotihai_local_qa");
  const key=process.env.DIRECT_SUBJECT_KEY!;
  assert.ok(key?.length>=32);
  // Build the connection from pinned loopback parameters, never URL overrides.
  const pool=new Pool({host:"127.0.0.1",port:5432,database:"rotihai",
    user:decodeURIComponent(url.username),password:decodeURIComponent(url.password),
    options:"-c search_path=public",application_name:"rotihai_local_qa",connectionTimeoutMillis:3000});
  const rt={pool,key,env:"local" as const,allowed:()=>true};
  try {
    const {rows:[db]}=await pool.query("SELECT current_database() AS name,host(inet_server_addr()) AS addr");
    assert.deepEqual(db,{name:"rotihai",addr:"127.0.0.1"});
    const {rows:[ready]}=await pool.query(`SELECT c.id,c.business_account_id,c.phone_number_id FROM wa_connections c JOIN wa_settings s USING(environment)
      WHERE s.environment='local' AND s.enabled AND c.status='active' AND c.provider='mock'
      AND c.phone_number_id=$1 AND (c.chef_id='RH-DIRECT-TEST-HOTEL-A' OR (c.business_account_id='test-p1-db' AND c.phone_number_id='test-p1-number'))
      AND NOT EXISTS(SELECT 1 FROM wa_inbox_events WHERE state='pending')
      AND NOT EXISTS(SELECT 1 FROM wa_outbox WHERE state IN ('pending','sending'))`,[process.env.DIRECT_TEST_PHONE??'test-p1-number']);
    assert.ok(ready,"Use the dedicated active synthetic mapping with app workers stopped and empty queues");
    const tag=randomUUID();
    const e={sender:"test-"+tag,account:ready.business_account_id,phone:ready.phone_number_id,kind:"text",message:tag,at:new Date()};
    const counts=await Promise.all([accept(rt,[e],tag),accept(rt,[e],randomUUID())]);
    assert.equal(counts[0]+counts[1],1);
    await Promise.all([consume(rt),consume(rt)]);
    await accept(rt,[{...e,message:tag+"-again"}],randomUUID());
    await consume(rt);
    let sends=0,receipt="";
    const provider={send:async(req:{intent:string})=>{
      sends++;
      receipt="mock."+tag;
      return {kind:"sent" as const,id:receipt};
    }};
    await Promise.all([dispatch(rt,provider),dispatch(rt,provider)]);
    assert.equal(sends,1);
    await accept(rt,[{...e,message:receipt,kind:"delivered"}],randomUUID());
    await consume(rt);
    const {rows}=await pool.query(`SELECT v.id, m.direction,m.status FROM wa_conversations v
      JOIN wa_messages m ON (m.connection_id,m.conversation_id)=(v.connection_id,v.id)
      WHERE v.connection_id=$1 AND v.sender_key=$2`,[ready.id,digest(key,ready.id+":"+e.sender)]);
    assert.equal(new Set(rows.map(r=>r.id)).size,1);
    assert.equal(rows.filter(r=>r.direction==="in").length,2);
    assert.equal(rows.filter(r=>r.direction==="out" && r.status==="delivered").length,1);
    console.info("Preserved P1 synthetic run",tag);
  } finally {await pool.end();}
});
