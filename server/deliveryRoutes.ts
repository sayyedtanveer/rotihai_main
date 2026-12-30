import { canReadRiderPickup, riderPickupView } from "./riderPickup";
import { completeCoveredSubscriptionDrop, registerSubscriptionRiderReconciliation } from "./subscriptionRiderSettlement";
import { registerDeliveryClaimPush } from './deliveryClaimPush';
import type { Express, Response } from "express";
import { registerWorkforceEmailSignIn } from "./workforceEmailSignIn";
import { registerRiderPasswordRecovery } from "./riderPasswordRecovery";
import { storage } from "./storage";
import { hashPassword, verifyPassword, generateDeliveryToken, generateRefreshToken, authorizeDeliveryToken, requireDeliveryAuth, type AuthenticatedDeliveryRequest } from "./deliveryAuth";
import { deliveryPersonnelLoginSchema, insertDeliveryPersonnelSchema, type Order } from "@shared/schema";
import { broadcastOrderUpdate, notifyDeliveryAssignment, cancelPreparedOrderTimeout, broadcastWalletUpdate, broadcastOrderClaimed, publishHybridOfferWithdrawal } from "./websocket";
import { sendDeliveryCompletedNotification, sendMissedDeliveryNotification } from "./whatsappService";
import { sendMissedDeliveryEmail } from "./emailService";
import { db, orders, deliveryPersonnel, pendingBroadcasts, subscriptionDeliveryLogs } from "@shared/db";
import { eq, and, inArray, isNull, sql } from "drizzle-orm";
import { applyHybridDelivery, eligibleHybridRiderIds, getHybridDelivery, hybridManaged, HybridDeliveryError } from "./hybridDeliveryEngine";
import { hybridDeliveryReconciliation, type HybridDeliveryCommand } from "@shared/hybridDeliveryExecution";
import { hybridOfferOpen, hybridRiderView, legacyRiderOfferView } from "./hybridRiderView";

type RiderAction = "claim" | "accept_rider" | "release_rider" | "pickup" | "deliver";

function managedRiderConflict(res: Response, error: unknown): boolean {
  if (!(error instanceof HybridDeliveryError)) return false;
  res.status(error.status).json({ code: error.code, message: error.message });
  return true;
}

async function applyRiderAction(req: AuthenticatedDeliveryRequest, order: Order, action: RiderAction) {
  const { operationId, expectedRevision, assignmentRevision, reason } = req.body ?? {};
  const requestKey = req.get("Idempotency-Key");
  const key = operationId ?? requestKey;
  if (typeof key !== "string" || !/^[A-Za-z0-9:_-]{8,160}$/.test(key) ||
      (operationId != null && requestKey != null && operationId !== requestKey) ||
      !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
      (action !== "claim" && (!Number.isSafeInteger(assignmentRevision) || assignmentRevision < 1))) {
    throw new HybridDeliveryError(400, "HYBRID_INVALID_RIDER_ACTION", "Refresh the order and send its current delivery revision and a request identifier.");
  }
  const command: HybridDeliveryCommand = action === "claim" ? { type: "claim" as const } :
    action === "release_rider" ? {
      type: action, assignmentRevision,
      reason: typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 300) : "Rider declined assignment",
    } : { type: action, assignmentRevision };
  const riderId = req.delivery!.deliveryId;
  const result = await applyHybridDelivery(order.id, {
    actor: { role: "rider", id: riderId }, command, operationId: key, expectedRevision,
  });
  return { ...result, view: hybridRiderView(result.order, result, riderId) };
}

async function sendManagedRiderAction(req: AuthenticatedDeliveryRequest, res: Response, order: Order, action: RiderAction) {
  try {
    const result = await applyRiderAction(req, order, action);
    if (!result.replayed) {
      broadcastOrderUpdate(result.order);
      if (action === "claim") void publishHybridOfferWithdrawal(result.order).catch(() =>
        console.warn("[hybrid-delivery] Could not announce claimed offer", order.id));
    }
    if (action === "release_rider") return res.json({ message: "Order rejected successfully", order: result.view, success: true });
    return res.json(result.view);
  } catch (error) {
    if (!managedRiderConflict(res, error)) throw error;
  }
}

