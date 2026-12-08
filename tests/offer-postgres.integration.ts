import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import { db, pool } from '@shared/db';
import { calculateQuote, insertBilledOrder, issueQuote, prepareBilling } from '../server/billing';

import { recordVerifiedReceipt, orderPaymentReply, resumeRecordedPayments } from "../server/services/paymentReceipts";

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.port, '55491');
assert.equal(url.pathname, '/rotihai_offer_test');
assert.equal(url.username, 'rotihai_offer_test');

test('PostgreSQL checkout enforces offer tiers, concurrent claims, replay, rollback, and expiry', async t => {
  t.after(() => pool.end());
  const fixture = await db.execute(sql`SELECT current_database() AS name, current_user AS username`);
  assert.deepEqual(fixture.rows[0], { name: 'rotihai_offer_test', username: 'rotihai_offer_test' });
  const suffix = randomUUID();
  const product = 'roti-' + suffix;
  const chef = 'chef-' + suffix;
  await db.execute(sql`INSERT INTO chefs(id,name,description,image,rating,review_count,category_id)
    VALUES (${chef},'Fixture kitchen','','','5',0,'fixture')`);
  await db.execute(sql`INSERT INTO products(id,name,description,price,chef_id,category_id)
    VALUES (${product},'Fixture roti','',10,${chef},'fixture')`);
  await db.execute(sql`INSERT INTO delivery_settings(name,min_distance,max_distance,price)
    VALUES ('Fixture delivery',0,20,20)`);
  const [offer] = (await db.execute(sql`INSERT INTO product_offers
    (product_id,name,promotional_price,max_discounted_quantity,max_order_quantity,max_redemptions,valid_from,valid_until,is_active)
    VALUES (${product},'Fixture promotion',1,5,10,1,now()-interval '1 hour',now()+interval '1 hour',true)
    RETURNING id`)).rows;
  const body = {
    chefId: chef, customerLatitude: 19.0728, customerLongitude: 72.8826, addressPincode: '400070',
    address: 'Fixture address', items: [{ id: product, quantity: 8, price: 0.01 }], total: 0.01,
  };
  const request = (extra: object) => ({ body: { ...body, ...extra }, headers: {}, get: () => undefined });
  const prepare = async (key: string) => {
    const quote = await issueQuote(body, 'guest');
    const reviewed = await prepareBilling(request({ quoteId: quote.quoteId, idempotencyKey: key + suffix }));
    if (!reviewed.values) throw new Error('Expected a new order');
    return { ...reviewed.values, customerName: 'Fixture customer', phone: '0000000000', address: body.address,
      chefId: chef, paymentStatus: 'pending', status: 'pending' };
  };
  const a = await prepare('fixture-attempt-a');
  const b = await prepare('fixture-attempt-b');
  assert.equal(a.subtotal, 35);
  assert.equal(a.total, 55);
  assert.equal(a.items[0].lineTotalPaise, 3500);
  assert.equal(a.items[0].promotion?.promotionalQuantity, 5);
  await assert.rejects(calculateQuote({ ...body, items: [{ id: product, quantity: 11 }] }, 'guest'),
    (error: any) => error.code === 'OFFER_QUANTITY_LIMIT');
  await assert.rejects(db.transaction(async tx => {
    await insertBilledOrder(a, tx);
    throw new Error('test rollback');
  }), /test rollback/);
  const before = await db.execute(sql`SELECT offer_redemptions_in_use(${offer.id}::varchar) AS used`);
  assert.equal(before.rows[0].used, 0);
  const attempts = await Promise.allSettled([insertBilledOrder(a), insertBilledOrder(b)]);
  const winner = attempts.findIndex(result => result.status === 'fulfilled');
  assert.notEqual(winner, -1);
  const placed = attempts[winner] as PromiseFulfilledResult<any>;
  const lost = attempts[1 - winner] as PromiseRejectedResult;
  assert.equal(lost.status, 'rejected');
  assert.equal(lost.reason.code, 'OFFER_CHANGED');
  assert.equal(placed.value.total, a.total);
  assert.equal((await insertBilledOrder(winner ? b : a)).id, placed.value.id);
  const usages = await db.execute(sql`SELECT discounted_quantity,line_total FROM offer_usages WHERE offer_id=${offer.id}`);
  assert.deepEqual(usages.rows, [{ discounted_quantity: 5, line_total: 35 }]);
  assert.equal((await calculateQuote(body, 'guest')).bill.subtotalPaise, 8000);
  await db.execute(sql`UPDATE orders SET expires_at=timezone('UTC',now())-interval '10 minutes' WHERE id=${placed.value.id}`);
  assert.equal((await calculateQuote(body, 'guest')).bill.subtotalPaise, 3500);
  await assert.rejects(db.execute(sql`UPDATE orders SET payment_status='confirmed' WHERE id=${placed.value.id}`),
    (error: any) => (error.cause?.constraint ?? error.constraint) === 'released_offer_payment');
  const receipt = { provider:'mock', transactionId:randomUUID(), orderId:placed.value.id,
    amountPaise:Math.round(a.total*100), currency:'INR', settledAt:new Date() };
  const outcomes = await Promise.all([recordVerifiedReceipt(receipt), recordVerifiedReceipt(receipt)]);
  assert.deepEqual(outcomes.map(value=>value.outcome), ['review_required','review_required']);
  assert.equal((await orderPaymentReply(receipt.orderId))?.outcome,'review_required');
  const count = await db.execute(sql`SELECT count(*)::integer AS count FROM payment_receipts WHERE order_id=${receipt.orderId}`);
  assert.equal(count.rows[0].count,1);
  const one = await insertBilledOrder(await prepare('fixture-one-success'));
  const oneReceipt = {...receipt, orderId:one.id, transactionId:randomUUID(),amountPaise:Math.round(one.total*100)};
  assert.equal((await recordVerifiedReceipt(oneReceipt)).outcome,'confirmed');
  assert.equal((await orderPaymentReply(one.id))?.outcome,'confirmed');
  await db.execute(sql`UPDATE product_offers SET max_redemptions=2 WHERE id=${offer.id}`);
  await db.execute(sql`UPDATE product_offers SET promotional_price=5 WHERE id=${offer.id}`);
  const five = await prepare('fixture-attempt-five');
  assert.equal(five.subtotal, 55);
  const paid = await insertBilledOrder(five);
  const fiveReceipt = {...receipt, orderId:paid.id, transactionId:randomUUID(),amountPaise:Math.round(paid.total*100)};
  assert.equal((await recordVerifiedReceipt({...fiveReceipt,amountPaise:1,transactionId:randomUUID()})).outcome,'suspicious');
  assert.equal((await recordVerifiedReceipt(fiveReceipt)).outcome,'confirmed');
  assert.equal((await recordVerifiedReceipt(fiveReceipt)).outcome,'confirmed');
  assert.equal((await recordVerifiedReceipt({...fiveReceipt,orderId:receipt.orderId})).outcome,'suspicious');
  await db.execute(sql`UPDATE orders SET status='cancelled' WHERE id=${paid.id}`);
  assert.equal((await calculateQuote(body, 'guest')).bill.subtotalPaise, 8000);
  await db.execute(sql`UPDATE product_offers SET max_redemptions=10 WHERE id=${offer.id}`);
  const interrupted = await insertBilledOrder(await prepare('interrupted'));
  const recovered = {...oneReceipt,orderId:interrupted.id,transactionId:randomUUID(),amountPaise:Math.round(interrupted.total*100)};
  await db.execute(sql`INSERT INTO payment_receipts(provider,transaction_id,order_id,amount_paise,currency,settled_at)
    VALUES ('mock',${recovered.transactionId},${interrupted.id},${recovered.amountPaise},'INR',now())`);
  assert.equal((await orderPaymentReply(interrupted.id))?.outcome,'review_required');
  await resumeRecordedPayments();
  assert.equal((await orderPaymentReply(interrupted.id))?.outcome,'confirmed');
  assert.equal((await recordVerifiedReceipt(recovered)).outcome,'confirmed');
  for (const change of ['expire','cancel']) {
    const racing = await insertBilledOrder(await prepare(change));
    const receipt = {...recovered,orderId:racing.id,transactionId:randomUUID(),amountPaise:Math.round(racing.total*100)};
    const [reply] = await Promise.all([recordVerifiedReceipt(receipt),
      change === 'cancel'
        ? db.execute(sql`UPDATE orders SET status='cancelled' WHERE id=${racing.id} AND payment_status='pending'`)
        : db.execute(sql`UPDATE orders SET expires_at=timezone('UTC',now())-interval '1 minute' WHERE id=${racing.id} AND payment_status='pending'`)]);
    const [state] = (await db.execute(sql`SELECT status,payment_status FROM orders WHERE id=${racing.id}`)).rows;
    assert.equal(reply.outcome,state.payment_status === 'paid' ? 'confirmed' : 'review_required');
    if (state.status === 'cancelled') assert.equal(state.payment_status,'pending');
    assert.equal((await recordVerifiedReceipt(receipt)).outcome,reply.outcome);
  }
  await assert.rejects(db.execute(sql`UPDATE orders SET items='[]'::jsonb WHERE id=${placed.value.id}`));
  const historical = (await db.execute(sql`SELECT items FROM orders WHERE id=${placed.value.id}`)).rows[0].items as any[];
  assert.equal(historical[0].promotion.promotionalUnitPricePaise, 100);
});

