const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function load(file, dependencies = {}, env = {}) {
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', 'process', output)(
    (name) => name==="./businessSwitchState"?require("tsx/cjs/api").require("../server/businessSwitchState.ts",__filename):Object.hasOwn(dependencies, name) ? dependencies[name] : require(name),
    module, module.exports, {env},
  );
  return module.exports;
}

function harness(enabled = true) {
  const chefs = { id: 'id', chefType: 'chefType', maxDeliveryDistanceKm: 'maxDeliveryDistanceKm' };
  const deliverySettings = { id: 'id', isActive: 'isActive' };
  const hybridDeliveryPolicyRevisions = { kind: 'kind', key: 'key', version: 'version' };
  const schema = { chefs, deliverySettings, hybridDeliveryPolicyRevisions };
  const vendors = new Map([
    ['home', { chefType: 'home', maxDeliveryDistanceKm: 5 }],
    ['hotel-a', { chefType: 'restaurant', maxDeliveryDistanceKm: 5 }],
    ['hotel-b', { chefType: 'restaurant', maxDeliveryDistanceKm: 5 }],
    ['unclassified', { chefType: null, maxDeliveryDistanceKm: 5 }],
    ['future-type', { chefType: 'caterer', maxDeliveryDistanceKm: 5 }],
  ]);
  const revisions = [];
  let readCount = 0;
  let queue = Promise.resolve();
  const db = {
    select() {
      readCount++;
      return { from(table) {
        if (table === hybridDeliveryPolicyRevisions) return { orderBy: async () => [...revisions].sort((a,b) =>
          a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key) || b.version - a.version) };
        if (table === chefs) return { where: (id) => ({ for: async () => vendors.has(id) ? [vendors.get(id)] : [] }) };
        if (table === deliverySettings) return { where: async (ids) => ids.filter((id) => id === 'slab-1').map(id => ({id})) };
        throw new Error('Unexpected read');
      } };
    },
    execute: async () => {},
    insert(table) {
      assert.equal(table, hybridDeliveryPolicyRevisions);
      return { values: (policy) => ({ returning: async () => {
        const record = structuredClone({...policy, createdAt: new Date()});
        revisions.push(record);
        return [record];
      } }) };
    },
    transaction(work) {
      const result = queue.then(() => work(db));
      queue = result.catch(() => {});
      return result;
    },
  };
  const source = load('shared/hybridDeliveryPolicy.ts');
  const api = load('server/adminHybridDelivery.ts', {
    '@shared/db': { db },
    '@shared/schema': schema,
    '@shared/hybridDeliveryPolicy': source,
    '@shared/deliveryUtils': load('shared/deliveryUtils.ts'),
    '@shared/addressLocation': load('shared/addressLocation.ts'),
    './billing': {},
    './hybridDeliveryPolicyResolver': load('server/hybridDeliveryPolicyResolver.ts', {"./hostedQaPolicy":require("tsx/cjs/api").require("../server/hostedQaPolicy.ts", __filename),
      '@shared/schema': schema, '@shared/deliveryUtils': {}, '@shared/hybridDeliveryPolicy': source,
      './billing': {}, './hybridDeliveryConsent': {}, './storage': {},
    }),
    'drizzle-orm': { and: (ids) => ids, asc: (v) => v, desc: (v) => v, eq: (_v,id) => id, inArray: (_v,ids) => ids, sql: () => null },
    './storage': { storage: { async updateChef(id, data) {
      const vendor = vendors.get(id);
      if (!vendor) return undefined;
      Object.assign(vendor, data);
      return vendor;
    } } },
  }, { ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED: enabled ? 'true' : undefined });
  const support = { api, revisions, readCount: () => readCount };
  support.global = (fields, role = 'super_admin') => api.writeGlobalHybridDeliverySettings({hybridPolicy: {...revision, ...fields}}, actor(role));
  support.vendor = (id, fields, role = 'super_admin') => api.writeVendorHybridDeliverySettings(id, {hybridPolicy: {...revision, ...fields}}, actor(role));
  return support;
}

