import { hostedFeatures } from "../hostedQaPolicy";
import { createHmac, timingSafeEqual } from "node:crypto";

export const cashfreeVersion = "2026-01-01";
const sandboxBase = "https://sandbox.cashfree.com/pg";
const productionBase = "https://api.cashfree.com/pg";

export class GatewayError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

type GatewayConfig = {
  mode: "cashfree_sandbox" | "mock";
  secret: string;
  clientId?: string;
  returnOrigin?: string;
  notifyUrl?: string;
};

function httpsUrl(value: string | undefined, originOnly = false) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash &&
        (!originOnly || url.pathname === "/")) return originOnly ? url.origin : url.href;
  } catch { /* Configuration is validated by the caller. */ }
  throw new GatewayError(503, "The sandbox return or webhook address is invalid.");
}

// Deployment preflight only. Runtime gateway selection remains sandbox/mock.
export function cashfreeProductionProfile(env: NodeJS.ProcessEnv) {
  const invalid = () => new GatewayError(503, "Cashfree production profile is incomplete or isolated incorrectly.");
  if (env.NODE_ENV !== "production" || env.CASHFREE_ENV !== "production" ||
      env.ROTIHAI_ORDER_PAYMENT_PROVIDER !== "cashfree_production" ||
      env.ROTIHAI_LOCAL_QA_MODE || env.ROTIHAI_PAYMENT_TEST_DATABASE_URL ||
      env.CASHFREE_SANDBOX_CLIENT_ID || env.CASHFREE_SANDBOX_CLIENT_SECRET ||
      env.CASHFREE_SANDBOX_RETURN_ORIGIN || env.CASHFREE_SANDBOX_NOTIFY_URL ||
      env.ROTIHAI_MOCK_WEBHOOK_SECRET) throw invalid();
  const clientId = env.CASHFREE_PRODUCTION_CLIENT_ID?.trim();
  const secret = env.CASHFREE_PRODUCTION_CLIENT_SECRET?.trim();
  try {
    const database = new URL(env.DATABASE_URL ?? "");
    const returnOrigin = httpsUrl(env.CASHFREE_PRODUCTION_RETURN_ORIGIN, true);
    const notifyUrl = httpsUrl(env.CASHFREE_PRODUCTION_NOTIFY_URL);
    if (!clientId || !secret || !returnOrigin || !notifyUrl ||
        !["postgres:", "postgresql:"].includes(database.protocol) ||
        !database.hostname || !database.pathname.replace(/^\//, "") ||
        database.href !== new URL(env.ROTIHAI_PAYMENT_PRODUCTION_DATABASE_URL ?? "").href ||
        database.searchParams.getAll("sslmode").length !== 1 ||
        database.searchParams.get("sslmode") !== "verify-full") throw invalid();
    const remoteHost = (hostname: string) => {
      const host = hostname.toLowerCase().replace(/\.$/, "");
      return host.includes(".") && !host.endsWith(".localhost") && !host.endsWith(".local") &&
        !/^\d+(?:\.\d+){3}$/.test(host);
    };
    if (![database.hostname, new URL(returnOrigin).hostname, new URL(notifyUrl).hostname].every(remoteHost) ||
        new URL(notifyUrl).pathname !== "/api/payments/gateway/production/webhook") throw invalid();
    return { mode: "cashfree_production" as const, baseUrl: productionBase, clientId, secret, returnOrigin, notifyUrl };
  } catch {
    throw invalid();
  }
}

export function gatewayConfiguration(env: NodeJS.ProcessEnv = process.env): GatewayConfig | null {
  const mode = env.ROTIHAI_ORDER_PAYMENT_PROVIDER;
  if (!mode || mode === "manual") return null;
  const hostedSandbox = mode === "cashfree_sandbox" && hostedFeatures(env);
  if (Object.hasOwn(env, "ROTIHAI_HOSTED_QA") && !hostedSandbox) throw new GatewayError(503, "External payment execution is disabled in hosted QA.");
  if (mode === "cashfree_production") throw new GatewayError(503, "Cashfree production execution is disabled in this release.");
  const unavailable = () => new GatewayError(503, "Sandbox payments are unavailable in this environment.");
  if ((mode !== "cashfree_sandbox" && mode !== "mock") ||
      (!hostedSandbox && !["development", "test"].includes(env.NODE_ENV ?? ""))) throw unavailable();
  if (env.CASHFREE_PRODUCTION_CLIENT_ID || env.CASHFREE_PRODUCTION_CLIENT_SECRET ||
      env.CASHFREE_PRODUCTION_RETURN_ORIGIN || env.CASHFREE_PRODUCTION_NOTIFY_URL ||
      env.ROTIHAI_PAYMENT_PRODUCTION_DATABASE_URL || env.CASHFREE_ENV === "production") throw unavailable();
  if (!hostedSandbox) try {
    const db = new URL(env.DATABASE_URL ?? "");
    if (!["postgresql:", "postgres:"].includes(db.protocol) ||
        !["127.0.0.1", "localhost", "[::1]"].includes(db.hostname) ||
        !db.port || db.port === "5432" || env.ROTIHAI_PAYMENT_TEST_DATABASE_URL !== env.DATABASE_URL) throw unavailable();
  } catch { throw unavailable(); }
  if (mode === "mock") {
    const secret = env.ROTIHAI_MOCK_WEBHOOK_SECRET;
    if (env.NODE_ENV !== "test" || !secret || secret.length < 32) throw unavailable();
    return { mode, secret };
  }
  const clientId = env.CASHFREE_SANDBOX_CLIENT_ID;
  const secret = env.CASHFREE_SANDBOX_CLIENT_SECRET;
  const returnOrigin = httpsUrl(env.CASHFREE_SANDBOX_RETURN_ORIGIN, true);
  const notifyUrl = httpsUrl(env.CASHFREE_SANDBOX_NOTIFY_URL);
  if (env.CASHFREE_ENV !== "sandbox" || !clientId?.trim() || !secret?.trim() || !returnOrigin ||
      (notifyUrl && new URL(notifyUrl).pathname !== "/api/payments/gateway/webhook")) throw unavailable();
  return { mode, secret, clientId, returnOrigin, notifyUrl };
}

export function publicGatewayMode() {
  try { return gatewayConfiguration()?.mode; }
  catch { return "unavailable"; }
}

export function verifyGatewaySignature(raw: Buffer, timestamp: string, signature: string, secret: string, now = Date.now()) {
  if (!/^\d{13}$/.test(timestamp) || Number(timestamp) > now + 300_000 || !/^[A-Za-z0-9+/]{43}=$/.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(timestamp).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "base64"));
}

