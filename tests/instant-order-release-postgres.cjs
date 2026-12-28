// Only run against a fresh, disposable loopback cluster; never use DATABASE_URL.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { Pool } = require("pg");
const port = Number(process.env.INSTANT_ORDER_FIXTURE_PORT);
assert.ok(Number.isInteger(port) && port >= 55000 && port <= 55999);
const pool = new Pool({ host: "127.0.0.1", port, user: "instant_fixture", database: "instant_fixture", password: process.env.INSTANT_ORDER_FIXTURE_PASSWORD, connectionTimeoutMillis: 3000 });
const migration = fs.readFileSync("database/manual-migrations/business-operations/34_INSTANT_ORDER_RELEASE.sql", "utf8");

(async () => {
  const c = await pool.connect();
  try {
    const {rows:[identity]} = await c.query("SELECT current_database() AS db,current_user AS role,inet_server_port() AS port, to_regclass('public.orders') AS orders, current_setting('cluster_name') AS cluster");
    assert.deepEqual(identity, { db: "instant_fixture", role: "instant_fixture", port, orders: null, cluster: "instant_order_disposable" });
    await c.query("CREATE TABLE public.orders(id varchar PRIMARY KEY, status text NOT NULL DEFAULT 'pending', assigned_to text,chef_id text)");
    await c.query(migration);
    await c.query("INSERT INTO orders(id) VALUES ('test'); INSERT INTO instant_order_release(order_id,business_type,admin_required,payment_reported_at) VALUES ('test','home',false,now())");
    await assert.rejects(c.query("UPDATE orders SET assigned_to='fixture-rider' WHERE id='test'"), { code: "23514" });
    await assert.rejects(c.query("UPDATE orders SET status='confirmed' WHERE id='test'"), { code: "23514" });
    const b = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT id FROM orders WHERE id='test' FOR UPDATE");
      await b.query("BEGIN");
      await b.query("SET LOCAL lock_timeout='250ms'");
      await assert.rejects(b.query("SELECT id FROM orders WHERE id='test' FOR UPDATE"), { code: "55P03" });
      await b.query("ROLLBACK");
      await c.query("UPDATE instant_order_release SET partner_decision='accepted', payment_verified_at=now(), released_at=now() WHERE order_id='test'");
      await c.query("UPDATE orders SET status='accepted_by_chef' WHERE id='test'");
      await c.query("INSERT INTO instant_order_events(order_id,event_type) VALUES ('test','released')");
      await c.query("COMMIT");
      const dup = await b.query("INSERT INTO instant_order_events(order_id,event_type) VALUES ('test','released') ON CONFLICT DO NOTHING");
      assert.equal(dup.rowCount, 0);
      await c.query("BEGIN");
      await c.query("SELECT * FROM instant_order_events WHERE delivered_at IS NULL FOR UPDATE SKIP LOCKED");
      assert.equal((await b.query("SELECT * FROM instant_order_events WHERE delivered_at IS NULL FOR UPDATE SKIP LOCKED")).rowCount, 0);
      await c.query("UPDATE instant_order_events SET delivered_at=now()");
      await c.query("ROLLBACK");
      assert.equal((await b.query("SELECT * FROM instant_order_events WHERE delivered_at IS NULL FOR UPDATE SKIP LOCKED")).rowCount, 1);
      await b.query("UPDATE instant_order_events SET delivered_at=now()");
      assert.equal((await c.query("SELECT * FROM instant_order_events WHERE delivered_at IS NULL FOR UPDATE SKIP LOCKED")).rowCount, 0);
      console.log("PASS: migration, bypass guard, competing row lock, unique release event, claim exclusion and retry after rollback");
    } finally {
      await c.query("ROLLBACK").catch(() => {});
      await b.query("ROLLBACK").catch(() => {});
      b.release();
    }
  } finally { c.release(); await pool.end(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
