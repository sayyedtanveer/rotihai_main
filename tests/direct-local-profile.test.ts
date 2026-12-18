import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {readRun,matchBinding,localRequest,attest} from "../server/direct/localProfile";
import {digest} from "../server/direct/protocol";
import {gatewayConfiguration} from "../server/services/gatewayProvider";
const secret=()=>randomBytes(32).toString("hex");
function environment():NodeJS.ProcessEnv{
 const run=secret().slice(0,16);
 const fixtures=["a","b"].map((h,i)=>({chef:"RH-DIRECT-TEST-HOTEL-"+h.toUpperCase(),connection:randomUUID(),
   customer:"RH-DIRECT-TEST-"+run+"-"+h,phone:"900000001"+i,sender:"test-p3-"+run+"-"+h,partner:"p1synthetic"+h}));
 return {NODE_ENV:"development",PORT:"5002",DIRECT_LOCAL_CHECKOUT:"true",DIRECT_LOCAL_PAYMENT_VERIFICATION:"true",
  CUSTOMER_OTP_PROVIDER:"mock",CUSTOMER_OTP_MOCK_PHONES:fixtures.map(f=>f.phone).join(","),CUSTOMER_OTP_MOCK_CODE:"123456",
  ROTIHAI_LOCAL_QA_MODE:"acceptance",DATABASE_URL:"postgresql://local@127.0.0.1:5432/rotihai?application_name=rotihai_local_qa&options=-c%20search_path%3Dpublic",
  JWT_SECRET:secret(),DIRECT_SUBJECT_KEY:secret(),DIRECT_MOCK_SIGNING_SECRET:secret(),DIRECT_MOCK_VERIFY_TOKEN:secret(),
  DIRECT_LOCAL_PAYMENT_RUN:JSON.stringify({run,fixtures,role:"local",cluster:"1234567890123456789",until:Date.now()+60000,secret:secret()})};
}
test("local run never enables ordinary provider",()=>{
 const env=environment();
 assert.ok(readRun(env));assert.equal(readRun({}),undefined);
 assert.equal(gatewayConfiguration(env),null);
 assert.throws(()=>gatewayConfiguration({...env,ROTIHAI_ORDER_PAYMENT_PROVIDER:"mock",ROTIHAI_PAYMENT_TEST_DATABASE_URL:env.DATABASE_URL}));
});
for(const k of ["NODE_ENV","ROTIHAI_HOSTED_QA","RENDER","CASHFREE_ENV","ROTIHAI_ORDER_PAYMENT_PROVIDER","PGHOST","CUSTOMER_OTP_MOCK_PHONES","TWILIO_AUTH_TOKEN","ROTIHAI_PAYMENT_PRODUCTION_DATABASE_URL","HTTP_PROXY"])
 test("profile denies "+k,()=>assert.throws(()=>readRun({...environment(),[k]:"production"})));
for(const [a,b] of [["5432","5555"],["127.0.0.1","db.example.invalid"],["rotihai?","postgres?"],["public","public&host=remote"]])
 test("pinned local DB rejects "+b,()=>{const env=environment();env.DATABASE_URL=env.DATABASE_URL!.replace(a,b);assert.throws(()=>readRun(env));});
test("sender and OTP must both match the approved account and hotel",()=>{
 const env=environment(),r=readRun(env)!,[a,b]=r.fixtures,k=env.DIRECT_SUBJECT_KEY!;
 const h=digest(k,a.connection+":"+a.sender);
 assert.ok(matchBinding(r,k,a.connection,a.chef,h,a.customer,a.phone));
 for(const params of [[b.connection,a.chef,h,a.customer,a.phone],[a.connection,b.chef,h,a.customer,a.phone],
  [a.connection,a.chef,h,b.customer,b.phone],[a.connection,a.chef,h,a.customer,b.phone],
  [a.connection,a.chef,digest(k,a.connection+":"+b.sender),a.customer,a.phone]])
  assert.equal(matchBinding(r,k,params[0],params[1],params[2],params[3],params[4]),false);
});
test("deny untrusted origins and proxies",()=>{
 const req={socket:{remoteAddress:"127.0.0.1"},headers:{host:"127.0.0.1:5002"}};
 assert.ok(localRequest(req));
 for(const extra of [{origin:"https://example.invalid"},{"x-forwarded-for":"127.0.0.1"},{host:"remote"}])
 assert.ok(!localRequest({...req,headers:{...req.headers,...extra}}));
});
test("wrong cluster, role, stale manifest and missing schema fail closed",async()=>{
 const run=readRun(environment())!;
 for(const rows of [[],[{role:"other",cluster:run.cluster}],[{role:run.role,cluster:"wrong"}]])
  await assert.rejects(attest({query:async()=>({rows})} as any,run));
 const e=environment();e.DIRECT_LOCAL_PAYMENT_RUN=JSON.stringify({...run,until:Date.now()-1});assert.throws(()=>readRun(e));
});
import {workerSubjects,consume,dispatch,type Runtime} from "../server/direct/store";
import {scope} from "../server/direct/protocol";

test("worker targets the signed connection and customer together",async()=>{
 const env=environment(),verification=readRun(env)!;
 const seen:string[]=[];
 const client={
   async query(sql:string,params?:unknown[]){
     if(sql.includes("SKIP LOCKED")){
       assert.match(sql,/sender_key=ANY\(\$2\)/);
       assert.deepEqual(params,["local",expected]);
       seen.push(sql.includes("wa_inbox_events")?"in":"out");
     }
     return {rows:[]};
   },release(){}
 };
 const rt={verification,env:"local",key:env.DIRECT_SUBJECT_KEY!,pool:{connect:async()=>client},allowed:()=>true} as unknown as Runtime;
 const expected=verification.fixtures.map(f=>f.connection+":"+digest(rt.key,f.connection+":"+f.sender));
 assert.deepEqual(workerSubjects(rt),expected);
 assert.equal(workerSubjects({...rt,verification:undefined}),null);
 assert.equal(await consume(rt),false);
 assert.equal(await dispatch(rt),false);
 assert.deepEqual(seen,["in","out"]);
});
test("production and hosted profiles cannot install the simulator",()=>{
 const prod={...environment(),NODE_ENV:"production"};
 assert.equal(scope(prod),undefined);
 assert.throws(()=>readRun(prod));
 const hosted={...environment(),RENDER:"true",ROTIHAI_HOSTED_QA:"true",RENDER_GIT_BRANCH:"qa"};
 assert.equal(scope(hosted),"qa");
 assert.throws(()=>readRun(hosted));
});
test("synthetic bindings cannot be copied across verification runs",()=>{
 const env=environment(),first=readRun(env)!,second=readRun(environment())!;
 const a=first.fixtures[0],key=env.DIRECT_SUBJECT_KEY!;
 assert.equal(matchBinding(second,key,a.connection,a.chef,digest(key,a.connection+":"+a.sender),a.customer,a.phone),false);
});
