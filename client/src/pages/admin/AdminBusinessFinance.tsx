import {Dialog,DialogContent,DialogTitle,DialogDescription} from "@/components/ui/dialog";
import {CompanyTax,useCompany} from "@/components/admin/CompanyTax";
import { GuidedTax } from "@/components/admin/GuidedTax";
import {PartnerFinanceOverview} from "@/components/admin/PartnerFinanceOverview";
import { GstBillPreview, GstOfficialSources } from "@/components/admin/GstBillingWorkspace";
import { routeCapability } from "@shared/adminCapabilities";
import { useVerifiedAdminSession } from "@/hooks/useAdminAuth";
import { chargeRows, gstSetup, newPolicy, prepareDefaults, type SetupContext } from "@/lib/gstDefaults";
import { FinanceForm, operations, actions } from "@/components/admin/FinanceForm";
import type { Values } from "@/lib/financeTemplates";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "wouter";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { Button } from "@/components/ui/button";
import api from "@/lib/apiClient";

const base="/api/admin/business-finance";
const path="/admin/business-finance";
const groups=[
  {label:"GST & bills",hint:"Set up tax rules when rates or coverage change. Use Bill Preview to check a customer basket.",views:[
    ["gst-overview","GST Overview","tax-rules"],["tax","Tax Rules","tax-rules"],["bill-preview","Bill Preview","checkout-preview"],
    ["official-updates","Official Updates","official-sources"],
  ]},
  {label:"Invoices",hint:"After delivery, prepare a customer invoice. Use notes only to correct an issued invoice.",views:[
    ["customer","Customer Invoices","invoices?kind=customer"],["commission","Partner Commission Invoices","invoices?kind=commission"],["notes","Credit/Debit Notes","invoices?kind=notes"],
  ]},
  {label:"Payouts",hint:"At settlement time, check statements first, then group approved payments and track their history.",views:[
    ["partner","Partner Statements","settlements?kind=partner"],["rider","Rider Statements","settlements?kind=rider"],
    ["runs","Payout Runs","payout-runs"],["history","Payment History","settlements?view=history"],
  ]},
  {label:"Issues to resolve",hint:"Open these lists only when an invoice, tax report or payment needs investigation.",views:[
    ["invoice-errors","Invoice Exceptions","exceptions?area=invoice"],["gst-errors","GST Reporting Exceptions","exceptions?area=gst"],
    ["reconciliation","Reconciliation Exceptions","exceptions?area=settlement"],
  ]},
] as const;
type Row=Record<string,unknown>;
const columnLabels:Record<string,string>={supply_key:"Rule name",rate_bps:"GST",rateBps:"GST",valid_until:"End (exclusive)",valid_from:"Starts",id:"Record ID",total_paise:"Amount (INR)",payee_id:"Payee ID",actor_id:"Decision by",
  period_start:"Period start",period_end:"Period end",issuer_gstin:"Issuer GSTIN",order_id:"Order ID"};
