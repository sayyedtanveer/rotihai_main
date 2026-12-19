const test = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const {readFileSync,mkdtempSync} = require("node:fs");
const {execFileSync} = require("node:child_process");
const {join} = require("node:path");
const express = require("express");
const {Pool} = require("pg");
require("tsx/cjs");
const {registerOverviewHelp} = require("../server/overviewHelp.ts");
const {HOSTED_QA_PROJECT_REF:ref} = require("../server/hostedQaPolicy.ts");
const env = {
  RENDER:"true",NODE_ENV:"production",ENABLE_VITE:"false",ROTIHAI_HOSTED_QA:"true",
  ROTIHAI_QA_SUPABASE_REF:ref,ROTIHAI_PRODUCTION_SUPABASE_REFS:"b".repeat(20),
  ROTIHAI_QA_FRONTEND_ORIGINS:"https://test.invalid",
  DATABASE_URL:"postgresql://postgres:fixture@db."+ref+".supabase.co:5432/postgres?sslmode=verify-full",
  JWT_SECRET:"offlineFixture0123456789ABCdef!#xyz"
};

test("outside verified hosted QA no pilot routes are registered",()=>{
  for(const change of [{ROTIHAI_HOSTED_QA:undefined},{NODE_ENV:"development"},
    {DATABASE_URL:"bad"},{ROTIHAI_PRODUCTION_SUPABASE_REFS:ref}])
    registerOverviewHelp({get:assert.fail,patch:assert.fail},{},null,{...env,...change});
});

// Explicitly opt in with a PostgreSQL bin directory. Never use a configured app database.
const bin=process.env.TEST_PG_BIN;
test("QA switches, permissions, persistence, conflicts and activation after startup",{skip:!bin},async t=>{
  const dir=mkdtempSync(join(require("node:os").tmpdir(),"qa-help-"));
  const port=49152+require("node:crypto").randomInt(15000);
  const password=randomUUID();
  const run=(name,args,input)=>execFileSync(join(bin,name),args,{input,windowsHide:true,stdio:args.includes("start")?"ignore":"pipe"});
  const pw=dir+".pw"; require("node:fs").writeFileSync(pw,password,{flag:"wx",mode:0o600});
  try { run("initdb",["-D",dir,"-U","postgres","-A","scram-sha-256","--pwfile="+pw,"-E","UTF8","--no-locale"]); } finally { require("node:fs").unlinkSync(pw); }
  run("pg_ctl",["-D",dir,"-l",join(dir,"fixture.log"),"-o","-h 127.0.0.1 -p "+port,"-w","start"]);
  const newPool=()=>new Pool({host:"127.0.0.1",port,user:"postgres",database:"postgres",password,ssl:false});
  const pool=newPool();
  const app=express();
  app.use(express.json());
  const guard=(req,res,next)=>{
    req.admin={adminId:req.get("fixture"),role:"super_admin"};
    next();
  };
  registerOverviewHelp(app,pool,guard,env);
  app.get("/legacy",(_req,res)=>res.json({ready:true}));
  const server=app.listen(0,"127.0.0.1");
  t.after(async()=>{
    server.close();
    if(!pool.ended) await pool.end();
    run("pg_ctl",["-D",dir,"-w","stop"]);
  });
  await require("node:events").once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  await pool.query("CREATE TABLE admin_users(id text PRIMARY KEY,role text,password_hash text,session_version int DEFAULT 0); INSERT INTO admin_users(id,role,password_hash) VALUES ('a','super_admin','x'),('b','super_admin','x')");
  const {installBusinessSwitches}=require("../server/qaBusinessSwitches.ts");
  const {businessOn,managedChoices}=require("../server/businessSwitchState.ts");
  const {choices}=require("../shared/businessChoices.ts");
  const qa={...env,ROTIHAI_QA_FEATURES_ENABLED:"true",ROTIHAI_ONBOARDING_EVIDENCE_KEY:"a".repeat(43)+"="};
  assert.equal(await installBusinessSwitches({},null,null,{...qa,ROTIHAI_HOSTED_QA:undefined}),undefined);
  const stop=await installBusinessSwitches(app,pool,guard,qa);
  t.after(stop);
  const path="/api/admin/business-switches";
  const list=()=>fetch(base+path,{headers:{fixture:"a"}});
  const change=(id,data,actor="a")=>fetch(base+path+"/"+id,{method:"PATCH",
    headers:{fixture:actor,"Content-Type":"application/json"},body:JSON.stringify(data)});
  assert.equal((await list()).status,503);
  assert.equal(managedChoices(),false);
  assert.equal(businessOn("finance",false),false);
  const sql=readFileSync("docs/proposals/qa-business-switches.sql","utf8");
  const client=await pool.connect();
  try {
    await assert.rejects(client.query(sql),/Check the open QA/);
    await client.query("ROLLBACK");
  } finally {client.release()}
  const install=sql.replace("PASTE_PROJECT_ID_HERE",ref);
  await pool.query(install);
  const first=await (await list()).json();
  assert.equal(first.length,14);
  assert.equal(first.filter(r=>r.enabled && r.revision===0).length,13);
  assert.equal(first.find(r=>r.id==="customerSms").enabled,false);
  assert.ok(!JSON.stringify(first).includes(qa.JWT_SECRET));
  const off=()=>({requestId:randomUUID(),enabled:false,revision:0});
  assert.equal((await change("unknown",off())).status,400);
  assert.equal((await change("finance",{...off(),scope:"prod"})).status,400);
  await pool.query("UPDATE admin_users SET role='viewer' WHERE id='b'");
  assert.equal((await change("finance",off(),"b")).status,403);
  await pool.query("ALTER TABLE qa_business.history ADD CONSTRAINT reject_test CHECK(revision>10)");
  assert.equal((await change("finance",off())).status,503);
  assert.equal((await pool.query("SELECT enabled FROM qa_business.switches WHERE id='finance'")).rows[0].enabled,true);
  await pool.query("ALTER TABLE qa_business.history DROP CONSTRAINT reject_test");
  const smsOn = {...off(),enabled:true};
  assert.equal((await change("customerSms",smsOn,"b")).status,403);
  assert.equal((await change("customerSms",smsOn)).status,204);
  assert.equal((await change("customerSms",smsOn)).status,204);
  assert.equal(businessOn("customerSms",false),true);
  assert.equal((await change("customerSms",off())).status,409);
  assert.equal((await change("customerSms",{...off(),revision:1})).status,204);
  assert.equal(businessOn("customerSms",false),false);
  for(const [id] of choices) {
    if(id==="customerSms")continue;
    const req=off();
    assert.equal((await change(id,req)).status,204,id);
    assert.equal(businessOn(id),false,id);
    assert.equal((await change(id,req)).status,204,id);
    assert.equal((await change(id,off())).status,409,id);
    const opts=await (await fetch(base+"/api/registration-options")).json();
    if(id==="partnerJoin")assert.deepEqual(opts,{managed:true,resume:true,partner:false,rider:true});
    if(id==="riderJoin")assert.deepEqual(opts,{managed:true,resume:true,partner:true,rider:false});
    if(id==="analytics"){
      await pool.query(install);
      assert.equal((await (await list()).json()).find(r=>r.id===id).enabled,false);
    }
    assert.equal((await change(id,{...off(),enabled:true,revision:1})).status,204,id);
    assert.equal(businessOn(id,false),true,id);
  }
  assert.equal((await pool.query("SELECT * FROM qa_business.history")).rowCount,28);
  await assert.rejects(pool.query("DELETE FROM qa_business.history"),/Read-only/);
  stop();
});
