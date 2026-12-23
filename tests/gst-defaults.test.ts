import {test} from "node:test";
import assert from "node:assert/strict";
import {chargeRows,gstSetup,newPolicy,prepareDefaults} from "../client/src/lib/gstDefaults";

test("fresh and repeated initialization proposes four distinct, editable Finance defaults",()=>{
 const keys=new Set<string>();
 for(const [,template,category] of chargeRows.slice(0,4)){
   const draft=newPolicy(template,category,[],"unused");
   assert.deepEqual(newPolicy(template,category,[],"unused"),draft);
   assert.equal(draft.rate,template==="food"?"5":"18");
   assert.equal(draft.assignment,template==="commission"?undefined:"auto");
   assert.equal(draft.proposed,draft.supplyKey);
   keys.add(draft.supplyKey);
   draft.rate="9";
   assert.notEqual(gstSetup(category,[]).proposal?.rate,"9");
   assert.equal(gstSetup(category,[{category,supply_key:"custom",facts:{policy:{}}}]).proposal,undefined);
 }
 assert.equal(keys.size,4);
 assert.equal(gstSetup("packaged_goods",[]).proposal,undefined);
});
test("upgrade preserves approvals, withdrawals, individual exceptions and key reservations",()=>{
 const c="restaurant_service";
 const individual={category:c,facts:{checkout:{chefId:"old"}}};
 assert.ok(gstSetup(c,[individual]).proposal);
 for(const status of ["pending","approved","withdrawn","rejected","expired"]){
  const row={category:c,status,facts:{policy:{registration:"regular"}}};
  const saved=structuredClone(row);
  assert.deepEqual(gstSetup(c,[individual,row]).choices,[saved]);
  assert.equal(newPolicy("food",c,[row],"custom").rate,undefined);
  assert.deepEqual(row,saved);
 }
 assert.equal(gstSetup(c,[{supply_key:"RH-FOOD"}]).proposal,undefined);
});

test("verified defaults survive reload, never turn menu or missing evidence into approvals",()=>{
 const company={name:"Operator",address:"Fixture",gstin:"27ABCDE1234F1Z5",entity:"op"};
 const p={active:true,version:"verified",stateCode:"27",registration:"regular",constitution:"sole",
   coverage:{categoryIds:["meal","retail"],servicePins:["400070"],platform:false,deliveryProvider:"company"}};
 const context={day:"2026-12-23",rows:[p,{...p,active:false,stateCode:"29"}]};
 for(const [,template,category] of chargeRows.slice(0,4)){
  const seed=newPolicy(template,category,[],"");
  const fresh=prepareDefaults(seed,context,company);
  assert.deepEqual(fresh,prepareDefaults(seed,structuredClone(context),company));
  assert.equal(fresh.classificationCode,undefined);
  assert.equal(fresh.mappingIds,undefined);
  assert.equal(fresh.jurisdiction,undefined);
  if(category==="commission"){assert.equal(fresh.gstin,company.gstin);assert.equal(fresh.pincodes,undefined)}
  else {assert.equal(fresh.pincodes,"400070");assert.equal(fresh.registration,"regular")}
  if(category==="delivery_service")assert.equal(fresh.supplierId,"op");
  if(category==="platform_service")assert.equal(fresh.feeDisabled,"yes");
  const manual={...seed,proposed:"",rate:"7"};
  assert.deepEqual(prepareDefaults(manual,context,company),manual);
 }
 const delivery=newPolicy("delivery","delivery_service",[],"");
 const approved={prepared_by:"a",approved_by:"b",facts:{category:"delivery_service",issuer:company,
   checkout:{pincodes:["400070"],placeOfSupply:"27",jurisdiction:"cgst_sgst"}}};
 assert.equal(prepareDefaults(delivery,context,company,[approved]).jurisdiction,"cgst_sgst");
 const mixed=prepareDefaults(delivery,{...context,rows:[p,{...p,stateCode:"29",registration:"unregistered",coverage:{}}]},company);
 assert.equal(mixed.registration,undefined);assert.equal(mixed.pincodes,undefined);assert.equal(mixed.supplierId,undefined);
});
