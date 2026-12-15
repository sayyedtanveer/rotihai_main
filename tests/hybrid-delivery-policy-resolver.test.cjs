const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function load(file, dependencies = {}, env = {}) {
  const result = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const loaded = { exports: {} };
  new Function("require", "module", "exports", "process", result.outputText)(
    name => name==="./businessSwitchState"?require("tsx/cjs/api").require("../server/businessSwitchState.ts",__filename):Object.hasOwn(dependencies, name) ? dependencies[name] : require(name), loaded, loaded.exports, { env },
  );
  return loaded.exports;
}

function resolver(env = {}) {
  const deps = {
    "./hostedQaPolicy": load("server/hostedQaPolicy.ts", {}, env),
    "@shared/db": {},
    "@shared/schema": { chefs: {}, hybridDeliveryPolicyRevisions: {} },
    "@shared/deliveryUtils": { ordinaryDeliveryPricingVersion: () => env.ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED === "true" ? 2 : 1 },
    "@shared/hybridDeliveryPolicy": load("shared/hybridDeliveryPolicy.ts"),
    "./billing": { hotelMinimumEligibility: (subtotal, minimum) =>
      subtotal === null ? "unavailable" : subtotal >= minimum ? "met" : "below_minimum" },
    "./storage": {},
    "./hybridDeliveryConsent": {},
    "drizzle-orm": { eq: () => null, sql: (...args) => args },
  };
  return load("server/hybridDeliveryPolicyResolver.ts", deps, env);
}

const now = new Date("2026-12-05T11:00:00Z");
const yesterday = "2026-12-04T00:00:00Z";
const future = "2026-12-06T00:00:00Z";
const stamp = { status: "approved", effectiveAt: yesterday, createdAt: yesterday, approvedBy: "admin", version: 1 };
const business = {
  ...stamp, kind: "businessType", key: "restaurant", id: "business",
  config: { allowedModes: ["hotel_only", "hybrid", "platform_only"], platformRiderEligible: true, selfDeliveryEligible: true },
};
const hotel = {
  ...stamp, kind: "hotelPayout", key: "direct", id: "hotel",
  config: { agreementRef: "hotel agreement", belowMinimumPaise: 2500, maxPayoutPaise: 2500, slabOverrides: [] },
};
const funding = {
  ...stamp, kind: "riderFunding", key: "default", id: "funding",
  config: { fundingAgreementRef: "platform agreement", sponsor: "platform", maxShortfallPaise: 500 },
};
const vendor = {
  ...stamp, kind: "vendor", key: "chef-id", id: "vendor",
  config: { mode: "hybrid", selfDeliveryEnabled: true, minimumOrderPaise: 20000, allowPaidBelowMinimum: true,
    confirmationTimeoutMinutes: 5, selfDeliveryRadiusKm: 4, platformFallbackAllowed: true,
    fallbackPayoutCeilingPaise: 3500, hotelPayoutPolicyKey: hotel.key },
  references: { businessType: {id: business.id, version: 1}, hotelPayout: {id: hotel.id, version: 1},
    riderFunding: {id: funding.id, version: 1} },
};
const chef = { id: vendor.key, chefType: "restaurant", maxDeliveryDistanceKm: 6, servicePincodes: ["400070"] };
const rider = { id: "rider-rate", payoutAmount: 22, pincode: "400070", minDistance: "0", maxDistance: "6", updatedAt: yesterday };
function request(hotelSubtotalPaise = 18000, quantity = 1) {
  return {
    at: now, chef: { ...chef }, policies: structuredClone([business, hotel, funding, vendor]), quoteId: "validated-quote",
    riderRate: { ...rider },
    quote: {
      input: { chefId: chef.id, pincode: "400070" },
      items: [{ id: "meal", variantId: "large", quantity }],
      distance: { rawDistanceKm: 3.25, billingDistanceKm: 4.88, multiplier: 1.5 },
      bill: { deliveryFeePaise: 3000, payablePaise: 27000 },
      delivery: { pricingVersion: 2, rate: { id: "customer-rate", price: 30 } },
      privatePricing: { businessType: "restaurant", schemaVersion: 1, hotelSubtotalPaise,
        lines: [{ productId: "meal", variantId: "large", quantity, source: "variant",
          agreedUnitPricePaise: hotelSubtotalPaise / quantity, agreedLinePricePaise: hotelSubtotalPaise }] },
    },
  };
}

