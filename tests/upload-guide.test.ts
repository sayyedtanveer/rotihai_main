import { test } from "node:test";
import assert from "node:assert/strict";
import { uploadGuide } from "../shared/uploadGuide";
import { stepData, protectedProof } from "../shared/onboardingFields";
import { fileHelp } from "../shared/evidenceLimits";

test("Every onboarding upload names the evidence and matches the existing policy", () => {
  for (const key of Object.keys(stepData)) {
    const guide = uploadGuide(key, false);
    assert.notEqual(guide.name, key.replaceAll("_", " "));
    assert.ok(guide.example.length > 15);
    assert.equal(guide.required, protectedProof.has(key));
    assert.match(fileHelp(key), /2 MB/);
    assert.equal(fileHelp(key).includes("5 MB"), key === "menu_readiness");
  }
});
test("Owner and Rider identity labels are distinct", () => {
  assert.equal(uploadGuide("legal_identity", false).name, "Owner identity proof");
  assert.equal(uploadGuide("legal_identity", true).name, "Rider identity proof");
});
