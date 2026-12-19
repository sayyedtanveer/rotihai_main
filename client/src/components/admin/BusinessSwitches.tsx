import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { choices, type SwitchRow } from "@shared/businessChoices";
import api from "@/lib/apiClient";

const endpoint="/api/admin/business-switches";
export function BusinessSwitches() {
  const [notice,setNotice]=useState("");
  const q=useQuery({
    queryKey:[endpoint],gcTime:0,retry:false,refetchInterval:15000,refetchOnWindowFocus:"always",
    queryFn:async({signal})=>{
      const {data}=await api.get<SwitchRow[]>(endpoint,{signal});
      if(!Array.isArray(data)||!choices.every(([id])=>{
        const row=data.find(r=>r.id===id);
        // Older servers have all the original controls but no SMS fallback yet.
        return row ? typeof row.enabled==="boolean" && Number.isInteger(row.revision) : id==="customerSms";
      })) throw Error();
      return data;
    }
  });
  const save=useMutation({
    retry:false,
    mutationFn:async(row:SwitchRow)=>{
      await api.patch(endpoint+"/"+row.id,{enabled:!row.enabled,revision:row.revision,requestId:crypto.randomUUID()});
    },
    onSuccess:(_,row)=>setNotice(choices.find(([id])=>id===row.id)?.[1]+(row.enabled?" turned off.":" turned on.")),
    onError:(error:any)=>setNotice(error?.response?.status===409?"Someone else changed this. Check the latest choice.":"Couldn’t confirm your change. Check the switch again."),
    onSettled:async()=>{await q.refetch();}
  });
  const [confirm,setConfirm]=useState<SwitchRow>();
  if(q.isPending) return <p role="status">Loading switches…</p>;
  if(q.isError || !q.data) return <div className="rounded-xl border bg-card p-4 text-sm" role="alert">
    {(q.error as any)?.response?.data?.setup?"One-time setup is needed. Your existing settings still apply.":"We couldn’t load the switches."}
    <button className="ml-3 underline" onClick={()=>void q.refetch()}>Try again</button>
  </div>;
  const rows=q.data;
  return <section aria-label="Business features" className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="rounded-full bg-teal-100 px-3 py-1 font-semibold text-teal-950">QA · {rows.filter(r=>r.enabled).length} of {rows.length} on</span>
      <span role="status" className="font-medium">{save.isPending?"Saving…":notice}</span>
    </div>
    <div className="columns-1 gap-3 lg:columns-2">
      {[[0,6,"Sign-in and registration"],[6,9,"Messages and alerts"],[9,11,"Delivery and search"],[11,14,"Business records"]].map(([start,end,title])=>
        <div key={title} className="mb-3 break-inside-avoid overflow-hidden rounded-xl border bg-card">
          <h2 className="bg-muted/60 px-4 py-2 text-sm font-semibold">{title}</h2>
          {choices.slice(Number(start),Number(end)).map(([id,name,hint])=>{
            const row=rows.find(r=>r.id===id);
            if(!row) return <div key={id} className="border-t px-4 py-3 text-sm">
              <div className="font-medium">{name}</div>
              <p className="text-xs text-muted-foreground">SMS fallback is unavailable on this server version.</p>
            </div>;
            const asking=confirm?.id===id && confirm.revision===row.revision;
            const reason=row.reason==="Document protection is missing."
              ? "Applications can’t be saved until document protection is set up."
              : row.reason;
            const status=!row.enabled?"Paused":reason?"Needs setup":"No setup issue found";
            return <div className="border-t px-4 py-3" key={id}>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{name}</div>
                  {id==="customerSms" && <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    WhatsApp first. After 60 seconds, customers can choose SMS if the code hasn’t arrived.
                    Existing web, Partner and Rider sign-in stay unchanged.
                  </p>}
                  <div id={"status-"+id} className="mt-1 text-xs leading-5">
                    <span className={(!row.enabled?"text-muted-foreground":reason?"text-amber-800 dark:text-amber-300":"text-teal-800 dark:text-teal-300")+" font-medium"}>
                      {status}
                    </span>
                    {row.enabled && reason && <span className="block text-muted-foreground">{reason}</span>}
                  </div>
                </div>
                <button type="button" role="switch" aria-label={name} aria-describedby={"status-"+id} aria-checked={row.enabled} aria-expanded={asking}
                  className={"flex h-9 w-[74px] shrink-0 items-center justify-between rounded-full px-2 text-xs font-bold text-white disabled:opacity-60 "+(row.enabled?"bg-teal-700":"flex-row-reverse bg-slate-600")}
                  disabled={save.isPending} onClick={()=>{setNotice("");setConfirm(asking?undefined:row)}}>
                  {row.enabled?"ON":"OFF"}<span className="h-5 w-5 rounded-full bg-white shadow-sm"/>
                </button>
              </div>
              {asking && <div className="mt-2 rounded-lg bg-muted/60 p-3 text-sm">
                <p>{hint}</p>
                <div className="mt-2 flex flex-wrap gap-3">
                  <button className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground" disabled={save.isPending}
                    onClick={()=>{setConfirm(undefined);save.mutate(row)}}>{row.enabled?"Turn off":"Turn on"}</button>
                  <button className="px-2 underline" onClick={()=>setConfirm(undefined)}>Cancel</button>
                </div>
              </div>}
            </div>;
          })}
        </div>)}
    </div>
  </section>;
}
