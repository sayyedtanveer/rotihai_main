
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import type { Request, Response, NextFunction } from "express";
import type { PartnerUser } from "@shared/schema";

const JWT_SECRET = process.env.JWT_SECRET || "your-secret-key-change-in-production";
// Partner sessions: 90 days (only logout on explicit logout)
const ACCESS_TOKEN_EXPIRY = "90d"; // Increased from 7d to 90d for persistent sessions
const REFRESH_TOKEN_EXPIRY = "90d"; // Also extended refresh token

export interface PartnerTokenPayload {
  partnerId: string;
  chefId: string;
  username: string;
}

export interface AuthenticatedPartnerRequest extends Request {
  partner?: PartnerTokenPayload;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function generateAccessToken(partner: PartnerUser): string {
  const payload: PartnerTokenPayload = {
    partnerId: partner.id,
    chefId: partner.chefId,
    username: partner.username,
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: ACCESS_TOKEN_EXPIRY });
}

export function generateRefreshToken(partner: PartnerUser): string {
  const payload: PartnerTokenPayload = {
    partnerId: partner.id,
    chefId: partner.chefId,
    username: partner.username,
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: REFRESH_TOKEN_EXPIRY });
}

export function verifyToken(token: string): PartnerTokenPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as PartnerTokenPayload;
  } catch {
    return null;
  }
}

export async function partnerDashboardAvailable(chefId: string) {
  const { db, sql } = await import("@shared/db");
  const result = await db.execute<{ available: boolean }>(sql`SELECT
    (coalesce(to_jsonb(c)->>'onboarding_required','false') <> 'true' OR c.is_active) AS available
    FROM public.chefs c WHERE c.id=${chefId}`);
  return result.rows[0]?.available === true;
}

export function requirePartner() {
  return async (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }

    const token = authHeader.substring(7);
    const payload = verifyToken(token);

    if (!payload?.partnerId || !payload.chefId) {
      res.status(401).json({ message: "Invalid or expired token" });
      return;
    }

    try {
      if (!await partnerDashboardAvailable(payload.chefId)) {
        return res.status(403).json({ message: "Your kitchen is awaiting activation. Continue your application to check its status." });
      }
    } catch {
      return res.status(503).json({ message: "Partner access is temporarily unavailable." });
    }
    (req as AuthenticatedPartnerRequest).partner = payload;
    next();
  };
}
