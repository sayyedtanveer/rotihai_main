import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import type { Request, Response, NextFunction } from "express";
import type { DeliveryPersonnel } from "@shared/schema";

const DEVELOPMENT_SECRET = "delivery-jwt-secret-change-in-production";
const configuredSecret = process.env.JWT_SECRET?.trim() ? process.env.JWT_SECRET : undefined;

function deliverySigningKey() {
  if (process.env.NODE_ENV !== "production") return configuredSecret ?? DEVELOPMENT_SECRET;
  if (!configuredSecret || configuredSecret === DEVELOPMENT_SECRET) {
    throw new Error("Delivery JWT signing key is not configured");
  }
  return configuredSecret;
}
// Delivery sessions: 90 days (only logout on explicit logout)
const JWT_EXPIRES_IN = "90d"; // Increased from 7d to 90d for persistent sessions
const REFRESH_TOKEN_EXPIRES_IN = "90d"; // Long-lived refresh token also 90d

export interface DeliveryTokenPayload {
  deliveryId: string;
  name: string;
  phone: string;
}

export interface AuthenticatedDeliveryRequest extends Request {
  delivery?: DeliveryTokenPayload;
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

function deliveryTokenPayload(deliveryPerson: DeliveryPersonnel): DeliveryTokenPayload {
  if (!deliveryPerson.phone) throw new Error("Delivery sign-in requires an assigned mobile number");
  return { deliveryId: deliveryPerson.id, name: deliveryPerson.name, phone: deliveryPerson.phone };
}

export function generateDeliveryToken(deliveryPerson: DeliveryPersonnel): string {
  return jwt.sign(deliveryTokenPayload(deliveryPerson), deliverySigningKey(), { expiresIn: JWT_EXPIRES_IN });
}

export function generateRefreshToken(deliveryPerson: DeliveryPersonnel): string {
  return jwt.sign(deliveryTokenPayload(deliveryPerson), deliverySigningKey(), { expiresIn: REFRESH_TOKEN_EXPIRES_IN });
}

export function verifyToken(token: string): DeliveryTokenPayload | null {
  try {
    const payload = jwt.verify(token, deliverySigningKey(), { algorithms: ["HS256"] });
    if (typeof payload === "string" || typeof payload.deliveryId !== "string" || !payload.deliveryId.trim() ||
        typeof payload.name !== "string" || typeof payload.phone !== "string" || !Number.isFinite(payload.exp)) return null;
    return payload as DeliveryTokenPayload;
  } catch {
    return null;
  }
}

export async function authorizeDeliveryToken(token: string): Promise<DeliveryTokenPayload | null> {
  const payload = verifyToken(token);
  if (!payload) return null;
  const { storage } = await import("./storage");
  const profile = await storage.getDeliveryPersonnelById(payload.deliveryId);
  return profile?.isActive === true ? payload : null;
}

export function requireDeliveryAuth() {
  return async (req: AuthenticatedDeliveryRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      return res.status(401).json({ message: "No token provided" });
    }

    let payload: DeliveryTokenPayload | null;
    try {
      payload = await authorizeDeliveryToken(header.slice(7));
    } catch {
      return res.status(503).json({ message: "Delivery authentication is temporarily unavailable" });
    }
    if (!payload) return res.status(401).json({ message: "Delivery session is invalid or inactive" });
    req.delivery = payload;
    next();
  };
}
