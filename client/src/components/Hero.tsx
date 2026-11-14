import { Button } from "@/components/ui/button";
import { getApiUrl } from "@/lib/apiBase";
import { Input } from "@/components/ui/input";
import { MapPin, Search, Loader2, ChevronDown, AlertCircle, CheckCircle2, ArrowRight } from "lucide-react";
import { useState, useEffect } from "react";
import { useToast } from "@/hooks/use-toast";
import { useDeliveryLocation } from "@/contexts/DeliveryLocationContext";
import { useCart } from "@/hooks/use-cart";
import { getStoredPincodeValidation, getLegacyPincodeCache, storePincodeValidation, clearPincodeValidation } from "@/lib/pincodeUtils";
import heroImage from '@assets/generated_images/Fresh_tandoori_rotis_stack_1dcda2c7.png';

export default function Hero() {
  // PINCODE-ONLY interface
  const [pincode, setPincode] = useState("");
  const [pincodeError, setPincodeError] = useState("");
  const [isNotServiceable, setIsNotServiceable] = useState(false);
  const [isValidatingPincode, setIsValidatingPincode] = useState(false);
  const [pincodeValidated, setPincodeValidated] = useState(false);
  const [pincodeArea, setPincodeArea] = useState("");

  const { toast } = useToast();
  const { setDeliveryLocation } = useDeliveryLocation();
  const { setUserLocation } = useCart();

  // On mount: restore saved pincode from localStorage
  useEffect(() => {
    const restorePincodeState = (pincode: string, area: string, latitude: number, longitude: number) => {
      setPincode(pincode);
      setPincodeArea(area);
      setPincodeValidated(true);
      setUserLocation(latitude, longitude);
      setDeliveryLocation({
        pincode,
        latitude,
        longitude,
        address: area,
        isInZone: true,
        source: "pincode",
      });
      localStorage.setItem('userPincode', pincode);
      localStorage.setItem('pincodeArea', area);
      localStorage.setItem('userLatitude', String(latitude));
      localStorage.setItem('userLongitude', String(longitude));
    };

    const cached = getStoredPincodeValidation();
    if (cached) {
      restorePincodeState(cached.pincode, cached.area, cached.latitude, cached.longitude);
      return;
    }

    let savedDeliveryAddress: string | null = null;
    try {
      savedDeliveryAddress = localStorage.getItem('lastValidatedDeliveryAddress');
    } catch {
      savedDeliveryAddress = null;
    }

    // Fallback: some flows save a structured address under a different key.
    // Try `lastValidatedAddressStructured` if the primary key is empty.
    if (!savedDeliveryAddress) {
      try {
        const structured = localStorage.getItem('lastValidatedAddressStructured');
        if (structured) savedDeliveryAddress = structured;
      } catch {
        // ignore
      }
    }

    if (savedDeliveryAddress) {
      try {
        const parsed = JSON.parse(savedDeliveryAddress);
        const area = parsed.areaName || parsed.address;
        const latitude = typeof parsed.latitude === 'string' ? parseFloat(parsed.latitude) : parsed.latitude;
        const longitude = typeof parsed.longitude === 'string' ? parseFloat(parsed.longitude) : parsed.longitude;

        const isValidLocation = parsed.pincode && area && latitude != null && longitude != null && !Number.isNaN(latitude) && !Number.isNaN(longitude);
        const hasValidTimestamp = !parsed.validatedAt || (!Number.isNaN(new Date(parsed.validatedAt).getTime()) && new Date().getTime() - new Date(parsed.validatedAt).getTime() < 24 * 60 * 60 * 1000);

        if (isValidLocation && hasValidTimestamp) {
          restorePincodeState(parsed.pincode, area, latitude, longitude);
          return;
        }
      } catch {
        // Ignore invalid stored address and fall back to legacy keys
      }
    }

    const legacy = getLegacyPincodeCache();
    if (legacy) {
      restorePincodeState(legacy.pincode, legacy.area, legacy.latitude, legacy.longitude);
    }
  }, []);  // ✅ RUN ONCE on mount only - dependencies caused re-runs that overwrote restoration

  const handleValidatePincode = async () => {
    setPincodeError("");

    // Validate format
    if (!pincode || !/^\d{5,6}$/.test(pincode.trim())) {
      setPincodeError("Please enter a valid 5-6 digit pincode");
      return;
    }

    setIsValidatingPincode(true);

    try {
      const response = await fetch(getApiUrl("/api/validate-pincode"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pincode: pincode.trim() }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        setIsValidatingPincode(false);
        setIsNotServiceable(true);
        setPincodeError("");
        console.warn("[HERO] Validation failed. Area not serviceable:", data.message);
        return;
      }

      // Validation successful!

      // Save to localStorage (raw keys for Hero restore)
      localStorage.setItem('userPincode', data.pincode);
      localStorage.setItem('pincodeArea', data.area);
      localStorage.setItem('userLatitude', data.latitude != null ? String(data.latitude) : '');
      localStorage.setItem('userLongitude', data.longitude != null ? String(data.longitude) : '');

      // Also save via pincodeUtils (used by CheckoutDialog auto-fill)
      storePincodeValidation({
        pincode: data.pincode,
        area: data.area,
        latitude: data.latitude,
        longitude: data.longitude,
      });

      // CRITICAL: Update cart store coordinates FIRST (triggers chef query in Home.tsx)
      setUserLocation(data.latitude, data.longitude);

      // CRITICAL: Update global delivery context to trigger chef loading
      setDeliveryLocation({
        pincode: data.pincode,
        latitude: data.latitude,
        longitude: data.longitude,
        address: data.area,
        source: "pincode"
      });

      setPincodeArea(data.area);
      setPincodeValidated(true);
      setIsValidatingPincode(false);

      toast({
        title: "Location Confirmed",
        description: `Delivering to ${data.area}. Let's find your rotis!`,
      });

      // Auto-scroll to products
      setTimeout(() => {
        scrollToProducts();
      }, 500);
    } catch (error) {
      setIsValidatingPincode(false);
      setPincodeError("Could not validate pincode. Please check your internet connection.");
      console.error("[HERO] Error:", error);
    }
  };

  const handleChangePincode = () => {
    setPincode("");
    setPincodeError("");
    setIsNotServiceable(false);
    setPincodeValidated(false);
    setPincodeArea("");
    setIsValidatingPincode(false);
    // Clear ALL pincode-related localStorage keys
    localStorage.removeItem('userPincode');
    localStorage.removeItem('pincodeArea');
    localStorage.removeItem('userLatitude');
    localStorage.removeItem('userLongitude');
    clearPincodeValidation(); // clears validatedPincode key (used by CheckoutDialog)
    console.log("[HERO] Pincode cleared by user");
  };

  const scrollToProducts = () => {
    setTimeout(() => {
      const productsSection = document.getElementById("products-section");
      if (productsSection) {
        productsSection.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 300);
  };

  return (
    <section className="relative min-h-[200px] sm:min-h-[240px] lg:min-h-[300px] w-full flex items-center justify-center overflow-hidden">
      {/* Image — shifted upward so roti stack is visible */}
      <div
        className="absolute inset-0 bg-cover bg-[center_20%] scale-105"
        style={{ backgroundImage: `url(${heroImage})` }}
      />
      {/* Stronger overlay so text is always readable over the bright food tones */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/80 via-black/55 to-black/75" />

      <div className="relative h-full w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col items-center justify-center text-center pt-6 sm:pt-10 lg:pt-14 pb-4 sm:pb-6">
        {/* Apno Ka Swaad — headline over the dark top zone */}
        <h2
          className="text-2xl sm:text-3xl lg:text-5xl font-extrabold text-white mb-0.5 sm:mb-1 tracking-tight"
          style={{ textShadow: '0 2px 12px rgba(0,0,0,0.9), 0 1px 4px rgba(0,0,0,0.8)' }}
          data-testid="text-hero-title"
        >
          Apno Ka Swaad
        </h2>
        <p
          className="text-sm sm:text-base lg:text-xl font-semibold text-amber-300 mb-3 sm:mb-4"
          style={{ textShadow: '0 1px 8px rgba(0,0,0,0.95)' }}
          data-testid="text-hero-subtitle-accent"
        >
          Ghar Ka Khana, Delivered Fresh
        </p>

        <div className="w-full max-w-xl px-2 sm:px-3">
          {/* Show PINCODE CONFIRMED (if pincode was validated) */}
          {pincodeValidated && pincodeArea ? (
            <div className="bg-white/95 backdrop-blur-sm rounded-full shadow-lg overflow-hidden border border-white/20">
              <div className="px-4 py-2 sm:px-6 sm:py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0">
                    <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5 text-green-600" />
                  </div>
                  <div className="text-left flex-1 min-w-0 hidden xs:block">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-sm font-bold text-slate-900 leading-tight">Delivering to {pincode}</p>
                      <span className="text-[10px] bg-green-100 text-green-800 px-1.5 py-0.5 rounded-full font-medium">Verified</span>
                    </div>
                    <p className="text-xs text-slate-500 truncate mt-0.5">{pincodeArea}</p>
                  </div>
                  <div className="text-left flex-1 min-w-0 xs:hidden">
                    <p className="text-sm font-bold text-slate-900 truncate">{pincode}</p>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-primary hover:text-primary hover:bg-primary/10 flex-shrink-0 text-xs sm:text-sm px-2"
                  onClick={handleChangePincode}
                  data-testid="button-change-pincode"
                >
                  Change
                  <ChevronDown className="h-3 w-3 sm:h-4 sm:w-4 ml-1" />
                </Button>
              </div>
            </div>
          ) : isNotServiceable ? (
            <div className="bg-white rounded-xl sm:rounded-2xl shadow-2xl overflow-hidden w-full max-w-sm sm:max-w-md mx-auto transform transition-all duration-300">
              <div className="p-4 sm:p-6 lg:p-8 flex flex-col items-center text-center">
                <div className="w-16 h-16 bg-orange-100 rounded-full flex items-center justify-center mb-4">
                  <MapPin className="h-8 w-8 text-orange-500" />
                </div>
                <h3 className="text-xl font-bold text-slate-900 mb-2">We're not here yet!</h3>
                <p className="text-sm sm:text-base text-slate-600 mb-6 font-medium">
                  RotiHai is not delivering in your area yet. We are expanding soon and will start delivering fresh ghar ka khana here shortly.
                </p>
                <Button
                  onClick={() => {
                    setIsNotServiceable(false);
                    setPincode("");
                    setPincodeError("");
                  }}
                  className="w-full gap-2"
                  variant="outline"
                  size="lg"
                >
                  <MapPin className="h-4 w-4" />
                  Try another pincode
                </Button>
              </div>
            </div>
          ) : (
            /* Show PINCODE INPUT FORM */
            <div className="bg-white rounded-xl sm:rounded-2xl shadow-2xl overflow-hidden w-full max-w-sm sm:max-w-md mx-auto transform transition-all duration-300">
              <div className="p-3 sm:p-4 lg:p-5">
                <div className="flex flex-col gap-3 sm:gap-4">
                  <div className="text-center pb-1 sm:pb-2">
                    <MapPin className="h-7 w-7 sm:h-8 sm:w-8 mx-auto mb-1 sm:mb-2 text-primary" />
                    <p className="text-sm sm:text-base font-bold text-foreground">
                      Enter Your Delivery Pincode
                    </p>
                    <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                      Quick way to check if we deliver to your area
                    </p>
                  </div>

                  {/* Pincode Input */}
                  <div className="space-y-3">
                    <div className="relative flex items-center">
                      <Input
                        type="text"
                        placeholder="Enter 6-digit pincode"
                        value={pincode}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, "");
                          if (digits.length <= 6) {
                            setPincode(digits);
                            setPincodeError("");
                          }
                        }}
                        onKeyDown={(e) => e.key === 'Enter' && pincode.length === 6 && handleValidatePincode()}
                        disabled={isValidatingPincode}
                        maxLength={6}
                        className="text-lg sm:text-xl font-semibold tracking-widest h-12 sm:h-14 text-center pr-14 shadow-inner"
                        data-testid="input-pincode"
                        autoFocus
                      />

                      {/* Inline Submit Button */}
                      <div className="absolute right-1 sm:right-2">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-10 w-10 sm:h-11 sm:w-11 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                          onClick={handleValidatePincode}
                          disabled={isValidatingPincode || pincode.length !== 6}
                          data-testid="button-check-delivery-inline"
                        >
                          {isValidatingPincode ? (
                            <Loader2 className="h-5 w-5 sm:h-6 sm:w-6 animate-spin text-primary" />
                          ) : (
                            <ArrowRight className={`h-5 w-5 sm:h-6 sm:w-6 transition-colors ${pincode.length === 6 ? 'text-primary' : 'text-muted-foreground'}`} />
                          )}
                        </Button>
                      </div>
                    </div>

                    {/* Error Alert */}
                    {pincodeError && (
                      <div className="rounded-lg bg-red-50 border border-red-200 p-2 sm:p-3 flex gap-2">
                        <AlertCircle className="h-4 w-4 sm:h-5 sm:w-5 text-red-600 flex-shrink-0 mt-0.5" />
                        <p className="text-xs sm:text-sm text-red-700">{pincodeError}</p>
                      </div>
                    )}

                    {/* Info Box */}
                    <div className="rounded-lg bg-blue-50 border border-blue-200 p-2 sm:p-3">
                      <p className="text-xs sm:text-sm text-blue-800">
                        💡 Enter your delivery pincode to see available restaurants and delivery charges.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section >
  );
}