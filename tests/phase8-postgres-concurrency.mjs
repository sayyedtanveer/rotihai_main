// Opt-in. Supply a reviewed plan for a disposable database with synthetic fixture rows.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const { NODE_ENV, DATABASE_URL, PHASE8_APPROVED_DATABASE, PHASE8_APPROVED_HOST, PHASE8_SCENARIO_FILE } = process.env;
if (NODE_ENV !== "test" || !DATABASE_URL || !PHASE8_APPROVED_DATABASE || !PHASE8_APPROVED_HOST || !PHASE8_SCENARIO_FILE) {
  throw new Error("Supply the approved disposable host, database and fixture scenario file in test mode.");
}
const url = new URL(DATABASE_URL);
assert.ok(["postgres:", "postgresql:"].includes(url.protocol));
assert.equal(url.host, PHASE8_APPROVED_HOST, "DSN host and port must match the approved disposable target");
assert.equal(decodeURIComponent(url.pathname.slice(1)), PHASE8_APPROVED_DATABASE, "DSN database must match the approved disposable target");

const plan = JSON.parse(await readFile(PHASE8_SCENARIO_FILE, "utf8"));
const scenarios = new Set([
  "two_riders", "exact_claim_replay", "hotel_decisions", "claim_vs_assignment", "stale_pickup",
  "duplicate_delivered", "duplicate_hotel_food", "duplicate_hotel_delivery", "duplicate_rider_paid",
  "concurrent_subscription_delivery", "duplicate_subscription_earning", "cancel_vs_settlement",
  "concurrent_refund", "rollback_after_event_failure",
]);
const expectedFields = new Set([
  "revisionDelta", "eventDelta", "route", "assignment", "operationCount",
  "foodPaidPaise", "deliveryPaidPaise", "foodRefundPaise", "deliveryRefundPaise",
  "logStatus", "earnedCount", "earnedPaise", "remainingDelta",
]);
assert.ok(scenarios.has(plan.scenario), "Unknown or missing scenario");
assert.ok(["order", "subscription"].includes(plan.scope), "Expected order or subscription scope");
assert.ok(Array.isArray(plan.attempts) && plan.attempts.length === 2, "Supply two independent attempts");
assert.ok(Array.isArray(plan.outcomes) && plan.outcomes.length === 2 &&
  plan.outcomes.every(value => /^(applied|replayed|http:[45]\d\d|sql:[0-9A-Z]{5})$/.test(value)), "Expected two reviewed result codes");
assert.ok(plan.after && Object.keys(plan.after).length &&
  Object.keys(plan.after).every(key => expectedFields.has(key)), "Supply reviewed expected ledger checks");
assert.ok(typeof plan.id === "string" && plan.id.length > 0, "Missing synthetic order or delivery log ID");
if (plan.scope === "subscription") {
  assert.ok(typeof plan.subscriptionId === "string" && plan.subscriptionId.length > 0);
  assert.ok(plan.attempts.every(x => typeof x?.riderId === "string" && x.riderId.length > 0));
} else {
  assert.ok(plan.attempts.every(x => x?.actor?.id && x?.command?.type &&
    Number.isSafeInteger(x.expectedRevision) && typeof x.operationId === "string"));
}

