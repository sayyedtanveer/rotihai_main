const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

const moduleFixture = { exports: {} };
const js = ts.transpileModule(fs.readFileSync("shared/hybridDeliveryExecution.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
new Function("exports", js)(moduleFixture.exports);
const {
  initialHybridDeliveryState, transitionHybridDelivery, hybridDeliveryReconciliation,
} = moduleFixture.exports;

const partner = { role: "partner", id: "partner", chefId: "hotel" };
const admin = { role: "admin", id: "admin" };
const rider = { role: "rider", id: "rider-1" };
const rider2 = { role: "rider", id: "rider-2" };
const system = { role: "system", id: "worker" };
const customer = { role: "customer", id: "customer" };
const base = {
  version: 1, chefId: "hotel", quoteId: "quote", customerFeePaise: 3000, customerPayablePaise: 23000,
  hotelSubtotalPaise: 18000, hotelMinimumPaise: 20000, hotelCompensationPaise: 2500,
  confirmationTimeoutMinutes: 5, mode: "hybrid", pincode: "400070", agreements: {}, hotelBasis: null,
  customerRate: {}, riderRate: {},
  platformFallback: { riderPayoutPaise: 2200, sponsor: null, maxShortfallPaise: 0, payoutCeilingPaise: 3500 },
};
const origin = Date.parse("2026-12-03T08:00:00Z");

function harness(overrides = {}) {
  const snapshot = Object.freeze({ ...base, ...overrides });
  let state = initialHybridDeliveryState();
  let revision = 0;
  function run(actor, command, seconds = 0) {
    const result = transitionHybridDelivery(snapshot, state, {
      actor, command, now: new Date(origin + seconds * 1000), revision: revision + 1,
    });
    state = result.state;
    revision++;
    return result;
  }
  return { snapshot, get state() { return state; }, run, summary: () => hybridDeliveryReconciliation(snapshot, state) };
}

function hotelDelivery(h) {
  h.run(partner, { type: "accept_food", route: "hotel" });
  h.run(partner, { type: "confirm_hotel", commitmentReference: "hotel rider commitment" }, 299);
  h.run(partner, { type: "ready" }, 330);
  h.run(partner, { type: "hotel_pickup", commitmentReference: "hotel rider commitment" }, 350);
  h.run(admin, { type: "complete_hotel", evidenceReference: "verified proof of delivery" }, 400);
}

function claimAndPickup(h) {
  h.run(partner, { type: "accept_food", route: "platform" });
  h.run(rider, { type: "claim" }, 15);
  const assignmentRevision = h.state.assignmentRevision;
  h.run(rider, { type: "accept_rider", assignmentRevision }, 20);
  h.run(partner, { type: "ready" }, 60);
  h.run(rider, { type: "pickup", assignmentRevision }, 70);
  return assignmentRevision;
}

test("₹180 payable to hotel food with ₹200 minimum earns the independent ₹25 delivery compensation", () => {
  const h = harness();
  h.run(partner, { type: "accept_food" });
  assert.equal(h.state.confirmationDeadline, new Date(origin + 300000).toISOString());
  assert.equal(h.state.entitlement, null);
  h.run(partner, { type: "confirm_hotel", commitmentReference: "hotel rider commitment" }, 299);
  assert.equal(h.summary().pendingEntitlementPaise, 2500);
  assert.throws(() => h.run(rider, { type: "claim" }, 299), { code: "HYBRID_PLATFORM_OFFER_CLOSED" });
  h.run(partner, { type: "ready" }, 330);
  h.run(partner, { type: "hotel_pickup", commitmentReference: "hotel rider commitment" }, 350);
  assert.throws(() => h.run(partner, { type: "complete_hotel", evidenceReference: "customer said yes" }, 400), { status: 403 });
  h.run(admin, { type: "complete_hotel", evidenceReference: "verified proof" }, 400);
  assert.equal(h.summary().hotelDeliveryPaise, 2500);
  assert.equal(h.summary().riderDeliveryPaise, 0);
  assert.equal(h.summary().grossDeliveryBalancePaise, 500);
  assert.equal(h.summary().customerPayablePaise, 23000);
  assert.throws(() => h.run(admin, { type: "complete_hotel", evidenceReference: "verified proof" }, 401), { code: "HYBRID_COMPLETION_CONFLICT" });
});

test("exact ₹100 minimum and above-minimum hotel deliveries earn zero additional compensation", () => {
  for (const hotelSubtotalPaise of [10000, 20100]) {
    const h = harness({ hotelMinimumPaise: 10000, hotelSubtotalPaise, hotelCompensationPaise: 0 });
    hotelDelivery(h);
    assert.equal(h.summary().hotelDeliveryPaise, 0);
    assert.equal(h.summary().grossDeliveryBalancePaise, 3000);
    assert.throws(() => h.run(admin, { type: "record_paid", reference: "payout-zero" }, 500), { code: "HYBRID_SETTLEMENT_CONFLICT" });
  }
});

test("at exactly five minutes timeout wins and only approved rider fallback may proceed", () => {
  const h = harness({ hotelSubtotalPaise: 19900 });
  h.run(partner, { type: "accept_food" });
  assert.throws(() => h.run(system, { type: "timeout" }, 299), { code: "HYBRID_TIMEOUT_NOT_DUE" });
  assert.throws(() => h.run(partner, { type: "confirm_hotel", commitmentReference: "late rider" }, 300),
    { code: "HYBRID_HOTEL_CONFIRMATION_CLOSED" });
  assert.equal(h.run(system, { type: "timeout" }, 300).offerOpened, true);
  assert.equal(h.state.route, "platform_offer");
  assert.throws(() => h.run(system, { type: "timeout" }, 301), { code: "HYBRID_TIMEOUT_NOT_DUE" });
  assert.throws(() => h.run(partner, { type: "confirm_hotel", commitmentReference: "late rider" }, 301),
    { code: "HYBRID_HOTEL_CONFIRMATION_CLOSED" });
});

test("hotel decline voids its pending exposure and only the authorized ₹22 rider earns", () => {
  const h = harness();
  h.run(partner, { type: "accept_food" });
  h.run(partner, { type: "confirm_hotel", commitmentReference: "hotel courier" }, 30);
  h.run(partner, { type: "request_platform", reason: "Hotel rider became unavailable" }, 31);
  assert.equal(h.state.entitlement, null);
  h.run(rider, { type: "claim" }, 40);
  assert.throws(() => h.run(rider2, { type: "claim" }, 40), { code: "HYBRID_PLATFORM_OFFER_CLOSED" });
  const assignmentRevision = h.state.assignmentRevision;
  h.run(rider, { type: "accept_rider", assignmentRevision }, 41);
  assert.throws(() => h.run(rider, { type: "pickup", assignmentRevision }, 42), { code: "HYBRID_PICKUP_CONFLICT" });
  h.run(partner, { type: "ready" }, 43);
  h.run(rider, { type: "pickup", assignmentRevision }, 44);
  h.run(rider, { type: "deliver", assignmentRevision }, 60);
  assert.throws(() => h.run(rider, { type: "deliver", assignmentRevision }, 60), { code: "HYBRID_STALE_ASSIGNMENT" });
  assert.equal(h.summary().riderDeliveryPaise, 2200);
  assert.equal(h.summary().hotelDeliveryPaise, 0);
  assert.equal(h.summary().grossDeliveryBalancePaise, 800);
});

test("unfunded or above-cap shortfall enters exception and authorized internal subsidy is not revenue", () => {
  const payout = { ...base.platformFallback, riderPayoutPaise: 3500, maxShortfallPaise: 500 };
  for (const platformFallback of [payout, { ...payout, sponsor: "platform", maxShortfallPaise: 499 },
    { ...payout, sponsor: "platform", payoutCeilingPaise: 3400 }]) {
    const h = harness({ platformFallback });
    h.run(partner, { type: "accept_food", route: "platform" });
    assert.equal(h.state.route, "exception");
    assert.equal(h.state.entitlement, null);
  }
  const h = harness({ platformFallback: { ...payout, sponsor: "platform" } });
  const assignmentRevision = claimAndPickup(h);
  h.run(rider, { type: "deliver", assignmentRevision }, 80);
  assert.equal(h.summary().riderDeliveryPaise, 3500);
  assert.equal(h.summary().grossDeliveryBalancePaise, -500);
  assert.equal(h.summary().authorizedRiderShortfallPaise, 500);
  assert.equal(h.summary().balanceIfAuthorizedExternalFundingCollectedPaise, -500);
});

test("hotel-only missing basis remains a recoverable exception without platform dispatch", () => {
  const h = harness({ mode: "hotel_only", hotelSubtotalPaise: null, hotelCompensationPaise: null, platformFallback: null });
  assert.throws(() => h.run(partner, { type: "accept_food", route: "hotel" }), { code: "HYBRID_HOTEL_UNAVAILABLE" });
  h.run(partner, { type: "accept_food" });
  assert.equal(h.state.route, "exception");
  assert.ok(h.state.foodAcceptedAt);
  assert.throws(() => h.run(admin, { type: "retry_platform", reason: "manual escalation" }), { code: "HYBRID_PLATFORM_RETRY_UNAVAILABLE" });
});

test("offer expiry produces explicit exception and authorized retry opens a new window", () => {
  const h = harness();
  h.run(partner, { type: "accept_food", route: "platform" });
  assert.throws(() => h.run(rider, { type: "claim" }, 600), { code: "HYBRID_PLATFORM_OFFER_CLOSED" });
  h.run(system, { type: "expire_offer" }, 600);
  assert.equal(h.state.route, "exception");
  assert.throws(() => h.run(partner, { type: "retry_platform", reason: "retry" }, 610), { status: 403 });
  assert.equal(h.run(admin, { type: "retry_platform", reason: "retry" }, 610).offerOpened, true);
  assert.equal(h.state.offerDeadline, new Date(origin + 1210000).toISOString());
});

test("rider replacement invalidates previous token and rider identity", () => {
  const h = harness();
  h.run(partner, { type: "accept_food", route: "platform" });
  h.run(rider, { type: "claim" }, 20);
  const oldAssignment = h.state.assignmentRevision;
  h.run(admin, { type: "assign_rider", riderId: rider2.id, reason: "First rider unavailable" }, 30);
  const newAssignment = h.state.assignmentRevision;
  assert.notEqual(oldAssignment, newAssignment);
  assert.throws(() => h.run(rider, { type: "accept_rider", assignmentRevision: oldAssignment }, 35),
    { code: "HYBRID_STALE_ASSIGNMENT" });
  assert.throws(() => h.run(rider, { type: "accept_rider", assignmentRevision: newAssignment }, 35), { status: 403 });
  h.run(rider2, { type: "accept_rider", assignmentRevision: newAssignment }, 36);
  h.run(partner, { type: "ready" }, 39);
  h.run(rider2, { type: "pickup", assignmentRevision: newAssignment }, 40);
  assert.throws(() => h.run(admin, { type: "assign_rider", riderId: rider.id, reason: "try after pickup" }, 41),
    { code: "HYBRID_PLATFORM_OFFER_CLOSED" });
  h.run(rider2, { type: "deliver", assignmentRevision: newAssignment }, 45);
  assert.equal(h.state.entitlement.recipientId, rider2.id);
});

test("cancel before pickup voids a pending entitlement; cancellation after pickup requires Admin", () => {
  const before = harness();
  before.run(partner, { type: "accept_food", route: "platform" });
  before.run(rider, { type: "claim" }, 10);
  before.run(customer, { type: "cancel", reason: "Customer cancelled before pickup" }, 15);
  assert.equal(before.state.entitlement.status, "voided");
  assert.equal(before.state.cancellation.afterPickup, false);

  const after = harness();
  claimAndPickup(after);
  assert.throws(() => after.run(customer, { type: "cancel", reason: "Customer cancelled" }, 80),
    { code: "HYBRID_CANCELLATION_CONFLICT" });
  after.run(admin, { type: "cancel", reason: "Delivery exception reviewed" }, 81);
  assert.equal(after.state.cancellation.afterPickup, true);
  assert.equal(after.summary().riderDeliveryPaise, 0);
});

test("partial and full refunds use a separate immutable bill basis and cap net earning reversals", () => {
  const h = harness();
  hotelDelivery(h);
  h.run(admin, { type: "record_paid", reference: "payment-reference" }, 420);
  h.run(admin, { type: "record_refund", reference: "refund-first", amountPaise: 1200, reverseEntitlementPaise: 1000, reason: "Partial refund" }, 430);
  assert.equal(h.state.entitlement.status, "paid");
  assert.equal(h.summary().hotelDeliveryPaise, 1500);
  assert.equal(h.summary().grossDeliveryBalancePaise, 300);
  h.run(admin, { type: "record_refund", reference: "refund-second", amountPaise: 1800, reverseEntitlementPaise: 1500, reason: "Remainder" }, 440);
  assert.equal(h.state.entitlement.status, "reversed");
  assert.equal(h.summary().customerPayablePaise, 23000);
  assert.equal(h.summary().customerFeePaise, 3000);
  assert.equal(h.summary().refundedDeliveryPaise, 3000);
  assert.equal(h.summary().recordedPaidPaise, 2500);
  assert.equal(h.summary().reversedEntitlementPaise, 2500);
  assert.throws(() => h.run(admin, { type: "record_refund", reference: "refund-third", amountPaise: 1,
    reverseEntitlementPaise: 0, reason: "Over-refund" }, 450), { code: "HYBRID_REFUND_CONFLICT" });
});

test("unrelated partners and customers cannot participate in hotel or rider decisions", () => {
  const h = harness();
  assert.throws(() => h.run({ ...partner, chefId: "other" }, { type: "accept_food" }), { status: 403 });
  assert.throws(() => h.run(customer, { type: "accept_food" }), { status: 403 });
  assert.throws(() => h.run(customer, { type: "claim" }), { status: 403 });
});

test("only Admin may dispute hotel evidence and the dispute does not earn an entitlement", () => {
  const h = harness();
  h.run(partner, { type: "accept_food", route: "hotel" });
  h.run(partner, { type: "confirm_hotel", commitmentReference: "fixture commitment" }, 20);
  const dispute = { type: "dispute_hotel_evidence", reason: "Missing arrival evidence" };
  assert.throws(() => h.run(admin, dispute, 25), { code: "HYBRID_EVIDENCE_REVIEW_UNAVAILABLE" });
  h.run(partner, { type: "ready" }, 40);
  h.run(partner, { type: "hotel_pickup", commitmentReference: "fixture commitment" }, 45);
  assert.throws(() => h.run(partner, dispute, 49), { status: 403 });
  h.run(admin, dispute, 50);
  assert.equal(h.state.hotelEvidenceDispute.reason, dispute.reason);
  assert.equal(h.summary().pendingEntitlementPaise, 2500);
  assert.equal(h.summary().hotelDeliveryPaise, 0);
  h.run(admin, { type: "complete_hotel", evidenceReference: "Checked proof reference" }, 60);
  assert.equal(h.state.hotelEvidenceDispute, null);
  assert.equal(h.summary().hotelDeliveryPaise, 2500);
});
