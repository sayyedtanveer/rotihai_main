const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
const { canReleaseInstantOrder } = require("../server/services/instantOrderRelease.ts");

function fixture() {
  const order = { id: "order", chefId: "chef", status: "pending", paymentStatus: "pending" };
  const decision = { partner_decision: "waiting", admin_required: true, payment_reported_at: new Date() };
  let tail = Promise.resolve();
  let payments = 0, releases = 0, events = 0;
  const select = { from: () => ({ where: () => Object.assign(Promise.resolve([{ ...order }]), {
    for: mode => { assert.equal(mode, "update"); return [{ ...order }]; },
  }) }) };
  const tx = {
    select: () => select,
    execute: async query => {
      if (query.startsWith("SELECT")) return { rows: [{ ...decision }] };
      if (query.includes("partner_decision=")) decision.partner_decision = query.includes("accepted") ? "accepted" : "rejected";
      if (query.includes("payment_verified_at=now()")) decision.payment_verified_at = new Date();
      if (query.includes("admin_approved_at=now()")) decision.admin_approved_at = new Date();
      if (query.includes("released_at=now()")) decision.released_at = new Date();
      if (query.includes("INSERT INTO public.instant_order_events")) events++;
    },
    update: () => ({ set: values => ({ where: async () => {
      if (values.status === "accepted_by_chef") releases++;
      Object.assign(order, values);
    } }) }),
  };
  const db = { transaction(work) {
    const run = tail.then(() => work(tx));
    tail = run.catch(() => {});
    return run;
  } };
  const source = fs.readFileSync("server/services/instantOrderReleaseStore.ts", "utf8")
    .replace(/^import .*$/gm, "").replace(/^export /gm, "");
  const load = new Function("db", "sql", "orders", "eq", "storage", "canReleaseInstantOrder", "process",
    stripTypeScriptTypes(source) + "\nreturn applyInstantOrderDecision;");
  const apply = load(db, (s, ...args) => String.raw({ raw: s }, ...args), { id: "id" }, () => true,
    { confirmPaymentAndDeductWallet: async () => { payments++; } }, canReleaseInstantOrder,
    { env: { ROTIHAI_QA_INSTANT_ORDER_RELEASE: "true" } });
  return { apply, counts: () => [payments, releases, events], order };
}

const accept = { kind: "accept", actorId: "partner", chefId: "chef" };
const verify = { kind: "verifyAndApprove", actorId: "admin" };
for (const actions of [[accept, verify, verify], [verify, accept, accept]]) {
  test("serializes overlapping decisions and replays: " + actions.map(x => x.kind).join(", "), async () => {
    const f = fixture();
    const results = await Promise.all(actions.map(a => f.apply("order", a)));
    assert.equal(results.filter(x => x.released).length, 1);
    assert.deepEqual(f.counts(), [1, 1, 1]);
    assert.equal(f.order.status, "accepted_by_chef");
  });
}
test("queued payment verification cannot revive an order rejected first", async () => {
  const f = fixture();
  const results = await Promise.all([f.apply("order", { ...accept, kind: "reject" }), f.apply("order", verify)]);
  assert.equal(results[1].kind, "blocked");
  assert.deepEqual(f.counts(), [0, 0, 0]);
});
