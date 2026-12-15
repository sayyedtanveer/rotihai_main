const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

function load(file, imports = {}) {
  const module = {exports: {}};
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("require", "module", "exports", code)(
    key => { if(key==="./businessSwitchState")return require("tsx/cjs/api").require("../server/businessSwitchState.ts",__filename); assert.ok(Object.hasOwn(imports, key), key); return imports[key]; },
    module, module.exports,
  );
  return module.exports;
}

const logic = load("shared/hybridDeliveryExecution.ts");
const snapshot = {
  version: 1, chefId: "chef-a", quoteId: "quote-a", customerFeePaise: 3000, customerPayablePaise: 24000,
  hotelSubtotalPaise: 18000, hotelMinimumPaise: 20000, hotelCompensationPaise: 2500, confirmationTimeoutMinutes: 5,
  mode: "hybrid", pincode: "400070", agreements: {}, hotelBasis: null, customerRate: null, riderRate: null,
  platformFallback: {riderPayoutPaise: 2200, sponsor: null, maxShortfallPaise: 0, payoutCeilingPaise: 2500},
};

function fixture({ managed = true } = {}) {
  const order = {
    id: "ord-a", chefId: "chef-a", userId: "customer-a", status: "confirmed", paymentStatus: "confirmed",
    deliveryFee: 30, total: 240, billingSnapshot: managed ? {hybridDeliveryVersion: 1} : {version: 1},
    assignedTo: null, preparedAt: null,
  };
  let current = { state: logic.initialHybridDeliveryState(), snapshot, revision: 0 };
  const events = [];
  const riders = new Map([["rider-a", {status: "available", id: "rider-a", name: "Fixture Rider", phone: "9000000000"}]]);
  const queries = [];
  const gatewayRefunds = new Map();
  const schema = {chefs: {id: "chef_id", isActive: "is_active"}, orders: {id: "order_id"}, deliveryPersonnel: {id: "person_id", status: "status", totalDeliveries: "total"}};
  let chain = Promise.resolve();
  let now = new Date("2026-12-03T08:00:00Z");
  let active = true;
  let blocker;
  const tx = {
    select() {
      return {from: table => {
        if (table === schema.chefs) return {where: () => ({for: async mode => { assert.equal(mode, "share"); return [{active}]; }})};
        assert.equal(table, schema.orders);
        return {where: () => ({for: async mode => { assert.equal(mode, "update"); return [structuredClone(order)]; }})};
      }};
    },
    update(table) {
      return {set: patch => ({where: predicate => {
        if (table === schema.orders) return {
          returning: async () => { Object.assign(order, patch); return [structuredClone(order)]; },
        };
        const condition = Array.isArray(predicate[0]) ? predicate[0] : predicate;
        Object.assign(riders.get(condition[1]), patch);
        return Promise.resolve();
      }})};
    },
    execute(query) {
      const { text, values } = query;
      const sql = text.trim();
      queries.push(sql);
      if (sql.startsWith("SELECT order_id, snapshot")) return {rows: [structuredClone(current)]};
      if (sql.startsWith("SELECT fingerprint")) return {rows: events.filter(event => event.operationId === values[1])};
      if (sql.startsWith("SELECT clock_timestamp")) return {rows: [{now}]};
      if (sql.startsWith("SELECT rider.id, rider.name, rider.phone")) {
        assert.equal(values[1], snapshot.pincode);
        const rider = riders.get(values[0]);
        return {rows: rider?.status === "available" ? [rider] : []};
      }
      if (sql.startsWith("SELECT pg_advisory_xact_lock") || sql.startsWith("SELECT 1 FROM subscription_rider_events")) return {rows: []};
      if (sql.startsWith("SELECT set_config")) return {rows: []};
      if (sql.startsWith("SELECT to_regclass")) return {rows: [{available: true}]};
      if (sql.startsWith("SELECT amount_paise FROM order_gateway_refunds")) {
        const amount = gatewayRefunds.get(values[0]);
        return {rows: amount === undefined ? [] : [{amount_paise: amount}]};
      }
      if (sql.startsWith("SELECT COALESCE(sum")) {
        return { rows: [{ amount: events.reduce((sum, event) => sum + (event.command.amountPaise ?? 0) +
          (event.command.foodRefundPaise ?? 0), 0) }] };
      }
      if (sql.startsWith("SELECT 1 FROM order_gateway_refunds")) return {rows: gatewayRefunds.size ? [{}] : []};
      if (sql.startsWith("SELECT 1 FROM hybrid_delivery_events")) {
        return {rows: events.filter(event => event.reference != null && (
          sql.includes(" LIKE ") ? event.reference.startsWith(values[1].slice(0, -1)) : event.reference.toLowerCase() === values[0]
        ))};
      }
      if (sql.startsWith("UPDATE hybrid_delivery_executions")) {
        current = {snapshot, state: JSON.parse(values[0]), revision: values[1]};
        return {rows: []};
      }
      if (sql.startsWith("INSERT INTO hybrid_delivery_events")) {
        events.push({ revision: values[1], operationId: values[2], fingerprint: values[3], command: JSON.parse(values[5]), state: JSON.parse(values[6]), offer: values[7], reference: values[8] });
        return {rows: []};
      }
      throw new Error("Unexpected SQL " + sql);
    },
  };
  const api = load("server/hybridDeliveryEngine.ts", {
    "./payoutEvidence": { requireApprovedPayoutEvidence: async () => {}, ReviewError: class ReviewError extends Error {} },
    "./hybridDeliveryConsent": { frozenHotelBlocker: async () => blocker, hotelBlockerMessage: { HYBRID_SELF_DELIVERY_PAUSED: "Paused" } },
    "@shared/db": {db: {transaction(callback) {
      const turn = chain.then(() => callback(tx));
      chain = turn.catch(() => {});
      return turn;
    }}},
    "@shared/schema": schema,
    "@shared/hybridDeliveryExecution": logic,
    "drizzle-orm": {eq: (...args) => args, and: (...args) => args, sql: (parts, ...values) => ({text: parts.join("?"), values})},
  });
  return {
    action: (actor, command, expectedRevision, operationId = `fixture-operation-${expectedRevision}`) =>
      api.applyHybridDelivery(order.id, {actor, command, expectedRevision, operationId}),
    order, events, riders, queries, gatewayRefunds, moveClock(value) { now = new Date(value); },
    suspend() { active = false; }, pause() { blocker = "HYBRID_SELF_DELIVERY_PAUSED"; },
  };
}

