// Run the real route and checkout code with an in-memory SQL adapter. Never import the database.
const test=require("node:test"),assert=require("node:assert/strict"),esbuild=require("esbuild");
const {sql}=require("drizzle-orm"),{PgDialect}=require("drizzle-orm/pg-core");
const dialect=new PgDialect();
const shared="11111111-1111-4111-8111-111111111111";
const ruleId="22222222-2222-4222-8222-222222222222";
const document={template:"food",revision:1,sourceUrl:"https://cbic-gst.gov.in/qa",sourceDate:"2026-01-01",
  reference:"QA synthetic",treatment:"taxable",placeOfSupply:"27",jurisdiction:"cgst_sgst"};
const facts={category:"restaurant_service",legalBasis:"QA only",classificationCode:"9999",supplierId:"qa",
  issuerId:"operator",liablePartyId:"operator",issuer:{name:"QA",address:"QA",gstin:"27ABCDE1234F1Z5",fssai:"12345678901234"},
  rateBps:500,inclusive:false,section95:true,itcRestricted:false,irnRequired:false,discountTreatment:"reduce_taxable_value",documentation:document};
const policy={partnerType:"HOME_CHEF",constitution:"sole",registration:"unregistered",stateCode:"27",issuerRole:"operator",reporterId:"operator",payeeId:"operator",tcs:"not_applicable"};
const checkout={chefId:"qa",charge:"food",productIds:["p"],pincodes:["400070"],placeOfSupply:"27",jurisdiction:"cgst_sgst",
 treatment:"taxable",sourceUrl:document.sourceUrl,sourceEffectiveDate:document.sourceDate,reportingCategory:"QA"};