const { pool } = await import("../shared/db.ts");
let held;
let work = [];
try {
  const identity = await pool.query("SELECT current_database() AS db");
  assert.equal(identity.rows[0].db, PHASE8_APPROVED_DATABASE);
  const subscription = plan.scope === "subscription";
  const { applyHybridDelivery } = await import("../server/hybridDeliveryEngine.ts");
  const { completeCoveredSubscriptionDrop } = subscription ? await import("../server/subscriptionRiderSettlement.ts") : {};
  const values = subscription ? [plan.id, plan.subscriptionId] : [plan.id];
  const snapshot = subscription
    ? `SELECT d.status AS "logStatus", s.remaining_deliveries AS remaining, s.final_amount AS bill,
         (SELECT count(*)::int FROM subscription_rider_events e WHERE e.drop_id=d.id AND e.kind='earned') AS "earnedCount",
         (SELECT COALESCE(sum(e.amount_paise),0)::text FROM subscription_rider_events e WHERE e.drop_id=d.id AND e.kind='earned') AS "earnedPaise"
       FROM subscription_delivery_logs d JOIN subscriptions s ON s.id=d.subscription_id WHERE d.id=$1 AND s.id=$2`
    : `SELECT e.revision, e.state->>'route' AS route, e.state->>'riderId' AS assignment,
         o.billing_snapshot AS bill, o.total AS payable, o.delivery_fee AS fee, e.snapshot AS policy,
         (SELECT count(*)::int FROM hybrid_delivery_events l WHERE l.order_id=o.id) AS events,
         (SELECT count(*)::int FROM hybrid_delivery_events l WHERE l.order_id=o.id AND l.operation_id=ANY($2::text[])) AS "operationCount",
         e.state#>>'{hotelFood,paidPaise}' AS "foodPaidPaise",
         e.state#>>'{entitlement,paidPaise}' AS "deliveryPaidPaise",
         e.state->>'refundedFoodPaise' AS "foodRefundPaise", e.state->>'refundedDeliveryPaise' AS "deliveryRefundPaise"
       FROM hybrid_delivery_executions e JOIN orders o ON e.order_id=o.id WHERE o.id=$1`;
  if (!subscription) values.push(plan.attempts.map(action => action.operationId));
  held = await pool.connect();
  await held.query("BEGIN");
  const barrier = subscription
    ? await held.query("SELECT id FROM subscriptions WHERE id=$1 FOR UPDATE", [plan.subscriptionId])
    : await held.query("SELECT id FROM orders WHERE id=$1 FOR UPDATE", [plan.id]);
  assert.equal(barrier.rowCount, 1, "Synthetic fixture not found");
  const before = (await held.query(snapshot, values)).rows[0];
  assert.ok(before, "Fixture requires a managed order or covered drop");
  const holder = (await held.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;

  work = plan.attempts.map(async action => {
    try {
      const result = subscription
        ? await completeCoveredSubscriptionDrop(plan.id, plan.subscriptionId, action.riderId)
        : await applyHybridDelivery(plan.id, action);
      if (!result) return "missing";
      // The drop API returns the same Delivered row for both original and exact replay.
      return result.replayed ? "replayed" : "applied";
    } catch (error) {
      if (error.status) return "http:" + error.status;
      return "sql:" + (error.cause?.code ?? error.code ?? "UNKNOWN");
    }
  });

  const end = Date.now() + 10000;
  let contenders = 0;
  while (contenders < 2 && Date.now() < end) {
    const state = await pool.query(`
      WITH RECURSIVE waiters(pid) AS (
        SELECT $1::int UNION
        SELECT active.pid FROM pg_stat_activity active JOIN waiters parent
          ON parent.pid = ANY(pg_blocking_pids(active.pid)) WHERE active.datname = current_database()
      )
      SELECT count(*)::int - 1 AS waiting FROM waiters`, [holder]);
    contenders = state.rows[0].waiting;
    if (contenders < 2) await delay(35);
  }
  assert.equal(contenders, 2, "Both real database sessions must reach the lock barrier");
  await held.query("COMMIT");
  const outcomes = await Promise.all(work);
  assert.deepEqual(outcomes.sort(), [...plan.outcomes].sort());
  const record = (await pool.query(snapshot, values)).rows[0];
  assert.deepEqual(record.bill, before.bill, "The saved customer bill changed");
  assert.equal(record.payable, before.payable);
  assert.equal(record.fee, before.fee);
  assert.deepEqual(record.policy, before.policy);
  const checks = {
    revisionDelta: record.revision - before.revision, eventDelta: record.events - before.events,
    route: record.route, assignment: record.assignment, operationCount: record.operationCount,
    foodPaidPaise: Number(record.foodPaidPaise ?? 0), deliveryPaidPaise: Number(record.deliveryPaidPaise ?? 0),
    foodRefundPaise: Number(record.foodRefundPaise ?? 0), deliveryRefundPaise: Number(record.deliveryRefundPaise ?? 0),
    logStatus: record.logStatus, earnedCount: record.earnedCount, earnedPaise: Number(record.earnedPaise ?? 0),
    remainingDelta: record.remaining - before.remaining,
  };
  for (const [key, expected] of Object.entries(plan.after)) assert.deepEqual(checks[key], expected, key);
  console.log(JSON.stringify({ scenario: plan.scenario, result: "PASS", simultaneousDatabaseConnections: 2, outcomes }));
} finally {
  if (held) {
    await held.query("ROLLBACK").catch(() => {});
    held.release();
  }
  await Promise.allSettled(work);
  await pool.end();
}

