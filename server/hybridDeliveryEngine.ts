import { hybridForNewOrders } from "./businessSwitchState";
import { requireApprovedPayoutEvidence, ReviewError } from "./payoutEvidence";
import { frozenHotelBlocker, hotelBlockerMessage } from "./hybridDeliveryConsent";
import { eq, sql } from "drizzle-orm";
import type { Bill } from "@shared/billing";
import { db } from "@shared/db";
import { chefs, deliveryPersonnel, orders, type Order } from "@shared/schema";
import {
  HybridDeliveryError, initialHybridDeliveryState, transitionHybridDelivery,
  type HybridExecutionSnapshot, type HybridDeliveryActor, type HybridDeliveryCommand, type HybridDeliveryState,
} from "@shared/hybridDeliveryExecution";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Execution = { snapshot: HybridExecutionSnapshot; state: HybridDeliveryState; revision: number };
type ExecutionRow = Execution & { order_id: string };
type TransitionRequest = {
  actor: HybridDeliveryActor;
  command: HybridDeliveryCommand;
  expectedRevision: number;
  operationId: string;
};
export { HybridDeliveryError };

export function hybridManaged(order: Pick<Order, "billingSnapshot">) {
  return (order.billingSnapshot as { hybridDeliveryVersion?: number } | null)?.hybridDeliveryVersion === 1;
}

export function hybridDeliveryRuntimeRequested() {
  return hybridForNewOrders(process.env.ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED === "true");
}

export async function getHybridDelivery(orderId: string): Promise<Execution | undefined> {
  const { rows } = await db.execute(sql`
    SELECT snapshot, state, revision FROM hybrid_delivery_executions WHERE order_id = ${orderId}`);
  return rows[0] as unknown as Execution | undefined;
}

export async function enrollHybridDelivery(tx: Transaction, orderId: string, snapshot: HybridExecutionSnapshot) {
  await tx.execute(sql`
    INSERT INTO hybrid_delivery_executions (order_id, snapshot, state)
    VALUES (${orderId}, ${JSON.stringify(snapshot)}::jsonb, ${JSON.stringify(initialHybridDeliveryState())}::jsonb)`);
}

export async function eligibleHybridRiderIds(pincode: string): Promise<string[]> {
  const { rows } = await db.execute(sql`
    SELECT rider.id FROM delivery_personnel rider
    WHERE rider.is_active AND rider.status = 'available'
      AND rider.hybrid_service_pincodes @> ARRAY[${pincode}]::text[]
      AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.assigned_to = rider.id
        AND o.status IN ('accepted_by_chef','preparing','prepared','accepted_by_delivery','out_for_delivery'))`);
  return rows.map(row => String(row.id));
}

async function lockEligibleRider(tx: Transaction, riderId: string, pincode: string) {
  const { rows } = await tx.execute(sql`
    SELECT rider.id, rider.name, rider.phone FROM delivery_personnel rider
    WHERE id = ${riderId} AND is_active AND status = 'available'
      AND hybrid_service_pincodes @> ARRAY[${pincode}]::text[]
      AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.assigned_to = rider.id
        AND o.status IN ('accepted_by_chef','preparing','prepared','accepted_by_delivery','out_for_delivery'))
    FOR UPDATE OF rider`);
  const rider = rows[0] as { id: string; name: string; phone: string | null } | undefined;
  if (!rider) throw new HybridDeliveryError(409, "HYBRID_RIDER_UNAVAILABLE", "The rider is unavailable or outside the approved coverage.");
  return rider;
}

export async function getHybridDeliveryReviewHistory(orderId: string) {
  const { rows } = await db.execute(sql`
    SELECT revision, created_at, command->>'type' AS type,
      COALESCE(command->>'reference', financial_reference) AS reference, command->>'reason' AS reason,
      command AS details,
      (command->>'amountPaise')::bigint AS amount_paise,
      (command->>'reverseEntitlementPaise')::bigint AS reverse_paise
    FROM hybrid_delivery_events
    WHERE order_id = ${orderId} AND command->>'type' IN
      ('record_paid', 'record_vendor_paid', 'review_cancelled_food', 'record_refund', 'dispute_hotel_evidence', 'complete_hotel', 'cancel', 'reject')
    ORDER BY revision DESC LIMIT 50`);
  return rows.map(row => ({
    revision: Number(row.revision), createdAt: row.created_at, type: String(row.type),
    reference: row.reference, reason: row.reason, details: row.details,
    amountPaise: row.amount_paise == null ? null : Number(row.amount_paise),
    reverseEntitlementPaise: row.reverse_paise == null ? null : Number(row.reverse_paise),
  }));
}

