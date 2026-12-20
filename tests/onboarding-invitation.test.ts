import assert from "node:assert/strict";
import test from "node:test";
import { invitationCode } from "../client/src/pages/onboarding/invitation";

const site = "https://qa.example.test";
const code = "a12b".repeat(16);
const link = site + "/business-application#" + code;

test("admin link and manual code open the same invitation", () => {
  for (const value of [code, link, "  " + link + "\n", " " + code]) {
    assert.equal(invitationCode(value, site), code);
  }
});

test("other environments, handoffs, OTPs and malformed inputs are rejected", () => {
  for (const value of ["", "123456", code.slice(1), code + "f", "z".repeat(64),
    link.replace("qa.", "prod."), link.replace(site, site + ".evil.test"),
    link.replace("#", "#handoff="), link.replace("#", "?token="), link + "/",
    link.replace("business-application","partner/login"), "open " + link]) {
    assert.equal(invitationCode(value, site), "");
  }
});