const actor = (role) => ({ adminId: `test-${role}`, role });
const revision = { expectedVersion: 0, status: 'approved', effectiveAt: '2026-12-03T00:00:00Z', reason: 'Fixture agreement' };
const modes = { allowedModes: ['platform_only', 'hotel_only', 'hybrid'], selfDeliveryEligible: true, platformRiderEligible: true };
const hotelPolicy = { kind: 'hotelPayout', agreementVerified: true, key: 'hotel-contract', config: { agreementRef: 'signed-hotel-contract', belowMinimumPaise: 2500, maxPayoutPaise: 2500, slabOverrides: [] } };
const fundingPolicy = { kind: 'riderFunding', agreementVerified: true, key: 'default', config: { sponsor: 'platform', fundingAgreementRef: 'approved-cap', maxShortfallPaise: 500 } };
const platformOnly = {
  mode: 'platform_only', selfDeliveryEnabled: false, minimumOrderPaise: null, allowPaidBelowMinimum: false,
  confirmationTimeoutMinutes: null, selfDeliveryRadiusKm: null, platformFallbackAllowed: false,
  fallbackPayoutCeilingPaise: null, hotelPayoutPolicyKey: null,
};
const hybrid = (minimumOrderPaise) => ({
  ...platformOnly, mode: 'hybrid', selfDeliveryEnabled: true, minimumOrderPaise, allowPaidBelowMinimum: true,
  confirmationTimeoutMinutes: 10, selfDeliveryRadiusKm: 4, platformFallbackAllowed: true,
  fallbackPayoutCeilingPaise: 3500, hotelPayoutPolicyKey: 'hotel-contract',
});
const invalid = { code: 'INVALID_HYBRID_POLICY' };

async function approveRestaurant(h) {
  await h.global({ kind: 'businessType', key: 'restaurant', config: modes });
  await h.global(hotelPolicy);
  await h.global(fundingPolicy);
}

test('disabled by default: no policy table reads, no writes, and legacy Chef edit stays available', async () => {
  const h = harness(false);
  assert.deepEqual(await h.api.readHybridDeliverySettings(actor('super_admin'), true), {
    enabled: false, canWrite: false, canApprove: false, policies: [],
  });
  assert.throws(() => h.global(hotelPolicy), {code: 'HYBRID_POLICY_DISABLED'});
  assert.throws(() => h.vendor('hotel-a', {config: hybrid(10000)}), {code: 'HYBRID_POLICY_DISABLED'});
  assert.equal((await h.api.updateChefWithHybridGuard('hotel-a', { chefType: 'home' })).chefType, 'home');
  assert.equal(h.readCount(), 0);
});

test('Home is platform-only and unclassified vendors cannot configure a hotel route', async () => {
  const h = harness();
  await approveRestaurant(h);
  await assert.rejects(h.global({kind: 'businessType', key: 'home', config: modes}), invalid);
  await assert.rejects(h.vendor('home', {config: hybrid(10000)}), invalid);
  await assert.rejects(h.vendor('unclassified', {config: hybrid(10000)}), invalid);
  await assert.rejects(h.vendor('future-type', {config: hybrid(10000)}), invalid);
  assert.equal((await h.vendor('home', {config: platformOnly})).config.mode, 'platform_only');
  await assert.rejects(h.global({kind: 'businessType', key: 'caterer', config: modes}), invalid);
  await h.global({kind: 'businessType', key: 'caterer', config: {allowedModes: ['platform_only'], selfDeliveryEligible: false, platformRiderEligible: true}});
  await assert.rejects(h.vendor('future-type', {config: hybrid(10000)}), invalid);
  assert.equal((await h.vendor('future-type', {config: platformOnly})).config.mode, 'platform_only');
});

