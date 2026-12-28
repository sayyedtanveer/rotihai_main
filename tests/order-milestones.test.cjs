const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve('.'),user=process.env.ROTIHAI_TEST_MOBILE_ROOT || path.resolve(root,'../rotihai-user'),chef=process.env.ROTIHAI_TEST_CHEF_ROOT || path.resolve(root,'../RotiHaiMobileApp');
const clone=x=>x==null?x:JSON.parse(JSON.stringify(x));
function ast(file){return ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,file.endsWith('x')?ts.ScriptKind.TSX:ts.ScriptKind.TS)}
function find(sf,p){let out;function walk(n){if(!out&&p(n))out=n;ts.forEachChild(n,walk)}walk(sf);assert.ok(out,'Source node exists: '+sf.fileName);return out}
function compile(src,deps){return new Function(...Object.keys(deps),'return '+ts.transpileModule('('+src+')',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(...Object.values(deps))}
function method(name,deps){const sf=ast('server/storage.ts'),n=find(sf,n=>ts.isMethodDeclaration(n)&&n.name.getText(sf)===name&&n.body);return compile('async function('+n.parameters.map(p=>p.getText(sf)).join(',')+')'+n.body.getText(sf),deps)}
function callback(file,verb,route,deps){const sf=ast(file),call=find(sf,n=>ts.isCallExpression(n)&&n.expression.getText(sf)==='app.'+verb&&n.arguments[0]?.text===route);return compile(call.arguments.at(-1).getText(sf),deps)}
const phase4Marker = sourceFunction('server/hybridDeliveryEngine.ts','hybridManaged',{});
function moduleOf(file,imports={}){const module={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(key=>{assert.ok(key in imports,'Only fixture imports allowed: '+key);return imports[key]},module,module.exports);return module.exports}
const web=moduleOf('client/src/lib/orderPresentation.ts',{'@shared/checkoutTaxSchema':moduleOf('shared/checkoutTaxSchema.ts',{zod:require('zod')}),'@shared/offerPricing':{formatOfferQuantities:()=>''}}),mobile=fs.existsSync(user+'/src/application/user/orders/orderPresentation.ts')?moduleOf(user+'/src/application/user/orders/orderPresentation.ts'):null,rules=mobile?moduleOf(user+'/src/application/user/orders/orderRules.ts',{'./orderPresentation':mobile}):null,kitchen=fs.existsSync(chef+'/src/presentation/partner/operations.ts')?moduleOf(chef+'/src/presentation/partner/operations.ts'):null;
function fixture(patch={}){
 let order={id:'order-fixture',chefId:'chef-fixture',userId:'customer-fixture',status:'accepted_by_chef',paymentStatus:'confirmed',assignedTo:null,preparedAt:null,deliveryAcceptedAt:null,deliveryDate:'2026-12-01',deliveryTime:'13:30',deliveryInstructions:' Gate B.\nCall once. ',items:[{id:'food-fixture',name:'Fixture food',quantity:1,variantId:'size-fixture',variantName:'Large',price:59,hotelPrice:42,specialInstructions:' Less spicy.\nPack separately. '}],total:59,...patch};
 let driver={id:'driver-fixture',name:'Fixture Driver',phone:'0000000000',status:'available',isActive:true,totalDeliveries:0};
 const events=[],calls={referral:0,driverWrites:0,transactions:0};let tick=0,onWrite,failCounter=false;
 const columns=kind=>new Proxy({_kind:kind},{get:(t,k)=>k in t?t[k]:{key:k,table:kind}}),orders=columns('order'),deliveryPersonnel=columns('driver');
 const eq=(col,value)=>row=>row[col.key]===value,and=(...conds)=>row=>conds.filter(Boolean).every(fn=>fn(row)),isNull=col=>row=>row[col.key]==null,inArray=(col,values)=>row=>values.includes(row[col.key]),sql=(parts,...args)=>({parts:[...parts],args});
 function value(input,row){
  if(!input||!input.parts)return input;
  const text=input.parts.join('');
  if(text.startsWith('coalesce('))return row[input.args[0].key]??new Date(Date.UTC(2026,11,1,5,0,tick++)).toISOString();
  if(text.includes('+ 1'))return row[input.args[0].key]+1;
  if(text.startsWith('case when')){
   if(text.includes(' or '))return row.status==='prepared'||row.preparedAt!=null?'prepared':'accepted_by_chef';
   if(input.args.some(x=>x?.key==='deliveryAcceptedAt'))return row.status==='accepted_by_delivery'&&row.deliveryAcceptedAt==null?row.status:input.args.at(-1);
   return row.status==='prepared'&&row.preparedAt==null?'prepared':input.args.at(-1);
  }
  throw Error('Unmodeled SQL expression: '+text);
 }
 const db={transaction:async work=>{calls.transactions++;const before={order:clone(order),driver:clone(driver)};try{return await work(db)}catch(e){order=before.order;driver=before.driver;throw e}}};
 db.select=()=>({from:table=>({where:predicate=>({for:async()=>{const row=table._kind==='order'?order:driver;return predicate(row)?[clone(row)]:[]}})})});
 db.update=table=>({set(patch){return {where(condition){const execute=()=>{
  if(table._kind==='order'&&onWrite){const run=onWrite;onWrite=undefined;run(order)}
  const row=table._kind==='order'?order:driver;if(!condition(row))return [];
  if(table._kind==='driver'){calls.driverWrites++;if(failCounter&&patch.totalDeliveries)throw Error('fixture counter failure')}
  const evaluated=Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,value(v,row)]));Object.assign(row,evaluated);return [clone(row)];
 };return {returning:async()=>execute(),then:(ok,bad)=>Promise.resolve().then(execute).then(ok,bad)}}}}});
 const quiet={log(){},warn(){},error(){}},deps={db,orders,deliveryPersonnel,eq,and,isNull,inArray,sql,console:quiet};
 const storage={getOrderById:async()=>clone(order),getChefById:async()=>({isActive:true}),getDeliveryPersonnelById:async()=>clone(driver),getAllDeliveryPersonnel:async()=>[],getProductById:async()=>undefined,mapOrder:clone,completeReferralOnFirstOrder:async()=>{calls.referral++;return null}};
 for(const name of ['updateOrderStatus','assignOrderToDeliveryPerson','updateOrderPickup','updateOrderDelivery'])storage[name]=method(name,deps);
 const shared={...deps,storage,hybridManaged:phase4Marker,partnerOrderView:moduleOf('server/partnerOrderView.ts').partnerOrderView,broadcastOrderUpdate:o=>events.push(clone(o)),broadcastPreparedOrderToAvailableDelivery:async()=>{},cancelPreparedOrderTimeout(){},broadcastWalletUpdate(){},broadcastOrderClaimed:async()=>{},sendDeliveryAvailableNotification:async()=>0};
 const handlers={adminStatus:callback('server/adminRoutes.ts','patch','/api/admin/orders/:id/status',shared),chefAccept:callback('server/partnerRoutes.ts','post','/api/partner/orders/:orderId/accept',shared),ready:callback('server/partnerRoutes.ts','patch','/api/partner/orders/:orderId/status',shared)};
 for(const action of ['accept','reject','pickup','deliver'])handlers[action]=callback('server/deliveryRoutes.ts','post','/api/delivery/orders/:id/'+action,shared);
 async function call(action,driverId=driver.id,chefId=order.chefId){let code=200,body;const res={status(n){code=n;return this},json(v){body=clone(v);return this}};await handlers[action]({params:{id:order.id,orderId:order.id},body:{status:'prepared',reason:'Fixture reason'},partner:{chefId,partnerId:'partner-fixture'},delivery:{deliveryId:driverId}},res);return {code,body}}
 return {get order(){return order},get driver(){return driver},storage,call,events,calls,set race(fn){onWrite=fn},set failCounter(v){failCounter=v}};
}
const assigned={assignedTo:'driver-fixture',deliveryPersonName:'Fixture Driver',deliveryPersonPhone:'0000000000'};
test('Ready → assignment → acceptance retains kitchen completion across all existing read helpers',async()=>{const f=fixture();assert.equal((await f.call('ready')).code,200);const prepared=f.order.preparedAt;await f.storage.assignOrderToDeliveryPerson(f.order.id,f.driver.id);assert.equal(f.order.status,'prepared');assert.equal((await f.call('accept')).code,200);assert.equal(f.order.preparedAt,prepared);assert.ok(f.order.deliveryAcceptedAt);if(kitchen){assert.equal(kitchen.matchesOrder(f.order,'ready',null),true);assert.equal(kitchen.matchesOrder(f.order,'preparing',null),false);assert.equal(kitchen.canMarkOrderReady(f.order),false);}if(mobile)assert.equal(web.orderStatusLabel(f.order),mobile.orderStatusLabel(f.order));assert.match(web.orderStatusLabel(f.order),/Ready.*driver accepted/);});
test('early acceptance → Chef Ready retains driver acceptance and keeps the delivery assignment active',async()=>{const f=fixture(assigned);await f.call('accept');const accepted=f.order.deliveryAcceptedAt;assert.equal(f.order.preparedAt,null);assert.equal((await f.call('ready')).code,200);assert.equal(f.order.status,'prepared');assert.equal(f.order.deliveryAcceptedAt,accepted);assert.ok(f.order.preparedAt);assert.equal(web.orderMilestones(f.order).driverAccepted,true);});
test('first driver acceptance still rejects an order the Chef has not accepted',async()=>{const f=fixture({...assigned,status:'confirmed'});assert.equal((await f.call('accept')).code,400);assert.equal(f.order.deliveryAcceptedAt,null);assert.equal(f.events.length,0);});
test('acceptance requires current assignment ownership',async()=>{const f=fixture(assigned);assert.equal((await f.call('accept','other-driver')).code,403);assert.equal(f.order.status,'accepted_by_chef');});
test('legacy prepared acceptance preserves the fact without inventing its time',async()=>{const f=fixture({...assigned,status:'prepared'});await f.call('accept');assert.equal(f.order.status,'prepared');assert.equal(f.order.preparedAt,null);assert.ok(f.order.deliveryAcceptedAt);if(kitchen)assert.equal(kitchen.kitchenOrderReady(f.order),true);});
test('legacy accepted driver then Ready preserves acceptance without inventing its time',async()=>{const f=fixture({...assigned,status:'accepted_by_delivery'});await f.call('ready');assert.equal(f.order.status,'accepted_by_delivery');assert.equal(f.order.deliveryAcceptedAt,null);assert.ok(f.order.preparedAt);assert.equal(web.orderMilestones(f.order).driverAccepted,true);});
test('legacy ambiguous readiness is not reported ready by any client',()=>{const order=fixture({...assigned,status:'accepted_by_delivery'}).order;if(kitchen)assert.equal(kitchen.kitchenOrderReady(order),false);assert.equal(web.orderMilestones(order).prepared,false);if(mobile)assert.equal(mobile.orderMilestones(order).prepared,false);if(kitchen)assert.match(kitchen.kitchenOrderLabel(order),/awaiting kitchen ready/);});
test('repeat Ready leaves its timestamp and notifications unchanged',async()=>{const f=fixture();await f.call('ready');const before=clone(f.order);const events=f.events.length;await f.call('ready');assert.deepEqual(f.order,before);assert.equal(f.events.length,events);});
test('concurrent driver acceptance on legacy Prepared emits one acceptance',async()=>{
  const f=fixture({...assigned,status:'prepared',preparedAt:null});
  const results=await Promise.all([f.call('accept'),f.call('accept')]);
  assert.deepEqual(results.map(r=>r.code),[200,200]);
  assert.equal(f.events.length,1);
  assert.ok(f.order.deliveryAcceptedAt);
});
test('repeat acceptance leaves timestamp and notifications unchanged',async()=>{const f=fixture(assigned);await f.call('accept');const before=clone(f.order),events=f.events.length;await f.call('accept');assert.deepEqual(f.order,before);assert.equal(f.events.length,events);});
test('concurrent Ready and acceptance keep both milestones',async()=>{const f=fixture(assigned);const result=await Promise.all([f.call('ready'),f.call('accept')]);assert.deepEqual(result.map(x=>x.code),[200,200]);assert.ok(f.order.preparedAt);assert.ok(f.order.deliveryAcceptedAt);});
test('cancellation between acceptance read and write cannot resurrect the order',async()=>{const f=fixture(assigned);f.race=o=>o.status='cancelled';assert.equal((await f.call('accept')).code,409);assert.equal(f.order.status,'cancelled');assert.equal(f.order.deliveryAcceptedAt,null);});
test('reassignment between acceptance read and write cannot accept for the previous driver',async()=>{const f=fixture(assigned);f.race=o=>o.assignedTo='other-driver';assert.equal((await f.call('accept')).code,409);assert.equal(f.order.deliveryAcceptedAt,null);});
test('cancellation wins over a stale Chef Ready request',async()=>{const f=fixture();f.race=o=>o.status='cancelled';assert.equal((await f.call('ready')).code,409);assert.equal(f.order.preparedAt,null);});
test('assignment cannot attach a cancelled order after a stale read',async()=>{const f=fixture();f.race=o=>o.status='cancelled';await assert.rejects(f.storage.assignOrderToDeliveryPerson(f.order.id,f.driver.id));assert.equal(f.order.assignedTo,null);assert.equal(f.driver.status,'available');});
test('assignment before Chef acceptance remains forbidden in storage',async()=>{const f=fixture({status:'confirmed'});await assert.rejects(f.storage.assignOrderToDeliveryPerson(f.order.id,f.driver.id));assert.equal(f.order.assignedTo,null);});
test('duplicate assignment to the same driver is idempotent',async()=>{const f=fixture();await f.storage.assignOrderToDeliveryPerson(f.order.id,f.driver.id);const before=clone(f.order);await f.storage.assignOrderToDeliveryPerson(f.order.id,f.driver.id);assert.deepEqual(clone(f.order),before);assert.equal(f.calls.driverWrites,1);});
test('pickup retains preparation and acceptance facts, notes, schedule and prices',async()=>{const f=fixture(assigned);await f.call('accept');await f.call('ready');const before=clone(f.order);assert.equal((await f.call('pickup')).code,200);for(const key of ['preparedAt','deliveryAcceptedAt','items','deliveryDate','deliveryTime','deliveryInstructions','total'])assert.deepEqual(f.order[key],before[key],key);assert.equal(f.order.status,'out_for_delivery');});
test('existing pickup eligibility after Chef acceptance is unchanged',async()=>{const f=fixture(assigned);assert.equal((await f.call('pickup')).code,200);assert.equal(f.order.preparedAt,null);});
test('duplicate pickup does not change time or broadcast again',async()=>{const f=fixture({...assigned,status:'prepared'});await f.call('pickup');const before=clone(f.order),events=f.events.length;await f.call('pickup');assert.deepEqual(f.order,before);assert.equal(f.events.length,events);});
test('pickup loses to cancellation and cannot move the cancelled order',async()=>{const f=fixture(assigned);f.race=o=>o.status='cancelled';assert.equal((await f.call('pickup')).code,409);assert.equal(f.order.status,'cancelled');});
test('delivery requires pickup and cannot skip directly from preparing',async()=>{const f=fixture(assigned);assert.equal((await f.call('deliver')).code,409);assert.equal(f.driver.totalDeliveries,0);});
test('duplicate delivered request increments the counter and triggers referral once',async()=>{const f=fixture({...assigned,status:'out_for_delivery'});await f.call('deliver');const before=clone(f.order);await f.call('deliver');assert.deepEqual(f.order,before);assert.equal(f.driver.totalDeliveries,1);assert.equal(f.calls.referral,1);});
test('concurrent completion requests have one persisted winner and one counter increment',async()=>{const f=fixture({...assigned,status:'out_for_delivery'});const results=await Promise.all([f.call('deliver'),f.call('deliver')]);assert.deepEqual(results.map(x=>x.code),[200,200]);assert.equal(f.driver.totalDeliveries,1);assert.equal(f.calls.referral,1);});
test('counter failure rolls back the completion in the in-memory transaction fixture',async()=>{const f=fixture({...assigned,status:'out_for_delivery'});f.failCounter=true;assert.equal((await f.call('deliver')).code,500);assert.equal(f.order.status,'out_for_delivery');assert.equal(f.driver.totalDeliveries,0);});
test('delivery ownership is checked again atomically after a reassignment race',async()=>{const f=fixture({...assigned,status:'out_for_delivery'});f.race=o=>o.assignedTo='other-driver';assert.equal((await f.call('deliver')).code,409);assert.equal(f.order.status,'out_for_delivery');assert.equal(f.driver.totalDeliveries,0);});
test('driver rejection before Ready never invents prepared',async()=>{const f=fixture(assigned);await f.call('accept');assert.equal((await f.call('reject')).code,200);assert.equal(f.order.status,'accepted_by_chef');assert.equal(f.order.assignedTo,null);assert.equal(f.order.deliveryAcceptedAt,null);assert.equal(f.order.preparedAt,null);});
test('rejection after Ready retains kitchen completion and resets only current driver acceptance',async()=>{const f=fixture(assigned);await f.call('accept');await f.call('ready');const prepared=f.order.preparedAt;assert.equal((await f.call('reject')).code,200);assert.equal(f.order.status,'prepared');assert.equal(f.order.preparedAt,prepared);assert.equal(f.order.deliveryAcceptedAt,null);});
test('rejection cannot release another driver or overwrite newer cancellation',async()=>{const f=fixture({...assigned,status:'accepted_by_delivery'});f.race=o=>o.status='cancelled';assert.equal((await f.call('reject')).code,409);assert.equal(f.order.status,'cancelled');assert.equal(f.calls.driverWrites,0);});
test('customer progress does not complete Ready merely because a driver accepted',{skip:!rules},()=>{const f=fixture({...assigned,status:'accepted_by_delivery'}),rows=rules.orderProgressStates(f.order);assert.equal(rows.find(r=>r.key==='prepared').complete,false);assert.equal(rows.find(r=>r.key==='accepted_by_delivery').complete,true);assert.equal(rows.find(r=>r.current).key,'preparing');});
test('customer progress retains acceptance when the overall status becomes prepared',{skip:!rules},()=>{const order=fixture({...assigned,status:'prepared',deliveryAcceptedAt:'2026-12-01T05:00:00Z'}).order;const rows=rules.orderProgressStates(order);assert.equal(rows.find(r=>r.key==='prepared').complete,true);assert.equal(rows.find(r=>r.key==='accepted_by_delivery').complete,true);assert.equal(rules.activeOrderPresentation(order.status,order.paymentStatus,order).label,mobile.orderStatusLabel(order));});
test('invalid milestone values do not assert readiness',()=>{for(const value of ['',null,'broken']){const order={status:'accepted_by_delivery',preparedAt:value};assert.equal(web.orderMilestones(order).prepared,false);if(mobile)assert.equal(mobile.orderMilestones(order).prepared,false);}});
test('Chef acceptance requires confirmed payment',async()=>{const f=fixture({status:'confirmed',paymentStatus:'pending'});assert.equal((await f.call('chefAccept')).code,400);assert.equal(f.order.status,'confirmed');});
test('Chef cannot accept another kitchen order',async()=>{const f=fixture({status:'confirmed'});assert.equal((await f.call('chefAccept',f.driver.id,'other-chef')).code,403);assert.equal(f.order.status,'confirmed');});
test('Chef acceptance keeps the existing confirmed-order status gate',async()=>{const f=fixture({status:'pending'});assert.equal((await f.call('chefAccept')).code,400);assert.equal(f.order.status,'pending');});

