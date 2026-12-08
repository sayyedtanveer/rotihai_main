import { GstBillPreview, GstOfficialSources } from "@/components/admin/GstBillingWorkspace";
import { routeCapability } from "@shared/adminCapabilities";
import { useVerifiedAdminSession } from "@/hooks/useAdminAuth";
import { useState, type FormEvent } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link, useSearch } from "wouter";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { Button } from "@/components/ui/button";
import api from "@/lib/apiClient";

const base="/api/admin/business-finance";
const path="/admin/business-finance";
const groups=[
  {label:"GST & billing",views:[
    ["gst-overview","GST Overview","tax-rules"],["bill-preview","Bill Preview","checkout-preview"],
    ["official-updates","Official Updates","official-sources"],
    ["tax","Tax Rules","tax-rules"],["customer","Customer Invoices","invoices?kind=customer"],
    ["commission","Partner Commission Invoices","invoices?kind=commission"],["notes","Credit/Debit Notes","invoices?kind=notes"],
    ["invoice-errors","Invoice Exceptions","exceptions?area=invoice"],["gst-errors","GST Reporting Exceptions","exceptions?area=gst"],
  ]},
  {label:"Settlement & payouts",views:[
    ["partner","Partner Statements","settlements?kind=partner"],["rider","Rider Statements","settlements?kind=rider"],
    ["runs","Payout Runs","payout-runs"],["reconciliation","Reconciliation Exceptions","exceptions?area=settlement"],
    ["history","Payment History","settlements?view=history"],
  ]},
] as const;
type Row=Record<string,unknown>;
const columnLabels:Record<string,string>={total_paise:"Amount (INR)",payee_id:"Payee ID",actor_id:"Decision by",
  period_start:"Period start",period_end:"Period end",issuer_gstin:"Issuer GSTIN",order_id:"Order ID"};
const label=(key:string)=>columnLabels[key]??key.replaceAll("_"," ").replace(/^./,value=>value.toUpperCase());
const cell=(key:string,value:unknown)=>{
  if(value==null)return "—";
  if(key==="checkout" && typeof value==="object") {
    const checkout=value as {charge?:string;productIds?:string[];pincodes?:string[];placeOfSupply?:string};
    return [checkout.charge,checkout.productIds?.length ? checkout.productIds.length+" products" : undefined,
      checkout.pincodes?.length ? checkout.pincodes.length+" delivery PIN codes" : undefined,
      checkout.placeOfSupply ? "place of supply "+checkout.placeOfSupply : undefined].filter(Boolean).join(" · ");
  }
  if(key==="rate_bps")return Number(value)/100+"%";
  if(key==="inclusive")return String(value)==="true"?"Included":"Added";
  if(key.endsWith("_paise"))return (Number(value)/100).toLocaleString("en-IN",{style:"currency",currency:"INR"});
  if(key.endsWith("_at") && typeof value==="string" && Number.isFinite(Date.parse(value))) {
    return new Date(value).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"});
  }
  return String(value);
};
type Operation={ label:string; route:string; fields:string; simple?: {key:string; label:string; list?:boolean; number?:boolean; choices?: readonly string[]}[]; };
const issueDocument:Operation={label:"Issue document",route:"/invoices/:id/issue",fields:"Select the approved series for this draft.",
  simple:[{key:"series",label:"Approved series"}]};
