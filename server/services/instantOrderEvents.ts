import { db, sql } from "@shared/db";
import { orders } from "@shared/schema";
import { eq } from "drizzle-orm";
import { hostedRestricted } from "../hostedQaPolicy";
import { broadcastOrderUpdate, broadcastPaymentInitiated, broadcastPreparedOrderToAvailableDelivery } from "../websocket";
import { instantApprovalEnabled } from "./instantOrderEnrollment";

let running = false;
export async function flushInstantOrderEvents() {
  if (running || !instantApprovalEnabled() || hostedRestricted()) return;
  running = true;
  try {
    await db.transaction(async tx => {
      // Retain the row lock until delivery succeeds. An exception leaves the event retryable.
      const { rows: [event] } = await tx.execute<{ order_id: string; event_type: "reported" | "released" }>(sql`
        SELECT order_id,event_type FROM public.instant_order_events WHERE delivered_at IS NULL
        ORDER BY created_at,order_id,event_type LIMIT 1 FOR UPDATE SKIP LOCKED`);
      if (!event) return;
      const [order] = await tx.select().from(orders).where(eq(orders.id,event.order_id));
      if (order && event.event_type === "reported" && order.status === "pending" && order.chefId) {
        broadcastPaymentInitiated(order.chefId, order.id);
      }
      if (order && event.event_type === "released" && ["accepted_by_chef","preparing","prepared"].includes(order.status)) {
        broadcastOrderUpdate(order);
        await broadcastPreparedOrderToAvailableDelivery(order);
      }
      await tx.execute(sql`UPDATE public.instant_order_events SET delivered_at=now()
        WHERE order_id=${event.order_id} AND event_type=${event.event_type}`);
    });
  } catch {
    console.warn("[instant-order] Notification event retained for retry");
  } finally {
    running = false;
  }
}