function trackingProgress(order){
 const sf=ast('client/src/pages/OrderTracking.tsx'),n=find(sf,n=>ts.isVariableDeclaration(n)&&n.name.getText(sf)==='getOrderProgress'),module={exports:{}};
 const deps={orderMilestones:web.orderMilestones,savedPayment:web.savedPayment,format:()=> 'fixture-date',React:{createElement:()=>null},ShoppingBag(){},CreditCard(){},ChefHat(){},Truck(){},Home(){}};
 const fn=new Function(...Object.keys(deps),'return '+ts.transpileModule('('+n.initializer.getText(sf)+')',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText)(...Object.values(deps));return fn(order);
}
test('actual Customer Web progress retains Ready after driver acceptance',()=>{const order=fixture({...assigned,status:'accepted_by_delivery',preparedAt:'2026-12-01T05:00:00Z'}).order;assert.equal(trackingProgress(order).find(r=>r.key==='preparing').description,'Food is ready');});
test('actual Customer Web does not equate assignment with driver acceptance',()=>{const order=fixture(assigned).order,row=trackingProgress(order).find(r=>r.key==='delivery');assert.equal(row.completed,false);assert.match(row.description,/awaiting acceptance/);});
test('actual Customer Web sees driver acceptance retained under prepared',()=>{const order=fixture({...assigned,status:'prepared',deliveryAcceptedAt:'2026-12-01T05:01:00Z'}).order,row=trackingProgress(order).find(r=>r.key==='delivery');assert.equal(row.completed,true);assert.equal(row.label,'Delivery Person Accepted');});

test('generic Ready write also preserves legacy driver acceptance without a fabricated time',async()=>{const f=fixture({...assigned,status:'accepted_by_delivery'});await f.storage.updateOrderStatus(f.order.id,'prepared');assert.equal(f.order.status,'accepted_by_delivery');assert.equal(f.order.deliveryAcceptedAt,null);assert.ok(f.order.preparedAt);});
test('reject and reassign starts a fresh current-driver acceptance milestone',async()=>{const f=fixture(assigned);await f.call('accept');const first=f.order.deliveryAcceptedAt;await f.call('reject');await f.storage.assignOrderToDeliveryPerson(f.order.id,f.driver.id);assert.equal(f.order.deliveryAcceptedAt,null);await f.call('accept');assert.ok(f.order.deliveryAcceptedAt);assert.notEqual(f.order.deliveryAcceptedAt,first);});
test('Chef Ready response preserves kitchen data and strips customer/payment/delivery details',async()=>{const f=fixture({phone:'PRIVATE_FIXTURE',address:'PRIVATE_FIXTURE',billingSnapshot:{private:'PRIVATE_FIXTURE'}}),result=await f.call('ready');assert.equal(result.code,200);for(const key of ['phone','address','billingSnapshot','deliveryInstructions'])assert.equal(Object.hasOwn(result.body,key),false,key);assert.deepEqual(result.body.items,f.order.items);assert.equal(result.body.preparedAt,f.order.preparedAt);});
test('Chef acceptance response is sanitized without changing the acceptance transition',async()=>{const f=fixture({status:'confirmed',phone:'PRIVATE_FIXTURE',address:'PRIVATE_FIXTURE'}),result=await f.call('chefAccept');assert.equal(result.code,200);assert.equal(f.order.status,'accepted_by_chef');assert.equal(Object.hasOwn(result.body,'phone'),false);assert.equal(Object.hasOwn(result.body,'deliveryInstructions'),false);});
const projection=moduleOf('server/partnerOrderView.ts');
test('legacy queued Chef payload copies are redacted at every existing envelope location',()=>{const order=fixture({phone:'PRIVATE_FIXTURE',address:'PRIVATE_FIXTURE',paymentVerificationKey:'PRIVATE_FIXTURE'}).order;const value={eventType:'order_update',payload:{order,metadata:{data:order}}};const safe=projection.partnerOrderEvent('order_update',value);assert.equal(JSON.stringify(safe).includes('PRIVATE_FIXTURE'),false);assert.equal(safe.payload.order.items[0].specialInstructions,order.items[0].specialInstructions);assert.equal(safe.payload.order.deliveryDate,order.deliveryDate);});
test('projection leaves subscription channels untouched',()=>{const value={data:{id:'subscription-fixture',status:'active',chefId:'chef-fixture'}};assert.equal(projection.partnerOrderEvent('subscription_update',value),value);});
function sourceFunction(file,name,deps){const sf=ast(file),n=find(sf,n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);return compile((n.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword)?'async ':'')+'function('+n.parameters.map(p=>p.getText(sf)).join(',')+')'+n.body.getText(sf),deps)}
test('actual order-update broadcaster redacts Chef messages and preserves existing recipients',()=>{const order=fixture({...assigned,status:'accepted_by_delivery',phone:'PRIVATE_FIXTURE',address:'PRIVATE_FIXTURE'}).order,sent={},clients=new Map();for(const [key,type,extra]of [['chef','chef',{chefId:order.chefId}],['other','chef',{chefId:'other-chef'}],['admin','admin',{}],['driver','delivery',{id:order.assignedTo}],['customer','customer',{userId:order.userId}]]){sent[key]=[];clients.set(key,{type,...extra,ws:{send:value=>sent[key].push(JSON.parse(value))}})}const fn=sourceFunction('server/websocket.ts','broadcastOrderUpdate',{clients,hybridManaged:phase4Marker,partnerOrderView:projection.partnerOrderView,queueMobileOrder:async()=>{},console:{log(){},warn(){},error(){}},cancelPreparedOrderTimeout(){},savePendingBroadcast(){}});fn(order);assert.equal(sent.chef.length,1);assert.equal(JSON.stringify(sent.chef).includes('PRIVATE_FIXTURE'),false);assert.equal(sent.other.length,0);for(const key of ['admin','driver','customer']){assert.equal(sent[key].length,1);assert.equal(sent[key][0].data.phone,'PRIVATE_FIXTURE');}});
test('actual pending-event persistence projects Chef payload before normalization',async()=>{const saved=[],normalize=sourceFunction('server/websocket.ts','normalizeBroadcastPayload',{});const fn=sourceFunction('server/websocket.ts','savePendingBroadcast',{db:{insert:()=>({values:async value=>saved.push(value)})},pendingBroadcasts:{},normalizeBroadcastPayload:normalize,partnerOrderEvent:projection.partnerOrderEvent,console:{error(){}}});await fn('chef-fixture','chef','order_update',{data:fixture({phone:'PRIVATE_FIXTURE',address:'PRIVATE_FIXTURE'}).order});assert.equal(saved.length,1);assert.equal(JSON.stringify(saved).includes('PRIVATE_FIXTURE'),false);assert.equal(saved[0].payload.payload.order.items[0].variantId,'size-fixture');});
test('incomplete historical Chef event is safe without inventing a partner total',()=>{const value={data:{id:'order-fixture',status:'prepared',chefId:'chef-fixture',phone:'PRIVATE_FIXTURE'}};const result=projection.partnerOrderEvent('order_update',value);assert.equal(Object.hasOwn(result.data,'phone'),false);assert.equal(Object.hasOwn(result.data,'partnerTotal'),false);});