const revisionField={key:"expectedRevision", label:"Current revision", number:true};
const referenceField={key:"reference", label:"Decision reference"};
const reviewStatement:Operation={
  label:"Review or reconcile statement",route:"/settlements/:id/actions",fields:"Use the latest revision from the approval history.",
  simple:[revisionField,{key:"action",label:"Decision",choices:["approve","hold","fail","reconcile_paid"]},referenceField],
};
const replaceStatement:Operation={
  label:"Replace a frozen statement",route:"/settlements/:id/supersede",fields:"Use the latest revision and an approved source adjustment reference.",
  simple:[revisionField,referenceField],
};
const forms:Partial<Record<string,Operation[]>>={
  tax:[
    {label:"Prepare GST rule",route:"/tax-rules",fields:"Supply key, version, effective dates and approved supply/issuer facts"},
    {label:"Record independent GST approval",route:"/tax-rules/:id/approve",fields:"Record the legal decision for this rule version.",
      simple:[{key:"reference",label:"Legal approval reference"}]},
  ],
  customer:[
    {label:"Prepare customer invoice",route:"/invoices",fields:"Saved order ID, supply date, place of supply, jurisdiction and classification keys"},
    issueDocument,
  ],
  commission:[{label:"Prepare commission invoice",route:"/invoices/commercial-adjustment",fields:"Order, approved commission rule, partner GST record and contract evidence"},issueDocument],
  notes:[
    {label:"Prepare credit note",route:"/invoices/:id/credit-note",fields:"Link the issued invoice to the recorded refund.",
      simple:[{key:"refundId",label:"Confirmed refund ID"}]},
    {label:"Prepare debit note",route:"/invoices/commercial-adjustment",fields:"Original invoice, approved adjustment rule and evidence"},
    {...issueDocument,label:"Issue note"},
  ],
  partner:[{label:"Freeze Partner statement",route:"/settlements",fields:"Payee, period, and existing Partner liability references"},reviewStatement,replaceStatement],
  rider:[{label:"Freeze Rider statement",route:"/settlements",fields:"Payee, period, and existing Rider liability references"},reviewStatement,replaceStatement],
  runs:[{label:"Create payout run",route:"/payout-runs",fields:"Enter the IDs of independently approved statements, one per line.",
      simple:[{key:"reference",label:"Run reference"},{key:"statementIds",label:"Statement IDs",list:true}]},
    {label:"Approve payout run",route:"/payout-runs/:id/approve",fields:"Review the independently approved member statements.",
      simple:[referenceField]},reviewStatement],
};

function CommandForm({operation,disabled,onSave}: {operation:Operation;disabled:boolean;onSave:()=>void}) {
  const [identifier,setIdentifier]=useState(""),[body,setBody]=useState(""),[issue,setIssue]=useState("");
  const [values,setValues]=useState<Record<string,string>>({});
  const command=useMutation({mutationFn:async (input:{id:string;body:unknown})=>(
    await api.post(base+operation.route.replace(":id",encodeURIComponent(input.id)),input.body)).data,
    onSuccess:()=>{setBody("");setValues({});onSave();}});
  function submit(event:FormEvent){
    event.preventDefault();
    try{
      const input=operation.simple ? Object.fromEntries(operation.simple.map(field=>{
        const value=values[field.key]?.trim()??"";
        return [field.key,field.list ? value.split(/\s+/).filter(Boolean) : field.number ? Number(value) : value];
      })) : JSON.parse(body);
      if(input===null || typeof input!=="object" || Array.isArray(input)) throw Error();
      setIssue("");command.mutate({id:identifier.trim(),body:input});
    }catch{setIssue("Enter the reviewed Finance request as a JSON object.");}
  }
  return <details className="rounded-lg border bg-card p-4"><summary className="cursor-pointer font-medium">{operation.label}</summary>
    <form className="mt-3 grid gap-3" onSubmit={submit}>
      <p className="text-sm text-muted-foreground">{operation.fields}</p>
      {operation.route.includes(":id")&&<label className="grid gap-1 text-sm">Record ID<input required value={identifier}
        className="rounded-md border bg-background p-2" onChange={event=>setIdentifier(event.target.value)} /></label>}
      {operation.simple ? operation.simple.map(field=><label key={field.key} className="grid gap-1 text-sm">{field.label}
        {field.list ? <textarea required rows={4} value={values[field.key]??""} className="rounded-md border bg-background p-2"
          onChange={event=>setValues({...values,[field.key]:event.target.value})} /> :
          field.choices ? <select required value={values[field.key]??""} className="rounded-md border bg-background p-2"
            onChange={event=>setValues({...values,[field.key]:event.target.value})}>
            <option value="">Select a decision</option>{field.choices.map(choice=><option key={choice} value={choice}>{label(choice)}</option>)}
          </select> : <input required type={field.number?"number":"text"} min={field.number?1:undefined}
            value={values[field.key]??""} className="rounded-md border bg-background p-2"
            onChange={event=>setValues({...values,[field.key]:event.target.value})} />}
      </label>) : <label className="grid gap-1 text-sm">Reviewed request<textarea required value={body} rows={5}
        className="rounded-md border bg-background p-2 font-mono" onChange={event=>setBody(event.target.value)} /></label>}
      <Button className="justify-self-start" disabled={disabled||command.isPending}>{operation.label}</Button>
      {(issue||command.isError)&&<p role="alert" className="text-sm text-destructive">{issue||command.error?.message}</p>}
      {command.isSuccess&&<p role="status" className="text-sm">Recorded {String(command.data?.number??command.data?.id??command.data?.state??"")}</p>}
    </form>
  </details>;
}

