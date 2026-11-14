import axios from "axios";

export class OtpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function normalizeCustomerPhone(value: unknown): string {
  if (typeof value !== "string") throw new OtpError(400, "Enter a valid Indian mobile number.");
  const phone = value.trim().replace(/^\+91/, "");
  if (!/^[6-9][0-9]{9}$/.test(phone)) throw new OtpError(400, "Enter a valid Indian mobile number.");
  return phone;
}

export function otpCodeLength(): number {
  const length = Number(process.env.TWILIO_VERIFY_CODE_LENGTH || 6);
  if (!Number.isInteger(length) || length < 4 || length > 10) throw new OtpError(503, "Phone verification is not configured.");
  return length;
}

async function verifyRequest(resource: "Verifications" | "VerificationCheck", values: Record<string, string>) {
  const account = process.env.TWILIO_ACCOUNT_SID;
  const secret = process.env.TWILIO_AUTH_TOKEN;
  const service = process.env.TWILIO_VERIFY_SERVICE_SID;
  if (!account || !secret || !service || !/^VA[a-fA-F0-9]{32}$/.test(service) || !process.env.JWT_SECRET) {
    throw new OtpError(503, "Phone verification is not configured.");
  }
  try {
    const response = await axios.post<{ status: string }>(
      `https://verify.twilio.com/v2/Services/${service}/${resource}`,
      new URLSearchParams(values).toString(),
      { auth: { username: account, password: secret }, timeout: 15000,
        headers: { "Content-Type": "application/x-www-form-urlencoded" } },
    );
    return response.data.status;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      if (error.response?.status === 429) throw new OtpError(429, "Too many attempts. Please try again later.");
      if (resource === "VerificationCheck" && [400, 404].includes(error.response?.status || 0)) {
        throw new OtpError(400, "The code is invalid or expired. Request a new code.");
      }
    }
    // Never expose provider errors, credentials, phone numbers or submitted codes.
    throw new OtpError(502, "Phone verification is temporarily unavailable. Please try again.");
  }
}

export async function sendCustomerOtp(phone: string) {
  const codeLength = otpCodeLength();
  const status = await verifyRequest("Verifications", { To: `+91${phone}`, Channel: "sms" });
  if (status !== "pending") throw new OtpError(502, "Could not send a verification code. Please try again.");
  return { codeLength, retryAfterSeconds: 60 };
}

export async function checkCustomerOtp(phone: string, code: unknown) {
  if (typeof code !== "string" || !new RegExp(`^[0-9]{${otpCodeLength()}}$`).test(code)) {
    throw new OtpError(400, "Enter the complete verification code.");
  }
  const status = await verifyRequest("VerificationCheck", { To: `+91${phone}`, Code: code });
  if (status !== "approved") throw new OtpError(400, "The code is invalid or expired. Please try again.");
}
