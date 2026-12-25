import {Commerce} from "@/components/DirectCommerce";
import {CustomerSimulator} from "./CustomerSimulator";
import {useState} from "react";
import {useQuery,useMutation} from "@tanstack/react-query";
import {Link} from "wouter";
import {ArrowRight,Check,ChevronDown,MessageCircle,Store,Plus,RefreshCw,MessagesSquare,ShoppingBag,Activity,Settings2,BookOpen,ShieldCheck} from "lucide-react";
import {AdminLayout} from "./AdminLayout";
import api from "@/lib/apiClient";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from "@/components/ui/dialog";

type Dashboard={
  shared?:{displayNumber:string;testers:{key:string;ending:string;connection:string|null}[]};
  pilots?:{hotel:string;connection:string;displayNumber?:string}[];provider?:"mock"|"meta_qa";outbound?:boolean;environment:string; allowed:boolean; simulator?:boolean;testOrders?:{id:string;refund:string|null}[];
  settings:{enabled:boolean;revision:number;welcome:string;healthy:boolean;heartbeat:string|null};
  connections:Array<{id:string;name:string;chef_id:string;phone_number_id:string;business_account_id:string;status:string;revision:number;eligible:boolean;last_inbound_at?:string|null}>;
  queue:{inbound:string;outbound:string};
  failures:Array<{direction:string;id:string;connection_id:string;error_code:string;state:string;attempts:number;correlation:string}>;
  audit:Array<{actor:string;action:string;connection_id:string|null;occurred_at:string;before_state:string;after_state:string}>;
};
type Connection=Dashboard["connections"][number];
type Config={name:string;welcome:string;languages:string[];minutes:number;ordering:boolean;support:boolean};
type Setup={id:string;journey_revision:number;journey_config:Config|null};
type Chat={id:string;connection_id:string;name:string;state:string;journey_state:string;cart_units:number;
  last_inbound_at:string;cart_until:string|null;last_problem?:string;claimed:boolean;items?:{id:string;quantity:number;variantId?:string}[]};
