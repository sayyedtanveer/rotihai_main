const assert = require("node:assert/strict");
const { mkdir, writeFile } = require("node:fs/promises");
const { join } = require("node:path");
const { randomUUID } = require("node:crypto");
const { Client } = require("pg");
const { chromium } = require("../../rotihai-user/node_modules/@playwright/test");

const origin = new URL(process.env.ROTIHAI_OPS_HTTP_TEST_ORIGIN);
assert.equal(origin.hostname, "127.0.0.1");
const database = new URL(process.env.ROTIHAI_OPS_HTTP_TEST_DB);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.username, "rotihai_ops_fixture");
assert.equal(database.pathname, "/rotihai_ops_combined");
const testCode = process.env.ROTIHAI_OPS_SHARED_TEST_CODE ?? "362951";
const base = "/api/business-operations/application";
const account = base + "/rider";
const admin = "/api/admin/business-operations/onboarding";
const riderPath = path => path + "?kind=rider";
const password = "Rider test only " + randomUUID();
const referenceDigest = "f".repeat(64);
const evidence = { mediaType: "application/pdf", content: Buffer.from("%PDF-1.4 fixture only\n%%EOF").toString("base64") };
const terms = "Synthetic Rider onboarding terms for the isolated local fixture. These terms have no legal meaning.";

async function request(context, method, path, expected, data, headers) {
  const response = await context.request.fetch(new URL(path, origin).href, { method, data, headers });
  assert.equal(response.status(), expected, method + " " + path + " " + await response.text());
  return response.headers()["content-type"]?.includes("application/json") ? response.json() : response.text();
}

async function capture(page, name) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth ? [] :
    [...document.querySelectorAll("main *")].filter(element => element.getBoundingClientRect().right > innerWidth + 1)
      .slice(0, 10).map(element => element.tagName + " " + element.className));
  assert.deepEqual(overflow, [], name + " overflows viewport");
  const dir = process.env.ROTIHAI_WEB_TEST_SCREENSHOTS;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, name + ".png"), animations: "disabled", fullPage: true });
}

