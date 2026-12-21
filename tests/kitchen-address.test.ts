import { test } from "node:test";
import assert from "node:assert/strict";
import { addressValues, addressesMatch, formData } from "../client/src/pages/onboarding/ApplicationFields";
import { stepData } from "../shared/onboardingFields";
import { z } from "zod";

const pickup = { building:"1", street:"First Street", area:"Test", city:"Mumbai", pincode:"400001" };
const registered = {...pickup, building:"2"};
const values = { kitchenAddress:pickup, businessAddress:registered, confirmed:true, latitude:19, longitude:72 };
const schema = stepData.confirmed_kitchen as z.ZodObject<z.ZodRawShape>;
function submit(input:Record<string,unknown>,same:boolean){
  return schema.safeParse(formData(schema,addressValues(input,same)));
}
test("New kitchen defaults to one address and saves the latest pickup address",()=>{
  assert.equal(addressesMatch({}),true);
  assert.equal(submit({...values,businessAddress:undefined},true).success,true);
  const result=submit(values,true);
  assert.ok(result.success);
  assert.deepEqual(result.data.businessAddress,pickup);
  assert.deepEqual(values.businessAddress,registered);
});
test("Separate registered address survives toggling and reopening",()=>{
  assert.equal(addressesMatch(values),false);
  assert.equal(addressesMatch({...values,businessAddress:Object.fromEntries(Object.entries(pickup).reverse())}),true);
  const result=submit(values,false);
  assert.ok(result.success);
  assert.deepEqual(result.data.businessAddress,registered);
  assert.equal(submit({...values,businessAddress:undefined},false).success,false);
});
