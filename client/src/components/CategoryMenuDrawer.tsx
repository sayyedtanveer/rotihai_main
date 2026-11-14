import { X, Star, Plus, Minus, Leaf, BadgeCheck, ChevronDown, Search, Menu, Clock, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import type { Category, Product } from "@shared/schema";
import { useCustomerNotifications } from "@/hooks/useCustomerNotifications";
import { getImageUrl, handleImageError } from "@/lib/imageUrl";
import { groupProductsBySection } from "@/utils/productGrouping";
import { formatTime12Hour } from "@shared/timeFormatter";
import { VariantSelectorDialog } from "@/components/VariantSelectorDialog";
import { useState, useRef, useEffect } from "react";
import { useProductsWithOffers, hasActiveOffer, isOfferExpiring } from "@/hooks/useOffers";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

const hasImage = (url: string | null | undefined): url is string =>
  typeof url === "string" && url.trim().length > 0;

interface CategoryMenuDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  category: Category | null;
  chef: { id: string; name: string; isActive?: boolean } | null; // Added isActive for chef status
  products: Product[];
  onAddToCart?: (product: Product) => void;
  onUpdateQuantity?: (categoryId: string, itemId: string, quantity: number, chefId?: string) => void;
  cartItems?: { id: string; quantity: number; price: number }[];
  autoCloseOnAdd?: boolean;
  onProceedToCart?: () => void;
}

