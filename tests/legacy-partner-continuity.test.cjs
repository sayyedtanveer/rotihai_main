const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const {sql,PgDialect}=Object.assign({},require("drizzle-orm"),require("drizzle-orm/pg-core"));
const dialect=new PgDialect();
const src=fs.readFileSync("server/businessOnboardingRoutes.ts","utf8");
const start=src.indexOf('const source = draft.kind === "partner"');
const end=src.indexOf('return inserted;',start);
assert.ok(start>=0 && end>start);
const js=ts.transpileModule("async function attach(tx,draft,newDraft){const caseId='test',actor='staff';"+src.slice(start,end)+"return inserted;}",{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const attach=new Function("sql","DraftError","onboardingRequirements",js+";return attach")(sql,Error,()=>[]);
async function exercise(subject,kind="partner",fresh=false){
  const writes=[];
  const tx={execute:async statement=>{
    const query=dialect.sqlToQuery(statement);
    if(query.sql.includes("FOR UPDATE"))return {rows:[subject]};
    writes.push(query.sql);
    return {rows:[{id:"test"}]};
  }};
  await attach(tx,{kind,subjectId:"fixture",legacyOperational:true},fresh);
  return writes.join(" ");
}
test("existing live unmanaged kitchen gets a case and event without status changes",async()=>{
  const statements=await exercise({is_active:true,onboarding_required:false});
  assert.match(statements,/INSERT INTO public.business_onboarding_cases/);
  assert.match(statements,/INSERT INTO public.business_onboarding_events/);
  assert.doesNotMatch(statements,/UPDATE public.chefs/);
});
test("managed, unknown, new and Rider records cannot claim the live exception",async()=>{
  for(const marker of [true,null,undefined])await assert.rejects(exercise({is_active:true,onboarding_required:marker}));
  await assert.rejects(exercise({is_active:true,onboarding_required:false},"rider"));
  await assert.rejects(exercise({is_active:true,onboarding_required:false},"partner",true));
  assert.match(await exercise({is_active:false,onboarding_required:false}),/SET onboarding_required=true/);
});
