import { Router, type Request, type Response } from "express";
import { requireAdminOrManager } from "../adminAuth";
import { storage } from "../storage";
import { GatewayError, verifyGatewaySignature } from "../services/gatewayProvider";
import { applyGatewayWebhook, canUseOrderGateway, gatewayConfig, reconcileGatewayOrder, requestGatewayRefund, startGatewaySession } from "../services/orderGateway";

const router = Router();

function failure(res: Response, error: unknown) {
  if (error instanceof GatewayError) return res.status(error.status).json({message:error.message});
  return res.status(503).json({message:"Sandbox payment status is unavailable. Check the existing order before retrying."});
}

async function ownedOrder(req: Request) {
  gatewayConfig();
  const order = typeof req.params.orderId === "string" ? await storage.getOrderById(req.params.orderId) : undefined;
  if (!order || !canUseOrderGateway(order, req.headers.authorization, req.get("X-RotiHai-Payment-Proof"))) {
    throw new GatewayError(404, "Payment order is unavailable.");
  }
  return order;
}

router.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
router.post("/orders/:orderId/session", async (req, res) => {
  try { return res.json(await startGatewaySession(await ownedOrder(req))); }
  catch (error) { return failure(res,error); }
});
router.post("/orders/:orderId/reconcile", async (req, res) => {
  try { return res.json(await reconcileGatewayOrder(await ownedOrder(req))); }
  catch (error) { return failure(res,error); }
});
router.post("/orders/:orderId/refunds", requireAdminOrManager(), async (req, res) => {
  try { return res.json(await requestGatewayRefund(String(req.params.orderId), req.body?.refundId, req.body?.amountPaise)); }
  catch (error) { return failure(res,error); }
});
router.post("/webhook", async (req, res) => {
  try {
    const config = gatewayConfig();
    const raw = (req as Request & { rawBody?: unknown }).rawBody;
    if (!Buffer.isBuffer(raw) || !verifyGatewaySignature(raw, req.get("x-webhook-timestamp") ?? "",
      req.get("x-webhook-signature") ?? "", config.secret)) return res.status(401).json({message:"Invalid webhook signature."});
    await applyGatewayWebhook(config, req.body);
    return res.sendStatus(200);
  } catch (error) { return failure(res,error); }
});

export default router;
