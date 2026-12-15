const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const ts = require("typescript");
require("tsx/cjs");
const policy = require("../server/hostedQaPolicy.ts");
const {evaluateFeatures} = require("../client/src/lib/featureRegistry.ts");
const {environmentReport} = require("../server/environmentReport.ts");

const source = name => readFileSync("server/"+name+".ts","utf8");
const compile = code => ts.transpileModule(code, {compilerOptions:{
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS
}}).outputText;

test("read-only assessment neither registers nor duplicates workers across isolated starts",()=>{
  const ref = policy.HOSTED_QA_PROJECT_REF;
  const env = {
    NODE_ENV:"production", RENDER:"true", ENABLE_VITE:"false",
    ROTIHAI_HOSTED_QA:"true", ROTIHAI_QA_SUPABASE_REF:ref,
    ROTIHAI_PRODUCTION_SUPABASE_REFS:"b".repeat(20),
    ROTIHAI_QA_FRONTEND_ORIGINS:"https://test.invalid",
    DATABASE_URL:"postgresql://postgres:fixture@db."+ref+".supabase.co:5432/postgres?sslmode=verify-full",
    JWT_SECRET:"offlineFixture0123456789ABCdef!#xyz"
  };
  for (let boot=0;boot<2;boot++) {
    const calls=[], intervals=[], api={};
    const names=["startGstOfficialSourceChecks","startChefPushWorker","startCravingAnalyticsMaintenance",
      "startDeliveryClaimPushWorkers","startHybridDeliveryWorker","startMobilePushWorker","startOnboardingEmailDelivery"];
    const fakes=Object.fromEntries(names.map(name=>[name,()=>calls.push(name)]));
    new Function("require","exports","setInterval",compile(source("backgroundWorkers")))(
      name=>name==="./hostedQaPolicy"?policy:fakes,api,(_fn,ms)=>{intervals.push(ms);return {unref(){}}});
    api.startApplicationWorkers(env);
    evaluateFeatures(environmentReport(env),1);
    assert.deepEqual(calls,[]);
    assert.deepEqual(intervals,[]);
    const optedIn={...env,ROTIHAI_QA_FEATURES_ENABLED:"true"};
    api.startApplicationWorkers(optedIn);
    evaluateFeatures(environmentReport(optedIn),2);
    api.startApplicationWorkers(optedIn);
    assert.deepEqual(calls,names);
    assert.deepEqual(intervals,[15000,60000]);
  }
});

test("cron schedules and shutdown stay independent from the read-only report",()=>{
  const file=ts.createSourceFile("cronJobs.ts",source("cronJobs"),ts.ScriptTarget.Latest,true);
  const fn=file.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==="startCronJobs");
  assert.ok(fn);
  const events=[],cleared=[];
  let shutdown;
  const timer=(_fn,ms)=>{events.push(ms);return events.length};
  const start=new Function("exports","setTimeout","setInterval","clearTimeout","clearInterval","process",
    "runScheduledTasks","console",compile(fn.getText(file))+";return startCronJobs;")(
    {},timer,timer,id=>cleared.push(id),id=>cleared.push(id),
    {on(event,cb){assert.equal(event,"exit");shutdown=cb}},
    ()=>events.push("startup"),{log(){}});
  start();
  evaluateFeatures(environmentReport({}),3);
  assert.deepEqual(events,["startup",60000,300000,60000]);
  shutdown();
  assert.deepEqual(cleared,[2,3,4]);
});