test('Admin status update cannot overwrite a newly delivered order from a stale read',async()=>{const f=fixture(assigned);f.race=o=>o.status='delivered';assert.equal((await f.call('adminStatus')).code,409);assert.equal(f.order.status,'delivered');assert.equal(f.order.preparedAt,null);});
test('Admin Ready uses the existing action and retains driver acceptance',async()=>{const f=fixture(assigned);await f.call('accept');const accepted=f.order.deliveryAcceptedAt;assert.equal((await f.call('adminStatus')).code,200);assert.ok(f.order.preparedAt);assert.equal(f.order.deliveryAcceptedAt,accepted);});

// Render the Customer Mobile progress component with React elements representing native views.
function customerProgressLabels(order) {
  const file = path.join(user,'src/presentation/user/components/OrderProgress.tsx');
  const react = require('react');
  const deps = {react:{default:react},'react-native':{Text:'Text',View:'View'},
    '../../../application/user/orders/orderRules':rules,'../theme/theme':{theme:{}},'./UI':{nice:value=>value}};
  const mod={exports:{}};
  const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,
  }}).outputText;
  new Function('require','exports',js)(name=>deps[name],mod.exports);
  const labels=[];
  function walk(node) {
    if(!react.isValidElement(node)) return;
    if(node.props.accessibilityLabel) labels.push(node.props.accessibilityLabel);
    react.Children.forEach(node.props.children,walk);
  }
  walk(mod.exports.OrderProgress({status:order.status,order}));
  return labels;
}

