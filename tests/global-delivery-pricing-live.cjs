const assert = require("node:assert/strict");
const { createHmac, randomUUID } = require("node:crypto");
const { mkdir, readFile } = require("node:fs/promises");
const path = require("node:path");
const { Client } = require("pg");
const { chromium } = require("../../rotihai-user/node_modules/@playwright/test");
const ts = require("typescript");

const origin = process.env.ROTIHAI_OPS_HTTP_TEST_ORIGIN;
const database = new URL(process.env.ROTIHAI_OPS_HTTP_TEST_DB);
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.username, "rotihai_ops_fixture");
assert.equal(database.pathname, "/rotihai_ops_combined");
const settings = "/api/admin/delivery-settings";
const endpoint = "/api/checkout/quote";
const screen = "/admin/delivery-settings";
const fixtureChef = "pricing-chef";
const west = "400070", east = "400024", future = "400001", inactive = "400999";
const addresses = { west: "pricing-west", east: "pricing-east", future: "pricing-future" };
const coords = distance => ({ customerLatitude: 19 + (distance / 6371) * (180 / Math.PI), customerLongitude: 73 });
const item = { id: "pricing-meal", quantity: 1 };
const webInput = (pincode = west, distance = 3, quantity = 1) => ({
  chefId: fixtureChef, items: [{ ...item, quantity }], addressPincode: pincode,
  address: `1 Fixture House, Fixture Lane, Fixture Area, Mumbai, ${pincode}`,
  ...coords(distance), useWallet: false, useBonus: false,
});

async function loadMobile(relative, imports = {}) {
  const fullPath = path.resolve("../rotihai-user/src/application/user/cart", relative);
  const source = await readFile(fullPath, "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  Function("module", "exports", "require", compiled)(module, module.exports, name => {
    assert.ok(Object.hasOwn(imports, name), "Unexpected mobile dependency " + name);
    return imports[name];
  });
  return module.exports;
}

