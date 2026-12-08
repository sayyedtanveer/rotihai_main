// Execute only against the explicitly authorized isolated Phase 7 database.
const expected = process.env.PHASE7_APPROVED_DISPOSABLE_DATABASE;
const dsn = process.env.DATABASE_URL;
const drop = process.env.PHASE7_DROP_ID;
const subscription = process.env.PHASE7_SUBSCRIPTION_ID;
const rider = process.env.PHASE7_RIDER_ID;
if (process.env.NODE_ENV !== "test" || !expected || !dsn || !drop || !subscription || !rider) {
  throw new Error("Set the authorized disposable database and synthetic drop, subscription and rider IDs.");
}
const uri = new URL(dsn);
if (!["postgres:", "postgresql:"].includes(uri.protocol) || decodeURIComponent(uri.pathname.slice(1)) !== expected) {
  throw new Error("DSN does not match the explicitly authorized database.");
}
const { pool } = await import("../shared/db.ts");
try {
  const check = await pool.query("SELECT current_database() AS name");
  if (check.rows[0]?.name !== expected) throw new Error("Connected to the wrong database.");
  const { completeCoveredSubscriptionDrop } = await import("../server/subscriptionRiderSettlement.ts");
  const before = (await pool.query("SELECT remaining_deliveries, final_amount FROM subscriptions WHERE id=$1", [subscription])).rows[0];
  if (!before) throw new Error("Synthetic subscription not found.");
  const results = await Promise.all([
    completeCoveredSubscriptionDrop(drop, subscription, rider),
    completeCoveredSubscriptionDrop(drop, subscription, rider),
  ]);
  const { rows } = await pool.query(
    "SELECT count(*) AS count, sum(amount_paise) AS paise FROM subscription_rider_events WHERE drop_id=$1 AND kind='earned'", [drop],
  );
  const after = (await pool.query("SELECT remaining_deliveries, final_amount FROM subscriptions WHERE id=$1", [subscription])).rows[0];
  if (results.some(result => result?.status !== "delivered") || Number(rows[0].count) !== 1 ||
      after.remaining_deliveries !== before.remaining_deliveries - 1 || after.final_amount !== before.final_amount) {
    throw new Error("Concurrent covered drop invariants failed.");
  }
  console.log(JSON.stringify({ earnedEvents: Number(rows[0].count), earnedPaise: Number(rows[0].paise), customerBillPreserved: true }));
} finally {
  await pool.end();
}
