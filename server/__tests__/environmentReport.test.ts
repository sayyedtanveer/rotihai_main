import test from "node:test";
import assert from "node:assert/strict";
import { environmentReport } from "../environmentReport";

test("environment inventory never echoes arbitrary keys or sensitive values", () => {
  const env = Object.fromEntries(environmentReport({}).map(({key})=>[key,"sensitive-example"]));
  const report = environmentReport({...env, UNKNOWN_PRIVATE_TOKEN:"sensitive-example"});
  assert.doesNotMatch(JSON.stringify(report), /sensitive-example|UNKNOWN_PRIVATE_TOKEN/);
  assert.equal(report.find(row=>row.key==="JWT_SECRET")?.value,"Configured");
  assert.equal(report.find(row=>row.key==="CUSTOMER_OTP_PROVIDER")?.value,"Other");
});

test("distinguishes missing flags, exact true, invalid values and opt-out defaults", () => {
  const report = environmentReport({CHEF_PUSH_ENABLED:"true",MOBILE_PUSH_ENABLED:"TRUE"});
  const get = (name:string)=>report.find(row=>row.key===name)!;
  assert.equal(get("CHEF_PUSH_ENABLED").on,true);
  assert.equal(get("MOBILE_PUSH_ENABLED").on,false);
  assert.equal(get("MOBILE_PUSH_ENABLED").value,"Invalid");
  assert.equal(get("DELIVERY_PUSH_ENABLED").value,"Unset");
  assert.equal(get("DELIVERY_PUSH_ENABLED").on,false);
  assert.equal(get("ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED").on,true);
  assert.ok(get("ROTIHAI_ONBOARDING_EVIDENCE_KEY").issue);
});

import { readFileSync } from "node:fs";
import { environmentGuide } from "../../client/src/lib/environmentGuides";

