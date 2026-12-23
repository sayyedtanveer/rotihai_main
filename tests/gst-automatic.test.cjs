// In-memory adapter only. The profile, rule parser, resolver, checkout and invoice line arithmetic are real.
const {test}=require("node:test"),assert=require("node:assert/strict");
const {randomBytes,randomUUID}=require("node:crypto");
const {sql}=require("drizzle-orm"),{PgDialect}=require("drizzle-orm/pg-core");
process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY=randomBytes(32).toString("base64");
process.env.ROTIHAI_TAX_RESOLUTION="enforce";
const js=require("esbuild").buildSync({stdin:{resolveDir:process.cwd(),contents:
 ["businessGstRegistry","businessCheckoutTax","partnerTaxProfile","gstReadiness","onboardingPrivateData","gstResolution","businessInvoiceModel"].map(name=>'export * from "./server/'+name+'"').join(";")},
 bundle:true,supported:{"dynamic-import":false},platform:"node",write:false,format:"cjs",packages:"external",
 external:["./hostedQaPolicy","@shared/db","./adminAuth","./businessSwitchState","./financeWorkspace","./businessFinanceAccess","./billing"]}).outputFiles[0].text;
const m={exports:{}};
const modules={"@shared/db":{sql},"./businessSwitchState":{hybridForNewOrders:()=>false},"./adminAuth":{},"./financeWorkspace":{},"./businessFinanceAccess":{}};
new Function("module","exports","require",js)(m,m.exports,n=>modules[n]||require(n));
const {parseApprovedGstRule,resolveScope,calculateCheckoutTax,coverageReport,partnerTaxProfile,sealEvidence,creditInvoiceLines}=m.exports;
const day="2026-06-01",now=new Date(day),pin="400070";
const issuer={name:"QA Operator",address:"QA test office",gstin:"27ABCDE1234F1Z5",fssai:"12345678901234"};
const company={...issuer,entity:"op",constitution:"sole",stateCode:"27"};
const sealed=sealEvidence(Buffer.from(JSON.stringify(company)),"company-tax:1");
const address={building:"QA",street:"QA",area:"QA",city:"QA",pincode:pin};
function profileSource(chefId,kind,approval="active"){
 const steps={},caseId="case-"+chefId;
 const data={legal_identity:{legalName:"QA Partner",constitution:"sole",authorizedName:"QA"},
  business_profile:{publicName:"Test",email:"example@example.com",language:"en",cuisines:[],signatureDishes:[],foodClassification:"veg"},
  tax_profile:{gstRegistered:true,stateCode:"27",registrationType:"regular",registeredFrom:"2026-01-01",gstin:"27ABCDE1234F1Z5"},
  confirmed_kitchen:{businessAddress:address,kitchenAddress:address,latitude:19,longitude:72,confirmed:true},
  fssai_standing:{kind:"registration",number:"12345678901234",officialReference:"QA",declaredStanding:"QA"}};
 for(const [key,value] of Object.entries(data))steps[key]={revision:1,outcome:"verified",proof:"clean",data:sealEvidence(Buffer.from(JSON.stringify(value)),"step:"+caseId+":"+key+":1")};
 return {chefId,name:chefId,kind,caseId,approval,active:approval==="active",steps};
}
function policy(category){
 const food=category==="restaurant_service"||category==="packaged_goods";
 return {id:randomUUID(),supply_key:category,version:1,valid_from:"2026-01-01",approval_reference:"QA only",
 facts:{category,legalBasis:"QA synthetic",classificationCode:"9999",rateBps:food?500:1800,inclusive:false,
 supplierId:food?"verified-partner":"op",issuerId:"op",liablePartyId:"op",issuer,section95:false,itcRestricted:true,irnRequired:false,discountTreatment:"reduce_taxable_value",
 policy:{partnerType:"both",constitution:"sole",registration:"regular",stateCode:"27",issuerRole:"operator",reporterId:"op",payeeId:"op",tcs:"not_applicable"},
 documentation:{template:food?"food":category==="delivery_service"?"delivery":"packaging",revision:1,sourceUrl:"https://cbic-gst.gov.in/qa",sourceDate:"2026-01-01",reference:"QA only",treatment:"taxable",placeOfSupply:"27",jurisdiction:"cgst_sgst"},
 automatic:{provider:food?"partner":"company",match:food?"category":"fee",ids:food?["meal"]:[],pincodes:[pin,"400071"],allowedExceptions:[],document:"tax_invoice"}}};
}
const rules=["restaurant_service","delivery_service","platform_service"].map(policy);
const dialect=new PgDialect();
function adapter(source,approved=rules,platform=true){
 return {execute:async q=>{
  const text=dialect.sqlToQuery(q).sql;
  if(text.includes("to_regclass"))return {rows:[{absent:false}]};
  if(text.includes("business_company_tax_profiles"))return {rows:[{revision:1,sealed}]};
  if(text.includes("business_gst_rules"))return {rows:approved};
  if(text.includes("business_onboarding_cases"))return {rows:[source]};
  if(text.includes("public.products"))return {rows:[{chef:source.chefId,id:"new",category_id:"meal",service_pincodes:[pin,"400071"]}]};
  if(text.includes("delivery_areas"))return {rows:[{pincodes:[pin,"400071"]}]};
  if(text.includes("delivery_settings"))return {rows:[{pincode:null,price:30}]};
  if(text.includes("payment_settings"))return {rows:[{enabled:platform}]};
  throw Error(text)
 }}
}
const item={id:"new",name:"Meal",categoryId:"meal",quantity:1,lineTotalPaise:20000};
const input={chefId:"a",pincode:pin,items:[item],discount:0,deliveryFee:3000,platformFee:0,deliveryProvider:"company"};
const source=profileSource("a","home"),profile=partnerTaxProfile(source,day);
for(const [id,kind] of [["A","home"],["B","home"],["C","restaurant"],["D","restaurant"]]){
 test(id+" "+kind+" verified onboarding, automatic readiness and billed order lines",async()=>{
  const pending=profileSource(id,kind,"approved");
  assert.ok(!partnerTaxProfile(pending,day).view.version);
  const report=await coverageReport(adapter(pending),day,[partnerTaxProfile(pending,day,true)]);
  assert.deepEqual(report.get(id).issues,[]);
  const tax=await calculateCheckoutTax(adapter(profileSource(id,kind)),{...input,chefId:id,platformFee:500},now);
  assert.deepEqual(tax.lines.map(l=>l.ruleId),rules.map(r=>r.id));
  assert.equal(tax.lines[0].supplierId,id);assert.equal(tax.additionalPaise,1630);
  assert.equal(tax.lines[0].policy.policyVersion,1);
  const frozen=JSON.stringify(tax);
  const credit=creditInvoiceLines(tax.lines,[],1000);
  assert.equal(credit.reduce((s,l)=>s+l.totalPaise,0),1000);
  assert.equal(JSON.stringify(tax),frozen);
 })
}
test("zero fees need food only, discount preserves paise",async()=>{
 const tax=await calculateCheckoutTax(adapter(source,[rules[0]]),{...input,deliveryFee:0,discount:1000},now);
 assert.equal(tax.gstPaise,950);assert.equal(tax.lines.length,1)
});
test("legacy gap, foreign PIN, missing product or ambiguous policy fail closed",async()=>{
 for(const [rows,changes] of [[[],{}],[rules,{pincode:"999999"}],[rules,{items:[{...item,categoryId:"unknown"}]}],[[...rules,rules[0]],{}]])
  await assert.rejects(calculateCheckoutTax(adapter(source,rows),{...input,...changes},now));
});
for(const [label,edit] of Object.entries({
 expired:r=>r.valid_until=day,future:r=>r.valid_from="2027-01-01",supplier:r=>r.facts.supplierId="wrong",
 liable:r=>r.facts.liablePartyId="wrong",issuer:r=>r.facts.issuerId="wrong",ineligible:r=>r.facts.policy.partnerType="RESTAURANT",
 unsupported:r=>{r.facts.automatic.document="finance_review";r.facts.documentation.treatment="exempt";r.facts.rateBps=0}
}))test(label+" fee produces no quote",async()=>{
 const rows=structuredClone(rules);edit(rows[1]);
 await assert.rejects(calculateCheckoutTax(adapter(source,rows),input,now),e=>e.estimate?.foodTax.gstPaise===1000&&!e.estimate.payablePaise);
});
test("company delivery cannot apply to partner or unknown supplier",async()=>{
 for(const deliveryProvider of ["partner",undefined])await assert.rejects(calculateCheckoutTax(adapter(source),{...input,deliveryProvider},now),/checking tax/);
});
test("conflicting fees and absent platform coverage cannot be paid",async()=>{
 for(const rows of [rules.slice(0,2),[...rules,rules[1]],[...rules,rules[2]]])await assert.rejects(calculateCheckoutTax(adapter(source,rows),{...input,platformFee:500},now),/checking tax/);
});
test("packaged variant and new meal resolve independently",async()=>{
 const pack=policy("packaged_goods");Object.assign(pack.facts.automatic,{match:"variant",ids:["v"]});
 const tax=await calculateCheckoutTax(adapter(source,[...rules,pack]),{...input,items:[item,{...item,id:"other",categoryId:"pack",variantId:"v"}]},now);
 assert.deepEqual(tax.lines.map(l=>l.ruleId),[rules[0].id,pack.id,rules[1].id])
});
test("explicit exception only and stale profile rejected",()=>{
 const common=parseApprovedGstRule(rules[0]);
 const match=r=>resolveScope(r,profile,company,day,pin,"food",item);
 const override={...match([common]),automatic:undefined,policy:undefined,id:randomUUID()};
 assert.throws(()=>match([common,override]),/exception/);
 common.automatic.allowedExceptions.push(override.id);
 assert.equal(match([common,override]).id,override.id);
 override.binding.profileVersion="changed";assert.throws(()=>match([common,override]),/profile/);
});
test("only an approved explicit replacement takes precedence for the matching supply and dates",()=>{
 const base=policy("restaurant_service"),common=parseApprovedGstRule(base);
 const match=(r,d=day,i=item)=>resolveScope(r,profile,company,d,pin,"food",i);
 const prior={...match([common]),id:randomUUID(),automatic:undefined,policy:undefined,irnRequired:true};
 const snapshot=JSON.stringify(prior);
 const replacement=parseApprovedGstRule({...base,valid_from:day,valid_until:"2026-06-03",facts:{...base.facts,automatic:{...base.facts.automatic,replaces:[prior.id]}}});
 assert.equal(match([prior,replacement]).id,common.id);
 assert.equal(match([replacement,prior]).irnRequired,false);
 for(const d of ["2026-05-31","2026-06-03"])assert.throws(()=>match([prior,replacement],d),/document/);
 assert.throws(()=>match([prior,{...replacement,approvalReference:""}]),/document/);
 assert.throws(()=>match([prior,replacement],day,{...item,categoryId:"other"}),/document/);
 assert.throws(()=>match([prior,{...replacement,category:"packaged_goods"}]),/classification/);
 assert.throws(()=>match([prior,{...replacement,id:randomUUID()},replacement]),/Conflicting/);
 assert.throws(()=>match([{...prior,id:randomUUID()},replacement]),/exception/);
 assert.equal(JSON.stringify(prior),snapshot);
 for(const bad of [{replaces:[prior.id,prior.id]},{replaces:[prior.id],allowedExceptions:[prior.id]}])
  assert.throws(()=>parseApprovedGstRule({...base,facts:{...base.facts,automatic:{...base.facts.automatic,...bad}}}));
});
test("readiness distinguishes disabled platform, missing delivery and unverified profiles",async()=>{
 const report=async(rows,enabled)=> (await coverageReport(adapter(source,rows,enabled),day,[profile])).get("a").issues;
 assert.deepEqual(await report(rules.slice(0,2),false),[]);
 assert.match((await report([rules[0]],true)).join(),/delivery.*platform/);
 assert.throws(()=>resolveScope([],{view:{}},company,day,pin,"food",item),/profile/);
});

test("meal category governs prepared items, inclusive and exclusive split once",async()=>{
 for(const name of ["Roti","Roti + sabzi","Thali","Biryani"]){
  const args={...input,platformFee:500,items:[{...item,name}]};
  const tax=await calculateCheckoutTax(adapter(source),args,now);
  assert.deepEqual(tax.lines.map(l=>[l.cgstPaise,l.sgstPaise]),[[500,500],[270,270],[45,45]]);
  assert.equal(tax.lines.reduce((sum,line)=>sum+line.totalPaise,0),25130);
  const included=structuredClone(rules);
  for(const r of included)r.facts.inclusive=true;
  const split=await calculateCheckoutTax(adapter(source,included),args,now);
  assert.equal(split.additionalPaise,0);
  assert.equal(split.includedPaise,1486);
  assert.equal(split.lines.reduce((sum,line)=>sum+line.totalPaise,0),23500);
 }
 const zero=structuredClone(rules);zero[0].facts.rateBps=0;
 await assert.rejects(calculateCheckoutTax(adapter(source,zero),input,now));
 await assert.rejects(calculateCheckoutTax(adapter(source),{...input,items:[{...item,name:"Roti",categoryId:"unknown"}]},now));
});
