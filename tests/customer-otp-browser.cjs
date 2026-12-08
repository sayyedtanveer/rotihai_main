// Local production web build with intercepted fixture APIs. No database or live provider calls.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('../../rotihai-user/node_modules/@playwright/test');
const root=path.resolve(process.argv[2]||'dist/public'),fixtures=path.resolve('../rotihai-user/review/public-data');
const read=name=>JSON.parse(fs.readFileSync(path.join(fixtures,name+'.json'),'utf8'));
const categories=read('categories'),products=read('products'),chefs=read('chefs').map(c=>({...c,isActive:true,isCurrentlyOpen:true,maxDeliveryDistanceKm:10,latitude:19.07,longitude:72.88})),chef=chefs.find(c=>c.name==='Fantastic MOMO')||chefs[0],product=products.find(p=>p.chefId===chef.id&&!p.hasVariants);
const address={building:'Fixture House 12',street:'Fixture Road',area:'Kurla West',city:'Mumbai',pincode:'400070'};
const user={id:'address-ui-fixture',name:'Fixture Customer',phoneVerified:true,phone:'9000000000',address:JSON.stringify(address),walletBalance:0,latitude:null,longitude:null};
const item={...product,quantity:1,chefName:chef.name,effectiveMode:'instant'};
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((req,res)=>{const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)&&file!==root){res.writeHead(403).end();return;}const target=fs.existsSync(file)&&fs.statSync(file).isFile()?file:path.join(root,'index.html');res.setHeader('Content-Type',mime[path.extname(target)]||'application/octet-stream');fs.createReadStream(target).pipe(res);});

const token = Buffer.from(JSON.stringify({alg:'HS256'})).toString('base64url') + '.' +
  Buffer.from(JSON.stringify({userId:user.id,phone:user.phone,phoneVerified:true})).toString('base64url') + '.fixture';