test('two restaurant overrides preserve independent minima, mode, payout and funding versions', async () => {
  const h = harness();
  await approveRestaurant(h);
  const a = await h.vendor('hotel-a', {config: hybrid(10000)});
  const b = await h.vendor('hotel-b', {config: {...hybrid(20000), mode: 'hotel_only', platformFallbackAllowed: false, fallbackPayoutCeilingPaise: null}});
  await assert.rejects(h.api.updateChefWithHybridGuard('hotel-a', {chefType: 'home'}), {code: 'HYBRID_POLICY_IN_USE'});
  await assert.rejects(h.api.updateChefWithHybridGuard('hotel-a', {maxDeliveryDistanceKm: 3}), {code: 'HYBRID_POLICY_IN_USE'});
  const all = (await h.api.readHybridDeliverySettings(actor('viewer'), false)).policies;
  assert.equal(a.config.minimumOrderPaise, 10000);
  assert.equal(b.config.minimumOrderPaise, 20000);
  assert.equal(a.config.mode, 'hybrid');
  assert.equal(b.config.mode, 'hotel_only');
  const payout = all.find(policy => policy.id === a.references.hotelPayout.id);
  assert.equal(payout.config.belowMinimumPaise, 2500);
  assert.equal(payout.version, a.references.hotelPayout.version);
  assert.equal(all.find(policy => policy.id === a.references.riderFunding.id).config.maxShortfallPaise, 500);
  assert.equal(3000 - payout.config.belowMinimumPaise, 500);
});

test('invalid modes, agreements, mixed settings, references, distances and money fail validation', async () => {
  const h = harness();
  await h.global({kind: 'businessType', key: 'restaurant', config: modes});
  assert.throws(() => h.global({...hotelPolicy, config: {...hotelPolicy.config, belowMinimumPaise: -1}}), invalid);
  assert.throws(() => h.global({...hotelPolicy, config: {...hotelPolicy.config, agreementRef: ' '}}), invalid);
  assert.throws(() => h.global({kind: 'vendor', key: 'hotel-a', config: hybrid(10000)}), invalid);
  assert.throws(() => h.vendor('hotel-a', {config: {...hybrid(10000), mode: 'unauthorized'}}), invalid);
  assert.throws(() => h.api.writeVendorHybridDeliverySettings('hotel-a', {
    hybridPolicy: {...revision, config: hybrid(10000)}, chefType: 'home',
  }, actor('super_admin')), invalid);
  await assert.rejects(h.vendor('hotel-a', {config: hybrid(10000)}), invalid);
  await assert.rejects(h.global({...hotelPolicy, config: {...hotelPolicy.config,
    slabOverrides: [{deliverySettingId: 'missing', amountPaise: 2200}],
  }}), invalid);
  await approvePayoutAndFunding(h);
  await assert.rejects(h.vendor('hotel-a', {config: {...hybrid(10000), mode: 'hotel_only'}}), invalid);
  await assert.rejects(h.vendor('hotel-a', {config: {...hybrid(10000), selfDeliveryRadiusKm: 6}}), invalid);
});

async function approvePayoutAndFunding(h) {
  await h.global(hotelPolicy);
  await h.global(fundingPolicy);
}

