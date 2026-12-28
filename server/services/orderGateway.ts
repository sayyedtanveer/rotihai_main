import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db } from "@shared/db";
import { orders } from "@shared/schema";
import { paise } from "@shared/billing";
import { verifyToken } from "../userAuth";
import { GatewayError, gatewayConfiguration, gatewayProvider } from "./gatewayProvider";
import { orderPaymentReply, recordVerifiedReceipt } from "./paymentReceipts";

type SavedOrder = typeof orders.$inferSelect;
type Attempt = { order_id: string; provider: "cashfree_sandbox" | "mock"; merchant_order_id: string;
  request_key: string; amount_paise: string; expires_at: Date; provider_order_id: string | null; payment_session_id: string | null;
  last_payment_state: string | null };
type Refund = { refund_id: string; order_id: string; amount_paise: string; state: string; provider_refund_id: string | null };

export function gatewayConfig() {
  const config = gatewayConfiguration();
  if (!config) throw new GatewayError(404, "Sandbox payments are disabled.");
  return config;
}

export function canUseOrderGateway(order: SavedOrder, authorization: unknown, proof: unknown) {
  const snapshot = order.billingSnapshot as { owner?: string; guestPaymentHash?: string } | null;
  const user = typeof authorization === "string" && authorization.startsWith("Bearer ")
    ? verifyToken(authorization.slice(7)) : null;
  if (user?.userId && order.userId === user.userId) return true;
  if (snapshot?.owner !== "guest" || !snapshot.guestPaymentHash || typeof proof !== "string" ||
      !/^[\da-f-]{72}$/i.test(proof) || !/^[\da-f]{64}$/.test(snapshot.guestPaymentHash)) return false;
  const hash = createHash("sha256").update(JSON.stringify(proof)).digest();
  return timingSafeEqual(hash, Buffer.from(snapshot.guestPaymentHash, "hex"));
}

function savedAmount(order: SavedOrder) {
  const snapshot = order.billingSnapshot as { bill?: { payablePaise?: number } } | null;
  let value: number;
  try { value = paise(order.total); }
  catch { throw new GatewayError(409, "This order does not have a valid reviewed bill."); }
  if (!Number.isSafeInteger(value) || value < 0 || snapshot?.bill?.payablePaise !== value) {
    throw new GatewayError(409, "This order does not have a valid reviewed bill.");
  }
  return value;
}

function payable(order: SavedOrder) {
  if (order.status !== "pending" || order.paymentStatus !== "pending" ||
      !order.expiresAt || order.expiresAt.getTime() <= Date.now()) {
    throw new GatewayError(409, "This order can no longer start a payment. Check its status first.");
  }
}

function providerId(value: unknown) {
  if (typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value)) return value;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  throw new GatewayError(502, "The sandbox gateway returned an invalid identifier.");
}

function providerAmount(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 ||
      Math.abs(Math.round(value * 100) - value * 100) > 0.000001 || !Number.isSafeInteger(Math.round(value * 100))) {
    throw new GatewayError(409, "The provider returned an invalid payment amount.");
  }
  return Math.round(value * 100);
}

function assertProviderOrder(attempt: Attempt, value: any) {
  const providerOrderId = providerId(value?.cf_order_id);
  if (value?.order_id !== attempt.merchant_order_id || value.order_currency !== "INR" ||
      providerAmount(value.order_amount) !== Number(attempt.amount_paise) ||
      (attempt.provider_order_id && attempt.provider_order_id !== providerOrderId)) {
    throw new GatewayError(409, "The provider order does not match the saved bill.");
  }
  return providerOrderId;
}

async function findAttempt(orderId: string) {
  const result = await db.execute(sql`SELECT * FROM order_gateway_attempts WHERE order_id=${orderId}`);
  return result.rows[0] as unknown as Attempt | undefined;
}