export function registerDeliveryRoutes(app: Express) {
  registerDeliveryClaimPush(app);
  registerSubscriptionRiderReconciliation(app);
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

  // DEBUG: Check delivery person status
  app.get("/api/delivery/debug/status", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const deliveryPersonId = req.delivery!.deliveryId;
      const deliveryPerson = await storage.getDeliveryPersonnelById(deliveryPersonId);

      if (!deliveryPerson) {
        return res.status(404).json({ message: "Delivery person not found" });
      }

      // Get all orders
      const allOrders = await storage.getAllOrders();
      const claimableOrders = allOrders.filter(order => {
        const validStatuses = ["accepted_by_chef", "prepared"];
        return validStatuses.includes(order.status) && !order.assignedTo;
      });

      res.json({
        deliveryPerson: {
          id: deliveryPerson.id,
          name: deliveryPerson.name,
          phone: deliveryPerson.phone,
          isActive: deliveryPerson.isActive,
          status: deliveryPerson.status,
        },
        ordersStatus: {
          totalOrders: allOrders.length,
          claimableOrders: claimableOrders.length,
          claimableOrderStatuses: claimableOrders.map(o => ({
            id: o.id.slice(0, 8),
            status: o.status,
            assignedTo: o.assignedTo || "unassigned",
          })),
        },
      });
    } catch (error) {
      console.error("Debug error:", error);
      res.status(500).json({ message: "Debug failed" });
    }
  });
  async function finishRiderSignIn(res: Response, deliveryPerson: NonNullable<Awaited<ReturnType<typeof storage.getDeliveryPersonnelById>>>) {
    if (!deliveryPerson.isActive) return res.status(403).json({ message: "Your delivery account is awaiting activation. Continue your application to check its status." });
    await storage.updateDeliveryPersonnelLastLogin(deliveryPerson.id);
    const { passwordHash, ...deliveryData } = deliveryPerson;
    return res.json({ token: generateDeliveryToken(deliveryPerson), deliveryPerson: deliveryData });
  }

  registerWorkforceEmailSignIn(app, "/api/delivery/auth/email-code", "rider", async (_req, res, id) => {
    const rider = await storage.getDeliveryPersonnelById(id);
    if (!rider) return res.status(401).json({ message: "We could not verify those sign-in details." });
    return finishRiderSignIn(res, rider);
  }, { allowSetup: true });
  registerRiderPasswordRecovery(app);

  app.post("/api/delivery/login", async (req, res) => {
    try {
      const result = deliveryPersonnelLoginSchema.safeParse(req.body);
      if (!result.success) {
        res.status(400).json({ message: "Invalid credentials", errors: result.error });
        return;
      }

      const { phone, password } = result.data;
      const deliveryPerson = await storage.getDeliveryPersonnelByPhone(phone);

      if (!deliveryPerson || !deliveryPerson.isActive) {
        res.status(401).json({ message: "Invalid phone or password" });
        return;
      }

      const isValid = await verifyPassword(password, deliveryPerson.passwordHash);
      if (!isValid) {
        res.status(401).json({ message: "Invalid phone or password" });
        return;
      }

      return await finishRiderSignIn(res, deliveryPerson);
    } catch (error) {
      console.error("Delivery login error:", error);
      res.status(500).json({ message: "Login failed" });
    }
  });

  app.post("/api/delivery/auth/refresh", async (req, res) => {
    try {
      const refreshToken = req.body?.refreshToken || req.cookies?.refreshToken;

      if (!refreshToken) {
        res.status(401).json({ message: "No refresh token provided" });
        return;
      }

      const payload = typeof refreshToken === "string" ? await authorizeDeliveryToken(refreshToken) : null;
      if (!payload) {
        res.status(401).json({ message: "Invalid refresh token" });
        return;
      }

      const deliveryPerson = await storage.getDeliveryPersonnelById(payload.deliveryId);
      if (!deliveryPerson?.isActive) {
        res.status(401).json({ message: "Delivery session is invalid or inactive" });
        return;
      }

      const newAccessToken = generateDeliveryToken(deliveryPerson);
      const newRefreshToken = generateRefreshToken(deliveryPerson);

      res.json({
        token: newAccessToken,
        refreshToken: newRefreshToken,
      });
    } catch (error) {
      console.error("Delivery token refresh error:", error);
      res.status(500).json({ message: "Failed to refresh token" });
    }
  });

  app.get("/api/delivery/profile", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const deliveryPerson = await storage.getDeliveryPersonnelById(req.delivery!.deliveryId);
      if (!deliveryPerson) {
        res.status(404).json({ message: "Delivery person not found" });
        return;
      }

      const { passwordHash, ...deliveryData } = deliveryPerson;
      res.json(deliveryData);
    } catch (error) {
      console.error("Error fetching delivery profile:", error);
      res.status(500).json({ message: "Failed to fetch profile" });
    }
  });

  app.get("/api/delivery/orders/:id/pickup-details", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      const order = await storage.getOrderById(req.params.id);
      if (!order || !order.chefId || !await canReadRiderPickup(order, req.delivery!.deliveryId)) {
        return res.status(404).json({ message: "Pickup is unavailable for this assignment." });
      }
      const chef = await storage.getChefById(order.chefId);
      if (!chef) return res.status(404).json({ message: "Pickup is unavailable for this assignment." });
      return res.json(riderPickupView(chef));
    } catch {
      return res.status(503).json({ message: "Pickup details are temporarily unavailable." });
    }
  });

  app.get("/api/delivery/orders", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const deliveryPersonId = req.delivery!.deliveryId;
      const orders = await storage.getOrdersByDeliveryPerson(deliveryPersonId);
      const owned = orders.filter(order => order.assignedTo === deliveryPersonId);
      const hasManaged = owned.some(hybridManaged);
      const active = hasManaged ? (await storage.getDeliveryPersonnelById(deliveryPersonId))?.isActive : false;
      const visible = await Promise.all(owned.map(async (order) => {
        if (!hybridManaged(order)) return order;
        if (!active) return undefined;
        const execution = await getHybridDelivery(order.id);
        return execution?.state.riderId === deliveryPersonId
          ? hybridRiderView(order, execution, deliveryPersonId, order.chefId ? (await storage.getChefById(order.chefId))?.address : null) : undefined;
      }));
      res.json(visible.filter(Boolean));
    } catch (error) {
      console.error("Error fetching delivery orders:", error);
      res.status(500).json({ message: "Failed to fetch orders" });
    }
  });

  // Get available orders that can be claimed
  app.get("/api/delivery/available-orders", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const deliveryPersonId = req.delivery!.deliveryId;

      // Check if delivery person is active
      const deliveryPerson = await storage.getDeliveryPersonnelById(deliveryPersonId);
      console.log(`📦 Delivery person ${deliveryPersonId}:`, {
        isActive: deliveryPerson?.isActive,
        name: deliveryPerson?.name,
        status: deliveryPerson?.status
      });

      if (!deliveryPerson) {
        console.log(`❌ Delivery person ${deliveryPersonId} not found`);
        res.json([]);
        return;
      }

      if (!deliveryPerson.isActive || deliveryPerson.status !== "available") {
        console.log(`❌ Delivery person ${deliveryPersonId} is not active (isActive: false)`);
        res.json([]);
        return;
      }

      // Get all orders that are waiting for delivery assignment
      const allOrders = await storage.getAllOrders();
      console.log(`📋 Total orders in system: ${allOrders.length}`);

      const validStatuses = ["confirmed", "accepted_by_chef", "prepared"];
      const candidates = allOrders.filter((order) => validStatuses.includes(order.status) && !order.assignedTo);
      const coverage = new Map<string, Promise<Set<string>>>();
      const visible = await Promise.all(candidates.map(async (order) => {
        if (!hybridManaged(order)) return legacyRiderOfferView(order);
        if (deliveryPerson.status !== "available" || order.status === "confirmed") return undefined;
        const execution = await getHybridDelivery(order.id);
        if (!hybridOfferOpen(execution)) return undefined;
        const { pincode } = execution.snapshot;
        let eligible = coverage.get(pincode);
        if (!eligible) {
          eligible = eligibleHybridRiderIds(pincode).then((ids) => new Set(ids));
          coverage.set(pincode, eligible);
        }
        return (await eligible).has(deliveryPersonId)
          ? hybridRiderView(order, execution, deliveryPersonId) : undefined;
      }));
      res.json(visible.filter(Boolean));
    } catch (error) {
      console.error("Error fetching available orders:", error);
      res.status(500).json({ message: "Failed to fetch available orders" });
    }
  });

  // Claim an available order (auto-assignment) - claiming means auto-accepting
  app.post("/api/delivery/orders/:id/claim", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const orderId = req.params.id;
      const deliveryPersonId = req.delivery!.deliveryId;

      console.log(`\n📦 CLAIM REQUEST - Delivery person ${deliveryPersonId} attempting to claim order ${orderId}`);

      const deliveryPerson = await storage.getDeliveryPersonnelById(deliveryPersonId);
      console.log(`  📋 Delivery person found: ${deliveryPerson ? 'YES' : 'NO'}`);
      if (deliveryPerson) {
        console.log(`     - Name: ${deliveryPerson.name}`);
        console.log(`     - isActive: ${deliveryPerson.isActive}`);
        console.log(`     - status: ${deliveryPerson.status}`);
      }
      if (!deliveryPerson || !deliveryPerson.isActive) {
        console.log(`  ❌ BLOCKED: Delivery person not found or inactive`);
        return res.status(403).json({ message: "You are not active to claim orders" });
      }

      const order = await storage.getOrderById(orderId);
      console.log(`  📋 Order found: ${order ? 'YES' : 'NO'}`);
      if (order) {
        console.log(`     - Full order object keys: ${Object.keys(order).join(', ')}`);
        console.log(`     - Status field: '${order.status}' (type: ${typeof order.status})`);
        console.log(`     - Status === 'prepared'? ${order.status === 'prepared'}`);
        console.log(`     - Status === 'preparing'? ${order.status === 'preparing'}`);
        console.log(`     - Status === 'confirmed'? ${order.status === 'confirmed'}`);
        console.log(`     - Status === 'accepted_by_chef'? ${order.status === 'accepted_by_chef'}`);
        console.log(`     - Assigned to: ${order.assignedTo || 'UNASSIGNED'}`);
      }
      if (!order) {
        console.log(`  ❌ BLOCKED: Order not found`);
        return res.status(404).json({ message: "Order not found" });
      }

      if (order.billingSnapshot && hybridManaged(order)) return await sendManagedRiderAction(req, res, order, "claim");

      // Valid claim statuses — IMPORTANT: Only claimable AFTER chef accepts
      // "confirmed" = payment just confirmed (visible but NOT claimable - waiting for chef)
      // "accepted_by_chef" = chef accepted (NOW claimable) ✅
      // "prepared" = chef marked ready for delivery (also claimable) ✅
      if (order.assignedTo === deliveryPersonId && ["accepted_by_chef","prepared","accepted_by_delivery","out_for_delivery"].includes(order.status)) return res.json(order);
      if (deliveryPerson.status !== "available") return res.status(403).json({ message: "Go online before claiming an order." });
      const claimableStatuses = ["accepted_by_chef", "prepared"];
      console.log(`  ✅ Status check: "${order.status}" in [${claimableStatuses.join(', ')}]? ${claimableStatuses.includes(order.status) ? 'YES' : 'NO'}`);
      if (!claimableStatuses.includes(order.status)) {
        console.log(`  ❌ BLOCKED: Order status not claimable (waiting for chef to accept first)`);
        // Provide specific message based on current status
        const statusMessage = order.status === "confirmed" 
          ? "Chef has not yet accepted this order. Please wait for the chef to accept before claiming."
          : "Order is not ready for delivery assignment yet. Please wait.";
        return res.status(400).json({ message: statusMessage });
      }

      if (order.assignedTo) {
        console.log(`  ❌ BLOCKED: Order already assigned to ${order.assignedTo}`);
        return res.status(400).json({ message: "Order already claimed by another delivery person" });
      }

      // Assignment only — NO STATUS UPDATE
      const assignedOrder = await storage.assignOrderToDeliveryPerson(orderId, deliveryPersonId, true);

      if (!assignedOrder) {
        console.log(`  ❌ BLOCKED: Failed to assign order in database`);
        return res.status(500).json({ message: "Failed to claim order" });
      }

      console.log(`  ✅ SUCCESS: Order ${orderId} assigned to delivery person ${deliveryPerson.name}`);

      // Do NOT update order.status → keeps “preparing”
      console.log(`🟢 Order ${orderId} assigned to delivery person. Chef must mark prepared manually.`);

      // Cancel auto-timeout
      cancelPreparedOrderTimeout(orderId);

      broadcastOrderUpdate(assignedOrder);

      // ✅ NEW: Send explicit order_claimed notification to ALL other connected delivery boys (and save for offline)
      await broadcastOrderClaimed(orderId, deliveryPersonId, deliveryPerson.name);

      return res.json({
        ...assignedOrder,
        assignmentMessage: "Order assigned. Chef will mark it prepared manually."
      });

    } catch (error) {
      if ((error as any)?.code === "ALREADY_ASSIGNED") return res.status(409).json({message:"Order changed or already assigned. Refresh and try again."});
      if ((error as { code?: string })?.code === "RIDER_INELIGIBLE") return res.status(403).json({ message: "You cannot claim a new assignment." });
      console.error("Error claiming order:", error);
      res.status(500).json({ message: "Failed to claim order" });
    }
  });


  app.post("/api/delivery/orders/:id/accept", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const orderId = req.params.id;
      const deliveryPersonId = req.delivery!.deliveryId;

      console.log(`📦 Delivery person ${deliveryPersonId} accepting order ${orderId}`);

      const order = await storage.getOrderById(orderId);
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      if (order.billingSnapshot && hybridManaged(order)) return await sendManagedRiderAction(req, res, order, "accept_rider");

      if (order.assignedTo !== deliveryPersonId) {
        // ✅ STRICT VALIDATION: If assigned to someone else, deny access
        if (order.assignedTo) {
          res.status(403).json({ 
            message: "Order has been claimed by another delivery person",
            claimedBy: order.deliveryPersonName || "Another driver"
          });
        } else {
          res.status(403).json({ message: "Order is not assigned to you" });
        }
        return;
      }

      // If already accepted by this delivery person, return success (idempotent)
      if (order.status === "accepted_by_delivery" || (order.deliveryAcceptedAt && ["prepared","out_for_delivery","delivered"].includes(order.status))) {
        console.log(`✅ Order ${orderId} already accepted by you`);
        res.json(order);
        return;
      }

      // Allow acceptance ONLY after chef accepts (Option B: delivery can accept when chef has accepted)
      const validStatuses = ["accepted_by_chef", "prepared"];
      if (!validStatuses.includes(order.status)) {
        res.status(400).json({ message: "Order cannot be accepted until chef accepts" });
        return;
      }

      // Ensure delivery person details are set (in case they weren't during assignment)
      const deliveryPerson = await storage.getDeliveryPersonnelById(deliveryPersonId);
      if (deliveryPerson && (!order.deliveryPersonName || !order.deliveryPersonPhone)) {
        await db.update(orders)
          .set({
            deliveryPersonName: deliveryPerson.name,
            deliveryPersonPhone: deliveryPerson.phone
          })
          .where(and(eq(orders.id, orderId),eq(orders.assignedTo,deliveryPersonId),inArray(orders.status,validStatuses)));
      }

      // Change status to accepted_by_delivery when delivery person accepts
      const updatedOrder = await storage.updateOrderStatus(orderId, "accepted_by_delivery", {expectedStatuses:validStatuses,assignedTo:deliveryPersonId});
      if (!updatedOrder) {
        const current = await storage.getOrderById(orderId);
        if (current?.assignedTo === deliveryPersonId && (current.status === "accepted_by_delivery" || (current.deliveryAcceptedAt && ["prepared","out_for_delivery","delivered"].includes(current.status)))) return res.json(current);
        return res.status(409).json({message:"Order changed. Refresh and try again."});
      }

      if (updatedOrder) {
        // Cancel the timeout since delivery person accepted the order
        cancelPreparedOrderTimeout(orderId);
        console.log(`✅ Order ${orderId} accepted by ${deliveryPerson?.name || 'delivery person'}`);
        broadcastOrderUpdate(updatedOrder);
      }

      res.json(updatedOrder);
    } catch (error) {
      console.error("Error accepting order:", error);
      res.status(500).json({ message: "Failed to accept order" });
    }
  });

  // ✅ NEW: Reject order endpoint - allows delivery person to reject a claimed/assigned order
  app.post("/api/delivery/orders/:id/reject", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const orderId = req.params.id;
      const deliveryPersonId = req.delivery!.deliveryId;
      const { reason } = req.body ?? {};

      console.log(`🚫 Delivery person ${deliveryPersonId} rejecting order ${orderId}. Reason: ${reason || 'Not provided'}`);

      const order = await storage.getOrderById(orderId);
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      if (order.billingSnapshot && hybridManaged(order)) return await sendManagedRiderAction(req, res, order, "release_rider");

      // Verify this delivery person is the one assigned
      if (order.assignedTo !== deliveryPersonId) {
        res.status(403).json({ message: "Order not assigned to you" });
        return;
      }

      // Allow rejection only from certain states (assigned or accepted_by_delivery states)
      const allowedStates = ["assigned", "accepted_by_delivery"];
      if (!allowedStates.includes(order.status) && !(order.status === "prepared" && order.deliveryAcceptedAt)) {
        res.status(400).json({ 
          message: `Cannot reject order in "${order.status}" status. Can only reject after claiming.`,
          currentStatus: order.status
        });
        return;
      }

      // Get delivery person to release
      const deliveryPerson = await storage.getDeliveryPersonnelById(deliveryPersonId);
      
      // Atomically reject: clear assignment, reset status, mark delivery person available
      const result = await db.transaction(async (tx) => {
        const [updatedOrder] = await tx
          .update(orders)
          .set({
            status: sql`case when ${orders.status} = 'prepared' or ${orders.preparedAt} is not null then 'prepared' else 'accepted_by_chef' end`,
            deliveryAcceptedAt: null,
            assignedTo: null,
            assignedAt: null,
            deliveryPersonName: null,
            deliveryPersonPhone: null
          })
          .where(and(eq(orders.id,orderId),eq(orders.assignedTo,deliveryPersonId),eq(orders.status,order.status)))
          .returning();

        if (!updatedOrder) return undefined;
        // Mark delivery person available again
        await tx.update(deliveryPersonnel)
          .set({ status: "available" })
          .where(eq(deliveryPersonnel.id, deliveryPersonId));

        return updatedOrder;
      });

      if (!result) {
        console.error(`❌ REJECT FAILED: Could not update order ${orderId}`);
        res.status(409).json({ message: "Order changed. Refresh and try again." });
        return;
      }

      console.log(`✅ Order ${orderId} rejected by ${deliveryPerson?.name || 'delivery person'}. Reason: ${reason || 'Not provided'}`);

      // Log rejection reason to console for analytics (can be enhanced with DB logging later)
      if (reason) {
        console.log(`📊 Rejection analytics - OrderID: ${orderId}, DeliveryPersonID: ${deliveryPersonId}, Reason: ${reason}`);
      }

      // Broadcast order back to available delivery personnel (order is now available again)
      broadcastOrderUpdate(result);

      res.json({
        message: "Order rejected successfully",
        order: result,
        success: true
      });
    } catch (error) {
      console.error(`❌ REJECT ERROR for order ${req.params.id}:`, error);
      res.status(500).json({ message: "Failed to reject order" });
    }
  });

  app.post("/api/delivery/orders/:id/pickup", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const orderId = req.params.id;
      const deliveryPersonId = req.delivery!.deliveryId;

      const order = await storage.getOrderById(orderId);
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      if (order.assignedTo !== deliveryPersonId) {
        res.status(403).json({ message: "Order not assigned to you" });
        return;
      }

      if (order.billingSnapshot && hybridManaged(order)) return await sendManagedRiderAction(req, res, order, "pickup");

      if (["out_for_delivery","delivered","completed"].includes(order.status)) return res.json(order);
      // Allow pickup ONLY after chef accepts (Option B: no pickup while chef is still preparing)
      const validStatuses = ["accepted_by_delivery", "prepared", "accepted_by_chef"];
      if (!validStatuses.includes(order.status)) {
        res.status(400).json({ message: "Order must be ready before pickup (waiting for chef to finish)" });
        return;
      }

      // Change status to out_for_delivery and record pickup time
      const updatedOrder = await storage.updateOrderPickup(orderId, deliveryPersonId);
      if (!updatedOrder) {
        const current = await storage.getOrderById(orderId);
        if (current?.assignedTo === deliveryPersonId && ["out_for_delivery","delivered","completed"].includes(current.status)) return res.json(current);
        return res.status(409).json({message:"Order changed. Refresh and try again."});
      }

      if (updatedOrder) {
        broadcastOrderUpdate(updatedOrder);
      }

      res.json(updatedOrder);
    } catch (error) {
      console.error("Error marking pickup:", error);
      res.status(500).json({ message: "Failed to mark pickup" });
    }
  });

  app.post("/api/delivery/orders/:id/deliver", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const orderId = req.params.id;
      const deliveryPersonId = req.delivery!.deliveryId;

      const order = await storage.getOrderById(orderId);
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      if (order.assignedTo !== deliveryPersonId) {
        res.status(403).json({ message: "Order not assigned to you" });
        return;
      }

      const managed = order.billingSnapshot && hybridManaged(order);
      let deliveryResult: Awaited<ReturnType<typeof applyRiderAction>> | undefined;
      if (managed) {
        try {
          deliveryResult = await applyRiderAction(req, order, "deliver");
        } catch (error) {
          if (managedRiderConflict(res, error)) return;
          throw error;
        }
        if (deliveryResult.replayed) return res.json(deliveryResult.view);
      } else {
        if (["delivered","completed"].includes(order.status)) return res.json(order);
        if (order.status !== "out_for_delivery") return res.status(409).json({message:"Order must be picked up before delivery."});
      }
      const updatedOrder = deliveryResult?.order ?? await storage.updateOrderDelivery(orderId, deliveryPersonId);
      if (!updatedOrder) {
        const current = await storage.getOrderById(orderId);
        if (current?.assignedTo === deliveryPersonId && ["delivered","completed"].includes(current.status)) return res.json(current);
        return res.status(409).json({message:"Order changed. Refresh and try again."});
      }

      if (updatedOrder) {
        broadcastOrderUpdate(updatedOrder);
        
        // Complete referral when order is delivered
        if (updatedOrder.userId) {
          try {
            const creditedUsers = await storage.completeReferralOnFirstOrder(updatedOrder.userId, orderId);
            
            if (creditedUsers) {
              console.log(`✅ Referral completion triggered by Delivery for order ${orderId}`, {
                referredUser: {
                  id: creditedUsers.referredUserId,
                  bonus: creditedUsers.referredUserBonus
                },
                referrerUser: {
                  id: creditedUsers.referrerUserId,
                  bonus: creditedUsers.referrerUserBonus
                }
              });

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
              console.log(`ℹ️ No referral bonus to process for order ${orderId}`);
            }
          } catch (referralError: any) {
            console.warn(`⚠️ Error completing referral during delivery: ${referralError.message}`);
          }
        }
      }

      res.json(deliveryResult?.view ?? updatedOrder);
    } catch (error) {
      console.error("Error marking delivery:", error);
      res.status(500).json({ message: "Failed to mark delivery" });
    }
  });

  app.patch("/api/delivery/status", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const deliveryPersonId = req.delivery!.deliveryId;
      const { status, currentLocation } = req.body;

      const updatedPerson = await storage.updateDeliveryPersonnel(deliveryPersonId, {
        status,
        currentLocation,
      });

      if (!updatedPerson) {
        res.status(404).json({ message: "Delivery person not found" });
        return;
      }

      const { passwordHash, ...deliveryData } = updatedPerson;
      res.json(deliveryData);
    } catch (error) {
      console.error("Error updating status:", error);
      res.status(500).json({ message: "Failed to update status" });
    }
  });

  // Get earnings report
  app.get("/api/delivery/earnings", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const deliveryPersonId = req.delivery!.deliveryId;
      const orders = await storage.getOrdersByDeliveryPerson(deliveryPersonId);

      // Calculate delivery partner payouts (use new slab-based payout, fallback to deliveryFee for old orders)
      const completedOrders = orders.filter(o => o.status === "delivered");
      const earnings = await Promise.all(completedOrders.map(async (order) => {
        if (!hybridManaged(order)) return Math.round((order.deliveryPartnerPayout ?? order.deliveryFee) * 100);
        const execution = await getHybridDelivery(order.id);
        const entitlement = execution?.state.entitlement;
        if (!execution || !entitlement || entitlement.route !== "platform" || entitlement.recipientId !== deliveryPersonId) return 0;
        return hybridDeliveryReconciliation(execution.snapshot, execution.state).riderDeliveryPaise;
      }));
      const earningsByOrder = new Map(completedOrders.map((order, index) => [order.id, earnings[index]]));
      const earnedRupees = (records: typeof completedOrders) => records.reduce((sum, order) => sum + (earningsByOrder.get(order.id) ?? 0), 0) / 100;

      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const startOfThisWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
      const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      const todayOrders = completedOrders.filter(o => new Date(o.deliveredAt!) >= startOfToday);
      const weekOrders = completedOrders.filter(o => new Date(o.deliveredAt!) >= startOfThisWeek);
      const monthOrders = completedOrders.filter(o => new Date(o.deliveredAt!) >= startOfThisMonth);

      res.json({
        totalEarnings: earnedRupees(completedOrders),
        todayEarnings: earnedRupees(todayOrders),
        weekEarnings: earnedRupees(weekOrders),
        monthEarnings: earnedRupees(monthOrders),
        totalDeliveries: completedOrders.length,
        todayDeliveries: todayOrders.length,
        weekDeliveries: weekOrders.length,
        monthDeliveries: monthOrders.length,
      });
    } catch (error) {
      console.error("Error fetching earnings:", error);
      res.status(500).json({ message: "Failed to fetch earnings" });
    }
  });

  // Get delivery statistics
  app.get("/api/delivery/stats", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const deliveryPersonId = req.delivery!.deliveryId;
      const deliveryPerson = await storage.getDeliveryPersonnelById(deliveryPersonId);
      const orders = await storage.getOrdersByDeliveryPerson(deliveryPersonId);

      const pendingOrders = orders.filter(o => !o.deliveryAcceptedAt && !["accepted_by_delivery", "out_for_delivery", "delivered", "completed", "cancelled"].includes(o.status));
      const activeOrders = orders.filter(o => ["accepted_by_delivery", "out_for_delivery"].includes(o.status) || (o.status === "prepared" && o.deliveryAcceptedAt));
      const completedOrders = orders.filter(o => o.status === "delivered");

      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const todayCompletedOrders = completedOrders.filter(o =>
        new Date(o.deliveredAt!) >= startOfToday
      );

      res.json({
        pendingCount: pendingOrders.length,
        activeCount: activeOrders.length,
        completedToday: todayCompletedOrders.length,
        totalCompleted: completedOrders.length,
        rating: deliveryPerson?.rating || "5.0",
        status: deliveryPerson?.status || "offline",
      });
    } catch (error) {
      console.error("Error fetching delivery stats:", error);
      res.status(500).json({ message: "Failed to fetch statistics" });
    }
  });

  // Get subscription deliveries for today assigned to this delivery person
  app.get("/api/delivery/subscription-deliveries", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const deliveryPersonId = req.delivery!.deliveryId;
      const today = new Date();

      // Get all subscription delivery logs for today
      const todayLogs = await storage.getSubscriptionDeliveryLogsByDate(today);

      // Filter logs assigned to this delivery person
      const myDeliveries = todayLogs.filter(log => log.deliveryPersonId === deliveryPersonId);

      // Enrich with subscription and customer details
      const enrichedDeliveries = await Promise.all(
        myDeliveries.map(async (log) => {
          const subscription = await storage.getSubscription(log.subscriptionId);
          const plan = subscription ? await storage.getSubscriptionPlan(subscription.planId) : null;

          return {
            ...log,
            subscription: subscription ? {
              id: subscription.id,
              customerName: subscription.customerName,
              phone: subscription.phone,
              address: subscription.address,
              planName: plan?.name || "Unknown Plan",
            } : null,
          };
        })
      );

      res.json(enrichedDeliveries);
    } catch (error) {
      console.error("Error fetching subscription deliveries:", error);
      res.status(500).json({ message: "Failed to fetch subscription deliveries" });
    }
  });

  // Get available subscription deliveries that can be claimed
  app.get("/api/delivery/available-subscription-deliveries", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const deliveryPersonId = req.delivery!.deliveryId;

      // Check if delivery person is active
      const deliveryPerson = await storage.getDeliveryPersonnelById(deliveryPersonId);
      if (!deliveryPerson || !deliveryPerson.isActive) {
        res.json([]);
        return;
      }

      const today = new Date();
      const todayLogs = await storage.getSubscriptionDeliveryLogsByDate(today);

      // Filter unassigned deliveries that are scheduled or preparing
      const availableDeliveries = todayLogs.filter(log =>
        !log.deliveryPersonId &&
        (log.status === "scheduled" || log.status === "preparing")
      );

      // Enrich with subscription details
      const enrichedDeliveries = await Promise.all(
        availableDeliveries.map(async (log) => {
          const subscription = await storage.getSubscription(log.subscriptionId);
          const plan = subscription ? await storage.getSubscriptionPlan(subscription.planId) : null;

          return {
            ...log,
            subscription: subscription ? {
              id: subscription.id,
              customerName: subscription.customerName,
              phone: subscription.phone,
              address: subscription.address,
              planName: plan?.name || "Unknown Plan",
            } : null,
          };
        })
      );

      res.json(enrichedDeliveries);
    } catch (error) {
      console.error("Error fetching available subscription deliveries:", error);
      res.status(500).json({ message: "Failed to fetch available subscription deliveries" });
    }
  });

  app.post("/api/delivery/subscription-deliveries/:id/claim", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    const riderId = req.delivery!.deliveryId;
    const id = req.params.id;
    try {
      const claimed = await db.transaction(async tx => {
        const [drop] = await tx.select().from(subscriptionDeliveryLogs).where(eq(subscriptionDeliveryLogs.id, id)).for("update");
        if (!drop || drop.deliveryPersonId === riderId) return drop;
        if (drop.deliveryPersonId || !["scheduled","preparing"].includes(drop.status)) return null;
        const [rider] = await tx.select().from(deliveryPersonnel).where(eq(deliveryPersonnel.id, riderId)).for("share");
        if (!rider?.isActive || rider.status !== "available") return null;
        const [updated] = await tx.update(subscriptionDeliveryLogs).set({ deliveryPersonId: riderId, status: "preparing" })
          .where(and(eq(subscriptionDeliveryLogs.id, id), isNull(subscriptionDeliveryLogs.deliveryPersonId))).returning();
        return updated ?? null;
      });
      if (claimed === undefined) return res.status(404).json({ message: "Delivery log not found." });
      if (claimed === null) return res.status(409).json({ message: "This delivery cannot be claimed. Refresh your availability and try again." });
      return res.json(claimed);
    } catch {
      return res.status(503).json({ message: "Subscription claim is temporarily unavailable." });
    }
  });

  app.patch("/api/delivery/subscription-deliveries/:id/status", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const deliveryPersonId = req.delivery!.deliveryId;
      const logId = req.params.id;
      const { status, notes } = req.body;

      const log = await storage.getSubscriptionDeliveryLog(logId);
      if (!log) {
        res.status(404).json({ message: "Delivery log not found" });
        return;
      }

      // Verify this delivery is assigned to this person
      if (log.deliveryPersonId !== deliveryPersonId) {
        res.status(403).json({ message: "This delivery is not assigned to you" });
        return;
      }

      if (status === "delivered") {
        const completed = await completeCoveredSubscriptionDrop(logId, log.subscriptionId, deliveryPersonId,
          typeof notes === "string" ? notes : undefined);
        if (completed) return res.json(completed);
      }

      // Validate status transitions
      const validTransitions: Record<string, string[]> = {
        "scheduled": ["preparing"],
        "preparing": ["out_for_delivery"],
        "out_for_delivery": ["delivered", "missed"],
      };

      if (!validTransitions[log.status]?.includes(status)) {
        res.status(400).json({ message: `Invalid status transition from ${log.status} to ${status}` });
        return;
      }

      const updateData: any = { status };
      if (notes) updateData.notes = notes;

      const updated = await storage.updateSubscriptionDeliveryLog(logId, updateData);

      // If delivered, update the subscription with correct next delivery date
      if (status === "delivered") {
        const subscription = await storage.getSubscription(log.subscriptionId);
        if (subscription && subscription.remainingDeliveries > 0) {
          const plan = await storage.getSubscriptionPlan(subscription.planId);
          const subscriptionUpdateData: any = {
            lastDeliveryDate: log.date,
            remainingDeliveries: Math.max(0, subscription.remainingDeliveries - 1),
          };

          // Calculate next delivery date considering scheduled delivery days
          if (plan) {
            const deliveryDays = plan.deliveryDays as string[];
            const maxDate = subscription.endDate || new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
            const nextDelivery = getNextDeliveryDate(subscription.nextDeliveryDate, plan.frequency, deliveryDays, maxDate);
            subscriptionUpdateData.nextDeliveryDate = nextDelivery;
          }

          await storage.updateSubscription(log.subscriptionId, subscriptionUpdateData);
          // PHASE 2: Sync deliveryHistory for delivered orders
          await storage.syncDeliveryHistory(log.subscriptionId, "delivered", log.date, "Delivered by delivery personnel");
        }
      }

      // PHASE 2: Sync deliveryHistory when marked as missed
      if (status === "missed") {
        const subscription = await storage.getSubscription(log.subscriptionId);
        if (subscription) {
          await storage.syncDeliveryHistory(log.subscriptionId, "missed", log.date, "Marked as missed by delivery personnel");
          
          // PHASE 4: Send notifications to user
          try {
            const user = await storage.getUser(subscription.userId);
            if (user) {
              const deliveryDate = log.date.toLocaleDateString("en-IN");
              const deliveryTime = log.date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

              // Send WhatsApp notification
              await sendMissedDeliveryNotification(
                user.id,
                user.phone,
                deliveryDate,
                deliveryTime,
                log.subscriptionId
              );

              // Send email notification if available
              if (user.email) {
                await sendMissedDeliveryEmail(
                  user.email,
                  user.name || "Valued Customer",
                  deliveryDate,
                  deliveryTime,
                  log.subscriptionId
                );
              }
            }
          } catch (notifyError) {
            console.warn("⚠️ Failed to send missed delivery notifications:", notifyError);
          }
        }
      }

      console.log(`🚚 Delivery person ${deliveryPersonId} updated subscription delivery ${logId} to ${status}`);
      res.json(updated);
    } catch (error) {
      if (managedRiderConflict(res, error)) return;
      console.error("Error updating subscription delivery status:", error);
      res.status(500).json({ message: "Failed to update delivery status" });
    }
  });

  // Get subscription delivery statistics for delivery person
  app.get("/api/delivery/subscription-stats", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const deliveryPersonId = req.delivery!.deliveryId;
      const today = new Date();

      const todayLogs = await storage.getSubscriptionDeliveryLogsByDate(today);
      const myLogs = todayLogs.filter(log => log.deliveryPersonId === deliveryPersonId);

      const pending = myLogs.filter(log => ["scheduled", "preparing"].includes(log.status)).length;
      const outForDelivery = myLogs.filter(log => log.status === "out_for_delivery").length;
      const delivered = myLogs.filter(log => log.status === "delivered").length;
      const missed = myLogs.filter(log => log.status === "missed").length;

      res.json({
        pending,
        outForDelivery,
        delivered,
        missed,
        total: myLogs.length,
      });
    } catch (error) {
      console.error("Error fetching subscription stats:", error);
      res.status(500).json({ message: "Failed to fetch subscription statistics" });
    }
  });

  // Get pending broadcasts for this delivery personnel
  app.get("/api/delivery/notifications/pending", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const deliveryPersonId = req.delivery!.deliveryId;
      if (!deliveryPersonId) return res.status(401).json({ message: "Unauthorized" });

      // ✅ NEW: Support pagination to prevent broadcast storms on reconnect
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const limit = Math.min(100, parseInt(req.query.limit as string) || 50); // Max 100, default 50
      const offset = (page - 1) * limit;

      // Fetch pending broadcasts with pagination
      const pending = await db.query.pendingBroadcasts.findMany({
        where: (pb, { eq, and }) => and(
          eq(pb.recipientId, String(deliveryPersonId)),
          eq(pb.recipientType, "delivery"),
          eq(pb.isDelivered, false)
        ),
        orderBy: (pb, { asc }) => [asc(pb.createdAt)],
        limit,
        offset,
      });

      // A queued offer may have been withdrawn, expired, or authorized for a previous rider area.
      const offers = await Promise.all(pending.map(async (record) => {
        const event = record.payload as { payload?: { orderId?: string; metadata?: { hybridOffer?: { deadline?: string } } } };
        const offer = event?.payload?.metadata?.hybridOffer;
        if (record.eventType !== "new_prepared_order" || !offer) return true;
        const orderId = event.payload?.orderId;
        if (!orderId || typeof offer.deadline !== "string") return false;
        const execution = await getHybridDelivery(orderId);
        if (!hybridOfferOpen(execution) || execution.state.offerDeadline !== offer.deadline) return false;
        return (await eligibleHybridRiderIds(execution.snapshot.pincode)).includes(deliveryPersonId);
      }));
      const visible = pending.filter((_, index) => offers[index]).map(record => {
        if (record.eventType !== "new_prepared_order") return record;
        const envelope = record.payload as { payload?: { order?: { id?: string; status?: string }; orderId?: string;
          metadata?: { hybridOffer?: unknown; notificationStage?: unknown }; message?: string } };
        const payload = envelope?.payload;
        if (!payload) return { ...record, payload: null };
        const { order, orderId, message, metadata } = payload;
        return { ...record, payload: {
          eventType: record.eventType,
          payload: {
            orderId, message, order: order ? { id: order.id, status: order.status } : undefined,
            metadata: { hybridOffer: metadata?.hybridOffer, notificationStage: metadata?.notificationStage },
          },
        } };
      });

      // Get total count for pagination metadata (optional, helps client know if more pages exist)
      const countResult = await db.select({ count: sql`count(*)::int` as any })
        .from(pendingBroadcasts)
        .where(and(
          eq(pendingBroadcasts.recipientId, String(deliveryPersonId)),
          eq(pendingBroadcasts.recipientType, "delivery"),
          eq(pendingBroadcasts.isDelivered, false)
        ));

      const total = countResult[0]?.count || 0;
      const totalPages = Math.ceil(total / limit);

      // ✅ Return paginated response with metadata
      res.json({
        data: visible,
        pagination: {
          page,
          limit,
          total,
          totalPages,
          hasMore: page < totalPages
        }
      });
    } catch (error) {
      console.error("Error fetching pending broadcasts:", error);
      res.status(500).json({ message: "Failed to fetch pending broadcasts" });
    }
  });

  // Mark broadcast as delivered
  app.post("/api/delivery/notifications/mark-delivered", requireDeliveryAuth(), async (req: AuthenticatedDeliveryRequest, res) => {
    try {
      const { ids } = req.body;
      const deliveryPersonId = req.delivery!.deliveryId;
      if (!deliveryPersonId) return res.status(401).json({ message: "Unauthorized" });

      if (!Array.isArray(ids) || ids.length === 0) {
        return res.json({ success: true });
      }

      const { eq, inArray, and } = await import("drizzle-orm");
      const { pendingBroadcasts } = await import("@shared/db");

      await db.update(pendingBroadcasts)
        .set({ isDelivered: true })
        .where(
          and(
            eq(pendingBroadcasts.recipientId, String(deliveryPersonId)),
            eq(pendingBroadcasts.recipientType, "delivery"),
            inArray(pendingBroadcasts.id, ids)
          )
        );

      res.json({ success: true });
    } catch (error) {
      console.error("Error marking broadcasts delivered:", error);
      res.status(500).json({ message: "Failed to mark delivered" });
    }
  });
}
