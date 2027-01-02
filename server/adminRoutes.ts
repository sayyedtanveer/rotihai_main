import { hostedFeatures } from "./hostedQaPolicy";
import { registerOverviewHelp } from "./overviewHelp";
import { environmentReport } from "./environmentReport";
import { registerAdminPasswordRoutes, temporaryPrefix } from "./adminPasswords";
import { adminLoginLimit } from "./adminLoginLimit";
import { registerAdminAccessRoutes } from "./adminAccessRoutes";
import { registerOnboardingNotifications } from "./onboardingNotifications";
import { registerBusinessDashboard } from "./businessOperationsDashboard";
import { registerBusinessSettlementRoutes } from "./businessSettlementRoutes";
import { registerBusinessInvoiceRoutes } from "./businessInvoiceRoutes";
import { registerBusinessGstRoutes } from "./businessGstRegistry";
import { registerBusinessGstOfficialSources } from "./businessGstOfficialSources";
import { registerBusinessOperationsStatus } from "./businessOperationsStatus";
import { registerOnboardingAgreements } from "./onboardingAgreements";
import { registerBusinessReadinessRoutes } from "./businessReadiness";
import { registerPayoutEvidenceRoutes } from "./payoutEvidence";
import {recordVerifiedReceipt} from "./services/paymentReceipts";
import { parseMetadataCommand, CatalogMetadataError, metadataIsCurrent } from './catalogMetadata';
import type { Express } from "express";
import { DeliveryRateSettingError, storage } from "./storage";
import { hybridManaged } from "./hybridDeliveryEngine";
import { hybridReason, respondHybridDeliveryError, runHybridOrderAction } from "./hybridDeliveryRoutes";
import { publicGatewayMode } from "./services/gatewayProvider";
import fs from "fs/promises";
import path from "path";
import {
  hashPassword,
  verifyPassword,
  generateAccessToken,
  generateRefreshToken,
  requireAdmin,
  requireSuperAdmin,
  requireAdminOrManager,
  verifyToken,
  adminSessionCurrent,
  adminAccountEnabled,
  type AuthenticatedAdminRequest,
} from "./adminAuth";
// ✅ Import user token generators for customer accounts
import {
  generateAccessToken as generateUserAccessToken,
  generateRefreshToken as generateUserRefreshToken,
} from "./userAuth";
import { pool, db, walletSettings, referralRewards, orders, paymentSettings, deliveryAreas, deliveryTimeSlots } from "@shared/db";
import { adminLoginSchema, insertCategorySchema, insertProductSchema, insertProductVariantSchema, insertDeliveryTimeSlotsSchema, insertReferralRewardSchema, insertCouponSchema, chefUnavailability, chefPreorderSettings } from "@shared/schema";
import { fromZodError } from "zod-validation-error";
import { disconnectAdminClient, disconnectDeliveryClient, broadcastOrderUpdate, broadcastNewOrder, notifyDeliveryAssignment, cancelPreparedOrderTimeout, broadcastProductAvailabilityUpdate, broadcastChefStatusUpdate, broadcastSubscriptionAssignmentToPartner, broadcastSubscriptionUpdate, broadcastWalletUpdate, broadcastPreparedOrderToAvailableDelivery } from "./websocket";
import { editRiderRecord, listRiderRecords, removeUnusedRider, RiderRecordError, updateRiderRecord } from "./adminRiderRecords";
import { OtpError } from "./services/customerOtp";
import { eq, sql } from "drizzle-orm";
import { subscriptions } from "@shared/schema";
import { sendMissedDeliveryEmail, sendAdminOrderNotification, type AdminOrderNotificationParams } from "./emailService";
import { sendChefAssignmentNotification, sendDeliveryCompletedNotification, sendMissedDeliveryNotification, sendDeliveryAvailableNotification } from "./whatsappService";
import { buildRestaurantConfig, calculateRestaurantStatus, validateScheduleConfig } from "./utils/restaurantStatus";

import { invalidateCache, invalidateCachePrefix } from "./cache";
import { z } from "zod";
import { chefUnavailabilityService } from "./services/chefUnavailabilityService";
import {
  hasHybridPolicy,
  previewDeliveryCoverage,
  readGlobalDeliveryPricing,
  readHybridDeliveryPreview,
  readHybridDeliverySettings,
  sendHybridPolicyError,
  updateChefWithHybridGuard,
  validateNewChefType,
  writeGlobalHybridDeliverySettings,
  writeVendorHybridDeliverySettings,
} from "./adminHybridDelivery";
import { HybridPolicyError } from "@shared/hybridDeliveryPolicy";
import { ordinaryDeliveryPricingVersion } from "@shared/deliveryUtils";
import { BillingError } from "./billing";
import { registerBusinessOnboardingRoutes } from "./businessOnboardingRoutes";

class DeliveryAreaConflict extends Error {}

import { applyInstantOrderDecision, describeInstantApprovals } from "./services/instantOrderReleaseStore";
import { readInstantApprovalPolicy, saveInstantApprovalPolicy } from "./services/instantOrderEnrollment";