test("runtime OFF has no queries; requested runtime requires pricing V2 and explicit nonproduction verification", async () => {
  const noReads = new Proxy({}, { get() { throw Error("Unexpected database operation"); } });
  assert.equal(await resolver().resolveHybridForOrder(noReads, "ignored", request().quote), undefined);
  await assert.rejects(resolver({ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED: "true"})
    .resolveHybridForOrder(noReads, "ignored", request().quote), { code: "HYBRID_PREREQUISITES_UNAVAILABLE" });
  let readiness = 0;
  const tx = { select: () => ({ from: () => ({ where: async () => [chef] }) }),
    execute: async () => { readiness++; return { rows: [{ready: false}] }; } };
  const env = { NODE_ENV: "production", ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED: "true",
    ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED: "true", ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED: "true" };
  await assert.rejects(resolver(env).resolveHybridForOrder(tx, "ignored", request().quote), {code: "HYBRID_PREREQUISITES_UNAVAILABLE"});
  assert.equal(readiness, 0);
  await assert.rejects(resolver({...env, NODE_ENV:"test"}).resolveHybridForOrder(tx, "ignored", request().quote),
    {code: "HYBRID_PREREQUISITES_UNAVAILABLE"});
  assert.equal(readiness, 1);
});

test("Home Chef, unknown type, disabled override and absent policies leave the existing platform path", () => {
  const { resolveHybridExecutionSnapshot: resolve } = resolver();
  for (const chefType of ["home", "caterer", null]) {
    const input = request();
    input.chef.chefType = chefType;
    assert.equal(resolve(input), undefined);
  }
  const input = request();
  input.policies = [];
  assert.equal(resolve(input), undefined);
  input.policies = [business, hotel, funding, vendor, {...vendor, version: 2, status: "disabled", effectiveAt: null}];
  assert.equal(resolve(input), undefined);
});

test("drafts and upcoming revisions do not override an effective approval; disable becomes effective exactly on schedule", () => {
  const { effectiveHybridPolicy } = resolver();
  const upcoming = { ...vendor, version: 4, effectiveAt: future };
  const disabled = { ...vendor, version: 3, status: "disabled", effectiveAt: "2026-12-05T11:00:01Z" };
  const draft = { ...vendor, version: 2, status: "draft" };
  assert.equal(effectiveHybridPolicy([upcoming, disabled, draft, vendor], "vendor", chef.id, now).version, 1);
  assert.equal(effectiveHybridPolicy([upcoming, disabled, draft, vendor], "vendor", chef.id,
    new Date("2026-12-05T11:00:01Z")), undefined);
  assert.equal(effectiveHybridPolicy([upcoming, disabled, draft, vendor], "vendor", chef.id,
    new Date(future)).version, 4);
});

test("agreed ₹180 variant on ₹200 minimum selects ₹25 independently of ₹30 charge and ₹22 rider", () => {
  const { resolveHybridExecutionSnapshot: resolve } = resolver();
  const snapshot = resolve(request());
  assert.equal(snapshot.hotelSubtotalPaise, 18000);
  assert.equal(snapshot.hotelMinimumPaise, 20000);
  assert.equal(snapshot.hotelCompensationPaise, 2500);
  assert.equal(snapshot.customerFeePaise, 3000);
  assert.equal(snapshot.platformFallback.riderPayoutPaise, 2200);
  assert.equal(snapshot.confirmationTimeoutMinutes, 5);
  assert.equal(snapshot.customerPayablePaise, 27000);
  assert.equal(snapshot.hotelBasis.lines[0].source, "variant");
  assert.equal(snapshot.customerRate.id, "customer-rate");
  assert.equal(snapshot.riderRate.id, "rider-rate");
});

