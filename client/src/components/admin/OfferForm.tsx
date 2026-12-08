import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPrice, formatRupees } from "@/lib/mockOfferData";
import { Info } from "lucide-react";

interface Product {
  id: string;
  name: string;
  price: number;
  effectivePrice?: number;
  hasActiveOffer?: boolean;
}

interface OfferData {
  id?: string;
  productId: string;
  name: string;
  description?: string;
  promotionalPrice: number;
  maxDiscountedQuantity: number;
  maxOrderQuantity?: number;
  maxRedemptions?: number;
  validFrom: string;
  validUntil: string;
  isActive?: boolean;
}

interface OfferFormProps {
  offer?: OfferData;
  allOffers?: OfferData[];
  saveError?: string;
  products: Product[];
  onSave: (data: any) => void;
  onCancel: () => void;
  isLoading?: boolean;
}

export function OfferForm({
  offer,
  allOffers = [],
  saveError,
  products,
  onSave,
  onCancel,
  isLoading,
}: OfferFormProps) {
  console.log("🎯 OfferForm - Received products:", products);
  
  const [formData, setFormData] = useState({
    name: offer?.name || "",
    description: offer?.description || "",
    productId: offer?.productId || "",
    promotionalPrice: offer?.promotionalPrice || 0, // Already in rupees
    maxDiscountedQuantity: offer?.maxDiscountedQuantity || 5,
    maxOrderQuantity: offer?.maxOrderQuantity ? Math.floor(offer.maxOrderQuantity) : 0,
    maxRedemptions: offer?.maxRedemptions ?? 0,
    validFrom: offer?.validFrom ? offer.validFrom.split("T")[0] : "",
    validUntil: offer?.validUntil ? offer.validUntil.split("T")[0] : "",
    isActive: offer?.isActive ?? true, // Default to true for new offers, preserve value when editing
  });

  const [productSearch, setProductSearch] = useState("");

  // Filter products based on search
  const filteredProducts = products.filter((p) =>
    p.name.toLowerCase().includes(productSearch.toLowerCase()) ||
    p.id.toLowerCase().includes(productSearch.toLowerCase())
  );

  const selectedProduct = products.find((p) => p.id === formData.productId);
  const originalPrice = selectedProduct?.price || 0;
  const effectivePrice = selectedProduct?.effectivePrice ?? originalPrice;
  const discountPercentage = selectedProduct
    ? Math.round(((effectivePrice - formData.promotionalPrice) / effectivePrice) * 100)
    : 0;

  // Validation (prices are in rupees)
  const isPromoPriceTooHigh = formData.promotionalPrice > 0 && formData.promotionalPrice >= effectivePrice;
  const isMaxQtyInvalid = formData.maxDiscountedQuantity < 1;
  
  const conflictingOffer = allOffers.find(o => o.productId === formData.productId && o.id !== offer?.id && o.isActive);
  const isDuplicateProduct = !!formData.isActive && !!conflictingOffer;

  const hasValidationErrors = isPromoPriceTooHigh || isMaxQtyInvalid || isDuplicateProduct;

  // Generate pricing preview
  const pricingPreview = selectedProduct && !hasValidationErrors
    ? Array.from({ length: 10 }, (_, i) => {
        const qty = i + 1;
        const discountedQty = Math.min(qty, formData.maxDiscountedQuantity);
        const regularQty = qty - discountedQty;
        
        const discountedTotal = discountedQty * formData.promotionalPrice;
        const regularTotal = regularQty * effectivePrice;
        const lineTotal = discountedTotal + regularTotal;
        
        const breakdown = regularQty > 0
          ? `${discountedQty}×₹${formData.promotionalPrice} + ${regularQty}×₹${effectivePrice}`
          : `${discountedQty}×₹${formData.promotionalPrice}`;
        
        return {
          qty,
          totalPrice: lineTotal,
          discountedQty,
          breakdown,
        };
      })
    : [];

  const handleSave = () => {
    if (!formData.productId || !formData.name || formData.promotionalPrice === 0 || !formData.validFrom || !formData.validUntil) {
      return;
    }

    const offerData = {
      productId: formData.productId,
      name: formData.name,
      description: formData.description,
      promotionalPrice: formData.promotionalPrice, // In rupees
      maxDiscountedQuantity: formData.maxDiscountedQuantity,
      maxOrderQuantity: formData.maxOrderQuantity || null,
      maxRedemptions: formData.maxRedemptions || null,
      validFrom: `${formData.validFrom}T00:00:00Z`,
      validUntil: `${formData.validUntil}T23:59:59Z`,
      isActive: formData.isActive,
    };
    
    console.log("🔵 [OFFER FORM SAVE] Sending data:", offerData);
    onSave(offerData);
  };

  return (
    <div className="space-y-4">
      {/* Header Section */}
      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label htmlFor="name">Offer Name *</Label>
          <Input
            id="name"
            placeholder="e.g., Weekend Special, Flash Sale"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            className="mt-1"
          />
        </div>

        <div>
          <Label htmlFor="productId">Select Product *</Label>
          <div className="space-y-2 mt-1">
            <input
              type="text"
              placeholder="Search products by name or ID..."
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded bg-white dark:bg-slate-950 text-sm"
            />
            <Select 
              value={formData.productId || ""} 
              onValueChange={(val) => {
                setFormData({
                  ...formData,
                  productId: val,
                });
                setProductSearch(""); // Clear search after selection
              }}
            >
              <SelectTrigger 
                id="productId" 
                className={`mt-1 ${!formData.productId ? "text-gray-500" : ""} ${isDuplicateProduct ? "border-red-500 bg-red-50" : ""}`}
              >
                <SelectValue placeholder={`Choose a product (${filteredProducts.length} found)`} />
              </SelectTrigger>
              <SelectContent>
                {filteredProducts.length === 0 ? (
                  <div className="p-3 text-sm text-gray-500">
                    No products found matching "{productSearch}"
                  </div>
                ) : (
                  filteredProducts.map((product) => {
                    const hasActiveOffer = allOffers.some((o) => 
                      o.productId === product.id && 
                      o.id !== offer?.id &&
                      o.isActive && 
                      new Date(o.validUntil) >= new Date()
                    );
                    return (
                      <SelectItem 
                        key={product.id} 
                        value={product.id}
                        disabled={hasActiveOffer}
                      >
                        {product.name} ({formatPrice(product.price)})
                        {hasActiveOffer && " ❌ (Active offer exists)"}
                      </SelectItem>
                    );
                  })
                )}
              </SelectContent>
            </Select>
          </div>
          {isDuplicateProduct && (
            <p className="text-xs text-red-600 mt-1 font-medium">
              ⚠️ This product already has an active offer: {conflictingOffer?.name}. Deactivate it first.
            </p>
          )}
        </div>
      </div>

      <div>
        <Label htmlFor="description">Description</Label>
        <Textarea
          id="description"
          placeholder="Optional: Describe this offer"
          value={formData.description}
          onChange={(e) => setFormData({ ...formData, description: e.target.value })}
          className="mt-1 h-20"
        />
      </div>

      {/* Pricing Section */}
      <div className="border-t pt-4">
        <h3 className="text-sm font-semibold mb-3">Pricing</h3>
        
        <div className="mb-4 p-3 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 rounded text-sm text-blue-800 dark:text-blue-300">
          <p className="font-medium mb-1">💡 How Pricing Works:</p>
          <ul className="ml-4 space-y-1 text-xs">
            <li>• <strong>First N units:</strong> Charged at promotional price</li>
            <li>• <strong>Additional units:</strong> Charged at regular price (with existing discount)</li>
            <li>• <strong>No double-discounting:</strong> Existing product discount applies only beyond promotional tier</li>
          </ul>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div>
            <Label htmlFor="originalPrice">Original Price (₹) - Read-only</Label>
            <Input
              id="originalPrice"
              type="number"
              value={originalPrice}
              disabled
              className="mt-1 bg-gray-50"
            />
            <p className="text-xs text-gray-500 mt-1">Auto-filled from product</p>
          </div>

          <div>
            <Label htmlFor="promotionalPrice">Promotional Price (₹) *</Label>
            <Input
              id="promotionalPrice"
              type="number"
              step="1"
              placeholder="e.g., 5"
              value={formData.promotionalPrice}
              onChange={(e) =>
                setFormData({ ...formData, promotionalPrice: parseInt(e.target.value || "0") })
              }
              className={`mt-1 ${isPromoPriceTooHigh ? "border-red-500 bg-red-50" : ""}`}
            />
            {isPromoPriceTooHigh && (
              <p className="text-xs text-red-600 mt-1 font-medium">
                Promo price must be less than ₹{originalPrice}
              </p>
            )}
            {!isPromoPriceTooHigh && discountPercentage > 0 && (
              <p className="text-xs text-green-600 mt-1 font-medium">
                {discountPercentage}% off
              </p>
            )}
          </div>

          <div>
            <Label htmlFor="maxDiscountedQuantity">Max Discounted Qty *</Label>
            <Input
              id="maxDiscountedQuantity"
              type="number"
              min="1"
              value={formData.maxDiscountedQuantity}
              onChange={(e) =>
                setFormData({ ...formData, maxDiscountedQuantity: parseInt(e.target.value || "1") })
              }
              className={`mt-1 ${isMaxQtyInvalid ? "border-red-500 bg-red-50" : ""}`}
            />
            {isMaxQtyInvalid && (
              <p className="text-xs text-red-600 mt-1 font-medium">
                Must be at least 1
              </p>
            )}
            {!isMaxQtyInvalid && (
              <p className="text-xs text-gray-500 mt-1">
                First {formData.maxDiscountedQuantity} unit{formData.maxDiscountedQuantity !== 1 ? "s" : ""} at discount
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 mt-4">
          <div>
            <Label htmlFor="maxOrderQuantity">Max Order Quantity (Optional)</Label>
            <Input
              id="maxOrderQuantity"
              type="number"
              min="0"
              placeholder="Leave blank for no limit"
              value={formData.maxOrderQuantity}
              onChange={(e) =>
                setFormData({ ...formData, maxOrderQuantity: parseInt(e.target.value || "0") })
              }
              className="mt-1"
            />
            <p className="text-xs text-gray-500 mt-1">Maximum quantity per order</p>
          </div>
          <div>
            <Label htmlFor="maxRedemptions">Campaign order limit (optional)</Label>
            <Input id="maxRedemptions" type="number" min="1" step="1" value={formData.maxRedemptions || ""}
              onChange={event => setFormData({ ...formData, maxRedemptions: Number(event.target.value) })} />
            <p className="text-xs text-gray-500 mt-1">Counts orders using the offer</p>
          </div>
        </div>
      </div>

      {/* Validity Period */}
      <div className="border-t pt-4">
        <h3 className="text-sm font-semibold mb-3">Offer Period</h3>

        <div className="grid grid-cols-3 gap-4">
          <div>
            <Label htmlFor="validFrom">Start Date *</Label>
            <Input
              id="validFrom"
              type="date"
              value={formData.validFrom}
              onChange={(e) => setFormData({ ...formData, validFrom: e.target.value })}
              className="mt-1"
            />
          </div>

          <div>
            <Label htmlFor="validUntil">End Date *</Label>
            <Input
              id="validUntil"
              type="date"
              value={formData.validUntil}
              onChange={(e) => setFormData({ ...formData, validUntil: e.target.value })}
              className="mt-1"
            />
          </div>

          <div>
            <Label className="flex items-center gap-2 mt-5">
              <input
                type="checkbox"
                checked={formData.isActive}
                onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                className="w-4 h-4"
              />
              <span>Active Now</span>
            </Label>
          </div>
        </div>
      </div>

      {/* Pricing Preview Card */}
      {selectedProduct && (
        <>
          {hasValidationErrors && (
            <Card className="bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900">
              <CardContent className="pt-4">
                <div className="text-sm text-red-700 dark:text-red-400">
                  <p className="font-medium mb-2">⚠️ Fix validation errors to see pricing preview:</p>
                  <ul className="space-y-1 ml-4">
                    {isPromoPriceTooHigh && (
                      <li>• Promotional price must be less than the current selling price (₹{effectivePrice})</li>
                    )}
                    {isMaxQtyInvalid && (
                      <li>• Max discounted quantity must be at least 1</li>
                    )}
                    {isDuplicateProduct && (
                      <li>• This product already has an active offer</li>
                    )}
                  </ul>
                </div>
              </CardContent>
            </Card>
          )}
          {pricingPreview.length > 0 && (
            <Card className="bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Info className="w-4 h-4" />
                  Pricing Preview for {selectedProduct.name}
                </CardTitle>
                <CardDescription>
                  How customers will be charged at different quantities (first {formData.maxDiscountedQuantity} units at promotional price, then regular price)
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  {pricingPreview.map((row) => (
                    <div
                      key={row.qty}
                      className={`p-2 rounded border ${
                        row.discountedQty === row.qty
                          ? "bg-green-100 dark:bg-green-950 border-green-300 dark:border-green-800"
                          : "bg-gray-100 dark:bg-gray-800 border-gray-300 dark:border-gray-700"
                      }`}
                    >
                      <div className="font-medium">
                        Qty {row.qty}
                        {row.discountedQty === row.qty && " ✓ (Promo)"}
                      </div>
                      <div className="text-xs text-gray-600 dark:text-gray-400">
                        {row.breakdown}
                      </div>
                      <div className="font-semibold text-base mt-1">
                        {formatRupees(row.totalPrice)}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {saveError && <p role="alert" className="text-sm font-medium text-red-700">{saveError}</p>}

      {/* Action Buttons */}
      <div className="flex gap-2 justify-end pt-4 border-t">
        <Button variant="outline" onClick={onCancel} disabled={isLoading}>
          Cancel
        </Button>
        <Button
          onClick={handleSave}
          disabled={
            isLoading || 
            !formData.name ||
            !formData.productId || 
            formData.promotionalPrice === 0 || 
            !formData.validFrom || 
            !formData.validUntil ||
            hasValidationErrors
          }
          title={hasValidationErrors ? "Fix validation errors before saving" : undefined}
        >
          {isLoading ? "Saving..." : offer ? "Update Offer" : "Create Offer"}
        </Button>
      </div>
    </div>
  );
}
