import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import api from "@/lib/apiClient";


type Preference = {
  state:"inherit"|"hide"|"pause";
  revision:number;
  history:{revision:number;new_state:"inherit"|"hide"|"pause";changed_at:string}[];
};

export function OverviewHelp({onVisibility}:{onVisibility:(show:boolean)=>void}) {
  return <>
    <PreferencePanel onVisibility={onVisibility} publishing={false}/>
    <PreferencePanel publishing/>
  </>;
}

function PreferencePanel({publishing,onVisibility}:{publishing:boolean;onVisibility?:(show:boolean)=>void}) {
  const path = publishing ? "/api/admin/features/vocabulary-publishing" : "/api/admin/features/overview-help";
  const [message,setMessage] = useState("");
  const query = useQuery({
    queryKey:[path], retry:false, gcTime:0, staleTime:0, refetchOnWindowFocus:"always",
    queryFn:async({signal})=>{
      const data = (await api.get<Preference>(path,{signal})).data;
      if (!["inherit",publishing?"pause":"hide"].includes(data?.state) || !Number.isInteger(data.revision) ||
          !Array.isArray(data.history)) throw Error("Unavailable");
      return data;
    }
  });
  const save = useMutation({
    retry:false,
    mutationFn:async(pref:Preference)=>{
      const restrict = pref.state==="inherit";
      await api.patch(path,{
        expectedRevision:pref.revision, action:restrict?(publishing?"pause":"hide"):"inherit",
        reason:publishing ? (restrict?"catalog-review":"review-complete") : (restrict?"compact-review":"restore-default")
      },{headers:{"Idempotency-Key":crypto.randomUUID()}});
    },
    onSuccess:()=>setMessage("Saved."),
    onError:(e:any)=>setMessage(e?.response?.status===409
      ? "Someone else changed this first. Check their change before trying again."
      : "Save could not be confirmed. Check the current setting."),
    onSettled:async()=>{await query.refetch();}
  });
  const pref = query.isError ? undefined : query.data;
  useEffect(()=>onVisibility?.(pref?.state!=="hide"),[pref,onVisibility]);
  if (query.isPending) return null;
  if (!pref) return <p role="status" className="my-2 text-sm">{publishing?"We can’t check whether new food names can be published. Try again later.":"We can’t load your choice. Showing the explanations for now."}
    <button type="button" className="ml-2 underline" onClick={()=>void query.refetch()}>Retry</button>
  </p>;
  return <section className="my-3 rounded-lg border bg-card p-4 text-sm" aria-label={publishing?"QA vocabulary publishing":"QA display preference"}>
    {publishing ? <>
      <strong>New food names in Craving Buddy</strong>
      <p className="my-1 font-medium">{pref.state==="pause"?"Paused while the team reviews food names":"Super Admins can publish approved names"}</p>
      <p>Pause to stop new names from going live on the test site. People can still search using existing names. Resuming won’t publish saved drafts.</p>
    </> : <>
    <strong>Feature explanations</strong>
    <p>This choice affects everyone who manages the test site. Warnings always stay visible.</p></>}
    <div className="my-2 flex flex-wrap items-center gap-3">
      <button type="button" className="rounded-md bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
        disabled={save.isPending || query.isFetching} onClick={()=>{
          if (publishing && !window.confirm(pref.state==="pause"
            ? "Allow Super Admins to publish approved food names again?"
            : "Stop all Super Admins from publishing new food names on the test site?")) return;
          setMessage("");save.mutate(pref);
        }}>
        {publishing ? (pref.state==="pause"?"Resume publishing":"Pause publishing") : pref.state==="hide"?"Show explanations":"Hide explanations"}
      </button>
      <button type="button" className="underline" disabled={save.isPending || query.isFetching}
        onClick={()=>{setMessage("");void query.refetch()}}>Check again</button>
      <span role="status">{message}</span>
    </div>
    {pref.history.length>0 && <details><summary className="cursor-pointer">Recent changes</summary>
      {pref.history.map(h=><p key={h.revision}>{h.new_state==="pause"?"Paused while the team reviews food names":h.new_state==="hide"?"Explanations hidden":"Usual settings restored"} · {new Date(h.changed_at).toLocaleString()}</p>)}
    </details>}
  </section>;
}
