const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { test } = require("node:test");

const build = process.env.PHASE5_PARTNER_WEB_BUILD;
const screenshots = process.env.PHASE5_SCREENSHOT_DIR;
const origin = "https://partner-phase5.test";

test("Partner dashboard uses managed revisions and server authority while keeping legacy orders", {
  skip: !build && "Build the frontend with VITE_API_URL=https://partner-phase5.test and set PHASE5_PARTNER_WEB_BUILD",
}, async () => {
  const { chromium, expect } = require("../../rotihai-user/node_modules/@playwright/test");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  let routeName = "pending";
  let revision = 7;
  let ready = false;
  let pickedUpAt = null;
  let expiresAt = null;
  let commitment = null;
  let firstAcceptance = true;
  let lostRead = false;
  let now = new Date("2026-12-01T12:00:00.000Z").getTime();
  const startedAt = Date.now();
  const serverNow = () => now + Date.now() - startedAt;
  const commands = [];
  const errors = [];
  const orderId = "phase5-managed-hotel";
  const legacyId = "phase5-legacy";
  const hotelPath = "/api/partner/orders/" + orderId;
  const detailPath = hotelPath + "/hybrid-delivery";
  const orderFixture = {
    id: orderId,
    hybridDeliveryVersion: 1,
    customerName: "Fixture customer",
    paymentStatus: "confirmed",
    status: "confirmed",
    createdAt: "2026-12-01T11:55:00.000Z",
    items: [{ id: "food", name: "Fixture thali", variantName: "Large", quantity: 2, specialInstructions: "Pack chutney separately" }],
  };
  const details = () => ({
    expectedRevision: revision,
    serverNow: new Date(serverNow()).toISOString(),
    route: routeName,
    prepared: ready,
    foodAcceptedAt: routeName !== "pending" ? "2026-12-01T12:00:00.000Z" : null,
    confirmationDeadline: expiresAt,
    pickedUpAt,
    hotelSubtotalPaise: 9600,
    hotelMinimumPaise: 10000,
    hotelMinimumMet: false,
    hotelCompensationPaise: 2500,
    entitlement: commitment ? { status: "pending", amountPaise: 2500, reversedPaise: 0 } : null,
    commitmentReference: commitment,
    exceptionReason: routeName === "exception" ? "hotel_confirmation_expired" : null,
    options: { hotel: true, platformFallback: true },
    allowedActions: {
      acceptHotel: routeName === "pending",
      acceptPlatform: routeName === "pending",
      reject: routeName === "pending",
      confirmHotel: routeName === "hotel_pending",
      requestPlatform: ["hotel_pending", "hotel_confirmed"].includes(routeName) && !pickedUpAt,
      ready: routeName !== "pending" && !ready,
      hotelPickup: routeName === "hotel_confirmed" && ready && !pickedUpAt,
    },
  });

  try {
    const files = path.resolve(build);
    const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1360, height: 1050 } });
    await context.addInitScript(() => {
      const identity = { partnerId: "fixture-partner", chefId: "fixture-hotel", exp: 4102444800 };
      localStorage.setItem("partnerToken", btoa("{}") + "." + btoa(JSON.stringify(identity)) + ".fixture");
      localStorage.setItem("partnerChefName", "Fixture restaurant");
    });
    await context.routeWebSocket(/.*/, (ws) => ws.send(JSON.stringify({ type: "connected" })));
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith("/api/")) {
        const file = path.resolve(files, "." + url.pathname);
        if (!file.startsWith(files + path.sep) && file !== files) return route.abort();
        return route.fulfill({ path: fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(files, "index.html") });
      }
      const method = route.request().method();
      if (url.pathname === "/api/partner/orders" && method === "GET") {
        return route.fulfill({ json: [
          { ...orderFixture, status: pickedUpAt ? "out_for_delivery" : ready ? "prepared" : routeName !== "pending" ? "accepted_by_chef" : "confirmed" },
          { ...orderFixture, id: legacyId, hybridDeliveryVersion: undefined, partnerTotal: 144, items: [{ id: "old", name: "Legacy meal", quantity: 1, price: 144 }] },
        ] });
      }
      if (url.pathname === detailPath && method === "GET") {
        if (lostRead) return route.fulfill({ status: 503, json: { message: "Fixture read unavailable" } });
        return route.fulfill({ json: details() });
      }
      if (url.pathname.startsWith(hotelPath + "/") && method !== "GET") {
        const body = route.request().postDataJSON();
        const suffix = url.pathname.slice(hotelPath.length + 1);
        commands.push({ method, suffix, body });
        if (suffix === "accept") {
          if (firstAcceptance) {
            firstAcceptance = false;
            lostRead = true;
            return route.abort("failed");
          }
          routeName = "hotel_pending";
          expiresAt = new Date(serverNow() + 300_000).toISOString();
        } else if (suffix === "status" && revision === 8) {
          revision++;
          return route.fulfill({ status: 409, json: { message: "Order revision changed" } });
        } else if (suffix === "status") {
          ready = true;
        } else if (body.command?.type === "confirm_hotel") {
          commitment = body.command.commitmentReference;
          routeName = "hotel_confirmed";
          expiresAt = null;
        } else if (body.command?.type === "hotel_pickup") {
          pickedUpAt = new Date(serverNow()).toISOString();
        } else {
          return route.fulfill({ status: 400, json: { message: "Unexpected fixture command" } });
        }
        revision++;
        return route.fulfill({ json: details() });
      }
      if (method !== "GET") return route.fulfill({ json: { success: true } });
      if (url.pathname.endsWith("/metrics") || url.pathname.endsWith("/income-report") || url.pathname.endsWith("/chef")) return route.fulfill({ json: {} });
      return route.fulfill({ json: [] });
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(origin + "/partner/dashboard");
    await page.getByRole("tab", { name: "Orders", exact: true }).click();
    const managed = page.getByTestId("card-order-" + orderId);
    const legacy = page.getByTestId("card-order-" + legacyId);
    const button = (name) => managed.getByRole("button", { name, exact: true });
    await expect(managed).toContainText("Fixture thali");
    await expect(managed).toContainText("Large");
    await expect(managed).toContainText("Below minimum");
    await expect(managed).toContainText("₹96");
    await expect(managed).toContainText("₹100");
    await expect(managed).toContainText("₹25");
    await expect(button("Accept food and request RotiHai rider")).toBeVisible();
    await expect(button("Reject")).toBeVisible();
    await expect(legacy.getByRole("button", { name: "Accept", exact: true })).toBeVisible();
    await expect(legacy.getByRole("region", { name: "Managed delivery" })).toHaveCount(0);
    if (screenshots) {
      fs.mkdirSync(screenshots, { recursive: true });
      await page.screenshot({ path: path.join(screenshots, "partner-web-managed-offer.png") });
    }

    await button("Accept food and self-deliver").click();
    await expect(managed).toContainText("The outcome is uncertain.");
    await expect(button("Accept food and self-deliver")).toBeDisabled();
    assert.equal(commands.length, 1);
    lostRead = false;
    await button("Refresh").click();
    await button("Accept food and self-deliver").click();
    await expect(managed).toContainText("Hotel confirmation pending");
    assert.deepEqual(commands[1], commands[0]);
    assert.equal(commands[0].body.expectedRevision, 7);
    assert.equal(commands[0].body.deliveryRoute, "hotel");

    await expect(managed).toContainText("remaining");
    await expect(button("Record hotel pickup")).toHaveCount(0);
    await button("Mark Ready").click();
    await expect(managed).toContainText("Order revision changed");
    await button("Mark Ready").click();
    await expect(managed).toContainText("Food ready");
    assert.equal(commands[2].body.expectedRevision, 8);
    assert.equal(commands[3].body.expectedRevision, 9);
    assert.notEqual(commands[2].body.operationId, commands[3].body.operationId);
    assert.equal(commands[3].method, "PATCH");
    assert.equal(commands[3].body.status, "prepared");

    await button("Confirm hotel delivery").click();
    await managed.getByLabel("Hotel rider commitment reference").fill("fixture-hotel-rider");
    await button("Confirm hotel delivery").click();
    await expect(managed).toContainText("Hotel delivery confirmed");
    assert.equal(commands[4].body.command.commitmentReference, "fixture-hotel-rider");
    await button("Record hotel pickup").click();
    await expect(managed).toContainText("Admin reviews delivery evidence before completion");
    assert.deepEqual(commands[5].body.command, { type: "hotel_pickup", commitmentReference: "fixture-hotel-rider" });
    await expect(button("Request RotiHai rider")).toHaveCount(0);

    routeName = "hotel_pending";
    commitment = null;
    pickedUpAt = null;
    expiresAt = new Date(serverNow() + 1250).toISOString();
    await button("Refresh").click();
    await expect(managed).toContainText("Time elapsed");
    assert.equal(commands.length, 6, "Expiry must only read the authoritative state");
    await expect(button("Confirm hotel delivery")).toBeDisabled();

    routeName = "exception";
    now += 2000;
    await button("Refresh").click();
    await expect(managed).toContainText("The hotel confirmation window expired.");
    await expect(button("Confirm hotel delivery")).toHaveCount(0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test("Admin order details require manual hotel evidence review and show saved reconciliation", {
  skip: !build && "Build the frontend with VITE_API_URL=https://partner-phase5.test and set PHASE5_PARTNER_WEB_BUILD",
}, async () => {
  const { chromium, expect } = require("../../rotihai-user/node_modules/@playwright/test");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const id = "phase5-admin-hotel";
  const legacyId = "phase5-admin-legacy";
  const orderPath = "/api/admin/orders/" + id + "/hybrid-delivery";
  const time = "2026-12-01T12:00:00.000Z";
  let disputeReason = null;
  let completionReference = null;
  let revision = 13;
  let hotelPaid = false;
  const actions = [];
  const history = [
    { revision: 10, type: "record_refund", createdAt: time, amountPaise: 100, reverseEntitlementPaise: 0, reference: "fixture-refund" },
  ];
  const managed = {
    id, checkoutOrderId: id, status: "out_for_delivery", paymentStatus: "confirmed", createdAt: time,
    chefId: "fixture-hotel", chefName: "Fixture restaurant", customerName: "Fixture customer",
    phone: "000", items: [{ id: "food", quantity: 1, name: "Fixture thali", price: 100 }],
    billingSnapshot: { hybridDeliveryVersion: 1 }, total: 130, subtotal: 100, deliveryFee: 30,
  };

  try {
    const files = path.resolve(build);
    const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1360, height: 1050 } });
    await context.addInitScript(() => {
      const identity = { adminId: "fixture-admin", role: "super_admin", exp: 4102444800 };
      localStorage.setItem("adminToken", btoa("{}") + "." + btoa(JSON.stringify(identity)) + ".fixture");
      localStorage.setItem("adminUser", JSON.stringify({ role: "super_admin", username: "Fixture Admin" }));
    });
    await context.routeWebSocket(/.*/, (ws) => ws.send(JSON.stringify({ type: "connected" })));
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith("/api/")) {
        const file = path.resolve(files, "." + url.pathname);
        if (!file.startsWith(files + path.sep) && file !== files) return route.abort();
        return route.fulfill({ path: fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(files, "index.html") });
      }
      const method = route.request().method();
      if (url.pathname === orderPath && method === "POST") {
        const body = route.request().postDataJSON();
        actions.push(body);
        if (body.command.type === "dispute_hotel_evidence") disputeReason = body.command.reason;
        if (body.command.type === "complete_hotel") {
          completionReference = body.command.evidenceReference;
          disputeReason = null;
        }
        revision++;
        history.push({ revision, type: body.command.type, createdAt: time, reference: completionReference, reason: disputeReason });
      }
      if (url.pathname === orderPath + "/reconciliation" && method === "POST") {
        const body = route.request().postDataJSON();
        actions.push(body);
        hotelPaid = true;
        revision++;
        history.push({ revision, type: body.command.type, createdAt: time, reference: body.command.reference, details: body.command });
        return route.fulfill({ json: { expectedRevision: revision } });
      }
      if (url.pathname === orderPath) {
        return route.fulfill({ json: {
          route: completionReference ? "completed" : "hotel_confirmed", expectedRevision: revision,
          serverNow: time, canRecordSettlement: true, prepared: true, foodAcceptedAt: time, pickedUpAt: time,
          confirmationDeadline: null, offerDeadline: null, assignmentRevision: null,
          exceptionReason: null, riderId: null, riderCandidates: [], options: { platformFallback: true },
          cancellation: null, snapshot: { mode: "hybrid", hotelMinimumPaise: 11000, hotelCompensationPaise: 2500 },
          hotelEvidence: { commitmentReference: "fixture-commitment", pickedUpAt: time, completionReference, disputeReason },
          entitlement: { status: hotelPaid ? "paid" : completionReference ? "earned" : "pending", route: "hotel" },
          reconciliation: {
            customerFeePaise: 3000, agreedHotelFoodPaise: 10000, hotelDeliveryPaise: completionReference ? 2500 : 0,
            riderDeliveryPaise: 0, grossDeliveryBalancePaise: completionReference ? 400 : 2900, authorizedRiderShortfallPaise: 0,
            hotelFood: { earnedPaise: completionReference ? 10000 : 0, effectivePaise: completionReference ? 10000 : 0 },
            vendorPayablePaise: completionReference ? 12500 : 0,
            vendorPaidPaise: hotelPaid ? 12500 : 0, vendorOutstandingPaise: completionReference && !hotelPaid ? 12500 : 0,
            riderOutstandingPaise: 0, riderPaidPaise: 0, refundedFoodPaise: 0, paidRecoveryPaise: 0,
            settlementStatus: hotelPaid ? "settled" : completionReference ? "outstanding" : "open",
            refundedDeliveryPaise: 100, pendingEntitlementPaise: completionReference ? 0 : 2500,
            payableEntitlementPaise: completionReference && !hotelPaid ? 2500 : 0, recordedPaidPaise: hotelPaid ? 2500 : 0, reversedEntitlementPaise: 0,
          },
          reconciliationHistory: history,
        } });
      }
      if (url.pathname === "/api/admin/orders") {
        return route.fulfill({ json: [
          { ...managed, status: completionReference ? "delivered" : managed.status },
          { ...managed, id: legacyId, billingSnapshot: null, status: "confirmed" },
        ] });
      }
      if (url.pathname.includes("/admin/auth")) return route.fulfill({ json: { id: "fixture-admin", role: "super_admin" } });
      return route.fulfill({ json: [] });
    });
    const page = await context.newPage();
    await page.goto(origin + "/admin/orders");
    await page.getByTestId("button-order-details-" + id).click();
    const panel = page.getByRole("region", { name: "Managed delivery operations" });
    const button = (name) => panel.getByRole("button", { name, exact: true });
    await expect(panel).toContainText("fixture-commitment");
    await expect(panel).toContainText("Awaiting Admin review");
    await expect(panel).toContainText("Customer billed delivery fee");
    await expect(panel).toContainText("₹30.00");
    await expect(panel).toContainText("fixture-refund");
    await expect(page.getByTestId("select-status-" + id)).toHaveCount(0);
    await expect(button("Request platform fallback")).toHaveCount(0);

    await button("Dispute hotel evidence").click();
    await panel.getByLabel("Dispute reason").fill("Delivery evidence was missing");
    await button("Dispute hotel evidence").click();
    await expect(panel).toContainText("Delivery evidence was missing");
    assert.equal(actions[0].expectedRevision, 13);
    assert.deepEqual(actions[0].command, { type: "dispute_hotel_evidence", reason: "Delivery evidence was missing" });

    await button("Verify hotel delivery").click();
    await panel.getByLabel("Verified proof reference").fill("fixture-checked-proof");
    await expect(button("Verify hotel delivery")).toBeDisabled();
    if (screenshots) {
      fs.mkdirSync(screenshots, { recursive: true });
      await page.screenshot({ path: path.join(screenshots, "admin-managed-evidence-review.png") });
    }
    await panel.getByRole("checkbox", { name: "I reviewed and verified the delivery evidence." }).check();
    await button("Verify hotel delivery").click();
    await expect(panel).toContainText("Verified by Admin");
    await expect(panel).toContainText("fixture-checked-proof");
    await expect(panel).toContainText("₹4.00");
    assert.equal(actions[1].expectedRevision, 14);
    assert.notEqual(actions[0].operationId, actions[1].operationId);
    assert.deepEqual(actions[1].command, { type: "complete_hotel", evidenceReference: "fixture-checked-proof", evidenceReviewed: true });

    await expect(panel).toContainText("Hotel food payable");
    await expect(panel).toContainText("₹125.00");
    await button("Record hotel payment").click();
    await panel.getByLabel("Verified reference").fill("bank:fixture-payment");
    await panel.getByLabel("Hotel food (paise)").fill("10000");
    await panel.getByLabel("Hotel delivery (paise)").fill("2500");
    await panel.getByRole("checkbox", { name: "I verified the external evidence and allocation." }).check();
    await button("Record in ledger").click();
    await expect(panel).toContainText("bank:fixture-payment");
    assert.equal(actions[2].expectedRevision, 15);
    assert.deepEqual(actions[2].command, { type: "record_vendor_paid", reference: "bank:fixture-payment",
      evidenceReviewed: true, foodPaise: 10000, deliveryPaise: 2500 });
    await expect(button("Record hotel payment")).toHaveCount(0);

    const managedSheet = page.getByTestId("order-detail-panel-" + id);
    await managedSheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(managedSheet).toHaveCount(0);
    await page.getByTestId("button-order-details-" + legacyId).click();
    await expect(page.getByTestId("select-status-" + legacyId)).toBeVisible();
    await expect(panel).toHaveCount(0);
  } finally {
    await browser.close();
  }
});
