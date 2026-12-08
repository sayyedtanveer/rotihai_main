import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import bcrypt from "bcryptjs";

const folder="database/manual-migrations/admin-setup/";
const inventory=`SELECT c.relname AS table_name,a.attname AS column_name,replace(format_type(a.atttypid,a.atttypmod),'public.','') AS column_type
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
  WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY c.relname,a.attnum`;

async function verifyExistingUpgrade(main,connect) {
  const target="rotihai_ops_existing";
  await main.query("CREATE DATABASE rotihai_ops_existing");
  const db=await connect(target);
  await db.query(await readFile(folder+"BASE_SCHEMA.sql","utf8"));
  await db.query("ALTER TABLE public.admin_users ALTER COLUMN id TYPE text;" +
    "ALTER TABLE public.orders ALTER COLUMN id TYPE text;" +
    "ALTER TABLE public.delivery_personnel ALTER COLUMN id TYPE text;" +
    "ALTER TABLE public.sessions RENAME COLUMN sid TO legacy_sid;" +
    "ALTER TABLE public.sessions RENAME COLUMN sess TO legacy_sess;" +
    "ALTER TABLE public.sessions RENAME COLUMN expire TO legacy_expire;");
  await db.query("INSERT INTO public.chefs(id,name,description,image,rating,review_count,category_id,is_active)" +
    " VALUES('existing-chef','Fixture','Existing Chef','','4.9',0,'fixture',true);" +
    "INSERT INTO public.delivery_personnel(id,name,phone,password_hash,is_active)" +
    " VALUES('existing-rider','Fixture Rider','0000000010','fixture-only',true);");
  const upgrade=(await readFile(folder+"03_INSTALL_BUSINESS_OPERATIONS_ON_EXISTING.sql","utf8"))
    .replace("'REPLACE_WITH_DATABASE_NAME'","'"+target+"'");
  await assert.rejects(db.query(upgrade),/Required base or Hybrid tables are missing/);
  await db.query("ROLLBACK");
  const hybrid="database/manual-migrations/hybrid-delivery/";
  for (const file of ["01_PRE_MIGRATION_CHECKS.sql","02_ALL_HYBRID_DELIVERY_SCHEMA_CHANGES.sql","05_POST_MIGRATION_VALIDATION.sql"]) {
    await db.query(await readFile(hybrid+file,"utf8"));
  }
  await db.query(upgrade);
  await assert.rejects(db.query(upgrade),/partially or fully installed/);
  await db.query("ROLLBACK");
  const records=(await db.query("SELECT is_active,onboarding_required FROM public.chefs WHERE id='existing-chef'" +
    " UNION ALL SELECT is_active,onboarding_required FROM public.delivery_personnel WHERE id='existing-rider'")).rows;
  assert.deepEqual(records,[{is_active:true,onboarding_required:false},{is_active:true,onboarding_required:false}]);
  const result=(await db.query("SELECT to_regclass('public.business_invoices')::text AS invoices," +
    " (SELECT count(*)::int FROM pg_attribute WHERE attrelid='public.sessions'::regclass AND attname LIKE 'legacy_%') AS sessions")).rows[0];
  assert.deepEqual(result,{invoices:"business_invoices",sessions:3});
  console.log("PASS existing Hybrid schema upgrade with legacy text IDs and legacy sessions preserved");
}

