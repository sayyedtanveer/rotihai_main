// Disposable loopback cluster only. This process never reads an application DSN.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const bin='C:/Program Files/PostgreSQL/17/bin';
test('two Direct riders contend on separate PostgreSQL sessions, one assignment commits',{
 skip:!fs.existsSync(path.join(bin,'initdb.exe')),timeout:360000
},async t=>{
 assert.ok(!process.env.PGHOSTADDR&&!process.env.PGSERVICE&&!process.env.RENDER&&!process.env.ROTIHAI_HOSTED_QA);
 const prefix=path.join(require('node:os').tmpdir(),'direct-claim-');
 const probe=require("node:net").createServer();
 await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
 const port=probe.address().port;
 await new Promise(resolve=>probe.close(resolve));
 const run=(name,args,timeout=45000)=>require("node:child_process").execFileSync(path.join(bin,name+'.exe'),args,{windowsHide:true,stdio:'ignore',timeout});
 const pw=crypto.randomBytes(24).toString("hex");
 // Windows can stall during cold cluster initialization. Never reuse a partial
 // cluster or retry a running database, a SQL statement or a test assertion.
 let data;
 for(const timeout of [45000,120000]){
   data=fs.mkdtempSync(prefix);
   const file=data+'.pw';
   fs.writeFileSync(file,pw,{flag:'wx',mode:0o600});
   try{
     run('initdb',['-D',data,'-U','fixture','-A','scram-sha-256','--pwfile='+file,'--no-locale','--no-sync','-E','UTF8'],timeout);
     break;
   }catch(error){
     if(error.code!=='ETIMEDOUT'||timeout!==45000)throw error;
     t.diagnostic('initdb timed out. Retrying once with a fresh disposable directory.');
   }finally{fs.unlinkSync(file)}
 }
 run('pg_ctl',['-D',data,'-l',path.join(data,'test.log'),'-o','-h 127.0.0.1 -p '+port,'-w','start']);
 let pool;
 t.after(async()=>{try{await pool?.end()}finally{run('pg_ctl',['-D',data,'-m','fast','-w','stop'])}});
 process.env.DATABASE_URL='postgresql://fixture:'+pw+'@127.0.0.1:'+port+'/postgres';
 const load=p=>require('tsx/cjs/api').require('../'+p+'.ts',__filename);
 const shared=load('shared/db'),orm=require('drizzle-orm'),schema=load('shared/schema');
 pool=shared.pool;
 assert.equal((await pool.query('show data_directory')).rows[0].data_directory.replaceAll('\\','/').toLowerCase(),data.replaceAll('\\','/').toLowerCase());
 for(const table of [schema.orders,schema.deliveryPersonnel]){
   const columns=Object.values(orm.getTableColumns(table)).map(c=>'"'+c.name+'" '+(c.enumValues?'text':c.getSQLType())+(c.primary?' PRIMARY KEY':''));
   await pool.query('CREATE TABLE '+orm.getTableName(table)+' ('+columns.join(',')+')');
 }
 await pool.query(`ALTER TABLE delivery_personnel ADD COLUMN IF NOT EXISTS hybrid_service_pincodes text[];
  CREATE TABLE chefs(id text primary key,is_active boolean);
  CREATE TABLE hybrid_delivery_executions(order_id text primary key,snapshot jsonb,state jsonb,revision integer default 0,deadline_at timestamptz);
  CREATE TABLE hybrid_delivery_events(order_id text,revision int,operation_id text,fingerprint text,actor jsonb,command jsonb,state_after jsonb,publish_offer boolean,financial_reference text,primary key(order_id,revision));
  INSERT INTO chefs VALUES ('kitchen',true);
  INSERT INTO orders(id,chef_id,status,payment_status,billing_snapshot) VALUES('direct','kitchen','confirmed','confirmed','{"hybridDeliveryVersion":1,"orderSource":"WHATSAPP"}');
  INSERT INTO delivery_personnel(id,name,status,is_active,hybrid_service_pincodes) VALUES
   ('one','Test A','available',true,ARRAY['400070']),('two','Test B','available',true,ARRAY['400070']);`);
 const engine=load("server/hybridDeliveryEngine");
 await engine.enrollHybridDelivery(shared.db,'direct',{version:1,chefId:'kitchen',quoteId:'fixture',customerFeePaise:3000,customerPayablePaise:24000,hotelSubtotalPaise:18000,hotelMinimumPaise:20000,hotelCompensationPaise:2500,confirmationTimeoutMinutes:5,platformOfferTimeoutMinutes:10,mode:'hybrid',pincode:'400070',agreements:{},platformFallback:{riderPayoutPaise:2200,sponsor:null,maxShortfallPaise:0,payoutCeilingPaise:2500}});
 const act=(actor,command,expectedRevision)=>engine.applyHybridDelivery('direct',{actor,command,expectedRevision,operationId:crypto.randomUUID()});
 await act({role:'partner',id:'staff',chefId:'kitchen'},{type:'accept_food',route:'platform'},0);
 const blocker=await pool.connect();
 await blocker.query("BEGIN");
 try{
  await blocker.query("SELECT id FROM orders WHERE id='direct' FOR UPDATE");
  const claims=Promise.allSettled(['one','two'].map(id=>act({role:'rider',id},{type:'claim'},1)));
  let waiting=0;
  for(let i=0;i<100 && waiting<2;i++){
    await new Promise(r=>setTimeout(r,30));
    waiting=(await pool.query("SELECT count(*)::int n FROM pg_stat_activity WHERE wait_event_type='Lock' AND datname=current_database() AND cardinality(pg_blocking_pids(pid))>0 AND state='active'")).rows[0].n;
  }
  await blocker.query('COMMIT');
  const results=await claims;
  assert.equal(waiting,2);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
  const {rows}=await pool.query("SELECT assigned_to, state->>'riderId' rider FROM orders JOIN hybrid_delivery_executions ON order_id=id WHERE revision=2");
  assert.ok(['one','two'].includes(rows[0].assigned_to));assert.equal(rows[0].assigned_to,rows[0].rider);
  assert.equal((await pool.query("select count(*)::int n from delivery_personnel where status='busy'")).rows[0].n,1);
  assert.equal((await pool.query("select count(*)::int n from hybrid_delivery_events where command->>'type'='claim'")).rows[0].n,1);
 }finally{blocker.release(true)}
 await t.test("reply enqueue commits one sealed message and rolls back duplicate intent",async()=>{
   const {enqueue}=load("server/direct/session");
   const {transaction}=load("server/direct/store");
   const client=await pool.connect();
   try{
     await client.query(`CREATE TEMP TABLE wa_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),connection_id uuid,conversation_id uuid,direction text,kind text,status text,correlation uuid);
       CREATE TEMP TABLE wa_outbox(connection_id uuid,conversation_id uuid,message_id uuid REFERENCES wa_messages(id),
       intent_key text unique,correlation uuid,settings_revision int,sealed_reply text,reply_revision int,journey_revision int)`);
     const c=crypto.randomUUID(),v=crypto.randomUUID(),r=crypto.randomUUID(),key=crypto.randomBytes(32).toString('hex');
     const handle={connect:async()=>({query:client.query.bind(client),release(){}})};
     const write=()=>transaction(handle,db=>enqueue(db,{key},c,v,2,3,4,r,{body:'private reply',choices:[],label:''},'bot'));
     await write();
     await assert.rejects(write(),{code:'23505'});
     const {rows}=await client.query("SELECT m.id,o.message_id,o.sealed_reply,o.correlation FROM wa_messages m LEFT JOIN wa_outbox o ON m.id=o.message_id");
     assert.equal(rows.length,1);assert.equal(rows[0].id,rows[0].message_id);
     assert.equal(rows[0].correlation,r);assert.ok(!rows[0].sealed_reply.includes('private reply'));
   }finally{client.release(true)}
 });
 await t.test("P6 independent PostgreSQL workers reserve each recipient once and share the hotel limit",async()=>{
  const {reserveDelivery}=load("server/direct/dispatchSlots");
  await pool.query(`CREATE TABLE wa_commerce_profiles(connection_id text primary key,dispatch_after timestamptz,recipient_slots jsonb);
    CREATE TABLE wa_outbox(id text primary key,connection_id text,state text,next_attempt_at timestamptz,attempts int default 0);
    INSERT INTO wa_outbox(id,connection_id,state,next_attempt_at) SELECT i::text,'A','pending',now() FROM generate_series(1,8)i`);
  const clients=await Promise.all(Array.from({length:8},()=>pool.connect()));
  try{
   const outcomes=await Promise.all(clients.map((db,i)=>reserveDelivery(db,"A","same",String(i+1))));
   assert.equal(outcomes.filter(Boolean).length,1);
   const query=await pool.query("SELECT count(*)::int n FROM wa_outbox WHERE next_attempt_at>now() AND attempts=0");
   assert.equal(query.rows[0].n,7);
   assert.equal(await reserveDelivery(clients[0],"B","same","other"),true);
   await pool.query("UPDATE wa_commerce_profiles SET dispatch_after=now()+interval '1 second' WHERE connection_id='A'");
   assert.equal(await reserveDelivery(clients[1],"A","different","1"),false);
   await pool.query("UPDATE wa_commerce_profiles SET dispatch_after=now()-interval '1 second' WHERE connection_id='A'");
   await pool.query(`UPDATE wa_commerce_profiles SET recipient_slots=recipient_slots||jsonb_build_object('expired',now()-interval '1 minute') WHERE connection_id='A'`);
   assert.equal(await reserveDelivery(clients[1],"A","different","1"),true);
   assert.equal((await pool.query("SELECT recipient_slots ? 'expired' AS stale FROM wa_commerce_profiles WHERE connection_id='A'")).rows[0].stale,false);
   let wait=0;
   assert.equal(await reserveDelivery(clients[0],"A","same","2",ms=>{wait=ms}),false);
   assert.ok(wait>0&&wait<=6000);
   assert.equal((await pool.query("SELECT next_attempt_at>= (recipient_slots->>'same')::timestamptz AS safe FROM wa_outbox JOIN wa_commerce_profiles USING(connection_id) WHERE id='2'")).rows[0].safe,true);
  }finally{clients.forEach(c=>c.release());}
 });
});
