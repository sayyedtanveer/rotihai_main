import { businessOn, managedChoices } from "../businessSwitchState";
import { hostedFeatures } from "../hostedQaPolicy";

export function whatsappOtpConfigured(env: NodeJS.ProcessEnv) {
  return env.WHATSAPP_CUSTOMER_OTP_ENABLED === "true" && env.WHATSAPP_PROVIDER !== "evolution" &&
    !!env.ROTIHAI_QA_TEST_PHONES?.trim() && !!env.WHATSAPP_API_TOKEN?.trim() &&
    /^\d{5,24}$/.test(env.WHATSAPP_PHONE_NUMBER_ID ?? "");
}

export function qaApplicantWhatsAppConfigured(env: NodeJS.ProcessEnv) {
  return hostedFeatures(env) && env.WHATSAPP_PHONE_NUMBER_ID === "1487363457788833" && whatsappOtpConfigured(env);
}

export function smsOtpConfigured(env: NodeJS.ProcessEnv) {
  const key = env.TWO_FACTOR_API_KEY?.trim() ?? "";
  const template = env.TWO_FACTOR_OTP_TEMPLATE?.trim() ?? "";
  return (env.CUSTOMER_OTP_PROVIDER ?? "2factor") === "2factor" &&
    /^[a-z0-9-]{24,128}$/i.test(key) && /^[\w-]{1,80}$/.test(template) &&
    !/YOUR|REPLACE/i.test(key+template);
}

// No phone lookup or provider secrets. Legacy callers keep their existing transport.
export function customerOtpOptions() {
  if (!businessOn("customerCode")) return {preferred:"paused", smsFallback:false};
  if (process.env.WHATSAPP_CUSTOMER_OTP_ENABLED !== "true")
    return {preferred:"default", smsFallback:false};
  if (!hostedFeatures() || !managedChoices() || !businessOn("whatsapp",false) ||
      !whatsappOtpConfigured(process.env)) return {preferred:"paused", smsFallback:false};
  return {preferred:"whatsapp", smsFallback:businessOn("customerSms",false) && smsOtpConfigured(process.env)};
}