import type {Runtime} from "../direct/store";
export async function startGatewaySession(order: SavedOrder, local?:Runtime) {
  const config = local ? await (await import("../direct/localVerification")).localOperation(local,order.id) : gatewayConfig();
  const amountPaise = savedAmount(order);
  if (order.paymentStatus === "paid" || order.paymentStatus === "confirmed") return { provider: config.mode, state: "confirmed" };
  payable(order);
  if(order.couponCode){
    const released=await db.execute(sql`SELECT 1 FROM coupon_usages WHERE order_id=${order.id} AND state='released'`);
    if(released.rows.length) throw new GatewayError(409,"This coupon reservation ended. Start a new checkout.");
  }
  if (amountPaise === 0) {
    const result = await recordVerifiedReceipt({provider:"zero_payable", transactionId:order.id, orderId:order.id,
      amountPaise, currency:"INR", settledAt:new Date()});
    return { provider: config.mode, state: result.outcome };
  }
  if (amountPaise < 100) throw new GatewayError(422, "Cashfree requires a payable amount of at least ₹1.");
  if (config.mode === "cashfree_sandbox" && await findAttempt(order.id)) {
    const checked = await reconcileGatewayOrder(order);
    if (!["created", "pending", "failed", "abandoned"].includes(checked.state)) {
      return { provider: config.mode, state: checked.state };
    }
  }
  const phone = order.phone.replace(/[\s()-]/g, "").replace(/^(?:\+91|91)(?=\d{10}$)/, "");
  if (!/^[6-9]\d{9}$/.test(phone)) throw new GatewayError(422, "The saved order does not have a valid Indian mobile number.");

  // Commit the merchant ID and idempotency key before the network call, including when it times out.
  const merchantId = "rh_" + order.id;
  await db.execute(sql`INSERT INTO order_gateway_attempts(order_id,provider,merchant_order_id,request_key,amount_paise,expires_at)
    VALUES (${order.id},${config.mode},${merchantId},${randomUUID()},${amountPaise},${order.expiresAt!.toISOString()}) ON CONFLICT DO NOTHING`);
  return db.transaction(async tx => {
    const [latest] = await tx.select().from(orders).where(eq(orders.id, order.id)).for("update");
    if (!latest) throw new GatewayError(404, "Order not found.");
    if (["paid", "confirmed"].includes(latest.paymentStatus)) return { provider: config.mode, state: "confirmed" };
    payable(latest);
    // Reconciliation can release a failed attempt between the preflight and this row lock.
    if(latest.couponCode && (await tx.execute(sql`SELECT 1 FROM coupon_usages WHERE order_id=${latest.id} AND state='released'`)).rows.length)
      throw new GatewayError(409,"This coupon reservation ended. Start a new checkout.");
    const { rows } = await tx.execute(sql`SELECT * FROM order_gateway_attempts WHERE order_id=${order.id} FOR UPDATE`);
    const attempt = rows[0] as unknown as Attempt;
    // Concurrent inserts can conflict on either unique key. Reuse only the locked attempt for this bill.
    if (!attempt || attempt.merchant_order_id !== merchantId || attempt.provider !== config.mode ||
        Number(attempt.amount_paise) !== amountPaise || amountPaise !== savedAmount(latest)) {
      throw new GatewayError(409, "This order already has an incompatible payment attempt.");
    }
    let session = attempt.payment_session_id;
    if (!session) {
      const result = await gatewayProvider(config).create({merchantId,requestKey:attempt.request_key,
        orderId:order.id, amountPaise, phone, expiresAt:new Date(attempt.expires_at)});
      const providerOrderId = assertProviderOrder(attempt, result);
      if (result.order_status !== "ACTIVE") throw new GatewayError(409, "Check the existing payment status before trying again.");
      session = result.payment_session_id;
      if (typeof session !== "string" || !/^[\x21-\x7e]{12,2048}$/.test(session)) {
        throw new GatewayError(502, "The sandbox gateway did not return a checkout session.");
      }
      await tx.execute(sql`UPDATE order_gateway_attempts SET provider_order_id=${providerOrderId}, payment_session_id=${session} WHERE order_id=${order.id}`);
    }
    return {provider:config.mode,state:"active",orderId:merchantId,paymentSessionId:session,amountPaise};
  });
}

async function settleSuccess(attempt: Attempt, payment: any, eventTime?: string) {
  if (payment?.payment_status !== "SUCCESS" || (payment.order_id && payment.order_id !== attempt.merchant_order_id) ||
      payment.payment_currency !== "INR" || providerAmount(payment.payment_amount) !== Number(attempt.amount_paise)) {
    throw new GatewayError(409, "The provider payment does not match the saved bill.");
  }
  const time = new Date(payment.payment_completion_time || payment.payment_time || eventTime || "");
  if (!Number.isFinite(time.getTime()) || time.getTime() > Date.now() + 300_000) {
    throw new GatewayError(409, "The provider payment time is invalid.");
  }
  return recordVerifiedReceipt({provider:attempt.provider, transactionId:providerId(payment.cf_payment_id),
    orderId:attempt.order_id, amountPaise:Number(attempt.amount_paise), currency:"INR", settledAt:time});
}

async function refundSummary(orderId: string, amountPaise: number) {
  const {rows:[row]} = await db.execute(sql`SELECT COALESCE(SUM(amount_paise) FILTER (WHERE state='success'),0) AS refunded,
    COALESCE(SUM(amount_paise) FILTER (WHERE state IN ('created','pending')),0) AS pending
    FROM order_gateway_refunds WHERE order_id=${orderId}`);
  const refundedPaise = Number(row.refunded);
  const refundPendingPaise = Number(row.pending);
  return { refundedPaise, refundPendingPaise, refundStatus: refundedPaise === amountPaise ? "refunded" :
    refundPendingPaise > 0 ? "refund_pending" : refundedPaise > 0 ? "partially_refunded" : undefined };
}

