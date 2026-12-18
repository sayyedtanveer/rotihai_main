import {useState} from "react";
import {useQuery,useMutation} from "@tanstack/react-query";
import api from "@/lib/apiClient";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";

type Dashboard={
  environment:string; allowed:boolean;
  settings:{enabled:boolean;revision:number;welcome:string;healthy:boolean;heartbeat:string|null};
  connections:Array<{id:string;name:string;chef_id:string;phone_number_id:string;business_account_id:string;status:string;revision:number;eligible:boolean}>;
  queue:{inbound:string;outbound:string};
  failures:Array<{direction:string;id:string;connection_id:string;error_code:string;state:string;attempts:number;correlation:string}>;
  audit:Array<{actor:string;action:string;connection_id:string|null;occurred_at:string;before_state:string;after_state:string}>;
};
const path="/api/admin/whatsapp";
export function DirectSettings(){
  const [open,setOpen]=useState(false);
  const [draft,setDraft]=useState<{welcome:string;revision:number}>();
  const query=useQuery({queryKey:[path],enabled:open,retry:false,gcTime:0,refetchInterval:open?15000:false,
    queryFn:async()=>(await api.get<Dashboard>(path+"/connections")).data});
  const save=useMutation({
    mutationFn:(data:Record<string,unknown>)=>api.patch(path+"/settings",data,{headers:{"Idempotency-Key":crypto.randomUUID()}}),
    onSuccess:async()=>{setDraft(undefined);await query.refetch();},
    onError:()=>{void query.refetch();}
  });
  const d=query.data;
  const busy=save.isPending || query.isError;
  return <details className="rounded-xl border bg-card p-4" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">RotiHai Direct · WhatsApp Commerce</summary>
    <p className="my-2 text-sm">Synthetic accounts only. No messages leave the mock provider.</p>
    {query.isFetching && <p role="status">Checking service…</p>}
    {query.isError && <p role="alert">Direct unavailable. Check Super Admin access, environment and database setup.</p>}
    {save.isError && <p role="alert">Change rejected. Check eligibility, duplicate IDs and current revision before retrying.</p>}
    {save.isSuccess && <p role="status">Change saved.</p>}
    {d && <div className="space-y-4 text-sm">
      <p>{d.environment} · {d.allowed?"Infrastructure ready":"Infrastructure paused"} · Worker {d.settings.healthy?"online":"waiting"} · {d.queue.inbound} inbound / {d.queue.outbound} outbound pending</p>
      <Button disabled={busy} onClick={()=>save.mutate({action:"settings",enabled:!d.settings.enabled,
        welcome:d.settings.welcome,revision:d.settings.revision})}>{d.settings.enabled?"Pause Direct":"Enable Direct mock"}</Button>
      <label className="block">Welcome message
        <Input value={draft?.welcome??d.settings.welcome} maxLength={400}
          onChange={e=>setDraft({welcome:e.target.value,revision:draft?.revision??d.settings.revision})}/>
      </label>
      <Button disabled={busy || !draft?.welcome.trim()} onClick={()=>save.mutate({action:"settings",enabled:d.settings.enabled,...draft})}>Save welcome</Button>
      <Button variant="ghost" onClick={()=>setDraft(undefined)}>Discard edit</Button>
      <h2 className="font-semibold">Test hotel connections</h2>
      <form className="grid gap-2 sm:grid-cols-2" onSubmit={e=>{
        e.preventDefault();
        save.mutate({action:"register",...Object.fromEntries(new FormData(e.currentTarget))});
      }}>
        <label>Existing verified hotel ID<Input name="chefId" required maxLength={128}/></label>
        <label>Business account<Input name="account" placeholder="test-business" pattern="test-[a-z0-9\-]{1,48}" required/></label>
        <label>Phone number ID<Input name="phone" placeholder="test-phone" pattern="test-[a-z0-9\-]{1,48}" required/></label>
        <Button className="self-end" disabled={busy}>Register pending connection</Button>
      </form>
      {d.connections.map(c=><div key={c.id} className="space-y-2 rounded border p-3 break-all">
        <strong>{c.name} · {c.status}</strong>
        <p>{c.chef_id} · {c.business_account_id} · {c.phone_number_id}</p>
        {c.status!=="revoked" && <div className="flex flex-wrap gap-2">
          {(c.status==="active"?["paused","revoked"]:["active","revoked"]).map(status=>
            <Button key={status} variant="outline" disabled={busy || (status==="active" && !c.eligible)}
              onClick={()=>{
                if(status==="revoked" && !window.confirm("Permanently revoke this test mapping?")) return;
                save.mutate({action:"status",id:c.id,status,revision:c.revision});
              }}>{status==="active"?"Verify and activate mock":status==="paused"?"Pause":"Revoke"}</Button>)}
        </div>}
      </div>)}
      <h2 className="font-semibold">Recent failures ({d.failures.length})</h2>
      {d.failures.map(f=><div className="break-all" key={f.direction+f.id}>
        {f.direction} · {f.state} · {f.error_code} · {f.attempts} attempts · {f.correlation}
        {f.direction==="out" && f.error_code==="transient" && <Button disabled={busy}
          onClick={()=>save.mutate({action:"retry",id:f.id,connectionId:f.connection_id})}>Retry safely</Button>}
      </div>)}
      <details><summary>Recent admin activity</summary>{d.audit.map((a,i)=>
        <p className="break-all border-t py-2" key={i}>{new Date(a.occurred_at).toLocaleString()} · {a.actor} · {a.action} · {a.connection_id??"Global"} · {a.before_state} → {a.after_state}</p>)}</details>
    </div>}
  </details>;
}
