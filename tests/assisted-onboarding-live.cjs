const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { mkdir } = require("node:fs/promises");
const { join } = require("node:path");
const { Client } = require("pg");
const { chromium } = require(process.env.ROTIHAI_OPS_PLAYWRIGHT_MODULE || "../../rotihai-user/node_modules/@playwright/test");

const origin = new URL(process.env.ROTIHAI_OPS_HTTP_TEST_ORIGIN);
const database = new URL(process.env.ROTIHAI_OPS_HTTP_TEST_DB);
assert.equal(origin.hostname, "127.0.0.1");
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.username, "rotihai_ops_fixture");
assert.equal(database.pathname, "/rotihai_ops_combined");
const admin = "/api/admin/business-operations/onboarding";
const application = "/api/business-operations/application";
const password = process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD;
const screenshots = process.env.ROTIHAI_WEB_TEST_SCREENSHOTS;
const evidenceBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const evidence = { mediaType: "image/png", content: evidenceBytes.toString("base64") };
const referenceDigest = createHash("sha256").update(evidenceBytes).digest("hex");
const address = { building: "1", street: "Fixture Street", area: "Fixture Area", city: "Mumbai", pincode: "400001" };
const bank = { beneficiary: "Fixture Applicant", account: "1234567890", ifsc: "ABCD0123456" };
const declaration = { confirmed: true, reference: "Fixture supporting record" };
const official = new Set(["legal_identity", "fssai_standing", "age_eligibility", "driving_licence", "vehicle_registration", "vehicle_insurance"]);