export type GatewayOrderInput = {
  merchantId: string; requestKey: string; orderId: string; amountPaise: number; phone: string; expiresAt: Date;
};
export type GatewayRefundInput = { merchantId: string; refundId: string; requestKey: string; amountPaise: number };

export function gatewayProvider(config: GatewayConfig, transport: typeof fetch = fetch) {
  async function request(path: string, method = "GET", body?: unknown, idempotencyKey?: string): Promise<any> {
    let response: Response;
    try {
      response = await transport(sandboxBase + path, {
        method, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
        headers: { "Content-Type": "application/json", "x-api-version": cashfreeVersion,
          "x-client-id": config.clientId!, "x-client-secret": config.secret,
          ...(idempotencyKey ? { "x-idempotency-key": idempotencyKey } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch { throw new GatewayError(503, "The sandbox gateway did not respond. Retry with the same order."); }
    if (!response.ok) throw new GatewayError([404, 409].includes(response.status) ? response.status : 503, "The sandbox gateway could not complete this request.");
    try { return await response.json(); }
    catch { throw new GatewayError(503, "The sandbox gateway returned an invalid response."); }
  }
  const orderPath = (id: string) => "/orders/" + encodeURIComponent(id);
  return {
    async create(input: GatewayOrderInput) {
      const { merchantId, requestKey, orderId, amountPaise, phone, expiresAt } = input;
      if (config.mode === "mock") return { order_id: merchantId, cf_order_id: "mock_" + merchantId,
        order_currency: "INR", order_amount: amountPaise / 100, order_status: "ACTIVE",
        payment_session_id: "mock_session_" + merchantId, order_expiry_time: expiresAt.toISOString() };
      const order_meta = { return_url: new URL("/track/" + encodeURIComponent(orderId) + "?cashfree=1", config.returnOrigin).href,
        ...(config.notifyUrl ? { notify_url: config.notifyUrl } : {}) };
      try {
        return await request("/orders", "POST", { order_id: merchantId, order_currency: "INR",
          order_amount: amountPaise / 100, order_expiry_time: expiresAt.toISOString(),
          customer_details: { customer_id: merchantId, customer_phone: phone }, order_meta }, requestKey);
      } catch (error) {
        if (error instanceof GatewayError && error.status === 409) return request(orderPath(merchantId));
        throw error;
      }
    },
    async order(id: string) { return config.mode === "mock" ? null : request(orderPath(id)); },
    async payments(id: string) { return config.mode === "mock" ? [] : request(orderPath(id) + "/payments"); },
    async refund(input: GatewayRefundInput) {
      if (config.mode === "mock") return { refund_id: input.refundId, order_id: input.merchantId,
        refund_amount: input.amountPaise / 100, refund_currency: "INR", refund_status: "PENDING" };
      return request(orderPath(input.merchantId) + "/refunds", "POST",
        { refund_id: input.refundId, refund_amount: input.amountPaise / 100 }, input.requestKey);
    },
    async refundStatus(merchantId: string, refundId: string) {
      return config.mode === "mock" ? null : request(orderPath(merchantId) + "/refunds/" + encodeURIComponent(refundId));
    },
  };
}
