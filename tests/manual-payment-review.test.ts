import test from "node:test";
import assert from "node:assert/strict";
import {rememberSubmission,forgetSubmission,awaitingReview} from "../client/src/lib/manualPaymentReview";
import {trackedPaymentStatus} from "../client/src/lib/orderPresentation";

test("manual declaration is scoped and never settles an order",()=>{
  const id="review-test";
  assert.equal(awaitingReview(id,"pending","pending"),false);
  rememberSubmission(id);
  assert.equal(awaitingReview(id,"pending","pending","pending"),true);
  assert.equal(awaitingReview("another","pending","pending","pending"),false);
  assert.equal(trackedPaymentStatus("pending","pending"),"pending");
  assert.equal(trackedPaymentStatus("pending","confirmed"),"confirmed");
  for(const outcome of ["review_required","suspicious","confirmed","failed"])
    assert.equal(awaitingReview(id,"pending","pending",outcome),false);
  for(const state of ["expired","cancelled","refunded","failed","rejected","delivered"])
    assert.equal(awaitingReview(id,"pending",state,"pending"),false);
  assert.equal(awaitingReview(id,"confirmed","pending","pending"),false);
  forgetSubmission(id);
  assert.equal(awaitingReview(id,"pending","pending"),false);
});
