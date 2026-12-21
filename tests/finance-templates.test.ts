import test from "node:test";
import assert from "node:assert/strict";
import {fields,payload,templates,validate,type Values} from "../client/src/lib/financeTemplates";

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
