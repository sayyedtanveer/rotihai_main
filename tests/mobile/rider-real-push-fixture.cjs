// Explicitly opt in for one USB test handset. No production application or database is loaded.
require('tsx/cjs');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const express = require('express');
const { Pool } = require('pg');
const ts = require('typescript');

assert.equal(process.env.ROTIHAI_REAL_RIDER_PUSH_FIXTURE, 'authorized-usb-device');
assert.equal(process.env.NODE_ENV, 'test');
const riderProject = '319d96c2-6698-4ecb-93e5-08e3a52ece8d';
const riderId = 'rider-a';
const riderRepo = process.env.ROTIHAI_RIDER_REPO || path.join(__dirname, '../../../rotihai-delivery');
const { fixture } = require(path.resolve(riderRepo, 'tests/fixture.cjs'));
const bin = process.env.ROTIHAI_TEST_PG_BIN || 'C:/Program Files/PostgreSQL/17/bin';
const pg = (name, args) => execFileSync(path.join(bin, name + '.exe'), args, { windowsHide: true, stdio: 'ignore', timeout: 60000 });
const read = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
const listen = (server, port) => new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
const close = server => new Promise(resolve => server.close(resolve));

async function run() {
  const probe = net.createServer();
  await listen(probe, 0);
  const port = probe.address().port;
  await close(probe);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rotihai-rider-real-push-'));
  const data = path.join(folder, 'data');
  const local = fixture();
  const profile = local.riders.get(riderId);
  local.riders.delete('rider-b');
  local.orders.clear();
  local.alerts.clear();
  let started = false;
  let db;
  let api;
  const sockets = new Set();
  try {
    pg('initdb', ['-D', data, '-U', 'fixture', '-A', 'trust', '--no-locale', '-E', 'UTF8']);
    pg('pg_ctl', ['-D', data, '-l', path.join(folder, 'postgres.log'), '-o', `-h 127.0.0.1 -p ${port}`, '-w', 'start']);
    started = true;
    const admin = new Pool({ host: '127.0.0.1', port, database: 'postgres', user: 'fixture' });
    try { await admin.query('CREATE DATABASE rider_push_fixture'); }
    finally { await admin.end(); }
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://fixture@127.0.0.1:${port}/rider_push_fixture`,
      JWT_SECRET: randomBytes(32).toString('hex'),
      DELIVERY_EXPO_PROJECT_ID: riderProject,
      DELIVERY_PUSH_ENABLED: 'false', // The fixture invokes the same workers explicitly.
    });
    ({ pool: db } = require('../../shared/db.ts'));
    await db.query(`CREATE TABLE orders(id varchar PRIMARY KEY, status text, assigned_to text, billing_snapshot jsonb);
      CREATE TABLE delivery_personnel(id varchar PRIMARY KEY,is_active boolean,status text,hybrid_service_pincodes text[]);
      CREATE TABLE hybrid_delivery_executions(order_id varchar PRIMARY KEY,state jsonb,snapshot jsonb,deadline_at timestamptz);`);
    await db.query("INSERT INTO delivery_personnel VALUES ($1,true,'available',ARRAY['400001'])", [riderId]);
    for (const migration of ['20261202_delivery_claim_push.sql', '20261204_delivery_claim_push_receipts.sql']) {
      await db.query(read(`migrations/${migration}`));
    }
    // Use the real JWT middleware with only the profile storage dependency replaced.
    const storage = { async getDeliveryPersonnelById(id) {
      const result = await db.query('SELECT is_active FROM delivery_personnel WHERE id=$1', [id]);
      return result.rowCount ? { isActive: result.rows[0].is_active } : undefined;
    } };
    const authFile = require.resolve('../../server/deliveryAuth.ts');
    const auth = { exports: {} };
    const { outputText } = ts.transpileModule(read('server/deliveryAuth.ts'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    new Function('require', 'module', 'exports', outputText)(id => id === './storage' ? { storage } : require(id), auth, auth.exports);
    require.cache[authFile] = auth;
    const { generateDeliveryToken, requireDeliveryAuth } = auth.exports;
    const { registerDeliveryClaimPush, sendManagedDeliveryClaim, pollDeliveryClaimReceipts } = require('../../server/deliveryClaimPush.ts');
    const { sendExpoPush } = require('../../server/mobilePush.ts');
    const app = express();
    app.use(express.json({ limit: '8kb' }));
    app.post('/api/delivery/login', (req, res) => {
      if (req.body?.phone !== profile.phone || req.body?.password !== 'fixture-only') return res.sendStatus(401);
      const token = generateDeliveryToken(profile);
      local.tokens.set(token, riderId);
      res.json({ token, deliveryPerson: profile });
    });
    app.get('/api/delivery/available-orders', requireDeliveryAuth(), (_req, res) => {
      const now = new Date().toISOString();
      const orders = [...local.orders.values()].filter(order => order.hybridDelivery.offerDeadline > now);
      console.log(`Authenticated Claim refresh: ${orders.length} live synthetic offers`);
      res.json(orders.map(order => ({ ...order, hybridDelivery: { ...order.hybridDelivery, serverNow: now } })));
    });
    app.post('/api/delivery/orders/:id/claim', requireDeliveryAuth(), (_req, res) => res.sendStatus(409));
    registerDeliveryClaimPush(app);
    process.env.DELIVERY_PUSH_ENABLED = 'true';
    const requestFixture = local.server.listeners('request')[0];
    local.server.removeListener('request', requestFixture);
    local.server.on('request', (req, res) => {
      const handled = ['/api/delivery/login', '/api/delivery/mobile-push', '/api/delivery/mobile-push/revoke'];
      const url = new URL(req.url, 'http://127.0.0.1');
      const useApp = handled.includes(url.pathname) || url.pathname === '/api/delivery/available-orders'
        || /^\/api\/delivery\/orders\/[^/]+\/claim$/.test(url.pathname);
      (useApp ? app : requestFixture)(req, res);
    });
    api = local.server;
    api.on('connection', socket => {
      sockets.add(socket);
      socket.once('close', () => sockets.delete(socket));
    });
    await listen(api, 5128);
    console.log('Isolated Rider fixture ready on 127.0.0.1:5128. Commands: status, offer, retry, receipt, expire, quit.');
    const devices = () => db.query('SELECT rider_id,token FROM delivery_push_devices ORDER BY rider_id');
    const fingerprint = value => createHash('sha256').update(value).digest('hex').slice(0, 12);
    let current;
    async function status() {
      const registrations = (await devices()).rows.map(row => ({ rider: row.rider_id, tokenFingerprint: fingerprint(row.token) }));
      const result = await db.query(`SELECT order_id,offer_id,ticket_id,state,error_code,attempts FROM delivery_claim_push_receipts ORDER BY created_at`);
      const receipts = result.rows.map(({ ticket_id, ...row }) => ({ ...row, ticketFingerprint: ticket_id && fingerprint(ticket_id) }));
      console.log(JSON.stringify({ registrations, receipts }));
    }
    async function sendOne(retry) {
      const registered = (await devices()).rows;
      assert.equal(registered.length, 1, 'One test handset must be registered');
      assert.equal(registered[0].rider_id, riderId);
      assert.equal(profile.status, 'available', 'Rider must be available');
      if (!retry) {
        const orderId = `rider-push-${randomUUID()}`;
        const deadline = new Date(Date.now() + 60000).toISOString();
        const offer = { id: `delivery-offer:${orderId}:${deadline}`, revision: 1, deadline };
        current = { orderId, offer };
        local.orders.set(orderId, {
          id: orderId, status: 'prepared', chefId: 'fixture-chef', chefName: 'Fixture Kitchen',
          createdAt: new Date().toISOString(), hybridDelivery: { route: 'platform_offer', revision: 1, offerDeadline: deadline },
        });
        await db.query("INSERT INTO orders VALUES ($1,'prepared',NULL,'{\"hybridDeliveryVersion\":1}')", [orderId]);
        await db.query(`INSERT INTO hybrid_delivery_executions VALUES ($1,jsonb_build_object('route','platform_offer',
          'offerDeadline',$2::text),'{"pincode":"400001"}',$2::timestamptz)`, [orderId, deadline]);
      }
      assert.ok(current, 'Generate a synthetic offer first');
      const { orderId, offer } = current;
      let requests = 0;
      await sendManagedDeliveryClaim(orderId, offer, [riderId], async (operation, messages, accessToken) => {
        assert.equal(operation, 'send');
        assert.equal(messages.length, 1);
        assert.equal(messages[0].to, registered[0].token);
        requests++;
        const response = await sendExpoPush(operation, messages, accessToken);
        console.log(`Expo responded to send with ticket status: ${response.data?.[0]?.status === 'ok' ? 'ok' : 'error'}`);
        return response;
      });
      console.log(`Expo send requests for this command: ${requests}`);
      await status();
    }
    const cli = readline.createInterface({ input: process.stdin, terminal: false });
    for await (const command of cli) {
      if (command === 'quit') { cli.close(); break; }
      try {
        if (command === 'status') await status();
        if (command === 'offer' || command === 'retry') await sendOne(command === 'retry');
        if (command === 'receipt') {
          // Advance the fixture’s poll schedule only. Expo must still return a genuine receipt.
          await db.query("UPDATE delivery_claim_push_receipts SET retry_at=now() WHERE state='pending'");
          await pollDeliveryClaimReceipts();
          await status();
        }
        if (command === 'expire' && current) {
          local.orders.delete(current.orderId);
          await db.query("UPDATE hybrid_delivery_executions SET deadline_at=now() WHERE order_id=$1", [current.orderId]);
        }
      } catch (error) {
        if (error.code === 'ERR_ASSERTION') console.error(error.message);
        else console.error('Fixture action failed. Check registration, Expo access and local database logs.');
      }
    }
  } finally {
    if (api?.listening) {
      const closed = close(api);
      for (const socket of sockets) socket.destroy();
      await closed;
    }
    if (db) await db.end();
    if (started) pg('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

run().catch(error => {
  console.error(`Fixture startup failed (${error.code ?? error.name}).`);
  process.exitCode = 1;
});