export async function getDueHybridDeliveries(limit = 50) {
  const { rows } = await db.execute(sql`
    SELECT e.order_id, e.revision, e.state->>'route' AS route
    FROM hybrid_delivery_executions e
    WHERE e.deadline_at <= clock_timestamp()
    ORDER BY e.deadline_at, e.order_id LIMIT ${limit}`);
  return rows.map(row => ({ orderId: String(row.order_id), revision: Number(row.revision), route: String(row.route) }));
}

export async function getPendingHybridDeliveryOffers(limit = 25) {
  const { rows } = await db.execute(sql`
    SELECT o.order_id, o.revision, e.revision AS current_revision, e.state->>'offerDeadline' AS offer_deadline
    FROM hybrid_delivery_events o JOIN hybrid_delivery_executions e ON e.order_id = o.order_id
    WHERE o.publish_offer AND o.published_at IS NULL
      AND e.state->>'route' = 'platform_offer'
      AND e.state->>'offerDeadline' = o.state_after->>'offerDeadline'
      AND e.deadline_at > clock_timestamp()
    ORDER BY o.created_at, o.order_id LIMIT ${limit}`);
  return rows.map(row => ({ orderId: String(row.order_id), revision: Number(row.revision), currentRevision: Number(row.current_revision), offerDeadline: String(row.offer_deadline) }));
}

export async function withPendingHybridDeliveryOffer(orderId: string, revision: number, publish: () => Promise<boolean>) {
  return db.transaction(async tx => {
    const lock = await tx.execute(sql`SELECT pg_try_advisory_xact_lock(21704, hashtext(${orderId})) AS acquired`);
    if (lock.rows[0]?.acquired !== true) return;
    const pending = await tx.execute(sql`SELECT 1 FROM hybrid_delivery_events
      WHERE order_id = ${orderId} AND revision = ${revision} AND publish_offer AND published_at IS NULL`);
    if (!pending.rows.length || !await publish()) return;
    await tx.execute(sql`UPDATE hybrid_delivery_events SET published_at = clock_timestamp()
      WHERE order_id = ${orderId} AND revision = ${revision} AND published_at IS NULL`);
  });
}

function fail(message: string): never {
  throw new HybridDeliveryError(409, "HYBRID_STATE_CONFLICT", message);
}

function verifyOrderActor(order: Order, actor: HybridDeliveryActor) {
  if (actor.role === "partner" && actor.chefId !== order.chefId) {
    throw new HybridDeliveryError(403, "HYBRID_FORBIDDEN", "This order belongs to another kitchen.");
  }
  if (actor.role === "customer" && actor.id !== order.userId) {
    throw new HybridDeliveryError(403, "HYBRID_FORBIDDEN", "This order belongs to another customer.");
  }
}

function verifyOrderCommand(order: Order, actor: HybridDeliveryActor, command: HybridDeliveryCommand) {
  switch (command.type) {
    case "accept_food":
      if (order.status !== "confirmed" || order.paymentStatus !== "confirmed") fail("The order must be confirmed before accepting food.");
      break;
    case "reject":
      if (!["confirmed", "pending"].includes(order.status)) fail("Use cancellation after food acceptance.");
      break;
    case "cancel":
      if (actor.role === "customer" && (order.status !== "pending" || order.paymentStatus !== "pending")) {
        fail("Support must review cancellation of a paid or accepted order.");
      }
      if (["cancelled", "rejected", "delivered", "completed"].includes(order.status)) fail("This order is already closed.");
      break;
  }
}

function operationFingerprint(actor: HybridDeliveryActor, command: HybridDeliveryCommand) {
  return JSON.stringify([actor, Object.fromEntries(Object.entries(command).sort(([a], [b]) => a.localeCompare(b)))]);
}

function orderPatchFor(command: HybridDeliveryCommand, state: HybridDeliveryState, order: Order, actor: HybridDeliveryActor, now: Date): Partial<Order> {
  switch (command.type) {
    case "accept_food": return { status: "accepted_by_chef", approvedAt: now, approvedBy: actor.id };
    case "ready": return { status: state.riderAccepted ? "accepted_by_delivery" : "prepared", preparedAt: order.preparedAt ?? now };
    case "accept_rider": return { status: "accepted_by_delivery", deliveryAcceptedAt: now };
    case "hotel_pickup":
    case "pickup": return { status: "out_for_delivery", pickedUpAt: now };
    case "deliver":
    case "complete_hotel": return { status: "delivered", deliveredAt: now };
    case "release_rider": return { status: state.prepared ? "prepared" : "accepted_by_chef" };
    case "cancel": return { status: "cancelled", rejectionReason: command.reason };
    case "reject": return { status: "rejected", rejectedAt: now, rejectedBy: actor.id, rejectionReason: command.reason };
    default: return {};
  }
}