const binding={policyId:shared,policyVersion:1,profileVersion:"a".repeat(64)};
const candidate={...facts,checkout,binding};
const row={version:1,valid_from:"2026-01-01",valid_until:null,approval_reference:"QA reviewed",prepared_by:"maker"};
function setup(){
 const state={profile:binding.profileVersion,overlap:false,approvals:0};
 const adapter={execute:async q=>{
   const text=dialect.sqlToQuery(q).sql;
   if(text.includes("FROM public.business_company_tax_profiles"))return {rows:state.company?[state.company]:[]};
   if(text.startsWith("SELECT prepared_by")&&state.automatic)return {rows:[{...row,id:ruleId,facts:state.automatic,supply_key:"automatic"}]};
   if(text.includes("JOIN public.business_onboarding_cases"))return {rows:state.rh140?[{}]:[]};
   if(text.includes("AS today"))return {rows:[{...row,today:"2026-04-01",id:shared,facts:{...facts,policy},supply_key:"global"}]};
   if(text.includes("FROM public.products"))return {rows:state.foreign?[]:[{id:"p"}]};
   if(text.includes("INSERT INTO public.business_gst_rules"))state.saved=dialect.sqlToQuery(q).params;
   if(text.includes("to_regclass"))return {rows:[{absent:false}]};
   if(text.includes("WITH approved")||text.startsWith("SELECT prepared_by"))return {rows:[{...row,id:ruleId,facts:candidate,supply_key:"local"}]};
   if(text.includes("r.version="))return {rows:[{...row,id:shared,facts:{...facts,policy},supply_key:"global"}]};
   if(text.includes("SELECT approved_by,approval_reference"))return {rows:state.decision?[state.decision]:[]};
   if(text.includes("INSERT INTO public.business_gst_approvals")){
    const [,approved_by,approval_reference]=dialect.sqlToQuery(q).params;
    state.decision={approved_by,approval_reference};state.approvals++;
   }
   if(text.includes("daterange")&&state.overlap)return {rows:[{}]};
   return {rows:[]};
 },transaction:fn=>fn(adapter)};
 const js=esbuild.buildSync({stdin:{resolveDir:process.cwd(),contents:'export * from "./server/businessGstRegistry"; export * from "./server/businessCheckoutTax"; export {sealEvidence} from "./server/onboardingPrivateData"'},
   bundle:true,supported:{"dynamic-import":false},platform:"node",write:false,format:"cjs",packages:"external",external:["./hostedQaPolicy","@shared/db","./adminAuth","./financeWorkspace","./businessFinanceAccess","./partnerFinance","./billing"]}).outputFiles[0].text;
 const mods={"./hostedQaPolicy":{hostedFeatures:()=>state.qa},"@shared/db":{sql,db:adapter},"./adminAuth":{requireAdminOrManager:()=>()=>{}},
   "./financeWorkspace":{registerFinanceWorkspace:()=>{},attachProof:()=>{}},
   "./businessFinanceAccess":{financePermission:()=>{},financeHandler:fn=>fn,FinanceError:class extends Error{constructor(code,message){super(message);this.status=code}}},
   "./partnerFinance":{profiles:async()=>[{view:{chefId:"qa",version:state.profile,partnerType:"HOME_CHEF",registration:"unregistered",constitution:"sole",stateCode:"27"},issuer:{}}]}};
 const m={exports:{}};
 new Function("module","exports","require",js)(m,m.exports,name=>mods[name]||require(name));
 const routes={};
 m.exports.registerBusinessGstRoutes({get(){},post(path,auth,fn){routes[path]=fn}});
 const invokeApplication=body=>routes["/api/admin/business-finance/tax-applications"]({body,admin:{adminId:"maker"}},{json:x=>x,status(){return this}});
 const invoke=(suffix,body,adminId="checker",role="manager")=>routes["/api/admin/business-finance/tax-rules"+suffix]({body,admin:{adminId,role},params:{id:ruleId}},{json:x=>x,status(){return this}});
 return {seal:m.exports.sealEvidence,schema:m.exports.companyTax,state,invoke,apply:body=>invokeApplication(body),quote:(deliveryFee=0,platformFee=0)=>m.exports.calculateCheckoutTax(adapter,{chefId:"qa",pincode:"400070",items:[{id:"p",name:"QA",quantity:1,lineTotalPaise:20000}],discount:0,deliveryFee,platformFee},new Date("2026-03-01"))};
}
test("shared policy cannot change rate during adoption, maker cannot publish, conflicting scope refused",async()=>{
 const {invoke,state}=setup();
 const input={supplyKey:"local",version:1,from:"2026-01-01",facts:candidate};
 assert.ok((await invoke("",input)).id);
 await assert.rejects(invoke("",{...input,facts:{...candidate,rateBps:700}}),/differ/);
 await assert.rejects(invoke("/:id/approve",{reference:"QA"},"maker"),/different Finance/);
 state.overlap=true;
 await assert.rejects(invoke("/:id/approve",{reference:"QA"}),/already covers/);
 assert.equal(state.approvals,0);
 state.overlap=false;
 await invoke("/:id/approve",{reference:"QA"});
 assert.equal(state.approvals,1);
});
test("real quote calculator freezes profile, shared policy and line amounts, rejects stale revision",async()=>{
 const {quote,state}=setup();
 const tax=await quote();
 assert.deepEqual(tax.lines[0].policy,binding);
 assert.equal(tax.lines[0].totalPaise,21000);
 state.profile="b".repeat(64);
 await assert.rejects(quote(),/changed or expired/);
 assert.equal(tax.lines[0].policy.profileVersion,binding.profileVersion);
});

test("limited food applications reject overrides and foreign menu items and retain approved terms",async()=>{
 const {state,apply}=setup();
 const input={binding,chefId:"qa",reportingCategory:"QA",pincodes:["400070"],productIds:["p"]};
 await assert.rejects(apply({...input,rateBps:0}),/Select a current/);
 state.foreign=true;await assert.rejects(apply(input),/ownership/);
 state.foreign=false;await apply(input);
 const saved=JSON.parse(state.saved.find(x=>typeof x==="string"&&x.startsWith("{")));
 assert.equal(saved.rateBps,500);assert.equal(saved.issuerId,"operator");assert.equal(state.approvals,0);
 state.profile="b".repeat(64);await assert.rejects(apply(input),/profile revision/);
});