// Exercise the production Customer detail screen, including its active/terminal branch
// and polling query. Navigation, native primitives and hook results are test adapters.
function customerDetailView(row) {
  const sf=ast(path.join(user,'src/presentation/user/screens/OrderScreens.tsx'));
  const node=find(sf,n=>ts.isFunctionDeclaration(n)&&n.name?.text==='OrderDetailsScreen');
  const React=require('react'), dependencies={
    React, ...mobile, ...rules,track:{},useCart:()=>({ready:true}),useRef:()=>({current:false}),
    useCustomer:()=>({user:{id:'customer'}}),useDeliveryArea:()=>({}),useConnectivity:()=>true,
    useQueryClient:()=>({}),useState:value=>[value,()=>{}],useEffect:()=>{},offerQuantityLabel:()=>'',
    useApi:(path,{interval})=>{
      if(path==='/api/orders/'+row.id){assert.equal(interval,10000);return {data:row};}
      assert.equal(path,'/api/payments/verification-status/'+row.id);return {};
    },
  };
  for(const name of ['Page','PaymentAcknowledgmentCelebration','View','Text','OrderPanel','Heading','Body',
    'CustomerBillCard','OrderTaxDocuments','OrderProgress','Button','TrackBillRow','SupportChat','ErrorView']) dependencies[name]=name;
  const js=ts.transpileModule('('+node.getText(sf).replace('export function','function')+')',{
    compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React},
  }).outputText;
  const screen=new Function(...Object.keys(dependencies),'return '+js)(...Object.values(dependencies));
  let header,progress=false;
  function walk(element) {
    if(!React.isValidElement(element))return;
    if(element.props.accessibilityRole==='header') header=element.props.children;
    if(element.type==='OrderProgress') progress=true;
    React.Children.forEach(element.props.children,walk);
  }
  walk(screen({route:{params:{id:row.id}},navigation:{}}));
  return {header,progress};
}

