const { test } = require("node:test");
const assert = require("node:assert/strict");
require("tsx/cjs");
const { adminCapabilities, capabilityByKey, predefinedRoles, routeCapability, screenCapability } = require("../shared/adminCapabilities.ts");

test("predefined roles are unique and contain only available dependency-complete grants", () => {
  assert.equal(predefinedRoles.length, 12);
  assert.equal(new Set(predefinedRoles.map(role => role.id)).size, 12);
  assert.equal(new Set(adminCapabilities.map(item => item.key)).size, adminCapabilities.length);
  for (const role of predefinedRoles) {
    for (const key of role.permissions) {
      const item = capabilityByKey(key);
      assert.ok(item?.assignable, key);
      assert.ok(item.dependencies.every(dep => role.permissions.includes(dep)), key);
    }
  }
});

test("the editable Admin defaults include onboarding operations without finance or evidence-scanning privileges", () => {
  const { permissions } = predefinedRoles.find(role => role.id === "admin");
  for (const key of ["onboarding.view", "onboarding.create", "onboarding.review", "onboarding.invite",
    "onboarding.read_evidence", "onboarding.approve", "onboarding.moderate",
    "partners.view", "riders.view", "agreements.prepare", "agreements.approve", "agreements.publish"]) {
    assert.ok(permissions.includes(key), key);
  }
  for (const key of ["onboarding.scan", "onboarding.retention", "finance.approve", "finance.execute", "access.manage"]) {
    assert.ok(!permissions.includes(key), key);
  }
  const seed = require("node:fs").readFileSync("database/manual-migrations/admin-setup/07_ADMIN_ROLE_TEMPLATES.sql", "utf8")
    .split(/\r?\n/).find(line => line.startsWith("('admin',"));
  const stored = [...seed.match(/ARRAY\[(.+)\]/)[1].matchAll(/'([^']+)'/g)].map(([, key]) => key);
  assert.deepEqual(stored.sort(), [...permissions].sort());
});

test("route controls separate publishing, account management, approval and execution", () => {
  const expected = [
    ["GET", "/api/admin/payment-evidence/test-order", "payments.view"],
    ["POST", "/api/admin/business-operations/onboarding/agreements", "agreements.publish"],
    ["GET", "/api/admin/business-operations/agreements/workflow", "agreements.view"],
    ["GET", "/api/admin/business-operations/agreements/:id/acceptances", "agreements.view"],
    ["POST", "/api/admin/business-operations/agreements/drafts", "agreements.prepare"],
    ["PATCH", "/api/admin/business-operations/agreements/drafts/:id", "agreements.prepare"],
    ["POST", "/api/admin/business-operations/agreements/drafts/:id/submit", "agreements.prepare"],
    ["POST", "/api/admin/business-operations/agreements/drafts/:id/approve", "agreements.approve"],
    ["POST", "/api/admin/business-operations/agreements/drafts/:id/publish", "agreements.publish"],
    ["POST", "/api/admin/business-operations/onboarding/:id/activation", "onboarding.approve"],
    ["PUT", "/api/admin/business-operations/onboarding/:id/assisted/steps/legal_identity", "onboarding.create"],
    ["GET", "/api/admin/business-operations/onboarding/:id/assisted/service-areas", "onboarding.create"],
    ["POST", "/api/admin/business-operations/onboarding/:id/review", "onboarding.review"],
    ["POST", "/api/admin/business-operations/onboarding/:id/actions", "onboarding.review"],
    ["POST", "/api/admin/business-operations/onboarding/:id/local-qa/review", "onboarding.review"],
    ["POST", "/api/admin/business-operations/onboarding/:id/local-qa/activation", "onboarding.approve"],
    ["POST", "/api/admin/business-finance/invoices/:id/issue", "finance.execute"],
    ["POST", "/api/admin/business-finance/payout-runs/:id/approve", "finance.approve"],
    ["POST", "/api/payments/gateway/orders/:orderId/refunds", "finance.execute"],
    ["PATCH", "/api/admin/admins/:id", "access.manage"],
    ["GET", "/api/admin/unmapped-module", undefined],
  ];
  for (const [method, path, key] of expected) assert.equal(routeCapability(method, path), key, path);
  assert.equal(screenCapability("/admin/settings/access-management"), "access.view");
});

