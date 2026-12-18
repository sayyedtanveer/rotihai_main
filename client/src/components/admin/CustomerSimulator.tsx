import {useEffect,useRef,useState} from "react";
import {Send,CheckCheck,ArrowLeft,Store,RotateCcw} from "lucide-react";
import api from "@/lib/apiClient";
import {Dialog,DialogContent,DialogDescription,DialogTitle} from "@/components/ui/dialog";

type Reply={
 session?:string;until?:number;body?:string;state?:string;choices?:{title:string;description?:string;id:string}[];
 checkout?:boolean;address?:string;changed?:boolean;lines?:{name:string;size?:string;quantity:number;total:number}[];
 bill?:{payablePaise:number;discountPaise:number;deliveryFeePaise:number;platformFeePaise:number;gstAdditionalPaise?:number};
 original?:number;savings?:number;order?:string;status?:string;payment?:string;amount?:number;canSettle?:boolean
};
const money=(n=0)=>"₹"+(n/100).toFixed(2);
const sample="10|Demo|Road|Area|Mumbai|400070|Park";
const option="w-full rounded-xl bg-white px-4 py-3 text-center font-semibold text-emerald-800 shadow-sm hover:bg-emerald-50 disabled:opacity-50";
const primary=option+" !bg-emerald-700 !text-white hover:!bg-emerald-800";
export function CustomerSimulator({close,hotels}:{close:()=>void;hotels:string[]}){
 const [hotel,pick]=useState(hotels[0]);
 const [session,setSession]=useState("");
 const [messages,setMessages]=useState<{mine:boolean;text:string}[]>([]);
 const [reply,setReply]=useState<Reply>({});
 const [draft,type]=useState("");
 const [busy,wait]=useState(false);
 const [error,fail]=useState("");
 const [agree,check]=useState(false);
 const [expires,until]=useState(0);
 const bottom=useRef<HTMLDivElement>(null);
 useEffect(()=>{bottom.current?.scrollIntoView({block:"end"});},[messages,busy,error,reply]);
 const tracking=!!reply.order;
 const chat=!!session&&!reply.bill&&!tracking;
 function reset(){
  if(session&&!window.confirm("Leave this test? Existing orders will stay in Orders."))return;
  setSession("");setMessages([]);setReply({});type("");fail("");check(false);
 }
 async function send(action:string,value?:string,label?:string){
  if(busy)return;
  wait(true);fail("");
  try{
   const {data:r}=await api.post<Reply>("/api/admin/whatsapp/simulator",{
    action,hotel,session:session||undefined,value,consent:action==="confirm"&&agree?true:undefined
   },{timeout:35000});
   if(r.session){setSession(r.session);until(r.until!);}
   setMessages(m=>[...m,...(label?[{mine:true,text:label}]:[]),...(r.body?[{mine:false,text:r.body}]:[])]);
   setReply(r);type("");check(false);
  }catch{
   fail(action==="start"?"Could not start. Check test mode, the active local payment profile and the hotel menu.":action==="confirm"?"Order confirmation unclear. Check Orders before trying again.":tracking?"Could not verify payment. Refresh status before retrying.":"No reply received. Check the worker or send restart to begin again.");
  }finally{wait(false);}
 }
 const bill=reply.bill;
 const canPay=reply.status==="pending"&&["created","pending","failed","abandoned"].includes(reply.payment||"");
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)close()}}>
  <DialogContent className="flex h-[min(94dvh,800px)] w-[min(100vw,448px)] flex-col gap-0 overflow-hidden border-0 bg-[#efeae2] p-0 text-sm text-slate-900 [&>button]:hidden">
   <header className="flex items-center gap-3 bg-[#075e54] p-4 text-white">
    <button aria-label="Close simulator" disabled={busy} onClick={close}><ArrowLeft/></button>
    <div className="rounded-full bg-white/20 p-2"><Store size={20}/></div>
    <div className="flex-1"><DialogTitle className="text-base">{session?"Test Hotel "+hotel:"Test as Customer"}</DialogTitle>
     <DialogDescription className="text-xs text-emerald-100">{session?"Local mock · Ends "+new Date(expires).toLocaleTimeString():"Local WhatsApp simulator"}</DialogDescription></div>
    {session&&<button disabled={busy} aria-label="Change test hotel" title="Change test hotel" onClick={reset}><RotateCcw size={19}/></button>}
   </header>
   <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
    <p className="mx-auto w-fit rounded-lg bg-amber-100 px-3 py-2 text-center text-xs text-amber-950">Test data only · No real messages or charges</p>
    {!session?<div className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">
     <h2 className="text-lg font-bold">Choose a test hotel</h2>
     <p>Use a verified test customer to browse the menu, place a local order and try a mock payment.</p>
     {hotels.map(h=><button key={h} aria-pressed={h===hotel} disabled={busy} onClick={()=>pick(h)} className={option+" border "+(hotel===h?"border-emerald-700 !bg-emerald-50":"")}>Test Hotel {h} {hotel===h?"✓":""}</button>)}
     <button className={primary} disabled={busy||!hotel} onClick={()=>send("start")}>Start chat</button>
    </div>:<>
     {!messages.length&&<div className="rounded-xl bg-white p-4 shadow-sm">Send <b>Hi</b> below to start shopping. Use the buttons in each reply to make your selection.</div>}
     <div role="log" className="space-y-2">{messages.map((m,i)=><div key={i} className={"w-fit max-w-[92%] whitespace-pre-wrap break-words rounded-xl px-3 py-2 shadow-sm "+(m.mine?"ml-auto rounded-tr-none bg-[#d9fdd3]":"rounded-tl-none bg-white")}>{m.text}{m.mine&&<CheckCheck className="ml-2 inline text-sky-600" size={15}/>}</div>)}</div>
     {chat&&!busy&&<div className="grid gap-2">
      {!messages.length&&<button className={primary} onClick={()=>send("text","Hi","Hi")}>Send Hi</button>}
      {reply.state==="ADDRESS_CAPTURE"&&<button className={primary} onClick={()=>send("text",sample,"Demo Road, Mumbai 400070")}>Use sample Mumbai address</button>}
      {reply.state==="LOCATION"&&<button className={primary} onClick={()=>send("pin",undefined,"Shared test location")}>Share test location</button>}
      {reply.state==="QUANTITY_SELECTION"&&<div className="flex gap-2">{["1","2","3","4"].map(q=><button className={option} key={q} onClick={()=>send("text",q,q)}>{q}</button>)}</div>}
      {reply.checkout&&<button className={primary} onClick={()=>send("review")}>Review address & bill</button>}
      {reply.choices?.map(c=><button className={option} key={c.id} onClick={()=>send("choice",c.id,c.title)}>{c.title}{c.description&&<span className="block text-xs font-normal text-slate-600">{c.description}</span>}</button>)}
     </div>}
     {bill&&<section className="space-y-3 rounded-xl bg-white p-4">
      <h2 className="font-bold">Review your test order</h2>
      {reply.changed&&<p>Prices changed. Check the new total.</p>}
      <p>{reply.address}</p>
      {reply.lines?.map((l,i)=><div key={i} className="flex justify-between gap-2"><span>{l.quantity} × {l.name} {l.size}</span>{money(l.total)}</div>)}
      <div className="border-t pt-2">{Object.entries({"Item subtotal":reply.original,"Savings":-((reply.savings||0)+bill.discountPaise),"Delivery":bill.deliveryFeePaise,"Platform fee":bill.platformFeePaise,"Additional GST":bill.gstAdditionalPaise,"Total":bill.payablePaise}).map(([name,n])=><div key={name} className="flex justify-between py-1 last:font-bold">{name}<span>{money(n)}</span></div>)}</div>
      <label className="flex gap-2"><input type="checkbox" checked={agree} onChange={e=>check(e.target.checked)}/>I confirm the address and bill and agree to WhatsApp order updates for this test.</label>
      <button className={primary} disabled={!agree||busy} onClick={()=>send("confirm")}>Place test order · {money(bill.payablePaise)}</button>
      <button className={option} disabled={busy} onClick={()=>send("text","menu","Menu")}>Back to menu</button>
     </section>}
     {tracking&&<section className="space-y-3 rounded-xl bg-white p-4" aria-live="polite">
      <h2 className="text-lg font-bold">Test order · {money(reply.amount)}</h2>
      <p className="break-all text-xs">{reply.order}</p>
      <p className="capitalize">Order · {reply.status}<br/>Payment · {reply.payment}</p>
      {canPay&&(reply.canSettle?<>
       <p>Choose the result for this mock payment.</p>
       <button className={primary} disabled={busy} onClick={()=>send("success")}>Simulate success</button>
       <button className={option} disabled={busy} onClick={()=>send("failed")}>Simulate failure</button>
      </>:<button className={primary} disabled={busy} onClick={()=>send("pay")}>{reply.payment==="failed"?"Retry mock payment":"Open mock payment"}</button>)}
      <button className={option} disabled={busy} onClick={()=>send("track")}>Refresh status</button>
      <button className={option} disabled={busy} onClick={reset}>New test</button>
     </section>}
    </>}
    {busy&&<span role="status" className="inline-block rounded-lg bg-white px-4 py-2">{!session?"Verifying test customer…":chat?"Waiting for hotel…":"Checking order…"}</span>}
    {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
    <div ref={bottom}/>
   </div>
   {chat&&<form className="flex gap-2 p-3 pt-1" onSubmit={e=>{e.preventDefault();if(draft.trim())void send("text",draft.trim(),draft.trim())}}>
    <input autoFocus aria-label="Customer message" className="min-w-0 flex-1 rounded-full bg-white px-4 text-base" placeholder={messages.length?"Message":"Type Hi"} maxLength={500} value={draft} onChange={e=>type(e.target.value)} disabled={busy}/>
    <button aria-label="Send message" disabled={busy||!draft.trim()} className="rounded-full bg-emerald-700 p-3 text-white disabled:opacity-50"><Send size={20}/></button>
   </form>}
  </DialogContent>
 </Dialog>;
}
