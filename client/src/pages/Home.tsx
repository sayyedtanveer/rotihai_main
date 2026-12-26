import { ProductOfferRibbon } from "@/components/ProductOfferRibbon";
import { InstallPrompt } from "@/components/InstallPrompt";
import { currentCatalogOffer, type CatalogOffer } from "@shared/offerPricing";
import {discountedUnitPricePaise} from '@shared/billing';
import { useState, useEffect, useMemo } from "react";
import { getApiUrl } from "@/lib/apiBase";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Header from "@/components/Header";
import Hero from "@/components/Hero";
import CategoryCard from "@/components/CategoryCard";
import ProductCard from "@/components/ProductCard";
import CartSidebar from "@/components/CartSidebar";
import CheckoutDialog from "@/components/CheckoutDialog";
import PaymentQRDialog from "@/components/PaymentQRDialog";
import MenuDrawer from "@/components/MenuDrawer";
import CategoryMenuDrawer from "@/components/CategoryMenuDrawer";
import ChefListDrawer from "@/components/ChefListDrawer";
import SubscriptionDrawer from "@/components/SubscriptionDrawer";
import LoginDialog from "@/components/LoginDialog";
import Footer from "@/components/Footer";
import PromotionalBannersSection from "@/components/PromotionalBannersSection";
import ActiveOrderBanner from "@/components/ActiveOrderBanner";
import { StreetRefinementSheet, getStoredStreetRefinement, saveStreetRefinement } from "@/components/StreetRefinementSheet";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { DeliveryAddressSelector, validateMenuPin } from "@/components/DeliveryAddressSelector";
import { savedAddress } from "@shared/addressLocation";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { compareEntry, type MenuHint } from "@/lib/storefrontEntry";
import { MenuLogin,useMenuLogin } from "@/components/MenuLogin";
import {completeForPin,previousMenuAddress} from "@/lib/menuAddress";
import { getImageUrl, handleImageError, hasImage } from "@/lib/imageUrl";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  UtensilsCrossed, ChefHat, Hotel, MessageCircle, Star, Clock,
  SlidersHorizontal, Zap, Sparkles, CalendarClock, Home as HomeIcon, ShoppingBag,
  User, Percent, ArrowRight, TrendingUp, MapPin, AlertCircle, Repeat, BadgeCheck, Gift
} from "lucide-react";
import type { Category, Chef, Product } from "@shared/schema";
import { useCart } from "@/hooks/use-cart";
import { toast } from "@/hooks/use-toast";
import { useCustomerNotifications } from "@/hooks/useCustomerNotifications";
import { useAuth } from "@/hooks/useAuth";
import { calculateDistance } from "@/lib/locationUtils";
import { useDeliveryLocation } from "@/contexts/DeliveryLocationContext";
import api from "@/lib/apiClient";
import { getRoadAdjustedDistance } from "@shared/deliveryUtils";
import { formatTime12Hour } from "@shared/timeFormatter";


const iconMap: Record<string, React.ReactNode> = {
  UtensilsCrossed: <UtensilsCrossed className="h-6 w-6 text-primary" />,
  ChefHat: <ChefHat className="h-6 w-6 text-primary" />,
  Hotel: <Hotel className="h-6 w-6 text-primary" />,
};

const filterOptions = [
  { id: "filters", label: "Filters", icon: SlidersHorizontal },
  { id: "near-fast", label: "Near & Fast", icon: Zap },
  { id: "new", label: "New to you", icon: Sparkles },
  { id: "rating", label: "Rating 4.0+", icon: Star },
  { id: "offers", label: "Great Offers", icon: Percent },
];

