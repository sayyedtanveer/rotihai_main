const test=require('node:test'),assert=require('node:assert/strict'),esbuild=require('esbuild'),fs=require('node:fs');
function load(file){const code=esbuild.buildSync({entryPoints:[file],bundle:true,platform:'node',format:'cjs',packages:'external',write:false}).outputFiles[0].text;const m={exports:{}};new Function('require','module','exports',code)(require,m,m.exports);return m.exports;}
const {providerResult,geocodeAddress}=load('server/services/addressGeocoding.ts');
const {addressUpdate,savedAddress,addressIdentity,addressProfile,orderAddressUpdate,legacyUserAddressUpdate,addressFields}=load('shared/addressLocation.ts');
const address={building:'Fixture House',street:'Fixture Road',area:'Kurla West',city:'Mumbai',pincode:'400070',landmark:'Near gate'};
const components=[{types:['country'],short_name:'IN'},{types:['postal_code'],long_name:'400070'},{types:['locality'],long_name:'Mumbai'},{types:['street_number'],long_name:'12'}];
const google={geometry:{location:{lat:19.07,lng:72.88},location_type:'ROOFTOP'},address_components:components};
test('Google rooftop requires building evidence; street and partial matches are honest estimates',()=>{
 assert.equal(providerResult(google,'google',address).precision,'rooftop');
 assert.equal(providerResult({...google,partial_match:true},'google',address).accuracy,'area');
 assert.equal(providerResult({...google,geometry:{...google.geometry,location_type:'RANGE_INTERPOLATED'}},'google',address).accuracy,'street');
 assert.equal(providerResult({...google,address_components:components.slice(0,3)},'google',address).accuracy,'area');
});
test('reject mismatched country, pincode, city and invalid coordinates',()=>{
 for(const [type,key,value] of [['country','short_name','US'],['postal_code','long_name','400071'],['locality','long_name','Delhi']]){
  assert.equal(providerResult({...google,address_components:components.map(c=>c.types.includes(type)?{...c,[key]:value}:c)},'google',address),null);
 }
 assert.equal(providerResult({...google,geometry:{location:{lat:NaN,lng:72}}},'google',address),null);
 assert.equal(providerResult({...google,address_components:[...components,{types:['sublocality_level_1'],long_name:'Bandra'}]},'google',address),null);
});
test('Places never claims rooftop; OSM generic/road/house metadata determines precision',()=>{
 assert.equal(providerResult({location:{latitude:19.07,longitude:72.88},types:['restaurant'],addressComponents:components},'google_places',address).accuracy,'area');
 const osm={lat:'19.07',lon:'72.88',address:{country_code:'in',postcode:'400070',city:'Mumbai'}};
 assert.equal(providerResult(osm,'openstreetmap',address).accuracy,'area');
 assert.equal(providerResult({...osm,class:'highway'},'openstreetmap',address).accuracy,'street');
 assert.equal(providerResult({...osm,class:'building',address:{...osm.address,house_number:'12'}},'openstreetmap',address).accuracy,'exact');
});
test('OSM fallback works without Google; pincode is an explicit initial suggestion only',async()=>{
 const key=process.env.GOOGLE_MAPS_API_KEY;delete process.env.GOOGLE_MAPS_API_KEY;
 try{
  const point=await geocodeAddress(address,async()=>[],{get:async()=>({data:[{lat:'19.07',lon:'72.88',address:{country_code:'in',postcode:'400070'}}]})});assert.equal(point.source,'openstreetmap');assert.equal(point.requiresConfirmation,true);
  const fallback=await geocodeAddress(address,async()=>[{isActive:true,pincodes:['400070'],latitude:19.07,longitude:72.88}],{get:async()=>({data:[]})});assert.equal(fallback.source,'admin_data');assert.equal(fallback.accuracy,'pincode');assert.equal(fallback.requiresConfirmation,true);
 }finally{if(key!==undefined)process.env.GOOGLE_MAPS_API_KEY=key;}
});
test('missing/invalid admin coordinates never fabricate a delivery point',async()=>{
 const http={get:async()=>({data:[]}),post:async()=>({data:{}})};
 for(const latitude of [null,undefined,NaN,100])assert.equal(await geocodeAddress(address,async()=>[{isActive:true,pincodes:['400070'],latitude,longitude:72.88}],http),null);
});
test('provider timeouts fit a single bounded budget; TLS failures use safe fallback',async()=>{
 let now=0,calls=0;
 const key=process.env.GOOGLE_MAPS_API_KEY;process.env.GOOGLE_MAPS_API_KEY='fixture-not-a-live-key';
 const fail=async(...args)=>{const options=args.at(-1);assert.ok(options.timeout<=2800);assert.notEqual(options.httpsAgent?.options.rejectUnauthorized,false);now+=options.timeout;calls++;throw Object.assign(new Error('fixture'),{code:'UNABLE_TO_VERIFY_LEAF_SIGNATURE'});};
 try{assert.equal(await geocodeAddress(address,async()=>[],{get:fail,post:fail},()=>now),null);assert.ok(calls<=4);assert.ok(now<=11500);}finally{if(key===undefined)delete process.env.GOOGLE_MAPS_API_KEY;else process.env.GOOGLE_MAPS_API_KEY=key;}
});
test('confirmed address saves individual columns, compatibility mirror and server timestamp together',()=>{
 const when=new Date('2026-11-18T10:00:00Z');const result=addressUpdate({defaultDeliveryAddress:{...address,locationConfirmed:true,userId:'another-user'},latitude:19.07,longitude:72.88},{},when);
 assert.equal(result.addressBuilding,address.building);assert.equal(result.addressStreet,address.street);assert.equal(result.locationConfirmed,true);assert.equal(result.locationConfirmedAt,when);assert.equal(result.locationSource,'customer_pin');assert.equal(result.latitude,19.07);assert.equal(JSON.parse(result.address).pincode,'400070');assert.ok(!('userId'in result));assert.ok(!('name'in result));
 assert.deepEqual(savedAddress(result),address);
});
test('legacy JSON aliases/plain text are retained; authoritative columns win on reopen',()=>{
 assert.equal(savedAddress({address:JSON.stringify({houseNumber:'12',addressStreet:'Road',addressPincode:400070})}).street,'Road');
 assert.equal(savedAddress({address:'Unsplit historical address'}).building,'Unsplit historical address');
 assert.equal(savedAddress({address:'old',addressBuilding:'new',addressPincode:'400070'}).building,'new');
});
test('material edits need new confirmation; landmark-only updates retain pin',()=>{
 const user={...addressUpdate({defaultDeliveryAddress:{...address,locationConfirmed:true},latitude:19.07,longitude:72.88},{})};
 const result=addressUpdate({defaultDeliveryAddress:{...address,landmark:'Third floor'},latitude:19.07,longitude:72.88},user);assert.equal(result.locationConfirmed,true);assert.equal(result.latitude,19.07);
 for(const field of ['building','street','area','pincode'])assert.throws(()=>addressUpdate({defaultDeliveryAddress:{...address,[field]:field==='pincode'?'400071':'Changed',locationConfirmed:false},latitude:19.07,longitude:72.88},user),/Confirm/);
 const legacyEdit=addressUpdate({defaultDeliveryAddress:{...address,street:'New road'}},user);assert.equal(legacyEdit.latitude,null);assert.equal(legacyEdit.locationConfirmed,false);
 assert.throws(()=>addressUpdate({defaultDeliveryAddress:{...address,locationConfirmed:false},latitude:19.08,longitude:72.88},user),/Confirm/);
 assert.throws(()=>addressUpdate({latitude:91,longitude:72},user),/valid latitude/);
 assert.equal(addressIdentity(address),addressIdentity({...address,building:' fixture HOUSE ',landmark:'changed'}));
 const legacy={...user,addressCity:null,locationConfirmed:false};assert.equal(addressUpdate({defaultDeliveryAddress:{...address,locationConfirmed:false},latitude:19.07,longitude:72.88},legacy).locationConfirmed,false);
});
test('existing profile route uses authenticated owner, ignoring payload IDs',async()=>{
 const source=fs.readFileSync('server/routes.ts','utf8'),start=source.indexOf('  app.put("/api/user/profile"'),end=source.indexOf('  // Get public referral settings',start);
 const ts=require('typescript');const snippet=ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 let handler,owner;const storage={getUser:async id=>({id,address:null}),updateUser:async(id,data)=>{owner=id;assert.equal(data.addressBuilding,address.building);}};
 new Function('app','requireUser','storage','addressUpdate','addressProfile',snippet)({put:(path,middleware,h)=>{handler=h;}},()=>()=>{},storage,addressUpdate,addressProfile);
 const res={status(){return this;},json(){}};
 await handler({authenticatedUser:{userId:'authorized-fixture'},body:{userId:'other',defaultDeliveryAddress:{...address,locationConfirmed:true},latitude:19.07,longitude:72.88}},res);
 assert.equal(owner,'authorized-fixture');
});

