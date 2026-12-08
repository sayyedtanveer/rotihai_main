import { sql } from "drizzle-orm";
import { db } from "../../shared/db";
import { storage } from "../storage";

export const paymentMessages = {
  confirmed: "Payment confirmed.",
  pending: "Payment verification is pending. If you have paid, please do not pay again.",
  review_required: "Payment received. Your order requires review. Please do not pay again.",
  suspicious: "Payment details need review. Please contact support before making another payment.",
  failed: "Payment verification failed.",
} as const;
type Outcome = keyof typeof paymentMessages;
export function paymentReply(outcome: Outcome) {
  return { outcome, success: outcome === "confirmed", message: paymentMessages[outcome] };
}

type Receipt = { provider: string; transactionId: string; orderId: string; amountPaise: number; currency: string; settledAt: Date; verifiedBy?: string };

// Only a server-side verifier may construct a receipt. Commit evidence before attempting fulfillment.
export async function recordVerifiedReceipt(r: Receipt) {
  await db.execute(sql`INSERT INTO payment_receipts(provider,transaction_id,order_id,amount_paise,currency,settled_at,verified_by)
    VALUES (${r.provider},${r.transactionId},${r.orderId},${r.amountPaise},${r.currency},${r.settledAt.toISOString()},${r.verifiedBy ?? null})
    ON CONFLICT (provider,transaction_id) DO NOTHING`);
  const reply = await db.transaction(async tx => {
    const [receipt] = (await tx.execute(sql`SELECT * FROM payment_receipts WHERE provider=${r.provider}
      AND transaction_id=${r.transactionId} FOR UPDATE`)).rows;
    if (receipt.order_id !== r.orderId || Number(receipt.amount_paise) !== r.amountPaise || receipt.currency !== r.currency)
      return paymentReply("suspicious");
    if (receipt.outcome !== "received") return paymentReply(receipt.outcome as Outcome);
    // Order deadlines are stored as UTC timestamps. Compare with the recorded
    // provider instant in PostgreSQL so the Node process timezone cannot shift the deadline.
    const [order] = (await tx.execute(sql`SELECT total,user_id,wallet_amount_used,billing_snapshot,payment_status,status,
      (expires_at AT TIME ZONE 'UTC') < ${String(receipt.settled_at)}::timestamptz AS paid_after_expiry
      FROM orders WHERE id=${r.orderId} FOR UPDATE`)).rows;
    let outcome: Outcome = "confirmed";
    let reason: string | null = null;
    const priorOrder = await tx.execute(sql`SELECT id FROM orders WHERE gpay_transaction_id=${r.transactionId} AND id<>${r.orderId} LIMIT 1`);
    if (priorOrder.rows.length) {
      outcome = "suspicious";
      reason = "reference_already_used";
    } else if (r.currency !== "INR" || Math.round(Number(order.total)*100) !== r.amountPaise) {
      outcome = "suspicious";
      reason = "amount_or_currency_mismatch";
    } else if (["paid","confirmed"].includes(String(order.payment_status)) || ["expired","cancelled","rejected"].includes(String(order.status))) {
      outcome = "review_required";
      reason = "order_already_paid_or_closed";
    } else if (["cashfree_sandbox","mock"].includes(r.provider) && order.paid_after_expiry === true) {
      outcome = "review_required";
      reason = "payment_after_order_expiry";
    } else {
      try {
        await tx.transaction(async savepoint => {
          if (!order.user_id && !Number(order.wallet_amount_used) && !(order.billing_snapshot as any)?.bill?.bonusCreditPaise) {
            await savepoint.execute(sql`UPDATE orders SET payment_status='paid' WHERE id=${r.orderId}`);
          } else {
            await storage.confirmPaymentAndDeductWallet(r.orderId, undefined, undefined, savepoint);
          }
          await savepoint.execute(sql`UPDATE orders SET gpay_transaction_id=${r.transactionId}, payment_verified_by=${r.provider}
            WHERE id=${r.orderId}`);
        });
      } catch (error) {
        // A rejected settlement rolls back wallet and order changes to the savepoint.
        // The previously committed receipt can be retried if the outer commit also fails.
        outcome = "review_required";
        const dbError = error as {constraint?:string;cause?:{constraint?:string}};
        reason = (dbError.cause?.constraint ?? dbError.constraint) === "released_offer_payment"
          ? "promotion_reservation_released" : "order_confirmation_requires_review";
      }
    }
    await tx.execute(sql`UPDATE payment_receipts SET outcome=${outcome},reason=${reason},resolved_at=now()
      WHERE provider=${r.provider} AND transaction_id=${r.transactionId}`);
    return paymentReply(outcome);
  });
  if (reply.success) {
    try {
      await storage.completeReferralOnFirstOrder(null, r.orderId);
    } catch {
      console.error("Could not reconcile referral after verified settlement.");
    }
  }
  return reply;
}

// Resume evidence committed before a worker crash. Concurrent workers serialize on the receipt.
export async function resumeRecordedPayments() {
  const {rows} = await db.execute(sql`SELECT * FROM payment_receipts WHERE outcome='received'
    ORDER BY recorded_at LIMIT 50`);
  for (const row of rows) {
    await recordVerifiedReceipt({provider:String(row.provider), transactionId:String(row.transaction_id),
      orderId:String(row.order_id), amountPaise:Number(row.amount_paise), currency:String(row.currency),
      settledAt:new Date(String(row.settled_at))});
  }
}

export async function orderPaymentReply(orderId: string) {
  const [row] = (await db.execute(sql`SELECT o.payment_status,
    (SELECT outcome FROM payment_receipts WHERE order_id=o.id
      ORDER BY CASE outcome WHEN 'review_required' THEN 0 WHEN 'suspicious' THEN 1 WHEN 'confirmed' THEN 2 ELSE 3 END LIMIT 1) AS outcome
    FROM orders o WHERE o.id=${orderId}`)).rows;
  if (!row) return null;
  if (row.outcome === "received") return paymentReply("review_required");
  if (row.outcome) return paymentReply(row.outcome as Outcome);
  return paymentReply(["paid","confirmed"].includes(String(row.payment_status)) ? "confirmed" : row.payment_status === "failed" ? "failed" : "pending");
}
