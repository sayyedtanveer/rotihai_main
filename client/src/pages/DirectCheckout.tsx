import React,{useState} from "react";
import OrderGatewayCheckout from "@/components/OrderGatewayCheckout";
import api from "@/lib/apiClient";
import {Button} from "@/components/ui/button";

type Review={original:number;savings:number;hotel:string;review:string;address:string;methods:string[];changed:boolean;expiresAt:string;
  lines:{name:string;size?:string;quantity:number;total:number}[];
  bill:{discountPaise:number;payablePaise:number;deliveryFeePaise:number;platformFeePaise:number;gstAdditionalPaise?:number}};
const money=(value:number)=>"₹"+(value/100).toFixed(2);
export default function DirectCheckout(){
  const [link]=useState(()=>location.hash.slice(1));
  React.useEffect(()=>{if(link&&!link.startsWith("track="))history.replaceState(null,"",location.pathname);},[link]);
  const [reference,setReference]=useState(link.startsWith("track=")?link.slice(6):"");
  const [review,setReview]=useState<Review>();
  const [approved,setApproved]=useState(false);
  const [busy,setBusy]=useState(false);
  const [gateway,setGateway]=useState<{localMock?:boolean;orderId:string;amount:number;mode:"cashfree_sandbox"|"mock";status:string;payment:string}>();
  const [open,setOpen]=useState(false);
  const [message,setMessage]=useState("");
  async function send(action:string){
    setBusy(true);
    try{
      const {data}=await api.post("/api/direct/checkout",reference?{action,reference}:
        action==="review"?{action,token:link}:{action,token:link,review:review?.review,
          amount:review?.bill.payablePaise,method:"online",addressConfirmed:approved,updates:approved});
      setApproved(false);
      if(data.reference){
        setGateway(data.orderId?data:undefined);
        setReference(data.reference);history.replaceState(null,"","#track="+data.reference);
        setReview(undefined);
        setMessage(data.status?(data.progress||"Order "+data.status)+" · Payment "+data.payment+" · "+money(data.amount):"Order saved. Refresh status to check payment options.");
      }else if(data.review){
        setReview(data);setMessage(data.changed?"Your bill changed. Check the new total.":"");
      }else setMessage("Payment session "+data.state+". Refresh status before retrying.");
    }catch(e:any){
      if(!reference)setReview(undefined);
      setApproved(false);
      setMessage(e.response?.status===401?"Sign in to RotiHai, then reopen your private link.":reference?
        "Payment status unavailable. Refresh before retrying.":"Review again or request a new checkout in chat.");
    }finally{setBusy(false);}
  }
  return <main className="mx-auto max-w-md space-y-5 p-6">
    <p className="text-sm font-semibold text-orange-700">RotiHai Direct · Test checkout</p>
    <h1 className="text-2xl font-bold">{reference?"Order tracking":review?.hotel??"Review your order"}</h1>
    <p role="status">{message}</p>
    {reference?<><p className="break-all">Reference {reference}</p>
      <Button disabled={busy} onClick={()=>send("track")}>Refresh status</Button>{" "}
      {gateway?.status==="pending" && <>
        {gateway.localMock?<Button disabled={busy} onClick={()=>send("pay")}>Open synthetic payment</Button>:gateway.mode && <><Button disabled={busy} onClick={()=>setOpen(true)}>Open test payment</Button>
        <OrderGatewayCheckout isOpen={open} orderId={gateway.orderId} amount={gateway.amount/100} mode={gateway.mode}
          onClose={()=>setOpen(false)} onVerified={()=>{setOpen(false);void send("track");}} onTrack={()=>{setOpen(false);void send("track");}}/></>}
        {["created","pending","failed","abandoned"].includes(gateway.payment) &&
          <Button variant="outline" disabled={busy} onClick={async()=>{
            if(!window.confirm("Cancel this unpaid order?"))return;
            setBusy(true);
            try{await api.post("/api/orders/"+encodeURIComponent(gateway.orderId)+"/cancel");}
            catch{setMessage("Cancellation unavailable. Check the latest status.");}
            finally{await send("track");}
          }}>Cancel unpaid order</Button>}
      </>}</>:
    !review?<Button disabled={busy||!link} onClick={()=>send("review")}>Review with my signed-in account</Button>:
    <section className="space-y-4">
      <p>{review.address}</p>
      {review.lines.map((l,i)=><p className="flex justify-between" key={i}>{l.quantity} × {l.name} {l.size}<span>{money(l.total)}</span></p>)}
      <p>Item subtotal {money(review.original)} · Savings {money(review.savings+review.bill.discountPaise)}</p>
      <p>Delivery {money(review.bill.deliveryFeePaise)} · Platform {money(review.bill.platformFeePaise)} · Additional GST {money(review.bill.gstAdditionalPaise??0)}</p>
      <strong>Total {money(review.bill.payablePaise)}</strong>
      <p>Valid until {new Date(review.expiresAt).toLocaleTimeString()}</p>
      {review.methods.includes("online")?<><label className="block"><input type="checkbox" checked={approved}
        onChange={e=>setApproved(e.target.checked)}/> I confirm the address and bill and agree to WhatsApp order updates.</label>
        <Button disabled={busy||!approved} onClick={()=>send("confirm")}>Place order · Pay online</Button></>:
        <p>No eligible payment method for this test environment.</p>}
    </section>}
  </main>;
}
