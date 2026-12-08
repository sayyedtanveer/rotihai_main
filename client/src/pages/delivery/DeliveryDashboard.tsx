import {orderStatusLabel} from '@/lib/orderPresentation';
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Package, CheckCircle, MapPin, Clock, Bell, Wifi, WifiOff, DollarSign, TrendingUp, Calendar, LogOut, Truck, AlertCircle } from "lucide-react";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { useLocation } from "wouter";
import { useDeliveryNotifications } from "@/hooks/useDeliveryNotifications";
import { formatTime12Hour, formatSlotRange } from "@shared/timeFormatter";
import { useEffect, useRef, useState } from "react";
import { createHybridIntentStore, hybridActionError } from "@/lib/hybridDeliveryIntent";
import { riderActions, riderActionRevision, riderOfferSeconds, type HybridRiderOrder, type RiderAction } from "@/lib/hybridRider";
import { useDeliveryNotificationStore } from "@/store/deliveryNotificationStore";
import DeliveryNotificationBell from "@/components/DeliveryNotificationBell";
import { usePushNotifications } from "@/hooks/usePushNotifications";
// Helper function to calculate time until delivery
const getTimeUntilDelivery = (deliveryTime: string): { display: string; minutes: number; isPrompt: boolean } | null => {
  if (!deliveryTime) return null;
  
  try {
    const now = new Date();
    const [hours, minutes] = deliveryTime.split(':').map(Number);
    const deliveryDate = new Date();
    deliveryDate.setHours(hours, minutes, 0);
    
    // If delivery time has passed today, assume it's tomorrow
    if (deliveryDate < now) {
      deliveryDate.setDate(deliveryDate.getDate() + 1);
    }
    
    const diffMs = deliveryDate.getTime() - now.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    
    if (diffMins < 0) return null;
    
    let display = '';
    if (diffMins < 60) {
      display = `${diffMins} min`;
    } else {
      const hrs = Math.floor(diffMins / 60);
      const mins = diffMins % 60;
      display = mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
    }
    
    return {
      display,
      minutes: diffMins,
      isPrompt: diffMins <= 30 // Show alert if delivery is within 30 minutes
    };
  } catch (error) {
    return null;
  }
};

// Helper function to get slot info
const getSlotInfo = (slotId: string, slots: any[]): { label: string; startTime: string; endTime: string } | null => {
  if (!slotId) return null;
  const slot = slots.find(s => s.id === slotId);
  return slot ? { label: slot.label, startTime: slot.startTime, endTime: slot.endTime } : null;
};

const orderKeys = ["/api/delivery/orders", "/api/delivery/available-orders"];
const successLabels = {
  claim: "Order claimed. Accept the assignment in Deliveries.",
  accept: "Order accepted successfully",
  reject: "Delivery assignment released",
  pickup: "Order picked up successfully",
  deliver: "Order delivered successfully",
};
const actionLabels = {
  claim: "Claim This Order",
  accept: "Accept delivery",
  reject: "Release assignment",
  pickup: "Mark as Picked Up",
  deliver: "Mark as Delivered",
};

function RiderDeliveryDetails({ order, assigned, offerSeconds }: {
  order: HybridRiderOrder;
  assigned: boolean;
  offerSeconds?: number;
}) {
  return (
    <div className="space-y-1 text-sm text-muted-foreground">
      {order.chefName && <p><span className="font-medium">Pickup </span>{order.chefName}</p>}
      {order.pickupAddress && <p>{order.pickupAddress}</p>}
      {assigned ? (
        <>
          {order.address && <p><span className="font-medium">Drop-off </span>{order.address}</p>}
          {order.customerName && <p>{order.customerName}</p>}
          {order.phone && <p><a className="underline" href={'tel:' + order.phone}>{order.phone}</a></p>}
          {order.deliveryInstructions && <p className="whitespace-pre-wrap">{order.deliveryInstructions}</p>}
          {order.hybridDelivery.route === "platform_assigned" && !order.pickedUpAt && <p>{order.preparedAt
            ? "Collect the order from the restaurant after accepting the assignment."
            : "Wait for the restaurant to mark the order ready before pickup."}</p>}
        </>
      ) : order.addressPincode && <p><span className="font-medium">Drop-off PIN </span>{order.addressPincode}</p>}
      {order.distance != null && <p>{order.distance} km</p>}
      {offerSeconds !== undefined && <p>{offerSeconds > 0 ? 'Offer expires in ' + offerSeconds + ' s' : 'Offer expired'}</p>}
    </div>
  );
}

function RiderPayout({ order }: { order: HybridRiderOrder }) {
  const { riderEarnedPaise, riderPayoutPaise } = order.hybridDelivery;
  const completed = ["delivered", "completed"].includes(order.status);
  const paise = completed ? riderEarnedPaise : riderPayoutPaise;
  if (paise == null) return null;
  return <p className="mt-2 text-sm font-medium">{completed ? "Rider earnings" : "Expected rider payout"} ₹{(paise / 100).toFixed(2)}</p>;
}

