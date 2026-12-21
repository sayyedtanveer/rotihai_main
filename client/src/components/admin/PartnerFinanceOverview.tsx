import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import api from "@/lib/apiClient";

type Summary={
  day:string; exceptions:{area:string;count:number}[];
  rows:{chefId:string;name:string;partnerType:string;status:string;active:boolean;charges:string[]}[];
  invoices:{issued:number;pending:number;adjustments:number};
  statements:{kind:string;state:string;amount:string;count:number}[];
  transactions:{party:string;gst:string;taxable:string;orders:number}[];
};
const money=(paise:string)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(Number(paise)/100);
const input="rounded-md border bg-background p-2 min-w-0 text-sm";
export function PartnerFinanceOverview(){
 const [draft,set]=useState<Record<string,string>>({});
 const [params,apply]=useState<Record<string,string>>({});
 const [status,filter]=useState("");
 const [choices,remember]=useState<Summary["rows"]>([]);
 const query=useQuery({queryKey:["partner-finance",params],retry:false,queryFn:async()=>
    (await api.get<Summary>("/api/admin/business-finance/partner-overview",{params})).data});
 const data=query.data;
 const rows=data?.rows??[];
 const visible=rows.filter(r=>!status||r.status===status);
 const select=(key:string,label:string,options:string[])=><label className="grid min-w-0 gap-1">{label}
   <select className={input} value={draft[key]||""} onChange={e=>set({...draft,[key]:e.target.value})}>
     <option value="">All</option>{options.map(x=><option key={x} value={x}>{x.replaceAll("_"," ")}</option>)}
   </select></label>;
 return <section className="space-y-4 rounded-xl border bg-card p-4 text-sm">
   <h2 className="text-lg font-semibold">Partner billing readiness</h2>
   <p>Check the Partner’s verified business details first. Approved charges show the current rules. Preview a specific basket to check its menu items, fees and delivery PIN.</p>
   <form className="grid grid-cols-1 gap-3 sm:grid-cols-3" onSubmit={e=>{
     e.preventDefault(); if(!params.partner&&data)remember(rows);
     filter(""); apply(Object.fromEntries(Object.entries(draft).filter(([,x])=>x)));
   }}>
    <label className="grid gap-1">Partner<select className={input} value={draft.partner||""} onChange={e=>set({...draft,partner:e.target.value})}>
      <option value="">All Partners</option>{(params.partner?choices:rows).map(r=><option key={r.chefId} value={r.chefId}>{r.name}</option>)}</select></label>
    {["from","until"].map(key=><label className="grid gap-1" key={key}>{key==="from"?"Created from":"Created through"}
     <input type="date" min={key==="until"?draft.from:undefined} className={input} value={draft[key]||""} onChange={e=>set({...draft,[key]:e.target.value})}/></label>)}
    {select("document","Invoice type",["customer","commission","credit","debit"])}
    {select("payment","Order payment",["paid","confirmed","pending","pending_verification"])}
    {select("settlement","Statement status",["approved","frozen","held","paid","failed","superseded"])}
    <div className="flex gap-3"><button className="rounded-md bg-primary px-3 py-2 text-primary-foreground">Apply filters</button>
    <button type="button" onClick={()=>{set({});apply({});filter("")}}>Reset</button></div>
   </form>
   <p className="text-muted-foreground">Dates apply to financial records. Invoice, order and statement filters apply to their own totals. Select all Partners to include Rider statements.</p>
   {query.isPending?<p role="status">Checking records…</p>:!data?<p role="alert">Unable to load Finance records. <button className="underline" onClick={()=>void query.refetch()}>Retry</button></p>:<>
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
     {Object.entries({"Active Partners":rows.filter(r=>r.active).length,"Verified profiles":rows.filter(r=>r.status==="Verified").length,
       "Needs attention":rows.filter(r=>r.status!=="Verified").length,"Expired":rows.filter(r=>r.status==="Expired").length})
       .map(([k,n])=><div key={k} className="rounded-lg bg-muted p-3">{k}<strong className="block text-xl">{n}</strong></div>)}
    </div>
    <label>Profile status <select className={input} value={status} onChange={e=>filter(e.target.value)}><option value="">All</option>
     {[...new Set(rows.map(r=>r.status))].map(s=><option key={s}>{s}</option>)}</select></label>
    <div className="max-h-80 overflow-auto"><table className="w-full text-left"><thead className="sticky top-0 bg-card"><tr>
      <th>Partner</th><th>Profile today</th><th>Approved charges</th><th>Next step</th></tr></thead>
      <tbody>{visible.map(r=><tr className="border-t" key={r.chefId}><td className="py-3 pr-2">{r.name}<small className="block">{r.partnerType==="HOME_CHEF"?"Home Chef":r.partnerType==="RESTAURANT"?"Restaurant / Hotel":"Check type"}</small></td>
       <td>{r.status}</td><td>{r.charges.join(", ")||"None"}</td>
       <td>{r.status!=="Verified"?<a className="underline" href="/admin/onboarding-drafts">Check onboarding</a>:r.charges.includes("food")?
        <a className="underline" href={"?view=bill-preview&partner="+encodeURIComponent(r.chefId)}>Preview bill</a>:
        <a className="underline" href="?view=tax">Review tax rules</a>}</td></tr>)}</tbody></table>
       {!visible.length&&<p>No matching Partner profiles.</p>}</div>
    <p>Current exceptions across all Partners and dates · {data.exceptions.length?data.exceptions.map(x=>x.area+" "+x.count).join(" · "):"None recorded"}. <a className="underline" href="?view=invoice-errors">Investigate issues</a></p>
    <h3 className="font-semibold">Invoices</h3>
    <p>{data.invoices.issued} issued · {data.invoices.pending} awaiting issue · {data.invoices.adjustments} adjustments included</p>
    <h3 className="font-semibold">Order GST by liable party</h3>
    <p>Original order snapshots before refunds. These amounts do not establish tax remitted or revenue.</p>
    {data.transactions.map(t=><p key={t.party}>{t.party} · {t.orders} orders · Taxable {money(t.taxable)} · GST {money(t.gst)}</p>)}
    {!data.transactions.length&&<p>No matching GST snapshots.</p>}
    <h3 className="font-semibold">Statement balances at freeze</h3>
    {data.statements.map(s=><p key={s.kind+s.state} className="capitalize">{s.kind} · {s.state} · {s.count} statements · {money(s.amount)}</p>)}
    {!data.statements.length&&<p>No matching statements.</p>}
   </>}
 </section>
}
