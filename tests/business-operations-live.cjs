const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { Client } = require("pg");
const { mkdir }=require("node:fs/promises");
const path=require("node:path");
const { chromium } = require(process.env.ROTIHAI_OPS_PLAYWRIGHT_MODULE||"../../rotihai-user/node_modules/@playwright/test");

const operations = "/api/admin/business-operations";
const finance = "/api/admin/business-finance";
const adminPage = "/admin/onboarding-drafts";
const secret = process.env.ROTIHAI_OPS_HTTP_TEST_PASSWORD;
const origin = process.env.ROTIHAI_OPS_HTTP_TEST_ORIGIN;
assert.ok(secret && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin));
const missing = process.argv.includes("--missing");
const deployed = process.argv.includes("--readonly");
const permission = "Business Operations access required";
async function capture(page,name){
  const folder=process.env.ROTIHAI_WEB_TEST_SCREENSHOTS;
  if(!folder) return;
  await mkdir(folder,{recursive:true});
  await page.screenshot({path:path.join(folder,name+".png"),fullPage:true});
}

async function open(browser, username, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
  await context.route("**/*", route => route.request().url().startsWith(origin + "/") ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(origin + "/admin/login");
  await page.getByTestId("input-username").fill(username);
  await page.getByTestId("input-password").fill(secret);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await page.waitForURL("**/admin/dashboard");
  const token = await page.evaluate(() => localStorage.getItem("adminToken"));
  return { context, page, headers: { Authorization: "Bearer " + token } };
}

const proofDigest = "a".repeat(64);
async function request(client, method, path, status, data, headers=client.headers) {
  const response = await client.context.request.fetch(origin+path,{ method, headers, data });
  assert.equal(response.status(),status,method+" "+path+" "+await response.text());
  if (response.headers()["content-type"]?.includes("pdf")) return response.body();
  return response.json();
}

async function fixtureConnection() {
  const url=new URL(process.env.ROTIHAI_OPS_HTTP_TEST_DB);
  assert.equal(url.hostname,"127.0.0.1");
  assert.equal(url.username,"rotihai_ops_fixture");
  assert.equal(url.pathname,"/rotihai_ops_combined");
  const database=new Client({connectionString:url.href});
  await database.connect();
  return database;
}

async function hotelDelivery(maker, checker, id, existingAccount) {
  const settings="/api/admin/delivery-settings";
  const approvals="/api/admin/chefs/"+id+"/hybrid-delivery";
  const agreementPath="/api/partner/delivery-agreement";
  const version={expectedVersion:0,status:"approved",effectiveAt:"2026-01-01T00:00:00Z",reason:"Local synthetic commercial test"};
  await request(checker,"PATCH","/api/admin/chefs/"+id,200,{servicePincodes:["400001"],maxDeliveryDistanceKm:5});
  if (!existingAccount?.rateConfigured) {
    await request(checker,"POST",settings,201,{name:"Fixture rate 0–5 km",minDistance:0,maxDistance:5,price:30,pincode:"400001",isActive:true});
  }
  for(const [kind,key,config] of [
    ["businessType","restaurant",{allowedModes:["platform_only","hybrid"],selfDeliveryEligible:true,platformRiderEligible:true}],
    ["customerPricing","default",{removeOrdinarySubtotalWaiver:true}],
    ["hotelPayout","fixture-hotel",{agreementRef:"fixture-payout",belowMinimumPaise:2500,maxPayoutPaise:2500,slabOverrides:[]}],
  ]) await request(checker,"POST",settings,201,{hybridPolicy:{...version,kind,key,config}});
  await request(checker,"PATCH","/api/admin/chefs/"+id,200,{hybridPolicy:{...version,config:{mode:"hybrid",
    selfDeliveryEnabled:true,minimumOrderPaise:20000,allowPaidBelowMinimum:true,confirmationTimeoutMinutes:5,
    selfDeliveryRadiusKm:4,platformFallbackAllowed:false,fallbackPayoutCeilingPaise:null,hotelPayoutPolicyKey:"fixture-hotel"}}});
  const initial=await request(checker,"GET",approvals,200);
  assert.ok(initial.policyDigest);
  assert.equal(initial.pricingVersion,1,"The fixture keeps legacy checkout pricing active");
  const credentials = existingAccount?.credentials ?? { username: "fixture-hotel", password: secret };
  if (!existingAccount) await request(checker,"POST","/api/admin/partners",200,{chefId:id,email:"hotel@example.test",...credentials});
  const { agreement }=await request(checker,"POST",approvals,200,{action:"publish",policyDigest:initial.policyDigest,
    settlementTerms:"Synthetic Hotel payment terms for disposable test orders only.",reason:"Reviewed synthetic test terms"});
  assert.ok(agreement.id);
  const approve={action:"approve",agreementId:agreement.id,expectedEventId:null,operationalReview:true,reason:"Synthetic operations review"};
  await request(checker,"POST",approvals,409,approve);
  const partner=await request(maker,"POST","/api/partner/auth/login",200,credentials,{});
  const partnerHeaders={Authorization:"Bearer "+partner.accessToken};
  const consent={action:"accept",agreementId:agreement.id,digest:agreement.digest,accepted:true};
  await request(maker,"POST",agreementPath,409,{...consent,digest:"b".repeat(64)},partnerHeaders);
  const partnerContext=await maker.context.browser().newContext({viewport:{width:390,height:900},serviceWorkers:"block"});
  try {
    await partnerContext.route("**/*", route => route.request().url().startsWith(origin+"/") ? route.continue() : route.abort());
    const partnerPage=await partnerContext.newPage();
    await partnerPage.goto(origin+"/partner/login");
    await partnerPage.getByTestId("input-username").fill(credentials.username);
    await partnerPage.getByTestId("input-password").fill(credentials.password);
    await partnerPage.getByTestId("button-login").click();
    await partnerPage.waitForURL("**/partner/dashboard");
    await partnerPage.goto(origin+"/partner/profile");
    const panel=partnerPage.getByRole("region",{name:"My Delivery Agreement"});
    await panel.getByText(/Synthetic Hotel payment terms/).waitFor();
    await panel.getByLabel(/I have read and accept/).check();
    await panel.getByRole("button",{name:"Accept delivery agreement",exact:true}).click();
    await panel.getByRole("button",{name:"Accept delivery agreement",exact:true}).waitFor({state:"hidden"});
  } finally { await partnerContext.close(); }
  const approved=await request(checker,"POST",approvals,200,approve);
  assert.equal(approved.readiness,"approved");
  await checker.page.goto(origin+"/admin/delivery-settings?view=hotel&hotel="+id);
  await checker.page.getByRole("heading",{name:"Hotel delivery policies",exact:true}).waitFor();
  await checker.page.getByLabel("Delivery pincode",{exact:true}).fill("400001");
  await checker.page.getByLabel("Straight-line distance (km)").fill("2");
  const previewResponse=checker.page.waitForResponse(res=>res.url().includes("view=hybrid-preview"));
  await checker.page.getByRole("button",{name:"Calculate preview"}).click();
  const preview=await (await previewResponse).json();
  assert.deepEqual(preview.rows.map(row=>[row.subtotalPaise,row.deliveryFeePaise,row.hotelPayoutPaise,row.differencePaise]),
    [[18000,3000,2500,500],[22000,3000,0,3000]]);
  await checker.page.getByRole("cell",{name:"₹5.00",exact:true}).waitFor();
  await capture(checker.page,"admin-hotel-terms-and-preview-1280");
  await request(checker,"POST",operations+"/onboarding/"+id+"/activation",200,{action:"suspend",referenceDigest:proofDigest});
  const suspended=await request(checker,"GET",approvals,200);
  assert.equal(suspended.canReview,false);
  assert.equal(suspended.effectiveMode,"unavailable");
  console.log("PASS Chromium and real PostgreSQL: effective Hotel policy, signed Partner terms, independent readiness, ₹180/₹220 preview and suspension");
}

async function onboarding(maker, checker, riderId, hotelId, newRiderId) {
  const base=operations+"/onboarding";
  const applicant="/api/business-operations/application";
  const address={building:"Fixture building",street:"Fixture street",area:"Area",city:"Mumbai",pincode:"400001"};
  const attest={confirmed:true,reference:"Synthetic review fixture"};
  const bank={account:"00000000",beneficiary:"Fixture Person",ifsc:"TEST0000000"};
  const safety={hygiene:true,foodHandling:true,tamperProtection:true,pickupAndProof:true,roadSafety:true,privacy:true,incidentReporting:true};
  const fields={
    legal_identity:{legalName:"Fixture Person",constitution:"Sole proprietorship",authorizedName:"Fixture Person"}, verified_mobile:{mobile:"9999999999"}, bank_beneficiary:bank,
    business_profile:{publicName:"Fixture Chef",email:"chef@example.test",language:"en",cuisines:[],signatureDishes:[],foodClassification:"veg"},
    tax_profile:{gstRegistered: false, stateCode: "27"}, confirmed_kitchen:{businessAddress:address,kitchenAddress:address,latitude:19.07,longitude:72.88,confirmed:true},
    fssai_standing:{kind:"registration",number:"11111111111111",officialReference:"Fixture FSSAI",declaredStanding:"Fixture record"},
    permissions_review:attest,food_safety:attest,menu_readiness:{hours:"09:00-18:00",preparationMinutes:20,dailyCapacity:10,allergens:"",packagingReady:true},
    delivery_configuration:{foodPayoutBasis:"Fixture basis",settlementCycle:"Fixture cycle",cancellationAndRefundTerms:"Fixture terms"},
    age_eligibility:{dateOfBirth:"1995-01-01"},service_area:{pincodes:["400001"]},emergency_contact:{name:"Fixture Contact",mobile:"9999999998"},
    rider_safety:safety,equipment_readiness:attest,tax_and_benefits_review:attest,
  };
  const needsFile=new Set(["legal_identity","verified_mobile","bank_beneficiary","fssai_standing","permissions_review","age_eligibility"]);
  const evidence={mediaType:"application/pdf",content:Buffer.from("%PDF-1.4 synthetic evidence only %EOF").toString("base64")};
  const partner=(await request(maker,"POST",base,201,{kind:"partner",subjectId:"fixture-chef"})).case;
  for(const kind of ["partner","rider"]) {
    await request(checker,"POST",base+"/agreements",201,{kind,version:1,terms:"Synthetic agreement for the local Operations workflow fixture.",effectiveFrom:"2026-01-01T00:00:00Z"});
  }
  for(const [kind,id,contact] of [["partner",partner.id],["rider",riderId],["partner",hotelId,"9000000111"],["rider",newRiderId,"9000000222"]]){
    const action=action=>({action,referenceDigest:proofDigest});
    await request(checker,"POST",base+"/"+id+"/activation",409,action("activate"));
    const old=(await request(maker,"POST",base+"/"+id+"/invite",201)).token;
    const token=(await request(maker,"POST",base+"/"+id+"/invite",201)).token;
    await request(maker,"GET",applicant,401,undefined,{Authorization:"Bearer "+old});
    const guest={Authorization:"Bearer "+token};
    const application=await request(maker,"GET",applicant,200,undefined,guest);
    if (id===hotelId) {
      const guestContext=await maker.context.browser().newContext({viewport:{width:390,height:900},serviceWorkers:"block"});
      await guestContext.route("**/*", route => route.request().url().startsWith(origin+"/") ? route.continue() : route.abort());
      const applicationPage=await guestContext.newPage();
      await applicationPage.goto(origin+"/business-application#"+token);
      await applicationPage.getByRole("heading",{name:"Partner application"}).waitFor();
      assert.equal(new URL(applicationPage.url()).hash, "");
      await applicationPage.getByLabel("Legal name").fill("Fixture Person");
      await applicationPage.getByLabel(/Supporting evidence/).setInputFiles({name:"fixture.pdf",mimeType:"application/pdf",buffer:Buffer.from(evidence.content,"base64")});
      await applicationPage.getByLabel(/I consent/).check();
      await applicationPage.getByRole("button",{name:"Save step",exact:true}).click();
      await applicationPage.getByText("Saved.",{exact:true}).waitFor();
      await applicationPage.getByRole("button",{name:"Next incomplete step"}).click();
      await applicationPage.getByRole("heading",{name:"Verified mobile number"}).waitFor();
      assert.ok(await applicationPage.evaluate(() => document.documentElement.scrollWidth<=innerWidth));
      await capture(applicationPage,"partner-applicant-390");
      await guestContext.close();
      console.log("PASS Chromium 390px: Hotel invitation, synthetic document upload, persisted identity and guided next step");
    }
    await request(maker,"POST",applicant+"/submit",409,undefined,guest);
    for(const {requirement} of application.steps.filter(step=>step.requirement!=="agreement" && !(id===hotelId && step.requirement==="legal_identity"))){
      const values = requirement === "verified_mobile" && contact ? {mobile:contact} : fields[requirement];
      await request(maker,"PUT",applicant+"/steps/"+requirement,200,{consent:true,data:values,
        ...(needsFile.has(requirement)?{evidence}:{})},guest);
    }
    const agreement={id:application.agreement.id,digest:application.agreement.content_digest,accepted:true};
    await request(maker,"POST",applicant+"/agreement",409,{...agreement,digest:"b".repeat(64)},guest);
    await request(maker,"POST",applicant+"/agreement",200,agreement,guest);
    await request(maker,"POST",applicant+"/submit",200,undefined,guest);
    await request(maker,"POST",base+"/"+id+"/actions",200,{action:"start_review",revision:2,operationId:randomUUID()});
    const passport=await request(maker,"GET",base+"/"+id+"/readiness",200);
    for(const step of passport.steps.filter(step=>step.requirement!=="agreement")){
      const requirement=step.requirement;
      const provenance=requirement==="bank_beneficiary"?"bank_statement":"official_record";
      const review={requirement,revision:step.revision,outcome:"verified",provenance,referenceDigest:proofDigest,
        ...(requirement==="bank_beneficiary"?{bankMatch:bank}:{})};
      if (step.evidenceId){
        const file=base+"/"+id+"/evidence/"+step.evidenceId;
        await request(checker,"GET",file,403);
        await request(maker,"POST",base+"/"+id+"/review",409,review);
        await request(maker,"POST",file+"/decision",200,{state:"clean",scanReferenceDigest:proofDigest});
        await request(checker,"GET",file,403);
      }
      if (requirement==="bank_beneficiary") await request(maker,"POST",base+"/"+id+"/review",409,{...review,bankMatch:{...bank,account:"11111111"}});
      await request(maker,"POST",base+"/"+id+"/review",200,review);
    }
    await request(maker,"POST",base+"/"+id+"/activation",409,action("approve"));
    await request(checker,"POST",base+"/"+id+"/activation",200,action("approve"));
    await request(checker,"POST",base+"/"+id+"/activation",200,action("activate"));
    const active=await request(checker,"GET",base+"/"+id+"/readiness",200);
    assert.equal(active.approvalState,"active");
    assert.equal(active.ready,true);
    if(kind==="partner" && id===partner.id){
      const catalog=await request(maker,"GET","/api/chefs/by-pincode/400001",200,undefined,{});
      const chef=catalog.find(item=>item.id==="fixture-chef");
      assert.equal(chef.isActive,true);
      assert.equal(chef.address,undefined);
      assert.equal(chef.latitude,undefined);
    }
    if (id===riderId){
      const database=await fixtureConnection();
      try {
        const status=(await database.query("SELECT status FROM delivery_personnel WHERE id='fixture-rider'")).rows[0].status;
        assert.equal(status,"offline");
        await database.query("INSERT INTO orders(id,customer_name,phone,address,items,subtotal,delivery_fee,total,status,payment_status,chef_id,assigned_to) " +
          "VALUES ('fixture-pickup','Fixture Buyer','0000000000','Buyer Area','[]',100,0,100,'prepared','paid','fixture-chef','fixture-rider')");
      } finally { await database.end(); }
      const rider=await request(maker,"POST","/api/delivery/login",200,{phone:"0000000000",password:secret},{});
      const riderHeaders={Authorization:"Bearer "+(rider.accessToken??rider.token)};
      const pickup="/api/delivery/orders/fixture-pickup/pickup-details";
      assert.equal((await request(maker,"GET",pickup,200,undefined,riderHeaders)).address,"Private fixture pickup");
      await request(maker,"GET",pickup,401,undefined,{});
      await riderPayment(maker,checker,riderHeaders);
      await request(checker,"POST",base+"/"+id+"/activation",200,action("suspend"));
      await request(maker,"GET",pickup,401,undefined,riderHeaders);
      assert.equal((await request(checker,"GET",base+"/"+id+"/readiness",200)).approvalState,"suspended");
    }
    if (id===hotelId || id===newRiderId) {
      const database=await fixtureConnection();
      try {
        const query=kind==="partner" ? "SELECT is_active FROM chefs WHERE id=$1" : "SELECT is_active,status,hybrid_service_pincodes FROM delivery_personnel WHERE id=$1";
        const saved=(await database.query(query,[id])).rows[0];
        assert.equal(saved.is_active,true);
        if(kind==="rider") { assert.equal(saved.status,"offline"); assert.deepEqual(saved.hybrid_service_pincodes,["400001"]); }
      } finally { await database.end(); }
    }
  }
  await request(checker,"POST",base+"/"+partner.id+"/activation",200,{action:"suspend",referenceDigest:proofDigest});
  const publicCatalog=await request(maker,"GET","/api/chefs/by-pincode/400001",200,undefined,{});
  assert.equal(publicCatalog.find(item=>item.id==="fixture-chef").isActive,false);
  const rejected=(await request(maker,"POST",base,201,{kind:"rider",subjectId:"fixture-rider-retention",mode:"bicycle"})).case.id;
  const token=(await request(maker,"POST",base+"/"+rejected+"/invite",201)).token;
  await request(maker,"PUT",applicant+"/steps/legal_identity",200,{consent:true,data:fields.legal_identity,evidence},{Authorization:"Bearer "+token});
  const adminCase=base+"/"+rejected;
  for (const [index,action] of ["submit","start_review","reject"].entries()){
    await request(maker,"POST",adminCase+"/actions",200,{revision:index+1,action,operationId:randomUUID(),...(action==="reject"?{reason:"identity"}:{})});
  }
  const retention={reference:"fixture-retention-approval"};
  await request(maker,"POST",adminCase+"/retention",403,retention);
  await request(checker,"POST",adminCase+"/retention",409,retention);
  const db=await fixtureConnection();
  try{
    await db.query("UPDATE business_onboarding_cases SET updated_at=now()-interval '31 days' WHERE id=$1",[rejected]);
    await db.query("INSERT INTO business_onboarding_retention_holds(case_id,reference) VALUES ($1,'fixture hold')",[rejected]);
    await request(checker,"POST",adminCase+"/retention",409,retention);
    await db.query("DELETE FROM business_onboarding_retention_holds WHERE case_id=$1",[rejected]);
    const purged=await request(checker,"POST",adminCase+"/retention",200,retention);
    assert.deepEqual(purged,{documents:1,submissions:1});
    assert.equal((await db.query("SELECT purged_at IS NOT NULL AND sealed_data IS NULL AS purged FROM business_onboarding_submissions WHERE case_id=$1",[rejected])).rows[0].purged,true);
  }finally{await db.end();}
  await request(maker,"GET",adminCase+"/steps/legal_identity",404);
  await request(maker,"GET",applicant,401,undefined,{Authorization:"Bearer "+token});
  console.log("PASS HTTP and PostgreSQL: both applicant journeys, invitation revocation, agreement, quarantine, bank mismatch, activation, suspension and protected retention");
}

async function riderPayment(maker,checker,riderHeaders){
  const day=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const next=new Date(Date.parse(day+"T00:00:00Z")+86400000).toISOString().slice(0,10);
  const db=await fixtureConnection();
  try {
    await db.query("INSERT INTO subscriptions(id,user_id,plan_id,chef_id,customer_name,phone,address,start_date,next_delivery_date,is_paid,final_amount,remaining_deliveries) " +
      "VALUES ('fixture-subscription','fixture-user','fixture-plan','fixture-chef','Fixture Customer','0000000000','Area',$1::date,$1::date,true,100,1)",[day]);
    await db.query("INSERT INTO subscription_delivery_logs(id,subscription_id,date,status,delivery_person_id) " +
      "VALUES ('fixture-drop','fixture-subscription',$1::date,'out_for_delivery','fixture-rider')",[day]);
    const ledger="/api/admin/subscriptions/fixture-subscription/rider-reconciliation";
    await request(checker,"POST",ledger,200,{type:"approve_agreement",effectiveDate:day,payoutPaise:2000,fundedDrops:1,
      fundingPaise:2000,reference:"fixture-coverage",evidenceReviewed:true});
    const complete="/api/delivery/subscription-deliveries/fixture-drop/status";
    await Promise.all([request(maker,"PATCH",complete,200,{status:"delivered"},riderHeaders),request(maker,"PATCH",complete,200,{status:"delivered"},riderHeaders)]);
    const earned=await db.query("SELECT count(*)::int AS n FROM subscription_rider_events WHERE drop_id='fixture-drop' AND kind='earned'");
    assert.equal(earned.rows[0].n,1);
    const subscriptions=await db.query("SELECT remaining_deliveries,final_amount FROM subscriptions WHERE id='fixture-subscription'");
    assert.deepEqual(subscriptions.rows[0],{remaining_deliveries:0,final_amount:100});
    const statement=(await request(maker,"POST",finance+"/settlements",201,{kind:"rider",payeeId:"fixture-rider",from:day,to:next,
      sources:[{kind:"subscription_rider",id:"fixture-drop"}]}));
    assert.equal(statement.totalPaise,2000);
    const actions=finance+"/settlements/"+statement.id+"/actions";
    await request(checker,"POST",actions,200,{action:"approve",expectedRevision:1,reference:"fixture approval"});
    const reference="bank:fixture-rider-payment";
    const payout="/api/admin/payouts/reconciliation";
    await request(maker,"POST",payout,201,{sourceId:"fixture-drop",scope:"subscription_rider",reference,amountPaise:2000,
      settledAt:new Date().toISOString(),statementDigest:proofDigest});
    await request(checker,"POST",payout+"/approve",200,{reference,statementDigest:proofDigest,beneficiaryMatched:true});
    await request(maker,"POST",ledger,200,{type:"record_paid",dropId:"fixture-drop",reference,operationId:"fixture-rider-post",
      amountPaise:2000,evidenceReviewed:true});
    await request(checker,"POST",actions,200,{action:"reconcile_paid",expectedRevision:2,reference:"fixture rider reconciliation"});
    console.log("PASS Rider HTTP through PostgreSQL: funded delivery earns once, customer total preserved, statement and synthetic posted-payment reconciliation");
  } finally { await db.end(); }
}

async function submitFinanceForm(client, view, action, fields){
  await client.page.goto(origin+"/admin/business-finance?view="+view);
  const summary=client.page.locator("summary").filter({hasText:new RegExp("^"+action+"$")});
  await summary.click();
  const form=client.page.locator("details").filter({has:summary});
  for(const [label,value] of Object.entries(fields)) await form.getByLabel(label,{exact:true}).fill(value);
  await form.getByRole("button",{name:"Preview",exact:true}).click();
  await form.getByRole("button",{name:action,exact:true}).click();
  await form.getByRole("status").filter({hasText:"Recorded"}).waitFor();
}

async function financeWorkflows(maker, checker){
  const tax=finance+"/tax-rules";
  const invoices=finance+"/invoices";
  const settlements=finance+"/settlements";
  const runs=finance+"/payout-runs";
  const party={name:"Fixture Kitchen",address:"Fixture Address",gstin:"27ABCDE1234F1Z5",fssai:"11111111111111"};
  const facts={documentation:{template:"other",revision:1,sourceUrl:"https://egazette.gov.in/WriteReadData/2026/277456.pdf",sourceDate:"2026-01-01",reference:"Synthetic only",placeOfSupply:"27",jurisdiction:"cgst_sgst",treatment:"taxable"},category:"restaurant_service",legalBasis:"Synthetic rule",classificationCode:"996331",supplierId:"fixture-chef",
    issuerId:"fixture-issuer",liablePartyId:"fixture-issuer",issuer:party,rateBps:500,inclusive:true,section95:true,itcRestricted:true,
    irnRequired:false,discountTreatment:"reduce_taxable_value"};
  const rule=await request(maker,"POST",tax,201,{supplyKey:"fixture-food",version:1,from:"2026-01-01",facts});
  await request(maker,"POST",tax+"/"+rule.id+"/approve",403,{reference:"Synthetic approval"});
  await request(checker,"POST",tax+"/"+rule.id+"/approve",200,{reference:"Synthetic approval"});
  const duplicate=await request(maker,"POST",tax,201,{supplyKey:"fixture-food",version:2,from:"2026-01-01",facts});
  await request(checker,"POST",tax+"/"+duplicate.id+"/approve",409,{reference:"Conflicting period"});
  const invoiceInput={orderId:"ops-order",supplyDay:"2026-12-01",placeOfSupply:"27",jurisdiction:"cgst_sgst",foodRules:["fixture-food"]};
  await request(maker,"POST",invoices,409,{...invoiceInput,foodRules:["missing"]});
  const prepared=await Promise.all([request(maker,"POST",invoices,201,invoiceInput),request(maker,"POST",invoices,201,invoiceInput)]);
  const invoice=prepared[0];
  assert.equal(prepared[1].id,invoice.id);
  await request(maker,"POST",invoices+"/"+invoice.id+"/issue",403,{series:"TEST"});
  await submitFinanceForm(checker,"customer","Issue document",{"Invoice or note ID":invoice.id,"Approved series":"TEST"});
  const series=await request(checker,"POST",invoices+"/"+invoice.id+"/issue",200,{series:"TEST"});
  assert.equal(series.replayed,true);
  assert.match(series.number,/^TEST\/\d{2}\/000001$/);
  const docs="/api/orders/ops-order/business-invoices";
  await request(maker,"GET",docs,404,undefined,{});
  const guest={"X-RotiHai-Payment-Proof":"11111111-1111-4111-8111-11111111111122222222-2222-4222-8222-222222222222"};
  assert.equal((await request(maker,"GET",docs,200,undefined,guest)).rows[0].id,invoice.id);
  const pdf=await request(maker,"GET",docs+"/"+invoice.id+"/pdf",200,undefined,guest);
  assert.match(pdf.subarray(0,16).toString(),/^%PDF/);
  const creditUrl=invoices+"/"+invoice.id+"/credit-note";
  const refund={refundId:"33333333-3333-4333-8333-333333333333"};
  const credit=await request(maker,"POST",creditUrl,201,refund);
  assert.equal((await request(maker,"POST",creditUrl,201,refund)).id,credit.id);
  await request(maker,"POST",creditUrl,409,{refundId:"44444444-4444-4444-8444-444444444444"});
  const creditIssue=await request(checker,"POST",invoices+"/"+credit.id+"/issue",200,{series:"TEST"});
  assert.match(creditIssue.number,/000002$/);
  const commissionFacts={...facts,category:"commission",classificationCode:"998599",supplierId:"fixture-issuer",section95:false};
  const commissionRule=await request(maker,"POST",tax,201,{supplyKey:"fixture-commission",version:1,from:"2026-01-01",facts:commissionFacts});
  await request(checker,"POST",tax+"/"+commissionRule.id+"/approve",200,{reference:"Synthetic commercial approval"});
  const commercial=invoices+"/commercial-adjustment";
  const adjustment={orderId:"ops-order",supplyDay:"2026-12-01",placeOfSupply:"27",jurisdiction:"cgst_sgst",
    evidenceDigest:proofDigest,amountPaise:1500,description:"Fixture commercial adjustment"};
  const commissionInput={...adjustment,kind:"commission",supplyKey:"fixture-commission",sourceReference:"fixture-commission-proof",
    partner:{name:"Fixture Partner",address:"Verified fixture area",gstin:"27BCDEF1234F1Z5"}};
  const commission=await request(maker,"POST",commercial,201,commissionInput);
  await request(maker,"POST",commercial,409,{...commissionInput,amountPaise:2000});
  const invalid={...adjustment,kind:"debit",supplyKey:"fixture-food",sourceReference:"fixture-debit-proof",originalId:randomUUID()};
  await request(maker,"POST",commercial,409,invalid);
  const debit=await request(maker,"POST",commercial,201,{...invalid,originalId:invoice.id});
  const numbering=await Promise.all([commission,debit].map(document=>request(checker,"POST",invoices+"/"+document.id+"/issue",200,{series:"TEST"})));
  assert.deepEqual(numbering.map(entry=>entry.number.slice(-6)).sort(),["000003","000004"]);
  const customerDocuments=await request(maker,"GET",docs,200,undefined,guest);
  assert.deepEqual(customerDocuments.rows.map(row=>row.kind).sort(),["credit","customer","debit"]);
  await request(maker,"GET",docs+"/"+commission.id+"/pdf",404,undefined,guest);
  console.log("PASS PostgreSQL and HTTP: commission and debit issuance, same-series concurrency, and customer recipient scoping");
  const deliveryFacts={...facts,documentation:{...facts.documentation,jurisdiction:"igst"},category:"delivery_service",classificationCode:"996813",issuerId:"fixture-carrier",
    supplierId:"fixture-carrier",liablePartyId:"fixture-carrier",section95:false,issuer:{...party,gstin:"29ABCDE1234F1Z6"}};
  const delivery=await request(maker,"POST",tax,201,{supplyKey:"fixture-delivery",version:1,from:"2026-01-01",facts:deliveryFacts});
  await request(checker,"POST",tax+"/"+delivery.id+"/approve",200,{reference:"Synthetic delivery approval"});
  const separate=await request(maker,"POST",invoices,201,{...invoiceInput,orderId:"ops-split-order",supplyDay:"2026-12-03",
    deliveryRule:"fixture-delivery",issuerJurisdictions:{"29ABCDE1234F1Z6":"igst"}});
  assert.deepEqual(separate.documents.map(document=>document.issuerGstin),["27ABCDE1234F1Z5","29ABCDE1234F1Z6"]);
  const frozenInput={kind:"partner",payeeId:"fixture-chef",from:"2026-12-01",to:"2026-12-02",sources:[{id:"ops-liability",kind:"legacy_payout"}]};
  const statement=await request(maker,"POST",settlements,201,frozenInput);
  assert.equal(statement.totalPaise,6000);
  await request(maker,"POST",settlements,409,frozenInput);
  const approve={action:"approve",expectedRevision:1,reference:"Fixture settlement decision"};
  await request(maker,"POST",settlements+"/"+statement.id+"/actions",403,approve);
  await request(checker,"POST",settlements+"/"+statement.id+"/actions",200,approve);
  const run=await request(maker,"POST",runs,201,{reference:"fixture-run",statementIds:[statement.id]});
  await request(maker,"POST",runs+"/"+run.id+"/approve",403,{reference:"Fixture run approval"});
  await submitFinanceForm(checker,"runs","Approve payout run",{"Payout run ID":run.id,"Decision reference":"Fixture run approval"});
  const reconciled={action:"reconcile_paid",expectedRevision:2,reference:"Fixture payment reconciliation"};
  await request(checker,"POST",settlements+"/"+statement.id+"/actions",409,reconciled);
  const payout="/api/admin/payouts/reconciliation";
  const reference="bank:fixture-bank-entry";
  await request(maker,"POST",payout,201,{sourceId:"ops-liability",scope:"legacy_payout",reference,
    amountPaise:6000,settledAt:new Date().toISOString(),statementDigest:proofDigest});
  await request(checker,"POST",payout+"/approve",200,{reference,statementDigest:proofDigest,beneficiaryMatched:true});
  await request(maker,"POST","/api/admin/payouts/mark-paid",200,{payoutId:"ops-liability",transactionId:reference});
  await request(checker,"POST",settlements+"/"+statement.id+"/actions",200,reconciled);
  assert.equal((await request(maker,"GET",runs,200)).rows[0].state,"paid");
  const correction=await request(maker,"POST",settlements,201,{...frozenInput,from:"2026-12-03",to:"2026-12-04",
    sources:[{id:"ops-adjustment",kind:"legacy_payout"}]});
  await request(maker,"POST",settlements+"/"+correction.id+"/supersede",409,{expectedRevision:1,reference:"Unchanged fixture"});
  const database=await fixtureConnection();
  try{
    await database.query("UPDATE payout_transactions SET amount=45 WHERE id='ops-adjustment' AND status='pending'");
    const update={expectedRevision:1,reference:"Verified fixture source change"};
    const replaced=await request(maker,"POST",settlements+"/"+correction.id+"/supersede",201,update);
    assert.equal(replaced.totalPaise,4500);
    assert.equal((await request(maker,"POST",settlements+"/"+correction.id+"/supersede",200,update)).id,replaced.id);
    assert.equal((await database.query("SELECT count(*)::int AS n FROM business_settlement_sources WHERE source_id='ops-adjustment'")).rows[0].n,1);
    await request(checker,"POST",settlements+"/"+replaced.id+"/actions",200,{...approve,reference:"Revised fixture statement approval"});
  } finally { await database.end(); }
  console.log("PASS PostgreSQL and HTTP: per-issuer invoice preparation and an audited settlement replacement with a unique liability");
  console.log("PASS HTTP and PostgreSQL: GST approval, duplicate invoice preparation, issuance, guest PDF, refund limits, statement, run, and synthetic bank reconciliation");
}
async function check() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const { context, page, headers } = await open(browser, "ops-super", 390);
    if (missing) {
      await page.goto(origin + adminPage);
      await page.getByRole("alert").filter({ hasText: "Apply the reviewed Business Operations schema" }).waitFor();
      await page.goto(origin + "/admin/business-finance");
      await page.getByRole("alert").filter({ hasText: "Finance records are unavailable" }).waitFor();
      console.log("PASS Chromium and real HTTP: missing Operations and Finance schema messages");
      return;
    }
    await page.goto(origin + adminPage);
    await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
    const nav = page.getByRole("navigation", { name: "Business Operations", exact: true });
    for (const heading of ["Rider Applications", "Compliance Review", "Agreements", "Partner Readiness", "Rider Readiness", "Partner Applications", "Overview"]) {
      await nav.getByRole("link", { name: heading, exact: true }).click();
      await page.getByRole("heading", { name: heading, exact: true }).waitFor();
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (deployed) {
      await page.getByText("The application queue is read-only.",{exact:false}).waitFor();
      assert.equal(await page.getByRole("button",{name:"Create draft"}).count(),0);
      const operator={context,page,headers};
      await request(operator,"POST",operations+"/onboarding",404,{kind:"partner",subjectId:"fixture-chef"});
      await request(operator,"POST",finance+"/payout-runs",409,{reference:"production-guard",statementIds:[randomUUID()]});
      await request(operator,"POST","/api/admin/auth/reset-password",404,{username:"ops-super",newPassword:"synthetic"});
      console.log("PASS production-mode guard on disposable resources: visible Admin, onboarding and Finance writes disabled");
      return;
    }
    const response = await context.request.post(origin + operations + "/onboarding", { headers, data: { kind: "rider" } });
    assert.equal(response.status(), 400);
    await capture(page,"admin-operations-overview-390");
    const casesCreated = [];
    for (const kind of ["Partner", "Rider"]) {
      await nav.getByRole("link", { name: "Overview", exact: true }).click();
      await page.getByRole("link", { name: "Add " + kind, exact: true }).click();
      await page.getByRole("heading", { name: "Add New " + kind }).waitFor();
      await page.getByLabel(kind === "Partner" ? "Business name" : "Rider name").fill("Wizard fixture " + kind);
      await page.getByLabel("Contact mobile").fill(kind === "Partner" ? "9000000111" : "9000000222");
      if (kind === "Partner") {
        await page.getByLabel("Business type").selectOption("restaurant");
        await page.getByLabel("Food category").selectOption("fixture-category");
      } else {
        await page.getByRole("region", { name: "Add New Rider" }).getByRole("combobox", { name: "Delivery mode", exact: true }).selectOption("walking");
        await page.getByLabel("Initial Rider password").fill(secret);
      }
      await page.getByRole("button", { name: "Save and open application", exact: true }).click();
      await page.getByRole("heading", { name: "Wizard fixture " + kind }).waitFor();
      await page.getByRole("button", { name: "Issue invitation" }).waitFor();
      const id = new URL(page.url()).searchParams.get("case");
      assert.ok(id);
      casesCreated.push(id);
      const db=await fixtureConnection();
      try {
        const table = kind === "Partner" ? "chefs" : "delivery_personnel";
        const { rows }=await db.query(`SELECT is_active,onboarding_required FROM ${table} WHERE id=$1`,[id]);
        assert.deepEqual(rows,[{ is_active:false,onboarding_required:true }]);
      } finally { await db.end(); }
      const detail=await request({context,headers},"GET",operations+"/onboarding/"+id,200);
      if (kind === "Rider") assert.ok(!detail.case.requirements.includes("driving_licence"));
      await page.reload();
      await page.getByRole("heading", { name: "Wizard fixture " + kind }).waitFor();
    }
    const [hotelId,newRiderId]=casesCreated;
    const duplicateInput={ kind:"rider",name:"Wizard fixture Rider",phone:"9000000222",mode:"walking",caseId:newRiderId,initialPassword:secret };
    const duplicateResults=await Promise.all([duplicateInput,{...duplicateInput,caseId:randomUUID()}].map(data=>
      context.request.post(origin+operations+"/onboarding",{headers,data})));
    assert.deepEqual(duplicateResults.map(result=>result.status()),[201,409]);
    assert.equal((await context.request.post(origin+"/api/delivery/login",{data:{phone:"9000000222",password:secret}})).ok(),false);
    await nav.getByRole("link", { name: "Rider Applications", exact: true }).click();
    await page.getByLabel("Inactive record").selectOption("fixture-rider");
    await page.getByRole("button", { name: "Create draft", exact: true }).click();
    await page.getByRole("heading", { name: "Readiness Passport", exact: true }).waitFor();
    const data = await context.request.get(origin + operations + "/onboarding?kind=rider", { headers });
    const { cases } = await data.json();
    assert.equal(cases[0].rider_id, "fixture-rider");
    await capture(page,"admin-rider-readiness-390");
    const duplicate = await context.request.post(origin + operations + "/onboarding", { headers, data: { kind: "rider", subjectId: "fixture-rider", mode: "bicycle" } });
    assert.equal(duplicate.status(), 409);
    await page.goto(origin + "/admin/business-finance?view=tax");
    const navFinance = page.getByRole("navigation", { name: "Finance", exact: true });
    for (const heading of ["Customer Invoices", "Partner Commission Invoices", "Credit/Debit Notes", "Invoice Exceptions",
      "GST Reporting Exceptions", "Partner Statements", "Rider Statements", "Payout Runs", "Reconciliation Exceptions", "Payment History", "Tax Rules"]) {
      await navFinance.getByRole("link", { name: heading, exact: true }).click();
      await page.getByRole("heading", { name: heading, exact: true }).waitFor();
      await page.getByText("There are no records in this view.", { exact: true }).waitFor();
    }
    const viewer = await open(browser, "ops-viewer", 1280);
    await viewer.page.goto(origin + "/admin/business-finance?view=history");
    await viewer.page.getByRole("heading", { name: permission }).waitFor();
    assert.equal((await viewer.context.request.get(origin + finance + "/tax-rules", { headers: viewer.headers })).status(), 403);
    const manager = await open(browser, "ops-manager", 1280);
    await manager.page.getByRole("navigation", { name: "Admin navigation" }).getByRole("link", { name: "Finance", exact: true }).waitFor();
    await manager.page.goto(origin + adminPage + "?view=partner-readiness");
    await manager.page.getByRole("heading", { name: "Partner Readiness", exact: true }).waitFor();
    const maker={context,page,headers};
    assert.equal((await manager.context.request.post(origin + finance + "/payout-runs", { headers: manager.headers,
      data: { reference: "fixture-run", statementIds: ["11111111-1111-4111-8111-111111111111"] } })).status(), 403);
    const checker=await open(browser,"ops-checker",1280);
    await onboarding(maker,checker,cases[0].id,hotelId,newRiderId);
    const rider=await request(maker,"POST","/api/delivery/login",200,{phone:"9000000222",password:secret},{});
    await request(maker,"PATCH","/api/delivery/status",200,{status:"available"},{Authorization:"Bearer "+(rider.accessToken??rider.token)});
    await hotelDelivery(maker,checker,hotelId);
    await financeWorkflows(maker,checker);
    await checker.page.goto(origin+"/admin/business-finance?view=history");
    await checker.page.locator("article").getByText("paid",{exact:true}).first().waitFor();
    assert.ok(await checker.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"Finance table must scroll inside its panel");
    await capture(checker.page,"admin-payment-history-1280");
    console.log("PASS Chromium and real HTTP: seven Operations and eleven Finance views, inactive draft creation and resume, duplicate request, independent synthetic review, and offline-to-available Rider");
  } finally { await browser.close(); }
}
module.exports = { hotelDelivery };
if (require.main === module) check().catch(error => { console.error(error); process.exitCode = 1; });
