import { useRegistration } from "@/lib/useRegistration";
import { screenCapability, adminCapabilities } from "@shared/adminCapabilities";
import { AdminLayout } from "@/components/admin/AdminLayout";
import AdminBusinessFinance from "./pages/admin/AdminBusinessFinance";
import BusinessApplication from "./pages/BusinessApplication";
import AdminOffers from "@/pages/admin/AdminOffers";
import AdminOffersDemo from "@/pages/admin/AdminOffersDemo";
import { lazy, Suspense, useEffect, useState, useRef } from "react";
import { Route, Switch, Redirect } from "wouter";
import api from "@/lib/apiClient";
import { preloadBuildVersion } from "@/lib/buildVersion";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { DeliveryLocationProvider } from "@/contexts/DeliveryLocationContext";
import { GlobalLoadingSpinner } from "@/components/GlobalLoadingSpinner";
import { startKeepAlive } from "@/lib/keepAlive";
import { useAuth } from "@/hooks/useAuth";
import { useAdminAuth, useVerifiedAdminSession } from "@/hooks/useAdminAuth";
import { useOrderNotifications } from "@/hooks/useOrderNotifications";
import { useVersionCheck } from "@/hooks/useVersionCheck";
import { useToast } from "@/hooks/use-toast";
import { useCart } from "@/hooks/use-cart";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import Home from "@/pages/Home";
import MyOrders from "@/pages/MyOrders";
import MySubscriptions from "@/pages/MySubscriptions";
import CustomSubscriptionRequest from "@/pages/CustomSubscriptionRequest";
import Profile from "@/pages/Profile";
import NotFound from "@/pages/not-found";
import Landing from "@/pages/Landing";
import AdminLogin from "@/pages/admin/AdminLogin";
import AdminDashboard from "@/pages/admin/AdminDashboard";
import AdminOrders from "@/pages/admin/AdminOrders";
import AdminProducts from "@/pages/admin/AdminProducts";
import AdminInventory from "@/pages/admin/AdminInventory";
import AdminNotifications from "@/pages/admin/AdminNotifications";
import AdminCategories from "@/pages/admin/AdminCategories";
import AdminSubscriptions from "./pages/admin/AdminSubscriptions";
import AdminReports from "./pages/admin/AdminReports";
import AdminChefs from "@/pages/admin/AdminChefs";
import AdminUsers from "@/pages/admin/AdminUsers";
import AdminManagement from "@/pages/admin/AdminManagement";
import AdminDeliverySettings from "@/pages/admin/AdminDeliverySettings";
import AdminDeliveryAreas from "@/pages/admin/AdminDeliveryAreas";
import AdminPayments from "./pages/admin/AdminPayments";
import AdminPartners from "./pages/admin/AdminPartners";
import AdminOnboardingDrafts from "./pages/admin/AdminOnboardingDrafts";
import PartnerLogin from "@/pages/partner/PartnerLogin";
import PartnerDashboard from "@/pages/partner/PartnerDashboard";
import PartnerProfile from "@/pages/partner/PartnerProfile";
import DeliveryLogin from "./pages/delivery/DeliveryLogin";
import DeliveryDashboard from "./pages/delivery/DeliveryDashboard";
import OrderTracking from "@/pages/OrderTracking";
import AdminWalletSettings from "./pages/admin/AdminWalletSettings";
import AdminDeliveryTimeSlots from "@/pages/admin/AdminDeliveryTimeSlots";
import InviteEarn from "@/pages/InviteEarn";
import AdminReferrals from "@/pages/admin/AdminReferrals";
import AdminCoupons from "@/pages/admin/AdminCoupons";
import AdminWalletLogs from "@/pages/admin/AdminWalletLogs";
import AdminVisitorAnalytics from "@/pages/admin/AdminVisitorAnalytics";
import AdminCravingAnalytics from "@/pages/admin/AdminCravingAnalytics";
import AdminNotificationSettings from "@/pages/admin/AdminNotificationSettings";
import AdminChefPerformance from "@/pages/admin/ChefPerformance";
import AdminPendingCheckouts from "@/pages/admin/AdminPendingCheckouts";
import AdminPaymentSettings from "@/pages/admin/AdminPaymentSettings";
import PrivacyPolicy from "@/pages/PrivacyPolicy";
// Add AdminCartSettings import here
const AdminCartSettings = lazy(() => import("@/pages/admin/AdminCartSettings"));

// Add AdminRotiSettings import
const AdminRotiSettings = lazy(() => import("@/pages/admin/AdminRotiSettings"));

