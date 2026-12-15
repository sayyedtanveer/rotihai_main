import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import pg from "pg";

test("bundled hosted QA starts normal Express after a read-only check", async (t) => {
  const ref = "sxbkqyuhmpvvnybvtttc";
  Object.assign(process.env, {
    RENDER: "true", NODE_ENV: "production", RENDER_GIT_BRANCH:"qa", RENDER_GIT_COMMIT:"a".repeat(40),
    ROTIHAI_HOSTED_QA: "true", ENABLE_VITE: "false",
    ROTIHAI_QA_SUPABASE_REF: ref, ROTIHAI_PRODUCTION_SUPABASE_REFS: "b".repeat(20),
    ROTIHAI_QA_FRONTEND_ORIGINS: "https://qa.example.invalid",
    JWT_SECRET: "offlineFixture0123456789ABCdef!#xyz",
    DATABASE_URL: `postgresql://postgres.${ref}:fixture%40pass@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`,
    PORT: "0",
  });
  let reachable = false;
  const queries = [];
  t.mock.method(pg.Pool.prototype, "connect", async function () {
    assert.equal(this.options.ssl.rejectUnauthorized, true);
    assert.equal(this.options.ssl.checkServerIdentity, undefined);
    const url = new URL(this.options.connectionString);
    assert.equal(decodeURIComponent(url.password), "fixture@pass");
    assert.equal(url.search, "");
    assert.equal(this.options.query_timeout, 6000);
    if (!reachable) throw Object.assign(Error("private connection details"), { code: "28P01" });
    return {
      async query(statement) {
        queries.push(statement);
        assert.match(statement, /^(BEGIN READ ONLY$|SELECT\b|ROLLBACK$)/);
        return { rows: [{ database_ok: true, readonly_ok: true, schema_ok: true }] };
      },
      release() {},
    };
  });
  t.mock.method(pg.Pool.prototype, "query", async (query) => {
    assert.match(typeof query === "string" ? query : query.text, /^select\b/i);
    return { rows: [] };
  });
  await assert.rejects(
    import("../dist-server/index.js?failed").then(({ startup }) => startup),
    /Hosted QA: database readiness check failed \(database authentication rejected\)/,
  );
  reachable = true;
  const { startup } = await import("../dist-server/index.js");
  const server = await startup;
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  if (!server.listening) await once(server, "listening");
  assert.equal(server.address().address, "0.0.0.0");
  assert.deepEqual([queries[0], queries[2]], ["BEGIN READ ONLY", "ROLLBACK"]);

  const request = (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
  for (const route of ["/api/health", "/api/ready", "/api/categories"]) {
    const res = await request(route);
    assert.equal(res.status, 200, route);
    assert.equal(res.headers.get("x-qa-revision"), route === "/api/categories" ? null : "a".repeat(40));
    assert.match(res.headers.get("x-request-id") ?? "", /^[0-9a-f-]{36}$/);
    await res.json();
  }
  process.env.RENDER_GIT_COMMIT = "invalid";
  assert.equal((await request("/api/ready")).headers.get("x-qa-revision"), null);
  for (const route of ["/api/upload", "/api/payments/verify-gpay"]) {
    assert.equal((await request(route, { method: "POST" })).status, 503, route);
  }
  const settings = await (await request("/api/payment-settings")).json();
  for (let i = 0; i < 9; i++) {
    const response = await request("/api/admin/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: i % 2 ? "QA_FIXTURE" : "qa_fixture" }),
    });
    assert.equal(response.status, i < 8 ? 400 : 429);
    if (i === 8) assert.ok(Number(response.headers.get("retry-after")) > 0);
    await response.json();
  }
  assert.equal(settings.orderGateway, "unavailable");
  assert.equal(settings.upiId, "");
  assert.equal(settings.merchantPhone, "");
  assert.equal((await request("/api/categories", {
    headers: { Origin: "https://www.rotihai.com" },
  })).status, 403);
  reachable = false;
  const unhealthy = await request("/api/ready");
  assert.equal(unhealthy.status, 503);
  assert.doesNotMatch((await unhealthy.text()), /private connection details/);
});
