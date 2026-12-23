export type Values=Record<string,string>;
export type Options=Record<string,string>;
export type Field={key:string;label:string;help:string;options?:Options;optional?:boolean;type?:string};
export type Group=[string,Field[]];
export const templates:Options={food:"Food supply GST",commission:"Platform commission GST",delivery:"Delivery service tax",packaging:"Packaging and additional charges",adjustment:"Credit or debit adjustment",other:"Other approved scenario"};
const categories:Options={restaurant_service:"Restaurant service",packaged_goods:"Packaged goods",delivery_service:"Delivery service",commission:"Platform commission",platform_service:"Platform service"};
const allowed:Record<string,string[]>={food:["restaurant_service","packaged_goods"],delivery:["delivery_service"],commission:["commission"],packaging:["packaged_goods","platform_service"],adjustment:Object.keys(categories),other:Object.keys(categories)};
export const split=(s="")=>s.split(/[\n,]+/).map(x=>x.trim()).filter(Boolean);
const yn={yes:"Yes",no:"No"};
const f=(key:string,label:string,help:string,options?:Options,optional=false,type?:string):Field=>({key,label,help,options,optional,type});
const date=(key:string,label:string,help:string,optional=false)=>f(key,label,help,undefined,optional,"date");
const place=[f("placeOfSupply","Place of supply","Two-digit state or territory code from the supply record, e.g. 27."),
 f("jurisdiction","GST components","Use the verified jurisdiction. The billing service calculates the component amounts.",{cgst_sgst:"CGST + SGST",cgst_utgst:"CGST + UTGST",igst:"IGST"})];
