import { useRegistration } from "@/lib/useRegistration";
import { PartnerCommissionDocuments } from "@/components/PartnerCommissionDocuments";
import {orderMilestones,orderStatusLabel} from '@/lib/orderPresentation';
import { useQuery, useMutation } from "@tanstack/react-query";
import {Commerce} from "@/components/DirectCommerce";
import {DirectJourneys} from "@/components/DirectJourneys";
import api from "@/lib/apiClient";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Package, DollarSign, Clock, CheckCircle, Bell, Wifi, WifiOff, TrendingUp, Calendar, UserCircle, LogOut, Store, UtensilsCrossed, ToggleLeft, ToggleRight, Repeat, Truck, Loader2, Star, MapPin, Phone, AlertCircle, Sun, Moon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@/components/ui/accordion";
import { format, startOfMonth, endOfMonth, subMonths, parse, isBefore, subHours, isAfter } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";
import { usePartnerNotifications } from "@/hooks/usePartnerNotifications";
import { useWakeLock } from "@/hooks/useWakeLock";
import PartnerNotificationBell from "@/components/PartnerNotificationBell";
import { formatTime12Hour, formatDeliveryTime, formatSlotRange } from "@shared/timeFormatter";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import type { Chef, Product, Order, Category } from "@shared/schema"; // Assuming Order type is defined in schema
import { usePushNotifications } from "@/hooks/usePushNotifications";
import PartnerHybridOrderControls from "@/components/PartnerHybridOrderControls";
import { createHybridIntentStore } from "@/lib/hybridDeliveryIntent";

import type { InstantOrderApproval } from "@shared/instantOrderApproval";
type PartnerDashboardOrder = Order & {
  hybridDeliveryVersion?: 1;
  partnerTotal?: number | null;
  instantApproval?: InstantOrderApproval;
};

const hasImage = (url: string | null | undefined): url is string =>
  typeof url === "string" && url.trim().length > 0;

// Helper function to get slot info
const getSlotInfo = (slotId: string, slots: any[]): { label: string; startTime: string; endTime: string } | null => {
  if (!slotId) return null;
  const slot = slots.find(s => s.id === slotId);
  return slot ? { label: slot.label, startTime: slot.startTime, endTime: slot.endTime } : null;
};

