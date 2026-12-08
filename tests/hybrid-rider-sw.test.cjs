const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

test('the existing browser worker suppresses duplicate and expired managed offer notifications', async () => {
  const events = new Map();
  const displayed = [{ tag: 'already-shown' }];
  const worker = {
    addEventListener: (name, callback) => events.set(name, callback),
    registration: {
      getNotifications: async ({ tag }) => displayed.filter((notice) => notice.tag === tag),
      showNotification: async (title, options) => displayed.push({ title, tag: options.tag }),
    },
  };
  vm.runInNewContext(fs.readFileSync('client/public/sw.js', 'utf8'), { self: worker, console: { log() {}, error() {} } });
  const push = (value) => new Promise((resolve) => events.get('push')({ data: { json: () => value }, waitUntil: resolve }));
  const offer = (id, time = Date.now() + 60_000) => ({
    title: 'Delivery available', tag: id, data: { hybridOffer: { id, deadline: new Date(time).toISOString() } },
  });

  await Promise.all([push(offer('managed-1')), push(offer('managed-1'))]);
  await push(offer('already-shown'));
  await push(offer('expired', Date.now() - 60_000));
  await push({ ...offer('mismatch'), tag: 'other' });
  await push({ title: 'Legacy notification', tag: 'legacy' });
  assert.deepEqual(displayed.map((notice) => notice.tag), ['already-shown', 'managed-1', 'legacy']);
});

test('the worker never reuses old stored Chef API responses while offline', async () => {
  for (const hostname of ['127.0.0.1', 'rotihai.example.test']) {
    const events = new Map();
    const worker = {location:{hostname},addEventListener:(name,callback)=>events.set(name,callback)};
    const caches = { match(){ assert.fail('API fetch must never reach an offline cache'); } };
    const fetch = async (_request, options) => { assert.equal(options.cache,'no-store'); throw Error('offline'); };
    vm.runInNewContext(fs.readFileSync('client/public/sw.js','utf8'),{self:worker,URL,fetch,caches,Response});
    const response = await new Promise(resolve=>events.get('fetch')({
      request:{method:'GET',url:'https://'+hostname+'/api/chefs/by-pincode/400001'},respondWith:resolve,
    }));
    assert.equal(response.status,503);
    assert.equal(response.headers.get('Cache-Control'),'no-store');
  }
});
