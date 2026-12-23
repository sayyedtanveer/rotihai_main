import {useCompany} from "./CompanyTax";
import {stateChoices,legalChoices} from "@shared/taxChoices";
import {useState,useRef,useEffect} from "react";
import {useQuery} from "@tanstack/react-query";
import api from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import {prepareRule,restaurantNotice,matchesNotice,updateTax,suggestCode,codeOptions,fields,payload,validate,split,type Values} from "@/lib/financeTemplates";

const base="/api/admin/business-finance";
export const operations:Record<string,[string,string,string]>={
 tax:["Prepare GST rule","/tax-rules","Submit a dated classification for independent review. Approval can change new checkout totals."],
 approveTax:["Approve GST rule","/tax-rules/:id/approve","Check the notification, dates, rate and complete kitchen coverage. Approval publishes this version for its effective period."],
 review:["Start review or reject","/tax-rules/:id/review","Record progress or close the version with a reason. Rejected versions cannot be approved."],
 cancel:["Withdraw submission","/tax-rules/:id/cancel","Only the author can withdraw an unapproved version. Create a new version to correct it."],
 customer:["Prepare customer invoice","/invoices","Use a delivered order with a confirmed receipt. The server checks the saved bill before creating a draft."],
 commission:["Prepare commission invoice","/invoices/commercial-adjustment","Record a contract charge separately from the customer bill. Another operator must issue it."],
 debit:["Prepare debit note","/invoices/commercial-adjustment","Link an additional charge to the issued document. A second operator must issue the note."],
 credit:["Prepare credit note","/invoices/:id/credit-note","Use a confirmed refund. Credit follows the original invoice tax lines."],
 issue:["Issue document","/invoices/:id/issue","Check the prepared document and approved series. Issuing assigns a permanent number and makes the PDF available."],
 partner:["Freeze Partner statement","/settlements","Check the period and liabilities. Freezing captures the balance for independent approval."],
 rider:["Freeze Rider statement","/settlements","Check delivery earnings and adjustments. A second operator reviews the balance."],
 statement:["Review or reconcile statement","/settlements/:id/actions","Review the frozen source amounts. Reconcile only after payment is recorded against all sources."],
 replace:["Replace a frozen statement","/settlements/:id/supersede","Use corrected source balances. The original is preserved for audit."],
 runs:["Create payout run","/payout-runs","Group approved statements for a separate reviewer. This does not move money."],
 approveRun:["Approve payout run","/payout-runs/:id/approve","Check the members and outstanding balance. Payment still requires reconciliation."]
};
export const actions:Record<string,string[]>={tax:["tax","review","approveTax","cancel"],customer:["customer","issue"],commission:["commission","issue"],notes:["credit","debit","issue"],partner:["partner","statement","replace"],rider:["rider","statement","replace"],runs:["runs","approveRun","statement"]};
const input="w-full min-h-11 rounded-lg border bg-background px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-primary";
const message=(e:any)=>e?.response?.data?.message||e?.message||"Unable to save. Check your connection and retry.";
type Entry={name:string;id:string;chefId?:string;variants?:Entry[]};
export function FinanceForm({action,policies=[],exceptions=[],seed,disabled,execute,approve,onSave}:{action:string;exceptions?:Entry[];policies?:Values[];seed?:Values;disabled:boolean;execute:boolean;approve:boolean;onSave:()=>void}){
 const [title,route,hint]=operations[action];
 const draftable=["tax","commission","customer","partner","rider","runs","credit","debit"].includes(action);
 const restore=(values:Values)=>action==="tax"?prepareRule(values):values;
 const [v,set]=useState<Values>(()=>restore(action==="tax"&&seed?.category&&!seed.classificationCode&&!seed.policyId?{...seed,classificationCode:suggestCode(seed,policies)}:seed||{})),[problem,warn]=useState(""),[notice,inform]=useState(""),[errors,show]=useState<Values>({});
 const [preview,review]=useState(false),[busy,lock]=useState(false),[done,finish]=useState(false),[revision,rev]=useState(0);
 const [expanded,expand]=useState(!!seed);
 const [saved,remember]=useState<Values>(),[ready,enable]=useState(false);
 const form=useRef<HTMLFormElement>(null);
 const draftUrl=base+"/drafts/"+action;
 useEffect(()=>{
  let alive=true;
  if(seed&&!seed.focused)form.current?.scrollIntoView({block:"start"});
  if(draftable&&!disabled)api.get(draftUrl).then(({data})=>{
   if(!alive)return;
   rev(data.revision);enable(true);
   if(data.values&&Object.keys(data.values).length){expand(true);remember(data.values);if(!seed)set(old=>Object.keys(old).length?old:restore(data.values));}
  }).catch(()=>{if(alive)inform("Draft storage unavailable. You can still preview your entries.")});
  return ()=>{alive=false};
 },[action,disabled]);
 const company=useCompany(action==="tax"&&!disabled).data?.profile;
 useEffect(()=>{
   if(!company||action!=="tax"||v.policyId||v.scope!=="global"||!v.issuerRole||!["platform","operator"].includes(v.issuerRole)||v.issuerId||v.gstin||v.name||v.address)return;
   set(old=>({...old,issuerId:company.entity,name:company.name,address:company.address,gstin:company.gstin,fssai:company.fssai||"",
     ...(old.section95==="yes"?{liablePartyId:company.entity}:{})}));
 },[company,v.issuerRole,seed?.focused,v.scope]);
 const [expandedEvidence,toggleEvidence]=useState(false);
 const [checkedNotice,checkNotice]=useState(false);
 const usingNotice=action==="tax"&&!v.policyId&&Object.entries(restaurantNotice).every(([k,x])=>v[k]===x);
 const collapsible=usingNotice&&matchesNotice(v)&&!!v.legalBasis?.trim()&&!v.reattach&&!v.attachment&&!preview&&!done&&
  !["reference","sourceDate","sourceUrl","legalBasis","attachment"].some(k=>errors[k]);
 const [solo,setSolo]=useState(false);
 const [reviewed,confirmProposal]=useState(false);
 const [confirmed,confirmCode]=useState(false);
 const codes=codeOptions(v,policies);
 const checkCode=action==="tax"&&!v.policyId&&!!v.classificationCode&&(codes.includes(v.classificationCode)||(v.category==="restaurant_service"&&v.classificationCode==="996331"));
 const groups=fields(action,v,execute,approve);
 const simplified=action==="tax"&&!!seed?.focused&&!preview&&!done;
 const shared=v.scope==="global";
 const automatic=shared&&v.assignment==="auto";
 const steps:[string,string[]][]=[
   ["Who should this cover?",["scope","partnerType","assignment"]],
   ["Which profiles match?",["registration","constitution","stateCode"]],
   ["Where does it apply?",["provider","pincodes","mapping","mappingIds"]],
   ["Price and dates",["treatment","rate","inclusive","from","until"]]
 ];
 const basic=steps.flatMap(([,keys])=>keys);
 const audience=v.partnerType==="HOME_CHEF"?"Home Chefs":v.partnerType==="RESTAURANT"?"Restaurants and Hotels":v.partnerType==="both"?"Home Chefs and Restaurants":"Partners";

 const [advanced,setAdvanced]=useState(false);
 const criteria=["registration","constitution","stateCode"];
 const approvedProfiles=(kind:string)=>policies.filter(p=>p.category===v.category&&p.partnerType===kind&&criteria.every(k=>p[k]));
 const profiles=approvedProfiles(v.partnerType);
 function profileFields(p:Values){
   return {registration:p.registration,constitution:p.constitution,stateCode:p.stateCode};
 }
 const isOriginal=["credit","debit"].includes(action);
 const originals=useQuery({queryKey:[base,"invoices?kind=customer"],queryFn:async()=>(await api.get<{rows:{id:string;invoice_number:string;order_id:string}[]}>(base+"/invoices?kind=customer")).data.rows,enabled:isOriginal});
 const approved=useQuery({queryKey:[base,"settlements?view=runs"],queryFn:async()=>(await api.get<{rows:{id:string;kind:string;payee_id:string;state:string;total_paise:number}[]}>(base+"/settlements?view=runs")).data.rows,enabled:action==="runs"});

 const list=groups.flatMap(g=>g[1]);
 const missingAdvanced=list.filter(x=>!basic.includes(x.key)&&!x.optional&&!v[x.key]?.trim());
 const kitchens=useQuery({queryKey:["gst-preview-kitchens"],queryFn:async()=>(await api.get<Entry[]>("/api/chefs")).data,enabled:v.scope==="checkout"});
 const eligibility=useQuery({queryKey:[base,"profile",v.chefId],enabled:!!v.policyId&&!!v.chefId,
   queryFn:async()=>(await api.get<{rows:{status:string;version?:string}[]}>(base+"/partner-overview",{params:{partner:v.chefId}})).data.rows[0]??null});
 const menu=useQuery({queryKey:["gst-preview-menu"],queryFn:async()=>(await api.get<Entry[]>("/api/products")).data,enabled:!!v.chefId||v.assignment==="auto"&&["product","variant"].includes(v.mapping)});
 const categories=useQuery({queryKey:["finance-menu-categories"],queryFn:async()=>(await api.get<Entry[]>("/api/categories")).data,enabled:v.assignment==="auto"&&v.mapping==="category"});
 const catalog=v.mapping==="category"?categories.data:v.mapping==="variant"?menu.data?.flatMap(p=>(p.variants||[]).map(opt=>({...opt,name:p.name+" · "+opt.name}))):menu.data;
 const products=(menu.data||[]).filter(x=>x.chefId===v.chefId);
 function change(key:string,value:string){
  if(v.proposed && ["rate","treatment","inclusive","category","scope","partnerType","registration","provider","assignment","mapping","mappingIds","stateCode","constitution","issuerRole","pincodes","placeOfSupply","jurisdiction","replaces","exceptions","supplierId","liablePartyId","issuerId"].includes(key))confirmProposal(false);
  if(['template','category','classificationCode','treatment','rate','jurisdiction','itcRestricted','sourceDate','sourceUrl','reference','chefId','scope'].includes(key))checkNotice(false);
  const next=action==="tax"?updateTax(v,key,value,policies):{...v,[key]:value};
  if(["template","category","classificationCode"].includes(key)){confirmCode(false);toggleEvidence(false)}
  if(key==="template"&&value==="adjustment")delete next.scope;
  if(key==="template"||key==="category"){
    if(v.proposed){
      for(const field of ["proposed","copyFrom","candidateIds","feeDisabled","placeOfSupply","jurisdiction","provider","issuerRole","issuerId","liablePartyId","supplierId","reporterId","payeeId","gstin","name","address","fssai","mapping","mappingIds","assignment","exceptions"])delete next[field];
      next.supplyKey="Custom · "+crypto.randomUUID().slice(0,8);
    }
    delete next.scope;delete next.chefId;delete next.productIds;delete next.pincodes;delete next.reportingCategory;}
  if(key==="template"){if(action!=='tax')delete next.category;if(!next.version)next.version="1";}
  if(["scope","assignment","category","template","provider","partnerType","registration","constitution","stateCode"].includes(key))delete next.replaces;
  if(v.proposed&&["stateCode","pincodes","provider"].includes(key)){
    delete next.jurisdiction;delete next.placeOfSupply;
    if(key==="stateCode")delete next.pincodes;
  }
  if(key==="scope"||key==="chefId")delete next.productIds;
  if(key==="scope")delete next.chefId;
  if(key==="chefId")delete next.profileVersion;
  if(key==="mapping")delete next.mappingIds;
  if(key==="provider"||key==="assignment"||key==="scope"){
    if(next.supplierId==="verified-partner"||key==="provider"&&next.supplierId===company?.entity)delete next.supplierId;
    if(key==="provider"&&value==="company"&&company&&!next.supplierId)next.supplierId=company.entity;
    if(key==="scope"&&value!=="global")delete next.assignment;
  }

  if(key==="scope"&&value==="global")next.assignment=seed?.focused?"auto":"manual";
  if(next.scope==="global"&&next.assignment==="auto"&&next.template==="food"&&!next.mapping)next.mapping="category";
  if(["constitution","stateCode","partnerType","registration","assignment","issuerRole","scope"].includes(key)){
    confirmCode(false);checkNotice(false);
  }
  if(simplified&&key==="partnerType"&&shared&&(criteria.every(k=>!next[k])||profiles.some(p=>criteria.every(k=>p[k]===v[k])))){
    for(const k of criteria)delete next[k];
    const matches=value?approvedProfiles(value):[];
    if(matches.length===1)Object.assign(next,profileFields(matches[0]));
  }
  set(next);warn("");inform("");
  const remaining={...errors,[key]:""};
  if(key==="section95"||key==="registration")delete remaining.issuerRole;
  if(!matchesNotice(v)&&matchesNotice(next))for(const k of ["reference","sourceDate","sourceUrl","legalBasis"])delete remaining[k];
  show(remaining);
 }
 async function file(pdf?:File){
  const clean={...v};delete clean.attachment;delete clean.evidenceDigest;delete clean.filename;delete clean.reattach;
  if(!pdf){set(clean);warn("");return}
  warn("");

  lock(true);
  try{
   if(pdf.size>2097152||pdf.type!=="application/pdf")throw Error("Choose a PDF up to 2 MB. Export a smaller copy only if signatures remain intact.");
   const bytes=new Uint8Array(await pdf.arrayBuffer());
   if(new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-")throw Error("This file is not a readable PDF.");
   let raw="";for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
   const hash=await crypto.subtle.digest("SHA-256",bytes);
   set({...clean,filename:pdf.name,attachment:btoa(raw),evidenceDigest:Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("")});
  }catch(e){warn(message(e))}finally{lock(false)}
 }
 async function saveDraft(values:Values){
  const copy={...values};if(copy.attachment){delete copy.attachment;delete copy.filename;delete copy.evidenceDigest;copy.reattach="yes";}
  const {data}=await api.post(draftUrl,{values:copy,revision});
  rev(data.revision);remember(Object.keys(copy).length?copy:undefined);
 }
 function edit(next:Values){confirmProposal(false);checkNotice(false);confirmCode(false);toggleEvidence(false);set(restore(next));finish(false);review(false);show({});warn("");inform("")}
 async function run(save=false){
  if(disabled||busy||done)return;
  warn("");inform("");
  try{
   if(save){lock(true);await saveDraft(v);inform("Draft saved. Choose Preview to check your details before submission.");return}
   const clean=Object.fromEntries(Object.entries(v).map(([k,x])=>[k,x.trim()]));
   const issues=validate(groups,clean);
   if(action==="tax"&&v.proposed&&!reviewed)issues.rate="Confirm the rate and scope after your last change.";
   if(usingNotice&&(!matchesNotice(clean)||!checkedNotice))issues.reference="Check the restaurant notification and confirm applicability before preview.";
   if(seed?.soloTest&&!solo)issues.remarks="Confirm the QA self-approval checkbox.";
   if(v.assignment==="auto"&&v.scope==="global"){
     if(!["operator","platform"].includes(v.issuerRole))issues.issuerRole="Use a verified company issuer for automatic coverage. Partner issuers need a reviewed individual rule.";
     if(!company||v.issuerId!==company.entity||v.gstin!==company.gstin||v.name!==company.name||v.address!==company.address)
       issues.issuerId="Choose the saved company issuer and check its registration.";
     if(v.liablePartyId!==company?.entity)issues.liablePartyId="Confirm company liability or choose individual coverage.";
     if(v.documentModel==="tax_invoice"&&v.treatment!=="taxable")issues.documentModel="This treatment requires Finance review.";
   }
   if(v.assignment==="auto"&&v.scope==="global"&&v.exceptions&&split(v.exceptions).some(id=>!exceptions.some(x=>x.id===id)))issues.exceptions="Choose only current exceptions for this charge.";
   if(automatic&&v.replaces){
     if(split(v.replaces).some(id=>!exceptions.some(x=>x.id===id)||split(v.exceptions).includes(id)))issues.replaces="Select an active rule to replace and remove it from Keep individual rules.";
     else if(v.irnRequired!=="no"||v.documentModel!=="tax_invoice"||v.tcs!=="not_applicable")issues.replaces="Finance must confirm a supported invoice and reporting decision before replacement.";
   }
   if(checkCode&&!confirmed)issues.classificationCode="Confirm this code for the selected supply before preview.";
   if(v.reattach&&!v.attachment)issues.attachment="Reattach the PDF saved separately from this draft.";
   if(v.scope==="checkout"&&!kitchens.data?.some(k=>k.id===v.chefId))issues.chefId="Choose an available kitchen.";
   if(list.some(x=>x.key==="productIds")&&split(v.productIds).some(id=>!products.some(p=>p.id===id)))issues.productIds="Select items from this kitchen.";
   if(v.policyId){
     const current=eligibility.data?.version;
     if(!current||eligibility.isFetching||eligibility.isError||v.profileVersion&&current!==v.profileVersion)issues.chefId="Check the current Partner profile and reselect the Partner.";
     else clean.profileVersion=current;
   }
   if(simplified&&Object.keys(issues).some(k=>!basic.includes(k)))setAdvanced(true);
   show(issues);
   if(Object.keys(issues).length){
    const first=list.find(x=>issues[x.key]&&basic.includes(x.key))||list.find(x=>issues[x.key]);
    warn(first?"Check "+first.label+" and the highlighted fields before continuing.":"Check the highlighted fields before continuing.");
    requestAnimationFrame(()=>form.current?.querySelector<HTMLElement>('[name="'+(first?.key||Object.keys(issues)[0])+'"]')?.focus());
    return
   }
   set(clean);
   if(!preview){review(true);form.current?.scrollIntoView();return}
   lock(true);
   const {data}=await api.post(base+route.replace(":id",encodeURIComponent(clean.id||"")),payload(action,action==="approveTax"?{...clean,qaSelfTest:solo?"yes":"no"}:clean));
   finish(true);onSave();
   inform(action==="approveTax"&&data?.approvalReference?"Approved · "+data.approvalReference:"Recorded · "+title+(data?.number?" · "+data.number:"")+". "+(action==="tax"?"Open Recent records below to check status and available decisions.":"Check the updated records below."));
   if(saved&&ready&&(!seed||saved.supplyKey===clean.supplyKey&&saved.version===clean.version))try{await saveDraft({})}catch{warn("Recorded successfully. An older draft still exists. Do not submit it again.")}
  }catch(e){warn(message(e))}finally{lock(false)}
 }
 return <details open={expanded} onToggle={event=>expand(event.currentTarget.open)} className="group rounded-xl border bg-card shadow-sm">
  <summary className={simplified?"hidden":"cursor-pointer p-4 text-sm font-semibold marker:text-primary"}>{title}</summary>
  <form ref={form} className="scroll-mt-24 space-y-4 border-t p-4 sm:p-6" noValidate onSubmit={event=>{event.preventDefault();void run()}}>
   {!simplified&&<p className="text-sm text-muted-foreground">{hint}</p>}
   <div className="flex flex-wrap gap-2 text-xs font-semibold">{["1 · Details","2 · Preview","3 · Recorded"].map((s,i)=><span key={s} className={"rounded-full px-3 py-2 "+(i===(done?2:preview?1:0)?"bg-primary text-primary-foreground":"bg-muted")}>{s}</span>)}</div>
   {saved&&!done&&!preview&&<div className="rounded-lg bg-muted p-3 text-sm">Saved draft · revision {revision} <Button type="button" variant="ghost" disabled={busy} onClick={()=>edit(saved)}>Resume saved details</Button></div>}
   {!preview&&isOriginal&&<label className="block text-sm font-medium">Find an issued invoice
    <select className={input} disabled={busy||disabled} value={action==="credit"?v.id||"":v.originalId||""} onChange={e=>{
     const invoice=originals.data?.find(x=>x.id===e.target.value);
     edit(action==="credit"?{id:e.target.value}:{...v,orderId:invoice?.order_id||"",originalId:e.target.value});
    }}><option value="">Select by number or enter the ID below</option>{originals.data?.filter(x=>x.invoice_number).map(x=><option key={x.id} value={x.id}>{x.invoice_number} · {x.order_id}</option>)}</select></label>}
   {!preview&&action==="runs"&&approved.data?.some(x=>x.state==="approved")&&<fieldset className="rounded-lg border p-3 text-sm" disabled={busy||disabled}><legend>Choose approved statements</legend>
    {approved.data.filter(x=>x.state==="approved").map(x=><label key={x.id} className="flex gap-2 py-2"><input type="checkbox" checked={split(v.statementIds).includes(x.id)} onChange={e=>change("statementIds",(e.target.checked?[...split(v.statementIds),x.id]:split(v.statementIds).filter(id=>id!==x.id)).join("\n"))}/>{x.kind} · {x.payee_id} · ₹{(x.total_paise/100).toFixed(2)}</label>)}</fieldset>}
   {v.template==="adjustment"&&<p className="text-sm">Use this for an approved debit classification. For refunds, open Credit/Debit Notes and select the original customer invoice.</p>}
   {v.template==="packaging"&&<p className="text-sm">Select an existing packaged item or platform service. This form cannot introduce a new checkout fee.</p>}
   {v.scope==="global"&&!simplified&&<p className="text-sm">{v.assignment==="auto"?"After rollout, approved coverage applies to matching Partners and menu items automatically.":"Shared policy • Apply manually after approval."}</p>}
   {v.policyId&&<p className="rounded-lg bg-muted p-3 text-sm">Applying {v.policyName||v.policyId} · v{v.policyVersion}. Enter a unique rule name and select a Partner. Check issuer and liability against their registration. Separate approval is required. {v.chefId&&("Profile: "+(eligibility.data?.status||"Checking…"))}</p>}
   {action==="approveTax"&&!done&&<p className="rounded-lg bg-muted p-3 text-sm">Approval reference generated automatically when you approve. Your account and approval time will be recorded.</p>}
   {seed?.soloTest&&action==="approveTax"&&location.hostname==="rotihai-qa-frontend.onrender.com"&&<label className="block rounded-lg border p-3"><input type="checkbox" disabled={busy||preview||done} checked={solo} onChange={e=>setSolo(e.target.checked)}/> QA only · Approve my own RH140 test rule. Requires Super Admin, an active test kitchen and a rule name starting with “QA RH140 ”. Your decision is recorded.</label>}
   {simplified&&<div className="rounded-xl bg-muted p-3 text-sm"><strong>{v.supplyKey} · v{v.version}</strong><p>{automatic?"After approval and rollout, existing and new "+audience+" qualify only when their verified profile, PIN and supply match.":shared?"Manual application means selecting one Partner at a time after approval. Choose automatic for a matching group.":v.scope==="checkout"?"This applies to one kitchen. Choose a shared policy for multiple Partners.":"Invoice only. This does not change checkout."}</p>
    {v.feeDisabled==="yes"&&<p>Platform fee is off. Reviewing this draft will not turn it on.</p>}
    {v.proposed&&v.pincodes&&<p>Check the suggested service PINs and place of supply before submitting.</p>}
    {v.copyFrom&&<p>Coverage copied from {v.copyFrom}. Review registration, liability and evidence for the new group.</p>}
    {v.proposed&&<p className="mt-2 text-sm font-medium">Suggested setup · Review the rate, eligibility and legal basis. Nothing is active yet.</p>}
    {automatic&&<p className="mt-2 font-medium">PIN codes {new Set(split(v.pincodes)).size}{v.template==="food"?" · Menu selections "+new Set(split(v.mappingIds)).size:""} · Check readiness in GST Overview</p>}
    {automatic&&v.irnRequired==="yes"&&<p className="mt-2 text-amber-800">Finance review needed. Automatic checkout cannot issue an invoice requiring an IRN. Keep the approved requirement.</p>}</div>}
   {(() => {
    const render=(name:string,items:typeof list,index:number)=><fieldset disabled={busy||disabled} key={name} className="min-w-0 rounded-xl border p-4">
    <legend className="px-2 text-sm font-semibold">{index>=0?(index+1)+". ":""}{name}</legend>
    {name==="Which profiles match?"&&profiles.length>0&&<div className="mb-3 rounded-lg bg-muted p-3 text-sm">
      <p>Check eligibility against an active policy. Only the three profile fields below are copied. Confirm the tax treatment separately.</p>
      {profiles.map(p=><button type="button" key={p.supplyKey} className="mt-2 block text-left font-medium underline" onClick={()=>{
        confirmProposal(false);set(old=>({...old,...profileFields(p)}));confirmCode(false);checkNotice(false);warn("");
        show(old=>Object.fromEntries(Object.entries(old).filter(([key])=>!criteria.includes(key))));
      }}>
        {criteria.every(k=>v[k]===p[k])?"Matches ":"Use "}{p.supplyKey} · {p.registration} · {p.constitution} · {p.stateCode}
      </button>)}
    </div>}
    {action==="tax" && name==="Supplier and legal issuer" && <p className="mb-3 text-sm">The supplier provides the goods or service. The issuer appears on the invoice. The liable party remits GST. Use the approved entity references and the issuer’s registration, even when these parties differ.</p>}
    {action==="tax" && name==="Tax treatment" && <p className="mb-3 text-sm">Use the reviewed rate and pricing agreement. Tax included splits the existing price. Tax added increases the total. Ask Finance to confirm liability, credits and invoicing.</p>}
    {action==="tax" && name==="Authority and evidence" && !collapsible && <p className="mb-3 text-sm">Record the official notification supporting this decision, when it took effect and why it covers this supply.</p>}
    {name==="Authority and evidence"&&action==="tax"&&!v.policyId&&<div className="mb-3 rounded-lg bg-muted p-3 text-sm">
      {collapsible&&<div className="mb-2 flex flex-wrap items-center justify-between gap-2">
       <span className="font-medium">Tax master · Central reference filled · 1 Oct 2019</span>
       <button type="button" className="underline" aria-expanded={expandedEvidence} aria-controls="tax-evidence-fields" onClick={()=>toggleEvidence(!expandedEvidence)}>{expandedEvidence?"Hide evidence":"View or edit evidence"}</button>
      </div>}
      {usingNotice?<><a className="underline" href={restaurantNotice.sourceUrl} target="_blank" rel="noreferrer">Read notification 20/2019 · 7(ii)</a>
       <p>Central rate source only. Check later amendments, state authority and any operator liability. Add applicable references in the justification.</p>
       <label className="flex items-start gap-2"><input type="checkbox" checked={checkedNotice} disabled={preview||done||busy} onChange={e=>{checkNotice(e.target.checked);show({...errors,reference:""})}}/>I verified this is restaurant service outside specified premises with no input tax credit and this entry applies.</label></>:
       <p>For eligible restaurant service (996331), the central reference fills empty fields for taxable 5% with restricted ITC and CGST + SGST. Otherwise enter the applicable authority.</p>}
     </div>}
    {action==="tax" && name==="Rule and validity" && <p className="mb-3 text-sm">Classify the supply, not the kitchen. <a className="underline" target="_blank" rel="noreferrer" href="https://services.gst.gov.in/services/searchhsnsac">Search GST codes by description</a> and confirm the code with Finance.</p>}<div id={name==="Authority and evidence"?"tax-evidence-fields":undefined} className={name==="Authority and evidence"&&collapsible&&!expandedEvidence?"hidden":"grid gap-4 md:grid-cols-2"} hidden={name==="Authority and evidence"&&collapsible&&!expandedEvidence}>
    {items.map(({key,label,options,optional,type,help})=>{
     if(key==="id"&&seed?.ruleTitle)return <p key={key} className="font-semibold">{seed.ruleTitle}</p>;
     const choices=["stateCode","placeOfSupply"].includes(key)?stateChoices:key==="chefId"?Object.fromEntries((kitchens.data||[]).map(x=>[x.id,x.name])):options;
     const value=v[key]||"";
     const id=action+"-"+key;
     const props={id,disabled:(action==="tax"&&((key==="liablePartyId"&&v.section95==="yes")||(key==="rate"&&!!v.treatment&&v.treatment!=="taxable")))||!!v.policyId&&["template","category","scope","classificationCode","rate","inclusive","section95","itcRestricted","irnRequired","discountTreatment","sourceDate","sourceUrl","legalBasis","reference","placeOfSupply","jurisdiction","treatment"].includes(key),name:key,"aria-label":label,"aria-invalid":!!errors[key],"aria-describedby":id+"-help",required:!optional,className:input,value,onChange:(e:{target:{value:string}})=>change(key,e.target.value)};
     const individual=key==="exceptions"||key==="replaces";
     const display=individual?split(value).map(id=>exceptions.find(x=>x.id===id)?.name||id).join(", "):type==="file"?v.filename:type==="products"?products.filter(x=>split(value).includes(x.id)).map(x=>x.name).join(", "):choices?.[value]||value;
     if(preview)return <div key={key} className="min-w-0 text-sm"><div className="text-muted-foreground">{label}</div><strong className="whitespace-pre-wrap break-words">{display||"—"}</strong></div>;
     return <div key={key} className={"space-y-1.5 text-sm "+(type==="products"?"md:col-span-2":"")}>
      <label htmlFor={id} className="font-medium">{label} <span className="text-xs text-muted-foreground">{optional?"Optional":"Required"}</span></label>
      {action==="tax"&&key==="constitution"&&<select className={input} aria-label="Choose legal structure" value={legalChoices.includes(value)?value:""} onChange={e=>change(key,e.target.value)}><option value="">Choose a structure or enter another verified value</option>{legalChoices.map(x=><option key={x}>{x}</option>)}</select>}
      {company&&action==="tax"&&!v.policyId&&["supplierId","issuerId","liablePartyId","reporterId","payeeId"].includes(key)&&
        <select aria-label={"Choose "+label} className={input} value={value===company.entity?"company":""} onChange={e=>{
          const use=e.target.value==="company";
          if(key!=="issuerId"){change(key,use?company.entity:"");return}
          set({...updateTax(v,"issuerId",use?company.entity:"",policies),name:use?company.name:"",address:use?company.address:"",gstin:use?company.gstin:"",fssai:use?company.fssai||"":"","placeOfSupply":v.placeOfSupply||""});
          show({});warn("");
        }}><option value="">Other registered entity · enter reference below</option><option value="company">{company.name}</option></select>}
      {(key==="mappingIds"||individual)&&<fieldset className="max-h-40 overflow-auto rounded-md border p-2">
        {(individual?exceptions:catalog||[]).map(x=><label key={x.id} className="flex items-center gap-2 py-1">
         <input type="checkbox" checked={split(value).includes(x.id)} onChange={e=>change(key,(e.target.checked?[...split(value),x.id]:split(value).filter(a=>a!==x.id)).join(","))}/>{x.name}{key==="mappingIds"&&v.mapping==="category"&&split(v.candidateIds).includes(x.id)?" · Active menu":""}
        </label>)}
        {individual&&!exceptions.length&&<span>No active individual rules for this charge.</span>}
        {key==="mappingIds"&&!catalog?.length&&<span>Select a mapping and check the catalog. Use only confirmed references.</span>}
       </fieldset>}
      {key==="constitution"&&legalChoices.includes(value)||company&&value===company.entity&&["supplierId","issuerId","liablePartyId","reporterId","payeeId"].includes(key)?<input {...props} type="hidden"/>:type==="products"?<div className="max-h-52 overflow-auto rounded-lg border p-2">{products.length?<><Button type="button" size="sm" variant="outline" disabled={products.length>400} onClick={()=>change(key,products.map(p=>p.id).join(","))}>Select all {products.length} items</Button> <Button type="button" size="sm" variant="ghost" onClick={()=>change(key,"")}>Clear</Button><p>Only group items with the same classification and tax treatment.</p>{products.map(p=><label key={p.id} className="flex gap-2 p-2"><input name={key} type="checkbox" checked={split(value).includes(p.id)} onChange={e=>change(key,(e.target.checked?[...split(value),p.id]:split(value).filter(x=>x!==p.id)).join(","))}/>{p.name}</label>)}</>:v.chefId?"No menu items loaded. Check the kitchen and retry.":"Choose a kitchen first."}</div>
      :type==="file"?<><input id={id} name={key} type="file" accept="application/pdf" className={v.filename?"sr-only":input} onChange={e=>{const pick=e.target.files?.[0];e.target.value="";if(pick)void file(pick)}}/>
       {v.filename&&<div className="space-y-2 rounded-lg border p-3"><p className="break-all font-medium">{v.filename}</p><p className="text-xs">Attached · Scanned when you submit</p>
        <div className="flex flex-wrap gap-3"><button type="button" className="font-medium underline" onClick={()=>document.getElementById(id)?.click()}>Replace PDF</button>
        <button type="button" className="underline" onClick={()=>void file()}>Remove PDF</button></div></div>}</>
      :key==="classificationCode"&&!v.policyId?<div className="space-y-2">
       {codes.length>1&&<select aria-label="Codes from active policies" className={input} value={codes.includes(value)?value:""} onChange={e=>change(key,e.target.value)}><option value="">Choose a code or enter another below</option>{codes.map(code=><option key={code}>{code}</option>)}</select>}
       <input {...props} inputMode="numeric" maxLength={8}/>
       {checkCode&&<div className="rounded-lg bg-muted p-3 text-sm">
        {codes.includes(value)?"Suggested from an active policy. Check that it covers this supply.":<>Suggested SAC for restaurant service. <a className="underline" href="https://gstcouncil.gov.in/sites/default/files/2024-02/explanatory_notes_01oct19.pdf#page=15" target="_blank" rel="noreferrer">Check official description</a></>}
        <label className="mt-2 flex gap-2"><input type="checkbox" checked={confirmed} onChange={e=>{confirmCode(e.target.checked);show({...errors,classificationCode:""})}}/>I checked {value} for this supply</label>
       </div>}
      </div>
      :choices?<select {...props}><option value="">Select…</option>{Object.entries(choices).map(([k,x])=><option key={k} disabled={key==="issuerRole"&&(v.section95==="yes"?k!=="operator":v.registration==="unregistered"&&k==="partner")} value={k}>{x}</option>)}</select>
      :key==="replaces"?null:simplified&&(key==="mappingIds"||key==="exceptions")?<details open={!!errors[key]||undefined}><summary className="cursor-pointer text-xs">Review or enter reference IDs ({split(value).length})</summary><textarea {...props} rows={2}/></details>
      :type==="lines"?<textarea {...props} rows={key==="mappingIds"||key==="exceptions"?1:3}/>:<input {...props} type={type||"text"}/>}
      <p className="text-xs leading-5 text-muted-foreground" id={id+"-help"}>{help}</p>
      {key==="rate"&&v.proposed&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={reviewed} onChange={e=>{confirmProposal(e.target.checked);show({...errors,rate:""})}}/>I checked the rate and scope for submission to Finance.</label>}
      {errors[key]&&<p role="alert" className="text-red-700">{errors[key]}</p>}
     </div>
    })}</div></fieldset>;
    if(!simplified)return groups.map(([name,items],i)=>render(name,items,i));
    return <>
      {steps.map(([label,keys])=>{
        const items=keys.flatMap(key=>list.filter(x=>x.key===key));
        return items.length?render(label,items,-1):null
      })}
      <details open={advanced} onToggle={e=>setAdvanced(e.currentTarget.open)} className="space-y-3 rounded-xl border p-4">
       <summary className="cursor-pointer font-semibold text-sm"><span>Advanced Tax &amp; Compliance</span><span className="block text-xs font-normal text-muted-foreground">{missingAdvanced.length?missingAdvanced.length+" required fields left · First complete "+missingAdvanced[0].label:"Check the legal details and confirmations before preview"}</span></summary>
       <p className="text-sm text-muted-foreground">Confirm the classification, issuer and evidence with Finance. Select the approved company issuer to fill its saved registration.</p>
       {groups.map(([name,items])=>{
        const extra=items.filter(x=>!basic.includes(x.key)&&(!["supplyKey","version","template"].includes(x.key)||errors[x.key]));
        return extra.length?render(name,extra,-1):null
       })}
      </details></>;
   })()}
   {v.reattach&&!v.attachment&&!done&&<p className="text-sm">This draft needs its supporting PDF. Attach the original file again before preview.</p>}
   {problem&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-900">{problem}</p>}
   {notice&&<p role="status" className="break-all rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
   <div className="flex flex-wrap gap-2">{done?<>{action==="tax"&&<Button type="button" onClick={()=>document.getElementById("finance-records")?.scrollIntoView()}>View recent records</Button>}{action==="approveTax"&&<a className="underline" href="/admin/business-finance?view=bill-preview">Test bill</a>}{!seed?.ruleTitle&&<Button type="button" onClick={()=>edit({})}>Start another</Button>}</>:<>
    {preview?<Button type="button" variant="outline" disabled={busy} onClick={()=>review(false)}>Edit details</Button>:draftable&&<Button type="button" variant="outline" disabled={!ready||disabled||busy} onClick={()=>void run(true)}>Save draft</Button>}
    <Button type="submit" disabled={disabled||busy}>{busy?"Processing…":preview?(action==="tax"?"Submit for review":title):"Preview"}</Button>
   </>}</div>
  </form>
 </details>
}
