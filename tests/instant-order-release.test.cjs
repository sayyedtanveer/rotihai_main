const { test } = require("node:test");
const assert = require("node:assert/strict");
const { canReleaseInstantOrder } = require("../server/services/instantOrderRelease.ts");

const ready = {
  payment: "verified", partner: "accepted",
  adminRequired: false, adminApproved: false, released: false,
};

test("neither decision can release an order by itself", () => {
  assert.equal(canReleaseInstantOrder("pending", { ...ready, partner: "waiting" }), false);
  assert.equal(canReleaseInstantOrder("pending", { ...ready, payment: "pending" }), false);
  assert.equal(canReleaseInstantOrder("pending", ready), true);
});

test("the snapshotted Admin requirement is independent of payment", () => {
  const required = { ...ready, adminRequired: true };
  assert.equal(canReleaseInstantOrder("pending", required), false);
  assert.equal(canReleaseInstantOrder("pending", { ...required, adminApproved: true }), true);
  assert.equal(canReleaseInstantOrder("pending", { ...required, adminApproved: true, payment: "pending" }), false);
});

test("rejection, timeout, cancellation and replay fail closed", () => {
  for (const status of ["cancelled", "rejected", "confirmed", "accepted_by_chef", "unknown"]) {
    assert.equal(canReleaseInstantOrder(status, ready), false);
  }
  for (const decision of [{ payment: "rejected" }, { partner: "rejected" }, { partner: "expired" }, { released: true }]) {
    assert.equal(canReleaseInstantOrder("pending", { ...ready, ...decision }), false);
  }
});
