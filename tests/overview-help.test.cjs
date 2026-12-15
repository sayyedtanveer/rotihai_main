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
test("QA help and vocabulary APIs, concurrency, in-flight work, audit and fallback",{skip:!bin},async t=>{
  const dir=mkdtempSync(join(require("node:os").tmpdir(),"qa-help-"));
  const port=49152+require("node:crypto").randomInt(15000);
  const password=randomUUID();
  const run=(name,args,input)=>execFileSync(join(bin,name),args,{input,windowsHide:true,stdio:args.includes("start")?"ignore":"pipe"});
  const pw=dir+".pw"; require("node:fs").writeFileSync(pw,password,{flag:"wx",mode:0o600});
  try { run("initdb",["-D",dir,"-U","fixture","-A","scram-sha-256","--pwfile="+pw,"-E","UTF8","--no-locale"]); } finally { require("node:fs").unlinkSync(pw); }
  run("pg_ctl",["-D",dir,"-l",join(dir,"fixture.log"),"-o","-h 127.0.0.1 -p "+port,"-w","start"]);
  const newPool=()=>new Pool({host:"127.0.0.1",port,user:"fixture",database:"postgres",password,ssl:false});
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
  const path="/api/admin/features/overview-help";
  const call=(actor="a",body,id=randomUUID(),url=path)=>fetch(base+url,{
    method:body?"PATCH":"GET",headers:{fixture:actor,"Content-Type":"application/json","Idempotency-Key":id},
    body:JSON.stringify(body)
  });
  const hide={expectedRevision:0,action:"hide",reason:"compact-review"};
  const restore={expectedRevision:1,action:"inherit",reason:"restore-default"};
  await pool.query("CREATE TABLE admin_users(id text PRIMARY KEY,role text,password_hash text,session_version int DEFAULT 0); INSERT INTO admin_users(id,role,password_hash) VALUES ('a','super_admin','x'),('b','super_admin','x')");
  assert.equal((await call()).status,503);
  assert.equal((await call("a",hide)).status,503);
  assert.ok((await fetch(base+"/legacy")).ok);
  await pool.query(readFileSync("docs/proposals/qa-overview-help.sql","utf8"));
  for(const extra of [{actor:"b"},{scope:"prod"},{key:"OTHER"},{reason:"secret"},{action:"enable"},{expectedRevision:-1}])
    assert.equal((await call("a",{...hide,...extra})).status,400);
  assert.equal((await call("a",hide,"bad")).status,400);
  assert.equal((await call("a",hide,randomUUID(),path+"?scope=prod")).status,400);
  assert.equal((await call("a",hide,randomUUID(),path+"-other")).status,404);
  assert.equal((await (await call()).json()).revision,0);
  const ids=[randomUUID(),randomUUID()];
  const edits=await Promise.all(["a","b"].map((actor,i)=>call(actor,hide,ids[i])));
  assert.deepEqual(edits.map(r=>r.status).sort(),[200,409]);
  const i=edits.findIndex(r=>r.ok);
  const winner=["a","b"][i];
  assert.equal((await call(winner,hide,ids[i])).status,200);
  assert.equal((await call(["b","a"][i],hide,ids[i])).status,409);
  const read=await call("b");
  assert.match(read.headers.get("cache-control"),/no-store/);
  const data=await read.json();
  assert.deepEqual([data.state,data.revision,data.history.length],["hide",1,1]);
  await pool.query("UPDATE admin_users SET role='viewer' WHERE id='b'");
  assert.equal((await call("b",restore)).status,403);
  await pool.query("UPDATE admin_users SET role='super_admin',session_version=1 WHERE id='b'");
  assert.equal((await call("b",restore)).status,403);
  await pool.query("ALTER TABLE qa_presentation.history ADD CONSTRAINT fail_insert CHECK(revision<2)");
  assert.equal((await call("a",restore)).status,503);
  assert.equal((await pool.query("SELECT revision FROM qa_presentation.preferences")).rows[0].revision,1);
  await pool.query("ALTER TABLE qa_presentation.history DROP CONSTRAINT fail_insert");
  assert.equal((await call("a",restore)).status,200);
  assert.equal((await (await call()).json()).state,"inherit");
  assert.equal((await (await call("a",hide,ids[0])).status),i===0?200:409);
  assert.equal((await (await call()).json()).revision,2);
  assert.deepEqual((await pool.query("SELECT actor FROM qa_presentation.history ORDER BY revision")).rows.map(r=>r.actor),[winner,"a"]);
  await assert.rejects(pool.query("DELETE FROM qa_presentation.history"),/Append-only/);
  // Use the real vocabulary handlers with local DB and identity fixtures only.
  const ts=require("typescript"), handlers={};
  const code=ts.transpileModule(readFileSync("server/cravingAnalytics.ts","utf8"),{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
  }).outputText;
  new Function("require","exports",code)(name=>{
    if(name==="@shared/db") return {pool};
    if(name==="./adminAuth" || name==="./userAuth") return {};
    return require(name.startsWith("./")?"../server/"+name.slice(2):name);
  },handlers);
  handlers.registerCravingAnalytics(app,pool,()=>guard);
  const control="/api/admin/features/vocabulary-publishing";
  const pref=(body,id,actor="a")=>call(actor,body,id,control);
  const pause={expectedRevision:0,action:"pause",reason:"catalog-review"};
  const resume={expectedRevision:1,action:"inherit",reason:"review-complete"};
  const publish=()=>fetch(base+"/api/admin/craving-analytics/vocabulary",{
    method:"PUT",headers:{fixture:"a","Content-Type":"application/json"},
    body:JSON.stringify({version:"builtin",aliases:[{term:"momosss",kind:"product",targetIds:["p1"]}]})
  });
  const readPublic=async()=> (await fetch(base+"/api/craving-analytics/vocabulary")).json();
  await pool.query(`CREATE TABLE admin_settings(key text UNIQUE,value text,description text,updated_at timestamptz);
    CREATE TABLE products(id text,name text); INSERT INTO products VALUES ('p1','Momos');
    CREATE TABLE categories(id text,name text); CREATE TABLE chefs(id text,name text);
    CREATE TABLE craving_analytics_admin_audit(admin_id text,action text,details jsonb)`);
  assert.equal((await pref()).status,503);
  assert.equal((await publish()).status,200);
  await pool.query(readFileSync("docs/proposals/qa-vocabulary.sql","utf8"));
  assert.equal((await publish()).status,200);
  const before=await readPublic();
  assert.equal(before.aliases[0].term,"momosss");
  assert.match(before.version,/^reviewed-/);
  assert.equal((await pref(hide)).status,400);
  assert.equal((await pref({...pause,scope:"prod"})).status,400);
  assert.equal((await pref(pause,randomUUID(),"b")).status,403);
  const held=await pool.connect(), id=randomUUID();
  try {
    await held.query("BEGIN");
    await held.query("UPDATE admin_settings SET value=value WHERE key='cravingBuddyVocabularyV1'");
    const pausing=pref(pause,id);
    let blocked=false;
    for(let i=0;i<60 && !blocked;i++){
      const wait=await pool.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))) AS blocked",[held.processID]);
      blocked=wait.rows[0].blocked;
      if(!blocked) await new Promise(r=>setTimeout(r,15));
    }
    assert.equal(blocked,true);
    await held.query("COMMIT");
    assert.equal((await pausing).status,200);
  } finally {await held.query("ROLLBACK");held.release();}
  // A second HTTP instance with its own pool, then a fresh process-equivalent registration.
  async function checkReplica(state,revision) {
    const replica=express(), independent=newPool();
    registerOverviewHelp(replica,independent,guard,env);
    handlers.registerCravingAnalytics(replica,independent,()=>guard);
    const http=replica.listen(0,"127.0.0.1");
    try {
      await require("node:events").once(http,"listening");
      const origin="http://127.0.0.1:"+http.address().port;
      const response=await fetch(origin+control,{headers:{fixture:"a"}});
      const current=await response.json();
      assert.deepEqual([current.state,current.revision],[state,revision]);
      if(state==="pause") {
        await assert.rejects(independent.query("UPDATE admin_settings SET value=value WHERE key='cravingBuddyVocabularyV1'"),{code:"QV001"});
      }
    } finally {http.close();await independent.end();}
  }
  await checkReplica("pause",1);
  await checkReplica("pause",1);
  assert.equal((await pref(pause,id)).status,200);
  assert.equal((await pref(pause)).status,409);
  assert.equal((await publish()).status,409);
  await assert.rejects(pool.query("UPDATE admin_settings SET value='bad' WHERE key='cravingBuddyVocabularyV1'"),{code:"QV001"});
  assert.deepEqual(await readPublic(),before);
  await pool.query("INSERT INTO admin_settings(key,value) VALUES('unrelated','ok')");
  assert.equal((await pool.query("SELECT * FROM craving_analytics_admin_audit")).rowCount,2);
  await pool.query("ALTER TABLE qa_vocabulary.history ADD CONSTRAINT fail_resume CHECK(revision<2)");
  assert.equal((await pref(resume)).status,503);
  assert.equal((await publish()).status,409);
  await pool.query("ALTER TABLE qa_vocabulary.history DROP CONSTRAINT fail_resume");
  assert.equal((await pref(resume)).status,200);
  await checkReplica("inherit",2);
  assert.deepEqual(await readPublic(),before);
  assert.equal((await publish()).status,200);
  assert.equal((await pool.query("SELECT * FROM craving_analytics_admin_audit")).rowCount,3);
  assert.equal((await pool.query("SELECT * FROM qa_vocabulary.history")).rowCount,2);
  await pool.query("ALTER TABLE qa_vocabulary.preferences RENAME TO unavailable");
  assert.equal((await publish()).status,503);
  assert.equal((await pref()).status,503);
  assert.ok((await readPublic()).version);
  assert.equal((await call()).status,200);
  await pool.end();
  assert.equal((await call()).status,503);
  assert.equal((await call("a",hide)).status,503);
  assert.ok((await fetch(base+"/legacy")).ok);
});
