const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),ts=require('typescript');
const root=path.resolve(__dirname,'..');
function harness(deliveryPricingVersion=1, additionalMocks={}){
 const env={...process.env,ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED:deliveryPricingVersion===2?'true':undefined};
 const quotes=[],orders=[],attributions=[],user={id:'u1',walletBalance:80};
 const config={platformFeeEnabled:true,platformFeeBelow100:12,platformFeeBelow200:7,platformFeeAbove200:4,platformFeeWaiverThreshold:500,enableRoadDistanceMultiplier:true,roadDistanceMultiplier:'1.5'};
 const slabs=[{id:'s1',name:'Near',minDistance:'0',maxDistance:'3',price:20,minOrderAmount:300,isActive:true},{id:'s2',name:'Far',minDistance:'3.01',maxDistance:'20',price:40,minOrderAmount:500,isActive:true}];
 const walletSettings={isActive:true,maxUsagePerOrder:50,minOrderAmount:100};
 const kitchen={id:'c',latitude:19.07,longitude:72.88,servicePincodes:['400070'],freeDeliveryThreshold:0};
 const variants=[];
 const product={id:'p',name:'Meal',chefId:'c',categoryId:'food',price:99,isAvailable:true,stockQuantity:100,offerPercentage:0};
 const products=[product];
 const table={orders:'orders',checkoutQuotes:'quotes',users:'users'};for(const [name,key]of Object.entries(table)){table[name]=new Proxy({name:key},{get:(t,k)=>k==='name'?t.name:String(k)});}
 const match=(row,filter)=>!filter||filter.kind==='and'?(!filter||filter.values.every(f=>match(row,f))):row[filter.key]===filter.value;
 const records=t=>t.name==='orders'?orders:t.name==='quotes'?quotes:[user];
 let queue=Promise.resolve();
 const db={query:{orders:{findFirst:async o=>orders.find(r=>match(r,o.where))},checkoutQuotes:{findFirst:async o=>quotes.find(r=>match(r,o.where))},paymentSettings:{findFirst:async()=>config},walletSettings:{findFirst:async()=>walletSettings}},
 insert:t=>({values:v=>{const insert=()=>{if(t.name==='orders'&&orders.some(o=>o.billingQuoteId===v.billingQuoteId||v.billingIdempotencyKey&&o.billingIdempotencyKey===v.billingIdempotencyKey)){const e=new Error('unique');e.code='23505';throw e;}records(t).push({...v});return [v];};return {then:(resolve,reject)=>Promise.resolve().then(insert).then(resolve,reject),returning:async()=>insert()};}}),
 select:()=>({from:t=>({where:filter=>({for:async()=>records(t).filter(r=>match(r,filter))})})}),
 execute:async statement=>statement.text.includes("to_regclass")?{rows:[{absent:true}]}:({rows:[{reserved:statement.text.includes('bonusCreditPaise')?orders.reduce((n,o)=>n+Number(o.billingSnapshot?.bill.bonusCreditPaise||0),0):orders.filter(o=>o.paymentStatus!=='paid').reduce((n,o)=>n+Number(o.walletAmountUsed||0),0),count:orders.filter(o=>o.billingSnapshot?.bill.bonusCreditPaise>0).length}]}),
 transaction:fn=>{const result=queue.then(()=>fn(db));queue=result.catch(()=>{});return result;}};
 const promotions=new Map();
 const mocks={"./hostedQaPolicy":require("tsx/cjs/api").require("../server/hostedQaPolicy.ts", __filename),'./services/offerService':{getActiveOffersForProducts:async()=>promotions,recordOfferUsage:async()=>{}},'@shared/db':{db},'@shared/schema':table,'drizzle-orm':{eq:(key,value)=>({key,value}),and:(...values)=>({kind:'and',values}),sql:(segments,...values)=>({text:segments.join('?'),values})},'./storage':{storage:{getChefById:async()=>kitchen,getProductById:async id=>products.find(current=>current.id===id),getVariantById:async id=>variants.find(variant=>variant.id===id),getDeliverySettings:async()=>slabs,getUser:async()=>user,applyReferralBonus:async(code,id,subtotal,options)=>attributions.push({code,id,subtotal,orderId:options.orderId}),verifyCoupon:async(code)=>{if(code!=='SAVE')throw new Error('Invalid coupon');return {discountAmount:10};}}},'./userAuth':{verifyToken:t=>t==='valid'?{userId:'u1',phoneVerified:true,referralSignup:true}:t==='phone-only'?{userId:'u1'}:null,hasVerifiedCustomerPhone:u=>u?.phoneVerified===true}};
 mocks['@shared/db'].sql=mocks['drizzle-orm'].sql;
 mocks['./businessInvoiceModel']={};
 mocks['./businessGstRegistry']={};
 Object.assign(mocks, additionalMocks);
 const cache={};function load(name){if(name==="./gstResolution")return require("tsx/cjs/api").require("../server/gstResolution.ts",__filename);if(name==="./businessCheckoutTax")return moduleFile("server/businessCheckoutTax.ts");if(name==="./businessSwitchState")return require("tsx/cjs/api").require("../server/businessSwitchState.ts",__filename);if(mocks[name])return mocks[name];if(!name.startsWith('@shared/'))return require(name);const file='shared/'+name.slice(8)+'.ts';return moduleFile(file);}
 function moduleFile(file){if(cache[file])return cache[file].exports;const m={exports:{}};cache[file]=m;const code=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','module','exports','process',code)(load,m,m.exports,{env});return m.exports;}
 const api=moduleFile('server/billing.ts');
 const input={chefId:'c',items:[{id:'p',quantity:1}],customerLatitude:19.071,customerLongitude:72.881,address:'Flat 1, Road',addressPincode:'400070'};
 const req=body=>({body,headers:{authorization:'Bearer valid'},get:()=>body.idempotencyKey});
 return {api,config,product,products,slabs,input,req,quotes,orders,db,user,walletSettings,variants,kitchen,promotions,attributions,env};
}
test('same fixture bill for web and mobile at fee boundaries',async()=>{for(const [price,fee]of [[99,12],[199,7],[200,4],[201,4],[500,0]]){const h=harness();h.product.price=price;const web=await h.api.calculateQuote(h.input,'u1'),mobile=await h.api.calculateQuote({...h.input,subtotal:1,total:1},'u1');assert.deepEqual(web.bill,mobile.bill);assert.equal(web.bill.platformFeePaise,fee*100);assert.equal(web.bill.subtotalPaise,price*100);}});
test('zero delivery and threshold remain free; distance is adjusted exactly once',async()=>{const h=harness();h.product.price=300;let q=await h.api.calculateQuote(h.input,'u1');assert.equal(q.bill.deliveryFeePaise,0);assert.equal(q.distance.billingDistanceKm,Number((q.distance.rawDistanceKm*1.5).toFixed(2)));h.slabs[0].price=0;h.product.price=99;q=await h.api.calculateQuote(h.input,'u1');assert.equal(q.bill.deliveryFeePaise,0);});
test('distance selects farther admin slab and disabling multiplier is respected',async()=>{const h=harness();let q=await h.api.calculateQuote({...h.input,customerLatitude:19.1},'u1');assert.equal(q.delivery.slab,'Far');assert.equal(q.bill.deliveryFeePaise,4000);h.config.enableRoadDistanceMultiplier=false;q=await h.api.calculateQuote(h.input,'u1');assert.equal(q.distance.billingDistanceKm,q.distance.rawDistanceKm);});
test('delivery ignores another pincode and saves the same reviewed Web and Mobile fee', async () => {
  const h = harness();
  h.config.enableRoadDistanceMultiplier = false;
  h.slabs.splice(0, h.slabs.length,
    { ...h.slabs[0], id: 'other', pincode: '400050', minDistance: '0.61', maxDistance: '2.00' },
    { ...h.slabs[0], id: 'near', maxDistance: '0.60' },
    { ...h.slabs[0], id: 'fallback', minDistance: '0.61', maxDistance: '2.00', price: 30 });
  const atDistance = km => ({ ...h.input, customerLatitude: 19.07 + km / (6371 * Math.PI / 180), customerLongitude: 72.88 });
  for (const [km, expected] of [[0.59, 2000], [0.60, 2000], [0.61, 3000], [0.98, 3000]]) {
    const web = await h.api.calculateQuote(atDistance(km), 'u1');
    const mobile = await h.api.calculateQuote({ ...atDistance(km), deliveryFee: 20, total: 1 }, 'u1');
    assert.equal(web.distance.billingDistanceKm, km);
    assert.equal(web.bill.deliveryFeePaise, expected);
    assert.deepEqual(mobile.bill, web.bill);
  }
  const input = atDistance(0.98);
  const quote = await h.api.issueQuote(input, 'u1');
  const reviewed = await h.api.prepareBilling(h.req({ ...input, quoteId: quote.quoteId, idempotencyKey: 'delivery-098' }));
  const placed = await h.api.insertBilledOrder({ ...reviewed.values, id: 'delivery-098', userId: 'u1', paymentStatus: 'pending' });
  assert.equal(placed.deliveryFee, 30);
  assert.equal(placed.total, quote.bill.payablePaise / 100);
  assert.equal(placed.billingSnapshot.bill.deliveryFeePaise, 3000);
});

test('exact pincode overrides global rates independent of order and ambiguous rates stop checkout', async () => {
  const h = harness();
  const global = { ...h.slabs[0], pincode: null };
  const exact = { ...global, id: 'exact', pincode: '400070', price: 30 };
  h.slabs.splice(0, h.slabs.length, global, exact, { ...exact, id: 'disabled', price: 5, isActive: false });
  for (let round = 0; round < 2; round++) {
    const result = await h.api.calculateQuote(h.input, 'u1');
    assert.equal(result.bill.deliveryFeePaise, 3000);
    h.slabs.reverse();
  }
  h.slabs.push({ ...exact, id: 'overlap', price: 40 });
  await assert.rejects(h.api.calculateQuote(h.input, 'u1'), error => error.status === 503 && error.code === 'PRICING_UNAVAILABLE');
  h.slabs.splice(0, h.slabs.length, { ...exact, pincode: '400050' });
  await assert.rejects(h.api.calculateQuote(h.input, 'u1'), error => error.code === 'OUTSIDE_ZONE');
});

test('existing slabs that touch keep the shared endpoint in the lower distance range', async () => {
  const h = harness();
  h.config.enableRoadDistanceMultiplier = false;
  const near = { ...h.slabs[0], maxDistance: '0.60' };
  const far = { ...near, id: 'far', minDistance: '0.60', maxDistance: '2.00', price: 30 };
  h.slabs.splice(0, h.slabs.length, far, near);
  const atDistance = km => ({ ...h.input, customerLatitude: 19.07 + km / (6371 * Math.PI / 180), customerLongitude: 72.88 });
  assert.equal((await h.api.calculateQuote(atDistance(0.60), 'u1')).bill.deliveryFeePaise, 2000);
  assert.equal((await h.api.calculateQuote(atDistance(0.61), 'u1')).bill.deliveryFeePaise, 3000);
});

test('coupon and wallet reconcile and client discount is ignored',async()=>{const h=harness();h.product.price=200;const q=await h.api.calculateQuote({...h.input,couponCode:'SAVE',useWallet:true,discount:999},'u1');assert.equal(q.bill.discountPaise,1000);assert.equal(q.bill.walletCreditPaise,5000);assert.equal(q.bill.payablePaise,16400);});
test('expired and changed quotes require review before an order can be inserted',async()=>{const h=harness();const q=await h.api.issueQuote(h.input,'u1');h.quotes[0].expiresAt=new Date(0);await assert.rejects(h.api.prepareBilling(h.req({...h.input,quoteId:q.quoteId})),e=>e.code==='QUOTE_EXPIRED'&&!!e.quote);assert.equal(h.orders.length,0);const fresh=await h.api.issueQuote(h.input,'u1');h.config.platformFeeBelow100=20;await assert.rejects(h.api.prepareBilling(h.req({...h.input,quoteId:fresh.quoteId})),e=>e.code==='PRICE_CHANGED');});
test('changed address inputs and invalid coordinates never reuse quotes',async()=>{const h=harness();const q=await h.api.issueQuote(h.input,'u1');await assert.rejects(h.api.prepareBilling(h.req({...h.input,address:'Other flat',quoteId:q.quoteId})),e=>e.code==='QUOTE_INPUT_CHANGED');await assert.rejects(h.api.calculateQuote({...h.input,customerLatitude:null},'u1'));});
test('order snapshot, idempotency retry and conflicting request',async()=>{const h=harness();const q=await h.api.issueQuote(h.input,'u1');const body={...h.input,quoteId:q.quoteId,idempotencyKey:'fixture-key-1'};const prepared=await h.api.prepareBilling(h.req(body));const payload={...prepared.values,id:'o1',userId:'u1',paymentStatus:'pending'};const results=await Promise.all([h.api.insertBilledOrder(payload),h.api.insertBilledOrder(payload)]);assert.equal(h.orders.length,1);assert.equal(results[0].total,q.bill.payablePaise/100);assert.deepEqual(results[0].billingSnapshot.bill,q.bill);assert.equal((await h.api.prepareBilling(h.req(body))).existing.id,'o1');await assert.rejects(h.api.prepareBilling(h.req({...body,address:'changed'})),e=>e.code==='IDEMPOTENCY_CONFLICT');});
test('last scheduled slot replays the original checkout after concurrent admission', async () => {
  const h = harness(2);
  const quote = await h.api.issueQuote(h.input, 'u1');
  const body = { ...h.input, quoteId: quote.quoteId, idempotencyKey: 'phase6-scheduled-replay' };
  const [first, retry] = await Promise.all([h.api.prepareBilling(h.req(body)), h.api.prepareBilling(h.req(body))]);
  const [firstPayload, retryPayload] = [first, retry].map(({ values }) => ({
    ...values, id: 'last-slot-order', userId: 'u1', paymentStatus: 'pending',
  }));
  let capacityChecks = 0;
  const admitNewOrder = async () => {
    capacityChecks++;
    if (h.orders.length >= 1) throw new Error('This delivery slot is fully booked.');
  };
  const place = payload => h.db.transaction(tx => h.api.insertBilledOrder(payload, tx, false, admitNewOrder));
  const [saved, replayed] = await Promise.all([place(firstPayload), place(retryPayload)]);
  assert.equal(saved.id, replayed.id);
  assert.equal(replayed._billingReplay, true);
  assert.equal(replayed.total, quote.bill.payablePaise / 100);
  assert.equal((await place({ ...retryPayload, billingIdempotencyKey: null }))._billingReplay, true);
  await assert.rejects(place({ ...retryPayload, billingRequestHash: 'different-basket' }), { code: 'IDEMPOTENCY_CONFLICT' });
  assert.equal(capacityChecks, 1);

  const anotherQuote = await h.api.issueQuote(h.input, 'u1');
  const another = await h.api.prepareBilling(h.req({ ...h.input, quoteId: anotherQuote.quoteId, idempotencyKey: 'phase6-other-slot-customer' }));
  await assert.rejects(place({ ...firstPayload, ...another.values, id: 'other-order' }), /slot is fully booked/);
  assert.equal(capacityChecks, 2);
  assert.equal(h.orders.length, 1);
});
test('concurrent orders cannot reserve more wallet than the customer owns',async()=>{const h=harness();h.product.price=200;const body={...h.input,useWallet:true};const q1=await h.api.issueQuote(body,'u1'),q2=await h.api.issueQuote(body,'u1');const a=await h.api.prepareBilling(h.req({...body,quoteId:q1.quoteId,idempotencyKey:'fixture-key-a'})),b=await h.api.prepareBilling(h.req({...body,quoteId:q2.quoteId,idempotencyKey:'fixture-key-b'}));const r=await Promise.allSettled([h.api.insertBilledOrder({...a.values,id:'a',userId:'u1',paymentStatus:'pending'}),h.api.insertBilledOrder({...b.values,id:'b',userId:'u1',paymentStatus:'pending'})]);assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.ok(['WALLET_CHANGED','PRICE_CHANGED'].includes(r.find(x=>x.status==='rejected').reason.code));});
test('guest requests never receive wallet eligibility from an unverified number',async()=>{const h=harness();h.product.price=200;const q=await h.api.calculateQuote({...h.input,useWallet:true,phone:'9000000000',userId:'u1'},'guest');assert.equal(q.bill.walletCreditPaise,0);assert.throws(()=>h.api.billingOwner({headers:{authorization:'Bearer invalid'}}));});

test('legacy bonus input does not reduce a new quote and wallet still applies',async()=>{
 const h=harness();h.product.price=200;
 const q=await h.api.calculateQuote({...h.input,useBonus:true,useWallet:true},'u1');
 assert.equal(q.bill.bonusCreditPaise,0);assert.equal(q.bill.walletCreditPaise,5000);assert.equal(q.bill.payablePaise,17400);
});
test('verified referral is bound to the created order, keeps its total and survives retries',async()=>{
 const h=harness();const q=await h.api.issueQuote(h.input,'u1');
 const body={...h.input,quoteId:q.quoteId,idempotencyKey:'verified-referral-order',referralCode:' ref-a '};
 const p=await h.api.prepareBilling(h.req(body));
 const payload={...p.values,referralCode:p.referralCode,userId:'u1',paymentStatus:'pending'};
 const [first,second]=await Promise.all([h.api.insertBilledOrder(payload),h.api.insertBilledOrder(payload)]);
 assert.equal(first.id,second.id);assert.equal(first.total,q.bill.payablePaise/100);
 assert.equal(first.billingSnapshot.referralPolicy,'delivered-wallet');
 assert.deepEqual(h.attributions,[{code:'REF-A',id:'u1',subtotal:q.bill.subtotalPaise/100,orderId:first.id}]);
 await assert.rejects(h.api.prepareBilling(h.req({...body,referralCode:'REF-B'})),e=>e.code==='IDEMPOTENCY_CONFLICT');
});
test('saved subscription amount accepts zero and refuses advertised-price fallback',()=>{const fs=require('fs'),ts=require('typescript');const m={exports:{}};new Function('exports','module',ts.transpileModule(fs.readFileSync(path.join(root,'shared/billing.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(m.exports,m);assert.equal(m.exports.savedSubscriptionAmount({finalAmount:0,price:1200}),0);assert.equal(m.exports.savedSubscriptionAmount({finalAmount:900,price:1200}),900);assert.throws(()=>m.exports.savedSubscriptionAmount({price:1200}));});

test('existing product offer field is a fixed rupee discount',async()=>{const h=harness();h.product.price=99;h.product.offerPercentage=10;const q=await h.api.calculateQuote({...h.input,items:[{id:'p',quantity:3}]},'u1');assert.equal(q.bill.subtotalPaise,26700);assert.equal(q.items[0].price,89);const created=await h.api.prepareBilling(h.req({...h.input,items:[{id:'p',quantity:3}],quoteId:(await h.api.issueQuote({...h.input,items:[{id:'p',quantity:3}]},'u1')).quoteId}));assert.equal(created.values.subtotal,267);});

test('HTTP quote endpoint returns the same authoritative bill for web and mobile JSON requests',async()=>{const express=require('express'),h=harness(),app=express();app.use(express.json());h.api.registerBillingQuoteRoute(app);const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));try{const url='http://127.0.0.1:'+server.address().port+'/api/checkout/quote';const send=body=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer valid'},body:JSON.stringify(body)});const web=await send(h.input),mobile=await send({...h.input,total:999,deliveryFee:999});assert.equal(web.status,200);assert.equal(web.headers.get('cache-control'),'no-store');assert.deepEqual((await web.json()).bill,(await mobile.json()).bill);const invalid=await send({...h.input,customerLatitude:null});assert.equal(invalid.status,400);assert.equal((await invalid.json()).code,'INVALID_ADDRESS');}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}});

function jsonbRoundTrip(value){
 const parsed=JSON.parse(JSON.stringify(value));
 function reorder(entry){
  if(Array.isArray(entry))return entry.map(reorder);
  if(entry&&typeof entry==='object')return Object.fromEntries(Object.keys(entry).sort().reverse().map(key=>[key,reorder(entry[key])]));
  return entry;
 }
 return reorder(parsed);
}
test('unchanged quote survives JSONB key reordering through preparation and insertion',async()=>{
 const h=harness();
 const quote=await h.api.issueQuote(h.input,'u1');
 h.quotes[0].data=jsonbRoundTrip(h.quotes[0].data);
 const prepared=await h.api.prepareBilling(h.req({...h.input,quoteId:quote.quoteId,idempotencyKey:'jsonb-retry-key'}));
 const order=await h.api.insertBilledOrder({...prepared.values,id:'jsonb-order',userId:'u1',paymentStatus:'pending'});
 assert.equal(order.total,quote.bill.payablePaise/100);
});
test('JSONB reordered quote still rejects real price changes',async()=>{
 const h=harness();const q=await h.api.issueQuote(h.input,'u1');h.quotes[0].data=jsonbRoundTrip(h.quotes[0].data);h.product.price=101;
 await assert.rejects(h.api.prepareBilling(h.req({...h.input,quoteId:q.quoteId})),e=>e.code==='PRICE_CHANGED');
});
test('wallet uses the admin cap and returns the same applicable amount before and after selection',async()=>{
 const h=harness();h.product.price=200;h.user.walletBalance=1000;h.walletSettings.maxUsagePerOrder=10;
 const unchecked=await h.api.calculateQuote(h.input,'u1');
 assert.equal(unchecked.wallet.maxApplicablePaise,1000);assert.equal(unchecked.bill.walletCreditPaise,0);
 const checked=await h.api.calculateQuote({...h.input,useWallet:true,walletAmountUsed:1000},'u1');
 assert.equal(checked.wallet.appliedPaise,1000);assert.equal(checked.bill.walletCreditPaise,1000);
});
test('wallet disabled, zero cap and unmet minimum apply no credit',async()=>{
 const h=harness();h.product.price=200;
 h.walletSettings.isActive=false;
 assert.equal((await h.api.calculateQuote({...h.input,useWallet:true},'u1')).bill.walletCreditPaise,0);
 h.walletSettings.isActive=true;h.walletSettings.maxUsagePerOrder=0;
 assert.equal((await h.api.calculateQuote({...h.input,useWallet:true},'u1')).wallet.eligible,false);
 h.walletSettings.maxUsagePerOrder=50;h.walletSettings.minOrderAmount=500;
 const q=await h.api.calculateQuote({...h.input,useWallet:true},'u1');assert.equal(q.bill.walletCreditPaise,0);assert.equal(q.wallet.minOrderAmountPaise,50000);assert.equal(q.wallet.eligible,false);
});

test('quote expiry and changed bill responses identify the rejected condition',async()=>{
 const h=harness();const q=await h.api.issueQuote(h.input,'u1');h.quotes[0].expiresAt=new Date(0);
 await assert.rejects(h.api.prepareBilling(h.req({...h.input,quoteId:q.quoteId})),error=>error.code==='QUOTE_EXPIRED'&&error.details.reason==='QUOTE_EXPIRED');
 const next=await h.api.issueQuote(h.input,'u1');h.config.platformFeeBelow100=15;
 await assert.rejects(h.api.prepareBilling(h.req({...h.input,quoteId:next.quoteId})),error=>error.code==='PRICE_CHANGED'&&error.details.changedFields.includes('bill.platformFeePaise'));
});

test('real quote-to-order payload passes the actual order schema for a product without variants',async()=>{
 const h=harness();const quote=await h.api.issueQuote(h.input,'u1');
 // Existing quotes may have stored null for an absent variant before this fix.
 h.quotes[0].data=jsonbRoundTrip({...h.quotes[0].data,items:h.quotes[0].data.items.map(item=>({...item,variantId:null}))});
 const prepared=await h.api.prepareBilling(h.req({...h.input,quoteId:quote.quoteId}));
 const esbuild=require('esbuild');const code=esbuild.buildSync({entryPoints:['shared/schema.ts'],bundle:true,platform:'node',format:'cjs',write:false,packages:'external'}).outputFiles[0].text;
 const m={exports:{}};new Function('require','module','exports',code)(require,m,m.exports);
 const base={...prepared.values,customerName:'Fixture Customer',phone:'9000000000',address:h.input.address,paymentStatus:'pending',status:'pending'};
 const result=m.exports.insertOrderSchema.safeParse(base);
 assert.equal(result.success,true,JSON.stringify(result.error?.flatten()));
 assert.equal(result.data.items[0].variantId,undefined);
 const legacy=m.exports.insertOrderSchema.safeParse({...base,items:base.items.map(item=>({...item,variantId:null}))});
 assert.equal(legacy.success,true,JSON.stringify(legacy.error?.flatten()));
 assert.equal(legacy.data.items[0].variantId,undefined);
 const selected=m.exports.insertOrderSchema.safeParse({...base,items:base.items.map(item=>({...item,variantId:'variant-half'}))});
 assert.equal(selected.success,true);assert.equal(selected.data.items[0].variantId,'variant-half');
 const invalid=m.exports.insertOrderSchema.safeParse({...base,items:base.items.map(item=>({...item,variantId:123}))});
 assert.equal(invalid.success,false);
});

test('11 rupee item with one rupee discount is quoted and saved at 10 per unit',async()=>{
 const h=harness();h.product.price=11;h.product.offerPercentage=1;
 const input={...h.input,items:[{id:'p',quantity:3}]};const quote=await h.api.issueQuote(input,'u1');
 assert.equal(quote.items[0].price,10);assert.equal(quote.bill.subtotalPaise,3000);
 const prepared=await h.api.prepareBilling(h.req({...input,quoteId:quote.quoteId}));
 const saved=await h.api.insertBilledOrder({...prepared.values,id:'rupee-order',userId:'u1',paymentStatus:'pending'});
 assert.equal(saved.subtotal,30);assert.equal(saved.total,quote.bill.payablePaise/100);
});
test('bundle uses its own rupee discount and zero disables the offer',async()=>{
 const h=harness();h.product.price=110;h.product.offerPercentage=5;
 const bundle=await h.api.calculateQuote({...h.input,items:[{id:'p',quantity:2}]},'u1');assert.equal(bundle.items[0].price,105);assert.equal(bundle.bill.subtotalPaise,21000);
 h.product.offerPercentage=0;assert.equal((await h.api.calculateQuote(h.input,'u1')).items[0].price,110);
 h.product.offerPercentage=200;assert.equal((await h.api.calculateQuote(h.input,'u1')).items[0].price,0);
});
test('flat product discount applies to a selected size and changed offers require review',async()=>{
 const h=harness();h.product.hasVariants=true;h.product.offerPercentage=5;
 h.variants.push({id:'half',productId:'p',price:60,name:'Half',isActive:true,isAvailable:true,stockQuantity:100});
 const input={...h.input,items:[{id:'p',variantId:'half',quantity:2}]};
 const quote=await h.api.issueQuote(input,'u1');assert.equal(quote.items[0].price,55);assert.equal(quote.bill.subtotalPaise,11000);
 h.product.offerPercentage=6;
 await assert.rejects(h.api.prepareBilling(h.req({...input,quoteId:quote.quoteId})),error=>error.code==='PRICE_CHANGED');
});

test('original prices and product savings explain discounted totals without a second deduction',async()=>{
 const h=harness();h.product.price=11;h.product.offerPercentage=1;
 const q=await h.api.calculateQuote({...h.input,items:[{id:'p',quantity:10}]},'u1');
 assert.equal(q.items[0].originalPrice,11);assert.equal(q.items[0].price,10);
 assert.equal(q.originalSubtotalPaise,11000);assert.equal(q.productSavingsPaise,1000);assert.equal(q.bill.subtotalPaise,10000);
 assert.equal(q.bill.payablePaise,q.bill.subtotalPaise+q.bill.deliveryFeePaise+q.bill.platformFeePaise-q.bill.discountPaise-q.bill.walletCreditPaise-q.bill.bonusCreditPaise);
 h.product.offerPercentage=0;const plain=await h.api.calculateQuote(h.input,'u1');assert.equal(plain.productSavingsPaise,0);assert.equal(plain.originalSubtotalPaise,plain.bill.subtotalPaise);
});

test('invalid kitchen coordinates never produce a delivery bill',async()=>{for(const latitude of [null,NaN,91]){const h=harness();h.kitchen.latitude=latitude;await assert.rejects(h.api.calculateQuote(h.input,'u1'),e=>e.code==='KITCHEN_UNAVAILABLE');}});

test('promotional units are excluded from coupon and checkout bonus, but wallet still applies', async () => {
 for (const price of [1,5]) {
 const h=harness();h.product.price=10;h.walletSettings.minOrderAmount=0;
 h.promotions.set('p',{id:'offer',promotionalPrice:price,maxDiscountedQuantity:5,maxOrderQuantity:10});
 const q=await h.api.calculateQuote({...h.input,items:[{id:'p',quantity:8}],couponCode:'SAVE',useWallet:true,useBonus:true},'u1');
 assert.equal(q.bill.subtotalPaise,(30+5*price)*100);
 assert.equal(q.couponEligibleSubtotalPaise,3000);
 assert.equal(q.bill.discountPaise,1000);
 assert.equal(q.bill.bonusCreditPaise,0);
 assert.equal(q.bill.walletCreditPaise,5000);
 assert.equal(q.bill.payablePaise,(2+5*price)*100);
 const allDiscounted=await h.api.calculateQuote({...h.input,items:[{id:'p',quantity:5}],couponCode:'SAVE'},'u1');
 assert.equal(allDiscounted.bill.discountPaise,0);
 }
});

test('phone-only sessions cannot submit a referral code', async () => {
 const h = harness();
 const body = {...h.input,useBonus:true};
 const quote = await h.api.issueQuote(body,'u1');
 const request = h.req({...body,quoteId:quote.quoteId,referralCode:"REF-A"});
 request.headers.authorization = 'Bearer phone-only';
 await assert.rejects(h.api.prepareBilling(request), error => error.code === 'REFERRAL_IDENTITY_REQUIRED');
});

test('ordinary V2 keeps one configured charge at every requested subtotal and preserves V1 waivers',async()=>{
 const h=harness(2);
 h.kitchen.chefType='home';
 h.kitchen.freeDeliveryThreshold=200;
 h.slabs[0].minOrderAmount=200;
 for(const subtotal of [80,180,200,250,500]){
  h.product.price=subtotal;
  const web=await h.api.calculateQuote(h.input,'u1');
  const mobile=await h.api.calculateQuote({...h.input,subtotal:1,deliveryFee:0,total:1},'u1');
  const estimate=await h.api.estimateOrdinaryDelivery(h.input.customerLatitude,h.input.customerLongitude,h.input.addressPincode,h.kitchen);
  assert.equal(web.bill.subtotalPaise,subtotal*100);
  assert.equal(web.bill.deliveryFeePaise,2000);
  assert.deepEqual(web.bill,mobile.bill);
  assert.equal(estimate.deliveryFee,20);
  assert.equal(estimate.deliveryPricingVersion,2);
  assert.equal(web.delivery.pricingVersion,2);
  assert.equal(web.delivery.freeDeliveryEligible,false);
  assert.equal(web.delivery.amountForFreeDeliveryPaise,0);
  assert.equal(web.privatePricing.hotelSubtotalPaise,null);
 }
 h.env.ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED=undefined;
 h.env.ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED='true';
 const legacy=await h.api.calculateQuote(h.input,'u1');
 assert.equal(legacy.delivery.pricingVersion,1);
 assert.equal(legacy.bill.deliveryFeePaise,0);
 assert.equal(legacy.delivery.freeDeliveryEligible,true);
 assert.equal(legacy.privatePricing,undefined);
});

function restaurantWithVariant(h,hotelPrice=180){
 h.kitchen.chefType='restaurant';
 h.product.hotelPrice=100;
 h.product.price=130;
 h.product.hasVariants=true;
 h.variants.push({id:'large',productId:'p',name:'Large',hotelPrice,price:240,stockQuantity:20,isActive:true,isAvailable:true});
 return {...h.input,items:[{id:'p',variantId:'large',quantity:2}]};
}

test('selected variant private agreed basis controls hotel eligibility independent of positive customer fee',async()=>{
 const h=harness(2),input=restaurantWithVariant(h);
 const issued=await h.api.issueQuote(input,'u1');
 assert.equal(issued.bill.deliveryFeePaise,2000);
 assert.equal(issued.bill.subtotalPaise,48000);
 assert.equal(issued.privatePricing,undefined);
 assert.equal(issued.items[0].hotelPrice,undefined);
 const original=h.quotes[0].data.privatePricing;
 assert.equal(original.hotelSubtotalPaise,36000);
 assert.equal(original.taxComponents,null);
 assert.deepEqual(original.lines[0],{
  productId:'p',variantId:'large',quantity:2,source:'variant',agreedUnitPricePaise:18000,agreedLinePricePaise:36000,
  originalCustomerLinePaise:48000,soldCustomerLinePaise:48000,menuMarkupPaise:12000,
 });
 assert.equal(h.api.hotelMinimumEligibility(original.hotelSubtotalPaise,36000),'met');
 assert.equal(h.api.hotelMinimumEligibility(original.hotelSubtotalPaise,36100),'below_minimum');
 h.variants[0].hotelPrice=190;
 const placed=await h.api.prepareBilling(h.req({...input,quoteId:issued.quoteId,idempotencyKey:'variant-private-quote'}));
 assert.equal(placed.quote.privatePricing,undefined);
 const order=await h.api.insertBilledOrder({...placed.values,id:'variant-order',userId:'u1',paymentStatus:'pending'});
 assert.equal(order.billingQuoteId,issued.quoteId);
 assert.equal(order.billingSnapshot.privatePricing,undefined);
 assert.equal(order.billingSnapshot.delivery.rate.id,'s1');
 assert.equal(order.total,issued.bill.payablePaise/100);
 assert.equal(h.quotes[0].data.privatePricing.hotelSubtotalPaise,36000);
});

test('two items at manual ₹110 keep ₹100 per item as the agreed Hotel basis',async()=>{
 const h=harness(2);
 h.kitchen.chefType='restaurant';
 Object.assign(h.product,{hotelPrice:100,price:110,offerPercentage:0});
 const input={...h.input,items:[{id:'p',quantity:2}]};
 const issued=await h.api.issueQuote(input,'u1');
 const basis=h.quotes[0].data.privatePricing;
 assert.equal(issued.bill.subtotalPaise,22000);
 assert.equal(basis.hotelSubtotalPaise,20000);
 assert.equal(basis.lines[0].menuMarkupPaise,2000);
 assert.equal(issued.bill.deliveryFeePaise,2000);
 assert.equal(issued.privatePricing,undefined);
});
test('missing or invalid variant hotel amounts never inherit parent or become zero',async()=>{
 const h=harness(2),input=restaurantWithVariant(h);
 for(const hotelPrice of [null,0,-1,'0x64','1.005',' 180 ','45rupees',{}]){
  h.variants[0].hotelPrice=hotelPrice;
  const quote=await h.api.calculateQuote(input,'u1');
  assert.equal(quote.privatePricing.lines[0].agreedUnitPricePaise,null);
  assert.equal(quote.privatePricing.hotelSubtotalPaise,null);
  assert.equal(h.api.hotelMinimumEligibility(quote.privatePricing.hotelSubtotalPaise,10000),'unavailable');
  assert.equal(quote.bill.subtotalPaise,48000);
  assert.equal(quote.bill.deliveryFeePaise,2000);
 }
});

test('mixed product and variant quantities, markups and discounts stay distinct',async()=>{
 const h=harness(2),input=restaurantWithVariant(h);
 h.products.push({...h.product,id:'side',name:'Side',hasVariants:false,hotelPrice:55,price:90,offerPercentage:10});
 input.items.push({id:'side',quantity:3});
 const quote=await h.api.calculateQuote(input,'u1');
 assert.equal(quote.privatePricing.hotelSubtotalPaise,52500);
 assert.equal(quote.originalSubtotalPaise,75000);
 assert.equal(quote.bill.subtotalPaise,72000);
 assert.deepEqual(quote.privatePricing.lines.map(l=>[l.quantity,l.menuMarkupPaise,l.soldCustomerLinePaise]),[[2,12000,48000],[3,10500,24000]]);
});

test('valid coupons and wallet tender preserve a positive delivery fee even at zero external payable',async()=>{
 const h=harness(2);
 h.config.platformFeeEnabled=false;
 h.product.price=80;
 h.user.walletBalance=120;
 h.walletSettings.maxUsagePerOrder=120;
 h.walletSettings.minOrderAmount=0;
 const quote=await h.api.calculateQuote({...h.input,couponCode:'SAVE',useWallet:true},'u1');
 assert.equal(quote.bill.deliveryFeePaise,2000);
 assert.equal(quote.bill.discountPaise,1000);
 assert.equal(quote.bill.walletCreditPaise,9000);
 assert.equal(quote.bill.payablePaise,0);
});

test('V2 fails closed for missing, malformed, conflicting, or explicit zero rates',async()=>{
 for(const [scenario,change] of [
  ['missing',h=>h.slabs.splice(0)],
  ['invalid price',h=>h.slabs[0].price=-1],
  ['invalid range',h=>h.slabs[0].maxDistance='unknown'],
  ['sub-paise price',h=>h.slabs[0].price=1.001],
  ['conflict',h=>h.slabs.push({...h.slabs[0],id:'overlap',maxDistance:'2'})],
  ['explicit zero',h=>h.slabs[0].price=0],
 ]){
  const h=harness(2);
  change(h);
  await assert.rejects(h.api.calculateQuote(h.input,'u1'),e=>e.status===503&&e.code==='PRICING_UNAVAILABLE',scenario);
  await assert.rejects(h.api.estimateOrdinaryDelivery(h.input.customerLatitude,h.input.customerLongitude,h.input.addressPincode,h.kitchen),
   e=>e.status===503&&e.code==='PRICING_UNAVAILABLE',scenario);
 }
 const h=harness(2);
 h.slabs[0].minDistance='2';
 await assert.rejects(h.api.calculateQuote(h.input,'u1'),e=>e.code==='OUTSIDE_ZONE');
 await assert.rejects(h.api.estimateOrdinaryDelivery(null,null,'400070',h.kitchen),e=>e.code==='INVALID_ADDRESS');
});

test('V2 preserves pincode precedence and inclusive lower rate at the distance boundary',async()=>{
 const h=harness(2);
 h.config.enableRoadDistanceMultiplier=false;
 h.slabs.splice(0,h.slabs.length,
  {...h.slabs[0],id:'global',maxDistance:'5',price:30},
  {...h.slabs[0],id:'local-lower',pincode:'400070',maxDistance:'1',price:32},
  {...h.slabs[0],id:'local-upper',pincode:'400070',minDistance:'1',maxDistance:'2',price:36},
  {...h.slabs[0],id:'other-pincode',pincode:'400071',maxDistance:'1',price:999},
 );
 const atDistance=distance=>({...h.input,customerLatitude:19.07+distance/(6371*Math.PI/180),customerLongitude:72.88});
 for (const [distance,paise,id] of [[1,3200,'local-lower'],[1.01,3600,'local-upper'],[2.01,3000,'global']]){
  const address=atDistance(distance);
  const quote=await h.api.calculateQuote(address,'u1');
  const estimate=await h.api.estimateOrdinaryDelivery(address.customerLatitude,address.customerLongitude,address.addressPincode,h.kitchen);
  assert.equal(quote.bill.deliveryFeePaise,paise);
  assert.equal(quote.delivery.rate.id,id);
  assert.equal(estimate.deliveryFee,paise/100);
 }
});

test('quote version changes are reviewed on either side of cutover even when totals match',async()=>{
 const h=harness();
 const legacy=await h.api.issueQuote(h.input,'u1');
 delete h.quotes[0].data.delivery.pricingVersion;
 h.env.ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED='true';
 const changes=expected=>e=>e.code==='PRICE_CHANGED'&&e.quote.delivery.pricingVersion===expected&&
  e.quote.bill.payablePaise===legacy.bill.payablePaise&&e.details.changedFields.includes('delivery.pricingVersion');
 await assert.rejects(h.api.prepareBilling(h.req({...h.input,quoteId:legacy.quoteId})),changes(2));
 const v2=await h.api.issueQuote(h.input,'u1');
 h.env.ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED=undefined;
 await assert.rejects(h.api.prepareBilling(h.req({...h.input,quoteId:v2.quoteId})),changes(1));
});

test('V2 requires the reviewed quote and returns an unchanged already-placed order on rollback and retry',async()=>{
 const h=harness(2);
 const v2=await h.api.issueQuote(h.input,'u1');
 await assert.rejects(h.api.prepareBilling(h.req({...h.input,total:v2.bill.payablePaise/100})),
  e=>e.code==='QUOTE_REQUIRED'&&e.quote.delivery.pricingVersion===2&&e.quote.privatePricing===undefined);
 const body={...h.input,quoteId:v2.quoteId,idempotencyKey:'phase-3-idempotent',referralCode:'REF'};
 const prep=await h.api.prepareBilling(h.req(body));
 const saved=await h.api.insertBilledOrder({...prep.values,id:'phase3-order',userId:'u1',referralCode:'REF',paymentStatus:'pending'});
 h.env.ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED=undefined;
 h.product.price=600;
 assert.deepEqual((await h.api.prepareBilling(h.req(body))).existing,saved);
 assert.equal(saved.total,v2.bill.payablePaise/100);
 assert.equal(saved.deliveryFee,20);
 assert.equal(h.orders.length,1);
 assert.deepEqual(h.attributions,[{code:'REF',id:'u1',subtotal:99,orderId:'phase3-order'}]);
});

test('V2 revalidates changed prices and selected rate metadata before order insertion',async()=>{
 const h=harness(2),quote=await h.api.issueQuote(h.input,'u1');
 const input={...h.input,quoteId:quote.quoteId,idempotencyKey:'phase-3-review'};
 h.product.price=100;
 await assert.rejects(h.api.prepareBilling(h.req(input)),e=>e.code==='PRICE_CHANGED'&&e.quote.bill.subtotalPaise===10000);
 h.product.price=99;
 const prepared=await h.api.prepareBilling(h.req(input));
 h.slabs[0].id='s-replacement';
 await assert.rejects(h.api.insertBilledOrder({...prepared.values,id:'phase3-no-insert',userId:'u1',paymentStatus:'pending'}),
  e=>e.code==='PRICE_CHANGED'&&e.details.changedFields.includes('delivery.rate'));
 assert.equal(h.orders.length,0);
});

test('both existing V2 estimate HTTP handlers use strict authoritative rates and exact amounts',async()=>{
 const h=harness(2);
 const source=fs.readFileSync(path.join(root,'server/routes.ts'),'utf8');
 const tree=ts.createSourceFile('routes.ts',source,ts.ScriptTarget.Latest,true);
 const paths=['/api/calculate-delivery','/api/calculate-delivery-fee'];
 const handlers=new Map();
 function visit(node){
  if(ts.isCallExpression(node)&&node.expression.getText(tree)==='app.post'&&
     ts.isStringLiteral(node.arguments[0])&&paths.includes(node.arguments[0].text)){
   const module={exports:null};
   const callback=node.arguments[1].getText(tree);
   const output=ts.transpileModule('module.exports = '+callback,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
   new Function('module','ordinaryDeliveryPricingVersion','storage','estimateOrdinaryDelivery','BillingError','billingFailure','paise',output)(
    module,()=>2,{getChefById:async()=>h.kitchen},h.api.estimateOrdinaryDelivery,h.api.BillingError,h.api.billingFailure,value=>Math.round(Number(value)*100),
   );
   handlers.set(node.arguments[0].text,module.exports);
  }
  ts.forEachChild(node,visit);
 }
 visit(tree);
 assert.equal(handlers.size,2);
 const request=body=>({body});
 const response=()=>({statusCode:200,setHeader(){},status(s){this.statusCode=s;return this;},json(body){this.body=body;return this;}});
 const {chefId,addressPincode,customerLatitude,customerLongitude}=h.input;
 const cases=[
  {chefId,addressPincode,latitude:customerLatitude,longitude:customerLongitude,subtotal:500},
  {chefId,addressPincode,customerLatitude,customerLongitude,orderAmount:0.10},
 ];
 for(const [index,route] of paths.entries()){
  h.slabs[0].price=index===0?30:0.2;
  const handler=handlers.get(route);
  const res=response();
  await handler(request(cases[index]),res);
  assert.equal(res.statusCode,200);
  assert.equal(res.body.deliveryPricingVersion,2);
  assert.equal(res.body.deliveryFee,index===0?30:0.2);
  assert.equal(res.body.freeDeliveryEligible,false);
  if(index===1) assert.equal(res.body.breakdown.total,0.3);
  h.slabs[0].price=0;
  const blocked=response();
  await handler(request(cases[index]),blocked);
  assert.equal(blocked.statusCode,503);
  assert.equal(blocked.body.code,'PRICING_UNAVAILABLE');
  assert.equal(blocked.body.deliveryFee,undefined);
 }
});

test('opted-in Phase 4 enrollment uses the existing billing transaction and does not replay', async () => {
 const enrolled = [];
 const snapshot = {
  version: 1, chefId: 'c', customerFeePaise: 2000, customerPayablePaise: 13100,
  platformFallback: { riderPayoutPaise: 2200 },
 };
 const h = harness(2, {
  './hybridDeliveryPolicyResolver': { resolveHybridForOrder: async (tx, quoteId, data) => {
   assert.equal(tx, h.db);
   assert.equal(quoteId, h.quotes[0].id);
   assert.equal(data.bill.deliveryFeePaise, snapshot.customerFeePaise);
   return snapshot;
  } },
  './hybridDeliveryEngine': { enrollHybridDelivery: async (tx, orderId, resolved) => {
   assert.equal(tx, h.db);
   assert.equal(h.orders[0].billingSnapshot.hybridDeliveryVersion, 1);
   assert.equal(h.orders[0].deliveryPartnerPayout, null);
   assert.equal(h.orders[0].total, snapshot.customerPayablePaise / 100);
   enrolled.push({orderId, resolved});
  } },
 });
 h.env.ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED = 'true';
 const quote = await h.api.issueQuote(h.input, 'u1');
 const body = {...h.input, quoteId: quote.quoteId, idempotencyKey: 'phase4-tx-check'};
 const prepared = await h.api.prepareBilling(h.req(body));
 const payload = {...prepared.values, id:'hybrid-order', userId:'u1', paymentStatus:'pending'};
 await h.api.insertBilledOrder(payload);
 await h.api.insertBilledOrder(payload);
 assert.deepEqual(enrolled, [{orderId:'hybrid-order', resolved:snapshot}]);
 assert.equal(h.orders.length,1);
 assert.deepEqual(h.orders[0].billingSnapshot.bill, quote.bill);
 assert.equal(h.orders[0].billingSnapshot.agreements, undefined);
});

test('Phase 4 failure after insert rolls back the order and keeps customer bill unchanged', async () => {
 const h = harness(2, {
  './hybridDeliveryPolicyResolver': { resolveHybridForOrder: async () => ({version:1, platformFallback:null}) },
  './hybridDeliveryEngine': { enrollHybridDelivery: async () => { throw Error('execution insert failed'); } },
 });
 h.env.ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED = 'true';
 const realTransaction = h.db.transaction;
 h.db.transaction = run => realTransaction(async tx => {
  const count = h.orders.length;
  try { return await run(tx); }
  catch (err) { h.orders.length = count; throw err; }
 });
 const quote = await h.api.issueQuote(h.input, 'u1');
 const prepared = await h.api.prepareBilling(h.req({...h.input, quoteId:quote.quoteId, idempotencyKey:'phase4-fails-atomically'}));
 await assert.rejects(h.api.insertBilledOrder({...prepared.values, id:'rolled-back-order', userId:'u1', paymentStatus:'pending'}), /execution insert failed/);
 assert.equal(h.orders.length, 0);
 assert.deepEqual(h.quotes[0].data.bill, quote.bill);
});

test('Direct preview matches guest checkout for delivery versions, offers and variants',async()=>{
 for(const mode of [1,2])for(const variant of [true,false]){
  const h=harness(mode);
  if(variant)h.variants.push({id:'half',productId:'p',name:'Half',price:60,isAvailable:true,isActive:true,stockQuantity:10});
  else h.promotions.set('p',{id:'offer',promotionalPrice:70,maxDiscountedQuantity:5,maxOrderQuantity:10});
  const items=[{id:'p',quantity:2,...(variant?{variantId:'half'}:{})}];
  const web=await h.api.issueQuote({...h.input,items},'guest');
  const direct=await h.api.issueQuote({...h.input,address:undefined,items:[{...items[0],price:1}],total:1},'guest','direct-test');
  for(const key of ['bill','delivery','tax','items','productSavingsPaise'])assert.deepEqual(direct[key],web[key]);
  assert.equal(h.quotes.at(-1).owner,'direct-preview:direct-test');
  assert.equal(direct.paymentAccessToken,undefined);
  assert.equal(h.orders.length,0);
 }
});

test('GST registry failures cannot become an untaxed quote',async()=>{
 const h=harness();
 h.db.execute=async()=>{throw new Error('registry unavailable')};
 await assert.rejects(h.api.calculateQuote(h.input,'u1'),/GST configuration could not be verified/);
});
