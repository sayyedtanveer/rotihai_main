const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

function load(file, dependencies = {}) {
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  const scopedRequire = name => {
    if (name==="./businessSwitchState") return require("tsx/cjs/api").require("../server/businessSwitchState.ts",__filename);
    if (name==="@shared/operationsGuide") return require("tsx/cjs/api").require("../shared/operationsGuide.ts",__filename);
    if (name==="express") return require("express");
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    if (["zod", "node:crypto"].includes(name)) return require(name);
    throw new Error("Unexpected dependency in database-free test: " + name);
  };
  new Function("require", "module", "exports", code)(scopedRequire, module, module.exports);
  return module.exports;
}

const policy = load("server/businessOnboardingPolicy.ts");
const gst = load("server/businessGstCalculation.ts");

test("Partner drafts use an existing identity and require bank, FSSAI, menu and delivery review", () => {
  const draft = policy.draftInput.parse({ kind: "partner", subjectId: "chef-1" });
  const requirements = policy.onboardingRequirements(draft);
  for (const item of ["fssai_standing", "bank_beneficiary", "tax_profile", "menu_readiness", "delivery_configuration"]) {
    assert.ok(requirements.includes(item), item);
  }
  assert.equal(policy.draftInput.safeParse({ ...draft, fssaiVerified: true }).success, false);
});

test("motor vehicle requirements apply only to a Rider with that mode", () => {
  for (const mode of ["walking", "bicycle", "motor_vehicle"]) {
    const draft = policy.draftInput.parse({ kind: "rider", subjectId: "rider-1", mode });
    const requirements = policy.onboardingRequirements(draft);
    for (const item of ["driving_licence", "vehicle_registration", "vehicle_insurance", "pollution_certificate_review"]) {
      assert.equal(requirements.includes(item), mode === "motor_vehicle");
    }
    assert.ok(requirements.includes("rider_safety"));
  }
  assert.equal(policy.draftInput.safeParse({ kind: "rider", subjectId: "rider-1" }).success, false);
});

test("draft review requires valid edges and records the reason without any activation action", () => {
  const operationId = "17ce09b9-8499-4d9a-8415-7d425c41f029";
  const command = { revision: 2, operationId };
  assert.equal(policy.nextDraftState("draft", "submit"), "submitted");
  assert.equal(policy.nextDraftState("submitted", "start_review"), "under_review");
  assert.equal(policy.nextDraftState("under_review", "request_correction"), "needs_correction");
  assert.equal(policy.nextDraftState("needs_correction", "submit"), "submitted");
  assert.equal(policy.nextDraftState("rejected", "submit"), undefined);
  assert.equal(policy.draftCommand.safeParse({ ...command, action: "reject" }).success, false);
  assert.equal(policy.draftCommand.safeParse({ ...command, action: "reject", reason: "banking" }).success, true);
  assert.equal(policy.draftCommand.safeParse({ ...command, action: "activate" }).success, false);
});

function mockRoutes(transaction, env, reviewAccess = true) {
  const handlers = new Map();
  const middleware = () => {};
  const scopedRequire = {
    "@shared/db": { db: { transaction }, sql: (parts, ...values) => ({ text: parts.join("?"), values }) },
    "./hostedQaPolicy": load("server/hostedQaPolicy.ts"),
    "./businessReadiness": { hasAssistedIntake: async () => false },
    "./localQaOnboarding": {localQaState:async()=>null},
    "./adminAccessPolicy": {currentNamedAccess:async (_tx, actor, permission)=>{
      assert.equal(actor,"reviewer");
      assert.equal(permission,"onboarding.review");
      return reviewAccess;
    }},
    "./businessOnboardingPolicy": policy,
    "./adminAuth": { requireAdminOrManager: () => middleware },
    "./deliveryAuth": { hashPassword: () => assert.fail("Attaching a record must not issue a password") },
    "./adminHybridDelivery": { hybridDeliveryOn: () => false },
    "./cache": { invalidateCachePrefix: () => {} },
    "@shared/hybridDeliveryPolicy": load("shared/hybridDeliveryPolicy.ts"),
  };
  const register = load("server/businessOnboardingRoutes.ts", scopedRequire).registerBusinessOnboardingRoutes;
  const original = { ...process.env };
  try {
    Object.assign(process.env, env);
    register({
      get: (path, authorize, handle) => handlers.set("GET " + path, { authorize, handle }),
      post: (path, authorize, handle) => handlers.set("POST " + path, { authorize, handle }),
    });
  } finally {
    for (const key of Object.keys(env)) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  }
  return { handlers, middleware };
}

