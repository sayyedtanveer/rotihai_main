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
    import {FinanceForm} from "./client/src/components/admin/FinanceForm";
    import {Fields} from "./client/src/pages/onboarding/ApplicationFields";
    import {UploadGuide} from "./client/src/components/UploadGuide";
    import {stepData} from "./shared/onboardingFields";
    import {useState} from "react";
    function App(){
      const [value,set]=useState({});
      return <QueryClientProvider client={new QueryClient()}>
       <PartnerFinanceOverview/>
       <FinanceForm action="tax" disabled={false} execute approve onSave={()=>{}}/>
       <UploadGuide section="tax_profile" rider={false} replace={false} gstProof={value.gstRegistered===true}/>
       <Fields schema={stepData.tax_profile.innerType()} value={value} update={set}/>
      </QueryClientProvider>
    }
    createRoot(document.getElementById("root")).render(<App/>)
   `},bundle:true,write:false,jsx:"automatic",plugins:[{name:"fixture",setup(build){
     build.onResolve({filter:/apiClient$/},()=>({path:"fixture",namespace:"mock"}));
     build.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:`
      const rows=[{chefId:"a",name:"QA Home",active:true,partnerType:"HOME_CHEF",status:"Verified",charges:["food"]},
       {chefId:"b",name:"QA Restaurant",active:true,partnerType:"RESTAURANT",status:"Expired",charges:[]}];
      export default {get:async(url,options)=>({data:url.endsWith("partner-overview")?{
       rows:rows.filter(r=>!options.params.partner||r.chefId===options.params.partner),invoices:{issued:2,pending:1,adjustments:0},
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
   await page.getByText("Prepare GST rule",{exact:true}).first().click();
   await page.locator("#tax-template").selectOption("food");
   await page.locator("#tax-category").selectOption("restaurant_service");
   await page.locator("#tax-scope").selectOption("global");
   await page.locator("#tax-partnerType").selectOption("HOME_CHEF");
   assert.equal(await page.locator("#tax-chefId").count(),0);
   assert.equal(await page.getByLabel(/GST registration type/).count(),0);
   await page.getByLabel(/Business state or UT code/).fill("27");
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
   console.log("PASS Partner overview, filtering, preview scope, global template and registration controls");
 }finally{await browser.close()}
})().catch(error=>{console.error(error.message);process.exitCode=1});
