const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const source=fs.readFileSync('server/routes.ts','utf8');const start=source.indexOf('  app.get("/api/products",'),end=source.indexOf('  // Get a single product by ID',start);assert.ok(start>0&&end>start);
const code=ts.transpileModule(source.slice(source.indexOf('  function customerProduct<'),end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
function harness({invalidate=false,cached}={}){
 const products=[{id:'available',name:'Roti',price:20,stockQuantity:2,isAvailable:true,chefId:'c',categoryId:'food',catalogMetadata:null},{id:'unavailable',name:'Falooda',price:100,stockQuantity:0,isAvailable:false,chefId:'c',categoryId:'food',catalogMetadata:null}];
 let handler,generation=0,reads=0,writes=0,lookups=0;const cache={value:cached};
 const storage={getAllProducts:async()=>{reads++;if(invalidate)generation++;return products;},getProductsByCategoryId:async()=>products,getAllCategories:async()=>[],getChefs:async()=>[{id:'c'}],getPublicMenuVariants:async()=>new Map(),getVariantsByProductId:async()=>[]};
 new Function('app','storage','getCache','setCache','getCacheGeneration','publicCatalogMetadata','offerService','console',code)({get:(path,h)=>{if(path==='/api/products')handler=h;}},storage,()=>{lookups++;return cache.value;},(_,data)=>{writes++;cache.value=data;},()=>generation,()=>null,{attachCatalogOffers:async rows=>rows.map(row=>({...row,offer:null}))},{log(){},error(){}});
 return {products,cache,counts:()=>({reads,writes,lookups}),run:async(query={})=>{const res={statusCode:200,headers:{},data:null,setHeader(k,v){this.headers[k]=v;return this;},status(n){this.statusCode=n;return this;},json(v){this.data=v;return this;}};await handler({query},res);assert.equal(res.statusCode,invalidate ? 503 : 200);return res;}};
}
test('normal public menu retains availability filtering and caching',async()=>{const h=harness(),res=await h.run();assert.deepEqual(res.data.map(p=>p.id),['available']);assert.deepEqual(h.counts(),{reads:1,writes:1,lookups:1});await h.run();assert.equal(h.counts().reads,1);});
test('Buddy opt-in includes unavailable with unchanged flags and nullable facts, never pollutes normal cache',async()=>{const h=harness({cached:[{id:'cached-menu'}]}),before=JSON.stringify(h.products),res=await h.run({includeUnavailable:'true'});assert.deepEqual(res.data.map(p=>p.id),['available','unavailable']);assert.equal(res.data[1].isAvailable,false);assert.equal(res.data[1].stockQuantity,0);assert.equal(res.data[1].catalogMetadata,null);assert.equal(res.headers['Cache-Control'],'no-store');assert.deepEqual(h.counts(),{reads:1,writes:0,lookups:0});assert.deepEqual(h.cache.value,[{id:'cached-menu'}]);assert.equal(JSON.stringify(h.products),before);});
test('only explicit true opts in; invalid query values keep normal behavior',async()=>{for(const value of [undefined,'false','1',['true'],true]){const h=harness();assert.deepEqual((await h.run({includeUnavailable:value})).data.map(p=>p.id),['available']);}});
test('review revocation during uncached Buddy read still rejects response',async()=>{const h=harness({invalidate:true}),res=await h.run({includeUnavailable:'true'});assert.equal(res.statusCode,503);assert.equal(h.counts().writes,0);});

test('legacy variant deduplication never hides another kitchen offering',async()=>{
 const h=harness();h.products.push({id:'parent',name:'Soup',chefId:'a',isAvailable:true,hasVariants:true},{id:'other-chef',name:'Soup (Full)',chefId:'b',isAvailable:true},{id:'same-chef',name:'Soup (Full)',chefId:'a',isAvailable:true});
 const result=await h.run();const ids=result.data.map(p=>p.id);assert.ok(ids.includes('other-chef'));assert.ok(!ids.includes('same-chef'));
});
