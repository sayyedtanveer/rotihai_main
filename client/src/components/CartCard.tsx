import { useEffect, useState } from "react";
import { ArrowRight, ChevronDown, Minus, Plus, RotateCw, Trash2, UtensilsCrossed } from "lucide-react";
import { cartEstimateAdjustments, currentCartEstimate, quotedCartLine, type CartEstimate } from "@shared/customerCartEstimate";
import { savedMoney } from "@/lib/orderPresentation";
import { getImageUrl, handleImageError } from "@/lib/imageUrl";
import type { CartItem } from "@/types/cartItem";
import { Button } from "@/components/ui/button";

type Availability = Record<string, { isAvailable: boolean; stock?: number }>;

export function cartCheckoutBlocked(items: CartItem[], chefClosed: boolean, availability: Availability) {
  return chefClosed || items.every(item => availability[item.id]?.isAvailable === false);
}

export function CartCheckoutButton({ disabled, onCheckout }: { disabled?: boolean; onCheckout?: () => void }) {
  return <Button type="button" className="h-11 w-full gap-2 rounded-xl" onClick={onCheckout}
    disabled={disabled} data-testid="button-checkout">
    Continue to Checkout <ArrowRight className="size-4" aria-hidden="true" />
  </Button>;
}

interface CartCardProps {
  quote?: CartEstimate;
  quotePending?: boolean;
  quoteError?: boolean;
  refreshQuote?: () => void;
  categoryName: string;
  chefName: string;
  items: CartItem[];
  subtotal: number;
  onUpdateQuantity?: (item: CartItem, quantity: number) => void;
  onUpdateInstructions?: (item: CartItem, instructions: string) => void;
  onCheckout?: () => void;
  onContinueShopping?: () => void;
  onClear?: () => void;
  showCheckout?: boolean;
  chefClosed?: boolean;
  productAvailability?: Availability;
}

function EstimateSummary({ estimate, expired, quotePending, quoteError, refreshQuote, subtotal, productSavings }: {
  estimate?: CartEstimate; expired: boolean; quotePending?: boolean; quoteError?: boolean; refreshQuote?: () => void;
  subtotal: number; productSavings: number;
}) {
  const saving = estimate?.productSavingsPaise ?? productSavings;
  const rows = estimate ? cartEstimateAdjustments(estimate) : [];
  const note = quotePending ? "Checking delivery and taxes…"
    : quoteError ? "Estimate unavailable. Delivery and taxes are confirmed at checkout."
    : expired ? "Estimate expired. Delivery and taxes are confirmed at checkout."
    : "Delivery and taxes are confirmed at checkout.";
  return <div className="space-y-1.5 border-t border-stone-200 pt-3 text-sm" data-testid="cart-price-summary">
    <div className="flex justify-between gap-3"><span>Food subtotal</span>
      <strong className="tabular-nums" data-testid="text-subtotal">{savedMoney(estimate?.bill.subtotalPaise ?? Math.round(subtotal * 100))}</strong></div>
    {saving > 0 && <div className="flex justify-between gap-3 text-xs text-emerald-800">
      <span>Item savings included</span><span className="tabular-nums">{savedMoney(saving)}</span>
    </div>}
    {estimate && <>
      <div className="flex justify-between gap-3 text-sm text-stone-700">
        <span>Estimated delivery fee</span><span className="font-medium tabular-nums">{savedMoney(estimate.bill.deliveryFeePaise)}</span>
      </div>
      <div className="flex justify-between gap-3 font-semibold" data-testid="text-total">
        <span>Estimated total</span><span className="tabular-nums">{savedMoney(estimate.bill.payablePaise)}</span>
      </div>
      {rows.length > 0 && <details className="group" data-testid="cart-estimate-details">
        <summary className="flex min-h-10 w-fit cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-amber-900
          focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
          View estimate <ChevronDown className="size-4 group-open:rotate-180" aria-hidden="true" />
        </summary>
        <dl className="space-y-1.5 pb-2 text-xs text-stone-700">
          {rows.map(({ label, paise }) =>
            <div key={label} className="flex justify-between gap-3"><dt>{label}</dt><dd>{savedMoney(paise)}</dd></div>
          )}
        </dl>
      </details>}
    </>}
    <div className="flex items-center gap-2">
      <p role="status" className="text-xs leading-4 text-stone-600">{note}</p>
      {refreshQuote && (quoteError || expired) && !quotePending &&
        <button type="button" className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded px-1 text-xs font-semibold text-amber-900"
          onClick={refreshQuote}><RotateCw className="size-3" aria-hidden="true" /> Retry</button>}
    </div>
  </div>;
}