test('new checkout customers persist separate fields and selected coordinates in one snapshot',()=>{
 const input={...Object.fromEntries(Object.entries(address).map(([k,v])=>['address'+k[0].toUpperCase()+k.slice(1),v])),customerLatitude:19.07,customerLongitude:72.88,locationConfirmed:true};
 const result=orderAddressUpdate(input);assert.equal(result.addressBuilding,address.building);assert.equal(result.addressStreet,address.street);assert.equal(result.addressLandmark,address.landmark);assert.equal(result.latitude,19.07);assert.equal(result.locationConfirmed,true);
 assert.deepEqual(orderAddressUpdate({address:'Unsplit address'}),{});
});
test('payment-time account creation reuses immutable quoted coordinates without inventing confirmation',()=>{
 const input={...Object.fromEntries(Object.entries(address).map(([k,v])=>['address'+k[0].toUpperCase()+k.slice(1),v])),billingSnapshot:{input:{latitude:19.07,longitude:72.88}}};
 const result=orderAddressUpdate(input);assert.equal(result.latitude,19.07);assert.equal(result.longitude,72.88);assert.equal(result.locationConfirmed,false);
});
test('actual user creation and update methods normalize old JSON writers into columns',async()=>{
 const ts=require('typescript'),source=fs.readFileSync('server/storage.ts','utf8'),sf=ts.createSourceFile('storage.ts',source,ts.ScriptTarget.Latest,true),methods=[];
 function visit(node){if(ts.isMethodDeclaration(node)&&['createUser','updateUser'].includes(node.name.getText(sf)))methods.push(node.getText(sf));ts.forEachChild(node,visit);}visit(sf);
 let stored;const db={insert:()=>({values:async value=>{stored={...value};}}),update:()=>({set:patch=>({where:async()=>{stored={...stored,...patch};}})})};
 const code=ts.transpileModule('class Storage {'+methods.join('\n')+'}',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText+';return Storage;';
 const Storage=new Function('db','users','eq','randomUUID','nanoid','legacyUserAddressUpdate','addressFields',code)(db,{id:'id'},()=>({}),()=> 'fixture-owner',()=> 'FIXTURE',legacyUserAddressUpdate,addressFields),storage=new Storage();storage.getUser=async()=>stored;
 await storage.createUser({name:'Fixture',phone:'9000000000',email:null,passwordHash:'fixture-not-a-real-password',walletBalance:0,latitude:19.07,longitude:72.88,address:JSON.stringify(address)});
 assert.equal(stored.addressStreet,address.street);assert.equal(stored.addressPincode,'400070');assert.equal(stored.name,'Fixture');
 await storage.updateUser(stored.id,{address:JSON.stringify({...address,street:'Updated road'})});assert.equal(stored.addressStreet,'Updated road');assert.equal(stored.latitude,null);assert.equal(stored.locationConfirmed,false);assert.equal(stored.name,'Fixture');
});
test('legacy writers cannot retain confirmed status while clearing coordinates',()=>{
 const user=addressUpdate({defaultDeliveryAddress:{...address,locationConfirmed:true},latitude:19.07,longitude:72.88},{});
 const result=legacyUserAddressUpdate({address:JSON.stringify(address),latitude:null,longitude:null},user);assert.equal(result.locationConfirmed,false);assert.equal(result.latitude,null);assert.equal(JSON.parse(result.address).locationConfirmed,false);
});
