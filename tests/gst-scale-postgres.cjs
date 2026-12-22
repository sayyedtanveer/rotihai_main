// Isolated PostgreSQL only. Supply the local PostgreSQL bin directory as argv[2].
const assert=require("node:assert/strict");
const {randomBytes,randomUUID}=require("node:crypto");
const {sql}=require("drizzle-orm"),{PgDialect}=require("drizzle-orm/pg-core");
process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY=randomBytes(32).toString("base64");
process.env.ROTIHAI_TAX_RESOLUTION="enforce";
const js=require("esbuild").buildSync({stdin:{resolveDir:process.cwd(),contents:
 ["partnerFinance","businessGstRegistry","businessCheckoutTax","partnerTaxProfile","gstReadiness","onboardingPrivateData","gstResolution","businessInvoiceModel"].map(name=>'export * from "./server/'+name+'"').join(";")},
 bundle:true,supported:{"dynamic-import":false},platform:"node",write:false,format:"cjs",packages:"external",
 external:["./hostedQaPolicy","@shared/db","./adminAuth","./businessSwitchState","./financeWorkspace","./businessFinanceAccess","./billing"]}).outputFiles[0].text;
const m={exports:{}};
const modules={"@shared/db":{sql},"./businessSwitchState":{hybridForNewOrders:()=>false},"./adminAuth":{},"./financeWorkspace":{},"./businessFinanceAccess":{}};
new Function("module","exports","require",js)(m,m.exports,n=>modules[n]||require(n));
const {calculateCheckoutTax,coverageReport,sealEvidence}=m.exports;
const day="2026-06-01",now=new Date(day),pin="400070";
const issuer={name:"QA Operator",address:"QA test office",gstin:"27ABCDE1234F1Z5",fssai:"12345678901234"};
const company={...issuer,entity:"op",constitution:"sole",stateCode:"27"};
const sealed=sealEvidence(Buffer.from(JSON.stringify(company)),"company-tax:1");
const address={building:"QA",street:"QA",area:"QA",city:"QA",pincode:pin};
function profileSource(chefId,kind,approval="active"){
 const steps={},caseId=randomUUID();
 const data={legal_identity:{legalName:"QA Partner",constitution:"sole",authorizedName:"QA"},
  business_profile:{publicName:"Test",email:"example@example.com",language:"en",cuisines:[],signatureDishes:[],foodClassification:"veg"},
  tax_profile:chefId.startsWith("U")?{gstRegistered:false,stateCode:"27"}:{gstRegistered:true,stateCode:"27",registrationType:"regular",registeredFrom:"2026-01-01",gstin:"27ABCDE1234F1Z5"},
  confirmed_kitchen:{businessAddress:address,kitchenAddress:address,latitude:19,longitude:72,confirmed:true},
  fssai_standing:{kind:"registration",number:"12345678901234",officialReference:"QA",declaredStanding:"QA"}};
 for(const [key,value] of Object.entries(data))steps[key]={revision:1,outcome:"verified",proof:"clean",data:sealEvidence(Buffer.from(JSON.stringify(value)),"step:"+caseId+":"+key+":1")};
 return {chefId,name:chefId,kind,caseId,approval,active:approval==="active",steps};
}
function policy(category){
 const food=category==="restaurant_service"||category==="packaged_goods";
 return {id:randomUUID(),supply_key:category,version:1,valid_from:"2026-01-01",approval_reference:"QA only",
 facts:{category,legalBasis:"QA synthetic",classificationCode:"9999",rateBps:food?500:1800,inclusive:false,
 supplierId:food?"verified-partner":"op",issuerId:"op",liablePartyId:"op",issuer,section95:false,itcRestricted:true,irnRequired:false,discountTreatment:"reduce_taxable_value",
 policy:{partnerType:"both",constitution:"sole",registration:"regular",stateCode:"27",issuerRole:"operator",reporterId:"op",payeeId:"op",tcs:"not_applicable"},
 documentation:{template:food?"food":category==="delivery_service"?"delivery":"packaging",revision:1,sourceUrl:"https://cbic-gst.gov.in/qa",sourceDate:"2026-01-01",reference:"QA only",treatment:"taxable",placeOfSupply:"27",jurisdiction:"cgst_sgst"},
 automatic:{provider:food?"partner":"company",match:food?"category":"fee",ids:food?["meal"]:[],pincodes:[pin,"400071"],allowedExceptions:[],document:"tax_invoice"}}};
}
const rules=["restaurant_service","delivery_service","platform_service"].map(policy);
const dialect=new PgDialect();
const item={id:"new",name:"Meal",categoryId:"meal",quantity:1,lineTotalPaise:20000};
const input={chefId:"a",pincode:pin,items:[item],discount:0,deliveryFee:3000,platformFee:0,deliveryProvider:"company"};

