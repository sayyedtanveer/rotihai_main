import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

test("bundled hosted QA starts only health, using a read-only database probe", async () => {
  const ref = "sxbkqyuhmpvvnybvtttc";
  Object.assign(process.env, {
    ROTIHAI_HOSTED_QA: "true", ENABLE_VITE: "false",
    ROTIHAI_QA_SUPABASE_REF: ref, ROTIHAI_PRODUCTION_SUPABASE_REFS: "b".repeat(20),
    ROTIHAI_QA_FRONTEND_ORIGINS: "https://qa.example.invalid",
    JWT_SECRET: "offlineFixture0123456789ABCdef!#xyz",
    DATABASE_URL: `postgresql://postgres.${ref}:fixture@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`,
    PORT: "12345",
  });
  let handler;
  let reachable = true;
  const queries = [];
  globalThis.qaReadinessFixture = {
    pool: class {
      on() {}
      async end() {}
      async connect() {
        if (!reachable) throw Error("mock DB down");
        return {
          async query(statement) {
            queries.push(statement);
            return { rows: [{ database_ok: true, readonly_ok: true, schema_ok: true }] };
          },
          release() {},
        };
      }
    },
    server(fn) {
      handler = fn;
      return { listen(port, host) { assert.equal(port, 12345); assert.equal(host, "0.0.0.0"); } };
    },
  };
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const code = {
        pg: "export const Pool = globalThis.qaReadinessFixture.pool",
        "node:http": "export const createServer = globalThis.qaReadinessFixture.server",
      }[specifier];
      if (code) return { url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true };
      // If any provider or application dependency loads, fail before it can run.
      if (!specifier.endsWith("/dist-server/start.js") && specifier !== "./hostedQaReadiness.js" &&
          !specifier.endsWith("/dist-server/hostedQaReadiness.js?failed-startup")) {
        throw Error("Unexpected import: " + specifier);
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    await import("../dist-server/start.js");
    assert.deepEqual([queries[0], queries[2]], ["BEGIN READ ONLY", "ROLLBACK"]);
    assert.equal(typeof handler, "function");
    const request = async (method, url) => {
      let status;
      await handler({ method, url }, {
        setHeader() {},
        writeHead(value) { status = value; return this; },
        end() {},
      });
      return status;
    };
    for (const [method, path] of [
      ["POST", "/api/orders"], ["POST", "/api/payments/gateway/production/webhook"],
      ["POST", "/api/notifications"], ["POST", "/api/delivery/dispatch"],
      ["POST", "/api/admin/payouts"], ["GET", "/api/orders"],
    ]) assert.equal(await request(method, path), 404);
    assert.equal(queries.length, 3);
    assert.equal(await request("GET", "/api/health"), 200);
    reachable = false;
    assert.equal(await request("GET", "/api/health"), 503);
    handler = undefined;
    await assert.rejects(import("../dist-server/hostedQaReadiness.js?failed-startup"), /read-only readiness check failed/);
    assert.equal(handler, undefined);
  } finally {
    hooks.deregister();
    delete globalThis.qaReadinessFixture;
  }
});
