const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const ts = require('typescript');

function compile(source, variables = {}) {
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Function(...Object.keys(variables), output)(...Object.values(variables));
}

function moduleExports(path) {
  const exports = {};
  compile(fs.readFileSync(path, 'utf8'), { exports });
  return exports;
}

function sourceNode(path, matcher) {
  const parsed = ts.createSourceFile(path, fs.readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
  function find(node) {
    return matcher(node) ? node : ts.forEachChild(node, find);
  }
  const result = find(parsed);
  assert.ok(result, path);
  return result;
}

const execution = moduleExports('shared/hybridDeliveryExecution.ts');
const { buildBill } = moduleExports('shared/billing.ts');
const { partnerOrderView, calculatePartnerOrderTotal } = moduleExports('server/partnerOrderView.ts');
const chef = { role: 'partner', id: 'fixture-partner', chefId: 'fixture-hotel' };
const rider = { role: 'rider', id: 'fixture-rider' };
const admin = { role: 'admin', id: 'fixture-admin' };
const origin = Date.parse('2026-12-03T08:00:00Z');

for (const scenario of [
  { label: 'below-minimum hotel', hotel: 18000, compensation: 2500, rider: 0, gross: 500, exposure: 0 },
  { label: 'minimum met hotel', hotel: 20000, compensation: 0, rider: 0, gross: 3000, exposure: 0 },
  { label: 'funded platform', hotel: 18000, compensation: 0, rider: 2200, gross: 800, exposure: 0 },
  { label: 'approved platform shortfall', hotel: 18000, compensation: 0, rider: 3500, gross: -500, exposure: 500 },
]) {
  test('full paise reconciliation: ' + scenario.label, () => {
    const bill = Object.freeze(buildBill(23700, 3000, 500, 1000, 5000));
    assert.equal(bill.payablePaise, 21200);
    assert.equal(bill.payablePaise + bill.walletCreditPaise, 26200);
    const originalFoodPaise = 25000;
    assert.equal(originalFoodPaise - bill.subtotalPaise, 1300);
    const menuMarkup = originalFoodPaise - scenario.hotel;
    assert.equal(menuMarkup - 1300, bill.subtotalPaise - scenario.hotel);
    const snapshot = Object.freeze({
      version: 1, chefId: chef.chefId, quoteId: 'fixture-quote', mode: 'hybrid', pincode: '400070',
      customerFeePaise: bill.deliveryFeePaise, customerPayablePaise: bill.payablePaise,
      hotelSubtotalPaise: scenario.hotel, hotelMinimumPaise: 20000, hotelCompensationPaise: scenario.compensation,
      hotelBasis: null, confirmationTimeoutMinutes: 5, agreements: {}, riderRate: {}, customerRate: {},
      platformFallback: scenario.rider ? {
        riderPayoutPaise: scenario.rider, sponsor: scenario.exposure ? 'platform' : null,
        maxShortfallPaise: scenario.exposure, payoutCeilingPaise: 3500,
      } : null,
    });
    let state = execution.initialHybridDeliveryState();
    let revision = 0;
    const run = (actor, command) => {
      revision++;
      state = execution.transitionHybridDelivery(snapshot, state, { actor, command, revision, now: new Date(origin + revision * 1000) }).state;
    };
    const review = () => execution.hybridDeliveryReconciliation(snapshot, state);
    run(chef, { type: 'accept_food', route: scenario.rider ? 'platform' : 'hotel' });
    if (scenario.rider) {
      run(rider, { type: 'claim' });
      const assignmentRevision = state.assignmentRevision;
      run(rider, { type: 'accept_rider', assignmentRevision });
      run(chef, { type: 'ready' });
      run(rider, { type: 'pickup', assignmentRevision });
      assert.equal(review().pendingEntitlementPaise, scenario.rider);
      assert.equal(review().riderDeliveryPaise, 0);
      run(rider, { type: 'deliver', assignmentRevision });
    } else {
      const commitmentReference = 'fixture-route-commitment';
      run(chef, { type: 'confirm_hotel', commitmentReference });
      run(chef, { type: 'ready' });
      run(chef, { type: 'hotel_pickup', commitmentReference });
      assert.equal(review().pendingEntitlementPaise, scenario.compensation);
      assert.equal(review().hotelDeliveryPaise, 0);
      run(admin, { type: 'complete_hotel', evidenceReference: 'verified-fixture-proof' });
    }
    const earned = review();
    assert.equal(earned.customerPayablePaise, bill.payablePaise);
    assert.equal(earned.agreedHotelFoodPaise, scenario.hotel);
    assert.equal(earned.customerFeePaise, bill.deliveryFeePaise);
    assert.equal(earned.hotelDeliveryPaise, scenario.compensation);
    assert.equal(earned.riderDeliveryPaise, scenario.rider);
    assert.equal(earned.grossDeliveryBalancePaise, scenario.gross);
    assert.equal(earned.authorizedRiderShortfallPaise, scenario.exposure);
    assert.equal(earned.recordedPaidPaise, 0);
    const owed = scenario.rider + scenario.compensation;
    assert.equal(earned.payableEntitlementPaise, owed);
    if (owed) {
      run(admin, { type: 'record_paid', reference: 'bank:fixture-receipt' });
      assert.equal(review().recordedPaidPaise, owed);
      assert.equal(review().payableEntitlementPaise, 0);
    }
  });
}

const hybridManaged = order => order.billingSnapshot?.hybridDeliveryVersion === 1;
const serverPartnerPath = 'server/partnerRoutes.ts';

function routeCallback(path, route, deps) {
  const routeCall = sourceNode(path, node => ts.isCallExpression(node) && node.expression.getText() === 'app.get' &&
    node.arguments[0]?.text === route);
  return compile('return (' + routeCall.arguments.at(-1).getText() + ');', deps);
}

test('managed Partner income reports use frozen food basis and omit retail price', async () => {
  const base = {
    chefId: chef.chefId, status: 'delivered', paymentStatus: 'confirmed', createdAt: new Date(),
    items: [{ id: 'fixture-menu-item', variantName: 'Large', price: 420, hotelPrice: 13, quantity: 2 }],
  };
  const orders = [
    { ...base, id: 'managed-valid', billingSnapshot: { hybridDeliveryVersion: 1 } },
    { ...base, id: 'managed-missing', billingSnapshot: { hybridDeliveryVersion: 1 } },
    { ...base, id: 'managed-rejected', status: 'rejected', billingSnapshot: { hybridDeliveryVersion: 1 } },
    { ...base, id: 'legacy', billingSnapshot: null },
  ];
  const partnerAmountSource = sourceNode(serverPartnerPath, node =>
    ts.isFunctionDeclaration(node) && node.name?.text === 'partnerFoodIncomePaise');
  const reads = [];
  const partnerFoodIncomePaise = compile(partnerAmountSource.getText() + '\nreturn partnerFoodIncomePaise;', {
    hybridManaged, calculatePartnerOrderTotal,
    getHybridDelivery: async id => {
      reads.push(id);
      return { snapshot: { chefId: chef.chefId, hotelSubtotalPaise: id === 'managed-valid' ? 18937 : null } };
    },
  });
  for (const endpoint of ['/api/partner/dashboard/metrics', '/api/partner/income-report']) {
    const handler = routeCallback(serverPartnerPath, endpoint, {
      legacyCustomerFallback: compile(sourceNode(serverPartnerPath, n=>ts.isFunctionDeclaration(n) && n.name?.text==='legacyCustomerFallback').getText()+'\nreturn legacyCustomerFallback;'),
      storage: { getChefById:async id=>{assert.equal(id,chef.chefId);return {chefType:'restaurant'};}, getOrdersByChefId: async chefId => {
        assert.equal(chefId, chef.chefId);
        return orders;
      } },
      partnerFoodIncomePaise, hybridManaged, partnerOrderView, calculatePartnerOrderTotal,
    });
    let payload;
    await handler({ partner: { chefId: chef.chefId } }, {
      json(value) { payload = value; },
      setHeader(name, value) { assert.equal(name, 'Cache-Control'); assert.equal(value, 'private, no-store'); },
      status(code) { throw new Error('Unexpected status ' + code); },
    });
    assert.equal(payload.totalIncome ?? payload.totalRevenue, 215.37);
    assert.equal(payload.unavailableManagedOrderCount, 1);
    if (payload.orderBreakdown) {
      const managed = payload.orderBreakdown.find(order => order.orderId === 'managed-valid');
      assert.equal(managed.orderIncome, 189.37);
      assert.equal(managed.items[0].price, undefined);
      assert.equal(managed.items[0].hotelPrice, undefined);
      assert.equal(payload.orderBreakdown.find(order => order.orderId === 'managed-missing').orderIncome, null);
      assert.equal(payload.orderBreakdown.find(order => order.orderId === 'legacy').orderIncome, 26);
    }
  }
  assert.deepEqual(reads, ['managed-valid', 'managed-missing', 'managed-valid', 'managed-missing']);
});

test('legacy Admin payout lookup cannot create a managed order payout', async () => {
  const method = sourceNode('server/storage.ts', node =>
    ts.isMethodDeclaration(node) && node.name?.getText() === 'getChefPayoutDetails');
  const writes = [];
  const base = { createdAt: new Date(), chefId: chef.chefId, items: [{ price: 270, hotelPrice: 180, quantity: 1 }] };
  const db = { query: {
    orders: { findMany: async () => [
      { ...base, id: 'managed', billingSnapshot: { hybridDeliveryVersion: 1 } },
      { ...base, id: 'legacy', billingSnapshot: null },
    ] },
    payoutTransactions: { findFirst: async () => undefined },
  } };
  const service = compile('return ({' + method.getText() + '});', { db, hybridManaged });
  service.createChefPayout = async (_chef, order) => {
    writes.push(order);
    return { id: 'existing-payout-workflow', status: 'pending' };
  };
  const report = await service.getChefPayoutDetails(new Date(Date.now() - 10000), new Date(Date.now() + 10000));
  assert.deepEqual(writes, ['legacy']);
  assert.equal(report.managedOrdersExcluded, 1);
  assert.equal(report.totalChefEarnings, 180);
  assert.equal(report.totalOrders, 1);
});


test('legacy Admin platform earnings exclude managed amounts and linked referrals', async () => {
  const method = sourceNode('server/storage.ts', node =>
    ts.isMethodDeclaration(node) && node.name?.getText() === 'getRothiaiEarningsReport');
  const base = { createdAt: new Date(), chefId: chef.chefId, items: [{ price: 270, hotelPrice: 180, quantity: 1 }],
    deliveryFee: 30, discount: 0, walletAmountUsed: 10 };
  const db = { query: {
    orders: { findMany: async () => [
      { ...base, id: 'managed', billingSnapshot: { hybridDeliveryVersion: 1 } },
      { ...base, id: 'legacy', billingSnapshot: null },
    ] },
    referrals: { findMany: async () => [
      { status: 'completed', firstOrderId: 'managed', referrerBonus: 40, referredBonus: 20, createdAt: new Date() },
      { status: 'completed', firstOrderId: 'legacy', referrerBonus: 5, referredBonus: 7, createdAt: new Date() },
    ] },
  } };
  const service = compile('return ({' + method.getText() + '});', { db, hybridManaged });
  const report = await service.getRothiaiEarningsReport(new Date(Date.now() - 10000), new Date(Date.now() + 10000));
  assert.equal(report.managedOrdersExcluded, 1);
  assert.equal(report.breakdown.platformCommission, 90);
  assert.equal(report.breakdown.deliveryFeeEarnings, 30);
  assert.equal(report.breakdown.referralBonusesSpent, 12);
  assert.equal(report.totalRothiaiEarnings, 108);
});