export default function DeliveryDashboard() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const deliveryPersonName = localStorage.getItem("deliveryPersonName");
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const { wsConnected, newAssignmentsCount, requestNotificationPermission, clearNewAssignmentsCount } = useDeliveryNotifications();
  const [selectedTab, setSelectedTab] = useState("dashboard");
  const [now, setNow] = useState(Date.now);
  const [online, setOnline] = useState(() => navigator.onLine);
  const intents = useRef(createHybridIntentStore());
  const riderActionInFlight = useRef(false);
  const refreshedExpiredOffers = useRef(new Set<string>());
  const [sessionToken] = useState(() => localStorage.getItem("deliveryToken"));

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, []);

  const [deliveryPersonId] = useState<string | null>(() => localStorage.getItem("deliveryPersonId"));
  
  const { registerPush: registerDeliveryPush } = usePushNotifications(deliveryPersonId, "delivery");

  useEffect(() => {
    if (deliveryPersonId) {
      const timer = setTimeout(() => { registerDeliveryPush(); }, 2000);
      return () => clearTimeout(timer);
    }
  }, [deliveryPersonId]);

  // ✅ Check auth on mount only (SINGLE RUN)
  useEffect(() => {
    console.log("[DASHBOARD] 🔐 Step 1: Auth check effect running");
    
    const token = localStorage.getItem("deliveryToken");
    const personId = localStorage.getItem("deliveryPersonId");
    const personName = localStorage.getItem("deliveryPersonName");
    
    console.log("[DASHBOARD] 🔍 Step 2: Checking stored data:", { 
      hasToken: !!token, 
      tokenLength: token?.length || 0,
      hasPersonId: !!personId, 
      personId: personId || "MISSING",
      hasPersonName: !!personName, 
      personName: personName || "MISSING"
    });
    
    if (!token || !personId || !personName) {
      console.log("[DASHBOARD] ❌ Step 3: Auth check FAILED - missing data");
      console.log("[DASHBOARD] ❌ Step 4: Setting isAuthenticated = false");
      setIsAuthenticated(false);
      console.log("[DASHBOARD] ❌ Step 5: Redirecting to /delivery/login");
      setLocation("/delivery/login");
    } else {
      console.log("[DASHBOARD] ✅ Step 3: Auth check PASSED - all data present");
      console.log("[DASHBOARD] ✅ Step 4: Setting isAuthenticated = true");
      setIsAuthenticated(true);
      console.log("[DASHBOARD] ✅ Step 5: Dashboard ready for user:", personName);
      
      // ✅ Request notification permission ONLY after auth confirmed
      console.log("[DASHBOARD] 📲 Step 6: Requesting notification permission");
      requestNotificationPermission();
      console.log("[DASHBOARD] ✅ Notification permission requested");
      
      console.log("[DASHBOARD] 🎉 All auth steps complete - dashboard is ready");
    }
  }, [setLocation]);

  // Note: Token refresh disabled because delivery tokens are set to 90d (long-lived sessions)
  // No need to refresh before expiry - user will only logout on explicit logout action
  // If refresh is needed in future, ensure refreshToken is stored and sent in request body

  const assignedQuery = useQuery<any[]>({
    queryKey: [orderKeys[0]],
    enabled: isAuthenticated,
    retry: 1,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    staleTime: 0,
  });

  const availableQuery = useQuery<any[]>({
    queryKey: [orderKeys[1]],
    enabled: isAuthenticated,
    retry: 1,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    staleTime: 0,
  });

  const orders = assignedQuery.data ?? [];
  const availableOrders = availableQuery.data ?? [];
  const hasManagedOffers = availableOrders.some((order) => order.hybridDelivery);
  const offerSeconds = (order: HybridRiderOrder, at = now) => riderOfferSeconds(order, availableQuery.dataUpdatedAt, at);

  useEffect(() => {
    if (!hasManagedOffers) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [hasManagedOffers]);

  useEffect(() => {
    if (!online || !availableQuery.data) return;
    const expired = availableQuery.data.filter((order) => order.hybridDelivery &&
      riderOfferSeconds(order, availableQuery.dataUpdatedAt, now) === 0);
    let refresh = false;
    for (const order of expired) {
      const key = order.id + ":" + order.hybridDelivery.offerDeadline;
      if (refreshedExpiredOffers.current.has(key)) continue;
      refreshedExpiredOffers.current.add(key);
      refresh = true;
    }
    if (refresh) void queryClient.invalidateQueries({ queryKey: [orderKeys[1]] });
  }, [availableQuery.data, availableQuery.dataUpdatedAt, online, now, queryClient]);


  const { data: deliverySlots = [] } = useQuery<any[]>({
    queryKey: ["/api/delivery-slots"],
    enabled: isAuthenticated,
    retry: 1,
  });

  const { data: earnings } = useQuery<any>({
    queryKey: ["/api/delivery/earnings"],
    enabled: isAuthenticated,
    retry: 1,
    staleTime: 60000, // Earnings summary — not live state; mutations invalidate when needed
  });

  const { data: stats } = useQuery<any>({
    queryKey: ["/api/delivery/stats"],
    enabled: isAuthenticated,
    retry: 1,
    staleTime: 60000, // Delivery stats summary — not live; mutations invalidate on status changes
  });

  function refreshOrders() {
    return Promise.all(orderKeys.map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
  }

  function hasCurrentSession() {
    return !!sessionToken && sessionToken === localStorage.getItem("deliveryToken");
  }

  const managedReady = online && assignedQuery.isSuccess && availableQuery.isSuccess &&
    assignedQuery.fetchStatus === "idle" && availableQuery.fetchStatus === "idle";

  const actionMutation = useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async ({ order, action }: { order: { id: string; hybridDelivery?: HybridRiderOrder["hybridDelivery"] }; action: RiderAction }) => {
      const currentQuery = action === "claim" ? availableQuery : assignedQuery;
      const managed = Boolean(order.hybridDelivery);
      const liveOrder = managed ? currentQuery.data?.find((current) => current.id === order.id) : order;
      if (!hasCurrentSession() || !navigator.onLine) throw { status: 400, message: "Reconnect before trying again." };
      if (!liveOrder || (managed && (!managedReady ||
        liveOrder.hybridDelivery?.expectedRevision !== order.hybridDelivery?.expectedRevision ||
        !riderActions(liveOrder, deliveryPersonId, action === "claim" && offerSeconds(liveOrder, Date.now()) > 0).includes(action)))) {
        throw { status: 409, message: "This offer or assignment has changed." };
      }
      const key = action + ":" + order.id + ":" + order.hybridDelivery?.expectedRevision;
      const body = managed ? intents.current.begin(key, riderActionRevision(liveOrder, action)) : undefined;
      try {
        const response = await apiRequest("POST", '/api/delivery/orders/' + order.id + '/' + action, body);
        const data = await response.json();
        if (!response.ok) throw { status: response.status, message: data?.message };
        if (managed && action === "claim" && (data?.assignedTo !== deliveryPersonId || !data?.hybridDelivery?.assignmentRevision)) {
          throw { status: 409, message: "This offer is no longer assigned to you." };
        }
        if (managed) intents.current.clear(key);
        return managed && action === "claim" ? data.hybridDelivery.assignmentRevision as number : null;
      } catch (error) {
        if (managed && !hybridActionError(error).ambiguous) intents.current.clear(key);
        throw error;
      }
    },
    onSuccess: async (assignmentRevision, { order, action }) => {
      if (!hasCurrentSession()) return;
      if (order.hybridDelivery) await refreshOrders();
      else void refreshOrders();
      if (!hasCurrentSession()) return;
      void queryClient.invalidateQueries({ queryKey: ["/api/delivery/stats"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/delivery/earnings"] });
      if (action === "claim") {
        if (assignmentRevision !== null) {
          const current = queryClient.getQueryData<HybridRiderOrder[]>([orderKeys[0]])?.find((item) => item.id === order.id);
          if (current?.assignedTo !== deliveryPersonId || current?.hybridDelivery?.assignmentRevision !== assignmentRevision) {
            toast({ title: "Assignment changed", description: "Check your refreshed deliveries for the current assignment." });
            return;
          }
          setSelectedTab("orders");
        }
        clearNewAssignmentsCount();
      }
      toast({ title: action === "claim" && !order.hybridDelivery ? "Order claimed successfully! You can now pick it up." : successLabels[action] });
    },
    onError: (error, { order }) => {
      if (!hasCurrentSession()) return;
      const { status, message, ambiguous } = hybridActionError(error);
      if (order.hybridDelivery) void refreshOrders();
      toast({
        title: status === 409 ? "Offer or assignment changed" : "Delivery action could not be confirmed",
        description: status === 409 ? message + " Refreshing your deliveries." :
          ambiguous && order.hybridDelivery ? "Check the refreshed order before retrying this action." : message,
        variant: "destructive",
      });
    },
    onSettled: () => { riderActionInFlight.current = false; },
  });

  function runRiderAction(order: HybridRiderOrder, action: RiderAction) {
    if (riderActionInFlight.current) return;
    riderActionInFlight.current = true;
    actionMutation.mutate({ order, action });
  }

  function managedButtons(order: HybridRiderOrder) {
    return riderActions(order, deliveryPersonId, false).map((action) =>
      <Button
        key={action}
        size="sm"
        variant={action === "reject" ? "outline" : "default"}
        disabled={!managedReady || actionMutation.isPending}
        onClick={() => runRiderAction(order, action)}
        data-testid={'button-' + action + '-' + order.id}
      >
        {actionLabels[action]}
      </Button>
    );
  }


  const handleLogout = () => {
    intents.current.clearAll();
    const deliveryQueries = { predicate: (query: { queryKey: readonly unknown[] }) => String(query.queryKey[0]).startsWith("/api/delivery/") };
    void queryClient.cancelQueries(deliveryQueries);
    queryClient.removeQueries(deliveryQueries);
    useDeliveryNotificationStore.getState().clearNotifications();
    console.log("[DASHBOARD] 🚪 Step 1: Logout clicked");
    
    console.log("[DASHBOARD] 🗑️ Step 2: Removing deliveryToken from localStorage");
    localStorage.removeItem("deliveryToken");
    console.log("[DASHBOARD] ✅ Token removed");
    
    console.log("[DASHBOARD] 🗑️ Step 3: Removing deliveryPersonId from localStorage");
    localStorage.removeItem("deliveryPersonId");
    console.log("[DASHBOARD] ✅ PersonId removed");
    
    console.log("[DASHBOARD] 🗑️ Step 4: Removing deliveryPersonName from localStorage");
    localStorage.removeItem("deliveryPersonName");
    console.log("[DASHBOARD] ✅ PersonName removed");
    
    console.log("[DASHBOARD] 🔍 Step 5: Verifying all data was removed:", {
      token: localStorage.getItem("deliveryToken"),
      personId: localStorage.getItem("deliveryPersonId"),
      personName: localStorage.getItem("deliveryPersonName")
    });
    
    console.log("[DASHBOARD] 🚀 Step 6: Redirecting to /delivery/login");
    setLocation("/delivery/login");
    console.log("[DASHBOARD] ✅ Logout complete");
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "accepted_by_delivery":
        return "bg-blue-100 text-blue-800";
      case "prepared":
        return "bg-cyan-100 text-cyan-800";
      case "preparing":
        return "bg-blue-100 text-blue-800";
      case "accepted_by_chef":
        return "bg-green-100 text-green-800";
      case "out_for_delivery":
        return "bg-purple-100 text-purple-800";
      case "delivered":
        return "bg-green-100 text-green-800";
      default:
        return "bg-slate-100 text-slate-800";
    }
  };

  const pendingOrders = orders.filter((o: any) => o.assignedTo && !o.deliveryAcceptedAt && !["accepted_by_delivery","out_for_delivery","delivered","completed","cancelled","rejected","expired"].includes(o.status));
  const activeOrders = orders.filter((o: any) => ["accepted_by_delivery","out_for_delivery"].includes(o.status) || (o.status === "prepared" && o.deliveryAcceptedAt));
  const completedOrders = orders.filter((o: any) => o.status === "delivered");

  // Guard: Don't render dashboard until authenticated
  if (!isAuthenticated) {
    console.log("[DASHBOARD] 🛑 Render guard triggered: Not authenticated - showing loading screen");
    return (
      <div className="min-h-screen bg-white dark:bg-slate-950 flex items-center justify-center">
        <div className="text-center">
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  console.log("[DASHBOARD] ✅ Render guard passed: Rendering dashboard for", deliveryPersonName);

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950">
      {/* Mobile Header */}
      <header className="bg-white dark:bg-slate-800 border-b sticky top-0 z-40">
        <div className="px-3 md:px-6 py-3 md:py-4">
          {/* Delivery Person Name & Actions Row */}
          <div className="flex items-center justify-between gap-2 mb-3 md:mb-0">
            <div className="flex-1 min-w-0">
              <h1 className="text-sm md:text-xl font-bold text-foreground truncate">
                {deliveryPersonName}
              </h1>
            </div>
            <div className="flex items-center gap-1">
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
          
          {/* Status Row - Desktop view with full bell and network status */}
          <div className="hidden md:flex items-center justify-between">
            <div></div>
            <DeliveryNotificationBell wsConnected={wsConnected} />
          </div>

          {/* Status Row - Mobile view simplified */}
          <div className="md:hidden flex items-center gap-2 text-xs justify-between">
            {newAssignmentsCount > 0 && (
              <Badge variant="destructive" className="text-xs flex items-center gap-1">
                <Bell className="h-2.5 w-2.5" />
                {newAssignmentsCount} New
              </Badge>
            )}
            <DeliveryNotificationBell wsConnected={wsConnected} />
          </div>
        </div>
      </header>

      <main className="px-3 md:px-6 py-4 md:py-8">
        <Tabs value={selectedTab} onValueChange={setSelectedTab} className="space-y-4 md:space-y-6">
          <TabsList className="grid w-full grid-cols-3 md:grid-cols-4 h-auto">
            <TabsTrigger value="dashboard" className="text-xs md:text-sm py-2" data-testid="tab-dashboard">Dashboard</TabsTrigger>
            <TabsTrigger value="available" className="text-xs md:text-sm py-2 relative" data-testid="tab-available">
              <span className="hidden md:inline">Available</span>
              <span className="md:hidden">Open</span>
              {availableOrders && availableOrders.length > 0 && (
                <Badge variant="destructive" className="absolute -top-1 -right-1 h-4 w-4 p-0 flex items-center justify-center text-xs">{availableOrders.length}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="orders" className="text-xs md:text-sm py-2" data-testid="tab-orders">Deliveries</TabsTrigger>
            <TabsTrigger value="earnings" className="text-xs md:text-sm py-2" data-testid="tab-earnings">Earnings</TabsTrigger>
          </TabsList>

          <TabsContent value="dashboard" className="space-y-4 md:space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-4">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs md:text-sm font-medium">Pending</CardTitle>
                  <Clock className="h-3 w-3 md:h-4 md:w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-lg md:text-2xl font-bold" data-testid="stat-pending">{stats?.pendingCount || 0}</div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs md:text-sm font-medium">Active</CardTitle>
                  <Package className="h-3 w-3 md:h-4 md:w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-lg md:text-2xl font-bold" data-testid="stat-active">{stats?.activeCount || 0}</div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs md:text-sm font-medium">Completed</CardTitle>
                  <CheckCircle className="h-3 w-3 md:h-4 md:w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold" data-testid="stat-completed-today">{stats?.completedToday || 0}</div>
                </CardContent>
              </Card>
            </div>

            {availableOrders && availableOrders.length > 0 && (
              <Card className="border-orange-200 dark:border-orange-800">
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2">
                      <Bell className="h-5 w-5 text-orange-600" />
                      Available Orders to Claim
                    </CardTitle>
                    <Badge variant="destructive">{availableOrders.length} Available</Badge>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    {availableOrders.map((order: any) => {
                      const timeInfo = order.deliveryTime ? getTimeUntilDelivery(order.deliveryTime) : null;
                      return (
                        <div
                          key={order.id}
                          className={`flex flex-col gap-4 p-4 border border-orange-200 dark:border-orange-800 rounded-lg ${
                            timeInfo?.isPrompt 
                              ? 'bg-red-50 dark:bg-red-950/20 border-red-300 dark:border-red-700' 
                              : 'bg-orange-50 dark:bg-orange-950/20'
                          }`}
                          data-testid={`available-order-${order.id}`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex-1">
                              <p className="font-medium">Order #{order.id.slice(0, 8)}</p>
                              {order.hybridDelivery ? <RiderDeliveryDetails order={order} assigned={false} offerSeconds={offerSeconds(order)} /> : <div className="text-sm text-muted-foreground">{order.chefName}{order.addressPincode && <p>Drop-off PIN {order.addressPincode}</p>}</div>}
                              {order.deliveryDate&&<p className="text-sm mt-1">Scheduled delivery date · {order.deliveryDate}</p>}
                              <p className="text-sm text-muted-foreground mt-1">
                                {format(new Date(order.createdAt), "PPp")}
                              </p>
                              
                              {/* Delivery Time Display - Dashboard */}
                              {order.deliveryTime && (
                                <div className={`mt-3 p-2 rounded flex items-center gap-2 ${
                                  timeInfo?.isPrompt 
                                    ? 'bg-red-100 dark:bg-red-900 border border-red-300' 
                                    : 'bg-amber-100 dark:bg-amber-900/20'
                                }`}>
                                  <Clock className={`h-4 w-4 flex-shrink-0 ${timeInfo?.isPrompt ? 'text-red-600' : 'text-amber-600'}`} />
                                  <div className="text-sm">
                                    <p className="font-semibold">
                                      {(() => {
                                        const slotInfo = order.deliverySlotId ? getSlotInfo(order.deliverySlotId, deliverySlots) : null;
                                        const displayText = formatTime12Hour(order.deliveryTime);
                                        return displayText;
                                      })()}
                                    </p>
                                    {timeInfo && (
                                      <p className={`text-xs font-semibold ${timeInfo.isPrompt ? 'text-red-700 flex items-center gap-1' : 'text-muted-foreground'}`}>
                                        {timeInfo.isPrompt && <AlertCircle className="h-3 w-3" />}
                                        Time left: {timeInfo.display}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                            <div className="text-right">
                              <Badge className={getStatusColor(order.status)}>
                                {orderStatusLabel(order)}
                              </Badge>
                              {order.hybridDelivery ? <RiderPayout order={order} /> : <><p className="font-bold mt-2">₹{order.total}</p>
                              <p className="text-sm text-muted-foreground mt-1">Fee: ₹{order.deliveryFee}</p></>}
                            </div>
                          </div>

                          <Button
                            onClick={() => runRiderAction(order, "claim")}
                            disabled={actionMutation.isPending || (!!order.hybridDelivery && (!managedReady || !riderActions(order, deliveryPersonId, offerSeconds(order) > 0).includes("claim")))}
                            size="default"
                            className={`w-full ${timeInfo?.isPrompt ? 'bg-red-600 hover:bg-red-700' : ''}`}
                            data-testid={`button-claim-${order.id}`}
                          >
                            {actionMutation.isPending ? "Working..." : "Claim This Order"}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle>Recent Deliveries</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {orders && orders.length > 0 ? (
                    orders.slice(0, 5).map((order: any) => {
                      const timeInfo = order.deliveryTime ? getTimeUntilDelivery(order.deliveryTime) : null;
                      return (
                        <div
                          key={order.id}
                          className={`flex flex-col gap-4 p-4 border rounded-lg ${
                            timeInfo?.isPrompt ? 'border-orange-400 bg-orange-50 dark:bg-orange-950/20' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex-1">
                              <p className="font-medium">Order #{order.id.slice(0, 8)}</p>
                              {order.hybridDelivery ? <RiderDeliveryDetails order={order} assigned={order.assignedTo === deliveryPersonId && order.hybridDelivery.route === "platform_assigned"} /> : <>
                              <p className="text-sm text-muted-foreground">
                                {order.customerName} <span className="hidden">• {order.phone}</span>
                              </p>
                              <p className="text-sm text-muted-foreground flex items-center gap-1 mt-1">
                                <MapPin className="h-3 w-3" />
                                {order.address}
                              </p>
                              {order.deliveryInstructions&&<p className="text-sm whitespace-pre-wrap mt-1">{order.deliveryInstructions}</p>}
                              </>}
                              {order.deliveryDate&&<p className="text-sm mt-1">Scheduled delivery date · {order.deliveryDate}</p>}
                              <p className="text-sm text-muted-foreground mt-1">
                                {format(new Date(order.createdAt), "PPp")}
                              </p>
                              
                              {/* Delivery Time Display */}
                              {order.deliveryTime && (
                                <div className={`mt-3 p-2 rounded flex items-center gap-2 ${
                                  timeInfo?.isPrompt 
                                    ? 'bg-orange-100 dark:bg-orange-900' 
                                    : 'bg-blue-50 dark:bg-blue-900/20'
                                }`}>
                                  <Clock className={`h-4 w-4 ${timeInfo?.isPrompt ? 'text-orange-600' : 'text-blue-600'}`} />
                                  <div className="text-sm">
                                    <p className="font-semibold">
                                      {(() => {
                                        const slotInfo = order.deliverySlotId ? getSlotInfo(order.deliverySlotId, deliverySlots) : null;
                                        const displayText = formatTime12Hour(order.deliveryTime);
                                        return displayText;
                                      })()}
                                    </p>
                                    {timeInfo && (
                                      <p className={`text-xs ${timeInfo.isPrompt ? 'text-orange-700 font-bold' : 'text-muted-foreground'}`}>
                                        {timeInfo.isPrompt && '⏰ '} Time left: {timeInfo.display}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                            <div className="text-right">
                              <Badge className={getStatusColor(order.status)}>
                                {orderStatusLabel(order)}
                              </Badge>
                              {order.hybridDelivery ? <RiderPayout order={order} /> : <><p className="font-bold mt-2">₹{order.total}</p></>}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {order.hybridDelivery ? managedButtons(order) : <>
                            {order.assignedTo === deliveryPersonId && !order.deliveryAcceptedAt &&
                              ["accepted_by_chef", "prepared"].includes(order.status) && (
                                <Button size="sm" disabled={actionMutation.isPending}
                                  onClick={() => runRiderAction(order, "accept")}>Accept delivery</Button>
                            )}
                            {(order.status === "accepted_by_chef" || order.status === "accepted_by_delivery" || order.status === "prepared") && (
                              <Button
                                size="sm"
                                onClick={() => runRiderAction(order, "pickup")}
                                disabled={actionMutation.isPending}
                                className="bg-purple-600 hover:bg-purple-700"
                                data-testid={`button-pickup-${order.id}`}
                              >
                                Mark as Picked Up
                              </Button>
                            )}
                            {order.status === "out_for_delivery" && (
                              <Button
                                onClick={() => runRiderAction(order, "deliver")}
                                disabled={actionMutation.isPending}
                                size="sm"
                                variant="default"
                                data-testid={`button-deliver-${order.id}`}
                              >
                                Mark as Delivered
                              </Button>
                            )}
                            </>}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-center text-muted-foreground py-8">No orders assigned yet</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="available" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Bell className="h-5 w-5 text-orange-600" />
                  Available Orders to Claim
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {availableOrders && availableOrders.length > 0 ? (
                    availableOrders.map((order: any) => {
                      const timeInfo = order.deliveryTime ? getTimeUntilDelivery(order.deliveryTime) : null;
                      return (
                        <div
                          key={order.id}
                          className={`flex flex-col gap-4 p-4 border border-orange-200 dark:border-orange-800 rounded-lg ${
                            timeInfo?.isPrompt 
                              ? 'bg-red-50 dark:bg-red-950/20 border-red-300 dark:border-red-700' 
                              : 'bg-orange-50 dark:bg-orange-950/20'
                          }`}
                          data-testid={`available-order-${order.id}`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex-1">
                              <p className="font-medium">Order #{order.id.slice(0, 8)}</p>
                              {order.hybridDelivery ? <RiderDeliveryDetails order={order} assigned={false} offerSeconds={offerSeconds(order)} /> : <div className="text-sm text-muted-foreground">{order.chefName}{order.addressPincode && <p>Drop-off PIN {order.addressPincode}</p>}</div>}
                              {order.deliveryDate&&<p className="text-sm mt-1">Scheduled delivery date · {order.deliveryDate}</p>}
                              <p className="text-sm text-muted-foreground mt-1">
                                {format(new Date(order.createdAt), "PPp")}
                              </p>
                              
                              {/* Delivery Time Display - Available Tab */}
                              {order.deliveryTime && (
                                <div className={`mt-3 p-2 rounded flex items-center gap-2 ${
                                  timeInfo?.isPrompt 
                                    ? 'bg-red-100 dark:bg-red-900 border border-red-300' 
                                    : 'bg-amber-100 dark:bg-amber-900/20'
                                }`}>
                                  <Clock className={`h-4 w-4 flex-shrink-0 ${timeInfo?.isPrompt ? 'text-red-600' : 'text-amber-600'}`} />
                                  <div className="text-sm">
                                    <p className="font-semibold">
                                      {(() => {
                                        const slotInfo = order.deliverySlotId ? getSlotInfo(order.deliverySlotId, deliverySlots) : null;
                                        const displayText = formatTime12Hour(order.deliveryTime);
                                        return displayText;
                                      })()}
                                    </p>
                                    {timeInfo && (
                                      <p className={`text-xs font-semibold ${timeInfo.isPrompt ? 'text-red-700 flex items-center gap-1' : 'text-muted-foreground'}`}>
                                        {timeInfo.isPrompt && <AlertCircle className="h-3 w-3" />}
                                        Time left: {timeInfo.display}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                            <div className="text-right">
                              <Badge className={getStatusColor(order.status)}>
                                {orderStatusLabel(order)}
                              </Badge>
                              {order.hybridDelivery ? <RiderPayout order={order} /> : <><p className="font-bold mt-2">₹{order.total}</p>
                              <p className="text-sm text-muted-foreground mt-1">Fee: ₹{order.deliveryFee}</p></>}
                            </div>
                          </div>

                          <Button
                            onClick={() => runRiderAction(order, "claim")}
                            disabled={actionMutation.isPending || (!!order.hybridDelivery && (!managedReady || !riderActions(order, deliveryPersonId, offerSeconds(order) > 0).includes("claim")))}
                            size="default"
                            className={`w-full ${timeInfo?.isPrompt ? 'bg-red-600 hover:bg-red-700' : ''}`}
                            data-testid={`button-claim-${order.id}`}
                          >
                            {actionMutation.isPending ? "Working..." : "Claim This Order"}
                          </Button>
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-center text-muted-foreground py-8">
                      No available orders at the moment. You'll be notified when new orders are available.
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="orders" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>All My Deliveries</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {orders && orders.length > 0 ? (
                    orders.map((order: any) => {
                      const timeInfo = order.deliveryTime ? getTimeUntilDelivery(order.deliveryTime) : null;
                      return (
                        <div
                          key={order.id}
                          className={`flex flex-col gap-4 p-4 border rounded-lg ${
                            timeInfo?.isPrompt ? 'border-orange-400 bg-orange-50 dark:bg-orange-950/20' : ''
                          }`}
                          data-testid={`order-card-${order.id}`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex-1">
                              <p className="font-medium">Order #{order.id.slice(0, 8)}</p>
                              {order.hybridDelivery ? <RiderDeliveryDetails order={order} assigned={order.assignedTo === deliveryPersonId && order.hybridDelivery.route === "platform_assigned"} /> : <>
                              <p className="text-sm text-muted-foreground">
                                {order.customerName} <span className="hidden">• {order.phone}</span>
                              </p>
                              <p className="text-sm text-muted-foreground flex items-center gap-1 mt-1">
                                <MapPin className="h-3 w-3" />
                                {order.address}
                              </p>
                              {order.deliveryInstructions&&<p className="text-sm whitespace-pre-wrap mt-1">{order.deliveryInstructions}</p>}
                              </>}
                              {order.deliveryDate&&<p className="text-sm mt-1">Scheduled delivery date · {order.deliveryDate}</p>}
                              <p className="text-sm text-muted-foreground mt-1">
                                {format(new Date(order.createdAt), "PPp")}
                              </p>
                              
                              {/* Delivery Time Display - Orders Tab */}
                              {order.deliveryTime && (
                                <div className={`mt-3 p-2 rounded flex items-center gap-2 ${
                                  timeInfo?.isPrompt 
                                    ? 'bg-orange-100 dark:bg-orange-900' 
                                    : 'bg-blue-50 dark:bg-blue-900/20'
                                }`}>
                                  <Clock className={`h-4 w-4 ${timeInfo?.isPrompt ? 'text-orange-600' : 'text-blue-600'}`} />
                                  <div className="text-sm">
                                    <p className="font-semibold">
                                      {(() => {
                                        const slotInfo = order.deliverySlotId ? getSlotInfo(order.deliverySlotId, deliverySlots) : null;
                                        const displayText = formatTime12Hour(order.deliveryTime);
                                        return displayText;
                                      })()}
                                    </p>
                                    {timeInfo && (
                                      <p className={`text-xs ${timeInfo.isPrompt ? 'text-orange-700 font-bold' : 'text-muted-foreground'}`}>
                                        {timeInfo.isPrompt && '⏰ '} Time left: {timeInfo.display}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                            <div className="text-right">
                              <Badge className={getStatusColor(order.status)}>
                                {orderStatusLabel(order)}
                              </Badge>
                              {order.hybridDelivery ? <RiderPayout order={order} /> : <><p className="font-bold mt-2">₹{order.total}</p>
                              <p className="text-sm text-muted-foreground mt-1">Fee: ₹{order.deliveryFee}</p></>}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {order.hybridDelivery ? managedButtons(order) : <>
                            {order.assignedTo === deliveryPersonId && !order.deliveryAcceptedAt &&
                              ["accepted_by_chef", "prepared"].includes(order.status) && (
                                <Button size="sm" disabled={actionMutation.isPending}
                                  onClick={() => runRiderAction(order, "accept")}>Accept delivery</Button>
                            )}
                            {(order.status === "preparing" || order.status === "accepted_by_delivery" || order.status === "prepared") && (
                              <Button
                                size="sm"
                                onClick={() => runRiderAction(order, "pickup")}
                                disabled={actionMutation.isPending}
                                className="bg-purple-600 hover:bg-purple-700"
                              >
                                Mark as Picked Up
                              </Button>
                            )}
                            {order.status === "out_for_delivery" && (
                              <Button
                                onClick={() => runRiderAction(order, "deliver")}
                                disabled={actionMutation.isPending}
                                size="sm"
                                variant="default"
                              >
                                Mark as Delivered
                              </Button>
                            )}
                            </>}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-center text-muted-foreground py-8">No deliveries yet</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="earnings" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Today</CardTitle>
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold" data-testid="earnings-today">₹{earnings?.todayEarnings || 0}</div>
                  <p className="text-xs text-muted-foreground mt-1">{earnings?.todayDeliveries || 0} deliveries</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">This Week</CardTitle>
                  <TrendingUp className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold" data-testid="earnings-week">₹{earnings?.weekEarnings || 0}</div>
                  <p className="text-xs text-muted-foreground mt-1">{earnings?.weekDeliveries || 0} deliveries</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">This Month</CardTitle>
                  <DollarSign className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold" data-testid="earnings-month">₹{earnings?.monthEarnings || 0}</div>
                  <p className="text-xs text-muted-foreground mt-1">{earnings?.monthDeliveries || 0} deliveries</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Total Earnings</CardTitle>
                  <DollarSign className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold" data-testid="earnings-total">₹{earnings?.totalEarnings || 0}</div>
                  <p className="text-xs text-muted-foreground mt-1">{earnings?.totalDeliveries || 0} deliveries</p>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Earnings Summary</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex justify-between items-center pb-3 border-b">
                    <span className="text-sm font-medium">Period</span>
                    <span className="text-sm font-medium">Deliveries</span>
                    <span className="text-sm font-medium">Earnings</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm">Today</span>
                    <span className="text-sm">{earnings?.todayDeliveries || 0}</span>
                    <span className="text-sm font-bold">₹{earnings?.todayEarnings || 0}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm">This Week</span>
                    <span className="text-sm">{earnings?.weekDeliveries || 0}</span>
                    <span className="text-sm font-bold">₹{earnings?.weekEarnings || 0}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm">This Month</span>
                    <span className="text-sm">{earnings?.monthDeliveries || 0}</span>
                    <span className="text-sm font-bold">₹{earnings?.monthEarnings || 0}</span>
                  </div>
                  <div className="flex justify-between items-center pt-3 border-t">
                    <span className="font-semibold">Total (All Time)</span>
                    <span className="font-semibold">{earnings?.totalDeliveries || 0}</span>
                    <span className="font-bold text-lg">₹{earnings?.totalEarnings || 0}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
