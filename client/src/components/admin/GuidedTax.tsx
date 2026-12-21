import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import api from "@/lib/apiClient";
import {Button} from "@/components/ui/button";
import {payload,split,type Values} from "@/lib/financeTemplates";

type Partner={chefId:string;name:string;partnerType:string;version?:string;status:string;constitution?:string;registration?:string;stateCode?:string};
type Item={id:string;name:string;chefId:string};
const base="/api/admin/business-finance";
const input="block mt-1 border rounded-md p-2 w-full bg-background";
export function GuidedTax({policies,create,saved,disabled}:{policies:Values[];create? :()=>void;saved:()=>void;disabled:boolean}){
 const [kind,type]=useState("HOME_CHEF"),[ids,choose]=useState<string[]>([]),[policy,pick]=useState("");
 const [items,select]=useState<string[]>([]),[pins,area]=useState(""),[report,category]=useState("");
 const [preview,review]=useState<Values[]>([]),[busy,lock]=useState(false),[message,notify]=useState("");
 const profiles=useQuery({queryKey:[base,"guided"],queryFn:async()=>(await api.get<{day:string;rows:Partner[]}>(base+"/partner-overview")).data});
 const menu=useQuery({queryKey:["gst-preview-menu"],enabled:!!ids.length,queryFn:async()=>(await api.get<Item[]>("/api/products")).data});
 const partners=(profiles.data?.rows||[]).filter(p=>p.partnerType===kind);
 const selected=partners.filter(p=>ids.includes(p.chefId));
 const eligible=policies.filter(p=>p.template==="food"&&p.issuerRole!=="partner"&&p.tcs==="not_applicable"&&
   (p.partnerType===kind||p.partnerType==="both")&&selected.length>0&&selected.every(x=>x.version&&x.status==="Verified"&&x.registration===p.registration&&x.constitution===p.constitution&&x.stateCode===p.stateCode));
 const rule=eligible.find(p=>p.policyId===policy);
 const products=(menu.data||[]).filter(x=>ids.includes(x.chefId));
 const toggle=(list:string[],id:string)=>list.includes(id)?list.filter(x=>x!==id):[...list,id];
 function reset(next:string[]){choose(next);pick("");select([]);category("");area("");notify("")}
 function check(){
   notify("");
   if(!rule||!profiles.data||selected.length!==ids.length||!ids.length)return notify("Select verified Partners and a matching policy.");
   const codes=split(pins);
   if(!codes.length||codes.length>400||new Set(codes).size!==codes.length||codes.some(x=>!/^\d{6}$/.test(x))||!report.trim())return notify("Enter distinct six-digit delivery PINs and the reviewed reporting category.");
   const rows=selected.map(p=>({...rule,chefId:p.chefId,profileVersion:p.version!,from:profiles.data!.day,
     supplyKey:"Food "+p.name.slice(0,42)+" "+Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join(""),reportingCategory:report.trim(),pincodes:pins,
     productIds:products.filter(x=>x.chefId===p.chefId&&items.includes(x.id)).map(x=>x.id).join(",")}));
   if(rows.some(r=>!r.productIds||split(r.productIds).length>400))return notify("Choose between 1 and 400 items for each Partner.");
   review(rows);
 }
 async function submit(){
   lock(true);let count=0;
   try{
     for(const row of preview){if(create) await api.post(base+"/tax-rules",payload("tax",row));
       else await api.post(base+"/tax-applications",{
         binding:{policyId:row.policyId,policyVersion:Number(row.policyVersion),profileVersion:row.profileVersion},
         chefId:row.chefId,productIds:split(row.productIds),pincodes:split(row.pincodes),reportingCategory:row.reportingCategory
       });
       count++}
     reset([]);notify(count+" submitted for independent approval. Checkout is unchanged.");
   }catch(e:any){notify(count+" submitted. "+(e.response?.data?.message||"Check recent records before retrying.")+" Review the remaining Partners.");choose(preview.slice(count).map(x=>x.chefId))}
   finally{review([]);lock(false);saved()}
 }
 return <section className="space-y-4 rounded-xl border bg-card p-5 text-sm">
  <h2 className="text-lg font-semibold">Apply approved food GST</h2>
  <p>Use one approved policy across matching kitchens. Each kitchen receives its own review request.</p>
  {!policies.length&&<div className="rounded-lg bg-orange-50 p-4 text-orange-950">No active shared policy in recent records. Finance must first verify the classification, issuer and official notification. {create&&<Button variant="outline" disabled={disabled} onClick={create}>Prepare shared food policy</Button>}</div>}
  {profiles.isError?<p role="alert">Could not load billing profiles.</p>:profiles.isPending?<p>Checking Partners…</p>:<>
  <fieldset disabled={busy||!!preview.length} className="space-y-4">
   <label className="block font-semibold">1. Partner type<select className={input} value={kind} onChange={e=>{type(e.target.value);reset([])}}><option value="HOME_CHEF">Home Chef</option><option value="RESTAURANT">Restaurant / Hotel</option></select></label>
   <h3 className="font-semibold">2. Choose kitchens</h3>
   {partners.map(p=><label key={p.chefId} className="block rounded-lg border p-3"><input type="checkbox" disabled={!p.version||p.status!=="Verified"} checked={ids.includes(p.chefId)} onChange={()=>reset(toggle(ids,p.chefId))}/> {p.name} · {p.status}</label>)}
   {!partners.length&&<p>No Partners of this type.</p>}
   {!!ids.length&&<>
    <label className="block font-semibold">3. Approved policy<select className={input} value={policy} onChange={e=>{pick(e.target.value);select([])}}><option value="">Choose a policy</option>{eligible.map(p=><option key={p.policyId} value={p.policyId}>{p.policyName} · {p.classificationCode} · {p.rate}%</option>)}</select></label>
    {!eligible.length&&<p>No common policy for this business structure, registration and state. Partner-issued invoices need individual Finance review.</p>}
   </>}
   {rule&&<>
    <h3 className="font-semibold">4. Verified Partner profiles</h3>
    {selected.map(p=><p key={p.chefId}>{p.name} · {p.constitution} · {p.registration} · State {p.stateCode}</p>)}
    <h3 className="font-semibold">5. Confirm billing coverage</h3>
    <p>{rule.policyName} · v{rule.policyVersion} · through {rule.until?"the day before "+rule.until:"an open end date"}. Issuer: {rule.name}. {rule.section95==="yes"?"Operator responsible under section 9(5).":"Responsibility follows the approved policy."}</p>
    <label className="block">Reviewed delivery PINs, separated by commas<input className={input} value={pins} onChange={e=>area(e.target.value)}/></label>
    <label className="block">Reporting category from Finance<input className={input} value={report} onChange={e=>category(e.target.value)}/></label>
    <p>Only include items under this classification. Check delivery and platform fees separately before approval.</p>
    <Button variant="outline" onClick={()=>select(products.map(x=>x.id))}>Select all {products.length} items</Button> <Button variant="ghost" onClick={()=>select([])}>Clear</Button>
    {menu.isError&&<p role="alert">Menu unavailable.</p>}
    {selected.map(p=><div key={p.chefId}><strong>{p.name}</strong>{products.filter(x=>x.chefId===p.chefId).map(x=><label className="block py-1" key={x.id}><input type="checkbox" checked={items.includes(x.id)} onChange={()=>select(toggle(items,x.id))}/> {x.name}</label>)}</div>)}
   </>}
  </fieldset>
  {!!preview.length?<div className="space-y-2 rounded-xl bg-muted p-4"><h3 className="font-semibold">6. Review before submission</h3>
   {preview.map(r=><p key={r.chefId}>{partners.find(p=>p.chefId===r.chefId)?.name} · {split(r.productIds).length} items · {r.rate}% {r.inclusive==="yes"?"included":"added"} from {r.from} · {r.reference}</p>)}
   <Button disabled={busy} variant="outline" onClick={()=>review([])}>Edit selection</Button> <Button disabled={disabled||busy||!rule} onClick={submit}>Submit for approval</Button></div>:rule&&<Button disabled={disabled} onClick={check}>Preview requests</Button>}
  </>}
  {message&&<p role="status">{message}</p>}
 </section>
}