export async function reconcileGatewayOrder(order: SavedOrder, local?:Runtime) {
  const config = local ? await (await import("../direct/localVerification")).localOperation(local,order.id) : gatewayConfig();
  const attempt = await findAttempt(order.id);
  const receipt = await orderPaymentReply(order.id);
  const closed = ["cancelled","rejected"].includes(order.status) ? "cancelled" :
    order.status === "expired" || (order.expiresAt && order.expiresAt < new Date()) ? "expired" : undefined;
  if (!attempt) return { ...receipt, state: receipt?.success ? "confirmed" : closed || "created" };
  if (attempt.provider !== config.mode) throw new GatewayError(409, "This payment belongs to a different sandbox provider.");
  let state = closed || attempt.last_payment_state || (attempt.payment_session_id ? "pending" : "created");
  if (!receipt?.success && config.mode === "cashfree_sandbox") {
    const provider = gatewayProvider(config);
    let upstream;
    try { upstream = await provider.order(attempt.merchant_order_id); }
    catch (error) {
      if (error instanceof GatewayError && error.status === 404 && !attempt.payment_session_id) return { ...receipt, state };
      throw error;
    }
    assertProviderOrder(attempt, upstream);
    const payments = await provider.payments(attempt.merchant_order_id);
    if (!Array.isArray(payments) || payments.some(entry => !entry || typeof entry.payment_status !== "string")) {
      throw new GatewayError(502, "The sandbox gateway returned invalid payment details.");
    }
    // Process every success so duplicate external charges enter the existing receipt review queue.
    for (const payment of payments.filter(entry => entry.payment_status === "SUCCESS")) await settleSuccess(attempt, payment);
    if (closed) state = closed;
    else if (["EXPIRED","TERMINATED","TERMINATION_REQUESTED"].includes(upstream.order_status)) {
      state = upstream.order_status === "EXPIRED" ? "expired" : "cancelled";
    } else if (payments.some(entry => entry.payment_status === "PENDING") || upstream.order_status === "PAID") {
      state = "authorization_pending";
    } else if (payments.length && !payments.some(entry => ["PENDING","SUCCESS"].includes(entry.payment_status))) {
      state = payments.some(entry => entry.payment_status === "USER_DROPPED") ? "abandoned" : "failed";
    }
  }
  if(order.couponCode && ["failed","abandoned","expired","cancelled"].includes(state)){
    await db.execute(sql`UPDATE order_gateway_attempts SET last_payment_state=${state==="failed"?"failed":"abandoned"}
      WHERE order_id=${order.id} AND last_payment_state IS DISTINCT FROM ${state==="failed"?"failed":"abandoned"}`);
  }
  const verified = await orderPaymentReply(order.id);
  const refund = await refundSummary(order.id, Number(attempt.amount_paise));
  const outcome = verified?.outcome;
  return { ...verified, state: refund.refundStatus || (outcome && outcome !== "pending" ? outcome : state), ...refund };
}

export async function applyGatewayWebhook(config: ReturnType<typeof gatewayConfig>, event: any) {
  const data = event?.data;
  if (event?.type === "REFUND_STATUS_WEBHOOK") {
    if (data?.refund?.refund_id) await updateGatewayRefund(config.mode, data.refund);
    return;
  }
  const states: Record<string,string> = {
    PAYMENT_SUCCESS_WEBHOOK: "SUCCESS", PAYMENT_FAILED_WEBHOOK: "FAILED", PAYMENT_USER_DROPPED_WEBHOOK: "USER_DROPPED",
  };
  if (!Object.hasOwn(states, event?.type)) return;
  const merchantId = providerId(data?.order?.order_id);
  const result = await db.execute(sql`SELECT * FROM order_gateway_attempts WHERE merchant_order_id=${merchantId} AND provider=${config.mode}`);
  const attempt = result.rows[0] as unknown as Attempt | undefined;
  if (!attempt) return;
  if (data.order.order_currency !== "INR" || providerAmount(data.order.order_amount) !== Number(attempt.amount_paise) ||
      (data.order.cf_order_id != null && attempt.provider_order_id && providerId(data.order.cf_order_id) !== attempt.provider_order_id)) {
    throw new GatewayError(409, "The webhook order does not match the saved bill.");
  }
  if (data.payment?.payment_status !== states[event.type]) throw new GatewayError(409, "The webhook payment status is invalid.");
  if (event.type === "PAYMENT_SUCCESS_WEBHOOK") { await settleSuccess(attempt, data.payment, event.event_time); return; }
  if (data.payment.payment_currency !== "INR" || providerAmount(data.payment.payment_amount) !== Number(attempt.amount_paise) ||
      (data.payment.order_id && data.payment.order_id !== merchantId)) throw new GatewayError(409, "The webhook payment does not match the saved bill.");
  const eventTime = new Date(event.event_time || "");
  if (!Number.isFinite(eventTime.getTime()) || eventTime.getTime() > Date.now() + 300_000) throw new GatewayError(409, "Invalid webhook event time.");
  const state = event.type === "PAYMENT_FAILED_WEBHOOK" ? "failed" : "abandoned";
  await db.execute(sql`UPDATE order_gateway_attempts SET last_payment_state=${state}, last_event_at=${eventTime.toISOString()}
    WHERE order_id=${attempt.order_id} AND (last_event_at IS NULL OR last_event_at<${eventTime.toISOString()})`);
}

