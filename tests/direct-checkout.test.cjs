const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),ts=require("typescript");
const {randomUUID}=require("node:crypto");
const fromTs=name=>require('tsx/cjs/api').require('../server/'+name+'.ts',__filename);
const policy=fromTs('direct/checkoutPolicy'),{seal}=fromTs('direct/seal');
function load(file,mocks){
 const source=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const out={};
 new Function('require','exports',source)(name=>Object.hasOwn(mocks,name)?mocks[name]:require(name),out);
 return out;
}
function fixture(){
 const now=Date.now(),customer={id:'test-user',name:'Test',phone:'synthetic'},key='fixture-key';
 const session={state:'READY_FOR_CHECKOUT',until:now+90000,rev:3,cart:[{id:'p',quantity:1}],
   address:{fields:['A','Demo','Road','Area','City','400070'],point:[19,72]},quote:{expires:now+90000,bill:{payablePaise:12500}}};
 const row={provider:'mock',id:randomUUID(),chef_id:'RH-DIRECT-TEST-A',customer_id:null,version:7,session_version:7,cart_revision:3,
   connection_id:'link',conversation_id:'chat',journey_revision:2,config_rev:2,last_inbound_at:new Date(),expires_at:new Date(now+90000),
   journey_config:{ordering:true,languages:['en'],support:true,name:'Test',welcome:'',minutes:30}};
 const ctx={chef:row.chef_id,open:true,catalog:[{id:'p',stock:3,chef:row.chef_id,category:'Meals'}]};
 const orders=[],state={row,session,ctx,orders,amount:12500,provider:'mock'};
 const sql=(s,...values)=>({text:s.join('?'),values});
 let queue=Promise.resolve(),handler;
 const tx={execute:async({text,values})=>{
   if(text.includes('SELECT w.*')){
    row.sealed_session=seal(key,'link:chat',session);
    return {rows:[row]};
   }
   if(text.includes('SET customer_id'))[row.customer_id,row.review_id]=values;
   else if(text.includes('SET order_id'))row.order_id=values[0];
   else if(!text.includes('UPDATE wa_conversations'))throw Error('unexpected query');
 }};
 const db={transaction:fn=>{const next=queue.then(()=>fn(tx));queue=next.catch(()=>{});return next;}};
 const storage={getProductById:async()=>({chefId:row.chef_id,hotelPrice:90}),getUser:async id=>({...customer,id}),calculateDeliveryPartnerPayout:async()=>18,getOrderById:async id=>orders.find(o=>o.id===id)};
 const billing={BillingError:class extends Error{},issueQuote:async()=>({quoteId:randomUUID(),bill:{payablePaise:state.amount},items:[]}),
   prepareBilling:async req=>({quote:{items:[{id:'p'}],bill:{payablePaise:state.amount},distance:{billingDistanceKm:1}},
    values:{billingQuoteId:req.body.quoteId,billingSnapshot:{bill:{payablePaise:state.amount}}}}),
   insertBilledOrder:async(o,t,g,validate)=>{assert.equal(tx,t);await validate();orders.push(o);return o}};
 const direct=load('server/direct/checkout.ts',{'@shared/db':{db},'drizzle-orm':{sql},'../billing':billing,'../storage':{storage},
  '../userAuth':{requireUser:()=>()=>{}},'./store':{},'./routes':{limiter:()=>()=>{}},'./session':{},
  './protocol':fromTs('direct/protocol'),'./checkoutPolicy':policy,'./journey':fromTs('direct/journey'),
  './seal':fromTs('direct/seal'),'./catalog':{catalog:async()=>ctx},
  '../services/orderGateway':{gatewayConfig:()=>({mode:state.provider}),startGatewaySession:async()=>({state:'active'}),
    reconcileGatewayOrder:async()=>({state:'pending'})}});
 const runtime={key,env:'local',checkout:true,allowed:()=>true,pool:{query:async()=>({rows:[row]})}};
 direct.installCheckout({post:(...args)=>handler=args.at(-1)},runtime);
 state.post=async(body,id=customer.id)=>{
  let status=200;const res={set(){},status(n){status=n;return this},json(value){return {status,value}}};
  return handler({headers:{},body,authenticatedUser:{phone:customer.phone,userId:id,phoneVerified:true}},res);
 };
 const token='a'.repeat(64);
 state.review=async()=>{const {value}=await state.post({action:'review',token});return {token,action:'confirm',method:'online',
   review:value.review,amount:state.amount,addressConfirmed:true,updates:true}};
 return state;
}
test('Direct handler serializes confirmation, maps one unpaid order and scopes tracking',async()=>{
 const f=fixture(),body=await f.review();
 const [a,b]=await Promise.all([f.post(body),f.post(body)]);
 assert.equal(a.status,200);assert.deepEqual(a,b);assert.equal(f.orders.length,1);
 const o=f.orders[0];assert.equal(o.billingSnapshot.orderSource,'WHATSAPP');assert.equal(o.paymentStatus,'pending');
 assert.equal(o.userId,'test-user');assert.equal(o.chefId,f.row.chef_id);assert.equal(o.deliveryPartnerPayout,18);
 assert.equal((await f.post({action:'track',reference:f.row.id},'other')).status,404);
 assert.equal((await f.post({action:'track',reference:f.row.id})).value.payment,'pending');
 assert.equal((await f.post({action:'pay',reference:f.row.id})).value.state,'active');
 o.chefId='another';assert.equal((await f.post({action:'pay',reference:f.row.id})).status,404);
});
for(const [name,change] of Object.entries({
 expired:f=>f.session.quote.expires=0,version:f=>f.row.version++,foreign:f=>f.ctx.catalog[0].chef='other',
 stock:f=>f.ctx.catalog[0].stock=0,closed:f=>f.ctx.open=false,location:f=>delete f.session.address.point,
 config:f=>f.row.config_rev++,price:f=>f.amount++,gateway:f=>f.provider='production',owner:f=>f.row.customer_id='other',
 tamper:(_,b)=>b.amount++,proof:(_,b)=>b.review='b'.repeat(64),cod:(_,b)=>b.method='cod',
 consent:(_,b)=>b.updates=false,identity:(_,b)=>b.userId='other',address:(_,b)=>b.addressConfirmed=false
}))test('Direct rejects '+name,async()=>{
 const f=fixture(),body=await f.review();change(f,body);const result=await f.post(body);
 assert.ok([400,404,409].includes(result.status));assert.equal(f.orders.length,0);
});
test('customer must approve the replacement review',async()=>{
 const f=fixture(),old=await f.review();f.amount++;const next=await f.review();
 assert.equal((await f.post(old)).status,409);assert.equal((await f.post(next)).status,200);
});
test('partner projection retains channel without exposing payment or identity proof',()=>{
 const {partnerOrderView}=fromTs('partnerOrderView');
 for(const hybridDeliveryVersion of [undefined,1]){
 const view=partnerOrderView({billingSnapshot:{orderSource:'WHATSAPP',directReference:'secret',hybridDeliveryVersion},phone:'secret',address:'secret',items:[]});
 assert.equal(view.orderSource,'WHATSAPP');assert(!JSON.stringify(view).includes('secret'));}
});
test('lifecycle messages prefer terminal state over stale payment attempts',()=>{
 assert.match(policy.notice('accepted','confirmed','failed'),/accepted/);
 assert.match(policy.notice('cancelled','paid'),/cancelled/);
 assert.match(policy.notice('rejected','confirmed',null,'pending'),/Refund initiated/);
 assert.match(policy.notice('pending','pending','failed'),/Payment failed/);
 assert.deepEqual(policy.methods(undefined,10000),[]);assert.deepEqual(policy.methods('cashfree_sandbox',99),[]);
});
function payments(){
 const attempt={order_id:'order1',provider:'mock',merchant_order_id:'rh_order1',amount_paise:12500,provider_order_id:'provider1'};
 const order={payment_status:'pending',status:'pending',user_id:'user',total:125,billing_snapshot:{orderSource:'WHATSAPP'}};
 const receipts=new Map(),refunds=new Map(),state={order,attempt,receipts,refunds,settled:0};
 const sql=(parts,...values)=>({text:parts.join('?').trim(),values});
 const db={transaction:fn=>fn(db),execute:async({text,values:v})=>{
   let rows=[];
   if(text.startsWith('SELECT * FROM order_gateway_attempts')){
     if([attempt.order_id,attempt.merchant_order_id].includes(v[0]))rows=[attempt];
   }else if(text.startsWith('UPDATE order_gateway_attempts')){
     if(!attempt.last_event_at||attempt.last_event_at<v[1])Object.assign(attempt,{last_payment_state:v[0],last_event_at:v[1]});
   }else if(text.startsWith('INSERT INTO payment_receipts')){
     if(!receipts.has(v[1]))receipts.set(v[1],{transaction_id:v[1],order_id:v[2],amount_paise:v[3],currency:v[4],settled_at:v[5],outcome:'received'});
   }else if(text.startsWith('SELECT * FROM payment_receipts'))rows=[receipts.get(v[1])];
   else if(text.startsWith('SELECT total,user_id'))rows=[order];
   else if(text.startsWith('SELECT id FROM orders WHERE gpay_transaction_id'))rows=[];
   else if(text.startsWith('UPDATE orders SET gpay_transaction_id'))order.reference=v[0];
   else if(text.startsWith('UPDATE payment_receipts'))receipts.get(v.at(-1)).outcome=v[0];
   else if(text.startsWith('SELECT amount_paise FROM payment_receipts'))rows=[...receipts.values()].filter(r=>r.outcome==='confirmed');
   else if(text.startsWith('SELECT * FROM order_gateway_refunds'))rows=refunds.has(v[0])?[refunds.get(v[0])]:[];
   else if(text.includes(' AS reserved'))rows=[{reserved:[...refunds.values()].reduce((n,r)=>n+r.amount_paise,0)}];
   else if(text.startsWith('INSERT INTO order_gateway_refunds'))refunds.set(v[0],{refund_id:v[0],order_id:v[1],amount_paise:v[2],state:'created'});
   else if(text.startsWith('SELECT r.*, a.merchant_order_id'))rows=[{...refunds.get(v[0]),merchant_order_id:attempt.merchant_order_id}];
   else if(text.startsWith('UPDATE order_gateway_refunds'))refunds.get(v[2]).state=v[0];
   else if(text.includes('FILTER (WHERE state'))rows=[{refunded:12500,pending:0}];
   else throw Error(text);
   return {rows};
 }};
 const orm={sql},storage={confirmPaymentAndDeductWallet:async()=>{order.payment_status='paid';state.settled++},completeReferralOnFirstOrder:async()=>{}};
 const receipt=load('server/services/paymentReceipts.ts',{'drizzle-orm':orm,'../../shared/db':{db},'../storage':{storage}});
 const config={mode:'mock'};
 const gateway=load('server/services/orderGateway.ts',{'drizzle-orm':orm,'@shared/db':{db},'@shared/schema':{},
    '@shared/billing':require('tsx/cjs/api').require('../shared/billing.ts',__filename),'../userAuth':{},
    './gatewayProvider':{...fromTs('services/gatewayProvider'),gatewayConfiguration:()=>config},'./paymentReceipts':receipt});
 state.send=(changes={},ref='rh_order1',time=Date.now())=>gateway.applyGatewayWebhook(config,{
   type:changes.payment_status==='FAILED'?'PAYMENT_FAILED_WEBHOOK':'PAYMENT_SUCCESS_WEBHOOK',event_time:new Date(time).toISOString(),
   data:{order:{order_id:ref,order_currency:'INR',order_amount:125,cf_order_id:'provider1'},
     payment:{order_id:ref,cf_payment_id:'tx1',payment_currency:'INR',payment_amount:125,payment_status:'SUCCESS',...changes}}});
 state.refund=id=>gateway.requestGatewayRefund('order1',id,12500);
 return state;
}
test('verified gateway success and webhook replay settle exactly once',async()=>{
 const p=payments();await p.send();await p.send();assert.equal(p.settled,1);assert.equal(p.receipts.size,1);
 await p.send({cf_payment_id:'tx2'});assert.equal(p.settled,1);assert.equal(p.receipts.get('tx2').outcome,'review_required');
});
for(const change of [{payment_currency:'USD'},{payment_amount:126},{order_id:'wrong'},{cf_payment_id:''}]){
 test('gateway rejects incorrect '+Object.keys(change)[0],async()=>{
  const p=payments();await assert.rejects(p.send(change));assert.equal(p.settled,0);
 });
}
test('unknown merchant reference does nothing',async()=>{const p=payments();await p.send({},'unknown');assert.equal(p.receipts.size,0)});
for(const status of ['cancelled','expired','rejected','late']){
 test('payment after '+status+' requires review',async()=>{
  const p=payments();if(status==='late')p.order.paid_after_expiry=true;else p.order.status=status;
  await p.send();assert.equal(p.settled,0);assert.equal(p.receipts.get('tx1').outcome,'review_required');
 });
}
test('failure then successful retry and delayed failure retain one payment',async()=>{
 const p=payments();await p.send({payment_status:'FAILED'});assert.equal(p.settled,0);
 assert.equal(p.attempt.last_payment_state,'failed');
 await p.send({cf_payment_id:'tx2'});await p.send({payment_status:'FAILED'},'rh_order1',Date.now()-10000);
 assert.equal(p.settled,1);assert.equal(p.order.payment_status,'paid');
});
test('refund requires a verified receipt and replay cannot exceed the paid amount',async()=>{
 const p=payments(),id=randomUUID();await assert.rejects(p.refund(id));
 await p.send();await p.refund(id);await p.refund(id);assert.equal(p.refunds.size,1);
 await assert.rejects(p.refund(randomUUID()));
});