export default function CategoryMenuDrawer({
  isOpen,
  onClose,
  category,
  chef,
  products,
  onAddToCart,
  onUpdateQuantity,
  cartItems = [],
  autoCloseOnAdd = false,
  onProceedToCart,
}: CategoryMenuDrawerProps) {
  const { productAvailability, chefStatuses } = useCustomerNotifications();
  const [searchQuery, setSearchQuery] = useState("");
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const [showSectionNav, setShowSectionNav] = useState(false);
  const [variantDialogOpen, setVariantDialogOpen] = useState(false);
  const [selectedProductForVariant, setSelectedProductForVariant] = useState<Product | null>(null);
  const sectionRefsMap = useRef<Record<string, HTMLDivElement | null>>({});

  // 🆕 Fetch products with offers
  const { data: offersData, isLoading: offersLoading } = useProductsWithOffers(
    category?.id || null,
    false // Don't need full details, just id, name, promotionalPrice, maxDiscountedQuantity, validUntil
  );

  // 🆕 Create a map of product ID to offer for quick lookup
  const offersMap = useRef<Record<string, any>>({});
  useEffect(() => {
    if (offersData?.products) {
      offersMap.current = {};
      offersData.products.forEach((p: any) => {
        if (p.offer) {
          offersMap.current[p.id] = p.offer;
        }
      });
    }
  }, [offersData]);

  if (!isOpen || !category || !chef) return null;

  // Handler for variant confirmation
  const handleVariantConfirm = (variantId: string | undefined, quantity: number) => {
    if (selectedProductForVariant) {
      // Create a modified product object with variant info for cart
      const productWithVariant = {
        ...selectedProductForVariant,
        selectedVariantId: variantId,
      };
      
      // Call onAddToCart with the product and variant info
      // Note: The actual variant handling happens in Home.tsx handleAddToCart
      for (let i = 0; i < quantity; i++) {
        onAddToCart?.(productWithVariant);
      }
      
      if (autoCloseOnAdd) {
        onClose();
      }
      
      setVariantDialogOpen(false);
      setSelectedProductForVariant(null);
    }
  };

  // Handler for add to cart button
  const handleAddToCartClick = (product: Product) => {
    // If product has variants, open the selector dialog
    if ((product as any).hasVariants && (product as any).variants && (product as any).variants.length > 0) {
      setSelectedProductForVariant(product);
      setVariantDialogOpen(true);
    } else {
      // Single price product - add directly
      onAddToCart?.(product);
      if (autoCloseOnAdd) {
        onClose();
      }
    }
  };

  // chefStatuses (WebSocket) takes priority — updates instantly on status change.
  // Falls back to chef.isCurrentlyOpen (API data) then chef.isActive (DB field).
  const realtimeChefStatus = chefStatuses[chef.id];
  const isChefClosed = realtimeChefStatus !== undefined
    ? !realtimeChefStatus
    : ((chef as any).isCurrentlyOpen !== undefined ? !(chef as any).isCurrentlyOpen : (chef.isActive === false));

  const categoryProducts = products.filter(
    (p) => p.categoryId === category.id && p.chefId === chef.id
  );

  const avgRating = categoryProducts.length > 0
    ? (categoryProducts.reduce((sum, p) => sum + parseFloat(p.rating), 0) / categoryProducts.length).toFixed(1)
    : "0.0";
  const totalReviews = categoryProducts.reduce((sum, p) => sum + p.reviewCount, 0);

  const getProductQuantity = (productId: string) => {
    const cartItem = cartItems.find(item => item.id === productId);
    return cartItem?.quantity || 0;
  };

  const toggleSection = (sectionName: string) => {
    setOpenSections((prev) => ({
      ...prev,
      [sectionName]: !prev[sectionName],
    }));
  };

  const filteredProducts = categoryProducts.filter((product) =>
    product.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const groupedSections = groupProductsBySection(filteredProducts);

  // Auto-expand first section on first render
  if (Object.keys(openSections).length === 0 && groupedSections.length > 0) {
    setOpenSections({ [groupedSections[0].section]: true });
  }

  // Calculate total items and total price for the "Proceed to Cart" button
  const totalItems = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const totalPrice = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);

  // Helper: Scroll to section smoothly
  const scrollToSection = (sectionName: string) => {
    const sectionRef = sectionRefsMap.current[sectionName];
    if (sectionRef) {
      sectionRef.scrollIntoView({ behavior: "smooth", block: "start" });
      // Expand the section if collapsed
      setOpenSections(prev => ({ ...prev, [sectionName]: true }));
      // Close the navigation modal
      setShowSectionNav(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 bg-black/50 z-50 transition-opacity"
        onClick={onClose}
        data-testid="category-menu-backdrop"
      />

      <div
        className="fixed top-0 left-0 h-full w-full sm:w-[500px] bg-background z-50 shadow-lg transform transition-transform duration-300 ease-in-out"
        data-testid="category-menu-drawer"
      >
        <div className="flex flex-col h-full">
          <div className="p-4 border-b">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <h3 className="font-semibold text-lg">{chef.name}</h3>
                {(chef as any).isVerified && (
                  <Badge variant="secondary" className="gap-1 text-xs bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300 border-0 shrink-0">
                    <BadgeCheck className="h-3.5 w-3.5" />
                    Verified by Roti Hai
                  </Badge>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                data-testid="button-close-category-menu"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">{category.name}</p>
          </div>

          {isChefClosed && (
            <div className="bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800 rounded-md p-3 mx-4">
              <p className="text-sm font-semibold text-red-700 dark:text-red-400">
                ⚠️ Currently Closed
              </p>
              <p className="text-xs text-red-600 dark:text-red-500 mt-1">
                {chef.name} is not accepting orders right now. You can browse the menu but cannot place orders.
              </p>
              {/* ✅ Phase 6: Show schedule info if available */}
              {(chef as any).autoScheduleEnabled && (chef as any).nextOpeningTime && (
                <p className="text-xs text-red-600 dark:text-red-500 mt-2 font-medium">
                  ⏰ Opens again at: <span className="font-semibold">{formatTime12Hour((chef as any).nextOpeningTime)}</span>
                </p>
              )}
            </div>
          )}

          <ScrollArea className="flex-1">
            <div className="p-4 border-b bg-muted/30" data-testid={`header-${category.id}`}>
              <div className="flex items-start gap-3">
                {hasImage(category.image) ? (
                  <img
                    src={getImageUrl(category.image)}
                    alt={category.name}
                    className="w-16 h-16 rounded-lg object-cover"
                    data-testid={`img-category-${category.id}`}
                    onError={handleImageError}
                    data-hide-on-error="true"
                  />
                ) : null}
                <div className="flex-1">
                  <h3 className="text-lg font-bold mb-1" data-testid={`text-category-name-${category.id}`}>
                    {category.name}
                  </h3>
                  <p className="text-sm text-muted-foreground mb-2" data-testid={`text-category-description-${category.id}`}>
                    {category.description}
                  </p>
                  <div className="flex items-center gap-4 text-sm">
                    <div className="flex items-center gap-1">
                      <Star className="h-4 w-4 fill-yellow-400 text-yellow-400" />
                      <span className="font-semibold" data-testid={`text-category-rating-${category.id}`}>
                        {avgRating}
                      </span>
                      <span className="text-muted-foreground" data-testid={`text-category-reviews-${category.id}`}>
                        ({totalReviews} reviews)
                      </span>
                    </div>
                    <Badge variant="secondary" data-testid={`badge-item-count-${category.id}`}>
                      {category.itemCount}
                    </Badge>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 space-y-4">
              {/* Search Bar */}
              <div className="sticky top-0 bg-background z-10 pb-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <input
                    type="text"
                    placeholder="Search items..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 border rounded-lg bg-muted/30 focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                    data-testid="search-products-input"
                  />
                </div>
              </div>

              {filteredProducts.length === 0 ? (
                 <p className="text-center text-muted-foreground py-8" data-testid="text-no-products">
    {searchQuery ? "No items match your search" : "No items available in this category"}
                 </p>
              ) : (
                   groupedSections.map((group) => {
                      return (
                        <div
                          key={group.section}
                          className="space-y-2"
                          ref={(el) => {
                            if (el) sectionRefsMap.current[group.section] = el;
                          }}
                        >
                          <button
                            onClick={() => toggleSection(group.section)}
                            className="sticky top-16 w-full flex items-center justify-between px-2 py-3 bg-background z-20 border-b"
                          >
                            <div className="flex items-center gap-2">
                              <h4 className="font-bold text-lg">{group.section}</h4>
                              <Badge variant="secondary" className="ml-1">{group.products.length}</Badge>
                            </div>
                            <ChevronDown
                              className={`h-5 w-5 text-muted-foreground transition-transform duration-200 ${
                                openSections[group.section] ? "rotate-180" : ""
                              }`}
                            />
                          </button>

                          {openSections[group.section] && (
                            <div className="space-y-3 pl-2">
                              {group.products.map((product) => {
                                const currentQuantity = getProductQuantity(product.id);
                                const cartItem = cartItems.find(item => item.id === product.id);

                                // Get real-time availability or fall back to product data
                                const realtimeAvailability = productAvailability[product.id];
                                const isProductAvailable = realtimeAvailability?.isAvailable ?? product.isAvailable ?? true;
                                const productStock = realtimeAvailability?.stock ?? product.stockQuantity ?? 0;

                                return (
                                  <div
                                    key={product.id}
                                    className={`border rounded-lg p-4 space-y-3 transition-shadow ${
                                      isProductAvailable ? "hover:shadow-md" : "opacity-60 bg-muted/30"
                                    }`}
                                    data-testid={`product-card-${product.id}`}
                                  >
                                    <div className="flex gap-4">
                                      {hasImage(product.image) && (
                                        <div className="relative flex-shrink-0">
                                          <img
                                            src={getImageUrl(product.image)}
                                            alt={product.name}
                                            onError={handleImageError}
                                            data-hide-on-error="true"
                                            className={`w-20 h-20 rounded-lg object-cover ${
                                              !isProductAvailable ? "grayscale" : ""
                                            }`}
                                            data-testid={`img-product-${product.id}`}
                                          />
                                          {!isProductAvailable && (
                                            <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-lg">
                                              <Badge variant="destructive" className="text-xs">
                                                UNAVAILABLE
                                              </Badge>
                                            </div>
                                          )}
                                        </div>
                                      )}
                                      <div className="flex-1 min-w-0">
                                        <div className="flex items-start justify-between gap-2">
                                          <div>
                                            <div className="flex items-center gap-2">
                                              <h3 className="font-semibold text-base" data-testid={`text-name-${product.id}`}>
                                                {product.name}
                                              </h3>
                                              {product.isVeg && (
                                                <Badge variant="outline" className="text-green-600 border-green-600">
                                                  <Leaf className="h-3 w-3 mr-1" />
                                                  Veg
                                                </Badge>
                                              )}

                                              {(product as any).effectiveMode === 'preorder' && (
                                                <Badge variant="secondary" className="bg-blue-100 text-blue-700 hover:bg-blue-100 border-blue-200">
                                                  🕐 Pre-order
                                                </Badge>
                                              )}
                                            </div>
                                            <div className="flex items-center gap-1 mt-1">
                                              <Star className="h-4 w-4 fill-yellow-400 text-yellow-400" />
                                              <span className="text-sm font-medium" data-testid={`text-rating-${product.id}`}>
                                                {product.rating}
                                              </span>
                                              <span className="text-xs text-muted-foreground" data-testid={`text-reviews-${product.id}`}>
                                                ({product.reviewCount})
                                              </span>
                                            </div>
                                          </div>
                                      <div className="flex flex-col items-end gap-1">
                                            {/* 🆕 Check for real offer first, fall back to offerPercentage */}
                                            {(() => {
                                              const realOffer = offersMap.current[product.id];
                                              const hasRealOffer = hasActiveOffer(realOffer);
                                              
                                              if (hasRealOffer && realOffer) {
                                                const discountPercentage = Math.round(
                                                  ((product.price - realOffer.promotionalPrice) / product.price) * 100
                                                );
                                                const isExpiring = isOfferExpiring(realOffer);
                                                
                                                return (
                                                  <>
                                                    {/* Offer Badge with Expiration Warning */}
                                                    <div className="flex items-center gap-1">
                                                      <span className="text-xs font-semibold text-white bg-red-600 px-2 py-1 rounded">
                                                        {discountPercentage}% OFF
                                                      </span>
                                                      {isExpiring && (
                                                        <TooltipProvider>
                                                          <Tooltip>
                                                            <TooltipTrigger asChild>
                                                              <Clock className="h-3 w-3 text-amber-600 animate-pulse" />
                                                            </TooltipTrigger>
                                                            <TooltipContent side="left" className="max-w-xs">
                                                              <p className="text-xs">Limited time offer - expires soon!</p>
                                                            </TooltipContent>
                                                          </Tooltip>
                                                        </TooltipProvider>
                                                      )}
                                                    </div>

                                                    {/* Tiered Pricing Info */}
                                                    <TooltipProvider>
                                                      <Tooltip>
                                                        <TooltipTrigger asChild>
                                                          <div className="cursor-help">
                                                            <span className="text-xs text-muted-foreground line-through">
                                                              ₹{product.price}
                                                            </span>
                                                            <p className="font-bold text-lg text-green-600">
                                                              ₹{realOffer.promotionalPrice}
                                                            </p>
                                                          </div>
                                                        </TooltipTrigger>
                                                        <TooltipContent side="left" className="max-w-xs">
                                                          <p className="text-xs font-medium">Tiered Pricing:</p>
                                                          <p className="text-xs">
                                                            First {realOffer.maxDiscountedQuantity} units @ ₹{realOffer.promotionalPrice}, then ₹{product.price}
                                                          </p>
                                                        </TooltipContent>
                                                      </Tooltip>
                                                    </TooltipProvider>
                                                  </>
                                                );
                                              } else if (product.offerPercentage && product.offerPercentage > 0) {
                                                // Fallback to offerPercentage if no real offer
                                                return (
                                                  <>
                                                    <span className="text-xs font-semibold text-red-600 bg-red-100 px-2 py-1 rounded">
                                                      {product.offerPercentage}% OFF
                                                    </span>
                                                    <span className="text-sm text-muted-foreground line-through">
                                                      ₹{product.price}
                                                    </span>
                                                    <p className="font-bold text-lg text-green-600" data-testid={`text-price-${product.id}`}>
                                                      ₹{Math.round(product.price * (1 - product.offerPercentage / 100))}
                                                    </p>
                                                  </>
                                                );
                                              } else {
                                                // No offer
                                                return (
                                                  <p className="font-bold text-lg" data-testid={`text-price-${product.id}`}>
                                                    {(product as any).hasVariants && (product as any).variants && (product as any).variants.length > 0 
                                                      ? `From ₹${Math.min(...(product as any).variants.map((v: any) => v.price))}`
                                                      : `₹${product.price}`
                                                    }
                                                  </p>
                                                );
                                              }
                                            })()}
                                          </div>
                                        </div>
                                        <p className="text-sm text-muted-foreground mt-2" data-testid={`text-description-${product.id}`}>
                                          {product.description}
                                        </p>
                                      </div>
                                    </div>

                                    <div className="flex justify-end">
                                      {currentQuantity === 0 ? (
                                        <Button
                                          size="sm"
                                          onClick={() => handleAddToCartClick(product)}
                                          disabled={isChefClosed || !isProductAvailable || productStock <= 0}
                                          data-testid={`button-add-${product.id}`}
                                        >
                                          <Plus className="h-4 w-4 mr-1" />
                                          {isChefClosed ? "Chef Closed" : !isProductAvailable ? "Unavailable" : productStock <= 0 ? "Out of Stock" : "Add"}
                                        </Button>
                                      ) : (
                                        <div className="flex items-center gap-1">
                                          <Button
                                            size="icon"
                                            variant="outline"
                                            className="h-7 w-7"
                                            onClick={() => {
                                              const currentQuantity = cartItem?.quantity || 0;
                                              if (currentQuantity > 0 && category && onUpdateQuantity) {
                                                onUpdateQuantity(category.id, product.id, currentQuantity - 1, chef?.id);
                                              }
                                            }}
                                            disabled={isChefClosed}
                                            data-testid={`button-decrease-${product.id}`}
                                          >
                                            <Minus className="h-3 w-3" />
                                          </Button>
                                          <span className="w-8 text-center text-sm font-medium">
                                            {cartItem?.quantity || 0}
                                          </span>
                                          <Button
                                            size="icon"
                                            variant="outline"
                                            className="h-7 w-7"
                                            onClick={() => handleAddToCartClick(product)}
                                            disabled={isChefClosed}
                                            data-testid={`button-increase-${product.id}`}
                                          >
                                            <Plus className="h-3 w-3" />
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
            </div>
          </ScrollArea>

          {/* Proceed to Cart Button */}
          <div className="p-4 border-t">
            {totalItems > 0 ? (
              <div className="space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted-foreground">
                    {totalItems} {totalItems === 1 ? 'item' : 'items'} in cart
                  </span>
                  <span className="font-semibold text-primary">
                    ₹{totalPrice}
                  </span>
                </div>
                <Button
                  className="w-full"
                  size="lg"
                  onClick={() => {
                    onClose();
                    onProceedToCart?.(); // <-- optional chaining
                  }}
                  disabled={isChefClosed}
                  data-testid="button-proceed-to-cart"
                >
                  {isChefClosed ? "Chef is Currently Closed" : "Proceed to Cart"}
                </Button>
              </div>
            ) : (
              <div className="text-center text-sm text-muted-foreground">
                Add items to cart to proceed
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Floating Section Navigation Button */}
      {categoryProducts.length > 0 && (
        <>
          <Button
            size="icon"
            className="fixed bottom-80 right-4 rounded-full shadow-lg z-40 h-12 w-12 md:bottom-24 md:right-6"
            onClick={() => setShowSectionNav(true)}
            data-testid="button-section-nav"
            title="Jump to section"
          >
            <Menu className="h-5 w-5" />
          </Button>

          {/* Section Navigation Modal */}
          {showSectionNav && (
            <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center sm:justify-center">
              <div className="bg-background w-full sm:w-96 rounded-t-lg sm:rounded-lg shadow-lg max-h-96 overflow-y-auto">
                <div className="sticky top-0 bg-background border-b p-4 flex items-center justify-between">
                  <h3 className="font-semibold text-lg">Jump to Section</h3>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setShowSectionNav(false)}
                  >
                    <X className="h-5 w-5" />
                  </Button>
                </div>
                <div className="p-4 space-y-2">
                  {groupedSections.length === 0 ? (
                    <p className="text-center text-muted-foreground py-4">No sections available</p>
                  ) : (
                    groupedSections.map((section) => (
                      <button
                        key={section.section}
                        onClick={() => scrollToSection(section.section)}
                        className="w-full text-left px-4 py-3 rounded-lg hover:bg-muted transition-colors flex items-center justify-between group"
                      >
                        <div>
                          <p className="font-medium text-foreground">{section.section}</p>
                          <p className="text-sm text-muted-foreground">{section.products.length} items</p>
                        </div>
                        <ChevronDown className="h-5 w-5 text-muted-foreground group-hover:text-foreground transition-colors" />
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Variant Selector Dialog */}
      {selectedProductForVariant && (
        <VariantSelectorDialog
          isOpen={variantDialogOpen}
          onClose={() => {
            setVariantDialogOpen(false);
            setSelectedProductForVariant(null);
          }}
          product={selectedProductForVariant}
          onConfirm={handleVariantConfirm}
          defaultQuantity={1}
          // 🆕 If product already in cart, pre-select its variant
          initialVariantId={
            selectedProductForVariant 
              ? (cartItems.find(item => item.id === selectedProductForVariant.id) as any)?.variantId
              : undefined
          }
        />
      )}
    </>
  );
}