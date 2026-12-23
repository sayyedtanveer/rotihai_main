// Run only via business-operations-postgres.mjs --gst-billing --gst-automatic.
const assert=require("node:assert/strict");
const { randomUUID, createHmac }=require("node:crypto");


const { Client }=require("pg");


const origin=process.env.ROTIHAI_OPS_HTTP_TEST_ORIGIN;
const database=new URL(process.env.ROTIHAI_OPS_HTTP_TEST_DB);
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(database.hostname,"127.0.0.1");
assert.equal(database.username,"rotihai_ops_fixture");
assert.equal(database.pathname,"/rotihai_ops_combined");
const finance="/api/admin/business-finance";
const fixtureIssuer="27ABCDE1234F1Z5"; // Existing disposable harness issuer only.
const phone="9000000001";
const quoteInput={chefId:"gst-kitchen",items:[{id:"gst-food",quantity:1},{id:"gst-pack",quantity:1}],
  customerLatitude:19.01,customerLongitude:73,addressPincode:"400070",address:"1 Fixture House, Mumbai, 400070"};
const isoDay=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"});
async function call(method,route,status,data,token,headers={}){
  const res=await fetch(origin+route,{method,body:data===undefined?undefined:JSON.stringify(data),headers:{
    ...(data===undefined?{}:{"content-type":"application/json"}),...(token?{Authorization:"Bearer "+token}:{}),...headers,
  }});
  if (res.status!==status) assert.fail(method+" "+route+" expected "+status+" got "+res.status+" "+await res.text());
  const contentType=res.headers.get("content-type")||"";
  if (contentType.includes("application/pdf")) return Buffer.from(await res.arrayBuffer());
  return contentType.includes("application/json") ? res.json() : res.text();
}
async function admin(username){
  const r=await call("POST","/api/admin/auth/login",200,{username,password:process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD});
  return r.accessToken??r.token;
}
const {createHash}=require('node:crypto');
const application = "/api/business-operations/application";
const evidenceBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const evidence = { mediaType: "image/png", content: evidenceBytes.toString("base64") };
const referenceDigest = createHash("sha256").update(evidenceBytes).digest("hex");
const address = { building: "1", street: "Fixture Street", area: "Fixture Area", city: "Mumbai", pincode: "400001" };
const bank = { beneficiary: "Fixture Applicant", account: "1234567890", ifsc: "ABCD0123456" };
const declaration = { confirmed: true, reference: "Fixture supporting record" };
const official = new Set(["legal_identity", "fssai_standing", "age_eligibility", "driving_licence", "vehicle_registration", "vehicle_insurance"]);
const onboarding="/api/admin/business-operations/onboarding";
const pin=address.pincode;
async function onboard(db,maker,reviewer,checker,kind,index,registered){
 const id=randomUUID(),mobile="900000000"+(index+5),base=onboarding+"/"+id;
 await call("POST",onboarding,201,{kind:"partner",caseId:id,name:"QA "+kind+index,phone:mobile,categoryId:"fixture-category",businessType:kind},maker);
 const chefId=(await db.query("select chef_id from business_onboarding_cases where id=$1",[id])).rows[0].chef_id;
 const options={
   legal_identity:[{legalName:"Fixture Applicant",constitution:"Sole proprietorship",authorizedName:"Fixture Applicant"},evidence],
   bank_beneficiary:[bank,evidence],
    business_profile: [{ publicName: "Fixture Kitchen", email: "synthetic@example.test", language: "en", cuisines: ["Indian"], signatureDishes: ["Roti"], foodClassification: "veg" }],
    confirmed_kitchen: [{ businessAddress: address, kitchenAddress: address, confirmed: true, latitude: 19, longitude: 73, locationSource: "map_pin" }],
    fssai_standing: [{ kind: "registration", number: "11111111111111", officialReference: "Synthetic test", declaredStanding: "Fixture" }, evidence],
    tax_profile: registered?[{gstRegistered:true,stateCode:"27",gstin:"27ABCDE123"+index+"F1Z5",registrationType:"regular",registeredFrom:"2026-01-01"},evidence]:[{ gstRegistered: false, stateCode: "27" }], permissions_review: [declaration, evidence], food_safety: [declaration],
    menu_readiness: [{ hours: "Lunch", preparationMinutes: 20, dailyCapacity: 20, allergens: "", packagingReady: true }],
    delivery_configuration: [{ foodPayoutBasis: "Fixture basis", settlementCycle: "Fixture cycle", cancellationAndRefundTerms: "Fixture only" }],
  };
 for(const [key,[data,doc]] of Object.entries(options)){
   await call("PUT",base+"/assisted/steps/"+key,200,{authorized:true,expectedRevision:0,data,...(doc?{evidence:doc}:{})},maker);
 }
 const {token}=await call("POST",base+"/invite",201,undefined,maker);
 const {challenge}=await call("POST",application+"/assisted/otp/send",200,{},token);
 await call("POST",application+"/assisted/otp/verify",200,{challenge,code:"482627"},token);
 const {agreement}=await call("GET",application,200,undefined,token);
 await call("POST",application+"/agreement",200,{id:agreement.id,digest:agreement.content_digest,accepted:true,identityRevision:1},token);
 await call("POST",application+"/submit",200,{},token);
 const readiness=()=>call("GET",base+"/readiness",200,undefined,checker);
 const submitted=await readiness();
 await call("POST",base+"/actions",200,{action:"start_review",revision:submitted.revision,operationId:randomUUID()},reviewer);
 for(const step of submitted.steps.filter(s=>s.status==="submitted")){
   if(step.evidenceId)await call("POST",base+"/evidence/"+step.evidenceId+"/decision",200,{state:"clean",scanReferenceDigest:referenceDigest},reviewer);
   const ref=step.evidenceId?referenceDigest:(await call("GET",base+"/steps/"+step.requirement,200,undefined,maker)).submissionDigest;
    const body = { requirement: step.requirement, revision: step.revision,
      outcome: "verified", automatic:true, referenceDigest:ref, provenance: step.requirement === "bank_beneficiary" ? "bank_statement" :
        official.has(step.requirement) ? "official_record" : "operational_review",
      ...(step.requirement === "bank_beneficiary" ? { bankMatch: bank } : {}) };
   await call("POST",base+"/review",200,body,maker);
 }
 const decide=async(action,status)=>call("POST",base+"/activation",status,{action,automatic:true,referenceDigest:(await readiness()).decisionFingerprint},checker);
 await decide("approve",409);
 const dish=await call("POST","/api/admin/products",201,{name:"Fixture meal "+index,price:100,hotelPrice:90,description:"Synthetic menu",chefId,categoryId:"fixture-category",isAvailable:true},maker);
 await decide("approve",200);
 await decide("activate",200);
 assert.equal((await readiness()).steps.filter(s=>s.status==="verified").length,12);
 console.log('PASS onboarding, mock evidence and OTP, approval, menu and activation',kind,registered);
 return {chefId,productId:dish.id};
}
async function main(){
 const db=new Client({connectionString:database.href});await db.connect();
 try{
 const maker=await admin("ops-super"),checker=await admin("ops-checker"),reviewer=await admin("ops-manager");
 const day=isoDay.format(new Date());
 await db.query("UPDATE delivery_areas SET latitude=19.01,longitude=73 WHERE id='self-area'");
    await db.query("INSERT INTO users(id,name,phone,password_hash,address_building,address_street,address_area,address_city,address_pincode,location_confirmed,latitude,longitude) VALUES ('pricing-customer','Fixture Customer',$1,'fixture-only','1','Fixture Street','Area','Mumbai','400070',true,19.01,73)",[phone]);
    let customer=process.env.ROTIHAI_PRICING_BROWSER_CUSTOMER_TOKEN;
    await call("POST","/api/admin/delivery-settings",201,{name:"GST fixture delivery",minDistance:0,maxDistance:99,price:20,pincode:"400001"},maker);
    await db.query("INSERT INTO payment_settings(id,merchant_phone,merchant_name,enable_road_distance_multiplier,platform_fee_enabled) VALUES ('gst-payment','0000000000','Fixture Merchant',false,false)");
    await db.query("UPDATE payment_settings SET platform_fee_enabled=false,enable_road_distance_multiplier=false");
 await call("POST",onboarding+"/agreements",201,{kind:"partner",version:1,terms:"Synthetic isolated QA terms for local testing only. No legal effect.",effectiveFrom:new Date(Date.now()-60000).toISOString()},maker);
 const issuer={name:"QA Operator",address:"QA test office",gstin:fixtureIssuer,fssai:"12345678901234"};
 await call("POST",finance+"/company-tax",201,{revision:0,profile:{...issuer,entity:"op",constitution:"Sole proprietorship",stateCode:"27"}},maker);
function policy(category){
 const food=category==="restaurant_service"||category==="packaged_goods";
 return {id:randomUUID(),supply_key:category,version:1,valid_from:"2026-01-01",approval_reference:"QA only",
 facts:{category,legalBasis:"QA synthetic",classificationCode:"9999",rateBps:food?500:1800,inclusive:false,
 supplierId:food?"verified-partner":"op",issuerId:"op",liablePartyId:"op",issuer,section95:false,itcRestricted:true,irnRequired:false,discountTreatment:"reduce_taxable_value",
 policy:{partnerType:"both",constitution:"Sole proprietorship",registration:"regular",stateCode:"27",issuerRole:"operator",reporterId:"op",payeeId:"op",tcs:"not_applicable"},
 documentation:{template:food?"food":category==="delivery_service"?"delivery":"packaging",revision:1,sourceUrl:"https://egazette.gov.in/WriteReadData/2026/277456.pdf",sourceDate:"2026-01-01",reference:"QA only",treatment:"taxable",placeOfSupply:"27",jurisdiction:"cgst_sgst"},
 automatic:{provider:food?"partner":"company",match:food?"category":"fee",ids:food?["fixture-category"]:[],pincodes:[pin,"400071"],allowedExceptions:[],document:"tax_invoice"}}};
}

 let paidOrder;
 const approved=new Map();
 for(const registration of ["regular","unregistered"])for(const category of ["restaurant_service","delivery_service","platform_service"]){
  const {facts}=policy(category);facts.policy.registration=registration;
  const {id}=await call("POST",finance+"/tax-rules",201,{facts,supplyKey:registration+"-"+category,version:1,from:day},maker);
  await call("POST",finance+"/tax-rules/"+id+"/approve",200,{remarks:"Synthetic fixture only"},checker);
  approved.set(id,registration);
 }
 console.log("PASS six approved shared policies before enrollment");
 for(let i=0;i<4;i++){
  const registered=i%2===0,kind=i<2?"home":"restaurant";
  const {chefId,productId}=await onboard(db,maker,reviewer,checker,kind,i,registered);
  const basket={...quoteInput,chefId,items:[{id:productId,quantity:1}],addressPincode:pin,address:"Fixture Area, Mumbai "+pin};
  if(i===0){

    const quote=(changes={},status=200)=>call("POST","/api/checkout/quote",status,{...basket,...changes},customer);
    const today=await quote({deliveryDate:day});assert.equal(today.tax.gstPaise,860);
    const simultaneous=await Promise.all(Array.from({length:4},()=>quote({deliveryDate:day})));
    for(const q of simultaneous)assert.deepEqual(q.tax,today.tax);
    console.log("PASS concurrent PostgreSQL checkout quotes preserve policy versions and totals");
    await quote({deliveryDate:new Date(Date.parse(day)+86400000).toISOString().slice(0,10)},409);
    await db.query("UPDATE delivery_settings SET price=0 WHERE name='GST fixture delivery'");
    const free=await quote();assert.equal(free.bill.deliveryFeePaise,0);assert.deepEqual(free.tax.lines.map(l=>l.charge),["food"]);
    await db.query("UPDATE delivery_settings SET price=20 WHERE name='GST fixture delivery'");
    await db.query("UPDATE payment_settings SET platform_fee_enabled=true,platform_fee_below_200=5");
    const platform=await quote();assert.equal(platform.bill.platformFeePaise,500);assert.equal(platform.tax.gstPaise,950);
    await db.query("UPDATE payment_settings SET platform_fee_enabled=false");
    await db.query("INSERT INTO coupons(code,description,discount_type,discount_value,valid_from,valid_until) VALUES ('GSTTEST','Synthetic discount','fixed',10,now()-interval '1 day',now()+interval '1 day')");
    const discount=await quote({couponCode:"GSTTEST"});assert.equal(discount.bill.discountPaise,1000);assert.equal(discount.tax.gstPaise,810);
    await db.query("INSERT INTO wallet_settings(id,max_usage_per_order) VALUES ('test-wallet',15)");
    await db.query("UPDATE wallet_settings SET max_usage_per_order=15,min_order_amount=0,is_active=true");
    await db.query("UPDATE users SET wallet_balance=200 WHERE id='pricing-customer'");
    const wallet=await quote({useWallet:true});assert.equal(wallet.bill.walletCreditPaise,1500);assert.equal(wallet.bill.payablePaise,11360);assert.equal(wallet.tax.gstPaise,860);
    await db.query("UPDATE wallet_settings SET max_usage_per_order=200");
    const funded=await quote({useWallet:true});assert.equal(funded.bill.payablePaise,0);assert.equal(funded.tax.gstPaise,860);
    console.log("PASS free/paid, platform on/off, coupon, wallet quotes, future day blocked");
  }
  const walletCredit=i===1?1500:i===3?12860:0;
  if(walletCredit){
    await db.query("UPDATE wallet_settings SET max_usage_per_order=$1",[i===1?15:200]);
    basket.useWallet=true;
  }
  const priced=await call("POST","/api/checkout/quote",200,basket,customer);
  const preview=await call("POST",finance+"/checkout-preview",200,{...basket,useWallet:false},maker);
  assert.deepEqual(preview.tax,priced.tax);
  assert.deepEqual(priced.tax.lines.map(l=>l.gstPaise),[500,360]);
  assert.ok(priced.tax.lines.every(l=>approved.get(l.ruleId)===(registered?"regular":"unregistered")));
  const amount=priced.bill.payablePaise/100;assert.equal(priced.bill.walletCreditPaise,walletCredit);
    assert.equal(priced.bill.payablePaise,12860-walletCredit);
    const sample=await call("POST","/api/orders",201,{...basket,customerName:"Fixture Customer",phone,total:amount,
      locationConfirmed:true,quoteId:priced.quoteId,paymentMethod:"online",orderType:"delivery",
      addressBuilding:"1 Fixture House",addressStreet:"Fixture Street",addressArea:"Area",addressCity:"Mumbai",
      categoryId:"fixture-category",categoryName:"Fixture category"},customer,{"Idempotency-Key":"gst-"+randomUUID()});
    assert.deepEqual(sample.billingSnapshot.tax,priced.tax);
    const session=await call("POST","/api/payments/gateway/orders/"+sample.id+"/session",200,{},customer);
    if(amount>0){
    assert.equal(session.amountPaise,12860-walletCredit);
    async function mockWebhook(event) {
      const timestamp=String(Date.now());
      const body=JSON.stringify(event);
      const signature=createHmac("sha256",process.env.ROTIHAI_MOCK_WEBHOOK_SECRET).update(timestamp).update(body).digest("base64");
      return call("POST","/api/payments/gateway/webhook",200,event,undefined,{"x-webhook-timestamp":timestamp,"x-webhook-signature":signature});
    }
    const event={type:"PAYMENT_SUCCESS_WEBHOOK",event_time:new Date().toISOString(),data:{order:{order_id:session.orderId,order_currency:"INR",order_amount:amount},
      payment:{cf_payment_id:"gst-fixture-"+randomUUID(),payment_status:"SUCCESS",payment_currency:"INR",payment_amount:amount,order_id:session.orderId,payment_time:new Date().toISOString()}}};
 await mockWebhook(event);
    }else{
      assert.equal(session.state,"confirmed");
    }
    if(walletCredit){
      const receipt=(await db.query("SELECT provider,amount_paise FROM payment_receipts WHERE order_id=$1 AND outcome='confirmed'",[sample.id])).rows;
      assert.equal(receipt.length,1);
      assert.equal(Number(receipt[0].amount_paise),12860-walletCredit);
      if(!amount)assert.equal(receipt[0].provider,"zero_payable");
      const balance=Number((await db.query("SELECT wallet_balance FROM users WHERE id='pricing-customer'")).rows[0].wallet_balance);
      assert.equal(balance,i===1?185:56.4);
      console.log("PASS wallet debit with confirmed receipt",walletCredit);
    }
 assert.equal((await call("GET","/api/payments/verification-status/"+sample.id,200,undefined,customer)).outcome,"confirmed");
 for(const status of ["accepted_by_chef","prepared","out_for_delivery","delivered"])await call("PATCH","/api/admin/orders/"+sample.id+"/status",200,{status},maker);

    if(i===0)paidOrder=sample.id;
    const issued=await call("POST",finance+"/invoices",201,{orderId:sample.id,supplyDay:day,placeOfSupply:"27",jurisdiction:"cgst_sgst"},maker);
    const doc=issued.id??issued.documents?.[0]?.id??issued.invoices?.[0]?.id;
    await call("POST",finance+"/invoices/"+doc+"/issue",200,{series:"TEST"},checker);
 const invoices=await call("GET","/api/orders/"+sample.id+"/business-invoices",200,undefined,customer);
 assert.equal(invoices.rows[0].totalPaise,12860);assert.equal(invoices.rows[0].gstPaise,860);
 const reportUrl="/api/admin/reports/chef-payout?chefId="+chefId;
 const past=await call("GET",reportUrl+"&from=2001-01-01&to=2001-01-02",200,undefined,maker);
 assert.equal(past.orders.length,0);
 const recent=await call("GET",reportUrl,200,undefined,maker);
 assert.equal(recent.orders.length,1);
 assert.equal(recent.orders[0].id,sample.id);
 const liability=(await db.query("SELECT id,amount FROM payout_transactions WHERE order_id=$1",[sample.id])).rows[0];

 assert.equal(Number(liability?.amount),90,"Payout report should preserve the agreed menu basis");
 const due=liability.id;
    const settlements=finance+"/settlements",runs=finance+"/payout-runs";
    const to=new Date(Date.parse(day)+86400000).toISOString().slice(0,10);
    const input={kind:"partner",payeeId:chefId,from:day,to,sources:[{id:due,kind:"legacy_payout"}]};
    const st=await call("POST",settlements,201,input,maker);
    assert.equal(st.totalPaise,9000);
    await call("POST",settlements,409,input,maker);
    const actions=settlements+"/"+st.id+"/actions";
    const approval={action:"approve",expectedRevision:1,reference:"Fixture settlement decision"};
    await call("POST",actions,403,approval,maker);
    await call("POST",actions,200,approval,checker);
    const run=await call("POST",runs,201,{reference:"sample-run-"+i,statementIds:[st.id]},maker);
    await call("POST",runs+"/"+run.id+"/approve",200,{reference:"Sample run approval"},checker);
    const payout="/api/admin/payouts/reconciliation",reference="bank:fixture-sample-entry"+i,statementDigest=String(i).repeat(64);
    await call("POST",payout,201,{sourceId:due,scope:"legacy_payout",reference,amountPaise:9000,
      settledAt:new Date().toISOString(),statementDigest},maker);
    await call("POST",payout+"/approve",200,{reference,statementDigest,beneficiaryMatched:true},checker);
    await call("POST","/api/admin/payouts/mark-paid",200,{payoutId:due,transactionId:reference},maker);
    await call("POST",actions,200,{action:"reconcile_paid",expectedRevision:2,reference:"Sample reconciliation"},checker);
    assert.equal((await call("GET",runs,200,undefined,maker)).rows.find(r=>r.id===run.id).state,"paid");
 const exported=await call("GET",finance+"/partner-overview?export=transactions&partner="+chefId,200,undefined,maker);
 assert.equal(exported.lines.length,2);
 assert.equal(exported.lines.reduce((t,l)=>t+Number(l.cgst)+Number(l.sgst),0),860);
 assert.deepEqual((await db.query("SELECT billing_snapshot FROM orders WHERE id=$1",[sample.id])).rows[0].billing_snapshot.tax,priced.tax);
 console.log("PASS",kind,registered,"checkout, payment, Admin delivery, invoice, calculated liability, settlement, export");
 }
 assert.equal((await db.query("select * from business_gst_rules")).rowCount,6);
 await db.query("INSERT INTO business_gst_rules(id,supply_key,version,valid_from,facts,prepared_by) SELECT gen_random_uuid(),'paging-'||g,1,valid_from,facts,prepared_by FROM (select * from business_gst_rules limit 1) s CROSS JOIN generate_series(1,105) g");
 const first=await call("GET",finance+"/tax-rules",200,undefined,maker);
 assert.equal(first.rows.length,100);
 const second=await call("GET",finance+"/tax-rules?after="+first.next,200,undefined,maker);
 assert.equal(new Set([...first.rows,...second.rows].map(x=>x.id)).size,111);
 assert.equal(second.next,undefined);
 console.log("PASS all 111 history rows with equal creation timestamps");
 const submit=(facts,supplyKey,status=201)=>call("POST",finance+"/tax-rules",status,{facts,supplyKey,version:1,from:day},maker);
 const sign=id=>call("POST",finance+"/tax-rules/"+id+"/approve",200,{remarks:"Synthetic replacement"},checker);
 await submit(policy("restaurant_service").facts,"overlap",409);
 const commission=policy("commission").facts;
 delete commission.policy;delete commission.automatic;
 commission.documentation.template="commission";commission.itcRestricted=false;
 const charge=await submit(commission,"RH-COMMISSION");
 await sign(charge.id);
 const adjustment={kind:"commission",orderId:paidOrder,supplyDay:day,placeOfSupply:"27",jurisdiction:"cgst_sgst",
    sourceReference:"QA-FIX-001",evidenceDigest:require("node:crypto").createHash("sha256").update(paidOrder+":commission:2000").digest("hex"),
    description:"Synthetic service fee",amountPaise:2000,partner:{name:"Fixture Applicant",address:"QA Office Mumbai",gstin:"27ABCDE1230F1Z5"}};
 const commercial=finance+"/invoices/commercial-adjustment";
 await call("POST",commercial,409,{...adjustment,partner:{...adjustment.partner,name:"Wrong Partner"}},maker);
 const [bill,retry]=await Promise.all([1,2].map(()=>call("POST",commercial,201,adjustment,maker)));
 assert.equal(retry.id,bill.id);
 assert.equal((await call("POST",commercial,201,adjustment,maker)).id,bill.id);
 const line=(await db.query("SELECT snapshot FROM business_invoices WHERE id=$1",[bill.id])).rows[0].snapshot.lines[0];
 assert.deepEqual([line.totalPaise,line.cgstPaise,line.sgstPaise],[2360,180,180]);
 await call("POST",finance+"/invoices/"+bill.id+"/issue",200,{series:"TEST"},checker);
 console.log("PASS separate commission invoice, recipient check, retry and approval overlap guard");
 const prior=policy("restaurant_service").facts;
 delete prior.policy;delete prior.automatic;
 prior.irnRequired=true;prior.supplierId="gst-kitchen";
 prior.checkout={charge:"food",chefId:"gst-kitchen",productIds:["gst-food"],pincodes:[pin],placeOfSupply:"27",jurisdiction:"cgst_sgst",treatment:"taxable",sourceUrl:prior.documentation.sourceUrl,sourceEffectiveDate:prior.documentation.sourceDate,reportingCategory:"restaurant_service"};
 const old=await submit(prior,"fixture-old");
 const change=policy("restaurant_service").facts;
 change.automatic.ids=['other-category'];
 change.automatic.replaces=[old.id];
 await submit(change,"not-approved",409);
 await sign(old.id);
 change.automatic.pincodes=["499999"];
 await submit(change,"wrong-pin",409);
 change.automatic.pincodes=[pin];
 const replacement=await submit(change,"fixture-switch");
 await sign(replacement.id);
 assert.equal((await db.query("SELECT facts FROM business_gst_rules WHERE id=$1",[old.id])).rows[0].facts.irnRequired,true);
 console.log("PASS reviewed replacement, wrong PIN and unapproved reference rejected, original IRN retained");
 }finally{await db.end()}
}
main().catch(e=>{console.error(e.message,e.stack?.split("\n").slice(-3));process.exitCode=1});
