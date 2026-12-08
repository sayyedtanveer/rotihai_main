/**
 * CartPricingBreakdown Component
 * 
 * PHASE 1 UI: Shows how tiered offers affect cart pricing
 * 
 * Displays:
 * - Tier-by-tier breakdown for each item
 * - Savings from promotional pricing
 * - Total cart value with and without offer
 * - Applied offer summary
 * 
 * REUSABILITY: Standalone component, uses Card and Badge components
 */

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { calculateOfferedPrice, formatPrice, formatPriceDetailed } from "@/lib/mockOfferData";

interface CartItem {
  productName: string;
  quantity: number;
  originalPrice: number; // paise
  offerPrice?: number; // paise
  maxDiscountedQuantity?: number;
  hasOffer?: boolean;
}

interface CartPricingBreakdownProps {
  items: CartItem[];
  showDetailedBreakdown?: boolean;
}

export function CartPricingBreakdown({ items, showDetailedBreakdown = true }: CartPricingBreakdownProps) {
  // Calculate totals
  const calculations = items.map((item) => {
    if (!item.hasOffer || !item.offerPrice) {
      return {
        item: item.productName,
        quantity: item.quantity,
        totalPrice: item.quantity * item.originalPrice,
        totalDiscount: 0,
        breakdown: `${item.quantity}×${formatPrice(item.originalPrice)}`,
      };
    }

    const calc = calculateOfferedPrice(
      item.quantity,
      item.originalPrice,
      item.offerPrice,
      item.maxDiscountedQuantity || 0
    );

    return {
      item: item.productName,
      quantity: item.quantity,
      totalPrice: calc.totalPrice,
      totalDiscount: calc.totalDiscount,
      breakdown: calc.breakdown,
      discountedQty: calc.discountedQty,
      regularQty: calc.regularQty,
    };
  });

  const totalSubtotal = calculations.reduce((sum, c) => sum + c.totalPrice, 0);
  const totalWithoutOffer = items.reduce((sum, i) => sum + (i.quantity * i.originalPrice), 0);
  const totalSavings = totalWithoutOffer - totalSubtotal;

  const itemsWithOffer = calculations.filter((c) => c.totalDiscount > 0);
  const hasAnyOffer = itemsWithOffer.length > 0;

  return (
    <div className="space-y-4">
      {/* ITEMS BREAKDOWN */}
      {showDetailedBreakdown && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Order Items</CardTitle>
            <CardDescription>Breakdown with promotional pricing</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {calculations.map((calc, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded-lg border ${
                    calc.totalDiscount > 0
                      ? "bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-900"
                      : "bg-gray-50 dark:bg-gray-900/30 border-gray-200 dark:border-gray-800"
                  }`}
                >
                  <div className="flex justify-between items-start mb-1">
                    <div>
                      <h4 className="font-semibold text-sm">{calc.item}</h4>
                      <p className="text-xs text-gray-600 dark:text-gray-400">{calc.breakdown}</p>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-base">
                        {formatPrice(calc.totalPrice)}
                      </div>
                      {calc.totalDiscount > 0 && (
                        <div className="text-xs text-green-600 dark:text-green-400 font-medium">
                          Save {formatPrice(calc.totalDiscount)}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* PRICING SUMMARY */}
      <Card className={hasAnyOffer ? "border-green-300 dark:border-green-800 bg-green-50 dark:bg-green-950/20" : ""}>
        <CardHeader>
          <CardTitle className="text-base flex items-center justify-between">
            <span>Order Total</span>
            {hasAnyOffer && (
              <Badge className="bg-green-600 hover:bg-green-700">
                {itemsWithOffer.length} Offer{itemsWithOffer.length !== 1 ? "s" : ""} Applied
              </Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {hasAnyOffer && (
              <>
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600 dark:text-gray-400">Original Total</span>
                  <span className="line-through text-gray-600">
                    {formatPrice(totalWithoutOffer)}
                  </span>
                </div>
                <div className="flex justify-between text-sm font-semibold text-green-600 dark:text-green-400">
                  <span>Promotional Discount</span>
                  <span>-{formatPrice(totalSavings)}</span>
                </div>
                <div className="border-t border-green-200 dark:border-green-800 my-2" />
              </>
            )}

            <div className="flex justify-between text-lg font-bold">
              <span>Final Total</span>
              <span className={hasAnyOffer ? "text-green-600" : ""}>
                {formatPrice(totalSubtotal)}
              </span>
            </div>

            {hasAnyOffer && (
              <div className="text-xs text-green-700 dark:text-green-400 mt-3 p-2 bg-green-100 dark:bg-green-900/40 rounded">
                ✓ You're saving <strong>{formatPrice(totalSavings)}</strong> with promotional offers!
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* OFFER DETAILS */}
      {hasAnyOffer && (
        <Card className="border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/20">
          <CardHeader>
            <CardTitle className="text-sm text-blue-900 dark:text-blue-300">
              Active Promotional Offers
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 text-xs">
              {itemsWithOffer.map((calc, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <span className="text-blue-600 dark:text-blue-400 font-bold">→</span>
                  <span>
                    <strong>{calc.item}</strong>: {formatPrice(calc.totalDiscount)} saved
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
