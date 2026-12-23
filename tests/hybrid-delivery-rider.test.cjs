const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

function load(path, imports = {}) {
  const mod = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("require", "module", "exports", code)((name) => {
    if(name==="./businessSwitchState")return require("tsx/cjs/api").require("../server/businessSwitchState.ts",__filename);
    assert.ok(Object.hasOwn(imports, name), `Unexpected fixture import ${name}`);
    return imports[name];
  }, mod, mod.exports);
  return mod.exports;
}

const contract = load("shared/hybridDeliveryExecution.ts");
const view = load("server/hybridRiderView.ts");
const hybridManaged = (order) => order.billingSnapshot?.hybridDeliveryVersion === 1;
const deadline = () => new Date(Date.now() + 60_000).toISOString();

function fixture() {
  const order = {
    id: "order-1", status: "accepted_by_chef", billingSnapshot: { hybridDeliveryVersion: 1, privateValue: "private" },
    chefId: "chef-1", chefName: "Kitchen", customerName: "Customer", phone: "9000000000", address: "Private street",
    items: [{ id: "item-1", name: "Food", quantity: 1, price: 80, hotelPrice: 60 }],
    assignedTo: null, addressPincode: "400070", deliveryFee: 30,
  };
  const legacy = { ...order, id: "legacy", billingSnapshot: null, deliveryFee: 10 };
  const execution = {
    revision: 2, snapshot: { pincode: "400070", customerFeePaise: 3000, customerPayablePaise: 11000 },
    state: { route: "platform_offer", offerDeadline: deadline(), riderId: null, assignmentRevision: null },
  };
  const rider = { id: "rider-1", isActive: true, status: "available" };
  const records = {};
  const commands = [];
  const notifications = [];
  const legacyCalls = [];
  const pending = [];
  let eligible = [rider.id];
  let managedResult;
  const storage = {
    getAllOrders: async () => [order, legacy],
    getChefById: async () => ({ address: 'Restaurant pickup' }),
    getOrdersByDeliveryPerson: async () => [order, legacy],
    getDeliveryPersonnelById: async () => rider,
    getOrderById: async (id) => id === legacy.id ? legacy : order,
    assignOrderToDeliveryPerson: async () => {
      legacyCalls.push("claim");
      return { ...legacy, assignedTo: rider.id };
    },
    updateOrderDelivery: async () => {
      legacyCalls.push("deliver");
      return { ...legacy, status: "delivered" };
    },
    completeReferralOnFirstOrder: async () => {
      notifications.push("referral");
      return null;
    },
  };
  const engine = {
    hybridManaged,
    eligibleHybridRiderIds: async (pincode) => {
      assert.equal(pincode, execution.snapshot.pincode);
      return eligible;
    },
    getHybridDelivery: async () => execution,
    HybridDeliveryError: contract.HybridDeliveryError,
    applyHybridDelivery: async (id, command) => {
      commands.push([id, command]);
      if (managedResult instanceof Error) throw managedResult;
      return managedResult ?? { order, state: execution.state, revision: execution.revision, replayed: false };
    },
  };
  const routes = load("server/deliveryRoutes.ts", {
    "./workforceEmailSignIn": { registerWorkforceEmailSignIn() {} },
    "./deliveryClaimPush": { registerDeliveryClaimPush() {} },
    "./subscriptionRiderSettlement": { registerSubscriptionRiderReconciliation() {} },
    "./storage": { storage },
    "./deliveryAuth": { requireDeliveryAuth: () => () => {} },
    "@shared/schema": {},
    "./websocket": {
      broadcastOrderUpdate: () => notifications.push("updated"),
      publishHybridOfferWithdrawal: async () => notifications.push("withdrawn"),
      cancelPreparedOrderTimeout() {},
      broadcastOrderClaimed: async () => notifications.push("legacy-claim"),
    },
    "./whatsappService": {},
    "./emailService": {},
    "@shared/db": { db: {
      query: { pendingBroadcasts: { findMany: async () => pending } },
      select: () => ({ from: () => ({ where: async () => [{ count: pending.length }] }) }),
    }, pendingBroadcasts: {} },
    "drizzle-orm": { eq() {}, and() {}, sql() {} },
    "./hybridDeliveryEngine": engine,
    "@shared/hybridDeliveryExecution": contract,
    "./hybridRiderView": view,
    "./riderPickup": load("server/riderPickup.ts", { "./storage": { storage }, "./hybridDeliveryEngine": engine }),
  });
  const app = Object.fromEntries(["get", "post", "patch"].map((verb) => [verb, (name, ...handlers) => {
    records[verb + " " + name] = handlers.at(-1);
  }]));
  routes.registerDeliveryRoutes(app);
  async function call(method, path, options = {}) {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(value) { this.body = value; } };
    const req = {
      delivery: { deliveryId: rider.id }, params: { id: options.id ?? order.id },
      get: (name) => options.headers?.[name], body: options.body, query: {},
    };
    await records[method + " " + path](req, res);
    return res;
  }
  return {
    order, legacy, execution, rider, call, commands, notifications, legacyCalls, pending, engine,
    setEligible(ids) { eligible = ids; },
    setManagedResult(result) { managedResult = result; },
  };
}

