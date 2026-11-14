import type { Express, Response } from "express";
import { randomBytes } from "node:crypto";
import { storage } from "./storage";
import { generateAccessToken, generateRefreshToken, hashPassword } from "./userAuth";
import { checkCustomerOtp, normalizeCustomerPhone, OtpError, sendCustomerOtp } from "./services/customerOtp";

// Local defense in addition to Twilio Verify limits. Configure shared edge/provider
// rate limits before running multiple server instances.
const limits = new Map<string, { count: number; until: number }>();
function consume(key: string, maximum: number, windowMs: number) {
  const now = Date.now();
  for (const [k, value] of limits) if (value.until <= now) limits.delete(k);
  const value = limits.get(key) || { count: 0, until: now + windowMs };
  if (value.count >= maximum || limits.size >= 20000) throw new OtpError(429, "Too many attempts. Please try again later.");
  value.count += 1;
  limits.set(key, value);
}
function replyError(res: Response, error: unknown) {
  const status = error instanceof OtpError ? error.status : 500;
  if (status === 429) res.setHeader("Retry-After", "60");
  res.status(status).json({ message: error instanceof OtpError ? error.message : "Unable to sign in. Please request a new code and try again." });
}

export function registerCustomerOtpRoutes(app: Express) {
  app.post("/api/user/otp/send", async (req, res) => {
    try {
      consume(`send-ip:${req.ip}`, 10, 10 * 60_000);
      const phone = normalizeCustomerPhone(req.body?.phone);
      consume(`send-phone:${phone}`, 5, 60 * 60_000);
      consume(`cooldown:${phone}`, 1, 60_000);
      res.json(await sendCustomerOtp(phone));
    } catch (error) { replyError(res, error); }
  });

  app.post("/api/user/otp/verify", async (req, res) => {
    try {
      consume(`verify-ip:${req.ip}`, 30, 10 * 60_000);
      const phone = normalizeCustomerPhone(req.body?.phone);
      consume(`verify-phone:${phone}`, 10, 10 * 60_000);
      await checkCustomerOtp(phone, req.body?.code);
      // No account lookup, creation or session issuance before provider approval.
      let user = await storage.getUserByPhone(phone);
      let isNewUser = false;
      if (!user) {
        const passwordHash = await hashPassword(randomBytes(32).toString("hex"));
        try {
          user = await storage.createUser({ name: "Customer", phone, email: null,
            address: null, passwordHash, referralCode: null, walletBalance: 0,
            latitude: null, longitude: null });
          isNewUser = true;
        } catch (error) {
          // An existing account may have been created by another verified flow.
          user = await storage.getUserByPhone(phone);
          if (!user) throw error;
        }
      }
      await storage.updateUserLastLogin(user.id);
      res.json({
        user: { id: user.id, name: user.name, phone: user.phone, email: user.email,
          address: user.address, latitude: user.latitude, longitude: user.longitude,
          walletBalance: user.walletBalance, referralCode: user.referralCode },
        accessToken: generateAccessToken(user), refreshToken: generateRefreshToken(user),
        isNewUser: isNewUser || user.name === "Customer",
      });
    } catch (error) { replyError(res, error); }
  });
}
