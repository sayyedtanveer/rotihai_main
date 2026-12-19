import { test } from "node:test";
import assert from "node:assert/strict";
import { estimate, plan } from "../server/direct/meter";
import { inSchedule, schedule } from "../server/direct/schedule";
import { options, verifyAssets } from "../server/direct/signup";
import type { Runtime } from "../server/direct/store";

test("hours restrict existing controls and handle IST midnight", () => {
  const now = new Date("2026-01-01T18:30:00Z");
  assert(inSchedule("22:00", "01:00", now));
  assert(!inSchedule("12:00", "16:00", now));
  assert(inSchedule("00:00", "00:00", now));
  assert.equal(
    schedule({ ordering: false, support: true }, { opens: "22:00", closes: "01:00" }, now).ordering,
    false,
  );
});
test("trial, overages, annual plans and unapproved drafts", () => {
  const p = plan.parse({
    name: "Meter",
    effective: "2026-01",
    frequency: "annual",
    status: "simulation",
    base: 200,
    perOrder: 3,
    perMessage: 1,
    allowance: 5,
    trialDays: 0,
    overage: "charge",
    features: [],
  });
  const m = { completed: 7, out: 10 };
  assert.equal(estimate(p, "2026-01", m, {}).total, 216);
  assert.equal(estimate(p, "2026-02", m, {}).total, 16);
  assert.equal(estimate({ ...p, status: "draft" }, "2026-01", m, {}).total, 0);
  assert.equal(estimate({ ...p, overage: "waive" }, "2027-01", m, {}).total, 210);
  assert.equal(estimate(p, "2026-01", m, { credit: 16, payment: 200 }).state, "balanced");
  assert.throws(() => plan.parse({ ...p, perOrder: -1 }));
});
test("Embedded Signup is tenant bound, requires both grants and number verification, never returns credentials", async () => {
  const c = { id: "link", chef_id: "hotel", phone_number_id: "123456", business_account_id: "234567" };
  const value = {
    nonce: "unused",
    code: "fixture",
    account: c.business_account_id,
    phone: c.phone_number_id,
    coexist: false,
  };
  const rt = {
    env: "qa",
    allowed: () => true,
    pilot: { connections: ["link"], matches: () => true },
  } as unknown as Runtime;
  const env = {
    DIRECT_EMBEDDED_SIGNUP: "true",
    DIRECT_META_APP_ID: "123456",
    DIRECT_META_CONFIG_ID: "234567",
    DIRECT_META_APP_SECRET: "fixture",
  };
  assert.equal(options(rt, c.id, {}).mode, "disabled");
  assert.equal(options(rt, "other", env).mode, "disabled");
  assert.equal(options({ ...rt, env: "local", pilot: undefined }, c.id, env).mode, "demo");
  for (const bad of ["grant", "number", "verification", "none"]) {
    const transport: typeof fetch = async (url) => {
      if (String(url).endsWith("/oauth/access_token")) return Response.json({ access_token: "temporary" });
      if (String(url).endsWith("/me/permissions"))
        return Response.json({
          data: ["whatsapp_business_management", "whatsapp_business_messaging"].map((permission) => ({
            permission,
            status: bad === "grant" ? "declined" : "granted",
          })),
        });
      return Response.json({
        data: [
          {
            id: bad === "number" ? "000" : value.phone,
            display_phone_number: "+1 555 010 0001",
            code_verification_status: bad === "verification" ? "PENDING" : "VERIFIED",
          },
        ],
      });
    };
    if (bad === "none")
      assert.deepEqual(await verifyAssets(rt, c, value, transport, env), {
        number: "15550100001",
        expires: null,
      });
    else await assert.rejects(verifyAssets(rt, c, value, transport, env));
    await assert.rejects(verifyAssets(rt, c, { ...value, coexist: true }, transport, env));
  }
});