const route = "/api/admin/business-operations/onboarding";
function response() {
  return {
    statusCode: 200,
    status(value) { this.statusCode = value; return this; },
    json(value) { this.body = value; return this; },
    set() { return this; },
  };
}

test("onboarding routes are gated in production and use Admin/manager authorization in tests", () => {
  const disabled = mockRoutes(null, { NODE_ENV: "production", ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED: "true" });
  assert.equal(disabled.handlers.size, 2);
  assert.ok([...disabled.handlers.keys()].every(key => key.startsWith("GET ")));
  const enabled = mockRoutes(null, { NODE_ENV: "test", ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED: "true" });
  assert.equal(enabled.handlers.size, 4);
  for (const endpoint of enabled.handlers.values()) assert.equal(endpoint.authorize, enabled.middleware);
});

test("assisted creation checks the real record and commits the audit event only with an inserted case", async () => {
  for (const fixture of [
    { subject: undefined, result: 404, count: 1 },
    { subject: { is_active: true }, result: 409, count: 1 },
    { subject: { is_active: false }, result: 409, count: 2 },
    { subject: { is_active: false }, inserted: { id: "draft" }, result: 201, count: 3 },
  ]) {
    const queries = [];
    const { handlers } = mockRoutes(action => action({
      execute(query) {
        queries.push(query);
        const row = queries.length === 1 ? fixture.subject : fixture.inserted;
        return { rows: row ? [row] : [] };
      },
    }), { NODE_ENV: "test", ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED: "true" });
    const res = response();
    await handlers.get("POST " + route).handle({
      body: { kind: "rider", subjectId: "fixture", mode: "bicycle" },
      admin: { adminId: "reviewer" },
    }, res);
    assert.equal(res.statusCode, fixture.result);
    assert.equal(queries.length, fixture.count);
    assert.match(queries[0].text, /delivery_personnel.*FOR UPDATE/);
    if (fixture.result === 201) {
      assert.match(queries[2].text, /INSERT INTO public.business_onboarding_events/);
      assert.equal(queries[2].values[1], "reviewer");
    }
  }
});

test("case transitions lock revisions, replay the same decision and reject a conflicting reuse", async () => {
  const operationId = "17ce09b9-8499-4d9a-8415-7d425c41f029";
  for (const variant of ["new", "retry", "conflict", "stale"]) {
    const queries = [];
    const record = { id: operationId, revision: variant === "stale" ? 4 : 1, state: "draft" };
    const prior = variant === "retry" || variant === "conflict"
      ? { action: "submit", revision: 2, actor_id: variant === "conflict" ? "other" : "reviewer", reason: null }
      : undefined;
    const { handlers } = mockRoutes(action => action({
      execute(query) {
        queries.push(query);
        const stage = queries.length-1;
        const row = stage === 1 ? record : stage === 2 ? prior : { ...record, revision: 2, state: "submitted" };
        return { rows: row ? [row] : [] };
      },
    }), { NODE_ENV: "test", ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED: "true" });
    const res = response();
    await handlers.get("POST " + route + "/:id/actions").handle({
      params: { id: record.id }, body: { action: "submit", revision: 1, operationId }, admin: { adminId: "reviewer" },
    }, res);
    assert.equal(res.statusCode, variant === "new" || variant === "retry" ? 200 : 409);
    assert.match(queries[0].text,/pg_advisory_xact_lock_shared/);
    assert.match(queries[1].text,/FOR UPDATE/);
    assert.equal(queries.length, variant === "new" ? 5 : 3);
    if (variant === "retry") assert.equal(res.body.replayed, true);
  }
});