export default function PartnerDashboard() {
  const registrationOptions = useRegistration();
  const partnerToken = localStorage.getItem("partnerToken");
  const chefName = localStorage.getItem("partnerChefName");
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const { wsConnected, newOrdersCount, paymentPreAlerts, requestNotificationPermission, clearNewOrdersCount, disconnect } = usePartnerNotifications();
  const [selectedTab, setSelectedTab] = useState("dashboard");
  const [openingMenuEditor, setOpeningMenuEditor] = useState(false);
  const [hybridIntents] = useState(createHybridIntentStore);
  const [chefId] = useState<string | null>(() => {
    try {
      const token = localStorage.getItem("partnerToken");
      if (!token) return null;
      return JSON.parse(atob(token.split('.')[1])).chefId || null;
    } catch {
      return localStorage.getItem("partnerChefId");
    }
  });
  const { registerPush: registerChefPush } = usePushNotifications(chefId, "chef");

  useEffect(() => {
    if (chefId) {
      const timer = setTimeout(() => { registerChefPush(); }, 2000);
      return () => clearTimeout(timer);
    }
  }, [chefId]);
  
  const [currentTime, setCurrentTime] = useState(new Date());
  const { isSupported: isWakeLockSupported, isAwake, toggleWakeLock } = useWakeLock();
  
  const [openCategories, setOpenCategories] = useState<string[]>([]);

  const handleLogout = () => {
    hybridIntents.clearAll();
    // Gracefully disconnect WebSocket
    disconnect();

    // Clear partner specific local storage items
    localStorage.removeItem("partnerToken");
    localStorage.removeItem("partnerChefName");
    localStorage.removeItem("partnerChefId");
    localStorage.removeItem("partnerChefTheme");

    // Clear any cached partner queries
    queryClient.removeQueries({ queryKey: ["/api/partner"] });
    queryClient.removeQueries({ queryKey: ["/api/chefs"] });

    // Stop polling
    queryClient.clear();

    toast({
      title: "Logged out successfully"
    });

    setLocation("/partner/login");
  };

  // Update current time every minute for prepare button logic
  useEffect(() => {
    setCurrentTime(new Date());
    const interval = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000); // Update every minute
    return () => clearInterval(interval);
  }, []);

  // Add automatic token refresh for partners
  useEffect(() => {
    const refreshToken = async () => {
      try {
        const response = await api.post("/api/partner/auth/refresh");
        if (response.data && response.data.accessToken) {
          localStorage.setItem("partnerToken", response.data.accessToken);
          console.log("✅ Partner token refreshed successfully");
        }
      } catch (error) {
        console.error("❌ Token refresh failed:", error);
      }
    };

    // Refresh token every 6 days (before 7-day expiry)
    const tokenRefreshInterval = setInterval(refreshToken, 6 * 24 * 60 * 60 * 1000);

    return () => clearInterval(tokenRefreshInterval);
  }, []);


  useEffect(() => {
    requestNotificationPermission();
  }, []);

  // Clear new orders count when viewing the scheduled tab
  useEffect(() => {
    if (selectedTab === "scheduled") {
      clearNewOrdersCount();
    }
  }, [selectedTab, clearNewOrdersCount]);

  const { data: metrics } = useQuery({
    queryKey: ["/api/partner/dashboard/metrics"],
    queryFn: async () => {
      const response = await api.get("/api/partner/dashboard/metrics");
      return response.data;
    },
    staleTime: 60000, // WS invalidates this on order events; 60s prevents redundant refetches
  });

  const { data: orders = [], isLoading: ordersLoading } = useQuery<PartnerDashboardOrder[]>({
    queryKey: ["/api/partner/orders"],
    queryFn: async ({ signal }) => {
      const response = await api.get("/api/partner/orders", { signal });
      const allOrders = response.data;
      console.log(`📦 Partner Dashboard - Received ${allOrders.length} orders:`,
        allOrders.map((o: any) => ({ id: o.id.slice(0, 8), status: o.status, assignedTo: o.assignedTo }))
      );
      // Sort by latest first
      return allOrders.sort((a: any, b: any) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    },
    refetchInterval: 120000, // reduced from 30s to 2min — WebSocket is primary; this is a safety-net fallback
  });

  // Fetch subscription orders for the chef panel
  const { data: subscriptions = [], isLoading: subscriptionsLoading } = useQuery({
    queryKey: ["/api/partner/subscriptions"],
    queryFn: async () => {
      const response = await api.get("/api/partner/subscriptions");
      const data = response.data;
      console.log(`📦 Partner - Received ${data.length} subscriptions:`, data);
      return data;
    },
    staleTime: 60000, // Subscription list changes infrequently; WS invalidates on updates
  });


  const getPartnerTotal = (order: { partnerTotal?: number | null }) =>
    order.partnerTotal == null ? "Needs Review" : `₹${order.partnerTotal}`;

  const { data: incomeReport } = useQuery({
    queryKey: ["/api/partner/income-report"],
    queryFn: async () => {
      const response = await api.get("/api/partner/income-report");
      return response.data;
    },
    staleTime: 60000, // Summary report — not live state; invalidated by mutations when needed
  });

  const { data: deliverySlots = [] } = useQuery<any[]>({
    queryKey: ["/api/delivery-slots"],
  });

  const { data: rotiSettings } = useQuery({
    queryKey: ["/api/roti-settings"],
    queryFn: async () => {
      const response = await api.get("/api/roti-settings");
      return response.data;
    },
  });

  const { data: chefDetails } = useQuery<Chef>({
    queryKey: ["/api/partner/chef"],
    queryFn: async () => {
      const response = await api.get("/api/partner/chef");
      return response.data;
    },
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["/api/categories"],
    queryFn: async () => {
      const response = await api.get("/api/categories");
      return response.data;
    },
  });

  const { data: products = [] } = useQuery<(Product & { businessType?: string; variants?: { id: string; name: string; price: number; hotelPrice?: number }[] })[]>({
    queryKey: ["/api/partner/products"],
    queryFn: async () => {
      const response = await api.get("/api/partner/products");
      return response.data;
    },
  });

  // Sync openCategories when categories are loaded
  useEffect(() => {
    if (categories.length > 0) {
      setOpenCategories(categories.map((c: any) => `category-${c.id}`));
    } else if (categories.length === 0 && products.length > 0) {
      setOpenCategories(["category-all"]);
    }
  }, [categories, products.length]);

  // Subscription deliveries for the partner
  const { data: subscriptionDeliveries, isLoading: subscriptionDeliveriesLoading } = useQuery({
    queryKey: ["/api/partner/subscription-deliveries"],
    queryFn: async () => {
      const response = await api.get("/api/partner/subscription-deliveries");
      return response.data;
    },
    staleTime: 60000, // Delivery log changes are mutation-driven; WS invalidates on updates
  });

  // Update subscription delivery status mutation
  const updateSubscriptionStatusMutation = useMutation({
    mutationFn: async ({ subscriptionId, status }: { subscriptionId: string; status: string }) => {
      const response = await api.patch(`/api/partner/subscription-deliveries/${subscriptionId}/status`, { status });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/partner/subscription-deliveries"] });
      toast({
        title: "Status updated",
        description: "Subscription delivery status has been updated",
      });
    },
    onError: () => {
      toast({
        title: "Update failed",
        description: "Failed to update delivery status",
        variant: "destructive",
      });
    },
  });

  const { data: preorderSettings } = useQuery({
    queryKey: ["/api/partner/preorder-settings"],
    queryFn: async () => {
      const response = await api.get("/api/partner/preorder-settings");
      return response.data;
    },
  });

  const updatePreorderSettingsMutation = useMutation({
    mutationFn: async (data: { nextDayPreorderOpensAt: string }) => {
      const response = await api.patch("/api/partner/preorder-settings", data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/partner/preorder-settings"] });
      toast({
        title: "Settings updated",
        description: "Pre-order settings saved successfully.",
      });
    },
  });

  // Permanent open/close toggle — writes isActive to DB
  const toggleChefStatusMutation = useMutation({
    mutationFn: async (isActive: boolean) => {
      const response = await api.patch("/api/partner/chef/status", { isActive });
      return response.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/partner/chef"] });
      toast({
        title: data.isActive ? "Restaurant Open" : "Restaurant Closed",
        description: data.isActive
          ? "Customers can now place orders."
          : "Customers can still browse your menu but cannot order.",
      });
    },
    onError: () => {
      toast({
        title: "Failed to update status",
        description: "Please try again",
        variant: "destructive",
      });
    },
  });

  // manualAction kept for schedule-aware temporary override (used by auto-schedule watcher)
  const manualActionMutation = useMutation({
    mutationFn: async (manualAction: "close_for_today" | "open_now") => {
      const response = await api.patch("/api/partner/chef/status", { manualAction });
      return response.data;
    },
    onSuccess: (data, manualAction) => {
      queryClient.invalidateQueries({ queryKey: ["/api/partner/chef"] });
      if (manualAction === "close_for_today") {
        toast({
          title: "Restaurant Closed",
          description: "Customers can still browse your menu. Will reopen automatically per schedule.",
        });
      } else {
        toast({
          title: "Restaurant Open",
          description: "Customers can now place orders.",
        });
      }
    },
    onError: () => {
      toast({
        title: "Action failed",
        description: "Failed to apply the action. Please try again.",
        variant: "destructive",
      });
    },
  });

  const toggleProductAvailabilityMutation = useMutation({
    mutationFn: async ({ productId, isAvailable }: { productId: string; isAvailable: boolean }) => {
      const response = await api.patch(`/api/partner/products/${productId}/availability`, { isAvailable });
      return response.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/partner/products"] });
      toast({
        title: data.isAvailable ? "Item is now available" : "Item is now unavailable",
        description: data.isAvailable
          ? `${data.name} can now be ordered by customers`
          : `${data.name} will appear as unavailable`,
      });
    },
    onError: () => {
      toast({
        title: "Failed to update item",
        description: "Please try again",
        variant: "destructive",
      });
    },
  });

  const updateProductFulfillmentModeMutation = useMutation({
    mutationFn: async ({ productId, fulfillmentMode }: { productId: string; fulfillmentMode: string }) => {
      const response = await api.patch(`/api/partner/products/${productId}/fulfillment-mode`, { fulfillmentMode });
      return response.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/partner/products"] });
      toast({
        title: "Mode updated",
        description: `${data.name} fulfillment mode set to ${data.fulfillmentMode}`,
      });
    },
    onError: () => {
      toast({
        title: "Failed to update item",
        description: "Please try again",
        variant: "destructive",
      });
    },
  });

  const acceptOrderMutation = useMutation({
    mutationFn: async (orderId: string) => {
      const response = await api.post(`/api/partner/orders/${orderId}/accept`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/partner/orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/partner/dashboard/metrics"] });
      queryClient.invalidateQueries({ queryKey: ["/api/partner/income-report"] });
      toast({
        title: "Order accepted",
        description: "Order has been accepted and confirmed",
      });
    },
  });

  const rejectOrderMutation = useMutation({
    mutationFn: async ({ orderId, reason }: { orderId: string; reason: string }) => {
      const response = await api.post(`/api/partner/orders/${orderId}/reject`, { reason });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/partner/orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/partner/dashboard/metrics"] });
      toast({
        title: "Order rejected",
        description: "Order has been rejected",
      });
    },
    onError: () => {
      toast({
        title: "Rejection failed",
        description: "Failed to reject order",
        variant: "destructive",
      });
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: async ({ orderId, status }: { orderId: string; status: string }) => {
      const response = await api.patch(`/api/partner/orders/${orderId}/status`, { status });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/partner/orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/partner/dashboard/metrics"] });
      queryClient.invalidateQueries({ queryKey: ["/api/partner/income-report"] });
      toast({
        title: "Order updated",
        description: "Order status has been updated successfully",
      });
    },
    onError: () => {
      toast({
        title: "Update failed",
        description: "Failed to update order status",
        variant: "destructive",
      });
    },
  });

  // ── Availability tab hooks ──────────────────────────────────────────────
  const { data: availabilityData, refetch: refetchAvailability } = useQuery({
    queryKey: ["/api/partner/chef/availability"],
    queryFn: () => api.get("/api/partner/chef/availability").then(r => r.data),
    enabled: selectedTab === "availability",
  });
  const markUnavailableTodayMutation = useMutation({
    mutationFn: () => api.patch("/api/partner/chef/availability", { subscriptionAvailabilityStatus: "unavailable_today" }).then(r => r.data),
    onSuccess: () => { refetchAvailability(); toast({ title: "Marked unavailable today" }); },
    onError: () => toast({ title: "Failed to update availability", variant: "destructive" }),
  });
  const markAvailableMutation = useMutation({
    mutationFn: () => api.patch("/api/partner/chef/availability", { subscriptionAvailabilityStatus: "available" }).then(r => r.data),
    onSuccess: () => { refetchAvailability(); toast({ title: "Marked as available" }); },
    onError: () => toast({ title: "Failed to update availability", variant: "destructive" }),
  });
  const setOnLeaveMutation = useMutation({
    mutationFn: (data: { leaveStartDate: string; leaveEndDate: string }) =>
      api.patch("/api/partner/chef/availability", { subscriptionAvailabilityStatus: "on_leave", ...data }).then(r => r.data),
    onSuccess: () => { refetchAvailability(); toast({ title: "Leave period set" }); },
    onError: () => toast({ title: "Failed to set leave period", variant: "destructive" }),
  });
  const [leaveStartInput, setLeaveStartInput] = useState("");
  const [leaveEndInput, setLeaveEndInput] = useState("");
  const [leaveValidationError, setLeaveValidationError] = useState("");

  const getStatusColor = (status: string) => {
    switch (status) {
      case "pending":
        return "bg-yellow-100 text-yellow-800";
      case "confirmed":
        return "bg-orange-100 text-orange-800";
      case "accepted_by_chef":
        return "bg-sky-100 text-sky-800";
      case "preparing":
        return "bg-blue-100 text-blue-800";
      case "prepared":
        return "bg-indigo-100 text-indigo-800";
      case "accepted_by_delivery":
        return "bg-purple-100 text-purple-800";
      case "out_for_delivery":
        return "bg-fuchsia-100 text-fuchsia-800";
      case "delivered":
      case "completed":
        return "bg-green-100 text-green-800";
      case "cancelled":
        return "bg-red-100 text-red-800";
      default:
        return "bg-slate-100 text-slate-800";
    }
  };

  // Helper function to check if a scheduled order can have the prepare button enabled
  // Prepare button should be enabled starting from configured hours before the scheduled delivery time
  // Once enabled, it remains enabled until the chef accepts the order
  const canEnablePrepareButton = (order: Order): boolean => {
    if (!order.deliveryTime || order.status !== "confirmed") {
      return false;
    }

    const prepareWindowHours = rotiSettings?.prepareWindowHours ?? 2;

    try {
      // 1. Parse delivery time (HH:mm)
      const [hours, minutes] = order.deliveryTime.split(":").map(Number);
      if (isNaN(hours) || isNaN(minutes)) return false;

      // 2. Build the target delivery date object
      // If deliveryDate is missing, we can't safely calculate the window
      if (!order.deliveryDate) return false;

      // Parse YYYY-MM-DD into a local date object at the specific delivery time
      const [year, month, day] = order.deliveryDate.split("-").map(Number);
      const deliveryDateTime = new Date(year, month - 1, day, hours, minutes, 0, 0);

      // 3. Calculate when the "Accept" button should unlock
      const windowStartTime = subHours(deliveryDateTime, prepareWindowHours);
      
      // 4. Current time for comparison
      const now = new Date();

      // 5. Logic:
      // - Unlock if 'now' is after 'windowStartTime'
      // - ALSO unlock if the order is for TODAY and we are already past the delivery time (fallback)
      const isWithinWindow = isAfter(now, windowStartTime) || now.getTime() === windowStartTime.getTime();
      
      // 6. Detailed Logging for debugging
      console.log(`[PREPARE CHECK] Order ${order.id.slice(0, 8)}:`, {
        delivery: format(deliveryDateTime, "yyyy-MM-dd HH:mm"),
        unlocksAt: format(windowStartTime, "yyyy-MM-dd HH:mm"),
        current: format(now, "yyyy-MM-dd HH:mm"),
        isWithinWindow
      });

      return isWithinWindow;
    } catch (error) {
      console.error("[PREPARE ERROR]", error);
      return false;
    }
  };

  // Get scheduled orders (orders with deliveryTime)
  const scheduledOrders = (orders || []).filter((order: Order) => order.deliveryTime);
  const regularOrders = (orders || []).filter((order: Order) => !order.deliveryTime);

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950">
      {/* Mobile Header */}
      <header className="bg-white dark:bg-slate-800 border-b sticky top-0 z-40">
        <div className="px-3 md:px-6 py-3 md:py-4">
          {/* Chef Name & Status Row */}
          <div className="flex items-center justify-between gap-2 mb-3 md:mb-0">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <h1 className="text-sm md:text-xl font-bold text-foreground truncate">
                {chefName}
              </h1>
              <div
                className={`flex items-center gap-1.5 px-2 py-1 rounded-full border transition-all flex-shrink-0 ${(chefDetails as any)?.isCurrentlyOpen
                  ? "bg-green-50 dark:bg-green-950 border-green-500"
                  : "bg-red-50 dark:bg-red-950 border-red-500"
                  }`}
              >
                <Store className={`h-3 w-3 ${(chefDetails as any)?.isCurrentlyOpen ? "text-green-600" : "text-red-600"}`} />
                <span className={`text-xs font-medium ${(chefDetails as any)?.isCurrentlyOpen ? "text-green-700 dark:text-green-400" : "text-red-700 dark:text-red-400"}`}>
                  {(chefDetails as any)?.isCurrentlyOpen ? "OPEN" : "CLOSED"}
                </span>
                {/* Switch uses manualAction — leaves isActive=true so chef stays visible on homepage.
                    checked state reads isCurrentlyOpen (computed: schedule + manual override) */}
                <Switch
                  checked={(chefDetails as any)?.isCurrentlyOpen ?? true}
                  onCheckedChange={(checked) =>
                    manualActionMutation.mutate(checked ? "open_now" : "close_for_today")
                  }
                  disabled={manualActionMutation.isPending}
                  data-testid="switch-chef-status"
                />
                {manualActionMutation.isPending && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
              </div>
            </div>
            <div className="flex items-center gap-1">
              {/* Wake Lock Toggle */}
              {isWakeLockSupported && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={toggleWakeLock}
                  className={`h-8 hidden md:flex items-center gap-1 text-xs border ${isAwake
                      ? "border-orange-300 text-orange-600 bg-orange-50 dark:bg-orange-950/30"
                      : "text-muted-foreground"
                    }`}
                  data-testid="button-wakelock"
                >
                  {isAwake ? <Sun className="h-3 w-3" /> : <Moon className="h-3 w-3" />}
                  {isAwake ? "Awake" : "Sleep OK"}
                </Button>
              )}

              {/* Real-time Partner Notification Bell and Live Indicator */}
              <PartnerNotificationBell wsConnected={wsConnected} />
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setLocation("/partner/profile")}
                className="h-8 w-8 md:h-9 md:w-9"
                data-testid="button-profile"
              >
                <UserCircle className="h-4 w-4 md:h-5 md:w-5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleLogout}
                className="h-8 w-8 md:h-9 md:w-9"
                data-testid="button-logout"
              >
                <LogOut className="h-4 w-4 md:h-5 md:w-5" />
              </Button>
            </div>
          </div>

          {/* Removed mobile-only status row — indicators are now always in header */}

        </div>
      </header>

      {/* ✅ Persistent green pre-alert banners — one per pending payment, auto-dismissed on admin confirm */}
      {paymentPreAlerts.size > 0 && (
        <div className="sticky top-[57px] z-30 space-y-1">
          {Array.from(paymentPreAlerts.entries()).map(([orderId, shortId]) => (
            <div
              key={orderId}
              className="flex items-center gap-2 px-4 py-2.5 bg-green-500 text-white text-sm font-medium shadow-md"
            >
              <span className="text-base leading-none">🟢</span>
              <span>
                Payment submitted for order <strong>#{shortId}</strong> — awaiting admin verification. Stay ready!
              </span>
            </div>
          ))}
        </div>
      )}

      <main className="px-3 md:px-6 py-4 md:py-8">
        <Commerce partner/>
        <DirectJourneys partner/>
        <Tabs value={selectedTab} onValueChange={setSelectedTab} className="space-y-4 md:space-y-6">
          <TabsList className="grid w-full grid-cols-2 md:grid-cols-8 h-auto">
            <TabsTrigger value="dashboard" className="text-xs md:text-sm py-2">Dashboard</TabsTrigger>
            <TabsTrigger value="menu" className="text-xs md:text-sm py-2">Menu</TabsTrigger>
            <TabsTrigger value="scheduled" className="text-xs md:text-sm py-2 relative">
              <span className="hidden md:inline">Scheduled</span>
              <span className="md:hidden">Sched</span>
              {scheduledOrders.filter((o: Order) => o.status === "confirmed").length > 0 && (
                <Badge variant="destructive" className="absolute -top-1 -right-1 h-4 w-4 p-0 flex items-center justify-center text-xs">
                  {scheduledOrders.filter((o: Order) => o.status === "confirmed").length}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="orders" className="text-xs md:text-sm py-2">Orders</TabsTrigger>
            <TabsTrigger value="subscriptions" className="text-xs md:text-sm py-2 relative">
              <span className="hidden md:inline">Subscriptions</span>
              <span className="md:hidden">Subs</span>
              {(subscriptionDeliveries?.todayCount > 0 || subscriptions.length > 0) && (
                <Badge variant="destructive" className="absolute -top-1 -right-1 h-4 w-4 p-0 flex items-center justify-center text-xs">
                  {subscriptionDeliveries?.todayCount || subscriptions.length}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="income" className="text-xs md:text-sm py-2">Income</TabsTrigger>
            <TabsTrigger value="compliance" className="text-xs md:text-sm py-2">🛡️ <span className="hidden md:inline ml-1">Compliance</span></TabsTrigger>
            <TabsTrigger value="availability" className="text-xs md:text-sm py-2">Availability</TabsTrigger>
          </TabsList>

          <TabsContent value="dashboard" className="space-y-4 md:space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-4">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs md:text-sm font-medium">Total Orders</CardTitle>
                  <Package className="h-3 w-3 md:h-4 md:w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-lg md:text-2xl font-bold">{metrics?.totalOrders || 0}</div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs md:text-sm font-medium">Revenue</CardTitle>
                  <DollarSign className="h-3 w-3 md:h-4 md:w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-lg md:text-2xl font-bold">₹{metrics?.totalRevenue || 0}</div>
                  {!!metrics?.unavailableManagedOrderCount && <p className="text-xs text-muted-foreground">Some agreed food amounts are unavailable.</p>}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs md:text-sm font-medium">Pending</CardTitle>
                  <Clock className="h-3 w-3 md:h-4 md:w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-lg md:text-2xl font-bold">{metrics?.pendingOrders || 0}</div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs md:text-sm font-medium">Completed</CardTitle>
                  <CheckCircle className="h-3 w-3 md:h-4 md:w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-lg md:text-2xl font-bold">{metrics?.completedOrders || 0}</div>
                </CardContent>
              </Card>
            </div>

            {/* Operating Hours card — always show when chef is admin-enabled */}
            {chefDetails?.isActive && (
              <Card className="border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/20">
                <CardHeader>
                  <CardTitle className="text-sm md:text-base flex items-center gap-2">
                    <Clock className="h-4 w-4" />
                    Operating Hours
                  </CardTitle>
                  <CardDescription>
                    {(chefDetails as any)?.autoScheduleEnabled 
                      ? `Open: ${(chefDetails as any)?.openingTime && (chefDetails as any)?.closingTime ? formatSlotRange((chefDetails as any).openingTime, (chefDetails as any).closingTime) : "Not configured"}`
                      : "Schedule not configured - always open"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {(chefDetails as any)?.autoScheduleEnabled && (
                    <div className="p-3 bg-white dark:bg-slate-800 rounded border border-blue-200 dark:border-blue-700">
                      <div className="flex items-center gap-2 mb-2">
                        <span className={`font-semibold ${(chefDetails as any)?.isCurrentlyOpen ? "text-green-600" : "text-red-600"}`}>
                          {(chefDetails as any)?.isCurrentlyOpen ? "🟢 OPEN NOW" : "🔴 CLOSED NOW"}
                        </span>
                      </div>
                      {!((chefDetails as any)?.isCurrentlyOpen) && (chefDetails as any)?.nextOpeningTime && (
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          Next opens at: <span className="font-semibold">{formatTime12Hour((chefDetails as any).nextOpeningTime)}</span>
                        </p>
                      )}
                      {(chefDetails as any)?.currentScheduleStatus === "manual_closed" && (
                        <p className="text-xs text-yellow-600 dark:text-yellow-400 mt-1">
                          ⏰ Manually closed — toggle OPEN above to reopen immediately, or wait for the schedule.
                        </p>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Configure your operating hours in your profile settings
                  </p>
                </CardContent>
              </Card>
            )}

            {/* Orders Section */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm md:text-base">Recent Orders</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3 md:space-y-4">
                  {orders && orders.length > 0 ? (
                    orders.slice(0, 5).map((order: any) => (
                      <div
                        key={order.id}
                        className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 p-3 md:p-4 bg-slate-50 dark:bg-slate-800 rounded-lg border border-border/50"
                        data-testid={`card-order-${order.id}`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-semibold text-xs md:text-sm">Order #{order.id.slice(0, 8)} {(order as {orderSource?:string}).orderSource==="WHATSAPP" && <span>· WhatsApp</span>}</p>
                            <Badge className={`${getStatusColor(orderMilestones(order).prepared && ["prepared","accepted_by_delivery"].includes(order.status) ? "prepared" : order.status)} text-xs`}>
                              {orderStatusLabel(order)}
                            </Badge>
                            {order.pickedUpAt && Number.isFinite(new Date(order.pickedUpAt).getTime()) && (
                              <span className="text-xs text-muted-foreground">Picked up {format(new Date(order.pickedUpAt), "MMM d, h:mm a")}</span>
                            )}
                            {order.requiresChefConfirmation && (
                              <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200 text-xs">
                                Late Pre-order
                              </Badge>
                            )}
                            {order.isReassigned && (
                              <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 text-xs" title="This order was reassigned to you">
                                Reassigned
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs md:text-sm text-muted-foreground mt-1">
                            {order.customerName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {format(new Date(order.createdAt), "MMM d, h:mm a")}
                          </p>
                          <div className="mt-2 text-xs space-y-0.5">
                            {(order.items as any[]).map((item, idx) => (
                              <div key={idx}>
                                <p className="text-muted-foreground">
                                  {item.name}{item.variantName ? ' · '+item.variantName : ''} x{item.quantity}
                                </p>
                                {item.specialInstructions && (
                                  <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 px-2 py-1.5 rounded mt-1 space-y-1">
                                    🍴 <span className="block font-semibold">Special Cooking Instructions</span><span className="block whitespace-pre-wrap break-words">{item.specialInstructions}</span>
                                  </p>
                                )}
                              </div>
                            ))}
                            {(order.items as any[]).length > 2 && (
                              <p className="text-muted-foreground text-xs">+{(order.items as any[]).length - 2} more</p>
                            )}
                          </div>
                          {order.assignedTo && order.deliveryPersonName && (
                            <Badge variant="outline" className="text-xs mt-2">
                              🚴 {order.deliveryPersonName}
                            </Badge>
                          )}
                          {/* Display the saved delivery schedule, independent of current slot labels. */}
                          {(order.deliveryTime || order.deliveryDate) && (
                            <p className="text-sm font-bold text-orange-600 bg-orange-50 dark:bg-orange-950 px-2 py-1 rounded inline-block mt-1">
                              Scheduled Delivery · {(() => {
                                const slotInfo = order.deliverySlotId ? getSlotInfo(order.deliverySlotId, deliverySlots) : null;
                                const timeText = order.deliveryTime ? formatTime12Hour(order.deliveryTime) : 'Time not recorded';
                                const dateText = order.deliveryDate ? (() => { const savedDate = new Date(order.deliveryDate.slice(0,10)+'T12:00:00Z'); return Number.isNaN(savedDate.getTime()) ? 'Date not recorded · ' : savedDate.toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'})+', '; })() : '';
                                return dateText + timeText;
                              })()}
                            </p>
                          )}
                        </div>
                        {order.hybridDeliveryVersion === 1 && (
                          <PartnerHybridOrderControls orderId={order.id} canAccept={!order.deliveryTime || canEnablePrepareButton(order)}
                            partnerToken={partnerToken} intents={hybridIntents} />
                        )}
                        {order.hybridDeliveryVersion !== 1 && (
                        <div className="flex items-center justify-between md:flex-col md:items-end gap-2 flex-wrap">
                          <p className="font-bold text-sm md:text-base">{getPartnerTotal(order)}</p>

                          <div className="flex gap-1 flex-wrap">
                            {order.paymentStatus === "confirmed" && order.status === "confirmed" && (
                              <>
                                {/* For scheduled orders, check if accept is enabled */}
                                {order.deliveryTime ? (
                                  <>
                                    <Button
                                      size="sm"
                                      onClick={() => acceptOrderMutation.mutate(order.id)}
                                      disabled={!canEnablePrepareButton(order) || acceptOrderMutation.isPending || rejectOrderMutation.isPending}
                                      variant="default"
                                      className="text-xs"
                                      data-testid={`button-accept-${order.id}`}
                                      title={!canEnablePrepareButton(order) ? "Will be enabled 2 hours before delivery" : ""}
                                    >
                                      {!canEnablePrepareButton(order) ? "🔒 Locked" : "Accept"}
                                    </Button>
                                    <Button
                                      size="sm"
                                      onClick={() => {
                                        const reason = window.prompt("Please provide a reason for rejection:");
                                        if (reason) {
                                          rejectOrderMutation.mutate({ orderId: order.id, reason });
                                        }
                                      }}
                                      disabled={acceptOrderMutation.isPending || rejectOrderMutation.isPending}
                                      variant="destructive"
                                      className="text-xs"
                                      data-testid={`button-reject-${order.id}`}
                                    >
                                      Reject
                                    </Button>
                                  </>
                                ) : (
                                  /* For non-scheduled orders, accept immediately */
                                  <>
                                    <Button
                                      size="sm"
                                      onClick={() => acceptOrderMutation.mutate(order.id)}
                                      disabled={acceptOrderMutation.isPending || rejectOrderMutation.isPending}
                                      variant="default"
                                      className="text-xs"
                                      data-testid={`button-accept-${order.id}`}
                                    >
                                      Accept
                                    </Button>
                                    <Button
                                      size="sm"
                                      onClick={() => {
                                        const reason = window.prompt("Please provide a reason for rejection:");
                                        if (reason) {
                                          rejectOrderMutation.mutate({ orderId: order.id, reason });
                                        }
                                      }}
                                      disabled={acceptOrderMutation.isPending || rejectOrderMutation.isPending}
                                      variant="destructive"
                                      className="text-xs"
                                      data-testid={`button-reject-${order.id}`}
                                    >
                                      Reject
                                    </Button>
                                  </>
                                )}
                              </>
                            )}
                            {order.status === "accepted_by_chef" && !order.assignedTo && (
                              <Badge variant="secondary" className="text-xs">
                                Waiting for delivery
                              </Badge>
                            )}
                            {order.status === "accepted_by_chef" && (
                              <div className="flex flex-col gap-1 w-full">
                                {order.assignedTo && order.deliveryPersonName && (
                                  <Badge variant="outline" className="text-xs">
                                    🚴 {order.deliveryPersonName}
                                  </Badge>
                                )}
                                <Button
                                  size="sm"
                                  onClick={() => updateStatusMutation.mutate({ orderId: order.id, status: "prepared" })}
                                  disabled={updateStatusMutation.isPending}
                                  variant="default"
                                  className="text-xs"
                                >
                                  Mark Ready
                                </Button>
                              </div>
                            )}
                            {order.status === "accepted_by_delivery" && !orderMilestones(order).prepared && (
                              <Button
                                size="sm"
                                onClick={() => updateStatusMutation.mutate({ orderId: order.id, status: "prepared" })}
                                disabled={updateStatusMutation.isPending}
                                variant="default"
                                className="text-xs"
                              >
                                Mark Ready
                              </Button>
                            )}
                          </div>
                        </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="text-center text-muted-foreground py-8 text-xs">No orders yet</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="menu" className="space-y-4">
            <div className="mb-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg md:text-xl font-bold flex items-center gap-2">
                  <UtensilsCrossed className="h-5 w-5 text-primary" />
                  Menu Items
                </h2>
                <div className="text-xs md:text-sm font-medium bg-primary/10 text-primary px-3 py-1 rounded-full">
                  {products.filter(p => p.isAvailable).length} / {products.length} available
                </div>
              </div>
              
              {(registrationOptions.partner || registrationOptions.resume) && <Button
                type="button" variant="outline" className="mt-3 min-h-11" disabled={openingMenuEditor}
                onClick={async () => {
                  setOpeningMenuEditor(true);
                  try {
                    const { data } = await api.post<{ handoff: string }>("/api/partner/onboarding/handoff");
                    if (!/^[a-f0-9]{64}$/.test(data.handoff)) throw new Error("Menu setup link unavailable.");
                    window.location.assign("/business-application?section=menu#handoff=" + data.handoff);
                  } catch {
                    toast({ title: "Could not open the menu editor", description: "Sign in again or check whether this kitchen has an O1 application.", variant: "destructive" });
                    setOpeningMenuEditor(false);
                  }
                }}>Add or edit dishes</Button>}
              {preorderSettings && (
                <div className="mt-6 mb-6 p-5 border border-primary/20 rounded-xl bg-gradient-to-r from-primary/5 to-transparent flex flex-col sm:flex-row sm:items-center justify-between gap-5 shadow-sm hover:shadow-md transition-shadow duration-300">
                  <div className="flex items-start gap-3 flex-1">
                    <div className="p-2.5 bg-primary/10 rounded-lg shrink-0 mt-0.5">
                      <Calendar className="w-5 h-5 text-primary" />
                    </div>
                    <div>
                      <h4 className="font-semibold text-base text-slate-900">Next-day pre-orders open at</h4>
                      <p className="text-sm text-slate-500 mt-1 leading-relaxed">
                        Tomorrow's menu becomes available to customers at this time.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center bg-white rounded-lg border shadow-sm overflow-hidden w-full sm:w-auto focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-1 transition-all">
                    <div className="px-3 bg-slate-50 border-r py-2.5 flex items-center justify-center shrink-0">
                      <Clock className="w-4 h-4 text-slate-500" />
                    </div>
                    <Input 
                      type="time" 
                      defaultValue={preorderSettings.nextDayPreorderOpensAt || "22:00"}
                      onChange={(e) => {
                        if (e.target.value) {
                          updatePreorderSettingsMutation.mutate({ nextDayPreorderOpensAt: e.target.value });
                        }
                      }}
                      className="w-full sm:w-32 border-0 focus-visible:ring-0 focus-visible:ring-offset-0 shadow-none font-medium text-center sm:text-left text-base bg-transparent py-2.5"
                    />
                  </div>
                </div>
              )}
            </div>

            {products.length > 0 ? (
              <Accordion type="multiple" value={openCategories} onValueChange={setOpenCategories} className="w-full space-y-4">
                {(categories.length > 0 
                  ? categories.filter(c => products.some(p => p.categoryId === c.id))
                  : [{ id: 'all', name: 'All Items' }] // Fallback if categories not loaded
                ).map((category) => {
                  const categoryProducts = categories.length > 0 
                    ? products.filter(p => p.categoryId === category.id)
                    : products;
                    
                  if (categoryProducts.length === 0) return null;
                  
                  return (
                    <AccordionItem key={category.id} value={`category-${category.id}`} className="border rounded-lg bg-card px-2 md:px-4">
                      <AccordionTrigger className="hover:no-underline py-3 md:py-4">
                        <div className="flex items-center gap-2">
                          <h3 className="text-base md:text-lg font-bold text-slate-800 dark:text-slate-200">
                            {category.name}
                          </h3>
                          <Badge variant="secondary" className="text-xs rounded-full">
                            {categoryProducts.length}
                          </Badge>
                        </div>
                      </AccordionTrigger>
                      <AccordionContent className="pt-2 pb-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
                        {categoryProducts.map((product) => (
                          <Card
                    key={product.id}
                    className={`overflow-hidden transition-all hover:shadow-lg ${product.isAvailable
                      ? "bg-white dark:bg-slate-800"
                      : "opacity-60"
                      }`}
                    data-testid={`card-product-${product.id}`}
                  >
                    <div className="relative h-40 sm:h-48 overflow-hidden">
                      {hasImage(product.image) ? (
                        <img
                          src={product.image}
                          alt={product.name}
                          className={`w-full h-full object-cover ${!product.isAvailable ? "grayscale" : ""}`}
                        />
                      ) : (
                        <div className={`w-full h-full bg-muted flex items-center justify-center ${!product.isAvailable ? "opacity-60" : ""}`}>
                          <UtensilsCrossed className="h-10 w-10 text-muted-foreground" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />

                      {/* Offer Badge */}
                      {product.offerPercentage > 0 && (
                        <div className="absolute top-2 left-2 bg-blue-600 text-white text-xs font-bold px-2 py-1 rounded">
                          ₹{product.offerPercentage} OFF
                        </div>
                      )}

                      {/* Veg/Non-Veg indicator */}
                      <div className="absolute top-2 right-2">
                        <div className={`w-5 h-5 border-2 ${product.isVeg ? 'border-green-600' : 'border-red-600'} bg-white rounded-sm flex items-center justify-center`}>
                          <div className={`w-2.5 h-2.5 rounded-full ${product.isVeg ? 'bg-green-600' : 'bg-red-600'}`} />
                        </div>
                      </div>

                      {/* Rating */}
                      <div className="absolute bottom-2 left-2">
                        <Badge className="bg-green-600 text-white border-0 text-xs">
                          <Star className="h-3 w-3 fill-current mr-0.5" />
                          {parseFloat(product.rating).toFixed(1)}
                        </Badge>
                      </div>

                      {/* Stock Badge */}
                      <div className="absolute bottom-2 right-2">
                        {product.stockQuantity <= product.lowStockThreshold && (
                          <Badge variant="outline" className="bg-orange-50 text-orange-600 border-orange-600 text-xs">
                            ⚠️ Low Stock
                          </Badge>
                        )}
                      </div>

                      {/* Unavailable overlay */}
                      {!product.isAvailable && (
                        <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                          <Badge variant="destructive" className="text-sm">
                            Unavailable
                          </Badge>
                        </div>
                      )}
                    </div>

                    <div className="p-3 md:p-4">
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <h3 className={`font-bold text-base md:text-lg line-clamp-1 ${!product.isAvailable ? "text-muted-foreground" : ""}`}>
                          {product.name}
                        </h3>
                        <div className="flex flex-col items-end gap-1 flex-shrink-0">
                          <Switch
                            checked={product.isAvailable}
                            onCheckedChange={(checked) =>
                              toggleProductAvailabilityMutation.mutate({
                                productId: product.id,
                                isAvailable: checked
                              })
                            }
                            disabled={toggleProductAvailabilityMutation.isPending}
                            data-testid={`switch-product-${product.id}`}
                          />
                          <span className={`text-xs font-semibold ${product.isAvailable ? "text-green-600" : "text-red-600"}`}>
                            {product.isAvailable ? "ON" : "OFF"}
                          </span>
                        </div>
                      </div>

                      <p className="text-sm text-muted-foreground line-clamp-2 mb-3">
                        {product.description}
                      </p>

                      <div className="flex items-center justify-between">
                        <div>
                          {product.businessType === "restaurant" ? <div className="space-y-1 text-sm">
                            <p>Agreed payout {product.hotelPrice > 0 ? `₹${product.hotelPrice}` : "Under review"}</p>
                            <p>Customer listing ₹{product.price}</p>
                            {product.variants?.map((size: { id: string; name: string; price: number; hotelPrice?: number }) =>
                              <p key={size.id}>{size.name} · {size.hotelPrice ? `₹${size.hotelPrice} payout` : "Payout under review"} · ₹{size.price} listing</p>)}
                          </div> : product.offerPercentage > 0 ? (
                            <div className="flex flex-col">
                              <span className="text-xs line-through text-muted-foreground">
                                ₹{product.hotelPrice || product.price}
                              </span>
                              <span className="font-bold text-lg text-green-600">
                                ₹{Math.max(0,(product.hotelPrice || product.price)-product.offerPercentage)}
                              </span>
                            </div>
                          ) : (
                            <span className="font-bold text-lg text-primary">
                              ₹{product.hotelPrice || product.price}
                            </span>
                          )}
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-muted-foreground">Stock</p>
                          <p className="text-sm font-semibold">
                            {product.stockQuantity} units
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t">
                        <span className="text-xs text-muted-foreground">
                          ({product.reviewCount} reviews)
                        </span>
                        
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-muted-foreground">Mode:</span>
                          <Select
                            value={(product as any).fulfillmentMode || "inherit"}
                            onValueChange={(value) => 
                              updateProductFulfillmentModeMutation.mutate({
                                productId: product.id,
                                fulfillmentMode: value
                              })
                            }
                            disabled={updateProductFulfillmentModeMutation.isPending}
                          >
                            <SelectTrigger className="h-7 text-xs w-[100px]">
                              <SelectValue placeholder="Mode" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="inherit">Inherit</SelectItem>
                              <SelectItem value="instant">Instant</SelectItem>
                              <SelectItem value="preorder">Pre-order</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </div>
                  </Card>
                ))}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  );
                })}
              </Accordion>
            ) : (
              <div className="text-center py-12 text-muted-foreground">
                <UtensilsCrossed className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>No menu items found</p>
                <p className="text-sm">Contact admin to add items to your menu</p>
              </div>
            )}
          </TabsContent>

          <TabsContent value="orders" className="space-y-4 md:space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm md:text-base">Regular Orders</CardTitle>
                <CardDescription>Non-scheduled delivery orders</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3 md:space-y-4">
                  {orders.filter(order => order.status === "pending" && order.instantApproval).map(order => (
                    <div key={order.id} className="space-y-2 rounded-md border p-3 text-sm">
                      <p className="font-medium">Availability for order #{order.id}</p>
                      <p>{order.instantApproval?.paymentVerified ? "Payment verified" : "Payment verification pending"}</p>
                      {order.instantApproval?.partner === "waiting" ? (
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" disabled={acceptOrderMutation.isPending || rejectOrderMutation.isPending}
                            onClick={() => acceptOrderMutation.mutate(order.id)}>Accept availability</Button>
                          <Button size="sm" variant="outline" disabled={acceptOrderMutation.isPending || rejectOrderMutation.isPending}
                            onClick={() => rejectOrderMutation.mutate({ orderId: order.id, reason: "Kitchen unavailable" })}>Reject order</Button>
                        </div>
                      ) : order.instantApproval?.partner === "accepted" ? <p>Availability confirmed. Do not prepare until released.</p> : null}
                    </div>
                  ))}
                  {regularOrders && regularOrders.length > 0 ? (
                    regularOrders.map((order: any) => (
                      <div
                        key={order.id}
                        className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 p-3 md:p-4 bg-slate-50 dark:bg-slate-800 rounded-lg border border-border/50"
                        data-testid={`card-order-${order.id}`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-semibold text-xs md:text-sm">Order #{order.id.slice(0, 8)} {(order as {orderSource?:string}).orderSource==="WHATSAPP" && <span>· WhatsApp</span>}</p>
                            <Badge className={`${getStatusColor(orderMilestones(order).prepared && ["prepared","accepted_by_delivery"].includes(order.status) ? "prepared" : order.status)} text-xs`}>
                              {orderStatusLabel(order)}
                            </Badge>
                            {order.pickedUpAt && Number.isFinite(new Date(order.pickedUpAt).getTime()) && (
                              <span className="text-xs text-muted-foreground">Picked up {format(new Date(order.pickedUpAt), "MMM d, h:mm a")}</span>
                            )}
                            {order.requiresChefConfirmation && (
                              <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200 text-xs">
                                Late Pre-order
                              </Badge>
                            )}
                            {order.isReassigned && (
                              <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 text-xs" title="This order was reassigned to you">
                                Reassigned
                              </Badge>
                            )}
                            <Badge variant={order.paymentStatus === "confirmed" ? "default" : "secondary"} className="text-xs">
                              {order.paymentStatus}
                            </Badge>
                          </div>
                          <p className="text-xs md:text-sm text-muted-foreground mt-1">
                            {order.customerName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {format(new Date(order.createdAt), "MMM d, h:mm a")}
                          </p>
                          <div className="mt-2 text-xs space-y-0.5">
                            {(order.items as any[]).map((item, idx) => (
                              <div key={idx}>
                                <p className="text-muted-foreground">
                                  {item.name}{item.variantName ? ' · '+item.variantName : ''} x{item.quantity}
                                </p>
                                {item.specialInstructions && (
                                  <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 px-2 py-1.5 rounded mt-1 space-y-1">
                                    🍴 <span className="block font-semibold">Special Cooking Instructions</span><span className="block whitespace-pre-wrap break-words">{item.specialInstructions}</span>
                                  </p>
                                )}
                              </div>
                            ))}
                            {(order.items as any[]).length > 2 && (
                              <p className="text-muted-foreground text-xs">+{(order.items as any[]).length - 2} more</p>
                            )}
                          </div>
                          {order.assignedTo && order.deliveryPersonName && (
                            <Badge variant="outline" className="text-xs mt-2">
                              🚴 {order.deliveryPersonName}
                            </Badge>
                          )}
                          {/* Display the saved delivery schedule, independent of current slot labels. */}
                          {(order.deliveryTime || order.deliveryDate) && (
                            <p className="text-sm font-bold text-orange-600 bg-orange-50 dark:bg-orange-950 px-2 py-1 rounded inline-block mt-1">
                              Scheduled Delivery · {(() => {
                                const slotInfo = order.deliverySlotId ? getSlotInfo(order.deliverySlotId, deliverySlots) : null;
                                const timeText = order.deliveryTime ? formatTime12Hour(order.deliveryTime) : 'Time not recorded';
                                const dateText = order.deliveryDate ? (() => { const savedDate = new Date(order.deliveryDate.slice(0,10)+'T12:00:00Z'); return Number.isNaN(savedDate.getTime()) ? 'Date not recorded · ' : savedDate.toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'})+', '; })() : '';
                                return dateText + timeText;
                              })()}
                            </p>
                          )}
                        </div>
                        {order.hybridDeliveryVersion === 1 && (
                          <PartnerHybridOrderControls orderId={order.id} canAccept={!order.deliveryTime || canEnablePrepareButton(order)}
                            partnerToken={partnerToken} intents={hybridIntents} />
                        )}
                        {order.hybridDeliveryVersion !== 1 && (
                        <div className="flex items-center justify-between md:flex-col md:items-end gap-2 flex-wrap">
                          <p className="font-bold text-sm md:text-base">{getPartnerTotal(order)}</p>

                          <div className="flex gap-1 flex-wrap">
                            {order.paymentStatus === "confirmed" && order.status === "confirmed" && (
                              <>
                                {/* For scheduled orders, check if accept is enabled */}
                                {order.deliveryTime ? (
                                  <>
                                    <Button
                                      size="sm"
                                      onClick={() => acceptOrderMutation.mutate(order.id)}
                                      disabled={!canEnablePrepareButton(order) || acceptOrderMutation.isPending || rejectOrderMutation.isPending}
                                      variant="default"
                                      className="text-xs"
                                      data-testid={`button-table-accept-${order.id}`}
                                      title={!canEnablePrepareButton(order) ? "Will be enabled 2 hours before delivery" : ""}
                                    >
                                      {!canEnablePrepareButton(order) ? "🔒 Locked" : "Accept"}
                                    </Button>
                                    <Button
                                      size="sm"
                                      onClick={() => {
                                        const reason = window.prompt("Please provide a reason for rejection:");
                                        if (reason) {
                                          rejectOrderMutation.mutate({ orderId: order.id, reason });
                                        }
                                      }}
                                      disabled={acceptOrderMutation.isPending || rejectOrderMutation.isPending}
                                      variant="destructive"
                                      className="text-xs"
                                      data-testid={`button-table-reject-${order.id}`}
                                    >
                                      Reject
                                    </Button>
                                  </>
                                ) : (
                                  /* For non-scheduled orders, accept immediately */
                                  <>
                                    <Button
                                      size="sm"
                                      onClick={() => acceptOrderMutation.mutate(order.id)}
                                      disabled={acceptOrderMutation.isPending || rejectOrderMutation.isPending}
                                      variant="default"
                                      className="text-xs"
                                      data-testid={`button-table-accept-${order.id}`}
                                    >
                                      Accept
                                    </Button>
                                    <Button
                                      size="sm"
                                      onClick={() => {
                                        const reason = window.prompt("Please provide a reason for rejection:");
                                        if (reason) {
                                          rejectOrderMutation.mutate({ orderId: order.id, reason });
                                        }
                                      }}
                                      disabled={acceptOrderMutation.isPending || rejectOrderMutation.isPending}
                                      variant="destructive"
                                      className="text-xs"
                                      data-testid={`button-table-reject-${order.id}`}
                                    >
                                      Reject
                                    </Button>
                                  </>
                                )}
                              </>
                            )}
                            {order.status === "accepted_by_chef" && !order.assignedTo && (
                              <Badge variant="secondary" className="text-xs">
                                Waiting for delivery
                              </Badge>
                            )}
                            {order.assignedTo && order.deliveryPersonName && order.status === "accepted_by_chef" && (
                              <Button
                                size="sm"
                                onClick={() => updateStatusMutation.mutate({ orderId: order.id, status: "prepared" })}
                                disabled={updateStatusMutation.isPending}
                                variant="default"
                                className="text-xs"
                                data-testid={`button-table-ready-${order.id}`}
                              >
                                Mark Ready
                              </Button>
                            )}
                            {order.status === "accepted_by_delivery" && !orderMilestones(order).prepared && (
                              <Button
                                size="sm"
                                onClick={() => updateStatusMutation.mutate({ orderId: order.id, status: "prepared" })}
                                disabled={updateStatusMutation.isPending}
                                variant="default"
                                className="text-xs"
                              >
                                Mark Ready
                              </Button>
                            )}
                            {order.status === "prepared" && (
                              <Badge variant="outline" className="bg-green-50 text-xs">
                                ✓ Ready
                              </Badge>
                            )}
                            {order.status === "out_for_delivery" && (
                              <Badge variant="outline" className="bg-blue-50 text-xs">
                                ✓ Out for Delivery
                              </Badge>
                            )}
                          </div>
                        </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="text-center text-muted-foreground py-8 text-xs">No orders yet</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="scheduled" className="space-y-4 md:space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Clock className="w-5 h-5" />
                  Scheduled Deliveries ({scheduledOrders.length})
                </CardTitle>
                <CardDescription>Roti orders scheduled for specific delivery times</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3 md:space-y-4">
                  {scheduledOrders && scheduledOrders.length > 0 ? (
                    scheduledOrders.map((order: PartnerDashboardOrder) => {
                      const isPrepareEnabled = canEnablePrepareButton(order);
                      return (
                        <div
                          key={order.id}
                          className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 p-3 md:p-4 bg-slate-50 dark:bg-slate-800 rounded-lg border border-border/50"
                          data-testid={`card-scheduled-order-${order.id}`}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-semibold text-xs md:text-sm">Order #{order.id.slice(0, 8)} {(order as {orderSource?:string}).orderSource==="WHATSAPP" && <span>· WhatsApp</span>}</p>
                              <Badge className={`${getStatusColor(orderMilestones(order).prepared && ["prepared","accepted_by_delivery"].includes(order.status) ? "prepared" : order.status)} text-xs`}>
                                {orderStatusLabel(order)}
                              </Badge>
                              {order.pickedUpAt && Number.isFinite(new Date(order.pickedUpAt).getTime()) && (
                                <span className="text-xs text-muted-foreground">Picked up {format(new Date(order.pickedUpAt), "MMM d, h:mm a")}</span>
                              )}
                              {order.requiresChefConfirmation && (
                                <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200 text-xs">
                                  Late Pre-order
                                </Badge>
                              )}
                              {order.isReassigned && (
                                <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 text-xs" title="This order was reassigned to you">
                                  Reassigned
                                </Badge>
                              )}
                              <Badge variant={order.paymentStatus === "confirmed" ? "default" : "secondary"} className="text-xs">
                                {order.paymentStatus}
                              </Badge>
                            </div>
                            <p className="text-xs md:text-sm text-muted-foreground mt-1">
                              {order.customerName}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {format(new Date(order.createdAt), "MMM d, h:mm a")}
                            </p>
                            <div className="mt-2 text-xs space-y-0.5">
                              {(order.items as any[]).map((item, idx) => (
                                <div key={idx}>
                                  <p className="text-muted-foreground">
                                    {item.name}{item.variantName ? ' · '+item.variantName : ''} x{item.quantity}
                                  </p>
                                  {item.specialInstructions && (
                                    <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 px-2 py-1.5 rounded mt-1 space-y-1">
                                      🍴 <span className="block font-semibold">Special Cooking Instructions</span><span className="block whitespace-pre-wrap break-words">{item.specialInstructions}</span>
                                    </p>
                                  )}
                                </div>
                              ))}
                              {(order.items as any[]).length > 2 && (
                                <p className="text-muted-foreground text-xs">+{(order.items as any[]).length - 2} more</p>
                              )}
                            </div>
                            {order.assignedTo && order.deliveryPersonName && (
                              <Badge variant="outline" className="text-xs mt-2">
                                🚴 {order.deliveryPersonName}
                              </Badge>
                            )}
                            {/* Scheduled Delivery Time Display */}
                            {order.deliveryTime && (
                              <div className="mt-2 p-2 bg-orange-50 dark:bg-orange-950 rounded border border-orange-200 dark:border-orange-800">
                                <p className="text-sm font-bold text-orange-700 dark:text-orange-300 flex items-center gap-1">
                                  <Clock className="h-4 w-4" />
                                  📅 {order.deliveryDate && order.deliveryDate !== '1970-01-01' ? format(new Date(order.deliveryDate), "MMM d, yyyy") : (() => {
                                    const today = new Date();
                                    const [hours, mins] = order.deliveryTime.split(":").map(Number);
                                    const deliveryTime = new Date(today.getFullYear(), today.getMonth(), today.getDate(), hours, mins);

                                    // Check if delivery time has passed today
                                    if (currentTime > deliveryTime) {
                                      // If delivery time has passed, it's tomorrow
                                      const tomorrow = new Date(today);
                                      tomorrow.setDate(tomorrow.getDate() + 1);
                                      return format(tomorrow, "MMM d, yyyy");
                                    } else {
                                      return format(today, "MMM d, yyyy");
                                    }
                                  })()}
                                </p>
                                <p className="text-sm font-bold text-orange-700 dark:text-orange-300 flex items-center gap-1 mt-1">
                                  🕐 {order.deliveryTime && (() => {
                                    const slotInfo = order.deliverySlotId ? getSlotInfo(order.deliverySlotId, deliverySlots) : null;
                                    const timeText = slotInfo?.label || formatTime12Hour(order.deliveryTime);
                                    const dateText = order.deliveryDate ? (() => { const savedDate = new Date(order.deliveryDate.slice(0,10)+'T12:00:00Z'); return Number.isNaN(savedDate.getTime()) ? 'Date not recorded · ' : savedDate.toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'})+', '; })() : '';
                                    return dateText + timeText;
                                  })()}
                                </p>
                                {isPrepareEnabled && (
                                  <p className="text-xs text-green-600 dark:text-green-400 mt-1 flex items-center gap-1">
                                    <AlertCircle className="h-3 w-3" />
                                    🟢 Prepare button enabled (within 2 hours of delivery)
                                  </p>
                                )}
                                {!isPrepareEnabled && order.status === "confirmed" && (
                                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                                    ⏳ Prepare button will be enabled 2 hours before delivery
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                          {order.hybridDeliveryVersion === 1 && (
                            <PartnerHybridOrderControls orderId={order.id} canAccept={!order.deliveryTime || canEnablePrepareButton(order)}
                              partnerToken={partnerToken} intents={hybridIntents} />
                          )}
                          {order.hybridDeliveryVersion !== 1 && (
                          <div className="flex items-center justify-between md:flex-col md:items-end gap-2 flex-wrap">
                            <p className="font-bold text-sm md:text-base">{getPartnerTotal(order)}</p>

                            <div className="flex gap-1 flex-wrap">
                              {order.paymentStatus === "confirmed" && order.status === "confirmed" && (
                                <>
                                  <Button
                                    size="sm"
                                    onClick={() => acceptOrderMutation.mutate(order.id)}
                                    disabled={!isPrepareEnabled || acceptOrderMutation.isPending || rejectOrderMutation.isPending}
                                    variant="default"
                                    className="text-xs"
                                    data-testid={`button-scheduled-accept-${order.id}`}
                                    title={!isPrepareEnabled ? "Will be enabled 2 hours before delivery" : ""}
                                  >
                                    {!isPrepareEnabled ? "🔒 Locked" : "Accept"}
                                  </Button>
                                  <Button
                                    size="sm"
                                    onClick={() => {
                                      const reason = window.prompt("Please provide a reason for rejection:");
                                      if (reason) {
                                        rejectOrderMutation.mutate({ orderId: order.id, reason });
                                      }
                                    }}
                                    disabled={acceptOrderMutation.isPending || rejectOrderMutation.isPending}
                                    variant="destructive"
                                    className="text-xs"
                                    data-testid={`button-scheduled-reject-${order.id}`}
                                  >
                                    Reject
                                  </Button>
                                </>
                              )}
                              {order.status === "accepted_by_chef" && !order.assignedTo && (
                                <Badge variant="secondary" className="text-xs">
                                  Waiting for delivery
                                </Badge>
                              )}
                              {order.assignedTo && order.deliveryPersonName && order.status === "accepted_by_chef" && (
                                <Button
                                  size="sm"
                                  onClick={() => updateStatusMutation.mutate({ orderId: order.id, status: "prepared" })}
                                  disabled={updateStatusMutation.isPending}
                                  variant="default"
                                  className="text-xs"
                                  title="Mark this order as prepared and ready for delivery"
                                  data-testid={`button-scheduled-ready-${order.id}`}
                                >
                                  Mark Ready
                                </Button>
                              )}
                              {order.status === "prepared" && (
                                <Badge variant="outline" className="bg-green-50 text-xs">
                                  ✓ Ready
                                </Badge>
                              )}
                              {order.status === "out_for_delivery" && (
                                <Badge variant="outline" className="bg-blue-50 text-xs">
                                  ✓ Out for Delivery
                                </Badge>
                              )}
                            </div>
                          </div>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-center py-8 text-muted-foreground">
                      <Clock className="h-12 w-12 mx-auto mb-4 opacity-50" />
                      <p>No scheduled orders yet</p>
                      <p className="text-sm">Scheduled delivery orders will appear here once payment is confirmed</p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="subscriptions" className="space-y-6">
            {/* All Subscriptions Overview */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Repeat className="w-5 h-5" />
                  My Subscriptions ({subscriptions.length})
                </CardTitle>
                <CardDescription>All subscriptions assigned to you</CardDescription>
              </CardHeader>
              <CardContent>
                {subscriptionsLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                  </div>
                ) : subscriptions.length > 0 ? (
                  <div className="space-y-4">
                    {subscriptions.map((sub: any) => (
                      <div
                        key={sub.id}
                        className="border border-slate-200 dark:border-slate-700 rounded-lg p-4 space-y-3 hover:shadow-md transition-shadow bg-gradient-to-br from-slate-50 to-white dark:from-slate-800 dark:to-slate-900"
                        data-testid={`subscription-${sub.id}`}
                      >
                        <div className="flex justify-between items-start gap-3">
                          <div className="flex-1">
                            <h4 className="font-bold text-base text-slate-900 dark:text-white">{sub.planName || 'Subscription'}</h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400">👤 {sub.phone}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">📍 {sub.address}</p>
                          </div>
                          <Badge className={sub.status === "active" ? "bg-green-500 hover:bg-green-600" : "bg-yellow-500 hover:bg-yellow-600"}>
                            {sub.status.charAt(0).toUpperCase() + sub.status.slice(1)}
                          </Badge>
                        </div>
                        <div className="space-y-2 border-t border-slate-200 dark:border-slate-700 pt-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-slate-500 dark:text-slate-400">📅 Next Delivery:</span>
                            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                              {sub.nextDeliveryDate ? (() => {
                                try {
                                  let dateObj: Date;

                                  if (typeof sub.nextDeliveryDate === 'string') {
                                    dateObj = new Date(sub.nextDeliveryDate);
                                  } else if (sub.nextDeliveryDate instanceof Date) {
                                    dateObj = sub.nextDeliveryDate;
                                  } else {
                                    dateObj = new Date(sub.nextDeliveryDate as any);
                                  }

                                  const timestamp = dateObj.getTime();

                                  // CRITICAL: Check if date is valid (not NaN) and is in a reasonable range (1980-2100)
                                  // This matches the backend serialization validation
                                  if (!isNaN(timestamp)) {
                                    const year = dateObj.getFullYear();
                                    console.log(`[Partner Sub] ${sub.planName} - nextDeliveryDate year: ${year}, timestamp: ${timestamp}`);
                                    if (year >= 1980 && year <= 2100) {
                                      return format(dateObj, "MMM d, yyyy");
                                    } else {
                                      console.warn(`[Partner Sub] ${sub.planName} - Invalid year ${year}, should be 1980-2100`);
                                    }
                                  } else {
                                    console.warn(`[Partner Sub] ${sub.planName} - Invalid timestamp (NaN)`);
                                  }

                                  return "Not scheduled";
                                } catch (error) {
                                  console.error(`[Partner Sub] Error parsing date for ${sub.planName}:`, error);
                                  return "Not scheduled";
                                }
                              })() : "Not scheduled"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-slate-500 dark:text-slate-400">⏰ Delivery Time:</span>
                            <span className="text-sm font-semibold text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/50 px-2 py-1 rounded">{formatTime12Hour(sub.nextDeliveryTime)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-slate-500 dark:text-slate-400">📦 Remaining:</span>
                            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{sub.remainingDeliveries} / {sub.totalDeliveries} deliveries</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-8 text-muted-foreground">
                    <Repeat className="h-12 w-12 mx-auto mb-4 opacity-50" />
                    <p>No subscriptions assigned yet</p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Today's Subscription Deliveries Stats */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Today's Deliveries</CardTitle>
                  <Repeat className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{subscriptionDeliveries?.todayCount || 0}</div>
                  <p className="text-xs text-muted-foreground mt-1">Scheduled for today</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Preparing</CardTitle>
                  <Clock className="h-4 w-4 text-yellow-600" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-yellow-600">{subscriptionDeliveries?.preparing || 0}</div>
                  <p className="text-xs text-muted-foreground mt-1">Being prepared</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Out for Delivery</CardTitle>
                  <Truck className="h-4 w-4 text-blue-600" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-blue-600">{subscriptionDeliveries?.outForDelivery || 0}</div>
                  <p className="text-xs text-muted-foreground mt-1">On the way</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Delivered</CardTitle>
                  <CheckCircle className="h-4 w-4 text-green-600" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-green-600">{subscriptionDeliveries?.delivered || 0}</div>
                  <p className="text-xs text-muted-foreground mt-1">Completed today</p>
                </CardContent>
              </Card>
            </div>

            {/* Today's Subscription Deliveries List */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Repeat className="h-5 w-5" />
                  Today's Subscription Deliveries - {format(new Date(), "EEEE, MMM d")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {subscriptionDeliveriesLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                  </div>
                ) : subscriptionDeliveries?.deliveries && subscriptionDeliveries.deliveries.length > 0 ? (
                  <div className="space-y-4">
                    {subscriptionDeliveries.deliveries.map((delivery: any) => (
                      <div
                        key={delivery.id}
                        className="border border-slate-200 dark:border-slate-700 rounded-lg p-4 space-y-3 hover:shadow-md transition-shadow bg-gradient-to-br from-slate-50 to-white dark:from-slate-800 dark:to-slate-900"
                        data-testid={`subscription-delivery-${delivery.id}`}
                      >
                        <div className="flex justify-between items-start gap-3">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="font-bold text-base text-slate-900 dark:text-white">{delivery.planName}</h4>
                              {delivery.isReassigned && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                                  ↩ Reassigned to you
                                </span>
                              )}
                            </div>
                            {delivery.isReassigned && delivery.chefName && (
                              <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">Original chef: {delivery.chefName}</p>
                            )}
                            {delivery.deliverySlotId && (
                              <p className="text-sm font-semibold text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/50 px-2 py-1 rounded inline-block mt-2">
                                {formatDeliveryTime(delivery.nextDeliveryTime)}
                              </p>
                            )}
                          </div>
                          <Badge className={`${delivery.status === "delivered" ? "bg-green-500" :
                            delivery.status === "out_for_delivery" ? "bg-blue-500" :
                              delivery.status === "preparing" ? "bg-yellow-500" :
                                "bg-slate-400"
                            } hover:opacity-90`}>
                            {delivery.status === "out_for_delivery" ? "Out for Delivery" :
                              delivery.status.charAt(0).toUpperCase() + delivery.status.slice(1).replace(/_/g, " ")}
                          </Badge>
                        </div>
                        <div className="space-y-2 border-t border-slate-200 dark:border-slate-700 pt-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-slate-500 dark:text-slate-400">📦 Items:</span>
                            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{delivery.planItems?.length || 0} items</span>
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
                            {delivery.planItems?.map((item: any, idx: number) => (
                              <div key={idx} className="flex justify-between">
                                <span>{item.name}</span>
                                <span className="font-medium">x{item.quantity}</span>
                              </div>
                            ))}
                          </div>
                          <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-700">
                            <span className="text-xs text-slate-500 dark:text-slate-400">📊 Progress:</span>
                            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{delivery.remainingDeliveries} / {delivery.totalDeliveries} remaining</span>
                          </div>
                          {(delivery.status === "scheduled" || delivery.status === "preparing") && (
                            <div className="pt-3 border-t border-slate-200 dark:border-slate-700">
                              {delivery.status === "scheduled" && (
                                <Button 
                                  className="w-full bg-yellow-600 hover:bg-yellow-700 text-white" 
                                  onClick={() => updateSubscriptionStatusMutation.mutate({ subscriptionId: delivery.id, status: "preparing" })}
                                  disabled={updateSubscriptionStatusMutation.isPending}
                                >
                                  Start Preparing
                                </Button>
                              )}
                              {delivery.status === "preparing" && (
                                <Button 
                                  className="w-full bg-green-600 hover:bg-green-700 text-white"
                                  onClick={() => updateSubscriptionStatusMutation.mutate({ subscriptionId: delivery.id, status: "prepared" })}
                                  disabled={updateSubscriptionStatusMutation.isPending}
                                >
                                  Ready for Pickup
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-8 text-muted-foreground">
                    <Repeat className="h-12 w-12 mx-auto mb-4 opacity-50" />
                    <p>No subscription deliveries scheduled for today</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="income" className="space-y-4 md:space-y-6">
            <PartnerCommissionDocuments token={partnerToken} chefId={chefId}/>
            {!!incomeReport?.unavailableManagedOrderCount && <p className="rounded-md border p-3 text-sm" role="status">Totals exclude orders with unavailable agreed food amounts.</p>}
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-4">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs md:text-sm font-medium">Total Income</CardTitle>
                  <DollarSign className="h-3 w-3 md:h-4 md:w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-lg md:text-2xl font-bold">₹{incomeReport?.totalIncome || 0}</div>
                  <p className="text-xs text-muted-foreground mt-1">All time earnings</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs md:text-sm font-medium">This Month</CardTitle>
                  <Calendar className="h-3 w-3 md:h-4 md:w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-lg md:text-2xl font-bold">₹{incomeReport?.thisMonth || 0}</div>
                  <p className="text-xs text-muted-foreground mt-1">Current month revenue</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs md:text-sm font-medium">Last Month</CardTitle>
                  <TrendingUp className="h-3 w-3 md:h-4 md:w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-lg md:text-2xl font-bold">₹{incomeReport?.lastMonth || 0}</div>
                  <p className="text-xs text-muted-foreground mt-1">Previous month revenue</p>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm md:text-base">Per-Order Earnings</CardTitle>
                <CardDescription>Income breakdown for each order</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {incomeReport?.orderBreakdown && incomeReport.orderBreakdown.length > 0 ? (
                    incomeReport.orderBreakdown.filter((order: any) => order.status !== 'cancelled').map((order: any, idx: number) => (
                      <div
                        key={idx}
                        className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 p-3 md:p-4 bg-slate-50 dark:bg-slate-800 rounded-lg border border-border/50"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-xs md:text-sm">Order #{order.orderId.slice(0, 8)}</p>
                          <p className="text-xs text-muted-foreground mt-1">{order.customerName}</p>
                          <p className="text-xs text-muted-foreground">{new Date(order.createdAt).toLocaleDateString()} {new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                          <div className="mt-2 text-xs space-y-0.5">
                            {(order.items as any[]).map((item: any, itemIdx: number) => (
                              <p key={itemIdx} className="text-muted-foreground">
                                {item.name}{item.variantName ? ' · '+item.variantName : ''} x{item.quantity}
                                {order.hybridDeliveryVersion !== 1 && (item.hotelPrice > 0 ? ` = ₹${Math.round(item.hotelPrice * item.quantity)}` : " · Needs Review")}
                              </p>
                            ))}
                            {(order.items as any[]).length > 2 && (
                              <p className="text-muted-foreground text-xs">+{(order.items as any[]).length - 2} more items</p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center justify-between md:justify-end gap-4 md:gap-8 md:ml-4">
                          <div className="text-right">
                            <p className="text-xs text-muted-foreground">{order.hybridDeliveryVersion === 1 ? "Agreed food amount" : "Your Earnings"}</p>
                            <p className="font-bold text-sm md:text-base text-green-600">{order.orderIncome == null ? "Needs Review" : `₹${order.orderIncome}`}</p>
                          </div>
                          <Badge variant="outline" className="text-xs flex-shrink-0">
                            {order.status === 'completed' ? '✓ Completed' : order.status === 'delivered' ? '✓ Delivered' : order.status.charAt(0).toUpperCase() + order.status.slice(1)}
                          </Badge>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-center text-muted-foreground py-8 text-xs">No orders yet</p>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm md:text-base">Monthly Breakdown</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {incomeReport?.monthlyBreakdown && incomeReport.monthlyBreakdown.length > 0 ? (
                    incomeReport.monthlyBreakdown.map((month: any, idx: number) => (
                      <div
                        key={idx}
                        className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 p-3 md:p-4 bg-slate-50 dark:bg-slate-800 rounded-lg border border-border/50"
                      >
                        <div className="flex-1">
                          <p className="font-semibold text-xs md:text-sm">{month.month}</p>
                          <p className="text-xs text-muted-foreground">{month.orders} orders</p>
                        </div>
                        <div className="flex items-center justify-between md:justify-end gap-4 md:gap-8">
                          <div className="text-right">
                            <p className="text-xs text-muted-foreground">Revenue</p>
                            <p className="font-bold text-sm md:text-base">₹{month.revenue}</p>
                          </div>
                          <div className="text-right">
                            <p className="text-xs text-muted-foreground">Avg Order</p>
                            <p className="font-medium text-sm">₹{month.avgOrderValue}</p>
                          </div>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-center text-muted-foreground py-8 text-xs">No income data available</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ── Compliance Tab ─────────────────────────────────────────────── */}
          <TabsContent value="compliance" className="space-y-4 md:space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm md:text-base flex items-center gap-2">
                  🛡️ Compliance Info
                </CardTitle>
                <CardDescription className="text-xs">
                  Your FSSAI &amp; compliance details as configured by the platform admin.
                  All information is read-only – contact admin to update.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* FSSAI Number */}
                <div className="flex items-start gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-border/50">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">FSSAI Licence Number</p>
                    {(chefDetails as any)?.fssaiNumber ? (
                      <p className="font-mono text-sm font-medium">{(chefDetails as any).fssaiNumber}</p>
                    ) : (
                      <p className="text-sm text-muted-foreground italic">Not provided yet</p>
                    )}
                  </div>
                  <div className="flex-shrink-0">
                    {(chefDetails as any)?.fssaiVerified ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 bg-green-100 dark:bg-green-900/30 dark:text-green-300 px-2 py-1 rounded-full">
                        ✅ Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-100 dark:bg-amber-900/30 dark:text-amber-300 px-2 py-1 rounded-full">
                        ⏳ Pending
                      </span>
                    )}
                  </div>
                </div>

                {/* Kitchen Type */}
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-border/50">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">Kitchen Type</p>
                  {(chefDetails as any)?.chefType ? (
                    <p className="text-sm font-medium capitalize">
                      {(chefDetails as any).chefType === "home" ? "🏠 Home Kitchen" : "🏢 Restaurant"}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground italic">Not specified</p>
                  )}
                </div>

                {/* Compliance Status */}
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-border/50">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">Compliance Status</p>
                  {(() => {
                    const status = (chefDetails as any)?.complianceStatus || "pending";
                    const cfg: Record<string, { label: string; cls: string }> = {
                      verified:  { label: "✅ Verified",  cls: "text-green-700 bg-green-100 dark:bg-green-900/30 dark:text-green-300" },
                      rejected:  { label: "❌ Rejected",  cls: "text-red-700 bg-red-100 dark:bg-red-900/30 dark:text-red-300" },
                      pending:   { label: "⏳ Pending",   cls: "text-amber-700 bg-amber-100 dark:bg-amber-900/30 dark:text-amber-300" },
                    };
                    const { label, cls } = cfg[status] ?? cfg.pending;
                    return (
                      <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-full ${cls}`}>
                        {label}
                      </span>
                    );
                  })()}
                </div>

                {/* Admin contact note */}
                <div className="flex items-start gap-2 p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800">
                  <AlertCircle className="h-4 w-4 text-blue-600 dark:text-blue-400 mt-0.5 flex-shrink-0" />
                  <p className="text-xs text-blue-700 dark:text-blue-300 leading-relaxed">
                    <strong>Need to update compliance details?</strong>{" "}
                    Contact your platform admin. Partners cannot edit compliance information directly.
                  </p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ── Availability Tab ────────────────────────────────────────────── */}
          <TabsContent value="availability" className="space-y-4 md:space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm md:text-base flex items-center gap-2">
                  <Calendar className="h-4 w-4" />
                  Subscription Availability
                </CardTitle>
                <CardDescription className="text-xs">
                  Manage your availability for subscription deliveries. This does not affect your restaurant open/close status.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Current status badge */}
                <div className="flex items-center gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-border/50">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Current Status:</p>
                  {availabilityData?.subscriptionAvailabilityStatus === "available" && (
                    <Badge className="bg-green-500 hover:bg-green-600 text-white">✅ Available</Badge>
                  )}
                  {availabilityData?.subscriptionAvailabilityStatus === "unavailable_today" && (
                    <Badge className="bg-red-500 hover:bg-red-600 text-white">🔴 Unavailable Today</Badge>
                  )}
                  {availabilityData?.subscriptionAvailabilityStatus === "on_leave" && (
                    <Badge className="bg-amber-500 hover:bg-amber-600 text-white">
                      📅 On Leave
                      {availabilityData.leaveStartDate && availabilityData.leaveEndDate && (
                        <span className="ml-1">
                          ({format(new Date(availabilityData.leaveStartDate), "dd/MM/yyyy")} – {format(new Date(availabilityData.leaveEndDate), "dd/MM/yyyy")})
                        </span>
                      )}
                    </Badge>
                  )}
                  {!availabilityData && (
                    <Badge variant="secondary">Loading…</Badge>
                  )}
                </div>

                {/* Mark Unavailable Today — only when available */}
                {availabilityData?.subscriptionAvailabilityStatus === "available" && (
                  <Button
                    variant="destructive"
                    className="w-full"
                    onClick={() => markUnavailableTodayMutation.mutate()}
                    disabled={markUnavailableTodayMutation.isPending}
                  >
                    {markUnavailableTodayMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Mark Unavailable Today
                  </Button>
                )}

                {/* Set On Leave form — when available or unavailable_today */}
                {(availabilityData?.subscriptionAvailabilityStatus === "available" ||
                  availabilityData?.subscriptionAvailabilityStatus === "unavailable_today") && (
                  <div className="space-y-3 p-4 rounded-lg border border-border/50 bg-slate-50 dark:bg-slate-800">
                    <p className="text-sm font-semibold">Set Leave Period</p>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs text-muted-foreground font-medium">Start Date</label>
                        <input
                          type="date"
                          value={leaveStartInput}
                          onChange={(e) => {
                            setLeaveStartInput(e.target.value);
                            setLeaveValidationError("");
                          }}
                          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs text-muted-foreground font-medium">End Date</label>
                        <input
                          type="date"
                          value={leaveEndInput}
                          onChange={(e) => {
                            setLeaveEndInput(e.target.value);
                            setLeaveValidationError("");
                          }}
                          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                        />
                      </div>
                    </div>
                    {leaveValidationError && (
                      <p className="text-xs text-destructive font-medium">{leaveValidationError}</p>
                    )}
                    <Button
                      className="w-full"
                      onClick={() => {
                        if (!leaveStartInput || !leaveEndInput) {
                          setLeaveValidationError("Both start and end dates are required.");
                          return;
                        }
                        if (leaveEndInput < leaveStartInput) {
                          setLeaveValidationError("End date must be on or after the start date.");
                          return;
                        }
                        setLeaveValidationError("");
                        setOnLeaveMutation.mutate({ leaveStartDate: leaveStartInput, leaveEndDate: leaveEndInput });
                      }}
                      disabled={setOnLeaveMutation.isPending}
                    >
                      {setOnLeaveMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      Set On Leave
                    </Button>
                  </div>
                )}

                {/* Mark Available — when not available */}
                {availabilityData?.subscriptionAvailabilityStatus !== "available" && availabilityData && (
                  <Button
                    variant="default"
                    className="w-full bg-green-600 hover:bg-green-700 text-white"
                    onClick={() => markAvailableMutation.mutate()}
                    disabled={markAvailableMutation.isPending}
                  >
                    {markAvailableMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Mark as Available
                  </Button>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
