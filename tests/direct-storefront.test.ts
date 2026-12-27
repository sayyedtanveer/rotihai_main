import test from "node:test";
import assert from "node:assert/strict";
import {storefrontPath} from "../shared/storefront";
import {issueEntry,redeemEntry,resolveDestination} from "../server/direct/webEntry";
import {seal,unseal} from "../server/direct/seal";
import {browserStep,decideLogin} from "../server/direct/browserLogin";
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
    if(sql.includes("INSERT INTO wa_messages"))return {rows:[{id:"message"}]};
    if(sql.includes("INSERT INTO wa_outbox"))return {rowCount:1};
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
test("guest destination is masked, QA only, expires and cannot expose profile or grant login",async()=>{
  const {db,rt,token}=fixture();
  rt.pilot.recipient=()=>"919000001234";
  const data=await redeemEntry(db,rt,"chef",token);
  assert.equal(data?.suffix,"1234");
  assert.deepEqual(Object.keys(data!).sort(),["account","destination","language","suffix"]);
  assert.ok(!JSON.stringify(data).includes("9000001234"));
  assert.equal(resolveDestination(rt,data?.destination),"9000001234");
  assert.equal(resolveDestination({...rt,env:"production"},data?.destination),undefined);
  assert.equal(resolveDestination(rt,"bad"+data?.destination),undefined);
  assert.equal(resolveDestination(rt,seal(rt.key,"qa-menu-destination",{expires:Date.now()-1})),undefined);
  assert.equal(await redeemEntry(db,rt,"chef",token),undefined);
  assert.equal((await redeemEntry(db,rt,"chef",fixture().token,"other"))?.destination,undefined);
});
test("one-tap requires the correct button, route, allowed phone and original browser, once only",async()=>{
  for(const action of ["yes","no","expired","cancel"]){
    const {db,rt,token,row}=fixture();
    rt.pilot.recipient=()=>"919000001234";
    const destination=(await redeemEntry(db,rt,"chef",token))!.destination!;
    const call=(a:"poll"|"request"|"cancel")=>browserStep(db,rt,destination,a,()=>true);
    assert.equal(await call("poll"),undefined);
    const pending=await call("request");
    assert.ok(pending?.match);
    assert.equal(await call("request"),undefined);
    assert.deepEqual(await call("poll"),{state:"waiting"});
    if(action==="cancel")await call("cancel");
    const s=unseal<Session>(rt.key,"conn:chat",row.sealed_session);
    assert.equal(decideLogin(s,"login.y.wrong"),false);
    if(action==="expired")s.browserLogin!.until=1;
    const button="login."+(action==="no"?"n":"y")+"."+s.browserLogin?.button;
    assert.equal(decideLogin(s,button),action==="yes"||action==="no");
    assert.equal(decideLogin(s,button),false);
    row.sealed_session=seal(rt.key,"conn:chat",s);
    assert.equal(await browserStep(db,rt,destination,"poll",()=>false),undefined);
    assert.equal(await browserStep(db,rt,destination+"x","poll",()=>true),undefined);
    rt.pilot.matches=()=>false;
    assert.equal(await call("poll"),undefined);
    rt.pilot.matches=()=>true;
    const result=await call("poll");
    assert.equal(result?.phone,action==="yes"?"9000001234":undefined);
    assert.equal(await call("poll"),undefined);
    assert.equal(s.cart[0].quantity,2);
  }
});
test("guest and different account receive no identity, login or addresses",async()=>{
  for(const phone of [undefined,"other"]){
    const {db,rt,token}=fixture();
    assert.deepEqual(await redeemEntry(db,rt,"chef",token,phone),{language:"hi",account:phone?"different":"guest"});
  }
});
