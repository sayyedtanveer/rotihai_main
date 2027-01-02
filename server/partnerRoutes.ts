import {partnerOrderView,partnerOrderEvent,calculatePartnerOrderTotal} from './partnerOrderView';
import { flushPreparationOutbox } from './services/preparationOutbox';
import { registerChefPushRoutes } from './chefPush';
import { prepareOccurrence, PreparationConflict, serviceDay, assignmentRevision } from './services/partnerPreparation';
import { publicCatalogMetadata } from './catalogMetadata';
import type { Express } from "express";
import { requirePartner, type AuthenticatedPartnerRequest, verifyToken } from "./partnerAuth";
import { storage } from "./storage";
import { getHybridDelivery, hybridManaged } from "./hybridDeliveryEngine";
import { hybridFoodRoute, hybridReason, respondHybridDeliveryError, runHybridOrderAction } from "./hybridDeliveryRoutes";
import { broadcastOrderUpdate, broadcastPreparedOrderToAvailableDelivery, broadcastProductAvailabilityUpdate, broadcastChefStatusUpdate } from "./websocket";
import { sendDeliveryAvailableNotification } from "./whatsappService";
import { db, orders, subscriptionDeliveryLogs } from "@shared/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { buildRestaurantConfig, calculateRestaurantStatus, setManualCloseForToday, clearManualOverride } from "./utils/restaurantStatus";
import { invalidateCache, invalidateCachePrefix } from "./cache";
import { chefs, type Order } from "@shared/schema";
import { z } from "zod";
import { chefUnavailabilityService } from "./services/chefUnavailabilityService";
import { preorderPreference } from "@shared/onboardingFields";

function legacyCustomerFallback(order: Order) {
  return (Array.isArray(order.items) ? order.items : []).reduce<number>((sum, item: any) =>
    sum + (item.hotelPrice ?? item.price ?? 0) * (item.quantity ?? 0), 0);
}

async function partnerFoodIncomePaise(order: Order, legacyAmount: (order: Order) => number, hotel: boolean) {
  if (!hybridManaged(order)) {
    if (!hotel) return Math.round(legacyAmount(order) * 100);
    const amount = calculatePartnerOrderTotal(order);
    return amount === null || !Number.isSafeInteger(amount * 100) ? null : amount * 100;
  }
  const execution = await getHybridDelivery(order.id);
  const amount = execution?.snapshot.hotelSubtotalPaise;
  return execution?.snapshot.chefId === order.chefId && typeof amount === "number" &&
    Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}

