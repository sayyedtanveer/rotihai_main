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
  const required = new Set(["DATABASE_URL","JWT_SECRET","SESSION_SECRET"]);
  if (qa) {
    for (const key of ["ROTIHAI_QA_SUPABASE_REF","ROTIHAI_PRODUCTION_SUPABASE_REFS",
      "ROTIHAI_QA_FRONTEND_ORIGINS","ROTIHAI_ONBOARDING_EVIDENCE_KEY","VITE_API_URL"]) required.add(key);
  } else {
    required.add("TWO_FACTOR_API_KEY");
    required.add("TWO_FACTOR_OTP_TEMPLATE");
  }
  if (!qa && enabled("CHEF_PUSH_ENABLED")) {
    required.add("CHEF_EXPO_PROJECT_ID");
    required.add("CHEF_PUSH_KEY_HEX");
  }
  if (!qa && enabled("DELIVERY_PUSH_ENABLED")) required.add("DELIVERY_EXPO_PROJECT_ID");
  if (enabled("VITE_ANDROID_APP_PROMOTION_ENABLED")) required.add("VITE_ANDROID_PLAY_STORE_URL");
  if (!qa && byKey.get("WHATSAPP_PROVIDER")?.value === "evolution") {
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
    } else if (qa && ["ROTIHAI_HOSTED_QA","ROTIHAI_QA_ONBOARDING_WRITES_ENABLED"].includes(key)) {
      if (!on) set("true");
    } else if (!qa && /^(ROTIHAI_HOSTED_QA|ROTIHAI_QA_|ROTIHAI_PRODUCTION_SUPABASE_REFS)/.test(key)) {
      if (value !== "Unset") remove();
    } else if (qa && /^(CASHFREE_|RESEND_|VAPID_|CLOUDINARY_|EXPO_|WHATSAPP_|EVOLUTION_GO_|ALLOW_PROD_DB_IN_DEV|ROTIHAI_ORDER_PAYMENT_PROVIDER|TWO_FACTOR_|.*_OTP_PROVIDER|.*_OTP_TEMPLATE|.*_EXPO_ACCESS_TOKEN)/.test(key)) {
      if (!absent) remove();
    } else if (onboarding.has(key)) {
      const expected = qa && !key.includes("SELF_ONBOARDING");
      if (on !== expected || value === "Invalid" || value === "Empty") set(String(expected));
    } else if (pilots.has(key)) {
      if (on || value === "Invalid" || value === "Empty") set("false");
    } else if (key.endsWith("_OTP_PROVIDER")) {
      if (value !== "2factor" && (qa || key === "CUSTOMER_OTP_PROVIDER")) set("2factor");
      else if (!qa && !absent && value !== "2factor") remove();
    } else if (key === "ROTIHAI_ORDER_PAYMENT_PROVIDER") {
      if (!absent && value !== "manual") set("manual");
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
