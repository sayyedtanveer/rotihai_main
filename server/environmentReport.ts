import { observeQaParity } from "./qaFeatureParity";
import { z } from "zod";

const keys = [
  "ROTIHAI_QA_FEATURES_ENABLED",
  "ROTIHAI_QA_GPAY_SIMULATOR_ENABLED",
  "ROTIHAI_QA_TEST_PHONES",
  "ROTIHAI_QA_TEST_EMAILS",
  "ROTIHAI_HOSTED_QA",
  "ROTIHAI_QA_SUPABASE_REF",
  "ROTIHAI_PRODUCTION_SUPABASE_REFS",
  "ROTIHAI_QA_FRONTEND_ORIGINS",
  "ROTIHAI_QA_DB_CA_PEM",
  "ROTIHAI_QA_AGREEMENT_WRITES_ENABLED",
  "ROTIHAI_QA_ONBOARDING_WRITES_ENABLED",
  "ADMIN_WHATSAPP_PHONE",
  "ALLOW_PROD_DB_IN_DEV",
  "CASHFREE_ENV",
  "CASHFREE_PRODUCTION_CLIENT_ID",
  "CASHFREE_PRODUCTION_CLIENT_SECRET",
  "CASHFREE_PRODUCTION_NOTIFY_URL",
  "CASHFREE_PRODUCTION_RETURN_ORIGIN",
  "CASHFREE_SANDBOX_CLIENT_ID",
  "CASHFREE_SANDBOX_CLIENT_SECRET",
  "CASHFREE_SANDBOX_NOTIFY_URL",
  "CASHFREE_SANDBOX_RETURN_ORIGIN",
  "CHEF_EXPO_ACCESS_TOKEN",
  "CHEF_EXPO_PROJECT_ID",
  "CHEF_ORDER_ALARM_V1",
  "CHEF_PUSH_ENABLED",
  "CHEF_PUSH_KEY_HEX",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "CLOUDINARY_CLOUD_NAME",
  "CRAVING_ANALYTICS_ENABLED",
  "CRAVING_ANALYTICS_RETENTION_DAYS",
  "CUSTOMER_EXPO_PROJECT_ID",
  "CUSTOMER_OTP_MOCK_CODE",
  "CUSTOMER_OTP_MOCK_PHONES",
  "CUSTOMER_OTP_PROVIDER",
  "DATABASE_URL",
  "DELIVERY_EXPO_ACCESS_TOKEN",
  "DELIVERY_EXPO_PROJECT_ID",
  "DELIVERY_ORDER_ALARM_V1",
  "DELIVERY_PUSH_ENABLED",
  "ENABLE_VITE",
  "EVOLUTION_GO_API_KEY",
  "EVOLUTION_GO_BASE_URL",
  "EVOLUTION_GO_INSTANCE",
  "EXPO_ACCESS_TOKEN",
  "GOOGLE_MAPS_API_KEY",
  "JWT_SECRET",
  "MOBILE_PUSH_ENABLED",
  "NODE_ENV",
  "PORT",
  "RENDER_EXTERNAL_URL",
  "RESEND_API_KEY",
  "ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED",
  "ROTIHAI_BUSINESS_FINANCE_ENABLED",
  "ROTIHAI_BUSINESS_INVOICE_ISSUE_ENABLED",
  "ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED",
  "ROTIHAI_BUSINESS_ONBOARDING_ENABLED",
  "ROTIHAI_CHECKOUT_GST_ENABLED",
  "ROTIHAI_DEV_STATIC_OTP_ALLOWLIST",
  "ROTIHAI_DEV_STATIC_OTP_CODE",
  "ROTIHAI_DEV_STATIC_OTP_ENABLED",
  "ROTIHAI_GLOBAL_DELIVERY_PRICING_ENABLED",
  "ROTIHAI_GST_OFFICIAL_CHECKS_ENABLED",
  "ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED",
  "ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED",
  "ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED",
  "ROTIHAI_INVOICE_CHROMIUM",
  "ROTIHAI_LOCAL_QA_EVIDENCE",
  "ROTIHAI_LOCAL_QA_MODE",
  "ROTIHAI_MOCK_WEBHOOK_SECRET",
  "ROTIHAI_ONBOARDING_ADMIN_ORIGIN",
  "ROTIHAI_ONBOARDING_EMAIL_ENABLED",
  "ROTIHAI_ONBOARDING_EMAIL_FROM",
  "ROTIHAI_ONBOARDING_EMAIL_RECIPIENTS",
  "ROTIHAI_ONBOARDING_EMAIL_START_AT",
  "ROTIHAI_ONBOARDING_EVIDENCE_KEY",
  "ROTIHAI_ONBOARDING_RETENTION_DAYS",
  "ROTIHAI_ONBOARDING_RETENTION_POLICY_REFERENCE",
  "ROTIHAI_OPS_USB_PILOT",
  "ROTIHAI_ORDER_PAYMENT_PROVIDER",
  "ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED",
  "ROTIHAI_PARTNER_APPLICATION_ORIGIN",
  "ROTIHAI_PARTNER_OTP_MOCK_CODE",
  "ROTIHAI_PARTNER_OTP_MOCK_PHONES",
  "ROTIHAI_PARTNER_OTP_PROVIDER",
  "ROTIHAI_PARTNER_OTP_TEMPLATE",
  "ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED",
  "ROTIHAI_PAYMENT_PRODUCTION_DATABASE_URL",
  "ROTIHAI_PAYMENT_TEST_DATABASE_URL",
  "ROTIHAI_RIDER_APPLICATION_ORIGIN",
  "ROTIHAI_RIDER_OTP_MOCK_CODE",
  "ROTIHAI_RIDER_OTP_MOCK_PHONES",
  "ROTIHAI_RIDER_OTP_PROVIDER",
  "ROTIHAI_RIDER_OTP_TEMPLATE",
  "ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED",
  "ROTIHAI_SUBSCRIPTION_RIDER_AGREEMENTS_ENABLED",
  "SESSION_SECRET",
  "SMS_SETTINGS",
  "SUPPORT_PHONE",
  "TWO_FACTOR_API_KEY",
  "TWO_FACTOR_OTP_TEMPLATE",
  "VAPID_EMAIL",
  "VAPID_PRIVATE_KEY",
  "VAPID_PUBLIC_KEY",
  "VITE_MERCHANT_PHONE",
  "VITE_UPI_ID",
  "WHATSAPP_API_TOKEN",
  "WHATSAPP_API_URL",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_PROVIDER",
  "WHATSAPP_TEMPLATE_LANGUAGE",
  "WHATSAPP_TEMPLATE_ORDER_ADMIN",
  "WHATSAPP_TEMPLATE_PAYMENT_ADMIN"
] as const;

