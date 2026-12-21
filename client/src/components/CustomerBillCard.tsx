import type { Bill } from "@shared/billing";
import type { CheckoutTaxes } from "@shared/checkoutTaxContract";
import { customerTaxDisclosure } from "@shared/customerTaxDisclosure";
import { savedMoney, type SavedBillRow } from "@/lib/orderPresentation";

function PriceRow({ label, amount }: { label: string; amount: number | undefined }) {
  return <div className="flex items-baseline justify-between gap-3">
    <dt className="min-w-0">{label}</dt>
    <dd className="shrink-0 whitespace-nowrap font-medium tabular-nums">{savedMoney(amount)}</dd>
  </div>;
}

function gstComponents(tax:CheckoutTaxes,included:boolean){
  const lines=tax.lines.filter(line=>line.inclusive===included&&line.gstPaise>0);
  const rates=new Set(lines.map(line=>line.rateBps));
  const rate=lines[0]?.rateBps;
  const keys=["cgstPaise","sgstPaise","utgstPaise","igstPaise"] as const;
  const totals={cgstPaise:0,sgstPaise:0,utgstPaise:0,igstPaise:0};
  for(const line of lines){
    if(!keys.every(key=>Number.isSafeInteger(line[key])&&line[key]>=0)||
       keys.reduce((sum,key)=>sum+line[key],0)!==line.gstPaise)return [];
    for(const key of keys)totals[key]+=line[key];
  }
  if(Object.values(totals).reduce((sum,value)=>sum+value,0)!==(included?tax.includedPaise:tax.additionalPaise))return [];
  const split=totals.cgstPaise>0&&(totals.sgstPaise>0||totals.utgstPaise>0)&&!totals.igstPaise;
  const singleRate=!(totals.sgstPaise&&totals.utgstPaise)&&!(totals.igstPaise&&totals.cgstPaise)&&rates.size===1&&Number.isSafeInteger(rate)&&rate>0;
  return keys.filter(key=>totals[key]>0).map(key=>{
    const percent=singleRate&&(split||key==="igstPaise")?" ("+rate/(split?200:100)+"%)":"";
    return {label:key.replace("Paise","").toUpperCase()+percent,amount:totals[key]};
  });
}

export function CheckoutTaxSection({ tax }: { tax?: CheckoutTaxes }) {
  const gst = customerTaxDisclosure(tax);
  if (!gst || !tax) return null;
  const additional=gstComponents(tax,false);
  const included=gstComponents(tax,true);

  return <details className="group rounded-xl border border-amber-200/80 bg-amber-50/60">
    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3 py-2
      focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700
      [&::-webkit-details-marker]:hidden">
      <span className="min-w-0">
        <span className="block font-semibold">GST &amp; Other Charges</span>
        <span className="block text-xs text-stone-600">View tax breakdown</span>
      </span>
      <span className="flex shrink-0 items-center gap-2 font-semibold tabular-nums text-amber-950">
        {gst.additionalPaise > 0 ? "+" + savedMoney(gst.additionalPaise) : "Included"}
        <span aria-hidden="true" className="block size-1.5 rotate-45 border-b border-r border-current group-open:rotate-[225deg]" />
      </span>
    </summary>
    <dl className="space-y-2 border-t border-amber-200/80 px-3 pb-3 pt-2.5 text-xs">
      {additional.length?additional.map(item=><PriceRow key={item.label} {...item}/>):
        gst.additional.map(line=><PriceRow key={line.id} label={line.label} amount={line.paise}/>)}
      {included.length?included.map(item=><PriceRow key={"included-"+item.label} label={item.label+" (included in price)"} amount={item.amount}/>):
        gst.included.map(line=><PriceRow key={line.id} label={line.label+" (included in price)"} amount={line.paise}/>)}
    </dl>
  </details>;
}

export function billChargeRows(bill: Bill): SavedBillRow[] {
  return [
    { label: "Item Total", paise: bill.subtotalPaise },
    { label: "Delivery Fee", paise: bill.deliveryFeePaise },
    { label: "Platform Fee", paise: bill.platformFeePaise },
    { label: "Coupon discount", paise: -bill.discountPaise },
    { label: "Checkout savings", paise: -bill.bonusCreditPaise },
    { label: "Wallet credit", paise: -bill.walletCreditPaise },
  ].filter((row, index) => index < 2 || row.paise !== 0);
}

const chargeLabels: Record<string, string> = {
  "Item subtotal": "Item Total",
  "Delivery fee": "Delivery Fee",
  "Platform fee": "Platform Fee",
  "Checkout bonus": "Checkout savings",
};

export function CustomerBillCard({ rows, tax, total, totalLabel = "To Pay", title = "Bill details" }: {
  rows: SavedBillRow[]; tax?: CheckoutTaxes; total: number | undefined; totalLabel?: string; title?: string;
}) {
  return <section aria-label={title} className="min-w-0 space-y-3 rounded-2xl border border-orange-100 bg-[#fffdfa] p-3.5 text-sm text-stone-900 shadow-sm" data-testid="customer-bill-card">
    <h3 className="text-base font-semibold">{title}</h3>
    {rows.length > 0 && <dl className="space-y-1.5">
      {rows.map(row => <PriceRow key={row.label} label={chargeLabels[row.label] ?? row.label} amount={row.paise}/>)}
    </dl>}
    <CheckoutTaxSection tax={tax}/>
    <dl className="rounded-xl bg-[#f6ebdc] px-3 py-2.5 text-base font-semibold text-stone-950">
      <PriceRow label={totalLabel} amount={total}/>
    </dl>
  </section>;
}
