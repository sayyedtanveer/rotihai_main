const assert=require("node:assert/strict");
const fs=require("node:fs");
const test=require("node:test");
const ts=require("typescript");

function load(path,dependency={}){
  const source=fs.readFileSync(path,"utf8");
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const module={exports:{}};
  new Function("require","module","exports",compiled)(id=>id==="./businessSwitchState"?require("tsx/cjs/api").require("../server/businessSwitchState.ts",__filename):id==="./hostedQaPolicy" ? require("tsx/cjs/api").require("../server/hostedQaPolicy.ts", __filename) : dependency[id]??require(id),module,module.exports);
  return module.exports;
}

const math=load("server/businessGstCalculation.ts");
const model=load("server/businessInvoiceModel.ts",{"./businessGstCalculation":math});
const pdf=load("server/businessInvoicePdf.ts");
const tagged=load("server/businessTaggedInvoicePdf.ts",{"./businessInvoicePdf":pdf});
const party={name:"Fixture Foods LLP",address:"20 Market Road, Mumbai 400001",gstin:"27ABCDE1234F1Z5",fssai:"12345678901234"};
const rule={id:"rule-1",version:1,supplyKey:"fixture-food",from:"2026-01-01",status:"approved",approvalReference:"checked",
  classificationCode:"996331",rateBps:500,inclusive:true,supplierId:"fixture-kitchen",issuerId:"fixture-eco",
  liablePartyId:"fixture-eco",section95:true,itcRestricted:true,category:"restaurant_service",issuer:party,
  irnRequired:false,discountTreatment:"reduce_taxable_value"};
const input=[{id:"first",description:"Seasonal roti meal",quantity:2,grossPaise:10700,rule,couponEligible:true}];
const lines=model.calculateInvoiceLines(input,200,"cgst_sgst","2026-11-20");

test("saved coupon lowers the taxable amount and inclusive total reconciles in integer paise",()=>{
  assert.equal(lines[0].totalPaise,10500);
  assert.equal(lines[0].taxablePaise,10000);
  assert.equal(lines[0].cgstPaise,250);
  assert.equal(lines[0].sgstPaise,250);
  assert.throws(()=>model.calculateInvoiceLines([{...input[0],rule:{...rule,status:"draft"}}],0,"igst","2026-11-20"));
});

test("a partial credit and the remaining credit exhaust the original components without excess",()=>{
  const partial=model.creditInvoiceLines(lines,[],5201);
  assert.equal(partial[0].totalPaise,5201);
  const residual=model.creditInvoiceLines(lines,partial,5299);
  for(const part of ["taxablePaise","cgstPaise","sgstPaise","totalPaise"])
    assert.equal(partial[0][part]+residual[0][part],lines[0][part]);
  assert.throws(()=>model.creditInvoiceLines(lines,[...partial,...residual],1));
  assert.equal(model.invoiceFinancialYear("2027-03-31"),2026);
  assert.equal(model.invoiceFinancialYear("2027-04-01"),2027);
});

test("invoice PDF preserves numbering, issue date, tax fields and multiple pages",()=>{
  assert.equal(pdf.supportsInvoiceText("देवनागरी"),false);
  const buffer=pdf.renderInvoicePdf({title:"Customer tax invoice",number:"FOOD/26/000001",
    issuedDay:"2026-12-04",supplyDay:"2026-11-20",placeOfSupply:"27",issuer:party,
    recipient:{name:"Fixture customer",address:"9 Test Road, Mumbai"},lines:Array.from({length:20},(_,index)=>({...lines[0],id:"line-"+index}))});
  assert.match(buffer.toString(),/^%PDF-1.4/);
  assert.match(buffer.toString(),/FOOD\/26\/000001/);
  assert.match(buffer.toString(),/CGST INR 2.50/);
  assert.match(buffer.toString(),/\/Count [2-9]/);
  if(process.env.ROTIHAI_TEST_INVOICE_PDF)fs.writeFileSync(process.env.ROTIHAI_TEST_INVOICE_PDF,buffer);
});

