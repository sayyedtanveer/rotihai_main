const test = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
require("tsx/cjs");
const {HOSTED_QA_PROJECT_REF:ref} = require("../server/hostedQaPolicy.ts");
const {observeQaParity} = require("../server/qaFeatureParity.ts");
const {environmentReport} = require("../server/environmentReport.ts");
const {evaluateFeatures} = require("../client/src/lib/featureRegistry.ts");

const qa = Object.freeze({
  NODE_ENV:"production", RENDER:"true", ENABLE_VITE:"false",
  ROTIHAI_HOSTED_QA:"true", ROTIHAI_QA_SUPABASE_REF:ref,
  ROTIHAI_PRODUCTION_SUPABASE_REFS:"b".repeat(20),
  ROTIHAI_QA_FRONTEND_ORIGINS:"https://test.invalid",
  DATABASE_URL:"postgresql://postgres:fixture@db."+ref+".supabase.co:5432/postgres?sslmode=verify-full",
  JWT_SECRET:"offlineFixture0123456789ABCdef!#xyz"
});
const master = "ROTIHAI_QA_FEATURES_ENABLED";
const flag = "CRAVING_ANALYTICS_ENABLED";
function verify(env) {
  const rows = environmentReport(env);
  const original = structuredClone(rows);
  const mismatches = [];
  const count = observeQaParity(env, rows, (...args)=>mismatches.push(args));
  assert.equal(count, rows.filter(r=>r.on!==null).length + 5);
  assert.deepEqual(mismatches, []);
  assert.deepEqual(rows, original);
  assert.equal(evaluateFeatures(rows, 1).length, 35);
}
test("all report flags and hosted gates preserve exact inherited defaults",()=>{
  for (const row of environmentReport(qa)) {
    if (row.on===null || Object.hasOwn(qa,row.key)) continue;
    for (const raw of [undefined,"","true","false","TRUE"," true ","0"]) {
      const env = {...qa};
      if (raw!==undefined) env[row.key]=raw;
      // Even the string "false" is truthy for this safety restriction.
      if (row.key==="ALLOW_PROD_DB_IN_DEV" && raw) {
        assert.equal(observeQaParity(env,environmentReport(env)),0);
      } else verify(env);
    }
  }
  for (const value of ["true","false"]) verify({...qa,[master]:"true",
    ROTIHAI_QA_AGREEMENT_WRITES_ENABLED:value,ROTIHAI_QA_ONBOARDING_WRITES_ENABLED:value});
});
test("production, unverified identity and unsafe configurations never compare",()=>{
  for(const change of [{ROTIHAI_HOSTED_QA:undefined},{RENDER:"false"},{NODE_ENV:"test"},
    {DATABASE_URL:"invalid"},{ROTIHAI_PRODUCTION_SUPABASE_REFS:ref},{ENABLE_VITE:"true"}]){
    const env={...qa,...change};
    assert.equal(observeQaParity(env,environmentReport(env)),0);
  }
});
test("only feature id and direction escape and observer errors cannot break the report",()=>{
  const rows=environmentReport(qa);
  const altered=rows.map(row=>row.key===flag?{...row,on:true}:row);
  const logs=[];
  const warn=console.warn;
  try {
    console.warn=(...args)=>logs.push(args);
    assert.ok(observeQaParity(qa,altered)>0);
    assert.deepEqual(logs,[[flag,"candidate-off"]]);
    console.warn=()=>{throw Error("unavailable")};
    assert.equal(observeQaParity(qa,altered),0);
    assert.deepEqual(environmentReport(qa),rows);
  } finally { console.warn=warn; }
});

