import { strict as assert } from "node:assert";
import { test } from "node:test";
import { testWindow } from "../qaTestProfile";

test("hosted QA can keep synthetic login during the WhatsApp OTP pilot", () => {
  const now = Date.now();
  const expiry = now + 86_400_000;
  const qa = {
    RENDER: "true",
    RENDER_GIT_BRANCH: "qa",
    RENDER_EXTERNAL_URL: "https://rotihai-main-uzjl.onrender.com",
    NODE_ENV: "production",
    ENABLE_VITE: "false",
    ROTIHAI_HOSTED_QA: "true",
    ROTIHAI_QA_FEATURES_ENABLED: "true",
    ROTIHAI_QA_SUPABASE_REF: "sxbkqyuhmpvvnybvtttc",
    ROTIHAI_PRODUCTION_SUPABASE_REFS: "abcdefghijklmnopqrst",
    DATABASE_URL: "postgresql://postgres:fixture@db.sxbkqyuhmpvvnybvtttc.supabase.co:5432/postgres?sslmode=verify-full",
    JWT_SECRET: "0123456789abcdefghijkABCDEFGHIJK!",
    ROTIHAI_QA_FRONTEND_ORIGINS: "https://rotihai-qa-frontend.onrender.com",
    QA_ANDROID_BUILDS: JSON.stringify({
      customer: { testProfileUntil: new Date(expiry).toISOString(), expiry: new Date(expiry).toISOString() },
    }),
  };
  const otp = { ...qa, WHATSAPP_CUSTOMER_OTP_ENABLED: "true" };
  const combined = { ...otp, ROTIHAI_QA_KEEP_SYNTHETIC_LOGIN_WITH_OTP: "true" };

  assert.equal(testWindow(qa, now), expiry);
  assert.equal(testWindow(otp, now), 0);
  assert.equal(testWindow(combined, now), expiry);
  assert.equal(testWindow({ ...combined, RENDER_GIT_BRANCH: "main" }, now), 0);
  assert.equal(testWindow(combined, expiry), 0);
});