export default function AdminBusinessFinance(){
  const { data: session } = useVerifiedAdminSession();
  const requestedView=new URLSearchParams(useSearch()).get("view");
  const [section,title,endpoint]=groups.flatMap(group=>[...group.views]).find(view=>view[0]===requestedView)??groups[0].views[0];
  const [selected,setSelected]=useState<string>(),[message,setMessage]=useState("");
  const readiness=useQuery({queryKey:["/api/admin/business-operations/status"],retry:false,queryFn:async()=>(
    await api.get<{financeWrites?:boolean;invoiceIssue?:boolean}>("/api/admin/business-operations/status")).data});
  const specialized=section==="bill-preview"||section==="official-updates";
  const table=useQuery({queryKey:[base,endpoint],enabled:!specialized,retry:false,queryFn:async()=>(
    await api.get<{rows:Row[]}>(base+"/"+endpoint)).data.rows});
  const detail=useQuery({queryKey:[base,"statement",selected],enabled:!!selected&&endpoint.startsWith("settlements"),
    queryFn:async()=> (await api.get<{statement:Row;history:Row[]}>(base+"/settlements/"+selected)).data});
  const columns=table.data?.length?Object.keys(table.data[0]).filter(key=>key!=="id"):[];
  async function download(id:string){
    try{
      const file=await api.get<Blob>(base+"/invoices/"+id+"/pdf",{responseType:"blob"});
      const url=URL.createObjectURL(file.data);
      const a=document.createElement("a");a.href=url;a.download="rotihai-invoice.pdf";a.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch{setMessage("The issued PDF could not be downloaded.");}
  }
  return <AdminLayout><div className="mx-auto w-full max-w-screen-2xl space-y-5 p-4 sm:p-6">
    <header className="rounded-2xl border bg-gradient-to-br from-orange-100 to-card p-5 dark:from-orange-950 sm:p-7">
      <p className="mb-2 text-sm font-semibold text-orange-900 dark:text-orange-200">Finance</p>
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
    </header>
    <nav className="space-y-3" aria-label="Finance">
      {groups.map(group=><div key={group.label} className="space-y-2"><h2 className="text-sm font-medium">{group.label}</h2>
        <div className="flex flex-wrap gap-2">{group.views.map(([key,name])=><Link key={key} href={path+"?view="+key}
          onClick={()=>{setSelected(undefined);setMessage("");}} aria-current={key===section?"page":undefined}
          className={key===section?"rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground":"rounded-md border px-3 py-2 text-sm hover:bg-muted"}>{name}</Link>)}</div></div>)}
    </nav>
    {!!forms[section]?.length&&readiness.data?.financeWrites!==true&&
      <p className="rounded-lg border p-4 text-sm">Finance writes require the approved development or test configuration and a named permission.</p>}
    {forms[section]?.some(operation=>operation.route.endsWith("/issue"))&&readiness.data?.financeWrites===true&&
      readiness.data.invoiceIssue!==true&&<p className="rounded-lg border p-4 text-sm">Invoice issuance is disabled.</p>}
    {section==="runs"&&<p className="text-sm text-muted-foreground">Runs group independently approved statements. Payment status comes from reconciliation in the existing payout paths.</p>}
    {section==="bill-preview"&&<GstBillPreview/>}
    {section==="official-updates"&&<GstOfficialSources/>}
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
    {table.data?.length===0&&<div className="rounded-lg border bg-card p-4 text-sm"><p className="font-medium">There are no records in this view.</p>
      <p className="mt-1 text-muted-foreground">{forms[section]?.length ? "Use the actions below when a reviewed source record is ready." : "Return here after a transaction produces a record or an exception."}</p></div>}
    {!!table.data?.length&&<div className="max-w-full overflow-x-auto rounded-lg border bg-card" tabIndex={0} role="region" aria-label={title+" table"}><table className="min-w-full text-left text-sm">
      <caption className="sr-only">{title}</caption>
      <thead className="border-b"><tr>{columns.map(key=><th key={key} scope="col" className="whitespace-nowrap p-3">{label(key)}</th>)}<th scope="col" className="p-3">Action</th></tr></thead>
      <tbody>{table.data.map((row,index)=><tr className="border-b last:border-0" key={String(row.id??row.source_key)+":"+index}>
        {columns.map(key=><td className="p-3" key={key}>{cell(key,row[key])}</td>)}
        <td className="p-3">{row.issued_at&&row.id!=null?<Button variant="outline" size="sm" onClick={()=>void download(String(row.id))}>PDF</Button>:
          endpoint.startsWith("settlements")?<Button variant="outline" size="sm" onClick={()=>setSelected(String(row.id))}>Open</Button>:
          row.id!=null?<code className="text-xs">{String(row.id)}</code>:"—"}</td>
      </tr>)}</tbody></table></div>}
    {detail.data&&<section className="rounded-lg border bg-card p-4"><h2 className="font-semibold">Frozen statement</h2>
      <p className="font-mono text-xs">{selected}</p>
      <dl className="space-y-2 text-sm">{(detail.data.statement.snapshot as Row[]).map(line=><div key={String(line.kind)+":"+String(line.id)}><dt>{String(line.kind)} · {String(line.id)}</dt>
        <dd className="grid gap-1 sm:grid-cols-5">{([["Food",line.foodPaise],["Delivery",line.deliveryPaise],["Adjustments",line.adjustmentsPaise],
          ["Posted",line.paidPaise],["Outstanding",line.amountPaise]] as const).map(([name,amount])=>
            <span key={name}><span className="text-muted-foreground">{name}</span> {cell("amount_paise",amount)}</span>)}</dd></div>)}</dl>
      <h3 className="mt-3 font-medium">Approval history</h3><ul className="text-sm">{detail.data.history.map(event=><li key={String(event.revision)}>
        {String(event.revision)} · {String(event.state)} · {String(event.reference)}</li>)}</ul></section>}
    {detail.isError&&<p role="alert">The statement detail could not be loaded.</p>}
    {message&&<p role="alert">{message}</p>}
    {forms[section]?.filter(operation => {
      if (!session?.managed) return true;
      if (operation.route.endsWith("/actions")) return session.permissions?.some(key => key === "finance.approve" || key === "finance.execute");
      const capability=routeCapability("POST",base+operation.route);
      return capability && session.permissions?.includes(capability);
    }).map(operation=><CommandForm key={section+operation.label} operation={operation}
      disabled={readiness.data?.financeWrites!==true||(operation.route.endsWith("/issue")&&readiness.data?.invoiceIssue!==true)} onSave={()=>void table.refetch()} />)}
  </div></AdminLayout>;
}
