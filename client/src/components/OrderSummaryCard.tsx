import { CustomerBillCard, billChargeRows } from "@/components/CustomerBillCard";
import type { Bill } from "@shared/billing";
import type { CheckoutTaxes } from "@shared/checkoutTaxContract";
import { useState, useEffect } from "react";
import { CategoryCart } from "@/types/categorycart";
import { ChefHat, MapPin, Star, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";

interface OrderSummaryCardProps {
  reviewedBill?: Bill;
  tax?: CheckoutTaxes;
  cart: CategoryCart | null;
  deliveryTimeLabel?: string;
  selectedDeliveryTime?: string;
  subtotal: number;
  originalItemsTotal?: number;
  deliveryFee: number;
  itemDiscountSavings?: number;
  discount: number;
  platformFee?: number;
  bonusUsed?: number;
  walletUsed?: number;
  total: number;
  defaultExpanded?: boolean;
  deliveryDistance?: number | null;
  isBelowDeliveryMinimum?: boolean;
  deliveryMinOrderAmount?: number;
  cartHasPreorder?: boolean;
  platformFeeConfig?: any;
  platformFeeThreshold?: number;
  onEditQuantity?: (itemId: string, quantity: number) => void;
  onRemoveItem?: (itemId: string) => void;
}

export default function OrderSummaryCard({
  reviewedBill, tax,
  cart,
  subtotal,
  originalItemsTotal = 0,
  deliveryFee,
  itemDiscountSavings = 0,
  discount,
  platformFee = 0,
  bonusUsed = 0,
  walletUsed = 0,
  total,
  defaultExpanded = false,
  deliveryDistance = null,
  isBelowDeliveryMinimum = false,
  deliveryMinOrderAmount = 0,
  cartHasPreorder = false,
  platformFeeConfig = null,
  platformFeeThreshold = 200,
  deliveryTimeLabel,
  onRemoveItem,
}: OrderSummaryCardProps) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);

  useEffect(() => {
    setIsExpanded(defaultExpanded);
  }, [defaultExpanded]);

  if (!cart || !cart.items || cart.items.length === 0) return null;

  const itemCount = cart?.items.reduce((acc, item) => acc + item.quantity, 0) || 0;
  // ✅ FIX: Prioritize deliveryDistance (from checkout address validation)
  // Only fall back to cart.distance if deliveryDistance is not available
  const resolvedDistance = deliveryDistance;
  const distance = resolvedDistance !== null ? `~${resolvedDistance.toFixed(2)} km (estimated)` : "Distance unavailable";
  
  // 📊 LOG: Display what distance and fee we received
  console.log("[ORDER-SUMMARY] Distance & Fee Display:", {
    deliveryDistance,
    cartDistance: cart.distance,
    resolvedDistance,
    deliveryFee,
    cartDeliveryFee: cart.deliveryFee,
    displayDistance: distance,
    isBelowMinimum: isBelowDeliveryMinimum,
    timestamp: new Date().toLocaleTimeString(),
  });

  return (
    <Card className="w-full bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden">

      {/* HEADER */}
      <div className="bg-gradient-to-r from-orange-50 to-amber-50 border-b p-4">
        <div className="flex justify-between cursor-pointer" onClick={() => setIsExpanded(!isExpanded)}>
          <div className="flex items-center gap-2">
            <ChefHat className="w-5 h-5 text-orange-600" />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-sm">{cart.chefName}</h3>
                {cartHasPreorder && (
                  <span className="bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-400 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">
                    Pre-order
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-600 mt-0.5">
                {itemCount} items • ₹{subtotal.toLocaleString("en-IN")}
              </div>
            </div>
          </div>
          {isExpanded ? <ChevronUp /> : <ChevronDown />}
        </div>

        <div className="flex gap-3 mt-2 text-xs text-slate-600">
          <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {distance}</span>
          <span className="flex items-center gap-1"><Star className="w-3.5 h-3.5 text-yellow-400" /> 4.8</span>
        </div>
      </div>

      {/* ITEMS */}
      {isExpanded && (
        <div className="p-4 border-b">
          {cart.items.map(item => (
            <div key={item.id} className="flex justify-between text-sm mb-2">
              <span>{item.name} ×{item.quantity}</span>
              <span>{Number(item.originalPrice)>item.price&&<span className="line-through text-slate-400 mr-2">₹{(Number(item.originalPrice)*item.quantity).toLocaleString('en-IN')}</span>}{item.offerLabel && <span className="block text-xs text-muted-foreground">{item.offerLabel}</span>}₹{((item.lineTotalPaise ?? item.price * item.quantity * 100) / 100).toLocaleString("en-IN")}</span>
            </div>
          ))}
        </div>
      )}

      {reviewedBill ? <div className="space-y-2 p-3">
        <CustomerBillCard rows={billChargeRows(reviewedBill)} tax={tax} total={reviewedBill.payablePaise}/>
        {deliveryTimeLabel && <p className="px-1 text-xs text-muted-foreground">Delivery scheduled for {deliveryTimeLabel}</p>}
        {itemDiscountSavings > 0 && <p className="px-1 text-xs text-muted-foreground">Product discounts are included in the food subtotal.</p>}
        {isBelowDeliveryMinimum && deliveryMinOrderAmount > 0 && <p className="px-1 text-xs text-orange-800">
          Add ₹{Math.max(0, deliveryMinOrderAmount - subtotal).toLocaleString("en-IN")} more for free delivery.
        </p>}
      </div> :
      <div className="p-4 space-y-2">

        {/* ORIGINAL ITEMS TOTAL */}
        {originalItemsTotal > subtotal && (
          <div className="flex justify-between text-sm text-slate-500">
            <span>Items Total</span>
            <span className="line-through">
              ₹{originalItemsTotal.toLocaleString("en-IN")}
            </span>
          </div>
        )}

        {/* ITEM OFFER SAVINGS */}
        {itemDiscountSavings > 0 && (
            <div className="flex justify-between text-sm text-green-600">
                <span>Item Offer (You Save):</span>
            <span>-₹{itemDiscountSavings.toFixed(0)}</span>
          </div>
        )}

        {/* FINAL SUBTOTAL */}
        <div className="flex justify-between text-sm font-medium">
          <span>Subtotal</span>
          <span>₹{subtotal.toLocaleString("en-IN")}</span>
        </div>

        {/* DELIVERY */}
        <div className="flex justify-between text-sm">
          <span>Delivery Fee</span>
          {deliveryFee > 0 ? (
            <span>₹{deliveryFee.toLocaleString("en-IN")}</span>
          ) : (
            <span className="text-green-600 font-medium">FREE ✓</span>
          )}
        </div>
          {deliveryTimeLabel && (
  <div className="text-xs text-green-600">
    Delivery scheduled for {deliveryTimeLabel}
  </div>
)}
        {/* DELIVERY INCENTIVE */}
        {isBelowDeliveryMinimum && deliveryMinOrderAmount > 0 && (
          <div className="text-xs text-orange-600">
            Add ₹{Math.max(0, deliveryMinOrderAmount - subtotal).toLocaleString("en-IN")} more to get FREE delivery
          </div>
        )}

        {/* PLATFORM FEE */}
        {platformFeeConfig && (
          <>
            <div className="flex justify-between text-sm">
              <span>Platform Fee</span>
              {platformFee > 0 ? (
                <span>₹{platformFee.toLocaleString("en-IN")}</span>
              ) : (
                <span className="text-green-600 font-medium">FREE ✓</span>
              )}
            </div>

            {/* PLATFORM INCENTIVE */}
            {platformFee > 0 && subtotal < platformFeeThreshold && (
              <div className="text-xs text-orange-600">
                Add ₹{Math.max(0, platformFeeThreshold - subtotal).toLocaleString("en-IN")} more to waive platform fee
              </div>
            )}

            {/* PLATFORM SUCCESS */}
            {platformFee === 0 && (
              <div className="text-xs text-green-600">
                🎉 Platform fee waived on this order
              </div>
            )}
          </>
        )}

        {/* DISCOUNT */}
        {discount > 0 && (
          <div className="flex justify-between text-sm text-green-600">
            <span>Discount</span>
            <span>-₹{discount.toLocaleString("en-IN")}</span>
          </div>
        )}

        {/* BONUS */}
        {bonusUsed > 0 && (
          <div className="flex justify-between text-sm text-green-600">
            <span>Referral Bonus</span>
            <span>-₹{bonusUsed.toLocaleString("en-IN")}</span>
          </div>
        )}

        {/* WALLET */}
        {walletUsed > 0 && (
          <div className="flex justify-between text-sm text-green-600">
            <span>Wallet Used</span>
            <span>-₹{walletUsed.toLocaleString("en-IN")}</span>
          </div>
        )}

        <div className="border-t pt-2 flex justify-between font-semibold">
          <span>Total</span>
          <span className="text-orange-600">₹{total.toLocaleString("en-IN")}</span>
        </div>

      </div>}
    </Card>
  );
}
