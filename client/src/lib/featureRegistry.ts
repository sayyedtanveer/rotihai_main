import type { EnvironmentRow } from "./renderChanges";
import { environmentGuide } from "./environmentGuides";

export type Status = "Enabled" | "Disabled" | "Blocked" | "Partially available" | "Unknown" | "Restart required";
type Gate = "hosted" | "pilot" | "independent" | "onboarding" | "self" | "drain" | "external" | "otp" | "sandbox";
type Spec = {
  name: string;
  key: string;
  gate?: Gate;
  needs?: readonly string[];
  web?: readonly string[];
  candidate?: boolean;
  uncertainty?: string;
};
const master = "ROTIHAI_QA_FEATURES_ENABLED";
const business = "ROTIHAI_BUSINESS_ONBOARDING_ENABLED";
const drafts = "ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED";
const finance = "ROTIHAI_BUSINESS_FINANCE_ENABLED";
const evidence = "ROTIHAI_ONBOARDING_EVIDENCE_KEY";
const agreement = "ROTIHAI_QA_AGREEMENT_WRITES_ENABLED";
const provider = "Provider readiness and recipient access are unverified.";

export const registry: readonly Spec[] = [
  { name:"Hosted QA workers and uploads", key:master, gate:"hosted", uncertainty:"Worker registration and database readiness require startup evidence." },
  { name:"Hosted agreement writes", key:agreement, gate:"independent", uncertainty:"Independent pilot. Schema and actor permissions are unverified." },
  { name:"Business onboarding", key:business, gate:"onboarding", needs:[evidence], web:["VITE_"+business], candidate:true },
  {name:"Hosted onboarding writes",key:"ROTIHAI_QA_ONBOARDING_WRITES_ENABLED",gate:"independent",uncertainty:"Independent hosted pilot. Role and schema checks still apply."},
  {name:"Hybrid prerequisite declaration",key:"ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED",uncertainty:"A declaration cannot prove the current delivery configuration."},
  {name:"Local development OTP",key:"ROTIHAI_DEV_STATIC_OTP_ENABLED",uncertainty:"The local fixture database and loopback request cannot be verified here."},
  {name:"Android app promotion",key:"VITE_ANDROID_APP_PROMOTION_ENABLED",needs:["VITE_ANDROID_PLAY_STORE_URL"]},
  { name:"Application drafts", key:drafts, gate:"onboarding", candidate:true },
  ...(["PARTNER","RIDER"] as const).map(kind => {
    const key = "ROTIHAI_"+kind+"_SELF_ONBOARDING_ENABLED";
    return {name:kind==="PARTNER"?"Partner applications":"Rider applications",key,gate:"self" as const,
      needs:[business,drafts,evidence,"JWT_SECRET"],web:["VITE_"+business,"VITE_"+key],candidate:true};
  }),
  {name:"Business finance writes",key:finance,gate:"pilot",uncertainty:"Invoice read permission is separate. Write access depends on the actor."},
  {name:"Invoice issuance",key:"ROTIHAI_BUSINESS_INVOICE_ISSUE_ENABLED",gate:"pilot",needs:[finance],uncertainty:"Issuance permissions and schema are unverified."},
  {name:"Scheduled GST checks",key:"ROTIHAI_GST_OFFICIAL_CHECKS_ENABLED",gate:"pilot",needs:[finance],uncertainty:"Scheduler registration and source readiness are unverified."},
  {name:"Search analytics flag",key:"CRAVING_ANALYTICS_ENABLED",candidate:true},
  {name:"Admin hybrid delivery flag",key:"ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED",candidate:true},
  {name:"Hybrid queue drain",key:"ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED",gate:"drain",needs:["ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED"],uncertainty:"Worker activity is unverified. Only literal false turns the drain flag off."},
  {name:"Rider agreement enrollment",key:"ROTIHAI_SUBSCRIPTION_RIDER_AGREEMENTS_ENABLED",gate:"pilot",uncertainty:"Enrollment also requires permission and installed schema."},
  {name:"Checkout GST flag",key:"ROTIHAI_CHECKOUT_GST_ENABLED"},
  {name:"Global delivery pricing flag",key:"ROTIHAI_GLOBAL_DELIVERY_PRICING_ENABLED"},
  {name:"Ordinary delivery V2 flag",key:"ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED"},
  {name:"Hybrid runtime flag",key:"ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED"},
  {name:"Chef order alarms",key:"CHEF_ORDER_ALARM_V1",gate:"external",needs:["CHEF_PUSH_ENABLED","CHEF_EXPO_PROJECT_ID","CHEF_PUSH_KEY_HEX"],uncertainty:"Device audio settings and registration are unverified."},
  {name:"Rider order alarms",key:"DELIVERY_ORDER_ALARM_V1",gate:"external",needs:["DELIVERY_PUSH_ENABLED","DELIVERY_EXPO_PROJECT_ID"],uncertainty:"Device audio settings and registration are unverified."},
  {name:"WhatsApp notifications",key:"WHATSAPP_PROVIDER",gate:"external",uncertainty:provider},
  {name:"Customer OTP",key:"CUSTOMER_OTP_PROVIDER",gate:"otp",needs:["TWO_FACTOR_OTP_TEMPLATE"],uncertainty:provider},
  {name:"Partner OTP",key:"ROTIHAI_PARTNER_OTP_PROVIDER",gate:"otp",needs:["ROTIHAI_PARTNER_OTP_TEMPLATE"],uncertainty:provider},
  {name:"Rider OTP",key:"ROTIHAI_RIDER_OTP_PROVIDER",gate:"otp",needs:["ROTIHAI_RIDER_OTP_TEMPLATE"],uncertainty:provider},
  {name:"Cashfree sandbox",key:"ROTIHAI_ORDER_PAYMENT_PROVIDER",gate:"sandbox",needs:["CASHFREE_SANDBOX_CLIENT_ID","CASHFREE_SANDBOX_CLIENT_SECRET","CASHFREE_SANDBOX_RETURN_ORIGIN"],uncertainty:"No gateway call made. Callback validation and gateway readiness are unverified."},
  {name:"QA manual payment simulation",key:"ROTIHAI_QA_GPAY_SIMULATOR_ENABLED",gate:"hosted",uncertainty:"Payment execution is never tested here."},
  {name:"Hosted QA image uploads",key:master,gate:"hosted",needs:["CLOUDINARY_CLOUD_NAME","CLOUDINARY_API_KEY","CLOUDINARY_API_SECRET"],uncertainty:"Upload permissions and storage readiness are unverified."},
  {name:"Web push configuration",key:"VAPID_PUBLIC_KEY",gate:"external",needs:["VAPID_PRIVATE_KEY"],uncertainty:provider},
  {name:"Customer push",key:"MOBILE_PUSH_ENABLED",gate:"external",uncertainty:provider},
  {name:"Chef push",key:"CHEF_PUSH_ENABLED",gate:"external",needs:["CHEF_EXPO_PROJECT_ID","CHEF_PUSH_KEY_HEX"],uncertainty:provider},
  {name:"Delivery push",key:"DELIVERY_PUSH_ENABLED",gate:"external",needs:["DELIVERY_EXPO_PROJECT_ID"],uncertainty:provider},
  {name:"Onboarding email",key:"ROTIHAI_ONBOARDING_EMAIL_ENABLED",gate:"pilot",needs:["ROTIHAI_ONBOARDING_ADMIN_ORIGIN","RESEND_API_KEY","ROTIHAI_ONBOARDING_EMAIL_FROM","ROTIHAI_ONBOARDING_EMAIL_RECIPIENTS","ROTIHAI_ONBOARDING_EMAIL_START_AT"],uncertainty:provider},
];

