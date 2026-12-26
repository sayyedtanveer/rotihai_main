import test from "node:test";
import assert from "node:assert/strict";
import {previousMenuAddress,completeForPin} from "../client/src/lib/menuAddress";

const row={userId:"mine",addressPincode:"400070",addressBuilding:"14",addressStreet:"Test",addressArea:"Kurla"};
test("only use newest complete own order at selected PIN",()=>{
  const address=previousMenuAddress([{...row,userId:"other",addressBuilding:"wrong"},
    {...row,addressPincode:"400071"},{...row,status:"cancelled"},{...row,addressStreet:""},row,
    {...row,addressBuilding:"old"}],"mine","400070");
  assert.equal(address?.building,"14");
  assert.equal(completeForPin(address,"400070"),true);
  assert.equal(previousMenuAddress([row],"other","400070"),null);
  assert.equal(previousMenuAddress([row],"mine","400071"),null);
  assert.equal(previousMenuAddress([{...row,status:"cancelled"}],"mine","400070"),null);
});
test("legacy JSON addresses and missing history",()=>{
  assert.equal(previousMenuAddress([{userId:"mine",address:JSON.stringify({building:"25",street:"S",area:"A",pincode:"400070"})}],"mine","400070")?.building,"25");
  assert.equal(previousMenuAddress([],"mine","400070"),null);
});
