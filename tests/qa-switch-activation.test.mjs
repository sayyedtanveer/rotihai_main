import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";

test("QA manual setup installs registration routes and applies changes without restarting", async t => {
  const ref = "sxbkqyuhmpvvnybvtttc";
  const origin = "https://qa.example.invalid";
  const previous = process.env;
  process.env = {
    PORT:"0", RENDER:"true", NODE_ENV:"production", ENABLE_VITE:"false",
    ROTIHAI_HOSTED_QA:"true", ROTIHAI_QA_SUPABASE_REF:ref,
    ROTIHAI_PRODUCTION_SUPABASE_REFS:"b".repeat(20), ROTIHAI_QA_FRONTEND_ORIGINS:origin,
    DATABASE_URL:"postgresql://postgres:fixture@db."+ref+".supabase.co:5432/postgres?sslmode=verify-full",
    JWT_SECRET:"offlineFixture0123456789ABCdef!#xyz", ROTIHAI_QA_FEATURES_ENABLED:"true",
    ROTIHAI_ONBOARDING_EVIDENCE_KEY:"a".repeat(43)+"=",
    ROTIHAI_PARTNER_APPLICATION_ORIGIN:origin, ROTIHAI_RIDER_APPLICATION_ORIGIN:origin,
    ROTIHAI_ORDER_PAYMENT_PROVIDER:"cashfree_sandbox", CASHFREE_ENV:"sandbox",
    CASHFREE_SANDBOX_RETURN_ORIGIN:origin, CASHFREE_SANDBOX_CLIENT_ID:"test", CASHFREE_SANDBOX_CLIENT_SECRET:"test",
  };
  t.after(()=>{process.env=previous});
  t.mock.method(pg.Pool.prototype,"connect",async()=>({
    query:async()=>({rows:[{database_ok:true,readonly_ok:true,schema_ok:true}]}),release(){}
  }));
  let installed=false;
  const disabled=new Set();
  t.mock.method(pg.Pool.prototype,"query",async (q,args)=>{
    const sql=q.text??q;
    if(sql.includes("AS installed"))return {rows:[{installed}]};
    if(sql.includes("FROM qa_business.switches"))return {rows:args[0].map(id=>({id,enabled:!disabled.has(id),revision:1}))};
    return {rows:/AS ready/i.test(sql)?[{ready:true}]:[]};
  });
  const {startup}=await import("../dist-server/index.js");
  const server=await startup;
  if(!server.listening)await (await import("node:events")).once(server,"listening");
  t.after(()=>server.close());
  const request=(path,method="GET")=>fetch("http://127.0.0.1:"+server.address().port+path,{method,headers:{Origin:origin}});
  const signup="/api/business-operations/application";
  assert.deepEqual(await (await request("/api/registration-options")).json(),{managed:false});
  installed=true;
  const waitFor=async mode=>{
    for(let attempt=0;attempt<30;attempt++){
      if((await (await request("/api/registration-options")).json()).partner===mode)return;
      await new Promise(r=>setTimeout(r,200));
    }
    assert.fail("Registration switch did not update");
  };
  await waitFor(true);
  assert.equal((await request(signup+"/start")).status,200);
  assert.equal((await request(signup+"/rider/start")).status,200);
  assert.equal((await (await request("/api/craving-analytics/config")).json()).enabled,true);
  disabled.add("partnerJoin");
  disabled.add("customerCode");
  disabled.add("analytics");
  await waitFor(false);
  assert.equal((await request(signup+"/start")).status,403);
  assert.equal((await request(signup+"/register","POST")).status,403);
  assert.equal((await request(signup+"/rider/start")).status,200);
  assert.equal((await request("/api/user/otp/send","POST")).status,503);
  assert.equal((await (await request("/api/craving-analytics/config")).json()).enabled,false);
  disabled.clear();
  await waitFor(true);
  assert.equal((await request(signup+"/start")).status,200);
  assert.equal((await (await request("/api/craving-analytics/config")).json()).enabled,true);
});
