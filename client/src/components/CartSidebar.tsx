import { useQueries } from "@tanstack/react-query";
import api from "@/lib/apiClient";
import type { CartEstimate } from "@shared/customerCartEstimate";
import type { CartItem } from "@/types/cartItem";
import { useState, useEffect } from "react";
import React from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { X, ShoppingBag } from "lucide-react";
import CartCard, { CartCheckoutButton, cartCheckoutBlocked } from "@/components/CartCard";
import { useCart } from "@/hooks/use-cart";
import { useAuth } from "@/hooks/useAuth";
import { getUserLocation } from "@/lib/locationUtils";
import { useCustomerNotifications } from "@/hooks/useCustomerNotifications";

interface CartSidebarProps {
  directChef?: string;
  isOpen: boolean;
  pincode?: string;
  onClose: () => void;
  // Now returns both categoryId and chefId so the parent can select exact cart
  onCheckout?: (categoryId: string, chefId?: string) => void;
  onContinueShopping?: (categoryId: string, chefId?: string) => void; // 🆕 Continue shopping
}

export default function CartSidebar({
  directChef,
  isOpen,
  pincode,
  onClose,
  onCheckout,
  onContinueShopping,
}: CartSidebarProps) {
  const { getAllCartsWithDelivery, updateQuantity, clearCart, fetchDeliverySettings, fetchPaymentSettings, setUserLocation, fetchChefStatuses, updateChefStatus, updateSpecialInstructions } = useCart();
  const { user } = useAuth();
  const allCarts = getAllCartsWithDelivery(pincode);
  const carts = directChef ? allCarts.filter(cart => cart.chefId === directChef) : allCarts;
  const [testMode, setTestMode] = useState(false);
  const address = user && user.locationConfirmed === true && /^\d{6}$/.test(user.addressPincode ?? "") &&
    (!pincode || user.addressPincode === pincode) &&
    user.addressBuilding?.trim() && user.addressStreet?.trim() && user.addressArea?.trim() && user.addressCity?.trim() &&
    Number.isFinite(user.latitude) && Number.isFinite(user.longitude) &&
    Math.abs(user.latitude!) <= 90 && Math.abs(user.longitude!) <= 180 && (user.latitude !== 0 || user.longitude !== 0)
    ? user : undefined;
  const quotes = useQueries({ queries: carts.map(cart => {
    const body = { chefId:cart.chefId, addressPincode:address?.addressPincode, customerLatitude:address?.latitude, customerLongitude:address?.longitude,
      address: address && [address.addressBuilding,address.addressStreet,address.addressArea,address.addressCity,address.addressPincode,address.addressLandmark].filter(Boolean).join(", "),
      items:cart.items.map(item=>({id:item.id,variantId:item.variantId,quantity:item.quantity})) };
    return { queryKey:["cart-billing-quote",user?.id,body], enabled:isOpen && !!address && !!cart.chefId && cart.items.length>0 && cart.chefIsActive!==false,
      queryFn:async ()=>(await api.post<CartEstimate>("/api/checkout/quote",body)).data,
      staleTime:15_000,refetchInterval:60_000,retry:false };
  }) });

  useEffect(() => {
    if (!isOpen || !["localhost","127.0.0.1","[::1]"].includes(window.location.hostname)) return;
    let active = true;
    void api.get("/api/health",{validateStatus:()=>true}).then(response => {
      if (active) setTestMode(response.headers["x-rotihai-environment"] === "test-harness");
    }).catch(() => { if (active) setTestMode(false); });
    return () => { active = false; };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) void fetchPaymentSettings();
  }, [isOpen, fetchPaymentSettings]);

  // Use WebSocket for real-time chef status and product availability updates
  const { chefStatuses, productAvailability } = useCustomerNotifications();

  // Sync WebSocket chef statuses to cart store for real-time updates
  useEffect(() => {
    Object.entries(chefStatuses).forEach(([chefId, isActive]) => {
      updateChefStatus(chefId, isActive);
    });
  }, [chefStatuses, updateChefStatus]);

  // Fetch delivery settings, chef statuses, and user location on mount
  React.useEffect(() => {
    const initializeDelivery = async () => {
      await fetchDeliverySettings();
      await fetchChefStatuses();

      // Try to get stored location first
      const savedLat = localStorage.getItem('userLatitude');
      const savedLng = localStorage.getItem('userLongitude');

      if (savedLat && savedLng) {
        setUserLocation(parseFloat(savedLat), parseFloat(savedLng));
      } else {
        // If no saved location, try to get current location
        try {
          const coords = await getUserLocation();
          if (coords) {
            setUserLocation(coords.latitude, coords.longitude);
          }
        } catch (error) {
          console.warn("Could not get user location:", error);
        }
      }
    };

    initializeDelivery();
  }, [fetchDeliverySettings, setUserLocation, fetchChefStatuses]);


  const totalItems = carts.reduce(
    (total, cart) =>
      total + cart.items.reduce((sum, item) => sum + item.quantity, 0),
    0
  );

  const handleCheckout = (categoryId: string, chefId?: string) => {
    if (onCheckout) {
      onCheckout(categoryId, chefId);
    }
  };

  const handleContinueShopping = (categoryId: string, chefId?: string) => {
    if (onContinueShopping) {
      onContinueShopping(categoryId, chefId);
    }
  };

  const singleCart = carts.length === 1 ? carts[0] : undefined;

  if (!isOpen) return null;

  return (
    <>
      {/* Overlay */}
      <div
        className="fixed inset-0 bg-black/50 z-40"
        onClick={onClose}
        data-testid="overlay-cart"
      />

      {/* Sidebar */}
      <div
        className="fixed inset-y-0 right-0 z-50 flex w-full flex-col overflow-hidden border-l border-stone-200 bg-[#fffaf3] text-stone-900 sm:w-[400px]"
        data-testid="sidebar-cart"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-stone-200 px-4 py-1.5">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <ShoppingBag className="h-4 w-4 sm:h-5 sm:w-5 text-primary flex-shrink-0" />
            <h2 className="text-lg sm:text-xl font-semibold truncate" data-testid="text-cart-title">
              Your cart
            </h2>
            <Badge variant="secondary" className="text-xs flex-shrink-0" data-testid="badge-cart-items">
              {totalItems}
            </Badge>
          </div>
          <Button
            size="icon"
            variant="ghost"
            onClick={onClose}
            data-testid="button-close-cart"
            className="size-11 shrink-0"
            aria-label="Close cart"
          >
            <X className="h-4 w-4 sm:h-5 sm:w-5" />
          </Button>
        </div>

        {testMode && <div className="border-b border-amber-200 bg-amber-100 px-4 py-2 text-xs font-bold text-amber-950">TEST MODE · Use synthetic details only</div>}
        {carts.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <ShoppingBag className="mb-3 size-9 text-muted-foreground" />
            <h3 className="text-lg font-semibold mb-2" data-testid="text-empty-cart">
              Your cart is empty
            </h3>
            <p
              className="text-sm text-muted-foreground"
              data-testid="text-empty-cart-description"
            >
              Add dishes from a nearby kitchen.
            </p>
            <Button className="mt-4" onClick={onClose}>Keep browsing</Button>
          </div>
        ) : (
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto" data-testid="cart-scroll">
              {carts.length > 1 && <p className="px-4 pt-3 text-xs text-stone-600">Check out separately for each basket.</p>}
              {carts.map((cart,index) => {
                const result=quotes[index];
                const eligible=!!address && cart.chefIsActive!==false;
                return (
                  <CartCard
                    quote={eligible ? result.data : undefined}
                    quotePending={eligible && result.isFetching && !result.data}
                    quoteError={eligible && result.isError}
                    refreshQuote={eligible ? () => void result.refetch() : undefined}
                    key={`${cart.categoryId}_${cart.chefId}`}
                    categoryName={cart.categoryName}
                    chefName={cart.chefName}
                    items={cart.items}
                    subtotal={cart.total ?? 0}
                    onUpdateQuantity={(item:CartItem, quantity) =>
                      updateQuantity(cart.categoryId, item.id, quantity, cart.chefId,item.variantId ?? null)
                    }
                    onUpdateInstructions={(item:CartItem, instructions) =>
                      updateSpecialInstructions(cart.categoryId, item.id, instructions, cart.chefId,item.variantId ?? null)
                    }
                    onClear={() => clearCart(cart.categoryId,cart.chefId)}
                    showCheckout={!singleCart}
                    onCheckout={() => handleCheckout(cart.categoryId, cart.chefId)}
                    onContinueShopping={() => handleContinueShopping(cart.categoryId, cart.chefId)}
                    chefClosed={cart.chefIsActive===false}
                    productAvailability={productAvailability}
                  />
                );
              })}
          </div>
        )}
        {singleCart && <div className="shrink-0 border-t border-stone-200 bg-[#fffaf3] px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <CartCheckoutButton disabled={cartCheckoutBlocked(singleCart.items,singleCart.chefIsActive===false,productAvailability)}
            onCheckout={() => handleCheckout(singleCart.categoryId,singleCart.chefId)} />
        </div>}
      </div>
    </>
  );
}
