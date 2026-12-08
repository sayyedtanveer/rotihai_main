const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const net=require('node:net');
const {execFileSync}=require('node:child_process');
const ts=require('typescript');
const {Pool}=require('pg');
const {drizzle}=require('drizzle-orm/node-postgres');
const {getTableColumns,getTableName}=require('drizzle-orm');
const express=require('express');

function load(file,mocks={}) {
  const m={exports:{}};
  const source=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  new Function('require','module','exports',source)(n=>mocks[n]??require(n),m,m.exports);
  return m.exports;
}
const bin=process.env.ROTIHAI_TEST_PG_BIN||'C:/Program Files/PostgreSQL/17/bin';
test('Chef workflows on a new disposable PostgreSQL cluster and fake Expo',{timeout:240000,skip:!fs.existsSync(path.join(bin,'initdb.exe'))},async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'rotihai-chef-test-'));
  const datadir=path.join(root,'data');
  const probe=net.createServer();
  await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  const run=(name,args)=>execFileSync(path.join(bin,name+'.exe'),args,{windowsHide:true,stdio:'ignore',timeout:120000});
  let pool, server, started=false;
  try {
    run('initdb',['-D',datadir,'-U','chef_fixture','-A','trust','--no-locale','--no-sync','-E','UTF8']);
    run('pg_ctl',['-D',datadir,'-l',path.join(root,'pg.log'),'-o',`-h 127.0.0.1 -p ${port}`,'-w','start']);
    started=true;
    pool=new Pool({host:'127.0.0.1',port,user:'chef_fixture',database:'postgres',max:8});
    const schema=load('shared/schema.ts');
    for (const table of [schema.subscriptions,schema.subscriptionDeliveryLogs,schema.rotiSettings]) {
      const columns=Object.values(getTableColumns(table)).map(c=>{
        if(c.primary)return `"${c.name}" varchar PRIMARY KEY DEFAULT gen_random_uuid()`;
        const type=c.enumValues?'text':c.getSQLType();
        return `"${c.name}" ${type}`;
      });
      await pool.query(`CREATE TABLE ${getTableName(table)} (${columns.join(',')})`);
    }
    await pool.query(`CREATE TABLE orders(id varchar PRIMARY KEY,chef_id text,status text,payment_status text,
      delivery_time text,delivery_date text);
      CREATE TABLE partner_users(id varchar PRIMARY KEY,chef_id text NOT NULL);
      INSERT INTO partner_users VALUES('partner-a','a'),('partner-b','b');`);
    for (const file of ['20261124_01_chef_preparation.sql','20261124_02_chef_push.sql']) {
      await pool.query(fs.readFileSync('migrations/'+file,'utf8'));
    }
    const db=drizzle(pool,{schema});
    const prep=load('server/services/partnerPreparation.ts',{'@shared/db':{db,...schema}});
    const today=prep.serviceDay(new Date());
    async function seed(id) {
      await pool.query(`INSERT INTO subscriptions(id,chef_id,status,is_paid,next_delivery_date,remaining_deliveries,delivery_slot_id) VALUES($1,'a','active',true,$2,5,'lunch')`,[id,today]);
    }
    async function log(id,sub,override=null,status='scheduled') {
      await pool.query('INSERT INTO subscription_delivery_logs(id,subscription_id,date,time,status,chef_override_id) VALUES($1,$2,$3,$4,$5,$6)',[id,sub,today,'09:00',status,override]);
    }
    const rejects=(promise,status)=>assert.rejects(promise,error=>error.status===status);
    await t.test('legacy IDs, creation, idempotence and exact transition outbox',async()=>{
      await seed('regular');
      const choices=await Promise.all(Array.from({length:3},()=>prep.prepareOccurrence('regular','a',{status:'preparing'})));
      assert.equal(new Set(choices.map(x=>x.id)).size,1);
      const one=choices[0];
      await rejects(prep.prepareOccurrence('regular','a',{status:'prepared',occurrenceId:'missing'}),404);
      await rejects(prep.prepareOccurrence(one.id,'a',{status:'prepared',subscriptionId:'wrong'}),409);
      await rejects(prep.prepareOccurrence(one.id,'a',{status:'prepared',serviceDate:'2000-01-01'}),409);
      await rejects(prep.prepareOccurrence(one.id,'a',{status:'prepared',deliverySlotId:'dinner'}),409);
      await rejects(prep.prepareOccurrence(one.id,'a',{status:'prepared',assignmentRevision:'stale'}),409);
      assert.equal((await prep.prepareOccurrence(one.id,'a',{status:'prepared'})).status,'prepared');
      await rejects(prep.prepareOccurrence(one.id,'a',{status:'preparing'}),409);
      assert.equal((await pool.query('SELECT * FROM chef_preparation_outbox WHERE occurrence_id=$1',[one.id])).rowCount,2);
      await assert.rejects(log('duplicate','regular'),{code:'23505'});
    });
    await t.test('effective chef, competing reassignment, and ineligible occurrences',async()=>{
      await seed('moved');await log('occ','moved');
      const writer=await pool.connect();
      try {
        await writer.query('BEGIN');
        await writer.query("SELECT id FROM subscriptions WHERE id='moved' FOR UPDATE");
        await writer.query("UPDATE subscription_delivery_logs SET chef_override_id='b' WHERE id='occ'");
        const old=rejects(prep.prepareOccurrence('occ','a',{status:'preparing'}),404);
        await writer.query('COMMIT');
        await old;
      } finally {writer.release();}
      await rejects(prep.prepareOccurrence('occ','unrelated',{status:'preparing'}),404);
      await rejects(prep.prepareOccurrence('occ','b',{status:'prepared'}),409);
      assert.equal((await prep.prepareOccurrence('occ','b',{status:'preparing'})).status,'preparing');
      assert.equal((await pool.query("SELECT chef_id FROM subscriptions WHERE id='moved'")).rows[0].chef_id,'a');
      for (const [name,change] of [['skip',"UPDATE subscription_delivery_logs SET status='skipped' WHERE id='skip-log'"],['unpaid',"UPDATE subscriptions SET is_paid=false WHERE id='unpaid'"],['paused',"UPDATE subscriptions SET status='paused' WHERE id='paused'"]]) {
        await seed(name);await log(name+'-log',name);await pool.query(change);
        await rejects(prep.prepareOccurrence(name+'-log','a',{status:'preparing'}),409);
      }
    });
    await t.test('outbox write failure rolls back preparation',async()=>{
      await seed('rollback');await log('rollback-log','rollback');
      await pool.query("ALTER TABLE chef_preparation_outbox ADD CHECK (occurrence_id <> 'rollback-log')");
      await assert.rejects(prep.prepareOccurrence('rollback-log','a',{status:'preparing'}),error=>error.cause?.code==='23514');
      assert.equal((await pool.query("SELECT status FROM subscription_delivery_logs WHERE id='rollback-log'")).rows[0].status,'scheduled');
    });
    await t.test('post-commit delivery worker reuses the broadcaster and acknowledges each entry once',async()=>{
      const calls=[];
      const worker=load('server/services/preparationOutbox.ts',{
        '@shared/db':{pool},'../websocket':{broadcastSubscriptionDeliveryToAvailableDelivery:async data=>{calls.push(data);}},
      });
      while (await worker.deliverPreparationEvent()) {}
      assert.equal(calls.length,2);
      assert.equal(new Set(calls.map(row=>row.id)).size,2);
      assert.equal(await worker.deliverPreparationEvent(),false);
      assert.equal((await pool.query('SELECT 1 FROM chef_preparation_outbox WHERE delivered_at IS NULL')).rowCount,0);
    });
    const rules=load('server/chefPushRules.ts');
    const mobileRules=load('server/mobilePushRules.ts');
    process.env.JWT_SECRET='disposable-chef-fixture-secret';
    const auth=load('server/partnerAuth.ts');
    const push=load('server/chefPush.ts',{'@shared/db':{pool},'./partnerAuth':auth,'./adminAuth':{requireAdminOrManager:()=> (_req,res)=>res.sendStatus(401)},'./mobilePushRules':mobileRules,
      './mobilePush':{sendExpoPush:()=>{throw Error('Real provider forbidden in fixture');}},'./chefPushRules':rules});
    const projectId='104550a9-47ad-4a5e-89eb-d29b0f3cc4c2';
    const key=Buffer.alloc(32,21);
    const app=express();
    app.use(express.json());
    delete process.env.CHEF_PUSH_ENABLED;
    push.registerChefPushRoutes(app);
    Object.assign(process.env,{CHEF_PUSH_ENABLED:'true',CHEF_EXPO_PROJECT_ID:projectId,CHEF_PUSH_KEY_HEX:key.toString('hex')});
    server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
    const endpoint='http://127.0.0.1:'+server.address().port+'/api/partner/mobile/push/devices';
    const jwt=chef=>auth.generateAccessToken({id:'partner-'+chef,chefId:chef,username:'fixture'});
    const post=(suffix,body,chef,method='POST')=>fetch(endpoint+suffix,{method,headers:{'Content-Type':'application/json',...(chef&&{Authorization:'Bearer '+jwt(chef)})},body:JSON.stringify(body)});
    const device={token:'ExpoPushToken[fixturetoken123]',platform:'android',projectId};
    let b;
    await t.test('authenticated registration, ciphertext, ownership transfer, exact capability revocation',async()=>{
      assert.equal((await post('',device)).status,401);
      assert.equal((await post('',device,'c')).status,403);
      assert.equal((await post('',{...device,projectId:'wrong'},'a')).status,400);
      assert.equal((await post('',{...device,token:'bad'},'a')).status,400);
      const a=await (await post('',{...device,chefId:'b'},'a')).json();
      assert.deepEqual(await (await post('',device,'a')).json(),a);
      b=await (await post('',device,'b')).json();
      assert.notEqual(a.registrationId,b.registrationId);
      const {rows:[stored]}=await pool.query('SELECT * FROM chef_push_devices WHERE id=$1',[b.registrationId]);
      assert.equal(stored.chef_id,'b');
      assert.notEqual(stored.token_ciphertext,device.token);
      assert.equal(rules.decryptToken(key,b.registrationId,stored.token_ciphertext),device.token);
      assert.equal((await post('/revoke',{...a,revocationSecret:'0'.repeat(64)})).status,403);
      for (let i=0;i<2;i++) assert.equal((await post('/revoke',a)).status,204);
      await post('/'+b.registrationId,{},'a','DELETE');
      assert.equal((await pool.query('SELECT revoked_at FROM chef_push_devices WHERE id=$1',[b.registrationId])).rows[0].revoked_at,null);
    });
    await t.test('paid-only capture, moves, stale sends, tickets, receipts and exact invalidation',async()=>{
      await pool.query("INSERT INTO orders(id,chef_id,status,payment_status) VALUES('o','a','confirmed','paid')");
      assert.equal((await pool.query("SELECT * FROM chef_push_events WHERE source_id='o'")).rowCount,0);
      await pool.query("UPDATE orders SET payment_status='confirmed' WHERE id='o'");
      await pool.query("UPDATE orders SET chef_id='b' WHERE id='o'");
      const {rows}=await pool.query("SELECT * FROM chef_push_events WHERE source_id='o' ORDER BY id");
      assert.deepEqual(rows.map(x=>[x.chef_id,x.kind]),[['a','new'],['a','refresh'],['b','assigned']]);
      assert.equal(rules.chefPushMessage({...rows[1],event_id:rows[1].id}).data.orderId,undefined);
      await pool.query('INSERT INTO chef_push_deliveries(event_id,device_id) VALUES($1,$2),($3,$2)',[rows[0].id,b.registrationId,rows[2].id]);
      const config={projectId,key};
      await push.deliverChefPush(config,()=>{throw Error('stale must not send');});
      let sent=0;
      await push.deliverChefPush(config,async(route,body)=>{
        assert.equal(route,'send');assert.equal(body.data.chefId,'b');assert.equal(body.data.orderId,'o');sent++;
        return {data:{status:'ok',id:'fakeTicket'}};
      });
      assert.equal(sent,1);
      assert.equal(await push.deliverChefPush(config,async()=>{throw Error('Duplicate send');}),false);
      await pool.query("UPDATE orders SET status='cancelled' WHERE id='o'");
      assert.equal((await pool.query("SELECT * FROM chef_push_events WHERE source_id='o' AND kind='cancelled' AND chef_id='b'")).rowCount,1);
      await pool.query("UPDATE chef_push_deliveries SET next_attempt=now() WHERE state='receipt'");
      await push.deliverChefPush(config,async()=>({data:{fakeTicket:{status:'error',details:{error:'DeviceNotRegistered'}}}}));
      assert.ok((await pool.query('SELECT revoked_at FROM chef_push_devices WHERE id=$1',[b.registrationId])).rows[0].revoked_at);
    });
    await t.test('expired registration, owner recovery, retry and successful receipt',async()=>{
      const newDevice={...device,token:'ExpoPushToken[rotatedtoken456]'};
      const renewed=await (await post('',newDevice,'b')).json();
      const list=await (await fetch(endpoint,{headers:{Authorization:'Bearer '+jwt('b')}})).json();
      assert.deepEqual(list.devices.map(x=>x.registrationId),[renewed.registrationId]);
      assert.equal((await post('/'+renewed.registrationId,{},'b','DELETE')).status,204);
      const active=await (await post('',newDevice,'b')).json();
      const {rows:[event]}=await pool.query("INSERT INTO orders(id,chef_id,status,payment_status) VALUES('retry','b','confirmed','confirmed') RETURNING chef_push_revision");
      const {rows:[outbox]}=await pool.query("SELECT id FROM chef_push_events WHERE source_id='retry' AND revision=$1",[event.chef_push_revision]);
      await pool.query('INSERT INTO chef_push_deliveries(event_id,device_id) VALUES($1,$2)',[outbox.id,active.registrationId]);
      const config={projectId,key};
      await push.deliverChefPush(config,async()=>{throw new Error('provider timeout');});
      const {rows:[retry]}=await pool.query('SELECT attempts,last_error FROM chef_push_deliveries WHERE event_id=$1',[outbox.id]);
      assert.equal(retry.attempts,1);
      assert.equal(retry.last_error,'PROVIDER_UNAVAILABLE');
      await pool.query('UPDATE chef_push_deliveries SET next_attempt=now() WHERE event_id=$1',[outbox.id]);
      await push.deliverChefPush(config,async()=>({data:{status:'ok',id:'retryTicket'}}));
      await pool.query('UPDATE chef_push_deliveries SET next_attempt=now() WHERE event_id=$1',[outbox.id]);
      await push.deliverChefPush(config,async()=>({data:{retryTicket:{status:'ok'}}}));
      assert.equal((await pool.query('SELECT state FROM chef_push_deliveries WHERE event_id=$1',[outbox.id])).rows[0].state,'sent');
      await pool.query('UPDATE chef_push_devices SET active_until=now() WHERE id=$1',[active.registrationId]);
      const replaced=await (await post('',newDevice,'b')).json();
      assert.notEqual(replaced.registrationId,active.registrationId);
    });
  } finally {
    delete process.env.CHEF_PUSH_ENABLED;
    if(server) await new Promise(resolve=>server.close(resolve));
    if(pool) await pool.end();
    if(started) run('pg_ctl',['-D',datadir,'-m','fast','-w','stop']);
    t.diagnostic('Disposable PostgreSQL stopped: '+root);
  }
});