async function context(browser, width) {
  const isolated = await browser.newContext({
    viewport: { width, height: 850 }, reducedMotion: "reduce", serviceWorkers: "block",
    geolocation: { latitude: 19.07, longitude: 72.88 }, permissions: ["geolocation"],
  });
  await isolated.route("**/*", route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  return isolated;
}

async function journey(browser, db, mode, phone, operator, checker, width) {
  const guest = await context(browser, width);
  const page = await guest.newPage();
  const api = (method, path, status, data, headers) => request(guest, method, path, status, data, headers);
  const applicant = (method, suffix, status, data) => api(method, riderPath(base + suffix), status, data);
  const accountRequest = (method, suffix, status, data) => api(method, riderPath(account + suffix), status, data);
  const name = "Fixture Rider " + mode;
  await page.goto(new URL("/business-application?kind=rider" + (mode === "bicycle" ? "&from=app" : ""), origin).href);
  await page.getByRole("heading", { name: "Earn with RotiHai" }).waitFor();
  await capture(page, "rider-" + mode + "-welcome-" + width);
  if (mode === "bicycle") {
    assert.equal(await page.getByRole("link", { name: "Already a Rider? Sign In" }).getAttribute("href"), "rotihai-delivery://onboarding");
    await page.getByRole("button", { name: "Start Registration" }).click();
    await page.getByLabel("Mobile number", { exact: true }).fill(phone);
    await page.getByRole("button", { name: "Send verification code" }).click();
    const codeInput = page.getByLabel("Verification code", { exact: true });
    assert.equal(await codeInput.getAttribute("placeholder"), "6-digit verification code");
    await codeInput.fill("123");
    assert.equal(await codeInput.evaluate(input => input.validity.valid), false);
    await page.getByLabel("Verification code", { exact: true }).fill(testCode);
    await page.getByRole("button", { name: "Verify my number" }).click();
    await page.getByLabel("Your full name").fill(name);
    await page.getByLabel("How will you deliver?").selectOption(mode);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Create my application" }).click();
    await page.getByRole("heading", { name: "Rider application" }).waitFor();
    await capture(page, "rider-bicycle-wizard-" + width);
  } else {
    const challenge = (await accountRequest("POST", "/otp/send", 200, { phone })).challenge;
    await accountRequest("POST", "/otp/send", 429, { phone });
    await accountRequest("POST", "/otp/verify", 400, { challenge, code: "362952" });
    const proof = (await accountRequest("POST", "/otp/verify", 200, { challenge, code: testCode })).proof;
    await accountRequest("POST", "/register", 200, { proof, name, mode, password });
    await accountRequest("POST", "/register", 409, { proof, name, mode, password: "Incorrect rider password" });
    await accountRequest("POST", "/register", 200, { proof, name, mode, password });
  }
  const application = await applicant("GET", "", 200);
  assert.equal(application.mode, mode);
  assert.equal(application.steps.find(step => step.requirement === "verified_mobile").verifiedByOtp, true);
  const vehicle = ["driving_licence", "vehicle_registration", "vehicle_insurance", "pollution_certificate_review"];
  assert.equal(application.steps.filter(step => vehicle.includes(step.requirement)).length, mode === "motor_vehicle" ? 4 : 0);
  await api("GET", base, 401);
  await api("POST", "/api/delivery/login", 401, { phone, password });
  const cookie = (await guest.cookies()).find(item => item.name === "rh_rider_application");
  assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.sameSite, "Strict");
  await api("GET", riderPath(base), 401, undefined, { Authorization: "Bearer " + cookie.value });
  const areas = await applicant("GET", "/service-areas", 200);
  assert.ok(areas.some(area => area.pincodes.includes("400001")));
  const fixture = { confirmed: true, reference: "Synthetic reference" };
  const bank = { beneficiary: name, account: "000001234567890", ifsc: "TEST0000001" };
  const steps = {
    legal_identity: { legalName: name }, age_eligibility: { dateOfBirth: "1990-02-01" }, service_area: { pincodes: ["400001"] },
    bank_beneficiary: bank, emergency_contact: { name: "Fixture Contact", mobile: "9000000021" },
    rider_safety: { hygiene: true, foodHandling: true, tamperProtection: true, pickupAndProof: true, roadSafety: true, privacy: true, incidentReporting: true },
    equipment_readiness: fixture, tax_and_benefits_review: fixture,
    ...(mode === "motor_vehicle" ? Object.fromEntries(vehicle.map(requirement => [requirement, fixture])) : {}),
  };
  const protectedSteps = new Set(["legal_identity", "age_eligibility", "bank_beneficiary", ...vehicle]);
  const save = (requirement, data, expectedRevision, status = 200) => applicant("PUT", "/steps/" + requirement, status, {
    data, consent: true, expectedRevision, ...(protectedSteps.has(requirement) ? { evidence } : {}),
  });
  await save("service_area", { pincodes: ["999999"] }, 0, 409);
  await save("age_eligibility", { dateOfBirth: "2016-01-01" }, 0, 400);
  if (mode === "bicycle") {
    const legalName = page.getByRole("textbox", { name: "Legal Name", exact: true });
    await legalName.fill(name);
    await page.locator('input[type="file"][accept^="application/pdf"]').setInputFiles({
      name: "synthetic-identity.pdf", mimeType: "application/pdf", buffer: Buffer.from(evidence.content, "base64"),
    });
    await page.getByLabel(/I consent to RotiHai/).check();
    await page.route(url => url.pathname.endsWith("/steps/legal_identity"), route =>
      route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Synthetic upload interruption." }) }),
      { times: 1 });
    const saveEvidence = page.getByRole("button", { name: "Save step" });
    await saveEvidence.click();
    await page.getByText("Synthetic upload interruption.", { exact: true }).waitFor();
    assert.equal(await legalName.inputValue(), name);
    await page.getByRole("button", { name: "Retry upload", exact: true }).click();
    await page.getByText("Saved.", { exact: true }).waitFor();
    await capture(page, "rider-bicycle-evidence-360");
    await page.getByText("View all steps", { exact: true }).click();
    await page.getByRole("button", { name: /Delivery service area/ }).click();
    await page.getByRole("button", { name: "Show areas near me" }).click();
    await page.getByText(/Closest configured areas are shown first/).waitFor();
    await page.getByLabel("400001").check();
    await page.getByLabel(/I consent to RotiHai/).check();
    await page.getByText("Saved.", { exact: true }).waitFor();
    await capture(page, "rider-bicycle-service-area-360");
  }
  for (const [requirement, fields] of Object.entries(steps)) {
    if (mode === "bicycle" && ["legal_identity", "service_area"].includes(requirement)) continue;
    await save(requirement, fields, 0);
  }
  const masked = await applicant("GET", "/steps/bank_beneficiary", 200);
  assert.equal(masked.data.account, undefined);
  assert.match(masked.masked.account, /7890$/);
  await accountRequest("DELETE", "/session", 200);
  await applicant("GET", "", 401);
  if (mode === "bicycle") {
    await page.reload();
    await page.getByRole("button", { name: "Continue Application" }).click();
    await page.getByLabel("Mobile number", { exact: true }).fill(phone);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Continue Application" }).click();
    await page.getByRole("heading", { name: "Rider application" }).waitFor();
  } else await accountRequest("POST", "/session", 200, { phone, password });
  assert.deepEqual((await applicant("GET", "/steps/service_area", 200)).data, steps.service_area);
  await applicant("POST", "/agreement", 200, { id: application.agreement.id, digest: application.agreement.content_digest, accepted: true });
  await applicant("POST", "/submit", 200);
  await applicant("POST", "/submit", 200);
  const feed = await api("GET", "/api/admin/business-operations/notifications", 200, undefined, operator);
  const matches = feed.items.filter(item => item.case_id === application.caseId && item.event === "submitted");
  assert.equal(matches.length, 1);
  assert.equal(matches[0].kind, "rider");
  assert.equal(matches[0].read, false);
  await api("GET", "/api/admin/business-operations/notifications", 401);
  const adminCase = admin + "/" + application.caseId;
  const adminApi = (method, suffix, status, data, auth = operator) => api(method, adminCase + suffix, status, data, auth);
  const action = async (name, reason) => {
    const item = (await adminApi("GET", "", 200)).case;
    await adminApi("POST", "/actions", 200, { action: name, revision: item.revision, operationId: randomUUID(), ...(reason ? { reason } : {}) });
  };
  await action("start_review");
  await action("request_correction", "delivery");
  assert.equal((await applicant("GET", "", 200)).correction, "delivery");
  await page.reload();
  await page.getByRole("heading", { name: "Rider application" }).waitFor();
  await capture(page, "rider-" + mode + "-correction-" + width);
  await save("service_area", steps.service_area, 1);
  await applicant("POST", "/submit", 200);
  await action("start_review");
  const activate = (action, status, auth = checker) => adminApi("POST", "/activation", status, { action, referenceDigest }, auth);
  await activate("activate", 409);
  const review = await adminApi("GET", "/readiness", 200);
  const identity = review.steps.find(step => step.requirement === "legal_identity");
  if (mode === "bicycle") {
    const adminPage = await guest.newPage();
    await adminPage.goto(new URL("/admin/login", origin).href);
    await adminPage.evaluate(token => localStorage.setItem("adminToken", token), operator.Authorization.slice(7));
    await adminPage.goto(new URL("/admin/onboarding-drafts?view=rider-readiness&case=" + application.caseId, origin).href);
    await adminPage.getByRole("button", { name: "Open first pending section" }).click();
    await adminPage.getByRole("button", { name: "Next section", exact: true }).waitFor();
    await adminPage.getByText("Clear the supporting evidence before marking this step Verified.", { exact: true }).waitFor();
    assert.equal(await adminPage.getByRole("button", { name: "Verify", exact: true }).isDisabled(), true);
    await adminPage.getByLabel("Internal review note").fill("Synthetic review is waiting on evidence clearance.");
    await capture(adminPage, "admin-guided-review-quarantine");
    await adminPage.close();
  }
  const file = await guest.request.get(new URL("/api/admin/business-operations/onboarding/" + application.caseId +
    "/evidence/" + identity.evidenceId, origin).href, { headers: operator });
  assert.equal(file.status(), 200);
  assert.match(file.headers()["content-disposition"], /legal-identity-r1\.pdf/);
  assert.match(file.headers()["content-type"], /^application\/pdf/);
  for (const step of review.steps.filter(step => step.status !== "verified")) {
    if (step.evidenceId) {
      await adminApi("POST", "/evidence/" + step.evidenceId + "/decision", 200, { state: "clean", scanReferenceDigest: referenceDigest });
    }
    const record = { requirement: step.requirement, revision: step.revision, outcome: "verified", provenance: "official_record", referenceDigest, note: "Matched the synthetic authoritative record for this section." };
    if (step.requirement === "bank_beneficiary") {
      await adminApi("POST", "/review", 409, { ...record, provenance: "bank_statement", bankMatch: { ...bank, account: "00000999999" } });
      await adminApi("POST", "/review", 200, { ...record, provenance: "bank_statement", bankMatch: bank });
    } else await adminApi("POST", "/review", 200, record);
  }
  const reviewed = await adminApi("GET", "/readiness", 200);
  assert.equal(reviewed.reviewNotes.legal_identity, "Matched the synthetic authoritative record for this section.");
  assert.equal((await applicant("GET", "", 200)).reviewNotes, undefined);
  await activate("approve", 409, operator);
  await activate("approve", 200);
  await api("POST", "/api/delivery/login", 401, { phone, password });
  await activate("activate", 200);
  const active = await api("POST", "/api/delivery/login", 200, { phone, password });
  assert.equal(active.deliveryPerson.status, "offline");
  const rider = { Authorization: "Bearer " + active.token };
  await api("PATCH", "/api/delivery/status", 200, { status: "available" }, rider);
  const orderId = "fixture-rider-onboarding-" + mode;
  await db.query(`INSERT INTO orders(id,customer_name,phone,address,address_pincode,items,subtotal,delivery_fee,total,status,payment_status)
    VALUES($1,'Fixture Customer','0000000000','Fixture Address','400001','[]',100,30,130,'prepared','confirmed')`, [orderId]);
  const available = await api("GET", "/api/delivery/available-orders", 200, undefined, rider);
  assert.ok(available.some(order => order.id === orderId));
  const claimPath = "/api/delivery/orders/" + orderId + "/claim";
  await api("POST", claimPath, 401);
  await api("POST", claimPath, 200, undefined, rider);
  await db.query("UPDATE orders SET status='delivered',delivered_at=now() WHERE id=$1", [orderId]);
  const earnings = await api("GET", "/api/delivery/earnings", 200, undefined, rider);
  assert.equal(earnings.totalEarnings, 30);
  await activate("suspend", 200);
  await api("POST", claimPath, 401, undefined, rider);
  await api("GET", "/api/delivery/profile", 401, undefined, rider);
  console.log("PASS " + mode + " OTP, scoped resume, O2 correction, independent approval, offline activation, authenticated claim, earnings, and suspension");
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const db = new Client({ connectionString: database.href });
  await db.connect();
  try {
    const adminContext = await context(browser, 1280);
    async function signIn(username) {
      const result = await request(adminContext, "POST", "/api/admin/auth/login", 200,
        { username, password: process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD });
      return { Authorization: "Bearer " + (result.accessToken ?? result.token) };
    }
    const operator = await signIn("ops-super");
    const checker = await signIn("ops-checker");
    await request(adminContext, "POST", admin + "/agreements", 201, {
      kind: "rider", version: 1, terms, effectiveFrom: "2026-01-01T00:00:00Z",
    }, checker);
    const empty = await request(adminContext, "GET", admin + "/riders/summary", 200, undefined, operator);
    assert.equal(empty.active, 0);
    await journey(browser, db, "bicycle", "9000000016", operator, checker, 360);
    await journey(browser, db, "motor_vehicle", "9000000017", operator, checker, 430);
    const closed = await request(adminContext, "GET", admin + "/riders/summary", 200, undefined, operator);
    assert.equal(closed.closed, 2);
    const assisted = await request(adminContext, "POST", admin, 201,
      { kind: "rider", mode: "walking", subjectId: "fixture-rider" }, operator);
    const invitation = await request(adminContext, "POST", admin + "/" + assisted.case.id + "/invite", 201, undefined, operator);
    const invited = await context(browser, 430);
    const assistedApplication = await request(invited, "GET", riderPath(base), 200, undefined, { Authorization: "Bearer " + invitation.token });
    assert.equal(assistedApplication.caseId, assisted.case.id);
    assert.equal(assistedApplication.mode, "walking");
    const adminPage = await adminContext.newPage();
    await adminPage.goto(new URL("/admin/login", origin).href);
    await adminPage.evaluate(token => localStorage.setItem("adminToken", token), operator.Authorization.slice(7));
    await adminPage.goto(new URL("/admin/onboarding-drafts?view=riders", origin).href);
    await adminPage.getByRole("region", { name: "Application work queue" }).waitFor();
    await capture(adminPage, "rider-admin-queue-1280");
    const manager = await signIn("ops-manager");
    await request(adminContext, "GET", "/api/admin/business-operations/notifications", 403, undefined, manager);
    const viewer = await signIn("ops-viewer");
    await request(adminContext, "GET", admin + "/" + assisted.case.id, 403, undefined, viewer);
    const feed = await request(adminContext, "GET", "/api/admin/business-operations/notifications", 200, undefined, operator);
    const riderSubmission = feed.items.find(item => item.kind === "rider" && item.event === "submitted");
    assert.ok(riderSubmission);
    await adminPage.getByRole("button", {name:"Notifications", exact:true}).click();
    await adminPage.locator('a[href$="case=' + riderSubmission.case_id + '"]').filter({ hasText: "New Rider Application" }).click();
    await adminPage.getByRole("region", { name: "Selected application" }).waitFor();
    await capture(adminPage, "admin-notification-opens-rider");
    for (const width of [768, 1280]) {
      const isolated = await context(browser, width);
      const page = await isolated.newPage();
      await page.goto(new URL("/business-application?kind=rider", origin).href);
      await page.getByRole("heading", { name: "Earn with RotiHai" }).waitFor();
      await capture(page, "rider-welcome-" + width);
    }
    const dir = process.env.ROTIHAI_WEB_TEST_SCREENSHOTS;
    if (dir) await writeFile(join(dir, "result.txt"), "PASS bicycle and motorcycle O2 workflows\n");
  } finally { await db.end(); await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });

