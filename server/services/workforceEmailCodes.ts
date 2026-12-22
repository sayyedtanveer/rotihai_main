import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { sendWorkforceSignInEmail, workforceEmailEnabled } from "../emailService";
import { workforceRecipientAllowed, workforceEmail } from "../emailService";
import { OtpError } from "./customerOtp";

export { workforceEmail };
export const emailChallengeId = z.string().regex(/^[0-9a-f]{64}$/);
const windowMs = 15 * 60_000;
const expiresMs = 5 * 60_000;
const secret = randomBytes(32);
const genericFailure = () => new OtpError(400, "The email code is invalid or expired. Request a new code.");

function createLimit() {
  const uses = new Map<string, { count: number; until: number }>();
  return (key: string, max: number, now: number, duration = windowMs) => {
    for (const [key, record] of uses) if (record.until <= now) uses.delete(key);
    const record = uses.get(key) ?? { count: 0, until: now + duration };
    if (record.count >= max || (!uses.has(key) && uses.size >= 4096)) {
      throw new OtpError(429, "Too many code requests. Wait a few minutes and try again.");
    }
    uses.set(key, { ...record, count: record.count + 1 });
  };
}

const limitDelivery = createLimit();

type PartnerPurpose = "registration" | "login";

export function partnerCodeMessage(code: string, purpose: PartnerPurpose) {
  if (!/^\d{6}$/.test(code)) throw new Error("Invalid verification code format");
  const action = purpose === "registration" ? "registration" : "sign-in";
  const title = "Your Partner " + action + " code";
  const safety = "Keep this code private. RotiHai will never ask you to share it. If you didn’t request it, you can ignore this email.";
  return {
    subject: "RotiHai Partner " + action + " code",
    text: title + "\n\n" + code + "\n\nExpires in 5 minutes.\n\n" + safety,
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#fff7ed;color:#38251b;font-family:Arial,sans-serif">
      <div style="max-width:440px;margin:24px auto;padding:24px;background:#fff;border:1px solid #f1dfcc;border-radius:18px">
        <div style="font-size:22px;font-weight:bold;color:#b63c12">RotiHai <span style="font-size:14px;color:#704b36">Partner</span></div>
        <h1 style="font-size:21px;margin:26px 0 16px">${title}</h1>
        <div dir="ltr" style="background:#fff4e7;border-radius:12px;text-align:center;padding:18px 0;font:bold 34px monospace;letter-spacing:3px;white-space:nowrap;user-select:all;-webkit-user-select:all">${code}</div>
        <p style="text-align:center;font-size:14px;color:#754124">Expires in <strong>5 minutes</strong></p>
        <p style="border-top:1px solid #f1dfcc;padding-top:16px;font-size:14px;line-height:1.55;color:#655349">${safety}</p>
      </div></body></html>`,
  };
}

async function deliver(email: string, code: string, id: string, purpose?: PartnerPurpose) {
  if (purpose) {
    await sendWorkforceSignInEmail({ to: email, ...partnerCodeMessage(code, purpose) }, "workforce-email-code:" + id);
    return;
  }
  await sendWorkforceSignInEmail({
    to: email,
    subject: "Your RotiHai verification code",
    text: "Your RotiHai verification code is " + code + ". It expires in 5 minutes. If you did not request this code, you can ignore this message.",
  }, "workforce-email-code:" + id);
}

function digest(id: string, code: string) {
  return createHmac("sha256", secret).update(id).update(code).digest();
}

/** A distinct store per role and action keeps codes scoped to their issuing flow. */
export function createWorkforceEmailCodes<T>({
  partnerPurpose, send = deliver, now = Date.now, allowed = workforceRecipientAllowed, enabled = workforceEmailEnabled,
}: {
  partnerPurpose?: PartnerPurpose;
  send?: typeof deliver;
  now?: () => number;
  allowed?: typeof workforceRecipientAllowed;
  enabled?: () => boolean;
} = {}) {
  const limit = createLimit();
  const challenges = new Map<string, { context: T; proof: Buffer; expires: number; attempts: number; ready: boolean }>();

  return {
    async send(email: string, ip: string, context: T | null, privateResponse = false) {
      if (!enabled()) throw new OtpError(503, "Email verification is currently unavailable.");
      email = workforceEmail.parse(email);
      const started = now();
      limit("send-ip:" + ip, 8, started);
      limit("send-address:" + email, 1, started, 30_000);
      limit("send-total:" + email, 3, started);

      const id = randomBytes(32).toString("hex");
      const response = { challenge: id, expiresIn: expiresMs / 1000 };
      const permitted = allowed("email", email);
      if (!permitted && !privateResponse) throw new OtpError(503, "Email verification is unavailable for this address.");
      if (!permitted || context === null) return response;

      for (const [key, record] of challenges) if (record.expires <= started) challenges.delete(key);
      if (challenges.size >= 1024) throw new OtpError(429, "Please wait and try again.");
      const code = randomInt(1_000_000).toString().padStart(6, "0");
      const record = { context, proof: digest(id, code), expires: started + expiresMs, attempts: 0, ready: false };
      challenges.set(id, record);
      const delivery = async () => {
        try {
          if (send === deliver) limitDelivery(email, 5, started);
          await send(email, code, id, partnerPurpose);
          record.ready = true;
        } catch {
          challenges.delete(id);
          if (!privateResponse) throw new OtpError(502, "Could not send an email code. Please try again.");
        }
      };
      if (privateResponse) void delivery();
      else await delivery();
      return response;
    },
    confirm(id: string, code: string, ip: string) {
      if (!enabled()) throw new OtpError(503, "Email verification is currently unavailable.");
      const checkedAt = now();
      limit("verify:" + ip, 25, checkedAt);
      const record = challenges.get(id);
      if (!record || !record.ready || record.expires <= checkedAt) throw genericFailure();
      record.attempts++;
      const matched = /^\d{6}$/.test(code) && timingSafeEqual(digest(id, code), record.proof);
      if (matched || record.attempts >= 5) challenges.delete(id);
      if (!matched) throw genericFailure();
      return record.context;
    },
  };
}