const partner = {role: "partner", id: "partner-a", chefId: "chef-a"};
const rider = {role: "rider", id: "rider-a"};

test("order/engine adapter records food acceptance independently and transactionally", async () => {
  const h = fixture();
  const result = await h.action(partner, {type: "accept_food", route: "hotel"}, 0);
  assert.equal(result.order.status, "accepted_by_chef");
  assert.equal(result.state.route, "hotel_pending");
  assert.equal(result.state.confirmationDeadline, "2026-12-03T08:05:00.000Z");
  assert.equal(h.events.length, 1);
  assert.equal(h.events[0].offer, false);
  assert.equal((await h.action(partner, {type: "accept_food", route: "hotel"}, 0)).replayed, true);
  await assert.rejects(h.action(partner, {type: "accept_food", route: "platform"}, 0), {status: 409});
  assert.equal(h.events.length, 1);
  assert.equal(h.order.total, 240);
});

test("suspension and operational pause block new commitments without rewriting food acceptance", async () => {
  const suspended = fixture();
  await suspended.action(partner, {type: "accept_food", route: "review"}, 0);
  suspended.suspend();
  await assert.rejects(suspended.action(partner, {type: "confirm_hotel", commitmentReference: "saved"}, 1),
    {code: "HYBRID_PARTNER_SUSPENDED"});
  assert.equal(suspended.order.status, "accepted_by_chef");
  assert.equal(suspended.events.length, 1);
  const paused = fixture();
  await paused.action(partner, {type: "accept_food", route: "review"}, 0);
  paused.pause();
  await assert.rejects(paused.action(partner, {type: "confirm_hotel", commitmentReference: "paused"}, 1),
    {code: "HYBRID_SELF_DELIVERY_PAUSED"});
  const fallback = await paused.action(partner, {type: "request_platform", reason: "Hotel unavailable"}, 1);
  assert.equal(fallback.state.route, "platform_offer");
  assert.equal(fallback.state.entitlement, null);
});