const actions = "/api/delivery/orders/:id/";

test("Phase 4 offers require an active covered rider and a live committed platform route", async () => {
  const f = fixture();
  const list = () => f.call("get", "/api/delivery/available-orders");
  let response = await list();
  assert.deepEqual(response.body.map((order) => order.id), ["order-1", "legacy"]);
  assert.equal(response.body[0].hybridDelivery.expectedRevision, 2);
  assert.equal(response.body[0].hybridDelivery.assignmentRevision, null);
  assert.equal(response.body[0].billingSnapshot, undefined);
  assert.deepEqual(response.body[0].items, []);
  assert.equal(response.body[0].address, undefined);
  assert.equal(response.body[1].address, undefined);
  assert.equal(response.body[0].pickupAddress, null);
  assert.equal(response.body[0].phone, undefined);
  f.setEligible([]);
  response = await list();
  assert.deepEqual(response.body.map((order) => order.id), ["legacy"]);
  f.setEligible([f.rider.id]);
  f.execution.state.route = "hotel_confirmed";
  assert.deepEqual((await list()).body.map((order) => order.id), ["legacy"]);
  f.execution.state.route = "platform_offer";
  f.execution.state.offerDeadline = new Date(Date.now() - 60_000).toISOString();
  assert.deepEqual((await list()).body.map((order) => order.id), ["legacy"]);
});

test("assigned orders do not disclose abandoned or foreign legacy deliveries", async () => {
  const f = fixture();
  Object.assign(f.legacy, { status: "out_for_delivery", assignedTo: null });
  const list = () => f.call("get", "/api/delivery/orders");
  assert.deepEqual((await list()).body, []);
  f.legacy.assignedTo = "another-rider";
  assert.deepEqual((await list()).body, []);
  f.legacy.assignedTo = f.rider.id;
  assert.deepEqual((await list()).body.map(({ id, address }) => ({ id, address })), [
    { id: f.legacy.id, address: f.legacy.address },
  ]);
});

test("managed claim requires revision proof and dispatches through the core only", async () => {
  const f = fixture();
  assert.equal((await f.call("post", actions + "claim")).code, 400);
  assert.deepEqual(f.commands, []);
  const response = await f.call("post", actions + "claim", { body: { expectedRevision: 2, operationId: "rider-claim-1", riderId: "spoofed" } });
  assert.equal(response.code, 200);
  assert.deepEqual(f.commands, [[f.order.id, {
    actor: { role: "rider", id: f.rider.id }, command: { type: "claim" },
    operationId: "rider-claim-1", expectedRevision: 2,
  }]]);
  assert.deepEqual(f.legacyCalls, []);
  assert.deepEqual(f.notifications, ["updated", "withdrawn"]);
  await f.call("post", actions + "claim", { id: f.legacy.id });
  assert.deepEqual(f.legacyCalls, ["claim"]);
});

