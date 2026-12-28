import { db, sql } from "@shared/db";
import { adminSettings, chefs, orders, type Order } from "@shared/schema";
import { eq } from "drizzle-orm";

export const instantApprovalSetting = "qa.instant_order_approval";
export const instantApprovalEnabled = () => process.env.ROTIHAI_QA_INSTANT_ORDER_RELEASE === "true";
type ApprovalPolicy = Partial<Record<"home" | "restaurant", boolean>>;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function parsePolicy(value: string | undefined): ApprovalPolicy {
  const parsed = JSON.parse(value ?? "{}");
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      Object.entries(parsed).some(([key, enabled]) =>
        !["home", "restaurant"].includes(key) || typeof enabled !== "boolean")) {
    throw new Error("Invalid instant order approval policy");
  }
  return parsed;
}

export async function readInstantApprovalPolicy(connection: Transaction | typeof db = db) {
  const [row] = await connection.select({ value: adminSettings.value }).from(adminSettings)
    .where(eq(adminSettings.key, instantApprovalSetting));
  return parsePolicy(row?.value);
}

export async function saveInstantApprovalPolicy(policy: unknown) {
  const value = JSON.stringify(parsePolicy(JSON.stringify(policy)));
  await db.insert(adminSettings).values({ key: instantApprovalSetting, value })
    .onConflictDoUpdate({ target: adminSettings.key, set: { value, updatedAt: new Date() } });
}

export async function enrolInstantOrder(tx: Transaction, order: Order, authenticatedUserId: string) {
  if (!instantApprovalEnabled() || order.userId !== authenticatedUserId || !order.chefId ||
      order.status !== "pending" || order.paymentStatus !== "pending" || order.deliveryDate ||
      order.deliveryTime || order.deliverySlotId || !order.billingSnapshot) return;
  // Checkout stores this legacy marker only when no order gateway is configured.
  if (order.paymentSource !== "google-pay") return;
  const snapshot = order.billingSnapshot as { orderSource?: string; hybridDeliveryVersion?: number };
  if (snapshot.orderSource === "WHATSAPP" || snapshot.hybridDeliveryVersion) return;
  const [chef] = await tx.select({ type: chefs.chefType }).from(chefs).where(eq(chefs.id, order.chefId));
  if (chef?.type !== "home" && chef?.type !== "restaurant") return;
  const required = (await readInstantApprovalPolicy(tx))[chef.type];
  if (required === undefined) return;
  await tx.execute(sql`INSERT INTO public.instant_order_release (order_id,business_type,admin_required)
    VALUES (${order.id},${chef.type},${required})`);
}

export async function recordInstantPaymentReport(orderId: string, userId: string | undefined) {
  if (!instantApprovalEnabled()) return null;
  return db.transaction(async tx => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!order) return null;
    const result = await tx.execute(sql`SELECT 1 FROM public.instant_order_release WHERE order_id=${orderId}`);
    if (!result.rows.length) return null;
    if (!userId || order.userId !== userId) return "forbidden";
    if (order.status !== "pending") return "closed";
    const update = await tx.execute(sql`UPDATE public.instant_order_release
      SET payment_reported_at=now() WHERE order_id=${orderId} AND payment_reported_at IS NULL
      AND payment_rejected_at IS NULL RETURNING order_id`);
    if (update.rows.length) await tx.execute(sql`INSERT INTO public.instant_order_events(order_id,event_type)
      VALUES (${orderId},'reported') ON CONFLICT DO NOTHING`);
    return "reported";
  });
}
