import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import express from "express";

test("Rider recovery resets only verified accounts and revokes earlier Rider sessions", async t => {
  const target = new URL(process.env.DATABASE_URL ?? "postgresql://127.0.0.1:1/invalid");
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/rider_recovery_fixture");
  assert.ok(Number(target.port) >= 55000);
  process.env.ROTIHAI_WORKFORCE_EMAIL_OTP_ENABLED = "true";
  process.env.RESEND_API_KEY = "local-email-fixture";
  const { pool } = await import("../shared/db");
  const { registerRiderPasswordRecovery } = await import("../server/riderPasswordRecovery");
  const { generateDeliveryToken, authorizeDeliveryToken, hashPassword, verifyPassword } = await import("../server/deliveryAuth");
  await pool.query(`CREATE TABLE public.delivery_personnel (
    id varchar PRIMARY KEY,name text,phone text,email text,password_hash text NOT NULL,status text,
    current_location text,is_active boolean,total_deliveries integer,rating decimal,
    created_at timestamp,last_login_at timestamp,email_verified_at timestamptz
  )`);
  t.after(() => pool.end());
  const email = "rider-recovery@example.invalid";
  const oldPassword = "QA-fixture-password-original";
  const newPassword = "QA-fixture-password-replaced";
  const oldHash = await hashPassword(oldPassword);
  await pool.query(`INSERT INTO public.delivery_personnel
    (id,name,phone,email,password_hash,status,is_active,email_verified_at)
    VALUES ('fixture','Fixture Rider','6990008342',$1,$2,'offline',true,now())`, [email, oldHash]);
  const api = express();
  api.use(express.json());
  registerRiderPasswordRecovery(api);
  const listener = api.listen(0, "127.0.0.1");
  t.after(() => listener.close());
  await once(listener, "listening");
  const address = listener.address();
  assert.ok(address && typeof address === "object");
  const base = "http://127.0.0.1:" + address.port + "/api/delivery/auth/password-recovery";
  const realFetch = globalThis.fetch;
  let code = "";
  let resetNotices = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.resend.com/emails");
    const message = JSON.parse(String(init.body));
    assert.equal(message.to, email);
    if (message.subject.includes("password was changed")) resetNotices++;
    else code = message.text.match(/\b\d{6}\b/)?.[0] ?? "";
    return Response.json({ id: "fixture-mail" });
  });
  async function post(suffix: string, body: object) {
    return realFetch(base + suffix, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  }
  assert.deepEqual(await (await realFetch(base)).json(), { available: false });
  await pool.query(await readFile(new URL("../database/manual-migrations/business-operations/34_RIDER_PASSWORD_RECOVERY.sql", import.meta.url), "utf8"));
  assert.deepEqual(await (await realFetch(base)).json(), { available: true });
  const { storage } = await import("../server/storage");
  const before = await storage.getDeliveryPersonnelById("fixture");
  assert.ok(before);
  const oldToken = generateDeliveryToken(before);
  assert.ok(await authorizeDeliveryToken(oldToken));
  const unknown = await (await post("", { email: "unknown@example.invalid" })).json();
  const known = await (await post("", { email })).json();
  assert.deepEqual(Object.keys(unknown).sort(), Object.keys(known).sort());
  assert.match(code, /^\d{6}$/);
  const wrong = code === "000000" ? "000001" : "000000";
  assert.equal((await post("/reset", { challenge: known.challenge, code: wrong, password: newPassword })).status, 400);
  assert.ok(await authorizeDeliveryToken(oldToken));
  const reset = await post("/reset", { challenge: known.challenge, code, password: newPassword });
  assert.deepEqual(await reset.json(), { reset: true });
  assert.equal((await post("/reset", { challenge: known.challenge, code, password: newPassword })).status, 400);
  assert.equal(await authorizeDeliveryToken(oldToken), null);
  const after = await storage.getDeliveryPersonnelById("fixture");
  assert.ok(after);
  assert.equal(await verifyPassword(oldPassword, after.passwordHash), false);
  assert.equal(await verifyPassword(newPassword, after.passwordHash), true);
  assert.ok(await authorizeDeliveryToken(generateDeliveryToken(after)));
  assert.equal(resetNotices, 1);
});
