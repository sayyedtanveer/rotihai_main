import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";

test("full hosted QA bundle mounts applicant routes, sandbox and protected uploads", async t => {
  const ref = "sxbkqyuhmpvvnybvtttc";
  const origin = "https://qa.example.invalid";
  const previous = process.env;
  process.env = {
    PORT:"0", RENDER:"true", NODE_ENV:"production", ENABLE_VITE:"false",
    ROTIHAI_HOSTED_QA:"true", ROTIHAI_QA_SUPABASE_REF:ref,
    ROTIHAI_PRODUCTION_SUPABASE_REFS:"b".repeat(20), ROTIHAI_QA_FRONTEND_ORIGINS:origin,
    DATABASE_URL:"postgresql://postgres:fixture@db."+ref+".supabase.co:5432/postgres?sslmode=verify-full",
    JWT_SECRET:"offlineFixture0123456789ABCdef!#xyz", ROTIHAI_QA_FEATURES_ENABLED:"true",
    ROTIHAI_QA_ONBOARDING_WRITES_ENABLED:"true", ROTIHAI_BUSINESS_ONBOARDING_ENABLED:"true",
    ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED:"true", ROTIHAI_ONBOARDING_EVIDENCE_KEY:"a".repeat(43)+"=",
    ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED:"true", ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED:"true",
    ROTIHAI_PARTNER_APPLICATION_ORIGIN:origin, ROTIHAI_RIDER_APPLICATION_ORIGIN:origin,
    ROTIHAI_ORDER_PAYMENT_PROVIDER:"cashfree_sandbox", CASHFREE_ENV:"sandbox",
    CASHFREE_SANDBOX_RETURN_ORIGIN:origin, CASHFREE_SANDBOX_CLIENT_ID:"test", CASHFREE_SANDBOX_CLIENT_SECRET:"test",
  };
  t.after(()=>{process.env=previous});
  t.mock.method(pg.Pool.prototype,"connect",async()=>({
    query:async()=>({rows:[{database_ok:true,readonly_ok:true,schema_ok:true}]}),release(){}
  }));
  t.mock.method(pg.Pool.prototype,"query",async q=>({
    rows:/AS ready/i.test(q.text ?? q) ? [{ready:true}] : []
  }));
  const {startup}=await import("../dist-server/index.js");
  const server=await startup;
  if (!server.listening) await (await import("node:events")).once(server,"listening");
  t.after(()=>server.close());
  const request=(path,method="GET")=>fetch("http://127.0.0.1:"+server.address().port+path,{method,headers:{Origin:origin}});
  for(const path of ["/start","/rider/start"]){
    const response=await request("/api/business-operations/application"+path);
    assert.equal(response.status,200,path);
    assert.deepEqual((await response.json()).categories,[]);
  }
  const settings=await (await request("/api/payment-settings")).json();
  assert.equal(settings.orderGateway,"cashfree_sandbox");
  assert.equal(settings.upiId,"");
  assert.equal((await request("/api/upload","POST")).status,401);
  assert.equal((await request("/api/payments/verify-gpay","POST")).status,503);
  assert.equal((await request("/api/admin/environment")).status,401);
  assert.equal((await request("/api/admin/business-switches")).status,401);
  assert.deepEqual(await (await request("/api/registration-options")).json(),{managed:false});
});
