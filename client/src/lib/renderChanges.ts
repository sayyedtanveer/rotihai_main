import { environmentGuide } from "./environmentGuides";

export type EnvironmentRow = {
  key: string;
  value: string;
  on: boolean | null;
  issue: string;
};
export type Target = "QA" | "Production";

const onboarding = new Set([
  "ROTIHAI_BUSINESS_ONBOARDING_ENABLED", "ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED",
  "ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED", "ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED",
  "VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED", "VITE_ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED",
  "VITE_ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED",
]);
const pilots = new Set([
  "ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED",
  "ROTIHAI_BUSINESS_FINANCE_ENABLED", "ROTIHAI_BUSINESS_INVOICE_ISSUE_ENABLED",
  "ROTIHAI_CHECKOUT_GST_ENABLED", "ROTIHAI_GST_OFFICIAL_CHECKS_ENABLED",
  "ROTIHAI_ONBOARDING_EMAIL_ENABLED", "ROTIHAI_SUBSCRIPTION_RIDER_AGREEMENTS_ENABLED",
  "ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED", "ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED",
  "ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED",
]);

// Compare this deployment to a hosted Render profile. Local-only mocks and
// loopback payment databases cannot satisfy either hosted profile.
export function renderChanges(rows: EnvironmentRow[], target: Target) {
  const qa = target === "QA";
  const byKey = new Map(rows.map(row => [row.key, row]));
  const enabled = (key: string) => byKey.get(key)?.on === true;
  const required = new Set(["DATABASE_URL","JWT_SECRET","SESSION_SECRET","TWO_FACTOR_API_KEY","TWO_FACTOR_OTP_TEMPLATE"]);
  if (qa) {
    for (const key of ["ROTIHAI_QA_TEST_PHONES","ROTIHAI_QA_TEST_EMAILS","ROTIHAI_PARTNER_OTP_TEMPLATE",
      "ROTIHAI_RIDER_OTP_TEMPLATE","ROTIHAI_PARTNER_APPLICATION_ORIGIN","ROTIHAI_RIDER_APPLICATION_ORIGIN",
      "ROTIHAI_ONBOARDING_ADMIN_ORIGIN","ROTIHAI_ONBOARDING_EMAIL_FROM","ROTIHAI_ONBOARDING_EMAIL_RECIPIENTS",
      "ROTIHAI_ONBOARDING_EMAIL_START_AT","RESEND_API_KEY","CHEF_PUSH_KEY_HEX","CHEF_EXPO_PROJECT_ID",
      "DELIVERY_EXPO_PROJECT_ID","CUSTOMER_EXPO_PROJECT_ID","CLOUDINARY_CLOUD_NAME","CLOUDINARY_API_KEY",
      "CLOUDINARY_API_SECRET","VAPID_PUBLIC_KEY","VAPID_PRIVATE_KEY","ROTIHAI_QA_SUPABASE_REF","ROTIHAI_PRODUCTION_SUPABASE_REFS",
      "ROTIHAI_QA_FRONTEND_ORIGINS","ROTIHAI_ONBOARDING_EVIDENCE_KEY","VITE_API_URL","VITE_WS_URL"]) required.add(key);
    if (byKey.get("WHATSAPP_PROVIDER")?.value !== "evolution") {
      for (const suffix of ["API_TOKEN","API_URL","PHONE_NUMBER_ID"]) required.add("WHATSAPP_"+suffix);
    }
    if (byKey.get("ROTIHAI_ORDER_PAYMENT_PROVIDER")?.value === "cashfree_sandbox") {
      for (const suffix of ["CLIENT_ID","CLIENT_SECRET","RETURN_ORIGIN"]) required.add("CASHFREE_SANDBOX_"+suffix);
    }
  }
  if (!qa && enabled("CHEF_PUSH_ENABLED")) {
    required.add("CHEF_EXPO_PROJECT_ID");
    required.add("CHEF_PUSH_KEY_HEX");
  }
  if (!qa && enabled("DELIVERY_PUSH_ENABLED")) required.add("DELIVERY_EXPO_PROJECT_ID");
  if (enabled("VITE_ANDROID_APP_PROMOTION_ENABLED")) required.add("VITE_ANDROID_PLAY_STORE_URL");
  if (byKey.get("WHATSAPP_PROVIDER")?.value === "evolution") {
    for (const suffix of ["API_KEY","BASE_URL","INSTANCE"]) required.add("EVOLUTION_GO_"+suffix);
  }
  for (const group of [
    ["VAPID_PUBLIC_KEY","VAPID_PRIVATE_KEY"],
    ["CLOUDINARY_API_KEY","CLOUDINARY_API_SECRET","CLOUDINARY_CLOUD_NAME"],
    ["WHATSAPP_API_TOKEN","WHATSAPP_API_URL","WHATSAPP_PHONE_NUMBER_ID"],
  ]) {
    if (!qa && group.some(key => byKey.get(key)?.value === "Configured")) group.forEach(key => required.add(key));
  }

  const changes = new Map<EnvironmentRow,string>();
  for (const row of rows) {
    const {key,value,on,issue} = row;
    const absent = value === "Unset" || value === "Empty";
    const set = (expected: string) => changes.set(row, key+"="+expected);
    const remove = () => changes.set(row, "Remove "+key+" from Render Environment");
    if (key === "NODE_ENV") {
      if (value !== "production") set("production");
    } else if (qa && key === "ENABLE_VITE") {
      if (value !== "false") set("false");
    } else if (qa && ["ROTIHAI_HOSTED_QA","ROTIHAI_QA_FEATURES_ENABLED","ROTIHAI_QA_ONBOARDING_WRITES_ENABLED","ROTIHAI_QA_AGREEMENT_WRITES_ENABLED",
      "CHEF_PUSH_ENABLED","DELIVERY_PUSH_ENABLED","MOBILE_PUSH_ENABLED","CHEF_ORDER_ALARM_V1","DELIVERY_ORDER_ALARM_V1","CRAVING_ANALYTICS_ENABLED"].includes(key)) {
      if (!on) set("true");
    } else if (!qa && /^(ROTIHAI_HOSTED_QA|ROTIHAI_QA_|ROTIHAI_PRODUCTION_SUPABASE_REFS)/.test(key)) {
      if (value !== "Unset") remove();
    } else if (qa && key === "ROTIHAI_QA_GPAY_SIMULATOR_ENABLED") {
      if (on && byKey.get("ROTIHAI_ORDER_PAYMENT_PROVIDER")?.value === "cashfree_sandbox") set("false");
    } else if (qa && key === "ALLOW_PROD_DB_IN_DEV") {
      if (!absent) remove();
    } else if (qa && key === "ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED" && !on) {
      changes.set(row,"After approving V2 rates for hybrid tests, set "+key+"=true");
    } else if (onboarding.has(key) || pilots.has(key)) {
      if (on !== qa || value === "Invalid" || value === "Empty") {
        if (qa && key.includes("PREREQUISITES_VERIFIED")) changes.set(row,"Verify hybrid tables, triggers and policies before setting "+key+"=true");
        else if (qa && key.includes("HYBRID_DELIVERY_RUNTIME") && (!enabled("ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED") || !enabled("ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED"))) changes.set(row,"After verifying prerequisites, set "+key+"=true");
        else if (qa && key === "ROTIHAI_CHECKOUT_GST_ENABLED") changes.set(row,"Check approved tax rule coverage before setting "+key+"=true");
        else set(String(qa));
      }
    } else if (qa && (key === "CASHFREE_ENV" || key.startsWith("CASHFREE_SANDBOX_"))) {
      if (key === "CASHFREE_ENV" && value !== "sandbox" && !absent) remove();
      if (required.has(key) && absent) changes.set(row,"Set "+key+" to "+environmentGuide(key).qa);
    } else if (key.endsWith("_OTP_PROVIDER")) {
      if (value !== "2factor" && (qa || key === "CUSTOMER_OTP_PROVIDER")) set("2factor");
      else if (!qa && !absent && value !== "2factor") remove();
    } else if (key === "ROTIHAI_ORDER_PAYMENT_PROVIDER") {
      if (!absent && value !== "manual" && !(qa && value === "cashfree_sandbox")) set("manual");
      if (qa && (absent || value === "manual") && !enabled("ROTIHAI_QA_GPAY_SIMULATOR_ENABLED")) changes.set(row,"Configure cashfree_sandbox with sandbox credentials or enable the manual GPay simulator.");
    } else if (/^(CASHFREE_|ROTIHAI_PAYMENT_|ROTIHAI_MOCK_|ROTIHAI_LOCAL_QA_|ROTIHAI_DEV_STATIC_OTP_|VITE_LOCAL_|VITE_ROTIHAI_LOCAL_|ALLOW_PROD_DB_IN_DEV|ROTIHAI_OPS_USB_PILOT|ENABLE_VITE)/.test(key) || key.includes("_OTP_MOCK_")) {
      if (!absent && (on !== false || value === "Invalid" || key === "ENABLE_VITE")) remove();
    } else if (required.has(key) && (absent || issue)) {
      const guide = environmentGuide(key);
      const expected = qa ? guide.qa : guide.prod;
      changes.set(row, "Set "+key+" to "+expected);
    } else if (value === "Invalid" || value === "Other") {
      remove();
    }
  }
  return changes;
}

// Only export literal assignments produced by the comparison rules. Guidance,
// removal requests and private values must never become dotenv entries.
export function renderExport(changes: Map<EnvironmentRow, string>, scope: "All" | "API" | "Web" = "All") {
  const lines: string[] = [];
  const manual: string[] = [];
  for (const [row, action] of changes) {
    const service = row.key.startsWith("VITE_") ? "Web" : "API";
    if (scope !== "All" && scope !== service) continue;
    if (/^[A-Z][A-Z0-9_]*=(true|false|test|production|2factor|manual)$/.test(action)
        && action.startsWith(row.key + "=")) {
      lines.push(action);
    } else {
      manual.push(action);
    }
  }
  return { text: lines.join("\n"), count: lines.length, manual };
}
