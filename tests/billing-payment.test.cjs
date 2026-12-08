const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),ts=require('typescript');
function fixture(payment){const record={id:'fixture-order',phone:'9000000000',total:164.3,billingSnapshot:{bill:{payablePaise:16430}},paymentStatus:'pending',verificationAttempts:0};const db={query:{orders:{findFirst:async()=>record}}};const mocks={'../../shared/db':{db},'../../shared/schema':{orders:{id:'id'},paymentVerificationLog:{}},'drizzle-orm':{eq:()=>({}),and:()=>({}),desc:()=>({})}};const m={exports:{}};const code=ts.transpileModule(fs.readFileSync('server/services/gpayVerificationService.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','module','exports','console',code)(name=>{if(!mocks[name])throw new Error('Unexpected test import '+name);return mocks[name];},m,m.exports,{log(){},warn(){},error(){}});const service=m.exports.gpayVerificationService;let queriedAmount;service.queryUPITransaction=async(id,amount)=>{queriedAmount=amount;return payment;};service.logVerificationAttempt=async()=>{};return {service,record,get queriedAmount(){return queriedAmount;}};}
const payment=amount=>({amount,senderPhone:'9000000000',transactionId:'fixture-txn',reference:'Order#fixture-order',timestamp:new Date()});
test('quoted payment verification uses saved payable rather than submitted amount',async()=>{const h=fixture(payment(164.3));const result=await h.service.verifyPaymentForUser('fixture-order','9000000000',1);assert.equal(h.queriedAmount,164.3);assert.equal(result.verified,true);assert.equal(result.paymentAmount,164.3);});
test('underpaid quoted orders never pass the legacy tolerance',async()=>{const h=fixture(payment(164));const result=await h.service.verifyPaymentForUser('fixture-order','9000000000',164);assert.equal(result.verified,false);assert.equal(result.reason,'amount_mismatch');assert.equal(h.record.paymentStatus,'pending');});
test('missing or failed UPI payment leaves the saved order pending',async()=>{const h=fixture(null);const result=await h.service.verifyPaymentForUser('fixture-order','9000000000',164.3);assert.equal(result.verified,false);assert.equal(h.record.paymentStatus,'pending');});
test('verification binds payer phone and exact reference to the saved order',async()=>{
  const wrongPayer=fixture({...payment(164.3),senderPhone:'9000000001'});
  const payer=await wrongPayer.service.verifyPaymentForUser('fixture-order','9000000001',164.3);
  assert.equal(payer.reason,'phone_mismatch');
  const wrongOrder=fixture({...payment(164.3),reference:'Order#fixture-order-extra'});
  const order=await wrongOrder.service.verifyPaymentForUser('fixture-order','9000000000',164.3);
  assert.equal(order.reason,'reference_mismatch');
});
