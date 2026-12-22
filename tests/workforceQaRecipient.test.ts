import assert from "node:assert/strict";
import test from "node:test";
import { HOSTED_QA_PROJECT_REF as ref, qaRecipientAllowed } from "../server/hostedQaPolicy";
import { createWorkforceEmailCodes, partnerCodeMessage } from "../server/services/workforceEmailCodes";

test("QA workforce OTP only, with normalized limits and single use", async t => {
  const env = { RENDER:"true", NODE_ENV:"production", ENABLE_VITE:"false", ROTIHAI_HOSTED_QA:"true",
    ROTIHAI_QA_FEATURES_ENABLED:"true", ROTIHAI_QA_SUPABASE_REF:ref, ROTIHAI_PRODUCTION_SUPABASE_REFS:"a".repeat(20),
    DATABASE_URL:"postgresql://postgres:fake@db."+ref+".supabase.co:5432/postgres?sslmode=verify-full",
    JWT_SECRET:"0123456789abcdefghijklmnopqrstuvwxyz", ROTIHAI_QA_FRONTEND_ORIGINS:"https://qa.invalid",
    ROTIHAI_WORKFORCE_EMAIL_OTP_ENABLED:"true  ", RESEND_API_KEY:"mock", ROTIHAI_QA_TEST_EMAILS:"" };
  const original = process.env;
  process.env = env;
  t.after(() => { process.env = original });
  let code = "", count = 0;
  const address = "tester@example.org";
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    assert.equal(body.to, address);
    assert.match(body.from, /noreply@qa\.rotihai\.com/);
    code = body.text.match(/\d{6}/)[0];
    assert.ok(body.html.includes(">" + code + "<"));
    count++;
    return Response.json({id:"mock"});
  });
  assert.equal(qaRecipientAllowed("email",address),false);
  const flow = createWorkforceEmailCodes<string>({ partnerPurpose: "registration" });
  const result = await flow.send(address,"ip","draft");
  assert.equal(flow.confirm(result.challenge,code,"ip"),"draft");
  assert.throws(()=>flow.confirm(result.challenge,code,"ip"));
  await assert.rejects(flow.send(address.toUpperCase(),"ip","draft"), /Too many/);
  await assert.rejects(flow.send("bad","ip","draft"));
  process.env.ROTIHAI_QA_FEATURES_ENABLED = "false";
  await assert.rejects(flow.send("other@example.org","ip","draft"));
  assert.equal(count,1);
});

test("Partner OTP copies as one string including leading zeroes", () => {
  for (const purpose of ["registration", "login"] as const) {
    const mail = partnerCodeMessage("012345", purpose);
    assert.match(mail.text, /\n\n012345\n\n/);
    assert.equal(mail.html.split("012345").length, 2);
    assert.ok(mail.html.includes(">012345</div>"));
    assert.ok(!mail.subject.includes("012345"));
    assert.ok(mail.subject.includes(purpose === "login" ? "sign-in" : "registration"));
  }
});