test("platform fallback uses frozen coverage and an exclusive assignment revision", async () => {
  const h = fixture();
  await h.action(partner, {type: "accept_food", route: "platform"}, 0);
  assert.equal(h.events[0].offer, true);
  const contest = await Promise.allSettled([
    h.action(rider, {type: "claim"}, 1, "claim-rider-a"),
    h.action({role: "rider", id: "rider-b"}, {type: "claim"}, 1, "claim-rider-b"),
  ]);
  assert.equal(contest[0].status, "fulfilled");
  assert.equal(contest[1].status, "rejected");
  assert.equal(h.order.assignedTo, "rider-a");
  assert.equal(h.riders.get("rider-a").status, "busy");
  assert.equal(h.events.length, 2);
  assert.equal(h.events[1].state.entitlement.amountPaise, 2200);
  assert.equal(h.events[1].state.entitlement.status, "pending");
  await assert.rejects(h.action(rider, {type: "pickup", assignmentRevision: 1}, 2), {status: 409});
  assert.equal(h.events.length, 2);
});

test("timeout closes the hotel option without changing the saved customer bill", async () => {
  const h = fixture();
  await h.action(partner, {type: "accept_food", route: "hotel"}, 0);
  h.moveClock("2026-12-03T08:05:00Z");
  await assert.rejects(h.action(partner, {type: "confirm_hotel", commitmentReference: "rider-pledge"}, 1), {status: 409});
  const next = await h.action({role: "system", id: "clock"}, {type: "timeout"}, 1);
  assert.equal(next.state.route, "platform_offer");
  assert.equal(next.state.entitlement, null);
  assert.equal(next.offerOpened, true);
  assert.equal(next.order.deliveryFee, 30);
  assert.equal(next.order.total, 240);
});

test("legacy or foreign orders cannot enter or replay managed mutations", async () => {
  const old = fixture({managed: false});
  await assert.rejects(old.action(partner, {type: "accept_food"}, 0), {status: 404});
  assert.equal(old.queries.length, 0);
  const h = fixture();
  await h.action(partner, {type: "accept_food"}, 0);
  await assert.rejects(h.action({...partner, chefId: "another-chef"}, {type: "accept_food"}, 0), {status: 403});
  assert.equal(h.events.length, 1);
});

test("verified hotel completion and gateway reconciliation preserve the original bill", async () => {
  const h = fixture();
  const admin = {role: "admin", id: "admin-a"};
  await h.action(partner, {type: "accept_food", route: "hotel"}, 0);
  await h.action(partner, {type: "confirm_hotel", commitmentReference: "dispatch-order-a"}, 1);
  await h.action(partner, {type: "ready"}, 2);
  await h.action(partner, {type: "hotel_pickup", commitmentReference: "dispatch-order-a"}, 3);
  const done = await h.action(admin, {type: "complete_hotel", evidenceReference: "proof-order-a"}, 4);
  assert.equal(done.state.entitlement.amountPaise, 2500);
  assert.equal(done.state.entitlement.status, "earned");
  await assert.rejects(h.action(admin, {type: "record_paid", reference: "invalid-order-a"}, 5), {status: 400});
  await h.action(admin, {type: "record_paid", reference: "bank:reference-01"}, 5);
  const refundId = "0658056e-d5bf-4bce-a4e3-13b44df0bb33";
  h.gatewayRefunds.set(refundId, 1000);
  const command = {type: "record_refund", reference: "gateway:" + refundId, amountPaise: 1000, reverseEntitlementPaise: 750, reason: "Approved delivery refund"};
  await assert.rejects(h.action(admin, {...command, amountPaise: 1001}, 6), {status: 409});
  await assert.rejects(h.action(admin, {...command, reference: "merchant:duplicate-001"}, 6), {status: 409});
  const refunded = await h.action(admin, command, 6);
  assert.equal(refunded.state.refundedDeliveryPaise, 1000);
  assert.equal(refunded.state.entitlement.reversedPaise, 750);
  assert.equal(refunded.order.total, 240);
  assert.equal(refunded.order.deliveryFee, 30);
  await assert.rejects(h.action(admin, command, 7), {status: 409});
  assert.equal(h.events.length, 7);
});