// Add AdminSettings import (Pre-order lunch/dinner time configuration)
const AdminSettings = lazy(() => import("@/pages/admin/AdminSettings"));
const AdminDirect = lazy(() => import("@/components/admin/DirectSettings"));
const AdminEnvironment = lazy(() => import("@/pages/admin/AdminEnvironment"));

// Import AdminPromotionalBanners component
const AdminPromotionalBanners = lazy(() => import("@/pages/admin/AdminPromotionalBanners"));

// ✅ Simple Auth Guard for customer routes
import DirectCheckout from "./pages/DirectCheckout";
function OperationalDashboard({ role }: { role: "partner" | "delivery" }) {
  const token = localStorage.getItem(role+"Token");
  const profile = useQuery({
    queryKey: ["portal-dashboard-access", role, token],
    queryFn: async () => (await api.get("/api/"+role+"/profile")).data,
    enabled: Boolean(token), retry: false, staleTime: 0, gcTime: 0,
  });
  if (!token) return <Redirect to={"/"+role+"/login"}/>;
  if (profile.isError) {
    const status = (profile.error as {response?:{status:number}}).response?.status;
    if (status === 401 || status === 403) return <Redirect to={"/"+role+"/login"}/>;
    return <div className="p-6" role="alert">Dashboard unavailable. <button onClick={()=>void profile.refetch()}>Retry</button></div>;
  }
  if (!profile.isSuccess) return <p className="p-6" role="status">Checking dashboard access…</p>;
  return role === "partner" ? <PartnerDashboard/> : <DeliveryDashboard/>;
}

function ProtectedRoute({ component: Component }: { component: any }) {
  const { user, isLoading } = useAuth();
  const hasJwtToken = !!localStorage.getItem("userToken");

  // Wait for auth state to load before redirecting
  // Render content AFTER hook call, not before
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto"></div>
          <p className="mt-4 text-slate-600 dark:text-slate-400">Loading...</p>
        </div>
      </div>
    );
  }

  // Check authentication - use Redirect component instead of setLocation
  if (!user && !hasJwtToken) {
    return <Redirect to="/" />;
  }

  return <Component />;
}

function VerifiedAdminRoute({ path, audit = false, children }: { path:string; audit?:boolean; children:React.ReactNode }) {
  const session = useVerifiedAdminSession();
  if (!localStorage.getItem("adminToken") || (session.fetchStatus === "idle" && session.isPending)) return <Redirect to="/admin/login" />;
  if (session.isPending) return <p className="p-6" role="status">Checking Admin access…</p>;
  if (session.isError) return <main className="space-y-3 p-6"><h1 className="text-xl font-semibold">Admin access unavailable</h1>
    <button type="button" className="rounded border px-3 py-2" onClick={() => void session.refetch()}>Retry</button></main>;
  const { role, managed, permissions = [] } = session.data;
  if (path === "/admin/direct" && (managed || role !== "super_admin")) return <Redirect to="/admin/dashboard" />;
  if (path === "/admin/settings/environment" && role !== "super_admin") return <Redirect to="/admin/dashboard" />;
  const capability = screenCapability(path);
  const allowed = role === "super_admin" || (managed ?
    !!capability && ((audit && permissions.includes("access.audit")) || permissions.includes(capability) || (capability === "onboarding.view" && permissions.includes("agreements.view"))) :
    capability !== "access.view" && (!["onboarding.view","finance.view"].includes(capability ?? "") || role === "manager"));
  if (allowed) return <>{children}</>;
  if (managed && path === "/admin/dashboard") {
    const first = adminCapabilities.find(item => item.screens.length && permissions.includes(item.key))?.screens[0] ??
      (permissions.includes("agreements.view") ? "/admin/onboarding-drafts?view=agreements" : undefined);
    if (first) return <Redirect to={first} />;
  }
  return <AdminLayout><section className="rounded-xl border bg-card p-6">
    <h1 className="text-xl font-semibold">Admin access required</h1>
    <p className="mt-2 text-sm text-muted-foreground">Your current roles do not grant access to this page.</p>
  </section></AdminLayout>;
}

