// Exercise the registered handlers with in-memory dependencies. Authentication is
// covered separately by the real loopback sessions in P3_RUNTIME_TEST_EVIDENCE.
const test=require("node:test"),assert=require("node:assert/strict");
const ts=require("typescript"),fs=require("node:fs");
const src=ts.createSourceFile("adminRoutes.ts",fs.readFileSync("server/adminRoutes.ts","utf8"),ts.ScriptTarget.Latest,true);
function route(path,deps){
 let handler;
 function visit(n){
  if(ts.isCallExpression(n)&&n.arguments[0]?.text===path&&/^app\.(patch|post)$/.test(n.expression.getText(src)))handler=n.arguments.at(-1);
  ts.forEachChild(n,visit);
 }
 visit(src);
 assert.ok(handler,"Missing "+path);
 const js=ts.transpileModule("const run="+handler.getText(src),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 return new Function(...Object.keys(deps),js+"\nreturn run;")(...Object.values(deps));
}
const root="/api/admin/orders/";
for(const [path,body,paymentStatus,orderStatus] of [
 [":id/status",{status:"confirmed"},"pending"],
 [":id/status",{status:"preparing"},"paid"],
 [":id/approve",{},"pending"],
 [":id/assign-chef",{chefId:"other"},"confirmed"],
 [":id/assign",{deliveryPersonId:"rider"},"pending"],
 [":orderId/settlement",{transactionId:"123456789012",amountPaise:100,settledAt:"2025-01-01T00:00:00Z"},"pending"],
 [":orderId/payment",{paymentStatus:"paid"},"pending"],
 [":orderId/payment",{paymentStatus:"confirmed"},"pending"],
 [":orderId/payment",{paymentStatus:"confirmed"},"paid","cancelled"],
 [":orderId/payment",{paymentStatus:"confirmed"},"paid","pending"]
]){
 test("Direct denies "+path+" "+paymentStatus+" → "+(body.status||body.paymentStatus||"manual")+" "+(orderStatus||""),async()=>{
  let code=200,queries=0;
  const storage={getOrderById:async()=>({billingSnapshot:{orderSource:"WHATSAPP",bill:{payablePaise:100}},paymentStatus,status:orderStatus||"pending"}),
   getDeliveryPersonnelById:async()=>({isActive:true})};
  const pool={query:async()=>{queries++;return {rowCount:0}}};
  const run=route(root+path,{storage,pool,process:{env:{}},hybridManaged:()=>false});
  await run({admin:{adminId:"fixture"},body,params:{id:"id",orderId:"id"}},
   {status(n){code=n;return this},json(){}});
  assert.equal(code,409);
  assert.equal(queries,orderStatus==="pending"?1:0);
 });
}
