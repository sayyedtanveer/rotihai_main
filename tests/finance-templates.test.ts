import test from "node:test";
import assert from "node:assert/strict";
import {prepareRule,fillAuthority,updateTax,fields,payload,templates,validate,type Values} from "../client/src/lib/financeTemplates";

for(const template of Object.keys(templates))test(template+" has reviewed source fields and no presumed rate",()=>{
 const g=fields("tax",{template}),errors=validate(g,{template});
 for(const key of ["category","version","from","gstin","treatment","rate","reference","sourceUrl","sourceDate","legalBasis"])assert.ok(errors[key],key);
 assert.equal(errors.until,undefined);
});
test("reject incorrect dates, jurisdictions and classification",()=>{
 const v={template:"food",category:"commission",from:"2026-12-01",until:"2026-12-01",sourceDate:"2026-12-02",gstin:"27ABCDE1234F1Z5",placeOfSupply:"27",jurisdiction:"igst",rate:"10.1",treatment:"exempt"};
 const errors=validate(fields("tax",v),v);
 for(const k of ["category","until","sourceDate","jurisdiction","rate"])assert.ok(errors[k],k);
});
test("checkout mapping is explicitly scoped",()=>{
 const v:Values={template:"food",category:"restaurant_service",scope:"checkout",chefId:"k",productIds:"p1,p2",rate:"2.75",pincodes:"400070"};
 const food=payload("tax",v) as any;
 assert.deepEqual(food.facts.checkout.productIds,["p1","p2"]);
 assert.equal(food.facts.supplierId,"k");
 assert.equal(food.facts.rateBps,275);
 assert.deepEqual((payload("tax",{...v,category:"delivery_service",template:"delivery"}) as any).facts.checkout.productIds,[]);
 assert.equal((payload("tax",{...v,scope:"billing"}) as any).facts.checkout,undefined);
});
test("commercial charge uses paise and only the applicable party",()=>{
 const v={amount:"44.10",originalId:"a",partnerName:"P"};
 const debit=payload("debit",v) as any;
 assert.equal(debit.amountPaise,4410);
 assert.equal(debit.partner,undefined);
 assert.equal((payload("commission",v) as any).originalId,undefined);
 assert.deepEqual(payload("credit",{refundId:"r"}),{refundId:"r"});
});
test("payee isolation and settlement roles",()=>{
 const v={legacy_payout:"x,y",hybrid_rider:"r"};
 assert.deepEqual((payload("rider",v) as any).sources,[{id:"r",kind:"hybrid_rider"}]);
 assert.equal((payload("partner",v) as any).sources.length,2);
 const group=fields("statement",{},false,true);
 assert.ok(validate(group,{action:"reconcile_paid"}).action);
 assert.ok(validate(fields("statement",{},true,false),{action:"approve"}).action);
});
test("all preparation actions give required field feedback",()=>{
 for(const a of ["customer","commission","debit","credit","issue","review","cancel","approveTax","approveRun","replace","statement","runs","partner","rider"])assert.ok(Object.keys(validate(fields(a,{}),{})).length,a);
});

test("suggest only one matching code and clear stale decisions",()=>{
 const food={template:"food",category:"restaurant_service",classificationCode:"123456"};
 const choose=(policies:Values[])=>updateTax({template:"food",rate:"5",attachment:"old"},"category","restaurant_service",policies);
 assert.equal(choose([food,food]).classificationCode,"123456");
 assert.equal(choose([food,{...food,classificationCode:"456789"}]).classificationCode,"");
 assert.equal(choose([]).classificationCode,"996331");
 assert.equal(choose([]).rate,undefined);
 assert.equal(choose([]).attachment,undefined);
 assert.equal(updateTax(food,"category","packaged_goods",[food]).classificationCode,"");
});
test("derive only explicit decisions and keep settlement validation separate",()=>{
 const yes=updateTax({issuerId:"issuer"},"section95","yes",[]);
 assert.equal(yes.liablePartyId,"issuer");
 assert.equal(updateTax(yes,"section95","no",[]).liablePartyId,"");
 assert.equal(updateTax({},"treatment","exempt",[]).rate,"0");
 assert.equal(updateTax({rate:"0"},"treatment","taxable",[]).rate,"");
 const data={template:"food",category:"restaurant_service",scope:"global",payeeId:"company"};
 assert.equal(validate(fields("tax",data),data).payeeId,undefined);
 assert.ok(validate(fields("partner",data),data).payeeId);
});

test("restaurant authority is conditional and preserves operator sources",()=>{
 const base={template:"food",category:"restaurant_service",classificationCode:"996331",treatment:"taxable",jurisdiction:"cgst_sgst",rate:"5"};
 const v=updateTax(base,"itcRestricted","yes",[]);
 assert.equal(v.sourceDate,"2019-10-01");
 assert.match(v.reference,/20\/2019/);
 assert.equal(updateTax(v,"rate","12",[]).sourceUrl,undefined);
 assert.equal(updateTax({...base,reference:"Other"},"itcRestricted","yes",[]).reference,"Other");
 assert.equal(updateTax({...base,category:"packaged_goods"},"itcRestricted","yes",[]).reference,undefined);
});

test("master restores eligible drafts without overwriting custom decisions",()=>{
 const draft={template:"food",category:"restaurant_service",classificationCode:"996331",treatment:"taxable",rate:"5",jurisdiction:"cgst_sgst",itcRestricted:"yes"};
 const hydrated=fillAuthority(draft);
 assert.ok(hydrated.sourceUrl&&hydrated.legalBasis);
 assert.deepEqual(fillAuthority(hydrated),hydrated);
 for(const extra of [{reference:"Custom"},{policyId:"bound"},{from:"2019-09-30"},{reattach:"yes"},{jurisdiction:"igst"}])
  assert.equal(fillAuthority({...draft,...extra}).sourceDate,undefined);
 assert.equal(fillAuthority({...draft,legalBasis:"Original"}).legalBasis,"Original");
 assert.equal(updateTax(hydrated,"rate","12",[]).legalBasis,undefined);
});

test("new restaurant rules default exclusive and existing policies retain their price treatment",()=>{
 const base={template:"food",category:"restaurant_service",scope:"global",issuerRole:"platform",issuerId:"company"};
 assert.equal(prepareRule(base).inclusive,"no");
 assert.equal(prepareRule({...base,inclusive:"yes"}).inclusive,"yes");
 assert.equal(prepareRule({...base,policyId:"fixed"}).inclusive,undefined);
 const next=updateTax(base,"section95","yes",[]);
 assert.equal(next.issuerRole,"operator");
 assert.equal(next.liablePartyId,"company");
 assert.equal(prepareRule({...base,section95:"yes"}).issuerRole,"operator");
 assert.ok(validate(fields("tax",base),{...base,section95:"yes"}).issuerRole);
 assert.ok(validate(fields("tax",base),{...base,issuerRole:"partner",registration:"unregistered"}).issuerRole);
});

test("approval form needs no manually typed reference",()=>{
 const data={id:"11111111-1111-4111-8111-111111111111"};
 const groups=fields("approveTax",data);
 assert.deepEqual(validate(groups,data),{});
 assert.deepEqual(JSON.parse(JSON.stringify(payload("approveTax",data))),{});
 assert.ok(validate(groups,{...data,remarks:"x".repeat(181)}).remarks);
});