const QaDownloads = lazy(() => import("./QaDownloads"));
function Router() {
  const registrationOptions = useRegistration();
  const { user } = useAuth();
  const hasJwtToken = !!localStorage.getItem("userToken");
  const { admin } = useAdminAuth();

  return (
    <Suspense fallback={<div className="flex items-center justify-center min-h-screen"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div></div>}>
    <Switch>
      <Route path="/qa-downloads" component={QaDownloads}/>
      <Route path="/direct/checkout" component={DirectCheckout}/>
      {/* ---------- ADMINROUTES ---------- */}
      {(registrationOptions.business ||
        (import.meta.env.DEV && ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname))) &&
        <Route path="/business-application" component={BusinessApplication} />}
      <Route path="/admin/login" component={AdminLogin} />
      <Route path="/admin/dashboard"><VerifiedAdminRoute path="/admin/dashboard"><AdminDashboard /></VerifiedAdminRoute></Route>
      <Route path="/admin/offers"><VerifiedAdminRoute path="/admin/offers"><AdminOffers /></VerifiedAdminRoute></Route>
      <Route path="/admin/offers-demo"><VerifiedAdminRoute path="/admin/offers-demo"><AdminOffersDemo /></VerifiedAdminRoute></Route>
      <Route path="/admin/orders"><VerifiedAdminRoute path="/admin/orders"><AdminOrders /></VerifiedAdminRoute></Route>
      <Route path="/admin/payments"><VerifiedAdminRoute path="/admin/payments"><AdminPayments /></VerifiedAdminRoute></Route>
      <Route path="/admin/payment-settings"><VerifiedAdminRoute path="/admin/payment-settings"><AdminPaymentSettings /></VerifiedAdminRoute></Route>
      <Route path="/admin/pending-checkouts"><VerifiedAdminRoute path="/admin/pending-checkouts"><AdminPendingCheckouts /></VerifiedAdminRoute></Route>
      <Route path="/admin/products"><VerifiedAdminRoute path="/admin/products"><AdminProducts /></VerifiedAdminRoute></Route>
      <Route path="/admin/inventory"><VerifiedAdminRoute path="/admin/inventory"><AdminInventory /></VerifiedAdminRoute></Route>
      <Route path="/admin/notifications"><VerifiedAdminRoute path="/admin/notifications"><AdminNotifications /></VerifiedAdminRoute></Route>
      <Route path="/admin/categories"><VerifiedAdminRoute path="/admin/categories"><AdminCategories /></VerifiedAdminRoute></Route>
      <Route path="/admin/subscriptions"><VerifiedAdminRoute path="/admin/subscriptions"><AdminSubscriptions /></VerifiedAdminRoute></Route>
      <Route path="/admin/chef-performance"><VerifiedAdminRoute path="/admin/chef-performance"><AdminChefPerformance /></VerifiedAdminRoute></Route>
      <Route path="/admin/promotional-banners"><VerifiedAdminRoute path="/admin/promotional-banners"><AdminPromotionalBanners /></VerifiedAdminRoute></Route>
      <Route path="/admin/reports"><VerifiedAdminRoute path="/admin/reports"><AdminReports /></VerifiedAdminRoute></Route>
      <Route path="/admin/chefs"><VerifiedAdminRoute path="/admin/chefs"><AdminChefs /></VerifiedAdminRoute></Route>
      <Route path="/admin/partners"><VerifiedAdminRoute path="/admin/partners"><AdminPartners /></VerifiedAdminRoute></Route>
      <Route path="/admin/onboarding-drafts"><VerifiedAdminRoute path="/admin/onboarding-drafts"><AdminOnboardingDrafts /></VerifiedAdminRoute></Route>
      <Route path="/admin/business-finance"><VerifiedAdminRoute path="/admin/business-finance"><AdminBusinessFinance /></VerifiedAdminRoute></Route>
      <Route path="/admin/users"><VerifiedAdminRoute path="/admin/users"><AdminUsers /></VerifiedAdminRoute></Route>
      <Route path="/admin/admins"><Redirect to="/admin/settings/access-management" /></Route>
      <Route path="/admin/delivery-settings"><VerifiedAdminRoute path="/admin/delivery-settings"><AdminDeliverySettings /></VerifiedAdminRoute></Route>
      <Route path="/admin/delivery-areas"><VerifiedAdminRoute path="/admin/delivery-areas"><AdminDeliveryAreas /></VerifiedAdminRoute></Route>
      <Route path="/admin/wallet-settings"><VerifiedAdminRoute path="/admin/wallet-settings"><AdminWalletSettings /></VerifiedAdminRoute></Route>
      <Route path="/admin/delivery-time-slots"><VerifiedAdminRoute path="/admin/delivery-time-slots"><AdminDeliveryTimeSlots /></VerifiedAdminRoute></Route>
      <Route path="/admin/referrals"><VerifiedAdminRoute path="/admin/referrals"><AdminReferrals /></VerifiedAdminRoute></Route>
      <Route path="/admin/coupons"><VerifiedAdminRoute path="/admin/coupons"><AdminCoupons /></VerifiedAdminRoute></Route>
      <Route path="/admin/wallet-logs"><VerifiedAdminRoute path="/admin/wallet-logs"><AdminWalletLogs /></VerifiedAdminRoute></Route>
      <Route path="/admin/visitor-analytics"><VerifiedAdminRoute path="/admin/visitor-analytics"><AdminVisitorAnalytics /></VerifiedAdminRoute></Route>
      <Route path="/admin/craving-analytics"><VerifiedAdminRoute path="/admin/craving-analytics"><AdminCravingAnalytics /></VerifiedAdminRoute></Route>
      <Route path="/admin/notification-settings"><VerifiedAdminRoute path="/admin/notification-settings"><AdminNotificationSettings /></VerifiedAdminRoute></Route>
      {/* Add cart settings admin route */}
      <Route path="/admin/cart-settings"><VerifiedAdminRoute path="/admin/cart-settings"><AdminCartSettings /></VerifiedAdminRoute></Route>
      <Route path="/admin/roti-settings"><VerifiedAdminRoute path="/admin/roti-settings"><AdminRotiSettings /></VerifiedAdminRoute></Route>
      <Route path="/admin/settings/access-management/:section?/:id?">{params =>
        <VerifiedAdminRoute path="/admin/settings/access-management" audit={params.section === "audit" && !params.id}><AdminManagement section={params.section} id={params.id}/></VerifiedAdminRoute>}
      </Route>
      <Route path="/admin/direct"><VerifiedAdminRoute path="/admin/direct"><AdminDirect /></VerifiedAdminRoute></Route>
      <Route path="/admin/settings/environment"><VerifiedAdminRoute path="/admin/settings/environment"><AdminEnvironment /></VerifiedAdminRoute></Route>
      <Route path="/admin/settings"><VerifiedAdminRoute path="/admin/settings"><AdminSettings /></VerifiedAdminRoute></Route>


      {/* ---------- PARTNER / DELIVERY ROUTES ---------- */}
      <Route path="/partner/login" component={PartnerLogin} />
      <Route path="/partner/dashboard" ><OperationalDashboard role="partner"/></Route>
      <Route path="/partner/profile" component={PartnerProfile} />
      <Route path="/delivery/login" component={DeliveryLogin} />
      <Route path="/delivery/dashboard" ><OperationalDashboard role="delivery"/></Route>

      {/* ---------- USERROUTES ---------- */}
      <Route path="/"><Home /></Route>
      {window.location.origin==="https://rotihai-qa-frontend.onrender.com" &&
        <Route path="/order/:chef/:slug?">{({chef}) => <Home key={chef} directChef={chef}/>}</Route>}
      <Route path="/landing" component={Landing} />

      {/* Protected (requires JWT or replit user) */}
      <Route
        path="/my-orders"
        component={() => <ProtectedRoute component={MyOrders} />}
      />
      <Route
        path="/profile"
        component={() => <ProtectedRoute component={Profile} />}
      />
      <Route
        path="/my-subscriptions"
        component={() => <ProtectedRoute component={MySubscriptions} />}
      />
      <Route
        path="/custom-subscription"
        component={CustomSubscriptionRequest}
      />

      {/* Alias for /orders → same as /my-orders */}
      <Route
        path="/orders"
        component={() => <ProtectedRoute component={MyOrders} />}
      />
      <Route
        path="/invite"
        component={() => <ProtectedRoute component={InviteEarn} />}
      />

      <Route path="/privacy-policy" component={PrivacyPolicy} />
      <Route path="/track/:orderId" component={OrderTracking} />
      <Route component={NotFound} />
    </Switch>
    </Suspense>
  );
}

