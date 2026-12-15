import { hostedFeatures } from "./hostedQaPolicy";
import type { Express, Response } from "express";
import { z } from "zod";
import type { Order } from "@shared/schema";
import {
  authorizedPlatformFallback, canUseHotelDelivery, hybridDeliveryReconciliation,
  type HybridDeliveryActor, type HybridDeliveryCommand,
} from "@shared/hybridDeliveryExecution";
import { requireAdminOrManager, requireSuperAdmin, type AuthenticatedAdminRequest } from "./adminAuth";
import { requirePartner, type AuthenticatedPartnerRequest } from "./partnerAuth";
import { db } from "@shared/db";
import { frozenHotelBlocker, hotelBlockerMessage } from "./hybridDeliveryConsent";
import { registerHybridDeliveryAgreementRoutes } from "./hybridDeliveryAgreementRoutes";
import { storage } from "./storage";
import {
  applyHybridDelivery, eligibleHybridRiderIds, getDueHybridDeliveries, getHybridDelivery, getHybridDeliveryReviewHistory, getPendingHybridDeliveryOffers,
  HybridDeliveryError, hybridManaged, withPendingHybridDeliveryOffer,
} from "./hybridDeliveryEngine";
import { broadcastOrderUpdate, notifyDeliveryAssignment, publishHybridDeliveryOffer, publishHybridOfferWithdrawal } from "./websocket";

const text = z.string().trim().min(1).max(500);
const money = z.number().int().nonnegative().safe();
const revision = z.object({
  expectedRevision: z.number().int().nonnegative().safe(),
  operationId: z.string().regex(/^[A-Za-z0-9._:-]{8,160}$/),
});
const partnerActions = z.discriminatedUnion("type", [
  z.object({ type: z.literal("confirm_hotel"), commitmentReference: text }).strict(),
  z.object({ type: z.literal("request_platform"), reason: text }).strict(),
  z.object({ type: z.literal("hotel_pickup"), commitmentReference: text }).strict(),
]);
const adminActions = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }).strict(),
  z.object({ type: z.literal("request_platform"), reason: text }).strict(),
  z.object({ type: z.literal("complete_hotel"), evidenceReference: text, evidenceReviewed: z.literal(true) }).strict(),
  z.object({ type: z.literal("dispute_hotel_evidence"), reason: text }).strict(),
  z.object({ type: z.literal("cancel"), reason: text }).strict(),
  z.object({ type: z.literal("retry_platform"), reason: text }).strict(),
  z.object({ type: z.literal("timeout") }).strict(),
  z.object({ type: z.literal("expire_offer") }).strict(),
]);
const financialReference = z.string().trim().min(8).max(120);
const financialActions = z.discriminatedUnion("type", [
  z.object({ type: z.literal("record_vendor_paid"), reference: financialReference, foodPaise: money,
    deliveryPaise: money, evidenceReviewed: z.literal(true) }).strict(),
  z.object({ type: z.literal("review_cancelled_food"), reference: financialReference, earnedPaise: money,
    reason: text, evidenceReviewed: z.literal(true) }).strict(),
  z.object({ type: z.literal("record_paid"), reference: z.string().trim().min(8).max(120) }).strict(),
  z.object({
    type: z.literal("record_refund"), reference: z.string().trim().min(8).max(120), amountPaise: money,
    reverseEntitlementPaise: money, foodRefundPaise: money.optional(), reverseFoodPaise: money.optional(),
    evidenceReviewed: z.literal(true).optional(), reason: text,
  }).strict(),
]);

export function respondHybridDeliveryError(res: Response, cause: unknown) {
  if (cause instanceof HybridDeliveryError) {
    return res.status(cause.status).json({ code: cause.code, message: cause.message });
  }
  console.error("Managed delivery operation unavailable", cause);
  return res.status(503).json({ code: "HYBRID_UNAVAILABLE", message: "Delivery operation is unavailable. Retry with the same operation ID." });
}

export function hybridRevision(payload: unknown) {
  const parsed = revision.safeParse(payload);
  if (!parsed.success) throw new HybridDeliveryError(400, "HYBRID_REVISION_REQUIRED", "Supply the order's expected revision and an operation ID.");
  return parsed.data;
}

export function hybridFoodRoute(input: unknown) {
  const parsed = z.enum(["hotel", "platform", "review"]).optional().safeParse(input);
  if (!parsed.success) throw new HybridDeliveryError(400, "HYBRID_INVALID_ROUTE", "Choose hotel or platform delivery.");
  return parsed.data;
}

