const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),loaded=new Map();
function load(file){
 const absolute=path.resolve(root,file);if(loaded.has(absolute))return loaded.get(absolute).exports;
 const m={exports:{}};loaded.set(absolute,m);
 const code=ts.transpileModule(fs.readFileSync(absolute,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 new Function('require','module','exports',code)(name=>name.startsWith('.')?load(path.resolve(path.dirname(absolute),name+'.ts')):require(name),m,m.exports);return m.exports;
}
const meta=load('server/catalogMetadata.ts'),contract=load('shared/catalogMetadata.ts'),schema=load('shared/schema.ts');
const product={id:'p',name:'Paneer',description:'Recipe',chefId:'c',categoryId:'cat',section:null,isVeg:true,hasVariants:false,price:100,offerPercentage:10,catalogMetadata:null};
const superAdmin={adminId:'reviewer-private',role:'super_admin'},manager={adminId:'entry',role:'manager'};
const input={discovery:{tasteTags:['sweet','sour'],spiceLevel:'mild'},defaultPreparation:{noAddedSalt:'YES'},scope:{base:true,variantIds:[]},evidenceBasis:'Source: private chef reference\nDate: 2026-01-01\nRecipe: version one\nFacts: actual recipe facts'};
const cmd=(catalogMetadata=input,revision=0,action='save')=>meta.parseMetadataCommand({catalogMetadata,catalogMetadataRevision:revision,catalogMetadataAction:action});
const reviewed=(p=product,variants=[])=>({...p,catalogMetadata:meta.updateCatalogMetadata(p,{},variants,cmd(input,0,'verify'),superAdmin)});
test('legacy creation input and omitted metadata preserve existing behavior and prices',()=>{
 assert.equal(meta.parseMetadataCommand({price:42}),undefined);
 assert.equal(meta.updateCatalogMetadata(product,{price:42},[]),null);
 assert.ok(schema.insertProductSchema.safeParse({name:'Dish',description:'Recipe',price:42,categoryId:'cat'}).success);
 const p=reviewed();assert.deepEqual(meta.updateCatalogMetadata(p,{price:42,offerPercentage:5},[]),p.catalogMetadata);
 assert.equal(p.price,100);assert.equal(p.offerPercentage,10);
});
test('controlled vocabulary, bounds, strict nested values and forged review objects are rejected',()=>{
 for(const value of [{discovery:{cuisine:'Guessed'}},{discovery:{tasteTags:['sweet','sweet']}},{discovery:{spiceLevel:'Medium size'}},{defaultPreparation:{lowSugar:true}},{review:{status:'verified'}},{revision:99},{scope:{base:true,variantIds:['x','x']}},{evidenceBasis:'x'.repeat(2001)},{supportedCustomizations:{noAddedSalt:true}}])assert.throws(()=>cmd(value),e=>e.status===400);
 assert.throws(()=>meta.parseMetadataCommand({catalogMetadata:input}),e=>e.status===400);
 assert.throws(()=>meta.parseMetadataCommand({catalogMetadataVerified:true}),e=>e.status===400);
 assert.throws(()=>cmd(input,-1),e=>e.status===400);
 assert.ok(contract.catalogMetadataInputSchema.safeParse({defaultPreparation:{noAddedSalt:'UNKNOWN',vegan:'NO'}}).success);
});
test('entry is separate from review; managers save drafts but cannot verify, anonymous cannot write',()=>{
 const draft=meta.updateCatalogMetadata(product,{},[],cmd(),manager);assert.equal(draft.review.status,'draft');
 assert.equal(meta.publicCatalogMetadata({...product,catalogMetadata:draft}),null);
 for(const actor of [undefined,{adminId:'partner',role:'partner'},manager])assert.throws(()=>meta.updateCatalogMetadata(product,{},[],cmd(input,0,'verify'),actor),e=>e.status===403);
 assert.throws(()=>meta.updateCatalogMetadata(product,{},[],cmd({...input,evidenceBasis:''},0,'verify'),superAdmin),e=>e.status===400);
 assert.throws(()=>meta.updateCatalogMetadata(product,{},[],cmd({...input,scope:{base:false,variantIds:[]}},0,'verify'),superAdmin),e=>e.status===400);
});
test('review identity, time and scope originate on server; public allow-list excludes evidence and reviewer',()=>{
 const p=reviewed(),m=p.catalogMetadata;assert.equal(m.review.reviewerId,superAdmin.adminId);assert.ok(Date.parse(m.review.reviewedAt));assert.equal(m.review.reviewedRevision,m.revision);
 const dto=meta.publicCatalogMetadata(p);assert.equal(dto.productId,p.id);assert.equal(dto.reviewStatus,'verified');assert.deepEqual(dto.discovery,input.discovery);assert.equal(dto.defaultPreparation.noAddedSalt,'YES');
 assert.doesNotMatch(JSON.stringify(dto),/private|reviewerId|evidenceBasis|recipeFingerprint/);
 assert.equal(dto.defaultPreparation.lowSugar,undefined);
});
test('partial patches preserve unrelated facts and evidence, invalidate review and reject stale writes',()=>{
 const p=reviewed(),m=meta.updateCatalogMetadata(p,{},[],cmd({discovery:{cuisine:'Punjabi'}},1),manager);
 assert.deepEqual(m.discovery.tasteTags,['sweet','sour']);assert.equal(m.discovery.cuisine,'Punjabi');assert.equal(m.defaultPreparation.noAddedSalt,'YES');assert.equal(m.evidenceBasis,input.evidenceBasis);assert.equal(m.review.status,'draft');
 assert.throws(()=>meta.updateCatalogMetadata({...p,catalogMetadata:m},{},[],cmd({discovery:{foodStyle:'home-style'}},1),manager),e=>e.status===409);
 const cleared=meta.updateCatalogMetadata({...p,catalogMetadata:m},{},[],cmd(null,2),manager);assert.equal(cleared.revision,3);assert.deepEqual(cleared.discovery,{});assert.deepEqual(cleared.defaultPreparation,{});assert.equal(cleared.evidenceBasis,'');assert.equal(meta.publicCatalogMetadata({...p,catalogMetadata:cleared}),null);
 assert.throws(()=>meta.updateCatalogMetadata({...p,catalogMetadata:cleared},{},[],cmd(input,0),manager),e=>e.status===409);
});
test('recipe changes invalidate review, price, stock and discount changes preserve it',()=>{
 const p=reviewed();for(const changes of [{name:'Changed'},{description:'Changed recipe'},{chefId:'different'},{categoryId:'other'},{isVeg:false},{hasVariants:true}]){const m=meta.updateCatalogMetadata(p,changes,[]);assert.equal(m.review.status,'draft');assert.equal(m.revision,2);assert.equal(meta.publicCatalogMetadata({...p,...changes,catalogMetadata:m}),null);}
 for(const changes of [{price:500},{offerPercentage:40},{stockQuantity:0},{isAvailable:false},{image:'new'}])assert.equal(meta.metadataIsCurrent({...p,...changes},[]),true);
});
test('variant scope ownership, stale recipe and new unscoped variants cannot inherit claims',()=>{
 const p={...product,hasVariants:true},v={id:'v',productId:'p',name:'Large',description:'same recipe',price:200};
 assert.throws(()=>meta.updateCatalogMetadata(p,{},[v],cmd(input,0,'verify'),superAdmin),e=>e.status===400);
 assert.throws(()=>meta.updateCatalogMetadata(p,{},[v],cmd({...input,scope:{base:false,variantIds:['foreign']}},0,'verify'),superAdmin),e=>e.status===400);
 const m=meta.updateCatalogMetadata(p,{},[v],cmd({...input,scope:{base:false,variantIds:['v']}},0,'verify'),superAdmin),verified={...p,catalogMetadata:m};
 assert.deepEqual(meta.publicCatalogMetadata(verified,[v,{...v,id:'new',price:1}]).scope.variantIds,['v']);
 assert.equal(meta.publicCatalogMetadata(verified,[{...v,description:'different recipe'}]),null);
 assert.equal(meta.publicCatalogMetadata(verified,[]),null);
 assert.ok(meta.publicCatalogMetadata(verified,[{...v,price:1,stockQuantity:0}]));
 assert.throws(()=>meta.updateCatalogMetadata({...product,isVeg:false},{},[],cmd({...input,defaultPreparation:{vegan:'YES'}},0,'verify'),superAdmin),e=>e.status===400);
});

function storageHarness(initial=product){
 let current=structuredClone(initial),variants=[],queue=Promise.resolve(),locks=0;
 const tables={products:{id:'id'},productVariants:{productId:'productId'}};
 const tx={select:()=>({from:table=>({where:()=>table===tables.products?{for:async mode=>{assert.equal(mode,'update');locks++;return [structuredClone(current)];}}:Promise.resolve(variants)})}),update:()=>({set:changes=>({where:()=>({returning:async()=>{current={...current,...changes};return [structuredClone(current)];}})})})};
 const db={transaction:fn=>{const task=queue.then(()=>fn(tx));queue=task.catch(()=>{});return task;}};
 const source=fs.readFileSync(path.join(root,'server/storage.ts'),'utf8');const start=source.indexOf('  async updateProduct('),end=source.indexOf('  async deleteProduct(',start);assert.ok(start>0&&end>start);
 const code=ts.transpileModule('class Store { '+source.slice(start,end)+' }',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return new Store();';
 const storage=new Function('db','products','productVariants','eq','updateCatalogMetadata','CatalogMetadataError',code)(db,tables.products,tables.productVariants,()=>true,meta.updateCatalogMetadata,meta.CatalogMetadataError);
 return {storage,get:()=>current,locks:()=>locks};
}
test('actual storage PATCH serializes revision checks under product lock; omitted metadata remains intact',async()=>{
 const h=storageHarness(reviewed());const out=await h.storage.updateProduct('p',{price:42,offerPercentage:5});assert.equal(out.price,42);assert.equal(out.offerPercentage,5);assert.equal(out.catalogMetadata.review.status,'verified');assert.equal(h.locks(),1);
 const a=cmd({discovery:{cuisine:'Punjabi'}},1),b=cmd({discovery:{cuisine:'Gujarati'}},1);
 const results=await Promise.allSettled([h.storage.updateProduct('p',{},a,manager),h.storage.updateProduct('p',{},b,manager)]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.status,409);assert.equal(h.get().catalogMetadata.revision,2);
 await assert.rejects(h.storage.updateProduct('p',{catalogMetadata:{review:{status:'verified'}}}),e=>e.status===400);
});

function adminHarness(){
 const handlers={},cache=load('server/cache.ts'),h=storageHarness(),events=[];
 const app={get(){},post(url,...args){handlers['POST '+url]=args.at(-1);},patch(url,...args){handlers['PATCH '+url]=args.at(-1);}};
 const source=fs.readFileSync(path.join(root,'server/adminRoutes.ts'),'utf8'),start=source.indexOf('  app.post("/api/admin/products",'),end=source.indexOf('  app.delete("/api/admin/products/:id",',start);
 const code=ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 let creates=0;
 const storage={...h.storage,updateProduct:h.storage.updateProduct.bind(h.storage),createProduct:async(data,command,actor)=>{creates++;if(command?.catalogMetadataAction==='verify')throw new meta.CatalogMetadataError(400,'Create draft first');const p={...product,...data};return {...p,catalogMetadata:meta.updateCatalogMetadata(p,{},[],command,actor)};}};
 new Function('app','requireAdminOrManager','storage','insertProductSchema','fromZodError','parseMetadataCommand','CatalogMetadataError','invalidateCachePrefix','broadcastProductAvailabilityUpdate','console','menuTaxStatus',code)(app,()=>()=>{},storage,schema.insertProductSchema,e=>e,meta.parseMetadataCommand,meta.CatalogMetadataError,cache.invalidateCachePrefix,p=>events.push(p),{log(){},error(){}},async()=>({}));
 return {cache,h,creates:()=>creates,send:async(method,body,admin=manager)=>{let status=200,data;const res={status(n){status=n;return this;},json(v){data=v;return this;}};await handlers[method+' /api/admin/products'+(method==='PATCH'?'/:id':'')]({body,params:{id:'p'},admin},res);return {status,data};}};
}
test('actual Admin create/update handlers reject forged/unauthorized/stale metadata and invalidate public caches',async()=>{
 const h=adminHarness();try{
  const legacy=await h.send('POST',{name:'Dish',description:'Recipe',price:42,categoryId:'cat'});assert.equal(legacy.status,201);assert.equal(legacy.data.catalogMetadata,null);
  const forged=await h.send('POST',{name:'Dish',description:'Recipe',price:42,categoryId:'cat',catalogMetadata:{review:{status:'verified'}},catalogMetadataRevision:0});assert.equal(forged.status,400);assert.equal(h.creates(),1);
  assert.equal((await h.send('PATCH',{catalogMetadata:input,catalogMetadataRevision:0,catalogMetadataAction:'verify'})).status,403);
  h.cache.setCache('products',[{id:'stale'}],10000);h.cache.setCache('products-cat-cat',[],10000);h.cache.setCache('unrelated','kept',10000);
  const saved=await h.send('PATCH',{catalogMetadata:input,catalogMetadataRevision:0});assert.equal(saved.status,200);assert.equal(saved.data.catalogMetadata.review.status,'draft');assert.equal(h.cache.getCache('products'),undefined);assert.equal(h.cache.getCache('products-cat-cat'),undefined);assert.equal(h.cache.getCache('unrelated'),'kept');
  assert.equal((await h.send('PATCH',{catalogMetadata:input,catalogMetadataRevision:0})).status,409);
  const verified=await h.send('PATCH',{catalogMetadataRevision:1,catalogMetadataAction:'verify'},superAdmin);assert.equal(verified.status,200);assert.equal(verified.data.catalogMetadata.review.status,'verified');
 }finally{for(const k of [...h.cache.cache.keys()])h.cache.invalidateCache(k);}
});
test('actual public detail handler preserves existing fields and removes private evidence',async()=>{
 const source=fs.readFileSync(path.join(root,'server/routes.ts'),'utf8'),tree=ts.createSourceFile('routes.ts',source,ts.ScriptTarget.Latest,true);let handler;
 function visit(node){if(ts.isCallExpression(node)&&node.arguments.length&&ts.isStringLiteral(node.arguments[0])&&node.arguments[0].text==='/api/products/:id')handler=node.arguments.at(-1).getText(tree);ts.forEachChild(node,visit);}visit(tree);assert.ok(handler);
 const p=reviewed(),storage={getProductById:async()=>p,getChefs:async()=>[{id:'c',fulfillmentMode:'both'}],getAllCategories:async()=>[],getVariantsByProductId:async()=>[]};
 const code=ts.transpileModule(source.slice(source.indexOf('  function customerProduct<'),source.indexOf('  app.get("/api/products",'))+'const handler='+handler,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return handler;';const fn=new Function('storage','publicCatalogMetadata','offerService','console',code)(storage,meta.publicCatalogMetadata,{attachCatalogOffers:async rows=>rows.map(row=>({...row,offer:null}))},{error(){}});let result;
 await fn({params:{id:'p'}},{json(v){result=v;},status(n){throw Error('Unexpected HTTP '+n);}});
 assert.equal(result.price,p.price);assert.equal(result.offerPercentage,p.offerPercentage);assert.equal(result.name,p.name);assert.equal(result.catalogMetadata.reviewStatus,'verified');assert.doesNotMatch(JSON.stringify(result),/private|reviewerId|evidenceBasis|recipeFingerprint/);
});
test('F08 scoped variant edit increments review token and rejects stale reviewer approval',()=>{const p={...product,hasVariants:true},v={id:'v',productId:'p',name:'Small'};const m=meta.updateCatalogMetadata(p,{},[v],cmd({...input,scope:{base:false,variantIds:['v']}},0,'verify'),superAdmin);const old={...p,catalogMetadata:m};const edited=meta.invalidateVariantRecipe(old,'v');assert.equal(edited.revision,2);assert.equal(edited.review.status,'draft');assert.throws(()=>meta.updateCatalogMetadata({...p,catalogMetadata:edited},{},[{...v,name:'Changed recipe'}],cmd(undefined,1,'verify'),superAdmin),e=>e.status===409);assert.equal(meta.invalidateVariantRecipe(old,'unscoped'),m);});
test('F13 malformed stored metadata never publishes or merges',()=>{for(const bad of [{},{schemaVersion:2},{...reviewed().catalogMetadata,scope:{}},{...reviewed().catalogMetadata,revision:'one'}]){const p={...product,catalogMetadata:bad};assert.equal(meta.publicCatalogMetadata(p),null);assert.throws(()=>meta.updateCatalogMetadata(p,{},[],cmd({},0),manager),e=>e.status===409);assert.equal(meta.updateCatalogMetadata(p,{price:20},[]),bad);}});
test('Phase4 approved dated evidence policy blocks low claims and outdated approvals',()=>{const p=reviewed();assert.ok(meta.publicCatalogMetadata(p));const old={...p,catalogMetadata:{...p.catalogMetadata,review:{...p.catalogMetadata.review}}};delete old.catalogMetadata.review.policyVersion;assert.equal(meta.publicCatalogMetadata(old),null);for(const evidenceBasis of ['x','Source: chef\nDate: 2099-01-01\nRecipe: one\nFacts: no salt','Source: chef\nDate: 2026-02-30\nRecipe: one\nFacts: recipe'])assert.throws(()=>meta.updateCatalogMetadata(product,{},[],cmd({...input,evidenceBasis},0,'verify'),superAdmin),e=>e.status===400);for(const key of ['lowSugar','lowSalt','lowOil'])assert.throws(()=>meta.updateCatalogMetadata(product,{},[],cmd({...input,defaultPreparation:{[key]:'YES'}},0,'verify'),superAdmin),e=>e.status===400);});
