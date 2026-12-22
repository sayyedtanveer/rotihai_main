import type { Express, Response } from "express";
import { registerWorkforceEmailSignIn } from "./workforceEmailSignIn";
import { generateAccessToken, generateRefreshToken, verifyPassword, hashPassword, partnerDashboardAvailable, requirePartner, type AuthenticatedPartnerRequest } from "./partnerAuth";
import { storage } from "./storage";

export function registerPartnerAccountRoutes(app: Express) {
  async function finishSignIn(res: Response, partner: NonNullable<Awaited<ReturnType<typeof storage.getPartnerById>>>) {
    const chef = await storage.getChefById(partner.chefId);
    if (!chef) return res.status(500).json({ message: "Account configuration error. Please contact admin." });
    if (!await partnerDashboardAvailable(partner.chefId)) {
      return res.status(403).json({ message: "Your kitchen is awaiting activation. Continue your application to check its status." });
    }
    await storage.updatePartnerLastLogin(partner.id);
    res.cookie("partnerRefreshToken", generateRefreshToken(partner), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    return res.json({
      accessToken: generateAccessToken(partner),
      partner: { id: partner.id, username: partner.username, chefId: partner.chefId, chefName: chef.name },
    });
  }

  registerWorkforceEmailSignIn(app, "/api/partner/auth/email-code", "partner", async (_req, res, id) => {
    const partner = await storage.getPartnerById(id);
    if (!partner) return res.status(401).json({ message: "We could not verify those sign-in details." });
    return finishSignIn(res, partner);
  }, { allowSetup: true });

  // Partner auth routes
  app.post("/api/partner/auth/login", async (req, res) => {
    try {
      const { username, password } = req.body;
      console.log("🔐 Partner login attempt:", { username });

      // Validate input
      if (!username || typeof username !== 'string' || username.trim().length === 0) {
        console.log("❌ Invalid username");
        res.status(400).json({ message: "Valid username is required" });
        return;
      }

      if (!password || typeof password !== 'string' || password.length === 0) {
        console.log("❌ Invalid password");
        res.status(400).json({ message: "Valid password is required" });
        return;
      }

      const trimmedUsername = username.trim().toLowerCase();

      const partner = await storage.getPartnerByUsername(trimmedUsername);
      if (!partner) {
        console.log("❌ Partner not found:", trimmedUsername);
        res.status(401).json({ message: "Invalid credentials" });
        return;
      }

      console.log("✅ Partner found:", { id: partner.id, username: partner.username });

      // Verify password hash exists
      if (!partner.passwordHash) {
        console.log("❌ No password hash found for partner:", trimmedUsername);
        res.status(500).json({ message: "Account configuration error. Please contact admin." });
        return;
      }

      const isValid = await verifyPassword(password, partner.passwordHash);
      console.log("🔑 Password verification:", isValid);

      if (!isValid) {
        console.log("❌ Invalid password for:", trimmedUsername);
        res.status(401).json({ message: "Invalid credentials" });
        return;
      }

      return await finishSignIn(res, partner);
    } catch (error: any) {
      console.error("❌ Partner login error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Partner token refresh
  app.post("/api/partner/auth/refresh", async (req, res) => {
    try {
      const refreshToken = req.cookies.partnerRefreshToken;

      if (!refreshToken) {
        res.status(401).json({ message: "No refresh token provided" });
        return;
      }

      const { verifyToken: verifyPartnerToken } = await import("./partnerAuth");
      const payload = verifyPartnerToken(refreshToken);

      if (!payload) {
        res.status(401).json({ message: "Invalid or expired refresh token" });
        return;
      }

      const partner = await storage.getPartnerById(payload.partnerId);
      if (!partner) {
        res.status(404).json({ message: "Partner not found" });
        return;
      }

      if (!await partnerDashboardAvailable(partner.chefId)) return res.status(403).json({ message: "Your kitchen is awaiting activation." });
      const newAccessToken = generateAccessToken(partner);

      console.log("✅ Partner token refreshed:", partner.username);
      res.json({ accessToken: newAccessToken });
    } catch (error) {
      console.error("Partner token refresh error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Get partner profile
  app.get("/api/partner/profile", requirePartner(), async (req, res) => {
    try {
      const partnerReq = req as AuthenticatedPartnerRequest;
      const partner = await storage.getPartnerById(partnerReq.partner!.partnerId);

      if (!partner) {
        res.status(404).json({ message: "Partner not found" });
        return;
      }

      const chef = await storage.getChefById(partner.chefId);

      res.json({
        id: partner.id,
        username: partner.username,
        email: partner.email,
        profilePictureUrl: partner.profilePictureUrl,
        chefId: partner.chefId,
        chefName: chef?.name || "",
        lastLoginAt: partner.lastLoginAt,
        createdAt: partner.createdAt,
      });
    } catch (error) {
      console.error("Get partner profile error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Update partner profile
  app.put("/api/partner/profile", requirePartner(), async (req, res) => {
    try {
      const partnerReq = req as AuthenticatedPartnerRequest;
      const { email, profilePictureUrl } = req.body;

      if (email && (typeof email !== 'string' || !email.includes('@'))) {
        res.status(400).json({ message: "Valid email is required" });
        return;
      }

      if (profilePictureUrl && typeof profilePictureUrl !== 'string') {
        res.status(400).json({ message: "Profile picture URL must be a string" });
        return;
      }

      const partner = await storage.getPartnerById(partnerReq.partner!.partnerId);
      if (!partner) {
        res.status(404).json({ message: "Partner not found" });
        return;
      }

      const updateData: any = {};
      if (email) updateData.email = email;
      if (profilePictureUrl !== undefined) updateData.profilePictureUrl = profilePictureUrl;

      await storage.updatePartner(partner.id, updateData);

      const updatedPartner = await storage.getPartnerById(partner.id);
      const chef = await storage.getChefById(updatedPartner!.chefId);

      res.json({
        id: updatedPartner!.id,
        username: updatedPartner!.username,
        email: updatedPartner!.email,
        profilePictureUrl: updatedPartner!.profilePictureUrl,
        chefId: updatedPartner!.chefId,
        chefName: chef?.name || "",
        lastLoginAt: updatedPartner!.lastLoginAt,
        createdAt: updatedPartner!.createdAt,
      });
    } catch (error) {
      console.error("Update partner profile error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Change partner password
  app.put("/api/partner/change-password", requirePartner(), async (req, res) => {
    try {
      const partnerReq = req as AuthenticatedPartnerRequest;
      const { currentPassword, newPassword } = req.body;

      if (!currentPassword || !newPassword) {
        res.status(400).json({ message: "Current password and new password are required" });
        return;
      }

      if (newPassword.length < 6) {
        res.status(400).json({ message: "New password must be at least 6 characters" });
        return;
      }

      const partner = await storage.getPartnerById(partnerReq.partner!.partnerId);
      if (!partner || !partner.passwordHash) {
        res.status(404).json({ message: "Partner not found" });
        return;
      }

      const isValid = await verifyPassword(currentPassword, partner.passwordHash);
      if (!isValid) {
        res.status(401).json({ message: "Current password is incorrect" });
        return;
      }

      const newPasswordHash = await hashPassword(newPassword);
      await storage.updatePartner(partner.id, { passwordHash: newPasswordHash });

      res.json({ message: "Password changed successfully" });
    } catch (error) {
      console.error("Change partner password error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });
}
