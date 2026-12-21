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

function gstComponents(tax:CheckoutTaxes){
  const keys=["cgstPaise","sgstPaise","utgstPaise","igstPaise"] as const;
  const totals={cgstPaise:0,sgstPaise:0,utgstPaise:0,igstPaise:0};
  for(const line of tax.lines){
    if(!keys.every(key=>Number.isSafeInteger(line[key])&&line[key]>=0)||
       keys.reduce((sum,key)=>sum+line[key],0)!==line.gstPaise)return [];
    for(const key of keys)totals[key]+=line[key];
  }
  if(Object.values(totals).reduce((sum,value)=>sum+value,0)!==tax.gstPaise)return [];
  return keys.filter(key=>totals[key]>0).map(key=>({label:key.replace("Paise","").toUpperCase(),amount:totals[key]}));
}

export function CheckoutTaxSection({ tax }: { tax?: CheckoutTaxes }) {
  const gst = customerTaxDisclosure(tax);
  if (!gst || !tax) return null;
  const components=gstComponents(tax);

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
      {gst.additionalPaise > 0 && <div className="space-y-1.5">
        <div className="font-semibold"><PriceRow label="Additional GST payable" amount={gst.additionalPaise}/></div>
        <div className="space-y-1.5 pl-2 text-stone-600">
          {gst.additional.map(line => <PriceRow key={line.id} label={line.label} amount={line.paise}/>)}
        </div>
      </div>}
      {gst.included.map(line => <div key={line.id} className="text-stone-600">
        <PriceRow label={`${line.label} (included in price)`} amount={line.paise}/>
      </div>)}
      <div className="border-t border-amber-200/80 pt-2 font-semibold">
        <PriceRow label="Total GST accounted for" amount={gst.totalPaise}/>
      </div>
      {components.length>0&&<div className="space-y-1 text-stone-600">
        <dt>Breakdown of the GST above</dt>
        <dd><dl>{components.map(item=><PriceRow key={item.label} {...item}/>)}</dl></dd>
      </div>}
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
