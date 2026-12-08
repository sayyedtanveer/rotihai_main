const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const { Client } = require("pg");
const { chromium } = require("../../rotihai-user/node_modules/@playwright/test");

const origin = new URL(process.env.ROTIHAI_OPS_HTTP_TEST_ORIGIN);
const target = new URL(process.env.ROTIHAI_OPS_HTTP_TEST_DB);
assert.equal(origin.hostname, "127.0.0.1");
assert.equal(target.hostname, "127.0.0.1");
assert.equal(target.username, "rotihai_ops_fixture");
assert.equal(target.pathname, "/rotihai_ops_combined");
const endpoint = "/api/admin/business-operations/agreements";
const onboarding = "/api/admin/business-operations/onboarding";
const applicant = "/api/business-operations/application";
const terms = "Synthetic agreement terms for isolated RotiHai lifecycle testing only. No legal effect.";
const fixtureReason = "Correct the scheduling in the isolated fixture.";
const reference = "Synthetic QA approval reference";
const timing = milliseconds => new Date(Date.now() + milliseconds).toISOString();

async function call(method, path, token, data) {
  const response = await fetch(new URL(path, origin), { method, headers: {
    ...(token ? { Authorization: "Bearer " + token } : {}), ...(data ? { "Content-Type": "application/json" } : {}),
  }, body: data === undefined ? undefined : JSON.stringify(data) });
  return { status: response.status, body: await response.json() };
}

function expect(response, status) {
  assert.equal(response.status, status, JSON.stringify(response.body));
  return response.body;
}

async function auth(username) {
  const session = expect(await call("POST", "/api/admin/auth/login", undefined, {
    username, password: process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD,
  }), 200);
  return session.accessToken ?? session.token;
}