test("Super Admin permissions require a known capability and preserve unknown deny", () => {
  const fs = require("node:fs");
  const ts = require("typescript");
  const module = { exports:{} };
  const code = ts.transpileModule(fs.readFileSync("server/adminAccessPolicy.ts","utf8"),
    { compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022} }).outputText;
  const registry = require("../shared/adminCapabilities.ts");
  new Function("require","module","exports",code)(name=>name==="@shared/db"?{}:registry,module,module.exports);
  const {hasCapability,effectiveAccess}=module.exports;
  const actor={role:"super_admin",adminId:"fixture"};
  assert.equal(hasCapability(actor,"agreements.publish"),true);
  assert.equal(hasCapability(actor,"unknown"),false);
  const roles=[
    {id:"a",name:"Read",active:true,permissions:["catalog.view"]},
    {id:"b",name:"Edit",active:true,permissions:["catalog.view","catalog.edit","access.manage","unknown"]},
    {id:"c",name:"Inactive",active:false,permissions:["catalog.delete"]},
  ];
  assert.deepEqual(effectiveAccess(roles,["a","b","c"]),{"catalog.view":["Read","Edit"],"catalog.edit":["Edit"]});
  assert.equal(hasCapability({role:"managed",adminId:"fixture",managed:true},"catalog.delete",effectiveAccess(roles,["a","b","c"])),false);
});


test("named onboarding authorization resolves the current Super Admin without a grant row", async () => {
  const fs = require("node:fs");
  const ts = require("typescript");
  const registry = require("../shared/adminCapabilities.ts");
  const module = { exports:{} };
  const code = ts.transpileModule(fs.readFileSync("server/adminAccessPolicy.ts","utf8"),
    { compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022} }).outputText;
  new Function("require","module","exports",code)(name=>name==="@shared/db"?{sql:String.raw}:registry,module,module.exports);
  const {currentNamedAccess}=module.exports;
  let account={role:"super_admin",managed:false,disabled:false};
  let calls=0;
  const executor={execute:async query=>{
    calls++;
    assert.match(query,/admin_users/);
    return {rows:[account]};
  }};
  assert.equal(await currentNamedAccess(executor,"fixture","agreements.publish"),true);
  assert.equal(calls,1);
  account={role:"manager",managed:false,disabled:false};
  assert.equal(await currentNamedAccess(executor,"fixture","agreements.publish"),null);
  account={role:"super_admin",managed:false,disabled:true};
  assert.equal(await currentNamedAccess(executor,"fixture","agreements.publish"),false);
});


test("Admin payment evidence queries only saved receipt and refund fields", async () => {
  const fs = require("node:fs");
  const ts = require("typescript");
  const path = "server/adminRoutes.ts";
  const source = ts.createSourceFile(path, fs.readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
  let endpoint;
  function visit(node) {
    if (ts.isCallExpression(node) && node.arguments.length && ts.isStringLiteral(node.arguments[0]) &&
        node.arguments[0].text === "/api/admin/payment-evidence/:orderId") endpoint = node;
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.ok(endpoint);
  assert.equal(endpoint.arguments[1].getText(source), "requireAdminOrManager()");
  const code = ts.transpileModule("handler = " + endpoint.arguments[2].getText(source), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const results = [[{ outcome: "confirmed" }], [{ installed: true }],
    [{ provider: "cashfree_sandbox" }], [{ state: "pending" }]];
  const queries = [];
  const db = { execute: async query => {
    queries.push(query);
    return { rows: results[queries.length - 1] };
  } };
  const handler = new Function("db", "sql", "z", "let handler;" + code + ";return handler;")(
    db, (parts, ...args) => ({ text: parts.join("?"), args }), require("zod").z);
  const res = { setHeader(name, value) { this[name] = value; }, json(value) { this.body = value; } };
  await handler({ params: { orderId: "local-test" } }, res);
  assert.equal(res["Cache-Control"], "private, no-store");
  assert.equal(res.body.receipts[0].outcome, "confirmed");
  assert.equal(res.body.refunds[0].state, "pending");
  assert.equal(res.body.attempt.provider, "cashfree_sandbox");
  assert.ok(queries.every(query => /^SELECT /i.test(query.text)));
  assert.doesNotMatch(queries.map(query => query.text).join(" "), /payment_session_id|raw_body|secret/i);
});

test("policy application does not grant tax authoring or approval",()=>{
 const path="/api/admin/business-finance/tax-";
 assert.equal(routeCapability("POST",path+"applications"),"finance.apply_policy");
 assert.equal(routeCapability("POST",path+"rules"),"finance.prepare");
 assert.equal(routeCapability("POST",path+"rules/id/approve"),"finance.approve");
 assert.deepEqual(capabilityByKey("finance.apply_policy").dependencies,["finance.view"]);
 assert.ok(!predefinedRoles.some(role=>role.permissions.includes("finance.apply_policy")));
});