export async function applyHybridDelivery(orderId: string, request: TransitionRequest) {
  const { actor, command, expectedRevision, operationId } = request;
  if (!/^[A-Za-z0-9._:-]{8,160}$/.test(operationId) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
    throw new HybridDeliveryError(400, "HYBRID_INVALID_OPERATION", "Supply a valid operation ID and expected revision.");
  }
  return db.transaction(async tx => {
    // Existing status mutations and every managed command serialize on this same order.
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!order || !hybridManaged(order)) throw new HybridDeliveryError(404, "HYBRID_ORDER_UNAVAILABLE", "Managed delivery is unavailable for this order.");
    verifyOrderActor(order, actor);
    const result = await tx.execute(sql`
      SELECT order_id, snapshot, state, revision FROM hybrid_delivery_executions WHERE order_id = ${orderId} FOR UPDATE`);
    const execution = result.rows[0] as unknown as ExecutionRow | undefined;
    if (!execution) fail("Managed delivery record is missing. Contact support.");
    const fingerprint = operationFingerprint(actor, command);
    const prior = await tx.execute(sql`
      SELECT fingerprint FROM hybrid_delivery_events WHERE order_id = ${orderId} AND operation_id = ${operationId}`);
    if (prior.rows[0]) {
      if (prior.rows[0].fingerprint !== fingerprint) fail("This operation ID belongs to another action.");
      return { order, state: execution.state, revision: execution.revision, replayed: true, offerOpened: false };
    }
    if (execution.revision !== expectedRevision) fail("Delivery changed. Refresh and try again.");

    verifyOrderCommand(order, actor, command);
    let transitionSnapshot = execution.snapshot;
    if ((command.type === "accept_food" || command.type === "confirm_hotel") && actor.role === "partner" && order.chefId) {
      // Availability, readiness decisions and O1 suspension serialize on the same kitchen row.
      const [chef] = await tx.select({ active: chefs.isActive }).from(chefs).where(eq(chefs.id, order.chefId)).for("share");
      if (!chef?.active) throw new HybridDeliveryError(403, "HYBRID_PARTNER_SUSPENDED", "This kitchen cannot accept food or commit to a new delivery.");
      if (command.type === "confirm_hotel" || command.route !== "platform") {
        const blocker = await frozenHotelBlocker(tx, order.chefId, execution.snapshot.consent);
        if (blocker && (command.type === "confirm_hotel" || command.route === "hotel")) {
          throw new HybridDeliveryError(409, blocker, hotelBlockerMessage[blocker]);
        }
        if (blocker) transitionSnapshot = { ...execution.snapshot, hotelCompensationPaise: null };
      }
    }
    const newRevision = execution.revision + 1;
    const clock = await tx.execute(sql`SELECT clock_timestamp() AS now`);
    const timestamp = clock.rows[0]?.now;
    const now = timestamp instanceof Date ? timestamp : new Date(String(timestamp));
    const bill = (order.billingSnapshot as { bill?: Bill } | null)?.bill;
    const foodRefundCapacityPaise = bill && [bill.subtotalPaise, bill.discountPaise, bill.bonusCreditPaise].every(
      n => Number.isSafeInteger(n) && n >= 0,
    ) ? Math.max(0, bill.subtotalPaise - bill.discountPaise - bill.bonusCreditPaise) : 0;
    const currentState = command.type === "record_refund" && (command.foodRefundPaise ?? 0) > 0
      ? { ...execution.state, foodRefundCapacityPaise } : execution.state;
    const { state, offerOpened } = transitionHybridDelivery(transitionSnapshot, currentState, {
      actor, command, now, revision: newRevision,
    });
    if (financialReference(command)) {
      // The order lock serializes this reference check with other actions on the same order.
      // The unique index serializes the same external reference across different orders.
      if ((command.type === "record_paid" || command.type === "record_vendor_paid") && !/^bank:[A-Za-z0-9._-]{8,100}$/.test(command.reference)) {
        throw new HybridDeliveryError(400, "HYBRID_SETTLEMENT_REFERENCE_REQUIRED", "Enter the verified bank or UPI settlement reference with the bank: prefix.");
      }
      if (command.type === "record_paid" || command.type === "record_vendor_paid") {
        const vendor = command.type === "record_vendor_paid" || state.entitlement?.route === "hotel";
        const amountPaise = command.type === "record_vendor_paid" ? command.foodPaise + command.deliveryPaise : state.entitlement!.paidPaise;
        try {
          await requireApprovedPayoutEvidence(tx, { actorId: actor.id, scope: vendor ? "hybrid_vendor" : "hybrid_rider",
            sourceId: order.id, amountPaise, reference: command.reference });
        } catch (error) {
          if (error instanceof ReviewError) throw new HybridDeliveryError(error.status, "BANK_RECONCILIATION_REQUIRED", error.message);
          throw new HybridDeliveryError(503, "BANK_RECONCILIATION_UNAVAILABLE", "Payout reconciliation is temporarily unavailable.");
        }
      }
      if (command.type === "record_refund") await verifyRefundEvidence(tx, order, command);
      const reference = financialReference(command);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(21707, hashtext(${reference}))`);
      const used = await tx.execute(sql`SELECT 1 FROM hybrid_delivery_events WHERE lower(financial_reference) = ${reference}`);
      const subscriptionHistory = await tx.execute(sql`SELECT to_regclass('public.subscription_rider_events') IS NOT NULL AS available`);
      if (subscriptionHistory.rows[0]?.available === true && command.type !== "review_cancelled_food" &&
          (command.type === "record_paid" || command.type === "record_vendor_paid" || command.type === "record_refund")) {
        const duplicate = await tx.execute(sql`SELECT 1 FROM subscription_rider_events WHERE lower(reference) = ${command.reference.toLowerCase()}`);
        if (duplicate.rows.length) fail("This financial reference has already been recorded.");
      }
      if (used.rows.length) fail("This financial reference has already been recorded.");
    }

    const patch = orderPatchFor(command, state, order, actor, now);
    const oldRider = execution.state.riderId;
    if (state.riderId && state.riderId !== oldRider) {
      const rider = await lockEligibleRider(tx, state.riderId, execution.snapshot.pincode);
      await tx.update(deliveryPersonnel).set({ status: "busy" }).where(eq(deliveryPersonnel.id, rider.id));
      Object.assign(patch, {
        assignedTo: rider.id, deliveryPersonName: rider.name, deliveryPersonPhone: rider.phone,
        assignedAt: now, deliveryAcceptedAt: null,
        ...(state.prepared ? { status: "prepared" } : { status: "accepted_by_chef" }),
      });
    }
    if (oldRider && (state.riderId !== oldRider || command.type === "deliver")) {
      await tx.update(deliveryPersonnel).set({
        status: sql`CASE WHEN ${deliveryPersonnel.status} = 'busy' THEN 'available'::delivery_personnel_status ELSE ${deliveryPersonnel.status} END`,
        ...(command.type === "deliver" ? { totalDeliveries: sql`${deliveryPersonnel.totalDeliveries} + 1` } : {}),
      }).where(eq(deliveryPersonnel.id, oldRider));
      if (!state.riderId) Object.assign(patch, {
        assignedTo: null, deliveryAcceptedAt: null, assignedAt: null, deliveryPersonName: null, deliveryPersonPhone: null,
      });
    }

    let updatedOrder = order;
    if (Object.keys(patch).length) {
      await tx.execute(sql`SELECT set_config('rotihai.managed_delivery_order', ${orderId}, true)`);
      [updatedOrder] = await tx.update(orders).set(patch).where(eq(orders.id, orderId)).returning();
    }
    const deadline = state.route === "hotel_pending" ? state.confirmationDeadline
      : state.route === "platform_offer" ? state.offerDeadline : null;
    await tx.execute(sql`
      UPDATE hybrid_delivery_executions SET state = ${JSON.stringify(state)}::jsonb, revision = ${newRevision},
        deadline_at = ${deadline}::timestamptz WHERE order_id = ${orderId}`);
    await tx.execute(sql`
      INSERT INTO hybrid_delivery_events
        (order_id, revision, operation_id, fingerprint, actor, command, state_after, publish_offer, financial_reference)
      VALUES (${orderId}, ${newRevision}, ${operationId}, ${fingerprint},
        ${JSON.stringify(actor)}::jsonb, ${JSON.stringify(command)}::jsonb, ${JSON.stringify(state)}::jsonb,
        ${offerOpened}, ${financialReference(command)})`);
    return { order: updatedOrder, state, revision: newRevision, replayed: false, offerOpened };
  }).catch((cause: unknown) => {
    const error = cause as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
    if (["hybrid_delivery_financial_reference_uq", "hybrid_delivery_normalized_financial_reference_uq"].includes((error.cause ?? error)?.constraint ?? "")) {
      fail("This financial reference has already been recorded.");
    }
    throw cause;
  });
}

function financialReference(command: HybridDeliveryCommand) {
  if (command.type === "record_paid" || command.type === "record_vendor_paid") return `record_paid:${command.reference.toLowerCase()}`;
  if (command.type === "record_refund" || command.type === "review_cancelled_food") return `${command.type}:${command.reference.toLowerCase()}`;
  return null;
}

async function verifyRefundEvidence(tx: Transaction, order: Order, command: Extract<HybridDeliveryCommand, { type: "record_refund" }>) {
  const { reference } = command;
  const amountPaise = command.amountPaise + (command.foodRefundPaise ?? 0);
  if (amountPaise === 0) {
    if (!/^adjustment:[A-Za-z0-9._-]{8,100}$/.test(reference)) {
      throw new HybridDeliveryError(400, "HYBRID_ADJUSTMENT_REFERENCE_REQUIRED", "Enter an authorized entitlement-only adjustment reference.");
    }
    return;
  }
  if (!["paid", "confirmed"].includes(order.paymentStatus)) fail("A customer refund requires a recorded order payment.");
  const gateway = /^gateway:[0-9a-f-]{36}$/.test(reference);
  const merchant = /^merchant:[A-Za-z0-9._-]{8,100}$/.test(reference);
  if (!gateway && !merchant) {
    throw new HybridDeliveryError(400, "HYBRID_REFUND_REFERENCE_REQUIRED", "Enter a gateway refund ID or a verified merchant refund reference.");
  }
  const bill = (order.billingSnapshot as { bill?: Bill } | null)?.bill;
  if (bill && [bill.payablePaise, bill.walletCreditPaise].every(amount => Number.isSafeInteger(amount) && amount >= 0)) {
    // Gateway evidence returns external tender only. Merchant evidence may include recorded wallet tender.
    const refundablePaise = bill.payablePaise + (gateway ? 0 : bill.walletCreditPaise);
    const recorded = await tx.execute(sql`
      SELECT COALESCE(sum((command->>'amountPaise')::bigint + COALESCE((command->>'foodRefundPaise')::bigint, 0)), 0) AS amount
      FROM hybrid_delivery_events WHERE order_id = ${order.id} AND command->>'type' = 'record_refund'`);
    if (!Number.isSafeInteger(refundablePaise) || amountPaise + Number(recorded.rows[0]?.amount ?? 0) > refundablePaise) {
      fail("The refund exceeds recorded customer tender.");
    }
  } else if ((command.foodRefundPaise ?? 0) > 0) {
    fail("The saved customer tender is unavailable for this food refund.");
  }
  const source = gateway ? 'record_refund:merchant:%' : 'record_refund:gateway:%';
  const overlap = await tx.execute(sql`SELECT 1 FROM hybrid_delivery_events
    WHERE order_id = ${order.id} AND financial_reference LIKE ${source}`);
  if (overlap.rows.length) fail("Refunds with multiple payment sources need manual reconciliation.");
  const table = await tx.execute(sql`SELECT to_regclass('public.order_gateway_refunds') IS NOT NULL AS available`);
  if (gateway) {
    if (table.rows[0]?.available !== true) fail("Gateway refund records are unavailable.");
    const verified = await tx.execute(sql`SELECT amount_paise FROM order_gateway_refunds
      WHERE refund_id::text = ${reference.slice("gateway:".length)} AND order_id = ${order.id} AND state = 'success'`);
    if (!verified.rows[0] || Number(verified.rows[0].amount_paise) < amountPaise) {
      fail("The gateway refund does not verify this order's delivery refund amount.");
    }
  } else if (table.rows[0]?.available === true) {
    const verified = await tx.execute(sql`SELECT 1 FROM order_gateway_refunds
      WHERE order_id = ${order.id} AND state = 'success' LIMIT 1`);
    if (verified.rows.length) fail("Use the successful gateway refund to reconcile this order.");
  }
}