test("₹100/₹200 thresholds are inclusive; ₹1 below uses the independent agreement and variant quantity is exact", () => {
  const { resolveHybridExecutionSnapshot: resolve } = resolver();
  for (const minimum of [10000, 20000]) {
    for (const decrement of [0, 100]) {
      const input = request(minimum - decrement);
      input.policies.find(row => row.kind === "vendor").config.minimumOrderPaise = minimum;
      assert.equal(resolve(input).hotelCompensationPaise, decrement ? 2500 : 0);
    }
  }
  const snapshot = resolve(request(36000, 2));
  assert.equal(snapshot.hotelSubtotalPaise, 36000);
  assert.equal(snapshot.hotelCompensationPaise, 0);
});

test("missing selected variant basis or hotel radius only permits approved platform fallback", () => {
  const { resolveHybridExecutionSnapshot: resolve } = resolver();
  const invalidBasis = request();
  invalidBasis.quote.privatePricing.lines[0].variantId = null;
  assert.equal(resolve(invalidBasis).hotelCompensationPaise, null);
  assert.equal(resolve(invalidBasis).hotelSubtotalPaise, null);
  const outside = request();
  outside.quote.distance.rawDistanceKm = 5;
  assert.equal(resolve(outside).hotelCompensationPaise, null);
  const only = outside.policies.find(row => row.kind === "vendor");
  only.config.mode = "hotel_only";
  only.config.platformFallbackAllowed = false;
  only.config.fallbackPayoutCeilingPaise = null;
  assert.throws(() => resolve(outside), { code: "HYBRID_ROUTE_UNAVAILABLE" });
});

test("₹35 rider against ₹30 customer fee requires exact pinned funding, and hotel subsidies are fail-closed", () => {
  const { resolveHybridExecutionSnapshot: resolve } = resolver();
  const input = request();
  input.riderRate.payoutAmount = 35;
  assert.deepEqual(resolve(input).platformFallback, {riderPayoutPaise:3500,sponsor:"platform",maxShortfallPaise:500,payoutCeilingPaise:3500});
  input.policies.find(row => row.kind === "riderFunding").config.maxShortfallPaise = 499;
  assert.equal(resolve(input).platformFallback, null);
  const payout = input.policies.find(row => row.kind === "hotelPayout");
  payout.config.belowMinimumPaise = 3500;
  payout.config.maxPayoutPaise = 3500;
  assert.throws(() => resolve(input), { code: "HYBRID_ROUTE_UNAVAILABLE" });
});

test("approved dependency pins survive later payout revisions but revocation blocks older pins", () => {
  const { resolveHybridExecutionSnapshot: resolve } = resolver();
  const input = request();
  input.policies.push({...hotel, version: 2, config: {...hotel.config, belowMinimumPaise: 2300}});
  const accepted = resolve(input);
  assert.equal(accepted.hotelCompensationPaise, 2500);
  assert.equal(accepted.agreements.hotelPayout.version, 1);
  input.policies.push({...hotel, version: 3, status:"disabled", effectiveAt:null});
  assert.equal(resolve(input).hotelCompensationPaise, null);
  assert.equal(accepted.hotelCompensationPaise, 2500);
});

test("a payout scoped to the exact customer slab is pinned with the effective billing distance", () => {
  const { resolveHybridExecutionSnapshot: resolve } = resolver();
  const input = request();
  input.policies.find(row => row.kind === "hotelPayout").config.slabOverrides =
    [{deliverySettingId: "customer-rate", amountPaise: 2300}, {deliverySettingId: "other", amountPaise: 1700}];
  const snapshot = resolve(input);
  assert.equal(snapshot.hotelCompensationPaise, 2300);
  assert.equal(snapshot.customerRate.billingDistanceKm, 4.88);
});
