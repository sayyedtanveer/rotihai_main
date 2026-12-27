const test=require("node:test");
const assert=require("node:assert/strict");
const ts=require("typescript");
const fs=require("node:fs");
test("cold public menu batches active variants and keeps product ownership and order",async()=>{
 const source=fs.readFileSync("server/storage.ts","utf8");
 const start=source.indexOf("  async getPublicMenuVariants(");
 const js=ts.transpileModule("class Store {"+source.slice(start,source.indexOf("  async getVariantById(",start))+"}",{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 let calls=0;
 const columns={productId:"parent",sortOrder:"sort",isActive:"enabled"};
 const db={select(){calls++;return this},from(){return this},where([ids,active]){
   assert.deepEqual(active,["enabled",true]);
   assert.ok(ids.length<=500);
   return {orderBy(...order){
     assert.deepEqual(order,["parent","sort"]);
     return ids.flatMap(productId=>[1,2].map(sortOrder=>({productId,sortOrder})));
   }};
 }};
 const Store=new Function("db","productVariants","and","inArray","eq",js+";return Store")(db,columns,(...args)=>args,(_,ids)=>ids,(...args)=>args);
 const store=new Store();
 assert.equal((await store.getPublicMenuVariants([])).size,0);
 assert.equal(calls,0);
 const ids=Array.from({length:2157},(_,i)=>String(i));
 const results=await store.getPublicMenuVariants(ids);
 assert.equal(calls,5);
 for(const productId of ids)assert.deepEqual(results.get(productId),[1,2].map(sortOrder=>({productId,sortOrder})));
});
