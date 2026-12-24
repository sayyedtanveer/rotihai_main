import { businessOn, managedChoices } from "../businessSwitchState";
import { MetaCloud } from "../direct/provider";
import { customerOtpOptions } from "./customerOtpPolicy";
import { hostedFeatures, qaRecipientAllowed } from "../hostedQaPolicy";
import axios from "axios";
import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { sharedDevOtpEnabled } from "./sharedDevOtp";
import { configuredCustomerJwtSecret } from "../userAuth";

export class OtpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function normalizeCustomerPhone(value: unknown): string {
  const phone = typeof value === "string" ? value.trim().replace(/[\s()-]/g, "").replace(/^(?:\+91|91)(?=\d{10}$)/, "") : "";
  if (!/^[6-9]\d{9}$/.test(phone)) throw new OtpError(400, "Enter a valid Indian mobile number.");
  return phone;
}

const unavailable = () => new OtpError(503, "Phone verification is not configured.");
const invalidCode = () => new OtpError(400, "The code is invalid or expired. Request a new code.");
export const otpCodeLength = 6;

function configuration(phone: string, local: boolean, purpose: "customer" | "partner" | "rider") {
  if (!configuredCustomerJwtSecret()) throw unavailable();
  if (!qaRecipientAllowed("phone", phone)) throw unavailable();
  if (process.env.ROTIHAI_DEV_STATIC_OTP_ENABLED === "true" && process.env.NODE_ENV !== "production") {
    if (!local || !sharedDevOtpEnabled()) throw unavailable();
    const code = process.env.ROTIHAI_DEV_STATIC_OTP_CODE ?? "";
    const allowlist = (process.env.ROTIHAI_DEV_STATIC_OTP_ALLOWLIST ?? "").split(",").map(value => value.trim());
    const numberPattern = process.env.ROTIHAI_OPS_USB_PILOT === "true" ? /^[6-9]\d{9}$/ : /^90000000\d{2}$/;
    if (!/^\d{6}$/.test(code) || !allowlist.every(value => numberPattern.test(value)) ||
        !allowlist.includes(phone)) throw unavailable();
    return { mode: "mock", code } as const;
  }
  const partner = purpose === "partner";
  const rider = purpose === "rider";
  const mode = rider ? process.env.ROTIHAI_RIDER_OTP_PROVIDER : partner ? process.env.ROTIHAI_PARTNER_OTP_PROVIDER : process.env.CUSTOMER_OTP_PROVIDER;
  if (mode === "mock") {
    if (!local || !["development", "test"].includes(process.env.NODE_ENV || "")) throw unavailable();
    const code = rider ? process.env.ROTIHAI_RIDER_OTP_MOCK_CODE : partner ? process.env.ROTIHAI_PARTNER_OTP_MOCK_CODE : process.env.CUSTOMER_OTP_MOCK_CODE;
    const phones = rider ? process.env.ROTIHAI_RIDER_OTP_MOCK_PHONES : partner ? process.env.ROTIHAI_PARTNER_OTP_MOCK_PHONES : process.env.CUSTOMER_OTP_MOCK_PHONES;
    if (!/^\d{6}$/.test(code || "") || !phones?.split(",").map(p => p.trim()).includes(phone)) throw unavailable();
    return { mode, code: code! } as const;
  }
  const key = process.env.TWO_FACTOR_API_KEY?.trim();
  const template = (rider ? process.env.ROTIHAI_RIDER_OTP_TEMPLATE : partner ? process.env.ROTIHAI_PARTNER_OTP_TEMPLATE : process.env.TWO_FACTOR_OTP_TEMPLATE)?.trim();
  if ((mode ?? (managedChoices() ? "2factor" : undefined)) !== "2factor" || !key || !/^[a-z0-9-]{24,128}$/i.test(key) || /YOUR|REPLACE/i.test(key) ||
      !template || !/^[\w-]{1,80}$/.test(template) || /YOUR|REPLACE/i.test(template)) throw unavailable();
  return { mode:"2factor", key, template } as const;
}

async function providerRequest(key: string, path: string, verifying = false) {
  try {
    const result = await axios.get<{ Status?: string; Details?: string }>(
      `https://2factor.in/API/V1/${encodeURIComponent(key)}/SMS/${path}`,
      { timeout: 8000, maxRedirects: 0, headers: { "Cache-Control": "no-store" } },
    );
    return result.data;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      if (error.response?.status === 429) throw new OtpError(429, "Too many attempts. Please try again later.");
      if (verifying && error.response?.data?.Status === "Error" &&
          /^OTP (?:Mismatch|Not Matched|Expired)$/i.test(error.response.data.Details || "")) throw invalidCode();
    }
    throw new OtpError(502, "Phone verification is temporarily unavailable. Please try again.");
  }
}

// Process-local, like the existing five-minute, single-use challenge store.
const otpKey = randomBytes(32);
type Purpose = "customer" | "partner" | "rider";
function digest(purpose: Purpose, phone: string, session: string, code: string) {
  return createHmac("sha256", otpKey).update([purpose, phone, session, code].join(":")).digest();
}

