const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

function load(file) {
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function("exports", code)(exports);
  return exports;
}

test("legacy Partner order snapshots require a complete saved Hotel basis", () => {
  const { partnerOrderView } = load("server/partnerOrderView.ts");
  const first = { id: "dish", price: 110, hotelPrice: 100, quantity: 2 };
  assert.equal(partnerOrderView({ items: [first] }).partnerTotal, 200);
  for (const hotelPrice of [undefined, 0, -1]) {
    const missing = { ...first, hotelPrice };
    assert.equal(partnerOrderView({ items: [first, missing] }).partnerTotal, null);
    assert.equal(missing.price, 110);
  }
  const managed = partnerOrderView({ billingSnapshot: { hybridDeliveryVersion: 1 }, items: [first] });
  assert.equal(managed.partnerTotal, undefined);
  assert.equal(managed.items[0].hotelPrice, undefined);
});

test("legacy earnings exposes verified spread without changing historical totals", async () => {
  const source = fs.readFileSync("server/storage.ts", "utf8");
  const ast = ts.createSourceFile("storage.ts", source, ts.ScriptTarget.ES2022, true);
  let method;
  function visit(node) {
    if (ts.isMethodDeclaration(node) && node.name.getText(ast) === "getRothiaiEarningsReport") method = node;
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(method);
  const date = new Date("2026-12-07T08:00:00Z");
  const order = { id: "qa", createdAt: date, deliveryFee: 30, discount: 0, walletAmountUsed: 0,
    items: [{ price: 110, hotelPrice: 100, quantity: 2 }, { price: 50, quantity: 1 }] };
  const db = { query: { orders: { findMany: async () => [order] }, referrals: { findMany: async () => [] } } };
  const compiled = ts.transpileModule("result = ({" + method.getText(ast) + "});", {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const report = new Function("db", "hybridManaged", "let result; " + compiled + ";return result;")(db, () => false);
  const result = await report.getRothiaiEarningsReport(date, date);
  assert.equal(result.breakdown.foodPriceDifference, 20);
  assert.equal(result.breakdown.itemsMissingHotelBasis, 1);
  assert.equal(result.breakdown.platformCommission, 70);
  assert.equal(result.grossRothiaiEarnings, 100);
});