test("managed rider completion does not permit stale assignment or repeat delivery side effects", async () => {
  const f = fixture();
  Object.assign(f.order, { status: "out_for_delivery", assignedTo: f.rider.id, userId: "customer-1" });
  f.execution.state.riderId = f.rider.id;
  f.execution.state.assignmentRevision = 3;
  const body = { expectedRevision: 5, operationId: "rider-finish-1", assignmentRevision: 2 };
  f.setManagedResult(new contract.HybridDeliveryError(409, "STALE_ASSIGNMENT", "Assignment changed"));
  let response = await f.call("post", actions + "deliver", { body });
  assert.deepEqual(response.body, { code: "STALE_ASSIGNMENT", message: "Assignment changed" });
  assert.deepEqual(f.notifications, []);
  const result = { order: { ...f.order, status: "delivered" }, state: f.execution.state, revision: 6, replayed: false };
  f.setManagedResult(result);
  response = await f.call("post", actions + "deliver", { body: { ...body, assignmentRevision: 3 } });
  assert.equal(response.body.status, "delivered");
  assert.equal(response.body.address, f.order.address);
  assert.equal(response.body.hybridDelivery.assignmentRevision, 3);
  assert.deepEqual(f.notifications, ["updated", "referral"]);
  f.setManagedResult({ ...result, replayed: true });
  await f.call("post", actions + "deliver", { body: { ...body, assignmentRevision: 3 } });
  assert.deepEqual(f.notifications, ["updated", "referral"]);
  assert.deepEqual(f.legacyCalls, []);
});

test("pending managed offers are withheld when expired, replaced or unavailable to the recipient", async () => {
  const f = fixture();
  const offer = (id, deadline) => ({
    id, eventType: "new_prepared_order",
    payload: { payload: { orderId: f.order.id, metadata: { hybridOffer: { deadline } } } },
  });
  f.pending.push(offer("old", new Date(Date.now() - 60_000).toISOString()),
    offer("current", f.execution.state.offerDeadline), { id: "legacy", eventType: "order_update", payload: {} });
  const list = () => f.call("get", "/api/delivery/notifications/pending");
  assert.deepEqual((await list()).body.data.map((event) => event.id), ["current", "legacy"]);
  f.setEligible([]);
  assert.deepEqual((await list()).body.data.map((event) => event.id), ["legacy"]);
});

test("managed earnings use the rider's earned net entitlement, never the customer delivery fee", async () => {
  const f = fixture();
  Object.assign(f.order, { status: "delivered", assignedTo: f.rider.id, deliveredAt: new Date() });
  Object.assign(f.legacy, { status: "delivered", assignedTo: f.rider.id, deliveredAt: new Date() });
  const list = () => f.call("get", "/api/delivery/earnings");
  assert.equal((await list()).body.totalEarnings, 10);
  f.execution.state.entitlement = {
    route: "platform", recipientId: f.rider.id, amountPaise: 2200,
    earnedAt: new Date().toISOString(), status: "earned", reversedPaise: 200, shortfallPaise: 0,
  };
  f.execution.state.refundedDeliveryPaise = 200;
  assert.equal((await list()).body.totalEarnings, 30);
  f.execution.state.entitlement.recipientId = "another-rider";
  assert.equal((await list()).body.totalEarnings, 10);
});

