const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

const readSource = (path) => fs.readFileSync(path, "utf8");
const transpile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadModule(path, imports = {}) {
  const module = { exports: {} };
  const load = (name) => {
    assert.ok(Object.hasOwn(imports, name), `Unexpected import ${name} in ${path}`);
    return imports[name];
  };
  new Function("require", "module", "exports", transpile(readSource(path)))(load, module, module.exports);
  return module.exports;
}

function gatewayFixture({ pricingVersion, deliveryFeePaise, payablePaise, total = payablePaise / 100 }) {
  const order = {
    id: "pricing-fixture-order",
    phone: "9000000000",
    status: "pending",
    paymentStatus: "pending",
    total,
    expiresAt: new Date(Date.now() + 60_000),
    billingSnapshot: { delivery: { pricingVersion }, bill: { deliveryFeePaise, payablePaise } },
  };
  let attempt;
  const providerCalls = [];
  const receiptCalls = [];

  async function execute({ text, values }) {
    if (text.startsWith("INSERT INTO order_gateway_attempts")) {
      const [id, provider, merchantId, requestKey, amountPaise, expiresAt] = values;
      assert.equal(id, order.id);
      attempt ??= {
        provider, merchant_order_id: merchantId, request_key: requestKey, amount_paise: amountPaise,
        expires_at: expiresAt, provider_order_id: null, payment_session_id: null,
      };
    } else if (text.startsWith("UPDATE order_gateway_attempts ")) {
      const [providerOrderId, paymentSessionId, id] = values;
      assert.equal(id, order.id);
      Object.assign(attempt, { provider_order_id: providerOrderId, payment_session_id: paymentSessionId });
    } else {
      assert.match(text, /^SELECT \* FROM order_gateway_attempts/);
      assert.equal(values[0], order.id);
    }
    return { rows: attempt ? [attempt] : [] };
  }

  const schema = { orders: { id: "id" } };
  const transaction = {
    execute,
    select: () => ({
      from: (table) => {
        assert.equal(table, schema.orders);
        return { where: () => ({ for: async () => [order] }) };
      },
    }),
  };
  class GatewayError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }
  const gateway = loadModule("server/services/orderGateway.ts", {
    "node:crypto": require("node:crypto"),
    "drizzle-orm": { eq: (...values) => values, sql: (parts, ...values) => ({ text: parts.join("?"), values }) },
    "@shared/db": { db: { execute, transaction: (callback) => callback(transaction) } },
    "@shared/schema": schema,
    "@shared/billing": loadModule("shared/billing.ts"),
    "../userAuth": { verifyToken: () => null },
    "./gatewayProvider": {
      GatewayError,
      gatewayConfiguration: () => ({ mode: "mock" }),
      gatewayProvider: () => ({
        create: async (request) => {
          providerCalls.push(request);
          return {
            cf_order_id: "provider_fixture",
            order_id: request.merchantId,
            order_currency: "INR",
            order_amount: request.amountPaise / 100,
            order_status: "ACTIVE",
            payment_session_id: "fixture-payment-session",
          };
        },
      }),
    },
    "./paymentReceipts": {
      recordVerifiedReceipt: async (receipt) => {
        receiptCalls.push(receipt);
        return { outcome: "confirmed" };
      },
    },
  });
  return { gateway, order, providerCalls, receiptCalls, attempt: () => attempt };
}

for (const [label, config] of [
  ["Phase 3 reviewed order", { pricingVersion: 2, deliveryFeePaise: 3000, payablePaise: 20501 }],
  ["already-created legacy order", { pricingVersion: 1, deliveryFeePaise: 0, payablePaise: 13250 }],
]) {
  test(`gateway uses the saved amount for a ${label} and reuses its payment session`, async () => {
    const fixture = gatewayFixture(config);
    const originalOrder = structuredClone(fixture.order);
    const started = await fixture.gateway.startGatewaySession(fixture.order);
    const retry = await fixture.gateway.startGatewaySession(fixture.order);
    assert.deepEqual(retry, started);
    assert.equal(started.amountPaise, config.payablePaise);
    assert.equal(fixture.providerCalls.length, 1);
    assert.equal(fixture.providerCalls[0].amountPaise, config.payablePaise);
    assert.equal(fixture.attempt().amount_paise, config.payablePaise);
    assert.deepEqual(fixture.order, originalOrder);
  });
}

test("a delivery fee funded by wallet can have zero external payable", async () => {
  const fixture = gatewayFixture({ pricingVersion: 2, deliveryFeePaise: 3000, payablePaise: 0 });
  const result = await fixture.gateway.startGatewaySession(fixture.order);
  assert.equal(result.state, "confirmed");
  assert.equal(fixture.providerCalls.length, 0);
  assert.equal(fixture.receiptCalls[0].amountPaise, 0);
  assert.equal(fixture.order.billingSnapshot.bill.deliveryFeePaise, 3000);
});

test("gateway transmits one saved payable including additional GST, delivery, coupon and wallet", async () => {
  const { buildBill } = loadModule("shared/billing.ts");
  const bill = buildBill(22000, 2500, 400, 1000, 2000, 0, 1100);
  assert.equal(bill.payablePaise, 23000);
  const fixture = gatewayFixture({ pricingVersion: 2, deliveryFeePaise: 2500, payablePaise: bill.payablePaise });
  fixture.order.billingSnapshot.bill = bill;
  await fixture.gateway.startGatewaySession(fixture.order);
  assert.equal(fixture.providerCalls[0].amountPaise, 23000);
  assert.deepEqual(fixture.order.billingSnapshot.bill, bill);
});

