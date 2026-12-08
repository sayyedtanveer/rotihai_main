const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = ts.createSourceFile('storage.ts', read('server/storage.ts'), ts.ScriptTarget.Latest, true);
const methods = [];
const wanted = new Set([
  'applyReferralBonus', 'lockReferralAccounting', 'hasVerifiedReferralPayment',
  'isAuthenticatedReferralOrder', 'completeReferralOnFirstOrder', 'adminApproveReferral',
  'closeReferral', 'adminCancelReferral', 'setReferralFraudFlag',
]);
function visit(node) {
  if (ts.isMethodDeclaration(node) && wanted.has(node.name.getText(source))) methods.push(node.getText(source));
  ts.forEachChild(node, visit);
}
visit(source);
const compiled = ts.transpileModule('class ReferralStorage {\n' + methods.join('\n') + '\n}', {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

function setup() {
  const tables = {
    users: [
      { id: 'buyer', walletBalance: 0, createdAt: new Date(0) },
      { id: 'friend', walletBalance: 230, createdAt: new Date(0), referralCode: 'SYNTHETIC' },
    ],
    orders: [{ id: 'friend-delivery', userId: 'friend', status: 'delivered' }],
    referrals: [],
    walletTransactions: [],
  };
  const receipts = [];
  const settings = {
    isActive: true, minOrderAmount: 100, referrerBonus: 50, referredBonus: 20,
    maxReferralsPerMonth: 10, maxEarningsPerMonth: 500, expiryDays: 30,
  };
  const table = name => new Proxy({ name }, { get: (target, prop) => target[prop] ?? prop });
  const schemas = Object.fromEntries(Object.keys(tables).map(name => [name, table(name)]));
  const eq = (field, value) => row => row[field] === value;
  const gte = (field, value) => row => row[field] >= value;
  const and = (...checks) => row => checks.every(check => check(row));
  const sql = (parts, ...params) => {
    if (params[0] === 'balanceAfter' && params[1] === 'balanceBefore') return row => row.balanceAfter < row.balanceBefore;
    return { text: parts.join('?'), params };
  };
  function matches(name, filter) { return tables[name].filter(filter || (() => true)); }
  const tx = {
    query: Object.fromEntries(Object.keys(tables).map(name => [name, {
      findFirst: async ({ where }) => matches(name, typeof where === 'function' && where.length === 2
        ? where(schemas[name], { eq, and, gte }) : where)[0],
      findMany: async ({ where }) => matches(name, typeof where === 'function' && where.length === 2
        ? where(schemas[name], { eq, and, gte }) : where),
    }])),
    select: () => ({ from: schema => ({ where: filter => Object.assign(
      Promise.resolve(matches(schema.name, filter)), { for: async () => matches(schema.name, filter) },
    ) }) }),
    update: schema => ({ set: values => ({ where: async filter => {
      for (const row of matches(schema.name, filter)) Object.assign(row, values);
    } }) }),
    insert: schema => ({ values: async values => {
      const entry = { id: 'attribution', createdAt: new Date(), ...values };
      tables[schema.name].push(entry);
      return [entry];
    } }),
    execute: async ({ text, params }) => {
      if (text.includes('pg_advisory_xact_lock')) return { rows: [] };
      if (text.includes('payment_receipts')) {
        return { rows: receipts.filter(entry => entry.orderId === params[0] &&
          entry.amountPaise === params[1] && entry.outcome === 'confirmed') };
      }
      throw Error('Unexpected synthetic query');
    },
  };
  let tail = Promise.resolve();
  const db = { ...tx, transaction: operation => {
    const result = tail.then(() => operation(tx));
    tail = result.catch(() => {});
    return result;
  } };
  const inArray = (field, values) => row => values.includes(row[field]);
  const bindings = { db, ...schemas, eq, gte, and, inArray, sql };
  const Storage = new Function(...Object.keys(bindings), compiled + '\nreturn ReferralStorage')(...Object.values(bindings));
  const storage = Object.assign(new Storage(), {
    getActiveReferralReward: async () => settings,
    getReferralById: async id => tables.referrals.find(row => row.id === id),
    createWalletTransaction: async credit => {
      const user = tables.users.find(row => row.id === credit.userId);
      const balanceBefore = user.walletBalance;
      const balanceAfter = balanceBefore + (credit.type === 'referral_reversal' ? -credit.amount : credit.amount);
      assert.ok(balanceAfter >= 0);
      assert.ok(!tables.walletTransactions.some(row => row.userId === credit.userId &&
        row.referenceId === credit.referenceId && row.type === credit.type));
      tables.walletTransactions.push({ ...credit, balanceBefore, balanceAfter, createdAt: new Date() });
      user.walletBalance = balanceAfter;
    },
  });
  return { storage, tables, receipts, settings };
}

async function qualifyingFixture() {
  const f = setup();
  f.tables.referrals.push({id:'attribution', referrerId:'friend', referredId:'buyer', status:'pending',
    referrerBonus:50, referredBonus:20, createdAt:new Date(), expiresAt:new Date(Date.now()+86400000)});
  const order = {
    id: 'paid-order', userId: 'buyer', status: 'pending', paymentStatus: 'pending',
    billingSnapshot: { owner: 'buyer', referralIdentityVerified: true }, subtotal: 150, total: 165, createdAt: new Date(),
  };
  f.tables.orders.push(order);
  return { ...f, order };
}

test('attribution, order creation, verified payment, delivery, concurrent issuance and Admin reconcile', async () => {
  const { storage, tables, receipts, order } = await qualifyingFixture();
  assert.equal(tables.referrals[0].status, 'pending');
  assert.equal(await storage.completeReferralOnFirstOrder('buyer', order.id), null);
  order.paymentStatus = 'paid';
  receipts.push({ orderId: order.id, amountPaise: 16500, outcome: 'confirmed' });
  assert.equal(await storage.completeReferralOnFirstOrder(null, order.id), null);
  order.status = 'delivered';
  await Promise.all([
    storage.completeReferralOnFirstOrder('buyer', order.id),
    storage.completeReferralOnFirstOrder('buyer', order.id),
    storage.adminApproveReferral('attribution'),
    storage.completeReferralOnFirstOrder(null, order.id),
  ]);
  assert.equal(tables.walletTransactions.length, 1);
  assert.equal(tables.walletTransactions[0].amount, 50);
  assert.equal(tables.users[1].walletBalance, 280);
  assert.equal(tables.referrals[0].firstOrderId, order.id);
  assert.ok(['completed', 'approved'].includes(tables.referrals[0].status));
});

for (const [scenario, change] of [
  ['delivered but unpaid', order => { order.paymentStatus = 'pending'; }],
  ['cancelled', order => { order.status = 'cancelled'; }],
  ['account inferred from a guest order', order => { order.billingSnapshot.owner = 'guest'; }],
  ['below the minimum', order => { order.subtotal = 99; }],
]) {
  test('earned reward fails closed for ' + scenario, async () => {
    const { storage, tables, receipts, order } = await qualifyingFixture();
    Object.assign(order, { status: 'delivered', paymentStatus: 'paid' });
    receipts.push({ orderId: order.id, amountPaise: 16500, outcome: 'confirmed' });
    change(order);
    assert.equal(await storage.completeReferralOnFirstOrder('buyer', order.id), null);
    assert.equal(tables.walletTransactions.length, 0);
  });
}

test('authenticated delivery with confirmed payment earns reward without an OTP flag or receipt', async () => {
  const { storage, tables, order } = await qualifyingFixture();
  Object.assign(order, { status: 'delivered', paymentStatus: 'confirmed', billingSnapshot: { owner: 'buyer' } });
  await storage.completeReferralOnFirstOrder('buyer', order.id);
  assert.equal(tables.walletTransactions.length, 1);
  assert.equal(tables.walletTransactions[0].amount, 50);
});

test('a new-policy delivery rewards both wallets without payment or prior referrer orders', async () => {
  const { storage, tables, order } = await qualifyingFixture();
  tables.orders.splice(0,1);
  tables.users[1].createdAt = new Date();
  tables.referrals[0].firstOrderId = order.id;
  order.billingSnapshot.referralPolicy = 'delivered-wallet';
  order.billingSnapshot.referralSignupVerified = true;
  order.paymentStatus = 'pending';
  assert.equal(await storage.completeReferralOnFirstOrder('buyer',order.id),null);
  order.status = 'delivered';
  const result = await Promise.all([storage.completeReferralOnFirstOrder(null,order.id),storage.completeReferralOnFirstOrder('buyer',order.id)]);
  assert.equal(result.filter(Boolean).length, 1);
  assert.deepEqual(tables.walletTransactions.map(row=>[row.userId,row.amount]).sort(),[['buyer',20],['friend',50]]);
  assert.equal(tables.users[0].walletBalance,20);
  assert.equal(tables.users[1].walletBalance,280);
  await storage.adminCancelReferral('attribution','Synthetic reversal for both wallets');
  assert.equal(tables.users[0].walletBalance,0);
  assert.equal(tables.users[1].walletBalance,230);
});

test('guest delivery requires the server-bound account and exact order before issuing credits', async () => {
  const { storage, tables, order } = await qualifyingFixture();
  tables.orders.splice(0, 1);
  tables.referrals[0].firstOrderId = order.id;
  order.billingSnapshot = {
    owner: 'guest', referralPolicy: 'delivered-wallet', guestReferralAccountId: 'friend',
  };
  order.status = 'delivered';
  assert.equal(await storage.completeReferralOnFirstOrder(null, order.id), null);
  assert.equal(tables.walletTransactions.length, 0);

  order.billingSnapshot.guestReferralAccountId = 'buyer';
  const other = { ...order, id: 'different-order' };
  tables.orders.push(other);
  assert.equal(await storage.completeReferralOnFirstOrder(null, other.id), null);
  const outcomes = await Promise.all([
    storage.completeReferralOnFirstOrder(null, order.id),
    storage.completeReferralOnFirstOrder(null, order.id),
  ]);
  assert.equal(outcomes.filter(Boolean).length, 1);
  assert.deepEqual(tables.walletTransactions.map(row => [row.userId, row.amount]).sort(), [['buyer', 20], ['friend', 50]]);
});

test('repeated reversal never reclaims a spent credit from later wallet funds', async () => {
  const { storage, tables, receipts, order } = await qualifyingFixture();
  Object.assign(order, { status: 'delivered', paymentStatus: 'paid' });
  receipts.push({ orderId: order.id, amountPaise: 16500, outcome: 'confirmed' });
  await storage.completeReferralOnFirstOrder('buyer', order.id);
  tables.walletTransactions.push({
    userId: 'friend', balanceBefore: 280, balanceAfter: 255,
    amount: 25, createdAt: new Date(Date.now() + 1000),
  });
  tables.users[1].walletBalance = 355;
  await Promise.all([
    storage.adminCancelReferral('attribution', 'Synthetic reversal'),
    storage.adminCancelReferral('attribution', 'Synthetic reversal'),
  ]);
  const reversals = tables.walletTransactions.filter(entry => entry.type === 'referral_reversal');
  assert.equal(reversals.length, 1);
  assert.equal(reversals[0].amount, 25);
  assert.equal(tables.users[1].walletBalance, 330);
  assert.equal(tables.referrals[0].status, 'cancelled');
});

test('standalone bonus compatibility route reads settlement without accepting a submitted total', () => {
  const routes = read('server/routes.ts');
  const start = routes.indexOf('app.post("/api/user/claim-bonus-at-checkout"');
  assert.notEqual(start, -1);
  const route = routes.slice(start, routes.indexOf('\n  });', start));
  assert.match(route, /getSettledReferralBonus\(userId, orderId\)/);
  assert.doesNotMatch(route, /orderTotal|claimReferralBonusAtCheckout/);
});

test('duplicate verified receipt callbacks reconcile an already delivered order only once', async () => {
  const { storage, tables, receipts, order } = await qualifyingFixture();
  Object.assign(order, { status: 'delivered', paymentStatus: 'paid' });
  receipts.push({ orderId: order.id, amountPaise: 16500, outcome: 'confirmed' });
  const db = {
    execute: async () => ({ rows: [] }),
    transaction: async run => run({ execute: async () => ({ rows: [{
      order_id: order.id, amount_paise: 16500, currency: 'INR', outcome: 'confirmed',
    }] }) }),
  };
  const code = ts.transpileModule(read('server/services/paymentReceipts.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  const dependencies = { '../../shared/db': { db }, '../storage': { storage }, 'drizzle-orm': { sql: parts => parts.join('?') } };
  new Function('require', 'exports', 'module', code)(name => dependencies[name], mod.exports, mod);
  const receipt = { provider: 'fixture', transactionId: 'fixture-1', amountPaise: 16500,
    orderId: order.id, currency: 'INR', settledAt: new Date() };
  const replies = await Promise.all([
    mod.exports.recordVerifiedReceipt(receipt), mod.exports.recordVerifiedReceipt(receipt),
  ]);
  assert.ok(replies.every(reply => reply.success));
  assert.equal(tables.walletTransactions.filter(entry => entry.type === 'referral_bonus').length, 1);
  assert.equal(tables.users[1].walletBalance, 280);
});