// A fresh, loopback-only PostgreSQL cluster. No application connection string is read.
const pgBin = process.env.ROTIHAI_TEST_PG_BIN || 'C:/Program Files/PostgreSQL/17/bin';
test('persisted delivery lifecycle across concurrent role connections and cold reads', {
  skip: !fs.existsSync(path.join(pgBin, 'initdb.exe')), timeout: 300000,
}, async t => {
  const { randomUUID } = require('node:crypto');
  const { EventEmitter } = require('node:events');
  const { Pool } = require('pg');
  const orm = require('drizzle-orm');
  const schema = moduleOf('shared/schema.ts', {
    './couponDates':moduleOf('shared/couponDates.ts'),
    crypto: require('node:crypto'), 'drizzle-orm': orm, 'drizzle-orm/pg-core': require('drizzle-orm/pg-core'),
    'drizzle-zod': require('drizzle-zod'), zod: require('zod'),
  });
  const data = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'order-lifecycle-'));
  const probe = require('node:net').createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const run = (exe,args) => require('node:child_process').execFileSync(path.join(pgBin,exe+'.exe'),args,{windowsHide:true,stdio:"ignore",timeout:60000});
  run('initdb',['-D',data,'-U','fixture','-A','trust','--no-locale','--no-sync','-E','UTF8']);
  run('pg_ctl',['-D',data,'-l',path.join(data,'test.log'),'-o','-h 127.0.0.1 -p '+port,'-w','start']);
  const pool = new Pool({host:'127.0.0.1',port,user:'fixture',database:'postgres'});
  t.after(async () => {
    try { await pool.end(); } finally { run('pg_ctl',['-D',data,'-m','fast','-w','stop']); }
  });
  for (const table of [schema.orders,schema.deliveryPersonnel]) {
    const columns = Object.values(orm.getTableColumns(table)).map(c =>
      '"'+c.name+'" '+(c.enumValues ? 'text' : c.getSQLType())+(c.primary?' PRIMARY KEY':''));
    await pool.query('CREATE TABLE '+orm.getTableName(table)+' ('+columns.join(',')+')');
  }
  const db = require('drizzle-orm/node-postgres').drizzle(pool,{schema});
  const quiet = {log(){},warn(){},error(){}};
  const deps = {...orm,db,...schema,randomUUID,console:quiet};
  let referrals = 0;
  const storage = {
    recheckInvalidatedRewards:async()=>{}, mapOrder: row => row,
    getChefById: async () => ({isActive:true}),
    getProductById: async () => undefined, getAllDeliveryPersonnel: async () => [],
    getAllAdmins: async () => [], getUser: async () => null,
    completeReferralOnFirstOrder: async () => { referrals++; return null; },
  };
  for (const name of ['createOrder','updateOrderStatus','getOrderById','getOrdersByChefId','getOrdersByDeliveryPerson',
    'getDeliveryPersonnelById','assignOrderToDeliveryPerson','updateOrderPickup','updateOrderDelivery']) storage[name]=method(name,deps);
  await db.insert(schema.deliveryPersonnel).values({id:'driver',name:'Fixture',phone:'000',status:'available',isActive:true,totalDeliveries:0});
  const makeOrder = () => storage.createOrder({items:[],total:1,chefId:'chef',userId:'customer',customerName:'Fixture'});
  const item = {id:'fixture-item',name:'Fixture meal',quantity:1,price:1,chefId:'chef',specialInstructions:'Less spicy.\nPack separately.'};
  const kitchenFixture = {id:'chef',name:'Fixture kitchen',latitude:19.07,longitude:72.88};
  const place = callback('server/routes.ts','post','/api/orders',{
    ...deps,db:{query:{chefs:{findFirst:async()=>kitchenFixture}}},
    storage:{...storage,calculateDeliveryPartnerPayout:async()=>0,getChefById:async()=>kitchenFixture,getProductById:async()=>item,
      getUser:async id=>id==='customer'?{id,phone:'9000000000'}:undefined},
    prepareBilling:async req=>({values:{},quote:{owner:req.headers.authorization?'customer':'guest',distance:{billingDistanceKm:0},items:[item]}}),
    billingFailure:(_res,error)=>{throw error}, insertOrderSchema:schema.insertOrderSchema,
    normalizeCustomerPhone:moduleOf('server/services/customerOtp.ts',{'../direct/provider':{},'./customerOtpPolicy':{},'../businessSwitchState':require('tsx/cjs/api').require('../server/businessSwitchState.ts',__filename),'./sharedDevOtp':moduleOf('server/services/sharedDevOtp.ts'),"../hostedQaPolicy":require("tsx/cjs/api").require("../server/hostedQaPolicy.ts", __filename),axios:{},'node:crypto':require('node:crypto'),'../userAuth':{}}).normalizeCustomerPhone,
    verifyUserToken:()=>({userId:'customer'}),buildRestaurantConfig:()=>({}),calculateRestaurantStatus:()=>({isCurrentlyOpen:true}),
    require:name=>name==='crypto'?require('node:crypto'):{calculateDistance:()=>0},
    insertBilledOrder: payload=>storage.createOrder(payload),publicGatewayMode:()=>false,broadcastNewOrder(){},sendOrderPlacedAdminNotification:async()=>{},getPrimaryAdminPhoneNumber:async()=>null,
    process:{env:{}},
  });
  const checkout={customerName:'Fixture',phone:'9000000000',address:'Fixture address',
    addressPincode:'400070',customerLatitude:19.07,customerLongitude:72.88,chefId:'chef',items:[item],subtotal:1,total:1,deliveryFee:0};
  let order,placedStatus;
  await place({headers:{authorization:'Bearer fixture'},body:{...checkout}},
    {status(code){placedStatus=code;return this},json(value){order=value}});
  assert.equal(placedStatus,201,JSON.stringify(order));
  assert.equal(order.status,'pending');
  assert.equal(order.userId,'customer');
  let guest, guestStatus;
  await place({headers:{},body:{...checkout,userId:'customer'}},
    {status(code){guestStatus=code;return this},json(value){guest=value}});
  assert.equal(guestStatus,201,JSON.stringify(guest));
  assert.equal(guest.userId,null);
  assert.equal(guest.accessToken,undefined);
  assert.equal(guest.defaultPassword,undefined);
  await db.delete(schema.orders).where(orm.eq(schema.orders.id,guest.id));
  let wrongNumberStatus;
  await place({headers:{authorization:'Bearer fixture'},body:{...checkout,phone:'9000000001'}},
    {status(code){wrongNumberStatus=code;return this},json(){}});
  assert.equal(wrongNumberStatus,403);

  await db.update(schema.orders).set({status:'confirmed',paymentStatus:'confirmed'}).where(orm.eq(schema.orders.id,order.id));

  // Exercise actual socket registration, recipient selection, disconnect and replay on fresh GET.
  const clients = new Map();
  const wsDeps = {clients,randomUUID,console:quiet,WebSocket:{OPEN:1},WebSocketServer:EventEmitter,
    verifyPartnerToken:()=>({partnerId:'partner',chefId:'chef'}),authorizeDeliveryToken:async()=>({deliveryId:'driver'}),
    verifyCustomerToken:()=>({userId:'customer'}),authorizeAdminToken:async()=>({adminId:'admin'})};
  const wss = sourceFunction('server/websocket.ts','setupWebSocket',wsDeps)(new EventEmitter());
  async function connect(type) {
    const ws = Object.assign(new EventEmitter(),{readyState:1,events:[],send(raw){this.events.push(JSON.parse(raw));}});
    await wss.listeners('connection')[0](ws,{url:'/ws?type='+type+'&token=fixture',headers:{host:'localhost'}});
    return ws;
  }
  const peers = await Promise.all(['chef','chef','admin','delivery','customer','browser'].map(connect));
  const broadcast = sourceFunction('server/websocket.ts','broadcastOrderUpdate',{
    ...wsDeps,hybridManaged:phase4Marker,require:()=>({sendPushToUser:async()=>{}}),partnerOrderView:projection.partnerOrderView,queueMobileOrder:async()=>{},savePendingBroadcast(){},cancelPreparedOrderTimeout(){},
  });
  const shared = {...deps,storage,hybridManaged:phase4Marker,partnerOrderView:projection.partnerOrderView,broadcastOrderUpdate:broadcast,
    broadcastPreparedOrderToAvailableDelivery:async()=>{},notifyDeliveryAssignment(){},cancelPreparedOrderTimeout(){}};
  async function invoke(file,verb,route,id,body={}) {
    const handler=callback('server/'+file+'Routes.ts',verb,route,shared);
    let code=200,result;
    await handler({body,params:{id,orderId:id},partner:{chefId:'chef',partnerId:'partner'},delivery:{deliveryId:'driver'}},
      {setHeader(){},status(n){code=n;return this},json(v){result=v;return this}});
    assert.equal(code,200,JSON.stringify(result));
    return result;
  }
  const chefGet=()=>invoke('partner','get','/api/partner/orders');
  const driverGet=()=>invoke('delivery','get','/api/delivery/orders');
  const admin=(id,status)=>invoke('admin','patch','/api/admin/orders/:id/status',id,{status});
  const driver=action=>invoke('delivery','post','/api/delivery/orders/:id/'+action,order.id);
  await invoke('partner','post','/api/partner/orders/:orderId/accept',order.id);
  await invoke('partner','patch','/api/partner/orders/:orderId/status',order.id,{status:'prepared'});
  const preparedAt=(await storage.getOrderById(order.id)).preparedAt;
  await invoke('admin','post','/api/admin/orders/:id/assign',order.id,{deliveryPersonId:'driver'});
  const phone = process.env.ROTIHAI_LIFECYCLE_ANDROID_BUNDLE && await require('./delivery-lifecycle-android.cjs')({
    bundle:process.env.ROTIHAI_LIFECYCLE_ANDROID_BUNDLE, id:order.id, chefGet, register:wss.listeners('connection')[0],
  });
  if (phone) t.after(phone.close);
  const ui = process.env.ROTIHAI_LIFECYCLE_WEB_BUILD && await require('./delivery-lifecycle-browser.cjs')({
    build:process.env.ROTIHAI_LIFECYCLE_WEB_BUILD, id:order.id, cookingNote:item.specialInstructions,
    read:id=>storage.getOrderById(id), chefGet, driverGet, adminGet:()=>db.select().from(schema.orders),
    driver, admin,
  });
  if (ui) t.after(ui.close);
  for (const [action,status] of [['accept','accepted_by_delivery'],['pickup','out_for_delivery'],['deliver','delivered']]) {
    if (ui) await ui.clickDriver(action); else await driver(action);
    const persisted=await storage.getOrderById(order.id);
    for (const peer of peers) assert.equal(peer.events.at(-1).data.status,status);
    for (const row of [(await chefGet())[0],(await driverGet())[0],persisted]) {
      assert.equal(row.status,status);
      assert.equal(row.assignedTo,'driver');
      assert.deepEqual(row.preparedAt,preparedAt);
      assert.ok(row.deliveryAcceptedAt);
    }
    if (phone) await phone.verify({accept:"Ready · driver accepted",pickup:"Out for delivery",deliver:"Delivered"}[action]);
    if (ui) await ui.verify(web.orderStatusLabel(persisted));
    const moving=action!=='accept';
    assert.equal(kitchen.matchesOrder(persisted,'ready',null),!moving);
    assert.equal(kitchen.matchesOrder(persisted,'preparing',null),false);
    assert.equal(Boolean(persisted.pickedUpAt),moving);
    assert.equal(trackingProgress(persisted).find(r=>r.key==='delivery').label,moving?'Out for Delivery':'Delivery Person Accepted');
    assert.equal(trackingProgress(persisted).at(-1).completed,action==='deliver');
    assert.equal(rules.orderProgressStates(persisted).find(r=>r.current).key,moving?status:'prepared');
    assert.equal(web.orderStatusLabel(persisted),mobile.orderStatusLabel(persisted));
    assert.deepEqual(customerDetailView(persisted),{header:web.orderStatusLabel(persisted),progress:action!=='deliver'});
    assert.ok(customerProgressLabels(persisted).includes({accept:'Delivery partner accepted · completed',
      pickup:'On the way · current',deliver:'Delivered · current'}[action]));
  }
  if (phone) await phone.restart();
  if (ui) await ui.reloadDelivered();
  const count=peers[0].events.length;
  await driver('deliver');
  assert.equal(peers[0].events.length,count);
  assert.equal(referrals,1);
  assert.equal((await storage.getDeliveryPersonnelById('driver')).totalDeliveries,1);
  for (const i of [0,1,3]) {
    peers[i].emit('close');
    peers[i]=await connect(i===3?'delivery':'chef');
    const [history]=await (i===3?driverGet():chefGet());
    assert.equal(history.status,'delivered');
    assert.ok(history.deliveredAt);
  }
  for (const status of ['pending','confirmed','preparing','prepared','accepted_by_delivery','out_for_delivery','delivered','completed','cancelled']) {
    const seed=await makeOrder();
    await db.update(schema.orders).set({status:status==='preparing'?'confirmed':'accepted_by_chef',paymentStatus:'confirmed',assignedTo:'driver'}).where(orm.eq(schema.orders.id,seed.id));
    const expectedLabel=web.orderStatusLabel({status:status==='preparing'?'accepted_by_chef':status});
    if(ui) await ui.intervention(seed.id,status,expectedLabel);
    const row=ui?await storage.getOrderById(seed.id):await admin(seed.id,status);
    const expected=status==='preparing'?'accepted_by_chef':status;
    assert.equal(row.status,expected);
    assert.equal(customerDetailView(row).header,web.orderStatusLabel(row));
    assert.equal(mobile.orderStatusLabel(row),web.orderStatusLabel(row));
    assert.equal(kitchen.matchesOrder(row,'ready',null),expected==='prepared');
    assert.equal(kitchen.matchesOrder(row,'all',null),true);
    for(const peer of peers) assert.equal(peer.events.at(-1).data.id,seed.id);
    for(const rows of [await chefGet(),await driverGet()]) assert.equal(rows.find(o=>o.id===seed.id).status,expected);
    const before=peers[1].events.length;
    await admin(seed.id,status);
    assert.equal(peers[1].events.length,before);
  }

  await t.test('verified referral lifecycle reconciles persisted rewards and reversals under concurrency', async referralTest => {
    for (const table of [schema.users, schema.referrals, schema.walletTransactions, schema.paymentVerificationLog, schema.couponUsages]) {
      const columns = Object.values(orm.getTableColumns(table)).map(column => {
        const type = column.enumValues ? 'text' : column.getSQLType();
        const primary = column.primary ? ' PRIMARY KEY DEFAULT gen_random_uuid()::text' : '';
        const fraud = column.name === 'fraud_flag' ? ' DEFAULT false' : '';
        const timestamp = column.name === 'created_at' ? ' DEFAULT CURRENT_TIMESTAMP' : '';
        return '"' + column.name + '" ' + type + primary + timestamp + fraud;
      });
      await pool.query('CREATE TABLE ' + orm.getTableName(table) + ' (' + columns.join(',') + ')');
    }
    await pool.query(`CREATE TABLE order_gateway_refunds(order_id varchar,state text,amount_paise bigint); CREATE TABLE payment_receipts (
      provider text, transaction_id text, order_id varchar, amount_paise bigint,
      currency text, settled_at timestamptz, verified_by varchar, resolved_at timestamptz,
      outcome text DEFAULT 'received', reason text, PRIMARY KEY (provider, transaction_id)
    )`);
    await referralTest.test('verified OTP resolves one customer across concurrent requests and legacy aliases', async () => {
      const identity = {
        resolveVerifiedCustomer: method('resolveVerifiedCustomer', deps),
        findCustomersForPhone: method('findCustomersForPhone', deps),
        createUser: method('createUser', {...deps, nanoid: () => randomUUID().slice(0,8), legacyUserAddressUpdate: () => ({})}),
      };
      const phone = '9000000591';
      await db.insert(schema.users).values({id:'old-mobile', name:'Mobile customer', phone:'+91 90000-00591'});
      const existing = await identity.resolveVerifiedCustomer(phone, 'Web name', () => {throw Error('Existing user')});
      assert.equal(existing.user.id,'old-mobile');
      assert.equal(existing.user.name,'Mobile customer');
      assert.equal(existing.isNewUser,false);

      const freshPhone = '9000000592';
      const [first, second] = await Promise.all([
        identity.resolveVerifiedCustomer(freshPhone, 'Web customer', async () => 'fixture-hash'),
        identity.resolveVerifiedCustomer(freshPhone, 'Mobile customer', async () => 'fixture-hash'),
      ]);
      assert.equal(first.user.id,second.user.id);
      assert.equal(Number(first.isNewUser)+Number(second.isNewUser),1);
      assert.equal((await db.query.users.findMany({where:orm.eq(schema.users.phone,freshPhone)})).length,1);
      await db.insert(schema.users).values({id:'ambiguous', name:'Unresolved legacy alias', phone:'91'+phone});
      await assert.rejects(identity.resolveVerifiedCustomer(phone,'Any name', async () => 'fixture-hash'),/Ambiguous customer identity/);
    });
    const settings = { isActive: true, minOrderAmount: 100, referrerBonus: 50, referredBonus: 20,
      maxBonusUsagePerOrder: 10, maxReferralsPerMonth: 10, maxEarningsPerMonth: 500, expiryDays: 30 };
    const accounting = {
      notifyReferralWallets:async()=>{},
      getActiveReferralReward: async () => settings,
      getUser: id => db.query.users.findFirst({ where: orm.eq(schema.users.id, id) }),
      confirmPaymentAndDeductWallet: (id, _amount, _user, tx) =>
        tx.update(schema.orders).set({ paymentStatus: 'paid' }).where(orm.eq(schema.orders.id, id)),
    };
    for (const name of ['settleReferral','recheckInvalidatedRewards','reverseReferralCredits','findReferrerOrder','applyReferralBonus', 'validateCheckoutReferral', 'getCheckoutReferralReward', 'checkReferralEligibility', 'reconcileDeliveredReferrals', 'completeReferralOnFirstOrder', 'isAuthenticatedReferralOrder',
      'hasVerifiedReferralPayment', 'lockReferralAccounting', 'getReferralById', 'adminApproveReferral',
      'adminCancelReferral', 'closeReferral', 'createWalletTransaction', 'getAdminReferralStats', 'getReferralStats']) {
      accounting[name] = method(name, deps);
    }
    const source = ast('server/storage.ts');
    const identityCheck = find(source, node => ts.isMethodDeclaration(node) && node.name.getText(source) === 'isAuthenticatedReferralOrder');
    accounting.isAuthenticatedReferralOrder = compile('function(' + identityCheck.parameters.map(p => p.getText(source)).join(',') + ')' + identityCheck.body.getText(source), deps);
    const referralPayment = moduleOf('server/services/paymentReceipts.ts', {
      'drizzle-orm': orm, '../../shared/db': { db }, '../storage': { storage: accounting },
    });
    await db.insert(schema.users).values([
      { id: 'referrer', name: 'Fixture referrer', phone: '0000000010', referralCode: 'REF-FIXTURE',
        createdAt: new Date(0), walletBalance: 20 },
      { id: 'referred', name: 'Fixture referred customer', phone: '0000000011',
        createdAt: new Date(0), walletBalance: 0 },
    ]);
    await db.insert(schema.orders).values({
      id: 'referrer-order', userId: 'referrer', status: 'delivered', subtotal:150,total: 150,paymentStatus:'paid',billingSnapshot:{owner:'referrer'},
    });
    await db.insert(schema.paymentVerificationLog).values({id:'admin:referrer-order',orderId:'referrer-order',actualReference:'fixture-admin',actualAmount:150,amountMatch:true,verificationStatus:'admin_verified'});
    await db.insert(schema.users).values({id:'guest-returning', name:'Returning customer', phone:'9000000593'});
    await db.insert(schema.orders).values({id:'paid-guest',phone:'9000000593',status:'delivered',paymentStatus:'paid',total:150});
    const [pending] = await db.insert(schema.referrals).values({
      id:'legacy-attribution', referrerId:'referrer', referredId:'referred', referralCode:'REF-FIXTURE',
      status:'pending', referrerBonus:50, referredBonus:20,
    }).returning();
    assert.equal(pending.status, 'pending');
    await db.insert(schema.orders).values({
      id: 'referral-order', userId: 'referred', status: 'out_for_delivery', paymentStatus: 'pending',
      subtotal: 150, total: 165, createdAt: orm.sql`CURRENT_TIMESTAMP`,
      billingSnapshot: { owner: 'referred', referralIdentityVerified: true },
    });
    const receipt = { provider: 'fixture', transactionId: 'referral-payment', orderId: 'referral-order',
      amountPaise: 16500, currency: 'INR', settledAt: new Date() };
    assert.equal(await accounting.completeReferralOnFirstOrder('referred', receipt.orderId), null);
    assert.ok((await referralPayment.recordVerifiedReceipt(receipt)).success);
    assert.equal((await accounting.getReferralStats('referrer')).totalEarnings, 0);
    await db.update(schema.orders).set({ status: 'delivered' }).where(orm.eq(schema.orders.id, receipt.orderId));

    const delivered = await db.query.orders.findFirst({ where: orm.eq(schema.orders.id, receipt.orderId) });
    assert.equal(delivered.status, 'delivered');
    assert.ok(accounting.isAuthenticatedReferralOrder(delivered, 'referred'), JSON.stringify(delivered.billingSnapshot));
    assert.ok(await accounting.hasVerifiedReferralPayment(db, delivered), JSON.stringify({
      paymentStatus: delivered.paymentStatus, total: delivered.total,
      receipts: (await pool.query('SELECT amount_paise, currency, outcome FROM payment_receipts')).rows,
    }));
    assert.ok(delivered.createdAt >= pending.createdAt, [delivered.createdAt, pending.createdAt].join(' / '));
    assert.equal((await accounting.getUser('referrer')).createdAt.getTime(), 0);
    assert.equal(Number(delivered.subtotal), 150);
    await Promise.all([
      accounting.completeReferralOnFirstOrder('referred', receipt.orderId),
      accounting.adminApproveReferral(pending.id),
      referralPayment.recordVerifiedReceipt(receipt),
      referralPayment.recordVerifiedReceipt(receipt),
    ]);
    const [credited] = await db.select().from(schema.walletTransactions);
    assert.equal(credited.amount, 50);
    assert.equal(credited.referenceId, pending.id);
    assert.equal((await db.select().from(schema.walletTransactions)).length, 1);
    assert.equal((await accounting.getUser('referrer')).walletBalance, 70);
    assert.equal((await accounting.getReferralStats('referrer')).totalEarnings, 50);
    assert.equal((await accounting.getAdminReferralStats()).totalBonusPaid, 50);
    await Promise.all([
      accounting.adminCancelReferral(pending.id, 'Fixture adjustment'),
      accounting.adminCancelReferral(pending.id, 'Fixture adjustment'),
    ]);
    assert.equal((await db.select().from(schema.walletTransactions)).length, 2);
    assert.equal((await accounting.getUser('referrer')).walletBalance, 20);
    assert.equal((await accounting.getReferralStats('referrer')).totalEarnings, 0);
    assert.equal((await accounting.getAdminReferralStats()).totalBonusPaid, 0);
    await referralTest.test('OTP signup, zero-order sharing and verified paid deliveries issue two credits atomically across retries',async()=>{
      const identity = {
        resolveVerifiedCustomer: method('resolveVerifiedCustomer', deps),
        findCustomersForPhone: method('findCustomersForPhone', deps),
        createUser: method('createUser', {...deps,nanoid:()=>randomUUID().slice(0,8),legacyUserAddressUpdate:()=>({})}),
      };
      const register = async (phone,name) => (await identity.resolveVerifiedCustomer(phone,name,async()=>'synthetic-hash')).user;
      const friend = await register('9000000594','Mobile referrer');
      const buyer = await register('9000000595','Web buyer');
      const guestHistory = await register('9000000593','Existing guest phone');
      assert.equal(guestHistory.id,'guest-returning');
      assert.equal((await accounting.checkReferralEligibility('old-mobile',false)).eligible,false);
      const guestSignup = await register('9000000596','Guest signup');
      await db.insert(schema.orders).values({id:'historical-guest',phone:'+91 90000-00596',status:'delivered',total:150});
      assert.equal((await accounting.checkReferralEligibility(guestSignup.id,true)).eligible,false);
      await assert.rejects(accounting.validateCheckoutReferral(buyer.referralCode,buyer.id,true,150),/own referral code/);
      const verified = await accounting.validateCheckoutReferral(friend.referralCode,buyer.id,true,150);
      assert.equal(verified.bonus,20);
      assert.equal((await db.query.orders.findMany({where:orm.eq(schema.orders.userId,friend.id)})).length,0);

      const orderId='delivered-wallet-fixture';
      const place=async()=>db.transaction(async tx=>{
        await accounting.applyReferralBonus(friend.referralCode,buyer.id,150,{connection:tx,orderId,signupVerified:true});
        await tx.insert(schema.orders).values({id:orderId,userId:buyer.id,assignedTo:'driver',subtotal:150,total:165,
          status:'out_for_delivery',paymentStatus:'pending',createdAt:orm.sql`CURRENT_TIMESTAMP`,
          billingSnapshot:{owner:buyer.id,referralPolicy:'delivered-wallet',referralIdentityVerified:true,referralSignupVerified:true,
            bill:{payablePaise:16500,bonusCreditPaise:0}}});
      });
      const placements=await Promise.allSettled([place(),place()]);
      assert.equal(placements.filter(result=>result.status==='fulfilled').length,1);
      assert.equal(await accounting.completeReferralOnFirstOrder(buyer.id,orderId),null);
      assert.equal(await storage.updateOrderDelivery(orderId,'different-driver'),undefined);
      const delivered = await storage.updateOrderDelivery(orderId,'driver');
      assert.equal(delivered.status,'delivered');
      assert.equal(delivered.paymentStatus,'pending');

      assert.equal(await accounting.completeReferralOnFirstOrder(buyer.id,orderId),null);
      await db.update(schema.orders).set({paymentStatus:'paid'}).where(orm.eq(schema.orders.id,orderId));
      assert.equal(await accounting.completeReferralOnFirstOrder(buyer.id,orderId),null);
      await db.insert(schema.paymentVerificationLog).values({id:'admin:'+orderId,orderId,actualReference:'fixture-admin',actualAmount:165,amountMatch:true,verificationStatus:'admin_verified'});
      await db.insert(schema.orders).values({id:'friend-qualifying',userId:friend.id,status:'delivered',subtotal:150,total:150,paymentStatus:'paid',billingSnapshot:{owner:friend.id}});
      await db.insert(schema.paymentVerificationLog).values({id:'admin:friend-qualifying',orderId:'friend-qualifying',actualReference:'fixture-admin',actualAmount:150,amountMatch:true,verificationStatus:'admin_verified'});
      const walletWriter=accounting.createWalletTransaction;
      let writes=0;
      accounting.createWalletTransaction=async function(credit,tx){
        if (++writes===2) throw Error('Injected second-credit failure');
        return walletWriter.call(this,credit,tx);
      };
      try {await assert.rejects(accounting.completeReferralOnFirstOrder(buyer.id,orderId),/second-credit failure/);}
      finally { accounting.createWalletTransaction=walletWriter; }
      assert.equal((await accounting.getUser(friend.id)).walletBalance,0);
      assert.equal((await accounting.getUser(buyer.id)).walletBalance,0);

      await Promise.all([accounting.reconcileDeliveredReferrals(),accounting.completeReferralOnFirstOrder(null,orderId),
        accounting.completeReferralOnFirstOrder(buyer.id,orderId)]);
      const referral=await db.query.referrals.findFirst({where:orm.eq(schema.referrals.firstOrderId,orderId)});
      const rewards=await db.query.walletTransactions.findMany({where:orm.eq(schema.walletTransactions.referenceId,referral.id)});
      assert.equal(rewards.length,2);
      assert.equal((await accounting.getUser(friend.id)).walletBalance,50);
      assert.equal((await accounting.getUser(buyer.id)).walletBalance,20);
      const saved=await storage.getOrderById(orderId);
      assert.equal(saved.total,165);
      assert.equal(saved.billingSnapshot.bill.bonusCreditPaise,0);
      await accounting.adminCancelReferral(referral.id,'Fixture cancellation');
      assert.equal((await accounting.getUser(friend.id)).walletBalance,0);
      assert.equal((await accounting.getUser(buyer.id)).walletBalance,0);
    });

  });
});

