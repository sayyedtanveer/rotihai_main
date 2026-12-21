const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { mkdir, readFile } = require("node:fs/promises");
const { join } = require("node:path");
const { Client } = require("pg");
const { chromium } = require("../../rotihai-user/node_modules/@playwright/test");
const { hotelDelivery } = require("./business-operations-live.cjs");

const origin = new URL(process.env.ROTIHAI_OPS_HTTP_TEST_ORIGIN);
const target = new URL(process.env.ROTIHAI_OPS_HTTP_TEST_DB);
assert.equal(origin.hostname, "127.0.0.1");
assert.equal(target.hostname, "127.0.0.1");
assert.equal(target.username, "rotihai_ops_fixture");
assert.equal(target.pathname, "/rotihai_ops_combined");
const testCode = process.env.ROTIHAI_OPS_SHARED_TEST_CODE ?? "482627";
const base = "/api/business-operations/application";
const admin = "/api/admin/business-operations/onboarding";
const evidence = { mediaType: "application/pdf", content: Buffer.from("%PDF-1.4 fixture only\n%%EOF").toString("base64") };
const referenceDigest = "f".repeat(64);
const secret = process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD;
const password = "Fixture only " + randomUUID();
const address = { building: "18 Demo Building", street: "Fixture Street", area: "Fixture Area", city: "Mumbai", pincode: "400001" };

async function capture(page, name) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, name + " should fit its viewport");
  const dir = process.env.ROTIHAI_WEB_TEST_SCREENSHOTS;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, name + ".png"), fullPage: true, animations: "disabled" });
}

async function http(browser, method, path, status, data, headers) {
  const response = await browser.request.fetch(new URL(path, origin).href, { method, data, headers });
  assert.equal(response.status(), status, method + " " + path + " " + await response.text());
  return response.headers()["content-type"]?.includes("application/json") ? response.json() : response.body();
}

async function context(browser, width) {
  const isolated = await browser.newContext({
    viewport: { width, height: 850 }, serviceWorkers: "block", reducedMotion: "reduce",
    geolocation: { latitude: 19.07, longitude: 72.88, accuracy: 15 }, permissions: ["geolocation"],
  });
  await isolated.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" ? route.continue() : route.abort();
  });
  return isolated;
}

async function mapFixture(page) {
  const tile = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 16;
    const context = canvas.getContext("2d");
    context.fillStyle = "#eee5d6";
    context.fillRect(0, 0, 16, 16);
    return canvas.toDataURL("image/png").split(",")[1];
  }), "base64");
  await page.route("https://tile.openstreetmap.org/**", route => route.fulfill({ contentType: "image/png", body: tile }));
}