export function hybridReason(input: unknown) {
  const parsed = text.safeParse(input);
  if (!parsed.success) throw new HybridDeliveryError(400, "HYBRID_REASON_REQUIRED", "Enter a reason for this action.");
  return parsed.data;
}

type Execution = NonNullable<Awaited<ReturnType<typeof getHybridDelivery>>>;

function statusView(execution: Execution) {
  const { snapshot, state } = execution;
  return {
    expectedRevision: execution.revision, route: state.route, foodAcceptedAt: state.foodAcceptedAt,
    confirmationDeadline: state.confirmationDeadline, offerDeadline: state.offerDeadline, prepared: state.prepared,
    assignmentRevision: state.assignmentRevision, confirmedHotel: state.hotelCommitment !== null,
    pickedUpAt: state.pickedUpAt, exceptionReason: state.exceptionReason,
    options: { hotel: canUseHotelDelivery(snapshot), platformFallback: Boolean(authorizedPlatformFallback(snapshot)) },
  };
}

async function partnerView(execution: Execution, order: Order) {
  const { state, snapshot } = execution;
  const now = Date.now();
  const pending = state.route === "pending";
  const paid = order.status === "confirmed" && order.paymentStatus === "confirmed";
  const canChangeHotelRoute = !state.pickedUpAt && (state.route === "hotel_pending" || state.route === "hotel_confirmed");
  const chefActive = pending && order.chefId ? (await storage.getChefById(order.chefId))?.isActive === true : false;
  const hotelBlocker = order.chefId && (pending || state.route === "hotel_pending") && canUseHotelDelivery(snapshot)
    ? await frozenHotelBlocker(db, order.chefId, snapshot.consent) : undefined;
  return {
    ...statusView(execution), serverNow: new Date(now).toISOString(),
    deliveryBlocker: hotelBlocker ? hotelBlockerMessage[hotelBlocker] : null,
    allowedActions: {
      acceptFood: pending && paid && chefActive,
      acceptHotel: pending && paid && chefActive && !hotelBlocker && canUseHotelDelivery(snapshot),
      acceptPlatform: pending && paid && chefActive && Boolean(authorizedPlatformFallback(snapshot)),
      reject: pending && (order.status === "pending" || order.status === "confirmed"),
      ready: Boolean(state.foodAcceptedAt && !state.prepared && !state.pickedUpAt &&
        state.route !== "completed" && state.route !== "cancelled"),
      confirmHotel: state.route === "hotel_pending" && !hotelBlocker && Date.parse(state.confirmationDeadline ?? "") > now,
      requestPlatform: canChangeHotelRoute,
      hotelPickup: state.route === "hotel_confirmed" && Boolean(state.hotelCommitment && state.prepared && !state.pickedUpAt),
    },
    hotelMinimumMet: snapshot.hotelMinimumPaise == null || snapshot.hotelSubtotalPaise == null
      ? null : snapshot.hotelSubtotalPaise >= snapshot.hotelMinimumPaise,
    hotelSubtotalPaise: execution.snapshot.hotelSubtotalPaise,
    hotelMinimumPaise: execution.snapshot.hotelMinimumPaise, hotelCompensationPaise: execution.snapshot.hotelCompensationPaise,
    commitmentReference: execution.state.hotelCommitment?.reference ?? null,
    entitlement: execution.state.entitlement?.route === "hotel" ? {
      status: execution.state.entitlement.status, amountPaise: execution.state.entitlement.amountPaise,
      reversedPaise: execution.state.entitlement.reversedPaise,
    } : null,
  };
}

async function ownedExecution(orderId: string, chefId?: string) {
  const order = await storage.getOrderById(orderId);
  if (!order || !hybridManaged(order) || (chefId !== undefined && order.chefId !== chefId)) {
    throw new HybridDeliveryError(404, "HYBRID_ORDER_UNAVAILABLE", "Managed delivery is unavailable for this order.");
  }
  const execution = await getHybridDelivery(order.id);
  if (!execution) throw new HybridDeliveryError(409, "HYBRID_EXECUTION_MISSING", "Managed delivery record is missing. Contact support.");
  return { order, execution };
}