test("vendor food and delivery settle once under competing operations and exact replay", async () => {
  const h = fixture();
  const admin = { role: "admin", id: "admin-a" };
  await h.action(partner, { type: "accept_food", route: "hotel" }, 0);
  await h.action(partner, { type: "confirm_hotel", commitmentReference: "dispatch-fixture" }, 1);
  await h.action(partner, { type: "ready" }, 2);
  await h.action(partner, { type: "hotel_pickup", commitmentReference: "dispatch-fixture" }, 3);
  await h.action(admin, { type: "complete_hotel", evidenceReference: "proof-fixture" }, 4);
  const paid = { type: "record_vendor_paid", reference: "bank:fixture-vendor", foodPaise: 18000, deliveryPaise: 2500 };
  const results = await Promise.allSettled([
    h.action(admin, paid, 5, "fixture-vendor-paid"),
    h.action(admin, paid, 5, "fixture-competing-payment"),
  ]);
  assert.equal(results[0].status, "fulfilled");
  assert.equal(results[1].status, "rejected");
  assert.equal(results[1].reason.status, 409);
  assert.equal((await h.action(admin, paid, 5, "fixture-vendor-paid")).replayed, true);
  const financial = h.events.filter(event => event.reference === "record_paid:bank:fixture-vendor");
  assert.equal(financial.length, 1);
  assert.equal(financial[0].state.hotelFood.paidPaise, 18000);
  assert.equal(financial[0].state.entitlement.paidPaise, 2500);
  assert.equal(h.order.total, 240);
});

test("delivery-only refund observes remaining combined tender after a prior food refund", async () => {
  const h = fixture();
  h.order.billingSnapshot.bill = { subtotalPaise: 6000, discountPaise: 0, bonusCreditPaise: 0, payablePaise: 4000, walletCreditPaise: 3000 };
  const administrator = { role: "admin", id: "admin-a" };
  await h.action(administrator, { type: "cancel", reason: "Synthetic cancellation" }, 0);
  const food = "0658056e-d5bf-4bce-a4e3-13b44df0bb33";
  const delivery = "0658056e-d5bf-4bce-a4e3-13b44df0bb34";
  h.gatewayRefunds.set(food, 3500);
  h.gatewayRefunds.set(delivery, 600);
  await h.action(administrator, { type: "record_refund", reference: "gateway:" + food, amountPaise: 0,
    reverseEntitlementPaise: 0, foodRefundPaise: 3500, reason: "Approved food refund" }, 1);
  const command = { type: "record_refund", reference: "gateway:" + delivery, amountPaise: 600,
    reverseEntitlementPaise: 0, reason: "Approved delivery allocation" };
  await assert.rejects(h.action(administrator, command, 2), /exceeds recorded customer tender/);
  const partial = await h.action(administrator, { ...command, amountPaise: 500 }, 2);
  assert.equal(partial.state.refundedDeliveryPaise, 500);
  assert.equal(partial.state.refundedFoodPaise, 3500);
  assert.equal(partial.order.total, 240);
});
