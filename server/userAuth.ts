import { readTestSession } from "./qaTestProfile";
import jwt from "jsonwebtoken";
import { createHmac } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Request, Response, NextFunction } from "express";
import { sharedDevOtpEnabled } from "./services/sharedDevOtp";
import type { User } from "@shared/schema";

export function configuredCustomerJwtSecret() {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret || secret.length < 32 || /REPLACE|CHANGE.IN.PRODUCTION|YOUR.JWT.SECRET/i.test(secret)) return null;
  if (sharedDevOtpEnabled() || (process.env.CUSTOMER_OTP_PROVIDER === "mock" && ["development", "test"].includes(process.env.NODE_ENV || ""))) {
    return createHmac("sha256", secret).update("rotihai-local-customer-otp").digest("hex");
  }
  return secret;
}
const JWT_EXPIRES_IN = "7d";
const REFRESH_TOKEN_EXPIRES_IN = "30d";

export interface UserTokenPayload {
  userId: string;
  phone: string;
  name: string;
  phoneVerified?: true;
  referralSignup?: true;
  purpose?: "customer-access" | "customer-refresh";
}

export interface AuthenticatedUserRequest extends Request {
  authenticatedUser?: UserTokenPayload;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function generateAccessToken(user: User, phoneVerified = false, referralSignup = false): string {
  const payload: UserTokenPayload = {
    userId: user.id,
    phone: user.phone,
    name: user.name,
    ...(phoneVerified ? { phoneVerified: true } : {}),
    ...(phoneVerified && referralSignup ? { referralSignup: true } : {}),
  };
  return signCustomerToken({ ...payload, purpose: "customer-access" }, JWT_EXPIRES_IN);
}

export function generateRefreshToken(user: User, phoneVerified = false): string {
  const payload: UserTokenPayload = {
    userId: user.id,
    phone: user.phone,
    name: user.name,
    ...(phoneVerified ? { phoneVerified: true } : {}),
  };
  return signCustomerToken({ ...payload, purpose: "customer-refresh" }, REFRESH_TOKEN_EXPIRES_IN);
}

function signCustomerToken(payload: UserTokenPayload, expiresIn: "7d" | "30d"): string {
  const secret = configuredCustomerJwtSecret();
  if (!secret) throw new Error("Customer sessions are unavailable.");
  return jwt.sign(payload, secret, { expiresIn, algorithm: "HS256" });
}

export function verifyToken(token: string): UserTokenPayload | null {
  if (typeof token === "string" && token.startsWith("qat.")) return readTestSession(token);
  const secret = configuredCustomerJwtSecret();
  if (!secret) return null;
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] }) as UserTokenPayload & { iat?: number; exp?: number };
    if (!hasVerifiedCustomerPhone(payload) || !payload.userId || !payload.phone ||
        typeof payload.iat !== "number" || typeof payload.exp !== "number") return null;
    // Previous OTP tokens had no purpose. The existing access and refresh lifetimes differ.
    if (payload.purpose === undefined ? payload.exp - payload.iat !== 7 * 86400 : payload.purpose !== "customer-access") return null;
    return payload;
  } catch {
    return null;
  }
}

export function hasVerifiedCustomerPhone(user?: UserTokenPayload | null) {
  return Boolean(configuredCustomerJwtSecret()) && user?.phoneVerified === true;
}

export function requireUser() {
  return (req: AuthenticatedUserRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.setHeader('Content-Type', 'application/json');
      res.status(401).json({ message: "Authentication required. Please login." });
      return;
    }

    const token = authHeader.substring(7);
    const payload = verifyToken(token);

    if (!payload) {
      res.setHeader('Content-Type', 'application/json');
      res.status(401).json({ message: "Invalid or expired token. Please login again." });
      return;
    }

    req.authenticatedUser = payload;
    next();
  };
}