export async function runHybridOrderAction(
  order: Order, body: unknown, actor: HybridDeliveryActor, command: HybridDeliveryCommand,
) {
  const result = await applyHybridDelivery(order.id, { ...hybridRevision(body), actor, command });
  if (!result.replayed) {
    try {
      if (command.type !== "record_paid" && command.type !== "record_vendor_paid" &&
          command.type !== "record_refund" && command.type !== "review_cancelled_food") {
        broadcastOrderUpdate(result.order);
      }
      if (command.type === "assign_rider" && result.order.assignedTo) {
        notifyDeliveryAssignment(result.order, result.order.assignedTo);
        await publishHybridOfferWithdrawal(result.order);
      }
    } catch (cause) {
      console.error("Managed delivery notification failed after commit", cause);
    }
    if (command.type === "complete_hotel") {
      void storage.completeReferralOnFirstOrder(null, order.id).catch((cause) => {
        console.error("Managed delivery referral reconciliation deferred", cause);
      });
    }
    if (result.offerOpened && hybridDrainPermitted()) void flushHybridDeliveryOffers().catch((cause) => {
      console.error("Managed delivery offer publication deferred", cause);
    });
  }
  return result;
}

async function flushHybridDeliveryOffers() {
  for (const event of await getPendingHybridDeliveryOffers()) {
    await withPendingHybridDeliveryOffer(event.orderId, event.revision, async () => {
      const order = await storage.getOrderById(event.orderId);
      if (!order || !hybridManaged(order)) return false;
      return publishHybridDeliveryOffer(order, event.currentRevision, event.offerDeadline);
    });
  }
}

export function hybridDrainPermitted() {
  return (hostedFeatures() || (!Object.hasOwn(process.env, "ROTIHAI_HOSTED_QA") && process.env.NODE_ENV === "development")) &&
    process.env.ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED === "true" &&
    process.env.ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED !== "false";
}

export function startHybridDeliveryWorker() {
  if (!hybridDrainPermitted()) return;
  let running = false;
  const tick = async () => {
    if (running || !hybridDrainPermitted()) return;
    running = true;
    try {
      for (const entry of await getDueHybridDeliveries()) {
        const type = entry.route === "hotel_pending" ? "timeout" : "expire_offer";
        try {
          const result = await applyHybridDelivery(entry.orderId, {
            actor: { role: "system", id: "hybrid-delivery-clock" }, command: { type },
            expectedRevision: entry.revision, operationId: `clock:${type}:${entry.revision}`,
          });
          if (!result.replayed) broadcastOrderUpdate(result.order);
        } catch (cause) {
          if (!(cause instanceof HybridDeliveryError) || cause.status !== 409) throw cause;
        }
      }
      await flushHybridDeliveryOffers();
    } catch (cause) {
      console.error("Managed delivery deadline or offer processing deferred", cause);
    } finally {
      running = false;
    }
  };
  setInterval(() => void tick(), 5000).unref();
}