export function registerAdminRoutes(app: Express) {
  app.get("/api/admin/instant-order-policy", requireSuperAdmin(), async (_req, res) => {
    try { return res.json(await readInstantApprovalPolicy()); }
    catch { return res.status(503).json({ message: "Order approval settings are unavailable." }); }
  });
  app.put("/api/admin/instant-order-policy", requireSuperAdmin(), async (req, res) => {
    const policy = req.body;
    if (!policy || typeof policy !== "object" || Array.isArray(policy) ||
        Object.entries(policy).some(([type, required]) =>
          !["home", "restaurant"].includes(type) || typeof required !== "boolean")) {
      return res.status(400).json({ message: "Use true or false for supported business types only." });
    }
    try { await saveInstantApprovalPolicy(policy); return res.json(policy); }
    catch { return res.status(503).json({ message: "Order approval settings were not saved." }); }
  });
  app.get("/api/admin/environment", requireSuperAdmin(), (req: AuthenticatedAdminRequest, res) => {
    if (req.admin?.role !== "super_admin") return res.sendStatus(403);
    res.set("Cache-Control", "private, no-store").json(environmentReport(process.env));
  });
  registerOverviewHelp(app, pool, requireSuperAdmin());
  registerAdminPasswordRoutes(app);
  registerAdminAccessRoutes(app);
  registerBusinessOperationsStatus(app);
  registerOnboardingAgreements(app);
  registerBusinessDashboard(app);
  registerBusinessGstRoutes(app);
  registerBusinessGstOfficialSources(app);
  registerBusinessInvoiceRoutes(app);
  registerBusinessSettlementRoutes(app);
  registerBusinessOnboardingRoutes(app);
  registerBusinessReadinessRoutes(app);
  registerOnboardingNotifications(app);
  registerPayoutEvidenceRoutes(app);
  // ✅ Helper function: Check if date is a scheduled delivery day based on plan frequency
  function isDeliveryDay(date: Date, frequency: string, deliveryDays: string[]): boolean {
    if (!deliveryDays || deliveryDays.length === 0) return false;

    if (frequency === "monthly") {
      // For monthly: deliveryDays contains day numbers like ["1", "15"]
      const dayOfMonth = date.getDate().toString();
      return deliveryDays.includes(dayOfMonth);
    } else if (frequency === "weekly" || frequency === "daily") {
      // For weekly/daily: deliveryDays contains weekday names like ["monday", "tuesday", ...]
      const dayName = date.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
      return deliveryDays.includes(dayName);
    }

    return false;
  }

  // ✅ Helper function: Get next delivery date based on plan frequency
  function getNextDeliveryDate(fromDate: Date, frequency: string, deliveryDays: string[], maxDate?: Date): Date {
    const nextDate = new Date(fromDate);
    nextDate.setDate(nextDate.getDate() + 1);

    let attempts = 0;
    const maxAttempts = frequency === "monthly" ? 31 : 7;
    const limit = maxDate || new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

    while (attempts < maxAttempts) {
      if (nextDate > limit) {
        return nextDate; // Return even if past limit
      }
      if (isDeliveryDay(nextDate, frequency, deliveryDays)) {
        return nextDate;
      }
      nextDate.setDate(nextDate.getDate() + 1);
      attempts++;
    }

    // Fallback: return next date if no delivery day found
    return nextDate;
  }

  app.get("/api/admin/payment-evidence/:orderId", requireAdminOrManager(), async (req, res) => {
    const orderId = z.string().min(1).max(160).safeParse(req.params.orderId);
    if (!orderId.success) return res.status(400).json({ message: "Invalid order ID." });
    res.setHeader("Cache-Control", "private, no-store");
    try {
      const receipts = await db.execute(sql`SELECT provider, transaction_id, amount_paise, currency, settled_at, outcome, reason
        FROM payment_receipts WHERE order_id=${orderId.data} ORDER BY recorded_at DESC, transaction_id LIMIT 50`);
      const tables = await db.execute(sql`SELECT to_regclass('public.order_gateway_attempts') IS NOT NULL
        AND to_regclass('public.order_gateway_refunds') IS NOT NULL AS installed`);
      if (tables.rows[0]?.installed !== true) return res.json({ receipts: receipts.rows, gatewayLedgerAvailable: false, attempt: null, refunds: [] });
      const [attempt, refunds] = await Promise.all([
        db.execute(sql`SELECT provider, merchant_order_id, provider_order_id, amount_paise, last_payment_state, last_event_at
          FROM order_gateway_attempts WHERE order_id=${orderId.data}`),
        db.execute(sql`SELECT refund_id, provider_refund_id, amount_paise, state, created_at
          FROM order_gateway_refunds WHERE order_id=${orderId.data} ORDER BY created_at DESC, refund_id LIMIT 50`),
      ]);
      return res.json({ receipts: receipts.rows, gatewayLedgerAvailable: true, attempt: attempt.rows[0] ?? null, refunds: refunds.rows });
    } catch {
      return res.status(503).json({ message: "Saved payment evidence is unavailable." });
    }
  });

  // Admin Delivery Time Slots Management
  app.get("/api/admin/payment-reviews", requireAdminOrManager(), async (_req, res) => {
    try {
      const result = await db.execute(sql`SELECT order_id, provider, transaction_id, amount_paise, currency,
        settled_at, recorded_at, verified_by, outcome, reason FROM payment_receipts WHERE outcome <> 'confirmed'
        ORDER BY recorded_at`);
      res.json(result.rows);
    } catch {
      res.status(503).json({message:"Payment review queue unavailable."});
    }
  });

  app.get("/api/admin/delivery-slots", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const slots = await storage.getAllDeliveryTimeSlots();
      res.json(slots);
    } catch (error) {
      console.error("Error fetching delivery slots:", error);
      res.status(500).json({ message: "Failed to fetch delivery slots" });
    }
  });

  app.post("/api/admin/delivery-slots", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const validation = insertDeliveryTimeSlotsSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({ message: fromZodError(validation.error).toString() });
        return;
      }
      if (validation.data.endTime <= validation.data.startTime) {
        return res.status(400).json({ message: "End time must be after start time on the same day." });
      }
      const slot = await storage.createDeliveryTimeSlot(validation.data);
      res.status(201).json(slot);
    } catch (error) {
      console.error("Error creating delivery slot:", error);
      res.status(500).json({ message: "Failed to create delivery slot" });
    }
  });

  app.patch("/api/admin/delivery-slots/:id", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const validation = insertDeliveryTimeSlotsSchema.partial().safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({ message: fromZodError(validation.error).toString() });
        return;
      }
      const update = validation.data;
      const slot = await db.transaction(async tx => {
        const [current] = await tx.select().from(deliveryTimeSlots)
          .where(eq(deliveryTimeSlots.id, req.params.id)).for("update");
        if (!current) return undefined;
        if ((update.startTime !== undefined || update.endTime !== undefined) &&
            (update.endTime ?? current.endTime) <= (update.startTime ?? current.startTime)) return null;
        const [saved] = await tx.update(deliveryTimeSlots).set({ ...update, updatedAt: new Date() })
          .where(eq(deliveryTimeSlots.id, req.params.id)).returning();
        return saved;
      });
      if (slot === null) return res.status(400).json({ message: "End time must be after start time on the same day." });
      if (!slot) {
        res.status(404).json({ message: "Delivery slot not found" });
        return;
      }
      res.json(slot);
    } catch (error) {
      console.error("Error updating delivery slot:", error);
      res.status(500).json({ message: "Failed to update delivery slot" });
    }
  });

  app.delete("/api/admin/delivery-slots/:id", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const deleted = await storage.deleteDeliveryTimeSlot(req.params.id);
      if (!deleted) {
        res.status(404).json({ message: "Delivery slot not found" });
        return;
      }
      res.json({ message: "Delivery slot deleted" });
    } catch (error) {
      console.error("Error deleting delivery slot:", error);
      res.status(500).json({ message: "Failed to delete delivery slot" });
    }
  });

  app.post("/api/admin/auth/test-login", requireSuperAdmin(), (_req, res) => res.sendStatus(410));

  app.post("/api/admin/auth/login", adminLoginLimit(), async (req, res) => {
    try {
      const validation = adminLoginSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({ message: fromZodError(validation.error).toString() });
        return;
      }

      const { username, password } = validation.data;

      let admin;
      try {
        admin = await storage.getAdminByUsername(username);
      } catch {
        res.status(503).json({ message: "Login is temporarily unavailable." });
        return;
      }

      if (!admin) {
        res.status(401).json({ message: "Invalid credentials" });
        return;
      }

      const temporary = admin.passwordHash.startsWith(temporaryPrefix);
      const isPasswordValid = await verifyPassword(password, temporary ? admin.passwordHash.slice(temporaryPrefix.length) : admin.passwordHash);
      if (!isPasswordValid) {
        res.status(401).json({ message: "Invalid credentials" });
        return;
      }

      if (!adminAccountEnabled(admin)) return res.status(401).json({message:"Admin account is unavailable"});
      if (temporary) return res.json({passwordChangeRequired:true});
      await storage.updateAdminLastLogin(admin.id);
      const accessToken = generateAccessToken(admin);
      const refreshToken = generateRefreshToken(admin);

      res.cookie("refreshToken", refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.json({
        accessToken,
        admin: {
          id: admin.id,
          username: admin.username,
          email: admin.email,
          role: admin.role,
        },
      });
    } catch {
      res.status(500).json({ message: "Login failed" });
    }
  });

  app.post("/api/admin/auth/logout", requireAdmin(), (req, res) => {
    res.clearCookie("refreshToken");
    res.json({ message: "Logged out successfully" });
  });

  app.get("/api/admin/auth/session", requireAdmin(), (req: AuthenticatedAdminRequest, res) => {
    res.set("Cache-Control", "private, no-store");
    const { adminId, username, role } = req.admin!;
    return res.json({ id: adminId, username, role, managed: req.admin!.managed === true, permissions: Object.keys(req.adminAccess ?? {}) });
  });

  app.post("/api/admin/auth/change-password", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { currentPassword, newPassword } = req.body;
      const adminId = req.admin?.adminId;

      if (!adminId) {
        return res.status(401).json({ message: "Session expired. Please log in again." });
      }

      if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
        return res.status(400).json({ message: "Current password and new password are required" });
      }

      if (!currentPassword || !newPassword) {
        return res.status(400).json({ message: "Current password and new password are required" });
      }

      if (newPassword.length < 6) {
        return res.status(400).json({ message: "New password must be at least 6 characters long" });
      }

      if (currentPassword === newPassword) {
        return res.status(400).json({ message: "New password must be different from current password" });
      }

      const admin = await storage.getAdminById(adminId);
      if (!admin) {
        return res.status(404).json({ message: "Admin account not found" });
      }

      const isCurrentPasswordValid = await verifyPassword(currentPassword, admin.passwordHash);
      if (!isCurrentPasswordValid) {
        return res.status(400).json({ message: "Current password is incorrect" });
      }

      const newPasswordHash = await hashPassword(newPassword);
      await storage.updateAdminPassword(admin.id, newPasswordHash);

      res.json({ message: "Password changed successfully" });
    } catch (error) {
      console.error("Admin change password error:", error);
      res.status(500).json({ message: "Failed to change password" });
    }
  });

  app.post("/api/admin/auth/reset-password", requireSuperAdmin(), (_req, res) => res.sendStatus(410));

  // Admin token refresh
  app.post("/api/admin/auth/refresh", async (req, res) => {
    try {
      const refreshToken = req.cookies.refreshToken;

      if (!refreshToken) {
        res.status(401).json({ message: "No refresh token provided" });
        return;
      }

      const payload = verifyToken(refreshToken);
      if (!payload) {
        res.status(401).json({ message: "Invalid refresh token" });
        return;
      }

      const admin = await storage.getAdminById(payload.adminId);
      if (!admin) {
        res.status(404).json({ message: "Admin not found" });
        return;
      }

      if (!adminSessionCurrent(admin, payload, "refresh")) return res.status(401).json({message:"Admin session is unavailable"});
      const newAccessToken = generateAccessToken(admin);
      const newRefreshToken = generateRefreshToken(admin);

      res.cookie("refreshToken", newRefreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      });

      res.json({ accessToken: newAccessToken });
    } catch (error) {
      console.error("Admin token refresh error:", error);
      res.status(500).json({ message: "Failed to refresh token" });
    }
  });

  app.get("/api/admin/dashboard/metrics", requireAdmin(), async (req, res) => {
    try {
      const metrics = await storage.getDashboardMetrics();
      
      // Validation logging
      console.log('[ADMIN DASHBOARD] Metrics endpoint - Response validation:', {
        hasAllFields: !!metrics && !!metrics.revenuePeriods && !!metrics.orderPeriods && !!metrics.visitorMetrics,
        revenuePeriodFields: metrics?.revenuePeriods ? Object.keys(metrics.revenuePeriods) : [],
        visitorMetricsFields: metrics?.visitorMetrics ? Object.keys(metrics.visitorMetrics) : [],
        timestamp: new Date().toISOString(),
      });

      res.json(metrics);
    } catch (error) {
      console.error('[ADMIN DASHBOARD] Metrics error:', {
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
        timestamp: new Date().toISOString(),
      });
      res.status(500).json({ 
        message: "Failed to fetch metrics",
        error: error instanceof Error ? error.message : String(error)
      });
    }
  });

  app.get("/api/admin/dashboard/charts", requireAdmin(), async (req, res) => {
    try {
      const chartsData = await storage.getDashboardChartsData();
      
      // Validation logging
      console.log('[ADMIN DASHBOARD] Charts endpoint - Response validation:', {
        hasAllFields: !!chartsData && !!chartsData.revenueTrend && !!chartsData.topItems && !!chartsData.topAreas,
        topItemsCount: chartsData?.topItems?.length ?? 0,
        topAreasCount: chartsData?.topAreas?.length ?? 0,
        timestamp: new Date().toISOString(),
      });

      res.json(chartsData);
    } catch (error) {
      console.error('[ADMIN DASHBOARD] Charts error:', {
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
        timestamp: new Date().toISOString(),
      });
      res.status(500).json({ 
        message: "Failed to fetch charts data",
        error: error instanceof Error ? error.message : String(error)
      });
    }
  });

  app.get("/api/admin/orders", requireAdmin(), async (req, res) => {
    try {
      const orders = await storage.getAllOrders();
      res.json(await describeInstantApprovals(orders));
    } catch (error) {
      console.error("Get orders error:", error);
      res.status(500).json({ message: "Failed to fetch orders" });
    }
  });

  app.patch("/api/admin/orders/:id/status", requireAdminOrManager(), async (req, res) => {
    try {
      const { id } = req.params;
      let { status } = req.body;

      if (!status) {
        res.status(400).json({ message: "Status is required" });
        return;
      }

      const order = await storage.getOrderById(id);
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      if ((order.billingSnapshot as any)?.orderSource==="WHATSAPP" && order.paymentStatus!=="confirmed" &&
          !["cancelled","rejected"].includes(status)) {
        return res.status(409).json({message:"Release the verified Direct payment before changing kitchen status."});
      }
      if (status === "preparing") status = "accepted_by_chef";
      if (order.status === status ||
          (status === "accepted_by_delivery" && order.status === "prepared" && order.deliveryAcceptedAt) ||
          (status === "prepared" && order.status === "accepted_by_delivery" && order.preparedAt)) {
        return res.json(order);
      }

      // ✅ PREVENT EDITING DELIVERED/COMPLETED ORDERS
      if (order.status === "delivered" || order.status === "completed") {
        res.status(400).json({ 
          message: `Cannot modify ${order.status} orders. Order lifecycle is complete.` 
        });
        return;
      }

      // --- Roti Category + Delivery Time Slot Flow (PARITY WITH CHEF) ---
      if (status === "prepared") {
        const items = order.items as any[];
        if (items && items.length > 0) {
          const firstProduct = await storage.getProductById(items[0].id);
          if (firstProduct) {
            const category = await storage.getCategoryById(firstProduct.categoryId);
            const isRotiCategory = category?.name?.toLowerCase() === 'roti' ||
              category?.name?.toLowerCase().includes('roti');

            if (isRotiCategory && order.deliveryTime && !order.deliverySlotId) {
              res.status(400).json({ message: "Delivery time slot is required for scheduled Roti orders" });
              return;
            }
          }
        }
      }
      // --- End Roti Category + Delivery Time Slot Flow ---

      if (hybridManaged(order)) {
        return res.status(409).json({ code: "HYBRID_WORKFLOW_REQUIRED", message: "Use managed delivery actions for this order." });
      }
      const updatedOrder = await storage.updateOrderStatus(id, status, {expectedStatuses:[order.status]});
      if (!updatedOrder) {
        res.status(409).json({ message: "Order changed. Refresh and try again." });
        return;
      }

      broadcastOrderUpdate(updatedOrder);

      // PARITY WITH CHEF: Dual broadcast logic for "prepared" status
      if (status === "prepared") {
        console.log(`\n📢 STAGE 2: Order status changed to "prepared" - Checking delivery assignment...`);

        if (updatedOrder.assignedTo) {
          console.log(`  ✅ ORDER ALREADY ASSIGNED to ${updatedOrder.deliveryPersonName}`);
        } else {
          console.log(`  🔓 NO DELIVERY PERSON ASSIGNED YET`);
          await broadcastPreparedOrderToAvailableDelivery(updatedOrder);
        }

        // 📱 Send WhatsApp notifications to available delivery personnel (PARITY WITH CHEF)
        try {
          const allDeliveryPersonnel = await storage.getAllDeliveryPersonnel();
          const activeDeliveryPersonnel = allDeliveryPersonnel.filter(dp => dp.isActive && dp.phone);

          if (activeDeliveryPersonnel.length > 0 && updatedOrder.address) {
            const deliveryPersonIds = activeDeliveryPersonnel.map(dp => dp.id);
            const deliveryPersonPhones = new Map(
              activeDeliveryPersonnel.map(dp => [dp.id, dp.phone || ""])
            );

            await sendDeliveryAvailableNotification(
              deliveryPersonIds,
              updatedOrder.id,
              updatedOrder.address,
              deliveryPersonPhones
            );

            console.log(`✅ Sent WhatsApp notifications to ${activeDeliveryPersonnel.length} delivery personnel`);
          }
        } catch (notificationError) {
          console.error("⚠️ Error sending delivery WhatsApp notifications (non-critical):", notificationError);
        }
      }

      // Notify assigned delivery person when order is confirmed
      if (status === "confirmed" && updatedOrder.assignedTo) {
        notifyDeliveryAssignment(updatedOrder, updatedOrder.assignedTo);
      }

      // Send email to all admins when order is confirmed
      if (status === "confirmed") {
        try {
          console.log(`\n📧 [ORDER-CONFIRMED] ========== ADMIN EMAIL NOTIFICATION START ==========`);
          console.log(`📧 [ORDER-CONFIRMED] Order ID: ${id}`);
          console.log(`📧 [ORDER-CONFIRMED] Customer: ${updatedOrder.customerName}`);
          
          // Fetch all admin emails
          const adminUsers = await storage.getAllAdmins();
          console.log(`📧 [ORDER-CONFIRMED] Total admins fetched from DB: ${adminUsers.length}`);
          
          if (adminUsers.length === 0) {
            console.warn(`⚠️ [ORDER-CONFIRMED] NO ADMINS FOUND IN DATABASE!`);
          }
          
          const adminEmails = adminUsers
            .filter(admin => {
              const hasEmail = admin.email && admin.email.trim().length > 0;
              if (!hasEmail) {
                console.warn(`⚠️ [ORDER-CONFIRMED] Admin ${admin.username} (${admin.id}) has no email: "${admin.email}"`);
              } else {
                console.log(`✅ [ORDER-CONFIRMED] Admin ${admin.username} has email: ${admin.email}`);
              }
              return hasEmail;
            })
            .map(admin => admin.email.trim());
          
          console.log(`📧 [ORDER-CONFIRMED] Valid admin emails collected: [${adminEmails.join(", ")}]`);
          
          if (adminEmails.length > 0) {
            console.log(`📧 [ORDER-CONFIRMED] Found ${adminEmails.length} admin(s) with valid emails to notify`);
            
            // Prepare order items for email
            const orderItems = ((updatedOrder.items as any) || []).map((item: any) => ({
              name: item.name,
              quantity: item.quantity,
              price: item.price || 0
            }));

            // Get chef name if assigned
            let chefName: string | undefined;
            if (updatedOrder.chefId) {
              const chef = await storage.getChefById(updatedOrder.chefId);
              chefName = chef?.name;
            }

            const adminEmailParams: AdminOrderNotificationParams = {
              orderId: updatedOrder.id,
              customerName: updatedOrder.customerName,
              customerPhone: updatedOrder.phone,
              customerEmail: updatedOrder.email,
              chefName,
              items: orderItems,
              subtotal: updatedOrder.subtotal || 0,
              deliveryFee: updatedOrder.deliveryFee || 0,
              platformFee: updatedOrder.platformFee || 0,
              total: updatedOrder.total || 0,
              deliveryAddress: updatedOrder.address || "Not provided",
              addressPincode: updatedOrder.addressPincode,
              deliveryTime: updatedOrder.deliveryTime,
              distance: updatedOrder.distance ? Number(updatedOrder.distance) : undefined,
              paymentStatus: updatedOrder.paymentStatus
            };

            // Send emails to all admins
            await sendAdminOrderNotification(adminEmails, adminEmailParams);
            console.log(`✅ [ORDER-CONFIRMED] Order confirmation emails sent to ${adminEmails.length} admin(s)`);
          } else {
            console.warn(`⚠️ [ORDER-CONFIRMED] No admin emails found to send order confirmation`);
          }
        } catch (emailError: any) {
          console.warn(`⚠️ [ORDER-CONFIRMED] Error sending admin order confirmation email: ${emailError.message}`);
          // Don't fail the order status update if email sending fails
        }
      }

      // Send delivery completed notification to user
      if (status === "delivered" && updatedOrder.userId) {
        try {
          const user = await storage.getUser(updatedOrder.userId);
          if (user && user.phone) {
            sendDeliveryCompletedNotification(updatedOrder.userId, id, user.phone).catch(error => {
              console.warn(`⚠️ Failed to send delivery notification for order ${id}:`, error);
            });
          }
        } catch (notificationError: any) {
          console.warn(`⚠️ Error sending delivery notification: ${notificationError.message}`);
        }
      }

      // Complete referral when order is delivered
      if (status === "delivered" && updatedOrder.userId) {
        try {
          const userId = updatedOrder.userId as string; // Type guard: userId is guaranteed to exist here
          const creditedUsers = await storage.completeReferralOnFirstOrder(userId, id);
          
          if (creditedUsers) {
            console.log(`✅ Referral completion triggered for order ${id}`, {
              referredUser: {
                id: creditedUsers.referredUserId,
                bonus: creditedUsers.referredUserBonus
              },
              referrerUser: {
                id: creditedUsers.referrerUserId,
                bonus: creditedUsers.referrerUserBonus
              }
            });

            // ✅ NEW: Broadcast wallet updates to both users so their balance refreshes in real-time
            if (creditedUsers.referredUserBonus > 0) {
              const referredUser = await storage.getUser(creditedUsers.referredUserId);
              if (referredUser) {
                broadcastWalletUpdate(creditedUsers.referredUserId, referredUser.walletBalance);
              }
            }
            
            if (creditedUsers.referrerUserBonus > 0) {
              const referrerUser = await storage.getUser(creditedUsers.referrerUserId);
              if (referrerUser) {
                broadcastWalletUpdate(creditedUsers.referrerUserId, referrerUser.walletBalance);
              }
            }
          } else {
            console.log(`ℹ️ No referral bonus to process for order ${id}`);
          }
        } catch (referralError: any) {
          console.warn(`⚠️ Error completing referral: ${referralError.message}`);
          // Don't fail the order status update if referral completion fails
        }
      }

      res.json(updatedOrder);
    } catch (error) {
      console.error("Update order status error:", error);
      res.status(500).json({ message: "Failed to update order status" });
    }
  });

  app.post("/api/admin/orders/:orderId/settlement", requireAdminOrManager(), async (req: AuthenticatedAdminRequest,res) => {
    const {transactionId, amountPaise, settledAt} = req.body;
    if (typeof transactionId !== "string" || !/^\d{12}$/.test(transactionId) ||
        !Number.isSafeInteger(amountPaise) || amountPaise <= 0 || typeof settledAt !== "string" ||
        !Number.isFinite(Date.parse(settledAt)) || Date.parse(settledAt) > Date.now()) {
      return res.status(400).json({message:"Enter the UPI reference, credited INR amount and settlement time from the merchant statement."});
    }
    try {
      const existing = await storage.getOrderById(req.params.orderId);
      if ((existing?.billingSnapshot as any)?.orderSource==="WHATSAPP")
        return res.status(409).json({message:"Direct orders require signed gateway evidence."});
      const reply = await recordVerifiedReceipt({provider:"merchant_upi_statement",transactionId,orderId:req.params.orderId,
        amountPaise,currency:"INR",settledAt:new Date(settledAt),verifiedBy:req.admin!.adminId});
      return res.json(reply);
    } catch {
      return res.status(503).json({message:"Settlement status unavailable. Retry with the same bank reference."});
    }
  });

  // Confirm payment
  app.patch("/api/admin/orders/:orderId/payment", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { orderId } = req.params;
      const { paymentStatus } = req.body;

      if (!paymentStatus || !["pending", "paid", "confirmed"].includes(paymentStatus)) {
        res.status(400).json({ message: "Invalid payment status" });
        return;
      }

      const order = await storage.getOrderById(orderId);
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      const gated = await applyInstantOrderDecision(orderId, {
        actorId: req.admin?.adminId ?? "",
        kind: paymentStatus === "confirmed"
          ? (req.body.approveRelease === true ? "verifyAndApprove" : "verify")
          : "legacyPaymentChange",
      });
      if (gated) {
        if (gated.kind === "blocked") return res.status(409).json({ message: "This order cannot accept that payment action." });
        return res.json(gated.order);
      }
      if ((order.billingSnapshot as any)?.orderSource==="WHATSAPP" && order.paymentStatus!==paymentStatus) {
        if(process.env.DIRECT_LOCAL_PAYMENT_VERIFICATION==="true"){
          const run=(await import("./direct/localProfile")).readRun();
          if(!run||run.run!==(order.billingSnapshot as any).verificationRun||
             !run.fixtures.some(f=>f.chef===order.chefId&&f.customer===order.userId))
            return res.status(403).json({message:"This order is outside the active test pair."});
        }
        // Direct never uses the legacy manual "mark paid" path.
        if (paymentStatus!=="confirmed" || order.paymentStatus!=="paid" || order.status!=="pending")
          return res.status(409).json({message:"Reconcile the gateway receipt before confirming this order."});
        const receipt=await pool.query(`SELECT 1 FROM payment_receipts r
          JOIN orders o ON o.id=r.order_id JOIN wa_checkouts w ON w.order_id=o.id
          JOIN order_gateway_attempts a ON a.order_id=o.id AND a.provider=r.provider
          WHERE o.id=$1 AND o.status='pending' AND o.payment_status='paid'
            AND o.user_id=w.customer_id AND w.consent_at IS NOT NULL
            AND r.outcome='confirmed' AND r.currency='INR' AND r.amount_paise=a.amount_paise
            AND r.amount_paise=$2 AND a.provider=o.payment_source
            AND NOT EXISTS(SELECT 1 FROM order_gateway_refunds f WHERE f.order_id=o.id AND f.state<>'failed')`,
          [orderId,(order.billingSnapshot as any).bill?.payablePaise]);
        if (receipt.rowCount!==1) return res.status(409).json({message:"Verified payment evidence required."});
      }
      // Allow direct confirmation without merchant statement verification
      if(order.billingSnapshot&&['paid','confirmed'].includes(order.paymentStatus)&&paymentStatus==='pending')return res.status(409).json({message:'A recorded payment cannot be reset to pending.'});
      if (order.paymentStatus === paymentStatus) {
        console.log(`⏭️ Admin payment confirmation is idempotent. Order ${orderId} is already ${paymentStatus}. Skipping...`);
        res.json(order);
        return;
      }

      console.log(`\n💳 ADMIN CONFIRMING PAYMENT FOR ORDER ${orderId}`);
      console.log(`Current order status: ${order.status}, Payment status: ${order.paymentStatus}`);
      console.log(`Chef ID: ${order.chefId}`);

      let userCreated = false;
      let accessToken: string | undefined;
      let refreshToken: string | undefined;

      // ✅ FIX: Handle user account creation (same logic as payment-confirmed endpoint)
      if (!order.userId) {
        console.log(`📝 Admin payment confirmed for new user order ${orderId} - Creating user account`);

        let user = await storage.getUserByPhone(order.phone);

        if (!user) {
          // Create new user account with default password (last 6 digits of phone)
          const generatedPassword = order.phone.slice(-6);
          const passwordHash = await hashPassword(generatedPassword);

          user = await storage.createUser({
            name: order.customerName,
            phone: order.phone,
            email: order.email || null,
            address: order.address || null,
            passwordHash,
            referralCode: null,
            walletBalance: 0,
            latitude: null,
            longitude: null,
          });

          // ✅ Generate and assign referral code for new user
          try {
            const referralCode = await storage.generateReferralCode(user.id);
            console.log(`✅ Referral code generated for new user ${user.id}: ${referralCode}`);
            user.referralCode = referralCode;
          } catch (error: any) {
            console.warn(`⚠️ Failed to generate referral code: ${error.message}`);
            // Non-blocking
          }

          console.log(`✅ New user created on admin payment confirmation: ${user.id} - Phone: ${order.phone}`);
          userCreated = true;

          // Update order with new userId
          await db.update(orders).set({ userId: user.id }).where(eq(orders.id, orderId));
          order.userId = user.id;

          // Generate tokens for immediate login (using customer user tokens, not admin tokens)
          accessToken = generateUserAccessToken(user);
          refreshToken = generateUserRefreshToken(user);

        } else {
          console.log(`👤 User already exists with phone ${order.phone}, linking to order`);
          // Link existing user to order
          await db.update(orders).set({ userId: user.id }).where(eq(orders.id, orderId));
          order.userId = user.id;

          // Generate tokens for login (using customer user tokens, not admin tokens)
          accessToken = generateUserAccessToken(user);
          refreshToken = generateUserRefreshToken(user);
        }
      }

      // ============================================================================
      // 💳 UPDATE PAYMENT STATUS (PHASE 2 - ATOMIC FOR WALLET)
      // ============================================================================
      // Key: Only use atomic function for wallet deduction ("paid" status)
      // Other statuses use regular update
      // ============================================================================
      
      let updatedOrder = null;
      let walletUpdateResult = null;
      let walletToDeduct = 0;

      if (paymentStatus === "paid" || paymentStatus === "confirmed") {
        // ✅ Use atomic function for "paid" status (with wallet deduction)
        // This ensures order marked "paid" ONLY if wallet deducted successfully
        try {
          // ✅ FIX: Ensure walletAmountUsed is properly retrieved from order
          walletToDeduct = order?.walletAmountUsed || 0;
          console.log(`\n💳 ⚠️ [ATOMIC-ADMIN] ADMIN: Starting atomic payment confirmation + wallet deduction`);
          console.log(`💳 [ATOMIC] Order: ${orderId}, Wallet Amount to Deduct: ₹${walletToDeduct}`);
          
          walletUpdateResult = await storage.confirmPaymentAndDeductWallet(
            orderId,
            walletToDeduct,
            order?.userId, undefined, req.admin!.adminId
          );

          updatedOrder = walletUpdateResult.order;
          if (updatedOrder.status === "delivered") {
            await storage.completeReferralOnFirstOrder(updatedOrder.userId,orderId).catch(()=>console.warn("Referral reconciliation pending"));
          }

          if (walletUpdateResult.walletDeducted) {
            console.log(`✅ [WALLET] Wallet deducted: ₹${walletToDeduct}, New balance: ₹${walletUpdateResult.newWalletBalance}`);
            // 📣 Broadcast wallet update
            if (walletUpdateResult.newWalletBalance !== undefined && order?.userId) {
              broadcastWalletUpdate(order.userId, walletUpdateResult.newWalletBalance);
              console.log(`✅ [WALLET] Broadcast sent to user ${order.userId}`);
            }
          } else {
            console.log(`⏭️ [WALLET] Idempotent: Already paid or wallet not needed`);
          }

          console.log(`✅ [ATOMIC] Admin payment confirmed - Order marked paid + Wallet deducted`);

        } catch (paymentError: any) {
          // ❌ Atomic function failed - payment should not succeed
          console.error("❌ [ATOMIC-ADMIN] PAYMENT FAILED:", paymentError.message);
          res.status(400).json({
            message: "Payment confirmation failed",
            error: paymentError.message || "Wallet deduction error",
          });
          return;
        }
      } else {
        // For "pending" and other statuses, use regular update (no wallet deduction)
        updatedOrder = await storage.updateOrderPaymentStatus(orderId, paymentStatus as "pending" | "paid" | "confirmed");
        console.log(`✅ Updated order payment status: ${updatedOrder?.paymentStatus}`);
      }

      if (paymentStatus === "confirmed" && updatedOrder?.status !== 'delivered') {
        updatedOrder=await storage.updateOrderPaymentStatus(orderId,'confirmed');
        // Also update order status to confirmed
        const confirmedOrder = await storage.updateOrderStatus(orderId, "confirmed");

        if (confirmedOrder) {
          console.log(`\n🎯 ORDER CONFIRMED - PREPARING BROADCAST`);
          console.log(`Order ID: ${confirmedOrder.id}`);
          console.log(`Status: ${confirmedOrder.status}`);
          console.log(`Payment Status: ${confirmedOrder.paymentStatus}`);
          console.log(`Chef ID: ${confirmedOrder.chefId}`);
          console.log(`Customer: ${confirmedOrder.customerName}`);

          // For scheduled delivery orders (roti category with deliveryTime), log the scheduled delivery
          if (confirmedOrder.deliveryTime && confirmedOrder.deliverySlotId && confirmedOrder.chefId) {
            console.log(`📋 Scheduled delivery order detected for ${orderId} - Delivery Time: ${confirmedOrder.deliveryTime}`);
          }
          // Broadcast to chef and admin
          console.log(`\n📡 NOW BROADCASTING TO CHEF AND ADMINS...`);
          broadcastOrderUpdate(confirmedOrder);
        }
      }

      const response: any = {
        message: `Order payment ${paymentStatus === 'confirmed' ? 'confirmed and sent to chef' : `marked as ${paymentStatus}`}`,
        order: updatedOrder,
      };

      // ✅ Include wallet deduction confirmation when admin marks as paid
      if (paymentStatus === "paid" && updatedOrder && walletUpdateResult) {
        response.walletDeduction = {
          amount: walletToDeduct,
          deducted: walletUpdateResult.walletDeducted,
          newBalance: walletUpdateResult.newWalletBalance,
        };
        console.log(`✅ [RESPONSE] Wallet deduction details included: ₹${walletToDeduct} deducted, new balance: ₹${walletUpdateResult.newWalletBalance}`);
      }

      // Add WhatsApp URL if payment is confirmed
      if (paymentStatus === "confirmed" && updatedOrder) {
        let whatsappUrl = "";
        if (updatedOrder.chefId) {
          const chef = await storage.getChefById(updatedOrder.chefId);
          if (chef && chef.phone) {
            const rawChefPhone = chef.phone.replace(/\D/g, "");
            const chefPhone = rawChefPhone.startsWith("91") && rawChefPhone.length === 12
              ? rawChefPhone
              : `91${rawChefPhone.slice(-10)}`;
            const itemsList = Array.isArray(updatedOrder.items) 
              ? updatedOrder.items.map((i: any) => `${i.quantity}x ${i.name}`).join("\n") 
              : "Items details not available";
            
            const message = `*NEW ORDER ALERT*\n\n` +
                            `Order ID: #${updatedOrder.id.slice(0, 8)}\n` +
                            `Items:\n${itemsList}\n\n` +
                            `Please prepare this order.`;
            whatsappUrl = `https://wa.me/${chefPhone}?text=${encodeURIComponent(message)}`;
            response.whatsappUrl = whatsappUrl;
          }
        }
      }

      // Include user creation details if new account was created
      if (userCreated) {
        response.userCreated = true;
        response.accessToken = accessToken;
        response.refreshToken = refreshToken;
        response.defaultPassword = order.phone.slice(-6);
      }

      res.json(response);
    } catch (error: any) {
      console.error("Error updating payment status:", error);
      res.status(500).json({ message: error.message || "Failed to update payment status" });
    }
  });

  app.post("/api/admin/orders/:id/approve", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const adminId = req.admin?.adminId || "system";

      const existing = await storage.getOrderById(id);
      if ((existing?.billingSnapshot as any)?.orderSource==="WHATSAPP")
        return res.status(409).json({message:"Use Confirm to Chef on a verified Direct order."});
      const gated = await applyInstantOrderDecision(id, { kind: "approve", actorId: req.admin?.adminId ?? "" });
      if (gated) {
        if (gated.kind === "blocked") return res.status(409).json({ message: "This order is no longer eligible for release approval." });
        return res.json(gated.order);
      }
      const order = await storage.approveOrder(id, adminId);
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      broadcastOrderUpdate(order);

      // Notify assigned delivery person if order is confirmed
      if (order.status === "confirmed" && order.assignedTo) {
        notifyDeliveryAssignment(order, order.assignedTo);
      }

      res.json(order);
    } catch (error) {
      console.error("Approve order error:", error);
      res.status(500).json({ message: "Failed to approve order" });
    }
  });

  app.post("/api/admin/orders/:id/reject", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const { reason } = req.body;
      const adminId = req.admin?.adminId || "system";

      if (!reason) {
        res.status(400).json({ message: "Rejection reason is required" });
        return;
      }

      const currentOrder = await storage.getOrderById(id);
      if (currentOrder && hybridManaged(currentOrder)) {
        try {
          const result = await runHybridOrderAction(currentOrder, req.body, { role: "admin", id: adminId },
            { type: "reject", reason: hybridReason(reason) });
          return res.json(result.order);
        } catch (cause) { return respondHybridDeliveryError(res, cause); }
      }
      const order = await storage.rejectOrder(id, adminId, reason);
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      broadcastOrderUpdate(order);
      res.json(order);
    } catch (error) {
      console.error("Reject order error:", error);
      res.status(500).json({ message: "Failed to reject order" });
    }
  });

  app.post("/api/admin/orders/:id/assign-chef", requireAdminOrManager(), async (req, res) => {
    try {
      const { id } = req.params;
      const { chefId } = req.body;

      console.log(`👨‍💼 Admin reassigning order ${id} to chef ${chefId}`);

      if (!chefId) {
        res.status(400).json({ message: "Chef ID is required" });
        return;
      }

      const order = await storage.getOrderById(id);
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      if (hybridManaged(order)) {
        return res.status(409).json({ code: "HYBRID_WORKFLOW_REQUIRED", message: "Cancel and review a new order before changing the contracted kitchen." });
      }
      if ((order.billingSnapshot as any)?.orderSource==="WHATSAPP")
        return res.status(409).json({message:"Direct orders are bound to their original hotel."});
      // Allow reassignment only before chef starts preparing
      const assignableStatuses = ["pending", "confirmed"];
      if (!assignableStatuses.includes(order.status)) {
        return res.status(400).json({ 
          message: `Order status is "${order.status}". Orders can only be reassigned to a new chef when they are pending or confirmed.`
        });
      }

      const chef = await storage.getChefById(chefId);
      if (!chef) {
        res.status(404).json({ message: "Chef not found" });
        return;
      }
      if (!chef.allowManualOrderAssignment) {
        res.status(400).json({ message: "Selected chef is not eligible for manual reassignment" });
        return;
      }

      const updatedOrder = await storage.updateOrderChef(id, chefId, chef.name);
      if (updatedOrder) {
        broadcastOrderUpdate(updatedOrder);
        res.json(updatedOrder);
      } else {
        res.status(500).json({ message: "Failed to update order chef" });
      }
    } catch (error) {
      console.error("Assign chef error:", error);
      res.status(500).json({ message: "Failed to assign chef" });
    }
  });

  app.post("/api/admin/orders/:id/assign", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const { deliveryPersonId } = req.body;

      console.log(`👨‍💼 Admin assigning order ${id} to delivery person ${deliveryPersonId}`);

      if (!deliveryPersonId) {
        res.status(400).json({ message: "Delivery person ID is required" });
        return;
      }

      const deliveryPerson = await storage.getDeliveryPersonnelById(deliveryPersonId);
      if (!deliveryPerson) {
        res.status(404).json({ message: "Delivery person not found" });
        return;
      }

      if (!deliveryPerson.isActive) {
        res.status(400).json({ message: "Delivery person is not active" });
        return;
      }

      // Check order status — can only assign after chef accepts
      const order = await storage.getOrderById(id);
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      if ((order.billingSnapshot as any)?.orderSource==="WHATSAPP" && order.paymentStatus!=="confirmed")
        return res.status(409).json({message:"Direct order has not been released."});
      if (hybridManaged(order)) {
        try {
          const result = await runHybridOrderAction(order, req.body, { role: "admin", id: req.admin!.adminId },
            { type: "assign_rider", riderId: hybridReason(deliveryPersonId), reason: hybridReason(req.body?.reason) });
          return res.json({ ...result.order, hybridDelivery: { expectedRevision: result.revision, assignmentRevision: result.state.assignmentRevision } });
        } catch (cause) { return respondHybridDeliveryError(res, cause); }
      }
      // ✅ IMPORTANT: Same validation as delivery boy claiming (only assign claimable statuses)
      if (order.assignedTo === deliveryPersonId && ["accepted_by_chef","prepared","accepted_by_delivery","out_for_delivery"].includes(order.status)) return res.json(order);
      const claimableStatuses = ["accepted_by_chef", "prepared"];
      if (!claimableStatuses.includes(order.status)) {
        const statusMessage = order.status === "confirmed"
          ? `Order status is "${order.status}". Chef has not yet accepted this order. Please wait for the chef to accept before assigning delivery.`
          : `Order status is "${order.status}". Order must be in "accepted_by_chef" or "prepared" status before assignment.`;
        return res.status(400).json({ 
          message: statusMessage,
          currentStatus: order.status
        });
      }

      // First assign the delivery person (this will populate name and phone)
      let assignedOrder = await storage.assignOrderToDeliveryPerson(id, deliveryPersonId);
      if (!assignedOrder) {
        res.status(404).json({ message: "Order could not be assigned (already assigned or not found)" });
        return;
      }

      // Cancel the timeout since admin manually assigned the order
      cancelPreparedOrderTimeout(id);

      console.log(`✅ Admin assigned order ${id} to ${deliveryPerson.name} (${deliveryPerson.phone})`);

      broadcastOrderUpdate(assignedOrder);
      notifyDeliveryAssignment(assignedOrder, deliveryPersonId);
      res.json(assignedOrder);
    } catch (error) {
      if ((error as any)?.code === "ALREADY_ASSIGNED") return res.status(409).json({message:"Order changed or already assigned. Refresh and try again."});
      console.error("Assign order error:", error);
      res.status(500).json({ message: "Failed to assign order" });
    }
  });

  app.get("/api/admin/delivery-personnel", requireAdmin(), async (req, res) => {
    try {
      res.json(await listRiderRecords());
    } catch (error) {
      console.error("Get delivery personnel error:", error);
      res.status(500).json({ message: "Failed to fetch delivery personnel" });
    }
  });

  app.get("/api/admin/delivery-personnel/available", requireAdmin(), async (req, res) => {
    try {
      const personnel = await storage.getAvailableDeliveryPersonnel();
      const sanitized = personnel.map(({ passwordHash, ...rest }) => rest);
      res.json(sanitized);
    } catch (error) {
      console.error("Get available delivery personnel error:", error);
      res.status(500).json({ message: "Failed to fetch available delivery personnel" });
    }
  });

  app.post("/api/admin/delivery-personnel", requireAdminOrManager(), (_req, res) => {
    res.status(409).json({ message: "Open Rider Applications to add a rider.",
      applicationPath: "/admin/onboarding-drafts?view=riders&start=add" });
  });

  app.patch("/api/admin/delivery-personnel/:id", requireAdminOrManager(), async (req, res) => {
    try {
      const { id } = req.params;
      const update = editRiderRecord.safeParse(req.body);
      if (!update.success) return res.status(400).json({ message: fromZodError(update.error).toString() });
      const rider = await updateRiderRecord(id, update.data);
      if (update.data.isActive === false || update.data.phone !== undefined) disconnectDeliveryClient(id);
      res.json(rider);
    } catch (error) {
      if (error instanceof RiderRecordError || error instanceof OtpError) {
        return res.status(error.status).json({ message: error.message });
      }
      const databaseError = error as { code?: string; cause?: { code?: string } };
      if ((databaseError?.cause?.code ?? databaseError?.code) === "23505") {
        return res.status(409).json({ message: "A rider already uses this mobile number." });
      }
      res.status(500).json({ message: "Failed to update delivery personnel" });
    }
  });

  app.delete("/api/admin/delivery-personnel/:id", requireSuperAdmin(), async (req, res) => {
    try {
      const { id } = req.params;
      await removeUnusedRider(id);
      disconnectDeliveryClient(id);
      res.json({ message: "Delivery person deleted successfully" });
    } catch (error) {
      if (error instanceof RiderRecordError) return res.status(error.status).json({ message: error.message });
      const databaseError = error as { code?: string; cause?: { code?: string } };
      if ((databaseError?.cause?.code ?? databaseError?.code) === "23503") {
        return res.status(409).json({ message: "This rider is linked to another record. Deactivate the account to keep its history." });
      }
      res.status(500).json({ message: "Failed to delete delivery personnel" });
    }
  });

  app.get("/api/admin/categories", requireAdmin(), async (req, res) => {
    try {
      const categories = await storage.getAllCategories();
      res.json(categories);
    } catch (error) {
      console.error("Get categories error:", error);
      res.status(500).json({ message: "Failed to fetch categories" });
    }
  });

  app.post("/api/admin/categories", requireAdminOrManager(), async (req, res) => {
    try {
      const validation = insertCategorySchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({ message: fromZodError(validation.error).toString() });
        return;
      }

      const category = await storage.createCategory(validation.data);
      invalidateCache("categories");
      res.status(201).json(category);
    } catch (error) {
      console.error("Create category error:", error);
      res.status(500).json({ message: "Failed to create category" });
    }
  });

  // PATCH /api/admin/categories/reorder – batch update display_order
  app.patch("/api/admin/categories/reorder", requireAdminOrManager(), async (req, res) => {
    try {
      const items = req.body;
      if (!Array.isArray(items) || items.some(i => !i.id || typeof i.displayOrder !== "number")) {
        res.status(400).json({ message: "Body must be an array of { id, displayOrder } objects" });
        return;
      }
      await storage.reorderCategories(items);
      invalidateCache("categories");
      res.json({ success: true });
    } catch (error) {
      console.error("Reorder categories error:", error);
      res.status(500).json({ message: "Failed to reorder categories" });
    }
  });

  app.patch("/api/admin/categories/:id", requireAdminOrManager(), async (req, res) => {
    try {
      const { id } = req.params;
      const category = await storage.updateCategory(id, req.body);

      if (!category) {
        res.status(404).json({ message: "Category not found" });
        return;
      }

      invalidateCache("categories");
      res.json(category);
    } catch (error) {
      console.error("Update category error:", error);
      res.status(500).json({ message: "Failed to update category" });
    }
  });

  app.delete("/api/admin/categories/:id", requireSuperAdmin(), async (req, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deleteCategory(id);

      if (!deleted) {
        res.status(404).json({ message: "Category not found" });
        return;
      }

      invalidateCache("categories");
      res.json({ message: "Category deleted successfully" });
    } catch (error) {
      console.error("Delete category error:", error);
      res.status(500).json({ message: "Failed to delete category" });
    }
  });

  app.get("/api/admin/products/chef-options", requireAdmin(), async (_req, res) => {
    try {
      const chefs = await storage.getChefs();
      return res.json(chefs.map(({ id, name }) => ({ id, name })));
    } catch {
      return res.status(503).json({ message: "Kitchen options are unavailable." });
    }
  });

  app.get("/api/admin/products", requireAdmin(), async (req, res) => {
    try {
      const products = await storage.getAllProducts();
      res.json(await Promise.all(products.map(async product => ({ ...product, catalogReviewCurrent: metadataIsCurrent(product, product.catalogMetadata?.scope?.variantIds?.length ? await storage.getVariantsByProductId(product.id) : []) }))));
    } catch (error) {
      console.error("Get products error:", error);
      res.status(500).json({ message: "Failed to fetch products" });
    }
  });

  // Product writes stay available during setup. A failed readiness read must not imply a failed save.
  async function menuTaxStatus(chefId:string|null){
    if(!chefId||process.env.ROTIHAI_TAX_RESOLUTION!=="enforce")return {};
    try{
      const {profiles}=await import("./partnerFinance");
      const {coverageReport}=await import("./gstReadiness");
      const day=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata"}).format(new Date());
      const report=(await coverageReport(db,day,await profiles(db,day,chefId))).get(chefId);
      return {taxReadiness:report&&!report.issues.length?"covered":"review"};
    }catch{return {taxReadiness:"review"}}
  }
  app.post("/api/admin/products", requireAdminOrManager(), async (req, res) => {
    try {
      // Normalise empty/whitespace image to null so it is stored as null (not empty string)
      // Satisfies R2.7 (empty-string image → null) and R3 (valid DB state)
      const body = {
        ...req.body,
        image: req.body.image && typeof req.body.image === 'string' && req.body.image.trim()
          ? req.body.image.trim()
          : null,
      };
      const metadataCommand = parseMetadataCommand(body);
      const validation = insertProductSchema.safeParse(body);
      if (!validation.success) {
        res.status(400).json({ message: fromZodError(validation.error).toString() });
        return;
      }

      const product = await storage.createProduct(validation.data, metadataCommand, (req as AuthenticatedAdminRequest).admin);
      invalidateCachePrefix("products");
      res.status(201).json({...product,...await menuTaxStatus(product.chefId)});
    } catch (error) {
      if (error instanceof CatalogMetadataError) return res.status(error.status).json({ message: error.message });
      console.error("Create product error:", error);
      res.status(500).json({ message: "Failed to create product" });
    }
  });

  // PATCH /api/admin/products/:id — no image normalisation needed here.
  // req.body is passed directly to storage.updateProduct → db.update().set(sanitizedData).
  // This already handles all three cases correctly:
  //   absent field  → not in SET clause → existing image preserved
  //   image: null   → SET image = null  → image removed
  //   image: "URL"  → SET image = url   → image updated
  // (R2.7 / R3 are satisfied without any explicit normalisation in this route)

  app.patch("/api/admin/products/:id", requireAdminOrManager(), async (req, res) => {
    try {
      const { id } = req.params;
      if (req.body.offerPercentage !== undefined) {
        const discount = insertProductSchema.pick({offerPercentage:true}).safeParse({offerPercentage:req.body.offerPercentage});
        if (!discount.success) return res.status(400).json({message:'Discount must be a non-negative whole rupee amount.'});
      }
      const metadataCommand = parseMetadataCommand(req.body);
      const { catalogMetadata, catalogMetadataRevision, catalogMetadataAction, ...productChanges } = req.body;
      const product = await storage.updateProduct(id, productChanges, metadataCommand, (req as AuthenticatedAdminRequest).admin);

      if (!product) {
        res.status(404).json({ message: "Product not found" });
        return;
      }

      // Broadcast product availability update if isAvailable or stockQuantity changed
      if (req.body.isAvailable !== undefined || req.body.stockQuantity !== undefined) {
        broadcastProductAvailabilityUpdate(product);
      }

      invalidateCachePrefix("products");
      res.json({...product,...await menuTaxStatus(product.chefId)});
    } catch (error) {
      if (error instanceof CatalogMetadataError) return res.status(error.status).json({ message: error.message });
      console.error("Update product error:", error);
      res.status(500).json({ message: "Failed to update product" });
    }
  });

  app.delete("/api/admin/products/:id", requireSuperAdmin(), async (req, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deleteProduct(id);

      if (!deleted) {
        res.status(404).json({ message: "Product not found" });
        return;
      }

      invalidateCachePrefix("products");
      res.json({ message: "Product deleted successfully" });
    } catch (error) {
      console.error("Delete product error:", error);
      res.status(500).json({ message: "Failed to delete product" });
    }
  });

  // 🆕 VARIANT CRUD ENDPOINTS

  // GET /api/admin/products/:productId/variants — Get all variants for a product
  app.get("/api/admin/products/:productId/variants", requireAdmin(), async (req, res) => {
    try {
      const { productId } = req.params;
      const product = await storage.getProductById(productId);
      if (!product) {
        res.status(404).json({ message: "Product not found" });
        return;
      }

      const variants = await storage.getVariantsByProductId(productId);
      res.json(variants);
    } catch (error) {
      console.error("Get variants error:", error);
      res.status(500).json({ message: "Failed to fetch variants" });
    }
  });

  // POST /api/admin/products/:productId/variants — Create a new variant
  app.post("/api/admin/products/:productId/variants", requireAdminOrManager(), async (req, res) => {
    try {
      const { productId } = req.params;
      
      // Verify product exists
      const product = await storage.getProductById(productId);
      if (!product) {
        res.status(404).json({ message: "Product not found" });
        return;
      }

      // Validate variant data
      const validation = insertProductVariantSchema.safeParse({
        ...req.body,
        productId,
      });
      if (!validation.success) {
        res.status(400).json({ message: fromZodError(validation.error).toString() });
        return;
      }

      const supplierPrice = validation.data.hotelPrice;
      if ((await storage.getChefById(product.chefId ?? ""))?.chefType === "restaurant" &&
          (!Number.isSafeInteger(supplierPrice) || Number(supplierPrice) <= 0)) {
        return res.status(400).json({ message: "Enter this size’s agreed Hotel price in whole rupees." });
      }

      // Check for duplicate variant name
      const existingVariants = await storage.getVariantsByProductId(productId);
      if (existingVariants.some(v => v.name.toLowerCase() === validation.data.name.toLowerCase())) {
        res.status(409).json({ message: `Variant "${validation.data.name}" already exists for this product` });
        return;
      }

      const variant = await storage.createVariant(validation.data);
      
      // Update product to set hasVariants = true
      await storage.updateProduct(productId, { hasVariants: true });
      
      invalidateCachePrefix("products");
      res.status(201).json(variant);
    } catch (error) {
      console.error("Create variant error:", error);
      res.status(500).json({ message: "Failed to create variant" });
    }
  });

  // PATCH /api/admin/products/:productId/variants/:variantId — Update a variant
  app.patch("/api/admin/products/:productId/variants/:variantId", requireAdminOrManager(), async (req, res) => {
    try {
      const { productId, variantId } = req.params;

      // Verify product exists
      const product = await storage.getProductById(productId);
      if (!product) {
        res.status(404).json({ message: "Product not found" });
        return;
      }

      // Verify variant exists and belongs to product
      const variant = await storage.getVariantById(variantId);
      if (!variant || variant.productId !== productId) {
        res.status(404).json({ message: "Variant not found" });
        return;
      }

      // Validate variant data
      const validation = insertProductVariantSchema.partial().safeParse({
        ...req.body,
        productId,
      });
      if (!validation.success) {
        res.status(400).json({ message: fromZodError(validation.error).toString() });
        return;
      }

      const supplierPrice = validation.data.hotelPrice ?? variant.hotelPrice;
      const changesPricingOrEnables = validation.data.hotelPrice !== undefined || validation.data.price !== undefined ||
        (!variant.isActive && validation.data.isActive === true) || (!variant.isAvailable && validation.data.isAvailable === true);
      if (changesPricingOrEnables && (await storage.getChefById(product.chefId ?? ""))?.chefType === "restaurant" &&
          (!Number.isSafeInteger(supplierPrice) || Number(supplierPrice) <= 0)) {
        return res.status(400).json({ message: "Enter this size’s agreed Hotel price in whole rupees." });
      }

      // Check for duplicate variant name if name is being updated
      if (req.body.name && req.body.name !== variant.name) {
        const existingVariants = await storage.getVariantsByProductId(productId);
        if (existingVariants.some(v => v.id !== variantId && v.name.toLowerCase() === req.body.name.toLowerCase())) {
          res.status(409).json({ message: `Variant "${req.body.name}" already exists for this product` });
          return;
        }
      }

      const updatedVariant = await storage.updateVariant(variantId, validation.data);
      
      // Broadcast availability update if stock/availability changed
      if (req.body.isAvailable !== undefined || req.body.stockQuantity !== undefined) {
        broadcastProductAvailabilityUpdate(product);
      }

      invalidateCachePrefix("products");
      res.json(updatedVariant);
    } catch (error) {
      console.error("Update variant error:", error);
      res.status(500).json({ message: "Failed to update variant" });
    }
  });

  // DELETE /api/admin/products/:productId/variants/:variantId — Delete a variant
  app.delete("/api/admin/products/:productId/variants/:variantId", requireSuperAdmin(), async (req, res) => {
    try {
      const { productId, variantId } = req.params;

      // Verify product exists
      const product = await storage.getProductById(productId);
      if (!product) {
        res.status(404).json({ message: "Product not found" });
        return;
      }

      // Verify variant exists and belongs to product
      const variant = await storage.getVariantById(variantId);
      if (!variant || variant.productId !== productId) {
        res.status(404).json({ message: "Variant not found" });
        return;
      }

      // Delete the variant
      const deleted = await storage.deleteVariant(variantId);
      if (!deleted) {
        res.status(500).json({ message: "Failed to delete variant" });
        return;
      }

      // Check if any variants remain
      const remainingVariants = await storage.getVariantsByProductId(productId);
      if (remainingVariants.length === 0) {
        // If no variants left, update product to set hasVariants = false
        await storage.updateProduct(productId, { hasVariants: false });
      }

      invalidateCachePrefix("products");
      res.json({ message: "Variant deleted successfully" });
    } catch (error) {
      console.error("Delete variant error:", error);
      res.status(500).json({ message: "Failed to delete variant" });
    }
  });

  app.get("/api/admin/users", requireAdmin(), async (req, res) => {
    try {
      const users = await storage.getAllUsers();
      res.json(users);
    } catch (error) {
      console.error("Get users error:", error);
      res.status(500).json({ message: "Failed to fetch users" });
    }
  });

  app.patch("/api/admin/users/:id", requireAdminOrManager(), async (req, res) => {
    try {
      const { id } = req.params;
      const user = await storage.updateUser(id, req.body);

      if (!user) {
        res.status(404).json({ message: "User not found" });
        return;
      }

      res.json(user);
    } catch (error) {
      console.error("Update user error:", error);
      res.status(500).json({ message: "Failed to update user" });
    }
  });

  app.delete("/api/admin/users/:id", requireSuperAdmin(), async (req, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deleteUser(id);

      if (!deleted) {
        res.status(404).json({ message: "User not found" });
        return;
      }

      res.json({ message: "User deleted successfully" });
    } catch (error) {
      console.error("Delete user error:", error);
      res.status(500).json({ message: "Failed to delete user" });
    }
  });

  app.get("/api/admin/chefs", requireAdmin(), async (req, res) => {
    try {
      const chefs = await storage.getChefs();
      // Compute runtime open/closed status (same logic as public /api/chefs endpoint)
      // so admin panel reflects auto-schedule and manual overrides accurately.
      const legacy = new Set((await db.execute(sql`SELECT id FROM public.chefs c
        WHERE c.is_active AND to_jsonb(c)->>'onboarding_required' = 'false'`)).rows.map(row=>row.id));
      const serializedChefs = chefs.map(chef => {
        const config = buildRestaurantConfig(chef as any);
        const status = calculateRestaurantStatus(config);
        return {
          ...chef,
          isActive: Boolean(chef.isActive),
          legacyOperational: chef.isActive === true && legacy.has(chef.id),
          isCurrentlyOpen: status.isCurrentlyOpen,
          currentScheduleStatus: status.reason,
          nextOpeningTime: status.nextOpeningTime,
          currentSchedulePeriodEndsAt: status.currentSchedulePeriodEndsAt,
        };
      });
      res.json(serializedChefs);
    } catch (error) {
      console.error("Get chefs error:", error);
      res.status(500).json({ message: "Failed to fetch chefs" });
    }
  });

  app.post("/api/admin/chefs", requireAdminOrManager(), async (req, res) => {
    try {
      if (hasHybridPolicy(req.body)) {
        return res.status(400).json({ message: "Save the chef before adding a hybrid policy.", code: "INVALID_HYBRID_POLICY" });
      }
      const { name, description, image, categoryId, address, latitude, longitude,
              lunchEnabled, lunchMinNoticeHours, dinnerEnabled, dinnerMinNoticeHours } = req.body;

      // Validate required fields
      if (!name || !description || !image || !categoryId) {
        res.status(400).json({ message: "Name, description, image, and category are required" });
        return;
      }

      // Validate coordinates if address was provided
      if (address) {
        if (typeof latitude !== "number" || typeof longitude !== "number") {
          res.status(400).json({ message: "Valid coordinates (latitude/longitude) required when address is provided" });
          return;
        }

        // Validate coordinate ranges
        if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
          res.status(400).json({ message: "Invalid coordinates: latitude must be -90 to 90, longitude must be -180 to 180" });
          return;
        }
      }

      await validateNewChefType(req.body.chefType);
      const chef = await storage.createChef(req.body);

      // Create preorder settings if provided
      if (lunchEnabled !== undefined || dinnerEnabled !== undefined) {
        await db.insert(chefPreorderSettings).values({
          chefId: chef.id,
          lunchEnabled: lunchEnabled ?? true,
          lunchMinNoticeHours: lunchMinNoticeHours ?? 24,
          dinnerEnabled: dinnerEnabled ?? true,
          dinnerMinNoticeHours: dinnerMinNoticeHours ?? 12,
        });
      }

      invalidateCache("chefs");
      invalidateCachePrefix("pincode-");
      res.status(201).json(chef);
    } catch (error) {
      if (error instanceof HybridPolicyError) return sendHybridPolicyError(res, error);
      console.error("Create chef error:", error);
      res.status(500).json({ message: "Failed to create chef" });
    }
  });

  app.patch("/api/admin/chefs/:id", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    const { id } = req.params;
    if (hasHybridPolicy(req.body)) {
      try {
        return res.json({ policy: await writeVendorHybridDeliverySettings(id, req.body, req.admin!) });
      } catch (error) {
        return sendHybridPolicyError(res, error);
      }
    }
    try {
      const { address, latitude, longitude, autoScheduleEnabled, openingTime, closingTime,
              lunchEnabled, lunchMinNoticeHours, dinnerEnabled, dinnerMinNoticeHours } = req.body;

      // Validate coordinates if address was provided in update
      if (address) {
        if (typeof latitude !== "number" || typeof longitude !== "number") {
          res.status(400).json({ message: "Valid coordinates (latitude/longitude) required when address is provided" });
          return;
        }

        // Validate coordinate ranges
        if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
          res.status(400).json({ message: "Invalid coordinates: latitude must be -90 to 90, longitude must be -180 to 180" });
          return;
        }
      }

      // ✅ Validate schedule configuration if provided
      if (autoScheduleEnabled !== undefined || openingTime !== undefined || closingTime !== undefined) {
        const scheduleEnabled = autoScheduleEnabled !== undefined ? autoScheduleEnabled : false;
        const opening = openingTime !== undefined ? openingTime : null;
        const closing = closingTime !== undefined ? closingTime : null;
        
        const validationError = validateScheduleConfig(scheduleEnabled, opening, closing);
        if (validationError) {
          res.status(400).json({ message: validationError });
          return;
        }

        console.log(`✅ Admin scheduling update for chef ${id}:`, {
          autoScheduleEnabled: scheduleEnabled,
          openingTime: opening,
          closingTime: closing
        });
      }

      const chef = await updateChefWithHybridGuard(id, req.body);
      if (!chef) {
        res.status(404).json({ message: "Chef not found" });
        return;
      }

      // Upsert Preorder Settings if provided
      if (lunchEnabled !== undefined || dinnerEnabled !== undefined) {
        const existingSettings = await db.query.chefPreorderSettings.findFirst({
          where: eq(chefPreorderSettings.chefId, id)
        });

        if (existingSettings) {
          await db.update(chefPreorderSettings).set({
            lunchEnabled: lunchEnabled ?? existingSettings.lunchEnabled,
            lunchMinNoticeHours: lunchMinNoticeHours ?? existingSettings.lunchMinNoticeHours,
            dinnerEnabled: dinnerEnabled ?? existingSettings.dinnerEnabled,
            dinnerMinNoticeHours: dinnerMinNoticeHours ?? existingSettings.dinnerMinNoticeHours,
            updatedAt: new Date(),
          }).where(eq(chefPreorderSettings.chefId, id));
        } else {
          await db.insert(chefPreorderSettings).values({
            chefId: id,
            lunchEnabled: lunchEnabled ?? true,
            lunchMinNoticeHours: lunchMinNoticeHours ?? 24,
            dinnerEnabled: dinnerEnabled ?? true,
            dinnerMinNoticeHours: dinnerMinNoticeHours ?? 12,
          });
        }
      }

      // ✅ Build response with calculated restaurant status
      const config = buildRestaurantConfig(chef);
      const status = calculateRestaurantStatus(config);

      const response = {
        ...chef,
        isCurrentlyOpen: status.isCurrentlyOpen,
        currentScheduleStatus: status.reason,
        nextOpeningTime: status.nextOpeningTime
      };

      // If isActive or schedule status was changed, broadcast the update
      if (req.body.isActive !== undefined || autoScheduleEnabled !== undefined || openingTime !== undefined || closingTime !== undefined) {
        broadcastChefStatusUpdate(response);
      }

      invalidateCache("chefs");
      invalidateCachePrefix("pincode-");
      res.json(response);
    } catch (error) {
      if (error instanceof HybridPolicyError) return sendHybridPolicyError(res, error);
      const failure = error as { constraint?: string; cause?: { constraint?: string } };
      if ((failure.cause?.constraint ?? failure.constraint) === "partner_pickup_revision_guard") {
        return res.status(409).json({ message: "Suspend this kitchen and review its updated pickup address in Business Operations before reactivating it." });
      }
      console.error("Error updating chef:", error);
      res.status(500).json({ message: "Failed to update chef" });
    }
  });

  app.delete("/api/admin/chefs/:id", requireSuperAdmin(), async (req, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deleteChef(id);

      if (!deleted) {
        res.status(404).json({ message: "Chef not found" });
        return;
      }

      invalidateCache("chefs");
      invalidateCachePrefix("pincode-");
      res.json({ message: "Chef deleted successfully" });
    } catch (error) {
      console.error("Delete chef error:", error);
      res.status(500).json({ message: "Failed to delete chef" });
    }
  });

  app.get("/api/admin/partners", requireAdmin(), async (req, res) => {
    try {
      const partners = await storage.getAllPartners();
      const sanitized = partners.map((partner) => ({
        id: partner.id,
        username: partner.username,
        email: partner.email,
        chefId: partner.chefId,
        lastLoginAt: partner.lastLoginAt,
        createdAt: partner.createdAt,
      }));
      res.json(sanitized);
    } catch (error) {
      console.error("Get partners error:", error);
      res.status(500).json({ message: "Failed to fetch partners" });
    }
  });

  // Create partner
  app.post("/api/admin/partners", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { chefId, username, email, password } = req.body;

      if (!chefId || !username || !email || !password) {
        res.status(400).json({ message: "All fields are required" });
        return;
      }

      if (password.length < 8) {
        res.status(400).json({ message: "Password must be at least 8 characters" });
        return;
      }

      const normalizedUsername = username.trim().toLowerCase();

      if (normalizedUsername.length < 3) {
        res.status(400).json({ message: "Username must be at least 3 characters" });
        return;
      }

      const existingPartner = await storage.getPartnerByUsername(normalizedUsername);
      if (existingPartner) {
        res.status(400).json({ message: "Username already exists" });
        return;
      }

      const chef = await storage.getChefById(chefId);
      if (!chef) {
        res.status(400).json({ message: "Chef not found" });
        return;
      }

      // Prevent creating a partner for a chef that already has a partner
      const allPartners = await storage.getAllPartners();
      const partnerForChef = allPartners.find(p => p.chefId === chefId);
      if (partnerForChef) {
        res.status(400).json({ message: "A partner account for this chef already exists" });
        return;
      }

      // Prevent duplicate partner email
      const normalizedEmail = (email || "").trim().toLowerCase();
      const emailConflict = allPartners.find(p => p.email === normalizedEmail);
      if (emailConflict) {
        res.status(400).json({ message: "Email already in use by another partner" });
        return;
      }

      const passwordHash = await hashPassword(password);
      const partner = await storage.createPartner({
        chefId,
        username: normalizedUsername,
        email: normalizedEmail,
        passwordHash,
      } as any);

      const { passwordHash: _secret, ...account } = partner;
      res.json(account);
    } catch (error) {
      console.error("Error creating partner:", error);
      res.status(500).json({ message: "Failed to create partner" });
    }
  });

  app.delete("/api/admin/partners/:id", requireSuperAdmin(), async (req, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deletePartner(id);

      if (!deleted) {
        res.status(404).json({ message: "Partner not found" });
        return;
      }

      res.json({ message: "Partner deleted successfully" });
    } catch (error) {
      console.error("Delete partner error:", error);
      res.status(500).json({ message: "Failed to delete partner" });
    }
  });

  // Subscription Plans
  // Promotional Banners Management
  app.get("/api/admin/promotional-banners", requireAdmin(), async (req, res) => {
    try {
      const banners = await storage.getAllPromotionalBanners();
      res.json(banners);
    } catch (error) {
      console.error("Error fetching promotional banners:", error);
      res.status(500).json({ message: "Failed to fetch promotional banners" });
    }
  });

  app.post("/api/admin/promotional-banners", requireAdmin(), async (req, res) => {
    try {
      const banner = await storage.createPromotionalBanner(req.body);
      res.status(201).json(banner);
    } catch (error) {
      console.error("Error creating promotional banner:", error);
      res.status(500).json({ message: "Failed to create promotional banner" });
    }
  });

  app.patch("/api/admin/promotional-banners/:id", requireAdmin(), async (req, res) => {
    try {
      const { id } = req.params;
      const banner = await storage.updatePromotionalBanner(id, req.body);
      if (!banner) {
        res.status(404).json({ message: "Banner not found" });
        return;
      }
      res.json(banner);
    } catch (error) {
      console.error("Error updating promotional banner:", error);
      res.status(500).json({ message: "Failed to update promotional banner" });
    }
  });

  app.delete("/api/admin/promotional-banners/:id", requireAdmin(), async (req, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deletePromotionalBanner(id);
      if (!deleted) {
        res.status(404).json({ message: "Banner not found" });
        return;
      }
      res.json({ message: "Banner deleted successfully" });
    } catch (error) {
      console.error("Error deleting promotional banner:", error);
      res.status(500).json({ message: "Failed to delete promotional banner" });
    }
  });

  app.get("/api/admin/subscription-plans", requireAdmin(), async (req, res) => {
    try {
      const plans = await storage.getSubscriptionPlans();
      res.json(plans);
    } catch (error) {
      console.error("Get subscription plans error:", error);
      res.status(500).json({ message: "Failed to fetch subscription plans" });
    }
  });

  app.post("/api/admin/subscription-plans", requireAdminOrManager(), async (req, res) => {
    try {
      const plan = await storage.createSubscriptionPlan(req.body);
      res.status(201).json(plan);
    } catch (error) {
      console.error("Create subscription plan error:", error);
      res.status(500).json({ message: "Failed to create subscription plan" });
    }
  });

  app.patch("/api/admin/subscription-plans/:id", requireAdminOrManager(), async (req, res) => {
    try {
      const { id } = req.params;
      const plan = await storage.updateSubscriptionPlan(id, req.body);

      if (!plan) {
        res.status(404).json({ message: "Subscription plan not found" });
        return;
      }

      res.json(plan);
    } catch (error) {
      console.error("Update subscription plan error:", error);
      res.status(500).json({ message: "Failed to update subscription plan" });
    }
  });

  app.delete("/api/admin/subscription-plans/:id", requireAdminOrManager(), async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deleteSubscriptionPlan(id);
      res.json({ message: "Subscription plan deleted successfully" });
    } catch (error) {
      console.error("Delete subscription plan error:", error);
      res.status(500).json({ message: "Failed to delete subscription plan" });
    }
  });

  // GET all custom subscription requests
  app.get("/api/admin/custom-subscription-requests", requireAdmin(), async (req, res) => {
    try {
      const requests = await storage.getAllCustomSubscriptionRequests();
      const requestsWithTxn = await Promise.all(requests.map(async (r) => {
        if (r.subscriptionId) {
          const sub = await storage.getSubscription(r.subscriptionId);
          return {
            ...r,
            paymentTransactionId: sub?.paymentTransactionId || null,
          };
        }
        return {
          ...r,
          paymentTransactionId: null,
        };
      }));
      res.json(requestsWithTxn);
    } catch (error: any) {
      console.error("Error fetching custom subscription requests:", error);
      res.status(500).json({ message: error.message || "Failed to fetch custom subscription requests" });
    }
  });

  // Approve custom subscription request
  app.patch("/api/admin/custom-subscription-requests/:id/approve", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const { chefId } = req.body;

      if (!chefId) {
        res.status(400).json({ message: "Chef ID is required" });
        return;
      }

      const request = await storage.getCustomSubscriptionRequest(id);
      if (!request) {
        res.status(404).json({ message: "Custom subscription request not found" });
        return;
      }

      if (request.status !== "pending_chef_assignment" && request.status !== "awaiting_payment") {
        res.status(400).json({ message: `Request is already in status: ${request.status}` });
        return;
      }

      const chef = await storage.getChefById(chefId);
      if (!chef) {
        res.status(404).json({ message: "Chef not found" });
        return;
      }

      // Strategy 2: Use a dedicated "Custom Subscriptions" category
      const categories = await storage.getAllCategories();
      let customCategory = categories.find(c => c.name.toLowerCase() === 'custom subscriptions');
      
      if (!customCategory) {
        console.log("Creating dedicated 'Custom Subscriptions' category...");
        customCategory = await storage.createCategory({
          name: "Custom Subscriptions",
          description: "System category for custom user plans",
          image: "",
          iconName: "Star",
          itemCount: "0",
          requiresDeliverySlot: false,
          displayOrder: 999
        });
        
        if (!customCategory) {
          res.status(500).json({ message: "Failed to create the Custom Subscriptions category" });
          return;
        }
      }

      // Create a private custom plan for this subscription request
      const customPlan = await storage.createSubscriptionPlan({
        name: `Custom Roti Plan (${request.customerName} - ${request.rotiPerDay} Rotis)`,
        description: `Custom subscription for ${request.customerName} (${request.rotiPerDay} Rotis/day, ${request.daysPerWeek} days/week)`,
        categoryId: customCategory.id,
        frequency: request.duration === "weekly" ? "weekly" : "monthly",
        price: request.calculatedPrice,
        deliveryDays: request.deliveryDays as string[],
        items: [{ id: "roti", name: "Roti", quantity: request.rotiPerDay }],
        isActive: false, // Hidden from public
        sectionName: "Custom Subscriptions",
        sectionOrder: 99,
      });

      // Calculate start, end date and total deliveries
      const durationDays = request.duration === "weekly" ? 7 : 30;
      const startDate = new Date();
      startDate.setHours(0, 0, 0, 0);
      const endDate = new Date(startDate);
      endDate.setDate(endDate.getDate() + durationDays - 1);

      // Calculate total deliveries mathematically from the calculated price to match exactly what they paid for
      const pricePerRoti = request.pricePerRoti;
      const rotiPerDay = request.rotiPerDay;
      let totalDeliveries = 0;
      if (pricePerRoti && rotiPerDay) {
        totalDeliveries = Math.round(request.calculatedPrice / (rotiPerDay * pricePerRoti));
      }
      
      // Fallback in case division is not possible
      if (!totalDeliveries || isNaN(totalDeliveries)) {
        // Count actual weekday occurrences as fallback
        totalDeliveries = 0;
        const checkDate = new Date(startDate);
        const endCheckDate = new Date(endDate);
        endCheckDate.setHours(23, 59, 59, 999);
        const requestedDays = (request.deliveryDays as string[]).map(d => d.toLowerCase());
        while (checkDate <= endCheckDate) {
          const dayName = checkDate.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
          if (requestedDays.includes(dayName)) {
            totalDeliveries++;
          }
          checkDate.setDate(checkDate.getDate() + 1);
        }
      }

      // Create the subscription record
      const subscription = await storage.createSubscription({
        userId: request.userId,
        planId: customPlan.id,
        chefId: chef.id,
        chefAssignedAt: new Date(),
        deliverySlotId: request.deliverySlotId || null,
        customerName: request.customerName,
        phone: request.phone,
        email: request.email || null,
        address: request.address,
        status: "pending", // awaiting payment
        startDate,
        endDate,
        nextDeliveryDate: startDate,
        nextDeliveryTime: "09:00", // default
        customItems: [{ id: "roti", name: "Roti", quantity: request.rotiPerDay }],
        remainingDeliveries: totalDeliveries,
        totalDeliveries: totalDeliveries,
        isPaid: false,
        paymentTransactionId: null,
        originalPrice: request.calculatedPrice,
        finalAmount: request.calculatedPrice,
        discountAmount: 0,
        walletAmountUsed: 0,
        couponCode: null,
        couponDiscount: 0,
        paymentNotes: null,
        lastDeliveryDate: null,
        deliveryHistory: [],
        pauseStartDate: null,
        pauseResumeDate: null,
      });

      // Update the custom request status
      const updatedRequest = await storage.updateCustomSubscriptionRequest(id, {
        status: "awaiting_payment",
        assignedChefId: chefId,
        approvedBy: req.admin!.username,
        approvedAt: new Date(),
        subscriptionId: subscription.id,
      });

      // Broadcast custom request status update (isolated from standard subscriptions)
      const { broadcastCustomRequestUpdate } = await import("./websocket");
      if (updatedRequest) {
        broadcastCustomRequestUpdate(updatedRequest);
      }

      res.json({
        message: "Custom subscription request approved and converted to pending subscription",
        request: updatedRequest,
        subscription,
      });
    } catch (error: any) {
      console.error("Error approving custom subscription request:", error);
      res.status(500).json({ message: error.message || "Failed to approve request" });
    }
  });

  // Reject custom subscription request
  app.patch("/api/admin/custom-subscription-requests/:id/reject", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const { reason } = req.body;

      if (!reason) {
        res.status(400).json({ message: "Rejection reason is required" });
        return;
      }

      const request = await storage.getCustomSubscriptionRequest(id);
      if (!request) {
        res.status(404).json({ message: "Custom subscription request not found" });
        return;
      }

      if (request.status !== "pending_chef_assignment") {
        res.status(400).json({ message: `Request is already in status: ${request.status}` });
        return;
      }

      const updated = await storage.updateCustomSubscriptionRequest(id, {
        status: "rejected",
        rejectionReason: reason,
        approvedBy: req.admin!.username,
        approvedAt: new Date(),
      });

      res.json({
        message: "Custom subscription request rejected",
        request: updated,
      });
    } catch (error: any) {
      console.error("Error rejecting custom subscription request:", error);
      res.status(500).json({ message: error.message || "Failed to reject request" });
    }
  });

  // Admin: Update price per roti setting
  app.patch("/api/admin/settings/price-per-roti", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { pricePerRoti } = req.body;
      if (pricePerRoti === undefined || isNaN(parseInt(pricePerRoti, 10)) || parseInt(pricePerRoti, 10) <= 0) {
        res.status(400).json({ message: "Valid price per roti is required" });
        return;
      }

      await storage.setAdminSetting("price_per_roti", String(pricePerRoti), "Configured price per roti for custom subscriptions");
      res.json({ message: "Price per roti updated successfully", pricePerRoti });
    } catch (error: any) {
      console.error("Error updating price per roti setting:", error);
      res.status(500).json({ message: error.message || "Failed to update setting" });
    }
  });

  // Get all subscriptions
  app.get("/api/admin/subscriptions", requireAdmin(), async (req, res) => {
    try {
      const subscriptions = await storage.getSubscriptions();
      res.json(subscriptions);
    } catch (error: any) {
      console.error("Error fetching subscriptions:", error);
      res.status(500).json({ message: error.message || "Failed to fetch subscriptions" });
    }
  });

  // Confirm subscription payment
  app.post("/api/admin/subscriptions/:id/confirm-payment", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const subscriptionId = req.params.id?.trim();

      if (!subscriptionId) {
        res.status(400).json({ message: "Subscription ID is required" });
        return;
      }

      const subscription = await storage.getSubscription(subscriptionId);

      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      if (subscription.isPaid) {
        res.status(400).json({
          message: "Subscription already confirmed and active",
          subscription
        });
        return;
      }

      if (!subscription.paymentTransactionId) {
        res.status(400).json({
          message: "No payment transaction ID found. User must submit payment first."
        });
        return;
      }

      // Auto-assign chef if not already assigned
      let chefId = subscription.chefId;
      let chefAssignedAt = subscription.chefAssignedAt;
      let nextDeliveryDate = subscription.nextDeliveryDate;

      if (!chefId) {
        const plan = await storage.getSubscriptionPlan(subscription.planId);
        if (!plan) {
          res.status(404).json({ message: "Subscription plan not found" });
          return;
        }

        const bestChef = await storage.findBestChefForCategory(plan.categoryId);
        if (bestChef) {
          chefId = bestChef.id;
          chefAssignedAt = new Date();
          console.log(`👨‍🍳 Auto-assigned chef ${bestChef.name} (${bestChef.id}) to subscription ${subscriptionId}`);
        } else {
          console.warn(`⚠️ No available chef found for category ${plan.categoryId}`);
        }
      }

      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const plan = await storage.getSubscriptionPlan(subscription.planId);
      if (!plan) {
        res.status(404).json({ message: "Subscription plan not found" });
        return;
      }

      // Calculate nextDeliveryDate starting from tomorrow
      let nextDelivery = new Date(today);
      nextDelivery.setDate(nextDelivery.getDate() + 1); // Start checking from tomorrow
      nextDelivery.setHours(0, 0, 0, 0);

      const deliveryDays = plan.deliveryDays as string[];
      let foundNextDelivery = false;

      if (deliveryDays && deliveryDays.length > 0) {
        const requestedDays = deliveryDays.map(d => d.toLowerCase());
        // Max 30 days check to find next delivery day
        for (let i = 0; i < 30; i++) {
          const dayName = nextDelivery.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
          const isMatch = requestedDays.includes(dayName) || plan.frequency === "daily";
          if (isMatch) {
            foundNextDelivery = true;
            break;
          }
          nextDelivery.setDate(nextDelivery.getDate() + 1);
        }
      }

      if (!foundNextDelivery) {
        nextDelivery = new Date(today);
        nextDelivery.setDate(nextDelivery.getDate() + 1);
      }

      const durationDays = plan.frequency === "weekly" ? 7 : 30;
      const startDate = new Date(today);
      const endDate = new Date(nextDelivery);
      endDate.setDate(endDate.getDate() + durationDays - 1);

      // Update subscription - mark as paid, activate, assign chef, and shift dates starting tomorrow
      const updated = await storage.updateSubscription(subscriptionId, {
        isPaid: true,
        status: "active",
        chefId,
        chefAssignedAt,
        startDate,
        endDate,
        nextDeliveryDate: nextDelivery,
      });

      if (!updated) {
        res.status(500).json({ message: "Failed to update subscription" });
        return;
      }

      // Clean up any existing scheduled logs for this subscription to avoid duplicates/mismatch
      const existingLogs = await storage.getSubscriptionDeliveryLogs(subscriptionId);
      for (const log of existingLogs) {
        if (log.status === "scheduled") {
          await storage.deleteSubscriptionDeliveryLog(log.id);
        }
      }

      // Generate new delivery logs starting tomorrow
      const { generateSubscriptionDeliveryLogs } = await import("./routes");
      await generateSubscriptionDeliveryLogs(
        updated,
        plan,
        nextDelivery,
        endDate,
        updated.nextDeliveryTime || "09:00"
      );

      // If this subscription is associated with a custom request, update its status to "converted"
      const customRequest = await storage.getCustomSubscriptionRequestBySubscriptionId(subscriptionId);
      if (customRequest) {
        await storage.updateCustomSubscriptionRequest(customRequest.id, {
          status: "converted",
        });
        
        // Broadcast custom request status update
        const { broadcastCustomRequestUpdate } = await import("./websocket");
        const updatedRequest = await storage.getCustomSubscriptionRequest(customRequest.id);
        if (updatedRequest) {
          broadcastCustomRequestUpdate(updatedRequest);
        }
      }

      console.log(`✅ Admin confirmed payment for subscription ${subscriptionId} (TxnID: ${subscription.paymentTransactionId}) - Subscription activated`);

      // Broadcast the subscription update to customer, admin, and chef
      const { broadcastSubscriptionUpdate, broadcastSubscriptionAssignmentToPartner } = await import("./websocket");
      if (updated) {
        // Get plan name and chef name for notifications
        const plan = await storage.getSubscriptionPlan(updated.planId);

        // First broadcast general update
        broadcastSubscriptionUpdate(updated);
        console.log(`📣 Broadcasted subscription activation to all connected clients`);

        // Then send specific assignment notification to partner
        if (chefId) {
          const chef = await storage.getChefById(chefId);
          broadcastSubscriptionAssignmentToPartner(updated, chef?.name, plan?.name);
          console.log(`📣 Broadcasted assignment notification to partner (Chef: ${chef?.name})`);
        }
      }

      // Create today's delivery log if the subscription starts today and notify chef
      const checkToday = new Date();
      checkToday.setHours(0, 0, 0, 0);

      // Convert nextDeliveryDate from database (could be string or Date) to Date object for comparison
      let nextDeliveryDateObj = updated.nextDeliveryDate;
      if (typeof nextDeliveryDateObj === 'string') {
        nextDeliveryDateObj = new Date(nextDeliveryDateObj);
      }

      const checkNextDelivery = new Date(nextDeliveryDateObj);
      checkNextDelivery.setHours(0, 0, 0, 0);

      if (checkNextDelivery.getTime() === checkToday.getTime() && chefId) {
        const existingLog = await storage.getDeliveryLogBySubscriptionAndDate(subscriptionId, checkToday);
        if (!existingLog) {
          await storage.createSubscriptionDeliveryLog({
            subscriptionId,
            date: checkToday,
            time: updated.nextDeliveryTime || "09:00",
            status: "scheduled",
            deliveryPersonId: null,
            notes: "Auto-created on payment confirmation",
          });
          console.log(`📋 Created today's delivery log for subscription ${subscriptionId}`);
        }
      }

      res.json({
        message: "Payment verified and subscription activated",
        subscription: updated
      });
    } catch (error: any) {
      console.error("Error confirming subscription payment:", error);
      res.status(500).json({
        message: error.message || "Failed to confirm payment"
      });
    }
  });

  // Verify subscription payment (admin action) - added error handling and logging
  app.post("/api/admin/subscriptions/:id/verify-payment", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;

      console.log("Admin verifying subscription payment:", id);

      const subscription = await db.query.subscriptions.findFirst({
        where: eq(subscriptions.id, id),
      });

      if (!subscription) {
        console.error("Subscription not found for verification:", id);
        return res.status(404).json({ message: "Subscription not found" });
      }

      if (subscription.isPaid) {
        return res.status(400).json({ message: "Payment already verified" });
      }

      if (!subscription.paymentTransactionId) {
        return res.status(400).json({ message: "No payment transaction ID found" });
      }

      // Auto-assign chef if not already assigned
      let chefId = subscription.chefId;
      let chefAssignedAt = subscription.chefAssignedAt;

      if (!chefId) {
        const plan = await storage.getSubscriptionPlan(subscription.planId);
        if (plan) {
          const bestChef = await storage.findBestChefForCategory(plan.categoryId);
          if (bestChef) {
            chefId = bestChef.id;
            chefAssignedAt = new Date();
            console.log(`👨‍🍳 Auto-assigned chef ${bestChef.name} (${bestChef.id}) to subscription ${id}`);
          }
        }
      }

      // Mark as paid, activate, and assign chef
      await db.update(subscriptions)
        .set({
          isPaid: true,
          status: "active",
          chefId,
          chefAssignedAt,
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.id, id));

      console.log("Subscription payment verified successfully:", id);

      res.json({
        message: "Payment verified and subscription activated",
      });
    } catch (error) {
      console.error("Error verifying subscription payment:", error);
      res.status(500).json({
        message: "Failed to verify payment",
        error: error instanceof Error ? error.message : "Unknown error"
      });
    }
  });

  // Admin manually reassign chef to subscription
  app.put("/api/admin/subscriptions/:id/assign-chef", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const { chefId } = req.body;

      if (!chefId) {
        res.status(400).json({ message: "Chef ID is required" });
        return;
      }

      const subscription = await storage.getSubscription(id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      // Verify the chef exists and is active
      const chef = await storage.getChefById(chefId);
      if (!chef) {
        res.status(404).json({ message: "Chef not found" });
        return;
      }

      if (!chef.isActive) {
        res.status(400).json({ message: "Chef is not active" });
        return;
      }

      // Optionally validate chef's category matches plan's category
      const plan = await storage.getSubscriptionPlan(subscription.planId);
      if (plan && chef.categoryId !== plan.categoryId) {
        res.status(400).json({
          message: `Chef ${chef.name} belongs to a different category. Expected category: ${plan.categoryId}, Chef category: ${chef.categoryId}`
        });
        return;
      }

      const updated = await storage.assignChefToSubscription(id, chefId);

      console.log(`👨‍🍳 Admin reassigned chef ${chef.name} (${chefId}) to subscription ${id}`);

      // Broadcast the subscription update to chef and admin
      if (updated) {
        const { broadcastSubscriptionUpdate } = await import("./websocket");
        broadcastSubscriptionUpdate(updated);

        // Notify the newly assigned partner about the subscription
        broadcastSubscriptionAssignmentToPartner(updated, chef.name, plan?.name);

        // Send WhatsApp notification to chef
        const planItems = plan?.items ? (Array.isArray(plan.items) ? plan.items : []) : [];
        sendChefAssignmentNotification(chefId, id, planItems, chef.phone).catch(error => {
          console.warn(`⚠️ Failed to send WhatsApp to chef ${chef.name}:`, error);
        });
      }

      res.json({
        message: `Chef ${chef.name} assigned to subscription successfully`,
        subscription: updated
      });
    } catch (error: any) {
      console.error("Error assigning chef to subscription:", error);
      res.status(500).json({ message: error.message || "Failed to assign chef" });
    }
  });

  // ================= SUBSCRIPTION PAYMENT ADJUSTMENT ENDPOINTS =================

  // Adjust subscription payment with wallet, coupon, and/or discount
  app.post("/api/admin/subscriptions/:id/adjust-payment", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const {
        walletAmount,
        couponCode,
        discountAmount,
        notes,
        transactionId
      } = req.body;

      const subscription = await storage.getSubscription(id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const plan = await storage.getSubscriptionPlan(subscription.planId);
      if (!plan) {
        res.status(404).json({ message: "Subscription plan not found" });
        return;
      }

      let originalPrice = plan.price;
      let walletUsed = 0;
      let couponDiscount = 0;
      let adminDiscount = discountAmount || 0;

      // Validate and apply wallet amount
      if (walletAmount && walletAmount > 0) {
        const user = await storage.getUser(subscription.userId);
        if (!user) {
          res.status(404).json({ message: "User not found" });
          return;
        }

        if (walletAmount > user.walletBalance) {
          res.status(400).json({ message: `Insufficient wallet balance. Available: ${user.walletBalance}` });
          return;
        }

        walletUsed = walletAmount;
      }

      // Validate and apply coupon
      if (couponCode) {
        const coupon = await storage.getCouponByCode(couponCode);
        if (!coupon) {
          res.status(404).json({ message: "Coupon not found" });
          return;
        }

        if (!coupon.isActive) {
          res.status(400).json({ message: "Coupon is not active" });
          return;
        }

        if (coupon.expiryDate && new Date(coupon.expiryDate) < new Date()) {
          res.status(400).json({ message: "Coupon has expired" });
          return;
        }

        if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
          res.status(400).json({ message: "Coupon usage limit reached" });
          return;
        }

        // Calculate coupon discount
        if (coupon.discountType === "percentage") {
          couponDiscount = Math.round(originalPrice * (coupon.discountValue / 100));
          // Apply max discount cap if set
          if (coupon.maxDiscountAmount && couponDiscount > coupon.maxDiscountAmount) {
            couponDiscount = coupon.maxDiscountAmount;
          }
        } else {
          couponDiscount = coupon.discountValue;
        }
      }

      // Calculate final amount
      const finalAmount = Math.max(0, originalPrice - walletUsed - couponDiscount - adminDiscount);

      // Deduct wallet if used
      if (walletUsed > 0) {
        await storage.updateUser(subscription.userId, {
          walletBalance: (await storage.getUser(subscription.userId))!.walletBalance - walletUsed,
        });

        // Create wallet transaction record
        await storage.createWalletTransaction({
          userId: subscription.userId,
          amount: -walletUsed,
          type: "debit",
          description: `Subscription payment for ${plan.name}`,
          referenceId: subscription.id,
          referenceType: "subscription",
        });
      }

      // Increment coupon usage if used
      if (couponCode) {
        const coupon = await storage.getCouponByCode(couponCode);
        if (coupon) {
          await storage.updateCoupon(coupon.id, {
            usedCount: coupon.usedCount + 1,
          });
        }
      }

      // Update subscription with payment details
      const updated = await storage.updateSubscription(id, {
        originalPrice,
        discountAmount: adminDiscount,
        walletAmountUsed: walletUsed,
        couponCode: couponCode || null,
        couponDiscount,
        finalAmount,
        paymentNotes: notes || null,
        paymentTransactionId: transactionId || subscription.paymentTransactionId,
      });

      console.log(`💰 Admin adjusted payment for subscription ${id}: Original ₹${originalPrice}, Wallet ₹${walletUsed}, Coupon ₹${couponDiscount}, Discount ₹${adminDiscount}, Final ₹${finalAmount}`);

      res.json({
        message: "Payment adjusted successfully",
        subscription: updated,
        paymentBreakdown: {
          originalPrice,
          walletUsed,
          couponDiscount,
          adminDiscount,
          finalAmount,
        },
      });
    } catch (error: any) {
      console.error("Error adjusting subscription payment:", error);
      res.status(500).json({ message: error.message || "Failed to adjust payment" });
    }
  });

  // Quick confirm payment without adjustments (for already paid subscriptions)
  app.post("/api/admin/subscriptions/:id/quick-confirm", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const { transactionId, notes } = req.body;

      const subscription = await storage.getSubscription(id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      if (subscription.isPaid) {
        res.status(400).json({ message: "Subscription is already paid" });
        return;
      }

      const plan = await storage.getSubscriptionPlan(subscription.planId);
      if (!plan) {
        res.status(404).json({ message: "Subscription plan not found" });
        return;
      }

      // Auto-assign chef if not already assigned
      let chefId = subscription.chefId;
      let chefAssignedAt = subscription.chefAssignedAt;

      if (!chefId) {
        const bestChef = await storage.findBestChefForCategory(plan.categoryId);
        if (bestChef) {
          chefId = bestChef.id;
          chefAssignedAt = new Date();
          console.log(`👨‍🍳 Auto-assigned chef ${bestChef.name} (${bestChef.id}) to subscription ${id}`);
        }
      }

      // Mark as paid and active
      const updated = await storage.updateSubscription(id, {
        isPaid: true,
        status: "active",
        chefId,
        chefAssignedAt,
        paymentTransactionId: transactionId || null,
        originalPrice: plan.price,
        finalAmount: plan.price,
        paymentNotes: notes || null,
      });

      console.log(`✅ Admin quick-confirmed payment for subscription ${id} (TxnID: ${transactionId || 'N/A'})`);

      res.json({
        message: "Payment confirmed and subscription activated",
        subscription: updated,
      });
    } catch (error: any) {
      console.error("Error quick confirming payment:", error);
      res.status(500).json({ message: error.message || "Failed to confirm payment" });
    }
  });

  // Get payment history/breakdown for a subscription
  app.get("/api/admin/subscriptions/:id/payment-details", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;

      const subscription = await storage.getSubscription(id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const plan = await storage.getSubscriptionPlan(subscription.planId);

      res.json({
        subscriptionId: id,
        planName: plan?.name || "Unknown",
        planPrice: plan?.price || 0,
        isPaid: subscription.isPaid,
        paymentTransactionId: subscription.paymentTransactionId,
        originalPrice: subscription.originalPrice || plan?.price || 0,
        walletAmountUsed: subscription.walletAmountUsed || 0,
        couponCode: subscription.couponCode,
        couponDiscount: subscription.couponDiscount || 0,
        discountAmount: subscription.discountAmount || 0,
        finalAmount: subscription.finalAmount || plan?.price || 0,
        paymentNotes: subscription.paymentNotes,
      });
    } catch (error: any) {
      console.error("Error fetching payment details:", error);
      res.status(500).json({ message: error.message || "Failed to fetch payment details" });
    }
  });

  // Get today's subscription deliveries (used by admin dashboard) - MUST be before :id route
  app.get("/api/admin/subscriptions/today-deliveries", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const allSubscriptions = await storage.getSubscriptions();
      const subscriptions = allSubscriptions.filter(s => s.isPaid && s.status !== "cancelled");

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayStr = today.toISOString().split('T')[0];

      const todaysLogs = await storage.getSubscriptionDeliveryLogsByDate(today);

      const deliveries: any[] = [];
      let preparing = 0;
      let outForDelivery = 0;
      let delivered = 0;
      let scheduled = 0;

      for (const sub of subscriptions) {
        // Skip subscriptions with invalid nextDeliveryDate
        if (!sub.nextDeliveryDate || isNaN(new Date(sub.nextDeliveryDate).getTime())) {
          continue;
        }

        const nextDelivery = new Date(sub.nextDeliveryDate);
        nextDelivery.setHours(0, 0, 0, 0);
        const nextDeliveryStr = nextDelivery.toISOString().split('T')[0];

        if (nextDeliveryStr === todayStr && sub.status !== "paused" && sub.status !== "cancelled") {
          const plan = await storage.getSubscriptionPlan(sub.planId);
          const deliveryLog = todaysLogs.find(log => log.subscriptionId === sub.id);

          const currentStatus = deliveryLog?.status || "scheduled";

          if (currentStatus === "preparing") preparing++;
          else if (currentStatus === "out_for_delivery") outForDelivery++;
          else if (currentStatus === "delivered") delivered++;
          else scheduled++;

          deliveries.push({
            id: deliveryLog?.id || sub.id,
            subscriptionId: sub.id,
            customerName: sub.customerName,
            phone: sub.phone,
            address: sub.address,
            planName: plan?.name || "Unknown Plan",
            time: sub.nextDeliveryTime || "09:00",
            status: currentStatus,
          });
        }
      }

      res.json({
        totalToday: deliveries.length,
        scheduled,
        preparing,
        outForDelivery,
        delivered,
        deliveries,
      });
    } catch (error) {
      console.error("Error fetching today's deliveries:", error);
      res.status(500).json({ message: "Failed to fetch today's deliveries" });
    }
  });

  /**
   * SPECIFIC ROUTES (must be before :id parameterized route!)
   * These need to come first, otherwise /today, /missed-deliveries, etc. will be treated as IDs
   */

  // GET /api/admin/subscriptions/missed-deliveries
  app.get("/api/admin/subscriptions/missed-deliveries", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { dateFrom, dateTo, chefId, limit = 50, offset = 0 } = req.query;
      const allSubscriptions = await storage.getSubscriptions();
      const missedDeliveries = [];

      for (const sub of allSubscriptions) {
        const logs = await storage.getSubscriptionDeliveryLogs(sub.id);
        const missedLogs = logs.filter(log => log.status === "missed");

        for (const log of missedLogs) {
          if (dateFrom) {
            const logDate = new Date(log.date);
            const fromDate = new Date(dateFrom as string);
            if (logDate < fromDate) continue;
          }
          if (dateTo) {
            const logDate = new Date(log.date);
            const toDate = new Date(dateTo as string);
            if (logDate > toDate) continue;
          }
          if (chefId && sub.chefId !== chefId) continue;

          missedDeliveries.push({
            logId: log.id,
            subscriptionId: sub.id,
            userId: sub.userId,
            chefId: sub.chefId,
            customerName: sub.customerName,
            phone: sub.phone,
            address: sub.address,
            deliveryDate: log.date,
            deliveryTime: log.time,
            status: log.status,
            notes: log.notes,
            createdAt: log.createdAt,
          });
        }
      }

      missedDeliveries.sort((a, b) => {
        const dateA = new Date(a.deliveryDate).getTime();
        const dateB = new Date(b.deliveryDate).getTime();
        return dateB - dateA;
      });

      const paginatedResults = missedDeliveries.slice(Number(offset) || 0, (Number(offset) || 0) + Number(limit));
      console.log(`📊 [ADMIN-MISSED] Retrieved ${paginatedResults.length} missed deliveries`);
      res.json({
        total: missedDeliveries.length,
        limit: Number(limit),
        offset: Number(offset) || 0,
        data: paginatedResults,
      });
    } catch (error) {
      console.error("Error fetching missed deliveries:", error);
      res.status(500).json({ message: "Failed to fetch missed deliveries" });
    }
  });

  // GET /api/admin/subscriptions/skipped-deliveries
  app.get("/api/admin/subscriptions/skipped-deliveries", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { dateFrom, dateTo, userId, limit = 50, offset = 0 } = req.query;
      const allSubscriptions = await storage.getSubscriptions();
      const skippedDeliveries = [];

      for (const sub of allSubscriptions) {
        const logs = await storage.getSubscriptionDeliveryLogs(sub.id);
        const skippedLogs = logs.filter(log => log.status === "skipped");

        for (const log of skippedLogs) {
          if (dateFrom) {
            const logDate = new Date(log.date);
            const fromDate = new Date(dateFrom as string);
            if (logDate < fromDate) continue;
          }
          if (dateTo) {
            const logDate = new Date(log.date);
            const toDate = new Date(dateTo as string);
            if (logDate > toDate) continue;
          }
          if (userId && sub.userId !== userId) continue;

          skippedDeliveries.push({
            logId: log.id,
            subscriptionId: sub.id,
            userId: sub.userId,
            customerName: sub.customerName,
            phone: sub.phone,
            address: sub.address,
            deliveryDate: log.date,
            deliveryTime: log.time,
            status: log.status,
            reason: log.notes, // This contains the skip reason
            createdAt: log.createdAt,
          });
        }
      }

      skippedDeliveries.sort((a, b) => {
        const dateA = new Date(a.deliveryDate).getTime();
        const dateB = new Date(b.deliveryDate).getTime();
        return dateB - dateA;
      });

      const paginatedResults = skippedDeliveries.slice(Number(offset) || 0, (Number(offset) || 0) + Number(limit));
      console.log(`📊 [ADMIN-SKIPPED] Retrieved ${paginatedResults.length} skipped deliveries`);
      res.json({
        total: skippedDeliveries.length,
        limit: Number(limit),
        offset: Number(offset) || 0,
        data: paginatedResults,
      });
    } catch (error) {
      console.error("Error fetching skipped deliveries:", error);
      res.status(500).json({ message: "Failed to fetch skipped deliveries" });
    }
  });

  // GET /api/admin/subscriptions/today  
  app.get("/api/admin/subscriptions/today", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todaysLogs = await storage.getSubscriptionDeliveryLogsByDate(today);
      const enrichedDeliveries = [];

      for (const log of todaysLogs) {
        const sub = await storage.getSubscription(log.subscriptionId);
        if (!sub) continue;

        enrichedDeliveries.push({
          logId: log.id,
          subscriptionId: sub.id,
          userId: sub.userId,
          chefId: sub.chefId,
          chefName: sub.chefId ? (await storage.getChefById(sub.chefId))?.name : null,
          planName: (await storage.getSubscriptionPlan(sub.planId))?.name,
          customerName: sub.customerName,
          phone: sub.phone,
          address: sub.address,
          deliveryTime: log.time,
          status: log.status,
          notes: log.notes,
          remainingDeliveries: sub.remainingDeliveries,
        });
      }

      const summary = {
        scheduled: enrichedDeliveries.filter(d => d.status === "scheduled").length,
        preparing: enrichedDeliveries.filter(d => d.status === "preparing").length,
        out_for_delivery: enrichedDeliveries.filter(d => d.status === "out_for_delivery").length,
        delivered: enrichedDeliveries.filter(d => d.status === "delivered").length,
        missed: enrichedDeliveries.filter(d => d.status === "missed").length,
        total: enrichedDeliveries.length,
      };

      console.log(`📋 [ADMIN-TODAY] Today's subscriptions summary:`, summary);
      res.json({
        date: today.toISOString().split('T')[0],
        summary,
        deliveries: enrichedDeliveries,
      });
    } catch (error) {
      console.error("Error fetching today's subscriptions:", error);
      res.status(500).json({ message: "Failed to fetch today's subscriptions" });
    }
  });

  // GET /api/admin/subscriptions/overdue-preparations
  app.get("/api/admin/subscriptions/overdue-preparations", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const allSubscriptions = await storage.getSubscriptions();
      const overduePreparations = [];

      for (const sub of allSubscriptions) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const logs = await storage.getSubscriptionDeliveryLogsByDate(today);
        const todaysLogs = logs.filter(log => log.subscriptionId === sub.id && log.status === "preparing");

        for (const log of todaysLogs) {
          const [hours, minutes] = log.time.split(":").map(Number);
          const scheduledTime = new Date(today);
          scheduledTime.setHours(hours, minutes, 0, 0);
          const now = new Date();

          if (now > scheduledTime) {
            overduePreparations.push({
              logId: log.id,
              subscriptionId: sub.id,
              userId: sub.userId,
              chefId: sub.chefId,
              chefName: sub.chefId ? (await storage.getChefById(sub.chefId))?.name : null,
              customerName: sub.customerName,
              phone: sub.phone,
              address: sub.address,
              scheduledTime: log.time,
              status: log.status,
              minutesOverdue: Math.floor((now.getTime() - scheduledTime.getTime()) / 60000),
            });
          }
        }
      }

      console.log(`⏰ [ADMIN-OVERDUE] Found ${overduePreparations.length} overdue preparations`);
      res.json(overduePreparations);
    } catch (error) {
      console.error("Error fetching overdue preparations:", error);
      res.status(500).json({ message: "Failed to fetch overdue preparations" });
    }
  });

  // GET /api/admin/chef-performance
  app.get("/api/admin/chef-performance", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      const allChefs = await storage.getChefs();
      const allSubscriptions = await storage.getSubscriptions();
      
      interface ChefPerformanceData {
        chefId: string;
        chefName: string;
        deliveryRate: number;
        totalDeliveries: number;
        delivered: number;
        missed: number;
      }

      const performanceData: ChefPerformanceData[] = await Promise.all(
        allChefs.map(async (chef) => {
          // Filter subscriptions for this chef
          const chefSubscriptions = allSubscriptions.filter(sub => sub.chefId === chef.id);
          let totalDeliveries = 0;
          let delivered = 0;
          let missed = 0;

          for (const sub of chefSubscriptions) {
            const logs = await storage.getSubscriptionDeliveryLogs(sub.id);
            const recentLogs = logs.filter(log => new Date(log.date) >= thirtyDaysAgo);
            
            totalDeliveries += recentLogs.length;
            delivered += recentLogs.filter(log => log.status === "delivered").length;
            missed += recentLogs.filter(log => log.status === "missed").length;
          }

          return {
            chefId: chef.id,
            chefName: chef.name,
            deliveryRate: totalDeliveries === 0 ? 0 : Math.round((delivered / totalDeliveries) * 100),
            totalDeliveries,
            delivered,
            missed,
          };
        })
      );

      const sorted = performanceData.sort((a: ChefPerformanceData, b: ChefPerformanceData) => b.deliveryRate - a.deliveryRate);
      res.json({
        leaderboard: sorted,
        period: "Last 30 days",
        lastUpdated: new Date(),
      });
    } catch (error: any) {
      console.error("Error fetching chef performance leaderboard:", error);
      res.status(500).json({ message: error.message || "Failed to fetch leaderboard" });
    }
  });

  // Get subscription by ID
  app.get("/api/admin/subscriptions/:id", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const subscription = await storage.getSubscription(req.params.id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }
      res.json(subscription);
    } catch (error) {
      console.error("Error fetching subscription:", error);
      res.status(500).json({ message: "Failed to fetch subscription" });
    }
  });

  // Get delivery logs for a subscription
  app.get("/api/admin/subscriptions/:id/delivery-logs", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const subscription = await storage.getSubscription(req.params.id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }
      const logs = await storage.getSubscriptionDeliveryLogs(req.params.id);
      res.json(logs);
    } catch (error) {
      console.error("Error fetching delivery logs:", error);
      res.status(500).json({ message: "Failed to fetch delivery logs" });
    }
  });

  // Create a delivery log for a subscription
  app.post("/api/admin/subscriptions/:id/delivery-logs", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const subscription = await storage.getSubscription(req.params.id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const { date, status, notes, deliveryPersonId, deliveryTime } = req.body;

      const log = await storage.createSubscriptionDeliveryLog({
        subscriptionId: req.params.id,
        date: new Date(date),
        status: status || "scheduled",
        notes: notes || null,
        deliveryPersonId: deliveryPersonId || null,
        time: deliveryTime || subscription.nextDeliveryTime || "09:00",
      });

      console.log(`📝 Admin created delivery log for subscription ${req.params.id}: ${status}`);
      res.status(201).json(log);
    } catch (error) {
      console.error("Error creating delivery log:", error);
      res.status(500).json({ message: "Failed to create delivery log" });
    }
  });

  // Update delivery status
  app.patch("/api/admin/subscriptions/:subscriptionId/delivery-logs/:logId", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { subscriptionId, logId } = req.params;
      const { status, notes, deliveryPersonId, deliveryTime } = req.body;

      // Validate IDs
      if (!subscriptionId?.trim() || !logId?.trim()) {
        res.status(400).json({ message: "Valid subscription ID and log ID are required" });
        return;
      }

      // Validate status if provided
      const validStatuses = ["scheduled", "preparing", "out_for_delivery", "delivered", "missed"];
      if (status && !validStatuses.includes(status)) {
        res.status(400).json({
          message: "Invalid status",
          validStatuses
        });
        return;
      }

      // Validate delivery time format if provided
      if (deliveryTime && !/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(deliveryTime)) {
        res.status(400).json({
          message: "Invalid delivery time format. Use HH:mm"
        });
        return;
      }

      const subscription = await storage.getSubscription(subscriptionId.trim());
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const existingLog = await storage.getSubscriptionDeliveryLog(logId.trim());
      if (!existingLog || existingLog.subscriptionId !== subscriptionId.trim()) {
        res.status(404).json({ message: "Delivery log not found" });
        return;
      }

      // Build update data
      const updateData: any = {};
      if (status) updateData.status = status;
      if (notes !== undefined) updateData.notes = notes;
      if (deliveryPersonId !== undefined) updateData.deliveryPersonId = deliveryPersonId;
      if (deliveryTime !== undefined) updateData.time = deliveryTime;

      const updatedLog = await storage.updateSubscriptionDeliveryLog(logId.trim(), updateData);

      if (!updatedLog) {
        res.status(500).json({ message: "Failed to update delivery log" });
        return;
      }

      // If delivery is marked as delivered, update subscription
      if (status === "delivered" && existingLog.date && subscription.remainingDeliveries > 0) {
        await storage.updateSubscription(subscriptionId.trim(), {
          lastDeliveryDate: new Date(existingLog.date),
          remainingDeliveries: Math.max(0, subscription.remainingDeliveries - 1),
        });
        // Sync deliveryHistory JSONB so it stays consistent with delivery logs
        await storage.syncDeliveryHistory(subscriptionId.trim(), "delivered", new Date(existingLog.date), notes || "Marked delivered by admin");
      }

      // Sync deliveryHistory for skipped/missed status changes too
      if ((status === "skipped" || status === "missed") && existingLog.date) {
        await storage.syncDeliveryHistory(subscriptionId.trim(), status as "skipped" | "missed", new Date(existingLog.date), notes || `Marked ${status} by admin`);
      }

      console.log(`✏️ Admin updated delivery log ${logId} status to: ${status}`);
      res.json(updatedLog);
    } catch (error: any) {
      console.error("Error updating delivery log:", error);
      res.status(500).json({
        message: error.message || "Failed to update delivery log"
      });
    }
  });

  // Bulk update delivery status for today's deliveries
  app.post("/api/admin/subscriptions/delivery-logs/today", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const today = new Date();
      const logs = await storage.getSubscriptionDeliveryLogsByDate(today);
      res.json(logs);
    } catch (error) {
      console.error("Error fetching today's delivery logs:", error);
      res.status(500).json({ message: "Failed to fetch today's delivery logs" });
    }
  });

  // Update delivery status for a specific subscription (admin dashboard)
  app.patch("/api/admin/subscriptions/:subscriptionId/delivery-status", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { subscriptionId } = req.params;
      const { status } = req.body;
      const adminId = req.admin?.adminId || "system";

      if (!status || !["scheduled", "preparing", "out_for_delivery", "delivered", "missed"].includes(status)) {
        res.status(400).json({ message: "Invalid status" });
        return;
      }

      const subscription = await storage.getSubscription(subscriptionId);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const time = new Date().toTimeString().slice(0, 5);

      const todaysLogs = await storage.getSubscriptionDeliveryLogsByDate(today);
      let deliveryLog = todaysLogs.find(log => log.subscriptionId === subscriptionId);

      if (!deliveryLog) {
        deliveryLog = await storage.createSubscriptionDeliveryLog({
          subscriptionId,
          date: today,
          time,
          status: status as any,
          deliveryPersonId: null,
          notes: `Status set to ${status} by admin`,
        });
      } else {
        deliveryLog = await storage.updateSubscriptionDeliveryLog(deliveryLog.id, {
          status: status as any,
          notes: `Status updated to ${status} by admin`,
        });
      }

      if (status === "delivered" && subscription.remainingDeliveries > 0) {
        const plan = await storage.getSubscriptionPlan(subscription.planId);
        const subscriptionUpdateData: any = {
          remainingDeliveries: subscription.remainingDeliveries - 1,
          lastDeliveryDate: today,
        };

        // Calculate next delivery date considering scheduled delivery days
        if (plan) {
          const deliveryDays = plan.deliveryDays as string[];
          const maxDate = subscription.endDate || new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
          const nextDelivery = getNextDeliveryDate(subscription.nextDeliveryDate, plan.frequency, deliveryDays, maxDate);
          subscriptionUpdateData.nextDeliveryDate = nextDelivery;
        } else {
          // Fallback if plan not found
          const nextDate = new Date(subscription.nextDeliveryDate);
          nextDate.setDate(nextDate.getDate() + 1);
          subscriptionUpdateData.nextDeliveryDate = nextDate;
        }

        await storage.updateSubscription(subscriptionId, subscriptionUpdateData);
        // PHASE 2: Sync deliveryHistory for delivered orders
        await storage.syncDeliveryHistory(subscriptionId, "delivered", today, "Marked delivered by admin");
      }

      // PHASE 2: Sync deliveryHistory when marked as missed
      if (status === "missed") {
        await storage.syncDeliveryHistory(subscriptionId, "missed", today, "Marked as missed by admin");
        
        // PHASE 4: Send notifications to user
        try {
          const user = await storage.getUser(subscription.userId);
          if (user) {
            const deliveryDate = today.toLocaleDateString("en-IN");
            const deliveryTime = time || "Unknown time";

            // Send WhatsApp notification
            await sendMissedDeliveryNotification(
              user.id,
              user.phone,
              deliveryDate,
              deliveryTime,
              subscriptionId
            );

            // Send email notification if available
            if (user.email) {
              await sendMissedDeliveryEmail(
                user.email,
                user.name || "Valued Customer",
                deliveryDate,
                deliveryTime,
                subscriptionId
              );
            }
          }
        } catch (notifyError) {
          console.warn("⚠️ Failed to send missed delivery notifications:", notifyError);
          // Don't fail the whole operation if notification fails
        }
      }

      console.log(`✅ Admin updated subscription ${subscriptionId} delivery status to: ${status}`);
      res.json(deliveryLog);
    } catch (error) {
      console.error("Error updating delivery status:", error);
      res.status(500).json({ message: "Failed to update delivery status" });
    }
  });

  // Change subscription status (active/paused/cancelled)
  app.patch("/api/admin/subscriptions/:subscriptionId/status", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { subscriptionId } = req.params;
      const { status } = req.body;

      if (!status || !["active", "paused", "cancelled"].includes(status)) {
        res.status(400).json({ message: "Invalid status" });
        return;
      }

      const subscription = await storage.getSubscription(subscriptionId);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const updateData: any = { status };

      if (status === "paused") {
        updateData.pauseStartDate = new Date();
      } else if (status === "active") {
        updateData.pauseStartDate = null;
        updateData.pauseResumeDate = null;
      }

      const updated = await storage.updateSubscription(subscriptionId, updateData);
      console.log(`📋 Admin changed subscription ${subscriptionId} status to: ${status}`);

      // ✅ Broadcast status change to relevant parties (chef and customer)
      try {
        const { broadcastSubscriptionUpdate } = await import("./websocket");
        broadcastSubscriptionUpdate(updated);
      } catch (err) {
        console.log("Note: WebSocket broadcast attempted for subscription status change");
      }

      res.json(updated);
    } catch (error) {
      console.error("Error changing subscription status:", error);
      res.status(500).json({ message: "Failed to change subscription status" });
    }
  });

  /**
   * PHASE 2: Admin Monitoring Endpoint
   * GET /api/admin/subscriptions/missed-deliveries
   * Returns all missed deliveries across subscriptions for admin dashboard
   */
  app.get("/api/admin/subscriptions/missed-deliveries", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { dateFrom, dateTo, chefId, limit = 50, offset = 0 } = req.query;

      // Get all subscriptions
      const allSubscriptions = await storage.getSubscriptions();

      // Collect missed deliveries
      const missedDeliveries = [];

      for (const sub of allSubscriptions) {
        // Check each delivery log
        const logs = await storage.getSubscriptionDeliveryLogs(sub.id);
        const missedLogs = logs.filter(log => log.status === "missed");

        for (const log of missedLogs) {
          // Apply date filters if provided
          if (dateFrom) {
            const logDate = new Date(log.date);
            const fromDate = new Date(dateFrom as string);
            if (logDate < fromDate) continue;
          }

          if (dateTo) {
            const logDate = new Date(log.date);
            const toDate = new Date(dateTo as string);
            if (logDate > toDate) continue;
          }

          // Apply chef filter if provided
          if (chefId && sub.chefId !== chefId) continue;

          missedDeliveries.push({
            logId: log.id,
            subscriptionId: sub.id,
            userId: sub.userId,
            chefId: sub.chefId,
            customerName: sub.customerName,
            phone: sub.phone,
            address: sub.address,
            deliveryDate: log.date,
            deliveryTime: log.time,
            status: log.status,
            notes: log.notes,
            createdAt: log.createdAt,
          });
        }
      }

      // Sort by date descending (most recent first)
      missedDeliveries.sort((a, b) => {
        const dateA = new Date(a.deliveryDate).getTime();
        const dateB = new Date(b.deliveryDate).getTime();
        return dateB - dateA;
      });

      // Apply pagination
      const paginatedResults = missedDeliveries.slice(
        Number(offset) || 0,
        (Number(offset) || 0) + Number(limit)
      );

      console.log(`📊 [ADMIN-MISSED] Retrieved ${paginatedResults.length} missed deliveries (total: ${missedDeliveries.length})`);

      res.json({
        total: missedDeliveries.length,
        limit: Number(limit),
        offset: Number(offset) || 0,
        data: paginatedResults,
      });
    } catch (error) {
      console.error("Error fetching missed deliveries:", error);
      res.status(500).json({ message: "Failed to fetch missed deliveries" });
    }
  });

  /**
   * PHASE 2: Today's Subscriptions Monitoring
   * GET /api/admin/subscriptions/today
   * Returns all subscription deliveries scheduled for today
   */
  app.get("/api/admin/subscriptions/today", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      // Get all delivery logs for today
      const todaysLogs = await storage.getSubscriptionDeliveryLogsByDate(today);

      // Enrich with subscription details
      const enrichedDeliveries = [];

      for (const log of todaysLogs) {
        const sub = await storage.getSubscription(log.subscriptionId);
        if (!sub) continue;

        enrichedDeliveries.push({
          logId: log.id,
          subscriptionId: sub.id,
          userId: sub.userId,
          chefId: sub.chefId,
          chefName: sub.chefId ? (await storage.getChefById(sub.chefId))?.name : null,
          planName: (await storage.getSubscriptionPlan(sub.planId))?.name,
          customerName: sub.customerName,
          phone: sub.phone,
          address: sub.address,
          deliveryTime: log.time,
          status: log.status,
          notes: log.notes,
          remainingDeliveries: sub.remainingDeliveries,
        });
      }

      // Group by status for summary
      const summary = {
        scheduled: enrichedDeliveries.filter(d => d.status === "scheduled").length,
        preparing: enrichedDeliveries.filter(d => d.status === "preparing").length,
        out_for_delivery: enrichedDeliveries.filter(d => d.status === "out_for_delivery").length,
        delivered: enrichedDeliveries.filter(d => d.status === "delivered").length,
        missed: enrichedDeliveries.filter(d => d.status === "missed").length,
        total: enrichedDeliveries.length,
      };

      console.log(`📋 [ADMIN-TODAY] Today's subscriptions summary:`, summary);

      res.json({
        date: today.toISOString().split('T')[0],
        summary,
        deliveries: enrichedDeliveries,
      });
    } catch (error) {
      console.error("Error fetching today's subscriptions:", error);
      res.status(500).json({ message: "Failed to fetch today's subscriptions" });
    }
  });

  /**
   * GET /api/admin/subscriptions/overdue-preparations
   * Get subscriptions that are in "preparing" status but past their scheduled delivery time
   */
  app.get("/api/admin/subscriptions/overdue-preparations", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const allSubscriptions = await storage.getSubscriptions();
      const overduePreparations = [];

      for (const sub of allSubscriptions) {
        // Get today's scheduled deliveries for this subscription
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const logs = await storage.getSubscriptionDeliveryLogsByDate(today);

        const todaysLogs = logs.filter(log => log.subscriptionId === sub.id && log.status === "preparing");

        for (const log of todaysLogs) {
          // Parse the time and check if it's past the scheduled delivery time
          const [hours, minutes] = log.time.split(":").map(Number);
          const scheduledTime = new Date(today);
          scheduledTime.setHours(hours, minutes, 0, 0);

          const now = new Date();
          if (now > scheduledTime) {
            // This preparation is overdue
            overduePreparations.push({
              logId: log.id,
              subscriptionId: sub.id,
              userId: sub.userId,
              chefId: sub.chefId,
              chefName: sub.chefId ? (await storage.getChefById(sub.chefId))?.name : null,
              customerName: sub.customerName,
              phone: sub.phone,
              address: sub.address,
              scheduledTime: log.time,
              status: log.status,
              minutesOverdue: Math.floor((now.getTime() - scheduledTime.getTime()) / 60000),
            });
          }
        }
      }

      console.log(`⏰ [ADMIN-OVERDUE] Found ${overduePreparations.length} overdue preparations`);

      res.json(overduePreparations);
    } catch (error) {
      console.error("Error fetching overdue preparations:", error);
      res.status(500).json({ message: "Failed to fetch overdue preparations" });
    }
  });



  // Manual subscription adjustment (add/remove deliveries)
  app.post("/api/admin/subscriptions/:id/adjust", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { adjustment, deliveryAdjustment, reason, extendDays, status, nextDeliveryDate } = req.body;
      const subscription = await storage.getSubscription(req.params.id);

      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const updateData: any = {};

      // Adjust remaining deliveries (support both parameter names)
      const deliveryChange = adjustment ?? deliveryAdjustment;
      if (typeof deliveryChange === 'number' && deliveryChange !== 0) {
        const newRemaining = Math.max(0, subscription.remainingDeliveries + deliveryChange);
        updateData.remainingDeliveries = newRemaining;
        updateData.totalDeliveries = Math.max(0, subscription.totalDeliveries + deliveryChange);
      }

      // Extend subscription end date
      if (typeof extendDays === 'number' && extendDays > 0 && subscription.endDate) {
        const currentEndDate = new Date(subscription.endDate);
        currentEndDate.setDate(currentEndDate.getDate() + extendDays);
        updateData.endDate = currentEndDate;
      }

      // Update status
      if (status && ["active", "paused", "cancelled"].includes(status)) {
        updateData.status = status;
        if (status === "active") {
          updateData.pauseStartDate = null;
          updateData.pauseResumeDate = null;
        }
      }

      // Update next delivery date
      if (nextDeliveryDate) {
        updateData.nextDeliveryDate = new Date(nextDeliveryDate);
      }

      const updated = await storage.updateSubscription(req.params.id, updateData);

      console.log(`⚙️ Admin adjusted subscription ${req.params.id}: deliveryChange=${deliveryChange}, status=${status}, extendDays=${extendDays}, reason=${reason}`);

      // Broadcast the subscription update
      if (updated) {
        const { broadcastSubscriptionUpdate } = await import("./websocket");
        broadcastSubscriptionUpdate(updated);
      }

      res.json({ message: "Subscription adjusted successfully", subscription: updated });
    } catch (error) {
      console.error("Error adjusting subscription:", error);
      res.status(500).json({ message: "Failed to adjust subscription" });
    }
  });

  // Admin pause/resume subscription
  app.post("/api/admin/subscriptions/:id/status", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { status, pauseStartDate, pauseResumeDate } = req.body;
      const subscription = await storage.getSubscription(req.params.id);

      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const updateData: any = { status };

      if (status === "paused") {
        updateData.pauseStartDate = pauseStartDate ? new Date(pauseStartDate) : new Date();
        if (pauseResumeDate) {
          updateData.pauseResumeDate = new Date(pauseResumeDate);
        }
      } else if (status === "active") {
        updateData.pauseStartDate = null;
        updateData.pauseResumeDate = null;
      }

      const updated = await storage.updateSubscription(req.params.id, updateData);
      console.log(`🔄 Admin updated subscription ${req.params.id} status to: ${status}`);

      // Broadcast the subscription update
      if (updated) {
        const { broadcastSubscriptionUpdate } = await import("./websocket");
        broadcastSubscriptionUpdate(updated);
      }

      res.json(updated);
    } catch (error) {
      console.error("Error updating subscription status:", error);
      res.status(500).json({ message: "Failed to update subscription status" });
    }
  });

  // Cancel subscription with optional refund
  app.post("/api/admin/subscriptions/:id/cancel", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { reason, refundAmount, refundReason } = req.body;
      const subscription = await storage.getSubscription(req.params.id);

      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      // Update subscription status to cancelled
      const updated = await storage.updateSubscription(req.params.id, {
        status: "cancelled",
        pauseStartDate: null,
        pauseResumeDate: null,
      });

      // Process refund if applicable
      if (refundAmount && refundAmount > 0) {
        // Add to user's wallet
        await storage.createWalletTransaction({
          userId: subscription.userId,
          amount: refundAmount,
          type: "credit",
          description: refundReason || `Subscription cancellation refund - ${reason || 'No reason provided'}`,
          referenceId: subscription.id,
          referenceType: "subscription_refund",
        });

        console.log(`💰 Refund of ${refundAmount} processed for subscription ${req.params.id}`);
      }

      console.log(`❌ Admin cancelled subscription ${req.params.id}: ${reason || 'No reason provided'}`);
      res.json({ message: "Subscription cancelled successfully", subscription: updated, refundProcessed: !!refundAmount });
    } catch (error) {
      console.error("Error cancelling subscription:", error);
      res.status(500).json({ message: "Failed to cancel subscription" });
    }
  });

  // Update remaining delivery count
  app.put("/api/admin/subscriptions/:id/update-count", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { deliveriesRemaining, reason } = req.body;

      // Strict validation: must be non-negative integer with reasonable upper bound
      if (typeof deliveriesRemaining !== 'number' || !Number.isInteger(deliveriesRemaining) || deliveriesRemaining < 0) {
        res.status(400).json({ message: "Deliveries remaining must be a non-negative integer" });
        return;
      }

      if (deliveriesRemaining > 1000) {
        res.status(400).json({ message: "Deliveries remaining cannot exceed 1000" });
        return;
      }

      const subscription = await storage.getSubscription(req.params.id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const previousCount = subscription.remainingDeliveries;
      const updated = await storage.updateSubscription(req.params.id, {
        remainingDeliveries: deliveriesRemaining,
      });

      console.log(`📊 Admin updated subscription ${req.params.id} delivery count: ${previousCount} -> ${deliveriesRemaining} (${reason || 'No reason'})`);
      res.json({
        message: "Delivery count updated successfully",
        subscription: updated,
        previousCount,
        newCount: deliveriesRemaining
      });
    } catch (error) {
      console.error("Error updating delivery count:", error);
      res.status(500).json({ message: "Failed to update delivery count" });
    }
  });

  // Change delivery time slot
  app.put("/api/admin/subscriptions/:id/change-slot", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { deliverySlotId, deliveryTime, reason } = req.body;

      // Require at least one of deliverySlotId or deliveryTime
      if (!deliverySlotId && !deliveryTime) {
        res.status(400).json({ message: "Either deliverySlotId or deliveryTime is required" });
        return;
      }

      const subscription = await storage.getSubscription(req.params.id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      // Validate the delivery slot exists and is active if provided
      let validatedSlotTime = deliveryTime;
      if (deliverySlotId) {
        const slot = await storage.getDeliveryTimeSlotById(deliverySlotId);
        if (!slot) {
          res.status(400).json({ message: "Invalid delivery slot ID" });
          return;
        }
        if (!slot.isActive) {
          res.status(400).json({ message: "Selected delivery slot is not active" });
          return;
        }
        // Use the slot's start time if deliveryTime wasn't provided
        validatedSlotTime = deliveryTime || slot.startTime;
      }

      // Validate time format if provided (HH:mm)
      if (validatedSlotTime && !/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(validatedSlotTime)) {
        res.status(400).json({ message: "Invalid delivery time format (use HH:mm)" });
        return;
      }

      const previousSlot = subscription.deliverySlotId;
      const previousTime = subscription.nextDeliveryTime;

      const updated = await storage.updateSubscription(req.params.id, {
        deliverySlotId: deliverySlotId || subscription.deliverySlotId,
        nextDeliveryTime: validatedSlotTime || subscription.nextDeliveryTime,
      });

      console.log(`🕐 Admin changed subscription ${req.params.id} delivery slot: ${previousSlot} -> ${deliverySlotId || 'unchanged'} (${reason || 'No reason'})`);
      res.json({
        message: "Delivery slot changed successfully",
        subscription: updated,
        previousSlot,
        newSlot: deliverySlotId || previousSlot
      });
    } catch (error) {
      console.error("Error changing delivery slot:", error);
      res.status(500).json({ message: "Failed to change delivery slot" });
    }
  });

  // Mark subscription as expired
  app.put("/api/admin/subscriptions/:id/expire", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { reason } = req.body;

      const subscription = await storage.getSubscription(req.params.id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const updated = await storage.updateSubscription(req.params.id, {
        status: "expired",
        remainingDeliveries: 0,
        pauseStartDate: null,
        pauseResumeDate: null,
      });

      console.log(`⏰ Admin expired subscription ${req.params.id}: ${reason || 'No reason provided'}`);
      res.json({ message: "Subscription marked as expired", subscription: updated });
    } catch (error) {
      console.error("Error expiring subscription:", error);
      res.status(500).json({ message: "Failed to expire subscription" });
    }
  });

  // Extend subscription (add more days/deliveries)
  app.put("/api/admin/subscriptions/:id/extend", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { additionalDays, additionalDeliveries, reason } = req.body;

      if (!additionalDays && !additionalDeliveries) {
        res.status(400).json({ message: "Either additionalDays or additionalDeliveries is required" });
        return;
      }

      // Validate additionalDays if provided
      if (additionalDays !== undefined && additionalDays !== null) {
        if (typeof additionalDays !== 'number' || !Number.isInteger(additionalDays) || additionalDays < 1) {
          res.status(400).json({ message: "additionalDays must be a positive integer" });
          return;
        }
        if (additionalDays > 365) {
          res.status(400).json({ message: "additionalDays cannot exceed 365" });
          return;
        }
      }

      // Validate additionalDeliveries if provided
      if (additionalDeliveries !== undefined && additionalDeliveries !== null) {
        if (typeof additionalDeliveries !== 'number' || !Number.isInteger(additionalDeliveries) || additionalDeliveries < 1) {
          res.status(400).json({ message: "additionalDeliveries must be a positive integer" });
          return;
        }
        if (additionalDeliveries > 500) {
          res.status(400).json({ message: "additionalDeliveries cannot exceed 500" });
          return;
        }
      }

      const subscription = await storage.getSubscription(req.params.id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const updateData: any = {};

      if (additionalDays && typeof additionalDays === 'number' && additionalDays > 0) {
        const currentEndDate = subscription.endDate ? new Date(subscription.endDate) : new Date();
        currentEndDate.setDate(currentEndDate.getDate() + additionalDays);
        updateData.endDate = currentEndDate;
      }

      if (additionalDeliveries && typeof additionalDeliveries === 'number' && additionalDeliveries > 0) {
        updateData.remainingDeliveries = (subscription.remainingDeliveries || 0) + additionalDeliveries;
        updateData.totalDeliveries = (subscription.totalDeliveries || 0) + additionalDeliveries;
      }

      // If subscription was expired or cancelled, reactivate it
      if (subscription.status === "expired" || subscription.status === "cancelled") {
        updateData.status = "active";
      }

      const updated = await storage.updateSubscription(req.params.id, updateData);

      console.log(`📈 Admin extended subscription ${req.params.id}: +${additionalDays || 0} days, +${additionalDeliveries || 0} deliveries (${reason || 'No reason'})`);
      res.json({
        message: "Subscription extended successfully",
        subscription: updated,
        extended: {
          additionalDays: additionalDays || 0,
          additionalDeliveries: additionalDeliveries || 0
        }
      });
    } catch (error) {
      console.error("Error extending subscription:", error);
      res.status(500).json({ message: "Failed to extend subscription" });
    }
  });

  // Delete subscription
  app.delete("/api/admin/subscriptions/:id", requireSuperAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;

      const subscription = await storage.getSubscription(id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      // Delete all delivery logs for this subscription first
      const logs = await storage.getSubscriptionDeliveryLogs(id);
      for (const log of logs) {
        await storage.deleteSubscriptionDeliveryLog(log.id);
      }

      // Delete the subscription
      await storage.deleteSubscription(id);

      console.log(`🗑️ Admin deleted subscription ${id} for ${subscription.customerName}`);
      res.json({ message: "Subscription deleted successfully" });
    } catch (error) {
      console.error("Error deleting subscription:", error);
      res.status(500).json({ message: "Failed to delete subscription" });
    }
  });

  // Renew subscription (create new subscription based on existing one)
  app.post("/api/admin/subscriptions/:id/renew", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { startDate, customPrice, paymentStatus } = req.body;

      // Validate customPrice if provided
      if (customPrice !== undefined && customPrice !== null) {
        if (typeof customPrice !== 'number' || customPrice < 0) {
          res.status(400).json({ message: "customPrice must be a non-negative number" });
          return;
        }
        if (customPrice > 100000) {
          res.status(400).json({ message: "customPrice cannot exceed 100000" });
          return;
        }
      }

      // Validate startDate if provided
      if (startDate) {
        const parsedDate = new Date(startDate);
        if (isNaN(parsedDate.getTime())) {
          res.status(400).json({ message: "Invalid startDate format" });
          return;
        }
      }

      // Validate paymentStatus if provided
      const validStatuses = ["pending", "confirmed", "paid"];
      if (paymentStatus && !validStatuses.includes(paymentStatus)) {
        res.status(400).json({ message: `paymentStatus must be one of: ${validStatuses.join(", ")}` });
        return;
      }

      const subscription = await storage.getSubscription(req.params.id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      // Get the plan to determine duration and deliveries
      const plan = await storage.getSubscriptionPlan(subscription.planId);
      if (!plan) {
        res.status(404).json({ message: "Subscription plan not found" });
        return;
      }

      const newStartDate = startDate ? new Date(startDate) : new Date();

      // Calculate duration based on frequency and original subscription settings
      const deliveryDays = plan.deliveryDays as string[] || [];
      const deliveriesPerPeriod = deliveryDays.length || 1;

      // Use original subscription's total deliveries (nullish coalescing to preserve 0), fallback to 30 only if null/undefined
      const totalDeliveries = subscription.totalDeliveries ?? 30;

      // Calculate duration based on deliveries and frequency
      let durationDays = 30; // default
      if (plan.frequency === "daily") {
        durationDays = totalDeliveries;
      } else if (plan.frequency === "weekly") {
        durationDays = Math.ceil(totalDeliveries / deliveriesPerPeriod) * 7;
      } else if (plan.frequency === "monthly") {
        durationDays = Math.ceil(totalDeliveries / deliveriesPerPeriod) * 30;
      }

      const newEndDate = new Date(newStartDate);
      newEndDate.setDate(newEndDate.getDate() + durationDays);

      // Create a new subscription based on the existing one
      const newSubscription = await storage.createSubscription({
        userId: subscription.userId,
        planId: subscription.planId,
        customerName: subscription.customerName,
        phone: subscription.phone,
        email: subscription.email,
        status: paymentStatus === "confirmed" ? "active" : "pending",
        startDate: newStartDate,
        endDate: newEndDate,
        nextDeliveryDate: newStartDate,
        nextDeliveryTime: subscription.nextDeliveryTime || "09:00",
        totalDeliveries: totalDeliveries,
        remainingDeliveries: totalDeliveries,
        deliverySlotId: subscription.deliverySlotId,
        address: subscription.address,
        chefId: subscription.chefId,
        chefAssignedAt: subscription.chefAssignedAt,
        originalPrice: customPrice || plan.price,
        finalAmount: customPrice || plan.price,
        isPaid: false,
        couponCode: null,
        walletAmountUsed: 0,
        discountAmount: 0,
        couponDiscount: 0,
        paymentNotes: null,
        paymentTransactionId: null,
        customItems: null,
        lastDeliveryDate: null,
        deliveryHistory: [],
        pauseStartDate: null,
        pauseResumeDate: null,
      });

      console.log(`🔄 Admin renewed subscription ${req.params.id} -> ${newSubscription.id}`);
      res.json({
        message: "Subscription renewed successfully",
        newSubscription,
        previousSubscriptionId: req.params.id
      });
    } catch (error) {
      console.error("Error renewing subscription:", error);
      res.status(500).json({ message: "Failed to renew subscription" });
    }
  });

  // Reports
  app.get("/api/admin/reports/revenue", requireAdmin(), async (req, res) => {
    try {
      const { from, to } = req.query;
      const { getPeriodRange } = await import("./analytics");
      const { generateRevenueReport } = await import("./reports");
      
      const range = {
        start: from ? new Date(from as string) : getPeriodRange("month").start,
        end: to ? new Date(to as string) : new Date()
      };
      
      const orders = await storage.getAllOrders();
      const report = generateRevenueReport(orders, range);
      res.json(report);
    } catch (error) {
      console.error("Get revenue report error:", error);
      res.status(500).json({ message: "Failed to fetch revenue report" });
    }
  });

  app.get("/api/admin/reports/completed-orders", requireAdmin(), async (req, res) => {
    try {
      const { from, to } = req.query;
      const { getPeriodRange } = await import("./analytics");
      const { generateCompletedOrdersReport } = await import("./reports");
      
      const range = {
        start: from ? new Date(from as string) : getPeriodRange("month").start,
        end: to ? new Date(to as string) : new Date()
      };
      
      const orders = await storage.getAllOrders();
      const report = generateCompletedOrdersReport(orders, range);
      res.json(report);
    } catch (error) {
      console.error("Get completed orders report error:", error);
      res.status(500).json({ message: "Failed to fetch completed orders report" });
    }
  });

  app.get("/api/admin/reports/cancelled-orders", requireAdmin(), async (req, res) => {
    try {
      const { from, to } = req.query;
      const { getPeriodRange } = await import("./analytics");
      const { generateCancelledOrdersReport } = await import("./reports");
      
      const range = {
        start: from ? new Date(from as string) : getPeriodRange("month").start,
        end: to ? new Date(to as string) : new Date()
      };
      
      const orders = await storage.getAllOrders();
      const report = generateCancelledOrdersReport(orders, range);
      res.json(report);
    } catch (error) {
      console.error("Get cancelled orders report error:", error);
      res.status(500).json({ message: "Failed to fetch cancelled orders report" });
    }
  });

  app.get("/api/admin/reports/customers", requireAdmin(), async (req, res) => {
    try {
      const { from, to } = req.query;
      const { getPeriodRange } = await import("./analytics");
      const { generateCustomerReport } = await import("./reports");
      
      const range = {
        start: from ? new Date(from as string) : getPeriodRange("month").start,
        end: to ? new Date(to as string) : new Date()
      };
      
      const orders = await storage.getAllOrders();
      const users = await storage.getAllUsers();
      const report = generateCustomerReport(orders, users, range);
      res.json(report);
    } catch (error) {
      console.error("Get customer report error:", error);
      res.status(500).json({ message: "Failed to fetch customer report" });
    }
  });

  app.get("/api/admin/reports/chefs", requireAdmin(), async (req, res) => {
    try {
      const { from, to, chefId } = req.query;
      const report = await storage.getChefReport(
        from ? new Date(from as string) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        to ? new Date(to as string) : new Date(),
        chefId as string | undefined
      );
      res.json(report);
    } catch (error) {
      console.error("Get chef report error:", error);
      res.status(500).json({ message: "Failed to fetch chef report" });
    }
  });

  app.post("/api/admin/local-qa/pricing-preview", requireAdminOrManager(), async (req, res) => {
    const { directLoopbackOtpRequest } = await import("./services/sharedDevOtp");
    if (process.env.NODE_ENV !== "development" || process.env.ROTIHAI_LOCAL_QA_MODE !== "acceptance" ||
        !directLoopbackOtpRequest(req)) {
      return res.sendStatus(404);
    }
    const price = z.number().int().min(1).max(100000);
    const pair = z.object({ agreedPrice: price, customerPrice: price }).strict();
    const input = pair.extend({
      mode: z.literal("LOCAL QA"), quantity: z.number().int().min(1).max(100),
      pickupLatitude: z.number().min(-90).max(90), pickupLongitude: z.number().min(-180).max(180),
      latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180),
      pincode: z.string().regex(/^\d{6}$/), size: pair.optional(), variantId: z.string().max(100).optional(),
    }).strict().safeParse(req.body);
    if (!input.success) return res.status(400).json({ message: "Enter a valid LOCAL QA pricing scenario." });
    res.setHeader("Cache-Control", "no-store");
    try {
      const { previewLocalHotelQuote } = await import("./billing");
      return res.json(await previewLocalHotelQuote(input.data));
    } catch (error) {
      if (error instanceof BillingError) return res.status(error.status).json({ code: error.code, message: error.message });
      return res.status(503).json({ message: "The LOCAL QA pricing preview is unavailable." });
    }
  });

  app.get("/api/admin/reports/rotihai-earnings", requireAdmin(), async (req, res) => {
    try {
      const { from, to } = req.query;
      const report = await storage.getRothiaiEarningsReport(
        from ? new Date(from as string) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        to ? new Date(to as string) : new Date()
      );
      res.json(report);
    } catch (error) {
      console.error("Get rotihai earnings report error:", error);
      res.status(500).json({ message: "Failed to fetch rotihai earnings report" });
    }
  });

  app.get("/api/admin/reports/chef-payout", requireAdmin(), async (req, res) => {
    try {
      const { from, to, chefId } = req.query;
      const report = await storage.getChefPayoutDetails(
        from ? new Date(from as string) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        to ? new Date(to as string) : new Date(),
        chefId as string | undefined
      );
      res.json(report);
    } catch (error) {
      console.error("Get chef payout details error:", error);
      res.status(500).json({ message: "Failed to fetch chef payout details" });
    }
  });

  // Get payout status for an order
  app.get("/api/admin/payouts/:orderId", requireAdmin(), async (req, res) => {
    try {
      const { orderId } = req.params;
      const payout = await storage.getChefPayoutStatus(orderId);
      res.json(payout || { status: "no_record" });
    } catch (error) {
      console.error("Get payout status error:", error);
      res.status(500).json({ message: "Failed to fetch payout status" });
    }
  });

  // Visitor Analytics Reports
  app.get("/api/admin/reports/visitors", requireAdmin(), async (req, res) => {
    try {
      const todayVisitors = await storage.getTodayVisitors();
      const totalVisitors = await storage.getTotalVisitors();
      const uniqueVisitors = await storage.getUniqueVisitors();
      const visitorsByPage = await storage.getVisitorsByPage();
      const visitorsLastNDays = await storage.getVisitorsLastNDays(30);

      res.json({
        todayVisitors,
        totalVisitors,
        uniqueVisitors,
        visitorsByPage,
        visitorsLastNDays,
      });
    } catch (error) {
      console.error("Get visitors report error:", error);
      res.status(500).json({ message: "Failed to fetch visitors report" });
    }
  });

  // Delivery Settings
  app.get("/api/admin/delivery-settings", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    if (req.query.view === "global" || req.query.view === "coverage-preview") {
      res.set("Cache-Control", "private, no-store");
      try {
        if (req.query.view === "global") return res.json(await readGlobalDeliveryPricing());
        const { view: _view, ...inputs } = req.query;
        return res.json(await previewDeliveryCoverage(inputs));
      } catch (error) {
        if (error instanceof BillingError) return res.status(error.status).json({ code: error.code, message: error.message });
        return sendHybridPolicyError(res,error);
      }
    }
    if (req.query.view === "hybrid-preview") {
      res.set("Cache-Control", "private, no-store");
      const { view: _view, ...inputs } = req.query;
      try { return res.json(await readHybridDeliveryPreview(req.admin!, inputs)); }
      catch (error) { return sendHybridPolicyError(res, error); }
    }
    if (req.query.view === "hybrid") {
      res.set("Cache-Control", "no-store");
      try {
        return res.json(await readHybridDeliverySettings(req.admin!, req.query.history === "true"));
      } catch (error) {
        return sendHybridPolicyError(res, error);
      }
    }
    try {
      const settings = await storage.getDeliverySettings();
      res.json(settings);
    } catch (error) {
      console.error("Get delivery settings error:", error);
      res.status(500).json({ message: "Failed to fetch delivery settings" });
    }
  });

  app.post("/api/admin/delivery-settings", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    if (hasHybridPolicy(req.body)) {
      try {
        return res.status(201).json({ policy: await writeGlobalHybridDeliverySettings(req.body, req.admin!) });
      } catch (error) {
        return sendHybridPolicyError(res, error);
      }
    }
    try {
      const setting = await storage.createDeliverySetting(req.body);
      res.status(201).json(setting);
    } catch (error) {
      if (error instanceof DeliveryRateSettingError) return res.status(error.status).json({ message: error.message });
      console.error("Create delivery setting error:", error);
      res.status(500).json({ message: "Failed to create delivery setting" });
    }
  });

  app.patch("/api/admin/delivery-settings/:id", requireAdminOrManager(), async (req, res) => {
    if (hasHybridPolicy(req.body)) {
      return res.status(400).json({ message: "Publish a new hybrid policy revision through delivery settings.", code: "INVALID_HYBRID_POLICY" });
    }
    try {
      const { id } = req.params;
      const setting = await storage.updateDeliverySetting(id, req.body);

      if (!setting) {
        res.status(404).json({ message: "Delivery setting not found" });
        return;
      }

      res.json(setting);
    } catch (error) {
      if (error instanceof DeliveryRateSettingError) return res.status(error.status).json({ message: error.message });
      console.error("Update delivery setting error:", error);
      res.status(500).json({ message: "Failed to update delivery setting" });
    }
  });

  app.delete("/api/admin/delivery-settings/:id", requireSuperAdmin(), async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deleteDeliverySetting(id);
      res.json({ message: "Delivery setting deleted successfully" });
    } catch (error) {
      console.error("Delete delivery setting error:", error);
      res.status(500).json({ message: "Failed to delete delivery setting" });
    }
  });

  // ──────────────────── DELIVERY PARTNER PAYOUT SLABS ────────────────────

  // Get all delivery partner payout slabs
  app.get("/api/admin/delivery-partner-payouts", requireAdmin(), async (req, res) => {
    try {
      const payouts = await storage.getDeliveryPartnerPayouts();
      res.json(payouts);
    } catch (error) {
      console.error("Get delivery partner payouts error:", error);
      res.status(500).json({ message: "Failed to fetch delivery partner payouts" });
    }
  });

  // Create new delivery partner payout slab
  app.post("/api/admin/delivery-partner-payouts", requireAdminOrManager(), async (req, res) => {
    try {
      console.log("[PAYOUT-CREATE] Request body:", req.body);
      const min = Number(req.body.minDistance), max = Number(req.body.maxDistance);
      if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || min >= max)
        return res.status(400).json({message:"Minimum distance must be below maximum distance."});
      const payout = await storage.createDeliveryPartnerPayout(req.body);
      res.status(201).json(payout);
    } catch (error: any) {
      console.error("[PAYOUT-CREATE] Error:", error.message || error);
      if (error.cause) console.error("[PAYOUT-CREATE] Cause:", error.cause);
      res.status(500).json({ message: "Failed to create delivery partner payout", error: error.message });
    }
  });

  // Update delivery partner payout slab
  app.patch("/api/admin/delivery-partner-payouts/:id", requireAdminOrManager(), async (req, res) => {
    try {
      const { id } = req.params;
      const payout = await storage.updateDeliveryPartnerPayout(id, req.body);

      if (!payout) {
        res.status(404).json({ message: "Delivery partner payout not found" });
        return;
      }

      res.json(payout);
    } catch (error) {
      console.error("Update delivery partner payout error:", error);
      res.status(500).json({ message: "Failed to update delivery partner payout" });
    }
  });

  // Delete delivery partner payout slab
  app.delete("/api/admin/delivery-partner-payouts/:id", requireSuperAdmin(), async (req, res) => {
    try {
      const { id } = req.params;
      const success = await storage.deleteDeliveryPartnerPayout(id);

      if (!success) {
        res.status(404).json({ message: "Delivery partner payout not found" });
        return;
      }

      res.json({ message: "Delivery partner payout deleted successfully" });
    } catch (error) {
      console.error("Delete delivery partner payout error:", error);
      res.status(500).json({ message: "Failed to delete delivery partner payout" });
    }
  });

  // SMS Notification Settings
  app.get("/api/admin/sms-settings", requireAdmin(), async (req, res) => {
    try {
      const smsSettings = await storage.getSMSSettings();
      res.json(smsSettings || {
        enableSMS: false,
        smsGateway: "twilio",
        fromNumber: "",
        apiKey: ""
      });
    } catch (error) {
      console.error("Get SMS settings error:", error);
      res.status(500).json({ message: "Failed to fetch SMS settings" });
    }
  });

  app.post("/api/admin/sms-settings", requireAdmin(), async (req, res) => {
    try {
      const { enableSMS, smsGateway, fromNumber, apiKey } = req.body;

      const settings = {
        enableSMS: !!enableSMS,
        smsGateway: smsGateway || "twilio",
        fromNumber: fromNumber || "",
        apiKey: apiKey || ""
      };

      const result = await storage.updateSMSSettings(settings);
      console.log(`✅ SMS settings updated: ${enableSMS ? "ENABLED" : "DISABLED"}`);
      res.json(result);
    } catch (error) {
      console.error("Update SMS settings error:", error);
      res.status(500).json({ message: "Failed to update SMS settings" });
    }
  });

  // Notification Settings (Combined WhatsApp + SMS)
  app.get("/api/admin/notification-settings", requireAdmin(), async (req, res) => {
    try {
      const smsSettings = await storage.getSMSSettings();

      // Get WhatsApp settings from environment or storage
      const enableWhatsApp = process.env.WHATSAPP_API_URL ? true : false;
      const whatsappPhoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || "";

      const settings = {
        enableWhatsApp,
        whatsappPhoneNumberId,
        enableSMS: smsSettings?.enableSMS || false,
        smsGateway: smsSettings?.smsGateway || "twilio",
        fromNumber: smsSettings?.fromNumber || "",
        updatedAt: smsSettings?.updatedAt
      };

      res.json(settings);
    } catch (error) {
      console.error("Error fetching notification settings:", error);
      res.status(500).json({ message: "Failed to fetch notification settings" });
    }
  });

  app.post("/api/admin/notification-settings", requireAdmin(), async (req, res) => {
    try {
      const { enableWhatsApp, enableSMS, smsGateway, fromNumber, apiKey } = req.body;

      // Validate that at least one method is enabled
      if (!enableWhatsApp && !enableSMS) {
        res.status(400).json({ message: "At least one notification method must be enabled" });
        return;
      }

      // Update SMS settings in storage
      const smsSettings = {
        enableSMS: !!enableSMS,
        smsGateway: smsGateway || "twilio",
        fromNumber: fromNumber || "",
        apiKey: apiKey || ""
      };

      await storage.updateSMSSettings(smsSettings);

      // WhatsApp settings are environment-based, log the intent
      console.log(`✅ Notification settings updated - WhatsApp: ${enableWhatsApp ? "ENABLED" : "DISABLED"}, SMS: ${enableSMS ? "ENABLED" : "DISABLED"}`);

      const settings = {
        enableWhatsApp,
        whatsappPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || "",
        enableSMS,
        smsGateway,
        fromNumber,
        updatedAt: new Date()
      };

      res.json(settings);
    } catch (error) {
      console.error("Update notification settings error:", error);
      res.status(500).json({ message: "Failed to update notification settings" });
    }
  });

  // Wallet Settings
  app.get("/api/admin/wallet-settings", requireAdmin(), async (req, res) => {
    try {
      // Get the most recent wallet settings (active or not)
      const walletSetting = await db.query.walletSettings.findFirst({
        orderBy: (ws, { desc }) => desc(ws.updatedAt)
      });
      
      // Get the most recent referral rewards (active or not)
      const referralSetting = await db.query.referralRewards.findFirst({
        orderBy: (rr, { desc }) => desc(rr.updatedAt)
      });

      const defaultWallet = {
        maxUsagePerOrder: 10,
        minOrderAmount: 0,
        referrerBonus: 100,
        referredBonus: 50
      };
      const defaultReferral = {
        maxReferralsPerMonth: 10,
        maxEarningsPerMonth: 500,
        expiryDays: 30
      };

      // Combine wallet and referral settings
      const response = {
        // From walletSettings table
        id: walletSetting?.id || "default",
        maxUsagePerOrder: walletSetting?.maxUsagePerOrder || defaultWallet.maxUsagePerOrder,
        minOrderAmount: walletSetting?.minOrderAmount || defaultWallet.minOrderAmount,
        referrerBonus: walletSetting?.referrerBonus || defaultWallet.referrerBonus,
        referredBonus: walletSetting?.referredBonus || defaultWallet.referredBonus,
        isActive: walletSetting?.isActive !== undefined ? walletSetting.isActive : true,
        // From referralRewards table
        maxReferralsPerMonth: referralSetting?.maxReferralsPerMonth || defaultReferral.maxReferralsPerMonth,
        maxEarningsPerMonth: referralSetting?.maxEarningsPerMonth || defaultReferral.maxEarningsPerMonth,
        expiryDays: referralSetting?.expiryDays || defaultReferral.expiryDays,
      };

      console.log("[ADMIN] Wallet settings response:", response);
      res.json(response);
    } catch (error) {
      console.error("Get wallet settings error:", error);
      res.status(500).json({ message: "Failed to fetch wallet settings" });
    }
  });

  app.post("/api/admin/wallet-settings", requireAdminOrManager(), async (req, res) => {
    try {
      const {
        maxUsagePerOrder,
        referrerBonus,
        referredBonus,
        minOrderAmount,
        maxReferralsPerMonth,
        maxEarningsPerMonth,
        expiryDays,
        isActive = true
      } = req.body;

      console.log("[ADMIN WALLET SETTINGS] Request received:", {
        maxUsagePerOrder,
        minOrderAmount,
        referrerBonus,
        referredBonus,
        isActive,
      });

      // Update wallet settings - mark all others as inactive
      await db.update(walletSettings).set({ isActive: false });

      console.log("[ADMIN WALLET SETTINGS] Attempting to INSERT into walletSettings with:", {
        maxUsagePerOrder,
        minOrderAmount: minOrderAmount || 0,
        referrerBonus,
        referredBonus,
        isActive,
      });

      const [newWalletSettings] = await db.insert(walletSettings).values({
        maxUsagePerOrder,
        minOrderAmount: minOrderAmount || 0,
        referrerBonus,
        referredBonus,
        isActive,
      }).returning();

      console.log("[ADMIN WALLET SETTINGS] Successfully saved to walletSettings:", newWalletSettings);

      // Update referral rewards
      const existingRewards = await db.query.referralRewards.findFirst({
        where: (rr, { eq }) => eq(rr.isActive, true),
      });

      if (existingRewards) {
        console.log("[ADMIN WALLET SETTINGS] Updating existing referralRewards...");
        const [updatedRewards] = await db.update(referralRewards)
          .set({
            referrerBonus,
            referredBonus,
            minOrderAmount: minOrderAmount || 0,
            maxReferralsPerMonth: maxReferralsPerMonth || 0,
            maxEarningsPerMonth: maxEarningsPerMonth || 0,
            expiryDays: expiryDays || 0,
            isActive,
            updatedAt: new Date(),
          })
          .where(eq(referralRewards.id, existingRewards.id))
          .returning();
        console.log("[ADMIN WALLET SETTINGS] Successfully updated referralRewards:", updatedRewards);
        res.json({ ...newWalletSettings, ...updatedRewards });
      } else {
        console.log("[ADMIN WALLET SETTINGS] Creating new referralRewards...");
        const [newRewards] = await db.insert(referralRewards).values({
          name: "Admin Configuration",
          referrerBonus,
          referredBonus,
          minOrderAmount: minOrderAmount || 0,
          maxReferralsPerMonth: maxReferralsPerMonth || 0,
          maxEarningsPerMonth: maxEarningsPerMonth || 0,
          expiryDays: expiryDays || 0,
          isActive,
        }).returning();
        console.log("[ADMIN WALLET SETTINGS] Successfully created referralRewards:", newRewards);
        res.json({ ...newWalletSettings, ...newRewards });
      }
    } catch (error) {
      console.error("Update wallet settings error:", error);
      res.status(500).json({ message: "Failed to update wallet settings" });
    }
  });

  // 🆕 Platform Fee Configuration Management
  app.get("/api/admin/platform-fee-config", requireAdmin(), async (req, res) => {
    try {
      const config = await storage.getPlatformFeeConfig();
      res.json(config);
    } catch (error: any) {
      console.error("Get platform fee config error:", error);
      res.status(500).json({ message: "Failed to fetch platform fee configuration" });
    }
  });

  app.post("/api/admin/platform-fee-config", requireAdminOrManager(), async (req, res) => {
    try {
      const { enabled, below100, below200, above200 } = req.body;

      console.log("[PLATFORM-FEE CONFIG] Update request:", {
        enabled,
        below100,
        below200,
        above200,
      });

      const config = {
        enabled: !!enabled,
        below100: Number(below100) || 0,
        below200: Number(below200) || 0,
        above200: Number(above200) || 0,
      };

      await storage.savePlatformFeeConfig(config);

      console.log("[PLATFORM-FEE CONFIG] Successfully saved:", config);
      res.json(config);
    } catch (error: any) {
      console.error("Save platform fee config error:", error);
      res.status(500).json({ message: "Failed to save platform fee configuration" });
    }
  });

  // Public API: Get platform fee config (for checkout display)
  app.get("/api/platform-fee-config", async (req, res) => {
    try {
      const config = await storage.getPlatformFeeConfig();
      res.json(config);
    } catch (error: any) {
      console.error("Get platform fee config error:", error);
      // Return safe default on error - no fee
      res.json({ enabled: false, below100: 0, below200: 0, above200: 0 });
    }
  });

  // Admin Cart Settings Management
  app.get("/api/admin/cart-settings", requireAdmin(), async (req, res) => {
    try {
      const settings = await storage.getCartSettings();
      res.json(settings);
    } catch (error: any) {
      console.error("Error fetching cart settings:", error);
      res.status(500).json({ message: error.message || "Failed to fetch cart settings" });
    }
  });

  app.post("/api/admin/cart-settings", requireAdminOrManager(), async (req, res) => {
    try {
      const { categoryId, minOrderAmount } = req.body;

      if (!categoryId || minOrderAmount === undefined) {
        res.status(400).json({ message: "Category ID and minimum order amount are required" });
        return;
      }

      const setting = await storage.createCartSetting({
        categoryId,
        minOrderAmount,
        categoryName: '', // Will be fetched in storage.createCartSetting
        isActive: true
      });
      res.status(201).json(setting);
    } catch (error: any) {
      console.error("Error creating cart setting:", error);
      res.status(500).json({ message: error.message || "Failed to create cart setting" });
    }
  });

  app.patch("/api/admin/cart-settings/:id", requireAdminOrManager(), async (req, res) => {
    try {
      const { id } = req.params;
      const setting = await storage.updateCartSetting(id, req.body);

      if (!setting) {
        res.status(404).json({ message: "Cart setting not found" });
        return;
      }

      res.json(setting);
    } catch (error: any) {
      console.error("Error updating cart setting:", error);
      res.status(500).json({ message: error.message || "Failed to update cart setting" });
    }
  });

  app.delete("/api/admin/cart-settings/:id", requireAdminOrManager(), async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deleteCartSetting(id);
      res.json({ message: "Cart setting deleted successfully" });
    } catch (error: any) {
      console.error("Error deleting cart setting:", error);
      res.status(500).json({ message: error.message || "Failed to delete cart setting" });
    }
  });

  // ================= SUBSCRIPTION DELIVERY LOGS MANAGEMENT =================

  // Get all delivery logs with optional date filter
  app.get("/api/admin/delivery-logs", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { date, subscriptionId } = req.query;

      if (date) {
        const logs = await storage.getSubscriptionDeliveryLogsByDate(new Date(date as string));
        res.json(logs);
      } else if (subscriptionId) {
        const logs = await storage.getSubscriptionDeliveryLogs(subscriptionId as string);
        res.json(logs);
      } else {
        // Get today's logs by default
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const logs = await storage.getSubscriptionDeliveryLogsByDate(today);
        res.json(logs);
      }
    } catch (error) {
      console.error("Get delivery logs error:", error);
      res.status(500).json({ message: "Failed to fetch delivery logs" });
    }
  });

  // Get a specific delivery log
  app.get("/api/admin/delivery-logs/:id", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const log = await storage.getSubscriptionDeliveryLog(id);

      if (!log) {
        res.status(404).json({ message: "Delivery log not found" });
        return;
      }

      res.json(log);
    } catch (error) {
      console.error("Get delivery log error:", error);
      res.status(500).json({ message: "Failed to fetch delivery log" });
    }
  });

  // Update delivery log status
  app.put("/api/admin/delivery-logs/:id/status", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const { status, notes } = req.body;

      const validStatuses = ["scheduled", "preparing", "out_for_delivery", "delivered", "missed"];
      if (!status || !validStatuses.includes(status)) {
        res.status(400).json({ message: "Valid status is required (scheduled, preparing, out_for_delivery, delivered, missed)" });
        return;
      }

      const existingLog = await storage.getSubscriptionDeliveryLog(id);
      if (!existingLog) {
        res.status(404).json({ message: "Delivery log not found" });
        return;
      }

      const updatedLog = await storage.updateSubscriptionDeliveryLog(id, {
        status,
        notes: notes || existingLog.notes
      });

      res.json(updatedLog);
    } catch (error) {
      console.error("Update delivery log status error:", error);
      res.status(500).json({ message: "Failed to update delivery log status" });
    }
  });

  // Assign delivery partner to a delivery log
  app.put("/api/admin/delivery-logs/:id/assign-delivery-partner", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const { deliveryPersonId } = req.body;

      const existingLog = await storage.getSubscriptionDeliveryLog(id);
      if (!existingLog) {
        res.status(404).json({ message: "Delivery log not found" });
        return;
      }

      // Verify delivery person exists if provided
      if (deliveryPersonId) {
        const deliveryPerson = await storage.getDeliveryPersonnel(deliveryPersonId);
        if (!deliveryPerson) {
          res.status(404).json({ message: "Delivery person not found" });
          return;
        }
      }

      const updatedLog = await storage.updateSubscriptionDeliveryLog(id, {
        deliveryPersonId: deliveryPersonId || null
      });

      res.json(updatedLog);
    } catch (error) {
      console.error("Assign delivery partner error:", error);
      res.status(500).json({ message: "Failed to assign delivery partner" });
    }
  });

  // Mark delivery as delivered (shortcut endpoint)
  app.post("/api/admin/delivery-logs/:id/mark-delivered", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const { notes } = req.body;

      const existingLog = await storage.getSubscriptionDeliveryLog(id);
      if (!existingLog) {
        res.status(404).json({ message: "Delivery log not found" });
        return;
      }

      const updatedLog = await storage.updateSubscriptionDeliveryLog(id, {
        status: "delivered",
        notes: notes || existingLog.notes
      });

      res.json(updatedLog);
    } catch (error) {
      console.error("Mark delivered error:", error);
      res.status(500).json({ message: "Failed to mark as delivered" });
    }
  });

  // Mark delivery as missed (shortcut endpoint)
  app.post("/api/admin/delivery-logs/:id/mark-missed", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const { notes } = req.body;

      const existingLog = await storage.getSubscriptionDeliveryLog(id);
      if (!existingLog) {
        res.status(404).json({ message: "Delivery log not found" });
        return;
      }

      const updatedLog = await storage.updateSubscriptionDeliveryLog(id, {
        status: "missed",
        notes: notes || existingLog.notes
      });

      res.json(updatedLog);
    } catch (error) {
      console.error("Mark missed error:", error);
      res.status(500).json({ message: "Failed to mark as missed" });
    }
  });

  // Delete a delivery log
  app.delete("/api/admin/delivery-logs/:id", requireSuperAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;

      const existingLog = await storage.getSubscriptionDeliveryLog(id);
      if (!existingLog) {
        res.status(404).json({ message: "Delivery log not found" });
        return;
      }

      await storage.deleteSubscriptionDeliveryLog(id);
      res.json({ message: "Delivery log deleted successfully" });
    } catch (error) {
      console.error("Delete delivery log error:", error);
      res.status(500).json({ message: "Failed to delete delivery log" });
    }
  });

  // ================= REFERRAL REWARDS SETTINGS =================

  // Get all referral reward settings
  app.get("/api/admin/referral-rewards", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const rewards = await storage.getAllReferralRewards();
      res.json(rewards);
    } catch (error) {
      console.error("Error fetching referral rewards:", error);
      res.status(500).json({ message: "Failed to fetch referral rewards" });
    }
  });

  // Create referral reward setting
  app.post("/api/admin/referral-rewards", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const validation = insertReferralRewardSchema.safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({ message: fromZodError(validation.error).toString() });
        return;
      }
      const reward = await storage.createReferralReward(validation.data);
      res.status(201).json(reward);
    } catch (error) {
      console.error("Error creating referral reward:", error);
      res.status(500).json({ message: "Failed to create referral reward" });
    }
  });

  // Update referral reward setting
  app.patch("/api/admin/referral-rewards/:id", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const validation = insertReferralRewardSchema.partial().safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({ message: fromZodError(validation.error).toString() });
        return;
      }
      const reward = await storage.updateReferralReward(id, validation.data);
      if (!reward) {
        res.status(404).json({ message: "Referral reward not found" });
        return;
      }
      res.json(reward);
    } catch (error) {
      console.error("Error updating referral reward:", error);
      res.status(500).json({ message: "Failed to update referral reward" });
    }
  });

  // Delete referral reward setting
  app.delete("/api/admin/referral-rewards/:id", requireSuperAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deleteReferralReward(id);
      if (!deleted) {
        res.status(404).json({ message: "Referral reward not found" });
        return;
      }
      res.json({ message: "Referral reward deleted successfully" });
    } catch (error) {
      console.error("Error deleting referral reward:", error);
      res.status(500).json({ message: "Failed to delete referral reward" });
    }
  });

  // ================= COUPON MANAGEMENT =================

  // Get all coupons
  app.get("/api/admin/coupons", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const coupons = await storage.getAllCoupons();
      res.json(coupons);
    } catch (error) {
      console.error("Error fetching coupons:", error);
      res.status(500).json({ message: "Failed to fetch coupons" });
    }
  });

  // Create coupon
  app.post("/api/admin/coupons", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      // Prepare data with defaults
      const couponData = {
        ...req.body,
        code: req.body.code?.trim().toUpperCase(),
        validFrom: req.body.validFrom || new Date().toISOString(),
        validUntil: req.body.validUntil,
        perUserLimit: req.body.perUserLimit || 1,
      };

      const validation = insertCouponSchema.refine(c=>c.validFrom<=c.validUntil,"Invalid date range").safeParse(couponData);
      if (!validation.success) {
        res.status(400).json({ message: fromZodError(validation.error).toString() });
        return;
      }

      const coupon = await storage.createCoupon(validation.data);
      res.status(201).json(coupon);
    } catch (error) {
      console.error("Error creating coupon:", error);
      res.status(500).json({ message: "Failed to create coupon" });
    }
  });

  // Update coupon
  app.patch("/api/admin/coupons/:id", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const validation = insertCouponSchema.partial().safeParse(req.body);
      if (!validation.success) {
        res.status(400).json({ message: fromZodError(validation.error).toString() });
        return;
      }
      const current=await db.query.coupons.findFirst({where:(t,{eq})=>eq(t.id,id)});
      if(!current)return res.sendStatus(404);
      if((validation.data.validFrom??current.validFrom)>(validation.data.validUntil??current.validUntil))return res.status(400).json({message:"Invalid date range."});
      await storage.updateCoupon(id, {...validation.data,code:validation.data.code?.trim().toUpperCase()??current.code});
      res.json({ message: "Coupon updated successfully" });
    } catch (error) {
      console.error("Error updating coupon:", error);
      res.status(500).json({ message: "Failed to update coupon" });
    }
  });

  // Delete coupon
  app.delete("/api/admin/coupons/:id", requireSuperAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deleteCoupon(id);
      if (!deleted) {
        res.status(404).json({ message: "Coupon not found" });
        return;
      }
      res.json({ message: "Coupon deleted successfully" });
    } catch (error) {
      console.error("Error deleting coupon:", error);
      res.status(500).json({ message: "Failed to delete coupon" });
    }
  });

  // Get coupon statistics
  app.get("/api/admin/coupon-stats", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const stats = await storage.getCouponStats();
      res.json(stats);
    } catch (error) {
      console.error("Error fetching coupon stats:", error);
      res.status(500).json({ message: "Failed to fetch coupon statistics" });
    }
  });

  // ============ PAYMENT SETTINGS ENDPOINTS (DATABASE) ============

  // Helper: Initialize default payment settings in database (once)
  const initializePaymentSettings = async () => {
    try {
      const existing = await db.query.paymentSettings.findFirst();
      if (!existing) {
        await db.insert(paymentSettings).values({
          merchantPhone: process.env.VITE_MERCHANT_PHONE || "9773765103",
          merchantName: "RotiHai",
          upiId: process.env.VITE_UPI_ID || "sayyedtanveer1410-1@oksbi",
          supportPhone: "918169020290",
          platformFeeEnabled: false,
          platformFeeBelow100: 0,
          platformFeeBelow200: 0,
          platformFeeAbove200: 0,
          roadDistanceMultiplier: "1.50", // 🛣️ Default 1.5x multiplier for road distance adjustment
        });
        console.log("✅ Initialized default payment settings in database");
      }
    } catch (error: any) {
      if (error.message && error.message.includes("road_distance_multiplier")) {
        console.warn("⚠️  [MIGRATION PENDING] road_distance_multiplier column missing - run migration: migrations/0015_add_road_distance_multiplier.sql");
      } else {
        console.error("Error initializing payment settings:", error);
      }
    }
  };

  // Call initialize on startup
  if (process.env.ROTIHAI_HOSTED_QA !== "true") initializePaymentSettings();

  // Helper: Read payment settings from database
  const readPaymentSettings = async () => {
    try {
      const settings = await db.query.paymentSettings.findFirst();
      if (!settings) {
        // Return defaults if table is empty
        return {
          merchantPhone: process.env.VITE_MERCHANT_PHONE || "9773765103",
          merchantName: "RotiHai",
          upiId: process.env.VITE_UPI_ID || "sayyedtanveer1410-1@oksbi",
          supportPhone: "918169020290",
          platformFeeEnabled: false,
          platformFeeBelow100: 0,
          platformFeeBelow200: 0,
          platformFeeAbove200: 0,
          enableRoadDistanceMultiplier: true,
          roadDistanceMultiplier: "1.50",
        };
      }
      return settings;
    } catch (error) {
      console.error("Error reading payment settings from database:", error);
      // Return safe defaults on error
      return {
        merchantPhone: process.env.VITE_MERCHANT_PHONE || "9773765103",
        merchantName: "RotiHai",
        upiId: process.env.VITE_UPI_ID || "sayyedtanveer1410-1@oksbi",
        supportPhone: "918169020290",
        platformFeeEnabled: false,
        platformFeeBelow100: 0,
        platformFeeBelow200: 0,
        platformFeeAbove200: 0,
        enableRoadDistanceMultiplier: true,
        roadDistanceMultiplier: "1.50",
      };
    }
  };

  // Helper: Update payment settings in database
  const writePaymentSettings = async (settings: any) => {
    try {
      console.log("[PAYMENT-SETTINGS-WRITE] Starting write operation with settings:", {
        platformFeeEnabled: settings.platformFeeEnabled,
        platformFeeBelow100: settings.platformFeeBelow100,
        platformFeeBelow200: settings.platformFeeBelow200,
        platformFeeAbove200: settings.platformFeeAbove200,
      });

      const existing = await db.query.paymentSettings.findFirst();
      console.log("[PAYMENT-SETTINGS-WRITE] Existing record found:", !!existing, existing?.id);
      
      let result;
      if (existing) {
        // Update existing record
        console.log("[PAYMENT-SETTINGS-WRITE] Executing UPDATE for ID:", existing.id);
        
        const updated = await db.update(paymentSettings)
          .set({
            merchantPhone: settings.merchantPhone,
            merchantName: settings.merchantName,
            upiId: settings.upiId,
            supportPhone: settings.supportPhone,
            platformFeeEnabled: settings.platformFeeEnabled,
            platformFeeBelow100: settings.platformFeeBelow100,
            platformFeeBelow200: settings.platformFeeBelow200,
            platformFeeAbove200: settings.platformFeeAbove200,
            enableRoadDistanceMultiplier: settings.enableRoadDistanceMultiplier === undefined ? true : !!settings.enableRoadDistanceMultiplier,
            roadDistanceMultiplier: settings.roadDistanceMultiplier || "1.50",
            updatedAt: new Date(),
          })
          .where(eq(paymentSettings.id, existing.id))
          .returning();
        
        result = updated[0];
        console.log("[PAYMENT-SETTINGS-WRITE] ✅ UPDATE successful, result:", {
          id: result?.id,
          platformFeeEnabled: result?.platformFeeEnabled,
          platformFeeBelow100: result?.platformFeeBelow100,
        });
      } else {
        // Insert new record
        console.log("[PAYMENT-SETTINGS-WRITE] No existing record, executing INSERT");
        
        const inserted = await db.insert(paymentSettings)
          .values({
            merchantPhone: settings.merchantPhone,
            merchantName: settings.merchantName,
            upiId: settings.upiId,
            supportPhone: settings.supportPhone,
            platformFeeEnabled: settings.platformFeeEnabled,
            platformFeeBelow100: settings.platformFeeBelow100,
            platformFeeBelow200: settings.platformFeeBelow200,
            platformFeeAbove200: settings.platformFeeAbove200,
            enableRoadDistanceMultiplier: settings.enableRoadDistanceMultiplier === undefined ? true : !!settings.enableRoadDistanceMultiplier,
            roadDistanceMultiplier: settings.roadDistanceMultiplier || "1.50",
          })
          .returning();
        
        result = inserted[0];
        console.log("[PAYMENT-SETTINGS-WRITE] ✅ INSERT successful, result:", {
          id: result?.id,
          platformFeeEnabled: result?.platformFeeEnabled,
        });
      }
      
      console.log("[PAYMENT-SETTINGS-WRITE] ✅ Database operation complete, returning result");
      return result;
    } catch (error) {
      console.error("[PAYMENT-SETTINGS-WRITE] ❌ ERROR:", {
        message: (error as any)?.message,
        code: (error as any)?.code,
        detail: (error as any)?.detail,
      });
      throw error;
    }
  };

  // Public: Get payment settings (for payment UI)
  app.get("/api/payment-settings", async (req, res) => {
    try {
      const settings = await readPaymentSettings();
      res.setHeader("Cache-Control", "no-store");
      if (process.env.ROTIHAI_HOSTED_QA === "true") {
        return res.json({
          ...settings, merchantPhone: "", upiId: "", supportPhone: "",
          orderGateway: hostedFeatures() ? publicGatewayMode() : "unavailable", deliveryPricingVersion: ordinaryDeliveryPricingVersion(),
        });
      }
      res.json({ ...settings, orderGateway: publicGatewayMode(), deliveryPricingVersion: ordinaryDeliveryPricingVersion() });
    } catch (error) {
      console.error("Error fetching payment settings:", error);
      res.status(500).json({ message: "Failed to fetch payment settings" });
    }
  });

  // Admin: Get payment settings
  app.get("/api/admin/payment-settings", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const settings = await readPaymentSettings();
      res.json(settings);
    } catch (error) {
      console.error("Error fetching payment settings:", error);
      res.status(500).json({ message: "Failed to fetch payment settings" });
    }
  });

  // Admin: Save payment settings
  app.post("/api/admin/payment-settings", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      console.log("[ADMIN-PAYMENT-SETTINGS] POST request received with body:", req.body);
      
      const { merchantPhone, upiId, merchantName, supportPhone, platformFeeEnabled, platformFeeBelow100, platformFeeBelow200, platformFeeAbove200, roadDistanceMultiplier, enableRoadDistanceMultiplier } = req.body;

      console.log("[ADMIN-PAYMENT-SETTINGS] Extracted fields:", {
        merchantPhone,
        merchantName,
        platformFeeEnabled,
        platformFeeBelow100,
        platformFeeBelow200,
        platformFeeAbove200,
        roadDistanceMultiplier,
        enableRoadDistanceMultiplier,
      });

      // Validate required fields
      if (!merchantPhone || !merchantName) {
        res.status(400).json({ message: "Merchant phone and name are required" });
        return;
      }

      // Validate phone format (10 digits or with +91 prefix)
      const cleanPhone = merchantPhone.replace(/\D/g, '');
      if (!/^\d{10}$|^91\d{10}$/.test(cleanPhone)) {
        res.status(400).json({ message: "Invalid merchant phone number. Use 10 digits or +91 format." });
        return;
      }

      // 🛣️ Validate road distance multiplier if provided
      let validatedMultiplier = "1.50";
      if (roadDistanceMultiplier !== undefined && roadDistanceMultiplier !== null) {
        const multiplierNum = parseFloat(roadDistanceMultiplier);
        if (isNaN(multiplierNum) || multiplierNum <= 0) {
          res.status(400).json({ message: "Road distance multiplier must be a positive number greater than 0" });
          return;
        }
        if (multiplierNum > 5) {
          res.status(400).json({ message: "Road distance multiplier cannot exceed 5.0 for safety reasons" });
          return;
        }
        validatedMultiplier = multiplierNum.toFixed(2);
      }

      // Validate enable flag if provided
      let validatedEnable = true;
      if (enableRoadDistanceMultiplier !== undefined && enableRoadDistanceMultiplier !== null) {
        validatedEnable = !!enableRoadDistanceMultiplier;
      }

      // Save to database
      console.log("[ADMIN-PAYMENT-SETTINGS] Calling writePaymentSettings()...");
      
      const settings = await writePaymentSettings({
        merchantPhone,
        upiId: upiId || process.env.VITE_UPI_ID || "sayyedtanveer1410-1@oksbi",
        merchantName,
        supportPhone: supportPhone || "918169020290",
        platformFeeEnabled: !!platformFeeEnabled,
        platformFeeBelow100: Number(platformFeeBelow100) || 0,
        platformFeeBelow200: Number(platformFeeBelow200) || 0,
        platformFeeAbove200: Number(platformFeeAbove200) || 0,
        roadDistanceMultiplier: validatedMultiplier,
        enableRoadDistanceMultiplier: validatedEnable,
      });

      console.log("[ADMIN-PAYMENT-SETTINGS] ✅ Settings saved, returned data:", {
        id: settings?.id,
        platformFeeEnabled: settings?.platformFeeEnabled,
        platformFeeBelow100: settings?.platformFeeBelow100,
        platformFeeBelow200: settings?.platformFeeBelow200,
        platformFeeAbove200: settings?.platformFeeAbove200,
        roadDistanceMultiplier: settings?.roadDistanceMultiplier,
      });

      res.json({
        message: "Payment settings updated successfully",
        settings,
      });
    } catch (error: any) {
      console.error("[ADMIN-PAYMENT-SETTINGS] ❌ Error updating payment settings:", error);
      res.status(500).json({ message: error.message || "Failed to update payment settings" });
    }
  });

  // ================= WALLET TRANSACTION LOGS =================

  // Get all wallet transactions
  app.get("/api/admin/wallet-transactions", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { date } = req.query;
      const transactions = await storage.getAllWalletTransactions(date as string | undefined);

      // Enrich transactions with user details
      const enrichedTransactions = await Promise.all(
        transactions.map(async (tx) => {
          const user = await storage.getUser(tx.userId);
          return {
            ...tx,
            userName: user?.name || "Unknown",
            userPhone: user?.phone || "-",
          };
        })
      );

      res.json(enrichedTransactions);
    } catch (error) {
      console.error("Error fetching wallet transactions:", error);
      res.status(500).json({ message: "Failed to fetch wallet transactions" });
    }
  });

  // Get wallet transaction stats
  app.get("/api/admin/wallet-stats", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const transactions = await storage.getAllWalletTransactions();

      let totalCredits = 0;
      let totalDebits = 0;
      let totalReferralBonus = 0;
      let totalOrderDiscounts = 0;

      for (const tx of transactions) {
        if (tx.type === "credit") {
          totalCredits += Math.abs(tx.amount);
        } else if (tx.type === "debit") {
          totalDebits += Math.abs(tx.amount);
        } else if (tx.type === "referral_bonus") {
          totalReferralBonus += Math.abs(tx.amount);
        } else if (tx.type === "order_discount") {
          totalOrderDiscounts += Math.abs(tx.amount);
        }
      }

      res.json({
        totalCredits,
        totalDebits,
        totalReferralBonus,
        totalOrderDiscounts,
      });
    } catch (error) {
      console.error("Error fetching wallet stats:", error);
      res.status(500).json({ message: "Failed to fetch wallet stats" });
    }
  });

  // ============================================
  // DELIVERY AREAS MANAGEMENT
  // ============================================
  // Get all configured delivery areas (used by frontend for suggestions)
  app.get("/api/admin/delivery-areas", async (req, res) => {
    try {
      const areas = await storage.getAllDeliveryAreas();
      res.json({ areas });
    } catch (error) {
      console.error("Error fetching delivery areas:", error);
      res.status(500).json({ message: "Failed to fetch delivery areas" });
    }
  });

  // Get all delivery areas with full details (including inactive)
  app.get("/api/admin/delivery-areas/all", requireAdmin(), async (req, res) => {
    try {
      const areas = await storage.getAllDeliveryAreas();
      res.json({ areas });
    } catch (error) {
      console.error("Error fetching all delivery areas:", error);
      res.status(500).json({ message: "Failed to fetch delivery areas" });
    }
  });

  // Add a single delivery area
  app.post("/api/admin/delivery-areas", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { name } = req.body;

      if (!name || typeof name !== "string" || name.trim().length === 0) {
        res.status(400).json({ message: "Area name is required and must be a non-empty string" });
        return;
      }

      const area = await storage.addDeliveryArea(name);
      if (!area) {
        res.status(400).json({ message: "Failed to add delivery area" });
        return;
      }

      console.log(`[ADMIN] Added delivery area: ${name}`);
      res.json({
        message: "Delivery area added successfully",
        area,
      });
    } catch (error) {
      console.error("Error adding delivery area:", error);
      if (error instanceof Error && error.message.includes("unique constraint")) {
        res.status(400).json({ message: "This area already exists" });
      } else {
        res.status(500).json({ message: "Failed to add delivery area" });
      }
    }
  });

  // Save the edited areas together. An omitted row is left as-is.
  app.put("/api/admin/delivery-areas", requireAdmin(), async (req, res) => {
    const areaInput = z.object({
      id: z.string().optional(),
      name: z.string().trim().min(1),
      pincodes: z.array(z.string().trim().regex(/^\d{6}$/, "Enter a six-digit pincode.")).default([]),
      latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
      longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
    });
    const input = z.object({ areas: z.array(areaInput).min(1) }).safeParse(req.body);
    if (!input.success) return res.status(400).json({ message: fromZodError(input.error).toString() });
    try {
      const areas = await db.transaction(async tx => {
        for (const area of input.data.areas) {
          const values = {
            name: area.name, pincodes: [...new Set(area.pincodes)],
            latitude: area.latitude, longitude: area.longitude, updatedAt: new Date(),
          };
          if (area.id && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(area.id)) {
            const rows = await tx.update(deliveryAreas).set(values).where(eq(deliveryAreas.id, area.id)).returning({ id: deliveryAreas.id });
            if (!rows.length) throw new DeliveryAreaConflict("A delivery area changed. Refresh before saving.");
          } else {
            await tx.insert(deliveryAreas).values(values);
          }
        }
        return tx.select().from(deliveryAreas).orderBy(deliveryAreas.name);
      });
      res.json({ message: "Delivery areas saved.", areas });
    } catch (error) {
      if (error instanceof DeliveryAreaConflict) return res.status(409).json({ message: error.message });
      const databaseError = error as { code?: string; cause?: { code?: string } };
      if ((databaseError?.cause?.code ?? databaseError?.code) === "23505") {
        return res.status(409).json({ message: "A delivery area already uses this name." });
      }
      res.status(500).json({ message: "Could not save the delivery areas. No changes were applied." });
    }
  });

  // Delete a single delivery area
  app.delete("/api/admin/delivery-areas/:id", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;

      const success = await storage.deleteDeliveryArea(id);
      if (!success) {
        res.status(404).json({ message: "Delivery area not found" });
        return;
      }

      console.log(`[ADMIN] Deleted delivery area: ${id}`);
      res.json({ message: "Delivery area deleted successfully" });
    } catch (error) {
      console.error("Error deleting delivery area:", error);
      res.status(500).json({ message: "Failed to delete delivery area" });
    }
  });

  // Toggle delivery area active status
  app.patch("/api/admin/delivery-areas/:id/toggle", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const { isActive } = req.body;

      if (typeof isActive !== "boolean") {
        res.status(400).json({ message: "isActive must be a boolean" });
        return;
      }

      const area = await storage.toggleDeliveryAreaStatus(id, isActive);
      if (!area) {
        res.status(404).json({ message: "Delivery area not found" });
        return;
      }

      console.log(`[ADMIN] Toggled delivery area status: ${id} → ${isActive}`);
      res.json({
        message: "Delivery area status updated successfully",
        area,
      });
    } catch (error) {
      console.error("Error toggling delivery area status:", error);
      res.status(500).json({ message: "Failed to toggle delivery area status" });
    }
  });

  // GET default coordinates (public - used by admin UI)
  app.get("/api/admin/default-coordinates", async (req, res) => {
    try {
      const coords = await storage.getDefaultCoordinates();
      res.json(coords);
    } catch (error) {
      console.error("Error fetching default coordinates:", error);
      res.status(500).json({ message: "Failed to fetch default coordinates" });
    }
  });

  // POST update default coordinates (admin only)
  app.post("/api/admin/default-coordinates", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { latitude, longitude } = req.body;

      if (typeof latitude !== "number" || typeof longitude !== "number") {
        res.status(400).json({ message: "Latitude and longitude must be numbers" });
        return;
      }

      if (!isFinite(latitude) || !isFinite(longitude)) {
        res.status(400).json({ message: "Invalid coordinates" });
        return;
      }

      // Validate latitude range (-90 to 90)
      if (latitude < -90 || latitude > 90) {
        res.status(400).json({ message: "Latitude must be between -90 and 90" });
        return;
      }

      // Validate longitude range (-180 to 180)
      if (longitude < -180 || longitude > 180) {
        res.status(400).json({ message: "Longitude must be between -180 and 180" });
        return;
      }

      await storage.setDefaultCoordinates(latitude, longitude);

      console.log(`[ADMIN] Updated default coordinates: ${latitude}, ${longitude}`);
      res.json({
        message: "Default coordinates updated successfully",
        latitude,
        longitude,
      });
    } catch (error) {
      console.error("Error updating default coordinates:", error);
      res.status(500).json({ message: "Failed to update default coordinates" });
    }
  });

  // ============================================================
  // ADMIN REFERRAL MANAGEMENT
  // ============================================================

  // GET /api/admin/referrals — list all referrals enriched with user & order data
  app.get("/api/admin/referrals", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const referrals = await storage.getAdminReferrals();
      res.json(referrals);
    } catch (error: any) {
      console.error("Error fetching admin referrals:", error);
      res.status(500).json({ message: error.message || "Failed to fetch referrals" });
    }
  });

  // GET /api/admin/referral-stats — aggregate stats
  app.get("/api/admin/referral-stats", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const stats = await storage.getAdminReferralStats();
      res.json(stats);
    } catch (error: any) {
      console.error("Error fetching referral stats:", error);
      res.status(500).json({ message: error.message || "Failed to fetch referral stats" });
    }
  });

  // PATCH /api/admin/referrals/:id/status — approve or cancel a referral
  app.patch("/api/admin/referrals/:id/status", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const { status, adminNote } = req.body;

      if (!status || !["approved", "cancelled"].includes(status)) {
        res.status(400).json({ message: "Status must be 'approved' or 'cancelled'" });
        return;
      }

      if (status === "cancelled" && !adminNote) {
        res.status(400).json({ message: "Admin note (reason) is required when cancelling a referral" });
        return;
      }

      if (status === "approved") {
        await storage.adminApproveReferral(id, adminNote);
        res.json({ message: "Referral approved and bonus credited to referrer's wallet" });
      } else {
        await storage.adminCancelReferral(id, adminNote);
        res.json({ message: "Referral cancelled. Bonus reversed if previously credited." });
      }
    } catch (error: any) {
      console.error("Error updating referral status:", error);
      res.status(400).json({ message: error.message || "Failed to update referral status" });
    }
  });

  // PATCH /api/admin/referrals/:id/fraud-flag — toggle fraud flag
  app.patch("/api/admin/referrals/:id/fraud-flag", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { id } = req.params;
      const { fraudFlag } = req.body;

      if (typeof fraudFlag !== "boolean") {
        res.status(400).json({ message: "fraudFlag must be a boolean (true or false)" });
        return;
      }

      await storage.setReferralFraudFlag(id, fraudFlag);
      res.json({ message: `Referral fraud flag set to: ${fraudFlag}` });
    } catch (error: any) {
      console.error("Error updating referral fraud flag:", error);
      res.status(500).json({ message: error.message || "Failed to update fraud flag" });
    }
  });

  // PHASE 4: Chef Performance Metrics Endpoint
  app.get("/api/admin/chef-performance/:chefId", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const { chefId } = req.params;
      
      const chef = await storage.getChefById(chefId);
      if (!chef) {
        res.status(404).json({ message: "Chef not found" });
        return;
      }

      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      // Get all subscription delivery logs for this chef in last 30 days
      const allLogs = await db.query.subscriptionDeliveryLogs.findMany({
        where: (logs, { and, eq, gte }) => and(
          eq(logs.deliveryPersonId, chefId),
          gte(logs.date, thirtyDaysAgo)
        ),
      });

      // Calculate performance metrics
      const delivered = allLogs.filter(log => log.status === "delivered").length;
      const missed = allLogs.filter(log => log.status === "missed").length;
      const scheduled = allLogs.filter(log => log.status === "scheduled").length;
      const preparing = allLogs.filter(log => log.status === "preparing").length;
      const outForDelivery = allLogs.filter(log => log.status === "out_for_delivery").length;
      const skipped = allLogs.filter(log => log.status === "skipped").length;
      const total = allLogs.length;

      const deliveryRate = total > 0 ? Math.round((delivered / (delivered + missed)) * 100) : 0;

      res.json({
        chefId,
        chefName: chef.name,
        metrics: {
          totalDeliveries: total,
          delivered,
          missed,
          deliveryRate,
          scheduled,
          preparing,
          outForDelivery,
          skipped,
          averageDeliveriesPerDay: total > 0 ? Math.round(total / 30 * 10) / 10 : 0,
        },
        period: "Last 30 days",
        lastUpdated: new Date(),
      });
    } catch (error: any) {
      console.error("Error fetching chef performance:", error);
      res.status(500).json({ message: error.message || "Failed to fetch chef performance" });
    }
  });

  // PHASE 4: Chef Performance Leaderboard - Top Chefs
  app.get("/api/admin/chef-performance", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      // Get all chefs with their statistics
      const allChefs = await storage.getChefs();
      
      interface ChefPerformanceData {
        chefId: string;
        chefName: string;
        deliveryRate: number;
        totalDeliveries: number;
        delivered: number;
        missed: number;
      }

      const performanceData: ChefPerformanceData[] = await Promise.all(
        allChefs.map(async (chef) => {
          const logs = await db.query.subscriptionDeliveryLogs.findMany({
            where: (l, { and, eq, gte }) => and(
              eq(l.deliveryPersonId, chef.id),
              gte(l.date, thirtyDaysAgo)
            ),
          });

          const delivered = logs.filter(log => log.status === "delivered").length;
          const missed = logs.filter(log => log.status === "missed").length;
          const total = logs.length;
          const deliveryRate = total > 0 ? Math.round((delivered / (delivered + missed)) * 100) : 0;

          return {
            chefId: chef.id,
            chefName: chef.name,
            deliveryRate,
            totalDeliveries: total,
            delivered,
            missed,
          };
        })
      );

      // Sort by delivery rate (descending)
      const sorted = performanceData.sort((a: ChefPerformanceData, b: ChefPerformanceData) => b.deliveryRate - a.deliveryRate);

      res.json({
        leaderboard: sorted,
        period: "Last 30 days",
        lastUpdated: new Date(),
      });
    } catch (error: any) {
      console.error("Error fetching chef performance leaderboard:", error);
      res.status(500).json({ message: error.message || "Failed to fetch leaderboard" });
    }
  });

  // ========== REFERRAL SYSTEM ADMIN ENDPOINTS ==========
  
  // Manually trigger referral expiration cleanup (for testing/emergency)
  app.post("/api/admin/referrals/expire", requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      console.log(`🕐 [ADMIN] Manual trigger: Expiring old pending referrals`);
      const expiredCount = await storage.expireOldPendingReferrals();
      
      res.json({
        success: true,
        message: `Expired ${expiredCount} old pending referrals`,
        expiredCount,
      });
    } catch (error: any) {
      console.error("Error triggering referral expiration:", error);
      res.status(500).json({ 
        success: false,
        message: error.message || "Failed to trigger referral expiration" 
      });
    }
  });

  // ========== CHEF UNAVAILABILITY ADMIN ENDPOINTS ==========

  // 6.1 — GET /api/admin/unavailability-actions
  // Returns all pending admin actions derived from unavailable chefs' scheduled deliveries
  app.get("/api/admin/unavailability-actions", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const actions = await chefUnavailabilityService.getPendingActions();
      return res.status(200).json(actions);
    } catch (error: any) {
      if (error?.status === 404) return res.status(404).json({ message: error.message });
      if (error?.status === 409) return res.status(409).json({ message: error.message });
      if (error?.status === 400) return res.status(400).json({ message: error.message });
      console.error("Error fetching unavailability actions:", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  });

  // 6.2 — GET /api/admin/unavailability-actions/count
  // Returns the count of pending unavailability actions (for badge display)
  app.get("/api/admin/unavailability-actions/count", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const pendingCount = await chefUnavailabilityService.getPendingActionCount();
      return res.status(200).json({ pendingCount });
    } catch (error: any) {
      if (error?.status === 404) return res.status(404).json({ message: error.message });
      if (error?.status === 409) return res.status(409).json({ message: error.message });
      if (error?.status === 400) return res.status(400).json({ message: error.message });
      console.error("Error fetching unavailability action count:", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  });

  // 6.3 — POST /api/admin/delivery-actions/:deliveryLogId/reassign
  // Reassigns a scheduled delivery to a replacement chef
  app.post("/api/admin/delivery-actions/:deliveryLogId/reassign", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    const bodySchema = z.object({
      replacementChefId: z.string().min(1),
    });

    const validation = bodySchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ message: fromZodError(validation.error).toString() });
    }

    const { deliveryLogId } = req.params;
    const { replacementChefId } = validation.data;

    try {
      await chefUnavailabilityService.reassignDelivery(deliveryLogId, replacementChefId);
      return res.status(200).json({
        message: "Delivery reassigned successfully",
        deliveryLogId,
        replacementChefId,
      });
    } catch (error: any) {
      if (error?.status === 404) return res.status(404).json({ message: error.message });
      if (error?.status === 409) return res.status(409).json({ message: error.message });
      if (error?.status === 400) return res.status(400).json({ message: error.message });
      console.error("Error reassigning delivery:", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  });

  // 6.4 — POST /api/admin/delivery-actions/:deliveryLogId/skip
  // Platform-skips a delivery due to chef unavailability; extends subscription by 1 day
  app.post("/api/admin/delivery-actions/:deliveryLogId/skip", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    const { deliveryLogId } = req.params;

    try {
      const { newEndDate } = await chefUnavailabilityService.platformSkipDelivery(deliveryLogId);
      return res.status(200).json({
        message: "Delivery platform-skipped. Subscription extended by 1 day.",
        deliveryLogId,
        newEndDate,
      });
    } catch (error: any) {
      if (error?.status === 404) return res.status(404).json({ message: error.message });
      if (error?.status === 409) return res.status(409).json({ message: error.message });
      if (error?.status === 400) return res.status(400).json({ message: error.message });
      console.error("Error platform-skipping delivery:", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  });

  // 6.5 — GET /api/admin/available-chefs
  // Returns available replacement chefs, optionally excluding a given chefId
  app.get("/api/admin/available-chefs", requireAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    const excludeChefId = typeof req.query.excludeChefId === "string" ? req.query.excludeChefId : undefined;

    try {
      const chefs = await chefUnavailabilityService.getAvailableChefs(excludeChefId);
      return res.status(200).json(chefs);
    } catch (error: any) {
      if (error?.status === 404) return res.status(404).json({ message: error.message });
      if (error?.status === 409) return res.status(409).json({ message: error.message });
      if (error?.status === 400) return res.status(400).json({ message: error.message });
      console.error("Error fetching available chefs:", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  });
}
