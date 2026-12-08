import assert from "node:assert/strict";
import test from "node:test";
import { validateHostedQa } from "../server/hostedQaPolicy.ts";
import { gatewayConfiguration } from "../server/services/gatewayProvider.ts";

const ref = "a".repeat(20);
const prod = "b".repeat(20);
const safe = {
  ROTIHAI_HOSTED_QA: "true",
  ROTIHAI_QA_SUPABASE_REF: ref,
  ROTIHAI_PRODUCTION_SUPABASE_REFS: prod,
  DATABASE_URL: `postgresql://fixture:fixture@db.${ref}.supabase.co/postgres?sslmode=verify-full`,
  JWT_SECRET: "offlineFixture0123456789ABCdef!#xyz",
  ROTIHAI_QA_FRONTEND_ORIGINS: "https://qa.example.invalid",
  ENABLE_VITE: "false",
};

test("synthetic isolated configuration passes preflight only", () => {
  assert.doesNotThrow(() => validateHostedQa(safe));
});

for (const [key, value] of Object.entries({
  ROTIHAI_HOSTED_QA: undefined,
  ROTIHAI_QA_SUPABASE_REF: prod,
  ROTIHAI_PRODUCTION_SUPABASE_REFS: ref,
  DATABASE_URL: safe.DATABASE_URL.replace(ref, prod),
  JWT_SECRET: "mysecretkey123",
  ROTIHAI_QA_FRONTEND_ORIGINS: "*",
  ENABLE_VITE: "true",
  RESEND_API_KEY: "fixture",
  VAPID_PRIVATE_KEY: "fixture",
  CLOUDINARY_API_SECRET: "fixture",
  TWILIO_AUTH_TOKEN: "fixture",
  CASHFREE_PRODUCTION_CLIENT_SECRET: "fixture",
})) {
  test(`rejects unsafe ${key}`, () => {
    assert.throws(() => validateHostedQa({ ...safe, [key]: value }), /^Error: Hosted QA:/);
  });
}

test("production Cashfree is rejected without invoking a provider", () => {
  assert.throws(() => gatewayConfiguration({ ROTIHAI_ORDER_PAYMENT_PROVIDER: "cashfree_production" }),
    /production execution is disabled/);
});
