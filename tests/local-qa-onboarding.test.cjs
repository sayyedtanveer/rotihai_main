const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
require("tsx/cjs");

const compiled = ts.transpileModule(readFileSync("server/localQaOnboarding.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const onboarding = { exports: {} };
new Function("require", "module", "exports", compiled)(
  name => name === "@shared/db" ? {} : require("../server/services/sharedDevOtp.ts"), onboarding, onboarding.exports,
);
const { localQaEvidenceRequest, localQaIdentityPdf, missingLocalQaSteps } = onboarding.exports;

test("QA evidence requires the isolated development profile and a direct loopback request", () => {
  const keys = ["NODE_ENV", "ROTIHAI_LOCAL_QA_MODE", "ROTIHAI_LOCAL_QA_EVIDENCE"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const req = { ip: "127.0.0.1", socket: { remoteAddress: "127.0.0.1" }, headers: { host: "localhost:5174" } };
  try {
    Object.assign(process.env, { NODE_ENV: "development", ROTIHAI_LOCAL_QA_MODE: "acceptance", ROTIHAI_LOCAL_QA_EVIDENCE: "true" });
    assert.equal(localQaEvidenceRequest(req), true);
    assert.equal(localQaEvidenceRequest({ ...req, headers: { ...req.headers, "x-forwarded-for": "203.0.113.10" } }), false);
    assert.equal(localQaEvidenceRequest({ ...req, ip: "203.0.113.10" }), false);
    assert.equal(localQaEvidenceRequest({ ...req, headers: { host: "example.test" } }), false);
    process.env.ROTIHAI_LOCAL_QA_MODE = "preflight";
    assert.equal(localQaEvidenceRequest(req), false);
    process.env.ROTIHAI_LOCAL_QA_MODE = "acceptance";
    process.env.NODE_ENV = "production";
    assert.equal(localQaEvidenceRequest(req), false);
  } finally {
    for (const key of keys) if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
  }
});

test("QA step completeness still requires actual OTP and recorded agreement acceptance", () => {
  const steps = [
    { requirement: "legal_identity", status: "submitted", revision: 1 },
    { requirement: "verified_mobile", status: "verified", revision: 1, verifiedByOtp: true },
    { requirement: "agreement", status: "missing" },
    { requirement: "service_area", status: "submitted", revision: 1 },
  ];
  assert.deepEqual(missingLocalQaSteps(steps, false), ["agreement"]);
  steps[2].status = "verified";
  assert.deepEqual(missingLocalQaSteps(steps, false), []);
  assert.deepEqual(missingLocalQaSteps(steps, true), ["business_profile", "confirmed_kitchen", "menu_readiness"]);
  steps[1].verifiedByOtp = false;
  assert.deepEqual(missingLocalQaSteps(steps, false), ["verified_mobile"]);
});

test("QA identity evidence contains case-specific synthetic labeling and valid PDF offsets", () => {
  const id = "1745cd7d-0e3c-4977-9c67-312b8ba9e38c";
  const pdf = localQaIdentityPdf(id).toString("ascii");
  assert.match(pdf, /^%PDF-1\.4/);
  assert.ok(pdf.includes("LOCAL QA / NOT PRODUCTION VERIFIED"));
  assert.ok(pdf.includes(id));
  const offset = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.ok(pdf.slice(offset).startsWith("xref\n0 6\n"));
  for (const [index, entry] of pdf.slice(offset).split("\n").slice(3, 8).entries()) {
    assert.ok(pdf.slice(Number(entry.split(" ")[0])).startsWith((index + 1) + " 0 obj"));
  }
});
