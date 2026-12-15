import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "pg";
import { HOSTED_QA_PROJECT_REF, hostedQaAgreementWritesEnabled, onboardingRuntimeEnabled, validateHostedQa } from "../server/hostedQaPolicy.ts";
import { gatewayConfiguration } from "../server/services/gatewayProvider.ts";

const ref = HOSTED_QA_PROJECT_REF;
const prod = "b".repeat(20);
const safe = {
  ROTIHAI_HOSTED_QA: "true",
  ROTIHAI_QA_SUPABASE_REF: ref,
  ROTIHAI_PRODUCTION_SUPABASE_REFS: prod,
  DATABASE_URL: `postgresql://postgres:fixture@db.${ref}.supabase.co:5432/postgres?sslmode=verify-full`,
  JWT_SECRET: "offlineFixture0123456789ABCdef!#xyz",
  ROTIHAI_QA_FRONTEND_ORIGINS: "https://qa.example.invalid",
  ENABLE_VITE: "false",
};

test("approved direct endpoint passes preflight", () => {
  assert.doesNotThrow(() => validateHostedQa(safe));
});

test("agreement writes require opt-in on isolated Render QA", () => {
  const env = { ...safe, RENDER: "true", NODE_ENV: "production", ROTIHAI_QA_AGREEMENT_WRITES_ENABLED: "true" };
  assert.equal(hostedQaAgreementWritesEnabled(env), true);
  for (const overrides of [
    { ROTIHAI_QA_AGREEMENT_WRITES_ENABLED: undefined },
    { ROTIHAI_HOSTED_QA: undefined },
    { RENDER: undefined },
    { DATABASE_URL: safe.DATABASE_URL.replace(ref, prod) },
    { CASHFREE_ENV: "production" },
    { RESEND_API_KEY: "fixture" },
  ]) assert.equal(hostedQaAgreementWritesEnabled({ ...env, ...overrides }), false);
});

const pooler = `postgresql://postgres.${ref}:fixture@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`;
test("hosted onboarding requires a separate flag and verified QA isolation", () => {
  const env = { ...safe, DATABASE_URL: pooler, RENDER: "true", NODE_ENV: "production",
    ROTIHAI_QA_ONBOARDING_WRITES_ENABLED: "true" };
  assert.equal(onboardingRuntimeEnabled(env), true);
  assert.equal(hostedQaAgreementWritesEnabled(env), false);
  assert.equal(onboardingRuntimeEnabled({ ...env, ROTIHAI_QA_ONBOARDING_WRITES_ENABLED: undefined }), false);
  assert.equal(onboardingRuntimeEnabled({ ...env, ROTIHAI_HOSTED_QA: undefined }), false);
  assert.equal(onboardingRuntimeEnabled({ ...env, DATABASE_URL: pooler.replace(ref, prod) }), false);
  assert.equal(onboardingRuntimeEnabled({ ...env, EXPO_ACCESS_TOKEN: "fixture" }), false);
});
test("approved Session Pooler preserves encoded credentials and enables driver TLS", () => {
  const password = "synthetic@#%:/+";
  const url = pooler.replace(":fixture@", `:${encodeURIComponent(password)}@`);
  validateHostedQa({ ...safe, DATABASE_URL: url });
  const client = new Client({ connectionString: url }) as unknown as {
    connectionParameters: { password: string; ssl: { rejectUnauthorized?: boolean; checkServerIdentity?: unknown } };
  };
  const { ssl, password: decoded } = client.connectionParameters;
  assert.equal(decoded, password);
  assert.ok(ssl);
  assert.notEqual(ssl.rejectUnauthorized, false);
  assert.equal(ssl.checkServerIdentity, undefined);
});

for (const [url, reason] of [
  [pooler.replace(`postgres.${ref}`, `postgres.${prod}`), /username/],
  [pooler.replace("aws-0-", "aws-1-"), /host/],
  [pooler.replace(":5432", ":6543"), /port/],
  [pooler.replace("/postgres?", "/other?"), /database name/],
  [pooler.replace("verify-full", "require"), /TLS/],
  [pooler + "&sslmode=disable", /TLS/],
  [pooler.replace(":fixture@", ":%ZZ@"), /encoding/],
] as const) {
  test(`rejects invalid Session Pooler ${reason.source}`, () =>
    assert.throws(() => validateHostedQa({ ...safe, DATABASE_URL: url }), reason));
}

