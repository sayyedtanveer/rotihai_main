import { db, sql } from "@shared/db";
import { orders } from "@shared/schema";
import { eq } from "drizzle-orm";
import { storage } from "../storage";
import { canReleaseInstantOrder } from "./instantOrderRelease";

type Action =
  | { kind: "legacyPaymentChange"; actorId: string }
  | { kind: "verify" | "approve" | "verifyAndApprove"; actorId: string }
  | { kind: "accept" | "reject"; actorId: string; chefId: string };

type Decisions = {
  admin_required: boolean;
  admin_approved_at: Date | null;
  payment_reported_at: Date | null;
  payment_verified_at: Date | null;
  payment_rejected_at: Date | null;
  partner_decision: "waiting" | "accepted" | "rejected" | "expired";
  released_at: Date | null;
};

export async function describeInstantApprovals<T extends { id: string }>(list: T[]) {
  if (!list.length || process.env.ROTIHAI_QA_INSTANT_ORDER_RELEASE !== "true") return list;
  const ids = sql.join(list.map(o => sql`${o.id}`), sql`,`);
  const result = await db.execute<Decisions & { order_id: string; reconciliation_required: boolean }>(sql`
    SELECT * FROM public.instant_order_release WHERE order_id IN (${ids}) AND payment_reported_at IS NOT NULL`);
  const map = new Map(result.rows.map(o => [o.order_id, o]));
  return list.map(order => {
    const d = map.get(order.id);
    return d ? { ...order, instantApproval: {
      partner: d.partner_decision, paymentVerified: !!d.payment_verified_at,
      adminRequired: d.admin_required, adminApproved: !!d.admin_approved_at,
      released: !!d.released_at, reconciliationRequired: d.reconciliation_required,
    } } : order;
  });
}

export async function applyInstantOrderDecision(orderId: string, action: Action) {
  if (process.env.ROTIHAI_QA_INSTANT_ORDER_RELEASE !== "true") return null;
  return db.transaction(async tx => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!order) return null;
    const result = await tx.execute<Decisions>(sql`SELECT * FROM public.instant_order_release WHERE order_id=${orderId}`);
    const decision = result.rows[0];
    if (!decision) return null;
    const blocked = { kind: "blocked" as const };
    if (!action.actorId || ("chefId" in action && action.chefId !== order.chefId)) return blocked;
    if (action.kind === "legacyPaymentChange") return blocked;
    if (decision.released_at) return { kind: "saved" as const, order, released: false };
    if (order.status !== "pending" || !decision.payment_reported_at || decision.payment_rejected_at ||
        decision.partner_decision === "rejected" || decision.partner_decision === "expired") return blocked;

    switch (action.kind) {
      case "accept":
      case "reject": {
        const outcome = action.kind === "accept" ? "accepted" : "rejected";
        if (decision.partner_decision !== "waiting" && decision.partner_decision !== outcome) return blocked;
        if (decision.partner_decision !== outcome) {
          await tx.execute(sql`UPDATE public.instant_order_release SET partner_decision=${outcome},
            partner_decided_at=now(), partner_decided_by=${action.actorId},
            reconciliation_required=${outcome === "rejected"} WHERE order_id=${orderId}`);
          decision.partner_decision = outcome;
          if (outcome === "rejected") {
            await tx.update(orders).set({ status: "rejected", rejectedBy: action.actorId })
              .where(eq(orders.id, orderId));
          }
        }
        break;
      }
      case "verify":
      case "verifyAndApprove":
        if (!decision.payment_verified_at) {
          await storage.confirmPaymentAndDeductWallet(orderId, undefined, undefined, tx);
          await tx.update(orders).set({ paymentStatus: "confirmed" }).where(eq(orders.id, orderId));
          await tx.execute(sql`UPDATE public.instant_order_release SET
            payment_verified_at=now(), payment_verified_by=${action.actorId} WHERE order_id=${orderId}`);
          decision.payment_verified_at = new Date();
        }
        if (action.kind === "verify") break;
        // A combined action records both independent decisions in the same transaction.
      case "approve":
        if (!decision.admin_approved_at) {
          await tx.execute(sql`UPDATE public.instant_order_release SET
            admin_approved_at=now(), admin_approved_by=${action.actorId} WHERE order_id=${orderId}`);
          decision.admin_approved_at = new Date();
        }
    }
    const release = canReleaseInstantOrder(order.status, {
      payment: decision.payment_verified_at ? "verified" : "pending",
      partner: decision.partner_decision, adminRequired: decision.admin_required,
      adminApproved: !!decision.admin_approved_at, released: false,
    });
    if (release) {
      await tx.execute(sql`UPDATE public.instant_order_release SET released_at=now() WHERE order_id=${orderId}`);
      await tx.update(orders).set({ status: "accepted_by_chef" }).where(eq(orders.id, orderId));
      await tx.execute(sql`INSERT INTO public.instant_order_events (order_id,event_type)
        VALUES (${orderId},'released') ON CONFLICT DO NOTHING`);
    }
    const [updated] = await tx.select().from(orders).where(eq(orders.id, orderId));
    return { kind: "saved" as const, order: updated, released: release };
  });
}
