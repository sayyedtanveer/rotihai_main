// Run in a dedicated Node process only. The complete local A/B flow is rolled back.
// The real HTTP handlers share one SERIALIZABLE transaction. Nested transactions
// use savepoints, so this is not a multi-session concurrency or handset test.
const { Pool } = require("pg"),
  fs = require("fs"),
  crypto = require("crypto"),
  assert = require("assert/strict"),
  bcrypt = require("bcryptjs");
assert.equal(process.argv[2], "--rollback");

const commerceTest=process.argv.includes("--commerce");
const config = process.argv[3] || ".env";
const e = require("dotenv").parse(fs.readFileSync(config)),
  u = new URL(e.DATABASE_URL);
assert(
  ["localhost", "127.0.0.1"].includes(u.hostname) &&
    u.pathname === "/rotihai" &&
    (u.port || "5432") === "5432" &&
    !e.RENDER &&
    !e.ROTIHAI_HOSTED_QA &&
    !process.env.RENDER &&
    !process.env.ROTIHAI_HOSTED_QA &&
    (!e.NODE_ENV || e.NODE_ENV === "development"),
);
assert(
  !u.searchParams.has("host") && !process.env.PGHOSTADDR && !process.env.PGSERVICE && !process.env.PGOPTIONS,
);
u.hostname = "127.0.0.1";
u.port = "5432";
u.search = "";
u.searchParams.set("application_name", "rotihai_local_qa");
u.searchParams.set("options", "-c search_path=public");
const base = "http://127.0.0.1:5002",
  random = () => crypto.randomBytes(32).toString("hex"),
  sign = random(),
  key = random();
const env = {
  NODE_ENV: "development",
  PORT: "5002",
  ROTIHAI_LOCAL_QA_MODE: "acceptance",
  DATABASE_URL: u.href,
  JWT_SECRET: random(),
  DIRECT_MOCK_SIGNING_SECRET: sign,
  DIRECT_MOCK_VERIFY_TOKEN: random(),
  DIRECT_SUBJECT_KEY: key,
  ENABLE_VITE: "false",
  VITE_API_URL: base,
};
for (const k of [
  "Path",
  "PATH",
  "SYSTEMROOT",
  "USERPROFILE",
  "TEMP",
  "TMP",
  "APPDATA",
  "LOCALAPPDATA",
  "ComSpec",
])
  if (process.env[k]) env[k] = process.env[k];
