import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {partnerBillingBlocker,partnerTaxProfile,checkProfile,profileSteps,type ProfileSource} from "../server/partnerTaxProfile";
import {intakeRules,needsGstProof,stepData} from "../shared/onboardingFields";
import {sealEvidence} from "../server/onboardingPrivateData";
import {fields,payload} from "../client/src/lib/financeTemplates";

process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY=randomBytes(32).toString("base64");
const day="2026-06-01";
const address={building:"QA",street:"QA",area:"QA",city:"QA",pincode:"400070"};
const registered={gstRegistered:true,stateCode:"27",registrationType:"regular",registeredFrom:"2026-01-01",gstin:"27ABCDE1234F1Z5"};
function fixture(kind="home",tax:object={gstRegistered:false,stateCode:"27"}){
 const source:ProfileSource={chefId:"test-a",caseId:"sample",active:true,state:"under_review",name:"QA",approval:"active",kind,steps:{}};
 const data={
  legal_identity:{legalName:"QA Partner",constitution:"sole",authorizedName:"QA"},
  business_profile:{publicName:"Test",email:"example@example.com",language:"en",cuisines:[],signatureDishes:[],foodClassification:"veg"},
  tax_profile:tax,confirmed_kitchen:{businessAddress:address,kitchenAddress:address,latitude:19,longitude:72,confirmed:true},
  fssai_standing:{kind:"registration",number:"12345678901234",officialReference:"QA",declaredStanding:"QA"}
 };
 for(const key of profileSteps)source.steps[key]={revision:1,outcome:"verified",proof:"clean",data:sealEvidence(Buffer.from(JSON.stringify(data[key])),"step:sample:"+key+":1")};
 return source;
}
const rule={issuerId:"platform",issuer:{name:"QA platform",gstin:"27ABCDE1234F2Z5"},section95:true,liablePartyId:"platform"};
const criteria={partnerType:"HOME_CHEF",constitution:"sole",registration:"unregistered",stateCode:"27",issuerRole:"operator",reporterId:"platform",payeeId:"platform",tcs:"not_applicable"} as const;
test("unregistered Home Chef can be verified without implying a tax rate",()=>{
 const p=partnerTaxProfile(fixture(),day);
 assert.equal(p.view.status,"Verified");assert.ok(checkProfile(p,criteria,rule));
 assert.equal(checkProfile(p,{...criteria,registration:"regular"},rule),false);
 assert.equal(checkProfile(p,{...criteria,tcs:"review_required"},rule),false);
 assert.equal(checkProfile(p,{...criteria,constitution:"company"},rule),false);
 assert.equal(checkProfile(p,criteria,{...rule,liablePartyId:"another"}),false);
});
test("a restaurant cannot inherit a Home Chef-only decision",()=>{
 const p=partnerTaxProfile(fixture("restaurant"),day);
 assert.equal(checkProfile(p,criteria,rule),false);
 assert.ok(checkProfile(p,{...criteria,partnerType:"both"},rule));
 assert.equal(partnerTaxProfile(fixture(null as any),day).view.version,undefined);
});
test("Partner issuer must match legal identity, GSTIN and assigned Partner",()=>{
 const p=partnerTaxProfile(fixture("restaurant",registered),day);
 const policy={...criteria,registration:"regular",issuerRole:"partner",partnerType:"RESTAURANT"} as const;
 const invoice={issuerId:"test-a",issuer:{name:"QA Partner",gstin:registered.gstin},section95:false,liablePartyId:"test-a"};
 assert.ok(checkProfile(p,policy,invoice));
 assert.equal(checkProfile(p,policy,{...invoice,issuerId:"test-b"}),false);
 assert.equal(checkProfile(p,policy,{...invoice,issuer:{...invoice.issuer,name:"wrong"}}),false);
 assert.ok(!JSON.stringify(p.view).includes(registered.gstin));
});
test("registration validity, suspension, evidence and sealed revision fail closed",()=>{
 assert.equal(partnerTaxProfile(fixture("home",{...registered,registrationUntil:day}),day).view.status,"Expired");
 assert.equal(partnerTaxProfile(fixture("home",registered),"2025-01-01").view.status,"Scheduled");
 const s=fixture("home",registered);
 assert.equal(partnerTaxProfile({...s,approval:"suspended"},day).view.status,"Suspended");
 s.steps.tax_profile!.proof=null;
 assert.equal(partnerTaxProfile(s,day).view.version,undefined);
 s.steps.tax_profile!.proof="clean";s.steps.tax_profile!.revision++;
 assert.equal(partnerTaxProfile(s,day).view.version,undefined);
});
test("old registration declarations remain readable and contradictions are refused",()=>{
 assert.ok(stepData.tax_profile.safeParse({gstRegistered:false}).success);
 assert.ok(!stepData.tax_profile.safeParse({...registered,stateCode:"09"}).success);
 assert.ok(!stepData.tax_profile.safeParse({...registered,gstRegistered:false}).success);
});
test("global authoring never creates a checkout mapping",()=>{
 const v={template:"food",category:"restaurant_service",scope:"global",chefId:"sample",...criteria};
 assert.ok(fields("tax",v).flatMap(x=>x[1]).some(x=>x.key==="issuerRole"));
 const facts=(payload("tax",v) as any).facts;
 assert.equal(facts.checkout,undefined);assert.deepEqual(facts.policy,criteria);
});