// Separate component for notifications to avoid hook conflicts
function NotificationsWrapper() {
  useOrderNotifications();
  return null; // This component just sets up notifications, doesn't render anything
}

// 🔔 Push Notifications Wrapper - registers push for all user types (customer, admin, chef, delivery)
function PushNotificationsWrapper() {
  const { user } = useAuth();
  const { admin } = useAdminAuth();
  const { registerPush } = usePushNotifications(
    user?.id || admin?.id || null,
    user ? "customer" : admin ? "admin" : null
  );

  useEffect(() => {
    if (!user?.id && !admin?.id) return;
    
    // Check if already registered in this session
    const regKey = user?.id ? `push_reg_customer_${user.id}` : `push_reg_admin_${admin?.id}`;
    if (sessionStorage.getItem(regKey)) return;
    
    // Auto-register on first load
    const timer = setTimeout(async () => {
      try {
        await registerPush();
        sessionStorage.setItem(regKey, "1");
        console.log("[PUSH] Global push registration completed for", user ? "customer" : "admin");
      } catch (err) {
        console.error("[PUSH] Global push registration failed:", err);
      }
    }, 500);
    
    return () => clearTimeout(timer);
  }, [user?.id, admin?.id, registerPush]);

  return null;
}

// 🎁 Referral Bonus Toast Listener - listens for referral bonuses and shows toast
function ReferralBonusToastListener() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const shownIdsRef = useRef(new Set<string>());

  // Listen for referral bonus events in query cache
  useEffect(() => {
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === "updated") {
        const queryData = event.query.state?.data as any;
        
        // Check if this is the referral bonus toast query
        if (
          event.query.queryKey[0] === "showReferralBonusToast" &&
          queryData?.id &&
          !shownIdsRef.current.has(queryData.id)
        ) {
          // Mark as shown to prevent duplicate toasts
          shownIdsRef.current.add(queryData.id);

          // Show toast notification
          toast({
            title: "🎉 Referral Bonus Earned!",
            description: `You earned ₹${queryData.amount} from your referral network`,
            className: "bg-gradient-to-r from-green-50 to-emerald-50 border-green-200",
            duration: 4000,
          });

          console.log(`🎁 ReferralBonusToastListener: Toast shown for bonus ₹${queryData.amount}`);
        }
      }
    });

    return () => unsubscribe();
  }, [queryClient, toast]);  // ← Stable dependencies, no shownIds

  return null;
}

