import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { getApiUrl } from "@/lib/apiBase";
import { savedMoney } from "@/lib/orderPresentation";

type Document={id:string;invoice_number:string;issued_at:string;issuer:{name:string;gstin:string};taxablePaise:number;gstPaise:number;totalPaise:number};
const base="/api/partner/business-invoices";
export function PartnerCommissionDocuments({token,chefId}:{token:string|null;chefId:string|null}){
  const [error,setError]=useState("");
  const [busy,setBusy]=useState<string>();
  const headers={Authorization:"Bearer "+token};
  const documents=useQuery({queryKey:[base,chefId],enabled:!!token&&!!chefId,staleTime:0,gcTime:0,retry:false,
    queryFn:async()=>{
      const response=await fetch(getApiUrl(base),{headers,cache:"no-store"});
      if(!response.ok)throw Error("Could not load issued commission invoices.");
      return (await response.json() as {rows:Document[]}).rows;
    }});
  async function download(row:Document){
    setError("");setBusy(row.id);
    try{
      const response=await fetch(getApiUrl(base+"/"+encodeURIComponent(row.id)+"/pdf"),{headers,cache:"no-store"});
      if(!response.ok||!response.headers.get("content-type")?.startsWith("application/pdf"))throw Error();
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement("a");link.href=url;link.download=row.invoice_number.replace(/[^A-Za-z0-9-]/g,"-")+".pdf";
      link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch{setError("The issued document could not be downloaded.");}finally{setBusy(undefined);}
  }
  return <section className="rounded-2xl border bg-card p-4 sm:p-5">
    <h2 className="text-lg font-semibold">Commission tax invoices</h2>
    <p className="text-sm text-muted-foreground">Issued documents for commission charged to this kitchen.</p>
    {documents.isPending&&<p role="status" className="mt-3 text-sm">Loading issued documents…</p>}
    {documents.isError&&<p role="alert" className="mt-3 text-sm">Commission documents are temporarily unavailable.</p>}
    {documents.data?.length===0&&<p className="mt-3 text-sm">No commission invoices have been issued.</p>}
    <ul className="mt-3 divide-y">{documents.data?.map(row=><li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
      <div className="min-w-0"><p className="font-semibold">{row.invoice_number}</p>
        <p className="break-words text-muted-foreground">{row.issuer.name} · GSTIN {row.issuer.gstin}</p>
        <p>Taxable {savedMoney(row.taxablePaise)} · GST {savedMoney(row.gstPaise)} · Total {savedMoney(row.totalPaise)}</p></div>
      <Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={()=>void download(row)}>{busy===row.id?"Downloading…":"Download PDF"}</Button>
    </li>)}</ul>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  </section>;
}
