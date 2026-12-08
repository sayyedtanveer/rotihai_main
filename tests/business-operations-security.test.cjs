const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

function load(file, deps = {}) {
  const mod = {exports:{}};
  const js = ts.transpileModule(fs.readFileSync(file,"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText;
  new Function("require","module","exports",js)(name=>deps[name] ?? require(name),mod,mod.exports);
  return mod.exports;
}

const {publicChefView} = load("server/publicChefView.ts");
const chef = {
  id:"chef-fixture", categoryId:"cat-fixture", name:"Fixture food", image:"public.png", rating:"4.9",
  address:"Private exact building", addressBuilding:"Private exact", addressStreet:"Private street",
  addressArea:"Fixture area", addressCity:"Fixture city", addressPincode:"400001",
  latitude:19.07123, longitude:72.88123, phone:"5550000000", bankDetails:{account:"fixture-secret"},
  complianceEvidence:["fixture-secret"], kycDocuments:["fixture-secret"],
  fssaiVerified:false, fssaiNumber:"51111111111111", servicePincodes:["400001"], maxDeliveryDistanceKm:5,
  preorderSettings:{lunchEnabled:true,privilegedField:"fixture-secret"},
};
const privateKeys = ["address","addressBuilding","addressStreet","addressPincode","latitude","longitude","phone",
  "bankDetails","complianceEvidence","kycDocuments"];

test("public chef DTO retains catalog and preorder fields while excluding current and future private fields", () => {
  const result = publicChefView(chef);
  for (const key of privateKeys) assert.equal(Object.hasOwn(result,key),false,key);
  assert.equal(result.addressArea,chef.addressArea);
  assert.equal(result.preorderSettings.lunchEnabled,true);
  assert.equal(Object.hasOwn(result.preorderSettings,"privilegedField"),false);
  assert.equal(result.fssaiNumber,null);
  assert.equal(publicChefView({...chef,fssaiVerified:true}).fssaiNumber,chef.fssaiNumber);
});

function setup() {
  const service = load("server/riderPickup.ts",{
    "./hybridDeliveryEngine":{
      hybridManaged: order=>order.billingSnapshot?.hybridDeliveryVersion===1,
      getHybridDelivery: async orderId=>({state:{riderId:orderId==="stale"?"other":"rider"}}),
    },
    "./storage":{storage:{getOrdersByDeliveryPerson:async riderId=>[
      {id:"active",assignedTo:"rider",chefId:chef.id,status:"prepared"},
      {id:"completed",assignedTo:riderId,chefId:chef.id,status:"delivered"},
    ]}},
  });
  const routes = new Map();
  const source = fs.readFileSync("server/routes.ts","utf8");
  const start = source.indexOf("  // Get all chefs");
  const end = source.indexOf('  app.post("/api/chefs/:chefId/delivery-coverage"',start);
  const code = ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const cache = new Map();
  new Function("app","storage","getCache","setCache","buildRestaurantConfig","calculateRestaurantStatus","validCoordinates",
    "publicChefView","authorizeDeliveryToken","riderHasPickupAtChef","riderPickupView","ordinaryDeliveryPricing",code)(
    {get:(path, handler)=>routes.set(path,handler)},
    {getChefs:async()=>[chef],getChefById:async()=>chef,getChefsByCategory:async()=>[chef]},
    key=>cache.get(key),(key,val)=>cache.set(key,val),value=>value,()=>({isCurrentlyOpen:true}),
    (latitude,longitude)=>Number.isFinite(latitude)&&Number.isFinite(longitude),
    publicChefView,async token=>({deliveryId:token}),service.riderHasPickupAtChef,service.riderPickupView,async()=>({rateScope:"pincode_first"}),
  );
  return {routes,service};
}

function response() {
  return { headers:{}, statusCode:200, status(code){this.statusCode=code;return this;},
    set(name,value){this.headers[name]=value;return this;},vary(name){this.headers.Vary=name;},
    json(body){this.body=body;return this;},
  };
}

test("all public chef routes, including repeat pincode reads, omit pickup address, coordinates and private evidence", async () => {
  const {routes} = setup();
  for (const [path, params] of [
    ["/api/chefs",{}],["/api/chefs/by-area/:areaName",{areaName:chef.addressArea}],["/api/chefs/by-location",{}],
    ["/api/chefs/by-pincode/:pincode",{pincode:"400001"}],["/api/chefs/by-pincode/:pincode",{pincode:"400001"}],
    ["/api/chefs/:chefId",{chefId:chef.id}],["/api/chefs/:chefId",{chefId:"cat-fixture"}],
  ]) {
    const res = response();
    await routes.get(path)({query:{latitude:"19.071",longitude:"72.881"},params,get:()=>undefined},res);
    assert.equal(res.statusCode,200,path);
    const item = Array.isArray(res.body) ? res.body[0] : res.body;
    assert.equal(item?.id,chef.id,path);
    for (const key of privateKeys) assert.equal(Object.hasOwn(item,key),false,path + " " + key);
  }
});

test("legacy kitchen lookup reveals pickup only for an assigned Rider and its response cannot be cached", async () => {
  const {routes,service} = setup();
  for (const rider of ["rider","other"]) {
    const res = response();
    await routes.get("/api/chefs/:chefId")({params:{chefId:chef.id},get:()=>"Bearer "+rider},res);
    assert.equal(res.body.address,rider==="rider"?chef.address:undefined);
    assert.equal(res.headers["Cache-Control"],"private, no-store");
    assert.equal(res.headers.Vary,"Authorization");
  }
  const base={id:"stale",chefId:chef.id,assignedTo:"rider",status:"prepared",billingSnapshot:{hybridDeliveryVersion:1}};
  assert.equal(await service.canReadRiderPickup(base,"rider"),false);
  assert.equal(await service.canReadRiderPickup({...base,id:"current"},"rider"),true);
  assert.equal(await service.canReadRiderPickup({...base,status:"delivered",billingSnapshot:null},"rider"),false);
  const {hybridRiderView} = load("server/hybridRiderView.ts");
  assert.equal(hybridRiderView({id:"offer"}, {state:{route:"platform_offer"},revision:1},"rider",chef.address).pickupAddress,null);
});

test("private evidence accepts constrained signatures, uses authenticated encryption and refuses another case", () => {
  const {sealEvidence,openEvidence,validateEvidenceUpload} = load("server/onboardingPrivateData.ts");
  const original = process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY;
  process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY = Buffer.alloc(32,13).toString("base64");
  try {
    const sample = Buffer.from("%PDF-fixture-evidence");
    assert.deepEqual(validateEvidenceUpload(sample.toString("base64"),"application/pdf"),sample);
    assert.equal(validateEvidenceUpload(sample.toString("base64"),"image/png"),undefined);
    assert.equal(validateEvidenceUpload("invalid!!!","application/pdf"),undefined);
    const sealed = sealEvidence(sample,"fixture-a");
    assert.doesNotMatch(JSON.stringify(sealed),/fixture-evidence/);
    assert.deepEqual(openEvidence(sealed,"fixture-a"),sample);
    assert.throws(()=>openEvidence(sealed,"fixture-b"));
  } finally {
    if (original === undefined) delete process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY;
    else process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY=original;
  }
});

test("sensitive money writes require dedicated permissions and recorded bank review", () => {
  const source = fs.readFileSync("server/payoutEvidence.ts","utf8");
  assert.match(source,/payouts\/mark-paid", requireSuperAdmin\(\)/);
  assert.match(source,/payouts\/mark-paid-bulk", requireSuperAdmin\(\)/);
  assert.match(source,/proof\.maker_id === checker/);
  assert.match(source,/checker_id IS NOT NULL AND maker_id <> checker_id/);
  assert.match(fs.readFileSync("server/hybridDeliveryEngine.ts","utf8"),/requireApprovedPayoutEvidence\(tx/);
  assert.match(fs.readFileSync("server/subscriptionRiderSettlement.ts","utf8"),/requireApprovedPayoutEvidence\(tx/);
});
