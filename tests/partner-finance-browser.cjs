// Isolated component smoke. No database, network, deployed credentials or writes.
const {chromium}=require(process.env.ROTIHAI_OPS_PLAYWRIGHT_MODULE||"../../rotihai-user/node_modules/@playwright/test");
const assert=require("node:assert/strict");
const esbuild=require("esbuild");
(async()=>{
 const fixture=await esbuild.build({
   stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
    import {createRoot} from "react-dom/client";
    import {QueryClientProvider,QueryClient} from "@tanstack/react-query";
    import {PartnerFinanceOverview} from "./client/src/components/admin/PartnerFinanceOverview";
    import {GuidedTax} from "./client/src/components/admin/GuidedTax";
    import {FinanceForm} from "./client/src/components/admin/FinanceForm";
    import {Fields} from "./client/src/pages/onboarding/ApplicationFields";
    import {UploadGuide} from "./client/src/components/UploadGuide";
    import {stepData} from "./shared/onboardingFields";
    import {useState} from "react";
    function App(){
      const [value,set]=useState({});
      return <QueryClientProvider client={new QueryClient()}>
       <PartnerFinanceOverview/>
       <GuidedTax policies={[{scope:"checkout",template:"food",issuerRole:"operator",tcs:"not_applicable",partnerType:"HOME_CHEF",stateCode:"27",constitution:"sole",registration:"unregistered",policyId:"qa",policyName:"Approved sample",policyVersion:"1",rate:"5",category:"restaurant_service",inclusive:"no",classificationCode:"9999"}]} disabled={false} create={()=>{}} saved={()=>{}}/>
       <FinanceForm action="tax" disabled={false} execute approve onSave={()=>{}}/>
       <FinanceForm action="approveTax" seed={{id:"11111111-1111-4111-8111-111111111111",ruleTitle:"QA food v1"}} disabled={false} execute approve onSave={()=>{}}/>
       <UploadGuide section="tax_profile" rider={false} replace={false} gstProof={value.gstRegistered===true}/>
       <Fields schema={stepData.tax_profile.innerType()} value={value} update={set}/>
      </QueryClientProvider>
    }
    createRoot(document.getElementById("root")).render(<App/>)
   `},bundle:true,write:false,jsx:"automatic",plugins:[{name:"fixture",setup(build){
     build.onResolve({filter:/apiClient$/},()=>({path:"fixture",namespace:"mock"}));
     build.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:`
      const rows=[{chefId:"a",name:"QA Home",active:true,partnerType:"HOME_CHEF",status:"Verified",version:"v",constitution:"sole",registration:"unregistered",stateCode:"27",charges:["food"]},
       {chefId:"b",name:"QA Restaurant",active:true,partnerType:"RESTAURANT",status:"Expired",charges:[]}];
      export default {post:async(url,body)=>{if(url.endsWith("/approve")){window.approval=body;return {data:{approvalReference:"GST-11111111-1111-4111-8111-111111111111"}}}window.testRule=body},get:async(url,options)=>({data:url.endsWith("/drafts/tax")?{revision:3,values:{template:"food",category:"restaurant_service",classificationCode:"996331",treatment:"taxable",rate:"5",jurisdiction:"cgst_sgst",itcRestricted:"yes"}}:url.endsWith("company-tax")?{revision:1,editable:true,profile:{entity:"qa-company",name:"Sample issuer",gstin:"27ABCDE1234F1Z5",address:"Test address",fssai:"12345678901234"}}:url==="/api/products"?[{id:"item",name:"Meal",chefId:"a"}]:url.endsWith("partner-overview")?{
       day:"2026-01-01",rows:rows.filter(r=>!options?.params?.partner||r.chefId===options.params.partner),invoices:{issued:2,pending:1,adjustments:0},
       exceptions:[],statements:[],transactions:[]}:{revision:0}})}
     `}));
   }}]});
 const browser=await chromium.launch({channel:"chrome",headless:true});
 try{
   const page=await browser.newPage({viewport:{width:390,height:844}});
   page.setDefaultTimeout(4000);
   await page.route("**/*",route=>route.abort());
   page.on("pageerror",e=>console.error(e.message));
   await page.setContent('<div id="root"></div>');
   await page.addScriptTag({content:fixture.outputFiles[0].text});
   await page.getByText("QA Home").last().waitFor();
   assert.equal(await page.locator("tbody tr").count(),2);
   assert.match(await page.getByText("Preview bill").getAttribute("href"),/partner=a/);
   await page.getByLabel("Profile status").selectOption("Expired");
   assert.equal(await page.locator("tbody tr").count(),1);
   await page.getByLabel(/QA Home · Verified/).check();
   await page.getByLabel(/3. Approved policy/).selectOption("qa");
   await page.getByLabel(/Reviewed delivery/).fill("400070");
   await page.getByLabel(/Reporting category from/).fill("QA");
   await page.getByText("Select all 1 items").click();
   await page.getByText("Preview requests").click();
   await page.getByText("Submit for approval").click();
   await page.getByText(/1 submitted for independent/).waitFor();
   const result=await page.evaluate(()=>window.testRule);
   assert.deepEqual(result.facts.checkout.productIds,["item"]);
   assert.equal(result.facts.binding.profileVersion,"v");
   assert.equal(result.facts.rateBps,500);

   const evidence=page.getByRole("button",{name:"View or edit evidence"});
   await evidence.waitFor();
   assert.equal(await page.locator("#tax-reference").isVisible(),false);
   await evidence.click();
   assert.match(await page.locator("#tax-legalBasis").inputValue(),/996331/);
   await page.locator("#tax-rate").fill("12");
   await page.getByText("Resume saved details").click();
   await evidence.waitFor();
   assert.match(await page.locator("#tax-reference").inputValue(),/20\/2019/);
   await page.locator("#tax-template").selectOption("delivery");
   assert.equal(await page.locator("#tax-category").inputValue(),"delivery_service");
   await page.locator("#tax-template").selectOption("food");
   await page.locator("#tax-category").selectOption("restaurant_service");
   assert.equal(await page.locator("#tax-classificationCode").inputValue(),"996331");
   await page.getByLabel("I checked 996331 for this supply").check();
   await page.locator("#tax-category").selectOption("packaged_goods");
   assert.equal(await page.locator("#tax-classificationCode").inputValue(),"");
   await page.locator("#tax-category").selectOption("restaurant_service");
   assert.equal(await page.getByLabel("I checked 996331 for this supply").isChecked(),false);
   await page.locator("#tax-scope").selectOption("global");
   await page.locator("#tax-partnerType").selectOption("HOME_CHEF");
   await page.locator("#tax-jurisdiction").selectOption("cgst_sgst");
   await page.locator("#tax-treatment").selectOption("taxable");
   await page.locator("#tax-rate").fill("5");
   await page.locator("#tax-itcRestricted").selectOption("yes");
   assert.equal(await page.locator("#tax-sourceDate").inputValue(),"2019-10-01");
   assert.match(await page.locator("#tax-reference").inputValue(),/20\/2019/);
   await page.locator("#tax-rate").fill("12");
   assert.equal(await page.locator("#tax-reference").inputValue(),"");
   await page.getByLabel("Choose Issuer reference",{exact:true}).selectOption("company");
   assert.equal(await page.locator("#tax-name").inputValue(),"Sample issuer");
   assert.equal(await page.locator("#tax-gstin").inputValue(),"27ABCDE1234F1Z5");
   assert.equal(await page.locator("#tax-liablePartyId").inputValue(),"");
   assert.equal(await page.locator("#tax-inclusive").inputValue(),"no");
   await page.locator("#tax-issuerRole").selectOption("platform");
   await page.locator("#tax-section95").selectOption("yes");
   assert.equal(await page.locator("#tax-issuerRole").inputValue(),"operator");
   assert.equal(await page.locator("#tax-liablePartyId").inputValue(),await page.locator("#tax-issuerId").inputValue());
   await page.locator("#tax-stateCode").selectOption("27");
   await page.getByLabel("Choose legal structure").selectOption("Individual");
   assert.equal(await page.locator("#tax-chefId").count(),0);
   assert.equal(await page.getByLabel(/GST registration type/).count(),0);
   await page.getByLabel(/Business state or UT code/).selectOption("27");
   await page.getByLabel(/Registered for GST/).selectOption("false");
   assert.equal(await page.getByLabel(/GST registration type/).count(),0);
   await page.getByLabel(/Registered for GST/).selectOption("true");
   await page.getByLabel(/GST registration type/).selectOption("regular");
   await page.getByText(/Upload the GST registration certificate/).waitFor();
   await page.getByLabel(/^GSTIN/).last().fill("27abcde1234f1z5");
   assert.equal(await page.getByLabel(/^GSTIN/).last().inputValue(),"27ABCDE1234F1Z5");
   await page.getByLabel(/Registered for GST/).selectOption("false");
   assert.equal(await page.getByText(/Upload the GST registration certificate/).count(),0);
   await page.getByLabel(/Registered for GST/).selectOption("true");
   assert.equal(await page.getByLabel(/^GSTIN/).last().inputValue(),"");
   const approval=page.locator("form").filter({hasText:"Approval reference generated automatically"});
   await approval.getByRole("button",{name:"Preview",exact:true}).click();
   await approval.getByRole("button",{name:"Approve GST rule",exact:true}).click();
   await page.getByText(/Approved · GST-11111111/).waitFor();
   assert.deepEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(window.approval))),{});
   console.log("PASS Partner overview, filtering, preview scope, global template and registration controls");
 }finally{await browser.close()}
})().catch(error=>{console.error(error.message);process.exitCode=1});
