const assert = require("node:assert/strict");
const { randomUUID, createHash } = require("node:crypto");
const { mkdir } = require("node:fs/promises");
const { join } = require("node:path");
const { chromium } = require("../../rotihai-user/node_modules/@playwright/test");
const { Client } = require("pg");

const origin = new URL(process.env.ROTIHAI_OPS_HTTP_TEST_ORIGIN);
const target = new URL(process.env.ROTIHAI_OPS_HTTP_TEST_DB);
assert.equal(origin.hostname, "127.0.0.1");
assert.equal(target.hostname, "127.0.0.1");
assert.equal(target.username, "rotihai_ops_fixture");
assert.equal(target.pathname, "/rotihai_ops_combined");
const base = "/api/admin/business-operations/onboarding";
const agreements = "/api/admin/business-operations/agreements";
const applicant = "/api/business-operations/application";
const screenshots = process.env.ROTIHAI_WEB_TEST_SCREENSHOTS;
const loginPassword = process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD;

async function json(context, method, route, status, auth, data) {
  const response = await context.fetch(new URL(route, origin).href, { method,
    headers: auth ? { Authorization: "Bearer " + auth } : undefined, data });
  assert.equal(response.status(), status, method + " " + route + " " + await response.text());
  return await response.json();
}

async function screenshot(page, filename) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Responsive layout overflow");
  if (!screenshots) return;
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: join(screenshots, filename), animations: "disabled", fullPage: true });
}

async function open(browser, username, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 960 }, serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.route("**/*", route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  const page = await ctx.newPage();
  const session = await json(ctx.request, "POST", "/api/admin/auth/login", 200, null, { username, password: loginPassword });
  const token = session.accessToken ?? session.token;
  await page.goto(new URL("/admin/login", origin).href);
  await page.getByTestId("input-username").fill(username);
  await page.getByTestId("input-password").fill(loginPassword);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await page.waitForURL("**/admin/dashboard");
  return { page, token, request: ctx.request };
}

