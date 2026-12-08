import { useEffect, useState, useRef, useCallback } from "react";
import { getWebSocketURL } from "@/lib/fetchClient";
import { queryClient } from "@/lib/queryClient";
import { toast } from "@/hooks/use-toast";
import { useDeliveryNotificationStore } from "@/store/deliveryNotificationStore";
import { riderOfferEvent, riderOfferSeconds, type HybridRiderOrder } from "@/lib/hybridRider";

const availableOrdersKey = ["/api/delivery/available-orders"];
const riderOrderEvents = ["order_assigned", "order_confirmed", "order_update", "new_prepared_order", "order_claimed", "order_cancelled"];

export function useDeliveryNotifications() {
  const [wsConnected, setWsConnected] = useState(false);
  const [newAssignmentsCount, setNewAssignmentsCount] = useState(0);
  const addNotification = useDeliveryNotificationStore((s) => s.addNotification);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isUnmountedRef = useRef(false);
  const processedOrderIds = useRef<Set<string>>(new Set());
  const pendingOffers = useRef(new Set<string>());

  const notifyManagedOffer = useCallback(async (payload: unknown) => {
    const offer = riderOfferEvent(payload);
    const token = localStorage.getItem("deliveryToken");
    if (!offer || !token || pendingOffers.current.has(offer.id)) return;
    pendingOffers.current.add(offer.id);
    try {
      const available = await queryClient.fetchQuery<HybridRiderOrder[]>({ queryKey: availableOrdersKey, staleTime: 0 });
      if (isUnmountedRef.current || localStorage.getItem("deliveryToken") !== token) return;
      const order = available.find((order) => order.id === offer.orderId);
      const receivedAt = queryClient.getQueryState(availableOrdersKey)?.dataUpdatedAt ?? Date.now();
      if (!order?.hybridDelivery || order.assignedTo || order.hybridDelivery.offerDeadline !== offer.deadline ||
        order.hybridDelivery.expectedRevision < offer.revision || riderOfferSeconds(order, receivedAt, Date.now()) === 0) return;
      const id = 'offer:' + offer.id;
      if (processedOrderIds.current.has(id) || useDeliveryNotificationStore.getState().notifications.some((notice) => notice.id === id)) return;
      processedOrderIds.current.add(id);
      const message = 'Order #' + offer.orderId.slice(0, 8) + ' is available for delivery';
      addNotification({ id, orderId: offer.orderId, status: "offer", message });
      setNewAssignmentsCount((count) => count + 1);
      toast({ title: "Delivery available", description: message });
    } catch {
      // The availability query controls visibility and may recover on reconnect.
    } finally {
      pendingOffers.current.delete(offer.id);
    }
  }, [addNotification]);

  const fetchPendingBroadcasts = useCallback(async () => {
    try {
      const token = localStorage.getItem("deliveryToken");
      console.log("[NOTIFICATIONS] Step 1️⃣ Token check:", !!token, `Length: ${token?.length || 0}`);
      
      if (!token) {
        console.log("[NOTIFICATIONS] ⏸️ No token, skipping fetch");
        return;
      }

      // Step 2: Log token structure
      console.log("[NOTIFICATIONS] Step 2️⃣ Token structure valid:", {
        startsWithEyJ: token.startsWith('eyJ'),
        hasDots: token.includes('.'),
        length: token.length
      });

      const { default: api } = await import("@/lib/apiClient");
      console.log("[NOTIFICATIONS] Step 3️⃣ API/axios imported successfully");
      
      // Step 4: Make the request with pagination to prevent broadcast storms
      console.log("[NOTIFICATIONS] Step 4️⃣ Making paginated request to /api/delivery/notifications/pending");
      
      const BATCH_SIZE = 50;
      const BATCH_DELAY_MS = 500;
      let page = 1;
      let hasMore = true;
      let totalProcessed = 0;
      let pendingBroadcasts: any[] = [];

      while (hasMore) {
        console.log(`[NOTIFICATIONS] Fetching pending broadcasts - Page ${page}`);
        
        const response = await api.get("/api/delivery/notifications/pending", {
          params: { page, limit: BATCH_SIZE }
        });

        // Support both old format (array) and new paginated format
        const batch = Array.isArray(response.data) ? response.data : response.data?.data || [];
        const pagination = response.data?.pagination;

        if (batch.length === 0) {
          console.log(`[NOTIFICATIONS] ✅ No more pending broadcasts (fetched ${totalProcessed} total)`);
          break;
        }

        console.log(`📥 Processing batch ${page}: ${batch.length} broadcasts, has more: ${pagination?.hasMore || false}`);
        pendingBroadcasts = pendingBroadcasts.concat(batch);
        totalProcessed += batch.length;

        // Check if there are more pages
        hasMore = pagination?.hasMore || false;
        
        // If more pages exist, wait before fetching next batch to stagger processing
        if (hasMore) {
          console.log(`⏳ Waiting ${BATCH_DELAY_MS}ms before fetching next batch...`);
          await new Promise(resolve => setTimeout(resolve, BATCH_DELAY_MS));
        }

        page++;
      }

      console.log("[NOTIFICATIONS] Step 5️⃣ ✅ SUCCESS! Received pending:", totalProcessed, 'items');

      if (isUnmountedRef.current || localStorage.getItem("deliveryToken") !== token) return;
      if (Array.isArray(pendingBroadcasts) && pendingBroadcasts.length > 0) {
        console.log(`📥 Recovered ${pendingBroadcasts.length} pending broadcasts`);

        let newOrdersCountLocal = 0;
        const processedIds: string[] = [];

        pendingBroadcasts.forEach((broadcast: any) => {
          const payload = broadcast.payload?.payload ?? broadcast.payload;
          const hybridOffer = payload?.hybridOffer ?? payload?.metadata?.hybridOffer;
          if (broadcast.eventType === "new_prepared_order" && hybridOffer) {
            void notifyManagedOffer({ ...payload, hybridOffer });
          } else if (broadcast.eventType === "order_claimed") {
            const orderId = broadcast.payload?.orderId;
            const deliveryPersonName = broadcast.payload?.deliveryPersonName;
            if (orderId) {
              console.log(`📢 Recovered pending: Order #${orderId.slice(0, 8)} was claimed by ${deliveryPersonName}`);
              toast({
                title: "Order Claimed",
                description: `${deliveryPersonName} just claimed order #${orderId.slice(0, 8)}`,
                duration: 4000,
              });
              // Refresh available orders since this order is no longer available
              queryClient.invalidateQueries({ queryKey: ["/api/delivery/available-orders"] });
            }
          }
          // Handle order assignment and preparation notifications
          else if (["order_assigned", "order_confirmed", "new_prepared_order"].includes(broadcast.eventType)) {
            const order = broadcast.payload?.data || broadcast.payload?.order;
            if (order && !processedOrderIds.current.has(order.id)) {
              processedOrderIds.current.add(order.id);
              newOrdersCountLocal++;

              const notificationTitle =
                broadcast.eventType === "order_confirmed" ? "Order Ready for Pickup!" :
                  broadcast.eventType === "new_prepared_order" ? "New Order Available!" :
                    "New Delivery Assignment!";

              const notificationMessage = broadcast.payload?.message || `Order #${order.id.slice(0, 8)}`;

              // Add to notification store for bell dropdown
              addNotification({
                id: `recovered_${order.id}`,
                orderId: order.id,
                status: broadcast.eventType === "order_confirmed" ? "ready" : "assigned",
                message: notificationMessage,
              });

              toast({
                title: `Recovered: ${notificationTitle}`,
                description: notificationMessage,
                duration: 10000,
              });

              if (Notification.permission === "granted") {
                new Notification(notificationTitle, {
                  body: notificationMessage,
                  icon: "/favicon.png",
                  tag: order.id,
                });
              }
            }
          }

          if (riderOrderEvents.includes(broadcast.eventType) && !hybridOffer) {
            queryClient.invalidateQueries({ queryKey: ["/api/delivery/orders"] });
            queryClient.invalidateQueries({ queryKey: ["/api/delivery/available-orders"] });
            console.log(`🔄 [PENDING] Invalidated orders and available-orders after ${broadcast.eventType} broadcast`);
          }

          processedIds.push(broadcast.id);
        });

        if (newOrdersCountLocal > 0) {
          setNewAssignmentsCount(prev => prev + newOrdersCountLocal);
          try {
            const alertAudio = new Audio("data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmwhBTGH0fPTgjMGHm7A7+OZURE=");
            alertAudio.play().catch(() => { });
          } catch (_) { }
        }

        if (processedIds.length > 0) {
          await api.post("/api/delivery/notifications/mark-delivered", { ids: processedIds });
        }
      }
      
      // ✅ ALWAYS refresh available orders (even if no pending broadcasts)
      // This ensures when delivery person comes online, they see all available orders to claim
      queryClient.invalidateQueries({ queryKey: ["/api/delivery/orders"] });
      queryClient.invalidateQueries({ queryKey: availableOrdersKey }, { cancelRefetch: false });
    } catch (error: any) {
      // Log all error details
      console.error("[NOTIFICATIONS] ❌ ERROR at some step:");
      console.error("[NOTIFICATIONS] Error type:", error?.name);
      console.error("[NOTIFICATIONS] Error message:", error?.message);
      console.error("[NOTIFICATIONS] Status code:", error?.response?.status);
      console.error("[NOTIFICATIONS] Response data:", error?.response?.data);
      console.error("[NOTIFICATIONS] URL:", error?.config?.url);
      console.error("[NOTIFICATIONS] Request headers:", {
        hasAuth: !!error?.config?.headers?.Authorization,
        authStartsWith: error?.config?.headers?.Authorization?.substring(0, 20)
      });
      
      // Silently catch - notifications are non-critical
    }
  }, [addNotification, notifyManagedOffer]);

  const connect = useCallback(() => {
    if (isUnmountedRef.current) return;

    const token = localStorage.getItem("deliveryToken");
    if (!token) {
      console.log("[WS-DELIVERY] No token found, skipping connection");
      setWsConnected(false);
      return;
    }

    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      wsRef.current.close();
    }

    const wsUrl = getWebSocketURL(`/ws?type=delivery&token=${encodeURIComponent(token)}`);
    console.log("🚚 Delivery WebSocket connecting to:", wsUrl);

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      if (isUnmountedRef.current) return;
      console.log("✅ Delivery WebSocket connected");
      setWsConnected(true);
      // ✅ Only fetch pending broadcasts if we're still mounted
      if (!isUnmountedRef.current) {
        fetchPendingBroadcasts();
      }

      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    ws.onmessage = (event) => {
      if (isUnmountedRef.current || localStorage.getItem("deliveryToken") !== token) return;
      try {
        const data = JSON.parse(event.data);
        console.log("📨 Delivery WS message:", data.type);

        if (riderOrderEvents.includes(data.type)) {
          // ✅ FIXED: Use invalidateQueries (not refetchQueries with type: "active") to force immediate refresh
          // invalidateQueries marks data as stale and refetches it regardless of active state
          queryClient.invalidateQueries({ queryKey: ["/api/delivery/orders"] });
          queryClient.invalidateQueries({ queryKey: availableOrdersKey }, { cancelRefetch: false });
          if (data.type === "order_update") {
            queryClient.invalidateQueries({ queryKey: ["/api/delivery/stats"] });
            queryClient.invalidateQueries({ queryKey: ["/api/delivery/earnings"] });
          }
          console.log(`🔄 [WS] Invalidated orders and available-orders after ${data.type} event`);
        }

        if (data.type === "new_prepared_order" && data.hybridOffer) {
          void notifyManagedOffer(data);
          return;
        }

        // ✅ NEW: Handle order_claimed event - notify that someone else claimed the order
        if (data.type === "order_claimed") {
          console.log(`📢 Order #${data.orderId.slice(0, 8)} was claimed by ${data.deliveryPersonName}`);
          toast({
            title: "Order Claimed",
            description: `${data.deliveryPersonName} just claimed order #${data.orderId.slice(0, 8)}`,
            duration: 4000,
          });
          // Refresh available orders list since this order is no longer available
          queryClient.invalidateQueries({ queryKey: ["/api/delivery/available-orders"] });
          return;
        }

        if (["order_assigned", "order_confirmed", "new_prepared_order"].includes(data.type)) {
          const order = data.data || data.order;
          if (order && !processedOrderIds.current.has(order.id)) {
            processedOrderIds.current.add(order.id);
            setNewAssignmentsCount((prev) => prev + 1);

            const notificationTitle =
              data.type === "order_confirmed" ? "Order Ready for Pickup!" :
                data.type === "new_prepared_order" ? "New Order Available!" :
                  "New Delivery Assignment!";

            const notificationMessage = data.message || `Order #${order.id.slice(0, 8)}`;

            // Add to notification store for bell dropdown
            addNotification({
              id: `${data.type}_${order.id}`,
              orderId: order.id,
              status: data.type === "order_confirmed" ? "ready" : "assigned",
              message: notificationMessage,
            });

            toast({
              title: notificationTitle,
              description: notificationMessage,
              duration: 10000,
            });

            if (Notification.permission === "granted") {
              new Notification(notificationTitle, {
                body: notificationMessage,
                icon: "/favicon.png",
                tag: order.id,
              });
            }

            try {
              const audio = new Audio("data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmwhBTGH0fPTgjMGHm7A7+OZURE=");
              audio.play().catch(() => { });
            } catch (_) { }
          }
        }
      } catch (error) {
        console.error("[WS-MESSAGE] Error processing WebSocket message:", error);
      }
    };

    const scheduleReconnect = () => {
      if (isUnmountedRef.current) return;
      setWsConnected(false);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = setTimeout(() => {
        console.log("🔄 Delivery WebSocket reconnecting...");
        connect();
      }, 3000);
    };

    ws.onclose = () => {
      console.log("❌ [WS-DELIVERY] WebSocket disconnected");
      console.log("[WS-DELIVERY] Checking if token still exists:", !!localStorage.getItem("deliveryToken"));
      scheduleReconnect();
    };

    ws.onerror = (error) => {
      console.error("⚠️ [WS-DELIVERY] WebSocket error:", error);
      console.error("[WS-DELIVERY] Token state:", !!localStorage.getItem("deliveryToken"));
    };
  }, [fetchPendingBroadcasts, notifyManagedOffer]);

  useEffect(() => {
    isUnmountedRef.current = false;
    
    // ✅ Fetch pending broadcasts immediately (HTTP, doesn't need WebSocket)
    fetchPendingBroadcasts();
    
    // Also connect WebSocket for real-time notifications
    connect();

    return () => {
      isUnmountedRef.current = true;
      if (wsRef.current) {
        wsRef.current.close();
      }
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
      }
    };
  }, [connect, fetchPendingBroadcasts]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        console.log("📱 App returned to foreground (Delivery)");
        // ✅ Check token still exists before attempting operations
        const token = localStorage.getItem("deliveryToken");
        if (!token) {
          console.log("[DELIVERY-VISIBILITY] Token missing, not reconnecting");
          return;
        }
        if (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED) {
          connect();
          fetchPendingBroadcasts();
          queryClient.invalidateQueries({ queryKey: ["/api/delivery/orders"] });
          queryClient.invalidateQueries({ queryKey: ["/api/delivery/available-orders"] });
        }
      }
    };

    const handleOnline = () => {
      console.log("📶 Network back ONLINE (Delivery) — triggering recovery...");
      // ✅ Check token still exists before attempting operations
      const token = localStorage.getItem("deliveryToken");
      if (!token) {
        console.log("[DELIVERY-ONLINE] Token missing, not recovering");
        return;
      }
      connect();
      fetchPendingBroadcasts();
      queryClient.invalidateQueries({ queryKey: ["/api/delivery/orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/delivery/available-orders"] });
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("online", handleOnline);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("online", handleOnline);
    };
  }, [connect, fetchPendingBroadcasts]);

  const requestNotificationPermission = useCallback(async () => {
    if ("Notification" in window && Notification.permission === "default") {
      await Notification.requestPermission();
    }
  }, []);

  const clearNewAssignmentsCount = useCallback(() => {
    setNewAssignmentsCount(0);
  }, []);

  return {
    wsConnected,
    newAssignmentsCount,
    requestNotificationPermission,
    clearNewAssignmentsCount,
  };
}