test("committed offers reuse covered offline delivery notifications and never enter legacy broadcast", async () => {
  const f = fixture();
  const pending = [];
  const browserPush = [];
  const expoPush = [];
  let legacyPushCount = 0;
  const websocket = load("server/websocket.ts", {
    "./deliveryClaimPush": { queueDeliveryClaim: async () => { legacyPushCount++; }, sendManagedDeliveryClaim: async (...args) => expoPush.push(args) },
    "./hybridDeliveryEngine": f.engine,
    "./hybridRiderView": view,
    "node:crypto": require("node:crypto"),
    "./partnerOrderView": {},
    "./userAuth": {},
    "./mobilePush": {},
    ws: {},
    "./adminAuth": {},
    "./deliveryAuth": {},
    "./partnerAuth": {},
    "@shared/db": { pendingBroadcasts: { id: "id" }, db: { insert: () => ({ values: item => ({ onConflictDoNothing: async () => pending.push(item) }) }) } },
    "./pushService": { sendPushToUser: async (riderId, kind, payload) => browserPush.push({ riderId, kind, payload }) },
  });
  await websocket.broadcastPreparedOrderToAvailableDelivery(f.order);
  assert.equal(legacyPushCount, 0);
  assert.equal(await websocket.publishHybridDeliveryOffer(f.order, f.execution.revision - 1), false);
  assert.equal(pending.length, 0);
  assert.equal(await websocket.publishHybridDeliveryOffer(f.order, f.execution.revision), true);
  assert.equal(pending[0].recipientId, f.rider.id);
  assert.deepEqual(pending[0].payload.payload.order, { id: f.order.id, status: f.order.status });
  assert.equal(pending[0].payload.payload.metadata.hybridOffer.deadline, f.execution.state.offerDeadline);
  assert.equal(browserPush[0].riderId, f.rider.id);
  assert.equal(browserPush[0].kind, "delivery");
  const offer = pending[0].payload.payload.metadata.hybridOffer;
  assert.equal(offer.id, browserPush[0].payload.data.hybridOffer.id);
  assert.equal(offer.id, expoPush[0][1].id);
  assert.deepEqual(expoPush[0][2], [f.rider.id]);
  assert.ok(Date.parse(offer.serverNow));
  f.execution.state.route = "hotel_confirmed";
  assert.equal(await websocket.publishHybridDeliveryOffer(f.order, f.execution.revision), false);
  assert.equal(pending.length, 1);
});