type Order={id:string;chefId:string;chefName:string;paymentStatus:string;status:string;total:number;createdAt:string;method:string;route?:string;refund?:string};
const tabs=["Hotels","Conversations","Orders","Activity"] as const;
const icons=[Store,MessagesSquare,ShoppingBag,Activity];
type Tab=typeof tabs[number];
const path="/api/admin/whatsapp";
const card="rounded-2xl border bg-card shadow-sm";
const primary="bg-emerald-700 text-white hover:bg-emerald-800";
const hint="text-sm text-muted-foreground";
const readable=(v:string)=>v.toLowerCase().replaceAll("_"," ").replace(/^./,c=>c.toUpperCase());
const businessLabels:Record<string,string>={"Hotel onboarding":"Partner onboarding","Connected hotels":"Connected partners",Hotels:"Partners"};
const businessLabel=(v:string)=>businessLabels[v]??v;
const when=(s:string)=>new Date(s).toLocaleString("en-IN",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit"});
function Badge({text,good=false}:{text:string;good?:boolean}){
 return <span className={"inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium "+(good?"bg-emerald-100 text-emerald-900":"bg-amber-100 text-amber-900")}>
  <span className="h-1.5 w-1.5 rounded-full bg-current"/>{text}</span>;
}
function HotelForm({hotel,setup,onSave,busy}:{hotel:Connection;setup:Setup;busy:boolean;onSave:(config:Config)=>void}){
 const [form,set]=useState<Config>(setup.journey_config??{name:hotel.name,welcome:"",languages:["en","hi","hinglish"],minutes:30,ordering:false,support:false});
 return <form className="grid gap-4 text-sm" onSubmit={e=>{e.preventDefault();onSave(form);}}>
  <label>Business name shown in chat<Input required maxLength={60} value={form.name} onChange={e=>set({...form,name:e.target.value})}/></label>
  <label>Welcome message<textarea className="mt-1 block w-full rounded-lg border bg-background p-3" rows={2} maxLength={200} placeholder="Welcome! Choose a language to explore our menu." value={form.welcome} onChange={e=>set({...form,welcome:e.target.value})}/></label>
  <fieldset><legend>Languages available in chat</legend><div className="mt-2 flex flex-wrap gap-3">
    {Object.entries({en:"English",hi:"हिन्दी",hinglish:"Hinglish"}).map(([id,title])=><label key={id} className="flex items-center gap-2">
      <input className="accent-emerald-700" type="checkbox" checked={form.languages.includes(id)} onChange={e=>set({...form,languages:e.target.checked?[...form.languages,id]:form.languages.filter(l=>l!==id)})}/>{title}</label>)}
  </div>{!form.languages.length&&<p role="alert">Select at least one language.</p>}</fieldset>
  <label>Cart expires after (minutes)<Input type="number" required min={5} max={1440} value={form.minutes||""} onChange={e=>set({...form,minutes:Number(e.target.value)})}/></label>
  <label className="flex items-start gap-3"><input className="mt-1 accent-emerald-700" type="checkbox" checked={form.ordering} onChange={e=>set({...form,ordering:e.target.checked})}/>
    <span>Show menu and prices<span className={"block "+hint}>Customers can build carts during kitchen hours.</span></span></label>
  <label className="flex items-start gap-3"><input className="mt-1 accent-emerald-700" type="checkbox" checked={form.support} onChange={e=>set({...form,support:e.target.checked})}/>
    <span>Let customers ask for help<span className={"block "+hint}>A hotel partner can take over the chat.</span></span></label>
  <Button className={primary} disabled={busy||!form.name.trim()||!form.languages.length}>Save hotel settings</Button>
 </form>;
}
export default function AdminDirect(){
 const [testing,test]=useState(false);
 const [tab,select]=useState<Tab>(()=>tabs.find(t=>"#"+t.toLowerCase()===window.location.hash)??"Hotels");
 const [dialog,show]=useState<"add"|"guide"|"welcome"|"pause"|Connection>();
 const [criteria,setCriteria]=useState({status:"",paymentStatus:"",method:"",date:""});
 const [filter,filterBy]=useState("");
 const [search,find]=useState("");
 const [feedback,report]=useState("");
 const [error,fail]=useState("");

 const [area,areaSet]=useState(tab==="Activity"?"Reports":tab!=="Hotels"?tab:window.location.hash?"Connected hotels":"Dashboard");
 const [reviewed,review]=useState({delivery:"",billing:""});
 const [draft,setDraft]=useState<{chef:string;step:number}>(()=>{
  try{const x=JSON.parse(sessionStorage.getItem("direct-qa-progress")||"null");
   if(typeof x?.chef==="string"&&Number.isInteger(x.step)&&x.step>=0&&x.step<8)return x;}catch{}
  return {chef:"",step:0};
 });
 function progress(step:number,chef=draft.chef){
  const value={chef,step};setDraft(value);
  try{sessionStorage.setItem("direct-qa-progress",JSON.stringify(value))}catch{}
 }
 const connection=typeof dialog==="object"?dialog:null;
 const query=useQuery({queryKey:[path],retry:false,gcTime:0,refetchInterval:15000,
    queryFn:async()=>(await api.get<Dashboard>(path+"/connections")).data});
 const journeys=useQuery({queryKey:[path+"/journeys"],retry:false,gcTime:0,refetchInterval:15000,
    queryFn:async()=>(await api.get<{sessions:Chat[];links:Setup[]}>(path+"/journeys")).data});
 const orders=useQuery({queryKey:[path,"orders",query.data?.testOrders],enabled:tab==="Orders"&&!!query.data,retry:false,gcTime:0,refetchInterval:tab==="Orders"?15000:false,
    queryFn:async()=>(await api.get<Order[]>(path+"/orders")).data});
 const hotels=useQuery({queryKey:[path,"eligible"],enabled:dialog==="add",retry:false,gcTime:0,
    queryFn:async()=>(await api.get<{id:string;name:string;isActive:boolean;isVerified:boolean}[]>("/api/admin/chefs")).data
      .filter(h=>h.isActive&&h.isVerified).map(({id,name})=>({id,name}))});
 const d=query.data;
 const current=d?.connections.filter(c=>c.status!=="revoked")??[];
 const available=hotels.data?.filter(h=>d?.shared||!current.some(c=>c.chef_id===h.id))??[];
 const link=(id:string)=>journeys.data?.links.find(l=>l.id===id);
 const save=useMutation({
  mutationFn:({data}:{data:Record<string,unknown>;success:string})=>api.patch(path+("config" in data?"/journeys":"/settings"),data,{headers:{"Idempotency-Key":crypto.randomUUID()}}),
  onSuccess:async(_,v)=>{await Promise.all([query.refetch(),journeys.refetch()]);show(undefined);if(onboarding&&v.data.action==="register")progress(1,String(v.data.chefId));report(v.success);},
  onError:(e:any)=>{fail(e.response?.status===409?"The hotel may already be linked or the settings changed. Close and reopen to check the latest details.":"Could not save. Check the hotel, partner account and service access.");void query.refetch();}
 });
 function commit(data:Record<string,unknown>,success:string){fail("");report("");save.mutate({data,success});}
 function open(value:typeof dialog){fail("");report("");show(value);find("");}
 function go(value:Tab){areaSet(value==="Hotels"?"Connected hotels":value==="Activity"?"Reports":value);history.replaceState(history.state,"","#"+value.toLowerCase());requestAnimationFrame(()=>document.getElementById("direct-sections")?.scrollIntoView({block:"nearest"}));filterBy("");select(value);report("");fail("");}
 function refresh(){void query.refetch();void journeys.refetch();if(tab==="Orders")void orders.refetch();}
 const release=useMutation({
  mutationFn:async(id:string)=>api.patch("/api/admin/orders/"+encodeURIComponent(id)+"/payment",{paymentStatus:"confirmed"}),
  onSuccess:()=>{report("Order released to the hotel.");void orders.refetch();},
  onError:()=>{fail("Release unavailable. Check payment evidence, refunds and the latest order status.");void orders.refetch();}
 });
 const refund=useMutation({
  mutationFn:(o:Order)=>api.post("/api/direct/local-payments/refund",{
    orderId:o.id,refundId:o.id,amountPaise:Math.round(Number(o.total)*100)
  }),
  onSuccess:()=>{report("Mock refund requested. Check the order row for the latest result.");refresh();},
  onError:()=>{fail("Refund not verified. Refresh and check the receipt and reserved amount.");refresh();}
 });
 const rehearsal=useMutation({
  mutationFn:async()=>(await api.post<{orderId:string;checks:number;inbound:number;replies:number;amount:number;hotel:number;rider:number;status:string;trace:string[];mockOtpVerified?:boolean;previewPaise?:number}>(
    path+"/qa-rehearsal",{scenario:"hotel-a"},{timeout:30000})).data,
  retry:false
 });
 const health=useMutation({
  mutationFn:async(connection:string)=>(await api.post<{state:string}>(path+"/provider-health",{connection})).data,
  onSuccess:({state})=>report(state==="reachable"?"Meta can read this phone ID. Verify delivery separately.":state==="disabled"?"Health checks are disabled in QA.":"Meta could not verify this number. Check the credential and access."),
  onError:()=>fail("Health check unavailable. Verify access and the hotel connection.")
 });
 const busy=save.isPending||query.isError||release.isPending||refund.isPending;
 const active=current.filter(c=>c.status==="active"&&c.eligible);
 const ready=active.filter(c=>link(c.id)?.journey_config?.ordering);
 const testHotels=ready.filter(c=>/^RH-DIRECT-TEST-HOTEL-[AB]$/.test(c.chef_id)).map(c=>c.chef_id.slice(-1)).sort();
 const online=!!(d?.allowed&&d.settings.enabled&&d.settings.healthy);
 const toggle=()=>d&&commit({action:"settings",enabled:!d.settings.enabled,welcome:d.settings.welcome,revision:d.settings.revision},d.settings.enabled?"Direct paused for all hotels.":"Test mode enabled. Check each hotel's setup below.");
 const selected=connection&&link(connection.id);
 const guide=[
  ["Connect a test hotel","Choose an active, verified hotel with a partner account. We generate the test IDs for you."],
  ["Activate and configure","Activate the connection, open Configure and turn on Show menu and prices. Save your languages and welcome message."],
  ["Enable test mode","Check that the message worker is online. Enabling Direct affects all active test hotels."],
  ["Follow a test conversation",d?.simulator?"Select Test as Customer, choose a hotel, start chat and send Hi. Pick a language, browse the menu and choose a quantity. Select Delivery address and use the sample address and pin.":"Use the local verification profile to test with a synthetic customer."],
  ["Check the order","Confirm the address and total, review the bill and place your test order. Open mock payment and choose success or failure. Check Orders for payment and kitchen status."]
 ];
 const next=!current.length?0:!ready.length?1:!online?2:3;
 const chats=(journeys.data?.sessions??[]).filter(s=>!filter||s.connection_id===filter);
 const visibleOrders=(orders.data??[]).filter(o=>(!filter||o.chefId===current.find(c=>c.id===filter)?.chef_id)
   && (!criteria.date||new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Kolkata"}).format(new Date(o.createdAt))===criteria.date)
   && (["method","paymentStatus","status"] as const).every(k=>!criteria[k]||criteria[k]===o[k]));
 const guided=d?.environment==="qa";
 const onboarding=area==="Hotel onboarding";
 const hotel=current.find(c=>c.chef_id===draft.chef);
 const menu=hotel&&link(hotel.id);
 const steps=["Choose hotel","Check approval","WhatsApp setup","Menu & greeting","Delivery","Billing plan","Practice order","Review"];
 const sections=["Dashboard","Hotel onboarding","Connected hotels","Orders","Conversations","Plans & billing","Reports","Settings"];
 function visit(name:string){
  areaSet(name);filterBy("");fail("");report("");
  select(name==="Orders"?"Orders":name==="Conversations"?"Conversations":name==="Reports"?"Activity":"Hotels");
 }
 const showHotel=!guided||area==="Connected hotels"||area==="Settings";
 const issue=error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>;
 const qaWorkspace=d?.environment==="qa"||d?.environment==="local";
 // Never render the test workspace for an unknown or production environment.
 if(d&&!qaWorkspace)return <AdminLayout><section className={card+" mx-auto max-w-3xl space-y-3 p-6"}>
  <h1 className="text-2xl font-bold">RotiHai Direct</h1><p>WhatsApp Business</p>
  <p role="status">Business connections are not available in this environment. Contact your administrator.</p>
  <Button variant="outline" onClick={refresh}>Refresh connection status</Button>
 </section></AdminLayout>;
 return <AdminLayout><div className="mx-auto max-w-6xl space-y-5 py-2 text-sm">
  <header className="flex flex-wrap items-center justify-between gap-4">
   <div className="flex items-center gap-3">
    <div className="rounded-2xl bg-emerald-700 p-3 text-white"><MessageCircle size={27}/></div>
    <div><h1 className="text-2xl font-bold tracking-tight">RotiHai Direct</h1><p className={hint}>{qaWorkspace?"WhatsApp commerce · Test workspace":"WhatsApp Business"}</p></div>
   </div>
   <div className="flex flex-wrap gap-2">
    {qaWorkspace&&d?.simulator&&<Button className={primary} disabled={!online||!testHotels.length} onClick={()=>test(true)}><MessageCircle size={16} className="mr-2"/>Test as Customer</Button>}
    {qaWorkspace&&testing&&<CustomerSimulator hotels={testHotels} close={()=>{test(false);refresh();}}/>}
    {qaWorkspace&&<Button variant="outline" onClick={()=>open("guide")}><BookOpen size={16} className="mr-2"/>How to test</Button>}
    <Button variant="outline" size="icon" aria-label="Refresh Direct" onClick={refresh}><RefreshCw size={16} className={query.isFetching?"animate-spin":""}/></Button></div>
  </header>
  {query.isLoading&&<p role="status">Checking hotel connections…</p>}
  {query.isError&&<div role="alert" className={card+" p-5"}>Direct is unavailable. Check the Direct service and Super Admin access. <Button variant="outline" onClick={refresh}>Try again</Button></div>}
  <div className={guided?"grid items-start gap-5 lg:grid-cols-[185px_minmax(0,1fr)]":""}>{guided&&<nav aria-label="Direct workspace" className={card+" grid grid-cols-2 gap-1 p-2 lg:grid-cols-1"}>{sections.map(name=><button key={name} aria-current={name===area?"page":undefined} onClick={()=>visit(name)} className={"rounded-xl p-3 text-left font-medium "+(area===name?"bg-emerald-800 text-white":"hover:bg-muted")}>{businessLabel(name)}</button>)}</nav>}<div className="min-w-0 space-y-4">
   {guided&&d&&area==="Dashboard"&&<>
    <section className="rounded-2xl bg-emerald-950 p-6 text-white">
     <p className="text-xs font-semibold uppercase tracking-widest text-emerald-200">QA · {online?"Service online":"Check settings"}</p>
     <h2 className="mt-3 text-2xl font-semibold">Bring a partner onto WhatsApp</h2>
     <p className="mb-5 mt-2 text-emerald-100">Choose an approved partner or start a new application. We’ll guide you through each step.</p>
     <Button variant="secondary" onClick={()=>{progress(0,"");visit("Hotel onboarding")}}>+ Onboard partner</Button>
     {hotel&&<button className="ml-4 underline" onClick={()=>visit("Hotel onboarding")}>Continue {hotel.name}</button>}
    </section>
    <section className={card+" divide-y"}><h2 className="p-4 font-semibold">Your partners · {ready.length} of {current.length} with ordering enabled</h2>
     {!current.length&&<p className="p-4">No hotels connected. Try the sample order below without registering a hotel.</p>}
     {current.map(c=>{
      const step=!c.eligible?1:c.status!=="active"?2:!link(c.id)?.journey_config?.ordering?3:7;
      return <button key={c.id} className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left hover:bg-muted" onClick={()=>{progress(step,c.chef_id);visit("Hotel onboarding")}}>
       <strong>{c.name}</strong><Badge good={step===7} text={readable(c.status)}/><span>{steps[step]} →</span></button>
     })}
    </section>
   </>}
   {guided&&d&&onboarding&&<section className={card+" space-y-5 p-5"}>
    <div className="flex flex-wrap justify-between gap-2"><strong>{hotel?.name||"Partner onboarding"}</strong><span className={hint}>Step {draft.step+1} of 8 · QA</span></div>
    <div className="flex gap-1">{steps.map((s,i)=><div key={s} className={"h-1.5 flex-1 rounded "+(i<=draft.step?"bg-emerald-600":"bg-muted")}/>)}</div>
    <h2 className="text-xl font-semibold">{steps[draft.step]}</h2>
    {draft.step===0?<div className="grid gap-4">
      <p>Choose an existing hotel. New hotels need approval and a Partner login first.</p>
      {current.length>0&&<select aria-label="Connected hotel" className="rounded-lg border bg-background p-3" value={hotel?.chef_id||""} onChange={e=>progress(0,e.target.value)}><option value="">Choose a connected hotel</option>{current.map(c=><option key={c.id} value={c.chef_id}>{c.name}</option>)}</select>}
      {!d.pilots?<Button className={primary} onClick={()=>open("add")}>Connect an approved test hotel</Button>:<Button onClick={()=>visit("Connected hotels")}>View approved WhatsApp hotels</Button>}
      <a className="underline" href="/admin/onboarding-drafts?view=partners&start=add">New hotel? Start a hotel application →</a>
    </div>:!hotel?<Button onClick={()=>progress(0,"")}>Choose a hotel again</Button>:<>
     {draft.step===1&&<><p>{hotel.eligible?"Hotel verified and active with Partner access. Continue to WhatsApp setup.":"Resolve hotel approval or Partner access before continuing."}</p><a className="block underline" href="/admin/onboarding-drafts?view=partner-readiness">Review hotel approvals</a></>}
     {draft.step===2&&<><p>{d.provider==="mock"?"Enable this test number to unlock menu setup. No messages go to customers.":"The owner must authorize the number in Partner Dashboard → WhatsApp Commerce. Choose Coexistence for an existing Business app number."}</p>
      {hotel.status==="active"?<Badge good text="Connection active"/>:d.provider==="mock"?<Button disabled={busy||!hotel.eligible} onClick={()=>commit({action:"status",id:hotel.id,status:"active",revision:hotel.revision},"Test connection active.")}>Enable test setup</Button>:<Button onClick={()=>visit("Plans & billing")}>Review verification</Button>}</>}
     {draft.step===3&&<><p>Turn on “Show menu and prices”, choose languages and save the greeting. Check stock in Partner → Menu.</p>
      <Button disabled={!menu||hotel.status!=="active"} onClick={()=>open(hotel)}>{menu?.journey_config?.ordering?"Edit menu settings":"Set up menu"}</Button></>}
     {draft.step===4&&<><p>Find {hotel.name} and review rider coverage or approved hotel self-delivery. Return to this tab when done.</p><a className="block underline" target="_blank" rel="noopener" href="/admin/delivery-settings">Review delivery options ↗</a></>}
     {draft.step===5&&<p>Check {hotel.name} in the statement below. Defaults apply only when a hotel first connects.</p>}
     {draft.step===6&&<p>{d.provider==="mock"?"Run the Hotel A example below. This sample does not verify your selected hotel.":"Test only with an authorized phone after outbound approval."}</p>}
     {draft.step===7&&<div className="rounded-xl bg-muted p-4 space-y-2"><p>Hotel · {hotel.eligible?"Eligible":"Review required"}</p><p>WhatsApp · {readable(hotel.status)}</p><p>Menu · {menu?.journey_config?.ordering?"Enabled":"Needs setup"}</p><p>Service · {online?"Online":"Check settings"}</p><p>Delivery · {reviewed.delivery===hotel.id?"Reviewed in this session":"Check step 5"}</p><p>Plan · {reviewed.billing===hotel.id?"Reviewed in this session":"Check step 6"}</p><p>Confirm delivery, billing and a hotel-specific test separately. This review does not activate live orders.</p></div>}
    </>}
    {hotel&&(draft.step===4||draft.step===5)&&<label className="flex items-center gap-3 rounded-xl bg-muted p-4">
     <input type="checkbox" checked={reviewed[draft.step===4?"delivery":"billing"]===hotel.id}
       onChange={e=>review({...reviewed,[draft.step===4?"delivery":"billing"]:e.target.checked?hotel.id:""})}/>
     {draft.step===4?"I checked delivery for this hotel":"I checked this hotel’s plan below"}
    </label>}
    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
     <Button variant="outline" disabled={!draft.step} onClick={()=>progress(draft.step-1)}>Back</Button>
     <button onClick={()=>visit("Dashboard")} className="underline">Save draft in this tab</button>
     {draft.step<7?<Button className={primary} disabled={!hotel||busy||(draft.step===4&&reviewed.delivery!==hotel.id)||(draft.step===5&&reviewed.billing!==hotel.id)||(draft.step===6&&d.provider==="mock"&&!rehearsal.data)||(draft.step>=1&&!hotel.eligible)||(draft.step>=2&&hotel.status!=="active")||(draft.step>=3&&!menu?.journey_config?.ordering)} onClick={()=>progress(draft.step+1)}>Continue →</Button>:<Button onClick={()=>visit("Connected hotels")}>View hotels</Button>}
    </div>
   </section>}
  {d?.environment==="qa"&&d.provider==="mock"&&(area==="Dashboard"||(onboarding&&draft.step===6))&&<section className={card+" p-5 space-y-3"} aria-label="QA mock order">
   <div className="flex flex-wrap items-center justify-between gap-3">
    <div><h2 className="font-semibold text-base">Direct QA Test Hotel A · Mock order</h2>
    <p className={hint}>Test onboarding, chat, payment, delivery and settlement with two sample thalis.</p></div>
    <Button className={primary} disabled={!online||rehearsal.isPending} onClick={()=>rehearsal.mutate()}>
     {rehearsal.isPending?"Running mock order…":rehearsal.data?"Run another mock order":"Run mock order"}
    </Button>
   </div>
   <p className={hint}>QA simulation only. The hotel stays in draft. No real messages, payment, order records or payouts.</p>
   {!online&&<p>Enable test mode and wait for the worker to come online.</p>}
   {rehearsal.isError&&<p role="alert">Run unavailable. Check test mode, Hotel A draft and Partner link. Wait a minute before retrying.</p>}
   {rehearsal.data&&<div role="status" className="rounded-xl bg-emerald-50 p-4 text-emerald-950">
     <strong>Mock settlement complete</strong>
     <ol className="list-decimal pl-5 space-y-1 mt-2">
      <li>Hotel and Partner matched · {rehearsal.data.checks} onboarding requirements simulated</li>
      <li>Signed chat · {rehearsal.data.inbound} inbound · {rehearsal.data.replies} mock replies including delivery</li>
      <li>Mock payment received · ₹{rehearsal.data.amount/100}</li>
      <li>Kitchen accepted · Rider picked up and delivered</li>
      <li>Hotel ₹{rehearsal.data.hotel/100} · Rider ₹{rehearsal.data.rider/100} · Outstanding ₹0</li>
      {rehearsal.data.mockOtpVerified&&<li>Mock WhatsApp OTP checked · Wrong code and different phone rejected · No login or message sent</li>}
      {rehearsal.data.previewPaise!==undefined&&<li>Sample plan · ₹{(rehearsal.data.previewPaise/100).toFixed(2)} balanced in preview · No charge</li>}
     </ol>
     <details className="mt-2"><summary className="cursor-pointer">Show test steps</summary>
      <p className="break-all">{rehearsal.data.orderId}</p>
      <p className="break-words">{rehearsal.data.trace.map(s=>s.replaceAll("_"," ").toLowerCase()).join(" → ")}</p>
     </details>
   </div>}
  </section>}
  {!dialog&&issue}
  {feedback&&<p role="status" className="rounded-xl bg-emerald-100 p-3 text-emerald-950">{feedback}</p>}
  {d&&<>
   {(!guided||area==="Plans & billing"||(onboarding&&draft.step===5))&&<Commerce expanded={guided}/>}
   {d.provider==="meta_qa"&&<p role="status" className="rounded-xl bg-amber-100 p-4 text-amber-950"><strong>WhatsApp Cloud API · QA</strong> {d.outbound?"Real messages enabled for approved test phones only.":"Outbound messages disabled. Do not start a test order."} Use the provisioned test number for each hotel.</p>}
   {(!guided||area==="Settings")&&<section className="overflow-hidden rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-50">
    <div className="flex flex-wrap items-center justify-between gap-4 p-5">
     <div className="space-y-2"><div className="flex flex-wrap items-center gap-2"><Badge good={online} text={online?"Test mode on":!d.settings.enabled?"Test mode off":"Service waiting"}/>
       <span className="text-xs font-medium">{readable(d.environment)} · Worker {d.settings.healthy?"online":"offline"}</span></div>
      <h2 className="text-lg font-semibold">{!d.allowed?"Direct is disabled in this environment":!d.settings.healthy?"Waiting for the message worker":next===3?ready.length+" "+(ready.length===1?"hotel is":"hotels are")+" set up for testing":guide[next][0]}</h2>
      <p className="max-w-xl text-sm opacity-85">{!d.allowed||!d.settings.healthy?"Check the backend connection and refresh this page.":next===3?d.simulator?"Select Test as Customer and send Hi to try an order. No real messages or payments.":d.provider==="meta_qa"?"Send Hi to the Meta test number from an approved phone.":"Follow test chats here. No messages go to real WhatsApp numbers.":guide[next][1]}</p>
     </div>
     <Button className={online?"bg-white text-emerald-950 hover:bg-emerald-100":primary} disabled={busy||(!d.settings.enabled&&(!d.allowed||!d.settings.healthy))}
       onClick={()=>d.settings.enabled?open("pause"):toggle()}>{d.settings.enabled?"Pause Direct":"Enable test mode"}</Button>
    </div>
    <div className="grid grid-cols-2 gap-3 border-t border-emerald-200/70 px-5 py-3 sm:grid-cols-4">
     {[current.length?"Hotel connected":"Connect hotel",ready.length?"Menu enabled":"Set up menu",online?"Test mode on":"Test mode help","View chats"].map((label,i)=><button key={label} className="flex items-center gap-2 text-left text-sm font-medium hover:underline"
        onClick={()=>i===3?go("Conversations"):i===2?open("guide"):i===0&&!current.length&&!d.pilots?open("add"):go("Hotels")}>
        <span className={"grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs "+(([current.length,ready.length,online][i])?"bg-emerald-700 text-white":"border border-emerald-600")}>{[current.length,ready.length,online][i]?<Check size={14}/>:i+1}</span>{label}
     </button>)}
    </div>
   </section>}
   {!guided&&<nav id="direct-sections" aria-label="Direct sections" className="grid grid-cols-2 gap-1 rounded-xl border bg-card p-1 sm:grid-cols-4">
    {tabs.map((t,i)=>{const Icon=icons[i];return <button key={t} aria-pressed={tab===t} className={"flex items-center justify-center gap-2 rounded-lg px-2 py-2.5 text-sm font-medium "+(tab===t?"bg-emerald-700 text-white":"text-muted-foreground hover:bg-muted")} onClick={()=>go(t)}><Icon size={16}/>{businessLabel(t)}</button>})}
   </nav>}
   {showHotel&&tab==="Hotels"&&<section className={card+" divide-y"}>
    <div className="flex flex-wrap items-center justify-between gap-3 p-5"><div><h2 className="text-lg font-semibold">Connected partners</h2>
     <p className={hint}>{active.length} active · {ready.length} with menu enabled</p></div>
     {d.shared?<Button className={primary} onClick={()=>open("add")}>Assign QA tester</Button>:d.pilots?d.pilots.filter(p=>!d.connections.some(c=>c.id===p.connection)).map(p=>
      <Button key={p.connection} disabled={busy} onClick={()=>commit({action:"pilot",id:p.connection},"Number linked. Activate the hotel and set up its menu.")}>Link {p.displayNumber ?? "Meta QA sender"} to {p.hotel}</Button>):
      <Button className={primary} onClick={()=>open("add")}><Plus size={16} className="mr-2"/>Connect hotel</Button>}</div>
    {journeys.isError&&<p role="alert" className="p-4">Menu settings unavailable. Check the journey service and refresh.</p>}
    {!current.length&&<p className="p-6 text-center">Connect your first test hotel to get started.</p>}
    {current.map(c=>{
     const setup=link(c.id),cfg=setup?.journey_config;
     return <article key={c.id} className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
       <div className="min-w-0 space-y-2"><div className="flex flex-wrap items-center gap-2"><h3 className="break-all font-semibold">{c.name}</h3>
        <Badge good={c.status==="active"&&c.eligible} text={c.eligible?readable(c.status):"Needs verification"}/></div>
        <p className={hint}>{d.pilots ? "Meta QA · " + (d.pilots.find(p=>p.connection===c.id)?.displayNumber ?? "Number unavailable") : "Mock connection"}</p>
        {d.pilots && <p className={hint}>{c.last_inbound_at ? "Last Meta webhook received " + new Date(c.last_inbound_at).toLocaleString() : "Waiting for first Meta webhook"}</p>}
        <p className={hint}>{!c.eligible?"Check hotel verification, active status and partner access.":c.status==="pending"?"Activate this hotel to configure its menu.":c.status==="paused"?"Resume this connection to receive chats.":!cfg?"Configure the welcome message and menu to start.":(cfg.ordering?"Menu on":"Menu off")+" · "+cfg.languages.map(readable).join(", ")+" · "+(cfg.support?"Staff support on":"Automated only")}</p>
       </div>
       <div className="flex flex-wrap gap-2">
        {d.pilots&&(d.shared||c.status==="active")&&<Button variant="outline" disabled={busy||health.isPending} onClick={()=>health.mutate(c.id)}>Check Meta access</Button>}
        {c.status==="active"?<>

         {guided&&<Button variant="outline" onClick={()=>{progress(1,c.chef_id);visit("Hotel onboarding")}}>Review setup</Button>}
         <Button variant="outline" disabled={busy||!setup} onClick={()=>open(c)}><Settings2 size={15} className="mr-2"/>Configure</Button>
         <Button variant="ghost" onClick={()=>{go("Conversations");filterBy(c.id)}}>View chats <ArrowRight size={15} className="ml-2"/></Button>
        </>:<Button className={primary} disabled={busy||!c.eligible} onClick={()=>commit({action:"status",id:c.id,status:"active",revision:c.revision},"Hotel activated. Choose Configure to set up its menu.")}>{c.status==="pending"?"Activate hotel":"Resume hotel"}</Button>}
       </div>
      </div>
      <details><summary className="cursor-pointer text-xs font-medium text-muted-foreground">Connection details and controls</summary>
       <div className="mt-3 space-y-2 break-all rounded-lg bg-muted/60 p-3 text-xs"><p>Hotel ID · {c.chef_id}</p><p>Business account · {c.business_account_id}</p><p>Phone ID · {c.phone_number_id}</p>
        <div className="flex flex-wrap gap-2">
        {c.status==="active"&&<Button variant="outline" size="sm" disabled={busy} onClick={()=>{if(window.confirm("Pause test conversations for "+c.name+"?"))commit({action:"status",id:c.id,status:"paused",revision:c.revision},"Hotel paused.")}}>Pause hotel</Button>}
        <Button variant="ghost" size="sm" className="text-red-600" disabled={busy} onClick={()=>{if(window.confirm("Permanently revoke this test connection for "+c.name+"? You will need a new connection to use Direct again."))commit({action:"status",id:c.id,status:"revoked",revision:c.revision},"Connection revoked.")}}>Revoke connection</Button>
        </div>
       </div></details>
     </article>})}
    <div className="flex flex-wrap items-center justify-between gap-2 p-4"><p className={hint}>Hotels without a custom setup use the default greeting.</p><Button variant="outline" onClick={()=>open("welcome")}>Edit default greeting</Button></div>
   </section>}
   {(tab==="Conversations"||tab==="Orders")&&<section className={card+" divide-y"}>
    <div className="flex flex-wrap items-center justify-between gap-3 p-5"><div><h2 className="text-lg font-semibold">{tab==="Orders"?"WhatsApp orders":"Recent conversations"}</h2>
      <p className={hint}>{tab==="Orders"?"Paid orders need Confirm to Chef before the kitchen can see them.":"Latest 100 chats. Select a conversation to see its cart."}</p></div>
      {tab==="Conversations" && <span className={hint}>{chats.filter(s=>s.journey_state==="HUMAN_HANDOVER" && s.state==="OPEN").length} open support requests</span>}
      <select aria-label="Filter by hotel" className="max-w-full rounded-lg border bg-background p-2" value={filter} onChange={e=>filterBy(e.target.value)}><option value="">All hotels</option>{current.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select>
    </div>
    {tab==="Conversations"?journeys.isError?<p className="p-5">Could not load chats. Try refreshing.</p>:!chats.length?<p className="p-5">{journeys.isLoading?"Loading…":"No chats yet. Start a test using the mock provider."}</p>:
     chats.map(s=>{
      const expired=s.state==="EXPIRED"||!!(s.cart_until&&Date.parse(s.cart_until)<=Date.now()&&s.journey_state!=="ORDER_PLACED");
      return <details key={s.id} className="p-4"><summary className="flex cursor-pointer flex-wrap items-center gap-3">
       <div className="min-w-0 flex-1"><strong className="break-all">{s.name}</strong><div className={hint}>{when(s.last_inbound_at)} · {s.cart_units} items</div></div>
       <Badge good={!expired&&!s.last_problem} text={expired?"Expired":readable(s.journey_state)}/><ChevronDown size={16}/></summary>
       <div className="mt-3 space-y-2 rounded-lg bg-muted/60 p-3"><p>Chat reference · {s.id.slice(0,8)}</p>
        {s.items?.map((item,i)=><p className="break-all" key={i}>{item.quantity} × {item.id} {item.variantId}</p>)}
        {s.last_problem&&<p>Last issue · {readable(s.last_problem)}</p>}
        {s.journey_state==="HUMAN_HANDOVER"&&<p>{s.claimed?"Partner is helping":"Waiting for a partner to claim this chat"}</p>}
       </div></details>}):
     orders.isError?<p className="p-5">Could not load orders. Try refreshing.</p>:<>
      <div className="space-y-3 p-4">
       <div className="flex flex-wrap items-end gap-3">
        <label>Order date (IST)<input type="date" className="block rounded border bg-background p-2" value={criteria.date} onChange={e=>setCriteria({...criteria,date:e.target.value})}/></label>
        {(["method","paymentStatus","status"] as const).map(k=><label key={k}>{k==="method"?"Delivery":k==="status"?"Order":"Payment"}
          <select className="block rounded border bg-background p-2" value={criteria[k]} onChange={e=>setCriteria({...criteria,[k]:e.target.value})}>
            <option value="">All</option>{Array.from(new Set((orders.data??[]).map(o=>o[k]))).sort().map(x=><option key={x} value={x}>{readable(x)}</option>)}
          </select></label>)}
        <Button variant="outline" onClick={()=>{filterBy("");setCriteria({date:"",status:"",paymentStatus:"",method:""})}}>Clear filters</Button>
       </div>
       <p className={hint}>WhatsApp only · Latest 500 · {visibleOrders.length} matching · {visibleOrders.filter(o=>o.paymentStatus==="pending").length} payment pending · {visibleOrders.filter(o=>o.paymentStatus==="confirmed").length} confirmed · {visibleOrders.filter(o=>o.status==="cancelled").length} cancelled</p>
      </div>
      {!visibleOrders.length&&<p className="p-5">{orders.isLoading?"Loading…":orders.data?.length?"No orders match these filters.":"No WhatsApp orders yet. Orders appear after the customer confirms checkout."}</p>}
      {visibleOrders.map(o=><div key={o.id} className="flex flex-wrap items-center gap-4 p-4">
       <div className="min-w-0 flex-1"><strong className="break-all">{o.chefName}</strong><div className={hint}>#{o.id.slice(0,8)} · {when(o.createdAt)}</div></div>
       <span>{readable(o.method)} · {readable(o.route||o.status)}{o.refund&&!d.simulator?" · Refund "+readable(o.refund):""}</span>
       <strong>₹{Number(o.total).toFixed(2)}</strong><span>{o.status==="confirmed"&&o.paymentStatus!=="confirmed"?"Check payment before release":readable(o.status)}</span><Badge text={"Payment "+readable(o.paymentStatus).toLowerCase()} good={["paid","confirmed"].includes(o.paymentStatus)}/>
       {d.testOrders?.find(row=>row.id===o.id)?.refund?
         <Badge text={"Mock refund · "+readable(d.testOrders.find(row=>row.id===o.id)!.refund!)} good={d.testOrders.find(row=>row.id===o.id)?.refund==="success"}/>:
        o.status==="pending"&&o.paymentStatus==="paid"&&<>
        {d.simulator&&<Button variant="outline" disabled={busy} onClick={()=>{if(window.confirm("Request a full local mock refund for #"+o.id.slice(0,8)+"? No real money moves.")){fail("");report("");refund.mutate(o);}}}>Mock refund</Button>}
        <Button className={primary} disabled={busy} onClick={()=>{if(window.confirm("Release #"+o.id.slice(0,8)+" to "+o.chefName+"?")){fail("");report("");release.mutate(o.id);}}}>Confirm to Chef</Button></>}
      </div>)}
      <div className="p-4"><Link href="/admin/orders" className="font-medium underline">Manage all orders</Link></div>
     </>}
   </section>}
   {tab==="Activity"&&<section className={card+" divide-y"}>
    <div className="p-5"><h2 className="text-lg font-semibold">Message activity</h2>
     <p className={hint}>{d.queue.inbound} incoming and {d.queue.outbound} outgoing messages waiting</p></div>
    <details className="p-5"><summary className="cursor-pointer font-semibold">Recent message issues ({d.failures.length})</summary>
     {!d.failures.length&&<p className="mt-2">No recent issues.</p>}
     {d.failures.map(f=><div key={f.direction+f.id} className="mt-3 space-y-1 break-words border-t pt-3">
      <strong>{d.connections.find(c=>c.id===f.connection_id)?.name} · {f.direction==="out"?"Outgoing":"Incoming"}</strong>
      <p>{readable(f.error_code||f.state)} · {f.attempts} attempts</p><p className="break-all text-xs text-muted-foreground">Reference {f.correlation}</p>
      {f.direction==="out"&&f.error_code==="transient"&&f.state==="dead"&&<Button variant="outline" disabled={busy} onClick={()=>commit({action:"retry",id:f.id,connectionId:f.connection_id},"Retry queued.")}>Retry message</Button>}
     </div>)}</details>
    <details className="p-5"><summary className="cursor-pointer font-semibold">Admin history</summary>
     {d.audit.map((a,i)=><div key={i} className="mt-3 border-t pt-3"><strong>{readable(a.action)} · {d.connections.find(c=>c.id===a.connection_id)?.name??"All hotels"}</strong>
      <p className={"break-all "+hint}>{when(a.occurred_at)} · {a.actor} · {a.before_state} → {a.after_state}</p></div>)}</details>
    <details className="p-5"><summary className="cursor-pointer font-semibold">Revoked connections</summary>
      {d.connections.filter(c=>c.status==="revoked").map(c=><p key={c.id} className="mt-2 break-all">{c.name} · {c.phone_number_id}</p>)}</details>
   </section>}
   <p className={"flex items-center gap-2 "+hint}><ShieldCheck size={16}/>{d.provider==="meta_qa"?"Meta QA · Test recipients only":"Test accounts only · No real payments or WhatsApp messages"}</p>
   <Dialog open={!!dialog} onOpenChange={v=>{if(!v&&!save.isPending)open(undefined)}}>
    <DialogContent className="max-h-[90dvh] max-w-[min(94vw,32rem)] overflow-y-auto">
     <DialogHeader><DialogTitle>{connection?"Configure hotel":dialog==="add"?(d.shared?"Assign a QA tester":"Connect a test hotel"):dialog==="guide"?"How to test Direct":dialog==="pause"?"Pause all hotels?":"Default greeting"}</DialogTitle>
      <DialogDescription className="break-words">{connection?.name??(dialog==="add"?"Only verified, active hotels with a partner account can connect.":dialog==="guide"?"Use the local test provider. A real phone number will not work.":dialog==="pause"?"This stops test conversations across every hotel until you enable Direct again.":"Used before a hotel has its own setup.")}</DialogDescription></DialogHeader>
     {issue}
     {dialog==="guide"&&<ol className="space-y-4">{guide.map(([title,description],i)=><li className="flex gap-3" key={title}>
       <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-100 text-sm font-semibold text-emerald-900">{i+1}</span><div><h3 className="font-semibold">{title}</h3><p className={hint}>{description}</p></div></li>)}</ol>}
     {dialog==="pause"&&<div className="flex justify-end gap-2"><Button variant="outline" onClick={()=>open(undefined)}>Cancel</Button><Button disabled={busy} onClick={toggle}>Pause all hotels</Button></div>}
     {dialog==="add"&&<form className="grid gap-4 text-sm" onSubmit={e=>{e.preventDefault();const id=new FormData(e.currentTarget).get("chefId");if(!id)return;
      if(d.shared){const tester=new FormData(e.currentTarget).get("tester");if(tester)commit({action:"shared_tester",chefId:id,tester},"Tester assigned. Activate the connection and configure the menu.");return;}
      const suffix=crypto.randomUUID();commit({action:"register",chefId:id,account:"test-business-"+suffix,phone:"test-phone-"+suffix},"Hotel connected. Activate it to continue.");}}>
      <label>Find a partner<Input value={search} onChange={e=>find(e.target.value)} placeholder="Search by business name"/></label>
      <label>Choose a partner<select required name="chefId" className="mt-1 block w-full min-w-0 max-w-full rounded-lg border bg-background p-2">
       <option value="">{hotels.isLoading?"Loading partners…":"Select a verified partner"}</option>
       {available.filter(h=>h.name.toLowerCase().includes(search.trim().toLowerCase())).map(h=><option value={h.id} key={h.id}>{h.name}</option>)}</select></label>
      {d.shared&&<label>Approved tester<select required name="tester" className="mt-1 block w-full rounded-lg border bg-background p-2">
       <option value="">Choose a WhatsApp tester</option>
       {d.shared.testers.map(t=><option key={t.key} value={t.key}>••{t.ending} · {d.connections.find(c=>c.id===t.connection)?.name??"Unassigned"}</option>)}
      </select></label>}
      {hotels.isError?<p role="alert">Could not load hotels. Close and try again.</p>:!hotels.isLoading&&!available.length?<p>No approved hotel is available. <a className="underline" href="/admin/onboarding-drafts?view=partners&start=add">Start a hotel application</a> or <Link className="underline" href="/admin/chefs">review existing hotels</Link>.</p>:<p className={hint}>{d.shared?`Testers send messages to ${d.shared.displayNumber}. Before moving a tester, pause the old connection and let any open session expire.`:"Direct generates test business and phone IDs. You can review these in connection details."}</p>}
      <Button className={primary} disabled={busy||!available.length}>{d.shared?"Assign tester":"Connect hotel"}</Button></form>}
     {dialog==="welcome"&&<form className="space-y-4" onSubmit={e=>{e.preventDefault();commit({action:"settings",enabled:d.settings.enabled,revision:d.settings.revision,welcome:new FormData(e.currentTarget).get("welcome")},"Default greeting saved.");}}>
      <Input required name="welcome" aria-label="Default greeting" maxLength={400} defaultValue={d.settings.welcome}/><Button disabled={busy}>Save greeting</Button></form>}
     {connection&&selected&&<HotelForm key={connection.id} hotel={connection} setup={selected} busy={busy} onSave={config=>commit({id:connection.id,version:selected.journey_revision,config},"Settings saved for "+connection.name+".")}/>}
    </DialogContent>
   </Dialog>
  </>}
 </div></div></div></AdminLayout>;
}
