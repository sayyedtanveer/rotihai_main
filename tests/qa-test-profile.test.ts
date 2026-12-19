import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {issueTestSession,readTestSession,newTestNumber,testWindow} from "../server/qaTestProfile";
import {HOSTED_QA_PROJECT_REF as ref} from "../server/hostedQaPolicy";
import {verifyToken} from "../server/userAuth";

const expiry=new Date(Date.now()+86400000).toISOString();
const env:NodeJS.ProcessEnv={
  RENDER:"true",NODE_ENV:"production",ENABLE_VITE:"false",RENDER_GIT_BRANCH:"qa",
  RENDER_EXTERNAL_URL:"https://rotihai-main-uzjl.onrender.com",
  ROTIHAI_HOSTED_QA:"true",ROTIHAI_QA_FEATURES_ENABLED:"true",
  ROTIHAI_QA_SUPABASE_REF:ref,ROTIHAI_PRODUCTION_SUPABASE_REFS:"b".repeat(20),
  ROTIHAI_QA_FRONTEND_ORIGINS:"https://qa.example.invalid",
  DATABASE_URL:"postgresql://postgres:fixture@db."+ref+".supabase.co:5432/postgres?sslmode=verify-full",
  JWT_SECRET:randomBytes(32).toString("hex"),
  QA_ANDROID_BUILDS:JSON.stringify({customer:{expiry,testProfileUntil:expiry}})
};
const user={id:"fixture",name:"Fixture",phone:newTestNumber()};
test("synthetic customer sessions require the exact hosted QA target and a current release",()=>{
  assert.match(user.phone,/^699\d{7}$/);
  const token=issueTestSession(user,env);
  assert.equal(readTestSession(token,env)?.userId,user.id);
  assert.equal(readTestSession(token,env)?.phoneVerified,true);
  assert.equal(readTestSession(token+"bad",env),null);
  assert.equal(readTestSession(token,{...env,JWT_SECRET:randomBytes(32).toString("hex")}),null);
  assert.equal(testWindow(env,Date.now()+86400001),0);
  assert.throws(()=>issueTestSession({...user,phone:"invalid"},env));
  for(const overrides of [{RENDER_GIT_BRANCH:"main"},{RENDER_EXTERNAL_URL:"https://example.invalid"},
    {ROTIHAI_HOSTED_QA:"false"},{ROTIHAI_QA_SUPABASE_REF:"c".repeat(20)},
    {WHATSAPP_CUSTOMER_OTP_ENABLED:"true"},{QA_ANDROID_BUILDS:"{}"},{QA_ANDROID_BUILDS:"bad"},
    {ROTIHAI_QA_FEATURES_ENABLED:"false"}]){
    const off={...env,...overrides};
    assert.equal(readTestSession(token,off),null);
    assert.throws(()=>issueTestSession(user,off));
  }
  assert.equal(verifyToken(token),null);
});

import {issueReturnPass,readReturnPass} from "../server/qaTestProfile";
test("QA return proof is bound to the synthetic owner, purpose, signing key and release",()=>{
  const pass=issueReturnPass(user,env);
  assert.deepEqual(readReturnPass(pass,env),{userId:user.id,phone:user.phone});
  assert.equal(readTestSession(pass,env),null);
  assert.equal(readTestSession("qat."+pass.slice(4),env),null);
  assert.equal(readReturnPass("qar."+issueTestSession(user,env).slice(4),env),null);
  assert.equal(readReturnPass(pass+"broken",env),null);
  assert.equal(readReturnPass(pass,{...env,RENDER_GIT_BRANCH:"main"}),null);
  assert.equal(readReturnPass(pass,{...env,WHATSAPP_CUSTOMER_OTP_ENABLED:"true"}),null);
  assert.equal(readReturnPass(pass,{...env,QA_ANDROID_BUILDS:"{}"}),null);
  assert.equal(readReturnPass(pass,{...env,JWT_SECRET:randomBytes(32).toString("hex")}),null);
  assert.equal(verifyToken(pass),null);
});
