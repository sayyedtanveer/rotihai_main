import { orderDirectionsUrl } from "@/lib/orderDirections";
import { savedBillingDistance } from "@/lib/orderPresentation";
import {AdminOrderCard} from '@/components/admin/AdminOrderCard';
import {savedPayment} from '@/lib/orderPresentation';

import { useQuery, useMutation } from "@tanstack/react-query";
import api from "@/lib/apiClient";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@/components/ui/pagination";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { Chef, Order } from "@shared/schema";
import type { InstantOrderApproval } from "@shared/instantOrderApproval";
import { InstantOrderPolicySettings } from "@/components/admin/InstantOrderPolicySettings";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";
import { format } from "date-fns";
import { CheckCircle, Clock, CreditCard, ExternalLink, Search, Filter } from "lucide-react";
import { useState, useEffect } from "react";
import { playNotificationSoundTwoTone } from "@/lib/notificationSound";
import { getWebSocketURL } from "@/lib/fetchClient";

type PaymentEvidence = {
  gatewayLedgerAvailable: boolean;
  attempt: { provider: string; merchant_order_id: string; provider_order_id: string | null; amount_paise: string; last_payment_state: string | null } | null;
  receipts: { provider: string; transaction_id: string; amount_paise: string; outcome: string; reason: string | null }[];
  refunds: { refund_id: string; provider_refund_id: string | null; amount_paise: string; state: string }[];
};

const evidenceMoney = (paise: string) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR",
}).format(Number(paise) / 100);

