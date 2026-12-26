import { CustomerBillCard } from "@/components/CustomerBillCard";
import {savedOrderBill,savedMoney} from '@/lib/orderPresentation';
export function SavedOrderBill({order,paymentLabel}:{order:any;paymentLabel?:string}){
 const {rows,totalPaise,reconciles,savingsPaise,payment}=savedOrderBill(order);
 return <div className="min-w-0 space-y-4 text-sm" data-testid="saved-order-bill">
  {!reconciles&&<p className="text-muted-foreground" role="status">Detailed breakdown unavailable for this historical order. The saved total is shown below.</p>}
  <CustomerBillCard rows={rows} tax={reconciles ? order.billingSnapshot?.tax : undefined} total={totalPaise} totalLabel={payment.totalLabel}/>
  {savingsPaise!==undefined&&<p className="text-xs text-muted-foreground">Product offers of {savedMoney(savingsPaise)} are already included in the item subtotal.</p>}
  <dl className="grid gap-2 text-xs text-muted-foreground"><div className="flex flex-wrap justify-between gap-2"><dt>Payment status</dt><dd>{paymentLabel ?? payment.statusLabel}</dd></div><div className="flex flex-wrap justify-between gap-2"><dt>Payment method</dt><dd>{payment.methodLabel}</dd></div>{payment.refundPaise!==undefined&&<div className="flex justify-between gap-3"><dt>Refunded</dt><dd>{savedMoney(payment.refundPaise)}</dd></div>}</dl>
 </div>;
}