const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs');
const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'rh-tax-'));
const dir=path.join(tmp,'data'),pw=path.join(tmp,'pass.txt'),password=randomBytes(32).toString('hex');
const port=53000+Math.floor(Math.random()*4000);
const pg=(exe,args)=>execFileSync(path.join(process.argv[2]||'C:/Program Files/PostgreSQL/17/bin',exe+(process.platform==="win32"?'.exe':'')),args,{stdio:'ignore',windowsHide:true});
(async()=>{
 fs.writeFileSync(pw,password+'\n',{flag:'wx'});
 try{pg('initdb',['-D',dir,'-U','rh_gst_fixture','--encoding=UTF8','--locale=C','-A','scram-sha-256','--pwfile='+pw])}finally{fs.unlinkSync(pw)}
 pg('pg_ctl',['-D',dir,'-l',path.join(tmp,'log'),'-o','-h 127.0.0.1 -p '+port,'-w','start']);
 const db=new (require('pg').Client)({user:'rh_gst_fixture',host:'127.0.0.1',port,database:'postgres',password,ssl:false});
 try{
  await db.connect();
  const check=await db.query("select current_user,host(inet_server_addr()) as ip,current_database() as db,inet_server_port() as port");
  assert.deepEqual(check.rows[0],{current_user:'rh_gst_fixture',ip:'127.0.0.1',db:'postgres',port});
  await db.query('BEGIN');
  await db.query(`
  CREATE TABLE business_company_tax_profiles(revision int,sealed jsonb);
  CREATE TABLE business_gst_rules(id uuid,supply_key text,version int,valid_from date,valid_until date,facts jsonb);
  CREATE TABLE business_gst_approvals(rule_id uuid,approval_reference text);
  CREATE TABLE chefs(id text,name text,chef_type text,is_active bool,service_pincodes text[]);
  CREATE TABLE business_onboarding_cases(id uuid,chef_id text,approval_state text,state text);
  CREATE TABLE business_onboarding_submissions(case_id uuid,requirement text,revision int,sealed_data jsonb);
  CREATE TABLE business_onboarding_reviews(case_id uuid,requirement text,revision int,outcome text);
  CREATE TABLE business_onboarding_evidence(case_id uuid,requirement text,revision int,state text);
  CREATE TABLE products(id text,chef_id text,category_id text,has_variants boolean,is_available boolean);
  CREATE TABLE product_variants(id text,product_id text,is_available bool,is_active bool);
  CREATE TABLE delivery_areas(pincodes text[],is_active bool);
  CREATE TABLE delivery_settings(pincode text,price int,is_active bool);
  CREATE TABLE payment_settings(platform_fee_enabled bool,platform_fee_below_100 int,platform_fee_below_200 int,platform_fee_above_200 int);
  INSERT INTO delivery_areas VALUES(ARRAY['400070','400071'],true);
  INSERT INTO delivery_settings VALUES(NULL,30,true);
  INSERT INTO payment_settings VALUES(true,5,5,0);
  CREATE TABLE orders(id text,chef_id text,billing_snapshot jsonb,payment_status text,created_at timestamptz);
  CREATE TABLE business_invoices(id uuid,original_id uuid,invoice_number text,snapshot jsonb,order_id text,issued_at timestamptz,kind text,created_at timestamptz);
  CREATE TABLE business_settlement_statements(id text,kind text,payee_id text,total_paise int,created_at timestamptz);
  CREATE TABLE business_settlement_events(statement_id text, state text,revision int);
  CREATE TABLE business_finance_exceptions(area text,source_key text);
  `);
  for (const table of ['submissions','reviews','evidence'])await db.query('create index on business_onboarding_'+table+'(case_id,requirement,revision)');
  await db.query('create index on business_onboarding_cases(chef_id)');
  const tx={execute(q){const {sql,params}=dialect.sqlToQuery(q);return db.query(sql,params)}};
  await db.query('insert into business_company_tax_profiles values (1,$1)',[sealed]);
  for(const regular of [...rules]){
   const r=structuredClone(regular);r.id=randomUUID();r.supply_key+="-unregistered";r.facts.policy.registration="unregistered";rules.push(r)
  }
  for(const r of rules){
   await db.query('insert into business_gst_rules values ($1,$2,1,$3,null,$4)',[r.id,r.supply_key,r.valid_from,r.facts]);
   await db.query("insert into business_gst_approvals values ($1,'fixture')",[r.id]);
  }

 const people=[],steps=[];
 for(let i=0;i<1000;i++){
  const id=(i%2?"U":"R")+i,kind=i%4<2?"home":"restaurant";
  const source=profileSource(id,kind);
  people.push({id,kind,cid:source.caseId});
  for(const [key,step] of Object.entries(source.steps))steps.push({cid:source.caseId,key,data:step.data});
 }
 await db.query("insert into chefs select id,id,kind,true,ARRAY['400070','400071'] from jsonb_to_recordset($1) as t(id text,kind text)",[JSON.stringify(people)]);
 await db.query("insert into business_onboarding_cases select cid,id,'active','under_review' from jsonb_to_recordset($1) as t(id text,cid uuid)",[JSON.stringify(people)]);
 await db.query("insert into business_onboarding_submissions select cid,key,1,data from jsonb_to_recordset($1) as t(cid uuid,key text,data jsonb)",[JSON.stringify(steps)]);
 await db.query("insert into business_onboarding_reviews select case_id,requirement,1,'verified' from business_onboarding_submissions");
 await db.query("insert into business_onboarding_evidence select case_id,requirement,1,'clean' from business_onboarding_submissions");
 await db.query("insert into products select 'meal-'||id,id,'meal',false,true from chefs");
 await db.query("analyze");
 for(let i=0;i<3;i++){
   const start=performance.now(),batch=await m.exports.profiles(tx,day),mark=performance.now(),report=await coverageReport(tx,day,batch),end=performance.now();
   assert.equal(report.size,1000);
   const groups={};
   for(const p of batch){
     const coverage=report.get(p.view.chefId);assert.deepEqual(coverage.issues,[]);assert.equal(coverage.pins,2);assert.equal(coverage.policies.length,3);
     const registered=p.view.chefId.startsWith("R");assert.equal(p.view.registration,registered?"regular":"unregistered");
     assert.ok(coverage.policies.every(x=>x.includes("unregistered")!==registered));
     const group=p.view.partnerType+"-"+p.view.registration;groups[group]=(groups[group]||0)+1;
   }
   assert.deepEqual(Object.values(groups),[250,250,250,250]);
   console.log({groups,profilesMs:Math.round(mark-start),coverageMs:Math.round(end-mark),totalMs:Math.round(end-start)});
 }
 let elapsed=0;
 for(const {id} of people){
   const began=performance.now();
   const tax=await calculateCheckoutTax(tx,{...input,items:[{...item,id:'meal-'+id}],platformFee:500,chefId:id},now);
   elapsed+=performance.now()-began;
   assert.equal(tax.gstPaise,1630);assert.equal(tax.lines.length,3);
   for(const l of tax.lines)assert.equal(rules.find(x=>x.id===l.ruleId).facts.policy.registration,id.startsWith("U")?"unregistered":"regular");
   if(id==='R0')await db.query("insert into orders select g::text,'R0',$1,'paid',now() from generate_series(1,3334) g",[JSON.stringify({tax})]);
 }
 console.log('1000 sequential checkout tax calls ms',Math.round(elapsed));
 let cursor,seen=new Set(),counts=[];
 do{
   const data=await m.exports.overview(tx,day,{export:'transactions',...cursor});
   counts.push(data.lines.length);
   for (const line of data.lines)seen.add(line.orderId+'-'+line.ordinal);
   cursor=data.next;
 }while(cursor);
 assert.equal(seen.size,10002);assert.deepEqual(counts,[5000,5000,2]);console.log('PASS 10002 unique export lines',counts);
 } finally {await db.end().catch(()=>{});pg('pg_ctl',['-D',dir,'-m','fast','-w','stop']);
   const target=fs.realpathSync(tmp);
   assert.equal(path.dirname(target),fs.realpathSync(require('node:os').tmpdir()));
   assert.match(path.basename(target),/^rh-tax-[a-zA-Z0-9]{6}$/);
   fs.rmSync(target,{recursive:true,maxRetries:5,retryDelay:150});
 }
})().catch(e=>{console.error(e.message,e.position||'');process.exitCode=1});