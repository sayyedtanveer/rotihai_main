const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const build = path.resolve(process.argv[2]);
  const screenshots = process.argv[3];
  let playwright;
  try { playwright = require('@playwright/test'); }
  catch { playwright = require('../../rotihai-user/node_modules/@playwright/test'); }
  const { chromium, expect } = playwright;
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const origin = 'https://rider-fixture.test';
  const sockets = new Map();
  const actions = [];
  const orderId = 'hybrid-fixture';
  const deadline = new Date(Date.now() + 120_000).toISOString();
  let assignment;
  let acceptAttempts = 0;
  let revision = 5;
  let status = 'prepared';
  let shortenedDeadline;
  const iso = () => new Date().toISOString();

  function order(riderId, id = orderId) {
    const assigned = assignment === riderId && id === orderId;
    const standaloneOffer = id !== orderId || !assignment;
    return {
      id, status: id === orderId ? status : 'prepared', createdAt: iso(), preparedAt: iso(), chefName: 'Fixture Hotel',
      pickupAddress: '18 Market Road', addressPincode: '400070', distance: 3.4,
      assignedTo: assigned ? riderId : null,
      ...(assigned ? { address: '18 Household Lane', customerName: 'Fixture customer', phone: '9000000000',
        deliveryInstructions: 'Use west entrance', deliveryAcceptedAt: revision >= 7 ? iso() : null,
        pickedUpAt: revision >= 8 ? iso() : null } : {}),
      hybridDelivery: {
        expectedRevision: revision,
        assignmentRevision: assigned ? 6 : null,
        route: standaloneOffer ? 'platform_offer' : status === 'delivered' ? 'completed' : 'platform_assigned',
        offerDeadline: standaloneOffer ? (id === orderId ? deadline : shortenedDeadline) : null,
        serverNow: iso(), riderPayoutPaise: 2200, riderEarnedPaise: status === 'delivered' && assigned ? 2200 : null,
      },
    };
  }

  async function openRider(riderId, viewport) {
    const context = await browser.newContext({ serviceWorkers: 'block', viewport });
    await context.addInitScript(({ riderId }) => {
      const identity = { deliveryId: riderId, exp: 4102444800 };
      localStorage.setItem('deliveryToken', btoa('{}') + '.' + btoa(JSON.stringify(identity)) + '.fixture');
      localStorage.setItem('deliveryPersonId', riderId);
      localStorage.setItem('deliveryPersonName', 'Fixture Rider ' + riderId);
    }, { riderId });
    await context.routeWebSocket(/.*/, socket => {
      sockets.set(riderId, socket);
      socket.onClose(() => { if (sockets.get(riderId) === socket) sockets.delete(riderId); });
      socket.send(JSON.stringify({ type: 'connected' }));
    });
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const q = url.pathname;
      if (!q.startsWith('/api/')) {
        const file = path.resolve(build, '.' + q);
        if (file !== build && !file.startsWith(build + path.sep)) return route.abort();
        return route.fulfill({ path: fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(build, 'index.html') });
      }
      const send = (json, status = 200) => route.fulfill({ json, status });
      if (q === '/api/delivery/available-orders') return send([
        ...(!assignment ? [order(riderId)] : []),
        ...(shortenedDeadline && Date.parse(shortenedDeadline) > Date.now() ? [order(riderId, 'fixture-expiring')] : []),
      ]);
      if (q === '/api/delivery/orders') return send(assignment === riderId ? [order(riderId)] : []);
      if (q === '/api/delivery/earnings') return send({ todayEarnings: status === 'delivered' && assignment === riderId ? 22 : 0 });
      if (q === '/api/delivery/notifications/pending' || q === '/api/delivery-slots') return send([]);
      if (q.startsWith('/api/delivery/orders/' + orderId + '/') && route.request().method() === 'POST') {
        const action = q.split('/').at(-1);
        const body = route.request().postDataJSON();
        actions.push({ riderId, action, body });
        if (action === 'claim' && riderId === 'B') return send({ message: 'This offer has already been claimed.' }, 409);
        if (action === 'claim') { assignment = riderId; revision = 6; }
        if (action === 'accept') {
          if (++acceptAttempts === 1) return send({ message: 'Request outcome uncertain' }, 503);
          revision = 7;
          status = 'accepted_by_delivery';
        }
        if (action === 'pickup') { revision = 8; status = 'out_for_delivery'; }
        if (action === 'deliver') { revision = 9; status = 'delivered'; }
        return send(order(riderId));
      }
      return send({});
    });
    const page = await context.newPage();
    await page.goto(origin + '/delivery/dashboard');
    await page.getByTestId('tab-available').click();
    return { context, page };
  }

  async function capture(page, file) {
    if (!screenshots) return;
    fs.mkdirSync(screenshots, { recursive: true });
    await page.screenshot({ path: path.join(screenshots, file), fullPage: true, animations: 'disabled' });
  }

  try {
    const [a, b] = await Promise.all([
      openRider('A', { width: 1024, height: 780 }),
      openRider('B', { width: 390, height: 844 }),
    ]);
    const claim = ({ page }) => page.getByTestId('button-claim-' + orderId);
    const offer = a.page.getByTestId('available-order-' + orderId);
    await expect(offer).toContainText('18 Market Road');
    await expect(offer).toContainText('400070');
    await expect(offer).toContainText('₹22.00');
    await expect(offer).not.toContainText('Household Lane');
    await expect(offer).not.toContainText('9000000000');
    await expect(claim(a)).toBeEnabled();
    await capture(a.page, 'rider-open-offer.png');

    const event = { type: 'new_prepared_order', orderId, hybridOffer: { id: 'fixture-stable-offer', deadline, revision } };
    sockets.get('A').send(JSON.stringify(event));
    sockets.get('A').send(JSON.stringify(event));
    await expect(a.page.getByTestId('badge-delivery-notification-count').filter({ visible: true })).toHaveText('1');

    await a.context.setOffline(true);
    await expect(claim(a)).toBeDisabled();
    await a.context.setOffline(false);
    await expect(claim(a)).toBeEnabled();
    await Promise.all([claim(a).click(), claim(b).click()]);
    await expect(b.page.getByText('Offer or assignment changed', { exact: true })).toBeVisible();
    await expect(b.page.getByText('Order claimed. Accept the assignment in Deliveries.', { exact: true })).toHaveCount(0);
    await b.page.getByTestId('tab-orders').click();
    await expect(b.page.getByTestId('order-card-' + orderId)).toHaveCount(0);
    assert.equal(actions.filter((entry) => entry.action === 'claim').length, 2);
    for (const { body } of actions) {
      assert.equal(body.expectedRevision, 5);
      assert.match(body.operationId, /^[a-f0-9]{32}$/);
      assert.equal(Object.hasOwn(body, 'assignmentRevision'), false);
    }

    const assigned = a.page.getByTestId('order-card-' + orderId);
    await expect(assigned).toContainText('18 Household Lane');
    await expect(assigned).toContainText('Use west entrance');
    await expect(assigned.getByRole('button', { name: 'Mark as Picked Up' })).toHaveCount(0);
    await capture(a.page, 'rider-confirmed-assignment.png');
    const accept = assigned.getByRole('button', { name: 'Accept delivery' });
    await accept.click();
    await expect(a.page.getByText('Delivery action could not be confirmed', { exact: true })).toBeVisible();
    await accept.click();
    await assigned.getByRole('button', { name: 'Mark as Picked Up' }).click();
    await assigned.getByRole('button', { name: 'Mark as Delivered' }).click();
    await expect(assigned).toContainText('Rider earnings ₹22.00');
    await expect(assigned).not.toContainText('Household Lane');
    await capture(a.page, 'rider-completed-payout.png');

    const updates = actions.filter((entry) => entry.action !== 'claim').map((entry) => entry.body);
    assert.deepEqual(updates.map((body) => body.expectedRevision), [6, 6, 7, 8]);
    assert.ok(updates.every((body) => body.assignmentRevision === 6));
    assert.deepEqual(updates[0], updates[1]);
    assert.equal(new Set(updates.map((body) => body.operationId)).size, 3);

    shortenedDeadline = new Date(Date.now() + 5_000).toISOString();
    await b.page.getByTestId('tab-available').click();
    sockets.get('B').send(JSON.stringify({ type: 'order_update' }));
    const expiring = b.page.getByTestId('button-claim-fixture-expiring');
    await expect(expiring).toBeEnabled();
    await expect(expiring).not.toBeEnabled({ timeout: 8_000 });
    assert.equal(actions.length, 6);
    process.stdout.write('Rider Web browser fixture passed\n');
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
