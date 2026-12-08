import { useEffect, useState } from "react";
import { Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { appPromotionDismissalKey, appPromotionDismissedUntil, isAppPromotionDismissed, publicPlayListing, supportsAppPromotion } from "@/lib/appPromotion";

let dismissedInPage = false;
const listing = publicPlayListing(import.meta.env.VITE_ANDROID_APP_PROMOTION_ENABLED, import.meta.env.VITE_ANDROID_PLAY_STORE_URL);

export function InstallPrompt({ blocked }: { blocked: boolean }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!listing || blocked || dismissedInPage) return;
    const device = navigator as Navigator & { userAgentData?: { platform?: string }; standalone?: boolean };
    const standalone = Boolean(device.standalone) || window.matchMedia("(display-mode: standalone)").matches;
    if (!supportsAppPromotion(device.userAgent, device.userAgentData?.platform, standalone, document.referrer)) return;
    try {
      if (isAppPromotionDismissed(window.localStorage.getItem(appPromotionDismissalKey), Date.now())) return;
    } catch {
      // The in-memory dismissal still applies when storage is restricted.
    }

    const timer = window.setTimeout(() => setVisible(true), 1200);
    return () => window.clearTimeout(timer);
  }, [blocked]);

  function dismiss() {
    dismissedInPage = true;
    setVisible(false);
    try {
      window.localStorage.setItem(appPromotionDismissalKey, appPromotionDismissedUntil(Date.now()));
    } catch {
      // Keep the dismissal for this page session.
    }
  }

  if (!listing || blocked || !visible) return null;

  return (
    <aside aria-label="RotiHai Android app" className="group mx-auto max-w-xl px-4 py-4
      [body:has([role=dialog][data-state=open])_&]:hidden [body:has([aria-modal=true])_&]:hidden
      [body:has([data-active-customer-order])_&]:hidden">
      <div className="relative rounded-2xl border border-amber-200/80 bg-amber-50 p-4 shadow-sm dark:border-amber-900 dark:bg-amber-950">
        <Button type="button" variant="ghost" size="icon" aria-label="Dismiss app promotion"
          className="absolute right-1 top-1 h-11 w-11 text-amber-900 dark:text-amber-100" onClick={dismiss}>
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
        <div className="flex items-start gap-3 pr-8">
          <span className="shrink-0 rounded-xl bg-amber-100 p-2.5 text-amber-900 dark:bg-amber-900 dark:text-amber-100">
            <Smartphone className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-amber-950 dark:text-amber-50">RotiHai on Android</h2>
            <p className="mt-0.5 text-sm text-amber-950/80 dark:text-amber-100">Order home-style food and track deliveries. Same eligible offers on the app and website.</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1">
          <Button asChild className="min-h-11 bg-amber-800 text-white hover:bg-amber-900">
            <a href={listing} onClick={dismiss} target="_blank" rel="noopener noreferrer">Get the App</a>
          </Button>
          <Button type="button" variant="ghost" className="min-h-11" onClick={dismiss}>Continue on Web</Button>
        </div>
      </div>
    </aside>
  );
}