// 🔔 Wrapper component for notifications (must be inside QueryClientProvider)
import {useInviteCapture} from "@/hooks/useApplyReferral";
function CustomerInvitation() {
  const inviteSession=useAuth();
  useInviteCapture(inviteSession.user?.id,inviteSession.isLoading || (!!inviteSession.userToken && !inviteSession.user));
  return null;
}
function AppContent() {
  const [showLoadingSpinner, setShowLoadingSpinner] = useState(false);
   // ✅ Check for new app versions and prompt refresh
  useVersionCheck();

  // 🚀 Cache-busting: Preload build version on app startup
  useEffect(() => {
    preloadBuildVersion();
  }, []);

  // 🔄 Start keep-alive to prevent server spindown on Render free tier
  useEffect(() => {
    startKeepAlive(10); // Ping every 10 minutes
  }, []);

  // 🌐 Show loading spinner when making initial API requests
  useEffect(() => {
    const timer = setTimeout(() => {
      setShowLoadingSpinner(false);
    }, 3000); // Hide spinner after 3 seconds

    return () => clearTimeout(timer);
  }, []);

  // Fetch admin payment settings on app start so UI uses same multiplier as server
  useEffect(() => {
    // Fire-and-forget; store will cache the value
    try {
      useCart.getState().fetchPaymentSettings();
    } catch (e) {
      console.warn("Failed to init payment settings:", e);
    }
  }, []);

  useEffect(() => {
    // Track visitor on app load - exclude admin, partner, and delivery routes
    const trackVisitor = async () => {
      try {
        const currentPath = window.location.pathname;
        
        // Skip tracking for admin, partner, and delivery routes
        if (currentPath.startsWith("/admin") || 
            currentPath.startsWith("/partner") ||
            currentPath.startsWith("/business-application") ||
            currentPath.startsWith("/delivery")) {
          return;
        }

        const userId = localStorage.getItem("userId") || null;
        const sessionId = sessionStorage.getItem("sessionId") || generateSessionId();
        if (!sessionStorage.getItem("sessionId")) {
          sessionStorage.setItem("sessionId", sessionId);
        }

        if (import.meta.env.DEV) {
          console.debug("[VISITOR] Tracking visitor", {
            userId,
            sessionId,
            page: currentPath,
            userAgent: navigator.userAgent,
            referrer: document.referrer,
          });
        }

        await api.post("/api/track-visitor", {
          userId,
          sessionId,
          page: currentPath,
          userAgent: navigator.userAgent,
          referrer: document.referrer,
        });
      } catch (error) {
        console.log("Visitor tracking error (non-critical):", error);
      }
    };

    trackVisitor();
  }, []);

  return (
    <TooltipProvider>
      <GlobalLoadingSpinner isVisible={showLoadingSpinner} />
      <Toaster />
      <NotificationsWrapper />
      {!/^\/(admin|partner|delivery)(\/|$)/.test(window.location.pathname) && <CustomerInvitation />}
      <ReferralBonusToastListener />
      <Router />
    </TooltipProvider>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <DeliveryLocationProvider>
        <AppContent />
      </DeliveryLocationProvider>
    </QueryClientProvider>
  );
}

// Helper to generate unique session ID
function generateSessionId(): string {
  return `session-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

export default App;
