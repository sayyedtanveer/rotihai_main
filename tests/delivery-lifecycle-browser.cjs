// Optional rendered-client check used by the disposable PostgreSQL lifecycle test.
const fs = require('node:fs');
const path = require('node:path');
const { chromium, expect } = require('../../rotihai-user/node_modules/@playwright/test');

module.exports = async function openClients({ build, id, cookingNote, read, chefGet, driverGet, adminGet, driver, admin: override }) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const sockets = new Set();
  const origin = 'https://lifecycle.test';
  const files = path.resolve(build);
  try {
    const context = await browser.newContext({serviceWorkers:'block'});
    await context.addInitScript(() => {
      const identity = {partnerId:'partner',chefId:'chef',adminId:'admin',userId:'customer',exp:4102444800};
      const token = btoa('{}')+'.'+btoa(JSON.stringify(identity))+'.fixture';
      for (const key of ['partnerToken','adminToken','deliveryToken','userToken']) localStorage.setItem(key,token);
      localStorage.setItem('adminUser',JSON.stringify({role:'super_admin',username:'Fixture'}));
      localStorage.setItem('deliveryPersonId','driver');
      localStorage.setItem('deliveryPersonName','Fixture');
      localStorage.setItem('partnerChefName','Fixture kitchen');
    });
    await context.routeWebSocket(/.*/, ws => {
      sockets.add(ws);
      ws.onClose(()=>sockets.delete(ws));
      ws.send(JSON.stringify({type:'connected'}));
    });
    await context.route('**/*',async route => {
      const url = new URL(route.request().url());
      const q = url.pathname;
      if (url.origin!==origin) return route.abort();
      if (!q.startsWith('/api/')) {
        const file = path.resolve(files,'.'+q);
        if(!file.startsWith(files+path.sep) && file!==files) return route.abort();
        return route.fulfill({path:fs.existsSync(file)&&fs.statSync(file).isFile()?file:path.join(files,'index.html')});
      }
      let json = [];
      if (q==='/api/partner/orders') json=await chefGet();
      else if (q==='/api/admin/orders') json=await adminGet();
      else if (q==='/api/delivery/orders') json=await driverGet();
      else if (q.startsWith('/api/orders/')) json=await read(q.split('/').at(-1));
      else if(q.startsWith('/api/admin/orders/') && q.endsWith('/status') && route.request().method()==='PATCH') {
        json=await override(q.split('/')[4],route.request().postDataJSON().status);
        for(const ws of sockets) ws.send(JSON.stringify({type:'order_update',data:json}));
      }
      else if (q.startsWith('/api/delivery/orders/'+id+'/') && route.request().method()==='POST') {
        const action=q.split('/').at(-1);
        if(!['accept','pickup','deliver'].includes(action)) return route.abort();
        json=await driver(action);
        for(const ws of sockets) ws.send(JSON.stringify({type:'order_update',data:json}));
      }
      else if(q.includes('verification-status')) json={outcome:'confirmed'};
      else if(q.includes('/admin/auth')) json={id:'admin',role:'super_admin',username:'Fixture'};
      else if(q==='/api/user/profile') json={id:'customer',name:'Fixture',phone:'000',phoneVerified:true};
      else if(q.endsWith('/metrics')||q.endsWith('/stats')||q.endsWith('/earnings')||q.endsWith('/income-report')) json={};
      return route.fulfill({json});
    });
    const [chef,admin,portal,customer]=await Promise.all(Array.from({length:4},()=>context.newPage()));
    const urls=['/partner/dashboard','/admin/orders','/delivery/dashboard','/track/'+id];
    const pages=[chef,admin,portal,customer];
    pages.forEach(p=>p.on('pageerror',err=>console.error('Fixture page error',p.url(),err.message)));
    await Promise.all(pages.map((p,i)=>p.goto(origin+urls[i])));
    const selectOrders=async()=>{await chef.getByRole('tab',{name:'Orders',exact:true}).click();await portal.getByTestId('tab-orders').click();};
    await selectOrders();
    const cards=[chef.getByTestId('card-order-'+id),admin.getByTestId('badge-status-'+id),portal.getByTestId('order-card-'+id),customer.getByTestId('badge-status')];
    const verify=async label=>{
      await Promise.all(cards.map(card=>expect(card).toContainText(label,{timeout:10000})));
      if (!await admin.getByTestId('order-detail-panel-'+id).isVisible()) await admin.getByTestId('button-order-details-'+id).click();
      await expect(admin.getByTestId('order-detail-panel-'+id)).toContainText(label);

    };
    await verify('Ready for pickup');
    const rowNote=admin.getByTestId('order-row-cooking-notes-'+id);
    await expect(rowNote).toContainText('Fixture meal');
    if (!(await rowNote.textContent()).includes(cookingNote)) throw Error('Admin row changed the saved cooking note');
    await expect(admin.getByTestId('order-detail-panel-'+id)).toContainText(cookingNote);
    await expect(admin.getByTestId('order-row-cooking-notes-'+id)).toHaveCount(1);
    return {
      verify,
      async intervention(seed,status,label) {
        await Promise.all([chef.reload(),admin.reload(),portal.reload(),customer.goto(origin+'/track/'+seed)]);
        await selectOrders();
        await expect(admin.getByTestId('order-row-cooking-notes-'+seed)).toHaveCount(0);
        await admin.getByTestId('button-order-details-'+seed).click();
        await admin.getByTestId('select-status-'+seed).click();
        const options={pending:'Pending',confirmed:'Confirmed',preparing:'Preparing',prepared:'Prepared',accepted_by_delivery:'Accepted by Delivery',
          out_for_delivery:'Out for Delivery',delivered:'Delivered',completed:'Completed',cancelled:'Cancelled'};
        await admin.getByRole('option',{name:options[status],exact:true}).click();
        const views=[chef.getByTestId('card-order-'+seed),admin.getByTestId('badge-status-'+seed),
          admin.getByTestId('order-detail-panel-'+seed),portal.getByTestId('order-card-'+seed),customer.getByTestId('badge-status')];
        await Promise.all(views.map(v=>expect(v).toContainText(label,{timeout:10000})));
        if (status === 'preparing') await expect(admin.getByTestId('select-status-'+seed)).toHaveText('Preparing');
      },
      close:()=>browser.close(),
      async clickDriver(action) {
        const response=portal.waitForResponse(r=>r.url().endsWith('/'+id+'/'+action) && r.request().method()==='POST');
        await portal.getByRole('button',{name:{accept:'Accept delivery',pickup:'Mark as Picked Up',deliver:'Mark as Delivered'}[action],exact:true}).click();
        await response;
      },
      async reloadDelivered() {
        await Promise.all(pages.map(p=>p.reload()));
        await selectOrders();
        await verify('Delivered');
      },
    };
  } catch(error) {
    await browser.close();
    throw error;
  }
};