for (const [key, value] of Object.entries({
  ROTIHAI_HOSTED_QA: undefined,
  ROTIHAI_QA_SUPABASE_REF: prod,
  ROTIHAI_PRODUCTION_SUPABASE_REFS: ref,
  DATABASE_URL: safe.DATABASE_URL.replace(ref, prod),
  JWT_SECRET: "mysecretkey123",
  NODE_TLS_REJECT_UNAUTHORIZED: "0",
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

import { hostedFeatures, pilotRuntime, qaGpaySimulator, qaRecipientAllowed } from "../server/hostedQaPolicy";

const full = {
  ...safe, NODE_ENV:"production", RENDER:"true", ROTIHAI_QA_FEATURES_ENABLED:"true",
  ROTIHAI_QA_ONBOARDING_WRITES_ENABLED:"true", ROTIHAI_QA_AGREEMENT_WRITES_ENABLED:"true",
  ROTIHAI_QA_TEST_PHONES:"9000000001,9000000002", ROTIHAI_QA_TEST_EMAILS:"qa@example.invalid",
  RESEND_API_KEY:"fixture", CLOUDINARY_API_KEY:"fixture", VAPID_PRIVATE_KEY:"fixture",
  WHATSAPP_API_TOKEN:"fixture", EXPO_ACCESS_TOKEN:"fixture",
};
test("full workflow opt-in still validates the QA deployment and existing pilot switches", () => {
  assert.ok(hostedFeatures(full));
  assert.ok(pilotRuntime(full));
  assert.ok(onboardingRuntimeEnabled(full));
  assert.ok(hostedQaAgreementWritesEnabled(full));
  assert.equal(pilotRuntime({NODE_ENV:"production"}),false);
  for (const overrides of [{RENDER:"false"},{ROTIHAI_QA_FEATURES_ENABLED:"false"},{DATABASE_URL:"postgres://other"},
    {NODE_ENV:"test"},{ROTIHAI_QA_SUPABASE_REF:prod},{ROTIHAI_HOSTED_QA:"false"},{ENABLE_VITE:"true"}]) {
    assert.equal(hostedFeatures({...full,...overrides}),false);
  }
});

test("QA contact controls cover email and normalized Indian phone recipients", () => {
  assert.ok(qaRecipientAllowed("email","QA@example.invalid",full));
  assert.ok(qaRecipientAllowed("phone","+919000000001",full));
  assert.ok(qaRecipientAllowed("phone","9000000002",full));
  assert.equal(qaRecipientAllowed("phone","9000000003",full),false);
  assert.equal(qaRecipientAllowed("email","qa@example.invalid,other@example.invalid",full),false);
  assert.equal(qaRecipientAllowed("phone","9000000001",safe),false);
});

test("hosted sandbox binds callbacks to QA and never admits live credentials or simultaneous simulation", () => {
  const env = {...full, ROTIHAI_ORDER_PAYMENT_PROVIDER:"cashfree_sandbox",CASHFREE_ENV:"sandbox",
    CASHFREE_SANDBOX_CLIENT_ID:"fixture",CASHFREE_SANDBOX_CLIENT_SECRET:"fixture-secret",
    RENDER_EXTERNAL_URL:"https://api.example.invalid",CASHFREE_SANDBOX_RETURN_ORIGIN:full.ROTIHAI_QA_FRONTEND_ORIGINS,
    CASHFREE_SANDBOX_NOTIFY_URL:"https://api.example.invalid/api/payments/gateway/webhook",
    ROTIHAI_QA_GPAY_SIMULATOR_ENABLED:"false"};
  assert.equal(gatewayConfiguration(env)?.mode,"cashfree_sandbox");
  assert.equal(qaGpaySimulator(env),false);
  assert.ok(qaGpaySimulator({...env,ROTIHAI_ORDER_PAYMENT_PROVIDER:"manual",ROTIHAI_QA_GPAY_SIMULATOR_ENABLED:"true"}));
  assert.throws(()=>gatewayConfiguration({...env,ROTIHAI_QA_GPAY_SIMULATOR_ENABLED:"true"}));
  for (const overrides of [{CASHFREE_ENV:"production"},{CASHFREE_PRODUCTION_CLIENT_ID:"fixture"},
    {CASHFREE_SANDBOX_NOTIFY_URL:"https://other.invalid/api/payments/gateway/webhook"},
    {CASHFREE_SANDBOX_RETURN_ORIGIN:"https://other.invalid"},{ROTIHAI_ORDER_PAYMENT_PROVIDER:"cashfree_production"},
    {ROTIHAI_QA_FEATURES_ENABLED:"false"},{DATABASE_URL:"postgresql://other"}]) {
    assert.throws(()=>gatewayConfiguration({...env,...overrides}));
  }
});