test("the gateway rejects a disagreement between saved total and immutable reviewed bill", async () => {
  const fixture = gatewayFixture({ pricingVersion: 2, deliveryFeePaise: 3000, payablePaise: 20501, total: 205 });
  await assert.rejects(fixture.gateway.startGatewaySession(fixture.order), { status: 409 });
  assert.equal(fixture.providerCalls.length, 0);
  assert.equal(fixture.attempt(), undefined);
});

test("late signed-payment evidence stays in review on duplicate receipt delivery", async () => {
  const receipt = { order_id: "late-order", amount_paise: 23000, currency: "INR", outcome: "received",
    settled_at: "2026-12-08T09:00:00Z" };
  let reviews = 0;
  const tx = {
    async execute({ text, values }) {
      if (text.startsWith("SELECT * FROM payment_receipts")) return { rows: [receipt] };
      if (text.startsWith("SELECT total")) return { rows: [{ total: 230, payment_status: "pending",
        status: "pending", paid_after_expiry: true }] };
      if (text.startsWith("SELECT id FROM orders")) return { rows: [] };
      assert.match(text, /^UPDATE payment_receipts/);
      assert.equal(values[1], "payment_after_order_expiry");
      receipt.outcome = values[0];
      reviews++;
      return { rows: [] };
    },
    transaction() { assert.fail("A late receipt must not enter the order or wallet confirmation path"); },
  };
  const { recordVerifiedReceipt } = loadModule("server/services/paymentReceipts.ts", {
    "drizzle-orm": { sql: (parts, ...values) => ({ text: parts.join("?"), values }) },
    "../../shared/db": { db: {
      async execute({ text }) { assert.match(text, /ON CONFLICT \(provider,transaction_id\) DO NOTHING/); },
      transaction: callback => callback(tx),
    } },
    "../storage": { storage: { completeReferralOnFirstOrder() { assert.fail("Unexpected referral effect"); } } },
  });
  const verified = { provider: "cashfree_sandbox", transactionId: "same-sandbox-transaction", orderId: "late-order",
    amountPaise: 23000, currency: "INR", settledAt: new Date(receipt.settled_at) };
  assert.equal((await recordVerifiedReceipt(verified)).outcome, "review_required");
  assert.equal((await recordVerifiedReceipt(verified)).outcome, "review_required");
  assert.equal(reviews, 1);
});

function subscriptionStatusHandler(dependencies) {
  const path = "server/deliveryRoutes.ts";
  const source = ts.createSourceFile(path, readSource(path), ts.ScriptTarget.Latest, true);
  let handler;
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "patch" && ts.isStringLiteral(node.arguments[0]) &&
        node.arguments[0].text === "/api/delivery/subscription-deliveries/:id/status") {
      handler = node.arguments.at(-1).getText(source);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.ok(handler);
  return new Function(...Object.keys(dependencies), transpile(`const handler = ${handler};`) + "\nreturn handler;")(
    ...Object.values(dependencies),
  );
}

test("a prepaid covered drop advances the delivery log without creating an ordinary charge", async () => {
  const date = new Date("2026-12-03T08:00:00Z");
  const nextDate = new Date("2026-12-04T08:00:00Z");
  const plan = { id: "plan", price: 630, deliveryDays: ["thursday", "friday"], frequency: "weekly" };
  const subscription = {
    id: "subscription", planId: plan.id, isPaid: true, finalAmount: 630, remainingDeliveries: 2, nextDeliveryDate: date,
  };
  const log = { id: "drop", subscriptionId: subscription.id, deliveryPersonId: "rider", status: "out_for_delivery", date };
  const writes = [];
  const handler = subscriptionStatusHandler({
    storage: {
      getSubscriptionDeliveryLog: async (id) => { assert.equal(id, log.id); return log; },
      getSubscription: async (id) => { assert.equal(id, subscription.id); return subscription; },
      getSubscriptionPlan: async (id) => { assert.equal(id, plan.id); return plan; },
      updateSubscriptionDeliveryLog: async (id, patch) => {
        writes.push({ kind: "log", id, patch });
        return { ...log, ...patch };
      },
      updateSubscription: async (id, patch) => writes.push({ kind: "subscription", id, patch }),
      syncDeliveryHistory: async (id, status) => writes.push({ kind: "history", id, status }),
    },
    getNextDeliveryDate: () => nextDate,
    completeCoveredSubscriptionDrop: async () => undefined,
    managedRiderConflict: () => false,
    console: { log() {}, error: (message, error) => { throw error || new Error(message); } },
  });
  let result;
  await handler({
    delivery: { deliveryId: log.deliveryPersonId }, params: { id: log.id }, body: { status: "delivered" },
  }, { json: (value) => { result = value; } });
  assert.equal(result.status, "delivered");
  assert.equal(result.deliveryPersonId, log.deliveryPersonId);
  assert.deepEqual(writes, [
    { kind: "log", id: log.id, patch: { status: "delivered" } },
    { kind: "subscription", id: subscription.id, patch: { lastDeliveryDate: date, remainingDeliveries: 1, nextDeliveryDate: nextDate } },
    { kind: "history", id: subscription.id, status: "delivered" },
  ]);
  assert.equal(subscription.finalAmount, 630);
});