test("every server and web setting has complete deployment guidance", () => {
  const page = readFileSync("client/src/pages/admin/AdminEnvironment.tsx", "utf8");
  const webKeys = [...page.matchAll(/web\("(VITE_\w+)"/g)].map(match => match[1]);
  assert.ok(webKeys.length >= 11);
  const keys = [...environmentReport({}).map(row => row.key), ...webKeys];
  for (const key of keys) {
    const guide = environmentGuide(key);
    for (const field of [guide.purpose, guide.impact, guide.qa, guide.prod]) {
      assert.ok(field?.trim() && field !== "Pending review", key);
    }
  }
});

test("recognizes explicit manual mode and local QA switches without exposing secrets", () => {
  const rows = environmentReport({ROTIHAI_ORDER_PAYMENT_PROVIDER:"manual",ROTIHAI_LOCAL_QA_MODE:"preflight",ROTIHAI_LOCAL_QA_EVIDENCE:"false"});
  assert.equal(rows.find(row=>row.key==="ROTIHAI_ORDER_PAYMENT_PROVIDER")?.value,"manual");
  assert.equal(rows.find(row=>row.key==="ROTIHAI_LOCAL_QA_MODE")?.value,"preflight");
  assert.equal(rows.find(row=>row.key==="ROTIHAI_LOCAL_QA_EVIDENCE")?.on,false);
});

import { renderChanges, type Target } from "../../client/src/lib/renderChanges";

const base = {
  NODE_ENV:"production", DATABASE_URL:"postgres://example.invalid/qa",
  SESSION_SECRET:"a".repeat(48), JWT_SECRET:"b".repeat(48),
  CUSTOMER_OTP_PROVIDER:"2factor", TWO_FACTOR_API_KEY:"c".repeat(32),
  TWO_FACTOR_OTP_TEMPLATE:"customer-login",
  ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED:"false",
};
function fixes(env: NodeJS.ProcessEnv, target: Target) {
  return Object.fromEntries([...renderChanges(environmentReport(env),target)].map(([row,action])=>[row.key,action]));
}

test("hosted production skips absent pilots and unused integrations", () => {
  assert.deepEqual(fixes(base,"Production"),{});
  const prod = fixes({...base,ROTIHAI_BUSINESS_ONBOARDING_ENABLED:"true",CUSTOMER_OTP_PROVIDER:"mock",CUSTOMER_OTP_MOCK_CODE:"123456"},"Production");
  assert.equal(prod.ROTIHAI_BUSINESS_ONBOARDING_ENABLED,"ROTIHAI_BUSINESS_ONBOARDING_ENABLED=false");
  assert.equal(prod.CUSTOMER_OTP_PROVIDER,"CUSTOMER_OTP_PROVIDER=2factor");
  assert.match(prod.CUSTOMER_OTP_MOCK_CODE,/^Remove /);
  assert.doesNotMatch(JSON.stringify(prod),/123456/);
});

test("QA shows only missing or incorrect baseline values including independent web build switches", () => {
  const web = {key:"VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED",value:"Unset",on:false,issue:""};
  const env = {NODE_ENV:"production",ENABLE_VITE:"false",ROTIHAI_HOSTED_QA:"true",
    ROTIHAI_QA_ONBOARDING_WRITES_ENABLED:"true",ROTIHAI_QA_SUPABASE_REF:"configured",
    ROTIHAI_PRODUCTION_SUPABASE_REFS:"configured",ROTIHAI_QA_FRONTEND_ORIGINS:"configured",
    DATABASE_URL:base.DATABASE_URL, JWT_SECRET:base.JWT_SECRET, SESSION_SECRET:base.SESSION_SECRET,
    ROTIHAI_BUSINESS_ONBOARDING_ENABLED:"true", ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED:"false",
    ROTIHAI_ONBOARDING_EVIDENCE_KEY:"x".repeat(43)+"=", ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED:"false"};
  const rows = [...environmentReport(env), web];
  const changes = renderChanges(rows,"QA");
  assert.equal(changes.get(web),web.key+"=true");
  assert.equal(fixes(env,"QA").ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED,"ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED=true");
  assert.equal(fixes(env,"QA").ROTIHAI_BUSINESS_ONBOARDING_ENABLED,undefined);
  assert.equal(fixes(env,"QA").ROTIHAI_QA_FEATURES_ENABLED,"ROTIHAI_QA_FEATURES_ENABLED=true");
});


test("enabled integrations require dependencies and malformed secrets never appear", () => {
  const qa = fixes({...base,CHEF_PUSH_ENABLED:"true",CHEF_PUSH_KEY_HEX:"bad-key",TWO_FACTOR_API_KEY:"bad-key",ROTIHAI_ONBOARDING_EMAIL_ENABLED:"true"},"Production");
  for (const key of ["CHEF_PUSH_KEY_HEX","CHEF_EXPO_PROJECT_ID","TWO_FACTOR_API_KEY","ROTIHAI_ONBOARDING_EMAIL_ENABLED"]) assert.ok(qa[key], key);
  assert.doesNotMatch(JSON.stringify(qa),/bad-key/);
  assert.equal(qa.DELIVERY_EXPO_PROJECT_ID,undefined);
});

import { renderExport } from "../../client/src/lib/renderChanges";

test("Render copy includes only literal target fixes and separates web from API", () => {
  const web = {key:"VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED",value:"Unset",on:false,issue:""};
  const rows = [...environmentReport({...base, CUSTOMER_OTP_MOCK_CODE:"987654", JWT_SECRET:"short"}),web];
  const qa = renderChanges(rows,"QA");
  const all = renderExport(qa);
  assert.ok(all.manual.some(item=>item.includes("JWT_SECRET")));
  assert.ok(all.manual.some(item=>item.includes("Remove CUSTOMER_OTP_MOCK_CODE")));
  assert.equal(all.count+all.manual.length,qa.size);
  assert.match(all.text,/^ENABLE_VITE=false$/m);
  assert.match(all.text,/^ROTIHAI_HOSTED_QA=true$/m);
  assert.match(all.text,/ROTIHAI_PARTNER_OTP_PROVIDER=2factor/);
  assert.match(all.text,/ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED=true/);
  assert.doesNotMatch(all.text,/NODE_ENV=test|CASHFREE|TWO_FACTOR|PREREQUISITES_VERIFIED|CHECKOUT_GST_ENABLED/);
  assert.doesNotMatch(all.text,/987654|short|JWT_SECRET|MOCK|Remove|Set /);
  assert.equal(renderExport(qa,"Web").text,web.key+"=true");
  assert.equal(all.text,renderExport(qa,"API").text+"\n"+web.key+"=true");
  assert.equal(renderExport(renderChanges(environmentReport(base),"Production")).text,"");
  assert.equal(renderExport(renderChanges([{...web,on:true,value:"true"}],"Production")).text,web.key+"=false");
});