async function updateGatewayRefund(mode: Attempt["provider"], value: any) {
  const refundId = providerId(value?.refund_id);
  const {rows} = await db.execute(sql`SELECT r.*, a.merchant_order_id FROM order_gateway_refunds r
    JOIN order_gateway_attempts a ON a.order_id=r.order_id WHERE r.refund_id::text=${refundId} AND a.provider=${mode}`);
  const refund = rows[0] as unknown as (Refund & {merchant_order_id: string}) | undefined;
  if (!refund) return;
  if (value.order_id !== refund.merchant_order_id || value.refund_currency !== "INR" ||
      providerAmount(value.refund_amount) !== Number(refund.amount_paise)) throw new GatewayError(409, "The provider refund does not match.");
  const status = value.refund_status;
  const state = status === "SUCCESS" ? "success" : ["FAILED","CANCELLED","REJECTED"].includes(status) ? "failed" : "pending";
  const externalId = value.cf_refund_id == null ? null : providerId(value.cf_refund_id);
  await db.execute(sql`UPDATE order_gateway_refunds SET state=${state}, provider_refund_id=COALESCE(provider_refund_id,${externalId})
    WHERE refund_id=${refundId} AND (provider_refund_id IS NULL OR ${externalId}::text IS NULL OR provider_refund_id=${externalId})
      AND state NOT IN ('success','failed')`);
  if(state==="success") await import("../storage").then(({storage})=>storage.recheckInvalidatedRewards(refund.order_id))
    .catch(()=>console.warn("Refund reward reconciliation pending"));
}

export async function requestGatewayRefund(orderId: string, refundId: string, amountPaise: number, local?:Runtime) {
  const config = local ? await (await import("../direct/localVerification")).localOperation(local,orderId) : gatewayConfig();
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(refundId) || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new GatewayError(400, "Provide a refund request UUID and a positive whole-paise amount.");
  }
  const { attempt, prior } = await db.transaction(async tx => {
    const locked = await tx.execute(sql`SELECT * FROM order_gateway_attempts WHERE order_id=${orderId} FOR UPDATE`);
    const attempt = locked.rows[0] as unknown as Attempt | undefined;
    if (!attempt || attempt.provider !== config.mode) throw new GatewayError(404, "Sandbox payment not found.");
    const {rows:receipts} = await tx.execute(sql`SELECT amount_paise FROM payment_receipts WHERE order_id=${orderId}
      AND provider=${config.mode} AND outcome='confirmed' AND amount_paise=${Number(attempt.amount_paise)}`);
    if (!receipts.length) throw new GatewayError(409, "Only a verified sandbox payment can be refunded.");
    const {rows} = await tx.execute(sql`SELECT * FROM order_gateway_refunds WHERE refund_id=${refundId}`);
    const prior = rows[0] as unknown as Refund | undefined;
    if (prior && (prior.order_id !== orderId || Number(prior.amount_paise) !== amountPaise)) {
      throw new GatewayError(409, "This refund request belongs to a different payment or amount.");
    }
    if (!prior) {
      const {rows:[total]} = await tx.execute(sql`SELECT COALESCE(SUM(amount_paise),0) AS reserved FROM order_gateway_refunds
        WHERE order_id=${orderId} AND state<>'failed'`);
      if (Number(total.reserved) + amountPaise > Number(attempt.amount_paise)) throw new GatewayError(409, "Refund exceeds the remaining paid amount.");
      await tx.execute(sql`INSERT INTO order_gateway_refunds(refund_id,order_id,amount_paise) VALUES(${refundId},${orderId},${amountPaise})`);
    }
    return {attempt, prior};
  });
  if (!prior || ["created","pending"].includes(prior.state)) {
    const provider = gatewayProvider(config);
    const data = prior?.state === "pending"
      ? await provider.refundStatus(attempt.merchant_order_id, refundId)
      : await provider.refund({merchantId:attempt.merchant_order_id, refundId, requestKey:refundId, amountPaise});
    if (data) await updateGatewayRefund(config.mode, data);
  }
  return {refundId,...await refundSummary(orderId, Number(attempt.amount_paise))};
}