export async function verifyAdminSetup({port,user,password,main,combined,connect,regenerate}) {
  if(regenerate){
    await combined.query("SET search_path=public,pg_catalog");
    for(const file of ["20261124_01_chef_preparation.sql","20261124_02_chef_push.sql"]){
      await combined.query(await readFile("migrations/"+file,"utf8"));
    }
    await combined.query("SET search_path=pg_catalog,public");
    const {rows}=await combined.query(inventory);
    const contract="[\n"+rows.map(row=>JSON.stringify([row.table_name,row.column_name,row.column_type])).join(",\n")+"\n]";
    const query=[
      "-- Generated from the rehearsed base and ordered manual schema on disposable PostgreSQL.",
      "-- Plain PostgreSQL, read-only. A schema_ok row means the expected tables and columns match.",
      "WITH expected AS (",
      "  SELECT entry->>0 AS table_name,entry->>1 AS column_name,entry->>2 AS column_type",
      "  FROM jsonb_array_elements($schema$"+contract+"$schema$::jsonb) AS e(entry)",
      "), actual_tables AS (",
      "  SELECT c.oid,c.relname::text AS table_name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace",
      "  WHERE n.nspname='public' AND c.relkind IN ('r','p')",
      "), differences AS (",
      "  SELECT DISTINCT 'missing_table' AS issue,e.table_name,NULL::text AS column_name,NULL::text AS expected_type,NULL::text AS actual_type",
      "  FROM expected e LEFT JOIN actual_tables t USING(table_name) WHERE t.oid IS NULL",
      "  UNION ALL",
      "  SELECT CASE WHEN a.attnum IS NULL THEN 'missing_column' ELSE 'type_difference' END,",
      "    e.table_name,e.column_name,e.column_type,replace(format_type(a.atttypid,a.atttypmod),'public.','')",
      "  FROM expected e JOIN actual_tables t USING(table_name)",
      "  LEFT JOIN pg_attribute a ON a.attrelid=t.oid AND a.attname=e.column_name AND a.attnum>0 AND NOT a.attisdropped",
      "  WHERE a.attnum IS NULL OR replace(format_type(a.atttypid,a.atttypmod),'public.','')<>e.column_type",
      ")",
      "SELECT current_database() AS database_name, issue,table_name,column_name,expected_type,actual_type",
      "FROM differences",
      "UNION ALL",
      "SELECT current_database(),'schema_ok',NULL,NULL,NULL,NULL WHERE NOT EXISTS (SELECT 1 FROM differences)",
      "ORDER BY issue,table_name,column_name;",
      "",
    ].join("\n");
    await writeFile(folder+"00_CHECK_TARGET.sql",query);
  }
  const target="rotihai_ops_admin_setup";
  await main.query("CREATE DATABASE rotihai_ops_admin_setup");
  const fresh=await connect(port,target);
  const [audit,installer,seedTemplate]=await Promise.all([
    "00_CHECK_TARGET.sql","01_INSTALL_EMPTY_DATABASE.sql","02_PROVISION_SUPER_ADMIN.sql",
  ].map(file=>readFile(folder+file,"utf8")));
  for(const script of [audit,installer,seedTemplate]) assert.doesNotMatch(script,/^\s*\\[a-z]/m);
  async function rejects(sql, message){
    await assert.rejects(fresh.query(sql),message);
    await fresh.query("ROLLBACK");
  }
  const {rows:before}=await fresh.query(audit);
  assert.ok(before.some(row=>row.issue==="missing_table"&&row.table_name==="admin_users"));
  await rejects(installer.replace("'REPLACE_WITH_DATABASE_NAME'","'wrong_fixture'"),/Set the exact database name/);
  const install=installer.replace("'REPLACE_WITH_DATABASE_NAME'", "'"+target+"'");
  await fresh.query(install);
  await rejects(install,/public schema is in use/);
  const {rows:after}=await fresh.query(audit);
  assert.equal(after.length,1,JSON.stringify(after));
  assert.equal(after[0].issue,"schema_ok");
  await fresh.query("ALTER TABLE public.admin_users RENAME COLUMN phone TO fixture_removed_column");
  const {rows:missing}=await fresh.query(audit);
  assert.ok(missing.some(row=>row.issue==="missing_column"&&row.table_name==="admin_users"&&row.column_name==="phone"));
  await fresh.query("ALTER TABLE public.admin_users RENAME COLUMN fixture_removed_column TO phone");
  const loginPassword=randomBytes(24).toString("base64url");
  const username="rotihai-test-super";
  const rbac=await readFile(folder+"04_ADMIN_RBAC.sql","utf8");
  await fresh.query(rbac);
  await fresh.query(rbac);
  const seed=seedTemplate.replace("'REPLACE_WITH_DATABASE_NAME'","'"+target+"'")
    .replace("expected_server_port constant integer := 0","expected_server_port constant integer := "+port)
    .replace("REPLACE_WITH_VERIFIED_OPERATOR_REFERENCE","isolated-admin-rbac-fixture")
    .replace("REPLACE_WITH_VERIFIED_USERNAME",username)
    .replace("REPLACE_WITH_VERIFIED_EMAIL","fixture@example.test");
  await rejects(seed.replace("REPLACE_WITH_BCRYPT_HASH","plain_fixture_password"),/Paste the bcrypt hash/);
  const seedSql=seed.replace("REPLACE_WITH_BCRYPT_HASH",()=>bcrypt.hashSync(loginPassword,12));
  const issued=await fresh.query(seedSql);
  const confirmation=issued.find(result=>result.command==="SELECT").rows[0];
  assert.equal(confirmation.role,"super_admin");
  assert.equal(Object.hasOwn(confirmation,"password_hash"),false);
  await fresh.query(seedSql);
  assert.equal((await fresh.query("SELECT count(*)::int AS total FROM public.admin_access_events WHERE action='bootstrap'")).rows[0].total,1);
  await rejects("UPDATE public.admin_users SET access_disabled_at=now() WHERE role='super_admin'",/protected/);
  await rejects("DELETE FROM public.admin_users WHERE role='super_admin'",/protected/);
  await rejects("DELETE FROM public.admin_access_events",/history is retained/);
  const {rows}=await fresh.query("SELECT username,email,role,password_hash FROM public.admin_users");
  assert.equal(rows.length,1);
  assert.equal(rows[0].username,username);
  assert.equal(rows[0].role,"super_admin");
  assert.equal(await bcrypt.compare(loginPassword,rows[0].password_hash),true);
  const isolatedEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(path|pathext|systemroot|windir|temp|tmp|comspec)$/i.test(key)));
  const api=spawn(process.execPath,["--import","tsx","tests/business-operations-http.ts"],{
    stdio:["ignore","ignore","inherit","ipc"],windowsHide:true,
    env:{...isolatedEnv,NODE_ENV:"test",JWT_SECRET:randomBytes(40).toString("hex"),
      DATABASE_URL:"postgres://"+user+":"+password+"@127.0.0.1:"+port+"/"+target},
  });
  const end=once(api,"exit");
  try{
    const origin=await Promise.race([
      once(api,"message").then(([message])=>message.origin),
      end.then(([code])=>{throw Error("Isolated login API exited "+code);}),
      setTimeout(30000,null,{ref:false}).then(()=>{throw Error("Isolated login API timed out");}),
    ]);
    const login=await fetch(origin+"/api/admin/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({username:username,password:loginPassword}),signal:AbortSignal.timeout(10000)});
    assert.equal(login.status,200);
    const { accessToken }=await login.json();
    const session=await fetch(origin+"/api/admin/auth/session",{headers:{Authorization:"Bearer "+accessToken},signal:AbortSignal.timeout(10000)});
    assert.equal(session.status,200);
    assert.equal((await session.json()).role,"super_admin");
    const management=await fetch(origin+"/api/admin/admins",{headers:{Authorization:"Bearer "+accessToken},signal:AbortSignal.timeout(10000)});
    assert.equal(management.status,200);
    const headers={Authorization:"Bearer "+accessToken,"Content-Type":"application/json"};
    const catalog=await fetch(origin+"/api/admin/access",{headers});
    assert.equal(catalog.status,200);
    assert.equal((await catalog.json()).roles.length,12);
    const request=(path,method,body,authorization=headers)=>fetch(origin+path,{
      method,headers:authorization,body:JSON.stringify(body),signal:AbortSignal.timeout(10000),
    });
    const role=await request("/api/admin/access/roles","POST",{
      name:"Fixture catalog reader",description:"Read catalog in an isolated database",
      permissions:["catalog.view"],reason:"Isolated RBAC regression",confirmed:true,
    });
    assert.equal(role.status,201);
    const roleId=(await role.json()).id;
    const managedPassword=randomBytes(24).toString("base64url");
    const managed=await request("/api/admin/admins","POST",{
      username:"catalog-fixture",email:"catalog@example.test",password:managedPassword,
      roles:[roleId,"auditor"],reason:"Isolated RBAC regression",
    });
    assert.equal(managed.status,201);
    const managedId=(await managed.json()).id;
    const managedLogin=await request("/api/admin/auth/login","POST",{
      username:"catalog-fixture",password:managedPassword,
    },{"Content-Type":"application/json"});
    assert.equal(managedLogin.status,200);
    const managedToken=(await managedLogin.json()).accessToken;
    const actorHeaders={Authorization:"Bearer "+managedToken};
    assert.equal((await fetch(origin+"/api/admin/products",{headers:actorHeaders})).status,200);
    assert.equal((await fetch(origin+"/api/admin/admins",{headers:actorHeaders})).status,403);
    assert.equal((await fetch(origin+"/api/admin/access/audit",{headers:actorHeaders})).status,200);
    const assignment={revision:0,roles:[roleId],confirmed:true,reason:"Concurrent access regression"};
    const outcomes=await Promise.all([
      request("/api/admin/admins/"+managedId,"PATCH",assignment),
      request("/api/admin/admins/"+managedId,"PATCH",assignment),
    ]);
    assert.deepEqual(outcomes.map(response=>response.status).sort(),[200,409]);
    assert.equal((await fetch(origin+"/api/admin/products",{headers:actorHeaders})).status,401);
  } finally {api.kill();await end;}
  console.log("PASS plain SQL Editor scripts: empty installation, wrong target and replay guards, missing-column detection, and actual Super Admin sign-in and management API");
  await verifyExistingUpgrade(main,database=>connect(port,database));
}
