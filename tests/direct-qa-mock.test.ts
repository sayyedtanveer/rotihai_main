import test from "node:test";
import assert from "node:assert/strict";
import {simulate,mockScope,fixtureHotel} from "../server/direct/qaMock";
import {installWebhook} from "../server/direct/routes";
import {onboardingRequirements} from "../server/businessOnboardingPolicy";
const f={id:"fixture",requirements:onboardingRequirements({kind:"partner",subjectId:"fixture"})};
test("QA signed Direct mock through both settlements",async()=>{
 const result=await simulate(f,installWebhook,()=>true);
 assert.equal(result.status,"settled");assert.equal(result.amount,27500);
 assert.equal(result.hotel,24000);assert.equal(result.rider,2200);
 assert.ok(result.inbound>=12);assert.equal(result.replies,result.inbound+1);
 assert.equal(result.mockOtpVerified,true);
 assert.equal(result.previewPaise,1125);
 assert.doesNotMatch(JSON.stringify(result),/900000000[12]|"proof"|"code"|"accessToken"|"session"|"refreshToken"/);
});
test("fixture and environment gates",async()=>{
 const rt={env:"qa",allowed:()=>true,pool:{query:async()=>({rows:[]})}} as any;
 assert.ok(mockScope(rt));
 for(const p of [{env:"local"},{pilot:{}},{verification:{}},{allowed:()=>false}])assert.ok(!mockScope({...rt,...p}));
 await assert.rejects(fixtureHotel(rt));
 await assert.rejects(simulate({...f,requirements:[]},installWebhook,()=>true));
 await assert.rejects(simulate(f,installWebhook,()=>false));
});

test("QA route rejects managed users, arbitrary fixtures and paused mode before reading the hotel",async()=>{
 const express=(await import("express")).default;
 const {installControls}=await import("../server/direct/routes");
 const app=express();
 app.use(express.json());
 let reads=0;
 const rt={env:"qa",allowed:()=>true,pool:{query:async()=>{reads++;return {rows:[]};}}} as any;
 installControls(app,rt,(req,res,next)=>{(req as any).admin={adminId:"qa",role:"super_admin",managed:!!req.get("managed")};next()},(_,res)=>{res.sendStatus(403)});
 const server=app.listen(0,"127.0.0.1");
 try{
  await (await import("node:events")).once(server,"listening");
  const post=async(data:object,managed="")=>(await fetch("http://127.0.0.1:"+(server.address() as any).port+"/api/admin/whatsapp/qa-rehearsal",
   {method:"POST",headers:{"content-type":"application/json",managed},body:JSON.stringify(data)})).status;
  assert.equal(await post({scenario:"hotel-a"},"true"),403);
  assert.equal(await post({scenario:"hotel-a",amount:1}),400);
  rt.allowed=()=>false;
  assert.equal(await post({scenario:"hotel-a"}),403);
  assert.equal(reads,0);
 }finally{server.close();server.closeAllConnections();}
});
