import { storage, type StoredAdmin } from './storage';
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import type { Request, Response, NextFunction } from "express";

function signingSecret(): string {
  const value = process.env.JWT_SECRET;
  if (!value || value.trim().length < 32 || /change[-_ ]?in[-_ ]?production|change[-_ ]?me|^secret$/i.test(value)) {
    const error = new Error('Admin authentication configuration is unavailable');
    (error as any).code = 'AUTH_CONFIGURATION';
    throw error;
  }
  return value;
}
export function adminAccountEnabled(account: any): boolean {
  return !!account && account.isActive !== false && account.disabled !== true && !account.disabledAt && (['super_admin','manager','viewer'].includes(account.role) || (account.role === 'managed' && account.managed === true));
}
// Session persists for 90 days - only explicit logout will end session
const JWT_EXPIRES_IN = "90d"; // Admin/Partner/Delivery sessions: 90 days (only logout on explicit logout)
const REFRESH_TOKEN_EXPIRES_IN = "90d"; // Refresh token also 90 days

export interface AdminTokenPayload {
  adminId: string;
  username: string;
  email: string;
  role: string;
  sessionVersion?: number;
  purpose?: "access" | "refresh";
  managed?: boolean;
}

export interface AuthenticatedAdminRequest extends Request {
  admin?: AdminTokenPayload;
  adminAccess?: Record<string, string[]>;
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

export function generateAccessToken(admin: StoredAdmin): string {
  const payload: AdminTokenPayload = {
    adminId: admin.id,
    username: admin.username,
    email: admin.email,
    role: admin.role,
    sessionVersion: admin.sessionVersion ?? 0,
    purpose: "access",
  };
  return jwt.sign(payload, signingSecret(), { expiresIn: JWT_EXPIRES_IN });
}

export function generateRefreshToken(admin: StoredAdmin): string {
  const payload: AdminTokenPayload = {
    adminId: admin.id,
    username: admin.username,
    email: admin.email,
    role: admin.role,
    sessionVersion: admin.sessionVersion ?? 0,
    purpose: "refresh",
  };
  return jwt.sign(payload, signingSecret(), { expiresIn: REFRESH_TOKEN_EXPIRES_IN });
}

export function verifyToken(token: string): AdminTokenPayload | null {
  try {
    return jwt.verify(token, signingSecret(), { algorithms: ["HS256"] }) as AdminTokenPayload;
  } catch (error) {
    return null;
  }
}

export function adminSessionCurrent(account: StoredAdmin | undefined, payload: AdminTokenPayload, purpose: "access" | "refresh") {
  return adminAccountEnabled(account) && !account?.passwordHash?.startsWith("temporary:") &&
    (payload.sessionVersion ?? 0) === (account?.sessionVersion ?? 0) &&
    (!payload.purpose || payload.purpose === purpose);
}

export function requireAdmin(allowedRoles?: string[]) {
  return async (req: AuthenticatedAdminRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        message: "Session expired. Please log in again.",
        reason: "no_token",
      });
    }

    const token = authHeader.substring(7);

    try {
      const payload = jwt.verify(token, signingSecret(), { algorithms: ["HS256"] }) as AdminTokenPayload;

      if (!payload || typeof payload.adminId !== 'string' || !payload.adminId) return res.status(401).json({message:'Invalid admin identity',reason:'token_invalid'});
      let account;
      try { account = await storage.getAdminById(payload.adminId); }
      catch { return res.status(503).json({message:'Admin authorization is temporarily unavailable',reason:'authorization_unavailable'}); }
      if (!adminSessionCurrent(account, payload, "access")) return res.status(401).json({message:'Admin account is unavailable',reason:'account_unavailable'});
      // Token identifies the account; the current stored role authorizes it.
      payload.role = account!.role;
      payload.username = account!.username;
      payload.email = account!.email;
      payload.managed = account!.managed === true;
      if (payload.managed) {
        try {
          const { routeCapability } = await import("../shared/adminCapabilities");
          const { managedAccess, hasCapability } = await import("./adminAccessPolicy");
          const { db } = await import("@shared/db");
          const path = req.baseUrl + String(req.route?.path ?? "");
          const ownSession = ["/api/admin/auth/session", "/api/admin/auth/logout", "/api/admin/auth/change-password"].includes(path);
          const grants = await managedAccess(db, payload.adminId);
          const status = path === "/api/admin/business-operations/status" &&
            (hasCapability(payload, "finance.view", grants) || hasCapability(payload, "agreements.view", grants));
          const capability = routeCapability(req.method, path);
          if (!ownSession && !status && (!capability || !hasCapability(payload, capability, grants) ||
            (allowedRoles?.length === 1 && !["finance.approve", "finance.execute","catalog.delete","partners.delete","customers.delete","delivery.delete","marketing.delete"].includes(capability)))) {
            return res.status(403).json({ message: "Your assigned roles do not grant access to this action.", reason: "role_required" });
          }
          req.adminAccess = grants;
        } catch {
          return res.status(503).json({ message: "Admin authorization is temporarily unavailable.", reason: "authorization_unavailable" });
        }
      } else if (allowedRoles && !allowedRoles.includes(payload.role)) {
        return res.status(403).json({
          message: "You do not have permission to perform this action.",
          reason: "forbidden",
        });
      }

      req.admin = payload;
      next();
    } catch (error: any) {
      if (error.code === "AUTH_CONFIGURATION") return res.status(503).json({message:"Admin authentication is unavailable",reason:"auth_configuration"});

      // 🧠 Handle specific token errors
      if (error.name === "TokenExpiredError") {
        return res.status(401).json({
          message: "Session expired. Please log in again.",
          reason: "token_expired",
        });
      }

      if (error.name === "JsonWebTokenError") {
        return res.status(401).json({
          message: "Invalid authentication token. Please log in again.",
          reason: "token_invalid",
        });
      }

      // Generic fallback
      return res.status(401).json({
        message: "Authentication failed. Please log in again.",
        reason: "auth_failed",
      });
    }
  };
}

export function requireSuperAdmin() {
  return requireAdmin(["super_admin"]);
}

export function requireAdminOrManager() {
  return requireAdmin(["super_admin", "manager"]);
}

// Keep synchronous signature verification for legacy callers; protected streams
// additionally resolve the current account before registration.
export async function authorizeAdminToken(token: string): Promise<AdminTokenPayload | null> {
  const payload = verifyToken(token);
  if (!payload || typeof payload.adminId !== 'string') return null;
  const account = await storage.getAdminById(payload.adminId);
  if (!adminSessionCurrent(account, payload, "access") || account?.managed) return null;
  return { ...payload, role: account!.role, username: account!.username, email: account!.email };
}
