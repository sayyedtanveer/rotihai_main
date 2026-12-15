import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { environmentReport } from "../server/environmentReport";
import { evaluateFeatures, registry } from "../client/src/lib/featureRegistry";
import { renderExport, renderChanges } from "../client/src/lib/renderChanges";

const hosted = { NODE_ENV:"production", ROTIHAI_HOSTED_QA:"true", ENABLE_VITE:"false" };
const master = "ROTIHAI_QA_FEATURES_ENABLED";
const writes = "ROTIHAI_QA_ONBOARDING_WRITES_ENABLED";
const flag = "CRAVING_ANALYTICS_ENABLED";
const view = (name:string,env:NodeJS.ProcessEnv) => evaluateFeatures(environmentReport(env),42).find(f=>f.name===name)!;

for (const raw of [undefined,"","true","false","TRUE"," true ","1","bad"]) {
  test("exact flag parsing "+JSON.stringify(raw),()=>{
    const f=view("Search analytics flag",{[flag]:raw});
    assert.equal(f.status,raw==="true"?"Enabled":"Disabled");
    assert.equal(f.timestamp,42);
  });
}
test("drain defaults on except literal false, requires prerequisites",()=>{
  const key="ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED";
  const env={NODE_ENV:"development",ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED:"true"};
  for (const raw of [undefined,"","true","false","no"]) {
    assert.equal(view("Hybrid queue drain",{...env,[key]:raw}).status,raw==="false"?"Disabled":"Unknown");
  }
  assert.equal(view("Hybrid queue drain",{NODE_ENV:"test",...{[key]:"true"}}).status,"Blocked");
});
test("agreement and drafts do not inherit the master requirement",()=>{
  const env={...hosted,[writes]:"true",ROTIHAI_QA_AGREEMENT_WRITES_ENABLED:"true",ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED:"true"};
  for(const name of ["Hosted agreement writes","Application drafts"]){
    const f=view(name,env);
    assert.equal(f.status,"Unknown");
    assert.deepEqual(f.missing,[]);
  }
});
test("partner requires master, evidence and JWT even when flag on",()=>{
  const f=view("Partner applications",{...hosted,ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED:"true"});
  for(const k of [master,writes,"JWT_SECRET","ROTIHAI_ONBOARDING_EVIDENCE_KEY"]) assert.ok(f.missing.includes(k));
  assert.equal(f.status,"Blocked");
});
test("production label or missing hosted marker cannot enable QA",()=>{
  for(const marker of [undefined,"false","","oops"]) assert.equal(view("Hosted QA workers and uploads",{...hosted,ROTIHAI_HOSTED_QA:marker,[master]:"true"}).status,"Blocked");
  assert.equal(view("Business finance writes",{NODE_ENV:"production",ROTIHAI_BUSINESS_FINANCE_ENABLED:"true"}).status,"Blocked");
});
test("mock OTP stays local, sandbox conflicts and missing providers are explained",()=>{
  assert.equal(view("Customer OTP",{...hosted,CUSTOMER_OTP_PROVIDER:"mock"}).status,"Blocked");
  const sandbox=view("Cashfree sandbox",{...hosted,ROTIHAI_ORDER_PAYMENT_PROVIDER:"cashfree_sandbox",ROTIHAI_QA_GPAY_SIMULATOR_ENABLED:"true"});
  assert.ok(sandbox.reasons.some(x=>x.includes("conflicts")));
  assert.ok(sandbox.missing.includes("CASHFREE_SANDBOX_CLIENT_SECRET"));
  assert.ok(view("Web push configuration",{}).missing.includes("VAPID_PRIVATE_KEY"));
});
test("registry only reads known keys and old API can omit a row",()=>{
  const keys:string[]=environmentReport({}).map(r=>r.key);
  for(const entry of registry) for(const k of [entry.key,...entry.needs??[]]) assert.ok(keys.includes(k) || k.startsWith("VITE_") && readFileSync("client/src/pages/admin/AdminEnvironment.tsx","utf8").includes(k),k);
  assert.ok(evaluateFeatures([],42).every(f=>f.status==="Unknown"));
  assert.equal(new Set(registry.map(f=>f.name)).size,registry.length);
});
test("missing web build option and local exception remain distinct",()=>{
  const key="ROTIHAI_BUSINESS_ONBOARDING_ENABLED";
  const rows=[...environmentReport({NODE_ENV:"test",[key]:"true",ROTIHAI_ONBOARDING_EVIDENCE_KEY:"a".repeat(43)+"="}),{key:"VITE_"+key,on:false,value:"Unset",issue:""}];
  assert.equal(evaluateFeatures(rows,0).find(f=>f.key===key)?.status,"Partially available");
  assert.equal(evaluateFeatures(rows,0,true).find(f=>f.key===key)?.status,"Enabled");
});
test("no raw values, mutation or change to legacy response and exports",()=>{
  const secret="credential-not-for-output";
  const rows=environmentReport(Object.fromEntries(environmentReport({}).map(r=>[r.key,secret])));
  const before=JSON.stringify(rows);
  const exported=()=>renderExport(renderChanges(rows,"QA"),"API");
  const old=exported();
  const features=evaluateFeatures(rows,1);
  assert.ok(!JSON.stringify({features,rows,old}).includes(secret));
  assert.deepEqual(exported(),old);
  assert.equal(JSON.stringify(rows),before);
  assert.deepEqual(Object.keys(rows[0]),["key","value","on","issue"]);
  assert.ok(features.every(f=>f.name && f.description && f.qa && f.production));
});
test("existing private Super Admin endpoint is the only source",()=>{
  const routes=readFileSync("server/adminRoutes.ts","utf8");
  assert.match(routes,/app\.get\("\/api\/admin\/environment", requireSuperAdmin\(\)[\s\S]{0,160}role !== "super_admin"[\s\S]{0,100}403[\s\S]{0,140}private, no-store[\s\S]{0,60}environmentReport\(process.env\)/);
  for(const path of ["server/index.ts","server/adminRoutes.ts","server/backgroundWorkers.ts","server/cronJobs.ts","client/src/App.tsx"])
    assert.doesNotMatch(readFileSync(path,"utf8"),/evaluateFeatures|featureRegistry|FeatureOverview/);
  const page=readFileSync("client/src/pages/admin/AdminEnvironment.tsx","utf8");
  assert.ok(page.indexOf("query.isError ?") < page.indexOf("<FeatureOverview"));
  assert.match(page,/query.data && <>[\s\S]*<FeatureOverview/);
  assert.doesNotMatch(readFileSync("client/src/lib/featureRegistry.ts","utf8"),/process\.env|fetch\(|console\.|\.post\(|\.put\(/);
});

test("onboarding prerequisites are independent and no sensitive issue text is returned",()=>{
  for (const kind of ["PARTNER","RIDER"]) {
    const name=kind==="PARTNER"?"Partner applications":"Rider applications";
    const role="ROTIHAI_"+kind+"_SELF_ONBOARDING_ENABLED";
    const env={...hosted,[master]:"true",[writes]:"true",[role]:"true",
      ROTIHAI_BUSINESS_ONBOARDING_ENABLED:"true",ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED:"true",
      JWT_SECRET:"x".repeat(36),ROTIHAI_ONBOARDING_EVIDENCE_KEY:"x".repeat(43)+"="};
    for (const dep of [master,writes,"ROTIHAI_BUSINESS_ONBOARDING_ENABLED","ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED","JWT_SECRET","ROTIHAI_ONBOARDING_EVIDENCE_KEY"]) {
      const f=view(name,{...env,[dep]:undefined});
      assert.equal(f.status,"Blocked");
      assert.ok(f.missing.includes(dep),dep);
    }
    assert.equal(view(name,{...env,[role]:"false"}).status,"Disabled");
    const bad=environmentReport({...env,ROTIHAI_ONBOARDING_EVIDENCE_KEY:"bad"});
    const evidence=bad.find(r=>r.key==="ROTIHAI_ONBOARDING_EVIDENCE_KEY")!;
    evidence.issue="private fixture only";
    assert.doesNotMatch(JSON.stringify(evaluateFeatures(bad,42)),/private fixture only/);
    assert.equal(evaluateFeatures(bad,42).find(f=>f.name===name)?.status,"Blocked");
  }
});

test("development OTP stays blocked in hosted QA and unknown with no fixture evidence",()=>{
  const key="ROTIHAI_DEV_STATIC_OTP_ENABLED";
  assert.equal(view("Local development OTP",{...hosted,[key]:"true"}).status,"Blocked");
  assert.equal(view("Local development OTP",{NODE_ENV:"test",[key]:"true"}).status,"Unknown");
});

test("a missing build row cannot imply an enabled feature",()=>{
  assert.equal(view("Android app promotion",{}).status,"Unknown");
  const rows=[...environmentReport({}),{key:"VITE_ANDROID_APP_PROMOTION_ENABLED",on:true,value:"true",issue:""},
    {key:"VITE_ANDROID_PLAY_STORE_URL",on:null,value:"Configured",issue:"Invalid URL"}];
  assert.equal(evaluateFeatures(rows,1).find(f=>f.name==="Android app promotion")?.status,"Blocked");
});

test("provider allowlists and recipient details remain private",()=>{
  const rows=environmentReport({...hosted,[master]:"true", CUSTOMER_OTP_PROVIDER:"2factor",TWO_FACTOR_API_KEY:"x".repeat(32),
    TWO_FACTOR_OTP_TEMPLATE:"qa_template",ROTIHAI_QA_TEST_EMAILS:"fixture@example.invalid"});
  assert.ok(evaluateFeatures(rows,42).find(f=>f.name==="Customer OTP")?.missing.includes("ROTIHAI_QA_TEST_PHONES"));
  assert.doesNotMatch(JSON.stringify(evaluateFeatures(rows,42)),/fixture@example|qa_template|xxxxxxxx/);
});
