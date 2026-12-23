import {test} from "node:test";
import assert from "node:assert/strict";
import {chargeRows,gstSetup,newPolicy} from "../client/src/lib/gstDefaults";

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
