import { OrderTaxDocuments } from "@/components/OrderTaxDocuments";
import { awaitingReview, forgetSubmission } from "@/lib/manualPaymentReview";
import {orderMilestones,orderStatusLabel,savedOrderBill,savedMoney,savedItemLine,savedItemSummary,savedPayment,savedOrderDate,orderStatusText,activeHistoryOrder,trackedPaymentStatus} from '@/lib/orderPresentation';
import {SavedOrderBill} from '@/components/SavedOrderBill';
import { useEffect, useState } from "react";
import { getApiUrl } from "@/lib/apiBase";
import { getWebSocketURL } from "@/lib/fetchClient";
import { useRoute, useLocation, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useCart } from "@/hooks/use-cart";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import PaymentQRDialog from "@/components/PaymentQRDialog";
import type { Order } from "@/types/order";
import { format } from "date-fns";
import {
  CheckCircle,
  Clock,
  Package,
  Truck,
  Home,
  ChefHat,
  MapPin,
  Phone,
  ShoppingBag,
  CreditCard,
  ArrowLeft,
  User,
  MessageCircle,
  ArrowDown,
} from "lucide-react";
import { queryClient } from "@/lib/queryClient";

export default function OrderTracking() {
  const [, params] = useRoute("/track/:orderId");
  const orderId = params?.orderId;
  const [, setLocation] = useLocation();
  const [wsConnected, setWsConnected] = useState(false);
  const { toast } = useToast();
  const { clearCart } = useCart();

  // ── Payment modal state ─────────────────────────────────────────────────
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [resumeOrderId, setResumeOrderId] = useState<string | null>(null);

  const handleResumePayment = (oId: string) => {
    setResumeOrderId(oId);
    setIsPaymentOpen(true);
  };

  // ✅ Fetch user profile if logged in (for dropdown user scenario)
  const { user, isAuthenticated, userToken } = useAuth();
  const trackingOwner = user?.id;

  const { data: rawOrder, isLoading } = useQuery<Order & { userId?: string | null }>({
    queryKey: ["/api/orders", orderId],
    queryFn: async () => {
      // Don't send auth headers for order tracking - it's publicly accessible by order ID
      const response = await fetch(getApiUrl(`/api/orders/${encodeURIComponent(orderId!)}`), { cache: "no-store" });
      if (!response.ok) {
        if (response.status === 404) {
          throw new Error("Order not found");
        }
        throw new Error("Failed to fetch order");
      }
      return response.json();
    },
    enabled: !!orderId,
    refetchInterval: wsConnected ? 20000 : 3000,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });

  const { data: settlement, isError: settlementUnavailable } = useQuery<{outcome: string; message: string}>({
    queryKey: ["/api/payments/verification-status", orderId],
    enabled: !!orderId && !!rawOrder,
    refetchInterval: 5000,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    queryFn: async () => {
      const response = await fetch(getApiUrl("/api/payments/verification-status/" + encodeURIComponent(orderId!)),
        { cache: "no-store" });
      if (!response.ok) throw new Error("Payment status unavailable");
      return response.json();
    },
  });
  const paymentUnderReview = settlement?.outcome === "review_required" || settlement?.outcome === "suspicious";
  const submitted = awaitingReview(orderId,rawOrder?.paymentStatus,rawOrder?.status,settlement?.outcome);
  const canResumePayment = !submitted && !settlementUnavailable && settlement?.outcome === "pending";
  useEffect(() => {
    if (orderId && (settlement?.outcome === "confirmed" || settlement?.outcome === "failed" ||
        rawOrder?.paymentStatus === "confirmed" || ["cancelled","rejected","expired","refunded"].includes(rawOrder?.status ?? ""))) {
      forgetSubmission(orderId);
    }
  }, [orderId, settlement?.outcome, rawOrder?.paymentStatus, rawOrder?.status]);

  useEffect(() => {
    if (!orderId || !rawOrder || settlement?.outcome !== "pending" ||
        new URLSearchParams(window.location.search).get("cashfree") !== "1") return;
    const proof = localStorage.getItem("rotihai.gateway." + orderId);
    const ownerToken = isAuthenticated && trackingOwner && rawOrder.userId === trackingOwner ? userToken : null;
    if (!proof && !ownerToken) return;
    const controller = new AbortController();
    const reconcile = async () => {
      try {
        const response = await fetch(getApiUrl("/api/payments/gateway/orders/" + encodeURIComponent(orderId) + "/reconcile"), {
          method: "POST", cache: "no-store", signal: controller.signal,
          headers: proof ? { "X-RotiHai-Payment-Proof": proof } : { Authorization: "Bearer " + ownerToken },
        });
        if (response.ok && (await response.json()).outcome !== "pending") {
          void queryClient.invalidateQueries({ queryKey: ["/api/orders", orderId] });
          void queryClient.invalidateQueries({ queryKey: ["/api/payments/verification-status", orderId] });
        }
      } catch { /* Tracking keeps polling the stored payment status. */ }
    };
    void reconcile();
    return () => controller.abort();
  }, [orderId, rawOrder?.id, rawOrder?.userId, settlement?.outcome, isAuthenticated, trackingOwner, userToken]);

  // Cast to any to access all properties (including extended ones from backend)
  const order = rawOrder && { ...rawOrder, paymentStatus: trackedPaymentStatus(rawOrder.paymentStatus, settlement?.outcome) } as any;
  const paymentLabel = paymentUnderReview ? "Under review" : submitted ? "Verification in progress" :
    order?.paymentStatus === "confirmed" && !savedPayment(order).refundPaise && order.status !== "refunded" ? "Verified" : undefined;

  useEffect(() => {
    setWsConnected(false);
    if (!orderId || !userToken || !isAuthenticated || !user?.id || rawOrder?.userId !== user.id) return;
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/orders", orderId] });
      void queryClient.invalidateQueries({ queryKey: ["/api/payments/verification-status", orderId] });
    };
    const connect = () => {
      try {
        socket = new WebSocket(getWebSocketURL(`/ws?token=${encodeURIComponent(userToken)}&type=customer`));
      } catch { return; }
      socket.onopen = () => {
        if (disposed) return;
        setWsConnected(true);
        refresh();
      };
      socket.onmessage = (event) => {
        if (disposed) return;
        try {
          const data = JSON.parse(event.data);
          if (data?.type === "order_update" && data.data?.id === orderId) refresh();
        } catch { /* Polling handles malformed events. */ }
      };
      socket.onclose = (event) => {
        if (disposed) return;
        setWsConnected(false);
        refresh();
        if (event.code !== 1008) retry = setTimeout(connect, 5000);
      };
    };
    connect();
    return () => {
      disposed = true;
      clearTimeout(retry);
      socket?.close();
    };
  }, [orderId, userToken, isAuthenticated, rawOrder?.userId, user?.id]);

  const getStatusColor = (status: string) => {
    switch (status) {
      case "pending":
        return "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200";
      case "confirmed":
        return "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200";
      case "accepted_by_chef":
        return "bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200";
      case "preparing":
        return "bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200";
      case "prepared":
        return "bg-cyan-100 text-cyan-800 dark:bg-cyan-900 dark:text-cyan-200";
      case "accepted_by_delivery":
        return "bg-teal-100 text-teal-800 dark:bg-teal-900 dark:text-teal-200";
      case "out_for_delivery":
        return "bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200";
      case "delivered":
      case "completed":
        return "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200";
      case "cancelled":
        return "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200";
      default:
        return "bg-slate-100 text-slate-800 dark:bg-slate-900 dark:text-slate-200";
    }
  };

  const getPaymentStatusColor = (status: string) => {
    switch (status) {
      case "pending":
        return "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200";
      case "paid":
        return "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200";
      case "confirmed":
        return "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200";
      default:
        return "bg-slate-100 text-slate-800 dark:bg-slate-900 dark:text-slate-200";
    }
  };

  const handleWhatsAppSupport = () => {
    if (!order) return;

    const message = `Hi! I need help with my order.\n\nOrder ID: #${order.id.slice(0, 8)}\nStatus: ${order.status.toUpperCase().replace(/_/g, " ")}\nTotal: ₹${order.total}\n\nCan you please assist me?`;
    const whatsappUrl = `https://wa.me/918169020290?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
  };

  const getOrderProgress = (order:Order & {reviewHeld?:boolean}, label?:string)=>{
 const facts=orderMilestones(order);
 const chefAccepted=["accepted_by_chef","preparing","prepared","accepted_by_delivery","out_for_delivery","delivered","completed"].includes(order.status);
 return [
  {key:"placed",label:"Order Placed",icon:<ShoppingBag className="h-5 w-5"/>,completed:true,description:format(new Date(order.createdAt),"MMM d, h:mm a")},
  {key:"payment",label:"Payment",icon:<CreditCard className="h-5 w-5"/>,completed:!order.reviewHeld && order.paymentStatus==="confirmed",description:label ?? savedPayment(order).statusLabel},
  {key:"preparing",label:"Preparing",icon:<ChefHat className="h-5 w-5"/>,completed:chefAccepted,
   description:facts.prepared?"Food is ready":facts.moving?"Delivery in progress":chefAccepted?"Awaiting kitchen ready confirmation":"Waiting for chef to accept"},
  {key:"delivery",label:facts.moving?"Out for Delivery":facts.driverAccepted?"Delivery Person Accepted":"Delivery",
   icon:<Truck className="h-5 w-5"/>,completed:facts.driverAccepted||facts.moving,
   description:["delivered","completed"].includes(order.status)?"Delivered"+(order.deliveryPersonName?" by "+order.deliveryPersonName:""):
    facts.moving?(order.deliveryPersonName||"Delivery partner")+" is on the way":
    facts.driverAccepted?"Accepted by "+(order.deliveryPersonName||"delivery partner"):
    order.assignedTo?"Driver assigned; awaiting acceptance":"Waiting for delivery assignment"},
  {key:"delivered",label:"Delivered",icon:<Home className="h-5 w-5"/>,completed:["delivered","completed"].includes(order.status),
   description:order.deliveredAt?format(new Date(order.deliveredAt),"MMM d, h:mm a"):["delivered","completed"].includes(order.status)?"Delivery complete":"Not yet delivered"},
 ];
};

  if (isLoading) {
    return (
      <div className="min-h-screen bg-muted/30 flex items-center justify-center">
        <Card className="w-full max-w-md">
          <CardContent className="p-8 text-center">
            <Package className="h-12 w-12 mx-auto mb-4 text-muted-foreground animate-pulse" />
            <p className="text-muted-foreground">Loading order details...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen bg-muted/30 flex items-center justify-center">
        <Card className="w-full max-w-md">
          <CardContent className="p-8 text-center">
            <Package className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
            <h2 className="text-xl font-semibold mb-2">Order Not Found</h2>
            <p className="text-muted-foreground mb-4">
              We couldn't find the order you're looking for.
            </p>
            <Link href="/">
              <Button data-testid="button-home">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to Home
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted/30">
      <header className="bg-background border-b sticky top-0 z-50">
        <div className="max-w-4xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <Link href="/">
              <Button variant="ghost" data-testid="button-back">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back
              </Button>
            </Link>
            <h1 className="text-xl font-bold">{activeHistoryOrder(order.status)?'Track order':'Order details'}</h1>
            <Button
              variant="outline"
              size="sm"
              onClick={handleWhatsAppSupport}
              className="text-green-600 hover:text-green-700 border-green-600 hover:border-green-700"
            >
              <MessageCircle className="h-4 w-4 mr-2" />
              Chat Support
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        <Card>
          <CardHeader>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <CardTitle className="text-2xl">Order #{order.id.slice(0, 8)}</CardTitle>
                <p className="text-sm text-muted-foreground mt-1">
                  Placed on {format(new Date(order.createdAt), "PPpp")}
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <Badge className={getStatusColor(order.status)} data-testid="badge-status">
                  <Clock className="h-3 w-3 mr-1" />
              Order: {orderStatusLabel(order)}
                </Badge>
                {order.requiresChefConfirmation && (
                  <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200">
                    Late Pre-order (Pending Chef Confirmation)
                  </Badge>
                )}
                <Badge className={getPaymentStatusColor(order.paymentStatus)} data-testid="badge-payment">
                  <CreditCard className="h-3 w-3 mr-1" />
              Payment: {paymentLabel ?? savedPayment(order).statusLabel}
                </Badge>
              </div>
            </div>
          </CardHeader>
        </Card>

        {wsConnected && activeHistoryOrder(order.status) && (
          <div className="bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg p-3 flex items-center gap-2">
            <div className="h-2 w-2 bg-green-500 rounded-full animate-pulse"></div>
            <p className="text-sm text-green-800 dark:text-green-200">
              Live tracking active - updates will appear automatically
            </p>
          </div>
        )}

        {submitted && !settlementUnavailable && (
          <div role="status" className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
            <p className="font-semibold">Payment verification in progress</p>
            <p>Please don’t pay again. This page will update automatically once your payment is verified.</p>
          </div>
        )}
        {paymentUnderReview && (
          <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            {settlement?.message}
          </div>
        )}
        {settlementUnavailable && order.paymentStatus === "pending" && !paymentUnderReview && (
          <p role="status" className="text-sm text-muted-foreground">
            Payment status is temporarily unavailable. If you have paid, please do not pay again.
          </p>
        )}

        {canResumePayment && order.paymentStatus === "pending" && !["cancelled","rejected","expired","failed","refunded"].includes(order.status) && (
          <Card className="border-orange-200 bg-gradient-to-r from-orange-50 to-amber-50 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 right-0 p-4 opacity-10 pointer-events-none">
              <CreditCard className="w-24 h-24 text-orange-900" />
            </div>
            <CardContent className="p-5 md:p-6 relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="bg-orange-100 text-orange-800 border-orange-300">Action Required</Badge>
                  <h3 className="text-lg font-bold text-orange-950">
                    Payment Pending
                  </h3>
                </div>
                <p className="text-sm text-orange-800 mt-2 max-w-md">
                  Your payment is not confirmed yet. If you have already paid, wait for verification before attempting another payment.
                </p>
                <button 
                  onClick={() => {
                    document.getElementById('order-summary-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }}
                  className="text-xs font-bold text-orange-700 mt-3 flex items-center gap-1 hover:text-orange-900 transition-colors"
                >
                  View order summary below <ArrowDown className="w-3 h-3" />
                </button>
              </div>

              <div className="flex flex-col gap-2 md:min-w-[200px] w-full md:w-auto">
                <Button
                  size="lg"
                  className="w-full bg-orange-600 hover:bg-orange-700 text-white shadow-md font-bold text-base"
                  onClick={() => handleResumePayment(order.id)}
                >
                  <CreditCard className="w-5 h-5 mr-2" />
                  Pay ₹{order.total} Now
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {activeHistoryOrder(order.status)&&(<Card>
          <CardHeader>
            <CardTitle className="text-lg">Order Status Tracker</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="relative">
              {getOrderProgress({...order,reviewHeld:paymentUnderReview},paymentLabel).map((step, idx) => (
                <div key={step.key} className="flex gap-4 pb-6 last:pb-0">
                  <div className="relative flex flex-col items-center">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center z-10 ${step.completed
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                        }`}
                    >
                      {step.icon}
                    </div>
                    {idx < getOrderProgress(order).length - 1 && (
                      <div
                        className={`w-0.5 h-full absolute top-10 ${step.completed ? "bg-primary" : "bg-muted"
                          }`}
                      />
                    )}
                  </div>

                  <div className="flex-1 -mt-1">
                    <p
                      className={`font-semibold ${step.completed ? "text-foreground" : "text-muted-foreground"
                        }`}
                    >
                      {step.label}
                    </p>
                    <p className="text-sm text-muted-foreground mt-0.5">{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent></Card>)}

        <div className="grid gap-6 md:grid-cols-2">
          <Card id="order-summary-section" className="scroll-mt-24">
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Package className="h-5 w-5" />
                Items ordered
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {order.chefName && (
                  <div className="mb-3 pb-2 border-b">
                    <p className="text-xs text-muted-foreground">Prepared by</p>
                    <p className="text-sm md:text-base font-medium flex items-center gap-1">
                      <ChefHat className="h-4 w-4" />
                      {order.chefName}
                    </p>
                  </div>
                )}
                {(Array.isArray(order.items)?order.items:[]).map((item:any, idx:number) => {const line=savedItemLine(item);return <div key={idx} className="flex min-w-0 justify-between gap-4 py-2 text-sm"><div className="min-w-0"><p className="break-words font-medium">{item.name}{item.variantName?' · '+item.variantName:''} × {line.quantity??'?'}</p><p className="mt-1 text-xs text-muted-foreground">{line.offerLabel || savedMoney(line.unitPaise) + " each"}</p>{item.specialInstructions&&<p className="mt-1 break-words text-xs text-muted-foreground">{item.specialInstructions}</p>}</div><span className="shrink-0 font-medium tabular-nums">{savedMoney(line.linePaise)}</span></div>;})}

              </div>
            </CardContent>
          </Card>

          <Card className="min-w-0"><CardHeader><CardTitle className="text-lg">Bill summary</CardTitle></CardHeader><CardContent><SavedOrderBill order={order} paymentLabel={paymentLabel}/></CardContent></Card>
          <OrderTaxDocuments key={order.id+":"+(user?.id??"guest")} orderId={order.id} customerId={user?.id} userToken={userToken}
            historicalRefundPaise={savedPayment(order).refundPaise} />

          <Card className="md:col-span-2">
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <MapPin className="h-5 w-5" />
                Delivery Address
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-medium">{order.customerName}</p>
              <p className="break-words text-sm text-muted-foreground mt-1">{order.address}</p>
              {(order.deliveryDate||order.deliveryTime)&&<p className="text-sm mt-2">Scheduled Delivery · {order.deliveryDate} {order.deliveryTime}</p>}
              {order.deliveryInstructions&&<p className="text-sm whitespace-pre-wrap mt-2">{order.deliveryInstructions}</p>}
              <div className="flex items-center gap-2 mt-2">
                <Phone className="h-4 w-4 text-muted-foreground" />
                <p className="text-sm">{order.phone}</p>
              </div>
            </CardContent>
          </Card>

          {(order.assignedTo && order.deliveryPersonName) && (
            <Card className="md:col-span-2">
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Truck className="h-5 w-5" />
                  Delivery Person
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                    <Truck className="h-6 w-6 text-primary" />
                  </div>
                  <div>
                    <p className="font-medium">{order.deliveryPersonName}</p>
                    {order.deliveryPersonPhone && (
                      <div className="flex items-center gap-2 mt-1">
                        <Phone className="h-4 w-4 text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">{order.deliveryPersonPhone}</p>
                      </div>
                    )}
                  </div>
                </div>
                {order.status === "accepted_by_chef" && (
                  <p className="text-xs text-blue-600 mt-2">
                    🕐 Delivery person is preparing to pick up your order
                  </p>
                )}
                {order.status === "preparing" && (
                  <p className="text-xs text-blue-600 mt-2">
                    👨‍🍳 Food is being prepared - delivery person will pick up soon
                  </p>
                )}
                {order.status === "prepared" && (
                  <p className="text-xs text-blue-600 mt-2">
                    ✅ Food is ready - delivery person is on the way to pick up
                  </p>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        {order.status === "delivered" && (
          <Card className="border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950">
            <CardContent className="p-6 text-center">
              <CheckCircle className="h-12 w-12 mx-auto mb-4 text-green-600 dark:text-green-400" />
              <h3 className="text-xl font-semibold text-green-900 dark:text-green-100 mb-2">
                Order Delivered!
              </h3>
              <p className="text-green-800 dark:text-green-200">
                Thank you for ordering from RotiHai. We hope you enjoyed your meal!
              </p>
              {order.deliveredAt && (
                <p className="text-sm text-green-700 dark:text-green-300 mt-2">
                  Delivered on {format(new Date(order.deliveredAt), "PPpp")}
                </p>
              )}
            </CardContent>
          </Card>
        )}
      </main>

      {/* ── Resume Payment Modal ─────────────────────────────────────────── */}
      {resumeOrderId && (
        <PaymentQRDialog
          isOpen={isPaymentOpen}
          onClose={() => {
            setIsPaymentOpen(false);
            setResumeOrderId(null);
          }}
          paymentData={{
            orderId: resumeOrderId,
            amount: order?.total ?? 0,
            customerName: order?.customerName ?? "",
            phone: order?.phone ?? "",
            address: order?.address ?? "",
          }}
          onOrderSuccess={() => {
            setIsPaymentOpen(false);
            setResumeOrderId(null);
            
            // ✅ FIX: Clear the specific cart for this order so it doesn't linger
            if (order?.categoryId && order?.chefId) {
              clearCart(order.categoryId, order.chefId);
            }

            toast({
              title: "📋 Order Received",
              description: "Your order has been received. Waiting for admin confirmation...",
              className: "bg-green-600 text-white border-none shadow-xl",
            });
            queryClient.invalidateQueries({ queryKey: ["/api/orders", resumeOrderId] });
            queryClient.invalidateQueries({ queryKey: ["active-order"] });
            setLocation("/");
          }}
        />
      )}
    </div>
  );
}
