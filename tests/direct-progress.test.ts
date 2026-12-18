import test from "node:test";
import assert from "node:assert/strict";
import {notice} from "../server/direct/checkoutPolicy";
test("status follows confirmed kitchen and delivery milestones without estimates or identity",()=>{
  for(const [status,route,phrase] of [
    ["accepted_by_chef","platform_offer","accepted"],["preparing","platform_offer","prepared"],
    ["prepared","hotel_confirmed","Hotel will deliver"],["prepared","platform_assigned","rider assigned"],
    ["accepted_by_delivery","platform_assigned","assigned"],["out_for_delivery","hotel_confirmed","Picked up"],
    ["delivered","completed","delivered"],["prepared","exception","review"]
  ]){
    const text=notice(status,"confirmed",undefined,undefined,{route,riderId:"sensitive"});
    assert.ok(text.includes(phrase));assert.doesNotMatch(text,/sensitive|minutes/);
  }
  assert.match(notice("prepared","pending",undefined,undefined,{route:"platform_assigned"}),/pending/);
  assert.match(notice("cancelled","confirmed",undefined,"success"),/cancelled.*Refund recorded/);
  assert.match(notice("delivered","confirmed",undefined,undefined,{},"hi"),/पहुँच/);
  assert.match(notice("out_for_delivery","confirmed",undefined,undefined,{},"hinglish"),/raaste/);
});