test("invoice list requires the verified order owner or a saved guest payment proof",async()=>{
  const orders={id:"saved-order"};
  let order={id:"saved-order",userId:"customer",billingSnapshot:{owner:"member"}};
  let invoiceReads=0;
  let rows=[{id:"saved-invoice",kind:"customer",issued_at:"2026-12-04T12:00:00Z",
    invoice_number:"FOOD/26/000001",snapshot:{issuer:party,lines:[],evidence:"verified-bank:receipt"}}];
  let configuredSandbox=false;
  const routes=new Map();
  const sql=(parts)=>parts.join("?");
  sql.join=()=>"?";
  const db={
    select:()=>({from:()=>({where:()=>({limit:async()=>[order]})})}),
    execute:async query=>{
      if(query.includes("to_regclass"))return {rows:[{installed:false}]};
      if(query.includes("FROM public.business_invoices")){invoiceReads++;return {rows};}
      throw new Error("Unexpected fixture query");
    },
  };
  const access=load("server/businessFinanceAccess.ts",{"@shared/db":{db,sql:()=>{}},"./adminAccessPolicy":{currentNamedAccess:async()=>null}});
  const {registerBusinessInvoiceRoutes}=load("server/businessInvoiceRoutes.ts",{
    "./financeWorkspace":{attachProof:()=>assert.fail("Invoice listing cannot attach evidence"),workspaceReady:async()=>false},
    "@shared/db":{db,orders},"drizzle-orm":{eq:()=>{},sql},
    "@shared/billing":{}, "./adminAuth":{requireAdminOrManager:()=>()=>{}},
    "@shared/checkoutTaxSchema":{checkoutTaxSchema:require("zod").z.unknown()},
    "./userAuth":{verifyToken:token=>({userId:token.replace("-unverified",""),verified:!token.endsWith("-unverified")}),
      hasVerifiedCustomerPhone:user=>user.verified},
    "./services/orderGateway":{canUseOrderGateway:(record,user,proof)=>record===order&&user===undefined&&proof==="saved-secret",
      gatewayConfig:()=>{if(!configuredSandbox)throw new Error("sandbox disabled");return {mode:"mock"};}},
    "./services/sharedDevOtp":{directLoopbackOtpRequest:req=>req.direct,isOperationsFixtureDatabase:()=>false},
    "./partnerAuth":{requirePartner:()=>()=>{}},
    "./businessGstRegistry":{gstin:require("zod").z.string()},
    "./businessFinanceAccess":access,"./businessInvoiceModel":model,"./businessInvoicePdf":pdf,"./businessTaggedInvoicePdf":tagged,
  });
  registerBusinessInvoiceRoutes({get:(path,...handlers)=>routes.set(path,handlers.at(-1)),post:()=>{}});
  const list=routes.get("/api/orders/:id/business-invoices");
  async function request(authorization,proof,direct=true){
    const headers={authorization,"X-RotiHai-Payment-Proof":proof};
    const res={code:200,set(){return this;},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
    await list({params:{id:"saved-order"},query:{view:"compact"},direct,get:key=>headers[key]},res);
    return res;
  }
  assert.equal((await request("Bearer different-customer")).code,404);
  assert.equal((await request("Bearer customer-unverified")).code,404);
  assert.equal((await request(undefined,"saved-secret")).code,404);
  const projected={id:"saved-invoice",kind:"customer",issued_at:"2026-12-04T12:00:00Z"};
  assert.deepEqual((await request("Bearer customer")).body,{rows:[projected],refundTotalPaise:0});
  order={...order,billingSnapshot:{owner:"guest"}};
  assert.equal((await request("Bearer customer")).code,404);
  assert.equal((await request(undefined,"invalid-proof")).code,404);
  assert.deepEqual((await request(undefined,"saved-secret")).body.rows,[projected]);
  assert.equal(invoiceReads,2);

  order={...order,paymentSource:"mock",billingSnapshot:{owner:"member"}};
  assert.equal((await request("Bearer customer")).code,404);
  configuredSandbox=true;
  assert.equal((await request("Bearer customer",undefined,false)).code,404);
  assert.equal((await request("Bearer customer")).body.testMode,true);
  order={...order,paymentSource:null};
  rows=[{...rows[0],snapshot:{...rows[0].snapshot,evidence:"fixture:archived-receipt"}}];
  configuredSandbox=false;
  assert.equal((await request("Bearer customer")).code,404);
});

test("tagged renderer preserves Devanagari text and escapes content", async ()=>{
  const document={title:"Customer tax invoice",number:"FOOD/26/000001",issuedDay:"2026-12-04",supplyDay:"2026-11-20",
    placeOfSupply:"27",issuer:party,recipient:{name:"स्मिता पाटील",address:"मुंबई <फिक्स्चर>"},
    lines:[{...lines[0],description:"ताजी रोटी आणि भाजी"}]};
  const html=tagged.invoiceHtml(document);
  assert.match(html,/स्मिता पाटील/);
  assert.match(html,/&lt;फिक्स्चर&gt;/);
  if(!process.env.ROTIHAI_TEST_TAGGED_PDF) return;
  const file=await tagged.renderNewInvoice(document);
  assert.ok(file.includes(Buffer.from("/StructTreeRoot")));
  fs.writeFileSync(process.env.ROTIHAI_TEST_TAGGED_PDF,file);
});

test("exclusive restaurant GST increases payable only, not agreed kitchen price or pre-cost margin",()=>{
 const {buildBill}=load("shared/billing.ts");
 const {calculatePartnerOrderTotal}=load("server/partnerOrderView.ts");
 const [result]=model.calculateInvoiceLines([{...input[0],quantity:1,grossPaise:20000,rule:{...rule,inclusive:false}}],0,"cgst_sgst","2026-11-20");
 const gst=result.cgstPaise+result.sgstPaise;
 const bill=buildBill(20000,0,0,0,0,0,gst);
 const payout=calculatePartnerOrderTotal({items:[{hotelPrice:150,quantity:1}]})*100;
 assert.deepEqual([result.cgstPaise,result.sgstPaise,bill.payablePaise,payout,bill.payablePaise-gst-payout],[500,500,21000,15000,5000]);
});