// Sub-component for Refer & Earn (logged-in users) — needs its own useQuery for order count
function ReferEarnBanner({ user }: { user: any }) {
  const { data: orders = [] } = useQuery<any[]>({
    queryKey: ["/api/orders", "refer-check"],
    queryFn: async () => {
      const token = localStorage.getItem("userToken");
      if (!token) return [];
      const res = await fetch(getApiUrl("/api/orders"), { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return [];
      return res.json();
    },
    staleTime: 1000 * 60 * 10, // Cache for 10 minutes
    enabled: !!user,
  });

  const hasOrders = orders.length > 0;

  if (!hasOrders) {
    // Case 2: Logged in, 0 orders
    return (
      <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-8 py-2">
        <div
          className="bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3 sm:p-4 flex items-center gap-3 cursor-pointer hover:shadow-md transition-shadow"
          onClick={() => {
            toast({
              title: "🎁 Almost there!",
              description: "Complete your first order to unlock referral rewards and start earning ₹50 per friend!",
            });
          }}
        >
          <div className="text-2xl sm:text-3xl flex-shrink-0">🎁</div>
          <div className="flex-1 min-w-0">
            <h3 className="font-bold text-sm text-amber-900 dark:text-amber-100">
              Refer & Earn ₹50!
            </h3>
            <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
              Complete your first order to unlock referral rewards
            </p>
          </div>
          <div className="flex-shrink-0 text-amber-600 dark:text-amber-400">
            <Gift className="h-5 w-5" />
          </div>
        </div>
      </div>
    );
  }

  // Case 3: Logged in, has orders — full referral
  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-8 py-2">
      <div
        className="bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3 sm:p-4 flex items-center gap-3 cursor-pointer hover:shadow-md transition-shadow"
        onClick={() => { window.location.href = "/invite"; }}
      >
        <div className="text-2xl sm:text-3xl flex-shrink-0">🎁</div>
        <div className="flex-1 min-w-0">
          <h3 className="font-bold text-sm text-amber-900 dark:text-amber-100">
            Refer & Earn ₹50!
          </h3>
          <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
            Get your referral code & share with friends
          </p>
        </div>
        <div className="flex-shrink-0 text-amber-600 dark:text-amber-400">
          <ArrowRight className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}

export default function Home({directChef}: {directChef?:string} = {}) {
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [checkoutCategoryId, setCheckoutCategoryId] = useState<string>("");
  const [isPaymentQROpen, setIsPaymentQROpen] = useState(false);
  const [paymentOrderDetails, setPaymentOrderDetails] = useState<{
    orderData?: any;
    orderId?: string;
    amount: number;
    customerName: string;
    phone: string;
    email?: string;
    address: string;
    pendingCheckoutId?: string | null;
  } | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isCategoryMenuOpen, setIsCategoryMenuOpen] = useState(false);
  const [isChefListOpen, setIsChefListOpen] = useState(false);
  const [isSubscriptionOpen, setIsSubscriptionOpen] = useState(false);
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [selectedCategoryForChefList, setSelectedCategoryForChefList] = useState<Category | null>(null);
  const [selectedCategoryForMenu, setSelectedCategoryForMenu] = useState<Category | null>(null);
  const [selectedChefForMenu, setSelectedChefForMenu] = useState<Chef | null>(null);
  const [selectedCategoryTab, setSelectedCategoryTab] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCart, setSelectedCart] = useState<any>(null);
  const [activeFilters, setActiveFilters] = useState<string[]>([]);
  const [mobileNavTab, setMobileNavTab] = useState<string>("delivery");
  const [vegOnly, setVegOnly] = useState(false);

  // ── Street Refinement Sheet ────────────────────────────────────────────────
  const [showStreetSheet, setShowStreetSheet] = useState(false);
  const [streetRefinementDone, setStreetRefinementDone] = useState(false);

  // ── Resume pending checkout ────────────────────────────────────────────────
  const [pendingCheckout, setPendingCheckout] = useState<any>(null);
  const [resumePaymentData, setResumePaymentData] = useState<any>(null);
  const [isReturningToCheckout, setIsReturningToCheckout] = useState(false);

  // ── Order Mode (All / Instant / Pre-order) ───────────────────────────────
  const [orderMode, setOrderMode] = useState<"all" | "instant" | "preorder">("all");

  const [isPincodeModalOpen, setIsPincodeModalOpen] = useState(false);
  const [isAddressVerificationOpen, setIsAddressVerificationOpen] = useState(false);
  const [verifiedAddressData, setVerifiedAddressData] = useState<{
    pincode: string;
    area: string;
    latitude: number;
    longitude: number;
    distance: number;
  } | null>(null);
  const { user, userToken, isLoading: profileLoading } = useAuth();
  const [entry,setEntry]=useState<string>();
  const [menuHint,setMenuHint]=useState<MenuHint & {chef:string}>();
  const [guestCheckout,setGuestCheckout]=useState(false);
  const login=useMenuLogin(menuHint?.destination??"");
  const checkoutHint=directChef && menuHint?.chef===directChef && !userToken && !guestCheckout ? menuHint : undefined;
  const waitingForProfile=!!directChef && !!userToken && profileLoading;
  const [pinBusy,setPinBusy]=useState(false);
  const [pinError,setPinError]=useState(false);
  const profilePin=directChef && user ? savedAddress(user)?.pincode : undefined;
  useEffect(()=>{
    if(directChef)void compareEntry(directChef,userToken,h=>setMenuHint({...h,chef:directChef})).then(result=>{if(result)setEntry(result);});
  },[directChef,userToken]);
  const {data:brand}=useQuery<Chef|null>({
    queryKey:["direct-public-kitchen",directChef],
    enabled:!!directChef && /^[a-zA-Z0-9_-]{1,128}$/.test(directChef),
    queryFn:async({signal})=>{
      const r=await fetch(getApiUrl("/api/chefs/"+encodeURIComponent(directChef!)),{signal,credentials:"omit"});
      if(!r.ok)return null;
      const kitchen=await r.json();
      return kitchen?.id===directChef ? kitchen : null;
    }
  });

  const { registerPush: registerCustomerPush } = usePushNotifications(user?.id || null, "customer");

  // Register push for "out for delivery" notifications once per login session
  useEffect(() => {
    if (!user?.id) return;
    if (localStorage.getItem("push_registered_customer")) return;
    const timer = setTimeout(async () => {
      try {
        await registerCustomerPush();
        localStorage.setItem("push_registered_customer", "1");
      } catch {}
    }, 5000);
    return () => clearTimeout(timer);
  }, [user?.id]);

  // 🎁 Extract pending referral bonus amount for display
  const pendingBonusAmount = user?.pendingBonus?.amount || 0;

  // 🎁 Extract earned referral bonuses for display (referrer rewards)
  const earnedBonusAmount = (user as any)?.earnedReferralBonuses || 0;

  const { carts, addToCart: cartAddToCart, canAddItem, clearCart, getTotalItems, setUserLocation, getAllCartsWithDelivery, updateChefStatus, fetchChefStatuses, userLatitude, userLongitude, updateQuantity, removeFromCart } = useCart();
  const queryClient = useQueryClient();

  // DELIVERY ZONE DETECTION (Zomato-style)
  const [deliveryZoneDetected, setDeliveryZoneDetected] = useState(false);
  const [userInDeliveryZone, setUserInDeliveryZone] = useState(false); // Default to false - REQUIRE location before showing categories
  const [isDetectingLocation, setIsDetectingLocation] = useState(true);
  const [showAddressModal, setShowAddressModal] = useState(false);
  const [detectedAddress, setDetectedAddress] = useState("");
  const [manualAddress, setManualAddress] = useState("");


  // Get delivery location from Context (syncs with CheckoutDialog)
  const { location: deliveryLocation } = useDeliveryLocation();
  const pin=deliveryLocation.pincode||"";
  const historyEnabled=!!(directChef && isCheckoutOpen && user?.id && userToken && pin &&
    !completeForPin(savedAddress(user),pin));
  const historyAddress=useQuery({
    queryKey:["menu-last-delivery",user?.id,userToken,pin],
    enabled:historyEnabled,retry:false,gcTime:0,
    queryFn:async({signal})=>{
      const response=await fetch(getApiUrl("/api/orders"),{headers:{Authorization:"Bearer "+userToken},
        signal:AbortSignal.any([signal,AbortSignal.timeout(6500)]),cache:"no-store"});
      return response.ok?previousMenuAddress(await response.json(),user!.id,pin):null;
    }
  });
  const loadingContact=waitingForProfile || (historyEnabled && historyAddress.isLoading);

  // Use WebSocket for real-time chef status and product availability updates
  const { chefStatuses, productAvailability, wsConnected } = useCustomerNotifications();

  // Sync WebSocket chef statuses to cart store
  useEffect(() => {
    Object.entries(chefStatuses).forEach(([chefId, isActive]) => {
      updateChefStatus(chefId, isActive);
    });
  }, [chefStatuses, updateChefStatus]);

  // Fetch initial chef statuses on mount
  useEffect(() => {
    fetchChefStatuses();
  }, [fetchChefStatuses]);

  // ── STEP 2: Fetch pending checkout on mount (for resume after QR cancel) ─────
  useEffect(() => {
    const token = localStorage.getItem("userToken");
    if (!token) return; // Only attempt for users with a token

    const fetchPendingCheckout = async () => {
      try {
        const res = await api.get("/api/pending-checkouts/latest");
        if (res.data) {
          console.log("[RESUME] Found pending checkout:", res.data.id);
          setPendingCheckout(res.data);
        }
      } catch {
        // 404 = no pending checkout, any error = silently ignore
        console.log("[RESUME] No pending checkout found");
      }
    };

    fetchPendingCheckout();
  }, []); // Run once on mount

  // ============================================
  // FIXED LOCATION DETECTION PRIORITY (CRITICAL FIX)
  // ============================================
  // Priority Order:
  // 1. FIRST: Use pincode from context if available (most reliable)
  // 2. SECOND: Use GPS only if no pincode (fallback)
  // 3. THIRD: Show pincode input (primary UX)
  // 
  // WHY: Pincode coordinates are more reliable for delivery zones
  // GPS can be ±500m off, causing "not delivering" false errors
  useEffect(() => {
    const detectLocationAndZone = async () => {
      try {
        setIsDetectingLocation(true);

        // FIRST: Check if address was already validated in checkout (from Context)
        if (deliveryLocation.isInZone && deliveryLocation.address) {
          if (directChef && deliveryLocation.latitude && deliveryLocation.longitude &&
              (userLatitude !== deliveryLocation.latitude || userLongitude !== deliveryLocation.longitude)) {
            setUserLocation(deliveryLocation.latitude, deliveryLocation.longitude);
          }
          setUserInDeliveryZone(true);
          setDeliveryZoneDetected(true);
          setIsDetectingLocation(false);
          return; // Use context location, no need for GPS
        }

        // SECOND: Check if pincode was entered (PRIORITY OVER GPS)
        if (deliveryLocation.pincode && deliveryLocation.latitude && deliveryLocation.longitude) {


          // Store pincode coordinates in localStorage for chef loading
          localStorage.setItem('userLatitude', deliveryLocation.latitude != null ? String(deliveryLocation.latitude) : '');
          localStorage.setItem('userLongitude', deliveryLocation.longitude != null ? String(deliveryLocation.longitude) : '');

          setUserLocation(deliveryLocation.latitude, deliveryLocation.longitude);
          setUserInDeliveryZone(true);
          setDeliveryZoneDetected(true);
          setIsDetectingLocation(false);

          return; // Pincode is authoritative - no need for GPS
        }

        // THIRD: Only if NO PINCODE, require manual input
        setDeliveryZoneDetected(true);
        setUserInDeliveryZone(false);
      } catch (error) {
        setDeliveryZoneDetected(true);
        setUserInDeliveryZone(false); // BLOCK categories on error
      } finally {
        setIsDetectingLocation(false);
      }
    };

    detectLocationAndZone();
  }, [setUserLocation, deliveryLocation, deliveryLocation.pincode, deliveryLocation.latitude, deliveryLocation.longitude]); // Added specific properties for Safari compatibility

  // ── Show Street Refinement Sheet after pincode validation ─────────────────
  useEffect(() => {
    if (directChef || !userInDeliveryZone || !deliveryLocation.pincode) return;

    try {
      const stored = getStoredStreetRefinement();
      if (stored && stored.pincode === deliveryLocation.pincode) {
        // Already refined or skipped for this pincode — don't show again
        setStreetRefinementDone(true);
        return;
      }
    } catch { /* ignore */ }

    // Delay slightly so the homepage renders first (chefs load behind the sheet)
    const t = setTimeout(() => setShowStreetSheet(true), 900);
    return () => clearTimeout(t);
  }, [userInDeliveryZone, deliveryLocation.pincode]);

  const handleStreetRefinementConfirm = (street: string) => {
    const area = (deliveryLocation as any).address || (deliveryLocation as any).areaName || "";
    saveStreetRefinement({
      pincode: deliveryLocation.pincode || "",
      area,
      street,
      skipped: false,
    });
    setShowStreetSheet(false);
    setStreetRefinementDone(true);
  };

  const handleStreetRefinementSkip = () => {
    const area = (deliveryLocation as any).address || (deliveryLocation as any).areaName || "";
    saveStreetRefinement({
      pincode: deliveryLocation.pincode || "",
      area,
      street: "",
      skipped: true,
    });
    setShowStreetSheet(false);
    setStreetRefinementDone(true);
  };

  const handleCategoryTabChange = (value: string) => {
    setSelectedCategoryTab(value);
    setIsChefListOpen(false);
    setIsCategoryMenuOpen(false);
    const productsSection = document.getElementById("products-section");
    if (productsSection) {
      productsSection.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  // ZOMATO-STYLE: Only load categories/chefs/products if location is detected!
  // Can be from GPS OR validated address from Context
  const shouldLoadMenu = userInDeliveryZone && deliveryZoneDetected;

  // Derive area name from delivery context for chef query fallback
  const contextLocation = deliveryLocation as any;
  const selectedArea = contextLocation?.areaName
    || (contextLocation?.address ? contextLocation.address.split(",")[0].trim() : null);

  const { data: categories = [], isLoading: categoriesLoading } = useQuery<Category[]>({
    queryKey: ["/api/categories"],
    enabled: shouldLoadMenu, // Only load if location confirmed
  });

  const { data: chefs = [], isLoading: chefsLoading } = useQuery<Chef[]>({
    // ✅ FIXED: Use pincode coordinates (if available) over GPS for chef loading
    // Pincode coords are more reliable for delivery zone validation
    // Fallback to GPS coordinates, then area-based filtering
    queryKey: userLatitude && userLongitude
      ? ["/api/chefs/by-location", userLatitude, userLongitude, deliveryLocation.pincode, "source:pincode-or-gps"]
      : (selectedArea ? ["/api/chefs/by-area", selectedArea, deliveryLocation.pincode] : ["/api/chefs"]),
    queryFn: async ({ signal }) => {
      // Primary: Distance-based filtering when we have coordinates
      // (These are pincode coords if pincode entered, GPS coords otherwise)
      if (userLatitude && userLongitude) {
        console.log(`🗺️ Loading chefs by distance from (${userLatitude}, ${userLongitude})`, {
          source: deliveryLocation.pincode ? "pincode (authoritative)" : "gps (fallback)",
          pincode: deliveryLocation.pincode || "none"
        });
        const res = await fetch(getApiUrl(`/api/chefs/by-location?latitude=${userLatitude}&longitude=${userLongitude}&maxDistance=15`), { signal });
        if (!res.ok) throw new Error("Failed to fetch chefs by location");
        const data = await res.json();
        console.log(`✅ Loaded ${data.length} nearby chefs using coordinates`);
        return data;
      }

      // Fallback: Area-based filtering if location not available
      if (selectedArea) {
        console.log(`📍 Loading chefs for delivery area: ${selectedArea}`);
        const res = await fetch(getApiUrl(`/api/chefs/by-area/${encodeURIComponent(selectedArea)}`), { signal });
        if (!res.ok) throw new Error("Failed to fetch chefs for area");
        const data = await res.json();
        console.log(`✅ Loaded ${data.length} chefs for ${selectedArea}`);
        return data;
      }

      // Last resort: all chefs (should rarely happen)
      console.log("⚠️ Loading all chefs (no location or area specified)");
      const res = await fetch(getApiUrl("/api/chefs"));
      if (!res.ok) throw new Error("Failed to fetch chefs");
      return res.json();
    },
    // Enable query when: location confirmed AND we have either location coordinates or selected area
    enabled: shouldLoadMenu && (!!userLatitude || !!selectedArea),
  });

  // 🔴 NEW: Filter chefs by pincode if pincode is set from context
  // This adds an extra layer of validation when user provides pincode
  const chefsFilteredByPincode = useMemo(() => {
    if (!deliveryLocation.pincode) {
      // No pincode filtering needed - return all chefs
      return chefs;
    }

    const userPincode = deliveryLocation.pincode;
    console.log(`[HOME] Filtering ${chefs.length} chefs for pincode: ${userPincode}`);

    const filtered = chefs.filter((chef: Chef) => {
      // If chef has servicePincodes defined, check if pincode matches
      const servicePincodes = (chef as any).servicePincodes as string[] | null | undefined;

      if (!servicePincodes || servicePincodes.length === 0) {
        // Chef has no pincode restrictions - serves all pincodes
        return true;
      }

      // Chef has pincode restrictions - only show if pincode matches
      // Robust matching: convert both to strings and trim
      const serves = servicePincodes.some((p: string | number) =>
        String(p).trim() === String(userPincode).trim()
      );

      if (!serves) {
        console.log(`[HOME] ❌ Chef ${(chef as any).name} doesn't serve pincode ${userPincode}`);
      }
      return serves;
    });

    console.log(`[HOME] ✅ After pincode filter: ${filtered.length}/${chefs.length} chefs`);
    return filtered;
  }, [chefs, deliveryLocation.pincode]);

  const { data: productCatalog, isLoading: productsLoading } = useQuery<Array<Product & { offer?: CatalogOffer; madeToOrder?: boolean; variants?: Array<{ isActive: boolean; isAvailable: boolean; stockQuantity: number }> }>>({
    queryKey: ["/api/products"],
    enabled: shouldLoadMenu, // Only load if location confirmed
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const products = useMemo(() => productCatalog ?? [], [productCatalog]);
  const refreshOffers = useCart(state => state.refreshOffers);
  useEffect(() => { if (productCatalog) refreshOffers(productCatalog); }, [productCatalog, refreshOffers]);
  const chefOffers = new Map<string, string>();
  for (const product of products) {
    if (!product.chefId || chefOffers.has(product.chefId) || !product.isAvailable || product.hasVariants) continue;
    const offer = currentCatalogOffer(product.offer);
    if (offer && offer.promotionalPrice < discountedUnitPricePaise(product.price, product.offerPercentage || 0) / 100) {
      chefOffers.set(product.chefId,
        `${product.name} · first ${offer.maxDiscountedQuantity} at ₹${offer.promotionalPrice} each`);
    }
  }


  const eligibleChefIds = new Set(chefsFilteredByPincode.filter(chef => chef.isActive !== false).map(chef => chef.id));
  const eligibleProducts = shouldLoadMenu ? products.filter(product => {
    if (!product.chefId || !eligibleChefIds.has(product.chefId)) return false;
    const live = productAvailability[product.id];
    if (!(live?.isAvailable ?? product.isAvailable)) return false;
    return product.hasVariants
      ? product.variants?.some(variant => variant.isActive && variant.isAvailable && (product.madeToOrder || variant.stockQuantity > 0))
      : product.madeToOrder || (live?.stock ?? product.stockQuantity) > 0;
  }) : [];
  const eligibleCategoryIds = new Set(eligibleProducts.map(product => product.categoryId));
  const visibleCategories = categories.filter(category => eligibleCategoryIds.has(category.id));
  const linkedKitchen = directChef ? chefsFilteredByPincode.find(c=>c.id===directChef) : undefined;
  const profile=linkedKitchen ?? brand;
  const linkedOpen = linkedKitchen && linkedKitchen.isActive !== false &&
    (chefStatuses[linkedKitchen.id] ?? (linkedKitchen as Chef & {isCurrentlyOpen?:boolean}).isCurrentlyOpen ?? true);
  const linkedProducts = linkedKitchen ? eligibleProducts.filter(p=>p.chefId===linkedKitchen.id) : [];
  const linkedCategories = directChef ? visibleCategories.filter(c=>linkedProducts.some(p=>p.categoryId===c.id)) : [];
  const linkedCount = directChef ? carts.filter(c=>c.chefId===directChef)
    .reduce((total,c)=>total+c.items.reduce((n,i)=>n+i.quantity,0),0) : 0;
  const chefMatchesCategory = (chef: { id: string }, categoryId: string) =>
    eligibleProducts.some(product => product.chefId === chef.id && product.categoryId === categoryId);

  useEffect(() => {
    setSelectedCategoryTab("all");
    setIsChefListOpen(false);
    setIsCategoryMenuOpen(false);
  }, [deliveryLocation.pincode, userLatitude, userLongitude]);

  const handleAddToCart = (product: Product, specialInstructions?: string) => {
    if (directChef && product.chefId !== directChef) return;
    const category = categories.find((c: Category) => c.id === product.categoryId);
    const categoryName = category?.name || "Unknown";

    // Get chef location if available
    const chef = product.chefId ? chefs.find((c: Chef) => c.id === product.chefId) : null;

    // 🔴 NEW: Validate chef serves user's pincode
    if (deliveryLocation.pincode && chef) {
      const servicePincodes = (chef as any).servicePincodes as string[] | null | undefined;

      // If chef has pincode restrictions, verify they serve user's pincode
      if (servicePincodes && servicePincodes.length > 0) {
        // Robust matching: convert both to strings and trim
        const serves = servicePincodes.some((p: string | number) =>
          String(p).trim() === String(deliveryLocation.pincode).trim()
        );

        if (!serves) {
          console.log(`[HOME-CART] ❌ Chef ${chef.name} doesn't serve pincode ${deliveryLocation.pincode}`);
          toast({
            title: "Not Available",
            description: `${chef.name} does not deliver to pincode ${deliveryLocation.pincode}`,
            variant: "destructive"
          });
          return; // Don't add to cart
        }
      }
    }

    // Calculate discounted price if offer exists
    const discountedPrice = discountedUnitPricePaise(product.price,product.offerPercentage||0)/100;

    // Get variant info if it exists (for multi-variant products)
    const variantId = (product as any).selectedVariantId;
    const variants = (product as any).variants as any[] | undefined;
    const selectedVariant = variantId && variants ? variants.find(v => v.id === variantId) : undefined;
    
    // 🆕 VALIDATION: If product has variants, a variant MUST be selected
    if ((product as any).hasVariants && (!variantId || !selectedVariant)) {
      toast({
        title: "Selection Required",
        description: `Please select a size for ${product.name}`,
        variant: "destructive"
      });
      return;
    }
    
    // Use variant price if available, otherwise use product price
    const finalPrice = selectedVariant ? discountedUnitPricePaise(selectedVariant.price,product.offerPercentage||0)/100 : discountedPrice;
    const variantName = selectedVariant?.name || selectedVariant?.displayName;

    const cartItem = {
      id: product.id,
      name: product.name,
      price: finalPrice,
      originalPrice: selectedVariant?.price ?? product.price,
      offerPercentage: product.offerPercentage || 0,
      offer: (product as Product & { offer?: CatalogOffer }).offer,
      image: product.image,
      chefId: product.chefId || undefined,
      chefName: selectedChefForMenu?.name || chef?.name || undefined,
      categoryId: product.categoryId,
      specialInstructions,
      effectiveMode: (product as any).effectiveMode,
      variantId: variantId,
      variantName: variantName,
    };

    // Allow creating multiple carts per category scoped by chef. Previously we
    // prompted to replace an existing cart — now we silently create a new
    // cart for this (category, chef) pair so users can maintain multiple carts.
    
    const checkResult = canAddItem(cartItem as any);
    if (!checkResult.canAdd) {
      toast({
        title: "Mode Conflict",
        description: checkResult.conflictReason,
        variant: "destructive"
      });
      return;
    }

    cartAddToCart(cartItem as any, categoryName, undefined, undefined,
      (chef as any)?.freeDeliveryThreshold ?? 0);

  };

  const totalItems = getTotalItems();

  // ✅ Called when checkout creates order successfully
  const handleCheckout = (categoryId: string, chefId?: string) => {
    if (directChef && chefId !== directChef) return;
    // ZOMATO-STYLE: Check if user is in delivery zone before allowing checkout
    if (!userInDeliveryZone && !userLatitude && !userLongitude) {
      toast({
        title: "Location Required",
        description: "Please enter your delivery address to proceed",
        variant: "destructive",
      });
      setShowAddressModal(true);
      return;
    }

    // Get the cart with precomputed delivery values
    const cartsWithDelivery = getAllCartsWithDelivery(deliveryLocation.pincode || undefined);
    const cart = cartsWithDelivery.find((c: any) => c.categoryId === categoryId && (chefId ? c.chefId === chefId : true));

    console.log("[CHECKOUT] Cart selected for checkout:", {
      categoryId,
      cart: cart ? {
        categoryId: cart.categoryId,
        chefId: cart.chefId,
        chefLatitude: cart.chefLatitude,
        chefLongitude: cart.chefLongitude,
        deliveryFee: cart.deliveryFee,
        distance: cart.distance,
      } : null,
    });

    if (cart) {
      setSelectedCart(cart);
      setCheckoutCategoryId(categoryId);
      setIsCartOpen(false);
      // Wait for sidebar animation before showing checkout
      setTimeout(() => {
        setIsCheckoutOpen(true);
      }, 250);
    }
  };


  // ✅ Called when checkout creates order successfully
  const handleShowPaymentQR = (paymentData: {
    orderData?: any;
    orderId?: string;
    amount: number;
    customerName: string;
    phone: string;
    email?: string;
    address: string;
    pendingCheckoutId?: string | null;
  }) => {
    setPaymentOrderDetails(paymentData);
    setIsCheckoutOpen(false);
    setIsReturningToCheckout(false); // ✅ Unhide banner logic if they returned to checkout and then paid
    setTimeout(() => {
      setIsPaymentQROpen(true);
    }, 100);
  };

  // ✅ Called after QR payment flow completes
  // Called when an order completes (from PaymentQRDialog). Use selectedCart
  // to clear the exact chef+category cart that was just placed.
  const handleOrderSuccess = () => {
    setIsPaymentQROpen(false);
    setPaymentOrderDetails(null);
    setIsReturningToCheckout(false); // ✅ Ensure banner can show up after successful payment
    
    // Clean up checkout storage so next order starts fresh
    // 🛡️ FIX: Intentionally NOT clearing checkoutFormData so that 
    // the user's name, phone number, and address are pre-filled next time!
    localStorage.removeItem("pendingReferralCode");

    if (selectedCart) {
      clearCart(selectedCart.categoryId, selectedCart.chefId);
      toast({
        title: "📋 Order Received",
        description: "Your order has been received. Waiting for admin confirmation...",
        className: "bg-green-600 text-white border-none shadow-xl",
      });
      // 🚀 Force the active order banner to fetch and show up instantly
      queryClient.invalidateQueries({ queryKey: ["active-order"] });
    }
  };

  // ── STEP 3: Resume cart + QR from saved pending checkout ─────────────────
  const handleResumeCart = async () => {
    if (!pendingCheckout) return;

    // Snapshot before clearing so the dialog still has data
    const snapshot = { ...pendingCheckout };

    // Restore cart using Zustand state directly (CategoryCart shape)
    if (snapshot.items?.length) {
      const restoredCart = {
        categoryId: snapshot.categoryId || "",
        categoryName: snapshot.categoryName || "",
        chefId: snapshot.chefId || "",
        chefName: snapshot.chefName || "",
        items: snapshot.items,
      };
      const existingCarts = useCart.getState().carts.filter(
        (c: any) => !(c.categoryId === restoredCart.categoryId && c.chefId === restoredCart.chefId)
      );
      useCart.setState({ carts: [...existingCarts, restoredCart] });
      setSelectedCart(restoredCart as any);
    }

    // Store snapshot so CheckoutDialog can auto-fill address and phone
    setResumePaymentData(snapshot);
    setIsCheckoutOpen(true);
    setPendingCheckout(null);

    // Delete from backend
    try {
      await api.delete(`/api/pending-checkouts/${snapshot.id}`);
    } catch (err) {
      console.error("[RESUME] Failed to delete pending checkout:", err);
    }
  };

  // ✅ Called when QR dialog is closed/canceled
  const handlePaymentQRClose = async (options?: { returnToCheckout?: boolean }) => {
    console.log("[PAYMENT] User closed QR payment", options);
    setIsPaymentQROpen(false);

    if (options?.returnToCheckout) {
      console.log("[PAYMENT] Returning to checkout");
      setIsReturningToCheckout(true);
      try {
        const res = await api.get("/api/pending-checkouts/latest");
        setResumePaymentData(directChef && res.data?.chefId !== directChef ? null : res.data || null);
        setIsCheckoutOpen(true);
      } catch (err) {
        setIsCheckoutOpen(true); // Fallback
      }
    } else {
      setPaymentOrderDetails(null);
      // Don't reopen checkout - user goes back to home page
      // Re-check for pending checkout (PaymentQRDialog saves one on cancel)
      const token = localStorage.getItem("userToken");
      if (token) {
        setTimeout(() => {
          api.get("/api/pending-checkouts/latest")
            .then((res: any) => { if (res.data) setPendingCheckout(res.data); })
            .catch(() => { });
        }, 500);
      }
    }
  };

  // ✅ Called when checkout dialog closes
  const handleCheckoutClose = () => {
    setGuestCheckout(false);
    setIsCheckoutOpen(false);
    setIsReturningToCheckout(false);
    setResumePaymentData(null); // Clear pending checkout data so next checkout is clean
    setCheckoutCategoryId("");
    setSelectedCart(null); // Reset selected cart
  };

  const handleCategoryClick = (categoryId: string) => {
    const category = categories.find((c: Category) => c.id === categoryId);
    if (category) {
      setSelectedCategoryTab(categoryId);
      setIsMenuOpen(false);
      setTimeout(() => {
        const productsSection = document.getElementById("products-section");
        if (productsSection) {
          productsSection.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }, 100);
    }
  };

  const handleChefClick = (chef: Chef) => {
    // chefStatuses (WebSocket) takes priority over isCurrentlyOpen (stale API data)
    const realtimeStatus = chefStatuses[chef.id];
    const isActive = realtimeStatus !== undefined
      ? realtimeStatus
      : ((chef as any).isCurrentlyOpen !== undefined ? (chef as any).isCurrentlyOpen : (chef.isActive !== false));
    const chefWithStatus = { ...chef, isActive, isCurrentlyOpen: isActive };
    setSelectedChefForMenu(chefWithStatus);
    setSelectedCategoryForMenu(selectedCategoryForChefList);
    setIsCategoryMenuOpen(true);
  };

  const handleBrowseCategory = (categoryId: string) => {
    const category = categories.find((c: Category) => c.id === categoryId);
    if (category) {
      setSelectedCategoryForChefList(category);
      setSelectedCategoryTab(categoryId);
      setIsChefListOpen(true);
    }
  };

  const handleWhatsAppSupport = () => {
    const message = "Hi! I need help with ordering from RotiHai.";
    const whatsappUrl = `https://wa.me/918169020290?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
  };

  const [showOffersOnly, setShowOffersOnly] = useState(false);

  // Compute chef data with best offers and menu info
  const chefsWithOffers = chefsFilteredByPincode.map((chef: Chef) => {
    const chefProducts = products.filter((p: Product) => p.chefId === chef.id);
    const bestOffer = chefProducts.reduce((max: number, p: Product) => Math.max(max, p.price-discountedUnitPricePaise(p.price,p.offerPercentage||0)/100), 0);
    const hasVegItems = chefProducts.some((p: Product) => p.isVeg);
    const hasNonVegItems = chefProducts.some((p: Product) => !p.isVeg);
    const isVegOnly = hasVegItems && !hasNonVegItems;
    const lowestPrice = chefProducts.length > 0 ? Math.min(...chefProducts.map((p: Product) => p.price)) : 0;

    // Sort products deterministically: by best offer first, then by lowest price
    const sortedProducts = [...chefProducts].sort((a: Product, b: Product) => {
      const aOffer = a.price-discountedUnitPricePaise(a.price,a.offerPercentage||0)/100;
      const bOffer = b.price-discountedUnitPricePaise(b.price,b.offerPercentage||0)/100;
      if (bOffer !== aOffer) return bOffer - aOffer;
      return a.price - b.price;
    });
    const highlightDish = sortedProducts.length > 0 ? sortedProducts[0].name : "";

    // Use the coverage distance returned by discovery.
    const computedDistance = chef.distanceFromUser ?? null;

    return {
      ...chef,
      bestOfferAmount: bestOffer,
      hasVegItems,
      isVegOnly,
      lowestPrice,
      highlightDish,
      productCount: chefProducts.length,
      computedDistance,
    };
  });

  // Filter chefs when a category is selected (Zomato-style)
  const filteredChefs = chefsWithOffers.filter((chef: any) => {
    // Filter by search query first - show chefs that have matching products
    if (searchQuery.trim()) {
      const searchLower = searchQuery.trim().toLowerCase();
      const chefProducts = products.filter((p: Product) => p.chefId === chef.id);
      const hasMatchingProduct = chefProducts.some((p: Product) =>
        p.name.toLowerCase().includes(searchLower) ||
        p.description.toLowerCase().includes(searchLower)
      );
      // Also match chef name
      const chefNameMatches = chef.name.toLowerCase().includes(searchLower);
      if (!hasMatchingProduct && !chefNameMatches) {
        return false;
      }
    }

    // Filter by selected category
    if (selectedCategoryTab !== "all" && !chefMatchesCategory(chef, selectedCategoryTab)) {
      return false;
    }

    // Apply veg only filter - only when products are loaded
    if (vegOnly && !productsLoading && !chef.hasVegItems) {
      return false;
    }

    // Filter by Order Mode
    if (orderMode !== "all") {
      const chefMode = chef.fulfillmentMode || "both";
      if (chefMode !== "both" && chefMode !== orderMode) {
        return false;
      }
    }

    // Apply offers filter - only filter out when products are loaded (avoid race condition)
    if ((activeFilters.includes("offers") || showOffersOnly) && !productsLoading && chef.bestOfferAmount === 0) {
      return false;
    }

    // Apply rating filter (4.0+)
    if (activeFilters.includes("rating")) {
      if (parseFloat(chef.rating) < 4.0) return false;
    }

    if (activeFilters.includes("near-fast") && (chef.distanceFromUser ?? 0) > 5) return false;

    // Apply "new to you" filter (high ratings 4.3+)
    if (activeFilters.includes("new")) {
      if (parseFloat(chef.rating) < 4.3) return false;
    }

    return true;
  }).sort((a: any, b: any) => {
    // ✅ SORTING: Distance-first after street refinement, then by displayOrder, then availability

    // 0. Sort nearest chefs first whenever we have coordinates (pincode or street-refined)
    if (userLatitude && userLongitude) {
      const distA = (a as any).distanceFromUser ?? (a as any).computedDistance ?? 999;
      const distB = (b as any).distanceFromUser ?? (b as any).computedDistance ?? 999;
      // Apply distance sort when both chefs have valid distance data and differ by >0.3 km
      if (distA !== 999 && distB !== 999 && Math.abs(distA - distB) > 0.3) {
        return distA - distB; // Nearest first
      }
    }

    // 1. Sort by category displayOrder (lower value = higher priority)
    const categoryA = categories.find((c: Category) => c.id === a.categoryId);
    const categoryB = categories.find((c: Category) => c.id === b.categoryId);
    const orderA = categoryA?.displayOrder ?? 999;
    const orderB = categoryB?.displayOrder ?? 999;

    if (orderA !== orderB) {
      return orderA - orderB;
    }

    // 2. Within same category, sort by availability (open chefs first)
    // chefStatuses (WebSocket) takes priority for real-time accuracy
    const isActiveA = chefStatuses[a.id] !== undefined
      ? chefStatuses[a.id]
      : ((a as any).isCurrentlyOpen !== undefined ? (a as any).isCurrentlyOpen : (a.isActive !== false));
    const isActiveB = chefStatuses[b.id] !== undefined
      ? chefStatuses[b.id]
      : ((b as any).isCurrentlyOpen !== undefined ? (b as any).isCurrentlyOpen : (b.isActive !== false));

    if (isActiveA !== isActiveB) {
      return isActiveA ? -1 : 1;
    }

    return 0;
  });

  // Filter products when showing "all" categories
  const filteredProducts = products.filter((product: Product, index: number) => {
    // 🔴 CRITICAL: Only show products from chefs available in selected area
    if (selectedArea && product.chefId) {
      const chefAvailable = chefs.find((c: Chef) => c.id === product.chefId);
      if (!chefAvailable) {
        console.log(`[FILTER] Excluding product ${product.name} - chef not in ${selectedArea}`);
        return false; // Chef not available in selected area
      }
    }

    const searchLower = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !searchLower ||
      product.name.toLowerCase().includes(searchLower) ||
      product.description.toLowerCase().includes(searchLower);

    // When searching, show all categories; otherwise filter by selected category
    const matchesCategory =
      searchLower || selectedCategoryTab === "all" || product.categoryId === selectedCategoryTab;

    // Apply rating filter (4.0+)
    if (activeFilters.includes("rating")) {
      if (parseFloat(product.rating) < 4.0) return false;
    }

    // Apply offers filter
    if (activeFilters.includes("offers") || showOffersOnly) {
      const hasOffer = discountedUnitPricePaise(product.price,product.offerPercentage||0)/100 < product.price;
      if (!hasOffer) return false;
    }

    if (activeFilters.includes("near-fast")) {
      const chef = product.chefId ? chefs.find((candidate: Chef) => candidate.id === product.chefId) : undefined;
      if ((chef?.distanceFromUser ?? 0) > 5) return false;
    }

    // Apply "new to you" filter (high ratings 4.3+)
    if (activeFilters.includes("new")) {
      if (parseFloat(product.rating) < 4.3) return false;
    }

    // Apply veg only filter
    if (vegOnly && !product.isVeg) {
      return false;
    }

    return matchesSearch && matchesCategory;
  });



  const { setDeliveryLocation } = useDeliveryLocation();

  const handlePincodeSubmitted = (pincode: string, latitude: number, longitude: number) => {
    if(directChef){
      setIsCategoryMenuOpen(false);
      setPinError(false);
    }
    console.log("[Home] Pincode submitted:", pincode, "Coordinates:", latitude, longitude);

    // Store pincode and coordinates in delivery location context
    setDeliveryLocation({
      pincode,
      latitude,
      longitude,
      source: "pincode",
      ...(directChef ? {areaName:"PIN "+pincode,address:null,isInZone:false,distance:null,validatedAt:new Date().toISOString()} : {})
    });

    // Store coordinates in localStorage for Hero component access
    localStorage.setItem('userLatitude', latitude.toString());
    localStorage.setItem('userLongitude', longitude.toString());
    localStorage.setItem('userPincode', pincode);

    // CRITICAL: Update global user location state to trigger chef query refresh
    setUserLocation(latitude, longitude);

    // Assume pincode is verified (address selector already validates it)
    // So we can allow browsing
    console.log("[HOME] ✅ Pincode verified with coordinates, allowing browsing");
    setUserInDeliveryZone(true);
    setDeliveryZoneDetected(true);

    // Close pincode modal
    setIsPincodeModalOpen(false);
  };

  useEffect(()=>{
    if(!directChef || !profilePin || !/^\d{6}$/.test(profilePin) || deliveryLocation.pincode || isPincodeModalOpen)return;
    const controller=new AbortController();
    setPinBusy(true);
    validateMenuPin(profilePin,controller.signal).then(data=>{
      if(controller.signal.aborted)return;
      if(data.success && Number.isFinite(data.latitude) && Number.isFinite(data.longitude))
        handlePincodeSubmitted(profilePin,data.latitude,data.longitude);
      else setPinError(true);
    }).catch(()=>{if(!controller.signal.aborted)setPinError(true);})
      .finally(()=>{if(!controller.signal.aborted)setPinBusy(false);});
    return ()=>{controller.abort();setPinBusy(false);};
  },[directChef,profilePin,deliveryLocation.pincode,isPincodeModalOpen,user?.id]);

  // Listen for chef status updates and show notifications
  useEffect(() => {
    // This effect will run when chefStatuses changes.
    // It's important to ensure we don't show toasts on initial load if chefStatuses is empty or already reflects the current state.
    // A more robust solution might involve comparing previous and current statuses, but for now, we rely on the toast logic within the WebSocket handler if it were still present.
    // Since we've removed the direct WebSocket handler, we need to ensure the `chefStatuses` from `useCustomerNotifications` are correctly processed.
    // The `updateChefStatus` call in the earlier useEffect handles syncing the status to the cart.
    // If we need to show toasts on status changes, we'd need to compare `chefStatuses` across renders or have a dedicated callback from `useCustomerNotifications`.
    // Without direct access to `useCustomerNotifications`'s internal logic for triggering toasts, this part is a placeholder for where such logic would reside if needed.

    // For now, assuming `useCustomerNotifications` or a subsequent effect handles the UI feedback.
    // The original code invalidated queries and showed toasts directly in the WebSocket handler.
    // If `useCustomerNotifications` provides a way to react to status *changes* (not just the current state), that's where toasts should be triggered.
    // Without direct access to `useCustomerNotifications`'s internal logic for triggering toasts, this part is a placeholder for where such logic would reside if needed.

    // To avoid spam on initial load, we might add checks like:
    // if (previousChefStatuses.current && !isEqual(previousChefStatuses.current, chefStatuses)) { ... show toasts ... }
    // However, for this edit, we are just removing the duplicate WebSocket.

  }, [chefStatuses]); // Depend on chefStatuses to re-run if statuses change

  const toggleFilter = (filterId: string) => {
    // Don't open subscription drawer for offers filter anymore
    setActiveFilters(prev =>
      prev.includes(filterId)
        ? prev.filter(f => f !== filterId)
        : [...prev, filterId]
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-background pb-16 md:pb-0">
      {!directChef && <Header
        cartItemCount={totalItems}
        onCartClick={() => setIsCartOpen(true)}
        onMenuClick={() => setIsMenuOpen(true)}
        onChefListClick={() => setIsChefListOpen(true)}
        onSubscriptionClick={() => setIsSubscriptionOpen(true)}
        onLoginClick={() => setIsLoginOpen(true)}
        onOffersClick={() => setShowOffersOnly(!showOffersOnly)}
        searchQuery={searchQuery}
        onSearchChange={(query: string) => {
          setSearchQuery(query);
          if (query.trim() && selectedCategoryTab !== "all") {
            setSelectedCategoryTab("all");
          }
        }}
      />}
      <main className="flex-1">
        {!directChef && !isSubscriptionOpen && (
          <ActiveOrderBanner
            isPaymentOpen={isPaymentQROpen}
            isCheckoutOpen={isCheckoutOpen}
            isReturningToCheckout={isReturningToCheckout}
          />
        )}

        {/* ── STEP 4: Resume pending order banner ────────────────────────── */}
        {pendingCheckout && (!directChef || pendingCheckout.chefId===directChef) && !isPaymentQROpen && !isCheckoutOpen && !isSubscriptionOpen && (
          <div className="fixed bottom-16 left-0 right-0 z-[55] px-4 pointer-events-none">

            <div className="max-w-2xl mx-auto pointer-events-auto">
              <div className="bg-amber-50 border border-amber-400 rounded-xl shadow-lg p-3 flex justify-between items-center gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-amber-900 truncate">
                    🛒 Resume your last order
                  </p>
                  <p className="text-xs text-amber-700 mt-0.5">
                    ₹{Number(pendingCheckout.total || 0).toLocaleString("en-IN")} &bull;{" "}
                    {pendingCheckout.items?.length ?? 0} item{pendingCheckout.items?.length !== 1 ? "s" : ""}
                  </p>
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs border-amber-400 text-amber-800 hover:bg-amber-100"
                    onClick={() => setPendingCheckout(null)}
                  >
                    Dismiss
                  </Button>
                  <Button
                    size="sm"
                    className="h-8 text-xs bg-amber-500 hover:bg-amber-600 text-white"
                    onClick={handleResumeCart}
                  >
                    Resume
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
        {!directChef && <Hero />}
        <InstallPrompt blocked={!!directChef || !streetRefinementDone || Boolean(pendingCheckout) || isReturningToCheckout || isCheckoutOpen ||
          isPaymentQROpen || isLoginOpen || isPincodeModalOpen || showAddressModal || showStreetSheet ||
          isAddressVerificationOpen || isDetectingLocation || isSubscriptionOpen || isCartOpen ||
          isMenuOpen || isChefListOpen || isCategoryMenuOpen} />


        {/* Street Refinement Bottom Sheet — appears once after pincode validation */}
        <StreetRefinementSheet
          isOpen={showStreetSheet}
          areaName={(deliveryLocation as any).address || (deliveryLocation as any).areaName || ""}
          pincode={deliveryLocation.pincode || ""}
          onConfirm={handleStreetRefinementConfirm}
          onSkip={handleStreetRefinementSkip}
        />

        {directChef ? <section className="max-w-xl mx-auto p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">Powered by <strong className="text-primary">RotiHai</strong></span>
            <Button variant="outline" onClick={()=>setIsPincodeModalOpen(true)}>
              {deliveryLocation.pincode ? "Deliver to "+deliveryLocation.pincode+" · Change" : "Enter delivery PIN"}
            </Button>
          </div>
          {profile && <div className="flex items-center gap-3">
            <Avatar className="h-16 w-16">
              {hasImage(profile.image) && <AvatarImage className="object-cover" alt="" src={getImageUrl(profile.image)}/>}
              <AvatarFallback>{profile.name.trim().slice(0,2).toUpperCase()}</AvatarFallback>
            </Avatar>
            <h1 className="min-w-0 font-bold text-xl break-words">{profile.name}</h1>
          </div>}
          {entry==="different" && <p role="status">This browser is signed in to a different account. Check the account before ordering. No account was switched.</p>}
          {entry==="unavailable" && <p role="status">This WhatsApp link has expired or is unavailable. You can still use the public menu.</p>}
          {!isCheckoutOpen && !userToken && menuHint?.chef===directChef && menuHint && <div className="rounded-xl border p-3 space-y-2">
            <strong>Use WhatsApp number ending in {menuHint.suffix}</strong>
            <p className="text-sm">Verify once to fill your mobile number and load your saved delivery address.</p>
            <MenuLogin login={login} other={()=>setIsLoginOpen(true)}/>
          </div>}
          {profilePin && deliveryLocation.pincode && profilePin!==deliveryLocation.pincode &&
            <Button variant="outline" disabled={pinBusy} onClick={async()=>{
              setPinBusy(true);
              try{
                const data=await validateMenuPin(profilePin,new AbortController().signal);
                if(!data.success || !Number.isFinite(data.latitude)||!Number.isFinite(data.longitude))throw Error();
                handlePincodeSubmitted(profilePin,data.latitude,data.longitude);
              }catch{setIsPincodeModalOpen(true);}finally{setPinBusy(false);}
            }}>Use saved address · {profilePin}</Button>}
          {pinError && !deliveryLocation.pincode && <p role="alert">Please check your delivery PIN or enter another one.</p>}
          {pinBusy || isDetectingLocation ? <p>Checking delivery…</p> :
            !shouldLoadMenu ? <p>Enter your delivery PIN to check availability and see this kitchen’s menu.</p> :
            chefsLoading || categoriesLoading || productsLoading ? <p>Loading menu…</p> :
            !linkedKitchen ? <p>This kitchen is unavailable here. Check your delivery PIN or reopen the link from WhatsApp.</p> :
            <>
              {!linkedOpen ? <p>This kitchen is closed. Please try again later.</p> :
                !linkedCategories.length ? <p>No items available right now.</p> :
                linkedCategories.map(category => <Button key={category.id} variant="outline"
                  className="w-full h-auto flex justify-between p-4" onClick={()=>{
                    setSelectedChefForMenu(linkedKitchen);
                    setSelectedCategoryForMenu(category);
                    setIsCategoryMenuOpen(true);
                  }}>{category.name} <span>View items →</span></Button>)}
            </>}
          {!!linkedCount && <Button className="w-full" onClick={()=>setIsCartOpen(true)}>View cart · {linkedCount}</Button>}
          {!user && menuHint?.chef!==directChef && <Button variant="ghost" onClick={()=>setIsLoginOpen(true)}>Sign in for saved addresses</Button>}
        </section> : <>
        {/* ── Subscription Promo Card — always visible, opens existing SubscriptionDrawer ── */}
        <section
          className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-8 pt-4 pb-1"
          data-testid="section-subscription-promo"
        >
          <div
            className="relative overflow-hidden rounded-2xl cursor-pointer group"
            onClick={() => setIsSubscriptionOpen(true)}
            role="button"
            aria-label="Explore meal plans"
            data-testid="button-subscription-promo"
          >
            {/* Background gradient */}
            <div className="absolute inset-0 bg-gradient-to-r from-orange-600 via-amber-500 to-yellow-500" />

            {/* Decorative food emojis */}
            <div className="absolute inset-0 overflow-hidden pointer-events-none select-none" aria-hidden="true">
              <span className="absolute top-2 left-3 text-5xl opacity-20">🫓</span>
              <span className="absolute bottom-1 right-10 text-4xl opacity-20">🍛</span>
              <span className="absolute top-1/2 right-3 -translate-y-1/2 text-3xl opacity-20">🥘</span>
            </div>

            {/* Content */}
            <div className="relative z-10 px-4 py-4 sm:px-6 sm:py-5 flex items-center justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <CalendarClock className="h-4 w-4 sm:h-5 sm:w-5 text-white flex-shrink-0" />
                  <span className="text-[11px] sm:text-xs font-semibold text-white/80 uppercase tracking-wide">
                    Meal Plans
                  </span>
                </div>
                <h3 className="text-base sm:text-xl font-bold text-white leading-tight">
                  Your Daily Meals, Sorted!
                </h3>
                <p className="text-xs sm:text-sm text-white/85 mt-0.5">
                  Weekly &amp; monthly homemade meal plans — save more, eat better.
                </p>
              </div>

              <div className="flex-shrink-0">
                <span className="inline-flex items-center gap-1.5 bg-white text-orange-600 font-semibold text-xs sm:text-sm px-3 py-2 rounded-full shadow group-hover:bg-orange-50 transition-colors whitespace-nowrap">
                  Explore Plans
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 🎁 Referral Bonus Banner */}
        <ReferralBonusBanner />

        {/* 🫓 Fresh Rotis Near You – header + browse button only */}
        {(() => {
          const gkCategory = categories.find(c =>
            c.name.toLowerCase().includes("ghar")
          );
          if (!gkCategory) return null;

          return (
            <section className="mt-5 max-w-7xl mx-auto px-4" data-testid="section-fresh-rotis">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
                    🫓 Fresh Rotis Near You
                  </h2>

                </div>
                <button
                  onClick={() => handleBrowseCategory(gkCategory.id)}
                  className="text-xs sm:text-sm text-primary font-medium flex items-center gap-1 hover:underline flex-shrink-0"
                  data-testid="button-browse-all-rotis"
                >
                  Browse All Rotis
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </section>
          );
        })()}

        {/* ── Order Mode Selector ─────────────────────────────────────── */}
        <section className="bg-background pt-4 px-4 pb-2 border-b">
          <div className="max-w-7xl mx-auto flex gap-2">
            <Button
              variant={orderMode === "all" ? "default" : "outline"}
              size="sm"
              onClick={() => setOrderMode("all")}
              className="rounded-full"
              data-testid="mode-selector-all"
            >
              All
            </Button>
            <Button
              variant={orderMode === "instant" ? "default" : "outline"}
              size="sm"
              onClick={() => setOrderMode("instant")}
              className="rounded-full"
              data-testid="mode-selector-instant"
            >
              ⚡ Instant
            </Button>
            <Button
              variant={orderMode === "preorder" ? "default" : "outline"}
              size="sm"
              onClick={() => setOrderMode("preorder")}
              className="rounded-full"
              data-testid="mode-selector-preorder"
            >
              🕐 Pre-order
            </Button>
          </div>
        </section>

        {/* Zomato-style Category Tabs - Circular Icons */}
        <section className="bg-background py-4 border-b">
          <div className="max-w-7xl mx-auto px-3">
            <div className="flex gap-4 overflow-x-auto scrollbar-hide pb-2 -mx-3 px-3">
              {/* All Category - with nice image */}
              <button
                onClick={() => handleCategoryTabChange("all")}
                className={`flex flex-col items-center gap-2 min-w-[80px] sm:min-w-[88px] group transition-all justify-start pt-1 active:scale-95 ${selectedCategoryTab === "all" ? "scale-105" : "hover:scale-110"
                  }`}
                data-testid="button-category-all"
              >
                <div className={`relative w-20 h-20 sm:w-24 sm:h-24 md:w-28 md:h-28 rounded-full overflow-hidden transition-all flex-shrink-0 group-hover:shadow-2xl active:shadow-lg active:scale-95 ${selectedCategoryTab === "all" 
                  ? "ring-2 ring-primary ring-offset-2 shadow-[0_10px_30px_rgba(0,0,0,0.3)] scale-105" 
                  : "shadow-md group-hover:shadow-xl"
                  }`}>
                  <div className="w-full h-full bg-gradient-to-br from-amber-300 via-amber-400 to-amber-500 flex items-center justify-center text-2xl sm:text-3xl">
                    🍽️
                  </div>
                </div>
                <span className={`text-xs font-bold text-center whitespace-nowrap transition-all duration-300 ${selectedCategoryTab === "all" ? "text-primary" : "bg-gradient-to-r from-amber-600 to-amber-700 bg-clip-text text-transparent"
                  }`}>All</span>
              </button>

              {/* Dynamic Categories */}
              {categoriesLoading ? (
                [...Array(3)].map((_: unknown, i: number) => (
                  <div key={i} className="flex flex-col items-center gap-2 min-w-[80px] sm:min-w-[88px]">
                    <div className="w-20 h-20 sm:w-24 sm:h-24 md:w-28 md:h-28 rounded-full bg-muted animate-pulse" />
                    <div className="w-12 h-3 bg-muted rounded animate-pulse" />
                  </div>
                ))
              ) : (
                visibleCategories.map((category: Category) => (
                  <button
                    key={category.id}
                    onClick={() => handleBrowseCategory(category.id)}
                    className={`flex flex-col items-center gap-2 min-w-[80px] sm:min-w-[88px] md:min-w-[96px] group transition-all active:scale-95 ${selectedCategoryTab === category.id ? "scale-105" : "hover:scale-110"}`}
                    data-testid={`button-category-${category.id}`}
                  >
                    <div className={`relative w-20 h-20 sm:w-24 sm:h-24 md:w-28 md:h-28 rounded-full overflow-hidden transition-all flex-shrink-0 group-hover:shadow-2xl active:shadow-lg active:scale-95 ${selectedCategoryTab === category.id 
                      ? "ring-2 ring-primary ring-offset-2 shadow-[0_10px_30px_rgba(0,0,0,0.3)] scale-105" 
                      : "shadow-md group-hover:shadow-xl"
                      }`}>
                      {hasImage(category.image) ? (
                        <img
                          src={getImageUrl(category.image)}
                          alt={category.name}
                          className="w-full h-full object-cover object-center"
                          loading="lazy"
                          onError={handleImageError}
                          data-hide-on-error="true"
                        />
                      ) : (
                        <div className="w-full h-full bg-muted flex items-center justify-center text-primary">
                          <span className="text-xl">🍽️</span>
                        </div>
                      )}
                    </div>
                    <span className={`text-xs font-bold text-center leading-tight line-clamp-2 max-w-[88px] sm:max-w-[96px] md:max-w-[112px] transition-all duration-300 ${selectedCategoryTab === category.id ? "text-primary" : "bg-gradient-to-r from-amber-600 to-amber-700 bg-clip-text text-transparent"
                      }`}>{category.name}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </section>

        {/* Filter Pills */}
        <section className="sticky top-14 sm:top-16 z-40 bg-background/95 backdrop-blur-md border-b shadow-sm">
          <div className="max-w-7xl mx-auto px-3 py-2">
            <div className="flex gap-2 overflow-x-auto scrollbar-hide">
              {filterOptions.map(filter => {
                const Icon = filter.icon;
                const isActive = activeFilters.includes(filter.id);
                return (
                  <button
                    key={filter.id}
                    onClick={() => toggleFilter(filter.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-sm font-medium whitespace-nowrap transition-all ${isActive
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background border-border hover:border-primary/50"
                      }`}
                    data-testid={`button-filter-${filter.id}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {filter.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <PromotionalBannersSection
          onSubscriptionClick={() => setIsSubscriptionOpen(true)}
          onCategoryClick={(categoryId) => {
            setSelectedCategoryTab(categoryId);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />

        {/* Refer & Earn Banner - 3-tier business logic */}
        {(() => {
          const userToken = localStorage.getItem("userToken");
          const isLoggedIn = !!user && !!userToken;

          // Guest: teaser with info toast
          if (!isLoggedIn) {
            return (
              <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-8 py-2">
                <div
                  className="bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3 sm:p-4 flex items-center gap-3 cursor-pointer hover:shadow-md transition-shadow"
                  onClick={() => {
                    toast({
                      title: "🎁 Refer & Earn",
                      description: "Place your first order to unlock referral rewards! You'll earn ₹50 for every friend you invite.",
                    });
                  }}
                >
                  <div className="text-2xl sm:text-3xl flex-shrink-0">🎁</div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-bold text-sm text-amber-900 dark:text-amber-100">
                      Refer & Earn ₹50!
                    </h3>
                    <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                      Start sharing and earning rewards after your first order
                    </p>
                  </div>
                  <div className="flex-shrink-0 text-amber-600 dark:text-amber-400">
                    <Gift className="h-5 w-5" />
                  </div>
                </div>
              </div>
            );
          }

          // Logged in: check order count to decide full vs teaser
          return (
            <>
              {/* 🎁 Show Pending Referral Bonus Badge if user has one - EARNED FROM REFERRAL CODE  */}
              {pendingBonusAmount > 0 && (
                <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-8 py-2">
                  <div className="bg-gradient-to-r from-green-50 to-emerald-50 dark:from-green-950/30 dark:to-emerald-950/30 border border-green-200 dark:border-green-800 rounded-xl p-3 sm:p-4 flex items-center gap-3">
                    <div className="text-2xl sm:text-3xl flex-shrink-0">💚</div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-bold text-sm text-green-900 dark:text-green-100">
                        Referral Bonus Earned!
                      </h3>
                      <p className="text-xs text-green-700 dark:text-green-300 mt-0.5">
                        ₹<span className="font-bold text-base">{pendingBonusAmount}</span> waiting • Use at checkout or check <span className="font-semibold">Profile</span> for details
                      </p>
                    </div>
                    <div className="flex-shrink-0">
                      <Gift className="h-5 w-5 text-green-600 dark:text-green-400" />
                    </div>
                  </div>
                </div>
              )}

              {/* 🎁 Show Referrer Bonus Badge if they earned bonuses - EARNED FROM REFERRING OTHERS */}
              {earnedBonusAmount > 0 && (
                <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-8 py-2">
                  <div className="bg-gradient-to-r from-yellow-50 to-amber-50 dark:from-yellow-950/30 dark:to-amber-950/30 border border-yellow-200 dark:border-yellow-800 rounded-xl p-3 sm:p-4 flex items-center gap-3">
                    <div className="text-2xl sm:text-3xl flex-shrink-0">⭐</div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-bold text-sm text-yellow-900 dark:text-yellow-100">
                        Friends Ordered! Bonus Added!
                      </h3>
                      <p className="text-xs text-yellow-700 dark:text-yellow-300 mt-0.5">
                        ₹<span className="font-bold text-base">{earnedBonusAmount}</span> added to wallet • Your referrals are rewarding you!
                      </p>
                    </div>
                    <div className="flex-shrink-0">
                      <Gift className="h-5 w-5 text-yellow-600 dark:text-yellow-400" />
                    </div>
                  </div>
                </div>
              )}

              <ReferEarnBanner user={user} />
            </>
          );
        })()}



        {/* Main Content Section */}
        <section className="max-w-7xl mx-auto px-3 py-4" id="products-section">
          {selectedCategoryTab === "all" ? (
            <>
              {/* Section Header */}
              <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                <div>
                  <h2 className="text-lg sm:text-xl font-bold flex items-center gap-2">
                    <TrendingUp className="h-5 w-5 text-primary" />
                    Recommended For You
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                    Top-rated restaurants and home chefs near you
                  </p>
                </div>
                {/* Filters for Search */}
                <div className="flex items-center gap-4 px-4">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="veg-filter"
                      checked={vegOnly}
                      onChange={(e) => setVegOnly(e.target.checked)}
                      className="w-4 h-4 text-green-600 rounded focus:ring-green-500"
                      data-testid="checkbox-veg-only"
                    />
                    <label htmlFor="veg-filter" className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      Veg Only
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="offers-filter"
                      checked={showOffersOnly}
                      onChange={(e) => setShowOffersOnly(e.target.checked)}
                      className="w-4 h-4 text-orange-600 rounded focus:ring-orange-500"
                      data-testid="checkbox-offers-only"
                    />
                    <label htmlFor="offers-filter" className="text-sm font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1">
                      <Percent className="h-3 w-3" /> Offers Only
                    </label>
                  </div>
                </div>
              </div>

              {/* Partners/Restaurants Grid - Zomato Style Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {chefsLoading ? (
                  [...Array(6)].map((_: unknown, i: number) => (
                    <Card key={i} className="overflow-hidden animate-pulse">
                      <div className="h-40 bg-muted" />
                      <div className="p-4 space-y-2">
                        <div className="h-5 bg-muted rounded w-3/4" />
                        <div className="h-3 bg-muted rounded w-1/2" />
                      </div>
                    </Card>
                  ))
                ) : filteredChefs.length === 0 ? (
                  <div className="col-span-full text-center py-12">
                    <ChefHat className="h-12 w-12 mx-auto text-muted-foreground mb-3" />
                    <p className="text-muted-foreground">
                      {searchQuery ? `No restaurants found matching "${searchQuery}"` : "No restaurants match your filters"}
                    </p>
                    <Button
                      variant="outline"
                      className="mt-4"
                      onClick={() => {
                        setVegOnly(false);
                        setShowOffersOnly(false);
                        setActiveFilters([]);
                      }}
                      data-testid="button-clear-filters"
                    >
                      Clear All Filters
                    </Button>
                  </div>
                ) : (
                  filteredChefs.map((chef: any, chefIdx: number) => {
                    // isChefInactive — TRUE only when admin has fully disabled the chef (isActive=false)
                    // Controls: grey-out styling, menu block, "Unavailable" overlay
                    const isChefInactive = chef.isActive === false;

                    // isChefOpen — computed open/closed state (schedule + manual override)
                    // Controls: "Closed" badge display, sorting, nearest badge
                    // chefStatuses (WebSocket) takes priority — it updates instantly without waiting
                    // for React Query refetch. Falls back to chef.isCurrentlyOpen from API data.
                    const realtimeStatus = chefStatuses[chef.id];
                    const isChefOpen = realtimeStatus !== undefined
                      ? realtimeStatus
                      : (chef.isCurrentlyOpen !== undefined ? chef.isCurrentlyOpen : true);

                    // Reuse pre-computed distance from chefsWithOffers map — no re-computation
                    const distance: number | null = (chef as any).computedDistance ?? null;
                    // Show "Nearest to you" badge only on the first open (not inactive) chef when we have coordinates
                    const isNearestChef = chefIdx === 0 && !!userLatitude && !!userLongitude && distance !== null && !isChefInactive;

                    return (
                      <Card
                        key={chef.id}
                        className={`overflow-hidden transition-all ${isChefInactive
                          ? "opacity-60 cursor-not-allowed"
                          : "cursor-pointer hover:shadow-lg"
                          }`}
                        onClick={() => {
                          if (isChefInactive) {
                            toast({
                              title: "Currently Unavailable",
                              description: `${chef.name} is not available right now`,
                              variant: "destructive",
                            });
                            return;
                          }
                          const category = categories.find(c => c.id === chef.categoryId);
                          setSelectedChefForMenu({ ...chef, isActive: chef.isActive, isCurrentlyOpen: isChefOpen });
                          setSelectedCategoryForMenu(category || null);
                          setIsCategoryMenuOpen(true);
                        }}
                        data-testid={`card-partner-${chef.id}`}
                      >
                        <div className="relative h-36 sm:h-44 overflow-hidden">
                          {hasImage(chef.image) ? (
                            <img
                              src={getImageUrl(chef.image)}
                              alt={chef.name}
                              className={`w-full h-full object-cover transition-transform duration-300 ${isChefInactive ? "grayscale" : "group-hover:scale-105"
                                }`}
                              onError={handleImageError}
                              data-hide-on-error="true"
                            />
                          ) : (
                            <div className="w-full h-full bg-muted flex items-center justify-center text-muted-foreground">
                              <span className="text-3xl">🍽️</span>
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />

                          {/* Offer Badge - only show if there's a real offer */}
                          {chef.bestOfferAmount > 0 && (
                            <div className="absolute top-2 left-2 bg-blue-600 text-white text-xs font-bold px-2 py-1 rounded">
                              ₹{chef.bestOfferAmount} OFF
                            </div>
                          )}

                          {/* Veg indicator */}
                          {chef.isVegOnly && (
                            <div className="absolute top-2 right-2">
                              <div className="w-5 h-5 border-2 border-green-600 bg-white rounded-sm flex items-center justify-center">
                                <div className="w-2.5 h-2.5 rounded-full bg-green-600" />
                              </div>
                            </div>
                          )}

                          {/* Rating and delivery info */}
                          <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Badge className="bg-green-600 text-white border-0 text-xs">
                                <Star className="h-3 w-3 fill-current mr-0.5" />
                                {parseFloat(chef.rating).toFixed(1)}
                              </Badge>
                              <span className="text-white text-xs">
                                ({chef.reviewCount} reviews)
                              </span>
                            </div>
                            {(chef.distanceFromUser !== undefined || distance !== null) && (
                              <span className="text-white text-xs bg-black/60 px-2 py-1 rounded">
                                {(chef.distanceFromUser !== undefined
                                  ? chef.distanceFromUser
                                  : distance) || 0
                                } km
                              </span>
                            )}
                          </div>

                          {/* Truly inactive overlay — only for disabled chefs */}
                          {isChefInactive && (
                            <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                              <Badge variant="destructive" className="text-sm">
                                Currently Unavailable
                              </Badge>
                            </div>
                          )}

                          {/* Closed badge — active but not currently open */}
                          {!isChefInactive && !isChefOpen && (
                            <div className="absolute top-2 left-2">
                              <Badge variant="destructive" className="text-xs">
                                Closed
                              </Badge>
                            </div>
                          )}
                        </div>
                        <div className="p-3">
                          {/* Subtle nearest-chef recommendation badge */}
                          {isNearestChef && (
                            <div className="flex items-center gap-1 mb-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400" data-testid={`badge-nearest-chef-${chef.id}`}>
                              <Zap className="h-3 w-3" />
                              Nearest to you
                            </div>
                          )}
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-bold text-base line-clamp-1" data-testid={`text-partner-name-${chef.id}`}>
                              {chef.name}
                            </h3>
                            {(chef as any).isVerified && (
                              <Badge variant="secondary" className="gap-1 text-[10px] px-1.5 py-0 bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300 border-0">
                                <BadgeCheck className="h-3 w-3" />
                                Verified by Roti Hai
                              </Badge>
                            )}
                          </div>
                          <ProductOfferRibbon label={chefOffers.get(chef.id)} />
                          <p className="text-sm text-muted-foreground line-clamp-1 mt-0.5">
                            {chef.description}
                          </p>
                          <div className="flex items-center justify-between mt-2 gap-2">
                            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              <Clock className="h-3.5 w-3.5" />
                              <span>30-40 mins</span>
                            </div>
                            {chef.lowestPrice > 0 && (
                              <span className="text-xs text-muted-foreground">
                                From ₹{chef.lowestPrice}
                              </span>
                            )}
                          </div>
                          {!isChefInactive && !isChefOpen && chef.nextOpeningTime && (
                            <p className="text-xs text-orange-600 dark:text-orange-400 mt-1.5 font-medium">
                              ⏰ Opens at {formatTime12Hour(chef.nextOpeningTime)}
                            </p>
                          )}
                          {chef.highlightDish && isChefOpen && (
                            <p className="text-xs text-primary mt-1.5 font-medium line-clamp-1">
                              Try: {chef.highlightDish}
                            </p>
                          )}
                        </div>
                      </Card>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            <>
              {/* Category View - Chefs/Restaurants */}
              <div className="mb-6">
                <h2 className="text-xl sm:text-2xl font-bold mb-2 flex items-center gap-2">
                  <ChefHat className="h-6 w-6 text-primary" />
                  {categories.find(c => c.id === selectedCategoryTab)?.name || "Restaurants"}
                </h2>
                <p className="text-sm text-muted-foreground">
                  Select a restaurant to view their menu
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {chefsLoading ? (
                  [...Array(6)].map((_: unknown, i: number) => (
                    <Card key={i} className="overflow-hidden animate-pulse">
                      <div className="h-40 bg-muted" />
                      <div className="p-4 space-y-2">
                        <div className="h-5 bg-muted rounded w-3/4" />
                        <div className="h-3 bg-muted rounded w-1/2" />
                      </div>
                    </Card>
                  ))
                ) : (
                  filteredChefs
                    .map((chef: any, chefIdx: number) => {
                      let distance: number | null = null;
                      let deliveryFee: number | null = null;

                      // isChefInactive — TRUE only when admin has fully disabled the chef (isActive=false)
                      // Controls: grey-out styling, menu block, "Unavailable" overlay
                      const isChefInactive = chef.isActive === false;

                      // isChefOpen — computed open/closed state (schedule + manual override)
                      // Controls: "Closed" badge, opening time hint, add-to-cart gate inside menu
                      // chefStatuses (WebSocket) takes priority — updates instantly without waiting
                      // for React Query refetch. Falls back to chef.isCurrentlyOpen from API data.
                      const realtimeStatus = chefStatuses[chef.id];
                      const isChefOpen = realtimeStatus !== undefined
                        ? realtimeStatus
                        : (chef.isCurrentlyOpen !== undefined ? chef.isCurrentlyOpen : true);

                      if (typeof chef.distanceFromUser === "number") {
                        distance = getRoadAdjustedDistance(chef.distanceFromUser);
                        deliveryFee = Math.ceil(distance * 5);
                      } else {
                        deliveryFee = 20;
                      }

                      // Nearest badge: first non-inactive chef in the sorted list when coordinates exist
                      const isNearestChef = chefIdx === 0 && !!userLatitude && !!userLongitude && distance !== null && !isChefInactive;

                      return (
                        <Card
                          key={chef.id}
                          className={`overflow-hidden transition-all ${isChefInactive
                            ? "opacity-60 cursor-not-allowed"
                            : "cursor-pointer hover:shadow-lg"
                            }`}
                          onClick={() => {
                            if (isChefInactive) {
                              toast({
                                title: "Currently Unavailable",
                                description: `${chef.name} is not available right now`,
                                variant: "destructive",
                              });
                              return;
                            }
                            const category = categories.find(c => c.id === selectedCategoryTab);
                            setSelectedChefForMenu({ ...chef, isActive: chef.isActive, isCurrentlyOpen: isChefOpen });
                            setSelectedCategoryForMenu(category || null);
                            setIsCategoryMenuOpen(true);
                          }}
                          data-testid={`card-chef-${chef.id}`}
                        >
                          <div className="relative h-36 sm:h-44 overflow-hidden">
                          {hasImage(chef.image) ? (
                            <img
                              src={getImageUrl(chef.image)}
                              alt={chef.name}
                              onError={handleImageError}
                              data-hide-on-error="true"
                              className={`w-full h-full object-cover transition-transform duration-300 ${isChefInactive ? "grayscale" : "group-hover:scale-105"
                                }`}
                            />
                          ) : (
                            <div className="w-full h-full bg-muted flex items-center justify-center text-muted-foreground">
                              <span className="text-3xl">🍽️</span>
                            </div>
                          )}

                            {distance !== null && !isChefInactive && (
                              <div className="absolute top-3 right-3 bg-white/95 backdrop-blur-sm px-2 py-1 rounded-full text-xs font-medium">
                                ~{distance.toFixed(1)} km
                              </div>
                            )}
                          </div>

                          <div className="p-3 sm:p-4">
                            {/* Subtle nearest-chef recommendation badge */}
                            {isNearestChef && (
                              <div className="flex items-center gap-1 mb-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400" data-testid={`badge-nearest-chef-cat-${chef.id}`}>
                                <Zap className="h-3 w-3" />
                                Nearest to you
                              </div>
                            )}
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h3 className={`font-bold text-base sm:text-lg truncate ${isChefInactive ? "text-muted-foreground" : ""}`}>
                                    {chef.name}
                                  </h3>
                                  {(chef as any).isVerified && (
                                    <Badge variant="secondary" className="gap-1 text-[10px] px-1.5 py-0 bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300 border-0">
                                      <BadgeCheck className="h-3 w-3" />
                                      Verified by Roti Hai
                                    </Badge>
                                  )}
                                </div>
                                <ProductOfferRibbon label={chefOffers.get(chef.id)} />
                                <p className="text-xs sm:text-sm text-muted-foreground line-clamp-1 mt-0.5">
                                  {chef.description}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-3 mt-2">
                              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                                <span className="flex items-center gap-1">
                                  <Clock className="h-3 w-3" />
                                  {distance !== null ? `~${Math.ceil(distance * 2 + 15)} mins` : "30-45 mins"}
                                </span>
                                <span>•</span>
                                <span>{chef.reviewCount} reviews</span>
                              </div>
                            </div>
                            {!isChefInactive && !isChefOpen && chef.nextOpeningTime && (
                              <p className="text-xs text-orange-600 dark:text-orange-400 mt-1.5 font-medium">
                                ⏰ Opens at {formatTime12Hour(chef.nextOpeningTime)}
                              </p>
                            )}
                          </div>
                        </Card>
                      );
                    })
                )}
              </div>
            </>
          )}
        </section>
        </>}
      </main>


      {!directChef && <><Footer />

      {/* Mobile Bottom Navigation - Zomato Style */}
      <nav className="fixed bottom-0 left-0 right-0 bg-background border-t shadow-lg z-50 md:hidden safe-area-inset-bottom">
        <div className="flex items-center justify-around h-14">
          <Button
            onClick={handleWhatsAppSupport}
            className="fixed bottom-20 md:bottom-6 right-4 h-12 w-12 md:h-14 md:w-14 rounded-full shadow-lg bg-green-600 hover:bg-green-700 text-white z-40"
            size="icon"
            title="Chat with us on WhatsApp"
          >
            <MessageCircle className="h-5 w-5 md:h-6 md:w-6" />
          </Button>

          {/* <button
              onClick={() => setMobileNavTab("delivery")}
              className={`flex flex-col items-center justify-center flex-1 h-full gap-0.5 transition-colors ${
                mobileNavTab === "delivery" ? "text-primary" : "text-muted-foreground"
              }`}
              data-testid="nav-delivery"
            >
              <HomeIcon className="h-5 w-5" />
              <span className="text-[10px] font-medium">Delivery</span>
              {mobileNavTab === "delivery" && (
                <span className="absolute top-1 bg-red-500 text-white text-[8px] px-1.5 py-0.5 rounded-full font-semibold">
                  NEW
                </span>
              )}
            </button> */}

          <button
            onClick={() => setIsSubscriptionOpen(true)}
            className={`flex flex-col items-center justify-center flex-1 h-full gap-0.5 transition-colors ${mobileNavTab === "offers" ? "text-primary" : "text-muted-foreground"
              }`}
            data-testid="nav-offers"
          >
            <Repeat className="h-5 w-5" />
            <span className="text-[10px] font-medium">Roti subscription</span>
          </button>

          <button
            onClick={() => setIsCartOpen(true)}
            className="flex flex-col items-center justify-center flex-1 h-full gap-0.5 text-muted-foreground relative"
            data-testid="nav-cart"
          >
            <div className="relative">
              <ShoppingBag className="h-5 w-5" />
              {totalItems > 0 && (
                <span className="absolute -top-1.5 -right-1.5 bg-primary text-primary-foreground text-[10px] w-4 h-4 rounded-full flex items-center justify-center font-bold">
                  {totalItems}
                </span>
              )}
            </div>
            <span className="text-[10px] font-medium">Cart</span>
          </button>

          <button
            onClick={() => user ? window.location.href = '/profile' : setIsLoginOpen(true)}
            className="flex flex-col items-center justify-center flex-1 h-full gap-0.5 text-muted-foreground"
            data-testid="nav-profile"
          >
            <User className="h-5 w-5" />
            <span className="text-[10px] font-medium">{user ? 'Profile' : 'Sign In'}</span>
          </button>
        </div>
      </nav></>}

      {/* Floating WhatsApp Support Button - Adjusted for mobile nav */}
      {/* <Button
          onClick={handleWhatsAppSupport}
          className="fixed bottom-20 md:bottom-6 right-4 h-12 w-12 md:h-14 md:w-14 rounded-full shadow-lg bg-green-600 hover:bg-green-700 text-white z-40"
          size="icon"
          title="Chat with us on WhatsApp"
        >
          <MessageCircle className="h-5 w-5 md:h-6 md:w-6" />
        </Button> */}

      {/* Drawers */}
      <MenuDrawer
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        categories={visibleCategories}
        onCategoryClick={handleCategoryClick}
        selectedCategoryTab={selectedCategoryTab}
        onCategoryTabChange={handleCategoryTabChange}
        onSubscriptionClick={() => setIsSubscriptionOpen(true)}
        onLoginClick={() => setIsLoginOpen(true)}
      />

      <ChefListDrawer
        isOpen={isChefListOpen}
        onClose={() => setIsChefListOpen(false)}
        category={selectedCategoryForChefList}
        chefs={chefsFilteredByPincode}
        matchesCategory={chefMatchesCategory}
        onChefClick={handleChefClick}
      />

      <CategoryMenuDrawer
        isOpen={isCategoryMenuOpen && (!directChef || (!!linkedOpen && selectedChefForMenu?.id===directChef))}
        onClose={() => setIsCategoryMenuOpen(false)}
        category={selectedCategoryForMenu}
        chef={selectedChefForMenu}
        products={directChef ? linkedProducts : products.filter(p => chefsFilteredByPincode.some(chef => chef.id === p.chefId))}
        onAddToCart={handleAddToCart}
        onUpdateQuantity={updateQuantity}
        cartItems={
          selectedCategoryForMenu && selectedChefForMenu
            ? carts.find(c => c.categoryId === selectedCategoryForMenu.id && c.chefId === selectedChefForMenu.id)?.items.map(item => ({
              id: item.id,
              quantity: item.quantity,
              price: item.price,
              offer: item.offer,
              variantId: (item as any).variantId,  // 🆕 Include variant info
              variantName: (item as any).variantName,  // 🆕 Include variant info
            })) || []
            : []
        }
        autoCloseOnAdd={false}
        onProceedToCart={() => {
          setIsCategoryMenuOpen(false);
          setIsCartOpen(true);
        }}
      />

      {/* ✅ Sidebar + Checkout Dialog */}
      <CartSidebar
        directChef={directChef}
        isOpen={isCartOpen}
        pincode={deliveryLocation.pincode || undefined}
        onClose={() => setIsCartOpen(false)}
        onCheckout={handleCheckout}
        onContinueShopping={(categoryId, chefId) => {
          // Close cart sidebar, open category menu for same chef
          setIsCartOpen(false);
          // Find the actual category and chef objects
          const category = categories.find(c => c.id === categoryId);
          const chef = chefsFilteredByPincode.find(c => c.id === chefId);
          if (category && chef) {
            setSelectedCategoryForMenu(category);
            setSelectedChefForMenu(chef);
            setIsCategoryMenuOpen(true);
          }
        }}
      />

      {isCheckoutOpen && (checkoutHint || loadingContact) && !isLoginOpen &&
        <Dialog open onOpenChange={open=>{if(!open)handleCheckoutClose();}}>
          <DialogContent className="max-w-sm max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Delivery details</DialogTitle>
              <DialogDescription>{checkoutHint
                ? login.mode==="waiting" ? "Checking your WhatsApp confirmation. If you already approved, stay here." : "Confirm your WhatsApp number to fill your name, mobile and saved address."
                : "Loading your saved details…"}</DialogDescription>
            </DialogHeader>
            {checkoutHint && <>
              <strong>WhatsApp · +91 ••••••{checkoutHint.suffix}</strong>
              <MenuLogin login={login} other={()=>setIsLoginOpen(true)}/>
              <Button variant="ghost" onClick={()=>{login.stop();login.setMode("otp");setGuestCheckout(true)}}>Enter details manually</Button>
            </>}
          </DialogContent>
        </Dialog>}
      <CheckoutDialog
        key={directChef ? JSON.stringify([directChef,user?.id,deliveryLocation.pincode]) : "marketplace"}
        storefront={!!directChef}
        isOpen={isCheckoutOpen && !checkoutHint && !loadingContact}
        previousAddress={historyEnabled?historyAddress.data:null}
        onClose={handleCheckoutClose}
        cart={selectedCart} // Use selectedCart for the checkout dialog
        initialData={resumePaymentData} // 🆕 Auto-fill from pending checkout
        onClearCart={() => {
          if (selectedCart) {
            clearCart(selectedCart.categoryId, selectedCart.chefId);
          }
        }}
        onShowPaymentQR={handleShowPaymentQR}
      />

      {paymentOrderDetails && (
        <PaymentQRDialog
          isOpen={isPaymentQROpen}
          onClose={handlePaymentQRClose}
          paymentData={paymentOrderDetails}
          checkoutCategoryId={checkoutCategoryId}
          onOrderSuccess={() => {
            // Clear the specific selected cart and its persisted entry
            handleOrderSuccess();
            try {
              const state = localStorage.getItem("cart-storage");
              if (state) {
                const parsed = JSON.parse(state);
                if (parsed.state?.carts && selectedCart) {
                  parsed.state.carts = parsed.state.carts.filter(
                    (c: any) => !(c.categoryId === selectedCart.categoryId && c.chefId === selectedCart.chefId)
                  );
                  localStorage.setItem("cart-storage", JSON.stringify(parsed));
                }
              }
            } catch (e) {
              console.warn("[HOME] Failed to clear cart from localStorage", e);
            }
            if (selectedCart) console.log("[HOME] Cart cleared for:", selectedCart.categoryId, selectedCart.chefId);
          }}
        />
      )}



      <SubscriptionDrawer isOpen={isSubscriptionOpen} onClose={() => setIsSubscriptionOpen(false)} />

      <LoginDialog
        isOpen={isLoginOpen}
        onClose={() => setIsLoginOpen(false)}
        onLoginSuccess={() => {
          if(directChef && isCheckoutOpen)return;
          window.location.reload();
        }}
      />



      {/* Pincode Selector for Home Page */}
      <DeliveryAddressSelector
        isOpen={isPincodeModalOpen}
        onPincodeSubmitted={handlePincodeSubmitted}
        onClose={() => setIsPincodeModalOpen(false)}
      />

      {/* ZOMATO-STYLE ADDRESS ENTRY MODAL */}
      <Dialog open={showAddressModal} onOpenChange={setShowAddressModal}>
        <DialogContent className="w-[95vw] sm:w-full sm:max-w-[400px] max-h-[80vh] flex flex-col overflow-y-auto">
          <DialogHeader className="sticky top-0 bg-background z-10">
            <DialogTitle className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-orange-600" />
              Delivery Address
            </DialogTitle>
            <DialogDescription>
              Enter your delivery address to check if we deliver to your area
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4 px-1">
            <div className="space-y-2">
              <label className="text-sm font-medium">Full Address</label>
              <Input
                placeholder="e.g., 18/20, M.I.G, Kurla West, Mumbai, 400070"
                value={manualAddress}
                onChange={(e) => setManualAddress(e.target.value)}
                className="mt-1 h-10 text-sm"
                autoFocus
              />
            </div>

            <div className="bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
              <p className="text-xs text-blue-800 dark:text-blue-200">
                💡 Tip: Click "Detect Location" to use your GPS, or enter your address manually above.
              </p>
            </div>

            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setShowAddressModal(false);
                }}
              >
                Cancel
              </Button>
              <Button
                className="flex-1 bg-orange-600 hover:bg-orange-700"
                onClick={async () => {
                  if (!manualAddress.trim()) {
                    toast({
                      title: "Address Required",
                      description: "Please enter your delivery address",
                      variant: "destructive",
                    });
                    return;
                  }

                  try {
                    // Geocode the entered address
                    const response = await fetch(getApiUrl("/api/geocode"), {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ address: manualAddress }),
                    });

                    if (!response.ok) {
                      const errorData = await response.json().catch(() => ({}));
                      throw new Error(errorData.message || "Could not find location");
                    }


                    const { latitude, longitude } = await response.json();

                    // Check if in delivery zone
                    const CHEF_LAT = 19.068604;
                    const CHEF_LNG = 72.87658;
                    const MAX_DELIVERY_DISTANCE = 2.5;

                    const distance = calculateDistance(latitude, longitude, CHEF_LAT, CHEF_LNG);
                    console.log("[ADDRESS-CHECK] Distance:", distance, "km");

                    if (distance <= MAX_DELIVERY_DISTANCE) {
                      // Address is in delivery zone!
                      setUserLocation(latitude, longitude);
                      setUserInDeliveryZone(true);
                      setDetectedAddress(manualAddress);

                      // Persist validation for checkout sync
                      const pincodeMatch = manualAddress.match(/\b\d{6}\b/);
                      if (pincodeMatch) {
                        const extractedPincode = pincodeMatch[0];
                        // Extract area from address (simple heuristic)
                        const areaParts = manualAddress.split(',');
                        const extractedArea = areaParts.length > 2 ? areaParts[areaParts.length - 2].trim() : manualAddress.split(' ')[0];

                        import("@/lib/pincodeUtils").then(({ storePincodeValidation }) => {
                          storePincodeValidation({
                            pincode: extractedPincode,
                            area: extractedArea,
                            latitude,
                            longitude
                          });
                        });
                      }

                      setManualAddress("");
                      setShowAddressModal(false);

                      toast({
                        title: "✅ Great!",
                        description: "We deliver to your area. Browse and order now!",
                      });
                    } else {
                      // Outside delivery zone
                      toast({
                        title: "❌ Out of Zone",
                        description: `Sorry, your area is ${distance.toFixed(1)} km away. We currently deliver only within 2.5 km of Kurla West.`,
                        variant: "destructive",
                      });
                    }
                  } catch (error: any) {
                    console.error("[ADDRESS-CHECK] Error:", error);
                    toast({
                      title: "Address Check Failed",
                      description: error.message || "Could not find your address. Please try again.",
                      variant: "destructive",
                    });
                  }
                }}
              >
                Check Delivery
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// 🎁 Sub-component: Referral Bonus Banner - shows one-time notification
function ReferralBonusBanner() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data: latestBonus } = useQuery<{
    amount: number;
    id: string;
    createdAt: string;
  } | null>({
    queryKey: ["latestReferralBonus"],
    enabled: false, // Only show if set by WebSocket
  });

  // Track shown bonuses to avoid repeating
  const [shownBonusIds, setShownBonusIds] = useState(new Set<string>());

  const handleDismiss = () => {
    if (latestBonus?.id) {
      setShownBonusIds((prev) => new Set([...Array.from(prev), latestBonus.id]));
      // Mark as shown in localStorage
      localStorage.setItem(`shownReferralBonus_${latestBonus.id}`, "true");
    }
  };

  // Don't show if user not logged in, bonus doesn't exist, or already shown
  if (!user || !latestBonus || shownBonusIds.has(latestBonus.id)) {
    return null;
  }

  // Check localStorage for previous dismissals
  if (typeof localStorage !== "undefined") {
    const wasShown = localStorage.getItem(`shownReferralBonus_${latestBonus.id}`);
    if (wasShown) {
      return null;
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-8 py-3">
      <div className="bg-gradient-to-r from-green-50 to-emerald-50 dark:from-green-950/40 dark:to-emerald-950/40 border-2 border-green-200 dark:border-green-800 rounded-lg p-4 flex items-center justify-between gap-4 animate-pulse">
        <div className="flex items-center gap-3 flex-1">
          <div className="text-3xl flex-shrink-0">🎉</div>
          <div className="min-w-0">
            <p className="font-bold text-green-900 dark:text-green-100 text-sm">
              Referral Bonus Earned!
            </p>
            <p className="text-xs text-green-700 dark:text-green-300 mt-1">
              You earned <span className="font-bold">₹{latestBonus.amount}</span> from your referral network! Share your code to earn more.
            </p>
          </div>
        </div>
        <button
          onClick={handleDismiss}
          className="text-green-600 dark:text-green-400 hover:text-green-700 dark:hover:text-green-300 font-medium text-sm flex-shrink-0 whitespace-nowrap"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