test('roles, version conflicts, blocked dependency retirement and complete history', async () => {
  const h = harness();
  await assert.rejects(h.api.readHybridDeliverySettings(actor('customer'), true), {code: 'HYBRID_POLICY_FORBIDDEN'});
  await assert.rejects(h.global(hotelPolicy, 'viewer'), {code: 'HYBRID_POLICY_FORBIDDEN'});
  await assert.rejects(h.global(hotelPolicy, 'manager'), {code: 'HYBRID_POLICY_APPROVAL_REQUIRED'});
  const draft = await h.global({...hotelPolicy, status: 'draft', effectiveAt: null}, 'manager');
  const command = {...hotelPolicy, expectedVersion: draft.version};
  const results = await Promise.allSettled([h.global(command), h.global(command)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'HYBRID_POLICY_VERSION_CONFLICT');
  const history = (await h.api.readHybridDeliverySettings(actor('viewer'), true)).policies;
  assert.deepEqual(history.map(policy => [policy.version, policy.status, policy.approvedBy]), [
    [2, 'approved', 'test-super_admin'], [1, 'draft', null],
  ]);
  assert.equal(history[0].id, history[1].id);
  assert.deepEqual((await h.api.readHybridDeliverySettings(actor('viewer'), false)).policies, [history[0]]);

  const b = await h.global({kind: 'businessType', key: 'restaurant', config: modes});
  await h.global(fundingPolicy);
  const vendor = await h.vendor('hotel-a', {config: hybrid(10000)});
  await assert.rejects(h.global({kind: b.kind, key: b.key, config: b.config, expectedVersion: b.version, status: 'draft'}, 'manager'), {code: 'HYBRID_POLICY_APPROVAL_REQUIRED'});
  await assert.rejects(h.global({kind: b.kind, key: b.key, config: b.config, expectedVersion: b.version, status: 'disabled'}), {code: 'HYBRID_POLICY_IN_USE'});
  const disabled = await h.vendor('hotel-a', {config: platformOnly, expectedVersion: vendor.version, status: 'disabled'});
  assert.deepEqual(disabled.config, vendor.config);
  assert.deepEqual(disabled.references, vendor.references);
  assert.equal((await h.api.updateChefWithHybridGuard('hotel-a', {chefType: 'home'})).chefType, 'home');
});

test('approved future pricing leaves existing charge and separate rider-rate calculations unchanged', async () => {
  const h = harness();
  await h.global({kind: 'customerPricing', key: 'default', config: {removeOrdinarySubtotalWaiver: true}});
  const { calculateDelivery } = load('shared/deliveryUtils.ts');
  const { MemStorage } = load('server/storage.ts', {
    './catalogMetadata': {},
    '../shared/addressLocation': {},
    '@shared/billing': {},
    '@shared/deliveryUtils': { ordinaryDeliveryPricingVersion: () => 1 },
    './hybridDeliveryEngine': {},
    './publicCatalogEligibility': {},
    '@shared/schema': {},
    './userAuth': {},
    './services/customerOtp': {},
    nanoid: {},
    '@shared/db': { db: {} },
  });
  const store = new MemStorage();
  store.getDeliveryPartnerPayoutByPincodeAndDistance = async (pincode, km) => {
    assert.equal(pincode, '400070');
    assert.equal(km, 1);
    return { minDistance: 0, maxDistance: 2, payoutAmount: 22 };
  };
  const customerSlabs = [{
    id: 'slab-1', name: 'Fixture', minDistance: 0, maxDistance: 2,
    price: 30, minOrderAmount: 200, pincode: '400070', isActive: true,
  }];
  const charge = calculateDelivery(1, 150, customerSlabs, 1, 200, '400070').deliveryFee;
  const payout = await store.calculateDeliveryPartnerPayout(1, '400070');
  assert.equal(charge, 30);
  assert.equal(payout, 22);
  assert.equal(charge - payout, 8);
  const existingWaiver = calculateDelivery(1, 200, customerSlabs, 1, 200, '400070');
  assert.equal(existingWaiver.deliveryFee, 0);
  assert.equal(existingWaiver.freeDeliveryEligible, true);
});
test('payout proposals can omit references or use synthetic QA references but approval rejects both', async () => {
  const h = harness();
  for (const [policy, field] of [[hotelPolicy, 'agreementRef'], [fundingPolicy, 'fundingAgreementRef']]) {
    const config = {...policy.config, [field]: ''};
    const draft = await h.global({...policy, config, status: 'draft', effectiveAt: null});
    assert.equal(draft.config[field], '');
    assert.equal(draft.effectiveAt, null);
    for (const reference of ['', 'LOCAL-QA-DEMO-001']) {
      await assert.rejects(h.global({...policy, expectedVersion: draft.version, config: {...config, [field]: reference}}), invalid);
    }
    const result = await h.api.readHybridDeliverySettings(actor('viewer'), false);
    assert.equal(result.policies.find(row => row.kind === policy.kind).status, 'draft');
  }
});
