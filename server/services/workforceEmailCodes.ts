import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { businessOn } from "../businessSwitchState";
import { sendOperationsEmail } from "../emailService";
import { hostedRestricted, qaRecipientAllowed } from "../hostedQaPolicy";
import { OtpError } from "./customerOtp";

export const workforceEmail = z.string().trim().toLowerCase().email().max(254);
export const emailChallengeId = z.string().regex(/^[0-9a-f]{64}$/);
const windowMs = 15 * 60_000;
const expiresMs = 5 * 60_000;
const secret = randomBytes(32);
const genericFailure = () => new OtpError(400, "The email code is invalid or expired. Request a new code.");

export function workforceEmailEnabled() {
  return process.env.ROTIHAI_WORKFORCE_EMAIL_OTP_ENABLED === "true" &&
    !hostedRestricted() && businessOn("email") && Boolean(process.env.RESEND_API_KEY?.trim());
}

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

async function deliver(email: string, code: string, id: string) {
  await sendOperationsEmail({
    from: "RotiHai <noreply@rotihai.com>",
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
  send = deliver, now = Date.now, allowed = qaRecipientAllowed, enabled = workforceEmailEnabled,
}: {
  send?: typeof deliver;
  now?: () => number;
  allowed?: typeof qaRecipientAllowed;
  enabled?: () => boolean;
} = {}) {
  const limit = createLimit();
  const challenges = new Map<string, { context: T; proof: Buffer; expires: number; attempts: number; ready: boolean }>();

  return {
    async send(email: string, ip: string, context: T | null, privateResponse = false) {
      if (!enabled()) throw new OtpError(503, "Email verification is currently unavailable.");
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
          await send(email, code, id);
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
