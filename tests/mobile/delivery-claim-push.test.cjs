const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { execFileSync } = require('node:child_process');
const { Pool } = require('pg');
const ts = require('typescript');

function load(name, dependencies = {}) {
  const source = fs.readFileSync(name, 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const m = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(id => dependencies[id] ?? require(id), m, m.exports);
  return m.exports;
}
const bin = process.env.ROTIHAI_TEST_PG_BIN || 'C:/Program Files/PostgreSQL/17/bin';
test('Delivery registers eligible riders, rechecks claims and revokes devices', {skip:!fs.existsSync(path.join(bin,'initdb.exe'))}, async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'delivery-claim-push-'));
  const run = (name, args) => execFileSync(path.join(bin, name + '.exe'), args, {windowsHide:true, stdio:'ignore', timeout:60000});
  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0,'127.0.0.1',resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const data = path.join(folder,'data');
  let started = false, db;
  try {
    run('initdb',['-D',data,'-U','fixture','-A','trust','--no-locale','-E','UTF8']);
    run('pg_ctl',['-D',data,'-l',path.join(folder,'pg.log'),'-o','-h 127.0.0.1 -p '+port,'-w','start']);
    started = true;
    db = new Pool({host:'127.0.0.1', port, database:'postgres', user:'fixture'});
    await db.query(`CREATE TABLE orders(id varchar PRIMARY KEY, status text, assigned_to text, billing_snapshot jsonb);
      CREATE TABLE delivery_personnel(id varchar PRIMARY KEY,is_active boolean,status text,hybrid_service_pincodes text[]);
      CREATE TABLE hybrid_delivery_executions(order_id varchar PRIMARY KEY,state jsonb,snapshot jsonb,deadline_at timestamptz);`);
    await db.query(fs.readFileSync('migrations/20261202_delivery_claim_push.sql','utf8'));
    await db.query(fs.readFileSync('migrations/20261204_delivery_claim_push_receipts.sql','utf8'));
    const sent = [];
    const receipts = {};
    let receiptCalls = 0;
    const due = () => db.query("UPDATE delivery_claim_push_receipts SET retry_at=now() WHERE state='pending'");
    const sendExpoPush = async (operation, request) => {
      if (operation === 'getReceipts') {
        receiptCalls++;
        return { data: Object.fromEntries(request.ids.filter(id => id in receipts).map(id => [id, receipts[id]])) };
      }
      return { data: request.map(message => {
        sent.push(message);
        return { status: 'ok', id: `ticket-${sent.length}` };
      }) };
    };
    const service = load('server/deliveryClaimPush.ts',{
      '@shared/db':{pool:db}, './deliveryAuth':{requireDeliveryAuth:()=>()=>{}},
      './mobilePushRules':load('server/mobilePushRules.ts'),
      './mobilePush':{sendExpoPush}
    });
    const routes = {};
    process.env.DELIVERY_PUSH_ENABLED='false';
    service.registerDeliveryClaimPush({post:(path,...handlers)=>{routes[path]=handlers.at(-1);}});
    const projectId='247ff5d1-dd03-48c5-9f54-bfa263cabf5f';
    Object.assign(process.env,{DELIVERY_PUSH_ENABLED:'true',DELIVERY_EXPO_PROJECT_ID:projectId,JWT_SECRET:'synthetic-test-only'});
    const res = {code:200,status(code){this.code=code;return this;},json(body){this.body=body;},sendStatus(code){this.code=code;}};
    const register=async (rider,token)=>{
      await routes['/api/delivery/mobile-push']({delivery:{deliveryId:rider,exp:Date.now()/1000+3600},body:{token,projectId}},res);
      assert.equal(res.code,200); return res.body.secret;
    };
    const token='ExpoPushToken[availablefixture]';
    await db.query(`INSERT INTO delivery_personnel VALUES ('a',true,'available',ARRAY['400001']),('b',true,'busy',ARRAY['400001']);
      INSERT INTO orders(id,status,assigned_to) VALUES ('one','accepted_by_chef',NULL),('two','accepted_by_chef',NULL)`);
    const originalSecret=await register('a',token);
    await register('b','ExpoPushToken[busyfixturetoken]');
    await service.queueDeliveryClaim({id:'one',status:'confirmed'});
    assert.equal((await db.query('SELECT * FROM delivery_claim_push_jobs')).rowCount,0);
    for(const id of ['one','two']) await service.queueDeliveryClaim({id,status:'accepted_by_chef'});
    await db.query("UPDATE orders SET assigned_to='b' WHERE id='two'");
    await service.flushDeliveryClaims();
    assert.equal(sent.length,1);
    assert.equal(sent[0].to,token);
    assert.equal(sent[0].data.type,'delivery_claim');
    assert.equal(sent[0].data.orderId,'one');
    assert.equal(sent[0].data.offerId,'delivery-legacy:one');
    assert.ok(Date.parse(sent[0].data.expiresAt)>Date.now());
    await service.queueDeliveryClaim({id:'one',status:'accepted_by_chef'});
    await service.flushDeliveryClaims();
    assert.equal(sent.length,1);
    let rows = (await db.query('SELECT * FROM delivery_claim_push_receipts')).rows;
    assert.equal(rows[0].state, 'pending');
    assert.equal(rows[0].offer_id, 'delivery-legacy:one');
    assert.equal(rows[0].ticket_id, 'ticket-1');
    assert.doesNotMatch(JSON.stringify(rows), /ExpoPushToken/);
    await service.pollDeliveryClaimReceipts();
    assert.equal(receiptCalls, 0);
    await due();
    await Promise.all([service.pollDeliveryClaimReceipts(), service.pollDeliveryClaimReceipts()]);
    assert.equal(receiptCalls, 1);
    assert.equal((await db.query('SELECT state FROM delivery_claim_push_receipts')).rows[0].state, 'pending');

    // A delayed invalidation from before refresh must leave the current registration alone.
    const secret = await register('a', token);
    assert.notEqual(originalSecret, secret);
    receipts['ticket-1'] = { status: 'error', details: { error: 'DeviceNotRegistered' } };
    await due();
    await service.pollDeliveryClaimReceipts();
    assert.equal((await db.query('SELECT error_code FROM delivery_claim_push_receipts')).rows[0].error_code, 'DeviceNotRegistered');
    assert.equal((await db.query('SELECT 1 FROM delivery_push_devices WHERE token=$1', [token])).rowCount, 1);

    const deadline = new Date(Date.now() + 60000).toISOString();
    await db.query("INSERT INTO orders VALUES ('managed','prepared',NULL,'{\"hybridDeliveryVersion\":1}')");
    await db.query(`INSERT INTO hybrid_delivery_executions VALUES ('managed',jsonb_build_object('route','platform_offer',
      'offerDeadline',$1::text),'{"pincode":"400001"}',$1::timestamptz)`, [deadline]);
    const offer = { id: `delivery-offer:managed:${deadline}`, deadline, revision: 2 };
    process.env.DELIVERY_ORDER_ALARM_V1 = 'true';
    const second = 'ExpoPushToken[secondavailablefixture]';
    await register('a', second);
    let partial = true;
    const managedSender = (operation, messages) => sendExpoPush(operation, messages).then(response => {
      if (partial) {
        partial = false;
        response.data[1] = { status: 'error', details: { error: 'MessageRateExceeded' } };
      }
      return response;
    });
    await assert.rejects(service.sendManagedDeliveryClaim('managed', offer, ['a', 'b'], managedSender), /retried/);
    await service.sendManagedDeliveryClaim('managed', offer, ['a', 'b'], managedSender);
    assert.deepEqual(sent.slice(1).map(m => m.to), [token, second, second]);
    assert.equal(sent.at(-1).data.revision, 2);
    assert.equal(sent.at(-1).channelId, 'delivery-offers-v1');
    assert.equal(sent.at(-1).sound, 'rotihai_rider_offer.wav');
    assert.equal(sent.at(-1).collapseId.length,64);
    receipts['ticket-2'] = { status: 'ok' };
    receipts['ticket-4'] = { status: 'error', details: { error: 'DeviceNotRegistered' } };
    await due();
    await service.pollDeliveryClaimReceipts();
    rows = (await db.query("SELECT ticket_id,state,error_code FROM delivery_claim_push_receipts WHERE order_id='managed' ORDER BY ticket_id")).rows;
    assert.deepEqual(rows, [
      { ticket_id: 'ticket-2', state: 'provider_accepted', error_code: null },
      { ticket_id: 'ticket-4', state: 'failed', error_code: 'DeviceNotRegistered' },
    ]);
    assert.equal((await db.query('SELECT 1 FROM delivery_push_devices WHERE token=$1', [second])).rowCount, 0);

    const missingOffer = { ...offer, id: `${offer.id}:missing-receipt` };
    await service.sendManagedDeliveryClaim('managed', missingOffer, ['a']);
    await db.query("UPDATE delivery_claim_push_receipts SET attempts=7 WHERE ticket_id='ticket-5'");
    await due();
    await service.pollDeliveryClaimReceipts();
    assert.deepEqual((await db.query("SELECT state,error_code,attempts FROM delivery_claim_push_receipts WHERE ticket_id='ticket-5'")).rows[0],
      { state: 'failed', error_code: 'RECEIPT_TIMEOUT', attempts: 8 });
    await routes['/api/delivery/mobile-push/revoke']({body:{token,secret}},res);
    assert.equal((await db.query('SELECT * FROM delivery_push_devices WHERE token=$1',[token])).rowCount,0);
  } finally {
    if(db) await db.end();
    if(started) run('pg_ctl',['-D',data,'-m','fast','-w','stop']);
  }
});
