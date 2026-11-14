/**
 * ProductCardWithOffer Component
 * 
 * PHASE 1 UI: Preview of how product cards will display offers
 * 
 * Extends ProductCard to show:
 * - Promotional price with strikethrough original
 * - Offer badge with discount percentage
 * - Tiered pricing information
 * - Visual distinction for promotional pricing
 * 
 * REUSABILITY: Extends existing ProductCard pattern
 * - Reuses Card, Badge, Button components
 * - Reuses product add-to-cart logic
 * - Added offer-specific visual elements only
 */

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Plus, Minus, Star, Info } from "lucide-react";
import { useState } from "react";
import { getImageUrl, handleImageError, hasImage } from "@/lib/imageUrl";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface ProductWithOfferProps {
  id: string;
  name: string;
  description: string;
  price: number; // original price
  image: string | null;
  rating?: number;
  reviewCount?: number;
  isVeg?: boolean;
  stock?: number;
  onAddToCart?: (quantity: number) => void;
  
  // OFFER-SPECIFIC PROPS
  hasOffer?: boolean;
  offerPrice?: number; // Promotional price
  maxDiscountedQuantity?: number; // First N units at discount
}

export default function ProductCardWithOffer({
  id,
  name,
  description,
  price,
  image,
  rating = 4.5,
  reviewCount = 0,
  isVeg = true,
  stock = 0,
  onAddToCart,
  
  // OFFER-SPECIFIC
  hasOffer = false,
  offerPrice = 0,
  maxDiscountedQuantity = 0,
}: ProductWithOfferProps) {
  const [quantity, setQuantity] = useState(0);

  const isOutOfStock = stock <= 0;
  const discountPercentage = hasOffer && offerPrice
    ? Math.round(((price - offerPrice) / price) * 100)
    : 0;

  // Calculate tiered pricing for current quantity
  const calculateTieredPrice = (qty: number) => {
    if (!hasOffer) return qty * price;
    const discountedQty = Math.min(qty, maxDiscountedQuantity);
    const regularQty = qty - discountedQty;
    return (discountedQty * offerPrice) + (regularQty * price);
  };

  const handleAdd = () => {
    if (!isOutOfStock && quantity < stock) {
      const newQuantity = quantity + 1;
      setQuantity(newQuantity);
      onAddToCart?.(newQuantity);
    }
  };

  const handleRemove = () => {
    if (quantity > 0) {
      const newQuantity = quantity - 1;
      setQuantity(newQuantity);
      onAddToCart?.(newQuantity);
    }
  };

  return (
    <Card className="overflow-hidden hover-elevate group">
      {/* IMAGE SECTION */}
      <div className="relative h-48 overflow-hidden">
        {hasImage(image) && (
          <img
            src={getImageUrl(image)}
            alt={name}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            onError={handleImageError}
          />
        )}
        
        {/* BADGES */}
        <div className="absolute top-3 left-3 flex gap-2">
          <Badge
            variant={isVeg ? "default" : "destructive"}
            className="bg-white/90 backdrop-blur-sm"
          >
            <div className={`w-3 h-3 border-2 ${isVeg ? 'border-green-600' : 'border-red-600'} mr-1`}>
              <div className={`w-full h-full ${isVeg ? 'bg-green-600' : 'bg-red-600'} rounded-full scale-50`} />
            </div>
            {isVeg ? 'Veg' : 'Non-Veg'}
          </Badge>
        </div>

        {/* OFFER BADGE - NEW */}
        {hasOffer && (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="absolute top-3 right-3 bg-gradient-to-r from-red-600 to-orange-500 text-white px-3 py-1 rounded-full text-sm font-bold shadow-lg animate-pulse cursor-help flex items-center gap-1">
                  <span>{discountPercentage}% OFF</span>
                  <Info className="w-3 h-3" />
                </div>
              </TooltipTrigger>
              <TooltipContent side="left" className="max-w-xs">
                <p className="text-xs">
                  First {maxDiscountedQuantity} units at <strong>₹{offerPrice / 100}</strong>, then {" "}
                  <strong>₹{price / 100}</strong> per unit
                </p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
      </div>

      {/* CONTENT SECTION */}
      <div className="p-4">
        <h3 className="font-semibold text-lg">{name}</h3>
        <p className="text-sm text-muted-foreground mb-3">{description}</p>

        {/* PRICING SECTION - NEW LAYOUT FOR OFFERS */}
        <div className="mb-4 p-2 bg-gray-50 dark:bg-gray-900 rounded">
          {hasOffer ? (
            <div>
              {/* TIERED PRICING DISPLAY */}
              <div className="text-xs text-gray-600 dark:text-gray-400 mb-1">
                <span className="font-semibold">Promotional:</span> First {maxDiscountedQuantity} @ ₹{offerPrice / 100}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-base line-through text-gray-500">
                  ₹{price / 100}
                </span>
                <span className="text-xl font-bold text-green-600">
                  ₹{offerPrice / 100}
                </span>
                <Badge variant="secondary" className="bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-400 text-xs">
                  Save ₹{(price - offerPrice) / 100}
                </Badge>
              </div>

              {/* DYNAMIC PRICING FOR CURRENT QTY */}
              {quantity > 0 && (
                <div className="text-xs text-blue-600 dark:text-blue-400 mt-2 pt-2 border-t border-gray-200 dark:border-gray-800">
                  Qty {quantity}: <strong>₹{calculateTieredPrice(quantity) / 100}</strong>
                  {quantity > maxDiscountedQuantity && (
                    <span className="block text-gray-600 dark:text-gray-400 mt-1">
                      ({Math.min(quantity, maxDiscountedQuantity)}×₹{offerPrice / 100} + {quantity - maxDiscountedQuantity}×₹{price / 100})
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-xl font-bold text-primary">
                ₹{price / 100}
              </span>
            </div>
          )}
        </div>

        {/* RATING */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-1">
            <Star className="h-4 w-4 fill-yellow-400 text-yellow-400" />
            <span className="text-sm font-medium">{rating}</span>
            {reviewCount > 0 && (
              <span className="text-xs text-muted-foreground">({reviewCount})</span>
            )}
          </div>
        </div>

        {/* ADD TO CART CONTROLS */}
        {quantity === 0 ? (
          <Button
            onClick={handleAdd}
            disabled={isOutOfStock}
            className={`w-full rounded-full ${
              hasOffer
                ? "bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600"
                : "bg-gradient-to-r from-orange-500 to-pink-500 hover:from-orange-600 hover:to-pink-600"
            } disabled:opacity-50`}
          >
            {isOutOfStock ? "Out of Stock" : "Add to Cart"}
          </Button>
        ) : (
          <div className="flex items-center gap-2">
            <Button
              size="icon"
              variant="outline"
              onClick={handleRemove}
            >
              <Minus className="h-4 w-4" />
            </Button>
            <span className="flex-1 text-center font-medium">{quantity}</span>
            <Button
              size="icon"
              variant="outline"
              onClick={handleAdd}
              disabled={quantity >= stock}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