export default function CartCard({ quote, quotePending, quoteError, refreshQuote, categoryName, chefName, items,
  subtotal, onUpdateQuantity, onUpdateInstructions, onCheckout, onContinueShopping, onClear, showCheckout = true,
  chefClosed = false, productAvailability = {} }: CartCardProps) {
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [, setExpiryTick] = useState(0);
  const expiresAt = quote?.expiresAt;
  useEffect(() => {
    const remaining = Date.parse(expiresAt ?? "") - Date.now();
    if (!(remaining > 0)) return;
    const timer = window.setTimeout(() => setExpiryTick(value => value + 1), remaining);
    return () => window.clearTimeout(timer);
  }, [expiresAt]);
  const blocked = cartCheckoutBlocked(items, chefClosed, productAvailability);
  const activeQuote = quoteError ? undefined : currentCartEstimate(quote);
  const productSavings = Math.max(0, Math.round((items.reduce((sum, item) =>
    sum + (item.originalPrice ?? item.price) * item.quantity, 0) - subtotal) * 100));

  return <section className="min-w-0 border-b border-stone-200 px-4 pb-3 pt-2" data-testid={"card-cart-" + categoryName}>
    <header className="flex items-center justify-between gap-2 border-b border-stone-200 pb-1">
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-stone-950" data-testid="text-cart-chef">{chefName}</h3>
        <p className="text-xs text-stone-600" data-testid="text-cart-category">{categoryName}</p>
      </div>
      {onContinueShopping && <button type="button" className="min-h-11 shrink-0 rounded px-1 text-xs font-semibold text-amber-900"
        disabled={chefClosed} onClick={onContinueShopping} data-testid="button-continue-shopping">Add more</button>}
    </header>
    {chefClosed && <p role="status" className="pt-2 text-sm text-red-800">This kitchen is currently closed.</p>}
    {items.map(item => {
      const unavailable = productAvailability[item.id]?.isAvailable === false;
      const label = item.variantName ? item.name + ", " + item.variantName : item.name;
      const key = item.id + ":" + (item.variantId ?? "");
      const editing = editingKey === key;
      const line = quotedCartLine(activeQuote, item);
      const amount = line?.lineTotalPaise ?? item.lineTotalPaise ?? Math.round(item.price * item.quantity * 100);
      const testId = item.variantId ? item.id + "-" + item.variantId : item.id;
      return <div key={key} className="border-b border-stone-100 py-2 last:border-b-0" data-testid={"item-" + testId}>
        <div className="flex items-start gap-2.5">
          {item.image?.trim() && <img src={getImageUrl(item.image)} alt="" className="mt-0.5 size-9 shrink-0 rounded-lg object-cover"
            onError={handleImageError} data-hide-on-error="true" />}
          <div className="min-w-0 flex-1 pt-0.5">
            <h4 className="break-words text-sm font-semibold leading-snug text-stone-950" data-testid={"text-item-name-" + testId}>{item.name}</h4>
            {item.variantName && <p className="text-xs text-stone-600">{item.variantName}</p>}
            <p className="text-xs text-stone-600" data-testid={"text-item-price-" + testId}>{savedMoney(Math.round((line?.price ?? item.price) * 100))} each</p>
            {item.offerLabel && <p className="text-xs text-emerald-800">{item.offerLabel}</p>}
            {unavailable && <p className="text-xs font-medium text-red-800">Currently unavailable</p>}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <div className="flex h-11 items-center rounded-lg border border-stone-200 bg-[#fffdfa] text-stone-900">
              <button type="button" aria-label={"Remove one " + label} data-testid={"button-decrease-" + testId}
                className="grid size-11 place-items-center rounded-md hover:bg-stone-100"
                onClick={() => onUpdateQuantity?.(item, item.quantity - 1)}><Minus className="size-3.5" aria-hidden="true" /></button>
              <span className="min-w-5 text-center text-sm tabular-nums" data-testid={"text-quantity-" + testId}>{item.quantity}</span>
              <button type="button" aria-label={"Add one " + label} data-testid={"button-increase-" + testId}
                className="grid size-11 place-items-center rounded-md hover:bg-stone-100 disabled:opacity-40"
                disabled={unavailable} onClick={() => onUpdateQuantity?.(item, item.quantity + 1)}><Plus className="size-3.5" aria-hidden="true" /></button>
            </div>
            <strong className="text-sm tabular-nums">{savedMoney(amount)}</strong>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" aria-expanded={editing} onClick={() => {
            setEditingKey(editing ? null : key);
            setDraft(item.specialInstructions ?? "");
          }} data-testid={"button-add-instruction-" + testId}
            className="flex min-h-10 min-w-0 flex-1 items-center gap-1.5 rounded text-left text-xs font-medium text-stone-700">
            <span className="grid size-6 shrink-0 place-items-center rounded-md bg-[#f6e9d8] text-amber-900">
              <UtensilsCrossed className="size-3.5" aria-hidden="true" />
            </span>
            <span className="truncate">{editing ? "Cooking instructions" : item.specialInstructions || "Add cooking instructions"}</span>
          </button>
          <button type="button" className="grid size-11 shrink-0 place-items-center rounded text-stone-600 hover:text-red-800"
            aria-label={"Remove " + label} onClick={() => onUpdateQuantity?.(item, 0)}><Trash2 className="size-4" aria-hidden="true" /></button>
        </div>
        {editing && <div className="pb-1">
          <textarea autoFocus aria-label={"Cooking instructions for " + label} maxLength={300} rows={2} value={draft}
            onChange={event => setDraft(event.target.value)} data-testid={"input-instruction-" + testId}
            className="w-full resize-y rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-sm"
            placeholder="E.g. Less spicy" />
          <div className="flex justify-end gap-3">
            <button type="button" className="min-h-11 rounded px-2 text-xs text-stone-700" onClick={() => setEditingKey(null)}>Cancel</button>
            <button type="button" className="min-h-11 rounded px-2 text-xs font-semibold text-amber-900"
              data-testid={"button-save-instruction-" + testId} onClick={() => {
                onUpdateInstructions?.(item, draft.trim());
                setEditingKey(null);
              }}>Done</button>
          </div>
        </div>}
      </div>;
    })}
    <EstimateSummary estimate={activeQuote} expired={!!quote && !activeQuote} quotePending={quotePending} quoteError={quoteError}
      refreshQuote={refreshQuote} subtotal={subtotal} productSavings={productSavings} />
    {confirmClear ? <div className="flex flex-wrap items-center gap-3 text-xs" role="group" aria-label="Confirm clear basket">
      <span>Remove all items?</span>
      <button type="button" className="min-h-11" onClick={() => setConfirmClear(false)}>Keep items</button>
      <button type="button" className="min-h-11 font-semibold text-red-800" onClick={onClear}>Clear basket</button>
    </div> : onClear && items.length > 1 && <button type="button" className="min-h-10 text-xs text-stone-600"
      onClick={() => setConfirmClear(true)}>Clear basket</button>}
    {showCheckout && <div className="pt-2"><CartCheckoutButton disabled={blocked} onCheckout={onCheckout}/></div>}
  </section>;
}