test("Partner identity must be complete on intake, Rider and historical identity remain readable",()=>{
 const old={legalName:"Synthetic owner"};
 assert.ok(intakeRules("legal_identity",false).safeParse(old).success);
 const schema=intakeRules("legal_identity",true);
 assert.ok(!schema.safeParse(old).success);
 assert.ok(!schema.safeParse({...old,constitution:"  ",authorizedName:"Owner"}).success);
 assert.ok(schema.safeParse({...old,constitution:"Individual",authorizedName:"Owner"}).success);
});
test("GST proof and registration fields are conditional, state is always needed",()=>{
 const schema=intakeRules("tax_profile",true);
 for(const stateCode of [undefined,"00","99","1"])assert.ok(!schema.safeParse({gstRegistered:false,stateCode}).success);
 assert.ok(schema.safeParse({gstRegistered:false,stateCode:"27"}).success);
 assert.equal(needsGstProof("tax_profile",{gstRegistered:false}),false);
 assert.equal(needsGstProof("tax_profile",registered),true);
 assert.ok(schema.safeParse(registered).success);
 for(const key of ["registeredFrom","registrationType","stateCode","gstin"])assert.ok(!schema.safeParse({...registered,[key]:undefined}).success);
 assert.ok(!schema.safeParse({...registered,pan:"ZZZZZ1234F"}).success);
});
for(const [kind,tax] of [["home",{gstRegistered:false,stateCode:"27"}],["restaurant",registered]] as const){
 test(kind+" cannot proceed to activation with an incomplete billing profile",()=>{
  const row=fixture(kind,tax);row.active=false;
  for(const approval of ["pending","approved"]){
   row.approval=approval;
   assert.equal(partnerBillingBlocker(approval,partnerTaxProfile(row,day).view.status),undefined);
   const incomplete=fixture(kind,tax);
   incomplete.steps.legal_identity!.data=sealEvidence(Buffer.from(JSON.stringify({legalName:"QA"})),"step:sample:legal_identity:1");
   assert.match(partnerBillingBlocker(approval,partnerTaxProfile(incomplete,day).view.status)!,/legal constitution/);
   for(const status of ["Expired","Scheduled","Verification pending","Check registration proof","Evidence pending"])
     assert.ok(partnerBillingBlocker(approval,status));
  }
  row.active=true;row.approval="active";
  assert.equal(partnerTaxProfile(row,day).view.status,"Verified");
  assert.equal(partnerBillingBlocker("active","Add legal constitution"),undefined);
 });
}

test("registration end is exclusive, FSSAI expiry day remains valid and subsequent checkout loses eligibility",()=>{
 for(const kind of ["home","restaurant"]){
  const source=fixture(kind,{...registered,registrationUntil:"2026-06-03"});
  const licence=source.steps.fssai_standing!;
  licence.data=sealEvidence(Buffer.from(JSON.stringify({kind:"registration",number:"12345678901234",officialReference:"Fixture",declaredStanding:"QA",expiryDate:day})),"step:sample:fssai_standing:1");
  assert.ok(partnerTaxProfile(source,day).view.version);
  assert.equal(partnerTaxProfile(source,"2026-06-02").view.status,"Expired");
  const dated=fixture(kind,{...registered,registrationUntil:"2026-06-03"});
  assert.ok(partnerTaxProfile(dated,"2026-06-02").view.version);
  assert.equal(partnerTaxProfile(dated,"2026-06-03").view.version,undefined);
 }
});
