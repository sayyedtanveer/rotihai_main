const assert=require("node:assert/strict");
const fs=require("node:fs");
const http=require("node:http");
const path=require("node:path");
const {chromium}=require(process.env.ROTIHAI_OPS_PLAYWRIGHT_MODULE||"../../rotihai-user/node_modules/@playwright/test");

const root=path.resolve(process.env.ROTIHAI_WEB_TEST_BUILD||"");
assert.ok(process.env.ROTIHAI_WEB_TEST_BUILD&&fs.existsSync(path.join(root,"index.html")),"Supply the isolated web build.");
const types={".js":"application/javascript",".css":"text/css",".html":"text/html",".png":"image/png"};
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,"http://127.0.0.1").pathname;
  const file=path.resolve(root,"."+url);
  if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();
  const target=fs.existsSync(file)&&fs.statSync(file).isFile()?file:path.join(root,"index.html");
  res.setHeader("Content-Type",types[path.extname(target)]||"application/octet-stream");
  fs.createReadStream(target).pipe(res);
});

(async()=>{
  await new Promise((resolve,reject)=>server.listen(0,"127.0.0.1",resolve).once("error",reject));
  const origin="http://127.0.0.1:"+server.address().port;
  const browser=await chromium.launch({channel:"chrome",headless:true});
  try{
    const context=await browser.newContext({viewport:{width:390,height:900},serviceWorkers:"block"});
    const page=await context.newPage();
    await page.addInitScript(()=>{
      localStorage.setItem("adminUser",JSON.stringify({role:"manager",username:"Fixture manager"}));
      localStorage.setItem("adminToken",btoa("{}")+"."+btoa(JSON.stringify({adminId:"test-admin"}))+".fixture");
    });
    let ready=false,attempts=0,payoutAttempts=0;
    const seen=new Set(),caseId="11111111-1111-4111-8111-111111111111";
    await page.routeWebSocket(/.*/,socket=>socket.close());
    await page.route("**/*",async route=>{
      const request=route.request(),url=new URL(request.url()),name=url.pathname;
      if(url.origin!==origin)return route.abort();
      if(!name.startsWith("/api/"))return route.continue();
      if(name==="/api/admin/auth/session")return route.fulfill({json:{id:"test-admin",role:"manager",username:"Fixture manager"}});
      if(name==="/api/partner/orders")return route.fulfill({json:["approved-hotel","unsigned-hotel"].map(id=>({
        id, status:"confirmed", paymentStatus:"confirmed", hybridDeliveryVersion:1, createdAt:new Date().toISOString(),
        items:[{id:"fixture-food",name:"Fixture roti",quantity:1}],
      }))});
      if(name.endsWith("/hybrid-delivery") && name.startsWith("/api/partner/orders/")) {
        const signed=name.includes("approved-hotel");
        return route.fulfill({json:{expectedRevision:1,route:"pending",prepared:false,serverNow:new Date().toISOString(),
          deliveryBlocker:signed?null:"Current Hotel delivery agreement requires acceptance.",
          hotelSubtotalPaise:18000,hotelMinimumPaise:20000,hotelMinimumMet:false,hotelCompensationPaise:signed?2500:null,
          options:{hotel:signed,platformFallback:signed},allowedActions:signed?{acceptHotel:true,acceptPlatform:true}:{acceptFood:true}}});
      }
      if(["/api/categories","/api/delivery-slots","/api/partner/products","/api/partner/subscriptions","/api/partner/notifications/pending"].includes(name)) {
        return route.fulfill({json:[]});
      }
      const operations="/api/admin/business-operations";
      if(name===operations+"/status")return route.fulfill({json:{queue:ready,readiness:ready,draftWrites:ready,reviewWrites:ready,financeWrites:ready,invoiceIssue:false}});
      if(name==="/api/admin/business-finance/settlements")return route.fulfill({json:{rows:[]}});
      if(name==="/api/admin/business-finance/invoices")return route.fulfill({json:{rows:[]}});
      if(name==="/api/admin/business-finance/payout-runs"){
        if(request.method()==="POST"){
          assert.deepEqual(request.postDataJSON(),{reference:"fixture-run-001",statementIds:[caseId]});
          payoutAttempts++;
          return route.fulfill({status:201,json:{id:"fixture-run"}});
        }
        return route.fulfill({json:{rows:payoutAttempts?[{id:"fixture-run",run_reference:"fixture-run-001",state:"payment_pending"}]:[]}});
      }
      if(name===operations+"/dashboard")return route.fulfill({json:ready?{partnerpending:7}:{}});
      if(name===operations+"/agreements")return route.fulfill({json:{agreements:[{id:"agreement-1",kind:"partner",version:4,
        effective_from:"2026-12-01T00:00:00Z",acceptances:6,policy_reference:"fixture"}]}});
      if(name==="/api/admin/chefs"||name==="/api/admin/delivery-personnel")return route.fulfill({json:[
        {id:"inactive-subject",name:"Fixture inactive record",isActive:false}]});
      if(name===operations+"/onboarding"&&request.method()==="POST"){
        attempts++;assert.deepEqual(request.postDataJSON(),{kind:"rider",subjectId:"inactive-subject",mode:"bicycle"});
        return route.fulfill({status:201,json:{case:{id:caseId}}});
      }
      if(name===operations+"/onboarding"){
        seen.add(url.searchParams.get("tab")+":"+url.searchParams.get("kind"));
        return route.fulfill({json:{cases:[{id:caseId,rider_id:"inactive-subject",state:"draft",requirements:["agreement"],revision:1,subject_name:"Fixture inactive record"}]}});
      }
      if(name===operations+"/onboarding/"+caseId)return route.fulfill({json:{case:{id:caseId,state:"draft",revision:1,requirements:["agreement"]},history:[],availableActions:["submit"]}});
      if(name.endsWith("/readiness"))return route.fulfill({json:{state:"draft",approvalState:"pending",ready:false,steps:[],
        agreement:{version:4},acceptedAt:null,timeline:[]}});
      if(name.includes("/drafts/"))return route.fulfill({json:{revision:0}});
      return route.fulfill({status:404,json:{}});
    });
    const financeOnly=process.argv.includes("--finance-only");
    if(!financeOnly){
    await page.goto(origin+"/admin/onboarding-drafts");
    await page.getByRole("heading",{name:"Overview",exact:true}).waitFor();
    await page.getByText(/Apply the reviewed Business Operations schema/).waitFor();
    assert.equal(await page.getByRole("button",{name:"Create draft"}).count(),0);
    ready=true;
    await page.reload();
    await page.getByText("Pending Partner applications",{exact:true}).waitFor();
    await page.getByText("7",{exact:true}).waitFor();
    const nav=page.getByRole("navigation",{name:"Business Operations",exact:true});
    await nav.getByRole("link",{name:"Rider Applications",exact:true}).click();
    await page.getByRole("heading",{name:"Rider Applications",exact:true}).waitFor();
    await page.getByLabel("Inactive record").selectOption("inactive-subject");
    await page.getByRole("button",{name:"Create draft"}).click();
    await page.getByRole("heading",{name:"Readiness Passport",exact:true}).waitFor();
    await page.getByText(/Current agreement version 4/).waitFor();
    await nav.getByRole("link",{name:"Compliance Review",exact:true}).click();
    await page.getByRole("heading",{name:"Compliance Review",exact:true}).waitFor();
    await page.getByRole("button",{name:"Open",exact:true}).waitFor();
    await nav.getByRole("link",{name:"Agreements",exact:true}).click();
    await page.getByText("6 accepted",{exact:true}).waitFor();
    await nav.getByRole("link",{name:"Partner Readiness",exact:true}).click();
    await page.getByRole("button",{name:"Open",exact:true}).waitFor();
    await nav.getByRole("link",{name:"Rider Readiness",exact:true}).click();
    await page.getByRole("button",{name:"Open",exact:true}).waitFor();
    assert.deepEqual([...seen].filter(value=>value.startsWith("readiness")).sort(),["readiness:partner","readiness:rider"]);
    assert.ok(seen.has("pending:rider")&&seen.has("compliance:null"));
    assert.equal(attempts,1);
    }else ready=true;
    page.on("pageerror",e=>console.log(e.stack));
    await page.goto(origin+"/admin/business-finance?view=commission");
    const finance=page.getByRole("navigation",{name:"Finance",exact:true});
    await page.getByRole("heading",{name:"Partner Commission Invoices",exact:true}).waitFor();
    page.setDefaultTimeout(7000);
    await page.locator("summary").filter({hasText:"Issue document"}).click().catch(async err=>{console.log((await page.locator("body").innerText()).slice(-850));throw err});
    await page.getByText("Invoice issuance is disabled.",{exact:true}).waitFor();
    assert.equal(await page.getByRole("button",{name:"Preview",exact:true}).isEnabled(),false);
    await finance.getByRole("link",{name:"Payout Runs",exact:true}).click();
    await page.getByRole("heading",{name:"Payout Runs",exact:true}).waitFor();
    await page.locator("summary").filter({hasText:"Create payout run"}).click();
    await page.getByLabel("Run reference").fill("fixture-run-001");
    await page.getByLabel("Statement IDs").fill(caseId);
    await page.getByRole("button",{name:"Preview",exact:true}).click();
    await page.getByRole("button",{name:"Create payout run",exact:true}).click();
    await page.getByRole("heading",{name:"fixture-run-001",exact:true}).waitFor();
    assert.equal(payoutAttempts,1);
    console.log("PASS Finance at 390px: disabled commission issuance and payout run form with API refresh.");
    if(financeOnly)return;
    console.log("PASS Admin operations at 390px with intercepted API: missing schema, Operations navigation, counters and inactive Rider creation.");
    await page.addInitScript(() => {
      localStorage.setItem("partnerToken",btoa("{}")+"."+btoa(JSON.stringify({partnerId:"fixture-partner",chefId:"fixture-hotel"}))+".fixture");
    });
    await page.goto(origin+"/partner/dashboard");
    const signed=page.getByTestId("card-order-approved-hotel").getByRole("region",{name:"Managed delivery"});
    const unsigned=page.getByTestId("card-order-unsigned-hotel").getByRole("region",{name:"Managed delivery"});
    assert.equal(await signed.getByRole("button",{name:"Accept food and self-deliver",exact:true}).isEnabled(),true);
    assert.equal(await signed.getByRole("button",{name:"Accept food and request RotiHai rider",exact:true}).isEnabled(),true);
    await unsigned.getByText("Current Hotel delivery agreement requires acceptance.").waitFor();
    assert.equal(await unsigned.getByRole("button",{name:"Accept food and self-deliver",exact:true}).count(),0);
    console.log("PASS Partner order choices at 390px with intercepted API: both approved routes render and unsigned Hotel self-delivery is withheld.");
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