async function main() {
  const db = new Client({ connectionString: target.href });
  await db.connect();
  let browser;
  try {
    const [maker, checker, viewer] = await Promise.all(["ops-super", "ops-checker", "ops-viewer"].map(auth));
    const admin = (method, path, token = maker, data) => call(method, endpoint + path, token, data);
    const readDraft = async id => expect(await admin("GET", "/drafts/" + id), 200);
    async function draft(kind, effectiveFrom, supersede = []) {
      const id = randomUUID();
      expect(await admin("POST", "/drafts", maker, { id, kind, terms, effectiveFrom, supersede }), 201);
      return readDraft(id);
    }
    const snapshot = record => ({ revision: record.revision, digest: record.content_digest });
    const step = (record, action, token, data) => admin("POST", "/drafts/" + record.id + "/" + action, token, { ...snapshot(record), ...data });
    const change = (record, action, token = maker, operationId = randomUUID()) =>
      (action === "cancel" ? admin("POST", "/" + record.id + "/cancel", token, {
        digest: record.content_digest, confirmed: true, operationId, reason: fixtureReason,
      }) : step(record, action, token, { confirmed: true, operationId, reason: fixtureReason }));
    const submit = async record => { expect(await step(record, "submit", maker), 200); return readDraft(record.id); };
    const approve = async record => {
      expect(await step(record, "approve", checker, { reference, reviewed: true }), 200);
      return readDraft(record.id);
    };
    const publish = async record => {
      const published = expect(await step(record, "publish", checker, { confirmed: true }), 200);
      return expect(await admin("GET", "/" + published.id), 200);
    };
    const reviseTime = async (record, effectiveFrom, supersede = []) => {
      expect(await admin("PATCH", "/drafts/" + record.id, maker, { ...snapshot(record), terms: record.terms, effectiveFrom, supersede }), 200);
      return readDraft(record.id);
    };

    const discarded = await draft("rider", timing(90_000));
    expect(await call("POST", endpoint + "/drafts/" + discarded.id + "/discard", undefined, {}), 401);
    expect(await change(discarded, "discard", viewer), 403);
    expect(await admin("POST", "/drafts/" + discarded.id + "/discard", maker,
      { ...snapshot(discarded), confirmed: false, operationId: randomUUID(), reason: fixtureReason }), 400);
    const discardId = randomUUID();
    const recorded = expect(await change(discarded, "discard", maker, discardId), 200);
    assert.equal(expect(await change(discarded, "discard", maker, discardId), 200).id, recorded.id);
    expect(await step(discarded, "submit", maker), 409);
    expect(await admin("PATCH", "/drafts/" + discarded.id, maker, { ...snapshot(discarded), terms, effectiveFrom: timing(100_000) }), 409);
    assert.equal((await readDraft(discarded.id)).status, "Discarded");
    assert.ok(expect(await admin("GET", "/workflow?kind=rider&archive=1"), 200).drafts.some(row => row.id === discarded.id));
    console.log("PASS discard, confirmation, retry, archive, and unauthorized requests");

    const submitted = await submit(await draft("rider", timing(90_000)));
    expect(await step(submitted, "approve", maker, { reference, reviewed: true }), 403);
    const withdrawn = expect(await change(submitted, "withdraw"), 200);
    const copy = await readDraft(withdrawn.successor_id);
    assert.equal(copy.content_digest, submitted.content_digest);
    assert.equal(copy.created_by, submitted.created_by);
    assert.equal(copy.approved_at, null);
    assert.ok(copy.timeline.some(event => event.label === "Submitted for review"));
    assert.ok(copy.timeline.some(event => event.label === "Withdrawn from review" && event.reference === fixtureReason));
    expect(await step(submitted, "approve", checker, { reference, reviewed: true }), 409);
    const approved = await approve(await submit(copy));
    const returned = expect(await change(approved, "return-for-revision", checker), 200);
    expect(await step(approved, "publish", checker, { confirmed: true }), 409);
    const revision = await reviseTime(await readDraft(returned.successor_id), timing(180_000));
    assert.ok(revision.timeline.some(event => event.reference === reference));
    const resubmitted = await submit(revision);
    expect(await step(resubmitted, "approve", maker, { reference, reviewed: true }), 403);
    console.log("PASS withdraw, resubmit, approve, return for revision, and maker-checker enforcement");

    const expired = await submit(await draft("partner", timing(2500)));
    await delay(2600);
    expect(await step(expired, "approve", checker, { reference, reviewed: true }), 409);
    const newTime = expect(await change(expired, "withdraw"), 200);
    const revised = await reviseTime(await readDraft(newTime.successor_id), null);
    assert.equal(revised.terms, terms);
    const initialPartner = await publish(await approve(await submit(revised)));
    assert.equal(initialPartner.status, "Effective");
    const approvedExpiring = await approve(await submit(await draft("partner", timing(2400))));
    await delay(2500);
    expect(await step(approvedExpiring, "publish", checker, { confirmed: true }), 409);
    console.log("PASS expired review and publish guards, document reuse, and immediate publication");

    const before = await publish(await approve(resubmitted));
    assert.equal(before.status, "Scheduled");
    const earlier = await draft("rider", timing(90_000));
    expect(await step(earlier, "submit", maker), 409);
    expect(await change(before, "cancel", viewer), 403);
    const cancelId = randomUUID();
    const cancellations = await Promise.all([change(before, "cancel", checker, cancelId), change(before, "cancel", checker, cancelId)]);
    assert.equal(expect(cancellations[0], 200).id, expect(cancellations[1], 200).id);
    const cancelled = expect(await admin("GET", "/" + before.id), 200);
    assert.equal(cancelled.status, "Schedule cancelled");
    assert.equal(cancelled.terms, before.terms);
    assert.equal(cancelled.content_digest, before.content_digest);
    assert.equal(cancelled.effective_from, before.effective_from);
    assert.equal(cancelled.published_at, before.published_at);
    assert.equal(cancelled.approved_at, before.approved_at);
    const replacement = await publish(await approve(await submit(earlier)));
    assert.equal(replacement.version, before.version + 1);
    assert.equal(replacement.status, "Scheduled");
    const immediate = await approve(await submit(await draft("rider", null, [replacement.id])));
    const race = await Promise.all([change(replacement, "cancel", checker), step(immediate, "publish", checker, { confirmed: true })]);
    assert.deepEqual(race.map(result => result.status).sort(), [200, 409]);
    const schedule = expect(await admin("GET", "/" + replacement.id), 200);
    assert.equal(schedule.status, race[0].status === 200 ? "Schedule cancelled" : "Schedule replaced");
    const effective = race[1].status === 200
      ? expect(await admin("GET", "/" + race[1].body.id), 200)
      : await publish(await approve(await submit(await draft("rider", null))));
    expect(await change(effective, "cancel", checker), 409);
    await assert.rejects(db.query("UPDATE public.business_onboarding_agreement_lifecycle_events SET reason='rewrite' WHERE version_id=$1", [before.id]), { code: "23514" });
    console.log("PASS schedule precedence, duplicate cancellation, replacement, concurrent publication, and effective cancellation denial");

    const partner = expect(await call("POST", onboarding, maker, { kind: "partner", subjectId: "fixture-chef" }), 201);
    const partnerInvite = expect(await call("POST", onboarding + "/" + partner.case.id + "/invite", maker), 201);
    const partnerAgreement = expect(await call("GET", applicant, partnerInvite.token), 200).agreement;
    assert.equal(partnerAgreement.id, initialPartner.id);
    assert.equal(partnerAgreement.terms, terms);
    console.log("PASS Partner applicant receives the effective Partner version");

    const application = expect(await call("POST", onboarding, maker, { kind: "rider", subjectId: "fixture-rider", mode: "bicycle" }), 201);
    const invitation = expect(await call("POST", onboarding + "/" + application.case.id + "/invite", maker), 201);
    const evidence = { mediaType: "application/pdf", content: Buffer.from("%PDF-1.4 fixture evidence\n%%EOF").toString("base64") };
    expect(await call("PUT", applicant + "/steps/legal_identity", invitation.token, { data: { legalName: "Fixture Rider" }, evidence, consent: true }), 200);
    const displayed = expect(await call("GET", applicant, invitation.token), 200).agreement;
    assert.equal(displayed.id, effective.id);
    assert.equal(displayed.terms, terms);
    expect(await call("POST", applicant + "/agreement", invitation.token, { id: effective.id, digest: effective.content_digest, accepted: true }), 200);
    const next = await publish(await approve(await submit(await draft("rider", null))));
    assert.equal(expect(await call("GET", applicant, invitation.token), 200).agreement.id, next.id);
    const history = expect(await admin("GET", "/" + effective.id + "/acceptances"), 200).acceptances;
    assert.equal(history.length, 1);
    assert.equal(history[0].agreement_id, effective.id);
    assert.equal(history[0].content_digest, effective.content_digest);
    assert.equal(expect(await admin("GET", "/" + effective.id), 200).status, "Superseded");
    await assert.rejects(db.query("DELETE FROM public.business_onboarding_acceptances WHERE agreement_id=$1", [effective.id]), { code: "23514" });
    const soon = await publish(await approve(await submit(await draft("rider", timing(4100)))));
    expect(await change(soon, "cancel", checker), 200);
    await delay(Math.max(0, Date.parse(soon.effective_from) - Date.now() + 100));
    assert.equal(expect(await admin("GET", "/" + soon.id), 200).status, "Schedule cancelled");
    assert.equal(expect(await call("GET", applicant, invitation.token), 200).agreement.id, next.id);
    console.log("PASS applicant selection after a cancelled effective time, and immutable exact-version acceptance");

    browser = await chromium.launch({ channel: "chrome", headless: true });
    const applicantContext = await browser.newContext({ viewport: { width: 390, height: 850 }, serviceWorkers: "block" });
    await applicantContext.route("**/*", route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
    const applicantPage = await applicantContext.newPage();
    await applicantPage.goto(new URL("/business-application?kind=rider#" + invitation.token, origin).href);
    await applicantPage.getByRole("heading", { name: "Rider application", exact: true }).waitFor();
    const agreementStep = applicantPage.getByRole("button", { name: /Review and accept agreement/ }).first();
    if (!await agreementStep.isVisible()) await applicantPage.getByText("View all steps", { exact: true }).click();
    await agreementStep.click();
    assert.equal(await applicantPage.getByLabel("Full agreement terms").textContent(), terms);
    await applicantPage.getByText("Version " + next.version, { exact: true }).waitFor();
    await applicantContext.close();
    console.log("PASS the Rider applicant browser renders the full current version");

    const context = await browser.newContext({ viewport: { width: 390, height: 850 }, serviceWorkers: "block", timezoneId: "America/New_York" });
    await context.route("**/*", route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
    const page = await context.newPage();
    await page.goto(new URL("/admin/login", origin).href);
    await page.getByTestId("input-username").fill("ops-super");
    await page.getByTestId("input-password").fill(process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await page.waitForURL("**/admin/dashboard");
    await page.goto(new URL("/admin/onboarding-drafts", origin).href);
    await page.getByRole("navigation", { name: "Business Operations", exact: true }).getByRole("link", { name: "Agreements", exact: true }).click();
    await page.getByRole("button", { name: "Rider", exact: true }).click();
    const browserScheduled = await publish(await approve(await submit(await draft("rider", timing(240_000)))));
    await page.reload();
    await page.getByRole("button", { name: "Rider", exact: true }).click();
    const row = page.getByText("Version " + browserScheduled.version, { exact: false }).locator("..").locator("..");
    await row.getByRole("button", { name: "View agreement" }).click();
    await page.getByRole("button", { name: "Cancel scheduled publication" }).click();
    const confirm = page.getByRole("button", { name: "Confirm cancellation" });
    assert.equal(await confirm.isDisabled(), true);
    await page.getByLabel("Reason", { exact: true }).fill("Cancelled through mobile-width Admin.");
    await confirm.click();
    await page.getByRole("dialog").getByText("Schedule cancelled", { exact: true }).first().waitFor();
    await page.getByRole("dialog").getByText("Reason · Cancelled through mobile-width Admin.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Create replacement draft" }).click();
    await page.getByLabel("Effective date and time (Asia/Kolkata, IST)", { exact: true }).waitFor();
    assert.equal(await page.getByLabel("Full agreement terms", { exact: true }).inputValue(), terms);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log("PASS browser sign-in, Business Operations navigation, cancellation dialog, timeline, and replacement editor at 390 px");
  } finally {
    await browser?.close();
    await db.end();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