test("managed Expo sender uses the live window, safe data and registered devices", async () => {
  const projectId = "247ff5d1-dd03-48c5-9f54-bfa263cabf5f";
  const overrides = {
    DELIVERY_PUSH_ENABLED: "true", JWT_SECRET: "synthetic-managed-expo", DELIVERY_EXPO_PROJECT_ID: projectId,
    CHEF_EXPO_PROJECT_ID: "", CUSTOMER_EXPO_PROJECT_ID: "", DELIVERY_EXPO_ACCESS_TOKEN: "",
  };
  const former = Object.fromEntries(Object.keys(overrides).map(key => [key, process.env[key]]));
  Object.assign(process.env, overrides);
  try {
    const queries = [];
    const sent = [];
    const service = load("server/deliveryClaimPush.ts", {
      "node:crypto": require("node:crypto"),
      "@shared/db": { pool: { query: async (sql, params) => {
        queries.push({ sql, params });
        return { rows: [{ token: "ExpoPushToken[fixture-device]", revoke_hash: "fixture-registration" }] };
      } } },
      "./deliveryAuth": {}, "./mobilePushRules": {},
      "./mobilePush": { sendExpoPush: async (_path, messages) => {
        sent.push(...messages);
        return { data: messages.map(() => ({ status: "ok", id: "test-ticket" })) };
      } },
    });
    const offer = { id: "delivery-offer:fixture:expiry", revision: 7, deadline: deadline() };
    await service.sendManagedDeliveryClaim("order-1", offer, []);
    assert.equal(queries.length, 0);
    await service.sendManagedDeliveryClaim("order-1", offer, ["eligible-rider"]);
    assert.deepEqual(queries[0].params, ["order-1", offer.deadline, projectId, ["eligible-rider"], offer.id]);
    assert.match(queries[0].sql, /hybrid_service_pincodes/);
    assert.match(queries[0].sql, /active_until>clock_timestamp/);
    assert.deepEqual(sent[0].data, {
      type: "delivery_claim", offerId: offer.id, orderId: "order-1", revision: 7, expiresAt: offer.deadline,
    });
    assert.ok(sent[0].ttl > 0 && sent[0].ttl <= 60);
    await service.sendManagedDeliveryClaim("order-1", { ...offer, deadline: new Date(0).toISOString() }, ["eligible-rider"]);
    assert.equal(sent.length, 1);
  } finally {
    for (const [key, value] of Object.entries(former)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("managed Partner projections hide retail and private financial basis even when replayed", () => {
  const { partnerOrderView, partnerOrderEvent } = load("server/partnerOrderView.ts");
  const order = {
    id: "fixture", status: "confirmed", chefId: "fixture-hotel", paymentStatus: "confirmed",
    billingSnapshot: { hybridDeliveryVersion: 1, retailMarkup: 999 },
    total: 825, deliveryFee: 30, platformFee: 8, partnerTotal: 31, userId: "private-customer",
    items: [{ id: "ch-1", name: "Fixture food", quantity: 2, variantName: "Family",
      price: 150, hotelPrice: 100, specialInstructions: "Mild" }],
  };
  const view = partnerOrderView(order);
  assert.equal(view.hybridDeliveryVersion, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(view.items)), [
    { id: "ch-1", name: "Fixture food", quantity: 2, variantName: "Family", specialInstructions: "Mild" },
  ]);
  for (const key of ["billingSnapshot", "total", "deliveryFee", "platformFee", "partnerTotal", "userId"]) {
    assert.equal(Object.hasOwn(view, key), false);
  }
  assert.deepEqual(partnerOrderEvent("order_update", { order: view }), { order: view });
  assert.equal(partnerOrderView({ ...order, billingSnapshot: null }).partnerTotal, 200);
});

test("Rider registration is scoped to authenticated account and matching Expo project", async () => {
  const project = "319d96c2-6698-4ecb-93e5-08e3a52ece8d";
  const env = { DELIVERY_PUSH_ENABLED: "true", JWT_SECRET: "synthetic-rider-key",
    DELIVERY_EXPO_PROJECT_ID: project, CHEF_EXPO_PROJECT_ID: "", CUSTOMER_EXPO_PROJECT_ID: "" };
  const prior = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const statements = [];
  const registered = new Map();
  const guard = () => {};
  try {
    const service = load("server/deliveryClaimPush.ts", {
      "node:crypto": require("node:crypto"),
      "@shared/db": { pool: { query: async (statement, args) => {
        statements.push({ statement, args });
        return { rowCount: args[1] === "inactive" ? 0 : 1 };
      } } },
      "./deliveryAuth": { requireDeliveryAuth: () => guard },
      "./mobilePushRules": { validMobileToken: token => typeof token === "string" && token.startsWith("ExpoPushToken[") },
      "./mobilePush": { sendExpoPush: () => { throw new Error("Use mocks only"); } },
    });
    // Register the routes without starting the interval.
    process.env.DELIVERY_PUSH_ENABLED = "false";
    service.registerDeliveryClaimPush({ post: (path, ...handlers) => registered.set(path, handlers) });
    process.env.DELIVERY_PUSH_ENABLED = "true";
    const [auth, register] = registered.get("/api/delivery/mobile-push");
    assert.equal(auth, guard);
    const [revoke] = registered.get("/api/delivery/mobile-push/revoke");
    const token = "ExpoPushToken[fixture-device]";
    const future = Math.floor(Date.now() / 1000) + 3600;
    async function call(route, delivery, body) {
      const res = { code: 200, status(code) { this.code = code; return this; }, sendStatus(code) { this.code = code; }, json(value) { this.body = value; } };
      await route({ delivery, body }, res);
      return res;
    }
    assert.equal((await call(register, { deliveryId: "rider", exp: future }, { token, projectId: "another-project" })).code, 400);
    assert.equal((await call(register, { deliveryId: "rider", exp: 1 }, { token, projectId: project })).code, 401);
    assert.equal((await call(register, { deliveryId: "inactive", exp: future }, { token, projectId: project })).code, 403);
    const first = await call(register, { deliveryId: "rider", exp: future }, { token, projectId: project });
    const second = await call(register, { deliveryId: "rider", exp: future }, { token, projectId: project });
    assert.match(first.body.secret, /^[0-9a-f]{64}$/);
    assert.notEqual(first.body.secret, second.body.secret);
    assert.deepEqual(statements.at(-1).args.slice(0, 3), [token, "rider", project]);
    assert.equal(statements.at(-1).args[4], future);
    assert.equal((await call(revoke, undefined, { token, secret: second.body.secret })).code, 200);
    assert.match(statements.at(-1).statement, /WHERE token=\$1 AND revoke_hash=\$2/);
  } finally {
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