const modes: Record<string, string[]> = {
  NODE_ENV: ["development", "test", "production"],
  CASHFREE_ENV: ["sandbox", "production"],
  ROTIHAI_ORDER_PAYMENT_PROVIDER: ["manual", "mock", "cashfree_sandbox", "cashfree_production"],
  ROTIHAI_LOCAL_QA_MODE: ["preflight", "acceptance"],
  WHATSAPP_PROVIDER: ["evolution", "meta"],
};

// Only static explanations may leave the server, never validation errors containing inputs.
function formatIssue(key: string, raw: string | undefined, env: NodeJS.ProcessEnv) {
  if (!raw?.trim()) return "";
  const text = raw.trim();
  if (key === "TWO_FACTOR_API_KEY" && (!/^[a-z0-9-]{24,128}$/i.test(text) || /YOUR|REPLACE/i.test(text)))
    return "Invalid 2Factor key format. Use the issued key.";
  if (key.endsWith("_OTP_TEMPLATE") && (!/^[\w-]{1,80}$/.test(text) || /YOUR|REPLACE/i.test(text)))
    return "Use the registered template name, up to 80 letters, digits, underscores or hyphens.";
  if (key === "CHEF_PUSH_KEY_HEX" && !/^[a-f0-9]{64}$/i.test(raw)) return "Expected 64 hexadecimal characters.";
  if (key.endsWith("_EXPO_PROJECT_ID")) {
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(raw)) return "Expected a project UUID.";
    if (raw.toLowerCase() === env.CUSTOMER_EXPO_PROJECT_ID?.toLowerCase() && key !== "CUSTOMER_EXPO_PROJECT_ID" ||
        key === "DELIVERY_EXPO_PROJECT_ID" && raw.toLowerCase() === env.CHEF_EXPO_PROJECT_ID?.toLowerCase())
      return "Each app needs a distinct project ID.";
  }
  if (key === "ROTIHAI_ONBOARDING_EMAIL_FROM" && !z.string().email().safeParse(raw).success)
    return "Expected a sender email address.";
  if (key === "ROTIHAI_ONBOARDING_EMAIL_RECIPIENTS" && raw.split(",").some(item => !z.string().email().safeParse(item.trim()).success))
    return "Expected comma-separated recipient email addresses.";
  if (key === "ROTIHAI_ONBOARDING_EMAIL_START_AT" && !z.string().datetime({offset:true}).safeParse(raw).success)
    return "Expected an ISO date and time with timezone.";
  if (key === "ROTIHAI_ONBOARDING_ADMIN_ORIGIN" && (!z.string().url().safeParse(raw).success || !raw.startsWith("https://")))
    return "Expected an HTTPS admin URL.";
  return "";
}

export function environmentReport(env: NodeJS.ProcessEnv) {
  const rows = keys.map(key => {
    const raw = env[key];
    const flag = /(_ENABLED|_ALARM_V1|_VERIFIED)$/.test(key) ||
      ["ROTIHAI_HOSTED_QA","ENABLE_VITE","ALLOW_PROD_DB_IN_DEV","ROTIHAI_OPS_USB_PILOT","ROTIHAI_LOCAL_QA_EVIDENCE"].includes(key);
    const options = flag ? ["true","false"] : key.endsWith("_OTP_PROVIDER") ? ["mock","2factor"] : modes[key];
    const value = raw === undefined ? "Unset" : !raw.trim() ? "Empty" :
      !options ? "Configured" : options.includes(raw) ? raw : flag ? "Invalid" : "Other";
    const on = !flag ? null : key.endsWith("_DRAIN_ENABLED") ? raw !== "false" : raw === "true";
    const issue = key === "JWT_SECRET" && (raw?.trim().length ?? 0) < 32 ? "Self-onboarding requires at least 32 characters." :
      key === "ROTIHAI_ONBOARDING_EVIDENCE_KEY" && !/^[A-Za-z0-9+/]{43}=$/.test(raw ?? "") ? "Self-onboarding requires a valid Base64 evidence key." : formatIssue(key,raw,env);
    return {key, value, on, issue};
  });
  observeQaParity(env, rows);
  return rows;
}