async function main() {
  const db = new Client({ connectionString: target.href });
  await db.connect();
  let browser;
  try {
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const [maker, checker] = await Promise.all([open(browser, "ops-super", 1250), open(browser, "ops-checker", 390)]);
    const call = (admin, method, url, status, data) => json(admin.request, method, url, status, admin.token, data);
    const terms = "Synthetic Rider agreement for the isolated approval journey fixture. No legal effect.";
    const digest = createHash("sha256").update(terms).digest("hex");
    const id = randomUUID();
    await call(maker, "POST", agreements + "/drafts", 201, { id, kind: "rider", terms, effectiveFrom: null, supersede: [] });
    await call(maker, "POST", agreements + "/drafts/" + id + "/submit", 200, { revision: 1, digest });
    await call(checker, "POST", agreements + "/drafts/" + id + "/approve", 200, { revision: 2, digest, reference: "Isolated fixture terms", reviewed: true });
    await call(checker, "POST", agreements + "/drafts/" + id + "/publish", 200, { revision: 3, digest, confirmed: true });

    const subject = await browser.newContext();
    const own = (method, suffix, status, data) => json(subject.request, method, applicant + suffix + (suffix.includes("?") ? "&" : "?") + "kind=rider", status, null, data);
    const { challenge } = await own("POST", "/rider/otp/send", 200, { phone: "9000000016" });
    const { proof } = await own("POST", "/rider/otp/verify", 200, { challenge, code: "362951" });
    await own("POST", "/rider/register", 200, { proof, name: "QA E2E Fixture Rider", mode: "bicycle", password: "Fixture only " + randomUUID() });
    await own("POST", "/local-qa/identity", 200, { confirmed: true });
    await own("PUT", "/steps/service_area", 200, { consent: true, data: { pincodes: ["400001"] } });
    const data = await own("GET", "", 200);
    const casePath = base + "/" + data.caseId;
    assert.equal(data.agreement.id, id);
    await own("POST", "/agreement", 200, { id, digest, accepted: true, identityRevision: 1 });
    await own("POST", "/submit", 200);
    const start = await call(maker, "GET", casePath, 200);
    await call(maker, "POST", casePath + "/actions", 200, { action: "start_review", revision: start.case.revision, operationId: randomUUID() });
    const recorded = await call(maker, "POST", casePath + "/local-qa/review", 200, { action: "local_qa_review" });
    assert.match(recorded.reference, /^QA-[a-f0-9-]{36}$/);
    const read = admin => call(admin, "GET", casePath + "/readiness", 200);
    const reviewed = await read(maker);
    assert.equal(reviewed.approvalJourney.canApprove, false);
    assert.match(reviewed.approvalJourney.blocker, /different authorized Admin/);
    assert.equal(reviewed.approvalJourney.reviewers.find(item => item.decision === "local_qa_review").name, "ops-super");
    assert.ok(reviewed.approvalJourney.eligibleAdmins.some(item => item.name === "ops-checker"));
    await call(maker, "POST", casePath + "/local-qa/activation", 403, { action: "local_qa_approve" });
    assert.equal((await read(checker)).approvalJourney.canApprove, true);
    const correction = { action: "request_correction", reason: "delivery", revision: reviewed.revision, operationId: randomUUID() };
    assert.equal((await call(maker, "POST", casePath + "/actions", 200, correction)).reference, correction.operationId);
    assert.equal((await call(maker, "POST", casePath + "/actions", 200, correction)).replayed, true);
    assert.equal((await read(maker)).state, "needs_correction");
    await own("POST", "/submit", 200);
    const returned = await call(maker, "GET", casePath, 200);
    await call(maker, "POST", casePath + "/actions", 200, { action: "start_review", revision: returned.case.revision, operationId: randomUUID() });
    const reopened = await read(checker);
    assert.equal(reopened.localQa.next, "local_qa_review");
    assert.equal(reopened.approvalJourney.canApprove, false);
    assert.equal(reopened.approvalJourney.reviewers.find(item => item.decision === "request_correction").reference, correction.operationId);
    await call(maker, "POST", casePath + "/local-qa/review", 200, { action: "local_qa_review" });
    const queue = "?kind=rider&approvalQueue=";
    assert.ok((await call(checker, "GET", base + queue + "my_action", 200)).cases.some(row => row.id === data.caseId));
    assert.ok((await call(maker, "GET", base + queue + "independent", 200)).cases.some(row => row.id === data.caseId));
    assert.ok(!(await call(maker, "GET", base + queue + "my_action", 200)).cases.some(row => row.id === data.caseId));

    const path = "/admin/onboarding-drafts?view=riders&case=" + data.caseId;
    await maker.page.goto(new URL(path, origin).href);
    await maker.page.getByRole("heading", { name: "Approval Journey" }).waitFor();
    await maker.page.getByText(/You recorded this review/).waitFor();
    await screenshot(maker.page, "approval-journey-reviewer.png");
    const page = checker.page;
    await page.goto(new URL(path, origin).href);
    await page.getByRole("button", { name: "Record independent QA approval" }).click();
    const dialog = page.getByRole("dialog");
    assert.equal(await dialog.getByLabel("QA decision reference (optional)").inputValue(), "");
    await screenshot(page, "approval-journey-eligible-mobile.png");
    await dialog.getByRole("button", { name: "Confirm decision" }).click();
    await page.getByText("Independent QA approval recorded", { exact: true }).waitFor();
    const approved = await read(checker);
    assert.equal(approved.approvalJourney.canActivate, true);
    assert.equal(approved.approvalJourney.reviewers.find(item => item.decision === "local_qa_approve").name, "ops-checker");
    assert.match(approved.approvalJourney.reviewers.find(item => item.decision === "local_qa_approve").reference, /^QA-/);
    await page.getByRole("button", { name: "Complete local QA", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm decision" }).click();
    await page.getByText("Local QA completed", { exact: true }).first().waitFor();
    await screenshot(page, "approval-journey-completed-mobile.png");
    const final = await read(checker);
    assert.equal(final.localQa.phase, "local_qa_activate");
    assert.equal(final.approvalState, "pending");
    assert.ok((await call(maker, "GET", base + queue + "completed", 200)).cases.some(row => row.id === data.caseId));
    await call(checker, "POST", casePath + "/activation", 409, { action: "activate", referenceDigest: digest });
    const { rows } = await db.query(`SELECT c.approval_state,r.is_active,r.status,e.action,a.username,e.object_id::jsonb->>'reference' AS reference
      FROM business_onboarding_cases c JOIN delivery_personnel r ON r.id=c.rider_id
      JOIN business_onboarding_security_events e ON e.case_id=c.id JOIN admin_users a ON a.id=e.actor_id
      WHERE c.id=$1 AND e.action IN ('local_qa_review','local_qa_approve','local_qa_activate') ORDER BY e.id`, [data.caseId]);
    assert.deepEqual(rows.map(row => row.username), ["ops-super", "ops-super", "ops-checker", "ops-checker"]);
    assert.ok(rows.every(row => row.approval_state === "pending" && !row.is_active && row.status === "offline" && row.reference));
    console.log("PASS correction replay, fresh review after resubmission, named queue eligibility, Super Admin maker-checker, blank reference generation, mobile Admin approval and QA completion, and PostgreSQL activation isolation");
  } finally {
    await browser?.close();
    await db.end();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
