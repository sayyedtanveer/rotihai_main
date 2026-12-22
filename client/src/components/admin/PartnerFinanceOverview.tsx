import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import api from "@/lib/apiClient";

type Summary={
  enforcing?:boolean;day:string; exceptions:{area:string;count:number}[];
  rows:{chefId:string;name:string;partnerType:string;status:string;active:boolean;charges:string[];registration?:string;coverage?:{issues:string[];warnings:string[];policies:string[];legacy:boolean;delivery:boolean;platform:boolean;products:number;pins:number}}[];
  invoices:{issued:number;pending:number;adjustments:number};
  statements:{kind:string;state:string;amount:string;count:number}[];
  transactions:{party:string;gst:string;taxable:string;orders:number}[];
};
const money=(paise:string)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(Number(paise)/100);
const input="rounded-md border bg-background p-2 min-w-0 text-sm";
export function PartnerFinanceOverview({issuesOnly=false}:{issuesOnly?:boolean}){
 const [draft,set]=useState<Record<string,string>>({});
 const [params,apply]=useState<Record<string,string>>({});
 const [status,filter]=useState("");
 const [choices,remember]=useState<Summary["rows"]>([]);
 const query=useQuery({queryKey:["partner-finance",params],retry:false,queryFn:async()=>
    (await api.get<Summary>("/api/admin/business-finance/partner-overview",{params})).data});
 const data=query.data;
 const rows=data?.rows??[];
 const ready=(r:Summary["rows"][number])=>r.status==="Verified"&&r.coverage?.issues.length===0;
 const visible=rows.filter(r=>(!status||r.status===status)&&(!issuesOnly||!ready(r)||r.coverage?.warnings.length));
 const [exportError,report]=useState("");
 async function exportTransactions(){
   report("");
   try{
    const lines:Record<string,string>[]=[];
    let cursor:{afterOrder:string;afterLine:number}|undefined;
    do{
      const result:{data:{lines:Record<string,string>[];next?:typeof cursor}}=await api.get("/api/admin/business-finance/partner-overview",{params:{...params,...cursor,export:"transactions"}});
      lines.push(...result.data.lines);
      cursor=result.data.next;
    }while(cursor);
    if(!lines.length){report("No saved GST lines match the filters.");return}
    const keys=Object.keys(lines[0]);
    download([keys,...lines.map(line=>keys.map(key=>String(line[key]??"")))],"order-gst-paise");
   }catch{report("Export unavailable. Choose a shorter date range or a single Partner and retry.")}
 }
 function exportRows(){
  download([["Partner","Type","Registration","Profile","Resolved policies","Issues"],...visible.map(r=>[r.name,r.partnerType,r.registration||"",r.status,r.coverage?.policies.join(" | ")||"",r.coverage?.issues.join(" | ")||""])],"gst-readiness")
 }
 function download(lines:string[][],name:string){
  const csv=lines.map(row=>row.map(x=>'"'+(/^[\s=+@-]/.test(x)?"'":"")+x.replaceAll('"','""')+'"').join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));
  const link=document.createElement("a");link.href=url;link.download=name+".csv";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 const select=(key:string,label:string,options:string[])=><label className="grid min-w-0 gap-1">{label}
   <select className={input} value={draft[key]||""} onChange={e=>set({...draft,[key]:e.target.value})}>
     <option value="">All</option>{options.map(x=><option key={x} value={x}>{x.replaceAll("_"," ")}</option>)}
   </select></label>;
 return <section className="space-y-4 rounded-xl border bg-card p-4 text-sm">
   <h2 className="text-lg font-semibold">{issuesOnly?"GST issues to resolve":"Partner tax readiness"}</h2>
   <p>{data?.enforcing?"Automatic coverage is enforced.":"Readiness preview · Automatic assignment is off. Existing checkout rules still apply."} Use Bill Preview to check a specific basket.</p>
   <form className="grid grid-cols-1 gap-3 sm:grid-cols-3" onSubmit={e=>{
     e.preventDefault(); if(!params.partner&&data)remember(rows);
     filter(""); apply(Object.fromEntries(Object.entries(draft).filter(([,x])=>x)));
   }}>
    <label className="grid gap-1">Partner<select className={input} value={draft.partner||""} onChange={e=>set({...draft,partner:e.target.value})}>
      <option value="">All Partners</option>{(params.partner?choices:rows).map(r=><option key={r.chefId} value={r.chefId}>{r.name}</option>)}</select></label>
    <details className="sm:col-span-2"><summary className="cursor-pointer py-2">Advanced filters for financial records</summary><div className="grid gap-3 sm:grid-cols-2">{["from","until"].map(key=><label className="grid gap-1" key={key}>{key==="from"?"Created from":"Created through"}
     <input type="date" min={key==="until"?draft.from:undefined} className={input} value={draft[key]||""} onChange={e=>set({...draft,[key]:e.target.value})}/></label>)}
    {select("document","Invoice type",["customer","commission","credit","debit"])}
    {select("payment","Order payment",["paid","confirmed","pending","pending_verification"])}
    {select("settlement","Statement status",["approved","frozen","held","paid","failed","superseded"])}
    </div><p className="mt-2 text-xs">Dates filter financial records by creation. Payment filters apply to orders. Invoice and statement filters affect their respective totals.</p></details><div className="flex gap-3"><button className="rounded-md bg-primary px-3 py-2 text-primary-foreground">Apply filters</button>
    <button type="button" onClick={()=>{set({});apply({});filter("")}}>Reset</button></div>
   </form>

   {query.isPending?<p role="status">Checking records…</p>:!data?<p role="alert">Unable to load Finance records. <button className="underline" onClick={()=>void query.refetch()}>Retry</button></p>:<>
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
     {Object.entries({"Active Partners":rows.filter(r=>r.active).length,"Tax ready Partners":rows.filter(ready).length,
       "Needs attention":rows.filter(r=>!ready(r)).length,"Expiring policies":new Set(rows.flatMap(r=>r.coverage?.warnings||[])).size})
       .map(([k,n])=><div key={k} className="rounded-lg bg-muted p-3">{k}<strong className="block text-xl">{n}</strong></div>)}
    </div>
    <label>Profile status <select className={input} value={status} onChange={e=>filter(e.target.value)}><option value="">All</option>
     {[...new Set(rows.map(r=>r.status))].map(s=><option key={s}>{s}</option>)}</select></label>
    <button className="ml-3 underline" onClick={exportRows}>Export coverage</button><div className="max-h-96 overflow-auto"><table className="w-full min-w-[860px] text-left [&_td]:px-2 [&_th]:px-2 [&_th]:py-2"><thead className="sticky top-0 bg-card"><tr>
      <th>Partner</th><th>Registration</th><th>Food</th><th>Delivery</th><th>Platform</th><th>Invoice</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>{visible.map(r=><tr className="border-t" key={r.chefId}><td className="py-3 pr-2">{r.name}<small className="block">{r.partnerType==="HOME_CHEF"?"Home Chef":r.partnerType==="RESTAURANT"?"Restaurant / Hotel":"Check type"}</small></td>
       <td>{r.registration||"Check profile"}</td>
       {(["food","delivery","platform"] as const).map(k=><td key={k}>{!r.coverage||r.status!=="Verified"?"Review":k!=="food"&&!r.coverage[k]?"—":r.coverage.issues.some(x=>x.startsWith(k))||!r.coverage.pins||!r.coverage.products?"Review":"Covered"}</td>)}
       <td>{ready(r)?"Mapped":"Review"}</td><td className="max-w-xs">
        <span className={ready(r)?"text-emerald-700":"text-amber-800"}>{ready(r)?"Ready":"Needs attention"}</span>
        {r.coverage?.legacy&&<small className="block">No individual rule</small>}
        <details><summary className="cursor-pointer text-xs underline">View applied policies</summary>
          <p>{r.status} · {r.coverage?.products} menu entries · {r.coverage?.pins} PINs</p>
          {[...r.coverage?.policies||[],...r.coverage?.warnings||[],...r.coverage?.issues||[]].map((s,i)=><p className="break-words py-1" key={i}>{s}</p>)}
        </details></td>
       <td>{r.status!=="Verified"?<a className="underline" href="/admin/onboarding-drafts">Check onboarding</a>:ready(r)||!r.coverage&&r.charges.includes("food")?
        <a className="underline" href={"?view=bill-preview&partner="+encodeURIComponent(r.chefId)}>Preview bill</a>:
        <a className="underline" href="?view=tax">Resolve issue</a>}</td></tr>)}</tbody></table>
       {!visible.length&&<p>No matching Partner profiles.</p>}</div>
    <p>Current exceptions across all Partners and dates · {data.exceptions.length?data.exceptions.map(x=>x.area+" "+x.count).join(" · "):"None recorded"}. <a className="underline" href="?view=gst-errors">Investigate issues</a></p>
    <details className="space-y-2"><summary className="cursor-pointer font-medium">Financial records and tax totals</summary><h3 className="font-semibold">Invoices</h3>
    <p>{data.invoices.issued} issued · {data.invoices.pending} awaiting issue · {data.invoices.adjustments} adjustments included</p>
    <h3 className="font-semibold">Order GST by liable party</h3>
    <button className="underline" onClick={exportTransactions}>Export order GST lines (paise)</button>
    {exportError&&<p role="status">{exportError}</p>}
    <p>Original order snapshots before refunds. These amounts do not establish tax remitted or revenue.</p>
    {data.transactions.map(t=><p key={t.party}>{t.party} · {t.orders} orders · Taxable {money(t.taxable)} · GST {money(t.gst)}</p>)}
    {!data.transactions.length&&<p>No matching GST snapshots.</p>}
    <h3 className="font-semibold">Statement balances at freeze</h3>
    {data.statements.map(s=><p key={s.kind+s.state} className="capitalize">{s.kind} · {s.state} · {s.count} statements · {money(s.amount)}</p>)}
    {!data.statements.length&&<p>No matching statements.</p>}</details>
   </>}
 </section>
}
