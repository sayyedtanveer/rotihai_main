import assert from "node:assert/strict";
import { createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import express from "express";
import { sql } from "drizzle-orm";
import { cashfreeProductionProfile, cashfreeVersion, gatewayConfiguration, gatewayProvider, verifyGatewaySignature } from "../server/services/gatewayProvider";

const fixture = "postgresql://fixture@127.0.0.1:55497/postgres";
const secret = randomBytes(32).toString("hex");
const sandbox = {
  NODE_ENV: "test", DATABASE_URL: fixture, ROTIHAI_PAYMENT_TEST_DATABASE_URL: fixture,
  ROTIHAI_ORDER_PAYMENT_PROVIDER: "cashfree_sandbox", CASHFREE_ENV: "sandbox",
  CASHFREE_SANDBOX_CLIENT_ID: "fixture-client", CASHFREE_SANDBOX_CLIENT_SECRET: secret,
  CASHFREE_SANDBOX_RETURN_ORIGIN: "https://checkout.example.invalid",
};

test("gateway is opt-in, with no production or default database support", () => {
  assert.equal(gatewayConfiguration({}), null);
  assert.equal(gatewayConfiguration(sandbox)?.mode, "cashfree_sandbox");
  for (const overrides of [
    { NODE_ENV: "production" }, { CASHFREE_ENV: "production" }, { CASHFREE_SANDBOX_CLIENT_SECRET: "" },
    { CASHFREE_PRODUCTION_CLIENT_SECRET: "mixed-profile-fixture" },
    { ROTIHAI_PAYMENT_PRODUCTION_DATABASE_URL: fixture },
    { CASHFREE_SANDBOX_RETURN_ORIGIN: "http://localhost:5174" },
    { DATABASE_URL: "postgresql://fixture@localhost:5432/postgres" },
    { ROTIHAI_PAYMENT_TEST_DATABASE_URL: "postgresql://other@localhost:55497/postgres" },
    { ROTIHAI_ORDER_PAYMENT_PROVIDER: "mock", NODE_ENV: "development" },
  ]) assert.throws(() => gatewayConfiguration({ ...sandbox, ...overrides }));
});

test("production profile is isolated and valid credentials cannot activate runtime", () => {
  const database = "postgresql://gateway@db.example.invalid/payments?sslmode=verify-full";
  const production = {
    NODE_ENV: "production", CASHFREE_ENV: "production", ROTIHAI_ORDER_PAYMENT_PROVIDER: "cashfree_production",
    DATABASE_URL: database, ROTIHAI_PAYMENT_PRODUCTION_DATABASE_URL: database,
    CASHFREE_PRODUCTION_CLIENT_ID: "fixture-live-id", CASHFREE_PRODUCTION_CLIENT_SECRET: secret,
    CASHFREE_PRODUCTION_RETURN_ORIGIN: "https://checkout.example.invalid",
    CASHFREE_PRODUCTION_NOTIFY_URL: "https://api.example.invalid/api/payments/gateway/production/webhook",
  };
  assert.equal(cashfreeProductionProfile(production).baseUrl, "https://api.cashfree.com/pg");
  assert.throws(() => gatewayConfiguration(production), /disabled/);
  for (const override of [
    { NODE_ENV: "test" }, { CASHFREE_SANDBOX_CLIENT_ID: "fixture" },
    { CASHFREE_SANDBOX_CLIENT_SECRET: secret }, { CASHFREE_PRODUCTION_CLIENT_SECRET: "" },
    { ROTIHAI_PAYMENT_TEST_DATABASE_URL: fixture }, { DATABASE_URL: fixture },
    { CASHFREE_PRODUCTION_RETURN_ORIGIN: "https://127.0.0.1/" },
    { CASHFREE_PRODUCTION_NOTIFY_URL: "https://api.example.invalid/api/payments/gateway/webhook" },
  ]) assert.throws(() => cashfreeProductionProfile({ ...production, ...override }), /profile/);
});

test("sandbox REST uses persisted idempotency, exact paise and retries after duplicate Create Order", async () => {
  const merchantId = "rh_" + randomUUID();
  const orderId = randomUUID();
  const requestKey = randomUUID();
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const replies = [new Response(null, { status: 409 }), Response.json({ order_id: merchantId }),
    Response.json([]), Response.json({ refund_status: "PENDING" }), Response.json({ refund_status: "SUCCESS" })];
  const provider = gatewayProvider(gatewayConfiguration(sandbox)!, async (url, init) => {
    calls.push({ url: String(url), init });
    const response = replies.shift();
    assert.ok(response);
    return response;
  });
  assert.equal((await provider.create({ merchantId, orderId, requestKey, amountPaise: 4201,
    phone: "9000000711", expiresAt: new Date(Date.now() + 60000) })).order_id, merchantId);
  assert.deepEqual(await provider.payments(merchantId), []);
  assert.equal((await provider.refund({ merchantId, requestKey, refundId: requestKey, amountPaise: 1001 })).refund_status, "PENDING");
  assert.equal((await provider.refundStatus(merchantId, requestKey)).refund_status, "SUCCESS");
  assert.ok(calls.every(call => call.url.startsWith("https://sandbox.cashfree.com/pg/orders") && call.init?.redirect === "error"));
  assert.equal(new Headers(calls[0].init?.headers).get("x-api-version"), cashfreeVersion);
  assert.equal(new Headers(calls[0].init?.headers).get("x-idempotency-key"), requestKey);
  const order = JSON.parse(String(calls[0].init?.body));
  assert.equal(order.order_amount, 42.01);
  assert.match(order.order_meta.return_url, new RegExp(orderId));
  assert.equal(JSON.parse(String(calls[3].init?.body)).refund_amount, 10.01);
});

test("authenticates exact webhook bytes and rejects missing or future signatures", () => {
  const raw = Buffer.from('{ "value":1.00 }');
  const timestamp = String(Date.now());
  const sign = createHmac("sha256", secret).update(timestamp).update(raw).digest("base64");
  assert.ok(verifyGatewaySignature(raw, timestamp, sign, secret));
  assert.ok(!verifyGatewaySignature(Buffer.from('{"value":1}'), timestamp, sign, secret));
  assert.ok(!verifyGatewaySignature(raw, timestamp, "", secret));
  const future = String(Date.now() + 3600000);
  assert.ok(!verifyGatewaySignature(raw, future, createHmac("sha256", secret).update(future).update(raw).digest("base64"), secret));
});

test("provider timeout, 4xx, 5xx and invalid JSON fail closed", async () => {
  const config = gatewayConfiguration(sandbox)!;
  const merchantId = "rh_" + randomUUID();
  for (const transport of [
    async () => { throw new DOMException("Timed out", "TimeoutError"); },
    async () => new Response(null, { status: 400 }),
    async () => new Response(null, { status: 503 }),
    async () => new Response("unexpected response", { status: 200 }),
  ]) {
    await assert.rejects(gatewayProvider(config, transport).order(merchantId), { status: 503 });
  }
});

test("Web guest and verified Mobile share order, receipt and refund gates", { skip: process.env.ROTIHAI_RUN_PAYMENT_FIXTURE !== "1" }, async () => {
  assert.equal(process.env.DATABASE_URL, fixture);
  assert.equal(process.env.ROTIHAI_PAYMENT_TEST_DATABASE_URL, fixture);
  process.env.NODE_ENV = "test";
  process.env.ROTIHAI_ORDER_PAYMENT_PROVIDER = "mock";
  process.env.ROTIHAI_MOCK_WEBHOOK_SECRET = secret;
  process.env.CUSTOMER_OTP_PROVIDER = "mock";
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  const phone = "9008" + randomInt(100000, 990000);
  process.env.CUSTOMER_OTP_MOCK_PHONES = phone;
  process.env.CUSTOMER_OTP_MOCK_CODE = "735902";
  for (const key of Object.keys(process.env)) if (/^(RESEND|TWILIO|WHATSAPP|TWO_FACTOR|CASHFREE)/.test(key)) delete process.env[key];

  const [{ db, pool }, { registerRoutes }, { storage }, { adminUsers }, { generateAccessToken }] = await Promise.all([
    import("../shared/db"), import("../server/routes"), import("../server/storage"), import("../shared/schema"), import("../server/adminAuth"),
  ]);
  const app = express();
  const webBuild = process.env.ROTIHAI_PAYMENT_WEB_BUILD;
  if (webBuild) {
    const root = path.resolve(webBuild);
    app.use(express.static(root));
    app.get("/track/:id", (_req, res) => res.sendFile(path.join(root, "index.html")));
  }
  app.use(express.json({ verify(req, _res, raw) { Object.assign(req, { rawBody: raw }); } }));
  const server = await registerRoutes(app);
  try {
    await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = "http://127.0.0.1:" + address.port;
    async function post(path: string, body: unknown, status = 200, headers: Record<string, string> = {}) {
      const reply = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body) });
      const bodyText = await reply.text();
      assert.equal(reply.status, status, path + " " + (reply.ok ? "" : bodyText));
      return reply.headers.get("content-type")?.includes("json") ? JSON.parse(bodyText) : undefined;
    }
    const chef = await storage.getChefById("chef-roti-2");
    assert.ok(chef);
    const orderInput = { chefId: chef.id, items: [{ id: "e2177844-df45-47f7-a136-5632d9a1fdb8", quantity: 1 }],
      customerLatitude: chef.latitude + 0.005, customerLongitude: chef.longitude, addressPincode: "400070",
      address: "12 Test Street, Kurla West, Mumbai, 400070", addressBuilding: "12", addressStreet: "Test Street",
      addressArea: "Kurla West", addressCity: "Mumbai", customerName: "Sandbox buyer" };
    const sent = await post("/api/user/otp/send", { phone });
    const mobile = await post("/api/user/otp/verify", { phone, code: "735902", challengeId: sent.challengeId });
    const mobileAuth = { Authorization: "Bearer " + mobile.accessToken };
    const guestQuote = await post("/api/checkout/quote", orderInput);
    const mobileQuote = await post("/api/checkout/quote", orderInput, 200, mobileAuth);
    assert.equal(typeof guestQuote.paymentAccessToken, "string");
    assert.equal(mobileQuote.paymentAccessToken, undefined);
    assert.deepEqual(guestQuote.bill, mobileQuote.bill);
    await db.execute(sql`UPDATE users SET wallet_balance=30 WHERE id=${mobile.user.id}`);
    const walletQuote = await post("/api/checkout/quote", { ...orderInput, useWallet: true }, 200, mobileAuth);
    assert.ok(walletQuote.bill.walletCreditPaise > 0);
    assert.equal(walletQuote.bill.payablePaise, mobileQuote.bill.payablePaise - walletQuote.bill.walletCreditPaise);
    const guest = await post("/api/orders", { ...orderInput, phone: "9009" + randomInt(100000, 990000),
      quoteId: guestQuote.quoteId, idempotencyKey: randomUUID() }, 201);
    const native = await post("/api/orders", { ...orderInput, useWallet: true, phone, quoteId: walletQuote.quoteId, idempotencyKey: randomUUID() }, 201, mobileAuth);
    const guestProof = { "X-RotiHai-Payment-Proof": guestQuote.paymentAccessToken };
    const gateway = (order: { id: string }, action: string) => "/api/payments/gateway/orders/" + order.id + "/" + action;
    await post(gateway({ id: randomUUID() }, "session"), {}, 404, guestProof);
    await post(gateway(guest, "session"), {}, 404);
    await post(gateway(guest, "session"), {}, 404, { "X-RotiHai-Payment-Proof": randomUUID() + randomUUID() });
    await post(gateway(native, "session"), {}, 404, guestProof);
    await post(gateway(native, "refunds"), {}, 401);
    for (const [order, auth] of [[guest, guestProof], [native, mobileAuth]] as const) {
      assert.equal((await post(gateway(order, "reconcile"), {}, 200, auth)).state, "created");
      const [started, duplicate] = await Promise.all([post(gateway(order, "session"), { amountPaise: 1 }, 200, auth),
        post(gateway(order, "session"), {}, 200, auth)]);
      assert.deepEqual(started, duplicate);
      const attempts = await db.execute(sql`SELECT merchant_order_id, amount_paise FROM order_gateway_attempts
        WHERE order_id = ${order.id} OR merchant_order_id = ${"rh_" + order.id}`);
      assert.equal(attempts.rows.length, 1);
      assert.equal(attempts.rows[0].merchant_order_id, "rh_" + order.id);
      assert.equal(Number(attempts.rows[0].amount_paise), started.amountPaise);
      assert.equal(started.amountPaise, order === guest ? guestQuote.bill.payablePaise : walletQuote.bill.payablePaise);
      assert.equal(started.amountPaise, Math.round(Number(order.total) * 100));
      assert.equal((await post(gateway(order, "reconcile"), {}, 200, auth)).state, "pending");
      const amount = started.amountPaise / 100;
      const eventTime = new Date().toISOString();
      const transactionId = randomUUID();
      const event = (suffix: string, status: string, paymentAmount = amount, currency = "INR") => ({
        type: "PAYMENT_" + suffix + "_WEBHOOK", event_time: eventTime, data: {
          order: { order_id: started.orderId, order_amount: amount, order_currency: "INR" },
          payment: { payment_status: status, payment_currency: currency, payment_amount: paymentAmount,
            cf_payment_id: transactionId, payment_time: eventTime },
        },
      });
      const webhook = async (body: unknown, status = 200, valid = true) => {
        const raw = JSON.stringify(body);
        const timestamp = String(Date.now());
        const signature = createHmac("sha256", secret).update(timestamp).update(valid ? raw : raw + " ").digest("base64");
        await post("/api/payments/gateway/webhook", raw, status,
          { "x-webhook-timestamp": timestamp, "x-webhook-signature": signature });
      };
      await webhook(event("SUCCESS", "SUCCESS"), 401, false);
      await post("/api/payments/gateway/webhook", event("SUCCESS", "SUCCESS"), 401);
      await webhook(event("SUCCESS", "SUCCESS", amount - 1), 409);
      await webhook(event("SUCCESS", "SUCCESS", amount, "USD"), 409);
      await webhook(event("SUCCESS", "FAILED"), 409);
      const unrelated = event("SUCCESS", "SUCCESS");
      unrelated.data.order.order_id = "rh_" + randomUUID();
      await webhook(unrelated);
      await webhook(event("USER_DROPPED", "USER_DROPPED"));
      assert.equal((await post(gateway(order, "reconcile"), {}, 200, auth)).state, "abandoned");
      const [early] = (await db.execute(sql`SELECT payment_status FROM orders WHERE id=${order.id}`)).rows;
      assert.equal(early.payment_status, "pending");
      const settle = () => Promise.all([webhook(event("SUCCESS", "SUCCESS")), webhook(event("SUCCESS", "SUCCESS"))]);
      if (webBuild && order === guest) {
        const requireMobile = createRequire(path.resolve("../rotihai-user/package.json"));
        const { chromium } = requireMobile("@playwright/test") as typeof import("@playwright/test");
        const browser = await chromium.launch({ channel: "chrome", headless: true });
        try {
          const context = await browser.newContext({ serviceWorkers: "block" });
          const page = await context.newPage();
          await page.route("**/*", route => route.request().url().startsWith(base + "/") ? route.continue() : route.abort());
          await page.routeWebSocket(/.*/, socket => socket.close());
          await page.addInitScript(({ id, proof }) => localStorage.setItem("rotihai.gateway." + id, proof),
            { id: order.id, proof: guestQuote.paymentAccessToken });
          await page.goto(base + "/track/" + order.id + "?cashfree=1");
          await page.getByRole("button", { name: /Pay ₹.* Now/ }).click({ timeout: 15000 });
          await page.getByRole("button", { name: "Open mock checkout" }).click({ timeout: 15000 });
          await page.getByText(/Mock checkout is open/).waitFor({ timeout: 10000 });
          await page.getByRole("button", { name: "Check payment status" }).click();
          await page.getByText(/Payment did not complete. You can retry this order/).waitFor({ timeout: 10000 });
          await page.reload();
          await page.getByRole("button", { name: /Pay ₹.* Now/ }).click({ timeout: 15000 });
          await page.getByRole("button", { name: "Open mock checkout" }).waitFor({ timeout: 10000 });
          await settle();
          await page.getByRole("button", { name: "Check payment status" }).click({ timeout: 10000 }).catch(() => {});
          await page.waitForURL(url => url.pathname === "/track/" + order.id, { timeout: 15000 });
          await page.getByRole("button", { name: /Pay ₹.* Now/ }).waitFor({ state: "hidden", timeout: 15000 });
          console.log("Web Chrome mock: saved order payment reopened after refresh and signed settlement ended the pay action");
        } finally {
          await browser.close();
        }
      } else {
        await settle();
      }
      assert.equal((await post(gateway(order, "reconcile"), {}, 200, auth)).state, "confirmed");
      const receipts = (await db.execute(sql`SELECT outcome, amount_paise FROM payment_receipts WHERE order_id=${order.id}`)).rows;
      assert.equal(receipts.length, 1);
      assert.equal(receipts[0].outcome, "confirmed");
      assert.equal(Number(receipts[0].amount_paise), started.amountPaise);
      const [saved] = (await db.execute(sql`SELECT status,payment_status FROM orders WHERE id=${order.id}`)).rows;
      assert.equal(saved.status, "pending");
      assert.equal(saved.payment_status, "paid");
      if (order === native) {
        const debits = (await db.execute(sql`SELECT amount,balance_after FROM wallet_transactions WHERE
          user_id=${mobile.user.id} AND reference_id=${order.id} AND type='debit'`)).rows;
        assert.equal(debits.length, 1);
        assert.equal(Math.abs(Number(debits[0].amount) * 100), walletQuote.bill.walletCreditPaise);
        assert.equal(Number(debits[0].balance_after), 30 - walletQuote.bill.walletCreditPaise / 100);
      }
      const refundId = randomUUID();
      const [admin] = await db.insert(adminUsers).values({ id: randomUUID(), username: "mock-" + refundId, email: refundId + "@example.invalid",
        passwordHash: "unused", role: "manager" }).returning();
      const manager = { Authorization: "Bearer " + generateAccessToken(admin) };
      const cents = Math.floor(started.amountPaise / 2);
      const refund = { refundId, amountPaise: cents };
      const held = await post(gateway(order, "refunds"), refund, 200, manager);
      assert.equal(held.refundPendingPaise, cents);
      assert.equal((await post(gateway(order, "refunds"), refund, 200, manager)).refundPendingPaise, cents);
      await post(gateway(order, "refunds"), { refundId: randomUUID(), amountPaise: started.amountPaise }, 409, manager);
      const refundEvent = { type: "REFUND_STATUS_WEBHOOK", data: { refund: {
        order_id: started.orderId, refund_id: refundId, refund_amount: cents / 100, refund_currency: "INR", refund_status: "SUCCESS",
      } } };
      await Promise.all([webhook(refundEvent), webhook(refundEvent)]);
      const after = await post(gateway(order, "reconcile"), {}, 200, auth);
      assert.equal(after.state, "partially_refunded");
      assert.equal(after.refundedPaise, cents);
      assert.equal(after.refundPendingPaise, 0);
      assert.equal((await post(gateway(order, "session"), {}, 200, auth)).state, "confirmed");
      console.log(JSON.stringify({ channel: order === guest ? "Web guest API" : "Mobile verified API",
        savedPaise: Math.round(Number(order.total) * 100), gatewayPaise: started.amountPaise,
        settledPaise: Number(receipts[0].amount_paise), refundedPaise: cents, orderStatus: saved.status,
        paymentStatus: saved.payment_status, settlementRows: receipts.length }));
    }
  } finally {
    server.closeAllConnections();
    server.close();
    await pool.end();
  }
});
