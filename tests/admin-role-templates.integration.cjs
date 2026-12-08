const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID, createHash } = require("node:crypto");
const { Client } = require("pg");
const express = require("express");

// Opt in with a disposable loopback cluster. Every run creates its own empty database.
test("role edits enforce independent agreement approval across a live login and revocation", {
  skip: !process.env.RBAC_TEST_PG_PORT,
}, async t => {
  const port = Number(process.env.RBAC_TEST_PG_PORT);
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  const database = "rbac_test_" + randomUUID().replaceAll("-", "");
  const cluster = new Client({ host:"127.0.0.1", port, user:"fixture", database:"postgres" });
  await cluster.connect();
  let pool, server;
  await cluster.query("CREATE DATABASE " + database);
  t.after(async () => {
    try {
      if (server) await new Promise(resolve => server.close(resolve));
      if (pool) await pool.end();
      await cluster.query("DROP DATABASE " + database + " WITH (FORCE)");
    } finally { await cluster.end(); }
  });
  Object.assign(process.env, {
    DATABASE_URL:"postgres://fixture@127.0.0.1:" + port + "/" + database,
    NODE_ENV:"test", JWT_SECRET:randomUUID(), ROTIHAI_BUSINESS_ONBOARDING_ENABLED:"true",
    ROTIHAI_ONBOARDING_EVIDENCE_KEY:Buffer.alloc(32).toString("base64"), ROTIHAI_ONBOARDING_EMAIL_ENABLED:"false",
  });
  const unregister = require("tsx/esm/api").register();
  t.after(unregister);
  ({ pool } = await import("../shared/db.ts"));
  const { hashPassword } = await import("../server/adminAuth.ts");
  const { registerAdminRoutes } = await import("../server/adminRoutes.ts");
  const sqlFile = path => readFileSync("database/manual-migrations/" + path, "utf8");
  const setup = name => pool.query(sqlFile("admin-setup/" + name));
  const baseSchema = sqlFile("admin-setup/BASE_SCHEMA.sql");
  await pool.query(baseSchema.match(/CREATE TYPE "public"."admin_role"[^;]+;/)[0]);
  await pool.query(baseSchema.match(/CREATE TABLE "admin_users"[\s\S]*?\);/)[0]);
  const password = randomUUID();
  const hash = await hashPassword(password);
  await pool.query("INSERT INTO admin_users(id,username,email,password_hash,role) VALUES ('owner','owner','owner@example.invalid',$1,'super_admin'),('checker','checker','checker@example.invalid',$1,'viewer')",[hash]);
  await setup("04_ADMIN_RBAC.sql");
  await setup("07_ADMIN_ROLE_TEMPLATES.sql");
  await pool.query(sqlFile("business-operations/02_PARTNER_ONBOARDING.sql")
    .match(/CREATE TABLE public\.business_onboarding_agreement_versions[\s\S]*?\);/)[0]);
  await pool.query(sqlFile("business-operations/18_ONBOARDING_AGREEMENT_WORKFLOW.sql"));
  const app = express();
  app.use(express.json());
  registerAdminRoutes(app);
  server = app.listen(0,"127.0.0.1");
  await new Promise(resolve => server.once("listening",resolve));
  async function request(path,method,body,token,status=200) {
    const res = await fetch("http://127.0.0.1:" + server.address().port + "/api/admin/" + path,{
      method, headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
      body:body===undefined?undefined:JSON.stringify(body),
    });
    const data = await res.json();
    assert.equal(res.status,status,path+" "+JSON.stringify(data));
    return data;
  }
  const login = async username => (await request("auth/login","POST",{username,password})).accessToken;
  const owner = await login("owner");
  const directory = () => request("access","GET",undefined,owner);
  const roles = (await directory()).roles;
  assert.equal(roles.filter(r=>r.system).length,12);
  const narrow = roles.find(r=>r.name==="Agreement Approver");
  assert.deepEqual(narrow.permissions.slice().sort(),["agreements.approve","agreements.view"]);
  assert.equal(narrow.assigned,0);
  const defaultRole = roles.find(r=>r.id==="admin");
  const legacyPermissions = ["dashboard.view", "reports.view", "payments.view", "orders.view", "partners.view",
    "customers.view", "riders.view", "delivery.view", "notifications.view", "onboarding.view",
    "agreements.view", "analytics.view", "orders.manage", "subscriptions.manage", "subscriptions.view",
    "catalog.create", "catalog.view", "catalog.edit", "marketing.edit", "marketing.view"];
  for (const key of ["onboarding.review", "onboarding.approve", "agreements.prepare", "agreements.approve", "agreements.publish"]) {
    assert.ok(defaultRole.permissions.includes(key));
  }
  await pool.query("UPDATE admin_access_roles SET description=$1, permissions=$2 WHERE id='admin'",
    ["Daily platform administration and operational oversight.", legacyPermissions]);
  await setup("08_ADMIN_ONBOARDING_DEFAULTS.sql");
  await setup("08_ADMIN_ONBOARDING_DEFAULTS.sql");
  const role = (await directory()).roles.find(r=>r.id==="admin");
  assert.equal(role.revision, defaultRole.revision+1);
  assert.deepEqual(role.permissions, defaultRole.permissions);
  const reason = "Fixture review of Rider terms";
  const change = (permissions,revision,token=owner,status=200) => request("access/roles/admin","PATCH",{
    name:role.name,description:role.description,permissions,revision,active:true,assigned:1,reason,confirmed:true,
  },token,status);
  await request("admins/checker","PATCH",{roles:["admin"],revision:0,reason,confirmed:true},owner);
  const reduced = role.permissions.filter(key=>key!=="agreements.approve");
  const expanded = role.permissions;
  const preview = await request("access/roles/admin/preview","POST",{permissions:reduced,revision:role.revision,active:true},owner);
  assert.equal(preview.affected,1);
  await change(reduced,role.revision);
  await change(expanded,role.revision,owner,409);
  await setup("07_ADMIN_ROLE_TEMPLATES.sql");
  await setup("08_ADMIN_ONBOARDING_DEFAULTS.sql");
  const checker = await login("checker");
  await change(expanded,role.revision+1,checker,403);
  const terms = "Fixture Rider agreement terms for independent review only.";
  const digest = createHash("sha256").update(terms).digest("hex");
  async function draft(author) {
    const id=randomUUID();
    await pool.query("INSERT INTO business_onboarding_agreement_drafts(id,kind,terms,content_digest,effective_from,created_by) VALUES ($1,'rider',$2,$3,now()+interval '1 day',$4)",[id,terms,digest,author]);
    await pool.query("UPDATE business_onboarding_agreement_drafts SET submitted_at=now(),revision=2 WHERE id=$1",[id]);
    return id;
  }
  const approve = (id,status) => request("business-operations/agreements/drafts/"+id+"/approve","POST",{revision:2,digest,reviewed:true,reference:"fixture review"},checker,status);
  await approve(await draft("owner"),403);
  await change(expanded,role.revision+1);
  const own = await draft("checker");
  assert.match((await approve(own,403)).message,/different authorized Admin/);
  await approve(await draft("owner"),200);
  await change(reduced,role.revision+2);
  const pending = await draft("owner");
  await approve(pending,403);
  const audit = await request("access/audit?target=admin","GET",undefined,owner);
  assert.equal(audit.items.length,4);
  assert.ok(audit.items.at(-1).after_state.permissions.includes("onboarding.approve"));
  assert.equal(audit.items[0].actor_name,"owner");
  assert.ok(audit.items[0].created_at);
  assert.equal(audit.items[0].reason,reason);
  assert.ok(audit.items[0].before_state.permissions.includes("agreements.approve"));
  assert.ok(!audit.items[0].after_state.permissions.includes("agreements.approve"));
  await request("admins/checker","PATCH",{roles:[narrow.id],revision:1,reason,confirmed:true},owner);
  const reassigned=await login("checker");
  const workflow=await request("business-operations/agreements/workflow?kind=rider","GET",undefined,reassigned);
  assert.equal(workflow.canApprove,true);
  assert.equal(workflow.canPublish,false);
  assert.equal(workflow.canPrepare,false);
  assert.equal((await directory()).roles.find(r=>r.id==="compliance-officer").permissions.includes("agreements.approve"),false);
  const ownProtected={name:"Super Admin",description:"Protected fixture",revision:0,active:true,
    permissions:[],reason,confirmed:true};
  await request("access/roles/super-admin","PATCH",ownProtected,owner,403);
  await request("admins/owner","PATCH",{roles:[],revision:0,reason,confirmed:true},owner,403);
  // A failed audit write must also roll back the role edit.
  await pool.query("ALTER TABLE admin_access_events ADD CHECK (reason <> 'rollback fixture')");
  await request("access/roles/admin","PATCH",{name:role.name,description:role.description,permissions:expanded,
    revision:role.revision+3,active:true,assigned:0,reason:"rollback fixture",confirmed:true},owner,409);
  const restored=(await directory()).roles.find(r=>r.id==="admin");
  assert.equal(restored.revision,role.revision+3);
  assert.deepEqual(restored.permissions,reduced.slice().sort());

  // The role editor clones through the same create API as a new custom role.
  const copy = {name:"Fixture approval role",description:narrow.description,
    permissions:narrow.permissions,reason,confirmed:true};
  const cloned = await request("access/roles","POST",copy,owner,201);
  const editUrl = "access/roles/"+cloned.id;
  const disable = {...copy,revision:1,active:false,assigned:0,affected:0};
  const edits = await Promise.all([1,2].map(async () => {
    const res=await fetch("http://127.0.0.1:"+server.address().port+"/api/admin/"+editUrl,{
      method:"PATCH",headers:{"Content-Type":"application/json",Authorization:"Bearer "+owner},
      body:JSON.stringify(disable),
    });
    return res.status;
  }));
  assert.deepEqual(edits.sort(),[200,409]);
  await setup("07_ADMIN_ROLE_TEMPLATES.sql");
  const inactive=(await directory()).roles.find(r=>r.id===cloned.id);
  assert.equal(inactive.active,false);
  assert.equal(inactive.revision,2);
});
