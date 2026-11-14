/**
 * AdminOffersDemo Page
 * 
 * PHASE 1: Demonstration page showing how product offers work
 * 
 * This page showcases:
 * 1. Product cards with tiered pricing display
 * 2. Cart pricing breakdowns for different quantities
 * 3. Real-world examples of how offers affect pricing
 * 
 * STATUS: UI demo only - no backend integration
 * Used for approval of UI/UX before Phase 2 implementation
 */

import { AdminLayout } from "@/components/admin/AdminLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import ProductCardWithOffer from "@/components/ProductCardWithOffer";
import { CartPricingBreakdown } from "@/components/CartPricingBreakdown";
import { mockOffers, mockProducts, formatPrice } from "@/lib/mockOfferData";

export default function AdminOffersDemo() {
  // Sample cart scenarios
  const cartScenarios = [
    {
      label: "Scenario 1: Qty 4 (All Discounted)",
      items: [
        {
          productName: "Butter Roti",
          quantity: 4,
          originalPrice: 1000, // ₹10
          offerPrice: 500, // ₹5
          maxDiscountedQuantity: 5,
          hasOffer: true,
        },
      ],
    },
    {
      label: "Scenario 2: Qty 5 (Max Discount)",
      items: [
        {
          productName: "Butter Roti",
          quantity: 5,
          originalPrice: 1000,
          offerPrice: 500,
          maxDiscountedQuantity: 5,
          hasOffer: true,
        },
      ],
    },
    {
      label: "Scenario 3: Qty 6 (Mixed Pricing)",
      items: [
        {
          productName: "Butter Roti",
          quantity: 6,
          originalPrice: 1000,
          offerPrice: 500,
          maxDiscountedQuantity: 5,
          hasOffer: true,
        },
      ],
    },
    {
      label: "Scenario 4: Qty 7 (Mostly Regular)",
      items: [
        {
          productName: "Butter Roti",
          quantity: 7,
          originalPrice: 1000,
          offerPrice: 500,
          maxDiscountedQuantity: 5,
          hasOffer: true,
        },
      ],
    },
    {
      label: "Scenario 5: Multiple Items",
      items: [
        {
          productName: "Butter Roti",
          quantity: 6,
          originalPrice: 1000,
          offerPrice: 500,
          maxDiscountedQuantity: 5,
          hasOffer: true,
        },
        {
          productName: "Paneer Butter Masala",
          quantity: 2,
          originalPrice: 3000,
          offerPrice: 2000,
          maxDiscountedQuantity: 3,
          hasOffer: true,
        },
      ],
    },
    {
      label: "Scenario 6: Mixed (Some with Offer, Some Without)",
      items: [
        {
          productName: "Butter Roti",
          quantity: 3,
          originalPrice: 1000,
          offerPrice: 500,
          maxDiscountedQuantity: 5,
          hasOffer: true,
        },
        {
          productName: "Regular Naan",
          quantity: 2,
          originalPrice: 1200,
          hasOffer: false,
        },
      ],
    },
  ];

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100">
            Offers UI Demo
          </h1>
          <p className="text-slate-600 dark:text-slate-400 mt-1">
            Phase 1 UI demonstration for product offers with tiered pricing
          </p>
        </div>

        {/* Product Cards Demo */}
        <div>
          <h2 className="text-2xl font-bold mb-4">Product Cards with Offers</h2>
          <p className="text-gray-600 dark:text-gray-400 mb-4">
            How customers will see products with tiered promotional pricing
          </p>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* WITH OFFER */}
            <ProductCardWithOffer
              id="roti-001"
              name="Butter Roti"
              description="Freshly made butter rotis"
              price={1000} // ₹10
              image={null}
              rating={4.8}
              reviewCount={42}
              isVeg={true}
              stock={50}
              hasOffer={true}
              offerPrice={500} // ₹5
              maxDiscountedQuantity={5}
              onAddToCart={(qty) => console.log(`Added ${qty} to cart`)}
            />

            {/* WITHOUT OFFER */}
            <ProductCardWithOffer
              id="naan-001"
              name="Tandoori Naan"
              description="Traditional tandoori naan bread"
              price={1200} // ₹12
              image={null}
              rating={4.6}
              reviewCount={28}
              isVeg={true}
              stock={50}
              hasOffer={false}
              onAddToCart={(qty) => console.log(`Added ${qty} to cart`)}
            />

            {/* ANOTHER OFFER */}
            <ProductCardWithOffer
              id="paneer-001"
              name="Paneer Butter Masala"
              description="Rich and creamy paneer curry"
              price={3000} // ₹30
              image={null}
              rating={4.9}
              reviewCount={156}
              isVeg={true}
              stock={30}
              hasOffer={true}
              offerPrice={2000} // ₹20
              maxDiscountedQuantity={3}
              onAddToCart={(qty) => console.log(`Added ${qty} to cart`)}
            />
          </div>
        </div>

        {/* Cart Pricing Examples */}
        <div>
          <h2 className="text-2xl font-bold mb-4">Cart Pricing Scenarios</h2>
          <p className="text-gray-600 dark:text-gray-400 mb-4">
            Examples showing how tiered offers affect total pricing
          </p>

          <Tabs defaultValue="scenario-1" className="space-y-4">
            <TabsList className="grid grid-cols-3 lg:grid-cols-6 w-full">
              {cartScenarios.map((scenario, idx) => (
                <TabsTrigger key={idx} value={`scenario-${idx + 1}`}>
                  Scenario {idx + 1}
                </TabsTrigger>
              ))}
            </TabsList>

            {cartScenarios.map((scenario, idx) => (
              <TabsContent key={idx} value={`scenario-${idx + 1}`} className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">{scenario.label}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <CartPricingBreakdown items={scenario.items} showDetailedBreakdown />
                  </CardContent>
                </Card>
              </TabsContent>
            ))}
          </Tabs>
        </div>

        {/* Pricing Mathematics */}
        <Card className="bg-slate-50 dark:bg-slate-900">
          <CardHeader>
            <CardTitle>Tiered Pricing Formula</CardTitle>
            <CardDescription>How offers calculate final price based on quantity</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div>
                <h4 className="font-semibold mb-2">Example: Butter Roti</h4>
                <div className="bg-white dark:bg-slate-800 p-3 rounded border">
                  <p className="text-sm mb-2">
                    <strong>Original Price:</strong> ₹10 per unit
                  </p>
                  <p className="text-sm mb-2">
                    <strong>Offer Price:</strong> ₹5 per unit
                  </p>
                  <p className="text-sm mb-3">
                    <strong>Max Discounted Quantity:</strong> 5 units
                  </p>
                  <p className="text-sm font-mono bg-gray-100 dark:bg-gray-900 p-2 rounded">
                    Formula: (discounted_qty × offer_price) + (regular_qty × original_price)
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((qty) => {
                  const discountedQty = Math.min(qty, 5);
                  const regularQty = qty - discountedQty;
                  const total = (discountedQty * 500) + (regularQty * 1000);
                  const totalNoOffer = qty * 1000;
                  const saved = totalNoOffer - total;

                  return (
                    <div
                      key={qty}
                      className={`p-3 rounded border ${
                        qty <= 5
                          ? "bg-green-100 dark:bg-green-950 border-green-300 dark:border-green-800"
                          : "bg-blue-100 dark:bg-blue-950 border-blue-300 dark:border-blue-800"
                      }`}
                    >
                      <div className="font-bold text-sm">Qty {qty}</div>
                      <div className="text-xs text-gray-700 dark:text-gray-300 mt-1">
                        {discountedQty}×₹5 + {regularQty}×₹10
                      </div>
                      <div className="font-bold text-base mt-1">₹{total / 100}</div>
                      {saved > 0 && (
                        <div className="text-xs text-green-700 dark:text-green-400 mt-1">
                          Save ₹{saved / 100}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </AdminLayout>
  );
}