async function main() {
  const db = new Client({ connectionString: database.href });
  await db.connect();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    await db.query("INSERT INTO delivery_areas(id,name,pincodes,is_active) VALUES " +
      "('pricing-west','Kurla West fixture',ARRAY[$1],true),('pricing-east','Kurla East fixture',ARRAY[$2],true)," +
      "('pricing-future','Future area fixture',ARRAY[$3],true),('pricing-inactive','Inactive area fixture',ARRAY[$4],false)," +
      "('pricing-empty','Empty area fixture',ARRAY[]::text[],true)", [west, east, future, inactive]);
    await db.query("INSERT INTO chefs(id,name,description,image,rating,review_count,category_id,chef_type,address," +
      "address_area,address_city,latitude,longitude,max_delivery_distance_km,is_active,onboarding_required) VALUES " +
      "($1,'Pricing fixture Kitchen','Fixture menu','','4.9',0,'fixture-category','home','Fixture pickup','Area','Mumbai',19,73,10,true,false)",
    [fixtureChef]);
    await db.query("INSERT INTO products(id,name,description,price,chef_id,category_id) VALUES " +
      "('pricing-meal','Pricing fixture meal','Synthetic order food',100,$1,'fixture-category')", [fixtureChef]);
    await db.query("INSERT INTO payment_settings(id,merchant_phone,merchant_name,enable_road_distance_multiplier) " +
      "VALUES ('pricing-payment','0000000000','Fixture Merchant',false)");
    await db.query("UPDATE payment_settings SET enable_road_distance_multiplier=false, platform_fee_enabled=false");
    const address = { building: "1 Fixture House", street: "Fixture Lane", area: "Fixture Area", city: "Mumbai", pincode: west };
    const profile = (await db.query("INSERT INTO users(id,name,phone,password_hash,address_building,address_street,address_area,address_city," +
      "address_pincode,location_confirmed,latitude,longitude,wallet_balance) VALUES " +
      "('pricing-customer','Pricing Customer','9000000001','fixture-only',$1,$2,$3,$4,$5,true,$6,$7,30) " +
      "RETURNING id,name,phone,latitude,longitude", [address.building, address.street, address.area, address.city, address.pincode,
      coords(3).customerLatitude, coords(3).customerLongitude])).rows[0];
    await db.query("INSERT INTO wallet_settings(id,max_usage_per_order) VALUES ('pricing-wallet',15)");
    await db.query("UPDATE wallet_settings SET max_usage_per_order=15, min_order_amount=0, is_active=true");
    await db.query("INSERT INTO coupons(code,description,discount_type,discount_value,valid_from,valid_until) " +
      "VALUES ('PRICINGTEST','Synthetic discount','fixed',10,now()-interval '1 day',now()+interval '1 day')");
    const historical = (await db.query("SELECT billing_snapshot,total,delivery_fee FROM orders WHERE id='ops-order'")).rows[0];
    assert.ok(historical);

    const context = await browser.newContext({ viewport: { width: 390, height: 900 }, serviceWorkers: "block" });
    await context.route("**/*", route => route.request().url().startsWith(origin + "/") ? route.continue() : route.abort());
    const page = await context.newPage();
    const run = async (method, path, expected, data, headers) => {
      const response = await context.request.fetch(origin + path, { method, data, headers });
      const body = await response.text();
      const allowed = Array.isArray(expected) ? expected : [expected];
      assert.ok(allowed.includes(response.status()), method + " " + path + " HTTP " + response.status() + " " + body);
      return body ? JSON.parse(body) : null;
    };
    await run("GET", settings + "?view=global", 401);
    await page.goto(origin + "/admin/login");
    await page.getByTestId("input-username").fill("ops-super");
    await page.getByTestId("input-password").fill(process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await page.waitForURL("**/admin/dashboard");
    const token = await page.evaluate(() => localStorage.getItem("adminToken"));
    assert.ok(token);
    const admin = { Authorization: "Bearer " + token };
    const manager = await run("POST", "/api/admin/auth/login", 200, {
      username: "ops-manager", password: process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD,
    });
    await require("./delivery-management-live.cjs")({ db, page, origin, run, admin,
      manager: { Authorization: "Bearer " + (manager.accessToken ?? manager.token) } });
    await page.goto(origin + screen + "?view=pricing");
    await page.getByRole("link", { name: "Manage Delivery Areas" }).click();
    await page.waitForURL("**/admin/delivery-areas");
    await page.getByText("Kurla West fixture", { exact: true }).first().waitFor();
    await page.goto(origin + screen + "?view=pricing");
    await page.getByText("Add a valid pincode in Delivery Areas.").waitFor();
    const old = await run("POST", settings, 201, { name: "Legacy West 3 km", minDistance: 0, maxDistance: 10, price: 79, pincode: west }, admin);
    async function addGlobal(name, min, max, price) {
      await page.getByTestId("input-new-name").fill(name);
      await page.getByTestId("input-new-min").fill(String(min));
      await page.getByTestId("input-new-max").fill(String(max));
      await page.getByTestId("input-new-price").fill(String(price));
      const [response] = await Promise.all([
        page.waitForResponse(res => res.url().endsWith(settings) && res.request().method() === "POST"),
        page.getByTestId("button-create-setting").click(),
      ]);
      assert.equal(response.status(), 201, await response.text());
      await page.getByRole("heading", { name, exact: true }).waitFor();
    }
    for (const slab of [["Local fixture band", 0, 2, 20], ["Mid fixture band", 2.01, 5, 30], ["Outer fixture band", 5.01, 8, 45]]) {
      await addGlobal(...slab);
    }
    const overlap = await context.request.post(origin + settings, { headers: admin,
      data: { name: "Overlapping fixture", price: 98, minDistance: 1.9, maxDistance: 2.1 } });
    assert.ok([400, 409].includes(overlap.status()), await overlap.text());
    await page.getByRole("button", { name: "View legacy pincode overrides" }).click();
    await page.getByTestId("card-setting-" + old.id).waitFor();
    await page.getByRole("link", { name: /Payouts and funding/ }).click();
    await run("POST", "/api/admin/delivery-partner-payouts", 201, {
      name: "Independent fixture Rider rate", minDistance: 0, maxDistance: 10, payoutAmount: 47, isActive: true,
    }, admin);
    await page.reload();
    await page.getByText("Independent fixture Rider rate", { exact: false }).or(page.getByText("₹47", { exact: true })).first().waitFor();
    const preCutover = await run("POST", endpoint, 200, webInput());
    assert.equal(preCutover.bill.deliveryFeePaise, 7900);
    assert.equal(preCutover.delivery.rateScope, undefined);

    const policy = { kind: "customerPricing", key: "default", expectedVersion: 0, status: "draft",
      effectiveAt: null, reason: "Synthetic pricing fixture", config: { removeOrdinarySubtotalWaiver: true, rateScope: "global" } };
    const baseline = (await run("GET", settings + "?view=hybrid", 200, undefined, admin)).policies.find(row => row.kind === "customerPricing" && row.key === "default");
    const draft = await run("POST", settings, 201, { hybridPolicy: { ...policy, expectedVersion: baseline?.version ?? 0 } }, admin);
    assert.equal((await run("POST", endpoint, 200, webInput())).bill.deliveryFeePaise, 7900);
    const pending = await run("POST", settings, 201, { hybridPolicy: { ...policy, expectedVersion: draft.policy.version,
      status: "approved", effectiveAt: "2099-01-01T00:00:00Z" } }, admin);
    assert.equal((await run("POST", endpoint, 200, webInput())).bill.deliveryFeePaise, 7900);
    const active = await run("POST", settings, 201, { hybridPolicy: { ...policy, expectedVersion: pending.policy.version,
      status: "approved", effectiveAt: "2026-01-01T00:00:00Z" } }, admin);
    const overview = await run("GET", settings + "?view=global", 200, undefined, admin);
    assert.deepEqual(overview.pricing, { pricingVersion: 2, rateScope: "global", policyRevision: active.policy.version });
    assert.equal(overview.rates.filter(rate => !rate.pincode).length, 3);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM delivery_settings WHERE pincode = $1", [west])).rows[0].n, 1);
    console.log("PASS real Admin navigation, saved global slabs, pincode records, overlap and authorization. Draft and future approval preserve compatibility.");

    const quote = input => run("POST", endpoint, 200, input);
    const reviewed = await quote(webInput());
    for (const pincode of [west, east, future]) {
      const result = await quote(webInput(pincode));
      assert.equal(result.bill.deliveryFeePaise, 3000);
      assert.equal(result.distance.billingDistanceKm, 3);
      assert.equal(result.delivery.rateScope, "global");
    }
    for (const [distance, fee] of [[2, 2000], [2.01, 3000], [5, 3000], [5.01, 4500]]) {
      assert.equal((await quote(webInput(west, distance))).bill.deliveryFeePaise, fee);
    }
    for (const units of [1, 2, 3, 5, 6]) assert.equal((await quote(webInput(west, 3, units))).bill.deliveryFeePaise, 3000);
    for (const input of [webInput(inactive), webInput("401000"), webInput(west, 8.1), webInput(west, 10), webInput(west, 10.1)]) {
      assert.equal((await run("POST", endpoint, 400, input)).code, "OUTSIDE_ZONE");
    }
    for (const input of [webInput("bad"), webInput(""), { ...webInput(), customerLatitude: null }, { ...webInput(), customerLongitude: "" }]) {
      assert.equal((await run("POST", endpoint, 400, input)).code, "INVALID_ADDRESS");
    }
    const preview = async (areaId, pincode) => {
      const query = new URLSearchParams({ view: "coverage-preview", areaId, pincode, chefId: fixtureChef, mode: "current", distance: "3", subtotalPaise: "10000" });
      return run("GET", settings + "?" + query, 200, undefined, admin);
    };
    for (const [areaId, pincode] of [[addresses.west, west], [addresses.east, east], [addresses.future, future]]) {
      const result = await preview(areaId, pincode);
      assert.equal(result.serviceable, true);
      assert.equal(result.feePaise, reviewed.bill.deliveryFeePaise);
      assert.equal(result.riderPayoutPaise, 4700);
    }
    assert.equal((await preview("pricing-empty", west)).serviceable, false);
    await page.getByRole("link", { name: "Configuration Review", exact: true }).click();
    await page.getByLabel("Active delivery area").selectOption("pricing-empty");
    await page.getByText("This area needs a valid pincode in Delivery Areas.").waitFor();
    assert.ok(await page.getByRole("button", { name: "Calculate preview" }).isDisabled());
    await page.getByLabel("Active delivery area").selectOption(addresses.east);
    await page.getByLabel("Delivery pincode").selectOption(east);
    await page.getByLabel("Pickup kitchen").selectOption(fixtureChef);
    await page.getByLabel("Destination input").selectOption("distance");
    await page.getByLabel("Test straight-line distance (km)").fill("3");
    await page.getByRole("button", { name: "Calculate preview" }).click();
    await page.getByText("Serviceable", { exact: true }).waitFor();
    await page.getByText("₹30.00", { exact: true }).waitFor();
    await page.getByText("₹47.00", { exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const screenshots = process.env.ROTIHAI_WEB_TEST_SCREENSHOTS;
    if (screenshots) {
      await mkdir(screenshots, { recursive: true });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: path.join(screenshots, "global-coverage-390.png"), fullPage: true });
    }
    console.log("PASS global West/East/new area, price boundaries, coverage errors, no subtotal waiver and responsive Admin preview with independent Rider payout.");

    const cartRules = await loadMobile("cartRules.ts");
    const mobile = await loadMobile("billingQuote.ts", { "./cartRules": cartRules });
    const { customerLatitude, customerLongitude } = coords(3);
    const input = mobile.checkoutQuoteInput(fixtureChef, [item], { building: "1 Fixture House", street: "Fixture Lane",
      area: "Fixture Area", city: "Mumbai", pincode: west, latitude: customerLatitude, longitude: customerLongitude });
    const mobileQuote = await mobile.checkoutQuoteQuery("guest", (_path, body) => quote(body), input).queryFn();
    assert.deepEqual(mobileQuote.bill, reviewed.bill);
    assert.deepEqual(mobileQuote.delivery, reviewed.delivery);
    const customerToken = process.env.ROTIHAI_PRICING_BROWSER_CUSTOMER_TOKEN;
    assert.ok(customerToken);
    const customerHeaders = { Authorization: "Bearer " + customerToken };
    let browserQuoteError;
    {
      const discounted = await run("POST", endpoint, 200, { ...webInput(), couponCode: "PRICINGTEST", useWallet: true }, customerHeaders);
      assert.deepEqual([discounted.bill.deliveryFeePaise, discounted.bill.discountPaise, discounted.bill.walletCreditPaise, discounted.bill.payablePaise],
        [3000, 1000, 1500, 10500]);
      const customer = await browser.newContext({ viewport: { width: 390, height: 900 }, serviceWorkers: "block",
        geolocation: { latitude: profile.latitude, longitude: profile.longitude, accuracy: 10 }, permissions: ["geolocation"] });
      try {
        await customer.route("**/*", route => {
          const url = new URL(route.request().url());
          if (url.origin === origin) return route.continue();
          if (url.hostname === "tile.openstreetmap.org") return route.fulfill({ contentType: "image/png",
            body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=", "base64") });
          return route.abort();
        });
        const customerPage = await customer.newPage();
        const calls = [];
        customerPage.on("response", response => {
          const url = new URL(response.url());
          if (url.origin === origin && url.pathname.startsWith("/api/")) calls.push([url.pathname, response.status()]);
        });
        await customerPage.addInitScript(({ customerToken, profile, address, fixtureChef, item }) => {
          const location = { ...address, latitude: profile.latitude, longitude: profile.longitude };
          localStorage.setItem("userToken", customerToken);
          localStorage.setItem("userData", JSON.stringify({ ...profile, ...location, phoneVerified: true, locationConfirmed: true, address: JSON.stringify(address) }));
          localStorage.setItem("validatedPincode", JSON.stringify({ ...location, validatedAt: new Date().toISOString() }));
          localStorage.setItem("userPincode", address.pincode);
          localStorage.setItem("streetRefinement", JSON.stringify({ ...address, skipped: true, savedAt: new Date().toISOString() }));
          localStorage.setItem("checkoutFormData", JSON.stringify({ customerName: profile.name, phone: profile.phone,
            addressBuilding: address.building, addressStreet: address.street, addressArea: address.area, addressPincode: address.pincode,
            addressCity: address.city, customerLatitude: profile.latitude, customerLongitude: profile.longitude }));
          localStorage.setItem("cart-storage", JSON.stringify({ state: { carts: [{ chefId: fixtureChef, chefName: "Pricing fixture Kitchen",
            chefLatitude: 19, chefLongitude: 73, categoryId: "fixture-category", categoryName: "Fixture category", items: [{
              ...item, name: "Pricing fixture meal", price: 100, chefId: fixtureChef, chefName: "Pricing fixture Kitchen",
              categoryId: "fixture-category", categoryName: "Fixture category", effectiveMode: "instant", stockQuantity: 100,
            }] }], userLatitude: profile.latitude, userLongitude: profile.longitude, isLocationExact: true }, version: 0 }));
        }, { customerToken, profile, address, fixtureChef, item });
        try {
          const profileResponse = customerPage.waitForResponse(res => res.url().endsWith("/api/user/profile") && res.ok());
          await customerPage.goto(origin + "/");
          await profileResponse;
          await customerPage.getByTestId("button-cart").click();
          const firstQuote = customerPage.waitForResponse(res => res.url().endsWith(endpoint), { timeout: 6500 }).catch(() => null);
          await customerPage.getByTestId("button-checkout").first().click();
          let response = await firstQuote;
          if (!response?.ok()) {
            await customerPage.getByRole("button", { name: "Use my current location", exact: true }).first().click({ timeout: 8000 });
            const afterPin = customerPage.waitForResponse(res => res.url().endsWith(endpoint) && res.ok());
            await customerPage.getByRole("button", { name: "Yes, Deliver Here", exact: true }).click();
            response = await afterPin;
          }
          assert.deepEqual((await response.json()).bill, mobileQuote.bill);
          if (screenshots) {
            await customerPage.screenshot({ path: path.join(screenshots, "global-web-checkout-390.png"), fullPage: true });
          }
          console.log("PASS real Customer Web checkout in Chrome and server-priced Customer Mobile adapter agree; coupon and wallet retain the global charge.");
        } catch (error) {
          browserQuoteError = error;
          console.error("Customer Web response statuses", JSON.stringify(calls));
          if (screenshots) await customerPage.screenshot({ path: path.join(screenshots, "global-web-checkout-error.png"), fullPage: true });
        }
      } finally {
        await customer.close();
      }
    }
    const place = (quoteId, locationConfirmed, key, status) => run("POST", "/api/orders", status, {
      ...webInput(), quoteId, locationConfirmed, customerName: "Fixture Customer", phone: "9000000000",
      addressBuilding: "1 Fixture House", addressStreet: "Fixture Lane", addressArea: "Fixture Area", addressCity: "Mumbai",
      categoryId: "fixture-category", categoryName: "Fixture category",
    }, { "Idempotency-Key": key });
    assert.equal((await place(preCutover.quoteId, true, randomUUID(), 409)).code, "PRICE_CHANGED");
    assert.equal((await place(reviewed.quoteId, false, randomUUID(), 400)).code, "DELIVERY_PIN_NOT_CONFIRMED");
    const key = randomUUID();
    const orders = await Promise.all([place(reviewed.quoteId, true, key, [200, 201]), place(reviewed.quoteId, true, key, [200, 201])]);
    assert.ok(orders[0].id);
    assert.equal(orders[0].id, orders[1].id);
    const saved = await db.query("SELECT delivery_fee,total,delivery_partner_payout,billing_snapshot FROM orders WHERE billing_quote_id=$1", [reviewed.quoteId]);
    assert.equal(saved.rowCount, 1);
    assert.equal(Number(saved.rows[0].delivery_fee), 30);
    assert.equal(Number(saved.rows[0].delivery_partner_payout), 47);
    assert.equal(Math.round(Number(saved.rows[0].total) * 100), reviewed.bill.payablePaise);
    assert.deepEqual(saved.rows[0].billing_snapshot.bill, reviewed.bill);
    assert.deepEqual((await db.query("SELECT billing_snapshot,total,delivery_fee FROM orders WHERE id='ops-order'")).rows[0], historical);
    console.log("PASS Web request and real Customer Mobile adapter match; PRICE_CHANGED; pin gate; concurrent replay; immutable bill and historical order.");
    const gateway = "/api/payments/gateway/orders/" + orders[0].id;
    const proof = { "X-RotiHai-Payment-Proof": reviewed.paymentAccessToken };
    await run("POST", gateway + "/session", 404);
    const session = await run("POST", gateway + "/session", 200, { amountPaise: 100 }, proof);
    assert.equal(session.amountPaise, reviewed.bill.payablePaise);
    const amount = session.amountPaise / 100;
    const sendWebhook = (event, signed = true) => {
      const timestamp = String(Date.now());
      const body = JSON.stringify(event);
      const signature = createHmac("sha256", process.env.ROTIHAI_MOCK_WEBHOOK_SECRET).update(timestamp).update(body).digest("base64");
      return context.request.post(origin + "/api/payments/gateway/webhook", { data: body, headers: {
        "Content-Type": "application/json", "x-webhook-timestamp": timestamp, "x-webhook-signature": signed ? signature : "",
      }});
    };
    const webhook = (merchantOrderId, receiptId, price, signed = true) => sendWebhook({
      type: "PAYMENT_SUCCESS_WEBHOOK", event_time: new Date().toISOString(),
      data: { order: { order_id: merchantOrderId, order_currency: "INR", order_amount: price },
        payment: { cf_payment_id: receiptId, payment_status: "SUCCESS",
          payment_currency: "INR", payment_amount: price, order_id: merchantOrderId, payment_time: new Date().toISOString() } } }, signed);
    const receiptId = "pricing-payment-receipt";
    assert.equal((await webhook(session.orderId, receiptId, amount, false)).status(), 401);
    assert.equal((await webhook(session.orderId, receiptId, amount - 1)).status(), 409);
    for (let replay = 0; replay < 2; replay++) {
      const response = await webhook(session.orderId, receiptId, amount);
      assert.equal(response.status(), 200, await response.text());
    }
    const receipts = await db.query("SELECT amount_paise,outcome,reason FROM payment_receipts WHERE order_id=$1", [orders[0].id]);
    assert.equal(receipts.rowCount, 1);
    assert.equal(Number(receipts.rows[0].amount_paise), session.amountPaise);
    assert.equal(receipts.rows[0].outcome, "confirmed", receipts.rows[0].reason);
    await run("POST", gateway + "/refunds", 409, { refundId: randomUUID(), amountPaise: session.amountPaise + 1 }, admin);
    const refund = { refundId: randomUUID(), amountPaise: 1000 };
    for (let replay = 0; replay < 2; replay++) await run("POST", gateway + "/refunds", 200, refund, admin);
    const refundEvent = { type: "REFUND_STATUS_WEBHOOK", data: { refund: { refund_id: refund.refundId,
      order_id: session.orderId, refund_currency: "INR", refund_amount: refund.amountPaise / 100,
      cf_refund_id: "pricing-refund-receipt", refund_status: "SUCCESS" } } };
    for (let replay = 0; replay < 2; replay++) {
      const response = await sendWebhook(refundEvent);
      assert.equal(response.status(), 200, await response.text());
    }
    const refunds = await db.query("SELECT amount_paise,state FROM order_gateway_refunds WHERE order_id=$1", [orders[0].id]);
    assert.equal(refunds.rowCount, 1);
    assert.equal(Number(refunds.rows[0].amount_paise), refund.amountPaise);
    assert.equal(refunds.rows[0].state, "success");
    const lateQuote = await quote(webInput());
    const lateOrder = await place(lateQuote.quoteId, true, randomUUID(), 201);
    const lateSession = await run("POST", "/api/payments/gateway/orders/" + lateOrder.id + "/session", 200, {},
      { "X-RotiHai-Payment-Proof": lateQuote.paymentAccessToken });
    await db.query("UPDATE orders SET expires_at = (now() AT TIME ZONE 'UTC') - interval '1 second' WHERE id=$1", [lateOrder.id]);
    const late = await webhook(lateSession.orderId, "pricing-late-receipt", lateSession.amountPaise / 100);
    assert.equal(late.status(), 200, await late.text());
    const lateReceipt = (await db.query("SELECT outcome,reason FROM payment_receipts WHERE order_id=$1", [lateOrder.id])).rows[0];
    assert.deepEqual(lateReceipt, { outcome: "review_required", reason: "payment_after_order_expiry" });
    console.log("PASS mock gateway charges the saved bill, rejects tampering, confirms on-time payment, preserves late review and records one refund across replay.");

    const hotel = "pricing-hotel";
    await db.query("INSERT INTO chefs(id,name,description,image,rating,review_count,category_id,chef_type,address,address_area," +
      "address_city,latitude,longitude,max_delivery_distance_km,service_pincodes,is_active,onboarding_required) VALUES " +
      "($1,'Pricing fixture Hotel','Hotel menu','','4.9',0,'fixture-category','restaurant','Fixture pickup','Area','Mumbai',19,73,5,ARRAY[$2],true,false)", [hotel, west]);
    await db.query("INSERT INTO products(id,name,description,price,hotel_price,chef_id,category_id) VALUES " +
      "('pricing-hotel-meal','Hotel fixture meal','Synthetic Hotel food',100,100,$1,'fixture-category')", [hotel]);
    const approval = { status: "approved", effectiveAt: "2026-01-01T00:00:00Z", reason: "Synthetic Hotel pricing review" };
    for (const [kind, key, config] of [
      ["businessType", "restaurant", { allowedModes: ["hotel_only", "hybrid"], selfDeliveryEligible: true, platformRiderEligible: true }],
      ["hotelPayout", "pricing-hotel", { agreementRef: "pricing-contract", belowMinimumPaise: 2500, maxPayoutPaise: 2500, slabOverrides: [] }],
      ["riderFunding", "default", { sponsor: "platform", fundingAgreementRef: "pricing-funding", maxShortfallPaise: 2500 }],
    ]) {
      const savedPolicies = (await run("GET", settings + "?view=hybrid", 200, undefined, admin)).policies;
      const expectedVersion = savedPolicies.find(existing => existing.kind === kind && existing.key === key)?.version ?? 0;
      await run("POST", settings, 201, { hybridPolicy: { ...approval, expectedVersion, kind, key, config,
        ...(kind === "businessType" ? {} : { agreementVerified: true }),
      } }, admin);
    }
    await run("PATCH", "/api/admin/chefs/" + hotel, 200, { hybridPolicy: { ...approval, expectedVersion: 0, config: {
      mode: "hybrid", selfDeliveryEnabled: true, minimumOrderPaise: 20000, allowPaidBelowMinimum: true,
      confirmationTimeoutMinutes: 5, selfDeliveryRadiusKm: 4, platformFallbackAllowed: true, fallbackPayoutCeilingPaise: 5500,
      hotelPayoutPolicyKey: "pricing-hotel",
    } } }, admin);
    const hotelInput = (quantity, distance = 3) => ({
      ...webInput(west, distance, quantity), chefId: hotel, items: [{ id: "pricing-hotel-meal", quantity }],
    });
    const rejected = await run("POST", endpoint, 409, hotelInput(1));
    assert.equal(rejected.code, "HYBRID_AGREEMENT_REQUIRED");
    const agreementAdmin = "/api/admin/chefs/" + hotel + "/hybrid-delivery";
    const initial = await run("GET", agreementAdmin, 200, undefined, admin);
    await run("POST", "/api/admin/partners", 200, { chefId: hotel, username: "pricing-partner",
      email: "pricing-partner@example.test", password: process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD }, admin);
    const { agreement } = await run("POST", agreementAdmin, 200, { action: "publish", policyDigest: initial.policyDigest,
      settlementTerms: "Synthetic settlement terms for isolated checkout tests.", reason: approval.reason }, admin);
    const partner = await run("POST", "/api/partner/auth/login", 200, { username: "pricing-partner",
      password: process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD });
    const partnerHeaders = { Authorization: "Bearer " + partner.accessToken };
    const accepted = await run("POST", "/api/partner/delivery-agreement", 200, { action: "accept", agreementId: agreement.id,
      digest: agreement.digest, accepted: true }, partnerHeaders);
    await run("POST", agreementAdmin, 200, { action: "approve", agreementId: agreement.id, expectedEventId: null,
      operationalReview: true, reason: approval.reason }, admin);
    await run("POST", "/api/partner/delivery-agreement", 200, { action: "availability", available: true,
      expectedEventId: accepted.availabilityEventId, reason: approval.reason }, partnerHeaders);
    let belowMinimumOrderId;
    let fallbackOrderId;
    for (const [quantity, distance, feePaise, hotelPayout] of [[1, 3, 3000, 2500], [3, 3, 3000, 0], [1, 4.5, 3000, null]]) {
      const body = hotelInput(quantity, distance);
      const hotelCustomer = hotelPayout === 0 ? undefined : customerHeaders;
      const review = await run("POST", endpoint, 200, body, hotelCustomer);
      const order = await run("POST", "/api/orders", 201, { ...body, quoteId: review.quoteId, locationConfirmed: true,
        customerName: "Fixture Hotel Customer", phone: hotelCustomer ? profile.phone : "9000000000",
        categoryId: "fixture-category", categoryName: "Fixture category",
      }, { ...hotelCustomer, "Idempotency-Key": randomUUID() });
      const { rows } = await db.query("SELECT snapshot FROM hybrid_delivery_executions WHERE order_id=$1", [order.id]);
      assert.equal(rows.length, 1);
      const { snapshot } = rows[0];
      assert.equal(snapshot.customerFeePaise, feePaise);
      assert.equal(snapshot.hotelCompensationPaise, hotelPayout);
      assert.equal(snapshot.platformFallback.riderPayoutPaise, 4700);
      assert.equal(snapshot.platformFallback.sponsor, "platform");
      if (hotelPayout === 2500) belowMinimumOrderId = order.id;
      if (hotelPayout === null) fallbackOrderId = order.id;
    }
    assert.equal((await run("POST", endpoint, 400, hotelInput(1, 5.01))).code, "OUTSIDE_ZONE");
    assert.equal((await quote(hotelInput(1, 5))).bill.deliveryFeePaise, 3000);
    console.log("PASS unapproved Hotel rejected; accepted and approved Hotel orders save independent below/above-minimum compensation and funded Rider fallback.");
    assert.ok(belowMinimumOrderId);
    const hotelId = belowMinimumOrderId;
    async function confirmHotelOrder(orderId, receiptId) {
      const session = await run("POST", "/api/payments/gateway/orders/" + orderId + "/session", 200, {}, customerHeaders);
      const receipt = await webhook(session.orderId, receiptId, session.amountPaise / 100);
      assert.equal(receipt.status(), 200, await receipt.text());
      assert.equal((await db.query("SELECT outcome FROM payment_receipts WHERE order_id=$1", [orderId])).rows[0].outcome, "confirmed");
      await run("PATCH", "/api/admin/orders/" + orderId + "/payment", 200, { paymentStatus: "confirmed" }, admin);
    }
    await confirmHotelOrder(hotelId, "pricing-hotel-receipt");
    const partnerOrder = "/api/partner/orders/" + hotelId;
    const adminOrder = "/api/admin/orders/" + hotelId + "/hybrid-delivery";
    const newOperation = expectedRevision => ({ expectedRevision, operationId: randomUUID() });
    await run("POST", partnerOrder + "/accept", 200, { ...newOperation(0), deliveryRoute: "hotel" }, partnerHeaders);
    const commitmentReference = "Synthetic Hotel Rider commitment";
    await run("POST", partnerOrder + "/hybrid-delivery", 200, {
      ...newOperation(1), command: { type: "confirm_hotel", commitmentReference },
    }, partnerHeaders);
    await run("PATCH", partnerOrder + "/status", 200, { ...newOperation(2), status: "prepared" }, partnerHeaders);
    await run("POST", partnerOrder + "/hybrid-delivery", 200, {
      ...newOperation(3), command: { type: "hotel_pickup", commitmentReference },
    }, partnerHeaders);
    await run("POST", adminOrder, 200, { ...newOperation(4), command: { type: "complete_hotel",
      evidenceReference: "Synthetic recipient-confirmed drop", evidenceReviewed: true } }, admin);
    const reference = "bank:pricing-hotel-payout";
    const reconciliation = { ...newOperation(5), command: { type: "record_vendor_paid", reference,
      foodPaise: 10000, deliveryPaise: 2500, evidenceReviewed: true } };
    await run("POST", adminOrder + "/reconciliation", 409, reconciliation, admin);
    const payout = "/api/admin/payouts/reconciliation";
    const statementDigest = "d".repeat(64);
    const checker = await run("POST", "/api/admin/auth/login", 200, { username: "ops-checker", password: process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD });
    async function approvePayout(sourceId, scope, reference, amountPaise) {
      await run("POST", payout, 201, { sourceId, scope, reference, amountPaise,
        settledAt: new Date().toISOString(), statementDigest }, admin);
      await run("POST", payout + "/approve", 200, { reference, statementDigest, beneficiaryMatched: true },
        { Authorization: "Bearer " + checker.accessToken });
    }
    await approvePayout(hotelId, "hybrid_vendor", reference, 12500);
    for (let replay = 0; replay < 2; replay++) await run("POST", adminOrder + "/reconciliation", 200, reconciliation, admin);
    const execution = (await db.query("SELECT state FROM hybrid_delivery_executions WHERE order_id=$1", [hotelId])).rows[0].state;
    assert.equal(execution.entitlement.paidPaise, 2500);
    assert.equal(execution.hotelFood.paidPaise, 10000);
    const recorded = await db.query("SELECT count(*)::int AS n FROM hybrid_delivery_events WHERE order_id=$1 AND command->>'type'='record_vendor_paid'", [hotelId]);
    assert.equal(recorded.rows[0].n, 1);
    console.log("PASS global Hotel order completes, requires independent payout evidence and records food plus delivery settlement once.");
    assert.ok(fallbackOrderId);
    await confirmHotelOrder(fallbackOrderId, "pricing-fallback-receipt");
    const riderPhone = "9000000047";
    await db.query("INSERT INTO delivery_personnel(id,name,phone,password_hash,status,is_active,onboarding_required,hybrid_service_pincodes) " +
      "SELECT 'pricing-rider','Pricing fixture Rider',$1,password_hash,'available',true,false,ARRAY[$2] " +
      "FROM delivery_personnel WHERE id='fixture-rider'", [riderPhone, west]);
    const rider = await run("POST", "/api/delivery/login", 200, { phone: riderPhone, password: process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD });
    const riderHeaders = { Authorization: "Bearer " + rider.token };
    const fallbackPartner = "/api/partner/orders/" + fallbackOrderId;
    await run("POST", fallbackPartner + "/accept", 200, { ...newOperation(0), deliveryRoute: "platform" }, partnerHeaders);
    await run("PATCH", fallbackPartner + "/status", 200, { ...newOperation(1), status: "prepared" }, partnerHeaders);
    const riderOrder = "/api/delivery/orders/" + fallbackOrderId;
    await run("POST", riderOrder + "/claim", 200, newOperation(2), riderHeaders);
    const assignmentRevision = 3;
    await run("POST", riderOrder + "/accept", 200, { ...newOperation(3), assignmentRevision }, riderHeaders);
    await run("POST", riderOrder + "/pickup", 200, { ...newOperation(4), assignmentRevision }, riderHeaders);
    const delivered = { ...newOperation(5), assignmentRevision };
    for (let replay = 0; replay < 2; replay++) await run("POST", riderOrder + "/deliver", 200, delivered, riderHeaders);
    const riderReference = "bank:pricing-rider-payment";
    const riderSettlement = { ...newOperation(6), command: { type: "record_paid", reference: riderReference } };
    const riderReconcile = "/api/admin/orders/" + fallbackOrderId + "/hybrid-delivery/reconciliation";
    await run("POST", riderReconcile, 409, riderSettlement, admin);
    await approvePayout(fallbackOrderId, "hybrid_rider", riderReference, 4700);
    for (let replay = 0; replay < 2; replay++) await run("POST", riderReconcile, 200, riderSettlement, admin);
    const riderExecution = (await db.query("SELECT state FROM hybrid_delivery_executions WHERE order_id=$1", [fallbackOrderId])).rows[0].state;
    assert.equal(riderExecution.entitlement.paidPaise, 4700);
    assert.equal(riderExecution.entitlement.shortfallPaise, 1700);
    const riderPaid = await db.query("SELECT count(*)::int AS n FROM hybrid_delivery_events WHERE order_id=$1 AND command->>'type'='record_paid'", [fallbackOrderId]);
    assert.equal(riderPaid.rows[0].n, 1);
    console.log("PASS funded Hotel fallback reached a real Rider claim, pickup, delivery and independently approved ₹47 settlement without a duplicate earning.");
    const sqlGuide = await readFile("docs/hybrid-delivery/GLOBAL_DELIVERY_PRICING_MANUAL_SQL.md", "utf8");
    for (const [, statement] of sqlGuide.matchAll(/```sql\s+([\s\S]*?)```/g)) await db.query(statement);
    await run("POST", settings, 201, { hybridPolicy: { ...policy, expectedVersion: active.policy.version,
      status: "approved", effectiveAt: "2026-01-01T00:00:00Z",
      config: { removeOrdinarySubtotalWaiver: true, rateScope: "pincode_first" } } }, admin);
    assert.equal((await quote(webInput())).bill.deliveryFeePaise, 7900);
    assert.deepEqual((await db.query("SELECT billing_snapshot,total,delivery_fee FROM orders WHERE id='ops-order'")).rows[0], historical);
    console.log("PASS read-only manual SQL on fixture and policy rollback restores pincode-first without rewriting history.");
    if (browserQuoteError) throw browserQuoteError;
  } finally {
    await browser.close();
    await db.end();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