test('live and recovered Chef delivery notices deduplicate in the existing bell',()=>{
  const notice=sourceFunction('client/src/hooks/usePartnerNotifications.ts','deliveryNotice',{});
  let state={};
  const create=init=>{
    state=init(update=>Object.assign(state,update(state)));
    return ()=>state;
  };
  moduleOf('client/src/store/partnerNotificationStore.ts',{zustand:{create}});
  const row={id:'fixture',status:'prepared',assignedTo:'driver'};
  assert.equal(notice(row),undefined);
  for(const status of ['prepared','out_for_delivery','delivered']) {
    const event=notice({...row,status,deliveryAcceptedAt:'2026-11-27T08:00:00Z'});
    state.addNotification(event);
    state.addNotification(event);
  }
  assert.equal(state.unreadCount,3);
  assert.deepEqual(state.notifications.map(n=>n.status),['delivered','out_for_delivery','accepted_by_delivery']);
});

test('a first Chef HTTP read resolving after delivery cannot replace the fresh list',async()=>{
  const {QueryClient,QueryObserver}=require('@tanstack/react-query');
  const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
  let finishOld,reads=0;
  const first=new Promise(resolve=>{finishOld=resolve});
  const key=['/api/partner/orders'];
  const observer=new QueryObserver(client,{queryKey:key,queryFn:()=>++reads===1?first:Promise.resolve([{status:'delivered'}])});
  const unsub=observer.subscribe(()=>{});
  try {
    sourceFunction('client/src/hooks/usePartnerNotifications.ts','refreshKitchenOrders',{queryClient:client})();
    await new Promise(resolve=>setImmediate(resolve));
    finishOld([{status:'prepared'}]);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(reads,2);
    assert.equal(client.getQueryData(key)[0].status,'delivered');
  } finally {unsub();client.clear();}
});

test('Customer Mobile detail switches from live tracking to the saved Delivered receipt',()=>{
  const row=fixture({createdAt:'2026-11-27T08:00:00Z',userId:'customer'}).order;
  assert.deepEqual(customerDetailView({...row,status:'out_for_delivery'}),{header:'Out for delivery',progress:true});
  assert.deepEqual(customerDetailView({...row,status:'delivered'}),{header:'Delivered',progress:false});
});
