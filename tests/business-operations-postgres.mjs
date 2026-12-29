import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { once } from "node:events";
import { mkdtemp, readFile, realpath, rm, unlink, writeFile } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import pg from "pg";

const bin = process.argv[2];
assert.ok(bin && path.isAbsolute(bin), "Pass the absolute path to the local PostgreSQL bin directory.");
const gstBilling = process.argv.includes("--gst-billing");
const gstPhone = gstBilling && process.argv.includes("--gst-device");
const gstPhonePort = Number(process.env.ROTIHAI_GST_DEVICE_PORT ?? 55173);
if (gstPhone) assert.ok([55173,55174].includes(gstPhonePort), "Use a dedicated loopback GST fixture port.");
const gstBuiltInPdf = gstBilling && process.argv.includes("--gst-built-in-pdf");
const approvalJourney = process.argv.includes("--approval-journey");
const automaticGst=gstBilling && process.argv.includes("--gst-automatic");
const assistedIntake = automaticGst || process.argv.includes("--assisted-onboarding");
const agreementLifecycle = approvalJourney || process.argv.includes("--agreement-lifecycle");
const phonePilot = process.argv.includes("--shared-dev-otp") && process.argv.includes("--phone-pilot");
const phonePort = phonePilot ? Number(process.env.ROTIHAI_USB_PILOT_PORT ?? 5173) : 0;
if (phonePilot) {
  assert.ok(Number.isInteger(phonePort) && phonePort >= 1024 && phonePort <= 65535, "Invalid USB pilot port.");
  assert.ok(![5002, 5174].includes(phonePort), "USB test harness cannot use the normal RotiHai API (5002) or Kiro Admin (5174) port.");
}
const temp = await realpath(os.tmpdir());
const root = await mkdtemp(path.join(temp, "rotihai-ops-pg-"));
const data = path.join(root, "data");
const password = randomBytes(32).toString("hex");
const user = "rotihai_ops_fixture";
const fixtureDatabase = "postgres";
const clients = [];
let started = false;
let cleanup = true;

function run(name, args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("PG")));
  const executable = path.join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  const result = spawnSync(executable, args, { env, stdio: name==="pg_ctl" && process.platform==="win32" ? "ignore" : "pipe", encoding: "utf8", timeout: gstBilling ? 240000 : 90000, windowsHide: true });
  assert.equal(result.status, 0, [name + " failed", result.error?.message, result.stderr, result.stdout].filter(Boolean).join("\n"));
}

async function freeLoopbackPort() {
  const socket = net.createServer();
  await new Promise((resolve, reject) => socket.listen(0, "127.0.0.1", resolve).once("error", reject));
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return port;
}

async function connect(port, database = fixtureDatabase) {
  const client = new pg.Client({ host: "127.0.0.1", port, user, password, database,
    connectionTimeoutMillis: gstBilling ? 30000 : 5000, statement_timeout: approvalJourney || gstBilling ? 45000 : 10000 });
  await client.connect();
  clients.push(client);
  return client;
}

async function blocked(observer, waiting) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await observer.query("SELECT cardinality(pg_blocking_pids($1)) AS locks", [waiting.processID]);
    if (result.rows[0].locks > 0) return;
    await setTimeout(25);
  }
  assert.fail("The concurrent PostgreSQL session never waited for the lock.");
}

