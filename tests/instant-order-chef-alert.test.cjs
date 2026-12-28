const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");

function load(file, bindings, exports) {
  const source = readFileSync("server/services/" + file + ".ts", "utf8")
    .replace(/^import .*$/gm, "").replace(/^export /gm, "");
  return new Function(...Object.keys(bindings),
    stripTypeScriptTypes(source) + "\nreturn {" + exports.join(",") + "};")(...Object.values(bindings));
}

function fixture(type, enabled = true) {
  const order = { id: "order", userId: "owner", chefId: "assigned-chef", status: "pending",
    paymentStatus: "pending", paymentSource: "google-pay", billingSnapshot: {} };
  const orders = { id: "order-id" }, chefs = { id: "chef-id", chefType: "type" }, adminSettings = { key: "policy" };
  let enrolled = false, reported = false, pending = false;
  const sent = [], changes = [];
  const sql = (s, ...args) => String.raw({ raw: s }, ...args).trim();
  const tx = {
    select: () => ({ from: table => ({ where: () => Object.assign(Promise.resolve(
      table === orders ? [order] : table === chefs ? [{ type }] : [{ value: JSON.stringify({ [type]: true }) }]
    ), { for: (mode) => { assert.equal(mode, "update"); return [order]; } }) }) }),
    execute: async q => {
      if (q.startsWith("INSERT INTO public.instant_order_release")) {
        enrolled = true;
      } else if (q.startsWith("SELECT 1 FROM public.instant_order_release")) {
        return { rows: enrolled ? [{}] : [] };
      } else if (q.includes("SET payment_reported_at=now()")) {
        if (reported) return { rows: [] };
        reported = true;
        return { rows: [{ order_id: order.id }] };
      } else if (q.startsWith("INSERT INTO public.instant_order_events")) {
        assert.match(q, /'reported'/);
        changes.push("queued");
        pending = true;
      } else if (q.includes("FOR UPDATE SKIP LOCKED")) {
        return { rows: pending ? [{ order_id: order.id, event_type: "reported" }] : [] };
      } else if (q.includes("SET delivered_at=now()")) {
        pending = false;
      } else {
        assert.fail("Unexpected database operation: " + q);
      }
      return { rows: [] };
    },
  };
  const db = { ...tx, transaction: async work => work(tx) };
  const base = { db, sql, orders, eq: () => true };
  const intake = load("instantOrderEnrollment", { ...base, chefs, adminSettings,
    process: { env: { ROTIHAI_QA_INSTANT_ORDER_RELEASE: String(enabled) } } },
    ["enrolInstantOrder", "recordInstantPaymentReport", "instantApprovalEnabled"]);
  const worker = load("instantOrderEvents", { ...base, hostedRestricted: () => false,
    instantApprovalEnabled: intake.instantApprovalEnabled,
    broadcastPaymentInitiated: (...args) => sent.push(args),
    broadcastOrderUpdate: () => assert.fail("Unexpected order update before approval"),
    broadcastPreparedOrderToAvailableDelivery: () => assert.fail("Unexpected dispatch before approval"),
  }, ["flushInstantOrderEvents"]);
  return { ...intake, ...worker, order, tx, sent, changes, enrolled: () => enrolled };
}

for (const type of ["home", "restaurant"]) {
  test(type + ": I Paid alerts only the assigned chef once without verifying or releasing payment", async () => {
    const f = fixture(type);
    await f.enrolInstantOrder(f.tx, f.order, "owner");
    assert.equal(f.enrolled(), true);
    assert.equal(await f.recordInstantPaymentReport(f.order.id, "another-buyer"), "forbidden");
    await f.flushInstantOrderEvents();
    assert.deepEqual(f.sent, []);
    assert.equal(await f.recordInstantPaymentReport(f.order.id, "owner"), "reported");
    assert.equal(await f.recordInstantPaymentReport(f.order.id, "owner"), "reported");
    await f.flushInstantOrderEvents();
    await f.flushInstantOrderEvents();
    assert.deepEqual(f.changes, ["queued"]);
    assert.deepEqual(f.sent, [["assigned-chef", "order"]]);
    assert.equal(f.order.status, "pending");
    assert.equal(f.order.paymentStatus, "pending");
  });
}

test("gateway modes and flag-off never enroll", async () => {
  for (const paymentSource of ["mock", "cashfree-sandbox", "cashfree-live", "unavailable", null]) {
    const f = fixture("home");
    await f.enrolInstantOrder(f.tx, { ...f.order, paymentSource }, "owner");
    assert.equal(f.enrolled(), false);
  }
  const off = fixture("restaurant", false);
  await off.enrolInstantOrder(off.tx, off.order, "owner");
  assert.equal(await off.recordInstantPaymentReport(off.order.id, "owner"), null);
  await off.flushInstantOrderEvents();
  assert.equal(off.enrolled(), false);
  assert.deepEqual(off.sent, []);
});
