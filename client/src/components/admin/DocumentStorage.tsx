import {useQuery} from "@tanstack/react-query";
import api from "@/lib/apiClient";

type Usage={enabled:boolean;documents:number;partner:number;rider:number;saved:number;quotaMB:number;
 accountSnapshot:boolean;meters:{label:string;value?:number;warning?:number;limit:number}[]};
const bytes=(n:number)=>Number(n).toLocaleString("en-IN")+" bytes";

export function DocumentStorage({endpoint}:{endpoint:string}){
 const usage=useQuery({queryKey:[endpoint,"storage","usage"],retry:false,
   queryFn:async()=> (await api.get<Usage>(endpoint+"/storage/usage")).data});
 const data=usage.data;
 return <section className="rounded-2xl border bg-card p-5 shadow-sm">
   <h2 className="text-xl font-bold">Private document storage</h2>
   {usage.isError?<button className="underline" onClick={()=>void usage.refetch()}>Storage report unavailable · Retry</button>
    : !data?<p role="status">Loading storage…</p>
    : !data.enabled?<p>R2 uploads are off. Existing documents remain in their original storage.</p>
    : <>
      <p className="my-2 text-sm">{data.documents} R2 {Number(data.documents)===1?"document":"documents"} · {data.quotaMB} MB per application</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {Object.entries({Partner:data.partner,Rider:data.rider,"Saved by compression":data.saved}).map(([label,n])=>
          <div key={label} className="rounded-xl bg-muted p-3"><span className="block text-sm">{label}</span><strong>{bytes(n)}</strong></div>)}
      </div>
      {data.meters.map((meter,i)=><div key={meter.label} className="mt-4 text-sm">
        <strong>{meter.label}</strong>
        {meter.value==null?" · No account snapshot":<>
          <span> · {Number(meter.value).toLocaleString()} / {meter.limit.toLocaleString()} · {Math.max(0,meter.limit-meter.value).toLocaleString()} {i?"operations":"bytes"} remaining</span>
          <progress className="block w-full accent-orange-700" value={meter.value} max={meter.limit} aria-label={meter.label}/>
          {meter.warning && <p role="alert" className="text-destructive">{meter.warning}% threshold reached. Review Cloudflare usage.</p>}
        </>}
      </div>)}
      <p className="mt-3 text-xs text-muted-foreground">{data.accountSnapshot?"Includes a manually supplied shared account snapshot.":"Storage estimate covers this environment only."} Monthly operations require account snapshots. Storage is billed in GB-months. Warnings are not a billing cap.</p>
    </>}
 </section>;
}