test("company details validate state and identifiers and refuse unexpected fields",()=>{
 const {schema}=setup();
 const profile={...facts.issuer,entity:"sample",constitution:"Individual",stateCode:"27"};
 assert.ok(schema.safeParse(profile).success);
 for(const invalid of [{stateCode:"09"},{gstin:"invalid"},{fssai:"1"},{rate:5}])
   assert.equal(schema.safeParse({...profile,...invalid}).success,false);
});
test("solo GST approval requires hosted QA, explicit test reference, Super Admin and scoped kitchen",async()=>{
 const {state,invoke}=setup();
 const approve=(role="super_admin",reference="QA SELF TEST: reviewed")=>invoke("/:id/approve",{reference},"maker",role);
 await assert.rejects(approve(),/different Finance/);
 state.qa=true;
 await assert.rejects(approve("manager"),/different Finance/);
 await assert.rejects(approve("super_admin","ordinary"),/different Finance/);
 await assert.rejects(approve(),/active RH140/);
 state.rh140=true;
 await approve();
 assert.equal(state.approvals,1);
});

test("approval references are generated once and remarks are optional",async()=>{
 for(const body of [{},{remarks:"  reviewed  "}]){
  const {state,invoke}=setup();
  const approve=(payload,actor)=>invoke("/:id/approve",payload,actor);
  await assert.rejects(approve(body,"maker"),/different Finance/);
  await assert.rejects(approve({remarks:"x".repeat(181)}),/180/);
  const result=await approve(body);
  assert.equal(result.approvalReference,"GST-"+ruleId);
  assert.equal(state.decision.approval_reference,result.approvalReference+(body.remarks?" | reviewed":""));
  assert.deepEqual(await approve(body),result);
  await assert.rejects(approve({remarks:"different"}),/already has/);
  assert.equal(state.approvals,1);
 }
});

test("missing delivery or platform tax returns food estimate only and never authorizes payment",async()=>{
 const {quote,state}=setup();
 for(const [delivery,platform] of [[3000,0],[0,500],[3000,500]]) {
  await assert.rejects(quote(delivery,platform),err=>{
   assert.equal(err.estimate.foodTax.gstPaise,1000);
   assert.equal(err.estimate.deliveryFeePaise,delivery);
   assert.equal(err.estimate.platformFeePaise,platform);
   assert.equal(err.estimate.payablePaise,undefined);
   return true;
  });
 }
 state.profile="b".repeat(64);
 await assert.rejects(quote(3000),/changed or expired/);
});

test("central policy submission and approval recheck registered issuer and preserve maker separation",async()=>{
 const previous=process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY;
 try{
  process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY=require("crypto").randomBytes(32).toString("base64");
  const {state,invoke,seal}=setup();
  state.automatic={...facts,policy,supplierId:"verified-partner",automatic:{pincodes:["400070"],provider:"partner",match:"category",ids:["meals"],allowedExceptions:[],document:"tax_invoice"}};
  const body={supplyKey:"Central",version:1,from:"2026-01-01",facts:state.automatic};
  await assert.rejects(invoke("",body),/company roles/);
  state.company={revision:1,sealed:seal(Buffer.from(JSON.stringify({...facts.issuer,entity:"operator",stateCode:"27",constitution:"sole"})),"company-tax:1")};
  assert.ok((await invoke("",body)).id);
  await assert.rejects(invoke("/:id/approve",{},"maker"),/different Finance/);
  const original=state.company;
  state.company=null;
  await assert.rejects(invoke("/:id/approve",{}),/company roles/);
  state.company=original;
  await invoke("/:id/approve",{});
  assert.equal(state.approvals,1);
 }finally{if(previous===undefined)delete process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY;else process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY=previous}
});