async function liveBrowser(port, database, passwordHash, loginPassword, apply, client, readonly=false) {
  const pricing = process.argv.includes("--global-pricing");
  const sharedOtp = process.argv.includes("--shared-dev-otp");
  const additionalPhones = phonePilot ? (process.env.ROTIHAI_USB_PILOT_TEST_NUMBERS ?? "")
    .split(",").map(phone => phone.trim()).filter(Boolean) : [];
  assert.ok(additionalPhones.every(phone => /^[6-9]\d{9}$/.test(phone)),
    "USB test numbers must be comma-separated 10-digit Indian mobile numbers.");
  const selfOnboarding = sharedOtp || process.argv.includes("--self-onboarding");
  const riderOnboarding = approvalJourney || sharedOtp || process.argv.includes("--rider-onboarding");
  if (agreementLifecycle) {
    await client.query("BEGIN");
    await client.query("SET LOCAL rotihai.admin.bootstrap_reference = 'Isolated agreement lifecycle fixture'");
    await client.query("INSERT INTO admin_users(id,username,email,password_hash,role,access_managed) VALUES " +
      "('ops-super','ops-super','super@example.test',$1,'super_admin',false)," +
      "('ops-viewer','ops-viewer','viewer@example.test',$1,'viewer',false)," +
      "('ops-checker','ops-checker','checker@example.test',$1,'managed',true)", [passwordHash]);
    await client.query("WITH role AS (INSERT INTO admin_access_roles(name,description,permissions) VALUES " +
      "('Fixture agreement checker','Synthetic QA only',ARRAY['agreements.view','agreements.approve','agreements.publish','onboarding.view','onboarding.approve']) RETURNING id) " +
      "INSERT INTO admin_access_assignments(admin_id,role_id) SELECT 'ops-checker',id::text FROM role");
    await client.query("COMMIT");
  } else if (!readonly) await client.query("INSERT INTO admin_users(id,username,email,password_hash,role) VALUES " +
    "('ops-super','ops-super','super@example.test',$1,'super_admin')," +
    "('ops-manager','ops-manager','manager@example.test',$1,'manager')," +
    "('ops-viewer','ops-viewer','viewer@example.test',$1,'viewer'),"+
    "('ops-checker','ops-checker','checker@example.test',$1,'super_admin')", [passwordHash]);
  if (apply && !readonly) {
    await client.query("INSERT INTO categories(id,name,description,image,icon_name,item_count) VALUES ('fixture-category','Fixture category','','','', '0')");
    await client.query("INSERT INTO delivery_personnel(id,name,phone,password_hash,status,is_active) " +
      "VALUES ('fixture-rider','Local fixture Rider','0000000000',$1,'offline',false),"+
      "('fixture-rider-retention','Retention fixture Rider','0000000001',$1,'offline',false)", [passwordHash]);
    await client.query("INSERT INTO chefs(id,name,description,image,rating,review_count,category_id,chef_type,address,address_area,address_city,service_pincodes,is_active) " +
      "VALUES ('fixture-chef','Local fixture Chef','Fixture menu','','4.9',0,'fixture-category','home','Private fixture pickup','Area','Mumbai',ARRAY['400001'],false)");
    await client.query("INSERT INTO business_operations_permissions(admin_id,permission) SELECT 'ops-super',unnest(ARRAY['invite','scan','read_evidence','review','approve'])");
    await client.query("INSERT INTO business_operations_permissions(admin_id,permission) VALUES ('ops-checker','approve'),('ops-checker','retention')");
    if (assistedIntake) await client.query("INSERT INTO business_operations_permissions(admin_id,permission) SELECT 'ops-manager',unnest(ARRAY['scan','review'])");
    await client.query("INSERT INTO business_finance_permissions(admin_id,permission) SELECT 'ops-super',unnest(ARRAY['tax_prepare','tax_approve','invoice_prepare','invoice_issue','invoice_read','settlement_prepare','settlement_approve','payout_run_approve'])");
    await client.query("INSERT INTO business_finance_permissions(admin_id,permission) SELECT 'ops-checker',unnest(ARRAY['tax_approve','invoice_issue','settlement_approve','payout_run_approve'])");
    await client.query("INSERT INTO business_payout_permissions(admin_id,permission) VALUES ('ops-super','maker'),('ops-super','post'),('ops-checker','checker')");
    const bill={subtotalPaise:10000,deliveryFeePaise:0,platformFeePaise:0,discountPaise:0,walletCreditPaise:0,bonusCreditPaise:0,payablePaise:10000};
    const guestProof="11111111-1111-4111-8111-11111111111122222222-2222-4222-8222-222222222222";
    const order={owner:"guest",guestPaymentHash:createHash("sha256").update(JSON.stringify(guestProof)).digest("hex"),bill,
      items:[{name:"Fixture meal",quantity:1,lineTotalPaise:10000}]};
    await client.query("INSERT INTO orders(id,customer_name,phone,address,items,subtotal,delivery_fee,total,status,payment_status,chef_id,delivered_at,billing_snapshot) " +
      "VALUES ('ops-order','Fixture Customer','0000000000','Fixture Public City','[]',100,0,100,'delivered','confirmed','fixture-chef','2026-12-01 12:00:00',$1)",[order]);
    await client.query("INSERT INTO payment_receipts(provider,transaction_id,order_id,amount_paise,currency,settled_at,outcome) VALUES " +
      "('fixture','test-payment','ops-order',10000,'INR',now(),'confirmed')");
    await client.query("INSERT INTO order_gateway_attempts(order_id,provider,merchant_order_id,request_key,amount_paise,expires_at) VALUES " +
      "('ops-order','mock','fixture-order',gen_random_uuid(),10000,now())");
    await client.query("INSERT INTO order_gateway_refunds(refund_id,order_id,amount_paise,state,provider_refund_id) VALUES " +
      "('33333333-3333-4333-8333-333333333333','ops-order',2000,'success','fixture-refund')," +
      "('44444444-4444-4444-8444-444444444444','ops-order',9000,'success','fixture-excess')");
    const split={...order,bill:{...bill,deliveryFeePaise:2000,payablePaise:12000}};
    await client.query("INSERT INTO orders(id,customer_name,phone,address,items,subtotal,delivery_fee,total,status,payment_status,chef_id,delivered_at,billing_snapshot) " +
      "VALUES ('ops-split-order','Fixture Split Customer','0000000000','Fixture City','[]',100,20,120,'delivered','confirmed','fixture-chef','2026-12-03 12:00:00',$1)",[split]);
    await client.query("INSERT INTO payment_receipts(provider,transaction_id,order_id,amount_paise,currency,settled_at,outcome) VALUES " +
      "('fixture','split-payment','ops-split-order',12000,'INR',now(),'confirmed')");
    await client.query("INSERT INTO payout_transactions(id,order_id,chef_id,amount,status) VALUES " +
      "('ops-liability','ops-order','fixture-chef',60,'pending'),('ops-adjustment','ops-split-order','fixture-chef',50,'pending')");
    const date=new Date();
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"numeric"}).formatToParts(date);
    const fiscal=Number(parts.find(part=>part.type==="year").value)-(Number(parts.find(part=>part.type==="month").value)<4?1:0);
    await client.query("INSERT INTO business_invoice_series_authorizations(issuer_gstin,financial_year,series,approval_reference) VALUES " +
      "('27ABCDE1234F1Z5',$1,'TEST','fixture only')",[fiscal]);
  }
  const imagePort = selfOnboarding ? await freeLoopbackPort() : 0;
  if (selfOnboarding || riderOnboarding || assistedIntake) {
    await client.query("INSERT INTO delivery_areas(id,name,pincodes,is_active) VALUES ('self-area','Fixture Area',ARRAY['400001'],true)");
  }
  if (selfOnboarding) {
    await client.query(await readFile("docs/partner-onboarding/PARTNER_ONBOARDING_PREFLIGHT.sql", "utf8"));
    await client.query(await readFile("database/manual-migrations/business-operations/16_PARTNER_SELF_SERVICE.sql", "utf8"));
    await client.query(await readFile("docs/partner-onboarding/PARTNER_ONBOARDING_POSTFLIGHT.sql", "utf8"));
  }
  const isolation = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(?:path|pathext|systemroot|windir|temp|tmp|localappdata|programfiles(?:\(x86\))?|userprofile|home|comspec|rotihai_web_test_build|rotihai_web_test_screenshots|rotihai_ops_playwright_module)$/i.test(key)));
  assert.ok(isolation.ROTIHAI_WEB_TEST_BUILD, "Build the isolated Admin bundle before using --http.");
  const databaseUrl = "postgres://" + user + ":" + password + "@127.0.0.1:" + port + "/" + database;
  const mockWebhookSecret = randomBytes(40).toString("hex");
  const jwtSecret = randomBytes(40).toString("hex");
  const spawnOptions = {
    stdio: ["ignore", "ignore", "inherit", "ipc"], windowsHide: true, env: { ...isolation, NODE_ENV: readonly ? "production" : approvalJourney ? "development" : "test",
      ...(approvalJourney ? { ROTIHAI_LOCAL_QA_MODE: "acceptance", ROTIHAI_LOCAL_QA_EVIDENCE: "true" } : {}),
      DATABASE_URL: databaseUrl,
      JWT_SECRET: jwtSecret, ROTIHAI_ONBOARDING_EVIDENCE_KEY: randomBytes(32).toString("base64"),
      ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED: "true", ROTIHAI_BUSINESS_ONBOARDING_ENABLED: "true",
      ...(assistedIntake ? {
        ROTIHAI_PARTNER_OTP_PROVIDER: "mock", ROTIHAI_PARTNER_OTP_MOCK_CODE: "482627", ROTIHAI_PARTNER_OTP_MOCK_PHONES: automaticGst?"9000000005,9000000006,9000000007,9000000008":"9000000008",
        ...(automaticGst?{ROTIHAI_TAX_RESOLUTION:"enforce"}:{}),
        ROTIHAI_RIDER_OTP_PROVIDER: "mock", ROTIHAI_RIDER_OTP_MOCK_CODE: "362951", ROTIHAI_RIDER_OTP_MOCK_PHONES: "9000000016",
      } : {}),
      ...(selfOnboarding ? {
        ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED: "true", ROTIHAI_PARTNER_OTP_PROVIDER: "mock",
        ROTIHAI_PARTNER_OTP_MOCK_CODE: "482627", ROTIHAI_PARTNER_OTP_MOCK_PHONES: "9000000008,9000000009",
        ROTIHAI_OPS_TEST_IMAGE_PORT: String(imagePort), CLOUDINARY_CLOUD_NAME: "fixture",
        CLOUDINARY_API_KEY: "fixture", CLOUDINARY_API_SECRET: "fixture",
        CLOUDINARY_URL: "cloudinary://fixture:fixture@fixture?upload_prefix=" + encodeURIComponent("http://127.0.0.1:" + imagePort),
      } : {}),
      ...(riderOnboarding ? {
        ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED: "true", ROTIHAI_RIDER_OTP_PROVIDER: "mock",
        ROTIHAI_RIDER_OTP_MOCK_CODE: "362951", ROTIHAI_RIDER_OTP_MOCK_PHONES: "9000000016,9000000017",
      } : {}),
      ...(sharedOtp ? {
        ROTIHAI_DEV_STATIC_OTP_ENABLED: "true", ROTIHAI_DEV_STATIC_OTP_CODE: "246810",
        ROTIHAI_DEV_STATIC_OTP_ALLOWLIST: ["9000000008,9000000009,9000000016,9000000017,9000000050,9000000051,9000000052", ...additionalPhones].join(","),
      } : {}),
      ...(phonePilot ? { ROTIHAI_OPS_USB_PILOT: "true", ROTIHAI_OPS_USB_PILOT_PORT: String(phonePort) } : {}),
      ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED: !readonly && apply ? "true" : "false",
      ROTIHAI_BUSINESS_FINANCE_ENABLED: "true", ROTIHAI_BUSINESS_INVOICE_ISSUE_ENABLED: "true",
      ROTIHAI_ONBOARDING_RETENTION_DAYS: "30", ROTIHAI_ONBOARDING_RETENTION_POLICY_REFERENCE: "Fixture-Policy-Only",
      ROTIHAI_SUBSCRIPTION_RIDER_AGREEMENTS_ENABLED: "true",
      ...(gstBilling ? {
        ...(gstPhone ? { ROTIHAI_GST_FIXTURE_USB: "true", ROTIHAI_GST_DEVICE_PORT: String(gstPhonePort), ROTIHAI_DEV_STATIC_OTP_ENABLED: "true",
          ROTIHAI_DEV_STATIC_OTP_CODE: "246810", ROTIHAI_DEV_STATIC_OTP_ALLOWLIST: "9000000001" } : {}),
        ...(gstBuiltInPdf ? {} : { ROTIHAI_INVOICE_CHROMIUM:
          process.platform==="win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : "/usr/bin/chromium" }),
        ROTIHAI_ORDER_PAYMENT_PROVIDER: "mock", ROTIHAI_PAYMENT_TEST_DATABASE_URL: databaseUrl,
        ROTIHAI_MOCK_WEBHOOK_SECRET: mockWebhookSecret } : {}),
      ...(pricing || phonePilot ? { ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED: "true", ROTIHAI_GLOBAL_DELIVERY_PRICING_ENABLED: "true",
        ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED: "true", ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED: "true",
        ROTIHAI_ORDER_PAYMENT_PROVIDER: "mock", ROTIHAI_PAYMENT_TEST_DATABASE_URL: databaseUrl,
        ROTIHAI_MOCK_WEBHOOK_SECRET: mockWebhookSecret } : {}),
    },
  };
  const launch=()=>spawn(process.execPath, ["--import","tsx","tests/business-operations-http.ts"],spawnOptions);
  const child=launch();
  const exited = once(child, "exit");
  try {
    const origin = await Promise.race([
      once(child, "message").then(([message]) => message.origin),
      exited.then(([code]) => { throw Error("Isolated HTTP backend exited with code " + code); }),
      setTimeout(25000, null, { ref: false }).then(() => { throw Error("Isolated HTTP backend startup timed out"); }),
    ]);
    const browserCustomer = pricing || gstBilling ? jwt.sign({ userId: "pricing-customer", phone: "9000000001", name: "Pricing Customer",
      phoneVerified: true, purpose: "customer-access" }, jwtSecret, { expiresIn: "30m", algorithm: "HS256" }) : undefined;
    if (phonePilot) {
      assert.equal(origin, "http://127.0.0.1:" + phonePort);
      const login = await fetch(origin + "/api/admin/auth/login", { method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "ops-checker", password: loginPassword }) });
      assert.equal(login.status, 200, "The disposable checker account could not sign in.");
      const session = await login.json();
      for (const kind of ["partner", "rider"]) {
        const terms = await fetch(origin + "/api/admin/business-operations/onboarding/agreements", {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (session.accessToken ?? session.token) },
          body: JSON.stringify({ kind, version: 1, terms: "Synthetic terms for this isolated RotiHai phone fixture only. These terms have no legal effect.",
            effectiveFrom: new Date(Date.now() - 10_000).toISOString() }),
        });
        assert.equal(terms.status, 201, "The disposable agreement could not be published.");
      }
      const credentialFile = path.resolve(".local",
        phonePort === 5173 ? "shared-otp-phone-admin.json" : "shared-otp-phone-admin-" + phonePort + ".json");
      await writeFile(credentialFile, JSON.stringify({
        origin, reviewer: "ops-super", approver: "ops-checker", password: loginPassword,
      }, null, 2), { mode: 0o600 });
      const stop = () => child.kill();
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
      console.log("TEST HARNESS using disposable PostgreSQL is ready at " + origin + ". Stop the runner to close the fixture.");
      try { await exited; }
      finally {
        process.off("SIGINT", stop);
        process.off("SIGTERM", stop);
        await unlink(credentialFile).catch(() => {});
      }
      return;
    }
    const scenarios = automaticGst ? ["tests/gst-policy-live.cjs"] : assistedIntake ? ["tests/assisted-onboarding-live.cjs"] : gstBilling ? ["tests/gst-billing-live.cjs"] : approvalJourney ? ["tests/onboarding-approval-journey-live.cjs"] : agreementLifecycle ? ["tests/onboarding-agreement-lifecycle-live.cjs"] : sharedOtp ? ["tests/shared-dev-otp-live.cjs", "tests/partner-self-onboarding-live.cjs", "tests/rider-self-onboarding-live.cjs"]
      : [riderOnboarding ? "tests/rider-self-onboarding-live.cjs" : selfOnboarding ? "tests/partner-self-onboarding-live.cjs"
      : pricing ? "tests/global-delivery-pricing-live.cjs" : "tests/business-operations-live.cjs"];
    const failures = [];
    for (const scenario of scenarios) {
      const browser = spawn(process.execPath, [scenario,
        ...(!apply ? ["--missing"] : []), ...(readonly ? ["--readonly"] : [])], {
        stdio: "inherit", windowsHide: true, env: { ...isolation,
          ROTIHAI_OPS_HTTP_TEST_ORIGIN: origin, ROTIHAI_OPS_HTTP_TEST_PASSWORD: loginPassword,
          ROTIHAI_OPS_HTTP_TEST_DB: databaseUrl,
          ...(sharedOtp ? { ROTIHAI_OPS_SHARED_TEST_CODE: "246810" } : {}),
          ...(gstPhone ? { ROTIHAI_GST_FIXTURE_USB: "true", ROTIHAI_OPS_SHARED_TEST_CODE: "246810" } : {}),
          ...(pricing || gstBilling ? { ROTIHAI_MOCK_WEBHOOK_SECRET: mockWebhookSecret,
            ROTIHAI_PRICING_BROWSER_CUSTOMER_TOKEN: browserCustomer } : {}) },
      });
      const [code] = await once(browser, "exit");
      if (code !== 0) failures.push(scenario);
    }

    if (gstPhone) {
      console.log("GST fixture available on loopback port " + gstPhonePort + " for physical Android. Stop this runner to remove the fixture.");
      const stop=()=>child.kill();
      process.once("SIGINT",stop);
      try { await exited; } finally { process.off("SIGINT",stop); }
    }
    assert.deepEqual(failures, [], "Live scenarios failed");
    if (sharedOtp) {
      const email = spawn(process.execPath, ["--import", "tsx", "tests/onboarding-notification-email-live.ts"], {
        stdio: "inherit", windowsHide: true, env: { ...isolation, NODE_ENV: "test", DATABASE_URL: databaseUrl },
      });
      assert.equal((await once(email, "exit"))[0], 0, "Isolated onboarding email check failed");
    }
  } finally {
    child.kill();
    await exited;
  }
  if(automaticGst){
    const history=async()=> (await client.query(`SELECT
      (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM business_gst_rules r) rules,
      (SELECT jsonb_agg(to_jsonb(a) ORDER BY rule_id) FROM business_gst_approvals a) approvals,
      (SELECT jsonb_agg(to_jsonb(i) ORDER BY id) FROM business_invoices i) invoices,
      (SELECT jsonb_agg(billing_snapshot ORDER BY id) FROM orders) snapshots`)).rows[0];
    const original=await history();
    assert.ok(original.invoices.length>=5);
    const restarted=launch(),stopped=once(restarted,"exit");
    try{
      const origin=await Promise.race([once(restarted,"message").then(([msg])=>msg.origin),
        stopped.then(()=>{throw Error("Restart failed")}),setTimeout(30000,null,{ref:false})]);
      assert.equal(new URL(origin).hostname,"127.0.0.1");
      const login=await fetch(origin+"/api/admin/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:"ops-super",password:loginPassword})});
      assert.equal(login.status,200);
      const session=await login.json();
      for(const path of ["partner-overview","tax-rules","tax-rules"]){
        const read=await fetch(origin+"/api/admin/business-finance/"+path,{headers:{Authorization:"Bearer "+(session.accessToken??session.token)}});
        assert.equal(read.status,200);
        const body=await read.json();
        if(path==="partner-overview")assert.equal(body.enforcing,true);
        assert.ok(body.rows.length);
      }
      assert.deepEqual(await history(),original);
      console.log("PASS API restart, repeated reads, historical orders, invoices, approvals and policies unchanged");
    }finally{restarted.kill();await stopped}
  }
}
const baseline = "\nCREATE TABLE public.chefs(id text PRIMARY KEY, category_id text NOT NULL, chef_type text, name text, is_active boolean NOT NULL DEFAULT true,\n fssai_verified boolean NOT NULL DEFAULT false, compliance_status text NOT NULL DEFAULT 'pending');\nCREATE TABLE public.partner_users(id varchar PRIMARY KEY, chef_id text, email text);\nCREATE TABLE public.delivery_personnel(id varchar PRIMARY KEY, is_active boolean NOT NULL DEFAULT true,\n status text NOT NULL DEFAULT 'available', total_deliveries integer NOT NULL DEFAULT 0);\nCREATE TABLE public.orders(id varchar PRIMARY KEY, chef_id text, assigned_to varchar, status text NOT NULL);\nCREATE TABLE public.subscription_delivery_logs(id varchar PRIMARY KEY, delivery_person_id varchar);\nCREATE TABLE public.payout_transactions(id varchar PRIMARY KEY, amount integer NOT NULL, status text NOT NULL, transaction_id text);\nCREATE TABLE public.admin_users(id varchar PRIMARY KEY);\nINSERT INTO public.chefs(id,category_id) VALUES ('legacy-chef','fixture-category');\nINSERT INTO public.delivery_personnel(id) VALUES ('legacy-rider');\n";
try {
  const pwFile = path.join(root, "fixture-pw.txt");
  await writeFile(pwFile, password + "\n", { flag: "wx", mode: 0o600 });
  run("initdb", ["-D", data, "-U", user, "--pwfile=" + pwFile, "--auth=scram-sha-256", "--no-locale", "--no-sync", "-E", "UTF8"]);
  await unlink(pwFile);
  const port = await freeLoopbackPort();
  run("pg_ctl", ["-D", data, "-l", path.join(root, "fixture-pg.log"), "-o",
    "-h 127.0.0.1 -p " + port, "-w", "start"]);
  started = true;
  const main = await connect(port);
  const a = await connect(port);
  const b = await connect(port);
  assert.equal((await main.query("SELECT current_user, inet_server_addr()::text AS address")).rows[0].current_user, user);
  await main.query(baseline);
  const dir = "database/manual-migrations/business-operations/";
  for (const sql of ["00_PREFLIGHT.sql","01_SECURITY_AND_PRIVACY_SCHEMA.sql","02_PARTNER_ONBOARDING.sql",
    "03_RIDER_ONBOARDING.sql","04_BACKFILL_AND_LEGACY_TRANSITION.sql","05_REQUIRED_SEEDS.sql","06_POSTFLIGHT.sql"]) {
    await main.query(await readFile(dir + sql, "utf8"));
  }
  console.log("PASS ordered SQL, including read-only preflight, inventory, seeds and postflight");

  if (!agreementLifecycle && !gstBilling && !assistedIntake && !process.argv.includes("--global-pricing")) {
  const verification = (await main.query("SELECT is_active,onboarding_required FROM public.chefs WHERE id='legacy-chef'")).rows[0];
  assert.deepEqual(verification, { is_active: true, onboarding_required: false });
  await main.query("BEGIN");
  try {
    await main.query("INSERT INTO public.business_onboarding_cases(id,chef_id,requirements) VALUES(gen_random_uuid(),'legacy-chef','[]')");
    await main.query("INSERT INTO public.orders(id,chef_id,status) VALUES ('legacy-test','legacy-chef','confirmed')");
    const accepted=await main.query("UPDATE public.orders SET status='accepted_by_chef' WHERE id='legacy-test' RETURNING chef_id");
    assert.equal(accepted.rows[0].chef_id,"legacy-chef");
    assert.deepEqual((await main.query("SELECT is_active,onboarding_required FROM public.chefs WHERE id='legacy-chef'")).rows[0],verification);
    console.log("PASS legacy Partner accepts order during pending onboarding without changing activation");
  } finally { await main.query("ROLLBACK"); }
  await main.query("INSERT INTO public.chefs(id,category_id) VALUES ('new-chef','fixture-category')");
  await main.query("INSERT INTO public.delivery_personnel(id,status) VALUES ('new-rider','offline')");
  await assert.rejects(main.query("UPDATE public.chefs SET is_active=true WHERE id='new-chef'"), {code:"23514"});
  await assert.rejects(main.query("UPDATE public.delivery_personnel SET is_active=true WHERE id='new-rider'"), {code:"23514"});
  await main.query("INSERT INTO public.orders(id,chef_id,status) VALUES ('test-order','new-chef','confirmed')");
  await assert.rejects(main.query("UPDATE public.orders SET status='accepted_by_chef' WHERE id='test-order'"), {code:"23514"});
  console.log("PASS existing active records, inactive defaults, and unapproved Partner/Rider activation");

  const first = "56dd7e8d-1e8d-4c98-9e15-507e72e0a45a";
  const second = "63d45ab7-0f87-4170-a3d1-f4b67c6e353c";
  const insert = "INSERT INTO public.business_onboarding_cases (id,rider_id,rider_mode,requirements) VALUES($1,'new-rider','bicycle','[]')";
  await a.query("BEGIN");
  await a.query(insert,[first]);
  const waiting = b.query(insert,[second]).catch(error => error);
  await blocked(main,b);
  await a.query("COMMIT");
  assert.equal((await waiting).code,"23505");
  assert.equal(Number((await main.query("SELECT count(*) AS n FROM public.business_onboarding_cases")).rows[0].n),1);
  console.log("PASS concurrent duplicate application blocks then rejects with a unique violation");

  await main.query("UPDATE public.business_onboarding_cases SET approval_state='approved' WHERE id=$1", [first]);

  await a.query("BEGIN");
  await a.query("SELECT id FROM public.business_onboarding_cases WHERE id=$1 FOR UPDATE", [first]);
  await a.query("UPDATE public.business_onboarding_cases SET approval_state='suspended' WHERE id=$1",[first]);
  await a.query("UPDATE public.delivery_personnel SET is_active=false WHERE id='new-rider'");
  const approval = b.query("UPDATE public.business_onboarding_cases SET approval_state='active' WHERE id=$1 AND approval_state='approved' RETURNING id",[first]);
  await blocked(main,b);
  await a.query("COMMIT");
  assert.equal((await approval).rowCount,0);
  assert.equal((await main.query("SELECT approval_state FROM public.business_onboarding_cases WHERE id=$1",[first])).rows[0].approval_state,"suspended");
  console.log("PASS a concurrent activation cannot overwrite a suspension");

  await main.query("UPDATE public.business_onboarding_cases SET approval_state='active' WHERE id=$1",[first]);
  await main.query("UPDATE public.delivery_personnel SET is_active=true WHERE id='new-rider'");
  await a.query("BEGIN");
  await a.query("UPDATE public.business_onboarding_cases SET approval_state='suspended' WHERE id=$1",[first]);
  await a.query("UPDATE public.delivery_personnel SET is_active=false WHERE id='new-rider'");
  const claim = b.query("UPDATE public.orders SET assigned_to='new-rider' WHERE id='test-order'").catch(error => error);
  await blocked(main,b);
  await a.query("COMMIT");
  assert.equal((await claim).code,"23514");
  assert.equal((await main.query("SELECT assigned_to FROM public.orders WHERE id='test-order'")).rows[0].assigned_to,null);
  await assert.rejects(main.query("INSERT INTO public.subscription_delivery_logs VALUES ('fixture-drop','new-rider')"), {code:"23514"});
  console.log("PASS concurrent revocation blocks dispatch and suspended Rider subscription assignments");

  const hash = "0".repeat(64);
  await main.query("INSERT INTO public.business_payout_evidence(reference,scope,source_id,amount_paise,settled_at,statement_digest,maker_id) VALUES('bank:fixture-unique','legacy_payout','test',2000,now(),$1,'maker')",[hash]);
  await assert.rejects(main.query("UPDATE public.business_payout_evidence SET checker_id='maker',checked_at=now()"),{code:"23514"});
  await main.query("UPDATE public.business_payout_evidence SET checker_id='checker',checked_at=now()");
  await assert.rejects(main.query("UPDATE public.business_payout_evidence SET checker_id='other-checker'"),{code:"23514"});
  assert.equal((await main.query("SELECT checker_id FROM public.business_payout_evidence")).rows[0].checker_id,"checker");
  console.log("PASS maker cannot also approve; approval history is immutable");
  for (const sqlFile of ["08_FINANCE_AND_GST.sql","09_INVOICES.sql","10_SETTLEMENT_STATEMENTS.sql","11_FINANCE_POSTFLIGHT.sql","12_SETTLEMENT_CONTROLS.sql","13_ONBOARDING_RETENTION.sql","14_INVOICE_ARTIFACTS.sql","15_GAP_CLOSURE_POSTFLIGHT.sql"]) {
    await main.query(await readFile(dir+sqlFile,"utf8"));
  }
  const gstRuleA="631adcdd-8617-4f1b-9ac2-4a92b8179ead",gstRuleB="ed8d2849-cf2f-4dad-a5ba-54fd63caa688";
  await main.query("INSERT INTO public.business_gst_rules(id,supply_key,version,valid_from,valid_until,facts,prepared_by) VALUES ($1,'fixture-supply',1,'2026-11-01','2026-12-01','{}','maker'),($2,'fixture-supply',2,'2026-11-30',NULL,'{}','maker')",[gstRuleA,gstRuleB]);
  await assert.rejects(main.query("INSERT INTO public.business_gst_approvals(rule_id,approved_by,approval_reference) VALUES($1,'maker','policy')",[gstRuleA]),{code:"23514"});
  await a.query("BEGIN");
  await a.query("INSERT INTO public.business_gst_approvals(rule_id,approved_by,approval_reference) VALUES($1,'checker','policy')",[gstRuleA]);
  const taxRace=b.query("INSERT INTO public.business_gst_approvals(rule_id,approved_by,approval_reference) VALUES($1,'checker','policy')",[gstRuleB]).catch(error=>error);
  await blocked(main,b);
  await a.query("COMMIT");
  assert.equal((await taxRace).code,"23514");
  console.log("PASS independent effective GST approval and overlap serialization");

  const issuer="27ABCDE1234F1Z5";
  await main.query("INSERT INTO public.business_invoice_series_authorizations VALUES($1,2026,'FOOD','synthetic')",[issuer]);
  const nextNumber="INSERT INTO public.business_invoice_series VALUES($1,2026,'FOOD',1) ON CONFLICT(issuer_gstin,financial_year,series) DO UPDATE SET last_number=business_invoice_series.last_number+1 RETURNING last_number";
  await a.query("BEGIN");
  assert.equal((await a.query(nextNumber,[issuer])).rows[0].last_number,1);
  const waitingInvoice=b.query(nextNumber,[issuer]);
  await blocked(main,b);
  await a.query("COMMIT");
  assert.equal((await waitingInvoice).rows[0].last_number,2);
  const invoice="28a8c96b-4359-4511-a832-571307ac5c60";
  await main.query("INSERT INTO public.business_invoices(id,order_id,kind,source_key,issuer_gstin,snapshot,prepared_by) VALUES($1,'test-order','customer','customer:test-order',$2,'{}','maker')",[invoice,issuer]);
  await assert.rejects(main.query("INSERT INTO public.business_invoices(id,order_id,kind,source_key,issuer_gstin,snapshot,prepared_by) VALUES(gen_random_uuid(),'test-order','customer','customer:test-order',$1,'{}','maker')",[issuer]),{code:"23505"});
  await assert.rejects(main.query("UPDATE public.business_invoices SET issued_by='maker',issued_at=now(),financial_year=2026,invoice_number='FOOD/26/000001' WHERE id=$1",[invoice]),{code:"23514"});
  await main.query("UPDATE public.business_invoices SET issued_by='checker',issued_at=now(),financial_year=2026,invoice_number='FOOD/26/000001' WHERE id=$1",[invoice]);
  await assert.rejects(main.query("UPDATE public.business_invoices SET snapshot='{\"altered\":true}'"),{code:"23514"});
  console.log("PASS concurrent invoice sequence, duplicate source rejection and immutable issue");

  const statementA="ee795e48-37f2-4355-83b9-176be9e669e7",statementB="acba0ee8-ba37-40dc-b21d-a7c57b8cab12";
  await main.query("INSERT INTO public.business_settlement_statements(id,kind,payee_id,period_start,period_end,snapshot,total_paise,created_by) VALUES ($1,'partner','vendor','2026-11-01','2026-12-01','[]',100,'maker'),($2,'partner','vendor','2026-12-01','2027-01-01','[]',100,'maker')",[statementA,statementB]);
  await main.query("INSERT INTO public.business_settlement_sources VALUES ($1,'legacy_payout','liability-1')",[statementA]);
  await assert.rejects(main.query("INSERT INTO public.business_settlement_sources VALUES ($1,'legacy_payout','liability-1')",[statementB]),{code:"23505"});
  await assert.rejects(main.query("UPDATE public.business_settlement_statements SET total_paise=200 WHERE id=$1",[statementA]),{code:"23514"});
  console.log("PASS one statement per liability source and immutable frozen totals");

  const require = createRequire(import.meta.url);
  const ts = require("typescript");
  const { sql } = require("drizzle-orm");
  const drizzle = require("drizzle-orm/node-postgres").drizzle;
  const conn = new pg.Pool({host:"127.0.0.1",port,user,password,database:fixtureDatabase});
  try {
    const db = drizzle(conn);
    const load = async (file, dependencies = {}) => {
      const js = ts.transpileModule(await readFile(file,"utf8"),{
        compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
      }).outputText;
      const value = {exports:{}};
      new Function("require","module","exports",js)(name=>dependencies[name] ?? require(name),value,value.exports);
      return value.exports;
    };
    process.env.NODE_ENV = "test";
    process.env.ROTIHAI_BUSINESS_ONBOARDING_ENABLED = "true";
    process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY = randomBytes(32).toString("base64");
    const { registerBusinessReadinessRoutes } = await load("server/businessReadiness.ts",{
      "@shared/db": {db,sql},
      "./adminAuth":{requireAdminOrManager:()=>()=>{}},
      "./partnerAuth":{requirePartner:()=>()=>{}},
      "@shared/onboardingFields":await load("shared/onboardingFields.ts"),
      "./onboardingPrivateData":await load("server/onboardingPrivateData.ts"),
      "./cache":{invalidateCache(){},invalidateCachePrefix(){}},
      "./websocket":{disconnectDeliveryClient(){}},
      "./partnerSelfOnboarding":{providerReviewer:"partner_phone_otp",riderProviderReviewer:"rider_phone_otp",selfOnboardingEnabled:()=>false,registerPartnerSelfOnboarding(){}},
      "./partnerCatalogDrafts":{registerPartnerCatalogDrafts(){}},
      "./onboardingNotifications":{applicantOnboardingTimeline: async()=>[]},
      "./services/customerOtp":{},
    });
    const routes = new Map();
    registerBusinessReadinessRoutes(Object.fromEntries(["post","put","get"].map(method=>[method,(url,...handlers)=>
      routes.set(method+" "+url,handlers.at(-1))])));
    const fixtureCase = "11eae311-8322-4baf-b78a-fbfefff51550";
    await main.query("INSERT INTO public.business_onboarding_cases(id,chef_id,requirements) VALUES($1,'new-chef',$2)",
      [fixtureCase,JSON.stringify(["legal_identity","bank_beneficiary","agreement"])]);
    await main.query(`INSERT INTO public.business_operations_permissions VALUES
      ('inviter','invite'),('scanner','scan'),('reviewer','review'),('reviewer','approve'),('approver','approve')`);
    const adminRoute = "/api/admin/business-operations/onboarding";
    const applicantRoute = "/api/business-operations/application";
    const invoke = async (method,url,{actor,token,body,requirement,evidenceId}={}) => {
      const res={code:200,set(){return this;},status(value){this.code=value;return this;},json(value){this.body=value;return this;}};
      await routes.get(method+" "+url)({params:{id:fixtureCase,requirement,evidenceId},query:{},body,
        admin:actor?{adminId:actor}:undefined,get:name=>name==="Authorization"&&token?"Bearer "+token:undefined},res);
      return res;
    };
    let response = await invoke("post",adminRoute+"/agreements",{actor:"approver",body:{
      kind:"partner",version:1,terms:"Synthetic Partner terms for the isolated onboarding fixture only.",
      effectiveFrom:"2026-01-01T00:00:00Z",
    }});
    assert.equal(response.code,201,JSON.stringify(response.body));
    response = await invoke("post",adminRoute+"/:id/invite",{actor:"inviter"});
    assert.equal(response.code,201);
    const {token} = response.body;
    const mockEvidence = {mediaType:"application/pdf",content:Buffer.from("%PDF-fixture-document").toString("base64")};
    const bank = {beneficiary:"Synthetic Partner",account:"1234567890",ifsc:"TEST0000001"};
    for (const [requirement,data] of [["legal_identity",{legalName:"Synthetic Partner"}],["bank_beneficiary",bank]]) {
      const saved = await invoke("put",applicantRoute+"/steps/:requirement",{token,requirement,body:{data,consent:true,evidence:mockEvidence}});
      assert.equal(saved.code,200,JSON.stringify(saved.body));
      assert.equal(saved.body.status,"quarantined");
    }
    const {agreement} = (await invoke("get",applicantRoute,{token})).body;
    assert.equal((await invoke("post",applicantRoute+"/agreement",{token,body:{id:agreement.id,digest:agreement.content_digest,accepted:true}})).code,200);
    assert.equal((await invoke("post",applicantRoute+"/submit",{token})).code,200);
    await main.query("UPDATE public.business_onboarding_cases SET state='under_review' WHERE id=$1",[fixtureCase]);
    const review = (requirement,body={}) => invoke("post",adminRoute+"/:id/review",{actor:"reviewer",body:{
      requirement,revision:1,outcome:"verified",provenance:requirement==="bank_beneficiary"?"bank_statement":"official_record",
      referenceDigest:hash,...body,
    }});
    assert.equal((await review("legal_identity")).code,409);
    for (const row of (await main.query("SELECT id FROM public.business_onboarding_evidence WHERE case_id=$1",[fixtureCase])).rows) {
      assert.equal((await invoke("post",adminRoute+"/:id/evidence/:evidenceId/decision",{
        actor:"scanner",evidenceId:row.id,body:{state:"clean",scanReferenceDigest:hash},
      })).code,200);
    }
    assert.equal((await review("bank_beneficiary",{bankMatch:{...bank,account:"1234567891"}})).code,409);
    assert.equal((await review("bank_beneficiary",{bankMatch:bank})).code,200);
    assert.equal((await review("legal_identity")).code,200);
    const activate = (actor,action) => invoke("post",adminRoute+"/:id/activation",{actor,body:{action,referenceDigest:hash}});
    assert.equal((await activate("reviewer","approve")).code,409);
    assert.equal((await activate("approver","approve")).code,200);
    assert.equal((await activate("approver","activate")).code,200);
    assert.equal((await main.query("SELECT is_active FROM public.chefs WHERE id='new-chef'")).rows[0].is_active,true);

    assert.equal((await invoke("post",adminRoute+"/agreements",{actor:"approver",body:{
      kind:"partner",version:2,terms:"Second synthetic Partner agreement version for the disposable fixture.",
      effectiveFrom:"2026-01-02T00:00:00Z",
    }})).code,201);
    const changed = (await invoke("get",applicantRoute,{token})).body;
    assert.equal(changed.agreement.version,2);
    assert.equal(changed.steps.find(step=>step.requirement==="agreement").status,"missing");
    console.log("PASS real onboarding transactions: invite, quarantine, bank mismatch, independent approval and versioned acceptance");
    process.env.ROTIHAI_BUSINESS_FINANCE_ENABLED="true";
    process.env.ROTIHAI_BUSINESS_INVOICE_ISSUE_ENABLED="true";
    const adminAuth={requireAdminOrManager:()=>()=>{}};
    const dbDependency={"@shared/db":{db,sql,orders:{}},"./adminAuth":adminAuth};
    const access=await load("server/businessFinanceAccess.ts",dbDependency);
    const gstCalculation=await load("server/businessGstCalculation.ts");
    const registry=await load("server/businessGstRegistry.ts",{...dbDependency,"./businessFinanceAccess":access,"./businessGstCalculation":gstCalculation});
    const model=await load("server/businessInvoiceModel.ts",{"./businessGstCalculation":gstCalculation});
    const renderer=await load("server/businessInvoicePdf.ts");
    const tagged=await load("server/businessTaggedInvoicePdf.ts",{"./businessInvoicePdf":renderer});
    const invoiceRoutes=await load("server/businessInvoiceRoutes.ts",{...dbDependency,
      "@shared/billing":{}, "./userAuth":{}, "./partnerAuth":{requirePartner:()=>()=>{}},
      "@shared/checkoutTaxSchema":await load("shared/checkoutTaxSchema.ts"),
      "./services/orderGateway":{},"./services/sharedDevOtp":await load("server/services/sharedDevOtp.ts"),
      "./businessGstRegistry":registry,
      "./businessFinanceAccess":access,"./businessInvoiceModel":model,"./businessInvoicePdf":renderer,"./businessTaggedInvoicePdf":tagged});
    const settlementRoutes=await load("server/businessSettlementRoutes.ts",{...dbDependency,
      "@shared/hybridDeliveryExecution":{},"./businessFinanceAccess":access});
    const router=Object.fromEntries(["post","get"].map(method=>[method,(url,...handlers)=>routes.set(method+" "+url,handlers.at(-1))]));
    invoiceRoutes.registerBusinessInvoiceRoutes(router);
    settlementRoutes.registerBusinessSettlementRoutes(router);
    await main.query("INSERT INTO public.business_finance_permissions VALUES ('invoice-maker','invoice_issue'),('invoice-checker','invoice_issue'),('run-maker','settlement_prepare')");
    const day=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
    const currentYear=model.invoiceFinancialYear(day);
    await main.query("INSERT INTO public.business_invoice_series_authorizations VALUES($1,$2,'TEST','synthetic')",[issuer,currentYear]);
    const source="dd69d34a-4439-4f1c-b1a7-b194db9cac5f";
    await main.query("INSERT INTO public.orders(id,chef_id,status) VALUES ('fixture-route-order','legacy-chef','delivered')");
    const snapshot={issuer:{name:"Fixture issuer",address:"Verified test address",gstin:issuer},recipient:{name:"Fixture buyer",address:"Test address"},lines:[],irnRequired:false,supplyDay:day,placeOfSupply:"27"};
    await main.query("INSERT INTO public.business_invoices(id,order_id,kind,source_key,issuer_gstin,snapshot,prepared_by) VALUES($1,'fixture-route-order','customer','fixture-route-issuance',$2,$3,'invoice-maker')",[source,issuer,JSON.stringify(snapshot)]);
    const financeCall=async(method,url,actor,body,params={})=>{
      const res={code:200,set(){return this;},status(code){this.code=code;return this;},json(value){this.body=value;return this;}};
      await routes.get(method+" "+url)({admin:{adminId:actor},body,params},res);
      return res;
    };
    const issue="/api/admin/business-finance/invoices/:id/issue";
    assert.equal((await financeCall("post",issue,"no-grant",{series:"TEST"},{id:source})).code,403);
    assert.equal((await financeCall("post",issue,"invoice-maker",{series:"TEST"},{id:source})).code,403);
    const approvedIssue=await financeCall("post",issue,"invoice-checker",{series:"TEST"},{id:source});
    assert.equal(approvedIssue.code,200,JSON.stringify(approvedIssue.body));
    assert.match(approvedIssue.body.number,/^TEST\/\d{2}\/000001$/);
    assert.equal((await financeCall("post",issue,"invoice-checker",{series:"TEST"},{id:source})).body.replayed,true);
    await main.query("INSERT INTO public.business_settlement_events(statement_id,revision,state,actor_id,reference) VALUES ($1,1,'frozen','maker','fixture'),($1,2,'approved','checker','fixture'),($2,1,'frozen','maker','fixture')",[statementA,statementB]);
    const payout="/api/admin/business-finance/payout-runs";
    assert.equal((await financeCall("post",payout,"run-maker",{reference:"run-test-1",statementIds:[statementA,statementB]})).code,409);
    assert.equal((await financeCall("post",payout,"run-maker",{reference:"run-test-1",statementIds:[statementA]})).code,201);
    assert.equal((await financeCall("post",payout,"run-maker",{reference:"run-test-1",statementIds:[statementA]})).body.replayed,true);
    assert.equal((await financeCall("post",payout,"run-maker",{reference:"run-test-2",statementIds:[statementA]})).code,409);
    console.log("PASS Finance endpoints with real PostgreSQL: named issue permission, independent maker, replay, approved payout run and unique membership");

  } finally { await conn.end(); }

  }

  if (process.argv.includes("--combined") || agreementLifecycle || gstBilling || assistedIntake) {
    const schema = spawnSync(process.execPath, ["node_modules/drizzle-kit/bin.cjs", "export", "--dialect", "postgresql",
      "--schema", "./shared/schema.ts"], { encoding: "utf8", timeout: 90000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
    assert.equal(schema.status, 0, schema.error?.message || schema.stderr || "Schema export failed");
    await main.query("CREATE DATABASE rotihai_ops_combined");
    const combined = await connect(port, "rotihai_ops_combined");
    await combined.query(schema.stdout);
    const groups = {
      "hybrid-delivery": ["00_CURRENT_SCHEMA_INSPECTION.sql","01_PRE_MIGRATION_CHECKS.sql","02_ALL_HYBRID_DELIVERY_SCHEMA_CHANGES.sql",
        "03_REQUIRED_SEED_DATA.sql","04_DATA_BACKFILL.sql","05_POST_MIGRATION_VALIDATION.sql"],
      "business-operations": ["00_PREFLIGHT.sql","01_SECURITY_AND_PRIVACY_SCHEMA.sql","02_PARTNER_ONBOARDING.sql",
        "03_RIDER_ONBOARDING.sql","04_BACKFILL_AND_LEGACY_TRANSITION.sql","05_REQUIRED_SEEDS.sql","06_POSTFLIGHT.sql",
        "08_FINANCE_AND_GST.sql","09_INVOICES.sql","10_SETTLEMENT_STATEMENTS.sql","11_FINANCE_POSTFLIGHT.sql","12_SETTLEMENT_CONTROLS.sql","13_ONBOARDING_RETENTION.sql","14_INVOICE_ARTIFACTS.sql","15_GAP_CLOSURE_POSTFLIGHT.sql"],
    };
    for (const [directory, files] of Object.entries(groups)) {
      for (const name of files) {
        const migration = "database/manual-migrations/" + directory + "/" + name;
        try { await combined.query(await readFile(migration, "utf8")); }
        catch (error) { throw new Error("Combined rehearsal failed in " + migration + ": " + error.message + " " + (error.detail ?? ""), {cause:error}); }
      }
    }
    await combined.query(await readFile("database/manual-migrations/hybrid-delivery/09_HYBRID_PARTNER_CONSENT_AND_READINESS.sql", "utf8"));
    await combined.query(await readFile("database/manual-migrations/business-operations/17_ONBOARDING_NOTIFICATIONS.sql", "utf8"));
    console.log("PASS combined Hybrid and Business Operations manual migration order, including Hotel agreement readiness");
    if (process.argv.includes("--admin-setup")) {
      const { verifyAdminSetup }=await import("./business-operations-admin-setup.mjs");
      await verifyAdminSetup({port,user,password,main,combined,connect,regenerate:process.argv.includes("--regenerate-admin-schema")});
    }
    if (gstBilling) {
      for (const migration of ["20261123_offer_redemptions.sql","20261124_01_chef_preparation.sql"]) {
        await combined.query(await readFile("migrations/"+migration,"utf8"));
      }
      await combined.query(await readFile(dir+"22_GST_OFFICIAL_SOURCE_CHECKS.sql","utf8"));
      await combined.query(await readFile(dir+"26_FINANCE_WORKSPACE.sql","utf8"));
      const check=await combined.query(await readFile(dir+"27_VERIFY_FINANCE_WORKSPACE.sql","utf8"));
      assert.deepEqual(check.rows[0],{protected_tables:"3",enabled_triggers:"4",conflicts:"0"});
      console.log("PASS Finance workspace migration");
      if(automaticGst)await combined.query("CREATE TABLE business_company_tax_profiles(revision integer PRIMARY KEY,actor_id text NOT NULL,sealed jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now())");
      const loginPassword=randomBytes(24).toString("base64url");
      await liveBrowser(port,"rotihai_ops_combined",await bcrypt.hash(loginPassword,10),loginPassword,true,combined);
    } else if (agreementLifecycle) {
      for (const name of ["18_ONBOARDING_AGREEMENT_WORKFLOW.sql", "19_ONBOARDING_AGREEMENT_SCHEDULE.sql", "21_ONBOARDING_AGREEMENT_LIFECYCLE.sql"]) {
        await combined.query(await readFile(dir + name, "utf8"));
      }
      await combined.query(await readFile("database/manual-migrations/admin-setup/04_ADMIN_RBAC.sql", "utf8"));
      if (approvalJourney) {
        await combined.query(await readFile(dir + "20_LOCAL_QA_ONBOARDING.sql", "utf8"));
        await combined.query(await readFile("migrations/20261123_offer_redemptions.sql", "utf8"));
      }
      const loginPassword = randomBytes(24).toString("base64url");
      await liveBrowser(port, "rotihai_ops_combined", await bcrypt.hash(loginPassword, 10), loginPassword, true, combined);
    } else if (process.argv.includes("--http")) {
      const loginPassword=randomBytes(24).toString("base64url");
      const passwordHash=await bcrypt.hash(loginPassword, 10);
      if (assistedIntake || process.argv.includes("--self-onboarding") || process.argv.includes("--rider-onboarding") || process.argv.includes("--shared-dev-otp")) {
        await combined.query(await readFile("migrations/20261123_offer_redemptions.sql", "utf8"));
        if (process.argv.includes("--phone-pilot")) {
          await combined.query(await readFile("migrations/20261124_01_chef_preparation.sql", "utf8"));
        }
        await liveBrowser(port,"rotihai_ops_combined",passwordHash,loginPassword,true,combined);
      } else if (process.argv.includes("--global-pricing")) {
        for (const file of ["20261123_offer_redemptions.sql", "20261124_01_chef_preparation.sql"]) {
          await combined.query(await readFile("migrations/" + file, "utf8"));
        }
        await liveBrowser(port,"rotihai_ops_combined",passwordHash,loginPassword,true,combined);
      } else {
        await main.query("CREATE DATABASE rotihai_ops_missing");
        const missing=await connect(port,"rotihai_ops_missing");
        await missing.query(schema.stdout);
        await liveBrowser(port,"rotihai_ops_missing",passwordHash,loginPassword,false,missing);
        await liveBrowser(port,"rotihai_ops_combined",passwordHash,loginPassword,true,combined);
        assert.equal((await combined.query("SELECT count(*)::int AS n FROM business_onboarding_cases WHERE rider_id='fixture-rider'")).rows[0].n,1);
        await liveBrowser(port,"rotihai_ops_combined",passwordHash,loginPassword,true,combined,true);
      }
    }
  }

} finally {
  for (const client of clients) await client.end().catch(() => {});
  if (started) {
    try { run("pg_ctl", ["-D", data, "-w", "stop", "-m", "fast"]); }
    catch (error) { cleanup = false; console.error(error.message, "Fixture directory:", root); process.exitCode = 1; }
  }
  if (cleanup) {
    const resolved = await realpath(root);
    assert.equal(path.dirname(resolved).toLowerCase(), temp.toLowerCase(), "The fixture must be a direct child of the temporary directory.");
    assert.ok(path.basename(resolved).startsWith("rotihai-ops-pg-"), "Only this test's generated PostgreSQL directory may be removed.");
    await rm(resolved,{recursive:true,maxRetries:12,retryDelay:150});
  }
}
