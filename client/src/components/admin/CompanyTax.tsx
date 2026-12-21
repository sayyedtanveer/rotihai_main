import {useQuery} from "@tanstack/react-query";
import {useState} from "react";
import api from "@/lib/apiClient";
import {Button} from "@/components/ui/button";
import {companyFields,legalChoices,stateChoices} from "@shared/taxChoices";
import type {Values} from "@/lib/financeTemplates";

const url="/api/admin/business-finance/company-tax";
export function useCompany(enabled=true){
 return useQuery({queryKey:[url],enabled,retry:false,queryFn:async()=>
   (await api.get<{profile?:Values;revision:number;editable:boolean}>(url)).data});
}
export function CompanyTax(){
 const q=useCompany(),[form,set]=useState<Values>(),[error,warn]=useState(""),[busy,lock]=useState(false);
 const [revision,start]=useState(0);
 if(!q.data)return <p role="status">{q.isError?"Company profile unavailable. Check Finance access and setup.":"Loading company…"}</p>;
 const {profile,editable}=q.data;
 return <section className="rounded-xl border bg-card p-5 space-y-3 text-sm">
 <h2 className="font-semibold text-lg">Company tax profile</h2>
 <p>{profile?profile.name+" · "+stateChoices[profile.stateCode]+" · Version "+q.data.revision:"Set up the registered company once. Choose it for the applicable roles in each rule."}</p>
 {!form&&editable&&<Button variant="outline" onClick={()=>{start(q.data.revision);set(profile||{});warn("")}}>{profile?"Review or edit company":"Set up company"}</Button>}
 {form&&<form className="grid gap-4 sm:grid-cols-2" onSubmit={async e=>{
   e.preventDefault();lock(true);warn("");
   try{await api.post(url,{revision,profile:{...form,fssai:form.fssai||undefined}});await q.refetch();set(undefined)}
   catch(e:any){warn(e.response?.data?.message||"Could not save the company. Check the details.")}
   finally{lock(false)}
 }}>
 {companyFields.map(([key,name,help])=>{
  const choices=key==="stateCode"?Object.entries(stateChoices):key==="constitution"?legalChoices.map(x=>[x,x]):null;
  const props={value:form[key]||"",required:key!=="fssai",className:"block w-full rounded border bg-background p-2 my-1",onChange:(e:{target:{value:string}})=>set({...form,[key]:key==="gstin"?e.target.value.toUpperCase():e.target.value})};
  return <label className="min-w-0" key={key}>{name}
   {choices?<select {...props}><option value="">Select…</option>{choices.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>:<input {...props} maxLength={key==="entity"?100:250}/>}
   <small>{help}</small>{key==="gstin"&&form.gstin?.length===15&&<p>PAN · {form.gstin.slice(2,12)}</p>}</label>
 })}
 <p className="sm:col-span-2">Check the registration before saving. Updates apply to future selections only.</p>
 {error&&<p role="alert">{error}</p>}
 <div className="flex gap-2"><Button disabled={busy}>Save company</Button><Button type="button" variant="outline" disabled={busy} onClick={()=>set(undefined)}>Cancel</Button></div>
 </form>}
 </section>
}
