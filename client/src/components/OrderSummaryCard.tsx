import { useState, useEffect } from "react";
import { CategoryCart } from "@/types/categorycart";
import { ChefHat, MapPin, Star, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";

interface OrderSummaryCardProps {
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
  adjustedDeliveryDistance?: number | null; // 🆕 Show both raw and adjusted distances
  isBelowDeliveryMinimum?: boolean;
  deliveryMinOrderAmount?: number;
  cartHasPreorder?: boolean;
  platformFeeConfig?: any;
  platformFeeThreshold?: number;
  onEditQuantity?: (itemId: string, quantity: number) => void;
  onRemoveItem?: (itemId: string) => void;
}

export default function OrderSummaryCard({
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
  adjustedDeliveryDistance = null,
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
  const resolvedDistance = deliveryDistance !== null ? deliveryDistance : (cart.distance ?? null);
  
  // 🆕 SMART DISTANCE DISPLAY:
  // ✅ ONLY show adjusted distance if:
  //    1. Adjusted distance exists AND
  //    2. Is different from raw distance (meaning multiplier WAS applied/enabled)
  // Otherwise show raw distance only
  const isMultiplierApplied = adjustedDeliveryDistance !== null && adjustedDeliveryDistance !== resolvedDistance;
  const displayedDistance = isMultiplierApplied 
    ? adjustedDeliveryDistance  // Show adjusted (1.20 km when multiplier enabled)
    : resolvedDistance;         // Show raw (0.80 km when multiplier disabled or no adjustment)
  
  const distance = displayedDistance !== null ? `${displayedDistance.toFixed(2)} km` : "Distance unavailable";
  
  // 📊 COMPREHENSIVE LOGGING - Raw & Adjusted Distances
  console.log("%c╔════ [ORDER-SUMMARY] DISTANCE ANALYSIS ════╗", "color: #00aa00; font-weight: bold; font-size: 12px;");
  console.log("%c║ RAW DISTANCE (Haversine)                  ║", "color: #00aa00; font-weight: bold;");
  console.log("%c║ " + (resolvedDistance !== null ? `${resolvedDistance.toFixed(2)} km` : "NULL").padEnd(37) + " ║", "color: #0088ff; font-family: monospace;");
  console.log("%c║                                          ║", "color: #00aa00; font-weight: bold;");
  console.log("%c║ ADJUSTED DISTANCE (with multiplier)      ║", "color: #00aa00; font-weight: bold;");
  console.log("%c║ " + (adjustedDeliveryDistance !== null ? `${adjustedDeliveryDistance.toFixed(2)} km` : "NULL").padEnd(37) + " ║", "color: #ff8800; font-family: monospace;");
  console.log("%c║                                          ║", "color: #00aa00; font-weight: bold;");
  console.log("%c║ MULTIPLIER APPLIED?                      ║", "color: #00aa00; font-weight: bold;");
  console.log("%c║ " + (isMultiplierApplied ? "YES ✅" : "NO ❌").padEnd(37) + " ║", "color: " + (isMultiplierApplied ? "#00ff00" : "#ff0000") + "; font-family: monospace; font-weight: bold;");
  console.log("%c║                                          ║", "color: #00aa00; font-weight: bold;");
  console.log("%c║ DISPLAYED DISTANCE (to customer)         ║", "color: #00aa00; font-weight: bold;");
  console.log("%c║ " + distance.padEnd(37) + " ║", "color: #ff00ff; font-weight: bold; font-family: monospace;");
  console.log("%c╚════════════════════════════════════════════╝", "color: #00aa00; font-weight: bold; font-size: 12px;");
  
  console.log("[ORDER-SUMMARY] Raw Details:", {
    "Raw Distance (props)": deliveryDistance,
    "Raw Distance (cart)": cart.distance,
    "Resolved Raw": resolvedDistance,
    "Adjusted Distance (props)": adjustedDeliveryDistance,
    "Is Different (multiplier applied)?": isMultiplierApplied,
    "Final Displayed": distance,
    "Delivery Fee": `₹${deliveryFee}`,
    "Below Minimum?": isBelowDeliveryMinimum,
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
              <span>₹{(item.price * item.quantity).toLocaleString("en-IN")}</span>
            </div>
          ))}
        </div>
      )}

      {/* PRICE BREAKDOWN */}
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
          {isBelowDeliveryMinimum ? (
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

      </div>
    </Card>
  );
}