async function call(token, method, path, expected, data) {
  const response = await fetch(new URL(path, origin), {
    method, headers: { ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(data ? { "Content-Type": "application/json" } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  assert.equal(response.status, expected, method + " " + path + " · " + (response.status === expected ? "" : await response.text()));
  return response.json();
}

async function tokenFor(username) {
  const result = await call(null, "POST", "/api/admin/auth/login", 200, { username, password });
  return result.accessToken ?? result.token;
}

async function contextFor(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 940 }, serviceWorkers: "block" });
  await context.route("**/*", route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  return context;
}

async function capture(page, name, region = page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Responsive width");
  if (!screenshots) return;
  await mkdir(screenshots, { recursive: true });
  await region.screenshot({ path: join(screenshots, name + ".png"), animations: "disabled" });
}

async function prepare(maker, viewer, browser, kind) {
  const rider = kind === "rider";
  const id = randomUUID(), phone = rider ? "9000000016" : "9000000008";
  await call(maker, "POST", admin, 201, { kind, caseId: id, name: kind + " assisted fixture", phone,
    ...(rider ? { mode: "motor_vehicle", initialPassword: "Fixture test password" } : { categoryId: "fixture-category", businessType: "home" }) });
  const base = admin + "/" + id;
  const save = (requirement, data, doc) => ({ authorized: true, expectedRevision: 0, data, ...(doc ? { evidence: doc } : {}) });
  const legal = save("legal_identity", { legalName: "Fixture Applicant", ...(rider ? {} : {constitution:"Sole proprietorship", authorizedName:"Fixture Applicant"}) }, evidence);
  await call(null, "PUT", base + "/assisted/steps/legal_identity", 401, legal);
  await call(viewer, "PUT", base + "/assisted/steps/legal_identity", 403, legal);
  await call(maker, "PUT", base + "/assisted/steps/verified_mobile", 403, save("verified_mobile", { mobile: phone }, evidence));
  await call(maker, "PUT", base + "/assisted/steps/agreement", 403, legal);
  await call(maker, "PUT", base + "/assisted/steps/legal_identity", 400, { ...legal, authorized: false });
  await call(maker, "PUT", base + "/assisted/steps/legal_identity", 400, { ...legal, evidence: { ...evidence, content: "bm90IGEgUERG" } });
  const operator = await contextFor(browser, rider ? 390 : 1280);
  await operator.addInitScript(value => localStorage.setItem("adminToken", value), maker);
  const page = await operator.newPage();
  await page.goto(new URL("/admin/onboarding-drafts?view=" + (rider ? "riders" : "partners") + "&case=" + id + "&step=" + (rider ? 1 : 2), origin).href);
  const intake = page.getByRole("region", { name: "Assisted intake" });
  await intake.getByLabel("Application section").selectOption("legal_identity");
  await intake.getByLabel(/^legal name$/i).fill("Fixture Applicant");
  const uploadLabel = intake.locator('label').filter({has: page.locator('input[type="file"]')});
  assert.match(await uploadLabel.innerText(), rider ? /Rider identity proof/ : /Owner identity proof/);
  assert.match(await uploadLabel.innerText(), /Required[\s\S]*driving licence[\s\S]*2 MB/);
  await intake.locator('input[type="file"]').setInputFiles({ name: "synthetic-intake.png", mimeType: "image/png", buffer: evidenceBytes });
  await capture(page, kind + "-admin-intake", intake);
  await intake.getByRole("checkbox", { name: /applicant authorized/ }).check();

  await intake.getByText(/Awaiting scan clearance/).waitFor();
  await intake.getByText("Fixture Applicant",{exact:true}).waitFor();
  await page.reload();
  await intake.getByText("Fixture Applicant",{exact:true}).waitFor();
  await intake.getByRole("button",{name:"Edit Details"}).click();
  assert.equal(await intake.getByLabel(/^legal name$/i).inputValue(),"Fixture Applicant");
  await intake.getByRole("button",{name:"Cancel edit"}).click();
  await intake.getByText("Fixture Applicant",{exact:true}).waitFor();
  const identity = (await call(maker, "GET", base + "/readiness", 200)).steps.find(step => step.requirement === "legal_identity");
  assert.equal(identity.evidenceState, "quarantined");
  await call(maker, "PUT", base + "/assisted/steps/legal_identity", 409, legal);
  const competing = save("bank_beneficiary", bank, evidence);
  const bankStatuses = await Promise.all([0, 1].map(() => fetch(new URL(base + "/assisted/steps/bank_beneficiary", origin), {
    method: "PUT", headers: { Authorization: "Bearer " + maker, "Content-Type": "application/json" }, body: JSON.stringify(competing),
  }).then(result => result.status)));
  assert.deepEqual(bankStatuses.sort(), [200, 409]);

  const bankStep=(await call(maker,"GET",base+"/readiness",200)).steps.find(s=>s.requirement==="bank_beneficiary");
  const keepBank={...save("bank_beneficiary",bank),expectedRevision:1,keepEvidenceId:bankStep.evidenceId};
  const bankPath=base+"/assisted/steps/bank_beneficiary";
  await call(maker,"PUT",bankPath,409,keepBank);
  await call(maker,"POST",base+"/evidence/"+bankStep.evidenceId+"/decision",200,{state:"clean",scanReferenceDigest:referenceDigest});
  await call(maker,"PUT",bankPath,409,{...keepBank,keepEvidenceId:identity.evidenceId});
  await call(maker,"PUT",bankPath,200,keepBank);
  const revised=(await call(maker,"GET",base+"/readiness",200)).steps.find(s=>s.requirement==="bank_beneficiary");
  assert.equal(revised.revision,2);
  assert.equal(revised.evidenceId,bankStep.evidenceId);
  assert.equal(revised.evidenceState,"clean");
  await call(maker,"PUT",bankPath,409,keepBank);
  const options = rider ? {
    age_eligibility: [{ dateOfBirth: "1990-01-01" }, evidence],
    service_area: [{ pincodes: ["400001"] }],
    emergency_contact: [{ name: "Fixture Contact", mobile: "9000000099" }],
    rider_safety: [{ hygiene: true, foodHandling: true, tamperProtection: true, pickupAndProof: true, roadSafety: true, privacy: true, incidentReporting: true }],
    equipment_readiness: [declaration], tax_and_benefits_review: [declaration], driving_licence: [declaration, evidence],
    vehicle_registration: [declaration, evidence], vehicle_insurance: [declaration, evidence], pollution_certificate_review: [declaration, evidence],
  } : {
    business_profile: [{ publicName: "Fixture Kitchen", email: "synthetic@example.test", language: "en", cuisines: ["Indian"], signatureDishes: ["Roti"], foodClassification: "veg" }],
    confirmed_kitchen: [{ businessAddress: address, kitchenAddress: address, confirmed: true, latitude: 19.07, longitude: 72.88, locationSource: "map_pin" }],
    fssai_standing: [{ kind: "registration", number: "11111111111111", officialReference: "Synthetic test", declaredStanding: "Fixture" }, evidence],
    tax_profile: [{ gstRegistered: false, stateCode: "27" }], permissions_review: [declaration, evidence], food_safety: [declaration],
    menu_readiness: [{ hours: "Lunch", preparationMinutes: 20, dailyCapacity: 20, allergens: "", packagingReady: true }],
    delivery_configuration: [{ foodPayoutBasis: "Fixture basis", settlementCycle: "Fixture cycle", cancellationAndRefundTerms: "Fixture only" }],
  };
  if (rider) {
    const allowed = await call(maker, "GET", base + "/assisted/service-areas", 200);
    assert.ok(allowed.some(area => area.pincodes.includes("400001")));
    await call(maker, "PUT", base + "/assisted/steps/service_area", 409, save("service_area", { pincodes: ["110001"] }));
  }
  for (const [requirement, [data, doc]] of Object.entries(options)) {
    await call(maker, "PUT", base + "/assisted/steps/" + requirement, 200, save(requirement, data, doc));
  }
  const url = new URL(page.url());
  url.searchParams.set("step", rider ? "5" : "6");
  await page.goto(url.href);
  await intake.getByText(/7890$/).waitFor();
  assert.ok(!(await intake.innerText()).includes(bank.account));
  await intake.getByRole("button",{name:"Preview",exact:true}).click();
  await page.getByAltText("Cleared onboarding evidence").waitFor();
  await page.getByRole("button",{name:"Close preview"}).click();
  await intake.getByRole("button",{name:"Replace document",exact:true}).click();
  await intake.locator('input[type="file"]').waitFor();
  await intake.getByRole("button",{name:"Cancel edit"}).click();
  await intake.getByRole("button",{name:"Edit Details"}).click();
  assert.equal(await intake.locator('input[type="file"]').count(),0);
  await intake.getByRole("button",{name:"Cancel edit"}).click();
  url.searchParams.set("step",rider?"2":"3");
  await page.goto(url.href);
  await intake.getByText(rider?"Fixture Contact":"Fixture Kitchen",{exact:true}).waitFor();
  if (!rider) {
    url.searchParams.set("step","4");
    await page.goto(url.href);
    await intake.getByRole("button",{name:"Edit Details"}).click();
    const same = intake.getByRole("checkbox",{name:/Business address is the same/i});
    const separate = intake.getByRole("group",{name:/^business address$/i});
    assert.equal(await same.isChecked(),true);
    assert.equal(await separate.count(),0);
    await same.uncheck();
    await separate.waitFor();
    await same.check();
    assert.equal(await separate.count(),0);
    await page.route("https://tile.openstreetmap.org/**",route=>route.fulfill({contentType:"image/png",body:evidenceBytes}));
    await page.getByRole("button",{name:"Place pin manually"}).click();
    const map = page.locator(".leaflet-container");
    await page.locator(".leaflet-marker-draggable").waitFor();
    await map.click({position:{x:160,y:110}});
    const marker = page.locator(".leaflet-marker-icon");
    const pinBox = await marker.boundingBox(), mapBox = await map.boundingBox();
    assert.ok(pinBox && mapBox);
    assert.ok(Math.abs(pinBox.x + pinBox.width/2 - mapBox.x - 160) < 2);
    assert.ok(Math.abs(pinBox.y + pinBox.height - mapBox.y - 110) < 2);
    await page.getByRole("button",{name:"Confirm pickup pin"}).click();
    await page.getByText(/Pickup entrance confirmed/).waitFor();
    await intake.getByRole("button",{name:"Cancel edit"}).click();
  }
  const draft = await call(maker, "GET", base, 200);
  assert.ok(!draft.availableActions.includes("submit"));
  await call(maker, "POST", base + "/actions", 409, { action: "submit", revision: draft.case.revision, operationId: randomUUID() });
  const { token } = await call(maker, "POST", base + "/invite", 201);
  const locked = await call(token, "GET", application, 200);
  assert.equal(locked.intakeOtpRequired, true);
  assert.deepEqual(locked.steps, []);
  await call(token, "GET", application + "/steps/legal_identity", 403);
  await call(token, "POST", application + "/agreement", 403, { id, digest: referenceDigest, accepted: true });
  await call(token, "POST", application + "/submit", 403);
  await operator.close();
  return { kind, rider, id, base, token, otp: rider ? "362951" : "482627" };
}

async function finish(maker, reviewer, checker, browser, db, item, other) {
  const { kind, rider, id, base, token, otp } = item;
  const context = await contextFor(browser, 390);
  const page = await context.newPage();
  const link = new URL("/business-application#" + token, origin).href;
  if (rider) {
    await page.goto(new URL("/business-application?intent=invite", origin).href);
    await page.getByPlaceholder(/paste link or code/i).fill(link);
    await page.getByRole("button",{name:"Open application",exact:true}).click();
  } else await page.goto(link);
  await page.getByRole("heading", { name: "Verify your mobile number" }).waitFor();
  await capture(page, kind + "-applicant-otp");
  const send = page.waitForResponse(response => response.url().includes("/assisted/otp/send") && response.ok());
  await page.getByRole("button", { name: "Send verification code" }).click();
  const { challenge } = await (await send).json();
  const otpPath = application + (rider ? "/rider" : "") + "/assisted/otp/verify";
  await call(other.token, "POST", otpPath, 403, { challenge, code: otp });
  await page.getByLabel("Verification code").fill("000000");
  await page.getByRole("button", { name: "Verify code" }).click();
  await page.getByRole("alert").filter({ hasText: /invalid or expired/ }).waitFor();
  await page.getByLabel("Verification code").fill(otp);
  await page.getByRole("button", { name: "Verify code" }).click();
  await page.getByRole("heading", { name: /Verify your mobile number/ }).waitFor({ state: "hidden" });
  await call(token, "POST", otpPath, 400, { challenge, code: otp });
  const readyToSign = await call(token, "GET", application, 200);
  assert.ok(readyToSign.steps.some(step => step.verifiedByOtp));
  const agreement = readyToSign.agreement;
  const terms = { id: agreement.id, digest: agreement.content_digest, accepted: true, identityRevision: 1 };
  await call(maker, "POST", application + "/agreement", 401, terms);
  await call(token, "POST", application + "/submit", 409);
  await page.getByRole("checkbox", { name: /I have read and agree/ }).check();
  await capture(page, kind + "-applicant-terms");
  await page.getByRole("button", { name: "Accept and continue" }).click();
  await page.getByText(/Accepted .+ IST/).waitFor();
  await call(token, "POST", application + "/submit", 200);
  await context.close();

  const submitted = await call(reviewer, "GET", base + "/readiness", 200);
  await call(reviewer, "POST", base + "/actions", 200, { action: "start_review", revision: submitted.revision, operationId: randomUUID() });
  for (const step of submitted.steps.filter(item => item.status === "submitted")) {
    if (step.evidenceId && step.evidenceState!=="clean") await call(reviewer, "POST", base + "/evidence/" + step.evidenceId + "/decision", 200, { state: "clean", scanReferenceDigest: referenceDigest });
    const ref = step.evidenceId ? referenceDigest :
      (await call(maker,"GET",base + "/steps/" + step.requirement,200)).submissionDigest;
    const body = { requirement: step.requirement, revision: step.revision,
      outcome: "verified", automatic:true, referenceDigest:ref, provenance: step.requirement === "bank_beneficiary" ? "bank_statement" :
        official.has(step.requirement) ? "official_record" : "operational_review",
      ...(step.requirement === "bank_beneficiary" ? { bankMatch: bank } : {}) };
    await call(maker,"POST",base+"/review",409,{...body,referenceDigest:"0".repeat(64)});
    if (step.requirement==="legal_identity") {
      const adminContext = await contextFor(browser, rider ? 390 : 1280);
      await adminContext.addInitScript(value=>localStorage.setItem("adminToken",value),maker);
      const review = await adminContext.newPage();
      await review.goto(new URL("/admin/onboarding-drafts?view="+(rider?"riders":"partners")+"&case="+id+"&step="+(rider?1:2),origin).href);
      await review.getByRole("button",{name:/Legal Identity Submitted/i}).click();
      await review.getByRole("button",{name:"Preview document"}).click();
      await review.getByText(/Document fingerprint ready/).waitFor();
      await review.getByRole("button",{name:"Close preview"}).click();
      const result=review.waitForResponse(r=>r.url().endsWith("/review"));
      await review.getByRole("button",{name:"Verify",exact:true}).click();
      assert.equal((await result).status(),200);
      await adminContext.close();
    } else await call(maker,"POST",base+"/review",200,body);
    const stored=await db.query("SELECT reference_digest FROM business_onboarding_reviews WHERE case_id=$1 AND requirement=$2 AND revision=$3",[id,step.requirement,step.revision]);
    assert.equal(stored.rows[0].reference_digest,ref);
  }
  const makerView = await call(maker, "GET", base + "/readiness", 200);
  assert.equal(makerView.approvalJourney.canApprove, false);
  assert.match(makerView.approvalJourney.blocker, /You prepared/);
  await call(maker, "POST", base + "/activation", 409, { action: "approve", referenceDigest });
  await call(checker, "POST", base + "/activation", 409, { action: "activate", referenceDigest });
  assert.equal((await call(checker, "GET", base + "/readiness", 200)).approvalJourney.canApprove, true);
  const approvedRef=makerView.decisionFingerprint;
  assert.match(approvedRef,/^[a-f0-9]{64}$/);
  await call(checker,"POST",base+"/activation",409,{action:"approve",automatic:true,referenceDigest:"0".repeat(64)});
  const decisionContext = await contextFor(browser, rider ? 390 : 1280);
  await decisionContext.addInitScript(value=>localStorage.setItem("adminToken",value),checker);
  const decisionPage = await decisionContext.newPage();
  await decisionPage.goto(new URL("/admin/onboarding-drafts?view="+(rider?"riders":"partners")+"&case="+id+"&step="+(rider?8:9),origin).href);
  await decisionPage.getByRole("button",{name:"Approve application",exact:true}).click();
  const dialog=decisionPage.getByRole("dialog");
  await dialog.getByText(/linked to this decision automatically/).waitFor();
  assert.equal(await dialog.locator('input[type="file"]').count(),0);
  const approval=decisionPage.waitForResponse(r=>r.url().endsWith("/activation"));
  await dialog.getByRole("button",{name:"Confirm decision"}).click();
  const approvalResponse=await approval;
  assert.equal(approvalResponse.status(),200);
  assert.equal((await approvalResponse.json()).reference,approvedRef);
  await decisionContext.close();
  await call(checker,"POST",base+"/activation",409,{action:"activate",automatic:true,referenceDigest:approvedRef});
  const activeRef=(await call(checker,"GET",base+"/readiness",200)).decisionFingerprint;
  await call(checker,"POST",base+"/activation",200,{action:"activate",automatic:true,referenceDigest:activeRef});
  const saved = (await db.query(`SELECT c.approved_by,c.approval_state,s.submitted_by,d.content_digest,d.sealed_data,
    a.agreement_id,a.identity_revision FROM business_onboarding_cases c
    JOIN business_onboarding_submissions s ON s.case_id=c.id AND s.requirement='legal_identity'
    JOIN business_onboarding_evidence d
      ON d.case_id=s.case_id AND d.requirement=s.requirement AND d.revision=s.revision
    JOIN business_onboarding_acceptances a ON a.case_id=c.id WHERE c.id=$1`, [id])).rows;
  assert.equal(saved.length, 1);
  assert.equal(saved[0].submitted_by, "ops-super");
  assert.equal(saved[0].approved_by, "ops-checker");
  assert.equal(saved[0].approval_state, "active");
  assert.equal(saved[0].content_digest, referenceDigest);
  assert.notEqual(saved[0].sealed_data.ciphertext, evidence.content);
  assert.equal(saved[0].agreement_id, agreement.id);
  assert.equal(saved[0].identity_revision, 1);
  console.log("PASS " + kind + " Admin intake, encrypted evidence, applicant OTP and terms, independent approval, disposable activation and PostgreSQL history");
}

async function main() {
  const db = new Client({ connectionString: database.href });
  await db.connect();
  let browser;
  try {
    const [maker, viewer, reviewer, checker] = await Promise.all(["ops-super", "ops-viewer", "ops-manager", "ops-checker"].map(tokenFor));
    for (const kind of ["partner", "rider"]) {
      await call(maker, "POST", admin + "/agreements", 201, { kind, version: 1,
        terms: "Synthetic isolated intake test terms for the " + kind + " workflow. No legal effect.",
        effectiveFrom: new Date(Date.now() - 60_000).toISOString() });
    }
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const partner = await prepare(maker, viewer, browser, "partner");
    const rider = await prepare(maker, viewer, browser, "rider");
    await finish(maker, reviewer, checker, browser, db, partner, rider);
    await finish(maker, reviewer, checker, browser, db, rider, partner);
  } finally { await browser?.close(); await db.end(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
