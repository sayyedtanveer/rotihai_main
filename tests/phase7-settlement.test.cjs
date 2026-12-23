const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

function load(file, deps) {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    id => Object.hasOwn(deps, id) ? deps[id] : require(id), module, module.exports,
  );
  return module.exports;
}

const hybrid = load("shared/hybridDeliveryExecution.ts", {});
const admin = { role: "admin", id: "fixture-admin" };
const rider = { role: "rider", id: "fixture-rider" };
const partner = { role: "partner", id: "fixture-partner", chefId: "fixture-hotel" };
const snapshot = {
  chefId: partner.chefId, customerFeePaise: 3000, customerPayablePaise: 23000,
  mode: "hybrid", hotelSubtotalPaise: 18000, hotelMinimumPaise: 20000, hotelCompensationPaise: 2500,
  confirmationTimeoutMinutes: 5,
  platformFallback: { riderPayoutPaise: 2200, maxShortfallPaise: 0, payoutCeilingPaise: 2200, sponsor: null },
};
function scenario() {
  let state = hybrid.initialHybridDeliveryState();
  let revision = 0;
  const run = (actor, command) => {
    state = hybrid.transitionHybridDelivery(snapshot, state, {
      actor, command, now: new Date(Date.UTC(2026, 11, 3, 10, 0, revision)), revision: ++revision,
    }).state;
    return hybrid.hybridDeliveryReconciliation(snapshot, state);
  };
  const hotelDelivered = () => {
    run(partner, { type: "accept_food", route: "hotel" });
    run(partner, { type: "confirm_hotel", commitmentReference: "fixture" });
    run(partner, { type: "ready" });
    run(partner, { type: "hotel_pickup", commitmentReference: "fixture" });
    return run(admin, { type: "complete_hotel", evidenceReference: "verified-fixture" });
  };
  return { run, hotelDelivered };
}

test("one hotel payable includes both saved food and earned delivery", () => {
  const s = scenario();
  let result = s.hotelDelivered();
  assert.equal(result.vendorPayablePaise, 20500);
  assert.equal(result.vendorOutstandingPaise, 20500);
  assert.equal(result.customerPayablePaise - result.vendorPayablePaise, 2500);
  result = s.run(admin, { type: "record_vendor_paid", reference: "bank:fixture-known", foodPaise: 18000, deliveryPaise: 2500 });
  assert.equal(result.vendorPaidPaise, 20500);
  assert.equal(result.vendorOutstandingPaise, 0);
  assert.equal(result.settlementStatus, "settled");
  assert.throws(() => s.run(admin, { type: "record_vendor_paid", reference: "bank:second-fixture", foodPaise: 18000, deliveryPaise: 2500 }),
    { code: "HYBRID_VENDOR_SETTLEMENT_CONFLICT" });
});

test("legacy delivery settlement alone cannot settle food and a paid reversal shows recovery", () => {
  const s = scenario();
  s.hotelDelivered();
  const delivery = s.run(admin, { type: "record_paid", reference: "bank:legacy-delivery" });
  assert.equal(delivery.vendorOutstandingPaise, 18000);
  assert.equal(delivery.settlementStatus, "outstanding");
  s.run(admin, { type: "record_vendor_paid", reference: "bank:food-only", foodPaise: 18000, deliveryPaise: 0 });
  const adjusted = s.run(admin, { type: "record_refund", reference: "adjustment:verified-fixture",
    amountPaise: 0, reverseEntitlementPaise: 0, reverseFoodPaise: 3000, reason: "Contractual missing item" });
  assert.equal(adjusted.hotelFood.paidPaise, 18000);
  assert.equal(adjusted.hotelFood.effectivePaise, 15000);
  assert.equal(adjusted.paidRecoveryPaise, 3000);
  assert.equal(adjusted.settlementStatus, "recovery_required");
  assert.throws(() => s.run(admin, { type: "record_refund", reference: "adjustment:too-much", amountPaise: 0,
    reverseEntitlementPaise: 0, reverseFoodPaise: 15001, reason: "Fixture" }), { code: "HYBRID_FOOD_ADJUSTMENT_CONFLICT" });
});

test("platform completion preserves separate hotel food and rider liabilities", () => {
  const { run } = scenario();
  run(partner, { type: "accept_food", route: "platform" });
  run(rider, { type: "claim" });
  run(rider, { type: "accept_rider", assignmentRevision: 2 });
  run(partner, { type: "ready" });
  run(rider, { type: "pickup", assignmentRevision: 2 });
  const result = run(rider, { type: "deliver", assignmentRevision: 2 });
  assert.equal(result.vendorOutstandingPaise, 18000);
  assert.equal(result.riderOutstandingPaise, 2200);
  const paid=run(admin,{type:"record_paid",reference:"bank:fixture-rider"});
  assert.equal(paid.riderOutstandingPaise,0);
  assert.equal(paid.riderPaidPaise,2200);
  assert.equal(paid.vendorOutstandingPaise,18000);
  assert.throws(()=>run(admin,{type:"record_paid",reference:"bank:duplicate"}),{code:"HYBRID_SETTLEMENT_CONFLICT"});
  const settled=run(admin,{type:"record_vendor_paid",reference:"bank:fixture-partner",foodPaise:18000,deliveryPaise:0});
  assert.equal(settled.settlementStatus,"settled");
  assert.equal(result.hotelDeliveryPaise, 0);
});

