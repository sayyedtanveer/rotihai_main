import {test} from "node:test";
import assert from "node:assert/strict";
import {independentChangeReview,retainsSignedParty} from "../server/profileChange";
import {intakeRules} from "../shared/onboardingFields";

test("existing Home Chef can supplement legacy identity without assigning the agreement to another business",()=>{
  const original={legalName:"kira"};
  const details={...original,constitution:"Sole proprietorship",authorizedName:"QA signatory"};
  assert.equal(intakeRules("legal_identity",true).safeParse(original).success,false);
  assert.ok(intakeRules("legal_identity",true).safeParse(details).success);
  assert.ok(retainsSignedParty(original,details));
  for(const key of Object.keys(details)) assert.equal(retainsSignedParty(details,{...details,[key]:"other"}),false);
  assert.equal(retainsSignedParty(undefined,details),false);
});
test("Rider renewal keeps the original signed identity",()=>{
  const original={legalName:"Rider test"};
  assert.ok(retainsSignedParty(original,original));
  assert.equal(retainsSignedParty(original,{legalName:"Another rider"}),false);
});
test("only a pending request from another actor can be decided",()=>{
  assert.ok(independentChangeReview("operator","approver","submitted"));
  assert.equal(independentChangeReview("operator","operator","submitted"),false);
  assert.equal(independentChangeReview(undefined,"approver","submitted"),false);
  for(const state of ["verified","missing","rejected","correction_required","mismatch"])
    assert.equal(independentChangeReview("operator","approver",state),false);
});