// Exercise the actual scheduler with fake time, storage, imports and dispatch functions.
async function cycle(observe) {
  const source=fs.readFileSync("server/cronJobs.ts","utf8");
  const file=ts.createSourceFile("cronJobs.ts",source,ts.ScriptTarget.Latest,true);
  const fn=file.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==="startCronJobs");
  const js=ts.transpileModule(fn.getText(file),{compilerOptions:{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS
  }}).outputText;
  const calls=[], timers=new Set(), pending=[true,false,true];
  let exit, now=0;
  const register=repeat=>(fn,delay)=>{
    const timer={fn,at:now+delay,repeat:repeat?delay:0};
    timers.add(timer);
    return timer;
  };
  const db={select(){return this},from(){return this},where(){return this},
    limit(){calls.push("poll");return pending.shift()?[{}]:[]}};
  const record=name=>async()=>{calls.push(name)};
  const names=["runScheduledTasks","verifyPendingGPayPayments","resumeRecordedPayments",
    "autoResumeSubscriptions","generateDailyDeliveryLogs","updateNextDeliveryDates",
    "markStaleDeliveriesAsMissed","sendScheduledOrder2HourNotifications","checkAutoScheduleTransitions"];
  const noop=()=>{};
  const deps={exports:{},require:name=>({
    "../shared/db":{db},"../shared/schema":{orders:{}},
    "drizzle-orm":{and:noop,eq:noop,gte:noop,isNull:noop}
  })[name],storage:{reconcileDeliveredReferrals:record("reconcile")},
    process:{on:(_,cb)=>{exit=cb}},console:{log:noop,error:record("error")},
    setTimeout:register(false),setInterval:register(true),
    clearTimeout:t=>timers.delete(t),clearInterval:t=>timers.delete(t),
    ...Object.fromEntries(names.map(n=>[n,record(n)]))};
  new Function(...Object.keys(deps),"let isRunning=false;"+js+";startCronJobs();")(...Object.values(deps));
  for(now=60000;now<=420000;now+=60000){
    if(observe) verify({...qa,[master]:"true"});
    for(const timer of [...timers]){
      if(timer.at!==now) continue;
      if(timer.repeat) timer.at+=timer.repeat;
      else timers.delete(timer);
      await timer.fn();
      await new Promise(resolve=>setImmediate(resolve));
    }
  }
  exit();
  assert.equal(timers.size,0);
  assert.deepEqual(names.map(n=>calls.filter(c=>c===n).length),[1,2,1,1,1,1,1,1,7]);
  assert.equal(calls.filter(c=>c==="poll").length,3);
  assert.equal(calls.includes("error"),false);
  return calls;
}
test("active, idle and resumed polling plus subscription and watcher cycle stay identical",async()=>{
  assert.deepEqual(await cycle(true),await cycle(false));
});

test("one simulated day flushes the outbox every 15s and expires referrals once",async()=>{
  const code=ts.transpileModule(fs.readFileSync("server/backgroundWorkers.ts","utf8"),{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
  }).outputText;
  const api={}, timers=[], starts=[];
  let now=0, flush=0, expire=0;
  const fakes=new Proxy({
    flushPreparationOutbox(){flush++},
    storage:{async expireOldPendingReferrals(){expire++;return 0}}
  },{get:(obj,key)=>obj[key]??(()=>starts.push(key))});
  class Clock {
    getHours(){return Math.floor(now/3600000)%24}
    getMinutes(){return Math.floor(now/60000)%60}
  }
  new Function("require","exports","setInterval","Date","console",code)(
    name=>name==="./hostedQaPolicy"?require("../server/hostedQaPolicy.ts"):fakes,api,
    (fn,ms)=>{timers.push({fn,ms});return {unref(){}}},Clock,{log(){},error:assert.fail});
  const env={...qa,[master]:"true"};
  api.startApplicationWorkers(env);
  for(now=15000;now<=86400000;now+=15000) {
    if(now%3600000===0) {
      verify(env);
      api.startApplicationWorkers(env);
    }
    for(const timer of timers) if(now%timer.ms===0) await timer.fn();
  }
  assert.equal(starts.length,7);
  assert.equal(new Set(starts).size,7);
  assert.deepEqual([timers.length,flush,expire],[2,5760,1]);
});