test("accepted cancellation stays unresolved until contract review", () => {
  const { run } = scenario();
  run(partner, { type: "accept_food", route: "hotel" });
  const cancelled = run(admin, { type: "cancel", reason: "Fixture cancelled" });
  assert.equal(cancelled.settlementStatus, "review_required");
  const reviewed = run(admin, { type: "review_cancelled_food", reference: "contract:fixture", earnedPaise: 1000, reason: "Verified contract" });
  assert.equal(reviewed.vendorOutstandingPaise, 1000);
  assert.throws(() => run(admin, { type: "review_cancelled_food", reference: "contract:duplicate", earnedPaise: 0, reason: "Fixture" }),
    { code: "HYBRID_FOOD_REVIEW_CONFLICT" });
});

function subscriptionFixture(options = {}) {
  const subscription = "sub";
  const delivery = "drop";
  const account = "rider";
  const day = new Date("2026-12-03T00:00:00Z");
  let state = {
    log: { id: delivery, subscriptionId: subscription, deliveryPersonId: account, status: "out_for_delivery", date: day },
    sub: { id: subscription, status: "active", isPaid: true, startDate: day, remainingDeliveries: 2, finalAmount: 630, deliveryHistory: [] },
    events: [],
  };
  let chain = Promise.resolve();
  let fail = options.fail === true;
  const names = { deliveryPersonnel: "rider", subscriptionDeliveryLogs: "log", subscriptions: "sub" };
  const sql = (strings, ...values) => ({ text: strings.join("?").trim(), values });
  const db = {
    execute: async () => ({ rows: [{ ready: options.schema !== false }] }),
    transaction(callback) {
      const turn = chain.then(async () => {
        const next = structuredClone(state);
        const tx = {
          select: () => ({ from: table => ({ where: () => ({ for: () => [table === "rider"
            ? { active: options.active !== false } : next[table]] }) }) }),
          update: table => ({ set: patch => ({ where: () => {
            Object.assign(next[table], patch);
            return { returning: () => [next[table]] };
          } }) }),
          async execute({ text, values }) {
            if (text.startsWith("SELECT a.payout_paise")) return { rows: options.agreed === false ? [] :
              [{ payout_paise: 2200, funded_drops: 2, due: options.due !== false }] };
            if (text.startsWith("SELECT 1 FROM subscription_rider_events")) return { rows: next.events };
            if (text.startsWith("SELECT count")) return { rows: [{ count: next.events.length }] };
            if (text.startsWith("SELECT date") || text.startsWith("SELECT set_config")) return { rows: [] };
            if (text.startsWith("INSERT INTO subscription_rider_events")) {
              if (fail) throw new Error("fixture event failure");
              next.events.push({ payout: values[3] });
              return { rows: [] };
            }
            throw new Error(text);
          },
        };
        const result = await callback(tx);
        state = next;
        return result;
      });
      chain = turn.catch(() => {});
      return turn;
    },
  };
  const service = load("server/subscriptionRiderSettlement.ts", {"./hostedQaPolicy":require("tsx/cjs/api").require("../server/hostedQaPolicy.ts", __filename),
    "@shared/db": { db, sql }, "@shared/schema": names, "drizzle-orm": { eq() {} },
    "@shared/hybridDeliveryExecution": hybrid, "./adminAuth": {}, "./hybridDeliveryRoutes": {}, "./payoutEvidence": {},
  });
  return {
    complete: (as = account) => service.completeCoveredSubscriptionDrop(delivery, subscription, as),
    get state() { return state; }, allowWrite() { fail = false; },
  };
}

test("approved prepaid drop earns exactly once, with no new customer charge", async () => {
  const f = subscriptionFixture();
  const [a, b] = await Promise.all([f.complete(), f.complete()]);
  assert.equal(a.status, "delivered");
  assert.equal(b.status, "delivered");
  assert.deepEqual(f.state.events, [{ payout: 2200 }]);
  assert.equal(f.state.sub.remainingDeliveries, 1);
  assert.equal(f.state.sub.finalAmount, 630);
  assert.equal(f.state.sub.deliveryHistory.length, 1);
});

test("covered drop enforces assignment and rolls back on event failure", async () => {
  const f = subscriptionFixture({ fail: true });
  await assert.rejects(f.complete("not-assigned"), { status: 403 });
  await assert.rejects(f.complete(), /fixture event failure/);
  assert.equal(f.state.log.status, "out_for_delivery");
  assert.equal(f.state.sub.remainingDeliveries, 2);
  assert.equal(f.state.events.length, 0);
  f.allowWrite();
  assert.equal((await f.complete()).status, "delivered");
  assert.equal(f.state.events.length, 1);
  await assert.rejects(subscriptionFixture({ due: false }).complete(), { status: 409 });
  assert.equal(await subscriptionFixture({ agreed: false }).complete(), undefined);
  assert.equal(await subscriptionFixture({ schema: false }).complete(), undefined);
});