export default function AdminPayments() {
  const { toast } = useToast();
  const [currentPage, setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState("pending"); // Show only pending by default
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [assignChefDialogOpen, setAssignChefDialogOpen] = useState(false);
  const [selectedOrderForChefAssignment, setSelectedOrderForChefAssignment] = useState<Order | null>(null);
  const [selectedChefId, setSelectedChefId] = useState("");
  const itemsPerPage = 100;
  const [evidenceInput, setEvidenceInput] = useState("");
  const [evidenceOrder, setEvidenceOrder] = useState("");
  const evidence = useQuery({
    queryKey: ["/api/admin/payment-evidence", evidenceOrder],
    enabled: Boolean(evidenceOrder),
    retry: false,
    queryFn: async () => (await api.get<PaymentEvidence>("/api/admin/payment-evidence/" + encodeURIComponent(evidenceOrder))).data,
  });

  // 📡 WebSocket listener for real-time order updates (cancel, status changes, etc.)
  useEffect(() => {
    const token = localStorage.getItem("adminToken");
    if (!token) return;

    const wsUrl = getWebSocketURL(`/ws?type=admin&token=${encodeURIComponent(token)}`);
    const ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      console.log("✅ AdminPayments WebSocket connected for real-time updates");
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        // Listen for order updates (payment status changes, cancellations, etc.)
        if (data.type === "order_update" || data.type === "new_order") {
          const order = data.data as Order;
          console.log("📡 AdminPayments received order update:", {
            orderId: order.id,
            status: order.status,
            paymentStatus: order.paymentStatus,
          });

          // Refresh payment orders list to show updated status
          queryClient.invalidateQueries({ queryKey: ["/api/admin", "orders", "payments"] });
          queryClient.invalidateQueries({ queryKey: ["/api/admin", "orders"] });
        }
      } catch (error) {
        console.error("❌ WebSocket message parse error:", error);
      }
    };

    ws.onerror = (error) => {
      console.error("❌ AdminPayments WebSocket error:", error);
    };

    return () => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    };
  }, []);

  const { data: orders, isLoading } = useQuery<(Order & { instantApproval?: InstantOrderApproval })[]>({
    queryKey: ["/api/admin", "orders", "payments"],
    queryFn: async () => {
      const response = await api.get("/api/admin/orders");
      const allOrders = response.data;
      // All statuses are available to the existing client-side filters.
      const filteredOrders = [...allOrders];
      // Sort by latest first (descending order by createdAt)
      return filteredOrders.sort((a: Order, b: Order) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    },
  });

  const { data: chefs } = useQuery<Chef[]>({
    queryKey: ["/api/admin", "chefs"],
    queryFn: async () => {
      const response = await api.get("/api/admin/chefs");
      return response.data;
    },
  });

  const markAsPaidMutation = useMutation({
    mutationFn: async ({ orderId }: { orderId: string }) => {
      const response = await api.patch(`/api/admin/orders/${orderId}/payment`, {
        paymentStatus: "paid"
      });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "orders", "payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "orders"] });

      toast({
        title: "✓ Marked as Paid",
        description: "Payment verified. Click 'Confirm & Send to Chef' to proceed.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Update failed",
        description: error?.response?.data?.message || error?.message || "Failed to mark as paid",
        variant: "destructive",
      });
    },
  });

  const confirmPaymentMutation = useMutation({
    mutationFn: async ({ orderId }: { orderId: string; userId?: string }) => {
      const response = await api.patch(`/api/admin/orders/${orderId}/payment`, {
        paymentStatus: "confirmed"
      });
      return response.data;
    },
    onSuccess: (data: any, variables: { orderId: string; userId?: string }) => {
      // 🔊 Play notification sound
      playNotificationSoundTwoTone();

      queryClient.invalidateQueries({ queryKey: ["/api/admin", "orders", "payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/dashboard/metrics"] });

      toast({
        title: "✓ Order Confirmed & Sent to Chef",
        description: "Chef is now preparing the order",
      });

      const customerUserId = data?.order?.userId ?? variables.userId;
      if (customerUserId) {
        // 📱 Send push notification to offline customers if push is configured
        try {
          api.post("/api/push/send", {
            userType: "customer",
            userId: customerUserId,
            notification: {
              title: "✓ Payment Confirmed",
              body: "Your order has been confirmed. Chef is preparing it now.",
              tag: "payment-confirmation",
            },
          }).catch((e) => {
            console.log("ℹ️ Push notification send failed or not configured", e.message);
          });
        } catch (e) {
          // Ignore synchronous errors in setting up the request
        }
      } else {
        console.log("ℹ️ Skipping push send because customer userId is not available after confirmation");
      }
    },
    onError: (error: any) => {
      toast({
        title: "Update failed",
        description: error?.response?.data?.message || error?.message || "Failed to confirm order",
        variant: "destructive",
      });
    },
  });

  const assignChefMutation = useMutation({
    mutationFn: async ({ orderId, chefId }: { orderId: string; chefId: string }) => {
      const response = await api.post(`/api/admin/orders/${orderId}/assign-chef`, { chefId });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "orders", "payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin", "orders"] });
      setAssignChefDialogOpen(false);
      setSelectedOrderForChefAssignment(null);
      setSelectedChefId("");
      toast({
        title: "Chef Reassigned",
        description: "Order has been reassigned to the selected chef successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Reassignment failed",
        description: error.response?.data?.message || "Failed to reassign chef",
        variant: "destructive",
      });
    },
  });

  const handleOpenAssignChefDialog = (order: Order) => {
    setSelectedOrderForChefAssignment(order);
    setSelectedChefId("");
    setAssignChefDialogOpen(true);
  };

  const handleAssignChef = () => {
    if (!selectedOrderForChefAssignment || !selectedChefId) {
      toast({
        title: "Validation error",
        description: "Please select a chef",
        variant: "destructive",
      });
      return;
    }
    assignChefMutation.mutate({
      orderId: selectedOrderForChefAssignment.id,
      chefId: selectedChefId,
    });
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

  const getOrderStatusColor = (status: string) => {
    switch (status) {
      case "pending":
        return "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200";
      case "confirmed":
        return "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200";
      case "accepted_by_chef":
        return "bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200";
      case "preparing":
        return "bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200";
      case "prepared":
        return "bg-cyan-100 text-cyan-800 dark:bg-cyan-900 dark:text-cyan-200";
      case "out_for_delivery":
        return "bg-teal-100 text-teal-800 dark:bg-teal-900 dark:text-teal-200";
      case "delivered":
        return "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200";
      case "cancelled":
        return "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200";
      default:
        return "bg-slate-100 text-slate-800 dark:bg-slate-900 dark:text-slate-200";
    }
  };

  const getDirectionsUrl = (order: Order) => orderDirectionsUrl(order, chefs?.find(chef => chef.id === order.chefId));

  const formatDistance = (order: Order) => {
    const distance = savedBillingDistance(order);
    return distance === undefined ? "-" : distance.toFixed(2) + " km";
  };

  // Filter and search orders
  const filteredOrders = orders?.filter((order) => {
    const matchesSearch =
      order.customerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      order.phone.includes(searchQuery) ||
      order.id.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesPaymentStatus =
      paymentStatusFilter === "all" || order.paymentStatus === paymentStatusFilter ||
      (paymentStatusFilter === "pending" && order.instantApproval && !order.instantApproval.released && order.status === "pending");

    return matchesSearch && matchesPaymentStatus;
  }) || [];

  // Pagination
  const totalPages = Math.ceil(filteredOrders.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedOrders = filteredOrders.slice(startIndex, endIndex);

  return (
    <AdminLayout>
      <div className="space-y-6">
        <InstantOrderPolicySettings />
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <CreditCard className="w-8 h-8" />
            Payments
          </h1>
          <p className="text-slate-600 dark:text-slate-400 mt-1">
            Review payments and order history
          </p>
          <details className="mt-4 p-4 bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg">
            <summary className="cursor-pointer text-sm font-medium text-blue-900 dark:text-blue-100">Manual UPI review guide</summary>
            <ol className="text-xs text-blue-700 dark:text-blue-300 space-y-1">
              <li>1️⃣ Customer places order → QR code shown automatically</li>
              <li>2️⃣ Customer pays via UPI → Order becomes "Pending"</li>
              <li>3️⃣ <strong>Check UPI app for payment</strong> → Click "✓ Mark as Paid"</li>
              <li>4️⃣ <strong>Then click "Confirm to Chef"</strong> → Order sent to Chef for preparation</li>
              <li>5️⃣ Delivery person picks up → Delivers to customer</li>
            </ol>
          </details>
        </div>

        <Card>
          <CardHeader><CardTitle className="text-lg">Payment and refund evidence</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
              event.preventDefault();
              const orderId = evidenceInput.trim();
              if (orderId === evidenceOrder && orderId) void evidence.refetch();
              else setEvidenceOrder(orderId);
            }}>
              <div className="grow"><Label htmlFor="payment-evidence-order">Order ID</Label>
                <Input id="payment-evidence-order" value={evidenceInput} maxLength={160}
                  onChange={event => setEvidenceInput(event.target.value)} />
              </div>
              <Button type="submit" disabled={!evidenceInput.trim() || evidence.isFetching}>Load saved evidence</Button>
            </form>
            {evidence.isFetching && <p role="status">Loading payment evidence…</p>}
            {evidence.isError && <p role="alert">Saved payment evidence is unavailable.</p>}
            {evidence.data && <div className="space-y-2 break-words text-sm">
              {evidence.data.attempt && <p>Gateway attempt · {evidence.data.attempt.provider} · {evidenceMoney(evidence.data.attempt.amount_paise)} · {evidence.data.attempt.last_payment_state ?? "Status not recorded"} · {evidence.data.attempt.merchant_order_id}
                {evidence.data.attempt.provider_order_id && ` · Provider order ${evidence.data.attempt.provider_order_id}`}</p>}
              <h3 className="font-medium">Receipts</h3>
              {evidence.data.receipts.length ? <ul className="space-y-1">{evidence.data.receipts.map(receipt =>
                <li key={receipt.provider + ":" + receipt.transaction_id}>{receipt.outcome} · {evidenceMoney(receipt.amount_paise)} · {receipt.provider} · {receipt.transaction_id}{receipt.reason && ` · ${receipt.reason}`}</li>)}</ul> : <p>No saved receipts.</p>}
              <h3 className="font-medium">Refunds</h3>
              {!evidence.data.gatewayLedgerAvailable ? <p>Gateway ledger unavailable in this environment.</p> :
                evidence.data.refunds.length ? <ul className="space-y-1">{evidence.data.refunds.map(refund =>
                  <li key={refund.refund_id}>{refund.state} · {evidenceMoney(refund.amount_paise)} · {refund.refund_id}{refund.provider_refund_id && ` · Provider refund ${refund.provider_refund_id}`}</li>)}</ul> : <p>No saved gateway refunds.</p>}
            </div>}
          </CardContent>
        </Card>

        {/* Filters */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Filter className="w-5 h-5" />
              Filters
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col md:flex-row gap-4">
              <div className="flex-1">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <Input
                    placeholder="Search by order ID, customer name, or phone..."
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="pl-10"
                  />
                </div>
              </div>
              <Select
                value={paymentStatusFilter}
                onValueChange={(value) => {
                  setPaymentStatusFilter(value);
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger className="w-full md:w-48">
                  <SelectValue placeholder="Filter by payment status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="confirmed">Confirmed</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-3">
              Showing {paginatedOrders.length} of {filteredOrders.length} orders
            </p>
          </CardContent>
        </Card>

        {/* Payments Table */}
        <div className="min-w-0">
          <div>
            {isLoading ? (
              <div className="text-center py-12 text-slate-600 dark:text-slate-400">
                Loading payments...
              </div>
            ) : filteredOrders.length > 0 ? (
              <>
                <div className="space-y-3">
                  {paginatedOrders.map((order) => {
                    const directionsUrl = getDirectionsUrl(order);
                    return <AdminOrderCard key={order.id} order={order} statusBadge={<>
                          <Badge className={getOrderStatusColor(order.status)}>
                            {order.status.replace("_", " ").toUpperCase()}
                          </Badge>
                        </>} paymentBadge={<>
                          <Badge className={getPaymentStatusColor(order.paymentStatus)}>
                            {order.paymentStatus === "pending" && <Clock className="w-3 h-3 mr-1" />}
                            {order.paymentStatus === "paid" && <Clock className="w-3 h-3 mr-1" />}
                            {order.paymentStatus === "confirmed" && <CheckCircle className="w-3 h-3 mr-1" />}
                            {savedPayment(order).statusLabel}
                          </Badge>
                        </>}
                      delivery={<><div className="min-w-0 space-y-2"><h4 className="text-xs font-medium text-muted-foreground">Delivery address</h4>
                          <div className="max-w-md text-sm">
                            <p className="text-slate-700 dark:text-slate-300 whitespace-normal break-words">
                              {order.addressBuilding ? `${order.addressBuilding}, ${order.addressStreet ? order.addressStreet + ', ' : ''}${order.addressArea}` : (order.address || "No address provided")}
                            </p>
                            {order.addressPincode && (
                              <p className="text-xs text-slate-500 mt-0.5">{order.addressCity} - {order.addressPincode}</p>
                            )}
                          </div>
                        </div><div className="min-w-0 space-y-2"><h4 className="text-xs font-medium text-muted-foreground">Distance / map</h4>
                          <div className="text-sm">
                            <p className="font-medium text-slate-700 dark:text-slate-300">
                              {formatDistance(order)}
                            </p>
                            {directionsUrl ? (
                              <a
                                href={directionsUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline"
                              >
                                <ExternalLink className="h-3 w-3" />
                                Open map
                              </a>
                            ) : (
                              <p className="mt-1 text-xs text-slate-500">Map unavailable</p>
                            )}
                          </div>
                        </div></>}
                      actions={<>
                          <div className="flex flex-col gap-2">
                            {order.instantApproval ? (
                              <div className="space-y-2 text-xs">
                                <p>Payment: {order.instantApproval.paymentVerified ? "Verified" : "Reported, not verified"}</p>
                                <p>Partner availability: {order.instantApproval.partner}</p>
                                <p>Admin approval: {!order.instantApproval.adminRequired ? "Not required" : order.instantApproval.adminApproved ? "Approved" : "Waiting"}</p>
                                <p>Fulfilment: {order.instantApproval.released ? "Released" : "Not released"}</p>
                                {order.instantApproval.reconciliationRequired && <p role="status">Payment reconciliation required</p>}
                                {!order.instantApproval.paymentVerified && order.status === "pending" && (
                                  <Button size="sm" disabled={confirmPaymentMutation.isPending}
                                    onClick={() => confirmPaymentMutation.mutate({ orderId: order.id, userId: order.userId ?? undefined })}>
                                    Verify payment
                                  </Button>
                                )}
                              </div>
                            ) : order.status === "cancelled" ? (
                              <span className="text-xs font-medium text-red-700 dark:text-red-300">
                                ⛔ Order Cancelled
                              </span>
                            ) : (
                              <>
                                {(order.paymentStatus === "pending" || order.paymentStatus === "paid") && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleOpenAssignChefDialog(order)}
                                    className="w-full text-xs h-8"
                                  >
                                    Reassign Chef
                                  </Button>
                                )}
                                {/* Simple approve button for new payment flow (with billingSnapshot) */}
                                {order.paymentStatus === "pending" && (order.billingSnapshot as any)?.orderSource==="WHATSAPP" && <span className="text-xs text-muted-foreground">Awaiting verified payment</span>}
                                {order.paymentStatus === "pending" && order.billingSnapshot && (order.billingSnapshot as any).orderSource!=="WHATSAPP" && (
                                  <Button
                                    size="sm"
                                    onClick={() => confirmPaymentMutation.mutate({ orderId: order.id, userId: order.userId ?? undefined })}
                                    disabled={confirmPaymentMutation.isPending}
                                    className="w-full text-xs h-8 bg-green-600 hover:bg-green-700"
                                    data-testid={`button-approve-${order.id}`}
                                  >
                                    <CheckCircle className="w-3 h-3 mr-1" />
                                    Approve Payment
                                  </Button>
                                )}
                                {/* Old flow buttons (without billingSnapshot) */}
                                {order.paymentStatus === "pending" && !order.billingSnapshot && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => markAsPaidMutation.mutate({ orderId: order.id })}
                                    disabled={markAsPaidMutation.isPending}
                                    className="w-full text-xs h-8"
                                    data-testid={`button-mark-paid-${order.id}`}
                                  >
                                    ✓ Mark as Paid
                                  </Button>
                                )}
                                {(order.paymentStatus === "paid" || (!order.billingSnapshot && order.paymentStatus === "pending")) && (
                                  <Button
                                    size="sm"
                                    onClick={() => confirmPaymentMutation.mutate({ orderId: order.id, userId: order.userId ?? undefined })}
                                    disabled={confirmPaymentMutation.isPending}
                                    className="w-full text-xs h-8"
                                    data-testid={`button-confirm-${order.id}`}
                                  >
                                    <CheckCircle className="w-3 h-3 mr-1" />
                                    Confirm to Chef
                                  </Button>
                                )}
                                {order.paymentStatus === "confirmed" && (
                                  <span className="text-xs font-medium text-green-700 dark:text-green-300">
                                    ✓ Confirmed
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                        </>}>
                      <div className="min-w-0 space-y-2"><h4 className="text-xs font-medium text-muted-foreground">Customer</h4>
                          <div>
                            <p className="font-medium">{order.customerName}</p>
                            <p className="text-sm text-slate-600 dark:text-slate-400">{order.phone}</p>
                          </div>
                        </div><div className="min-w-0 space-y-2"><h4 className="text-xs font-medium text-muted-foreground">Kitchen</h4>
                          <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
                            {order.chefName || "Unassigned"}
                          </div>
                        </div>
                    </AdminOrderCard>;
                  })}
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="p-4 border-t">
                    <Pagination>
                      <PaginationContent>
                        <PaginationItem>
                          <PaginationPrevious
                            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                            className={currentPage === 1 ? "pointer-events-none opacity-50" : "cursor-pointer"}
                          />
                        </PaginationItem>
                        {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                          let pageNum;
                          if (totalPages <= 5) {
                            pageNum = i + 1;
                          } else if (currentPage <= 3) {
                            pageNum = i + 1;
                          } else if (currentPage >= totalPages - 2) {
                            pageNum = totalPages - 4 + i;
                          } else {
                            pageNum = currentPage - 2 + i;
                          }
                          return (
                            <PaginationItem key={pageNum}>
                              <PaginationLink
                                onClick={() => setCurrentPage(pageNum)}
                                isActive={currentPage === pageNum}
                                className="cursor-pointer"
                              >
                                {pageNum}
                              </PaginationLink>
                            </PaginationItem>
                          );
                        })}
                        <PaginationItem>
                          <PaginationNext
                            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                            className={currentPage === totalPages ? "pointer-events-none opacity-50" : "cursor-pointer"}
                          />
                        </PaginationItem>
                      </PaginationContent>
                    </Pagination>
                  </div>
                )}
              </>
            ) : (
              <div className="text-center py-12">
                <CheckCircle className="w-12 h-12 mx-auto text-green-500 mb-4" />
                <p className="text-slate-600 dark:text-slate-400">No payments found</p>
                <p className="text-sm text-slate-500 dark:text-slate-500 mt-1">
                  Try another search or payment status.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Assign Chef Dialog */}
      <Dialog open={assignChefDialogOpen} onOpenChange={setAssignChefDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reassign Chef</DialogTitle>
            <DialogDescription>
              {selectedOrderForChefAssignment && (
                <>
                  Select a new chef for Order #{selectedOrderForChefAssignment.id.slice(0, 8)}
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {chefs && chefs.length > 0 ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label>Select Chef</Label>
                  <select
                    className="w-full h-10 px-3 py-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    value={selectedChefId}
                    onChange={(e) => setSelectedChefId(e.target.value)}
                  >
                    <option value="">-- Select a Chef --</option>
                    {chefs.map((chef: any) => (
                      <option key={chef.id} value={chef.id}>
                        {chef.name} {chef.isVerified ? '✓' : ''} {chef.id === selectedOrderForChefAssignment?.chefId ? '(Current)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="text-center py-4 text-slate-500">
                No chefs available.
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Button
              variant="outline"
              onClick={() => setAssignChefDialogOpen(false)}
              disabled={assignChefMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={handleAssignChef}
              disabled={!selectedChefId || assignChefMutation.isPending}
            >
              {assignChefMutation.isPending ? "Assigning..." : "Assign Chef"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