const approved = {
  id: "food", version: 1, supplyKey: "fixture_food", from: "2026-01-01", status: "approved",
  approvalReference: "fixture-decision", classificationCode: "fixture-code", rateBps: 500, inclusive: true,
  supplierId: "vendor", issuerId: "platform", liablePartyId: "platform", section95: true, itcRestricted: true,
};

test("GST calculations conserve an inclusive amount, split odd paise and support exclusive IGST", () => {
  const input = { rules: [approved], supplyKey: "fixture_food", supplyDay: "2026-02-01",
    grossPaise: 10600, eligibleDiscountPaise: 100, jurisdiction: "cgst_sgst" };
  const inclusive = gst.calculateGstLine(input);
  assert.equal(inclusive.taxablePaise, 10000);
  assert.equal(inclusive.totalPaise, 10500);
  assert.equal(inclusive.cgstPaise + inclusive.sgstPaise, 500);

  const odd = gst.calculateGstLine({ ...input, grossPaise: 1110 });
  assert.deepEqual([odd.cgstPaise, odd.sgstPaise], [24, 24]);
  const oddSplit = gst.calculateGstLine({ ...input, grossPaise: 1130 });
  assert.deepEqual([oddSplit.cgstPaise, oddSplit.sgstPaise], [24, 25]);

  const exclusive = gst.calculateGstLine({ ...input, rules: [{ ...approved, inclusive: false }], jurisdiction: "igst" });
  assert.equal(exclusive.totalPaise, 11025);
  assert.equal(exclusive.igstPaise, 525);
});

test("GST rule selection fails closed for missing or conflicting approval and uses effective supply day", () => {
  const older = { ...approved, until: "2026-11-01" };
  const newer = { ...approved, from: older.until, version: 2 };
  const resolve = (rules, day) => gst.resolveGstRule(rules, "fixture_food", day);
  assert.equal(resolve([older, newer], "2026-10-31").version, 1);
  assert.equal(resolve([older, newer], "2026-11-01").version, 2);
  assert.throws(() => resolve([approved, newer], "2026-11-01"), /exactly one/);
  assert.throws(() => resolve([{ ...approved, status: "draft" }], "2026-11-01"), /exactly one/);
  assert.throws(() => resolve([{ ...approved, approvalReference: "" }], "2026-11-01"), /incomplete/);
  assert.throws(() => resolve([approved], "2026-02-29"), /valid supply date/);
});

test("validated discount allocation conserves the exact amount and ignores ineligible and zero-value lines", () => {
  const lines = [
    { id: "b", grossPaise: 100, eligible: true },
    { id: "a", grossPaise: 100, eligible: true },
    { id: "fee", grossPaise: 100, eligible: false },
    { id: "free", grossPaise: 0, eligible: true },
  ];
  const allocation = gst.allocateGstDiscount(lines, 1);
  assert.equal(allocation.get("a"), 1);
  assert.equal(allocation.get("b"), 0);
  assert.equal(allocation.get("fee"), 0);
  assert.equal(allocation.get("free"), 0);
  assert.throws(() => gst.allocateGstDiscount(lines, 201), /exceeds/);
  assert.throws(() => gst.allocateGstDiscount([lines[0], lines[0]], 100), /unique/);
  assert.throws(() => gst.allocateGstDiscount(lines, 1.5), /whole paise/);
});

test("review permission denial precedes any onboarding case access", async () => {
  const queries = [];
  const {handlers} = mockRoutes(action => action({
    execute(query) { queries.push(query); return {rows:[]}; }
  }), {NODE_ENV:"test", ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED:"true"}, false);
  const id="17ce09b9-8499-4d9a-8415-7d425c41f029";
  const res=response();
  await handlers.get("POST "+route+"/:id/actions").handle({
    params:{id},body:{action:"submit",revision:1,operationId:id},admin:{adminId:"reviewer"}
  },res);
  assert.equal(res.statusCode,403);
  assert.equal(queries.length,1);
  assert.match(queries[0].text,/pg_advisory_xact_lock_shared/);
});