export function evaluateFeatures(rows: readonly EnvironmentRow[], timestamp:number, localWeb=false) {
  const byKey = new Map(rows.map(row=>[row.key,row]));
  const value = (key:string)=>byKey.get(key)?.value;
  const on = (key:string)=>byKey.get(key)?.on;
  // The redacted report cannot establish DB identity, live worker state or pending deploys.
  const marker = value("ROTIHAI_HOSTED_QA");
  const hosted = marker==="true";
  const mode = value("NODE_ENV");
  const dev = mode==="development" || mode==="test";
  return registry.map(spec=>{
    const {key,gate,web=[],uncertainty} = spec;
    const guide = environmentGuide(key);
    const missing:string[] = [], unknown:string[] = [], reasons:string[] = [];
    const row = byKey.get(key);
    const check = (k:string) => {
      const dep = byKey.get(k);
      if (!dep) unknown.push(k);
      else if (dep.issue || dep.on===false || ["Empty","Unset","Invalid","Other","false"].includes(dep.value)) missing.push(k);
    };
    const configured = !row ? "Unknown" : row.value==="Unset" ? "Unset" : row.value==="Empty" ? "Empty" :
      row.issue || ["Invalid","Other"].includes(row.value) ? "Invalid" :
      row.on===true ? "On" : row.on===false ? "Off" : "Configured";
    const webOnly = key.startsWith("VITE_");
    if (key==="ROTIHAI_DEV_STATIC_OTP_ENABLED" && (!dev || hosted)) reasons.push("Only permitted in a local fixture");
    const flagOff = row?.on===false;
    const hostedOnly = gate==="independent" || gate==="hosted";
    const pilot = gate==="pilot" || gate==="self" || gate==="onboarding" || gate==="drain";
    if (gate) {
      if (!marker || !mode) unknown.push("Runtime identity");
      else if (marker!=="Unset" && !hosted) reasons.push("Invalid hosted QA marker");
      else if (hosted) {
        if (mode!=="production" || value("ENABLE_VITE")!=="false") reasons.push("Hosted startup requirements not met");
        if (gate!=="independent" && gate!=="onboarding" && key!==master) check(master);
        if (gate==="onboarding" || gate==="self") check("ROTIHAI_QA_ONBOARDING_WRITES_ENABLED");
        if (gate==="otp" || key==="WHATSAPP_PROVIDER") check("ROTIHAI_QA_TEST_PHONES");
        if (key==="ROTIHAI_ONBOARDING_EMAIL_ENABLED") check("ROTIHAI_QA_TEST_EMAILS");
        if (gate==="drain" || hostedOnly || pilot) unknown.push("Hosted validation is not reported");
      } else if (hostedOnly || (pilot && (!dev || (gate==="drain" && mode!=="development")))) {
        reasons.push("Outside the permitted pilot environment");
      }
    }
    if (gate==="otp" && row?.value==="mock") {
      if (hosted || !dev) reasons.push("Mock OTP requires a local development or test request");
      check(key.replace("PROVIDER","MOCK_CODE"));
      check(key.replace("PROVIDER","MOCK_PHONES"));
    } else {
      spec.needs?.forEach(check);
      if (gate==="otp") { check(key); check("TWO_FACTOR_API_KEY"); }
    }
    if (key==="WHATSAPP_PROVIDER") {
      (row?.value==="evolution" ? ["EVOLUTION_GO_BASE_URL","EVOLUTION_GO_API_KEY","EVOLUTION_GO_INSTANCE"] :
        ["WHATSAPP_API_TOKEN","WHATSAPP_API_URL","WHATSAPP_PHONE_NUMBER_ID"]).forEach(check);
    } else if (row?.on===null && gate!=="sandbox" && gate!=="otp") check(key);
    if (gate==="sandbox" && row) {
      if (row?.value!=="cashfree_sandbox") reasons.push("Sandbox mode is not selected");
      if (value("CASHFREE_ENV")!=="sandbox") missing.push("CASHFREE_ENV");
      if (on("ROTIHAI_QA_GPAY_SIMULATOR_ENABLED")) reasons.push("Manual simulation conflicts with sandbox");
    }
    if (key==="ROTIHAI_QA_GPAY_SIMULATOR_ENABLED" && !["Unset","Empty","manual"].includes(value("ROTIHAI_ORDER_PAYMENT_PROVIDER")??""))
      reasons.push("Requires manual payment mode");
    if (gate==="self" && hosted && value("ROTIHAI_"+(key.includes("RIDER")?"RIDER":"PARTNER")+"_APPLICATION_ORIGIN")==="Unset") unknown.push("Cross-origin entry is unverified. Check the application origin or same-host access");
    const absentWeb = web.filter(k=>!(localWeb && k==="VITE_"+business) && on(k)===false);
    web.filter(k=>on(k)==null).forEach(k=>unknown.push(k));
    const status:Status = !row ? "Unknown" : flagOff ? "Disabled" :
      reasons.length || missing.length ? "Blocked" : unknown.length ? "Unknown" :
      absentWeb.length ? "Partially available" : uncertainty ? "Unknown" : "Enabled";
    if (!row) reasons.push("This API version does not report the setting");
    if (row?.issue) reasons.push("Reported format check failed");
    if (flagOff) reasons.unshift("The effective flag is off");
    if (missing.length) reasons.push("Required settings are missing, invalid or off");
    if (absentWeb.length) reasons.push("Web entry is unavailable in this build");
    return {name:spec.name,key,description:spec.name==="Hosted QA image uploads" ? "Accepts authenticated image uploads into QA storage." : guide.purpose,configured,status,
      missing:[...new Set([...missing,...absentWeb])], reasons:[...reasons,...unknown,...(uncertainty?[uncertainty]:[])],
      source:webOnly?"Compiled web flag":key==="ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED" && configured==="Unset"?"Legacy default (on unless false)":web.length?"API environment and compiled web flags":"API environment",
      service:webOnly?"Web":web.length?"API + web":"API",qa:guide.qa,production:guide.prod,
      restart:webOnly?"Rebuild and reload the web app":web.length?"Redeploy API or rebuild web for changed keys":"Redeploy API to apply environment edits",
      eligibility:spec.candidate?"Review for migration":"Keep in deployment",timestamp};
  });
}