const treatment={taxable:"Taxable",exempt:"Exempt",nil_rated:"Nil rated",zero_rated:"Zero rated",out_of_scope:"Outside GST"};
const order=f("orderId","Order ID","Copy the delivered order reference from Orders.");
const day=date("supplyDay","Supply date","Use the original delivery or documented supply date.");
const notes=(key:string,label:string,help:string,optional=false)=>f(key,label,help,undefined,optional,"lines");
const proof=f("attachment","Supporting PDF","Select an approved source document, up to 2 MB. Reattach after resuming a draft.",undefined,true,"file");
export function codeOptions(v:Values,policies:Values[]){
 return [...new Set(policies.filter(p=>p.template===v.template&&p.category===v.category&&/^\d{4,8}$/.test(p.classificationCode)).map(p=>p.classificationCode))];
}
export function suggestCode(v:Values,policies:Values[]){
 const codes=codeOptions(v,policies);
 return codes.length===1?codes[0]:!codes.length&&v.category==="restaurant_service"?"996331":"";
}
export const restaurantNotice={
 reference:"20/2019-Central Tax (Rate), clause (i)(a), serial 7(ii) of 11/2017",
 sourceUrl:"https://gstcouncil.gov.in/sites/default/files/2024-05/download_2024-05-17t162415.971.pdf",
 sourceDate:"2019-10-01"
};
export function matchesNotice(v:Values){
 return v.template==="food"&&v.category==="restaurant_service"&&v.classificationCode==="996331"&&
  v.treatment==="taxable"&&Number(v.rate)===5&&v.itcRestricted==="yes"&&v.jurisdiction==="cgst_sgst";
}
// This master supplies a historical central reference, never a rate or an approval.
const taxMaster=[{
 matches:matchesNotice,
 source:restaurantNotice,
 justification:"Restaurant service (SAC 996331) outside specified premises, without input tax credit. Intra-state supply at 5% with CGST and SGST under the selected treatment."
}];
export function fillAuthority(v:Values):Values{
 if(v.policyId||v.attachment||v.reattach||v.evidenceDigest)return v;
 const entry=taxMaster.find(item=>item.matches(v));
 if(!entry||v.from&&v.from<entry.source.sourceDate)return v;
 if(Object.entries(entry.source).some(([k,x])=>v[k]?.trim()&&v[k]!==x))return v;
 return {...v,...entry.source,legalBasis:v.legalBasis?.trim()?v.legalBasis:entry.justification};
}
export function prepareRule(v:Values):Values{
 if(v.policyId)return v;
 const next={...v};
 if(next.template==="food"&&next.category==="restaurant_service"&&!next.inclusive)next.inclusive="no";
 if(next.scope==="global"&&next.section95==="yes"&&(!next.issuerRole||next.issuerRole==="platform"))
   next.issuerRole="operator";
 return fillAuthority(next);
}
export function updateTax(v:Values,key:string,value:string,policies:Values[]){
 const next={...v,[key]:value};
 if(v.policyId)return next;
 if(key==="template"||key==="category"){
  for(const k of ["classificationCode","treatment","rate","section95","liablePartyId","inclusive","discountTreatment","irnRequired","itcRestricted","legalBasis","sourceDate","sourceUrl","reference","attachment","filename","evidenceDigest","reattach","profileVersion"])delete next[k];
  if(key==="template"){
   const choices=allowed[value]||[];
   next.category=choices.length===1?choices[0]:"";
  }
  next.classificationCode=suggestCode(next,policies);
 }
 if(key==="section95"&&value==="yes"&&next.scope==="global")next.issuerRole="operator";
 if(key==="scope"&&value==="global"&&next.section95==="yes")next.issuerRole="operator";
 if(key==="treatment")next.rate=value&&value!=="taxable"?"0":"";
 if(key==="section95"||key==="issuerId"){
  if(next.section95==="yes")next.liablePartyId=next.issuerId||"";
  else if(v.section95==="yes")next.liablePartyId="";
 }
 if(["rate","treatment","itcRestricted","jurisdiction","classificationCode","from","template","category"].includes(key)){
  for(const entry of taxMaster){
   if(!entry.matches(v)||entry.matches(next)&&(!next.from||next.from>=entry.source.sourceDate))continue;
   if(next.legalBasis===entry.justification)delete next.legalBasis;
   if(Object.entries(entry.source).every(([k,x])=>next[k]===x))
    for(const k of Object.keys(entry.source))delete next[k];
  }
  return prepareRule(next);
 }
 return next;
}
export function charge(category:string){return ({restaurant_service:"food",packaged_goods:"food",platform_service:"platform",delivery_service:"delivery"} as Options)[category]}
export function fields(action:string,v:Values,execute=true,approve=true):Group[]{
 const groups:Group[]=[];
 const add=(title:string,...list:Field[])=>groups.push([title,list]);
 if(action==="tax"){
  add("Choose a template",f("template","Transaction type","Select the supply described in the reviewed notification.",templates));
  if(!allowed[v.template])return groups;
  add("Rule and validity",f("supplyKey","Rule name","Use a unique, stable name. Keep this name when creating another version."),
   f("version","Version","Use 1 for a new rule, then the next unused number."),
   date("from","Effective from","First day covered in India."),date("until","End date (exclusive)","First day no longer covered. An open period prevents overlapping versions.",true),
   f("category","Supply classification","Choose only the classification confirmed by Finance.",Object.fromEntries(allowed[v.template].map(k=>[k,categories[k]]))),
   f("classificationCode","HSN or SAC","Enter 4 to 8 digits from the official classification."));
  if(v.category&&charge(v.category)&&v.template!=="adjustment")add("Where this rule applies",f("scope","Rule purpose","Choose shared for a group, individual for one kitchen or invoice only to leave checkout unchanged.",{billing:"Invoice classification only",global:"Shared policy for eligible Partners",checkout:"Individual checkout rule"}));
  if(v.scope==="global")add("Which Partners and responsibilities are covered?",
   f("partnerType","Eligible Partner type","Choose Home Chef or Restaurant / Hotel. Select both only if the same approved treatment covers both.",{HOME_CHEF:"Home Chef",RESTAURANT:"Restaurant / Hotel",both:"Both explicitly covered"}),
   f("constitution","Legal constitution","Use the legal structure on the Partner’s verified ownership proof, such as sole proprietorship. Use a separate scope for another structure."),
   f("stateCode","Business state code","Choose the Partner’s registered business state. The delivery PIN is entered separately."),
   f("registration","Registration class","Use the GST status verified during onboarding. Unregistered alone does not make food exempt.",{regular:"Regular",composition:"Composition",other:"Other reviewed registration",unregistered:"Unregistered"}),
   f("issuerRole","Invoice issuer",v.section95==="yes"?"Section 9(5) requires the operator. Confirm the company details and liable party below.":"Choose who issues the invoice. An unregistered Partner cannot issue this GST invoice.",{partner:"Partner",platform:"RotiHai",operator:"E-commerce operator",other:"Other approved issuer"}),
   f("reporterId","Reporting entity","Use the entity that reports this supply in its GST return. Select the company only if confirmed."),
   f("payeeId","Payment recipient","Choose the party entitled to receive payment under the agreement. Do not enter bank details."),
   f("tcs","TCS decision","Where TCS needs further treatment, checkout application is blocked.",{not_applicable:"Reviewed as not applicable",review_required:"Requires separate review"}));
  if(v.scope==="global"&&v.assignment){
    add("Assignment",f("assignment","Automatic assignment","Automatic covers matching verified Partners after rollout. Manual requires one application per Partner.",{manual:"Manual application",auto:"Automatic for eligible Partners"}));
    if(v.assignment==="auto"){
      const food=charge(v.category)==="food";
      add("Approved coverage",notes("pincodes","Covered PIN codes","Enter all approved PINs for this treatment, separated by commas. This does not change delivery pricing."),
        ...(charge(v.category)==="delivery"?[f("provider","Delivery supplier","Use the service agreement.",{company:"Company",partner:"Partner"})]:[]),
        ...(food?[f("mapping","Menu coverage","Choose categories for a common treatment. Use individual items or variants only when their treatment differs.",{category:"Menu categories",product:"Specific products",variant:"Specific variants"}),
          notes("mappingIds","Classification scope","Tick every menu entry covered by the same classification. Leave differently taxed items out.")]:[]),
        f("documentModel","Approved document","Only supported, confirmed tax invoices can be issued.",{tax_invoice:"Tax invoice",finance_review:"Require Finance review"}),
        notes("exceptions","Keep individual rules","These approved exceptions keep priority over this policy for matching orders.",true),
        notes("replaces","Replace individual rules","Only where both rules match. The new approved policy takes priority during its effective dates. Previous orders stay unchanged. Review any change to invoice requirements.",true));
    }
  }
  if(v.scope==="checkout"){
   add("Kitchen coverage",f("chefId","Partner kitchen","Select the Home Chef or restaurant supplying the basket.",{}),
    notes("pincodes","Delivery PIN codes","Use six digits per PIN, separated by commas or new lines."),
    ...(charge(v.category)==="food"?[f("productIds","Menu items","Select every item covered by this classification.",{},false,"products")]:[]),
    f("reportingCategory","Reporting category","Copy the category from the approved tax register."));
  }
  add("Supplier and legal issuer",...((v.scope==="checkout"&&charge(v.category)==="food")||(v.scope==="global"&&v.assignment==="auto"&&(charge(v.category)==="food"||v.provider==="partner"&&charge(v.category)==="delivery"))?[]:[f("supplierId","Supplier reference","Use the supplier identifier in the signed contract.")]),
   f("issuerId","Issuer reference","Entity ID from the issuer register."),f("liablePartyId","Liable party reference","Entity responsible for remittance under the reviewed decision."),
   f("name","Issuer legal name","As printed on the registration certificate."),f("gstin","Issuer GSTIN","15-character registration number."),
   f("address","Registered address","Use the issuer’s GST registration address."),f("fssai","Food licence number","14-digit FSSAI number for restaurant service.",undefined,v.category!=="restaurant_service"));
  add("Tax treatment",...place,f("treatment","Tax treatment","Choose the treatment from the tax assessment. Missing registration alone is not an exemption.",treatment),f("rate","Total GST (%)","Enter the verified combined percentage, up to two decimals. Enter 0 explicitly where applicable."),
   f("inclusive","Price treatment","Included keeps the displayed price unchanged. Added increases the customer total by GST.",{yes:"Tax included in price",no:"Tax added to price"}),
   f("section95","Does section 9(5) apply?","Select Yes only if the approved assessment makes the e-commerce operator responsible for GST on this supply.",yn),f("itcRestricted","Is input tax credit restricted?","Check whether the approved rate restricts input tax credit on purchases.",yn),f("irnRequired","Is an invoice reference number required?","Follow the e-invoicing decision. If an IRN is required, Finance must review before automatic checkout.",yn),
   f("discountTreatment","Discount treatment","Check whether discounts reduce the amount on which GST is calculated.",{reduce_taxable_value:"Reduce taxable value",no_discount_allowed:"Discounts prohibited"}));
  add("Authority and evidence",f("reference","Notification or circular number","Copy the official reference and paragraph."),f("sourceUrl","Official document URL","HTTPS link from the Gazette, CBIC, GST Council, GST tutorial portal or PIB.",undefined,false,"url"),date("sourceDate","Notification effective date","Must be on or before the rule start."),f("legalBasis","Business justification","Explain why the notification applies to this supply."),proof);
 }else if(["customer","commission","debit"].includes(action)){
  add("Supply details",order,day,...place);
  if(action==="customer")add("Additional details for legacy orders",
   notes("foodRules","Food rule names","One rule per order line, in order. Leave blank for orders with saved GST.",true),
   f("deliveryRule","Delivery rule name","Only for a legacy delivery fee.",undefined,true),f("platformRule","Platform rule name","Only for a legacy platform fee.",undefined,true),
   f("recipientGstin","Recipient GSTIN","Enter for a registered recipient.",undefined,true),
   notes("issuerJurisdictions","Issuer overrides","One GSTIN and component code per line, separated by a comma. Codes are igst, cgst_sgst or cgst_utgst.",true));
  else{
   add("Commercial evidence",f("supplyKey","Approved rule name",action==="commission"?"Leave blank to match one approved company commission rule by supply date and jurisdiction. Enter only the documented commission below.":"Use the exact name in Tax Rules.",undefined,action==="commission"),f("description","Reason for charge","Explain the commercial adjustment."),f("amount","Amount (₹)","Use the documented charge before applying the selected rule."),f("sourceReference","Contract or adjustment reference","8–120 letters, digits, hyphens, underscores or colons."),proof,
    ...(!v.attachment?[f("evidenceDigest","Existing evidence fingerprint","Attach a PDF to calculate this automatically or copy the archived SHA-256 fingerprint.")]:[]));
   if(action==="commission")add("Partner registration",f("partnerName","Partner legal name","Copy from the signed agreement."),f("partnerAddress","Partner registered address","Copy from the registration."),f("partnerGstin","Partner GSTIN","Copy the 15-character GST registration."));
   else add("Original invoice",f("originalId","Original invoice ID","Use the issued customer invoice for this order."));
  }
 }else if(["partner","rider"].includes(action)){
  add("Statement period",f("payeeId",action==="partner"?"Partner ID":"Rider ID","Copy the payee reference from the liability record."),date("from","Period start","First included delivery date."),date("to","Period end (exclusive)","First day outside this statement."));
  if(action==="partner")add("Unsettled sources",notes("legacy_payout","Standard payout IDs","One pending payout per line. Include at least one source across these fields.",true),notes("hybrid_vendor","Hybrid Partner order IDs","One hybrid source per line.",true));
  else add("Unsettled sources",notes("hybrid_rider","Hybrid Rider order IDs","One source per line. Include at least one source across these fields.",true),notes("subscription_rider","Subscription drop IDs","One source per line.",true));
 }else if(action==="runs")add("Approved statements",f("reference","Run reference","Use a unique batch code of 6–100 letters, digits, underscores, hyphens or colons."),notes("statementIds","Statement IDs","One independently approved statement per line."));
 else{
  const idLabel:Options={credit:"Original customer invoice ID",issue:"Invoice or note ID",approveRun:"Payout run ID",statement:"Statement ID",replace:"Statement ID"};
  add("Select the record",f("id",idLabel[action]||"Tax rule ID","Select the record above or copy its reference."));
  if(action==="issue")add("Issue document",f("series","Approved series","1–5 uppercase letters or digits from the authorized issuer series."));
  else if(action==="credit")add("Refund",f("refundId","Confirmed refund ID","Use the confirmed refund belonging to this invoice."));
  else if(["review","cancel"].includes(action))add("Review decision",...(action==="review"?[f("decision","Decision","Reject to close this version or record that review has begun.",{reviewing:"Start review",rejected:"Reject this version"})]:[]),f("reason","Reason","Explain the decision and any correction needed."));
  else if(action==="approveTax")add("Approval",notes("remarks","Reviewer remarks","Optional. Add comments or an external reference, up to 180 characters.",true));
  else add("Decision",...(["statement","replace"].includes(action)?[f("expectedRevision","Current revision","Use the latest revision in the statement history.")]:[]),
    ...(action==="statement"?[f("action","Decision","Confirm paid only after matching the recorded settlement.",{...(approve?{approve:"Approve",hold:"Put on hold",fail:"Mark failed"}:{}),...(execute?{reconcile_paid:"Reconcile as paid"}:{})})]:[]),
    f("reference","Decision reference","Include reviewer comments and a traceable decision number."));
 }
 return groups;
}
const gst=/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const uuid=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
export function validate(groups:Group[],v:Values){
 const errors:Values={};
 for(const field of groups.flatMap(g=>g[1])){
  const {key,label,optional,options,type}=field,x=v[key]?.trim();
  if(!x){if(!optional)errors[key]="Enter or select "+label.toLowerCase()+".";continue}
  const tests:Record<string,RegExp>={version:/^[1-9]\d{0,8}$/,expectedRevision:/^[1-9]\d{0,8}$/,placeOfSupply:/^\d{2}$/,classificationCode:/^\d{4,8}$/,gstin:gst,partnerGstin:gst,recipientGstin:gst,fssai:/^\d{14}$/,id:uuid,originalId:uuid,refundId:uuid,rate:/^\d{1,3}(\.\d\d?)?$/,amount:/^\d{1,12}(\.\d\d?)?$/,sourceReference:/^[A-Za-z0-9:_-]{8,120}$/,series:/^[A-Z0-9]{1,5}$/,evidenceDigest:/^[a-f0-9]{64}$/,sourceUrl:/^https:\/\/(egazette\.gov\.in|cbic-gst\.gov\.in|taxinformation\.cbic\.gov\.in|(?:www\.)?gstcouncil\.gov\.in|tutorial\.gst\.gov\.in|www\.pib\.gov\.in)\/\S+$/i};
  if((options&&Object.keys(options).length&&!Object.hasOwn(options,x))||tests[key]&&!tests[key].test(x))errors[key]="Check "+label.toLowerCase()+". "+field.help;
  if(type==="date"&&(!/^\d{4}-\d\d-\d\d$/.test(x)||!Number.isFinite(Date.parse(x))||new Date(x).toISOString().slice(0,10)!==x))errors[key]="Enter a valid date.";
  if(key==="issuerJurisdictions"&&x.split("\n").some(row=>{const [id,j,...rest]=row.split(",").map(s=>s.trim());return !gst.test(id)||!["igst","cgst_sgst","cgst_utgst"].includes(j)||rest.length}))errors[key]=field.help;
  if(["statementIds","pincodes","productIds","mappingIds","exceptions","replaces"].includes(key)){
   const ids=split(x);
   if(!ids.length||ids.length> (key==="statementIds"?100:400)||new Set(ids).size!==ids.length||ids.some(s=>key==="statementIds"||key==="exceptions"||key==="replaces"?!uuid.test(s):key==="pincodes"?!/^\d{6}$/.test(s):false))errors[key]="Use valid, unique entries.";
  }
  if(["until","to"].includes(key)&&x<=v.from)errors[key]="End date must be later than the start.";
  if(key==="sourceDate"&&x>v.from)errors[key]="Source must already apply on the start date.";
  if(key==="remarks"&&x.length>180)errors[key]="Limit reviewer remarks to 180 characters.";
  if(key==="rate"&&(+x>100||(+x>0)!==(v.treatment==="taxable")))errors[key]="Check the rate against the selected treatment (0–100%).";
  if(key==="amount"&&+x<=0)errors[key]="Enter a positive amount.";
  if(key==="reference"&&v.statementIds!==undefined&&!/^[A-Za-z0-9:_-]{6,100}$/.test(x))errors[key]=field.help;
  if(key==="reference"&&v.id&&label==="Decision reference"&&(x.length<6||x.length>150))errors[key]="Enter 6–150 characters.";
  if(key==="reason"&&x.length<3)errors[key]="Explain the decision in at least 3 characters.";
  if(key==="jurisdiction"&&v.gstin&&v.placeOfSupply&&(v.gstin.slice(0,2)===v.placeOfSupply)===(x==="igst"))errors[key]="Check jurisdiction against issuer state and place of supply.";
  if(key==="issuerRole"&&v.section95==="yes"&&x!=="operator")errors[key]="Choose E-commerce operator for Section 9(5). Verify the issuer details below.";
  else if(key==="issuerRole"&&x==="partner"&&v.registration==="unregistered")errors[key]="An unregistered Partner cannot issue this GST invoice. Verify the responsible issuer.";
  if(key==="liablePartyId"&&v.section95==="yes"&&x!==v.issuerId)errors[key]="Section 9(5) requires the liable party to match the issuer.";
 }
 if(groups.some(([,items])=>items.some(item=>item.key==='legacy_payout'||item.key==='hybrid_rider'))&&v.payeeId&&!["legacy_payout","hybrid_vendor","hybrid_rider","subscription_rider"].some(k=>split(v[k]).length))errors.payeeId="Add at least one liability below.";
 return errors;
}
export function payload(action:string,v:Values){
 const {orderId,supplyDay,placeOfSupply,jurisdiction,reference,attachment,supplyKey,from,until,sourceReference,description,evidenceDigest}=v;
 const supply={orderId,supplyDay,placeOfSupply,jurisdiction};
 if(action==="tax"){
  const {template,sourceUrl,sourceDate,treatment,category,chefId,reportingCategory,legalBasis,classificationCode,issuerId,liablePartyId,name,address,gstin,fssai,discountTreatment}=v;
  const auto=v.scope==="global"&&v.assignment==="auto";
  const provider=charge(category)==="food"?"partner":charge(category)==="platform"?"company":v.provider;
  const checkout=v.scope==="checkout"?{charge:charge(category),chefId,productIds:charge(category)==="food"?split(v.productIds):[],pincodes:split(v.pincodes),placeOfSupply,jurisdiction,treatment,sourceUrl,sourceEffectiveDate:sourceDate,reportingCategory}:undefined;
  return {supplyKey,version:Number(v.version),from,until:until||undefined,attachment,facts:{
   ...(auto?{automatic:{provider,pincodes:split(v.pincodes),match:charge(category)==="food"?v.mapping:"fee",ids:charge(category)==="food"?split(v.mappingIds):[],allowedExceptions:split(v.exceptions),...(split(v.replaces).length?{replaces:split(v.replaces)}:{}),document:v.documentModel}}:{}),
   ...(v.scope==="global"?{policy:{partnerType:v.partnerType,constitution:v.constitution,stateCode:v.stateCode,registration:v.registration,issuerRole:v.issuerRole,reporterId:v.reporterId,payeeId:v.payeeId,tcs:v.tcs}}:{}),
   ...(checkout&&v.policyId?{binding:{policyId:v.policyId,policyVersion:Number(v.policyVersion),profileVersion:v.profileVersion}}:{}),
   category,legalBasis,classificationCode,supplierId:auto&&provider==="partner"?"verified-partner":checkout?.charge==="food"?chefId:v.supplierId,issuerId,liablePartyId,
   issuer:{name,address,gstin,fssai:fssai||undefined},rateBps:Math.round(Number(v.rate)*100),inclusive:v.inclusive==="yes",section95:v.section95==="yes",itcRestricted:v.itcRestricted==="yes",irnRequired:v.irnRequired==="yes",discountTreatment,checkout,
   documentation:{template,revision:1,sourceUrl,sourceDate,reference,treatment,placeOfSupply,jurisdiction}}};
 }
 if(action==="customer")return {...supply,foodRules:v.foodRules?.split("\n").map(x=>x.trim()).filter(Boolean),deliveryRule:v.deliveryRule||undefined,platformRule:v.platformRule||undefined,recipientGstin:v.recipientGstin||undefined,issuerJurisdictions:v.issuerJurisdictions?Object.fromEntries(v.issuerJurisdictions.split("\n").map(row=>row.split(",").map(x=>x.trim()))):undefined};
 if(["commission","debit"].includes(action))return {...supply,kind:action,supplyKey:supplyKey?.trim()||undefined,description,amountPaise:Math.round(+v.amount*100),attachment,evidenceDigest,sourceReference,...(action==="commission"?{partner:{name:v.partnerName,address:v.partnerAddress,gstin:v.partnerGstin}}:{originalId:v.originalId})};
 if(["partner","rider"].includes(action))return {kind:action,payeeId:v.payeeId,from,to:v.to,sources:(action==="partner"?["legacy_payout","hybrid_vendor"]:["hybrid_rider","subscription_rider"]).flatMap(kind=>split(v[kind]).map(id=>({id,kind})))};
 if(action==="runs")return {reference,statementIds:split(v.statementIds)};
 if(action==="statement"||action==="replace")return {reference,expectedRevision:+v.expectedRevision,...(action==="statement"?{action:v.action}:{})};
 if(action==="review"||action==="cancel")return {decision:action==="cancel"?"cancelled":v.decision,reason:v.reason};
 if(action==="approveTax")return {remarks:v.remarks?.trim()||undefined,...(v.qaSelfTest==="yes"?{qaSelfTest:true}:{})};
 if(action==="credit")return {refundId:v.refundId};
 if(action==="issue")return {series:v.series};
 return {reference};
}