(async () => {
 await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
 const origin = 'http://127.0.0.1:' + server.address().port;
 const browser = await chromium.launch({channel:'chrome',headless:true});
 try {
  for (const scenario of ["checkout", "trusted", "signin"]) {
   const trusted = scenario === "trusted";
   const context = await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
   const page = await context.newPage();
   const observed = {send:0,verify:0,orders:0};
   await page.routeWebSocket(/.*/, ws => ws.close());
   await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if(url.hostname==='tile.openstreetmap.org') return route.fulfill({contentType:'image/png',
      body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=','base64')});
    if (url.origin !== origin) return route.abort();
    const resource = url.pathname;
    if (!resource.startsWith('/api/')) return route.continue();
    const auth = request.headers().authorization === 'Bearer ' + token;
    if (resource === '/api/user/profile') return auth ? route.fulfill({json:request.method()==='PUT'?{...user,...request.postDataJSON()}:user}) : route.fulfill({status:401,json:{message:'Sign in'}});
    if (resource === '/api/user/referral-eligibility') return route.fulfill({json:{eligible:auth&&!trusted}});
    if (resource === '/api/user/referral-stats') return route.fulfill({json:{referralCode:'REFZERO',totalReferrals:0,totalEarnings:0}});
    if (resource === '/api/referral/validate') {
     assert.equal(auth,true);
     assert.equal(request.postDataJSON().referralCode,'REFZERO');
     return route.fulfill({json:{valid:true,bonus:20,minOrderAmount:0,
       message:'Both customers receive wallet rewards after the qualifying order is delivered.'}});
    }
    if (resource === '/api/user/otp/send') {
     observed.send++;
     assert.equal(request.postDataJSON().phone,user.phone);
     return route.fulfill({json:{challengeId:'synthetic-challenge',codeLength:6,retryAfterSeconds:60}});
    }
    if (resource === '/api/user/otp/verify') {
     observed.verify++;
     const input = request.postDataJSON();
     assert.equal(input.challengeId,'synthetic-challenge');
     if (input.code !== '123456') return route.fulfill({status:400,json:{message:'The code is invalid or expired.'}});
     return route.fulfill({json:{user,accessToken:token,refreshToken:'fixture-refresh',isNewUser:true}});
    }
    if (resource === '/api/orders' && request.method() === 'POST') {
     observed.orders++;
     return route.fulfill({status:400,json:{message:'Fixture blocks order creation'}});
    }
    let data = [];
    if (resource === '/api/validate-pincode') data = {success:true,...address,latitude:19.071,longitude:72.881};
    else if (resource === '/api/geocode-full-address') data = {success:true,latitude:19.071,longitude:72.881,
      accuracy:'pincode',precision:'pincode',source:'admin_data',requiresConfirmation:true};
    else if (resource.includes('calculate-delivery')) data = {success:true,deliveryFee:20,distance:0.3};
    else if (resource === '/api/checkout/quote') data = {
      items:[{id:product.id,price:10,originalPrice:11,quantity:1}],quoteId:'fixture-quote',expiresAt:'2099-01-01',
      bill:{subtotalPaise:1000,deliveryFeePaise:2000,platformFeePaise:0,discountPaise:0,
        walletCreditPaise:0,bonusCreditPaise:0,payablePaise:3000},
      distance:{rawDistanceKm:0.2,billingDistanceKm:0.3},delivery:{freeDeliveryEligible:false},
    };
    else if (resource === '/api/categories') data = categories;
    else if (resource.includes('products')) data = resource.includes('with-offers') ? {products} : resource.endsWith('/offer') ? {offer:null} : products;
    else if (resource.startsWith('/api/chefs/')) data = resource.endsWith(chef.id) ? chef : chefs;
    else if (resource === '/api/chefs') data = chefs;
    else if (resource.includes('delivery-areas')) data = [{id:'fixture',name:'Kurla West',areaName:'Kurla West',city:'Mumbai',isActive:true,pincodes:['400070'],latitude:19.071,longitude:72.881}];
    else if (resource === '/api/payment-settings') data = read('payment');
    else if (resource === '/api/cart-settings') data = read('cartSettings');
    else if (resource === '/api/delivery-settings') data = read('deliverySettings');
    else if (resource === '/api/delivery-slots') data = read('slots');
    else if (resource.includes('settings')) data = {};
    return route.fulfill({json:data});
   });
   await page.addInitScript(({trusted,token,user,address,chef,item}) => {
    if (trusted) localStorage.setItem('userToken',token);
    localStorage.setItem('validatedPincode',JSON.stringify({...address,latitude:19.071,longitude:72.881,validatedAt:new Date().toISOString()}));
    localStorage.setItem('userPincode',address.pincode);
    localStorage.setItem('streetRefinement',JSON.stringify({...address,skipped:true,savedAt:new Date().toISOString()}));
    localStorage.setItem('cart-storage',JSON.stringify({state:{carts:[{chefId:chef.id,chefName:chef.name,chefLatitude:chef.latitude,chefLongitude:chef.longitude,categoryId:item.categoryId,categoryName:'Fixture meals',items:[item]}],userLatitude:19.071,userLongitude:72.881,isLocationExact:true},version:0}));
   },{trusted,token,user,address,chef,item});
   await page.goto(origin,{waitUntil:'domcontentloaded'});
   if (scenario === "signin") {
    await page.getByRole('button',{name:'Sign In',exact:true}).filter({visible:true}).first().click();
    const login=page.getByTestId('dialog-login');
    await login.getByLabel('Mobile number',{exact:true}).fill(user.phone);
    await login.getByRole('button',{name:'Send verification code',exact:true}).click();
    const verification = login.getByLabel('Verification code',{exact:true});
    await verification.fill('000000');
    await login.getByRole('button',{name:'Verify mobile number',exact:true}).click();
    await login.getByRole('alert').filter({hasText:'invalid or expired'}).waitFor();
    assert.equal(await page.evaluate(()=>localStorage.getItem('userToken')),null);
    await verification.fill('123456');
    await login.getByRole('button',{name:'Verify mobile number',exact:true}).click();
    await login.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>localStorage.getItem('userToken')),token);
    assert.deepEqual(observed,{send:1,verify:2,orders:0});
    await context.close();
    continue;
   }
   await page.getByTestId('button-cart').click({timeout:30000});
   await page.getByTestId('button-checkout').first().click();
   const phone = page.getByTestId('input-phone');
   await phone.waitFor({timeout:20000});
   const send = page.getByRole('button',{name:'Send verification code',exact:true});
   if (trusted) {
    assert.equal(await phone.inputValue(),user.phone);
    assert.equal(await phone.isDisabled(),true);
    assert.equal(await send.count(),0);
    assert.deepEqual(observed,{send:0,verify:0,orders:0});
    await page.goto(origin+'/invite',{waitUntil:'domcontentloaded'});
    await page.getByTestId('text-referral-code').waitFor();
    assert.equal(await page.getByTestId('text-referral-code').textContent(),'REFZERO');
   } else {
    await page.getByTestId('input-customer-name').fill('Checkout name survives');
    await phone.fill(user.phone);
    assert.equal(await page.getByRole('button',{name:'Continue as guest',exact:true}).count(),0);
    assert.equal(observed.send,0);
    assert.equal(await page.evaluate(()=>localStorage.getItem('userToken')),null);
    // Guest checkout uses its existing address and quote gate. OTP is exercised in the sign-in scenario.
    assert.equal(await send.count(),0);
    for (const field of ['building','street','area','city','pincode']) {
     const input = page.locator('#'+field);
     if (await input.isEditable()) await input.fill(address[field]);
    }
    await page.getByRole('button',{name:'✓ Validate Delivery Address',exact:true}).click();
    await page.waitForFunction(()=>!!document.querySelector('.leaflet-tile-loaded'));
    await page.getByRole('button',{name:'Yes, Deliver Here',exact:true}).click();
    const pay=page.getByTestId('button-checkout-submit');
    await pay.waitFor();
    await page.waitForFunction(()=>!document.querySelector('[data-testid="button-checkout-submit"]')?.disabled);
    assert.equal(await pay.isEnabled(),true);
    assert.equal(await page.evaluate(()=>localStorage.getItem('userToken')),null);
    assert.deepEqual(observed,{send:0,verify:0,orders:0});
   }
   await context.close();
  }
  console.log('Direct Web sign-in with failed and successful OTP, trusted session with referral sharing, and guest checkout address/quote gate passed.');
 } finally { await browser.close(); }
})().catch(error=>{ console.error(error); process.exitCode=1; }).finally(()=>server.close());
