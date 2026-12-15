const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const { randomBytes } = require("node:crypto");
const jwt = require("jsonwebtoken");
const ts = require("typescript");

function fixture(options = {}) {
  const key = randomBytes(32).toString("hex");
  const env = { JWT_SECRET: key, ...options };
  const { outputText } = ts.transpileModule(fs.readFileSync("server/deliveryAuth.ts", "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  let profile = { id: "rider-fixture", name: "Synthetic Rider", phone: "0000000001", isActive: true };
  let fail = false;
  let lookups = 0;
  const emitted = [];
  new Function("require", "module", "exports", "process", "console", outputText)(
    (id) => id === "./storage" ? { storage: {
      async getDeliveryPersonnelById() {
        lookups++;
        if (fail) throw new Error("synthetic identity store failure");
        return profile;
      },
    } } : require(id),
    module, module.exports, { env },
    Object.fromEntries(["log", "warn", "error"].map(level => [level, (...args) => emitted.push(args)])),
  );
  const rider = module.exports;
  const valid = () => rider.generateDeliveryToken(profile);
  async function open(token) {
    const request = { headers: token ? { authorization: "Bearer " + token } : {} };
    const response = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
    let passed = false;
    await rider.requireDeliveryAuth()(request, response, () => { passed = true; });
    return { response, passed, riderId: request.delivery?.deliveryId };
  }
  return {
    rider, get valid() { return valid(); }, open, emitted,
    issue: (claims, options) => jwt.sign(claims, key, options),
    get lookups() { return lookups; },
    suspend() { profile = { ...profile, isActive: false }; },
    fail() { fail = true; },
  };
}

test("Rider role, expiry and active account gate protected HTTP and socket authorization", async () => {
  const f = fixture();
  const wrongRole = f.issue({ userId: "customer-fixture" }, { expiresIn: "1h" });
  const expired = f.issue({ deliveryId: "rider-fixture", name: "Fixture", phone: "0000000001" }, { expiresIn: -1 });
  const missingExpiry = f.issue({ deliveryId: "rider-fixture", name: "Fixture", phone: "0000000001" });
  for (const token of [null, "invalid", wrongRole, expired, missingExpiry]) {
    const response = await f.open(token);
    assert.equal(response.response.code, 401);
    assert.equal(response.passed, false);
  }
  assert.equal(f.lookups, 0);
  assert.equal((await f.open(f.valid)).riderId, "rider-fixture");
  assert.equal((await f.rider.authorizeDeliveryToken(f.valid)).deliveryId, "rider-fixture");
  f.suspend();
  assert.equal((await f.open(f.valid)).response.code, 401);
  assert.equal(await f.rider.authorizeDeliveryToken(f.valid), null);
  f.fail();
  assert.equal((await f.open(f.valid)).response.code, 503);
  assert.deepEqual(f.emitted, []);
});

test("production refuses the development signing default when changing rider credentials", async () => {
  const nonProduction = fixture({ JWT_SECRET: undefined });
  const developmentToken = nonProduction.valid;
  for (const secret of [undefined, " ", "delivery-jwt-secret-change-in-production"]) {
    const prod = fixture({ NODE_ENV: "production", JWT_SECRET: secret });
    assert.equal((await prod.open(developmentToken)).response.code, 401);
    assert.throws(() => prod.valid, /signing key is not configured/);
    assert.equal(prod.lookups, 0);
  }
  const prod = fixture({ NODE_ENV: "production" });
  assert.equal((await prod.open(prod.valid)).passed, true);
});

test("Rider HTTP request summaries omit response bodies containing credentials or order details", () => {
  const source = ts.createSourceFile("index.ts", fs.readFileSync("server/index.ts", "utf8"), ts.ScriptTarget.Latest, true);
  const middleware = source.statements.flatMap(statement => {
    if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) return [];
    return statement.expression.arguments.filter(argument =>
      ts.isArrowFunction(argument) && argument.getText(source).includes("X-Request-Id") && argument.getText(source).includes("requestUUID()"));
  });
  assert.equal(middleware.length, 1);
  const code = ts.transpileModule("const logger = " + middleware[0].getText(source), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const logs = [];
  const logRequest = new Function("log","requestUUID", code + "\nreturn logger")(value => logs.push(value),()=>"fixture-id");
  for (const [path, body] of [
    ["/api/delivery/login", { token: "synthetic-token" }],
    ["/api/delivery/orders", [{ address: "synthetic-private-address" }]],
    ["/api/example", { status: "ordinary-summary" }],
  ]) {
    let finish;
    const response = {
      statusCode: 200,
      setHeader(k,v){assert.equal(k,"X-Request-Id");assert.equal(v,"fixture-id")},
      json() {},
      on(event, listener) { assert.equal(event, "finish"); finish = listener; },
    };
    logRequest({ path, route:{path}, method: "GET" }, response, () => {});
    response.json(body);
    finish();
  }
  assert.equal(logs.length, 3);
  assert.match(logs[0], /delivery\/login 200/);
  assert.match(logs[1], /delivery\/orders 200/);
  assert.doesNotMatch(logs.slice(0, 2).join(" "), /synthetic/);
  assert.match(logs[2], /example 200/);
  for (const line of logs) {
    assert.match(line,/requestId=fixture-id/);
    assert.doesNotMatch(line,/ordinary-summary|synthetic|address|token/);
  }
});
