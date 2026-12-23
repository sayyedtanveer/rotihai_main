// Offline screenshots of actual Finance content. Only the authenticated shell and data are fixtures.
const {chromium}=require(process.env.ROTIHAI_OPS_PLAYWRIGHT_MODULE||'@playwright/test');
const {build}=require('esbuild'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const folder=process.env.GST_CAPTURE;
const before=process.argv.includes('--before');
const fixture=()=>{
 const rows=['Kira Kitchen','Asha Meals','Savi Rasoi','Coastal Kitchen'].map((name,i)=>({
   name,chefId:String(i),version:i===3?undefined:'verified',stateCode:'27',constitution:'Sole proprietorship',status:i===3?'Expired':'Verified',active:true,partnerType:i<2?'HOME_CHEF':'RESTAURANT',
   registration:'regular',charges:i===3?[]:['food','delivery'],coverage:{servicePins:['400070'],products:5,pins:2,legacy:false,
    issues:i===3?['Expired profile']:[],warnings:[],policies:i===3?[]:['Prepared food · v1','Delivery · v1'],delivery:true,platform:false}
 }));
 const profile={entity:'fixture',stateCode:'27',address:'Mumbai QA Office',name:'RotiHai QA',gstin:'27ABCDE1234F1Z5',fssai:'12345678901234'};
 const rules=['restaurant_service','delivery_service'].map((category,i)=>({
   id:'00000000-0000-4000-8000-00000000000'+i,supply_key:i?'Delivery':'Prepared food',version:1,
   approved_at:'2026-01-01',prepared_by:'a',approved_by:'b',valid_from:'2026-01-01',valid_until:'2098-01-01',category,rate_bps:i?1800:500,
   facts:{category,classificationCode:i?'9999':'996331',supplierId:i?'fixture':'verified-partner',legalBasis:'Synthetic test data',section95:false,irnRequired:false,itcRestricted:false,discountTreatment:'reduce_taxable_value',issuer:profile,issuerId:'fixture',liablePartyId:'fixture',policy:{partnerType:'both',registration:'regular',stateCode:'27',constitution:'Sole proprietorship',issuerRole:'operator',reporterId:'fixture',payeeId:'fixture',tcs:'not_applicable'},
    documentation:{template:i?'delivery':'food',treatment:'taxable',sourceDate:'2026-01-01',jurisdiction:'cgst_sgst',placeOfSupply:'27',reference:'QA only',sourceUrl:'https://cbic-gst.gov.in/qa'},rateBps:i?1800:500,inclusive:false,automatic:{match:i?'fee':'category',ids:i?[]:['meals'],pincodes:['400070'],provider:i?'company':'partner',allowedExceptions:[],document:'tax_invoice'}}}));
 rules.push({...rules[0],id:'00000000-0000-4000-8000-000000000002',supply_key:'Restaurant profile',facts:{...rules[0].facts,policy:{...rules[0].facts.policy,partnerType:'RESTAURANT',stateCode:'29'}}});
 rules.push({...rules[0],id:'00000000-0000-4000-8000-000000000003',supply_key:'Home Chef profile',facts:{...rules[0].facts,policy:{...rules[0].facts.policy,partnerType:'HOME_CHEF'}}});
 rules.push({...rules[0],id:"00000000-0000-4000-8000-000000000004",supply_key:"Previous kitchen",facts:{category:"restaurant_service",irnRequired:true,checkout:{chefId:"a"}}});
 if(location.search.includes('pending=1')){
   rules.push({...rules[1],id:'pending',approved_at:null,approved_by:null,version:2,prepared_by:'qa'});
   rules.push({...rules[1],id:'other',approved_at:null,approved_by:null,version:3,prepared_by:'other',reviews:[{decision:'reviewing'}]});
 }
 return {post:async(url,body)=>{window.reviewed={url,body};return {data:{}}},get:async url=>({data:url.endsWith('partner-overview')?{day:'2026-01-01',rows,exceptions:[],statements:[],transactions:[],invoices:{}}:url.endsWith('company-tax')?{profile,revision:1,editable:true}:url.endsWith('tax-rules')?{rows:rules}:url.endsWith('/status')?{financeWrites:true}:url.startsWith('/api/admin')?{revision:0}:[]})}
};
(async()=>{
 const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import Finance from './client/src/pages/admin/AdminBusinessFinance';
 createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><Finance/></QueryClientProvider>)`},
  bundle:true,write:false,jsx:'automatic',plugins:[{name:'isolated',setup(b){
   b.onResolve({filter:/\/(apiClient|AdminLayout|useAdminAuth)$/},a=>({path:a.path,namespace:'fixture'}));
   b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const AdminLayout=({children})=>children;export const useVerifiedAdminSession=()=>({data:{id:"qa",role:"super_admin"}});export default ('+fixture.toString()+')()'}));
   if(before)b.onLoad({filter:/client[\\/]src[\\/].*\.(ts|tsx)$/},a=>{
    const file=path.relative(process.cwd(),a.path).split(path.sep).join('/');
    if(!/Finance|financeTemplates/.test(file))return;
    return {contents:require('child_process').execFileSync('git',['show','HEAD:'+file],{encoding:'utf8'}),loader:path.extname(file).slice(1)}
   })
  }}]});
 const css=(await require('postcss')([require('tailwindcss')('./tailwind.config.ts')]).process(fs.readFileSync('client/src/index.css','utf8'),{from:'client/src/index.css'})).css;
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const page=await browser.newPage({viewport:{width:1360,height:1000}});
 page.setDefaultTimeout(5000);page.on('pageerror',e=>console.error(e.message));
 await page.route('**/*',route=>route.request().isNavigationRequest()?route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><div id="root"></div>'}):route.abort());
 async function snap(name){if(folder)await page.screenshot({path:path.join(folder,(before?'before-':'after-')+name+'.png'),fullPage:!["advanced","simple"].includes(name)})}
 for(const view of ['gst-overview','tax']){
 await page.goto('http://127.0.0.1/admin/business-finance?view='+view);
 await page.addStyleTag({content:css});await page.addScriptTag({content:bundle.outputFiles[0].text});
 await (view==='tax'?page.getByText('Company tax profile',{exact:true}):page.locator('tbody tr').first()).waitFor();
 await snap(view);
 if(folder&&view==="gst-overview"){
   if(!before)await page.getByText("View applied policies",{exact:true}).first().click();
   const area=page.locator("table").first();
   await area.screenshot({path:path.join(folder,(before?"before":"after")+"-readiness.png")});
 }
 }
 if(before){
 const form=page.locator('details').filter({has:page.locator('summary').filter({hasText:'Prepare GST rule'})}).first();
 await form.locator('summary').first().click();
 await form.locator('[name=template]').selectOption("food");
 await form.locator('[name=category]').selectOption("restaurant_service");
 await form.evaluate(el=>el.scrollIntoView({block:"start"}));await snap("simple");
 await form.locator('[name=classificationCode]').first().evaluate(el=>el.scrollIntoView({block:"start"}));await snap("advanced");
 }
 if(!before){
 const queue=await browser.newPage({viewport:{width:390,height:844}});
 queue.setDefaultTimeout(6000);
 await queue.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({contentType:'text/html',body:'<div id="root"></div>'}):r.abort());
 await queue.goto('http://127.0.0.1/admin/business-finance?view=tax&pending=1');
 await queue.addStyleTag({content:css});
 await queue.addScriptTag({content:bundle.outputFiles[0].text});
 await queue.getByText('Pending approvals · 2',{exact:true}).waitFor();
 await queue.getByRole('button',{name:'Manage Delivery'}).click();
 assert.equal(await queue.getByRole('dialog').count(),0);
 assert.equal(await queue.getByRole('button',{name:'New version',exact:true}).count(),0);
 await queue.getByLabel('Search recent records').fill('no-match');
 await queue.getByText('View approval actions',{exact:true}).click();
 await queue.waitForFunction(()=>document.activeElement.id==='gst-rule-other');
 assert.equal(await queue.locator('#gst-rule-other').getByText('Approve rule').isVisible(),true);
 assert.equal(await queue.locator('#gst-rule-pending').getByText('Approve rule').count(),0);
 assert.equal(await queue.evaluate(()=>window.reviewed),undefined);
 await queue.close();
 assert.equal(await page.locator('input[name=rate]:visible').count(),0);
 await page.getByRole('button',{name:'Manage Prepared food',exact:true}).click();
 assert.equal(await page.getByRole('dialog').count(),0);
 await page.getByRole("button",{name:"New version",exact:true}).first().waitFor();
 await page.getByRole('button',{name:'Add Partner group for Prepared food'}).click();
 const select=key=>page.locator('select[name="'+key+'"]');
 assert.equal(await select('assignment').inputValue(),'auto');
 assert.equal(await select('mapping').inputValue(),'category');
 await select('partnerType').selectOption('HOME_CHEF');
 assert.equal(await select('stateCode').inputValue(),'27');
 assert.equal(await select('registration').inputValue(),'regular');
 assert.equal(await page.locator('[name=rate]').inputValue(),'');
 assert.equal(await page.locator('[name=irnRequired]').inputValue(),'');
 assert.equal(await page.locator('#tax-partnerType-help').isVisible(),true);
 await snap('home-chef');
 await select('partnerType').selectOption('RESTAURANT');
 assert.equal(await select('stateCode').inputValue(),'29');
 await snap('restaurant');
 await select('assignment').selectOption('manual');
 assert.equal(await page.locator('[name=mapping]').count(),0);
 await select('assignment').selectOption('auto');
 assert.equal(await select('mapping').inputValue(),'category');
 await select('partnerType').selectOption('');
 assert.equal(await select('stateCode').inputValue(),'');
 await page.keyboard.press('Escape');
 assert.equal(await page.getByText("All scopes and versions (3)",{exact:true}).isVisible(),true);
 const nextVersion=page.getByRole('button',{name:'New version',exact:true}).first();
 page.once('dialog',d=>d.dismiss());
 await nextVersion.click();
 assert.equal(await page.getByRole('dialog').count(),0);
 page.once('dialog',d=>d.accept());
 await nextVersion.click();
 await page.locator('input[name=rate]').waitFor();
 await snap('simple');
 await page.getByText('Advanced Tax & Compliance',{exact:true}).click();
 await page.locator('[name=classificationCode]').first().waitFor();
 await page.getByText('Advanced Tax & Compliance',{exact:true}).evaluate(el=>el.scrollIntoView({block:'start'}));
 await snap('advanced');
 const previous=page.getByRole('checkbox',{name:/Previous kitchen/});
 assert.equal(await previous.count(),2);
 await previous.last().check();
 await page.getByLabel("I checked 996331 for this supply").check();
 await page.getByRole('button',{name:'Preview',exact:true}).click();
 await page.getByRole('button',{name:'Submit for review'}).click();
 const request=await page.evaluate(()=>window.reviewed);
 assert.equal(request.body.version,2);assert.deepEqual(request.body.facts.automatic.ids,['meals']);
 assert.equal(request.body.facts.supplierId,'verified-partner');
 assert.equal(request.body.facts.policy.partnerType,'both');
 assert.equal(request.body.facts.checkout,undefined);
 assert.deepEqual(request.body.facts.automatic.replaces,["00000000-0000-4000-8000-000000000004"]);
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Set up Partner commission',exact:true}).click();
 assert.equal(await select('scope').count(),0);
 assert.equal(await page.getByText('Invoice only. This does not change checkout.').isVisible(),true);
 assert.equal(await page.locator('[name=rate]').inputValue(),'18');
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Set up Platform fee',exact:true}).click();
 await page.getByRole('button',{name:'Preview',exact:true}).click();
 await page.locator('[name=issuerRole]:visible').waitFor();
 assert.equal(await page.locator('[name=rate]').inputValue(),'18');
 assert.equal(await page.locator('[name=issuerRole]').inputValue(),'platform');
 assert.equal(await page.locator('[name=pincodes]').inputValue(),'400070');
 assert.equal(await page.locator('[name=stateCode]').inputValue(),'27');
 assert.equal(await page.locator('[name=gstin]').inputValue(),'27ABCDE1234F1Z5');
 await select('stateCode').selectOption("29");
 assert.equal(await page.locator('[name=pincodes]').inputValue(),'');
 }
 console.log('PASS '+(before?'baseline':'simplified')+' workspace');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