export function registerPartnerRoutes(app: Express): void {
  registerChefPushRoutes(app);
  // Helper: calculate the partner-facing total based on hotelPrice (admin-set cost) per item


  app.get("/api/partner/orders", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const chefId = req.partner?.chefId;
      if (!chefId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      const orders = await storage.getOrdersByChefId(chefId);

      // Remove sensitive customer information
      const sanitizedOrders = orders.filter(o=>(o.billingSnapshot as any)?.orderSource!=="WHATSAPP" ||
        o.paymentStatus==="confirmed").map(partnerOrderView);

      res.setHeader("Cache-Control", "private, no-store");
      res.json(await describeInstantApprovals(sanitizedOrders));
    } catch (error) {
      console.error("Error fetching partner orders:", error);
      res.status(500).json({ message: "Failed to fetch orders" });
    }
  });

  // Get subscriptions for this chef/partner
  app.get("/api/partner/subscriptions", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const chefId = req.partner?.chefId;
      if (!chefId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      // ✅ Get both active AND paused subscriptions so chef can see all their subscriptions
      const chefSubscriptionsRaw = await storage.getActiveAndPausedSubscriptionsByChef(chefId);
      console.log(`Partner subscriptions (DB): chefId=${chefId}, matchedSubs=${chefSubscriptionsRaw.length}`);

      const enrichedSubscriptions = await Promise.all(
        chefSubscriptionsRaw.map(async (sub) => {
          const plan = await storage.getSubscriptionPlan(sub.planId);
          const { phone, address, email, ...safeSub } = sub as any;
          return {
            ...safeSub,
            planName: plan?.name,
            planItems: plan?.items,
            planFrequency: plan?.frequency,
          };
        })
      );

      res.json(enrichedSubscriptions);
    } catch (error) {
      console.error("Error fetching partner subscriptions:", error);
      res.status(500).json({ message: "Failed to fetch subscriptions" });
    }
  });

  // Get subscription delivery logs for chef
  app.get("/api/partner/subscriptions/:id/logs", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const { id } = req.params;
      const chefId = req.partner?.chefId;
      if (!chefId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      const subscription = await storage.getSubscription(id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      if (subscription.chefId !== chefId) {
        res.status(403).json({ message: "Unauthorized access to subscription" });
        return;
      }

      const logs = await storage.getSubscriptionDeliveryLogs(id);
      res.json(logs);
    } catch (error) {
      console.error("Error fetching subscription logs:", error);
      res.status(500).json({ message: "Failed to fetch logs" });
    }
  });

  // Get dashboard metrics
  app.get("/api/partner/dashboard/metrics", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const chefId = req.partner?.chefId;
      if (!chefId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      const allOrders = await storage.getOrdersByChefId(chefId);
      const totalOrders = allOrders.length;
      const pendingOrders = allOrders.filter(o => o.status === "pending" && o.paymentStatus === "paid").length;
      const completedOrders = allOrders.filter(o => o.status === "delivered" || o.status === "completed").length;
      const confirmedOrders = allOrders.filter(o => o.paymentStatus === "confirmed" &&
        (!hybridManaged(o) || (o.status !== "cancelled" && o.status !== "rejected")));
      const hotel = (await storage.getChefById(chefId))?.chefType === "restaurant";
      const revenue = await Promise.all(confirmedOrders.map(order => partnerFoodIncomePaise(order, legacyCustomerFallback, hotel)));
      const totalRevenue = revenue.reduce<number>((sum, value) => sum + (value ?? 0), 0) / 100;
      const unavailableManagedOrderCount = revenue.filter(value => value === null).length;
      res.setHeader("Cache-Control", "private, no-store");

      res.json({
        totalOrders,
        pendingOrders,
        completedOrders,
        totalRevenue,
        unavailableManagedOrderCount,
      });
    } catch (error) {
      console.error("Error fetching dashboard metrics:", error);
      res.status(500).json({ message: "Failed to fetch metrics" });
    }
  });

  // Accept order (chef accepts after admin confirms payment)
  app.post("/api/partner/orders/:orderId/accept", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const { orderId } = req.params;
      const partnerId = req.partner?.partnerId;
      const order = await storage.getOrderById(orderId);
      if ((order?.billingSnapshot as any)?.orderSource==="WHATSAPP" && order?.paymentStatus!=="confirmed")
        return res.sendStatus(404);

      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      if (order.chefId !== req.partner?.chefId) {
        res.status(403).json({ message: "Not authorized to accept this order" });
        return;
      }

      if (!(await storage.getChefById(req.partner!.chefId))?.isActive) {
        return res.status(403).json({ message: "This kitchen is not eligible to accept orders." });
      }

      const gated = await applyInstantOrderDecision(orderId, { kind: "accept", actorId: partnerId ?? "", chefId: req.partner!.chefId });
      if (gated) {
        if (gated.kind === "blocked") return res.status(409).json({ message: "This order is no longer accepting availability decisions." });
        return res.json(partnerOrderView(gated.order));
      }
      if (hybridManaged(order)) {
        try {
          const result = await runHybridOrderAction(order, req.body, {
            role: "partner", id: req.partner!.partnerId, chefId: req.partner!.chefId,
          }, { type: "accept_food", route: hybridFoodRoute(req.body?.deliveryRoute) });
          return res.json(partnerOrderView(result.order));
        } catch (cause) { return respondHybridDeliveryError(res, cause); }
      }

      if (order.paymentStatus !== "confirmed") {
        res.status(400).json({ message: "Payment not confirmed yet" });
        return;
      }

      if (order.status !== "confirmed") {
        res.status(400).json({ message: "Order cannot be accepted in current status" });
        return;
      }

      console.log(`🔄 Chef ${req.partner?.chefId} accepting order ${orderId}`);

      // Accept order and automatically start preparing
      const [updatedOrder] = await db
        .update(orders)
        .set({
          status: "accepted_by_chef",
          approvedBy: partnerId!,
          approvedAt: new Date()
        })
        .where(and(eq(orders.id, orderId), eq(orders.chefId, req.partner!.chefId), eq(orders.status, "confirmed"), eq(orders.paymentStatus, "confirmed")))
        .returning();

      if (!updatedOrder) return res.status(409).json({message:"Order changed. Refresh and try again."});
      if (updatedOrder) {
        console.log(`✅ Chef accepted order ${orderId}, status: ${updatedOrder.status} (auto-preparing)`);

        // Broadcast order update to customer and admin
        broadcastOrderUpdate(updatedOrder);
        console.log(`📡 Broadcasted chef acceptance to customer and admin`);

        // STAGE 1: Notify delivery personnel that chef is preparing - they can start preparing to head out
        console.log(`📢 STAGE 1: Broadcasting to delivery personnel - Chef is preparing order ${orderId}`);
        await broadcastPreparedOrderToAvailableDelivery(updatedOrder);
      }

      res.json(partnerOrderView(updatedOrder));
    } catch (error) {
      console.error("Error accepting order:", error);
      res.status(500).json({ message: "Failed to accept order" });
    }
  });

  // Reject order
  app.post("/api/partner/orders/:orderId/reject", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const { orderId } = req.params;
      const { reason } = req.body;
      const partnerId = req.partner?.partnerId;
      const order = await storage.getOrderById(orderId);
      if ((order?.billingSnapshot as any)?.orderSource==="WHATSAPP" && order?.paymentStatus!=="confirmed")
        return res.sendStatus(404);

      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      if (order.chefId !== req.partner?.chefId) {
        res.status(403).json({ message: "Unauthorized" });
        return;
      }

      if (hybridManaged(order)) {
        try {
          const result = await runHybridOrderAction(order, req.body, {
            role: "partner", id: req.partner!.partnerId, chefId: req.partner!.chefId,
          }, { type: "reject", reason: hybridReason(reason) });
          return res.json(partnerOrderView(result.order));
        } catch (cause) { return respondHybridDeliveryError(res, cause); }
      }

      const gated = await applyInstantOrderDecision(orderId, { kind: "reject", actorId: partnerId ?? "", chefId: req.partner!.chefId });
      if (gated) {
        if (gated.kind === "blocked") return res.status(409).json({ message: "This order is no longer accepting availability decisions." });
        return res.json(partnerOrderView(gated.order));
      }
      const updatedOrder = await storage.rejectOrder(orderId, partnerId!, reason || "Order rejected by partner", req.partner!.chefId);
      if (!updatedOrder) return res.status(409).json({message:"Order changed. Refresh and try again."});

      if (updatedOrder) {
        broadcastOrderUpdate(updatedOrder);
      }

      res.json(partnerOrderView(updatedOrder));
    } catch (error) {
      console.error("Error rejecting order:", error);
      res.status(500).json({ message: "Failed to reject order" });
    }
  });

  // Update order status (for preparing, prepared, etc.)
  app.patch("/api/partner/orders/:orderId/status", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const { orderId } = req.params;
      const { status } = req.body;
      const order = await storage.getOrderById(orderId);
      if ((order?.billingSnapshot as any)?.orderSource==="WHATSAPP" && order?.paymentStatus!=="confirmed")
        return res.sendStatus(404);

      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      if (order.chefId !== req.partner?.chefId) {
        res.status(403).json({ message: "Not authorized to update this order" });
        return;
      }

      if (hybridManaged(order)) {
        if (status !== "prepared") return res.status(409).json({ code: "HYBRID_WORKFLOW_REQUIRED", message: "Use the order acceptance action before marking food prepared." });
        try {
          const result = await runHybridOrderAction(order, req.body, {
            role: "partner", id: req.partner!.partnerId, chefId: req.partner!.chefId,
          }, { type: "ready" });
          return res.json(partnerOrderView(result.order));
        } catch (cause) { return respondHybridDeliveryError(res, cause); }
      }

      // FIX: When chef tries to set "preparing", change to "accepted_by_chef" so delivery partners can claim it
      let finalStatus = status;
      if (status === "preparing") {
        console.log(`⚠️ Chef tried to set status to "preparing", converting to "accepted_by_chef" for delivery assignment`);
        finalStatus = "accepted_by_chef";
      }

      if (finalStatus !== "accepted_by_chef" && finalStatus !== "prepared") return res.status(400).json({message:"Unsupported partner order status"});
      if (order.status === finalStatus || (finalStatus === "prepared" && order.preparedAt && order.status === "accepted_by_delivery")) return res.json(order);
      const allowed = finalStatus === "prepared" && ["accepted_by_chef", "preparing", "accepted_by_delivery"].includes(order.status);
      if (!allowed || order.paymentStatus !== "confirmed") return res.status(409).json({message:"Order changed. Refresh and try again."});

      console.log(`🔄 Chef updating order ${orderId} status from ${order.status} to ${finalStatus}`);

      // --- Roti Category + Delivery Time Slot Flow ---
      if (finalStatus === "prepared") {
        // Get the first product to determine category
        const items = order.items as any[];
        if (items && items.length > 0) {
          const firstProduct = await storage.getProductById(items[0].id);
          if (firstProduct) {
            const category = await storage.getCategoryById(firstProduct.categoryId);
            const isRotiCategory = category?.name?.toLowerCase() === 'roti' ||
              category?.name?.toLowerCase().includes('roti');

            // Only enforce slot requirement if order has deliveryTime (i.e., it was scheduled)
            // Non-scheduled Roti orders (without deliveryTime) do NOT need a slot
            if (isRotiCategory && order.deliveryTime && !order.deliverySlotId) {
              res.status(400).json({ message: "Delivery time slot is required for scheduled Roti orders" });
              return;
            }
          }
        }
        // If it's roti category and time slot is provided, it's already saved in the order.
        // If it's not roti category, no time slot validation needed.
        // If it's roti but not scheduled (no deliveryTime), no validation needed.
      }
      // --- End Roti Category + Delivery Time Slot Flow ---


      const [updatedOrder] = await db.update(orders).set({status:sql`case when ${orders.status} = 'accepted_by_delivery' and ${orders.deliveryAcceptedAt} is null then ${orders.status} else ${finalStatus} end`, preparedAt:sql`coalesce(${orders.preparedAt}, now())`}).where(and(
        eq(orders.id, orderId), eq(orders.chefId, req.partner!.chefId),
        inArray(orders.status, ["accepted_by_chef", "preparing", "accepted_by_delivery"]), eq(orders.paymentStatus, "confirmed"),
      )).returning();
      if (!updatedOrder) return res.status(409).json({message:"Order changed. Refresh and try again."});

      if (updatedOrder) {
        console.log(`✅ Order ${orderId} status updated to ${status}`);

        // Broadcast to customer and admin
        broadcastOrderUpdate(updatedOrder);
        console.log(`📡 Broadcasted status update to customer and admin`);

        // STAGE 2: When order is marked as prepared, notify the assigned delivery person to pickup
        if (finalStatus === "prepared") {
          console.log(`\n📢 STAGE 2: Order status changed to \"prepared\" - Checking delivery assignment...`);

          // If delivery person is already assigned, just broadcast the update to them
          if (updatedOrder.assignedTo) {
            console.log(`\n  ✅ ORDER ALREADY ASSIGNED`);
            console.log(`  Assigned to: ${updatedOrder.deliveryPersonName} (${updatedOrder.deliveryPersonPhone})`);
            console.log(`  Action: Sending update to ONLY this delivery person via broadcastOrderUpdate()`);
            console.log(`  Reason: They were assigned before "prepared" status, so only they need to know food is ready\n`);
            // broadcastOrderUpdate already sent above, which notifies the assigned delivery person
          } else {
            // If no one claimed yet, broadcast to all available delivery personnel
            console.log(`\n  🔓 NO DELIVERY PERSON ASSIGNED YET`);
            console.log(`  Action: Broadcasting to ALL available delivery personnel`);
            console.log(`  Reason: Order is not claimed yet, so all available should be notified to compete for it\n`);
            await broadcastPreparedOrderToAvailableDelivery(updatedOrder);
          }

          // 📱 Send WhatsApp notifications to available delivery personnel (non-blocking)
          try {
            const allDeliveryPersonnel = await storage.getAllDeliveryPersonnel();
            const activeDeliveryPersonnel = allDeliveryPersonnel.filter(
              (dp): dp is typeof dp & { phone: string } => dp.isActive && Boolean(dp.phone),
            );

            if (activeDeliveryPersonnel.length > 0) {
              const deliveryPersonIds = activeDeliveryPersonnel.map(dp => dp.id);
              const deliveryPersonPhones = new Map(
                activeDeliveryPersonnel.map(dp => [dp.id, dp.phone])
              );

              const itemsList = (updatedOrder.items as any[])
                .map((item: any) => `${item.name} (x${item.quantity})`)
                .slice(0, 3) // Show first 3 items
                .join(", ");

              const sentCount = await sendDeliveryAvailableNotification(
                deliveryPersonIds,
                updatedOrder.id,
                updatedOrder.address,
                deliveryPersonPhones
              );

              console.log(`✅ Sent WhatsApp notifications to ${sentCount}/${activeDeliveryPersonnel.length} delivery personnel for order ${orderId}`);
            }
          } catch (notificationError) {
            console.error("⚠️ Error sending delivery WhatsApp notifications (non-critical):", notificationError);
            // Don't fail the order update if notification fails
          }
        }
      }

      res.json(partnerOrderView(updatedOrder));
    } catch (error) {
      console.error("Error updating order status:", error);
      res.status(500).json({ message: "Failed to update order status" });
    }
  });

  // Update product availability
  app.patch("/api/partner/products/:productId/availability", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const { productId } = req.params;
      const { isAvailable } = req.body;
      const chefId = req.partner?.chefId;

      if (!chefId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      if (typeof isAvailable !== "boolean") {
        res.status(400).json({ message: "isAvailable must be a boolean" });
        return;
      }

      const product = await storage.getProductById(productId);
      if (!product) {
        res.status(404).json({ message: "Product not found" });
        return;
      }

      if (product.chefId !== chefId) {
        res.status(403).json({ message: "Unauthorized - Product does not belong to your kitchen" });
        return;
      }

      if (!await storage.getProductById(productId, "published")) {
        res.status(409).json({ message: "This dish is awaiting publication or kitchen activation." });
        return;
      }
      const updatedProduct = await storage.updateProduct(productId, { isAvailable });
      invalidateCachePrefix("products");

      // Broadcast product availability update
      if (updatedProduct) {
        broadcastProductAvailabilityUpdate(updatedProduct);
      }

      res.json(updatedProduct ? { ...updatedProduct, catalogMetadata: publicCatalogMetadata(updatedProduct) } : updatedProduct);
    } catch (error) {
      console.error("Error updating product availability:", error);
      res.status(500).json({ message: "Failed to update product availability" });
    }
  });

  // Update product fulfillment mode
  app.patch("/api/partner/products/:productId/fulfillment-mode", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const { productId } = req.params;
      const { fulfillmentMode } = req.body;
      const chefId = req.partner?.chefId;

      if (!chefId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      if (!["inherit", "instant", "preorder"].includes(fulfillmentMode)) {
        res.status(400).json({ message: "Invalid fulfillment mode" });
        return;
      }

      const product = await storage.getProductById(productId);
      if (!product) {
        res.status(404).json({ message: "Product not found" });
        return;
      }

      if (product.chefId !== chefId) {
        res.status(403).json({ message: "Unauthorized - Product does not belong to your kitchen" });
        return;
      }

      if (!await storage.getProductById(productId, "published")) {
        res.status(409).json({ message: "This dish is awaiting publication or kitchen activation." });
        return;
      }
      const updatedProduct = await storage.updateProduct(productId, { fulfillmentMode });
      invalidateCachePrefix("products");

      // Broadcast update
      if (updatedProduct) {
        broadcastProductAvailabilityUpdate(updatedProduct);
      }

      res.json(updatedProduct ? { ...updatedProduct, catalogMetadata: publicCatalogMetadata(updatedProduct) } : updatedProduct);
    } catch (error) {
      console.error("Error updating product fulfillment mode:", error);
      res.status(500).json({ message: "Failed to update product fulfillment mode" });
    }
  });

  // Get partner's products
  app.get("/api/partner/products", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const chefId = req.partner?.chefId;
      if (!chefId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      const allProducts = await storage.getAllProducts();
      const chefProducts = allProducts.filter(p => p.chefId === chefId);

      const chef = await storage.getChefById(chefId);
      // Show partner's hotel price (their selling price), hide marginPercent (internal profit calc)
      // hotelPrice is what partner charges, so they should see it
      const sanitizedProducts = await Promise.all(chefProducts.map(async (p: any) => {
        const { marginPercent, ...safeProduct } = p;
        const variants = p.hasVariants ? await storage.getVariantsByProductId(p.id) : [];
        return { ...safeProduct, variants, businessType: chef?.chefType, catalogMetadata: publicCatalogMetadata(p) };
      }));

      res.json(sanitizedProducts);
    } catch (error) {
      console.error("Error fetching partner products:", error);
      res.status(500).json({ message: "Failed to fetch products" });
    }
  });

  // Get chef details (for partner to view their own status)
  app.get("/api/partner/chef", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const chefId = req.partner?.chefId;
      if (!chefId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      const chef = await storage.getChefById(chefId);
      if (!chef) {
        res.status(404).json({ message: "Chef not found" });
        return;
      }

      // Include computed status so the dashboard Switch and status pill are accurate
      const config = buildRestaurantConfig(chef);
      const status = calculateRestaurantStatus(config);

      res.json({
        ...chef,
        isCurrentlyOpen: status.isCurrentlyOpen,
        currentScheduleStatus: status.reason,
        nextOpeningTime: status.nextOpeningTime,
        currentSchedulePeriodEndsAt: status.currentSchedulePeriodEndsAt,
      });
    } catch (error) {
      console.error("Error fetching chef details:", error);
      res.status(500).json({ message: "Failed to fetch chef details" });
    }
  });

  // Get partner's preorder settings
  app.get("/api/partner/preorder-settings", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const chefId = req.partner?.chefId;
      if (!chefId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }
      let settings = await storage.getChefPreorderSettings(chefId);
      if (!settings) {
        // If not found, create default settings
        settings = await storage.createChefPreorderSettings({ chefId });
      }
      res.json(settings);
    } catch (error) {
      console.error("Error fetching preorder settings:", error);
      res.status(500).json({ message: "Failed to fetch preorder settings" });
    }
  });

  // Update partner's preorder settings
  app.patch("/api/partner/preorder-settings", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const chefId = req.partner?.chefId;
      if (!chefId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }
      const changes = preorderPreference.safeParse(req.body);
      if (!changes.success || !Object.keys(changes.data).length) {
        return res.status(400).json({ message: "Choose valid preorder settings for your kitchen." });
      }
      const updatedSettings = await storage.updateChefPreorderSettings(chefId, changes.data);
      res.json(updatedSettings);
    } catch (error) {
      console.error("Error updating preorder settings:", error);
      res.status(500).json({ message: "Failed to update preorder settings" });
    }
  });

  // Toggle chef active/inactive status
  app.patch("/api/partner/chef/status", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const chefId = req.partner?.chefId;
      if (!chefId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const requested = req.body ?? {};
      const manualAction = requested.manualAction ?? (typeof requested.isActive === "boolean"
        ? requested.isActive ? "open_now" : "close_for_today" : undefined);
      const currentChef = await storage.getChefById(chefId);
      if (!currentChef) return res.status(404).json({ message: "Chef not found" });
      if (!currentChef.isActive) return res.status(403).json({ message: "This kitchen is not operationally active." });

      // ✅ Handle manual action-based overrides (new system)
      if (manualAction) {
        if (manualAction === "close_for_today") {
          const chef = currentChef;

          // Calculate when the restaurant will next open according to schedule
          const config = buildRestaurantConfig(chef);
          const status = calculateRestaurantStatus(config);

          let closedUntilTime: Date;

          if ((chef as any).autoScheduleEnabled && status.nextOpeningTime) {
            // Has a schedule — close until the next scheduled opening time
            closedUntilTime = new Date(new Date().toDateString() + ' ' + status.nextOpeningTime);
            // If that time is already in the past today, push to tomorrow
            if (closedUntilTime <= new Date()) {
              closedUntilTime.setDate(closedUntilTime.getDate() + 1);
            }
          } else {
            // No auto-schedule — close until end of day (23:59) so chef must explicitly reopen
            closedUntilTime = new Date();
            closedUntilTime.setHours(23, 59, 59, 999);
            // If we're already past 23:58, extend to end of tomorrow
            if (closedUntilTime <= new Date()) {
              closedUntilTime.setDate(closedUntilTime.getDate() + 1);
            }
          }

          setManualCloseForToday(chefId, closedUntilTime);
          if (requested.manualAction == null) {
            const activeSubscriptions = await storage.getActiveSubscriptionsByChef(chefId);
            if (activeSubscriptions.length) {
              const { broadcastChefUnavailableNotification } = await import("./websocket");
              broadcastChefUnavailableNotification({ chef, subscriptionCount: activeSubscriptions.length, subscriptions: activeSubscriptions });
            }
          }

          console.log(`🚫 Chef ${chef.name} manually closed until ${closedUntilTime.toLocaleTimeString()}`);

          // Recalculate status to include the override
          const updatedConfig = buildRestaurantConfig(chef);
          const updatedStatus = calculateRestaurantStatus(updatedConfig);

          const response = {
            ...chef,
            isCurrentlyOpen: updatedStatus.isCurrentlyOpen,
            currentScheduleStatus: updatedStatus.reason,
            nextOpeningTime: updatedStatus.nextOpeningTime,
            manualActionApplied: "close_for_today",
            closedUntil: closedUntilTime
          };

          invalidateCache("chefs");
          broadcastChefStatusUpdate(response);
          return res.status(200).json(response);

        } else if (manualAction === "open_now") {
          // Clear any active manual override
          clearManualOverride(chefId);

          const ensuredChef = currentChef;
          const config = buildRestaurantConfig(ensuredChef);
          const status = calculateRestaurantStatus(config);

          const response = {
            ...ensuredChef,
            isCurrentlyOpen: status.isCurrentlyOpen,
            currentScheduleStatus: status.reason,
            nextOpeningTime: status.nextOpeningTime,
            manualActionApplied: "open_now"
          };

          invalidateCache("chefs");
          broadcastChefStatusUpdate(response);
          return res.status(200).json(response);

        } else {
          return res.status(400).json({ 
            message: "Invalid manualAction. Must be 'close_for_today' or 'open_now'" 
          });
        }
      }

      return res.status(400).json({ message: "Select a supported availability action." });
    } catch (error) {
      console.error("Error updating chef status:", error);
      return res.status(500).json({ message: "Failed to update chef status" });
    }
  });

  // Get income report
  app.get("/api/partner/income-report", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const chefId = req.partner?.chefId;
      if (!chefId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      const allOrders = await storage.getOrdersByChefId(chefId);
      const completedOrders = allOrders.filter(o => o.paymentStatus === "confirmed" && o.status !== "cancelled" &&
        (!hybridManaged(o) || o.status !== "rejected"));
      const legacyIncome = (order: Order) => (order.items as any[]).reduce<number>((sum, item) =>
        sum + (item.hotelPrice || item.price) * item.quantity, 0);
      const hotel = (await storage.getChefById(chefId))?.chefType === "restaurant";
      const orderIncome = new Map(await Promise.all(completedOrders.map(async order =>
        [order.id, await partnerFoodIncomePaise(order, legacyIncome, hotel)] as const)));
      const totalIncome = [...orderIncome.values()].reduce<number>((sum, amount) => sum + (amount ?? 0), 0) / 100;
      const unavailableManagedOrderCount = [...orderIncome.values()].filter(amount => amount === null).length;

      const now = new Date();
      const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);

      const thisMonthOrders = completedOrders.filter(o => new Date(o.createdAt) >= startOfThisMonth);
      const lastMonthOrders = completedOrders.filter(o =>
        new Date(o.createdAt) >= startOfLastMonth && new Date(o.createdAt) <= endOfLastMonth
      );

      const calculateOrderIncome = (order: Order) => orderIncome.get(order.id) ?? 0;

      const thisMonth = thisMonthOrders.reduce((sum, order) => sum + calculateOrderIncome(order), 0) / 100;
      const lastMonth = lastMonthOrders.reduce((sum, order) => sum + calculateOrderIncome(order), 0) / 100;

      // Monthly breakdown for last 6 months
      const monthlyBreakdown = [];
      for (let i = 5; i >= 0; i--) {
        const monthStart = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const monthEnd = new Date(now.getFullYear(), now.getMonth() - i + 1, 0, 23, 59, 59);

        const monthOrders = completedOrders.filter(o => {
          const orderDate = new Date(o.createdAt);
          return orderDate >= monthStart && orderDate <= monthEnd;
        });

        const monthRevenue = monthOrders.reduce((sum, order) => sum + calculateOrderIncome(order), 0) / 100;
        const amountCount = monthOrders.filter(order => orderIncome.get(order.id) !== null).length;
        const avgOrderValue = amountCount > 0 ? Math.round(monthRevenue / amountCount) : 0;

        monthlyBreakdown.push({
          month: monthStart.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
          orders: monthOrders.length,
          revenue: monthRevenue,
          avgOrderValue,
        });
      }

      // Get per-order income breakdown
      const orderBreakdown = completedOrders.map(order => {
        const managed = hybridManaged(order);
        const amount = orderIncome.get(order.id);
        return {
          orderId: order.id,
          customerName: order.customerName,
          createdAt: order.createdAt,
          items: managed ? partnerOrderView(order).items : order.items,
          orderIncome: amount == null ? null : amount / 100,
          ...(managed ? { hybridDeliveryVersion: 1 } : {}),
          status: order.status,
        };
      }).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      res.setHeader("Cache-Control", "private, no-store");
      res.json({
        totalIncome,
        unavailableManagedOrderCount,
        thisMonth,
        lastMonth,
        monthlyBreakdown,
        orderBreakdown,
      });
    } catch (error) {
      console.error("Error fetching income report:", error);
      res.status(500).json({ message: "Failed to fetch income report" });
    }
  });

  // Get subscription deliveries for this partner (chef)
  app.get("/api/partner/subscription-deliveries", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const chefId = req.partner?.chefId;
      if (!chefId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      const day = serviceDay(new Date());
      const [allSubscriptions, todaysLogs] = await Promise.all([
        storage.getSubscriptions(),
        db.select().from(subscriptionDeliveryLogs).where(sql`${subscriptionDeliveryLogs.date}::date = ${day}::date`),
      ]);
      const bySubscription = new Map<string, typeof todaysLogs>();
      for (const log of todaysLogs) {
        const occurrences = bySubscription.get(log.subscriptionId) ?? [];
        occurrences.push(log);
        bySubscription.set(log.subscriptionId, occurrences);
      }
      const todaysDeliveries = [];
      let preparing = 0, outForDelivery = 0, delivered = 0;
      for (const sub of allSubscriptions) {
        if (!sub.isPaid || sub.status !== "active") continue;
        const occurrences = bySubscription.get(sub.id) ?? [];
        if (occurrences.length > 1) continue;
        const log = occurrences[0];
        if ((log?.chefOverrideId ?? sub.chefId) !== chefId) continue;
        if (!log && (sub.remainingDeliveries <= 0 || serviceDay(sub.nextDeliveryDate) !== day)) continue;
        const plan = await storage.getSubscriptionPlan(sub.planId);
        const status = log?.status ?? "scheduled";
        if (status === "preparing") preparing++;
        if (status === "out_for_delivery") outForDelivery++;
        if (status === "delivered") delivered++;
        const isReassigned = Boolean(log?.chefOverrideId && log.chefOverrideId !== sub.chefId);
        const originalChef = isReassigned && sub.chefId ? await storage.getChefById(sub.chefId) : null;
        todaysDeliveries.push({
          id: log?.id ?? sub.id,
          subscriptionId: sub.id,
          occurrenceId: log?.id ?? null,
          serviceDate: day,
          assignmentRevision: assignmentRevision(sub, log),
          customerName: sub.customerName, phone: sub.phone, address: sub.address,
          planName: plan?.name ?? "Unknown Plan", planItems: plan?.items ?? [],
          nextDeliveryDate: log?.date ?? sub.nextDeliveryDate,
          nextDeliveryTime: log?.time ?? sub.nextDeliveryTime ?? "09:00",
          remainingDeliveries: sub.remainingDeliveries, totalDeliveries: sub.totalDeliveries,
          deliverySlotId: sub.deliverySlotId, status, chefName: originalChef?.name, isReassigned,
        });
      }

      res.json({
        todayCount: todaysDeliveries.length,
        preparing,
        outForDelivery,
        delivered,
        deliveries: todaysDeliveries,
      });
    } catch (error) {
      console.error("Error fetching subscription deliveries:", error);
      res.status(500).json({ message: "Failed to fetch subscription deliveries" });
    }
  });

  const preparationBody = z.object({
    status: z.enum(["preparing", "prepared"]),
    serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    occurrenceId: z.string().min(1).max(128).optional(),
    subscriptionId: z.string().min(1).max(128).optional(),
    deliverySlotId: z.string().min(1).max(128).optional(),
    assignmentRevision: z.string().max(512).optional(),
  });
  app.patch("/api/partner/subscription-deliveries/:subscriptionId/status", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    const input = preparationBody.safeParse(req.body);
    if (!input.success) return res.status(400).json({message: "Invalid preparation request."});
    if (!req.partner?.chefId) return res.status(401).json({message: "Unauthorized"});
    try {
      const occurrence = await prepareOccurrence(req.params.subscriptionId, req.partner.chefId, input.data);
      void flushPreparationOutbox();
      return res.json(occurrence);
    } catch (error) {
      if (error instanceof PreparationConflict) return res.status(error.status).json({message:error.message});
      console.error("Partner preparation write failed");
      return res.status(500).json({message:"Failed to update delivery status"});
    }
  });

  // Get pending broadcasts for this chef/partner
  app.get("/api/partner/notifications/pending", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const chefId = req.partner?.chefId;
      if (!chefId) return res.status(401).json({ message: "Unauthorized" });

      const pending = await db.query.pendingBroadcasts.findMany({
        where: (pb, { eq, and }) => and(
          eq(pb.recipientId, String(chefId)),
          eq(pb.recipientType, "chef"),
          eq(pb.isDelivered, false)
        ),
        orderBy: (pb, { asc }) => [asc(pb.createdAt)],
      });

      res.json(pending.map(row=>({...row,payload:partnerOrderEvent(row.eventType,row.payload)})));
    } catch (error) {
      console.error("Error fetching pending broadcasts:", error);
      res.status(500).json({ message: "Failed to fetch pending broadcasts" });
    }
  });

  // Mark broadcast as delivered
  app.post("/api/partner/notifications/mark-delivered", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const { ids } = req.body;
      const chefId = req.partner?.chefId;
      if (!chefId) return res.status(401).json({ message: "Unauthorized" });

      if (!Array.isArray(ids) || ids.length === 0) {
        return res.json({ success: true });
      }

      const { eq, inArray, and } = await import("drizzle-orm");
      const { pendingBroadcasts } = await import("@shared/db");

      await db.update(pendingBroadcasts)
        .set({ isDelivered: true })
        .where(
          and(
            eq(pendingBroadcasts.recipientId, String(chefId)),
            eq(pendingBroadcasts.recipientType, "chef"),
            inArray(pendingBroadcasts.id, ids)
          )
        );

      res.json({ success: true });
    } catch (error) {
      console.error("Error marking broadcasts delivered:", error);
      res.status(500).json({ message: "Failed to mark delivered" });
    }
  });

  // ─── Chef Availability (Subscription Unavailability Management) ─────────────

  // GET /api/partner/chef/availability — fetch current availability status + leave dates
  app.get("/api/partner/chef/availability", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const chefId = req.partner?.chefId;
      if (!chefId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      // Query chefs table for availability fields only
      const chef = await db.query.chefs.findFirst({ where: eq(chefs.id, chefId) });
      if (!chef) {
        return res.status(404).json({ message: "Chef not found" });
      }
      return res.json({
        subscriptionAvailabilityStatus: chef.subscriptionAvailabilityStatus,
        leaveStartDate: chef.leaveStartDate ?? null,
        leaveEndDate: chef.leaveEndDate ?? null,
      });
    } catch (error) {
      console.error("Error fetching chef availability:", error);
      return res.status(500).json({ message: "Failed to fetch availability" });
    }
  });

  // PATCH /api/partner/chef/availability — update availability status
  const availabilitySchema = z.object({
    subscriptionAvailabilityStatus: z.enum(["available", "unavailable_today", "on_leave"]),
    leaveStartDate: z.string().optional(),
    leaveEndDate: z.string().optional(),
  });

  app.patch("/api/partner/chef/availability", requirePartner(), async (req: AuthenticatedPartnerRequest, res) => {
    try {
      const chefId = req.partner?.chefId;
      if (!chefId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const parseResult = availabilitySchema.safeParse(req.body);
      if (!parseResult.success) {
        return res.status(400).json({ message: "Invalid request body", errors: parseResult.error.errors });
      }

      const { subscriptionAvailabilityStatus, leaveStartDate, leaveEndDate } = parseResult.data;

      if (subscriptionAvailabilityStatus === "available") {
        await chefUnavailabilityService.markAvailable(chefId);
        return res.json({
          subscriptionAvailabilityStatus: "available",
          message: "Marked as available",
        });
      }

      if (subscriptionAvailabilityStatus === "unavailable_today") {
        const { affectedCount } = await chefUnavailabilityService.markUnavailableToday(chefId);
        return res.json({
          subscriptionAvailabilityStatus: "unavailable_today",
          affectedCount,
          message: `Marked as unavailable today. ${affectedCount} scheduled ${affectedCount === 1 ? "delivery" : "deliveries"} affected.`,
        });
      }

      // on_leave — both dates are required
      if (!leaveStartDate || !leaveEndDate) {
        return res.status(400).json({ message: "leaveStartDate and leaveEndDate are required for on_leave status" });
      }

      const startDate = new Date(`${leaveStartDate}T12:00:00`);
      const endDate = new Date(`${leaveEndDate}T12:00:00`);

      if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
        return res.status(400).json({ message: "leaveStartDate and leaveEndDate must be valid ISO date strings" });
      }

      const { affectedCount } = await chefUnavailabilityService.setOnLeave(chefId, startDate, endDate);
      return res.json({
        subscriptionAvailabilityStatus: "on_leave",
        leaveStartDate,
        leaveEndDate,
        affectedCount,
        message: `Set on leave from ${leaveStartDate} to ${leaveEndDate}. ${affectedCount} scheduled ${affectedCount === 1 ? "delivery" : "deliveries"} affected today.`,
      });
    } catch (error: any) {
      if (error && typeof error.status === "number") {
        return res.status(error.status).json({ message: error.message });
      }
      console.error("Error updating chef availability:", error);
      return res.status(500).json({ message: "Failed to update availability" });
    }
  });
}
import { applyInstantOrderDecision, describeInstantApprovals } from "./services/instantOrderReleaseStore";
