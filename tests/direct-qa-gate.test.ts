import test from "node:test";
import assert from "node:assert/strict";
import {replaceChoices,businessOn} from "../server/businessSwitchState";
import {directQaEnabled} from "../server/direct/qaGate";

test("QA mock needs a current QA snapshot and leaves live notifications off",()=>{
  assert.equal(directQaEnabled(true,false),false);
  replaceChoices(new Map([["whatsapp",false]]));
  assert.equal(directQaEnabled(false,false),false);
  assert.equal(directQaEnabled(true,false),true);
  assert.equal(directQaEnabled(true,true),false);
  assert.equal(businessOn("whatsapp"),false);
  replaceChoices(new Map([["whatsapp",true]]));
  assert.equal(directQaEnabled(true,true),true);
  assert.equal(directQaEnabled(false,true),false);
  const now=Date.now;
  try {
    Date.now=()=>now()+16000;
    assert.equal(directQaEnabled(true,false),false);
    assert.equal(directQaEnabled(true,true),false);
  } finally {Date.now=now;}
});
