import type { Express } from "express";
import { generateAccessToken, generateRefreshToken, verifyPassword, hashPassword, partnerDashboardAvailable, requirePartner, type AuthenticatedPartnerRequest } from "./partnerAuth";
import { storage } from "./storage";

export function registerPartnerAccountRoutes(app: Express) {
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

      // Verify chef exists
      const chef = await storage.getChefById(partner.chefId);
      if (!chef) {
        console.log("❌ Chef not found for partner:", partner.chefId);
        res.status(500).json({ message: "Account configuration error. Please contact admin." });
        return;
      }

      if (!await partnerDashboardAvailable(partner.chefId)) return res.status(403).json({ message: "Your kitchen is awaiting activation. Continue your application to check its status." });

      await storage.updatePartnerLastLogin(partner.id);

      const accessToken = generateAccessToken(partner);
      const refreshToken = generateRefreshToken(partner);

      // Set refresh token in httpOnly cookie
      res.cookie("partnerRefreshToken", refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
      });

      // Get chef name (chef variable already declared above)
      const chefName = chef ? chef.name : "Unknown Chef";

      console.log("✅ Partner login successful:", partner.username, "Chef:", chefName);
      res.json({
        accessToken,
        partner: {
          id: partner.id,
          username: partner.username,
          chefId: partner.chefId,
          chefName: chefName
        }
      });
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
