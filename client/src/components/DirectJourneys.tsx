import {matchesInbox,type InboxFilter} from "./directInbox";
import {useState} from "react";
import {useQuery,useMutation} from "@tanstack/react-query";
import api from "@/lib/apiClient";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";

type Config={name:string;welcome:string;ordering:boolean;support:boolean;languages:string[];minutes:number};
type Link={name:string;id:string;journey_config:Config|null;journey_revision:number};
type Session={support_events?:{action:string;occurred_at:string}[];history?:{direction:string;kind:string;status:string;created_at:string}[];unread?:boolean;support_available?:boolean;released_order_id?:string|null;last_inbound_at:string;id:string;name:string;state:string;journey_state:string;last_problem:string|null;version:number;
  cart_units:number;cart_until:string|null;quote_until:string|null;mine:boolean;claimed:boolean;question?:string;
  items?:Array<{id:string;quantity:number;variantId?:string}>};
function Configure({link,save,busy}:{link:Link;save:(action:object)=>void;busy:boolean}){
  const [config,set]=useState<Config>(link.journey_config??{
    name:link.name,welcome:"",languages:["en","hi","hinglish"],ordering:false,support:false,minutes:30});
  return <details className="rounded-lg border p-3">
    <summary className="cursor-pointer">{link.name} · {link.journey_config?"Configured":"Welcome only"}</summary>
    <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={e=>{
      e.preventDefault();save({id:link.id,version:link.journey_revision,config});
    }}>
      <label>Hotel display name<Input required maxLength={60} value={config.name} onChange={e=>set({...config,name:e.target.value})}/></label>
      <label>Welcome message<Input maxLength={200} value={config.welcome} onChange={e=>set({...config,welcome:e.target.value})}/></label>
      <label>Session minutes<Input type="number" min={5} max={1440} required value={config.minutes} onChange={e=>set({...config,minutes:Number(e.target.value)})}/></label>
      <fieldset><legend>Languages</legend>
        {["en","hi","hinglish"].map(l=><label key={l} className="mr-2">
          <input type="checkbox" checked={config.languages.includes(l)}
            onChange={e=>set({...config,languages:e.target.checked?[...config.languages,l]:config.languages.filter(v=>v!==l)})}/> {l}
        </label>)}
      </fieldset>
      <label><input type="checkbox" checked={config.ordering} onChange={e=>set({...config,ordering:e.target.checked})}/> Menu and quotes during kitchen hours</label>
      <label><input type="checkbox" checked={config.support} onChange={e=>set({...config,support:e.target.checked})}/> Human support available</label>
      <Button disabled={busy||!config.languages.length}>Save mock journey</Button>
    </form>
  </details>;
}
export function DirectJourneys({partner=false}:{partner?:boolean}){
  const [open,setOpen]=useState(false);
  const [filter,setFilter]=useState<InboxFilter>("all");
  const [search,setSearch]=useState("");
  const path="/api/"+(partner?"partner":"admin")+"/whatsapp/journeys";
  const q=useQuery({queryKey:[path],enabled:open,retry:false,refetchInterval:open?12000:false,gcTime:0,
    queryFn:async()=> (await api.get<{sessions:Session[];links:Link[]}>(path)).data});
  const save=useMutation({mutationFn:async({id,data}:{id?:string;data:object})=>{
    const opts={headers:{"Idempotency-Key":crypto.randomUUID()}};
    return id?api.post(path+"/"+id+"/handoff",data,opts):api.patch(path,data,opts);
  },onSettled:()=>q.refetch()});
  const visible=q.data?.sessions.filter(s=>matchesInbox(s,filter,search))??[];
  return <details className="my-3 rounded-xl border bg-card p-4 text-sm" onToggle={e=>{
    if(e.currentTarget===e.target)setOpen(e.currentTarget.open);
  }}>
    <summary className="cursor-pointer font-semibold">Direct · Conversations and carts</summary>
    {q.isLoading && <p role="status">Loading…</p>}
    {q.isError && <p role="alert">Journeys unavailable. Check access and P2 setup.</p>}
    {save.isError && <p role="alert">Action unavailable. Review the latest state and service window.</p>}
    {save.isSuccess && <p role="status">Saved</p>}
    {q.data && !q.isError && open && <div className="mt-3 space-y-2">
      {q.data.links.map(link=><Configure key={link.id+link.journey_revision} link={link} busy={save.isPending} save={data=>save.mutate({data})}/>)}
      <div className="flex flex-wrap gap-2">
        <Input type="search" className="flex-1 min-w-48" aria-label="Search recent conversations"
          placeholder="Hotel, conversation or order ID" value={search} onChange={e=>setSearch(e.target.value)}/>
        <select className="rounded-md border bg-background px-3 py-2" aria-label="Conversation filter" value={filter}
          onChange={e=>setFilter(e.target.value as InboxFilter)}>
          <option value="all">All recent</option><option value="active">Active</option>
          {partner && <option value="unread">Unread messages</option>}
          <option value="waiting">Needs an agent</option><option value="assigned">Assigned</option>
          {partner && <option value="mine">Assigned to me</option>}
        </select>
      </div>
      <p role="status" className="text-muted-foreground">{visible.length} of {q.data.sessions.length} recent conversations · Latest 100</p>
      {!visible.length && <p>No conversations here. Try another filter or clear your search.</p>}
      {visible.map(s=>{
        const expired=s.state==="EXPIRED" || (!!s.cart_until && Date.parse(s.cart_until)<=Date.now());
        const act=(action:string,text?:string)=>save.mutate({id:s.id,data:{version:s.version,action,text}});
        return <article key={s.id} className="space-y-2 rounded border p-3">
          <strong>{s.name} · {s.id.slice(0,8)}</strong>
          {s.unread && <strong className="ml-2 rounded bg-green-100 px-2 text-green-900">Unread</strong>}
          <p>Last message · {new Date(s.last_inbound_at).toLocaleString()}</p>
          {s.released_order_id && <p>Latest kitchen order · #{s.released_order_id.slice(0,8)}</p>}
          {s.state==="OPEN" && s.journey_state==="HUMAN_HANDOVER" &&
            <p className="font-medium">Automation paused · {s.mine?"Assigned to you":s.claimed?"Assigned to another agent":"Needs an agent"}</p>}
          <p>{s.journey_state} · {s.cart_units} items {expired?"· Expired":""} {s.last_problem}</p>
          {!!s.support_events?.length && <details><summary className="cursor-pointer">Support activity</summary>
            {s.support_events.map((a,i)=><p key={i}>{new Date(a.occurred_at).toLocaleString()} · {a.action}</p>)}
          </details>}
          {!!s.history?.length && <details><summary className="cursor-pointer">Recent message activity</summary>
            {s.history.map((m,i)=><p key={i}>{new Date(m.created_at).toLocaleString()} · {m.direction==="in"?"Customer":"Outgoing"} · {m.kind} · {m.status}</p>)}
          </details>}
          {s.quote_until && <p>Quote expiry {new Date(s.quote_until).toLocaleString()}</p>}
          {s.items?.map((i,k)=><p key={k}>{i.quantity} × {i.id} {i.variantId}</p>)}
          {partner && s.state==="OPEN" && s.journey_state==="HUMAN_HANDOVER" && !s.support_available &&
            <p>Support unavailable. Check test mode or wait for a new customer message.</p>}
          {partner && s.support_available && s.state==="OPEN" && s.journey_state==="HUMAN_HANDOVER" && <>
            {!s.claimed && <Button disabled={save.isPending} onClick={()=>act("claim")}>Claim request</Button>}
            {s.mine && <>
              <p className="break-words">{s.question??"Waiting for customer"}</p>
              {s.unread && <Button variant="outline" disabled={save.isPending} onClick={()=>act("read")}>Mark as read</Button>}
              <form className="flex gap-2" onSubmit={e=>{e.preventDefault();act("reply",String(new FormData(e.currentTarget).get("reply")));}}>
                <Input required aria-label="Reply" name="reply" maxLength={900}/><Button disabled={save.isPending}>Reply</Button>
              </form>
              <Button variant="outline" disabled={save.isPending} onClick={()=>act("release")}>Release</Button>
              <Button variant="outline" disabled={save.isPending} onClick={()=>{if(window.confirm("Close this conversation and clear its cart? Existing orders stay unchanged."))act("close")}}>Close conversation</Button>
              <Button disabled={save.isPending} onClick={()=>act("resume")}>Resume automation</Button>
            </>}
          </>}
        </article>;
      })}
    </div>}
  </details>;
}
