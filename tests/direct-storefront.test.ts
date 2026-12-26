import test from "node:test";
import assert from "node:assert/strict";
import {storefrontPath} from "../shared/storefront";
import {issueEntry,redeemEntry} from "../server/direct/webEntry";
import {seal,unseal} from "../server/direct/seal";
import type {Session} from "../server/direct/journey";

test("branded public paths isolate names and reserved routes",()=>{
  assert.equal(storefrontPath("abc","Hotel Royal!"),"/order/abc/hotel-royal");
  assert.notEqual(storefrontPath("abc","Hotel Royal"), storefrontPath("xyz","Hotel Royal"));
  assert.equal(storefrontPath("abc","admin").split("/")[2],storefrontPath("abc","Renamed").split("/")[2]);
  assert.throws(()=>storefrontPath("../admin","x"));
  assert.equal(storefrontPath("abc","..."),"/order/abc/menu");
  assert.ok(decodeURIComponent(storefrontPath("abc","घर")).endsWith("/घर"));
});
function fixture(now=Date.now()){
  const key="fixture-only";
  const s={lang:"hi",until:Date.now()+100000,cart:[{id:"item",quantity:2}]} as Session;
  const token=issueEntry(key,"chef","conn","chat",s,now);
  const row={sender_key:"hash",sealed_session:seal(key,"conn:chat",s)};
  const rt:any={key,env:"qa",shared:true,allowed:()=>true,pilot:{recipient:()=>"sender",matches:()=>true,owns:(_:string,__:string,phone:string)=>phone==="matching"}};
  const db:any={query:async(sql:string,args:any[])=>{
    if(sql.includes("FROM wa_conversations")){assert.match(sql,/FOR UPDATE OF v/);assert.deepEqual(args,["chat","conn","chef"]);return {rows:[row]};}
    if(sql.includes("wa_qa_tester_routes"))return {rowCount:1};
    assert.match(sql,/UPDATE wa_conversations/);row.sealed_session=args[1];
  }};
  return {rt,db,token,row};
}
test("expired, foreign, tampered, disabled and replayed proof cannot acquire context",async()=>{
  const {rt,db,token,row}=fixture();
  assert.equal(await redeemEntry(db,rt,"other",token),undefined);
  assert.equal(await redeemEntry(db,rt,"chef","a"+token),undefined);
  assert.equal(await redeemEntry(db,{...rt,env:"production"},"chef",token),undefined);
  assert.equal(await redeemEntry(db,rt,"chef",fixture(Date.now()-610000).token),undefined);
  assert.deepEqual(await redeemEntry(db,rt,"chef",token,"matching"),{language:"hi",account:"matching"});
  assert.equal(await redeemEntry(db,rt,"chef",token),undefined);
  assert.equal(unseal<Session>(rt.key,"conn:chat",row.sealed_session).cart[0].quantity,2);
});
test("guest and different account receive no identity, login or addresses",async()=>{
  for(const phone of [undefined,"other"]){
    const {db,rt,token}=fixture();
    assert.deepEqual(await redeemEntry(db,rt,"chef",token,phone),{language:"hi",account:phone?"different":"guest"});
  }
});
