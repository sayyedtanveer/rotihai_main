import { businessOn } from "./businessSwitchState";
import type { Express, Request, Response } from "express";
import { randomBytes, randomUUID } from "node:crypto";
import { storage } from "./storage";
import { generateAccessToken, generateRefreshToken, hashPassword } from "./userAuth";
import { checkCustomerOtp, normalizeCustomerPhone, otpCodeLength, OtpError, sendCustomerOtp } from "./services/customerOtp";

import { directLoopbackOtpRequest } from "./services/sharedDevOtp";
import { customerOtpOptions } from "./services/customerOtpPolicy";

const cooldownMs = 60_000;
const expiryMs = 5 * 60_000;
type Challenge = Awaited<ReturnType<typeof sendCustomerOtp>> & {
  id: string; expiresAt: number; attempts: number; busy: boolean;
};

function replyError(res: Response, error: unknown) {
  const status = error instanceof OtpError ? error.status : 500;
  if (status === 429) res.setHeader("Retry-After", "60");
  res.status(status).json({ message: error instanceof OtpError ? error.message : "Unable to sign in. Please request a new code and try again." });
}

function loopback(req: Request) {
  if (process.env.ROTIHAI_DEV_STATIC_OTP_ENABLED === "true") return directLoopbackOtpRequest(req);
  const localAddresses = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];
  return localAddresses.includes(req.ip ?? "") && localAddresses.includes(req.socket?.remoteAddress ?? "") &&
    !req.headers?.forwarded && !req.headers?.["x-forwarded-for"];
}

export function registerCustomerOtpRoutes(app: Express) {
  const limits = new Map<string, { count: number; until: number }>();
  const challenges = new Map<string, Challenge>();
  // A provider error can permit a later SMS request, never authentication.
  const fallbackTickets = new Map<string, {id:string; expiresAt:number}>();
  const sending = new Set<string>();

  function consume(key: string, maximum: number, windowMs: number) {
    const now = Date.now();
    const prior = limits.get(key);
    const value = prior && prior.until > now ? prior : { count: 0, until: now + windowMs };
    if (limits.size >= 20000) {
      for (const [k, entry] of limits) if (entry.until <= now) limits.delete(k);
    }
    if (value.count >= maximum || (!limits.has(key) && limits.size >= 20000)) {
      throw new OtpError(429, "Too many attempts. Please try again later.");
    }
    value.count += 1;
    limits.set(key, value);
    return value;
  }

  function limitClient(req: Request, action: "send" | "verify", max: number) {
    consume(`${action}-ip:${req.ip}`, max, 10 * 60_000);
    const device = req.get("X-RotiHai-Device");
    if (device && /^[a-z0-9-]{16,80}$/i.test(device)) consume(`${action}-device:${device}`, max, 10 * 60_000);
  }

  app.post("/api/user/otp/options", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(customerOtpOptions());
  });

  app.post("/api/user/otp/send", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      if (!businessOn("customerCode")) return res.status(503).json({message:"New sign-in codes are paused."});
      limitClient(req, "send", 10);
      const phone = normalizeCustomerPhone(req.body?.phone);
      const channel = req.body?.channel;
      if (channel !== undefined && channel !== "whatsapp" && channel !== "sms" && channel !== "default")
        throw new OtpError(400,"Choose an available sign-in method.");
      if (channel === "default" && customerOtpOptions().preferred !== "default")
        throw new OtpError(409,"Sign-in options changed. Request a new code.");
      if (channel === "sms") {
        const previous = challenges.get(phone);
        const ticket = previous?.mode==="whatsapp" ? previous : fallbackTickets.get(phone);
        if (!customerOtpOptions().smsFallback || !ticket ||
            ticket.expiresAt <= Date.now() || ticket.id !== req.body?.challengeId)
          throw new OtpError(403,"Request a WhatsApp code before switching to SMS.");
      }
      if (sending.has(phone) || challenges.get(phone)?.busy) throw new OtpError(429, "Please wait before requesting another code.");
      const cooldownKey = `cooldown:${phone}`;
      const phoneLimitKey = `send-phone:${phone}`;
      consume(cooldownKey, 1, cooldownMs);
      const phoneAttempts = consume(phoneLimitKey, 5, 60 * 60_000);
      const now = Date.now();
      for (const [key, entry] of challenges) if (entry.expiresAt <= now && !entry.busy) challenges.delete(key);
      for (const [key, entry] of fallbackTickets) if (entry.expiresAt <= now) fallbackTickets.delete(key);
      sending.add(phone);
      try {
        const provider = channel === "whatsapp" || channel === "sms"
          ? await sendCustomerOtp(phone, loopback(req), "customer", channel)
          : await sendCustomerOtp(phone, loopback(req));
        const id = randomUUID();
        fallbackTickets.delete(phone);
        challenges.set(phone, { ...provider, id, expiresAt: Date.now() + expiryMs, attempts: 0, busy: false });
        res.json({ challengeId: id, codeLength: otpCodeLength, retryAfterSeconds: cooldownMs / 1000 });
      } catch (error) {
        if (error instanceof OtpError && error.status===502 && channel==="whatsapp" &&
            req.body?.offerSms===true && customerOtpOptions().smsFallback) {
          challenges.delete(phone);
          const fallbackId=randomUUID();
          fallbackTickets.set(phone,{id:fallbackId,expiresAt:Date.now()+expiryMs});
          return res.status(502).json({message:error.message,code:"WHATSAPP_UNCONFIRMED",fallbackId,retryAfterSeconds:60});
        }
        // Configuration errors occur before any provider request. Keep counting the client attempt.
        if (error instanceof OtpError && error.status === 503) {
          limits.delete(cooldownKey);
          phoneAttempts.count -= 1;
          if (phoneAttempts.count === 0) limits.delete(phoneLimitKey);
        }
        throw error;
      } finally {
        sending.delete(phone);
      }
    } catch (error) { replyError(res, error); }
  });

  app.post("/api/user/otp/verify", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      limitClient(req, "verify", 30);
      const phone = normalizeCustomerPhone(req.body?.phone);
      consume(`verify-phone:${phone}`, 10, 10 * 60_000);
      const challenge = challenges.get(phone);
      if (!challenge || challenge.id !== req.body?.challengeId || challenge.expiresAt <= Date.now() || challenge.attempts >= 5) {
        throw new OtpError(400, "The code is invalid or expired. Request a new code.");
      }
      if (sending.has(phone) || challenge.busy) throw new OtpError(429, "Verification is already in progress.");
      challenge.busy = true;
      challenge.attempts += 1;
      try {
        await checkCustomerOtp(phone, req.body?.code, challenge, loopback(req));
        challenges.delete(phone);
        if (challenge.expiresAt <= Date.now()) throw new OtpError(400, "The code is invalid or expired. Request a new code.");
        const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 80) : "";
        const { user, isNewUser } = await storage.resolveVerifiedCustomer(phone, name || "Customer",
          () => hashPassword(randomBytes(32).toString("hex")));
        res.json({
          user: { id: user.id, name: user.name, phone: user.phone, email: user.email,
            address: user.address, latitude: user.latitude, longitude: user.longitude,
            walletBalance: user.walletBalance, referralCode: user.referralCode },
          accessToken: generateAccessToken(user, true, isNewUser), refreshToken: generateRefreshToken(user, true),
          isNewUser,
        });
      } finally {
        challenge.busy = false;
      }
    } catch (error) { replyError(res, error); }
  });
}