async function register(guest, fixture, useBrowser) {
  if (useBrowser) {
    const page = await guest.newPage();
    await page.goto(new URL("/partner/login", origin).href);
    await page.getByRole("link", { name: "Register as Partner" }).click();
    await page.getByLabel("Mobile number", { exact: true }).waitFor();
    await capture(page, "registration-small-android-viewport");

    assert.equal(await page.getByLabel("Mobile number", { exact: true }).getAttribute("placeholder"), "10-digit mobile number");
    await page.getByLabel("Mobile number", { exact: true }).fill(fixture.phone);
    await page.getByRole("button", { name: "Send verification code" }).click();
    await page.getByLabel("Verification code", { exact: true }).fill(testCode);
    await page.getByRole("button", { name: "Verify my number" }).click();
    await page.getByLabel("Your name or business name").fill(fixture.name);
    await page.getByLabel("Email", { exact: true }).fill(fixture.email);
    await page.getByLabel("Main food category").selectOption("fixture-category");
    await page.getByLabel("Username").fill(fixture.username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Create my application" }).click();
    await page.getByRole("heading", { name: "Partner application" }).waitFor();
    await page.getByText("View all steps", { exact: true }).click();
    await page.getByRole("button", { name: /Business and kitchen addresses/ }).click();
    const kitchen = page.getByRole("group", { name: "Kitchen Address" });
    assert.equal(await kitchen.getByLabel("Building or house number").getAttribute("placeholder"), "e.g. Flat 4, Rose Apartments");
    await kitchen.getByLabel("Building or house number").fill(address.building);
    await kitchen.getByLabel("Street or colony").fill(address.street);
    await kitchen.getByLabel("Locality or area").fill(address.area);
    await kitchen.getByLabel("City", { exact: true }).fill(address.city);
    await kitchen.getByLabel("PIN code").fill(address.pincode);
    await page.getByRole("button", { name: "Use current GPS" }).click();
    await page.getByRole("button", { name: "Confirm pickup pin" }).click();
    await page.getByRole("button", { name: "Pickup pin confirmed" }).waitFor();
    assert.equal(await page.getByRole("region", { name: "Current application step" }).getByRole("heading", { level: 2 }).count(), 1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture(page, "kitchen-gps-small-android-viewport");
    await page.getByLabel(/I consent to RotiHai/).check();
    await page.getByText("Saved.", { exact: true }).waitFor();
    await mapFixture(page);
    await page.reload();
    await page.getByRole("heading", { name: "Partner application" }).waitFor();
    await page.getByText("View all steps", { exact: true }).click();
    await page.getByRole("button", { name: /Business and kitchen addresses/ }).click();
    await page.getByRole("button", { name: "Place pin manually" }).click();
    const marker = page.locator(".leaflet-marker-draggable");
    await marker.waitFor();
    await marker.scrollIntoViewIfNeeded();
    const point = await marker.boundingBox();
    assert.ok(point);
    await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2);
    await page.mouse.down();
    await page.mouse.move(point.x + point.width / 2 + 25, point.y + point.height / 2 + 25, { steps: 5 });
    await page.mouse.up();
    await page.getByRole("button", { name: "Confirm pickup pin" }).click();
    await page.getByRole("button", { name: "Pickup pin confirmed" }).waitFor();
    await page.getByLabel(/I consent to RotiHai/).check();
    await page.getByText("Saved.", { exact: true }).waitFor();
    await capture(page, "kitchen-pin-drag-small-android-viewport");
    return page;
  }
  const { challenge } = await http(guest, "POST", base + "/otp/send", 200, { phone: fixture.phone });
  await http(guest, "POST", base + "/otp/verify", 400, { challenge, code: "000000" });
  const { proof } = await http(guest, "POST", base + "/otp/verify", 200, { challenge, code: testCode });
  const { phone, ...registration } = fixture;
  const details = { ...registration, password, proof, categoryId: "fixture-category" };
  await http(guest, "POST", base + "/register", 200, details);
  await http(guest, "POST", base + "/register", 200, details);
  await http(guest, "POST", base + "/register", 409, { ...details, username: "other-fixture" });
}

async function lifecycle({ guest, fixture, db, operator, checker, page, other, handoffContext = other, adminPage }) {
  const caseId = (await db.query("SELECT c.id FROM business_onboarding_cases c JOIN chefs h ON h.id=c.chef_id WHERE h.phone=$1", [fixture.phone])).rows[0].id;
  const approvalPath = admin + "/" + caseId;
  const progressAtStart = await http(guest, "GET", base, 200);
  await http(guest, "GET", base, 403, undefined, { Origin: "https://different-origin.example.test" });
  assert.equal(progressAtStart.steps.find(step => step.requirement === "verified_mobile").status, "verified");
  await http(guest, "GET", "/api/chefs/" + caseId, 404);
  await assert.rejects(db.query("UPDATE chefs SET is_active=true WHERE id=$1", [caseId]), { code: "23514" });
  const bank = { beneficiary: fixture.name, account: "1234567890", ifsc: "TEST0000001" };
  const steps = {
    legal_identity: { legalName: fixture.name, constitution:"Sole proprietorship", authorizedName:fixture.name },
    business_profile: { publicName: fixture.name, email: fixture.email, language: "en", cuisines: ["Indian"], signatureDishes: ["Roti"], foodClassification: "veg" },
    confirmed_kitchen: { businessAddress: address, kitchenAddress: address, country: "IN", latitude: 19.07, longitude: 72.88, confirmed: true, locationSource: "gps", accuracyMeters: 15 },
    tax_profile: { gstRegistered: false, stateCode: "27" },
    fssai_standing: { kind: "registration", number: "11111111111111", officialReference: "Synthetic official record", declaredStanding: "Fixture" },
    bank_beneficiary: bank,
    permissions_review: { confirmed: true, reference: "Synthetic permission" },
    food_safety: { confirmed: true, reference: "Synthetic safety checklist" },
    menu_readiness: { hours: "09:00–18:00", preparationMinutes: 20, dailyCapacity: 10, allergens: "Wheat", packagingReady: true,
      preorder: { lunchEnabled: true, dinnerEnabled: false, lunchMinNoticeHours: 6, nextDayPreorderOpensAt: "19:30" } },
    delivery_configuration: { foodPayoutBasis: "Fixture basis", settlementCycle: "Weekly", cancellationAndRefundTerms: "Fixture terms" },
  };
  for (const [requirement, data] of Object.entries(steps)) {
    if (requirement === "confirmed_kitchen" && progressAtStart.steps.find(step => step.requirement === requirement)?.revision) continue;
    const protectedProof = ["legal_identity", "fssai_standing", "bank_beneficiary", "permissions_review"].includes(requirement);
    await http(guest, "PUT", base + "/steps/" + requirement, 200, { consent: true, data, expectedRevision: 0, ...(protectedProof ? { evidence } : {}) });
  }
  const bankPreview = await http(guest, "GET", base + "/steps/bank_beneficiary", 200);
  assert.equal(bankPreview.data.account, undefined);
  assert.match(bankPreview.masked.account, /7890$/);
  const app = await http(guest, "GET", base, 200);
  assert.equal(app.supportedPickup, true);
  const terms = { id: app.agreement.id, digest: app.agreement.content_digest, accepted: true };
  await http(guest, "POST", base + "/agreement", 200, terms);

  let id = randomUUID();
  const photo = await readFile("roti-category.jpg");
  const values = { name: fixture.name + " Roti", description: "Fresh whole wheat roti", price: 25, categoryId: "fixture-category", isVeg: true, fulfillmentMode: "inherit", preparationMinutes: 20 };
  if (fixture.businessType === "restaurant") values.variants = [{ id: randomUUID(), name: "Large", price: 35 }];
  await http(guest, "PUT", base + "/menu", 400, { id, revision: 0, values, submit: true, photo: { type: "image/jpeg", content: "broken" } });
  let save;
  if (page && fixture.businessType === "home") {
    await page.goto(new URL("/business-application?section=menu", origin).href);
    await page.getByRole("button", { name: "Add dish", exact: true }).click();
    await page.getByLabel("Dish name").fill(values.name);
    await page.getByLabel("Selling price (₹)").fill(String(values.price));
    await page.getByLabel("Description", { exact: true }).fill(values.description);
    await page.getByLabel("Choose photo").setInputFiles({ name: "fixture-roti.jpg", mimeType: "image/jpeg", buffer: photo });
    await page.route("**" + base + "/menu", route => route.request().method() === "PUT" ? route.abort("failed") : route.fallback(), { times: 1 });
    await page.getByRole("button", { name: "Send dish for review" }).click();
    await page.getByText("The upload was interrupted. Your edits are still here. Try again.").waitFor();
    assert.equal(await page.getByLabel("Dish name").inputValue(), values.name);
    await capture(page, "photo-recovery-small-android-viewport");
    await guest.setOffline(true);
    await page.getByText("You’re offline. Changes stay on this screen until you reconnect and save.").waitFor();
    await guest.setOffline(false);
    await page.route("**" + base + "/menu", async route => {
      if (route.request().method() === "PUT") await new Promise(resolve => setTimeout(resolve, 800));
      await route.fallback();
    });
    const response = page.waitForResponse(result => result.url().endsWith(base + "/menu") && result.request().method() === "PUT");
    await page.getByRole("button", { name: "Send dish for review" }).click();
    const uploaded = await response;
    save = await uploaded.json();
    assert.equal(uploaded.status(), 200, save.message);
    id = save.id;
    await page.getByText("Dish sent for review.").waitFor();
  } else {
    save = await http(guest, "PUT", base + "/menu", 200, {
      id, revision: 0, values, submit: true, photo: { type: "image/jpeg", content: photo.toString("base64") },
    });
  }
  await http(guest, "GET", "/api/products/" + id, 404);
  assert.equal((await http(guest, "GET", "/api/products?includeUnavailable=true", 200)).some(item => item.id === id), false);
  const basket = { chefId: caseId, items: [{ id, quantity: 1, variantId: values.variants?.[0]?.id }], address: "Fixture delivery address",
    addressPincode: "400001", customerLatitude: 19.071, customerLongitude: 72.881 };
  assert.equal((await http(guest, "POST", "/api/checkout/quote", 400, basket)).code, "KITCHEN_UNAVAILABLE");
  if (other) {
    await http(other, "GET", base + "/menu/" + id + "/photo", 404);
    await http(other, "PUT", base + "/menu", 404, { id, revision: save.revision, values, submit: false });
  }
  await http(guest, "POST", base + "/submit", 200);
  const notifications = "/api/admin/business-operations/notifications";
  await http(guest, "POST", base + "/submit", 200);
  const feed = await http(guest, "GET", notifications, 200, undefined, operator);
  const submissions = feed.items.filter(item => item.case_id === caseId && item.event === "submitted");
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0].kind, "partner");
  assert.equal(submissions[0].read, false);
  await http(guest, "POST", notifications + "/read", 200, { key: submissions[0].key }, operator);
  const reread = await http(guest, "GET", notifications, 200, undefined, operator);
  assert.equal(reread.items.find(item => item.key === submissions[0].key).read, true);
  if (adminPage) {
    await adminPage.goto(new URL("/admin/onboarding-drafts?view=partners", origin).href);
    await adminPage.getByRole("button", { name: "Notifications", exact: true }).click();
    await adminPage.locator('a[href$="case=' + caseId + '"]').filter({ hasText: "New Partner Application" }).click();
    await adminPage.getByRole("region", { name: "Selected application" }).waitFor();
    await capture(adminPage, "admin-notification-opens-partner");
  }
  const transition = async (action, reason) => {
    const current = (await http(guest, "GET", approvalPath, 200, undefined, operator)).case;
    await http(guest, "POST", approvalPath + "/actions", 200, { action, revision: current.revision, operationId: randomUUID(), ...(reason ? { reason } : {}) }, operator);
  };
  await transition("start_review");
  await transition("request_correction", "business");
  const progress = await http(guest, "GET", base, 200);
  assert.equal(progress.correction, "business");
  assert.ok(progress.timeline.some(event => event.event === "request_correction"));
  await guest.clearCookies({ name: "rh_partner_application" });
  await http(guest, "GET", base, 401);
  await http(guest, "POST", base + "/session", 200, { username: fixture.username, password });
  const resumed = await http(guest, "GET", base + "/steps/confirmed_kitchen", 200);
  assert.deepEqual(resumed.data.kitchenAddress, address);
  await http(guest, "PUT", base + "/steps/business_profile", 200, { consent: true, expectedRevision: 1, data: { ...steps.business_profile, cuisines: ["Indian", "North Indian"] } });
  await http(guest, "POST", base + "/submit", 200);
  await transition("start_review");
  const passport = await http(guest, "GET", approvalPath + "/readiness", 200, undefined, operator);
  for (const step of passport.steps.filter(step => step.status !== "verified")) {
    if (step.evidenceId) await http(guest, "POST", approvalPath + "/evidence/" + step.evidenceId + "/decision", 200, { state: "clean", scanReferenceDigest: referenceDigest }, operator);
    const verify = { requirement: step.requirement, revision: step.revision, outcome: "verified", provenance: "official_record", referenceDigest };
    await http(guest, "POST", approvalPath + "/review", 200, step.requirement === "bank_beneficiary"
      ? { ...verify, provenance: "bank_statement", bankMatch: bank } : verify, operator);
  }
  const activation = action => ({ action, referenceDigest });
  await http(guest, "POST", approvalPath + "/activation", 409, activation("approve"), operator);
  await http(guest, "POST", approvalPath + "/activation", 200, activation("approve"), checker);
  await http(guest, "POST", approvalPath + "/activation", 409, activation("activate"), checker);
  if (adminPage) {
    await adminPage.goto(new URL("/admin/onboarding-drafts?view=partner-readiness&case=" + caseId, origin).href);
    const review = adminPage.getByRole("region", { name: "Partner menu review" });
    await review.getByRole("button", { name: "Review photo" }).click();
    await review.getByRole("img", { name: "Proposed food photo" }).waitFor();
    await capture(adminPage, "admin-partner-review-desktop");
  }
  await http(guest, "POST", approvalPath + "/menu/" + id, 200, {
    action: "approve", revision: save.revision, ...(fixture.businessType === "restaurant" ? { hotelPrice: 15 } : {}),
  }, checker);
  await http(guest, "GET", "/api/products/" + id, 404);
  await http(guest, "POST", approvalPath + "/activation", 200, activation("activate"), checker);
  const publicDish = await http(guest, "GET", "/api/products/" + id, 200);
  assert.equal(publicDish.price, 25);
  if (values.variants) assert.equal(publicDish.variants.find(variant => variant.id === values.variants[0].id).price, 35);
  assert.equal((await guest.request.get(publicDish.image)).ok(), true);
  assert.equal((await http(guest, "POST", "/api/checkout/quote", 200, basket)).bill.subtotalPaise, values.variants ? 3500 : 2500);
  const publicChef = await http(guest, "GET", "/api/chefs/" + caseId, 200);
  assert.equal(publicChef.latitude, undefined);
  await http(guest, "PATCH", "/api/admin/chefs/" + caseId, 409, { latitude: 19.08, longitude: 72.88 }, checker);
  const partner = await http(guest, "POST", "/api/partner/auth/login", 200, { username: fixture.username, password });
  assert.equal(partner.partner.chefId, caseId);
  const auth = { Authorization: "Bearer " + partner.accessToken };
  const schedule = await http(guest, "GET", "/api/partner/preorder-settings", 200, undefined, auth);
  assert.equal(schedule.lunchEnabled, true);
  assert.equal(schedule.lunchMinNoticeHours, 6);
  const { handoff } = await http(guest, "POST", "/api/partner/onboarding/handoff", 200, undefined, auth);
  if (handoffContext) {
    const handoffPage = await handoffContext.newPage();
    await handoffPage.goto(new URL("/business-application?from=app#handoff=" + handoff, origin).href);
    await handoffPage.getByRole("heading", { name: "Application tracking" }).waitFor();
    assert.equal(new URL(handoffPage.url()).hash, "");
    await http(handoffContext, "POST", base + "/session/handoff", 401, { handoff });
    if (handoffPage.viewportSize().width === 768) await capture(handoffPage, "application-tracking-tablet");
    await handoffPage.close();
  }
  await http(guest, "PATCH", "/api/partner/products/" + id + "/availability", 200, { isAvailable: false }, auth);
  assert.equal((await http(guest, "GET", "/api/products", 200)).some(item => item.id === id), false);
  assert.equal((await http(guest, "GET", "/api/products?includeUnavailable=true", 200)).some(item => item.id === id), false);
  await http(guest, "GET", "/api/products/" + id, 404);
  assert.equal((await http(guest, "POST", "/api/checkout/quote", 400, basket)).code, "ITEM_UNAVAILABLE");
  await http(guest, "PATCH", base + "/menu/" + id + "/availability", 200, { stockQuantity: 3, isAvailable: true });
  assert.equal((await http(guest, "GET", "/api/products/" + id, 200)).stockQuantity, 3);
  await http(guest, "PATCH", base + "/menu/" + id + "/availability", 200, { stockQuantity: 0 });
  assert.equal((await http(guest, "POST", "/api/checkout/quote", 400, basket)).code, "ITEM_UNAVAILABLE");
  if (page) {
    await page.reload();
    await page.getByRole("heading", { name: "Application tracking" }).waitFor();
    await page.getByRole("heading", { name: values.name }).waitFor();
    await capture(page, fixture.businessType === "home" ? "approved-menu-small-android-viewport" : "approved-menu-large-android-viewport");
  }
  console.log("PASS " + fixture.businessType + " OTP, O1 GPS, masked resume, catalog isolation, review, activation and Partner login");
  return { caseId, productId: id };
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const db = new Client({ connectionString: target.href });
  await db.connect();
  try {
    const consoleContext = await context(browser, 1280);
    const login = async username => {
      const operator = await http(consoleContext, "POST", "/api/admin/auth/login", 200, { username, password: secret });
      return { Authorization: "Bearer " + (operator.accessToken ?? operator.token) };
    };
    const operator = await login("ops-super");
    const checker = await login("ops-checker");
    await http(consoleContext, "POST", "/api/admin/delivery-settings", 201,
      { name: "Fixture rate 0–5 km", minDistance: 0, maxDistance: 5, price: 30, pincode: "400001", isActive: true }, checker);
    await http(consoleContext, "POST", admin + "/agreements", 201, {
      kind: "partner", version: 1, terms: "Synthetic Partner agreement for the isolated fixture. No legal meaning.",
      effectiveFrom: "2026-01-01T00:00:00Z",
    }, checker);
    const home = await context(browser, 360);
    const hotel = await context(browser, 430);
    const tablet = await context(browser, 768);
    const chefFixture = { phone: "9000000008", name: "Fixture Home Chef", username: "fixture-home", email: "home@example.test", businessType: "home" };
    const hotelFixture = { phone: "9000000009", name: "Fixture Hotel", username: "fixture-hotel", email: "hotel@example.test", businessType: "restaurant" };
    const page = await register(home, chefFixture, true);
    await register(hotel, hotelFixture, false);
    const desktop = await consoleContext.newPage();
    await desktop.goto(new URL("/business-application", origin).href);
    await desktop.getByRole("button", { name: "Start Your Kitchen" }).waitFor();
    await capture(desktop, "welcome-desktop");
    const hotelPage = await hotel.newPage();
    await hotelPage.goto(new URL("/business-application", origin).href);
    await hotelPage.getByRole("heading", { name: "Partner application" }).waitFor();
    await capture(hotelPage, "hotel-application-large-android-viewport");
    await desktop.evaluate(token => localStorage.setItem("adminToken", token), checker.Authorization.slice(7));
    await lifecycle({ guest: home, fixture: chefFixture, db, operator, checker, page, other: hotel, adminPage: desktop });
    await http(hotel, "POST", base + "/session", 200, { username: hotelFixture.username, password });
    const activeHotel = await lifecycle({ guest: hotel, fixture: hotelFixture, db, operator, checker, page: hotelPage,
      other: home, handoffContext: tablet });
    await hotelDelivery({ context: consoleContext, headers: operator }, { context: consoleContext, headers: checker, page: desktop },
      activeHotel.caseId, { rateConfigured: true, credentials: { username: hotelFixture.username, password } });
    const attached = await http(consoleContext, "POST", admin, 201, { kind: "partner", subjectId: "fixture-chef" }, operator);
    assert.ok(attached.case.id);
    await assert.rejects(db.query("UPDATE chefs SET is_active=true WHERE id='fixture-chef'"), { code: "23514" });
    assert.equal((await db.query("SELECT count(*)::int AS count FROM orders WHERE id='ops-order'")).rows[0].count, 1);
    console.log("PASS inactive legacy attachment and historical order preservation");
  } finally {
    await db.end();
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
