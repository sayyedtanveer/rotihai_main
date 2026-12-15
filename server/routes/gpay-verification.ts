import { qaGpaySimulator } from "../hostedQaPolicy";
/**
 * Google Pay Payment Verification API Routes
 * Handles payment verification, manual checks, and recovery flows
 */

import { requireAdmin, requireAdminOrManager } from "../adminAuth";
import { orderPaymentReply, paymentReply, recordVerifiedReceipt } from "../services/paymentReceipts";
import { Router, type Request, type Response } from "express";
import { db } from "../../shared/db";
import { orders } from "../../shared/schema";
import { eq } from "drizzle-orm";
import { gpayVerificationService } from "../services/gpayVerificationService";

const router = Router();

/**
 * POST /api/payments/verify-gpay
 * Manual verification endpoint for users to verify their payment
 * 
 * Used when:
 * - User paid but app crashed
 * - User wants to manually verify payment
 * - Auto-polling hasn't detected payment yet
 */
async function verify(req: Request, res: Response) {
  if (Object.hasOwn(process.env, "ROTIHAI_HOSTED_QA") && !qaGpaySimulator()) return res.status(503).json({ message: "Payment verification is disabled in hosted QA." });
  const orderId = req.params.orderId || req.body?.orderId;
  if (typeof orderId !== "string") return res.status(400).json({message:"Order ID required"});
  try {
    const order = await db.query.orders.findFirst({where:eq(orders.id,orderId)});
    if (!order) return res.sendStatus(404);
    const result = await gpayVerificationService.verifyPaymentForUser(orderId, order.expectedPayerPhone || order.phone, Number(order.total));
    if (result.verified && result.transactionId && result.verificationTime && result.paymentAmount != null) {
      const reply = await recordVerifiedReceipt({provider:"development_simulator", transactionId:result.transactionId,
        orderId, amountPaise:Math.round(result.paymentAmount*100), currency:"INR", settledAt:result.verificationTime});
      return res.json(reply);
    }
    if (["reference_mismatch","phone_mismatch","amount_mismatch"].includes(result.reason || "")) return res.json(paymentReply("suspicious"));
    return res.json(await orderPaymentReply(orderId));
  } catch {
    return res.status(503).json(paymentReply("pending"));
  }
}
router.post("/verify-gpay", verify);
router.post("/retry-verification/:orderId", verify);
export async function paymentStatus(req: Request, res: Response) {
  try {
    const reply = await orderPaymentReply(req.params.orderId || req.params.id);
    if (!reply) return res.sendStatus(404);
    return res.json({...reply, verified:reply.success});
  } catch {
    return res.status(503).json(paymentReply("pending"));
  }
}
router.get("/verification-status/:orderId", paymentStatus);

/**
 * POST /api/payments/simulate-gpay-payment
 * Development or verified manual QA only: Simulate a Google Pay payment for testing
 * 
 * This endpoint should be disabled in production
 */
router.post("/simulate-gpay-payment", requireAdminOrManager(), async (req, res) => {
  // Keep simulation separate from hosted gateway orders.
  if (!qaGpaySimulator() && (Object.hasOwn(process.env, "ROTIHAI_HOSTED_QA") || process.env.NODE_ENV !== "development")) {
    return res.status(403).json({
      error: "forbidden",
      message: "This endpoint is only available in development or the QA simulator",
    });
  }

  try {
    const { orderId, senderPhone, amount, reference } = req.body;

    if (typeof orderId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId) || typeof senderPhone !== "string" || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      return res.status(400).json({
        error: "missing_fields",
        message: "orderId, senderPhone, and amount required",
      });
    }

    if (qaGpaySimulator()) {
      const order = await db.query.orders.findFirst({where:eq(orders.id,orderId)});
      if (!order || order.paymentSource !== "google-pay" || order.paymentStatus !== "pending") {
        return res.status(409).json({message:"Select a pending manual QA order."});
      }
    }
    // Store simulated payment
    if (!(global as any).simulatedGPayPayments) {
      (global as any).simulatedGPayPayments = Object.create(null);
    }

    (global as any).simulatedGPayPayments[orderId] = {
      orderId,
      transactionId: `GPY-SIM-${Date.now()}`,
      senderPhone,
      amount: Number(amount),
      reference: reference || `Order#${orderId}`,
      timestamp: new Date(),
    };


    return res.json({
      success: true,
      message: "Payment simulated successfully",
      orderId,
      transactionId: (global as any).simulatedGPayPayments[orderId].transactionId,
      note: "Run verification to confirm this payment",
    });
  } catch (error) {
    console.error("[GPAY-SIMULATE] Error:", error);
    return res.status(500).json({
      error: "simulation_error",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

/**
 * GET /api/payments/verification-logs/:orderId
 * Get all verification attempts for an order (admin/debug only)
 */
router.get("/verification-logs/:orderId", requireAdmin(), async (req, res) => {
  try {
    const { orderId } = req.params;

    // Get all verification logs
    const logs = await db.query.paymentVerificationLog.findMany({
      where: (pvl: any, { eq: eqOp }: any) => eqOp(pvl.orderId, orderId),
    }) as any[];

    return res.json({
      orderId,
      totalAttempts: logs.length,
      logs: logs.sort(
        (a, b) =>
          new Date(b.checkedAt).getTime() - new Date(a.checkedAt).getTime()
      ),
    });
  } catch (error) {
    console.error("[GPAY-API] Error:", error);
    return res.status(500).json({
      error: "logs_error",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

export default router;
