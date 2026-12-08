// Local production web build with intercepted fixture APIs. No database or live provider calls.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium,expect}=require('../../rotihai-user/node_modules/@playwright/test');
const root=path.resolve(process.env.ROTIHAI_WEB_TEST_BUILD || 'dist/public'),fixtures=path.resolve('../rotihai-user/review/public-data');
const screenshots=process.env.ROTIHAI_WEB_TEST_SCREENSHOTS || 'docs/billing-validation/address-screenshots';
const read=name=>JSON.parse(fs.readFileSync(path.join(fixtures,name+'.json'),'utf8'));
const categories=read('categories'),products=read('products'),chefs=read('chefs').map(({latitude,longitude,address,addressBuilding,addressStreet,...c})=>({...c,isActive:true,isCurrentlyOpen:true,maxDeliveryDistanceKm:10})),chef=chefs.find(c=>c.name==='Fantastic MOMO')||chefs[0],product=products.find(p=>p.chefId===chef.id&&!p.hasVariants);
const address={building:'Fixture House 12',street:'Fixture Road',area:'Kurla West',city:'Mumbai',pincode:'400070'};
const user={id:'address-ui-fixture',name:'Fixture Customer',phoneVerified:true,phone:'9000000000',address:JSON.stringify(address),walletBalance:0,latitude:null,longitude:null};
const item={...product,quantity:1,chefName:chef.name,effectiveMode:'instant'};
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((req,res)=>{const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)&&file!==root){res.writeHead(403).end();return;}const target=fs.existsSync(file)&&fs.statSync(file).isFile()?file:path.join(root,'index.html');res.setHeader('Content-Type',mime[path.extname(target)]||'application/octet-stream');fs.createReadStream(target).pipe(res);});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({channel:'chrome',headless:true});
try{for(const width of [375,390,1280]){
 let geocodes=0,saved=null,forbidden=[];
 const checkedPins=[];
 let tilesUnavailable=width===390, rejectPin=false;
 const gps={latitude:19.073,longitude:72.883,accuracy:12};
 const mobile=width<768;
 const context=await browser.newContext({viewport:{width,height:812},hasTouch:mobile,isMobile:mobile,serviceWorkers:'block',geolocation:gps,permissions:['geolocation']}),page=await context.newPage();
 page.on('pageerror',e=>console.log('PAGE ERROR',e.message));await page.routeWebSocket(/.*/,ws=>ws.close());
 await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url()),q=url.pathname;
 if(url.hostname==='tile.openstreetmap.org'){
   if(tilesUnavailable)return route.abort('failed');
   return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=','base64')});
 }
 if(url.origin!==origin)return route.abort();
 if(!q.startsWith('/api/'))return route.continue();
 let result=[];
 if(req.method()!=='GET'){
 const body=req.postDataJSON();
 if(q==='/api/geocode-full-address'){geocodes++;result={success:true,latitude:19.071,longitude:72.881,accuracy:'pincode',precision:'pincode',source:'admin_data',requiresConfirmation:true};}
 else if(q.endsWith('/delivery-coverage')){
   checkedPins.push({latitude:body.latitude,longitude:body.longitude,pincode:body.pincode});
   if(rejectPin)return route.fulfill({status:422,json:{message:'The selected kitchen does not deliver to this pin.'}});
   result={distance:1};
 }
 else if(q==='/api/validate-pincode')result={success:true,...address,latitude:19.071,longitude:72.881};
 else if(q==='/api/user/profile'){saved=body;result={...user,...body};}
 else if(q==='/api/checkout/quote'){result={items:[{id:product.id,price:10,originalPrice:11,quantity:1}],quoteId:'fixture-quote',expiresAt:'2099-01-01',bill:{subtotalPaise:1000,deliveryFeePaise:2000,platformFeePaise:0,discountPaise:0,walletCreditPaise:0,bonusCreditPaise:0,payablePaise:3000},distance:{rawDistanceKm:.2,billingDistanceKm:.3},delivery:{freeDeliveryEligible:false}};}
 else if(q.includes('calculate-delivery'))result={success:true,deliveryFee:20,distance:.3};
 else if(q.includes('bonus'))result={eligible:false,bonus:0};
 else {forbidden.push(q);return route.fulfill({status:403,json:{message:'Fixture forbids this mutation'}});}
 }else if(q==='/api/user/profile')result=user;
 else if(q==='/api/categories')result=categories;
 else if(q.includes('products'))result=q.includes('with-offers')?{products}:q.endsWith('/offer')?{offer:null}:products;
 else if(q.startsWith('/api/chefs/'))result=q.endsWith(chef.id)?chef:chefs;
 else if(q==='/api/chefs')result=chefs;
 else if(q.includes('delivery-areas'))result=[{id:'fixture',name:'Kurla West',areaName:'Kurla West',city:'Mumbai',isActive:true,pincodes:['400070'],latitude:19.071,longitude:72.881}];
 else if(q==='/api/payment-settings')result=read('payment');
 else if(q==='/api/cart-settings')result=read('cartSettings');
 else if(q==='/api/delivery-settings')result=read('deliverySettings');
 else if(q==='/api/delivery-slots')result=read('slots');
 else if(q.includes('settings'))result={};
 return route.fulfill({json:result});});
 await page.addInitScript(({user,address,chef,item})=>{
 localStorage.setItem('userToken',btoa(JSON.stringify({alg:'HS256'}))+'.'+btoa(JSON.stringify({userId:user.id,phone:user.phone,name:user.name,exp:2208988800}))+'.fixture');localStorage.setItem('userData',JSON.stringify(user));
 localStorage.setItem('validatedPincode',JSON.stringify({...address,latitude:19.071,longitude:72.881,validatedAt:new Date().toISOString()}));localStorage.setItem('userPincode',address.pincode);localStorage.setItem('streetRefinement',JSON.stringify({...address,skipped:true,savedAt:new Date().toISOString()}));
 localStorage.setItem('cart-storage',JSON.stringify({state:{carts:[{chefId:chef.id,chefName:chef.name,chefLatitude:19.07,chefLongitude:72.88,categoryId:item.categoryId,categoryName:'Fixture meals',items:[item]}],userLatitude:19.071,userLongitude:72.881,isLocationExact:true},version:0}));
 },{user,address,chef,item});
 await page.goto(origin,{waitUntil:'domcontentloaded'});
 await page.getByTestId('button-cart').click({timeout:30000});await page.getByTestId('button-checkout').first().click();
 await page.getByRole('button',{name:'✓ Validate Delivery Address',exact:true}).click({timeout:20000});
 const confirm=page.getByRole('button',{name:'Yes, Deliver Here',exact:true});
 const map=page.locator('.leaflet-container');
 if(width===390){
  await page.getByRole('alert').filter({hasText:'The map could not load.'}).waitFor();
  assert.equal(await confirm.isDisabled(),true);
  tilesUnavailable=false;
  await page.getByRole('button',{name:'Reload map',exact:true}).click();
 }
 await page.waitForFunction(()=>!!document.querySelector('.leaflet-tile-loaded'));
 await expect(page.getByText(/tap "Validate Delivery Address" below/)).toHaveCount(0);
 if(width===390){
  const entranceZoom=page.waitForRequest(req=>new URL(req.url()).hostname==='tile.openstreetmap.org' && new URL(req.url()).pathname.startsWith('/18/'));
  await page.getByRole('button',{name:'Adjust location',exact:true}).click();
  await entranceZoom;
  assert.equal(await page.locator('.leaflet-marker-draggable').count(),1);
  rejectPin=true;
  await map.click({position:{x:135,y:115}});
  await page.getByText('Pin adjusted by you',{exact:true}).waitFor();
  await page.getByRole('alert').filter({hasText:'The selected kitchen does not deliver to this pin.'}).waitFor();
  assert.equal(await confirm.isDisabled(),true);
  rejectPin=false;
  await page.getByRole('button',{name:'Check delivery again',exact:true}).click();
  await page.getByRole('button',{name:'Done adjusting',exact:true}).click();
 }
 await expect(confirm).toBeEnabled();
 fs.mkdirSync(screenshots,{recursive:true});await page.screenshot({path:path.join(screenshots,`map-${width}.png`)});
 await confirm.click();await page.screenshot({path:path.join(screenshots,`after-click-${width}.png`)});await page.waitForFunction(()=>!!document.querySelector('[data-testid="button-checkout-submit"]:not(:disabled)'));
 assert.equal(geocodes,1);assert.equal(saved.defaultDeliveryAddress.locationConfirmed,true);
 assert.deepEqual({latitude:saved.latitude,longitude:saved.longitude,pincode:address.pincode},checkedPins.at(-1));
 if(width===390)assert.notEqual(saved.latitude,19.071);else assert.equal(saved.latitude,19.071);
 assert.ok(saved.latitude>18&&saved.latitude<20);
 await page.getByRole('button',{name:'Review delivery pin',exact:true}).click();
 await page.getByRole('button',{name:'Use my current location',exact:true}).click();
 await page.getByText(/GPS accuracy about 12 m/).waitFor();
 await confirm.click();await page.waitForFunction(()=>!!document.querySelector('[data-testid="button-checkout-submit"]:not(:disabled)'));
 assert.equal(saved.latitude,gps.latitude);assert.equal(saved.longitude,gps.longitude);
 assert.equal(saved.defaultDeliveryAddress.street,address.street);assert.equal(saved.defaultDeliveryAddress.pincode,address.pincode);
 assert.equal(geocodes,1);assert.ok(checkedPins.length>=2);assert.equal(forbidden.some(q=>/^\/api\/(orders|payments|subscriptions)(\/|$)/.test(q)),false);
 await page.screenshot({path:path.join(screenshots,`confirmed-${width}.png`)});await page.getByRole('button',{name:'Edit',exact:true}).click();await page.locator('#street').fill('Changed fixture road');assert.equal(await page.locator('[data-testid=button-checkout-submit]:not(:disabled)').count(),0);console.log(`PASS ${width}px: confirmed the ${width===390?'adjusted':'suggested'} pin and replaced it with GPS without changing address fields; street edit blocks the stale quote.`);await context.close();
 }
 // Exercise the exact static picker embedded by the mobile WebView with its bridge mocked locally.
 const bridgeContext=await browser.newContext({viewport:{width:375,height:300}}),bridge=await bridgeContext.newPage();
 await bridge.addInitScript(()=>{window.fixtureMessages=[];window.ReactNativeWebView={postMessage:s=>window.fixtureMessages.push(JSON.parse(s))};});
 await bridge.route('**/*',async route=>{const u=new URL(route.request().url());
 if(u.origin===origin)return route.continue();
 if(u.hostname==='unpkg.com'){
 const name=path.basename(u.pathname),folder=name.endsWith('.png')?'node_modules/leaflet/dist/images':'node_modules/leaflet/dist',file=path.resolve(folder,name);
 if(fs.existsSync(file))return route.fulfill({path:file,contentType:mime[path.extname(name)],headers:{'Access-Control-Allow-Origin':'*'}});
 }
 if(u.hostname==='tile.openstreetmap.org')return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=','base64')});
 return route.abort();});
 await bridge.goto(origin+'/delivery-map.html#lat=19.071&lon=72.881');await bridge.waitForFunction(()=>window.fixtureMessages.some(v=>v.type==='ready'));
 await bridge.locator('.leaflet-marker-icon').click();await bridge.waitForFunction(()=>window.fixtureMessages.some(v=>v.type==='point'));
 const samePin=await bridge.evaluate(()=>window.fixtureMessages.filter(v=>v.type==='point').at(-1));assert.equal(samePin.latitude,19.071);assert.equal(samePin.longitude,72.881);
 const beforeUpdate=await bridge.evaluate(()=>window.fixtureMessages.filter(v=>v.type==='point').length);
 await bridge.evaluate(()=>window.setDeliveryPin(19.075,72.885));
 assert.equal(await bridge.evaluate(()=>window.fixtureMessages.filter(v=>v.type==='point').length),beforeUpdate);
 await bridge.locator('.leaflet-marker-icon').click();const recentered=await bridge.evaluate(()=>window.fixtureMessages.filter(v=>v.type==='point').at(-1));assert.equal(recentered.latitude,19.075);assert.equal(recentered.longitude,72.885);
 await bridge.locator('#map').click({position:{x:160,y:115}});await bridge.waitForFunction(()=>window.fixtureMessages.some(v=>v.type==='point'));
 const message=await bridge.evaluate(()=>window.fixtureMessages.filter(v=>v.type==='point').at(-1));assert.ok(Number.isFinite(message.latitude));assert.notEqual(message.latitude,19.071);
 console.log('PASS mobile static picker: pinned Leaflet assets load, tile readiness and selected coordinate bridge verified with local fixtures');await bridgeContext.close();
 }finally{await browser.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