const pool = new Pool({ connectionString: u.href, connectionTimeoutMillis: 4000, max: 1 });
let client, server, shared;
const q = async (s, a) => (await (client || pool).query(s, a)).rows;
const hotel = (h) => "RH-DIRECT-TEST-HOTEL-" + h;
async function main() {
  const [db] = await q("select current_database() db,host(inet_server_addr()) addr,inet_server_port() port");
  assert.deepEqual(db, { db: "rotihai", addr: "127.0.0.1", port: 5432 });
  const [s] = await q("select * from wa_settings");
  assert.equal(s.environment, "local");
  // Other local mock connections remain outside the signed pair. Reject any other provider or environment.
  assert.equal(
    (
      await q(
        "select id from wa_connections where environment is distinct from 'local' or provider is distinct from 'mock'",
      )
    ).length,
    0,
  );
  const run = crypto.randomBytes(8).toString("hex"),
    fixtures = [],
    secret = random();
  const cluster = require("child_process")
    .execFileSync(
      "C:/Program Files/PostgreSQL/17/bin/pg_controldata.exe",
      ["C:/Program Files/PostgreSQL/17/data"],
      { encoding: "utf8", windowsHide: true },
    )
    .match(/system identifier:\s*(\d+)/i)[1];
  const role = decodeURIComponent(u.username);
  const [verified] = await q(
    "select system_identifier::text=$1 and current_user=$2 ok from pg_control_system()",
    [cluster, role],
  );
  assert(verified.ok);
  const [{ n }] = await q(
    "select count(*)::int n from pg_constraint where conrelid='public.wa_checkouts'::regclass and convalidated and conname in ('wa_claim_pair','wa_order_consent')",
  );
  assert.equal(n, 2, "schema");
  {
    assert(!(await fetch(base + "/api/health").catch(() => null)));
    client = await pool.connect();
    await q("BEGIN ISOLATION LEVEL SERIALIZABLE");
  }
  let originalUsage=null;
  try {
    if(commerceTest){
      // Rehearse the DDL in the rollback-only transaction. Never execute transaction control from the file.
      originalUsage=(await q("select to_regclass('public.wa_usage')::oid t"))[0].t;
      if(originalUsage===null){
      const ddl=fs.readFileSync("migrations/rotihai-direct/11_commerce.sql","utf8").trim();
      assert(ddl.endsWith("COMMIT;"));
      const body=ddl.slice(ddl.indexOf("BEGIN;")+6,-7);
      assert(!/\b(commit|rollback|end transaction)\b/i.test(body));
      await client.query(body);
      }
      const checks=await client.query(fs.readFileSync("migrations/rotihai-direct/12_verify_commerce.sql","utf8"));
      assert.equal(checks[0].rows.filter(r=>r.relrowsecurity).length,5);
      assert.equal(checks[1].rowCount,5);
      assert(checks[1].rows.every(t=>t.tgenabled==="O"));
      assert.equal(Number(checks[2].rows[0].invalid),0);
    }
    for (const h of ["A", "B"]) {
      const j = h.toLowerCase(),
        customer = "RH-DIRECT-TEST-" + run + "-" + j,
        chef = hotel(h);
      const [l] = await q(
        "select * from wa_connections where chef_id=$1 and status='active' and provider='mock' and environment='local'",
        [chef],
      );
      assert(l);
      const [f] = await q(
        "select '90000000'||lpad(x::text,2,'0') as phone from generate_series(10,99) x where not exists(select 1 from users where right(regexp_replace(phone,'[^0-9]','','g'),10)='90000000'||lpad(x::text,2,'0')) and not (\x2790000000\x27||lpad(x::text,2,\x270\x27)=any($1::text[])) limit 1",
        [fixtures.map((f) => f.phone)],
      );
      const partner = "p1synthetic" + j;
      assert.equal(
        (await q("select id from partner_users where id=$1 and chef_id=$2 and username=$1", [partner, chef]))
          .length,
        1,
      );
      assert(f);
      await q("insert into users(id,name,phone,password_hash) values($1,$1,$2,$3)", [
        customer,
        f.phone,
        await bcrypt.hash(random(), 10),
      ]);
      fixtures.push({
        chef,
        connection: l.id,
        customer,
        phone: f.phone,
        sender: "test-p3-" + run + "-" + j,
        partner,
      });
    }
    Object.assign(env, {
      DIRECT_LOCAL_PAYMENT_VERIFICATION: "true",
      DIRECT_LOCAL_PAYMENT_RUN: JSON.stringify({
        run,
        fixtures,
        secret,
        role,
        cluster,
        until: Date.now() + 3400000,
      }),
      DIRECT_LOCAL_CHECKOUT: "true",
      CUSTOMER_OTP_PROVIDER: "mock",
      CUSTOMER_OTP_MOCK_CODE: String(crypto.randomInt(100000, 999999)),
      CUSTOMER_OTP_MOCK_PHONES: fixtures.map((f) => f.phone).join(","),
    });

    for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k];
    Object.assign(process.env, env, {
      ROTIHAI_BUSINESS_FINANCE_ENABLED: "true",
      ROTIHAI_BUSINESS_INVOICE_ISSUE_ENABLED: "true",
    });
    require("../scripts/direct-loopback.cjs");
    const load = (p) => require("tsx/cjs/api").require("../" + p + ".ts", __filename);
    const chef = hotel("A"),
      uid = crypto.randomUUID;
    assert.equal(s.enabled, false);
    await q("update wa_settings set enabled=true where environment='local'");
    const noBasis = process.argv.includes("--missing-cost");
    if (!noBasis)
      assert.equal(
        (
          await q("update products set hotel_price=80 where id=$1 and chef_id=$2 returning id", [
            chef + "-P2",
            chef,
          ])
        ).length,
        1,
      );
    shared = load("shared/db");
    let pending = Promise.resolve();
    const query = (arg, ...rest) => {
      const result = pending.then(() => execute(arg, ...rest));
      pending = result.catch(() => {});
      return result;
    };
    // Serialize calls because the pg client is shared by the rollback-only routes.
    const execute = async (arg, ...rest) => {
      const text = typeof arg === "string" ? arg : arg.text;
      const command = {
        "BEGIN ISOLATION LEVEL SERIALIZABLE": "SAVEPOINT p4nested",
        BEGIN: "SAVEPOINT p4nested",
        COMMIT: "RELEASE SAVEPOINT p4nested",
        ROLLBACK: "ROLLBACK TO SAVEPOINT p4nested",
      }[text.trim().toUpperCase()];
      if (!command && /^(begin|commit|rollback|end)\b/i.test(text.trim()))
        throw Error("unexpected transaction control " + text.slice(0, 46));
      try {
        return await client.query(command || arg, ...rest);
      } catch (e) {
        log("sql", e.code, e.constraint, text.slice(0, 46));
        throw e;
      }
    };
    shared.pool.query = query;
    shared.pool.connect = async () => ({ query, release() {} });
    const esm = await import("../shared/db.ts");
    if (esm.pool !== shared.pool) {
      esm.pool.query = query;
      esm.pool.connect = shared.pool.connect;
    }
    const rt = {
      commerce:commerceTest,
      env: "local",
      pool: shared.pool,
      allowed: () => load("server/direct/protocol").scope(process.env) === "local",
      journey: true,
      checkout: true,
      checkoutSchema: true,
      hybridSchema: true,
      key,
      verification: load("server/direct/localProfile").readRun(),
    };
    const express = require("express"),
      app = express();
    const { installWebhook } = load("server/direct/routes"),
      jobs = load("server/direct/store");
    const { generateAccessToken, requireSuperAdmin } = load("server/adminAuth");
    const profile = load("server/direct/localProfile");
    await load("server/direct/localVerification").assertFixtures(rt, rt.verification);
    if (process.argv.includes("--sustained")) {
      // Keep the 10-minute test free of DDL locks on the shared local cluster.
      assert(!commerceTest);
      await require("./direct-sustained.cjs")({rt, fixtures, jobs, q, run, log});
      return;
    }
    app.use((req, res, next) => {
      if (req.headers["x-p4-run"] !== run || !profile.localRequest(req)) return res.sendStatus(403);
      res.on("finish", () => {
        if (res.statusCode >= 400) log("HTTP", req.path, res.statusCode);
      });
      next();
    });
    installWebhook(app, { sign, verify: env.DIRECT_MOCK_VERIFY_TOKEN }, rt.allowed, async (events, id) => {
      const count = await jobs.accept(rt, events, id);
      await jobs.consume(rt);
      await jobs.dispatch(rt);
      return count;
    });
    app.use(
      express.json({
        verify(req, res, raw) {
          req.rawBody = raw;
        },
      }),
    );
    load("server/direct/checkout").installCheckout(app, rt);
    load("server/direct/localVerification").installVerification(app, rt, requireSuperAdmin());
    const admin6=random();
    if(commerceTest){
      load("server/direct/routes").installControls(app,rt,requireSuperAdmin(),load("server/partnerAuth").requirePartner());
      // Separate test-only mount to exercise application code without provisioning or borrowing a Super Admin.
      await load("server/direct/invoicePreview").registerPreview(app,rt);
      const router=express.Router();
      load("server/direct/commerce").commerce(router,rt,[(req,res,next)=>{
        if(req.headers.authorization!=="Bearer "+admin6)return res.sendStatus(403);
        req.admin={adminId:"p6-test-"+run,role:"super_admin"};next();
      }],[(_req,res)=>res.sendStatus(403)]);
      app.use("/fixture",router);
    }
    server = await load("server/routes").registerRoutes(app);
    await new Promise((resolve, reject) => server.once("error", reject).listen(5002, "127.0.0.1", resolve));
    async function actor(suffix) {
      const id = "p4-" + run + "-" + suffix;
      const [a] = await q(
        "insert into admin_users(id,username,email,password_hash,role,access_managed) values($1,$1,$2,$3,'managed',true) returning *",
        [id, id + "@example.invalid", await bcrypt.hash(random(), 10)],
      );
      const [role] = await q(
        "insert into admin_access_roles(name,description,permissions) values($1,'P4 rollback fixture',$2) returning id",
        [
          id,
          [
            "reports.view",
            "finance.view",
            "orders.view",
            "payments.view",
            "payments.manage",
            "orders.manage",
            ...(suffix === "maker"
              ? ["finance.prepare", "finance.execute"]
              : suffix === "checker"
                ? ["finance.approve"]
                : ["finance.execute"]),
          ],
        ],
      );
      await q("insert into admin_access_assignments(admin_id,role_id) values($1,$2)", [id, role.id]);

      return generateAccessToken({ ...a, sessionVersion: a.session_version });
    }
    const maker = await actor("maker"),
      checker = await actor("checker"),
      executor = await actor("executor");
    async function request(token, path, body, method = "POST", expected = 200,requestKey = uid()) {
      const res = await fetch(base + path, {
        method,
        headers: {
          "x-p4-run": run,
          "Content-Type": "application/json",
          Origin: base,
          Authorization: "Bearer " + token,
          "Idempotency-Key": requestKey,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20000),
      });
      const reply = await res.json().catch(() => ({}));
      if (res.status !== expected)
        throw Error([path, res.status, reply.code, reply.message].join(" ").slice(0, 180));
      return reply;
    }

    const f = fixtures[0],
      phone = f.phone;
    if (commerceTest) {
      await q("SAVEPOINT retry_test");
      await require("./direct-recovery.cjs")({rt,fixtures,jobs,q,run,log});
      await q("ROLLBACK TO SAVEPOINT retry_test");
      assert.deepEqual(await request(null,"/api/user/otp/options",{}),{preferred:"default",smsFallback:false});
    }
    const otp = await request(null, "/api/user/otp/send", { phone });
    const login = await request(null, "/api/user/otp/verify", {
      phone,
      challengeId: otp.challengeId,
      code: env.CUSTOMER_OTP_MOCK_CODE,
    });
    assert.equal(login.user.id, f.customer);
    const [connection] = await q("select * from wa_connections where id=$1", [f.connection]);
    const { digest } = load("server/direct/protocol"),
      { unseal } = load("server/direct/seal");
    let reply, state;
    async function msg(value, kind = "text") {
      const m =
        kind === "pin"
          ? { type: "location", location: { latitude: 19.071, longitude: 72.881 } }
          : kind === "choice"
            ? { type: "interactive", interactive: { type: "list_reply", list_reply: { id: value } } }
            : { type: "text", text: { body: value } };
      const body = JSON.stringify({
        object: "whatsapp_business_account",
        entry: [
          {
            id: connection.business_account_id,
            changes: [
              {
                field: "messages",
                value: {
                  metadata: { phone_number_id: connection.phone_number_id },
                  messages: [
                    { ...m, id: uid(), from: f.sender, timestamp: String(Math.floor(Date.now() / 1000)) },
                  ],
                },
              },
            ],
          },
        ],
      });
      const res = await fetch(base + "/api/webhooks/whatsapp", {
        method: "POST",
        headers: {
          "x-p4-run": run,
          "Content-Type": "application/json",
          "x-hub-signature-256": "sha256=" + crypto.createHmac("sha256", sign).update(body).digest("hex"),
        },
        body,
      });
      assert.equal(res.status, 200);
      const [v] = await q(
        "select v.*,o.intent_key,o.sealed_reply from wa_conversations v join wa_outbox o on o.conversation_id=v.id and o.reply_revision=v.version where v.connection_id=$1 and v.sender_key=$2 and o.state='sent' and o.intent_key like 'bot:%'",
        [f.connection, digest(key, f.connection + ":" + f.sender)],
      );
      assert(v, "outbound reply missing");
      state = unseal(key, f.connection + ":" + v.id, v.sealed_session);
      reply = unseal(key, f.connection + ":" + v.intent_key, v.sealed_reply);
      log(
        state.state,
        Object.values(state.buttons)
          .map((b) => b.op)
          .join(","),
      );
    }
    async function tap(op, value) {
      const id = Object.keys(state.buttons).find(
        (k) => state.buttons[k].op === op && (!value || state.buttons[k].value === value),
      );
      assert(id, "choice " + op);
      assert(reply.choices.some((b) => b.id === id));
      await msg(id, "choice");
    }
    await msg("Hi");
    await tap("language", "en");
    await tap("browse");
    await tap("category");
    await tap("product", chef + "-P2");
    await tap("size", chef + "-V2");
    await msg("2");
    await tap("address");
    await tap("add");
    await msg("10|Demo|Test Road|Kurla West|Mumbai|400070|Park");
    await msg(null, "pin");
    await tap("confirm");
    await tap("accept");
    const checkout = (data) => request(login.accessToken, "/api/direct/checkout", data);
    const token = reply.body.split("\nSecure checkout · " + base + "/direct/checkout#")[1];
    assert(token);
    const review = await checkout({ action: "review", token });
    const amount = review.bill.payablePaise;
    log("quote", review.bill);
    assert.equal(amount, 25900);
    const confirm = {
      action: "confirm",
      review: review.review,
      amount,
      method: "online",
      updates: true,
      addressConfirmed: true,
      token,
    };
    const { reference } = await checkout(confirm);
    assert.equal((await checkout(confirm)).reference, reference);
    const track = () => checkout({ action: "track", reference });
    const t = await track(),
      order = t.orderId;
    assert(t.localMock && t.status === "pending");
    const [saved] = await q(
      "select items,billing_snapshot from orders where id=$1 and user_id=$2 and chef_id=$3",
      [order, f.customer, chef],
    );
    assert.equal(saved.billing_snapshot.orderSource, "WHATSAPP");
    assert.equal(saved.billing_snapshot.directReference, reference);
    assert.equal(saved.items[0].hotelPrice, noBasis ? 0 : 80);
    log("order", order);
    async function report() {
      const { storage } = load("server/storage");
      const at = new Date((await storage.getOrderById(order)).createdAt).getTime();
      const params = new URLSearchParams({
        from: new Date(at - 1).toISOString(),
        to: new Date(at + 1).toISOString(),
        chefId: chef,
      });
      return request(maker, "/api/admin/reports/chef-payout?" + params, null, "GET");
    }
    const cancelPath = "/api/orders/" + order + "/cancel";
    assert.equal((await report()).totalChefEarnings, 0);
    await request(null, cancelPath, {}, "POST", 403);
    if (process.argv.includes("--cancel")) {
      const cancelled = await request(login.accessToken, cancelPath, {});
      assert(cancelled.success);
      assert.equal((await report()).totalChefEarnings, 0);
      assert.equal((await track()).status, "cancelled");
      assert.equal((await q("select id from payout_transactions where order_id=$1", [order])).length, 0);
      if(commerceTest){
        const {count}=await load("server/direct/meter").statement(client,f.connection,new Date().toISOString().slice(0,7));
        assert.equal(count.cancelled,1);assert(!count.completed);log("P6 cancellation metered once");
      }
      log("owned unpaid cancellation passed");
      return;
    }
    await checkout({ action: "pay", reference });
    const [a] = await q("select * from order_gateway_attempts where order_id=$1 and provider='mock'", [
      order,
    ]);
    assert.equal(Number(a.amount_paise), amount);
    const event = JSON.stringify({
      type: "PAYMENT_SUCCESS_WEBHOOK",
      event_time: new Date().toISOString(),
      data: {
        order: {
          order_id: a.merchant_order_id,
          cf_order_id: a.provider_order_id,
          order_currency: "INR",
          order_amount: amount / 100,
        },
        payment: {
          order_id: a.merchant_order_id,
          cf_payment_id: "test_" + run + "_" + uid(),
          payment_status: "SUCCESS",
          payment_currency: "INR",
          payment_amount: amount / 100,
        },
      },
    });
    async function webhook(event) {
      const stamp = String(Date.now());
      const response = await fetch(base + "/api/direct/local-payments/webhook", {
        method: "POST",
        headers: {
          "x-p4-run": run,
          "Content-Type": "application/json",
          "x-webhook-timestamp": stamp,
          "x-webhook-signature": crypto
            .createHmac("sha256", secret)
            .update(stamp)
            .update(event)
            .digest("base64"),
        },
        body: event,
      });
      assert.equal(response.status, 200);
    }
    const failure = JSON.parse(event);
    failure.type = "PAYMENT_FAILED_WEBHOOK";
    failure.data.payment.payment_status = "FAILED";
    failure.data.payment.cf_payment_id = "test_" + run + "_" + uid();
    await webhook(JSON.stringify(failure));
    assert.equal((await track()).payment, "failed");
    assert.equal((await q("select 1 from payment_receipts where order_id=$1", [order])).length, 0);
    await checkout({ action: "pay", reference });
    log("failed payment, retry on same order");
    await webhook(event);
    await webhook(event);
    const receipts = await q("select outcome,amount_paise from payment_receipts where order_id=$1", [order]);
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0].outcome, "confirmed");
    assert.equal(Number(receipts[0].amount_paise), amount);
    log("paid once");
    const kitchenPath = "/api/partner/orders/" + order + "/accept";
    const partnerToken = (fixture) =>
      load("server/partnerAuth").generateAccessToken({
        id: fixture.partner,
        chefId: fixture.chef,
        username: fixture.partner,
      });
    await request(partnerToken(f), kitchenPath, {}, "POST", 404);
    assert.equal((await q("select 1 from chef_push_events where source_id=$1", [order])).length, 0);

    await request(login.accessToken, cancelPath, {}, "POST", 400);
    await request(maker, "/api/admin/orders/" + order + "/payment", { paymentStatus: "confirmed" }, "PATCH");
    log("released");
    assert.equal((await report()).totalChefEarnings, 0);
    assert.equal((await q("select 1 from payout_transactions where order_id=$1", [order])).length, 0);
    await request(partnerToken(fixtures[1]), kitchenPath, {}, "POST", 403);
    const events = await q("select chef_id,kind from chef_push_events where source_id=$1", [order]);
    log("push events", events);
    assert.deepEqual(events, [{ chef_id: chef, kind: "new" }]);

    const pToken = partnerToken(f);
    if (process.argv.includes("--reject")) {
      await request(pToken, "/api/partner/orders/" + order + "/reject", { reason: "P4 synthetic rejection" });
      assert.equal((await track()).status, "rejected");
      const refundId = uid();
      // Exercise the local mock refund service directly, not the Super Admin UI.
      const gateway = load("server/services/orderGateway");
      await gateway.requestGatewayRefund(order, refundId, amount, rt);
      const refund = {
        refund_id: refundId,
        cf_refund_id: "test_" + run + "_" + uid(),
        order_id: a.merchant_order_id,
        refund_currency: "INR",
        refund_amount: amount / 100,
      };
      for (const refund_status of ["PENDING", "SUCCESS", "SUCCESS"])
        await webhook(
          JSON.stringify({ type: "REFUND_STATUS_WEBHOOK", data: { refund: { ...refund, refund_status } } }),
        );
      const refunds = await q("select state,amount_paise from order_gateway_refunds where order_id=$1", [
        order,
      ]);
      assert.equal((await report()).totalChefEarnings, 0);
      assert.equal(refunds.length, 1);
      assert.equal(refunds[0].state, "success");
      assert.equal(Number(refunds[0].amount_paise), amount);
      assert.equal((await q("select id from payout_transactions where order_id=$1", [order])).length, 0);
      if(commerceTest){
        const {count,amount:balance}=await load("server/direct/meter").statement(client,f.connection,new Date().toISOString().slice(0,7));
        assert.equal(count.cancelled,1);assert.equal(count.refund,1);assert.equal(balance.refund,25900);assert(!count.completed);
        log("P6 refund metered once");
      }
      log("rejection, full refund, replay and no payout passed");
      return;
    }
    const rid = uid(),
      rphone = "000" + crypto.randomInt(1000000, 9999999);
    await q(
      "INSERT INTO delivery_personnel(id,name,phone,is_active,status,hybrid_service_pincodes) VALUES($1,'P4 test rider',$2,false,'available',ARRAY['400070'])",
      [rid, rphone],
    );
    await q(
      "INSERT INTO business_onboarding_cases(id,rider_id,rider_mode,state,approval_state,requirements) VALUES($1,$2,'bicycle','under_review','active','[]')",
      [uid(), rid],
    );
    await q("UPDATE delivery_personnel SET is_active=true WHERE id=$1", [rid]);
    const rider = load("server/deliveryAuth").generateDeliveryToken({
      id: rid,
      name: "P4 test rider",
      phone: rphone,
    });
    const kitchen = "/api/partner/orders/" + order + "/",
      delivery = "/api/delivery/orders/" + order + "/";
    await request(pToken, kitchen + "accept", {});
    await request(rider, delivery + "claim", {});
    await request(pToken, kitchen + "status", { status: "prepared" }, "PATCH");
    await request(rider, delivery + "accept", {});
    await request(rider, delivery + "pickup", {});
    await request(rider, delivery + "deliver", {});
    assert.equal((await track()).status, "delivered");
    log("DELIVERED");
    const earnings = await request(rider, "/api/delivery/earnings", null, "GET");
    assert.equal(earnings.totalDeliveries, 1);
    assert.equal(earnings.totalEarnings, 10);
    assert.equal(
      (await q("select 1 from wallet_transactions where reference_id=$1 and user_id=$2", [order, f.customer]))
        .length,
      0,
    );
    assert.equal(review.bill.walletCreditPaise, 0);
    const { projectNotice } = load("server/direct/checkout");
    await projectNotice(rt);
    await jobs.dispatch(rt);
    const [notice] = await q("select last_notice from wa_checkouts where id=$1", [reference]);
    log("notice", notice.last_notice);
    assert.match(notice.last_notice, /delivered/i);

    const [outbound] = await q(
      "select o.state from wa_outbox o join wa_checkouts w on w.conversation_id=o.conversation_id and w.connection_id=o.connection_id where w.id=$1 and o.intent_key like 'order:%' order by o.next_attempt_at desc limit 1",
      [reference],
    );
    assert.equal(outbound.state, "sent");
    const { storage } = load("server/storage");
    // Scope the payout report to this synthetic chef and order timestamp.
    const [dbOrder] = await q(
      "select created_at,delivered_at::date::text as day,(delivered_at::date+1)::text as tomorrow,delivery_partner_payout,status from orders where id=$1",
      [order],
    );
    assert.equal(dbOrder.status, "delivered");
    assert(dbOrder.day);
    const details = await report();
    log(
      "details",
      dbOrder.created_at,
      details.totalOrders,
      details.totalChefEarnings,
      details.managedOrdersExcluded,
    );
    assert.equal(details.totalOrders, 1);
    assert.equal(details.orders[0].payoutBasisReviewRequired, noBasis);
    if (noBasis) {
      assert.equal(details.totalChefEarnings, 0);
      assert.equal((await q("select id from payout_transactions where order_id=$1", [order])).length, 0);
      log("missing cost blocked settlement");
      return;
    }
    assert.equal(details.totalChefEarnings, 160);
    const [payout] = await q(
      "select id,status,amount from payout_transactions where order_id=$1 and chef_id=$2",
      [order, chef],
    );
    assert.equal(Number(payout.amount), 160);
    assert.equal(payout.status, "pending");
    const statements = "/api/admin/business-finance/settlements",
      runs = "/api/admin/business-finance/payout-runs";
    const data = {
      kind: "partner",
      payeeId: chef,
      from: dbOrder.day,
      to: dbOrder.tomorrow,
      sources: [{ id: payout.id, kind: "legacy_payout" }],
    };
    const st = await request(maker, statements, data, "POST", 201);
    assert.equal(st.totalPaise, 16000);
    await request(maker, statements, data, "POST", 409);
    const action = statements + "/" + st.id + "/actions",
      decision = { action: "approve", expectedRevision: 1, reference: "P4 mock approval" };
    await request(maker, action, decision, "POST", 403);
    await request(checker, action, decision);
    const batch = await request(
      maker,
      runs,
      { reference: "mock-" + run, statementIds: [st.id] },
      "POST",
      201,
    );
    await request(checker, runs + "/" + batch.id + "/approve", { reference: "P4 batch approved" });
    const close = { action: "reconcile_paid", expectedRevision: 2, reference: "P4 synthetic proof" };
    await request(executor, action, close, "POST", 409);
    const proof = "/api/admin/payouts/reconciliation",
      bank = "bank:p4mock-" + run,
      statementDigest = crypto
        .createHash("sha256")
        .update([order, bank, payout.id, st.totalPaise].join(":"))
        .digest("hex");
    await request(
      maker,
      proof,
      {
        sourceId: payout.id,
        scope: "legacy_payout",
        reference: bank,
        amountPaise: 16000,
        settledAt: new Date().toISOString(),
        statementDigest,
      },
      "POST",
      201,
    );
    await request(checker, proof + "/approve", {
      reference: bank,
      statementDigest,
      beneficiaryMatched: true,
    });
    await request(maker, "/api/admin/payouts/mark-paid", { payoutId: payout.id, transactionId: bank });
    assert.equal((await request(executor, action, close)).state, "paid");
    assert.equal((await request(executor, action, close)).replayed, true);
    const history = await request(maker, statements + "?view=history", null, "GET");
    assert(history.rows.some((x) => x.id === st.id && x.state === "paid" && Number(x.total_paise) === 16000));
    log("settled", st.id, batch.id, dbOrder.delivery_partner_payout);

    const tax = "/api/admin/business-finance/tax-rules",
      invoices = "/api/admin/business-finance/invoices";
    const issuer = {
      name: "P4 Test Kitchen",
      address: "Synthetic Mumbai",
      gstin: "27ABCDE1234F1Z5",
      fssai: "11111111111111",
    };
    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(
      (await storage.getOrderById(order)).deliveredAt,
    );
    for (const kind of commerceTest?["food","delivery","platform"]:["food","delivery"]) {
      const facts = {
        category: kind === "food" ? "restaurant_service" : kind==="platform"?"platform_service":"delivery_service",
        legalBasis: "P4 synthetic only",
        documentation:{template:"other",revision:1,sourceUrl:"https://egazette.gov.in/WriteReadData/2026/277456.pdf",sourceDate:day,reference:"Synthetic only",placeOfSupply:"27",jurisdiction:"cgst_sgst",treatment:"taxable"},
        classificationCode: kind === "food" ? "996331" : "996812",
        supplierId: kind === "food" ? chef : "fixture-issuer",
        issuerId: "fixture-issuer",
        liablePartyId: "fixture-issuer",
        issuer,
        rateBps: kind === "food" ? 500 : 1800,
        inclusive: true,
        section95: kind === "food",
        itcRestricted: true,
        irnRequired: false,
        discountTreatment: "reduce_taxable_value",
      };
      const rule = await request(
        maker,
        tax,
        { supplyKey: run + kind, version: 1, from: day, facts },
        "POST",
        201,
      );
      await request(checker, tax + "/" + rule.id + "/approve", { reference: "P4 mock approval" });
    }
    const invoice = await request(
      maker,
      invoices,
      {
        orderId: order,
        supplyDay: day,
        placeOfSupply: "27",
        jurisdiction: "cgst_sgst",
        foodRules: [run + "food"],
        deliveryRule: run + "delivery",
      },
      "POST",
      201,
    );
    const year = load("server/businessInvoiceModel").invoiceFinancialYear(day);
    const series = "T" + run.slice(0, 4).toUpperCase();
    await q(
      "insert into business_invoice_series_authorizations(issuer_gstin,financial_year,series,approval_reference) values($1,$2,$3,'P4 TEST ONLY')",
      [issuer.gstin, year, series],
    );
    const issue = () => request(executor, invoices + "/" + invoice.id + "/issue", { series });
    const document = await issue();
    assert.equal((await issue()).replayed, true);
    const pdf = await fetch(base + invoices + "/" + invoice.id + "/pdf", {
      headers: { "x-p4-run": run, Authorization: "Bearer " + executor },
    });
    assert.equal(pdf.status, 200);
    const bytes = Buffer.from(await pdf.arrayBuffer());
    assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
    log("issued", invoice.id, document.number, bytes.length);

    const [stored] = await q("select snapshot from business_invoices where id=$1 and order_id=$2", [
      invoice.id,
      order,
    ]);
    const sum = (key) => stored.snapshot.lines.reduce((acc, line) => acc + line[key], 0);
    assert.equal(sum("totalPaise"), amount);
    assert.equal(sum("taxablePaise") + sum("cgstPaise") + sum("sgstPaise"), amount);
    const runHistory = await request(maker, runs, null, "GET");
    const row = runHistory.rows.find((x) => x.id === batch.id);
    assert.equal(row.state, "paid");
    assert.equal(Number(row.total_paise), 16000);
    const [posted] = await q(
      "select count(*)::int n,sum(amount)::int paid from payout_transactions where order_id=$1 and status='paid' and transaction_id=$2",
      [order, bank],
    );
    assert.equal((await report()).orders[0].paidToChef, true);
    assert.equal((await q("select 1 from payout_transactions where order_id=$1", [order])).length, 1);
    assert.equal(posted.n, 1);
    assert.equal(posted.paid, 160);
    if(commerceTest){
      await request(maker,"/api/admin/whatsapp/commerce",null,"GET",403);


      const ap="/fixture/api/admin/whatsapp/commerce",pp="/api/partner/whatsapp/commerce";
      const cid=f.connection,period=new Date().toISOString().slice(0,7);
      const dashboard=async(token=pToken,path=pp)=>request(token,path,null,"GET");
      const [a]=(await dashboard()).hotels;
      assert.equal(a.id,cid);
      assert.equal(a.queue.pending,0);
      await request(pToken,pp+"?after=invalid",null,"GET",400);
      assert.equal((await dashboard(partnerToken(fixtures[1]))).hotels[0].id,fixtures[1].connection);
      const act=(token,path,input,status=200)=>request(token,path+"/"+cid,input,"POST",status);
      await request(pToken,pp+"/enroll",{authorized:true},"POST",409);
      await request(pToken,pp+"/enroll",{authorized:true,chefId:fixtures[1].chef},"POST",403);
      const begin={action:"begin",authorization:true};
      await act(partnerToken(fixtures[1]),pp,begin,404);
      const {nonce}=await act(pToken,pp,begin);
      const proof={action:"finish",proof:{nonce,code:"local-demo",phone:"100000",account:"123456",coexist:false}};
      await act(pToken,pp,proof);
      await act(pToken,pp,proof,403);
      const profile={action:"profile",config:{...a.config,name:"P6 Test Kitchen"},preferences:{opens:"00:00",closes:"00:00",supportFrom:"00:00",supportUntil:"00:00",greeting:"Hi",notifications:true,payment:"online",delivery:"hotel-policy"},version:a.version};
      profile.preferences.printColor="indigo";
      await act(pToken,pp,{...profile,preferences:{...profile.preferences,printColor:"url(bad)"}},400);
      await act(pToken,pp,profile);await act(pToken,pp,profile,409);
      const terms={name:"P6 demo",effective:period,status:"simulation",frequency:"monthly",trialDays:0,allowance:0,
        base:1000,perOrder:125,perMessage:0,overage:"charge",features:["ordering"]};
      await act(pToken,pp,{action:"plan",terms},403);
      await act(admin6,ap,{action:"plan",terms});
      await act(admin6,ap,{action:"plan",terms},409);
      const summary=async()=>(await dashboard()).hotels[0];
      const meter=load("server/direct/meter");
      const t0=performance.now();
      await q("SAVEPOINT p6_load");
      const upsert="insert into wa_usage(connection_id,kind,source,amount_paise,conversation_id) select $1,'completed','load-'||i,100,gen_random_uuid() from generate_series(1,5000) i on conflict do nothing";
      for(const fixture of fixtures)for(let n=0;n<2;n++)await q(upsert,[fixture.connection]);
      const written=performance.now();
      const times=[];
      for(let i=0;i<20;i++){
        const started=performance.now();
        const bill=await meter.statement(client,fixtures[i%2].connection,period);
        assert.equal(bill.count.completed,i%2?5000:5001);
        times.push(performance.now()-started);
      }
      times.sort((a,b)=>a-b);
      log("P6 LOAD",JSON.stringify({attempts:20000,distinct:10000,insertMs:Math.round(written-t0),statements:20,p95Ms:Math.ceil(times[18])}));
      await q("ROLLBACK TO SAVEPOINT p6_load");
      const first=await summary();
      assert(first.verified && first.demo && !first.url);
      assert.equal(first.preferences.printColor,"indigo");
      assert.deepEqual(first.statement.preview.enabled,["ordering"]);
      assert.equal(first.statement.traffic.converted,1);
      assert.equal(first.statement.traffic.abandoned,0);
      assert.equal(first.statement.messaging.missing,first.statement.count.out);
      assert.equal(first.statement.messaging.recordedPaise,null);
      assert.equal(first.review.checked,3);
      assert.equal(first.review.exceptions,0);
      await q("SAVEPOINT unmatched_usage");
      await q("INSERT INTO wa_usage(connection_id,kind,source,amount_paise) VALUES($1,'order',$2,111)",[cid,uid()]);
      assert.equal((await summary()).review.exceptions,1);
      assert.equal((await dashboard(partnerToken(fixtures[1]))).hotels[0].review.exceptions,0);
      await q("ROLLBACK TO SAVEPOINT unmatched_usage");
      assert.equal(first.statement.count.completed,1);
      assert.equal(first.statement.amount.completed,25900);
      assert.equal(first.statement.fees.outstanding,1125);
      await q("update orders set status=status where id=$1",[order]);
      assert.equal((await summary()).statement.count.completed,1);
      for(const [kind,paise] of [["credit",125],["payment",1000],["refund",50],["payment",50],["cost",25]])
        await act(admin6,ap,{action:"entry",kind,paise,period});
      const after=(await summary()).statement;
      assert.equal((await summary()).review.entries.length,5);
      assert.equal((await dashboard(partnerToken(fixtures[1]))).hotels[0].review.entries.length,0);
      assert.equal(after.fees.outstanding,0);
      assert.equal(after.fees.contribution,975);
      const previewPath="/api/admin/business-finance/direct-preview";
      const proposal={connection:cid,period,supplyDay:period+"-01",place:"27",jurisdiction:"cgst_sgst",rule:run+"platform"};
      const issueDay=day.slice(0,7)===period?day:period+"-01";
      proposal.supplyDay=issueDay;
      await request(maker,previewPath,{...proposal,rule:run+"food"},"POST",409);
      const previewKey=uid();
      const preview=await request(maker,previewPath,proposal,"POST",200,previewKey);
      assert.deepEqual(await request(maker,previewPath,proposal,"POST",200,previewKey),preview);
      await request(maker,previewPath,{...proposal,place:"29"},"POST",409,previewKey);
      assert.equal((await q("SELECT count(*)::int AS n FROM wa_invoice_previews WHERE connection_id=$1",[cid]))[0].n,1);
      assert.equal(preview.total,1125);assert.equal(preview.fees.outstanding,0);
      assert.equal(preview.mode,"simulation");
      log("P6 INVOICE",preview.total,preview.lines.length);
      assert.equal((await summary()).invoices[0].total,1125);
      assert.equal((await dashboard(partnerToken(fixtures[1]))).hotels[0].invoices.length,0);
      const defaults=(await dashboard(admin6,ap)).defaultPlan;
      const enable={enabled:true,revision:defaults.revision};
      const toggleKey=uid();
      await request(admin6,ap+"/default",enable,"POST",200,toggleKey);
      await request(admin6,ap+"/default",enable,"POST",200,toggleKey);
      await request(admin6,ap+"/default",enable,"POST",409);
      assert.equal((await dashboard(admin6,ap)).defaultPlan.enabled,true);
      assert.equal((await summary()).statement.fees.total,1125);
      await q("SAVEPOINT meta_statement");
      const closed="2020-01";
      const india=load("server/direct/defaultPlan").directIndia(closed);
      await q("insert into wa_plan_versions(connection_id,terms,effective_at,actor) values($1,$2,'2020-01-01T00:00Z','fixture')",[cid,india]);
      await q("insert into wa_usage(connection_id,kind,source,occurred_at) values($1,'completed','qa-completion','2020-01-02T00:00Z'),($1,'out','qa-message','2020-01-02T00:00Z')",[cid]);
      const checkBill=async()=>(await dashboard(pToken,pp+"?period="+closed)).hotels[0].statement;
      assert.equal((await checkBill()).messaging.pending,true);
      const evidence={action:"meta",paise:115,period:closed,reference:"qa-statement-fixture"};
      await act(pToken,pp,evidence,403);
      await act(admin6,ap,{...evidence,period},409);
      await act(admin6,ap,evidence);
      await act(admin6,ap,evidence,409);
      assert.equal((await checkBill()).fees.total,615);
      assert.equal((await checkBill()).messaging.pending,false);
      await q("ROLLBACK TO SAVEPOINT meta_statement");
      await act(pToken,pp,{action:"lifecycle",status:"paused"});
      await act(pToken,pp,{action:"lifecycle",status:"active"},403);
      await act(admin6,ap,{action:"lifecycle",status:"active"});
      await act(pToken,pp,{action:"lifecycle",status:"revoked"});
      await act(pToken,pp,begin,404);
      await q("SAVEPOINT enrollment");
      const enroll=await request(pToken,pp+"/enroll",{authorized:true});
      assert.notEqual(enroll.id,cid);
      const assigned=await q("select terms from wa_plan_versions where connection_id=$1",[enroll.id]);
      assert.deepEqual(assigned.map(r=>r.terms),[load("server/direct/defaultPlan").directIndia()]);
      log("Default plan, automatic assignment, reconciled Meta cost and Partner invoice isolation verified");
      const pending=(await q("select status,chef_id from wa_connections where id=$1",[enroll.id]))[0];
      assert.deepEqual(pending,{status:"pending",chef_id:f.chef});
      // The P3 signed fixture scope must remain fixed to its original connection even after enrollment.
      assert(!(await dashboard()).hotels.some(h=>h.id===enroll.id));
      assert(!(await dashboard(partnerToken(fixtures[1]))).hotels.some(h=>h.id===enroll.id));
      await q("ROLLBACK TO SAVEPOINT enrollment");
      log("P6 VERIFIED",JSON.stringify({usage:after.count,traffic:after.traffic,fees:after.fees}));
    }

    log(
      "FINAL",
      JSON.stringify({
        order,
        invoice: invoice.id,
        series: document.number,
        pdfBytes: bytes.length,
        pdfSha256: crypto.createHash("sha256").update(bytes).digest("hex"),
        totalPaise: amount,
        taxable: sum("taxablePaise"),
        cgst: sum("cgstPaise"),
        sgst: sum("sgstPaise"),
        riderEarned: earnings.totalEarnings,
        hotelPaid: posted.paid,
        statement: st.id,
        batch: batch.id,
        status: row.state,
      }),
    );
  } finally {
    if (server) {
      server.closeAllConnections();
      server.close();
    }
    await client.query("ROLLBACK");
    client.release();
    client = null;
    assert.equal(
      (await q("select count(*)::int n from orders where billing_snapshot->>'verificationRun'=$1", [run]))[0]
        .n,
      0,
    );
    if(fixtures.length)assert.equal((await q("select id from users where id=$1", [fixtures[0].customer])).length, 0);
    if(commerceTest)assert.equal((await pool.query("select to_regclass('public.wa_usage')::oid t")).rows[0].t,originalUsage);
    log("ROLLBACK verified");
  }
}
const log = console.log.bind(console);
console.log = console.info = console.warn = () => {};
console.error = (m, e) =>
  log(
    "diagnostic",
    typeof m === "string" ? m.slice(0, 70) : m?.code,
    typeof e === "string" ? e.slice(0, 120) : e?.code,
  );
main()
  .catch((e) => {
    log(
      "FAIL",
      e.code,
      e.message.slice(0, 180),
      e.stack
        .split("\n")
        .filter((s) => /direct-(p4-linked|sustained|recovery)/.test(s))
        .slice(0, 2),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
    process.exit(process.exitCode || 0);
  });
