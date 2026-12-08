const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net'),{execFileSync}=require('node:child_process'),{Pool}=require('pg'),ts=require('typescript');
function load(file,mocks={}){const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(n=>mocks[n]||require(n),m,m.exports);return m.exports;}
const bin=process.env.ROTIHAI_TEST_PG_BIN||'C:/Program Files/PostgreSQL/17/bin';
test('native push migration and real PostgreSQL outbox invariants (disposable cluster)',{skip:!fs.existsSync(path.join(bin,'initdb.exe')),timeout:180000},async t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'rotihai-push-pg-')),data=path.join(folder,'data');let db,started=false;
 const probe=net.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 // PostgreSQL inherits Windows pipe handles; use its log file so a running server
 // cannot keep execFileSync waiting after pg_ctl has successfully exited.
 const run=(cmd,args)=>execFileSync(path.join(bin,cmd+'.exe'),args,{windowsHide:true,stdio:'ignore',timeout:60000});
 try{
  run('initdb',['-D',data,'-U','push_fixture','-A','trust','--no-locale','-E','UTF8']);
  run('pg_ctl',['-D',data,'-l',path.join(folder,'postgres.log'),'-o',`-h 127.0.0.1 -p ${port}`,'-w','start']);started=true;
  db=new Pool({host:'127.0.0.1',port,user:'push_fixture',database:'postgres',max:8});
  await db.query('CREATE TABLE orders(id varchar PRIMARY KEY,user_id varchar,status text NOT NULL,created_at timestamptz NOT NULL DEFAULT now())');
  for(const file of ['migrations/20261115_mobile_push.sql','migrations/20261122_mobile_push_reliability.sql'])await db.query(fs.readFileSync(file,'utf8'));
  // Re-running the additive migration is safe.
  await db.query(fs.readFileSync('migrations/20261122_mobile_push_reliability.sql','utf8'));
  const rules=load('server/mobilePushRules.ts'),service=load('server/mobilePush.ts',{'@shared/db':{pool:db},'./userAuth':{requireUser:()=>function auth(){}},'./mobilePushRules':rules});
  const reset=()=>db.query('TRUNCATE mobile_push_deliveries,mobile_push_events,mobile_push_devices,orders RESTART IDENTITY');
  const seed=async(status='pending')=>{await reset();await db.query("INSERT INTO mobile_push_devices(token,user_id,platform,active_until) VALUES('ExpoPushToken[fixturetoken123]','owner','android',now()+interval '1 day')");await db.query('INSERT INTO orders(id,user_id,status) VALUES($1,$2,$3)',['order','owner',status]);await service.reconcileMobilePush(db);};
  await t.test('rolled-back orders produce no event; committed statuses and equivalent delivery deduplicate',async()=>{
   await reset();const c=await db.connect();try{await c.query('BEGIN');await c.query("INSERT INTO orders VALUES('rollback','owner','pending',now())");await c.query('ROLLBACK');}finally{c.release();}
   assert.equal((await db.query('SELECT * FROM mobile_push_events')).rowCount,0);
   await db.query("INSERT INTO orders VALUES('order','owner','pending',now())");
   for(const status of Object.keys(rules.mobileOrderEvents))await db.query('UPDATE orders SET status=$1 WHERE id=$2',[status,'order']);
   await db.query("UPDATE orders SET status='completed' WHERE id='order'");
   const rows=(await db.query('SELECT * FROM mobile_push_events')).rows;assert.equal(rows.length,Object.keys(rules.mobileOrderEvents).length);
   for(const row of rows)assert.equal(row.event_id,rules.mobileOrderMessage({id:row.order_id,userId:row.user_id,status:row.status}).data.eventId);
  });
  await t.test('seven customer lifecycle events enqueue and send once to the owning fixture device',async()=>{
   for(const status of ['pending','confirmed','accepted_by_chef','preparing','prepared','out_for_delivery','delivered']){
    await seed(status);await service.reconcileMobilePush(db);
    await db.query('UPDATE orders SET status=$1 WHERE id=$2',[status,'order']);
    await service.reconcileMobilePush(db);
    assert.equal((await db.query('SELECT * FROM mobile_push_deliveries')).rowCount,1);
    let count=0;
    await service.deliverMobilePush(db,async(route,body)=>{count++;assert.equal(route,'send');assert.equal(body.data.userId,'owner');assert.equal(body.data.orderId,'order');assert.equal(body.data.status,status);assert.equal(body.to,'ExpoPushToken[fixturetoken123]');return {data:{status:'ok',id:'fixture-ticket'}};});
    await service.deliverMobilePush(db,async()=>{count++;});assert.equal(count,1);
   }
  });
  await t.test('reconciliation repairs missing current events and does not backfill historical orders',async()=>{
   await reset();await db.query('ALTER TABLE orders DISABLE TRIGGER mobile_order_event_capture');
   await db.query("INSERT INTO orders VALUES('old','owner','delivered',now()-interval '1 year'),('new','owner','pending',now())");
   await db.query('ALTER TABLE orders ENABLE TRIGGER mobile_order_event_capture');await service.reconcileMobilePush(db);await service.reconcileMobilePush(db);
   assert.deepEqual((await db.query('SELECT order_id FROM mobile_push_events')).rows,[{order_id:'new'}]);
  });
  await t.test('two workers claim one row once and only its owner may finish',async()=>{
   await seed();let calls=0;const send=async()=>{calls++;await new Promise(r=>setTimeout(r,30));return {data:{status:'ok',id:'ticket'}};};
   await Promise.all([service.deliverMobilePush(db,send),service.deliverMobilePush(db,send)]);assert.equal(calls,1);
   const row=(await db.query('SELECT * FROM mobile_push_deliveries')).rows[0];assert.equal(row.state,'receipt');assert.equal(row.lease_owner,null);
  });
  await t.test('stale intermediate status is suppressed; history retains it',async()=>{
   await seed('preparing');await db.query("UPDATE orders SET status='out_for_delivery'");let calls=0;await service.deliverMobilePush(db,async()=>{calls++;});assert.equal(calls,0);
   assert.equal((await db.query('SELECT state FROM mobile_push_deliveries')).rows[0].state,'superseded');assert.equal((await db.query('SELECT * FROM mobile_push_events')).rowCount,2);
  });
  await t.test('retry records diagnostic and next attempt; invalid tokens deactivate',async()=>{
   await seed();await service.deliverMobilePush(db,async()=>{throw Error('timeout with private provider content');});let row=(await db.query('SELECT * FROM mobile_push_deliveries')).rows[0];assert.equal(row.attempts,1);assert.equal(row.last_error,'PROVIDER_UNAVAILABLE');assert.equal(row.state,'queued');
   await db.query("UPDATE mobile_push_deliveries SET next_attempt=now()-interval '1 second'");await service.deliverMobilePush(db,async()=>({data:{status:'error',details:{error:'DeviceNotRegistered'}}}));assert.equal((await db.query('SELECT active FROM mobile_push_devices')).rows[0].active,false);
  });
  await t.test('expired and reassigned registrations cannot receive old account events',async()=>{
   await seed();await db.query("UPDATE mobile_push_devices SET user_id='different'");let calls=0;await service.deliverMobilePush(db,async()=>{calls++;});assert.equal(calls,0);assert.equal((await db.query('SELECT state FROM mobile_push_deliveries')).rows[0].state,'cancelled');
   await seed();await db.query("UPDATE mobile_push_devices SET active_until=now()-interval '1 second'");await service.deliverMobilePush(db,async()=>{calls++;});assert.equal(calls,0);
  });
  await t.test('receipt success means provider receipt, not new send; missing receipts remain pending',async()=>{
   await seed();await service.deliverMobilePush(db,async()=>({data:{status:'ok',id:'ticket'}}));await db.query('UPDATE mobile_push_deliveries SET next_attempt=now()');
   await service.deliverMobilePush(db,async(route)=>{assert.equal(route,'getReceipts');return {data:{}};});assert.equal((await db.query('SELECT state FROM mobile_push_deliveries')).rows[0].state,'receipt');
   await db.query('UPDATE mobile_push_deliveries SET next_attempt=now()');await service.deliverMobilePush(db,async()=>({data:{ticket:{status:'ok'}}}));assert.equal((await db.query('SELECT state FROM mobile_push_deliveries')).rows[0].state,'sent');
  });
  await t.test('lease expiry recovery and fenced acknowledgement',async()=>{
   await seed();await db.query("UPDATE mobile_push_deliveries SET lease_owner='dead',lease_until=now()-interval '1 second'");
   await service.deliverMobilePush(db,async()=>{await db.query("UPDATE mobile_push_deliveries SET lease_owner='new-worker'");return {data:{status:'ok',id:'late-ticket'}};});
   const row=(await db.query('SELECT * FROM mobile_push_deliveries')).rows[0];assert.equal(row.lease_owner,'new-worker');assert.equal(row.ticket,null);
  });
  await t.test('history ownership and revocation capability rotate safely',async()=>{
   await seed();const routes={};delete process.env.MOBILE_PUSH_ENABLED;service.registerMobilePushRoutes({get:(p,...h)=>routes['GET '+p]=h,post:(p,...h)=>routes['POST '+p]=h,delete:(p,...h)=>routes['DELETE '+p]=h});
   const res={status(c){this.code=c;return this;},json(v){this.body=v;return this;},end(){}};
   await routes['GET /api/mobile/push/history'].at(-1)({query:{},authenticatedUser:{userId:'other'}},res);assert.equal(res.body.notices.length,0);
   await routes['GET /api/mobile/push/history'].at(-1)({query:{},authenticatedUser:{userId:'owner'}},res);assert.equal(res.body.notices.length,1);
   process.env.MOBILE_PUSH_ENABLED='true';const req={body:{token:'ExpoPushToken[fixturetoken123]',platform:'android',userId:'untrusted'},authenticatedUser:{userId:'owner',exp:Math.floor(Date.now()/1000)+3600}};
   await routes['POST /api/mobile/push/devices'].at(-1)(req,res);const first=res.body.revocationSecret;assert.ok(first);
   req.authenticatedUser.userId='other';await routes['POST /api/mobile/push/devices'].at(-1)(req,res);const second=res.body.revocationSecret;
   await routes['DELETE /api/mobile/push/devices'].at(-1)({body:{token:req.body.token,revocationSecret:first}},res);assert.equal((await db.query('SELECT active FROM mobile_push_devices')).rows[0].active,true);
   await routes['DELETE /api/mobile/push/devices'].at(-1)({body:{token:req.body.token,revocationSecret:second}},res);assert.equal((await db.query('SELECT active FROM mobile_push_devices')).rows[0].active,false);delete process.env.MOBILE_PUSH_ENABLED;
  });
 }finally{if(db)await db.end();if(started)run('pg_ctl',['-D',data,'-m','fast','-w','stop']);console.log('Disposable PostgreSQL stopped; artifacts:',folder);}
});
