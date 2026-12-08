const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

function menuFixture({ pending, state = "published", price = 110, variants = [] }) {
  const handlers = new Map();
  const app = Object.fromEntries(["get", "put", "post", "patch"].map(method =>
    [method, (path, ...chain) => handlers.set(method + " " + path, chain.at(-1))]));
  const writes = [];
  const tx = {
    async execute({ query, params }) {
      if (query.includes("business_onboarding_cases")) return { rows: [{ chef_id: "chef", chef_type: "restaurant" }] };
      if (query.includes("FROM public.chefs")) return { rows: [{ chef_type: "restaurant" }] };
      if (query.includes("FROM public.categories")) return { rows: [{ id: "category" }] };
      if (query.includes("FROM public.products") && query.includes("FOR UPDATE")) {
        if (!state) return { rows: [] };
        return { rows: [{
          partner_catalog_pending: pending, partner_catalog_revision: 2, partner_catalog_state: state,
          price, hotel_price: 80, image: "existing.jpg", has_variants: variants.length > 0,
        }] };
      }
      if (query.includes("FROM public.product_variants")) return { rows: variants };
      writes.push({ query, params });
      return { rows: [{ id: "saved" }] };
    },
  };
  class OtpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  const dependencies = {
    zod: require("zod"),
    "@shared/db": {
      db: { transaction: callback => callback(tx) },
      sql: (parts, ...params) => ({ query: parts.join("?"), params }),
    },
    "./adminAuth": { requireAdminOrManager: () => () => {} },
    "./cache": { invalidateCachePrefix() {} },
    "./onboardingPrivateData": {},
    "./imageService": {},
    "./partnerSelfOnboarding": { applicationPath: "/apply", selfOnboardingEnabled: () => true },
    "./services/customerOtp": { OtpError },
    "./catalogMetadata": { updateCatalogMetadata: () => ({}) },
    "./localQaOnboarding": { localQaState: async () => false },
  };
  const module = { exports: {} };
  const source = fs.readFileSync("server/partnerCatalogDrafts.ts", "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("require", "module", "exports", js)(name => dependencies[name], module, module.exports);
  module.exports.registerPartnerCatalogDrafts(app, async () => ({ editable: true, chefId: "chef" }), async () => {});
  return { writes, async save(body) {
    const res = { statusCode: 200, set() {}, status(code) { this.statusCode = code; return this; }, json(payload) { this.body = payload; } };
    await handlers.get("put /apply/menu")({ body }, res);
    return res;
  }, async approve(fields = {}) {
    const res = { statusCode: 200, set() {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; } };
    await handlers.get("post /api/admin/business-operations/onboarding/:id/menu/:productId")({
      params: { id: "765f9da2-f869-4b1e-bd16-caab8a34d831", productId: "dish" },
      admin: { adminId: "admin" }, body: { action: "approve", revision: 2, ...fields },
    }, res);
    return res;
  } };
}

const values = { name: "Dish", description: "Fresh food", categoryId: "category", price: 100,
  isVeg: true, fulfillmentMode: "inherit", preparationMinutes: 30 };
const pending = { values, state: "submitted", priceBasis: "hotel_agreed" };

test("saving a Hotel draft keeps its agreed amount out of the live selling price", async () => {
  const fixture = menuFixture({ state: null });
  const body = { id: "0140918a-70e4-4502-8923-d13805d289f1", revision: 0, values, submit: false };
  assert.equal((await fixture.save(body)).statusCode, 400);
  assert.equal((await fixture.save({ ...body, priceBasis: "hotel_agreed" })).statusCode, 200);
  const write = fixture.writes.find(row => row.query.includes("INSERT INTO public.products"));
  assert.equal(write.params[4], 0);
  const saved = JSON.parse(write.params.at(-1));
  assert.equal(saved.priceBasis, "hotel_agreed");
  assert.equal(saved.values.price, 100);
});

test("approving a Hotel price update keeps the existing customer price", async () => {
  const fixture = menuFixture({ pending });
  assert.equal((await fixture.approve()).statusCode, 200);
  const write = fixture.writes.find(row => row.query.includes("UPDATE public.products SET name="));
  assert.equal(write.params[2], 110);
  assert.equal(write.params[8], 100);
});

test("legacy pending Hotel prices need explicit review and private rows cannot reuse a draft price", async () => {
  const legacy = menuFixture({ pending: { values, state: "submitted" } });
  assert.equal((await legacy.approve({ hotelPrice: 100 })).statusCode, 400);
  const first = menuFixture({ pending, state: "private", price: 105 });
  assert.equal((await first.approve()).statusCode, 400);
  assert.equal((await first.approve({ customerPrice: 110 })).statusCode, 200);
});

test("each new Hotel size requires its own customer price and keeps its own agreed amount", async () => {
  const id = "0140918a-70e4-4502-8923-d13805d289f1";
  const fixture = menuFixture({ pending: { ...pending, values: { ...values, variants: [{ id, name: "Full", price: 180 }] } } });
  assert.equal((await fixture.approve()).statusCode, 400);
  assert.equal((await fixture.approve({ variantPrices: { [id]: { customerPrice: 200 } } })).statusCode, 200);
  const write = fixture.writes.find(row => row.query.includes("INSERT INTO public.product_variants"));
  assert.deepEqual(write.params, [id, "dish", "Full", 200, 180]);
});