const label=(key:string)=>columnLabels[key]??key.replace(/([a-z])([A-Z])/g,"$1 $2").replaceAll("_"," ").replace(/^./,value=>value.toUpperCase());
const cell=(key:string,value:unknown)=>{
  if(value==null)return "—";
  if(key==="checkout" && typeof value==="object") {
    const checkout=value as {charge?:string;productIds?:string[];pincodes?:string[];placeOfSupply?:string};
    return [checkout.charge,checkout.productIds?.length ? checkout.productIds.length+" products" : undefined,
      checkout.pincodes?.length ? checkout.pincodes.length+" delivery PIN codes" : undefined,
      checkout.placeOfSupply ? "place of supply "+checkout.placeOfSupply : undefined].filter(Boolean).join(" · ");
  }
  if(key==="rate_bps"||key==="rateBps")return Number(value)/100+"%";
  if(key==="inclusive")return String(value)==="true"?"Included":"Added";
  if(key==="charge"||key==="category"||key==="jurisdiction"||key==="state"||key==="discountTreatment")return String(value).replaceAll("_"," ");
  if(key.endsWith("_paise"))return (Number(value)/100).toLocaleString("en-IN",{style:"currency",currency:"INR"});
  if(key.endsWith("_at") && typeof value==="string" && Number.isFinite(Date.parse(value))) {
    return new Date(value).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"});
  }
  return String(value);
};
const purpose:Record<string,string>={
 "gst-overview":"Check rule coverage, review effective dates and preview a customer bill.",
 tax:"Choose a supply, attach its authority and submit it to another reviewer. Approved versions stay read-only.",
 "bill-preview":"Compare a basket with approved pricing before taking an order.",
 "official-updates":"Check official publications and review changes before amending a rule.",
 customer:"Prepare a document from the saved order. A second operator issues the numbered invoice.",
 commission:"Use Partner contracts to prepare separate commission invoices.",
 notes:"Link a refund or additional charge to an existing customer invoice.",
 "invoice-errors":"Check the original invoice, payment receipt and approved issuer series before retrying.",
 "gst-errors":"Compare flagged rule dates and source changes with the official notification.",
 partner:"Freeze eligible Partner balances, verify adjustments and reconcile confirmed payments.",
 rider:"Review delivery earnings and adjustments for each Rider before payment.",
 runs:"Group independently approved statements and review payment progress.",
 reconciliation:"Compare the recorded liability with payment evidence. Correct the source before replacing a frozen statement.",
 history:"Open a paid statement to inspect its original balance and approval history."
};
function status(row:Row){
 if(row.supply_key){
  const decision=(row.reviews as Row[]|undefined)?.at(-1)?.decision;
  if(!row.approved_at)return ({reviewing:"Under review",cancelled:"Withdrawn",rejected:"Rejected"} as Values)[String(decision)]||"Submitted for review";
  const now=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata"}).format(new Date());
  return row.valid_until&&String(row.valid_until)<=now?"Expired":String(row.valid_from)>now?"Published · scheduled":"Active";
 }
 return row.state?String(row.state).replaceAll("_"," "):row.order_id?row.issued_at?"Issued":"Prepared":"Needs review";
}
function awaitingReview(row:Row){
 return ["Submitted for review","Under review"].includes(status(row));
}
function ownsRule(row:Row,id?:string){
 return !!id&&[row.prepared_by,row.created_by,row.maker_id].includes(id);
}
function amend(row:Row):Values{
 const f=row.facts as any,d=f.documentation||{},c=f.checkout||{};
 const a=f.automatic;
 const raw={...f,assignment:a?"auto":"manual",...(a?{mapping:a.match,mappingIds:a.ids.join(","),exceptions:a.allowedExceptions.join(","),pincodes:a.pincodes.join(","),provider:a.provider,documentModel:a.document}:{}),...f.issuer,...f.policy,...f.binding,...d,...c,sourceDate:d.sourceDate||c.sourceEffectiveDate,scope:f.policy?"global":f.checkout?"checkout":"billing",supplyKey:row.supply_key,version:Number(row.version)+1,rate:Number(f.rateBps)/100};
 return Object.fromEntries(Object.entries(raw).filter(([k,val])=>!["automatic","policy","binding","revision","checkout","issuer","documentation"].includes(k)&&val!=null).map(([k,val])=>[k,typeof val==="boolean"?val?"yes":"no":String(val)]));
}
const term:Values={gstin:"GSTIN",fssai:"FSSAI licence",section95:"Section 9(5)",itcRestricted:"Input tax credit restricted",irnRequired:"IRN required",classificationCode:"HSN or SAC",documentation:"Official source",facts:"Supply and issuer",reviews:"Review history",sourceDate:"Notification effective date",sourceUrl:"Official document",legalBasis:"Business justification",prepared_by:"Prepared by",approval_reference:"Approval reference and remarks",approved_by:"Approved by",supplierId:"Supplier reference",issuerId:"Issuer reference",liablePartyId:"Liable party",checkout:"Checkout coverage",template:"Template",rateBps:"GST rate",valid_until:"End date (exclusive)",inclusive:"Price treatment"};
function factsView(row:Row){
 return <dl className="grid gap-2 text-sm sm:grid-cols-2">{Object.entries(row).filter(([k,v])=>v!=null&&k!=="evidence"&&!(row.facts&&["classification_code","category","checkout","legal_basis","issuer_name","rate_bps","inclusive","liable_party"].includes(k))).map(([k,v])=>
  <div className="min-w-0 break-words rounded-lg bg-muted/50 p-2" key={k}><dt className="text-xs font-semibold text-muted-foreground">{term[k]||label(k)}</dt>
  <dd>{typeof v==="object"?Array.isArray(v)?v.map((a,i)=><div key={i}>{typeof a==="object"?factsView(a):String(a)}</div>):factsView(v as Row):k==="inclusive"?cell(k,v):typeof v==="boolean"?v?"Yes":"No":cell(k,v)}</dd></div>)}</dl>
}
export default function AdminBusinessFinance(){
  const cache=useQueryClient();
  const { data: session } = useVerifiedAdminSession();
  const requestedView=new URLSearchParams(useSearch()).get("view");
  const [section,title,endpoint]=groups.flatMap(group=>[...group.views]).find(view=>view[0]===requestedView)??groups[0].views[0];
  const activeGroup=groups.find(group=>group.views.some(([key])=>key===section))??groups[0];
  const [selected,setSelected]=useState<string>(),[message,setMessage]=useState("");
  const readiness=useQuery({queryKey:["/api/admin/business-operations/status"],retry:false,queryFn:async()=>(
    await api.get<{financeWrites?:boolean;invoiceIssue?:boolean}>("/api/admin/business-operations/status")).data});
  const specialized=section==="gst-overview"||section==="bill-preview"||section==="official-updates";
  const table=useQuery({queryKey:[base,endpoint],enabled:!specialized,retry:false,queryFn:async()=>{
    const rows:Row[]=[];
    let after:string|undefined;
    do {
      const page:{data:{rows:Row[];next?:string}}=await api.get(base+"/"+endpoint,{params:after?{after}:{}});
      rows.push(...page.data.rows);
      after=endpoint==="tax-rules"?page.data.next:undefined;
    }while(after);
    return rows;
  }});
  const detail=useQuery({queryKey:[base,"statement",selected],enabled:!!selected&&endpoint.startsWith("settlements"),
    queryFn:async()=> (await api.get<{statement:Row;history:Row[]}>(base+"/settlements/"+selected)).data});
  const [search,filter]=useState("");
  const [start,begin]=useState<{section:string;action:string;values:Values;serial:number}>();
  const can=(name:string)=>!!session&&(!session.managed||!!session.permissions?.includes(name));
  const available=(actions[section]||[]).filter(key=>key==="statement"?can("finance.execute")||can("finance.approve"):can(routeCapability("POST",base+operations[key][1])||""));
  const pendingRules=section==="tax"?(table.data??[]).filter(awaitingReview):[];
  const pendingKeys=new Set(pendingRules.map(r=>r.supply_key));
  const latestVersions=new Map<unknown,number>();
  if(section==="tax")for(const r of table.data??[]){
    latestVersions.set(r.supply_key,Math.max(latestVersions.get(r.supply_key)??0,Number(r.version)));
  }
  const mine=(r:Row)=>ownsRule(r,session?.id);
  const soloTest=(r:Row)=>mine(r)&&session?.role==="super_admin"&&location.hostname==="rotihai-qa-frontend.onrender.com"&&String(r.supply_key).startsWith("QA RH140 ")&&!!(r.facts as Row)?.checkout;
  const reviewable=(r:Row)=>!!session&&!mine(r)&&(available.includes("review")||available.includes("approveTax"));
  const ready=pendingRules.filter(reviewable);
  function showRule(row:Row){
    filter("");
    requestAnimationFrame(()=>{
      const article=document.getElementById("gst-rule-"+row.id);
      article?.focus({preventScroll:true});
      article?.scrollIntoView({block:"center"});
    });
  }
  const initialize=section==="tax"&&available.includes("tax");
  const company=useCompany(initialize);
  const setup=useQuery({queryKey:[base,"partner-overview","defaults"],enabled:initialize,retry:false,
    queryFn:async()=>(await api.get<SetupContext>(base+"/partner-overview")).data});
  const context=setup.isError?undefined:setup.data;
  const defaults=chargeRows.map(([,template,category])=>{
    const draft=newPolicy(template,category,table.data??[],"");
    return prepareDefaults(draft,context,company.isError?undefined:company.data?.profile,table.data?.filter(row=>status(row)==="Active"));
  });
  function openPolicy(label:string,template:string,category:string,row?:Row){
    const prepared=defaults.find(d=>d.category===category&&d.proposed);
    const seed:Values=row?amend(row):prepared??newPolicy(template,category,table.data??[],label+" · "+crypto.randomUUID().slice(0,8));
    if(row){
      if(pendingKeys.has(row.supply_key))return;
      const revisions=table.data?.filter(r=>r.supply_key===row.supply_key).map(r=>Number(r.version))??[];
      seed.version=String(Math.max(Number(row.version),...revisions)+1);
      if(!window.confirm("Prepare v"+seed.version+" of "+row.supply_key+"? This opens a separate proposal. To approve the existing rule, cancel and use Pending approvals."))return;
      seed.from=String(row.valid_until||"");seed.until="";
    }
    begin({section,action:"tax",serial:Date.now(),values:{...seed,focused:label}});
  }
  function copyEligibility(label:string, row:Row){
    const values=amend(row);
    // Never carry an individual exception, review or legal authorization into a new group.
    const {mapping,mappingIds,pincodes,category,template,stateCode,constitution,provider,partnerType}=values;
    begin({section,action:"tax",serial:Date.now(),values:{
      ...newPolicy(template,category,table.data??[],label+" · "+crypto.randomUUID().slice(0,8)),
      mapping:mapping||"",mappingIds:mappingIds||"",pincodes,stateCode,constitution,
      provider:provider||"",partnerType,focused:label,copyFrom:values.supplyKey,
      rate:values.rate,treatment:values.treatment,inclusive:values.inclusive,classificationCode:values.classificationCode,
      registration:values.registration==="regular"?"unregistered":"regular",proposed:"eligibility"
    }});
  }
  async function download(id:string,evidence=false){
    try{
      const file=await api.get<Blob>(base+(evidence?"/evidence/"+id:"/invoices/"+id+"/pdf"),{responseType:"blob"});
      const url=URL.createObjectURL(file.data);
      const a=document.createElement("a");a.href=url;a.download=evidence?"finance-evidence.pdf":"rotihai-invoice.pdf";a.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch{setMessage("The requested PDF could not be downloaded.");}
  }
  return <AdminLayout><div className="mx-auto w-full max-w-screen-2xl space-y-5 p-4 sm:p-6">
    <header className="rounded-2xl border bg-gradient-to-br from-orange-100 to-card p-5 dark:from-orange-950 sm:p-7">
      <p className="mb-2 text-sm font-semibold text-orange-900 dark:text-orange-200">Finance</p>
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1><p className="mt-2 max-w-3xl text-sm leading-6">{purpose[section]}</p>
    </header>
    <nav className="space-y-3 rounded-xl border bg-card p-3 sm:p-4" aria-label="Finance">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 sm:grid-cols-4">
        {groups.map(group=><Link key={group.label} href={path+"?view="+group.views[0][0]}
          onClick={()=>{setSelected(undefined);setMessage("");begin(undefined);filter("");}}
          aria-current={group===activeGroup?"true":undefined}
          className={"rounded-md px-2 py-2 text-center text-sm font-semibold "+(group===activeGroup?"bg-background text-foreground shadow-sm":"text-muted-foreground hover:text-foreground")}>
          {group.label}</Link>)}
      </div>
      <p className="text-sm text-muted-foreground">{activeGroup.hint}</p>
      <div className="flex flex-wrap gap-2">{activeGroup.views.map(([key,name])=><Link key={key} href={path+"?view="+key}
          onClick={()=>{setSelected(undefined);setMessage("");begin(undefined);filter("");}} aria-current={key===section?"page":undefined}
          className={key===section?"rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground":"rounded-md border px-3 py-2 text-sm hover:bg-muted"}>{name}</Link>)}</div>
    </nav>
    {!!available.length&&readiness.data?.financeWrites!==true&&
      <p className="rounded-lg border p-4 text-sm">Preparing and reviewing records is unavailable. Check Finance access in Admin settings.</p>}
    {available.includes("issue")&&readiness.data?.financeWrites===true&&
      readiness.data.invoiceIssue!==true&&<p className="rounded-lg border p-4 text-sm">Invoice issuance is disabled.</p>}
    {section==="runs"&&<p className="text-sm text-muted-foreground">Runs group independently approved statements. Payment status comes from reconciliation in the existing payout paths.</p>}
    {section==="bill-preview"&&<GstBillPreview/>}
    {section==="official-updates"&&<GstOfficialSources/>}
    {section==="gst-overview"&&<PartnerFinanceOverview/>}
    {section==="gst-errors"&&<PartnerFinanceOverview issuesOnly/>}
    {section==="gst-overview"&&<section className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">Tax configuration</h2>
      <p className="text-sm text-muted-foreground">Classify each food item and charge before approving a rate. Confirm the supplier, legal issuer, place of supply and effective date. Confirmed orders keep the tax snapshot captured at checkout.</p>
      <div className="flex flex-wrap gap-3 text-sm">
        <Link className="underline" href={path+"?view=tax"}>Tax rules and product classifications</Link>
        <Link className="underline" href={path+"?view=bill-preview"}>Preview a bill</Link>
        <Link className="underline" href={path+"?view=gst-errors"}>Review GST exceptions</Link>
      </div>
    </section>}
    {!specialized&&table.isPending&&<p role="status">Loading Finance records…</p>}
    {table.isError&&<div className="flex items-center gap-3 rounded-lg border p-4"><p role="alert">Finance records are unavailable. Check the required migration and permissions.</p>
      <Button variant="outline" onClick={()=>void table.refetch()}>Retry</Button></div>}
    {section!=="tax"&&table.data?.length===0&&<div className="rounded-lg border bg-card p-4 text-sm"><p className="font-medium">There are no records in this view.</p>
      <p className="mt-1 text-muted-foreground">{available.length ? "Start with “"+operations[available[0]][0]+"” below." : "Return here after a transaction produces a record or an exception."}</p></div>}
    {!specialized&&<section className="space-y-3" key={section}>
     {section==="tax"&&table.data&&<section aria-label="GST approval queue" className="rounded-xl border bg-card p-4">
      <h2 className="text-lg font-semibold">Pending approvals · {pendingRules.length}</h2>
      <p className="mb-2 text-sm text-muted-foreground">{pendingRules.length
        ? ready.length+" for you to review · "+pendingRules.filter(mine).length+" submitted by you"
        : "No GST rules are waiting for review."}</p>
      {[...ready,...pendingRules.filter(r=>!reviewable(r))].map(row=>
       <div key={String(row.id)} className="flex flex-wrap items-center justify-between gap-2 border-t py-3 text-sm">
        <div><strong>{String(row.supply_key)} · v{String(row.version)}</strong>
         <p className="text-muted-foreground">{Number(row.rate_bps)/100}% GST · From {String(row.valid_from)}{row.valid_until?" until "+String(row.valid_until)+" (exclusive)":""}</p>
         {soloTest(row)?<p>QA test submission · Check eligibility below.</p>:mine(row)?<p>Your submission · A different Finance operator must review it.</p>:!reviewable(row)?<p>Finance review permission required.</p>:null}
        </div>
        <Button size="sm" variant={reviewable(row)?"default":"outline"} onClick={()=>showRule(row)}>
         {reviewable(row)?available.includes("approveTax")?"View approval actions":"View review actions":"View submission"}
        </Button>
       </div>)}
     </section>}
     {section==="tax" && available.includes("tax") && <CompanyTax/>
     }
     {section==="tax"&&table.data&&<>
      <section className="overflow-hidden rounded-xl border bg-card text-sm">
       <div className="p-4"><h2 className="text-lg font-semibold">Central GST configuration</h2>
        <p className="text-muted-foreground">Proposals are editable starting points. Only approved rules within their effective dates can affect bills.</p></div>
       <p className="px-4 py-3 text-sm text-muted-foreground">Manage shows existing versions. For approval, use Pending approvals above. Choose Add Partner group for a different profile. Manual policies need one application per Partner.</p>
       {chargeRows.map(([label,template,category])=>{
         const {choices,proposal,hint}=gstSetup(category,table.data);
         const active=choices.filter(r=>status(r)==="Active");
         const latest=active[0]??choices[0], f=latest?.facts as any;

         return <div key={category} className="grid items-center gap-2 border-t px-4 py-3 sm:grid-cols-[1.3fr_1fr_1.3fr_1fr_auto]">
          <div><strong>{label}</strong><small className="mt-1 block text-muted-foreground">{hint}</small></div><span>{active.length>1?"By classification":latest?Number(f.rateBps)/100+"% · "+(f.inclusive?"Included":"Added"):proposal?proposal.rate+"% proposed":"No approved rate"}</span>
          <span>{active.length>1?active.length+" active scopes":!latest?(category==="commission"?"Partner invoice":proposal?"Automatic after approval and rollout":"—"):f?.automatic?"Automatic":f?.policy?"Manual application":"Invoice only"}{active.length<=1&&f?.policy&&<small className="block">{f.policy.partnerType==="both"?"Both Partner types":f.policy.partnerType==="HOME_CHEF"?"Home Chefs":"Restaurants"} · {f.policy.registration}</small>}</span>
          <span className={active.length?"font-medium text-emerald-700":"text-muted-foreground"}>{latest?status(latest):proposal?"Needs review":"Template only"}<small className="block">{latest?.valid_from?String(latest.valid_from)+(latest.valid_until?" until "+latest.valid_until+" (exclusive)":""):""}</small></span>
          {available.includes("tax")&&<Button size="sm" variant="outline" disabled={!!proposal&&(setup.isLoading||company.isLoading)} aria-label={(latest?"Manage ":"Set up ")+label} onClick={event=>{
            if(!latest)return openPolicy(label,template,category);
            const scopes=event.currentTarget.parentElement?.querySelector("details");
            if(scopes){scopes.open=true;scopes.querySelector("summary")?.focus()}
          }}>{latest?"Manage":"Set up"}</Button>}
          {available.includes("tax")&&choices.length>0&&category!=="commission"&&<button className="text-left font-medium underline sm:col-span-5" aria-label={"Add Partner group for "+label} onClick={()=>openPolicy(label,template,category)}>Add Partner group</button>}
          {available.includes("tax")&&active.map(r=>{
            const facts=r.facts as any;
            if(!facts.automatic||!["regular","unregistered"].includes(facts.policy?.registration)||!r.approved_by||r.prepared_by===r.approved_by)return null;
            const target=facts.policy.registration==="regular"?"unregistered":"regular";
            if(choices.some(c=>{
              const p=(c.facts as any).policy;
              return p?.registration===target&&p?.stateCode===facts.policy.stateCode&&p?.constitution===facts.policy.constitution&&p?.partnerType===facts.policy.partnerType;
            }))return null;
            return <button key={String(r.id)} className="text-left underline sm:col-span-5" onClick={()=>copyEligibility(label,r)}>Review {target} coverage using {String(r.supply_key)}</button>;
          })}
          {choices.length>0&&<details className="sm:col-span-5"><summary className="cursor-pointer text-xs text-primary">All scopes and versions ({choices.length})</summary>
           {choices.map(r=><div className="mt-2 flex flex-wrap items-center gap-3" key={String(r.id)}>{String(r.supply_key)} · v{String(r.version)} · {Number((r.facts as any).rateBps)/100}% · {status(r)} · {String(r.valid_from)}{r.valid_until?" to "+String(r.valid_until)+" (exclusive)":""} {(r.facts as any).policy?.registration}
            {awaitingReview(r)?<button className="font-medium underline" onClick={()=>showRule(r)}>View submission</button>
             :available.includes("tax")&&!pendingKeys.has(r.supply_key)&&latestVersions.get(r.supply_key)===Number(r.version)&&<button className="underline" onClick={()=>openPolicy(label,template,category,r)}>New version</button>}</div>)}
           {available.includes("tax")&&category==="commission"&&<button className="mt-2 underline" onClick={()=>openPolicy(label,template,category)}>Add a different scope</button>}</details>}
         </div>
       })}
      </section>
      <details className="rounded-xl border bg-card p-4"><summary className="cursor-pointer font-semibold">Partner-specific exceptions</summary>
       <p className="my-3 text-sm">Use only for a different treatment or a controlled manual application.</p>
       {available.includes("tax")&&<Button variant="outline" onClick={()=>begin({section,action:"tax",serial:Date.now(),values:{scope:"checkout",template:"food",version:"1",supplyKey:"Exception · "+crypto.randomUUID().slice(0,8)}})}>Prepare an exception</Button>}
     {section==="tax" && (available.includes("tax")||can("finance.apply_policy")) && table.data && <GuidedTax disabled={readiness.data?.financeWrites!==true}
       policies={table.data.filter(row=>row.facts && (row.facts as Row).policy && !(row.facts as Row).automatic && status(row)==="Active").map(row=>({
         ...amend(row),scope:"checkout",policyId:String(row.id),policyName:String(row.supply_key),policyVersion:String(row.version),
         version:"1",until:String(row.valid_until||"")
       }))} create={available.includes("tax")?()=>begin({section,action:"tax",serial:Date.now(),values:{template:"food",category:"restaurant_service",scope:"global",version:"1"}}):undefined}
       saved={()=>void table.refetch()}/>}
      </details>
      <h2 className="pt-2 text-lg font-semibold">Policy history and decisions</h2>
     </>}
     {section!=="tax"&&available.length>0&&<h2 className="font-semibold">What would you like to do?</h2>}
     {section==="tax"&&<p className="text-sm">Select a submitted version for review. Existing orders retain their original tax amounts.</p>}
     {available.filter(action=>section!=="tax"||(start?.section===section&&start.action===action)).map(action=>{
       const form=<FinanceForm key={action+"-"+(start?.action===action?start.serial:0)} action={action}
       exceptions={table.data?.filter(r=>action==="tax"&&r.category===start?.values.category&&(r.facts as Row)?.checkout&&status(r)==="Active").map(r=>({name:String(r.supply_key)+" · v"+r.version+((r.facts as Row).irnRequired?" · IRN required":""),id:String(r.id)}))}
       policies={action==="tax"?table.data?.filter(row=>row.facts&&(row.facts as Row).policy&&status(row)==="Active"&&row.approved_by&&row.prepared_by&&row.approved_by!==row.prepared_by).map(amend):undefined}
       seed={start?.action===action&&start.section===section?start.values:undefined}
       disabled={!session||readiness.data?.financeWrites!==true||(action==="issue"&&readiness.data?.invoiceIssue!==true)}
       execute={can("finance.execute")} approve={can("finance.approve")} onSave={()=>{if(section==="tax"){filter("");void cache.invalidateQueries({queryKey:["partner-finance"]})}void table.refetch();if(selected&&endpoint.startsWith("settlements"))void detail.refetch();}}/>;
       return section!=="tax"?form:<Dialog open key={action} onOpenChange={open=>{if(!open)begin(undefined)}}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
         <DialogTitle>{start?.values.focused||operations[action][0]}</DialogTitle>
         <DialogDescription>{start?.values.focused?"Changes require Finance approval. Existing orders keep their original treatment.":"Review the selected tax record."}</DialogDescription>
         {form}
        </DialogContent>
       </Dialog>
      })}
     {!!actions[section]&&!available.length&&session&&<p className="text-sm">View only. Ask your Finance administrator for the role required to prepare or review records.</p>}
     {!!table.data?.length&&<div className="flex flex-wrap items-center justify-between gap-2 pt-3"><h2 id="finance-records" className="scroll-mt-24 font-semibold">Recent records · {table.data.length}</h2>
       <input className="rounded-lg border bg-background p-2 text-sm" aria-label="Search recent records" placeholder="Search by name, ID or status" value={search} onChange={e=>filter(e.target.value)}/></div>}
     {search.trim()&&!!table.data?.length&&!table.data.some(row=>(JSON.stringify(row)+" "+status(row)).toLowerCase().includes(search.trim().toLowerCase()))&&<p role="status" className="text-sm">No matching records. <button className="underline" onClick={()=>filter("")}>Clear search</button></p>}
     {table.data?.filter(row=>(JSON.stringify(row)+" "+status(row)).toLowerCase().includes(search.trim().toLowerCase())).map((row,i)=>{
      const id=String(row.id||""),state=status(row),own=[row.prepared_by,row.created_by,row.maker_id].includes(session?.id);
      const pending=section==="tax"&&awaitingReview(row);
      const solo=pending&&soloTest(row);
      const replacements:string[]=(row.facts as any)?.automatic?.replaces??[];
      const rule={id,ruleTitle:String(row.supply_key)+" · v"+row.version};
      const button=(key:string,title:string,values:Values={id})=>available.includes(key)&&<Button size="sm" variant="outline" onClick={()=>begin({section,action:key,values,serial:Date.now()})}>{title}</Button>;
      return <article id={section==="tax"?"gst-rule-"+id:undefined} tabIndex={section==="tax"?-1:undefined} className="space-y-3 rounded-xl border bg-card p-4 focus:ring-2 focus:ring-primary" key={id||i}>
       <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="break-all font-semibold">{String(row.supply_key||row.invoice_number||row.run_reference||row.payee_id||row.order_id||row.code||row.source_key||title)}{row.version!=null?" · v"+row.version:""}</h3>
        {Boolean((row.facts as Row)?.policy)&&<span className="text-sm">{(row.facts as Row)?.automatic?"Automatic policy":"Shared policy · requires Partner application"}</span>}
        {Boolean((row.facts as Row)?.binding)&&<span className="text-sm">Partner application</span>}
        <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium capitalize">{state}</span></div>
       {replacements.length>0&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">For matching orders during these dates this policy replaces {replacements.map(id=>{
         const old=table.data?.find(r=>r.id===id);
         return old?String(old.supply_key)+" v"+old.version+" (IRN "+((old.facts as Row)?.irnRequired?"required":"not required")+")":id;
       }).join(", ")}. Check the new invoice decision before approval.</p>}
       <div className="flex flex-wrap gap-x-5 gap-y-2 break-all text-sm">{["issuer_name","rate_bps","valid_from","valid_until","kind","period_start","period_end","total_paise","statements","revision","code"].filter(k=>row[k]!=null).map(k=><span key={k}><span className="text-muted-foreground">{label(k)} </span>{cell(k,row[k])}</span>)}</div>
       {pending&&<div className="flex flex-wrap gap-2">
        {own?button("cancel","Withdraw submission",rule):<>{button("review","Review or reject",rule)}{button("approveTax","Approve rule",rule)}</>}
        {solo&&button("approveTax","QA test approval",{...rule,soloTest:"yes"})}
       </div>}
       {section==="tax"&&state==="Active"&&!!(row.facts as Row)?.checkout&&<Link className="underline" href={path+"?view=bill-preview"}>Test bill</Link>}
       {own&&!solo&&["Submitted for review","Under review","Prepared","awaiting approval","frozen"].includes(state)&&<p className="text-sm text-muted-foreground">A different Finance operator must review this record.</p>}
       <details><summary className="cursor-pointer text-sm font-semibold text-primary">View details and history</summary>
        <div className="my-3">{factsView(row)}</div>
        <div className="flex flex-wrap gap-2">
         {row.evidence!=null&&<Button variant="outline" onClick={()=>void download(String(row.evidence),true)}>Download evidence</Button>}
         {section==="tax"&&row.facts!=null&&<>
          {Boolean((row.facts as Row).policy)&&!(row.facts as Row).automatic&&state==="Active"&&button("tax","Apply to a verified Partner",{
            ...amend(row),scope:"checkout",policyId:id,policyName:String(row.supply_key),policyVersion:String(row.version),
            supplyKey:"",version:"1",until:String(row.valid_until||"")})}
          {available.includes("tax")&&<Button size="sm" variant="outline" onClick={()=>openPolicy(String(row.supply_key),String((row.facts as any).documentation?.template),String(row.category),row)}>Create new version</Button>}
         </>}
         {row.issued_at!=null?<Button onClick={()=>void download(id)}>Download PDF</Button>:!own&&button("issue","Review and issue")}
         {endpoint.startsWith("settlements")&&<><Button variant="outline" onClick={()=>setSelected(id)}>Open statement</Button>
          {!own&&button("statement","Review statement",{id,expectedRevision:String(row.revision)})}
          {button("replace","Replace statement",{id,expectedRevision:String(row.revision)})}</>}
         {section==="runs"&&!own&&state==="awaiting approval"&&button("approveRun","Review payout run")}
        </div>
       </details>
      </article>
     })}
    </section>}
    {detail.data&&<section className="rounded-lg border bg-card p-4"><h2 className="font-semibold">Frozen statement</h2>
      <p className="font-mono text-xs">{selected}</p>
      <p className="text-sm text-muted-foreground">{detail.data.statement.kind==="rider"?"Delivery earnings and recorded adjustments only.":"Food and delivery liabilities are separate from customer receipts."} Amounts are frozen at preparation. Check history for later payments.</p>
      <dl className="space-y-2 text-sm">{(detail.data.statement.snapshot as Row[]).map(line=><div key={String(line.kind)+":"+String(line.id)}><dt>{String(line.kind)} · {String(line.id)}</dt>
        <dd className="grid gap-1 sm:grid-cols-5">{([["Food",line.foodPaise],["Delivery",line.deliveryPaise],["Adjustments",line.adjustmentsPaise],
          ["Posted",line.paidPaise],["Outstanding",line.amountPaise]] as const).map(([name,amount])=>
            <span key={name}><span className="text-muted-foreground">{name}</span> {cell("amount_paise",amount)}</span>)}</dd></div>)}</dl>
      <h3 className="mt-3 font-medium">Approval history</h3><ul className="text-sm">{detail.data.history.map(event=><li key={String(event.revision)}>
        {String(event.revision)} · {String(event.state)} · {String(event.actor_id)} · {cell("created_at",event.created_at)} · {String(event.reference)}</li>)}</ul></section>}
    {detail.isError&&<p role="alert">The statement detail could not be loaded.</p>}
    {message&&<p role="alert">{message}</p>}
  </div></AdminLayout>;
}
