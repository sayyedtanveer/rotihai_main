import {test} from "node:test";
import assert from "node:assert/strict";
import {customerOtpRequest} from "../client/src/lib/customerOtpChannel";

const qa = "https://rotihai-qa-frontend.onrender.com";
const request = (preferred: unknown) => customerOtpRequest("fixture", qa, async () => ({data:{preferred}}));

test("QA uses only the current server preference on send and resend", async () => {
  for (const channel of ["whatsapp", "default", "whatsapp"]) {
    assert.deepEqual(await request(channel), {phone:"fixture", channel});
  }
});
test("paused, unknown or unreachable options never select another provider", async () => {
  for (const value of ["paused", "sms", undefined, null, "unknown"]) await assert.rejects(request(value));
  await assert.rejects(customerOtpRequest("fixture", qa, async () => { throw Error("offline"); }));
});
test("other origins preserve legacy payload and make no channel query", async () => {
  for (const origin of ["http://localhost", qa+".example.org", "https://example.org"]) {
    assert.deepEqual(await customerOtpRequest("fixture", origin, async () => assert.fail()), {phone:"fixture"});
  }
});
