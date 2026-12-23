const assert=require("node:assert/strict");
const { randomUUID, createHmac }=require("node:crypto");
const { mkdir, readFile, writeFile }=require("node:fs/promises");
const path=require("node:path");
const { Client }=require("pg");
const { chromium }=require(process.env.ROTIHAI_OPS_PLAYWRIGHT_MODULE || "../../rotihai-user/node_modules/@playwright/test");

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
async function main(){
  const db=new Client({connectionString:database.href});
  await db.connect();
  const folder=process.env.ROTIHAI_WEB_TEST_SCREENSHOTS;
  const recordEvidence=async evidence=>{
    if (!folder) return;
    await mkdir(folder,{recursive:true});
    await writeFile(path.join(folder,"checkout-gst-qa-arithmetic.json"),JSON.stringify(evidence,null,2)+"\n");
  };
  let browser;
  try {
    const maker=await admin("ops-super"),checker=await admin("ops-checker"),viewer=await admin("ops-viewer");
    await db.query("INSERT INTO delivery_areas(id,name,pincodes,is_active,latitude,longitude) VALUES ('gst-area','GST fixture area',ARRAY['400070'],true,19.01,73)");
    await db.query("INSERT INTO chefs(id,name,description,image,rating,review_count,category_id,chef_type,address,address_area,address_city,latitude,longitude,service_pincodes,is_active,onboarding_required) VALUES ('gst-kitchen','GST fixture kitchen','GST test menu','','4.9',0,'fixture-category','home','Fixture pickup','Area','Mumbai',19,73,ARRAY['400070'],true,false)");
    await db.query("INSERT INTO products(id,name,description,price,chef_id,category_id) VALUES ('gst-food','Fixture rotis','Synthetic restaurant supply',100,'gst-kitchen','fixture-category'),('gst-pack','Fixture packaged item','Synthetic separate goods',50,'gst-kitchen','fixture-category')");
    await db.query("INSERT INTO users(id,name,phone,password_hash,address_building,address_street,address_area,address_city,address_pincode,location_confirmed,latitude,longitude) VALUES ('pricing-customer','Fixture Customer',$1,'fixture-only','1','Fixture Street','Area','Mumbai','400070',true,19.01,73)",[phone]);
    let customer=process.env.ROTIHAI_PRICING_BROWSER_CUSTOMER_TOKEN;
    if (process.env.ROTIHAI_GST_FIXTURE_USB==="true") {
      const {challengeId}=await call("POST","/api/user/otp/send",200,{phone});
      const signedIn=await call("POST","/api/user/otp/verify",200,{phone,challengeId,code:process.env.ROTIHAI_OPS_SHARED_TEST_CODE});
      customer=signedIn.accessToken;
    }
    assert.ok(customer);
    await call("POST","/api/admin/delivery-settings",201,{name:"GST fixture delivery",minDistance:0,maxDistance:99,price:20,pincode:"400070"},maker);
    await db.query("INSERT INTO payment_settings(id,merchant_phone,merchant_name,enable_road_distance_multiplier,platform_fee_enabled) VALUES ('gst-payment','0000000000','Fixture Merchant',false,false)");
    await db.query("UPDATE payment_settings SET platform_fee_enabled=false,enable_road_distance_multiplier=false");
    const day=isoDay.format(new Date());
    const spec=(charge,category,productIds,rateBps,inclusive, code)=>({supplyKey:"fixture-"+charge+"-"+category,version:1,from:day,
      facts:{category,legalBasis:"QA fixture only; never an operational tax instruction",classificationCode:code,supplierId:"gst-kitchen",
        issuerId:"gst-kitchen",liablePartyId:"gst-kitchen",issuer:{name:"Fixture issuer",address:"Synthetic fixture address",gstin:fixtureIssuer,
          ...(category==="restaurant_service"?{fssai:"11111111111111"}:{})},rateBps,inclusive,section95:false,itcRestricted:true,irnRequired:false,
        discountTreatment:"reduce_taxable_value",checkout:{charge,chefId:"gst-kitchen",productIds,pincodes:["400070"],placeOfSupply:"27",jurisdiction:"cgst_sgst",
          treatment:"taxable",sourceUrl:"https://egazette.gov.in/WriteReadData/2026/277456.pdf",sourceEffectiveDate:day,reportingCategory:"Synthetic fixture"}}});
    const legacy=await call("POST","/api/checkout/quote",200,quoteInput,customer);
    assert.equal(legacy.tax,undefined);
    assert.equal(legacy.bill.payablePaise,17000);
    const food=spec("food","restaurant_service",["gst-food"],500,false,"9963");
    await call("POST",finance+"/tax-rules",403,food,viewer);
    for(const rule of [food,spec("food","packaged_goods",["gst-pack"],500,true,"1905"),spec("delivery","delivery_service",[],500,false,"9968")]){
      const {id}=await call("POST",finance+"/tax-rules",201,rule,maker);
      await call("POST",finance+"/tax-rules/"+id+"/approve",403,{reference:"Fixture only"},maker);
      await call("POST",finance+"/tax-rules/"+id+"/approve",200,{reference:"Fixture only"},checker);
      if(rule===food) await call("POST","/api/checkout/quote",409,quoteInput,customer);
    }
    const quote=await call("POST","/api/checkout/quote",200,quoteInput,customer);
    assert.equal(quote.tax.lines.length,3);
    assert.equal(quote.tax.includedPaise,238);
    assert.equal(quote.tax.additionalPaise,600);
    assert.equal(quote.bill.payablePaise,17600);
    const preview=await call("POST",finance+"/checkout-preview",200,quoteInput,maker);
    assert.deepEqual(preview.bill,quote.bill);
    assert.deepEqual(preview.tax,quote.tax);
    const evidence={environment:"Isolated local QA",scenario:"Two food items, delivery and mixed GST",
      quote:{bill:quote.bill,supplyDay:quote.tax.supplyDay,includedPaise:quote.tax.includedPaise,
        additionalPaise:quote.tax.additionalPaise,totalGstPaise:quote.tax.gstPaise,
        supplies:quote.tax.lines.map(line=>({charge:line.charge,ruleVersion:line.ruleVersion,inclusive:line.inclusive,
          grossPaise:line.grossPaise,taxablePaise:line.taxablePaise,gstPaise:line.gstPaise,totalPaise:line.totalPaise}))}};
    await recordEvidence(evidence);
    console.log("PASS approved-rule selection, missing-rule denial, mixed inclusive/exclusive GST, Admin preview and Finance maker-checker");
    browser=await chromium.launch({channel:"chrome",headless:true});
    const financePage=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
    await financePage.route("**/*",r=>r.request().url().startsWith(origin+"/")?r.continue():r.abort());
    await financePage.addInitScript(token=>{localStorage.setItem("adminToken",token);localStorage.setItem("adminUser",JSON.stringify({id:"ops-super",role:"super_admin",username:"ops-super"}))},maker);
    await financePage.goto(origin+"/admin/business-finance?view=tax");
    const panel=financePage.getByRole("dialog");
    async function exceptionForm(){
      await financePage.getByText("Partner-specific exceptions",{exact:true}).click({timeout:15000});
      await financePage.getByRole("button",{name:"Prepare an exception"}).click();
    }
    await exceptionForm();
    const btn=name=>panel.getByRole("button",{name,exact:true});
    const field=key=>panel.locator('[name="'+key+'"]');
    await btn("Preview").click();
    await panel.getByRole("alert").filter({hasText:/^Check .*highlighted fields before continuing\.$/}).waitFor();
    for(const template of ["food","packaging","delivery","adjustment","other","commission"]){
      await field("template").selectOption(template);
      await field("classificationCode").waitFor();
    }
    await field("supplyKey").fill("Training draft");
    await btn("Save draft").click();
    await panel.getByText(/Draft saved/).waitFor();
    await call("POST",finance+"/drafts/tax",409,{revision:0,values:{supplyKey:"stale"}},maker);
    await call("GET",finance+"/drafts/tax",403,undefined,viewer);
    await financePage.reload();
    await exceptionForm();
    await panel.getByText(/Saved draft · revision/).waitFor();
    await btn("Resume saved details").click();
    assert.equal(await field("supplyKey").inputValue(),"Training draft");
    const vals={supplyKey:"Training commission",version:"1",from:day,category:"commission",classificationCode:"9963",supplierId:"fixture",issuerId:"fixture",liablePartyId:"fixture",name:"Training issuer",gstin:fixtureIssuer,address:"Training address",placeOfSupply:"27",jurisdiction:"cgst_sgst",treatment:"taxable",rate:"5",inclusive:"no",section95:"no",itcRestricted:"yes",irnRequired:"no",discountTreatment:"reduce_taxable_value",reference:"Fixture only",sourceUrl:food.facts.checkout.sourceUrl,sourceDate:day,legalBasis:"Test decision only"};
    for(const [key,value] of Object.entries(vals)){
      if(await field(key).evaluate(x=>x.tagName)==="SELECT")await field(key).selectOption(value);
      else await field(key).fill(value);
    }
    const sampleFile={name:"training.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.4 synthetic UI fixture")};
    await field("attachment").setInputFiles(sampleFile);
    await btn("Replace PDF").waitFor();
    await btn("Preview").click();
    await btn("Edit details").click();
    await panel.getByText("training.pdf",{exact:true}).waitFor();
    await btn("Remove PDF").click();
    assert.equal(await field("rate").inputValue(),"5");
    await field("legalBasis").fill("Updated training decision");
    await btn("Preview").click();
    await btn("Submit for review").click();
    await panel.getByText(/Recorded · Prepare GST rule/).waitFor();
    await btn("Start another").waitFor();
    const training=(await call("GET",finance+"/tax-rules",200,undefined,maker)).rows.find(r=>r.supply_key==="Training commission");
    assert.equal(training.facts.legalBasis,"Updated training decision");
    const reviewPath=finance+"/tax-rules/"+training.id;
    const decision={decision:"reviewing",reason:"Testing review"};
    await call("POST",reviewPath+"/review",403,decision,maker);
    await call("POST",reviewPath+"/review",200,decision,checker);
    await call("POST",reviewPath+"/review",200,{decision:"rejected",reason:"Unverified source"},checker);
    await call("POST",reviewPath+"/approve",409,{reference:"Should fail"},checker);
    const second={...food,supplyKey:"new-fixture",version:2};
    await call("POST",finance+"/tax-rules",400,{...second,attachment:"invalid"},maker);
    const fresh=await call("POST",finance+"/tax-rules",201,second,maker);
    await call("POST",finance+"/tax-rules/"+fresh.id+"/cancel",200,{decision:"cancelled",reason:"Superseded proposal"},maker);
    await call("POST",finance+"/tax-rules/"+fresh.id+"/approve",409,{reference:"Denied"},checker);
    await call("POST",finance+"/tax-rules",400,{...food,until:day},maker);
    for(const section of ["gst-overview","bill-preview","official-updates","customer","commission","notes","invoice-errors","gst-errors","partner","rider","runs","reconciliation","history"]){
      await financePage.goto(origin+"/admin/business-finance?view="+section);
      await financePage.getByRole("navigation",{name:"Finance",exact:true}).waitFor();
      assert.equal(await financePage.getByText("Reviewed request",{exact:true}).count(),0);
    }
    await financePage.close();
    console.log("PASS Finance template selection, mandatory validation, private draft resume, conflict, preview, edit, maker separation and terminal rejection");
    const context=await browser.newContext({viewport:{width:390,height:900},serviceWorkers:"block"});
    await context.route("**/*", route=>route.request().url().startsWith(origin+"/")?route.continue():route.abort());
    await context.addInitScript(token=>localStorage.setItem("userToken",token),customer);
    const folder=process.env.ROTIHAI_WEB_TEST_SCREENSHOTS;
    const shopping=await context.newPage();
    await shopping.setViewportSize({width:1280,height:900});
    await shopping.addInitScript(()=>{
      const chefId="gst-kitchen",chefName="GST fixture kitchen",categoryId="fixture-category",categoryName="Fixture category";
      const items=[
        {id:"gst-food",name:"Fixture rotis",price:100},
        {id:"gst-pack",name:"Fixture packaged item",price:50},
      ].map(item=>({...item,image:null,quantity:1,chefId,chefName,categoryId}));
      const address={latitude:19.01,longitude:73,pincode:"400070",areaName:"GST fixture area",
        address:"1 Fixture Street, Area, Mumbai 400070",source:"user_profile",isInZone:true};
      localStorage.setItem("cart-storage",JSON.stringify({version:0,state:{carts:[{chefId,chefName,categoryId,categoryName,items}],
        userLatitude:address.latitude,userLongitude:address.longitude,isLocationExact:true}}));
      localStorage.setItem("lastValidatedDeliveryAddress",JSON.stringify(address));
      localStorage.setItem("userLatitude",String(address.latitude));
      localStorage.setItem("userLongitude",String(address.longitude));
    });
    await shopping.goto(origin+"/");
    const streetHint=shopping.getByTestId("button-street-refinement-skip");
    await streetHint.waitFor({state:"visible",timeout:5000}).catch(()=>{});
    if (await streetHint.isVisible()) await streetHint.click();
    await shopping.getByTestId("button-cart").click();
    const cartBill=shopping.getByTestId("cart-price-summary");
    const cartEstimate=cartBill.getByText("View estimate",{exact:true});
    const drawer=shopping.getByTestId("sidebar-cart");
    await drawer.getByText(/TEST MODE/).waitFor({timeout:10000});
    await cartEstimate.waitFor({timeout:20000});
    assert.match(await cartBill.innerText(),/Estimated delivery fee\s+₹20\.00/);
    assert.match(await cartBill.innerText(),/₹176\.00/);
    assert.equal(await cartBill.getByText("Additional GST",{exact:true}).isVisible(),false);
    if (folder) await shopping.screenshot({path:path.join(folder,"customer-web-compact-cart-after.png")});
    await cartEstimate.click();
    await cartBill.getByText("Additional GST",{exact:true}).waitFor();
    assert.match(await cartBill.innerText(),/₹6\.00/);
    assert.match(await cartBill.innerText(),/₹2\.38/);
    assert.doesNotMatch(await cartBill.innerText(),/To Pay|Fixture|HSN|SAC|rule ID/i);
    await drawer.getByRole("button",{name:/Add one Fixture rotis/i}).click();
    await drawer.getByTestId("text-quantity-gst-food").filter({hasText:/^2$/}).waitFor();
    await drawer.getByRole("button",{name:/Remove one Fixture rotis/i}).click();
    await drawer.getByTestId("text-quantity-gst-food").filter({hasText:/^1$/}).waitFor();
    await drawer.getByTestId("button-add-instruction-gst-food").click();
    await drawer.getByTestId("input-instruction-gst-food").fill("Less spicy");
    await drawer.getByTestId("button-save-instruction-gst-food").click();
    await drawer.getByText("Less spicy",{exact:true}).waitFor();
    await shopping.setViewportSize({width:360,height:640});
    assert.ok(await drawer.evaluate(element=>element.scrollWidth<=element.clientWidth));
    assert.ok(await drawer.getByTestId("button-checkout").evaluate(button=>button.getBoundingClientRect().bottom<=innerHeight));
    if (folder) await shopping.screenshot({path:path.join(folder,"customer-web-compact-cart-mobile.png")});
    console.log("PASS running Customer Web compact Cart, disclosure, quantity, instructions and responsive layout");
    await shopping.setViewportSize({width:1280,height:900});
    await drawer.getByRole("button",{name:"Continue to Checkout"}).click();
    const checkout=shopping.getByRole("dialog");
    const validate=checkout.getByRole("button",{name:/Validate Delivery Address/i});
    await validate.waitFor({state:"visible",timeout:5000}).catch(()=>{});
    if (await validate.isVisible()) await validate.click({timeout:12000});
    const confirmPin=checkout.getByRole("button",{name:"Yes, Deliver Here"});
    await confirmPin.waitFor({state:"visible",timeout:7000}).catch(()=>{});
    if (await confirmPin.isVisible() && await confirmPin.isEnabled()) await confirmPin.click();
    const checkoutBill=checkout.getByTestId("customer-bill-card");
    const checkoutTax=checkoutBill.locator("summary").filter({hasText:"GST & Other Charges"});
    await checkoutTax.waitFor({timeout:20000});
    assert.match(await checkoutBill.innerText(),/To Pay\s+₹176\.00/);
    assert.match(await checkoutTax.innerText(),/\+₹6\.00/);
    assert.equal(await checkoutBill.getByText("CGST (2.5%)",{exact:true}).isVisible(),false);
    if (folder) {
      await checkoutTax.scrollIntoViewIfNeeded();
      await shopping.screenshot({path:path.join(folder,"customer-web-gst-checkout.png")});
    }
    const includedFoodGst=checkoutBill.getByText("CGST (2.5%) (included in price)",{exact:true});
    assert.equal(await includedFoodGst.isVisible(),false);
    await checkoutTax.click();
    await checkoutBill.getByText("CGST (2.5%)",{exact:true}).waitFor();
    const expandedBill=await checkoutBill.innerText();
    for(const component of ["CGST","SGST"]){
      assert.ok(!expandedBill.includes(component+" (2.5%) (included in price)"));
      assert.ok(expandedBill.includes(component+" (2.5%)"));
    }
    assert.equal(expandedBill.split("₹1.19").length-1,0);
    assert.equal(expandedBill.split("₹3.00").length-1,2);
    assert.doesNotMatch(expandedBill,/Additional GST payable|Total GST accounted for/);
    assert.match(expandedBill,/To Pay\s+₹176\.00/);
    assert.doesNotMatch(expandedBill,/GST included in (?:item )?prices|Included GST is already part/);
    if (folder) await shopping.screenshot({path:path.join(folder,"customer-web-gst-checkout-expanded.png")});
    await checkoutTax.click();
    assert.equal(await includedFoodGst.isVisible(),false);
    console.log("PASS running Customer Web Checkout with the actual GST quote and payable total");

    const guest=await browser.newContext({viewport:{width:360,height:640},serviceWorkers:"block"});
    try {
      await guest.route("**/*",route=>route.request().url().startsWith(origin+"/")?route.continue():route.abort());
      await guest.addInitScript(()=>{
        const chefId="gst-kitchen",chefName="GST fixture kitchen",categoryId="fixture-category";
        const food={id:"gst-food",name:"Fixture rotis",price:100,quantity:1,image:null,chefId,chefName,categoryId};
        localStorage.setItem("cart-storage",JSON.stringify({version:0,state:{carts:[{chefId,chefName,categoryId,categoryName:"Fixture category",items:[food]}]}}));
        localStorage.setItem("lastValidatedDeliveryAddress",JSON.stringify({latitude:19.01,longitude:73,
          pincode:"400070",areaName:"GST fixture area",source:"pincode",isInZone:true}));
      });
      const guestPage=await guest.newPage();
      await guestPage.goto(origin+"/");
      const optionalSkip=guestPage.getByTestId("button-street-refinement-skip");
      await optionalSkip.waitFor({state:"visible",timeout:4000}).catch(()=>{});
      if(await optionalSkip.isVisible()) await optionalSkip.click();
      await guestPage.getByTestId("button-cart").click();
      const guestCart=guestPage.getByTestId("sidebar-cart");
      await guestCart.getByText("Food subtotal",{exact:true}).waitFor();
      assert.equal(await guestCart.getByText("Estimated total",{exact:true}).count(),0);
      assert.equal(await guestCart.getByText("View estimate",{exact:true}).count(),0);
      if(folder) await guestPage.screenshot({path:path.join(folder,"customer-web-compact-cart-no-address.png")});
      await guestCart.getByRole("button",{name:"Remove Fixture rotis",exact:true}).click();
      await guestCart.getByText("Your cart is empty",{exact:true}).waitFor();
      console.log("PASS Web one-product Cart without confirmed address, remove and empty state");
    } finally { await guest.close(); }

    const order=await call("POST","/api/orders",201,{...quoteInput,customerName:"Fixture Customer",phone,total:176,
      locationConfirmed:true,quoteId:quote.quoteId,paymentMethod:"online",orderType:"delivery",
      addressBuilding:"1 Fixture House",addressStreet:"Fixture Street",addressArea:"Area",addressCity:"Mumbai",
      categoryId:"fixture-category",categoryName:"Fixture category"},customer,{"Idempotency-Key":"gst-"+randomUUID()});
    assert.equal(Number(order.total),176);
    assert.deepEqual(order.billingSnapshot.tax,quote.tax);
    const listPath="/api/orders/"+order.id+"/business-invoices";
    const compactPath=listPath+"?view=compact";
    const waiting=await call("GET",compactPath,200,undefined,customer);
    assert.deepEqual(waiting.rows,[]);
    assert.equal(waiting.refundTotalPaise,0);
    const page=await context.newPage();
    await page.goto(origin+"/track/"+order.id);
    const documents=page.getByTestId("customer-bill-invoice");
    await documents.getByText("Invoice not yet available.",{exact:true}).waitFor();
    assert.equal(await documents.getByText("Refunded",{exact:false}).count(),0);
    assert.equal(await documents.getByRole("button",{name:/download/i}).count(),0);
    if(folder) await documents.screenshot({path:path.join(folder,"customer-web-invoice-not-issued.png")});
    const payment=await call("POST","/api/payments/gateway/orders/"+order.id+"/session",200,{},customer);
    assert.equal(payment.amountPaise,17600);
    async function mockWebhook(event) {
      const timestamp=String(Date.now());
      const body=JSON.stringify(event);
      const signature=createHmac("sha256",process.env.ROTIHAI_MOCK_WEBHOOK_SECRET).update(timestamp).update(body).digest("base64");
      return call("POST","/api/payments/gateway/webhook",200,event,undefined,{"x-webhook-timestamp":timestamp,"x-webhook-signature":signature});
    }
    const event={type:"PAYMENT_SUCCESS_WEBHOOK",event_time:new Date().toISOString(),data:{order:{order_id:payment.orderId,order_currency:"INR",order_amount:176},
      payment:{cf_payment_id:"gst-fixture-"+randomUUID(),payment_status:"SUCCESS",payment_currency:"INR",payment_amount:176,order_id:payment.orderId,payment_time:new Date().toISOString()}}};
    await Promise.all([mockWebhook(event),mockWebhook(event)]);
    const receiptCount=await db.query("SELECT count(*)::int AS count FROM payment_receipts WHERE order_id=$1",[order.id]);
    assert.equal(receiptCount.rows[0].count,1);
    const verified=await call("GET","/api/payments/verification-status/"+order.id,200,undefined,customer);
    assert.equal(verified.outcome,"confirmed");
    await recordEvidence({...evidence,savedOrderPayablePaise:order.billingSnapshot.bill.payablePaise,
      mockGatewayAmountPaise:payment.amountPaise,mockPaymentStatus:verified.outcome});
    await db.query("UPDATE orders SET status='delivered',delivered_at=$2::date + time '12:00' WHERE id=$1",
      [order.id,quote.tax.supplyDay]); // Fixture fulfilment marker aligned with the approved supply day.
    const issuance=await call("POST",finance+"/invoices",201,{orderId:order.id,supplyDay:day,placeOfSupply:"27",jurisdiction:"cgst_sgst"},maker);
    const invoiceId=issuance.id??issuance.documents?.[0]?.id??issuance.invoices?.[0]?.id;
    assert.ok(invoiceId,JSON.stringify(issuance));
    await call("POST",finance+"/invoices/"+invoiceId+"/issue",403,{series:"TEST"},maker);
    await call("POST",finance+"/invoices/"+invoiceId+"/issue",200,{series:"TEST"},checker);
    const invoices=await call("GET",listPath,200,undefined,customer);
    assert.equal(invoices.rows[0].totalPaise,17600);
    assert.equal(invoices.rows[0].gstPaise,838);
    const unrefunded=await call("GET",compactPath,200,undefined,customer);
    assert.equal(unrefunded.testMode,true);
    assert.equal(unrefunded.refundTotalPaise,0);
    assert.deepEqual(Object.keys(unrefunded.rows[0]).sort(),["id","issued_at","kind"]);
    await call("GET",listPath,404);
    await call("GET",compactPath,404,undefined,customer,{"X-Forwarded-For":"127.0.0.1"});
    await call("GET",listPath+"/"+invoiceId+"/pdf",404,undefined,customer,{"X-Forwarded-For":"127.0.0.1"});
    const file=await call("GET",listPath+"/"+invoiceId+"/pdf",200,undefined,customer);
    assert.equal(file.subarray(0,5).toString(),"%PDF-");
    console.log("PASS order snapshot, mock gateway amount, independently issued GST document, owner authorization and PDF");

    const refund={refundId:randomUUID(),amountPaise:1000};
    await call("POST","/api/payments/gateway/orders/"+order.id+"/refunds",200,refund,maker);
    await mockWebhook({type:"REFUND_STATUS_WEBHOOK",data:{refund:{refund_id:refund.refundId,
      order_id:payment.orderId,refund_currency:"INR",refund_amount:10,refund_status:"SUCCESS",cf_refund_id:"gst-fixture-refund"}}});
    const credit=await call("POST",finance+"/invoices/"+invoiceId+"/credit-note",201,{refundId:refund.refundId},maker);
    await call("POST",finance+"/invoices/"+credit.id+"/issue",200,{series:"TEST"},checker);
    const updated=await call("GET",listPath,200,undefined,customer);
    assert.ok(updated.refunds.some(row=>row.id===refund.refundId&&row.amountPaise===1000));
    assert.ok(updated.rows.some(row=>row.kind==="credit"&&row.refundId===refund.refundId&&row.totalPaise===1000));
    console.log("PASS mock partial refund, original invoice reconciliation and linked issued credit note");

    await page.reload();
    await page.getByTestId("customer-bill-card").locator("summary").getByText("GST & Other Charges",{exact:true}).waitFor({timeout:18000});
    await documents.getByRole("heading",{name:"Bill & Invoice"}).waitFor();
    await documents.getByRole("button",{name:"Download invoice",exact:true}).waitFor();
    await documents.getByRole("button",{name:"Download credit note",exact:true}).waitFor();
    assert.match(await documents.innerText(),/Refunded\s+₹10\.00/);
    assert.match(await documents.innerText(),/TEST MODE/);
    assert.doesNotMatch(await documents.innerText(),/GSTIN|Fixture issuer|Taxable|TEST\/26/);
    await page.getByTestId("badge-payment").filter({hasText:/Payment:\s*Confirmed/i}).waitFor({timeout:15000});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));

    if (folder) {
      await mkdir(folder,{recursive:true});
      await page.screenshot({path:path.join(folder,"customer-web-gst-order.png"),fullPage:true});
      await documents.screenshot({path:path.join(folder,"customer-web-bill-invoice.png")});
    }
    for (const name of ["Download invoice", "Download credit note"]) {
      const download=page.waitForEvent("download");
      await documents.getByRole("button",{name,exact:true}).click();
      assert.equal((await readFile(await (await download).path())).subarray(0,5).toString(),"%PDF-");
    }
    console.log("PASS Web Bill & Invoice: accurate empty state, compact actions, partial refund, scoped TEST MODE and both PDF downloads");

    const remaining={refundId:randomUUID(),amountPaise:16600};
    await call("POST","/api/payments/gateway/orders/"+order.id+"/refunds",200,remaining,maker);
    await mockWebhook({type:"REFUND_STATUS_WEBHOOK",data:{refund:{refund_id:remaining.refundId,
      order_id:payment.orderId,refund_currency:"INR",refund_amount:166,refund_status:"SUCCESS",cf_refund_id:"gst-fixture-refund-remaining"}}});
    const fullyRefunded=await call("GET",compactPath,200,undefined,customer);
    assert.equal(fullyRefunded.refundTotalPaise,17600);
    assert.equal(fullyRefunded.rows.filter(row=>row.kind==="credit").length,1);
    await page.reload();
    await documents.getByText("Refunded",{exact:false}).waitFor();
    assert.match(await documents.innerText(),/Refunded\s+₹176\.00/);
    assert.equal(await documents.getByRole("button",{name:"Download credit note",exact:true}).count(),1);
    if (folder) await documents.screenshot({path:path.join(folder,"customer-web-invoice-full-refund.png")});
    console.log("PASS full refund from confirmed ledger entries; further credit note action stays hidden until issued");
    const lastCredit=await call("POST",finance+"/invoices/"+invoiceId+"/credit-note",201,{refundId:remaining.refundId},maker);
    const exportLines=async()=> (await call("GET",finance+"/partner-overview?export=transactions&partner=gst-kitchen",200,undefined,maker)).lines;
    const creditTotal=lines=>lines.reduce((sum,l)=>sum+Number(l.creditTaxable)+Number(l.creditCgst)+Number(l.creditSgst)+Number(l.creditUtgst)+Number(l.creditIgst),0);
    assert.equal(creditTotal(await exportLines()),1000);
    await call("POST",finance+"/invoices/"+lastCredit.id+"/issue",200,{series:"TEST"},checker);
    const reconciled=await exportLines();
    assert.equal(creditTotal(reconciled),17600);
    for(const line of reconciled){
      assert.equal(line.creditTaxable,line.taxable);
      assert.equal(line.creditCgst,line.cgst);assert.equal(line.creditSgst,line.sgst);
    }
    assert.deepEqual((await db.query("SELECT billing_snapshot FROM orders WHERE id=$1",[order.id])).rows[0].billing_snapshot.tax,quote.tax);
    console.log("PASS issued partial and remaining credits reconcile to all original GST lines");
    // Reproduce the QA basket on loopback. Delivery and the pending Partner liability are fixtures.
    await db.query("UPDATE products SET price=12 WHERE id='gst-food'");
    await db.query("UPDATE delivery_settings SET price=30 WHERE name='GST fixture delivery'");
    const basket={...quoteInput,items:[{id:"gst-food",quantity:1}]};
    const priced=await call("POST","/api/checkout/quote",200,basket,customer);
    assert.deepEqual(priced.tax.lines.map(l=>l.gstPaise),[60,150]);
    assert.equal(priced.bill.payablePaise,4410);
    const sample=await call("POST","/api/orders",201,{...basket,customerName:"Fixture Customer",phone,total:44.1,
      locationConfirmed:true,quoteId:priced.quoteId,paymentMethod:"online",orderType:"delivery",
      addressBuilding:"1 Fixture House",addressStreet:"Fixture Street",addressArea:"Area",addressCity:"Mumbai",
      categoryId:"fixture-category",categoryName:"Fixture category"},customer,{"Idempotency-Key":"gst-"+randomUUID()});
    assert.deepEqual(sample.billingSnapshot.tax,priced.tax);
    const session=await call("POST","/api/payments/gateway/orders/"+sample.id+"/session",200,{},customer);
    assert.equal(session.amountPaise,4410);
    await mockWebhook({...event,data:{order:{...event.data.order,order_id:session.orderId,order_amount:44.1},
      payment:{...event.data.payment,order_id:session.orderId,payment_amount:44.1,cf_payment_id:"gst-"+randomUUID()}}});
    assert.equal((await call("GET","/api/payments/verification-status/"+sample.id,200,undefined,customer)).outcome,"confirmed");
    await db.query("UPDATE orders SET status='delivered',delivered_at=$2::date + time '12:00' WHERE id=$1",[sample.id,day]);
    const issued=await call("POST",finance+"/invoices",201,{orderId:sample.id,supplyDay:day,placeOfSupply:"27",jurisdiction:"cgst_sgst"},maker);
    const doc=issued.id??issued.documents?.[0]?.id??issued.invoices?.[0]?.id;
    await call("POST",finance+"/invoices/"+doc+"/issue",200,{series:"TEST"},checker);
    await db.query("INSERT INTO payout_transactions(id,order_id,chef_id,amount,status) VALUES ('sample-due',$1,'gst-kitchen',12,'pending')",[sample.id]);
    const settlements=finance+"/settlements",runs=finance+"/payout-runs";
    const to=new Date(Date.parse(day)+86400000).toISOString().slice(0,10);
    const input={kind:"partner",payeeId:"gst-kitchen",from:day,to,sources:[{id:"sample-due",kind:"legacy_payout"}]};
    const st=await call("POST",settlements,201,input,maker);
    assert.equal(st.totalPaise,1200);
    await call("POST",settlements,409,input,maker);
    const actions=settlements+"/"+st.id+"/actions";
    const approval={action:"approve",expectedRevision:1,reference:"Fixture settlement decision"};
    await call("POST",actions,403,approval,maker);
    await call("POST",actions,200,approval,checker);
    const run=await call("POST",runs,201,{reference:"sample-run",statementIds:[st.id]},maker);
    await call("POST",runs+"/"+run.id+"/approve",200,{reference:"Sample run approval"},checker);
    const payout="/api/admin/payouts/reconciliation",reference="bank:fixture-sample-entry",statementDigest="a".repeat(64);
    await call("POST",payout,201,{sourceId:"sample-due",scope:"legacy_payout",reference,amountPaise:1200,
      settledAt:new Date().toISOString(),statementDigest},maker);
    await call("POST",payout+"/approve",200,{reference,statementDigest,beneficiaryMatched:true},checker);
    await call("POST","/api/admin/payouts/mark-paid",200,{payoutId:"sample-due",transactionId:reference},maker);
    await call("POST",actions,200,{action:"reconcile_paid",expectedRevision:2,reference:"Sample reconciliation"},checker);
    assert.equal((await call("GET",runs,200,undefined,maker)).rows.find(r=>r.id===run.id).state,"paid");
    console.log("PASS synthetic 12 + 30 + 2.10 GST, payment, invoice and fixture liability reconciled");
  } finally { await browser?.close();await db.end(); }
}
main().catch(error=>{console.error(error);process.exitCode=1});
