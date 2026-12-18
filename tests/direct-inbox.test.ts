import test from "node:test";
import assert from "node:assert/strict";
import {matchesInbox} from "../client/src/components/directInbox";
const row={id:"AB12",name:"Hotel A",state:"OPEN",journey_state:"HUMAN_HANDOVER",
  claimed:false,mine:false,question:"private",released_order_id:"cdef1234"};
test("search public identifiers only",()=>{
  for(const term of ["hotel a"," #AB12 ","#CDEF"]) assert.ok(matchesInbox(row,"all",term));
  assert.equal(matchesInbox(row,"all","private"),false);
});
test("waiting excludes stale and assigned handovers",()=>{
  assert.ok(matchesInbox(row,"waiting",""));
  for(const changes of [{claimed:true},{state:"EXPIRED"},{journey_state:"MENU"}])
    assert.equal(matchesInbox({...row,...changes},"waiting",""),false);
});
test("assignment and ownership are distinct",()=>{
  const assigned={...row,claimed:true};
  assert.ok(matchesInbox(assigned,"assigned",""));
  assert.equal(matchesInbox(assigned,"mine",""),false);
  assert.ok(matchesInbox({...assigned,mine:true},"mine",""));
  assert.equal(matchesInbox({...assigned,mine:true,state:"EXPIRED"},"mine",""),false);
});
import {operations} from "../server/direct/operations";
import {seal,unseal} from "../server/direct/seal";
import {randomUUID} from "node:crypto";
test("unread only appears in actionable support",()=>{
  const latest={...row,unread:true};
  assert.ok(matchesInbox(latest,"unread",""));
  assert.equal(matchesInbox({...latest,support_available:false},"unread",""),false);
  assert.equal(matchesInbox(row,"unread",""),false);
});
test("fixture-scoped read preserves assignment, audits once and never sends",async()=>{
  let get:any,post:any,status=0,body:any,audits=0;
  const id=randomUUID(),connection=randomUUID(),key=randomUUID();
  const v={id,support_enabled:true,connection_id:connection,version:4,assigned_partner:"a",journey_state:"HUMAN_HANDOVER",
    state:"OPEN",last_inbound_at:new Date(),sealed_session:seal(key,connection+":"+id,{state:"HUMAN_HANDOVER",question:"hello",cart:[],rev:1})};
  const statements:string[]=[];
  const db={release(){},async query(sql:string,args:any[]){
    statements.push(sql);
    if(sql.startsWith("SELECT v.id"))assert.deepEqual(args[4],[connection]);
    if(sql.startsWith("UPDATE wa_conversations")){
      assert.equal(args[1],"a");v.sealed_session=args[3];v.version++;
    }
    if(sql.startsWith("INSERT INTO wa_audit"))audits++;
    return {rows:[v],rowCount:0};
  }};
  operations({get:(path:string,fn:any)=>{if(path.includes("partner"))get=fn},patch(){},post:(_:string,fn:any)=>{post=fn}} as any,
    {env:"local",key,allowed:()=>true,verification:{fixtures:[{partner:"a",chef:"hotel",connection}]},
     pool:{...db,connect:async()=>db}} as any,[],[]);
  const req={params:{id},query:{},partner:{partnerId:"b",chefId:"hotel"},body:{action:"read",version:4},get:()=>randomUUID()};
  const res={set(){},sendStatus(n:number){status=n},json(x:any){body=x}};
  await get(req,res);assert.equal(status,403);
  req.partner.partnerId="a";await get(req,res);assert.equal(body.sessions[0].unread,true);
  await post(req,res);assert.equal(status,200);
  assert.equal(unseal<any>(key,connection+":"+id,v.sealed_session).questionRead,true);
  await get(req,res);assert.equal(body.sessions[0].unread,false);
  await post(req,res);assert.equal(status,409);
  assert.equal(audits,1);assert.ok(!statements.some(s=>s.includes("INSERT INTO wa_outbox")));
});