function whatsappSettings(phone: string) {
  const id = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_API_TOKEN?.trim();
  if (!hostedFeatures() || !managedChoices() || !businessOn("whatsapp", false) ||
      process.env.WHATSAPP_CUSTOMER_OTP_ENABLED !== "true" || process.env.WHATSAPP_PROVIDER === "evolution" ||
      !configuredCustomerJwtSecret() || !/^[6-9]\d{9}$/.test(phone) || !qaRecipientAllowed("phone", phone) ||
      !id || !/^\d{5,24}$/.test(id) || !token) throw unavailable();
  return {id, token};
}

function qaApplicantChannel(purpose: Purpose) {
  return purpose !== "customer" && hostedFeatures() && managedChoices() &&
    process.env.WHATSAPP_PHONE_NUMBER_ID === "1487363457788833" &&
    process.env.WHATSAPP_CUSTOMER_OTP_ENABLED === "true" &&
    businessOn("whatsapp", false) && businessOn(purpose === "rider" ? "riderCode" : "partnerCode");
}

async function sendWhatsApp(phone: string, purpose: Purpose = "customer") {
  const {id, token} = whatsappSettings(phone);
  return issueWhatsAppChallenge(phone, id, new MetaCloud("v25.0", async () => token, fetch), purpose);
}

// Transport-only helpers. Callers cannot insert a challenge into the authentication store.
export async function issueWhatsAppChallenge(phone: string, id: string, provider: MetaCloud, purpose: Purpose = "customer") {
  const session = randomUUID();
  const code = randomInt(1000000).toString().padStart(6, "0");
  const result = await provider.send({
    intent:session, body:"Authentication", phoneId:id, recipient:"91"+phone,
    template:{name:"rotihai_login_otp", language:"en", authenticationCode:code}
  });
  if (result.kind !== "sent") throw new OtpError(502, "WhatsApp verification unavailable. Please try again later.");
  return {mode:"whatsapp" as const, session, purpose, proof:digest(purpose, phone, session, code)};
}

export function matchesWhatsAppProof(phone: string, code: string, challenge: Awaited<ReturnType<typeof issueWhatsAppChallenge>>) {
  return timingSafeEqual(digest(challenge.purpose, phone, challenge.session, code), challenge.proof);
}

export async function sendCustomerOtp(phone: string, local: boolean, purpose: "customer" | "partner" | "rider" = "customer", channel: "default" | "whatsapp" | "sms" = "default") {
  if (!businessOn(purpose==="customer"?"customerCode":purpose==="partner"?"partnerCode":"riderCode"))
    throw new OtpError(503,"New sign-in codes are paused for this account type.");
  if (channel === "whatsapp") {
    if (purpose !== "customer") throw unavailable();
    return sendWhatsApp(phone);
  }
  if (channel === "sms" && (purpose !== "customer" || !customerOtpOptions().smsFallback)) throw unavailable();
  // Preserve configured SMS and local mocks. Never retry a sent or uncertain SMS via Meta.
  let config: ReturnType<typeof configuration>;
  try {
    config = configuration(phone, local, purpose);
  } catch (error) {
    if (error instanceof OtpError && error.status === 503 && channel === "default" && qaApplicantChannel(purpose)) {
      if (!qaRecipientAllowed("phone", phone)) throw new OtpError(503, "Use a registered QA test number or ask Admin to add it to the QA list.");
      return sendWhatsApp(phone, purpose);
    }
    throw error;
  }
  if (config.mode === "mock") return { mode: config.mode, session: randomUUID(), mockPhone: phone, mockPurpose: purpose };
  const result = await providerRequest(config.key, `+91${phone}/AUTOGEN/${encodeURIComponent(config.template)}`);
  if (result?.Status !== "Success" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(result.Details || "")) {
    throw new OtpError(502, "Could not send a verification code. Please try again.");
  }
  return { mode: config.mode, session: result.Details! };
}

export async function checkCustomerOtp(phone: string, code: unknown, challenge: Awaited<ReturnType<typeof sendCustomerOtp>>, local: boolean, purpose: "customer" | "partner" | "rider" = "customer") {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) throw new OtpError(400, "Enter the complete verification code.");
  if (challenge.mode === "whatsapp") {
    if (challenge.purpose !== purpose || (purpose !== "customer" && !qaApplicantChannel(purpose))) throw invalidCode();
    whatsappSettings(phone);
    if (!matchesWhatsAppProof(phone, code, challenge)) throw invalidCode();
    return;
  }
  const config = configuration(phone, local, purpose);
  if (config.mode !== challenge.mode) throw invalidCode();
  if (config.mode === "mock") {
    if (challenge.mockPhone !== phone || challenge.mockPurpose !== purpose) throw invalidCode();
    if (!timingSafeEqual(Buffer.from(config.code), Buffer.from(code))) throw invalidCode();
    return;
  }
  const result = await providerRequest(config.key, `VERIFY/${encodeURIComponent(challenge.session)}/${code}`, true);
  if (result?.Status !== "Success" || result.Details !== "OTP Matched") throw invalidCode();
}