export function registerHybridDeliveryRoutes(app: Express) {
  registerHybridDeliveryAgreementRoutes(app);
  app.get("/api/partner/orders/:orderId/hybrid-delivery", requirePartner(),
    async (req: AuthenticatedPartnerRequest, res) => {
      try {
        const { execution, order } = await ownedExecution(req.params.orderId, req.partner!.chefId);
        res.setHeader("Cache-Control", "private, no-store");
        return res.json(await partnerView(execution, order));
      } catch (cause) { return respondHybridDeliveryError(res, cause); }
    });
  app.post("/api/partner/orders/:orderId/hybrid-delivery", requirePartner(),
    async (req: AuthenticatedPartnerRequest, res) => {
      try {
        const actor = { role: "partner", id: req.partner!.partnerId, chefId: req.partner!.chefId } as const;
        const { order } = await ownedExecution(req.params.orderId, actor.chefId);
        const parsed = revision.extend({ command: partnerActions }).strict().safeParse(req.body);
        if (!parsed.success) throw new HybridDeliveryError(400, "HYBRID_INVALID_COMMAND", "Enter a supported partner delivery command.");
        const result = await runHybridOrderAction(order, parsed.data, actor, parsed.data.command);
        const current = await getHybridDelivery(order.id);
        if (!current) throw new HybridDeliveryError(409, "HYBRID_EXECUTION_MISSING", "Delivery details are unavailable.");
        return res.json(await partnerView(current, await storage.getOrderById(order.id) ?? result.order));
      } catch (cause) { return respondHybridDeliveryError(res, cause); }
    });

  app.get("/api/admin/orders/:orderId/hybrid-delivery", requireAdminOrManager(),
    async (req: AuthenticatedAdminRequest, res) => {
      try {
        const { order, execution } = await ownedExecution(req.params.orderId);
        const { state, snapshot } = execution;
        const customerBill = (order.billingSnapshot as { bill?: import("@shared/billing").Bill } | null)?.bill;
        const reconciliation = hybridDeliveryReconciliation(snapshot, state);
        const grossCustomerChargePaise = customerBill
          ? customerBill.payablePaise + customerBill.walletCreditPaise : null;
        const now = Date.now();
        const assignable = (state.route === "platform_offer" && Date.parse(state.offerDeadline ?? "") > now) ||
          (state.route === "platform_assigned" && !state.pickedUpAt);
        const [riderCandidates, reconciliationHistory] = await Promise.all([
          assignable && authorizedPlatformFallback(snapshot) ? eligibleHybridRiderIds(snapshot.pincode) : [],
          getHybridDeliveryReviewHistory(order.id),
        ]);
        res.setHeader("Cache-Control", "private, no-store");
        return res.json({
          ...statusView(execution), serverNow: new Date(now).toISOString(),
          canRecordSettlement: req.admin?.role === "super_admin",
          customerPaymentStatus: order.paymentStatus,
          customerBill: customerBill ?? null,
          recordedExternalPaidPaise: ["paid", "confirmed"].includes(order.paymentStatus) ? customerBill?.payablePaise ?? null : null,
          grossCustomerChargePaise,
          grossContributionBeforeCostsPaise: (state.route !== "completed" && state.route !== "cancelled") ||
            grossCustomerChargePaise == null || reconciliation.vendorPayablePaise == null
            ? null : grossCustomerChargePaise - reconciliation.refundedFoodPaise - reconciliation.refundedDeliveryPaise
              - reconciliation.vendorPayablePaise - reconciliation.riderDeliveryPaise,
          snapshot, riderId: state.riderId, riderCandidates,
          hotelEvidence: {
            commitmentReference: state.hotelCommitment?.reference ?? null,
            pickedUpAt: state.hotelCommitment ? state.pickedUpAt : null,
            completionReference: state.entitlement?.route === "hotel" ? state.entitlement.completionReference : null,
            disputeReason: state.hotelEvidenceDispute?.reason ?? null,
          },
          reconciliationHistory, entitlement: state.entitlement, cancellation: state.cancellation, reconciliation,
        });
      } catch (cause) { return respondHybridDeliveryError(res, cause); }
    });
  app.post("/api/admin/orders/:orderId/hybrid-delivery", requireAdminOrManager(),
    async (req: AuthenticatedAdminRequest, res) => {
      try {
        const { order } = await ownedExecution(req.params.orderId);
        const parsed = revision.extend({ command: adminActions }).strict().safeParse(req.body);
        if (!parsed.success) throw new HybridDeliveryError(400, "HYBRID_INVALID_COMMAND", "Enter a supported Admin delivery command.");
        const actor = { role: "admin", id: req.admin!.adminId } as const;
        const submitted = parsed.data.command;
        // Preserve the canonical completion command and Phase 5 operation fingerprint on replay.
        const command = submitted.type === "complete_hotel"
          ? { type: submitted.type, evidenceReference: submitted.evidenceReference } as const : submitted;
        const result = await runHybridOrderAction(order, parsed.data, actor, command);
        return res.json({ route: result.state.route, expectedRevision: result.revision, status: result.order.status });
      } catch (cause) { return respondHybridDeliveryError(res, cause); }
    });
  app.post("/api/admin/orders/:orderId/hybrid-delivery/reconciliation", requireSuperAdmin(),
    async (req: AuthenticatedAdminRequest, res) => {
      try {
        const { order, execution } = await ownedExecution(req.params.orderId);
        const parsed = revision.extend({ command: financialActions }).strict().safeParse(req.body);
        if (!parsed.success) throw new HybridDeliveryError(400, "HYBRID_INVALID_COMMAND", "Enter a verified financial reference and an authorized record action.");
        const actor = { role: "admin", id: req.admin!.adminId } as const;
        const command = parsed.data.command;
        if (command.type === "record_refund" && ((command.foodRefundPaise ?? 0) > 0 || (command.reverseFoodPaise ?? 0) > 0) &&
            command.evidenceReviewed !== true) {
          throw new HybridDeliveryError(400, "HYBRID_FINANCIAL_REVIEW_REQUIRED", "Verify the food adjustment evidence before recording it.");
        }
        const result = await runHybridOrderAction(order, parsed.data, actor, command);
        return res.json({ expectedRevision: result.revision, reconciliation: hybridDeliveryReconciliation(execution.snapshot, result.state) });
      } catch (cause) { return respondHybridDeliveryError(res, cause); }
    });
}
