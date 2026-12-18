const {Pool}=require('pg'),fs=require('fs'),crypto=require('crypto'),assert=require('assert/strict');
// Run only with node --import tsx and an approved local fixture. All business writes roll back.
assert(process.argv[2]==="--check");
const config=process.argv[3]||".env";
const e=require('dotenv').parse(fs.readFileSync(config)),u=new URL(e.DATABASE_URL);
assert(['localhost','127.0.0.1'].includes(u.hostname)&&u.pathname==='/rotihai'&&(u.port||'5432')==='5432'&&!e.RENDER&&!e.ROTIHAI_HOSTED_QA&&!process.env.RENDER&&!process.env.ROTIHAI_HOSTED_QA&&(!e.NODE_ENV||e.NODE_ENV==='development'));
assert(!u.searchParams.has("host")&&!process.env.PGHOSTADDR&&!process.env.PGSERVICE&&!process.env.PGOPTIONS);
u.hostname="127.0.0.1";u.port="5432";u.search="";u.searchParams.set("application_name","rotihai_local_qa");u.searchParams.set("options","-c search_path=public");
const pool=new Pool({connectionString:u.href,connectionTimeoutMillis:4000,max:1});
const q=async(s,a)=>(await pool.query(s,a)).rows;
async function main(){
 const [db]=await q("select current_database() db,host(inet_server_addr()) addr,inet_server_port() port");
 assert.deepEqual(db,{db:'rotihai',addr:'127.0.0.1',port:5432});
 const [s]=await q("select enabled from wa_settings where environment='local'");assert(s);
const cluster=require("child_process").execFileSync("C:/Program Files/PostgreSQL/17/bin/pg_controldata.exe",["C:/Program Files/PostgreSQL/17/data"],{encoding:'utf8',windowsHide:true}).match(/system identifier:\s*(\d+)/i)[1]
const role=decodeURIComponent(u.username)
const [verified]=await q("select system_identifier::text=$1 and current_user=$2 ok from pg_control_system()",[cluster,role])
assert(verified.ok)
const [{n}]=await q("select count(*)::int n from pg_constraint where conrelid='public.wa_checkouts'::regclass and convalidated and conname in ('wa_claim_pair','wa_order_consent')")
assert.equal(n,2,"schema")
assert.equal(s.enabled,false);
process.env.JWT_SECRET=crypto.randomBytes(48).toString("hex");process.env.DATABASE_URL=u.href;
const load=file=>require('tsx/cjs/api').require('../'+file+'.ts',__filename);
const shared=load('shared/db');
const engine=load('server/hybridDeliveryEngine');
const {notice}=load('server/direct/checkoutPolicy');
const done=new Error('rollback synthetic rows');
const c=await pool.connect();
try{
 const {drizzle}=require("drizzle-orm/node-postgres");
 const db=drizzle(c);
 await db.transaction(async tx=>{
  // All real engine transactions use this connection and nested savepoints in this test process.
  shared.db.transaction=tx.transaction.bind(tx);
  const chefId="RH-DIRECT-TEST-HOTEL-A", uid=crypto.randomUUID;
  const partner={role:'partner',id:'p1synthetica',chefId},admin={role:'admin',id:'p4-synthetic'};
  const customer={role:'customer',id:(await c.query("SELECT w.customer_id FROM wa_checkouts w JOIN orders o ON o.id=w.order_id AND o.user_id=w.customer_id WHERE o.chef_id=$1 AND o.billing_snapshot->>'verificationRun' IS NOT NULL LIMIT 1",[chefId])).rows[0].customer_id};
  const riders=[1,2].map(()=>({role:'rider',id:uid()}));
  for(const rider of riders){await c.query("INSERT INTO delivery_personnel(id,name,phone,is_active,status,hybrid_service_pincodes) VALUES($1,'P4 test rider',$2,false,'available',ARRAY['400070'])",[rider.id,'000'+crypto.randomInt(1000000,9999999)]);
    await c.query("INSERT INTO business_onboarding_cases(id,rider_id,rider_mode,state,approval_state,requirements) VALUES($1,$2,'bicycle','under_review','active','[]')",[uid(),rider.id]);
    await c.query("UPDATE delivery_personnel SET is_active=true WHERE id=$1",[rider.id]);
  }
  const snapshot={version:1,chefId,quoteId:uid(),customerFeePaise:3000,customerPayablePaise:24000,
   hotelSubtotalPaise:18000,hotelMinimumPaise:20000,hotelCompensationPaise:2500,confirmationTimeoutMinutes:5,
   platformOfferTimeoutMinutes:10,mode:"hybrid",pincode:"400070",agreements:{},hotelBasis:null,customerRate:null,riderRate:null,
   platformFallback:{riderPayoutPaise:2200,sponsor:null,maxShortfallPaise:0,payoutCeilingPaise:2500}};
  async function make(paid=true){
    const id=uid(),status=paid?'confirmed':'pending';
    await c.query(`INSERT INTO orders(id,customer_name,phone,address,total,items,chef_id,user_id,status,payment_status,billing_snapshot,delivery_fee)
      VALUES($1,'P4 fixture','0000000000','Synthetic',240,'[]',$2,$3,$4,$5,$6,30)`,
      [id,chefId,customer.id,status,status,{orderSource:'WHATSAPP',hybridDeliveryVersion:1}]);
    await engine.enrollHybridDelivery(tx,id,snapshot);
    let revision=0;
    return async(actor,type,params={},expectedRevision=revision)=>{
      const result=await engine.applyHybridDelivery(id,{actor,command:{type,...params},expectedRevision,operationId:uid()});
      revision=result.revision;
      assert.equal(result.order.billingSnapshot.orderSource,'WHATSAPP');
      return result;
    };
  }
  const reject=await make();
  await assert.rejects(reject({...partner,chefId:'RH-DIRECT-TEST-HOTEL-B'},'reject',{reason:'P4 test rejection'}),e=>e.status===403);
  assert.equal((await reject(partner,'reject',{reason:'P4 test rejection'})).order.status,'rejected');
  const cancel=await make(false);
  await assert.rejects(cancel(partner,'accept_food',{route:'platform'}),e=>e.status===409);
  assert.equal((await cancel(customer,'cancel',{reason:'P4 synthetic cancellation'})).order.status,'cancelled');
  console.log('C D J rejection, unpaid block, cancellation, wrong chef denied');
  const run=await make();
  let r=await run(partner,'accept_food',{route:'platform'});
  assert.equal(r.state.route,'platform_offer');
  const {hybridRiderView}=load("server/hybridRiderView");
  const view=(step,rider)=>hybridRiderView(step.order,step,rider.id,"Hotel pickup");
  const offer=view(r,riders[0]);
  assert.equal(offer.address,undefined);assert.equal(offer.phone,undefined);assert.equal(offer.pickupAddress,null);
  const rev=r.revision;
  r=await run(riders[0],'claim');
  await assert.rejects(run(riders[1],'claim',{},rev),e=>e.status===409);
  await run(riders[0],'release_rider',{assignmentRevision:r.state.assignmentRevision,reason:'P4 breakdown before pickup'});
  r=await run(riders[1],'claim');
  assert.equal(view(r,riders[0]).address,undefined);
  assert.equal(view(r,riders[1]).address,'Synthetic');
  assert.equal(view(r,riders[1]).pickupAddress,'Hotel pickup');
  const assign={assignmentRevision:r.state.assignmentRevision};
  await run(partner,'ready');
  await run(riders[1],'accept_rider',assign);
  r=await run(riders[1],'pickup',assign);
  assert.match(notice(r.order.status,r.order.paymentStatus,null,null,r.state),/out for delivery/);
  r=await run(riders[1],'deliver',assign);
  assert.equal(r.state.entitlement.amountPaise,2200);assert.equal(r.state.entitlement.status,'earned');
  assert.equal(view(r,riders[1]).hybridDelivery.riderEarnedPaise,2200);
  const {hybridDeliveryReconciliation}=load('shared/hybridDeliveryExecution');
  const riderFinance=hybridDeliveryReconciliation(snapshot,r.state);
  assert.equal(riderFinance.riderOutstandingPaise,2200);
  assert.equal(riderFinance.hotelDeliveryPaise,0);
  assert.equal(riderFinance.grossDeliveryBalancePaise,800);
  assert.equal(riderFinance.recordedPaidPaise,0);
  assert.equal(r.order.billingSnapshot.orderSource,'WHATSAPP');
  console.log('B F G L platform delivered, stale claim denied, reassignment, earned',r.state.entitlement.amountPaise);

  const failed=await make();
  await failed(partner,'accept_food',{route:'platform'});
  const assignment=await failed(riders[0],'claim');
  const guard={assignmentRevision:assignment.state.assignmentRevision};
  await failed(partner,'ready');
  await failed(riders[0],'accept_rider',guard);
  await failed(riders[0],'pickup',guard);
  await assert.rejects(failed(riders[0],'release_rider',{...guard,reason:'P4 delivery failed'}),e=>e.status===409);
  const recovery=await failed(admin,'cancel',{reason:'P4 failed drop reviewed'});
  assert.equal(recovery.order.status,'cancelled');
  assert.equal(recovery.state.entitlement.status,'voided');
  assert.equal(recovery.order.assignedTo,null);
  await assert.rejects(failed(riders[0],'deliver',guard),e=>e.status===409);
  console.log("G post-pickup failure, Admin cancellation, payout void and stale rider denied");
  const available=(await c.query("select to_regclass('public.hybrid_delivery_partner_events') ok")).rows[0].ok;
  const blocked=await make();
  await assert.rejects(blocked(partner,'accept_food',{route:'hotel'}),e=>e.code==='HYBRID_AGREEMENT_REQUIRED');
  if(available){
    const agreement=uid(),digest=crypto.createHash('sha256').update(agreement).digest('hex');
    await c.query(`INSERT INTO business_onboarding_agreement_versions(id,kind,version,effective_from,approved_by,terms,content_digest,hybrid_chef_id,policy_reference,hybrid_policy_digest,hybrid_terms,hybrid_publication_reason)
      VALUES($1,'hybrid_delivery',1234567,clock_timestamp(),$2,'Synthetic P4 terms',$3,$4,'P4-fixture',$3,'{}','P4 synthetic test')`,[agreement,admin.id,digest,chefId]);
    const events=await c.query(`INSERT INTO hybrid_delivery_partner_events(chef_id,agreement_id,kind,actor_role,actor_id,content_digest,reason) VALUES
      ($1,$2,'accepted','partner',$3,$4,'P4 fixture'),
      ($1,$2,'approved','admin',$5,null,'P4 fixture'),
      ($1,null,'available','partner',$3,null,'P4 fixture') RETURNING id`,[chefId,agreement,partner.id,digest,admin.id]);
    snapshot.consent={agreementId:agreement,digest,acceptanceEventId:events.rows[0].id,readinessEventId:events.rows[1].id};
    const hotel=await make(),commitmentReference='P4-test-hotel';
    await hotel(partner,'accept_food',{route:'hotel'});
    await hotel(partner,'confirm_hotel',{commitmentReference});
    await assert.rejects(hotel(riders[0],'claim'),e=>e.status===409);
    await hotel(partner,'ready');
    await hotel(partner,'hotel_pickup',{commitmentReference});
    const disputed=await hotel(admin,'dispute_hotel_evidence',{reason:'P4 proof unclear'});
    assert.equal(disputed.state.entitlement.status,'pending');
    const end=await hotel(admin,'complete_hotel',{evidenceReference:'P4-synthetic-proof'});
    assert.equal(end.order.status,'delivered');assert.equal(end.state.entitlement.amountPaise,2500);
    const hotelFinance=hybridDeliveryReconciliation(snapshot,end.state);
    assert.equal(hotelFinance.hotelDeliveryPaise,2500);
    assert.equal(hotelFinance.riderOutstandingPaise,0);
    assert.equal(hotelFinance.grossDeliveryBalancePaise,500);
    assert.equal(hotelFinance.recordedPaidPaise,0);
    assert.equal(end.order.billingSnapshot.orderSource,'WHATSAPP');
    console.log('A hotel delivered, rider blocked, entitlement',end.state.entitlement.status);
  }else{
    const hotel=await make();
    await assert.rejects(hotel(partner,'accept_food',{route:'hotel'}),e=>e.code==='HYBRID_AGREEMENT_REQUIRED');
    console.log('A blocked: missing consent schema. Refusal verified');
  }
  console.log('event rows',(await c.query("select count(*) from hybrid_delivery_events where actor->>'id'=ANY($1)",[[customer.id,...riders.map(r=>r.id)]])).rows[0]);
  const gateway=load('server/services/orderGateway');
  shared.db.execute=tx.execute.bind(tx);
  const runId=uid();
  const order=uid(),merchant="rh_"+order,successId=uid();
  await c.query(`INSERT INTO orders(id,customer_name,phone,address,total,items,chef_id,user_id,status,payment_status,payment_source,billing_snapshot,expires_at)
   VALUES($1,'Test buyer','0000000000','Synthetic',240,'[]',$2,$3,'pending','pending','mock',$4,now()+interval '30 minutes')`,
   [order,chefId,customer.id,{orderSource:'WHATSAPP',verificationRun:runId,bill:{payablePaise:24000}}]);
  await c.query(`INSERT INTO order_gateway_attempts(order_id,provider,merchant_order_id,request_key,amount_paise,expires_at)
   VALUES($1,'mock',$2,$3,24000,now()+interval '30 minutes')`,[order,merchant,uid()]);
  const send=ok=>gateway.applyGatewayWebhook({mode:"mock"},{type:ok?"PAYMENT_SUCCESS_WEBHOOK":"PAYMENT_FAILED_WEBHOOK",event_time:new Date().toISOString(),
    data:{order:{order_id:merchant,order_currency:"INR",order_amount:240},
    payment:{order_id:merchant,cf_payment_id:ok?successId:uid(),payment_currency:"INR",payment_amount:240,payment_status:ok?"SUCCESS":"FAILED"}}});
  await send(false);
  assert.equal((await c.query("SELECT last_payment_state FROM order_gateway_attempts WHERE order_id=$1",[order])).rows[0].last_payment_state,"failed");
  await send(true);await send(true);
  const receipts=await c.query("SELECT r.outcome,o.payment_status FROM payment_receipts r JOIN orders o ON o.id=r.order_id WHERE o.id=$1",[order]);
  assert.deepEqual(receipts.rows,[{outcome:'confirmed',payment_status:'paid'}]);
  console.log("E failed then retry and replay",receipts.rows);
  await inbox(c,load,uid,order,customer,runId);
  throw done;
 });
} catch(err){if(err!==done)throw err;console.log("ROLLBACK confirmed");}
finally{c.release();await shared.pool.end();}
}
async function inbox(c,load,uid,order,customer,runId){
 const {seal}=load("server/direct/seal"),{digest}=load("server/direct/protocol");
 const {accept,consume,dispatch}=load("server/direct/store");
 const key=uid(),sender="test-p3-"+crypto.randomBytes(8).toString("hex")+"-a";
 const {rows:fixtures}=await c.query(`SELECT c.id connection,c.chef_id chef,p.id partner,c.business_account_id account,c.phone_number_id phone,c.journey_revision
  FROM wa_connections c JOIN partner_users p ON p.chef_id=c.chef_id
  WHERE c.environment='local' AND c.provider='mock' AND c.status='active' AND p.id IN ('p1synthetica','p1syntheticb') ORDER BY p.id`);
 assert.equal(fixtures.length,2);
 const f=fixtures[0];f.sender=sender;fixtures[1].sender=sender.slice(0,-1)+'b';
 await c.query("UPDATE wa_settings SET enabled=true WHERE environment='local'");
 const query=(sql,a)=>c.query(({BEGIN:'SAVEPOINT direct_job',COMMIT:'RELEASE SAVEPOINT direct_job',ROLLBACK:'ROLLBACK TO SAVEPOINT direct_job'})[sql]||sql,a).catch(e=>{console.error(e.code,e.constraint,e.message.slice(0,100),sql.slice(0,50));throw e});
 const rt={env:'local',pool:{query,connect:async()=>({query,release(){}})},allowed:()=>true,journey:true,checkout:true,checkoutSchema:true,hybridSchema:true,key,verification:{fixtures,run:runId}};
 const subject=digest(key,f.connection+":"+sender),id=uid();
 const inbound=async text=>assert.equal(await accept(rt,[{account:f.account,phone:f.phone,sender,kind:'text',input:{text},at:new Date(),message:uid()}],uid()),1);
 await inbound('STOP');await inbound('Hi');await consume(rt);
 assert.equal((await c.query("SELECT count(*)::int n FROM wa_conversations WHERE sender_key=$1",[subject])).rows[0].n,0);
 await inbound('START');
 const data={state:"HUMAN_HANDOVER",lang:"en",cart:[],rev:1,buttons:{},until:Date.now()+600000};
 await c.query(`INSERT INTO wa_conversations(id,connection_id,sender_key,state,last_inbound_at,expires_at,journey_state,journey_revision,sealed_session)
   VALUES($1,$2,$3,'OPEN',now()-interval '5 seconds',now()+interval '1 hour','HUMAN_HANDOVER',$4,$5)`,
   [id,f.connection,subject,f.journey_revision,seal(key,f.connection+":"+id,data)]);
 await inbound("Can you confirm my delivery?");await consume(rt);
 console.log((await c.query("select state,error_code from wa_inbox_events where sender_key=$1",[subject])).rows);
 const express=require("express"),app=express();
 const auth=load('server/partnerAuth');
 app.use(express.json());
 load("server/direct/operations").operations(app,rt,[(req,res)=>res.sendStatus(403)],[auth.requirePartner()]);
 const sign=x=>auth.generateAccessToken({id:x.partner,chefId:x.chef,username:"synthetic"});
 const build=await require('esbuild').build({bundle:true,write:false,jsx:'automatic',define:{'import.meta.env':'{}','process.env.NODE_ENV':'"production"'},
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`import {createRoot} from 'react-dom/client';import {QueryClientProvider,QueryClient} from '@tanstack/react-query';
 import {DirectJourneys} from './client/src/components/DirectJourneys';
 createRoot(document.querySelector('#root')).render(<QueryClientProvider client={new QueryClient()}><DirectJourneys partner/></QueryClientProvider>);`},
 alias:{'@':require('path').resolve('client/src')}});
 const cssDir='client/node_modules/.cache/p4-full-client/';
 app.get('/partner',(_,res)=>res.send('<!doctype html><meta charset=utf-8><link rel=stylesheet href="/style.css"><main style="margin:36px auto;max-width:760px"><h1>Hotel A · Partner inbox</h1><div id=root></div></main><script src="/app.js"></script>'));
 app.get('/app.js',(_,res)=>res.type("js").send(build.outputFiles[0].text));
 app.get('/style.css',(_,res)=>res.type('css').send(fs.readFileSync(cssDir+fs.readdirSync(cssDir).find(x=>x.endsWith('.css')))));
 const server=app.listen(0,'127.0.0.1');await require('events').once(server,'listening');
 let browser;
 try{
   const url='http://127.0.0.1:'+server.address().port;

   const endpoint=url+'/api/partner/whatsapp/journeys';
   const quote=uid();
   await c.query("INSERT INTO checkout_quotes(id,owner,input_hash,data,expires_at) VALUES($1,$2,$3,'{}',now()+interval '10 minutes')",[quote,customer.id,digest(key,quote)]);
   await c.query(`INSERT INTO wa_checkouts(connection_id,conversation_id,cart_revision,session_version,capability_hash,expires_at,customer_id,review_id,order_id,consent_at)
     VALUES($1,$2,1,1,$3,now()+interval '10 minutes',$4,$5,$6,now())`,[f.connection,id,digest(key,id),customer.id,quote,order]);
   const {projectNotice}=load('server/direct/checkout');
   await projectNotice(rt);
   const notices=async()=>Number((await c.query("SELECT count(*) FROM wa_outbox WHERE conversation_id=$1 AND intent_key LIKE 'order:%'",[id])).rows[0].count);
   assert.equal(await notices(),0);
   let handlers;
   load('server/direct/routes').installControls({get:(p,...callbacks)=>{if(p==='/api/admin/whatsapp/orders')handlers=callbacks},patch(){},post(){}},rt,()=>{},()=>{});
   const result={set(){},json(data){this.data=data},sendStatus(n){this.code=n},status(n){this.code=n;return this}};
   handlers.at(-2)({admin:{role:'support',adminId:'denied'}},result,()=>assert.fail('support must be denied'));
   assert.equal(result.code,403);
   await handlers.at(-1)({},result);
   assert.equal(result.data.length,1);
   assert.equal(result.data[0].id,order);
   assert.equal(result.data[0].paymentStatus,'paid');
   assert.ok(!('phone' in result.data[0]) && !('address' in result.data[0]));
   console.log("Admin summary scoped to one run, RBAC and privacy checks passed");
   const refundId=uid(),providerId=uid();
   await c.query("INSERT INTO order_gateway_refunds(refund_id,order_id,amount_paise) VALUES($1,$2,24000)",[refundId,order]);
   const merchant=(await c.query("SELECT merchant_order_id FROM order_gateway_attempts WHERE order_id=$1",[order])).rows[0].merchant_order_id;
   const refund=state=>load("server/services/orderGateway").applyGatewayWebhook({mode:"mock"},
     {type:"REFUND_STATUS_WEBHOOK",data:{refund:{refund_id:refundId,cf_refund_id:providerId,order_id:merchant,refund_currency:"INR",refund_amount:240,refund_status:state}}});
   await refund("PENDING");await refund("SUCCESS");await refund("SUCCESS");
   await handlers.at(-1)({},result);
   assert.equal(result.data[0].refund,"success");
   const totals=(await c.query("SELECT count(*)::int n,sum(amount_paise)::int total FROM order_gateway_refunds WHERE order_id=$1 AND state='success'",[order])).rows[0];
   assert.deepEqual(totals,{n:1,total:24000});
   console.log("L mock refund matched 24000 paise, one record after replay");
   const other=await fetch(endpoint,{headers:{Authorization:'Bearer '+sign(fixtures[1])}});
   assert.equal(other.status,200);assert.ok(!(await other.json()).sessions.some(x=>x.id===id));
   const pw=require(process.env.ROTIHAI_TEST_MOBILE_ROOT+'/node_modules/@playwright/test');
   browser=await pw.chromium.launch({channel:'msedge',headless:true});
   const page=await browser.newPage({viewport:{width:1000,height:770}});
   await page.route('**/*',r=>r.request().url().startsWith(url+'/')?r.continue():r.abort());
   page.setDefaultTimeout(15000);page.on('pageerror',e=>console.error(e.message.slice(0,90)));
   await page.addInitScript(token=>localStorage.setItem('partnerToken',token),sign(f));
   await page.goto(url+'/partner');await page.locator('summary').first().click();
   await page.getByRole('searchbox').fill(id.slice(0,8));
   const button=async name=>{
     const response=page.waitForResponse(r=>r.url()===endpoint+'/'+id+'/handoff' && r.request().method()==='POST');
     await page.getByRole('button',{name,exact:true}).click();
     assert.equal((await response).status(),200,name);
   };
   await button('Claim request');await page.getByText('Can you confirm my delivery?').waitFor();
   const evidence='docs/rotihai-direct/evidence/';
   await page.screenshot({path:evidence+'P4-inbox.png'});
   await button('Mark as read');await page.getByText('Mark as read').waitFor({state:'hidden'});
   await page.getByLabel('Reply',{exact:true}).fill("We are checking the order.");await button('Reply');
   await page.getByText('Saved').waitFor();
   assert.equal(await dispatch(rt,{send:async()=>({kind:'transient'})}),true,'first attempt');
   assert.equal((await c.query("UPDATE wa_outbox SET next_attempt_at=now() WHERE conversation_id=$1 AND attempts=1 AND state='pending'",[id])).rowCount,1);
   await dispatch(rt);
   assert.equal((await c.query("SELECT 1 FROM wa_outbox WHERE conversation_id=$1 AND attempts=2 AND state='sent'",[id])).rowCount,1);
   page.on('dialog',d=>d.accept());await button('Close conversation');await page.getByText(/CLOSED/).waitFor();
   await page.screenshot({path:evidence+'P4-closed.png'});
   await projectNotice(rt);assert.equal(await notices(),0);
   assert.deepEqual((await c.query("SELECT action FROM wa_audit WHERE before_state=$1 ORDER BY id",[id])).rows.map(x=>x.action),["claim","read","reply","close"]);
   // New authorized fixture conversation for lifecycle notices, distinct from the closed chat.
   const tracking=uid(),target=fixtures[1],dest=digest(key,target.connection+":"+target.sender);
   const otherQuote=uid(),otherOrder=uid();
   const otherCustomer=(await c.query("SELECT customer_id FROM wa_checkouts WHERE connection_id=$1 AND order_id IS NOT NULL LIMIT 1",[target.connection])).rows[0].customer_id;
   await c.query("INSERT INTO checkout_quotes(id,owner,input_hash,data,expires_at) VALUES($1,$2,$3,'{}',now()+interval '10 minutes')",[otherQuote,otherCustomer,digest(key,otherQuote)]);
   await c.query(`INSERT INTO wa_conversations(id,connection_id,sender_key,state,last_inbound_at,expires_at,journey_state,journey_revision)
     VALUES($1,$2,$3,'OPEN',now()-interval '1 second',now()+interval '1 hour','ORDER_PLACED',$4)`,[tracking,target.connection,dest,target.journey_revision]);
   await c.query(`INSERT INTO orders(id,customer_name,phone,address,total,items,chef_id,user_id,status,payment_status,billing_snapshot)
     VALUES($1,'P4 fixture','0000000000','Synthetic',240,'[]',$2,$3,'pending','pending',$4)`,
      [otherOrder,target.chef,otherCustomer,{orderSource:'WHATSAPP',directLocale:'hi',verificationRun:runId}]);
   await c.query(`INSERT INTO wa_checkouts(connection_id,conversation_id,cart_revision,session_version,capability_hash,expires_at,customer_id,review_id,order_id,consent_at)
     VALUES($1,$2,1,1,$3,now()+interval '10 minutes',$4,$5,$6,now())`,[target.connection,tracking,digest(key,tracking),otherCustomer,otherQuote,otherOrder]);
   await projectNotice(rt);
   await c.query("UPDATE wa_checkouts SET checked_at=NULL WHERE conversation_id=$1",[tracking]);
   await projectNotice(rt);
   const projected=await c.query("SELECT intent_key,sealed_reply FROM wa_outbox WHERE conversation_id=$1",[tracking]);
   assert.equal(projected.rowCount,1);
   const row=projected.rows[0];
   assert.match(load('server/direct/seal').unseal(key,target.connection+":"+row.intent_key,row.sealed_reply).body,/भुगतान बाकी है.*#track=/);
   await accept(rt,[{account:target.account,phone:target.phone,sender:target.sender,kind:'text',input:{text:'STOP'},at:new Date(),message:uid()}],uid());
   let sends=0;
   await dispatch(rt,{send:async()=>{sends++;return {kind:'permanent'}}});
   assert.equal(sends,0);
   assert.equal((await c.query("SELECT state FROM wa_outbox WHERE conversation_id=$1",[tracking])).rows[0].state,'dead');
   console.log('Localized notice queued once and STOP suppressed pending delivery');
   console.log('H I J Edge claim/read/reply/retry/close, STOP/START, other hotel denied');
 }finally{await browser?.close();server.close();}
}
main().catch(e=>{const x=e.cause||e;console.error(x.code,x.constraint,(x.message||'').slice(0,160),e.stack.split('\n').filter(line=>line.includes('direct-p4')).slice(0,3));process.exitCode=1}).finally(()=>pool.end());
