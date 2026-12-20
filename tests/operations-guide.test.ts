import assert from "node:assert/strict";
import test from "node:test";
import { guide, classify } from "../shared/operationsGuide";
import { onboardingRequirements } from "../server/businessOnboardingPolicy";

for(const mode of ["partner","walking","bicycle","motor_vehicle"] as const){
  test(mode+" covers the exact policy once",()=>{
    const keys = onboardingRequirements(mode==="partner"?{kind:"partner",subjectId:"id"}:{kind:"rider",mode,subjectId:"id"});
    const result=guide(mode!=="partner",keys.map(requirement=>({requirement,status:"missing"})),"draft","pending");
    assert.equal(result.stages.length,mode==="partner"?9:8);
    assert.deepEqual(result.stages.flatMap(s=>s.keys).sort(),[...keys].sort());
    assert.equal(result.stages[3].keys.includes("vehicle_registration"),mode==="motor_vehicle");
    assert.equal(result.current,mode==="partner"?1:0);
  });
}
test("corrections take priority over missing fields",()=>{
  const data=guide(false,[{requirement:"legal_identity",status:"missing"},{requirement:"bank_beneficiary",status:"mismatch"}],"needs_correction","pending");
  assert.equal(data.current,5);
  assert.equal(data.stages[5].status,"Correct");
});
test("submitted is not verified, approval alone is not activation",()=>{
  const checks=[{requirement:"legal_identity",status:"submitted"}];
  assert.equal(guide(true,checks,"under_review","pending").stages[0].status,"Awaiting verification");
  assert.deepEqual(classify("under_review","approved",checks,false,false,false),["documents"]);
  assert.deepEqual(classify("under_review","approved",[],false,true,false),["activation"]);
  assert.deepEqual(classify("under_review","active",checks,false,true,true),["active"]);
  assert.deepEqual(classify("rejected","pending",checks,false,false,true),["rejected"]);
});
test("queue overlaps and independent review are explicit",()=>{
  assert.deepEqual(classify("draft","pending",[{requirement:"agreement",status:"missing"}],false,false,true),["drafts","applicant","agreement"]);
  assert.deepEqual(classify("under_review","pending",[],true,false,false),["independent"]);
  assert.deepEqual(classify("submitted","pending",[],false,false,false),["review"]);
});
