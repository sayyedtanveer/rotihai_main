const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

function adminRouteFixture() {
  const file = "server/hybridDeliveryRoutes.ts";
  const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const order = { id: "proof-fixture", chefId: "hotel-fixture", status: "out_for_delivery" };
  const calls = [];
  const broadcast = [];
  const registered = new Map();
  const manager = () => {};
  const dependencies = {"./hostedQaPolicy":require("tsx/cjs/api").require("../server/hostedQaPolicy.ts", __filename),
    zod: require("zod"),
    "@shared/hybridDeliveryExecution": {},
    "@shared/db": {},
    "./hybridDeliveryConsent": {},
    "./hybridDeliveryAgreementRoutes": { registerHybridDeliveryAgreementRoutes() {} },
    "./adminAuth": { requireAdminOrManager: () => manager, requireSuperAdmin: () => () => {} },
    "./partnerAuth": { requirePartner: () => () => {} },
    "./storage": { storage: {
      getOrderById: async () => order,
      completeReferralOnFirstOrder: async () => {},
    } },
    "./hybridDeliveryEngine": {
      hybridManaged: () => true,
      getHybridDelivery: async () => ({ revision: 6 }),
      hybridDeliveryRuntimeRequested: () => false,
      HybridDeliveryError: class extends Error {
        constructor(status, code, message) {
          super(message);
          Object.assign(this, { status, code });
        }
      },
      applyHybridDelivery: async (_id, request) => {
        calls.push(request);
        return { order, state: { route: "completed" }, revision: 7, replayed: false };
      },
    },
    "./websocket": { broadcastOrderUpdate: value => broadcast.push(value) },
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)(id => {
    assert.ok(Object.hasOwn(dependencies, id), "Unexpected fixture import " + id);
    return dependencies[id];
  }, module, module.exports);
  module.exports.registerHybridDeliveryRoutes({
    get() {},
    post(path, ...handlers) { registered.set(path, handlers); },
  });
  const [auth, handler] = registered.get("/api/admin/orders/:orderId/hybrid-delivery");
  assert.equal(auth, manager);
  async function complete(command) {
    const response = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(value) { this.body = value; },
    };
    await handler({
      params: { orderId: order.id }, admin: { adminId: "reviewer-fixture" },
      body: { expectedRevision: 6, operationId: "manual-review-fixture", command },
    }, response);
    return response;
  }
  return { complete, calls, broadcast, hybridDrainPermitted: module.exports.hybridDrainPermitted };
}

test("Admin completion requires explicit manual evidence review at the HTTP boundary", async () => {
  const fixture = adminRouteFixture();
  const command = { type: "complete_hotel", evidenceReference: "external-proof-fixture" };
  for (const body of [command, { ...command, evidenceReviewed: false }, { ...command, evidenceReviewed: "true" }]) {
    const reply = await fixture.complete(body);
    assert.equal(reply.statusCode, 400);
    assert.equal(reply.body.code, "HYBRID_INVALID_COMMAND");
  }
  assert.equal(fixture.calls.length, 0);
  assert.equal(fixture.broadcast.length, 0);

  const verified = await fixture.complete({ ...command, evidenceReviewed: true });
  assert.equal(verified.statusCode, 200);
  assert.equal(verified.body.expectedRevision, 7);
  assert.deepEqual(fixture.calls, [{
    expectedRevision: 6, operationId: "manual-review-fixture",
    actor: { role: "admin", id: "reviewer-fixture" }, command,
  }]);
});

test("approved nonproduction drain is independent of new enrollment", () => {
  const { hybridDrainPermitted } = adminRouteFixture();
  const values = { NODE_ENV: "development", ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED: "false",
    ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED: "true", ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED: "true" };
  const original = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  try {
    Object.assign(process.env, values);
    assert.equal(hybridDrainPermitted(), true);
    delete process.env.ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED;
    assert.equal(hybridDrainPermitted(), true);
    process.env.ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED = "false";
    assert.equal(hybridDrainPermitted(), false);
    process.env.ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED = "true";
    process.env.NODE_ENV = "production";
    assert.equal(hybridDrainPermitted(), false);
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
