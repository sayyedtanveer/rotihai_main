const assert = require("node:assert/strict");
const base = new URL(process.env.ROTIHAI_OPS_HTTP_TEST_ORIGIN);
assert.equal(base.hostname, "127.0.0.1");
const code = process.env.ROTIHAI_OPS_SHARED_TEST_CODE;
const customer = "/api/user/otp";
const partner = "/api/business-operations/application/otp";
const rider = "/api/business-operations/application/rider/otp";
const phone = "9000000050";

async function request(path, expected, body, headers = {}) {
  const res = await fetch(new URL(path, base), {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await res.json();
  assert.equal(res.status, expected, path + " returned " + res.status + ": " + payload.message);
  return payload;
}

async function main() {
  await request(customer + "/verify", 400, { phone, code, challengeId: "missing" });
  await request(customer + "/send", 503, { phone: "9000000099" });
  await request(customer + "/send", 503, { phone: "9000000052" }, { "X-Forwarded-For": "127.0.0.1" });
  const { challengeId } = await request(customer + "/send", 200, { phone });
  await request(customer + "/send", 429, { phone });
  await request(customer + "/verify", 400, { phone, challengeId, code: "000000" });
  const account = await request(customer + "/verify", 200, { phone, challengeId, code, name: "USB Fixture Customer" });
  assert.equal(account.isNewUser, true);
  const headers = { Authorization: "Bearer " + account.accessToken };
  const profile = await request("/api/user/profile", 200, undefined, headers);
  assert.equal(profile.id, account.user.id);
  await request(customer + "/verify", 400, { phone, challengeId, code });
  const { challenge } = await request(partner + "/send", 200, { phone });
  await request(rider + "/verify", 400, { challenge, code });
  await request(customer + "/verify", 400, { phone, challengeId: challenge, code });
  await request("/api/business-operations/application?kind=rider", 401, undefined, headers);
  await request(partner + "/verify", 200, { challenge, code });
  await request(partner + "/verify", 400, { challenge, code });
  const second = await request(customer + "/send", 200, { phone: "9000000051" });
  for (let count = 0; count < 5; count++) {
    await request(customer + "/verify", 400, { phone: "9000000051", challengeId: second.challengeId, code: "000000" });
  }
  await request(customer + "/verify", 400, { phone: "9000000051", challengeId: second.challengeId, code });
  console.log("PASS shared static OTP Customer signup, profile authentication, cooldown, replay, role separation and attempt limit");
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
