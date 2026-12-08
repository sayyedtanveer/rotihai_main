import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import api from "@/lib/apiClient";
import { queryClient } from "@/lib/queryClient";
import { createHybridIntentStore, hybridActionError } from "@/lib/hybridDeliveryIntent";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Route = "pending" | "hotel_pending" | "hotel_confirmed" | "platform_offer" | "platform_assigned" | "exception" | "completed" | "cancelled";
type Action = "acceptFood" | "acceptHotel" | "acceptPlatform" | "reject" | "ready" | "confirmHotel" | "requestPlatform" | "hotelPickup";
type TextAction = "reject" | "confirmHotel" | "requestPlatform";
type PartnerHybridDetails = {
  deliveryBlocker?: string | null;
  expectedRevision: number;
  route: Route;
  prepared: boolean;
  foodAcceptedAt: string | null;
  confirmationDeadline: string | null;
  pickedUpAt: string | null;
  exceptionReason: string | null;
  hotelSubtotalPaise: number | null;
  hotelMinimumPaise: number | null;
  hotelMinimumMet: boolean | null;
  hotelCompensationPaise: number | null;
  commitmentReference: string | null;
  entitlement: { status: "pending" | "earned" | "paid" | "voided" | "reversed"; amountPaise: number; reversedPaise: number } | null;
  options: { hotel: boolean; platformFallback: boolean };
  allowedActions: Partial<Record<Action, boolean>>;
  serverNow: string;
};

const routeLabels: Record<Route, string> = {
  pending: "Awaiting food acceptance",
  hotel_pending: "Hotel confirmation pending",
  hotel_confirmed: "Hotel delivery confirmed",
  platform_offer: "Waiting for a RotiHai rider",
  platform_assigned: "RotiHai rider assigned",
  exception: "Delivery needs support",
  completed: "Delivery completed",
  cancelled: "Delivery closed",
};

const exceptionLabels: Record<string, string> = {
  hotel_confirmation_expired: "The hotel confirmation window expired.",
  no_platform_rider_claimed: "No rider claimed this offer.",
  approved_platform_fallback_unavailable: "An approved platform fallback is unavailable.",
  approved_delivery_unavailable: "The approved delivery route is unavailable.",
};

const actionLabels: Record<Action, string> = {
  acceptFood: "Accept food preparation",
  acceptHotel: "Accept food and self-deliver",
  acceptPlatform: "Accept food and request RotiHai rider",
  reject: "Reject",
  ready: "Mark Ready",
  confirmHotel: "Confirm hotel delivery",
  requestPlatform: "Request RotiHai rider",
  hotelPickup: "Record hotel pickup",
};

const inputs: Record<TextAction, string> = {
  reject: "Reason for rejection",
  requestPlatform: "Reason for requesting a RotiHai rider",
  confirmHotel: "Hotel rider commitment reference",
};

const asRupees = (paise: number) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0,
}).format(paise / 100);

function deliveryRequest(action: Action, value: string) {
  switch (action) {
    case "acceptFood": return { method: "POST", suffix: "accept", body: { deliveryRoute: "review" } };
    case "acceptHotel": return { method: "POST", suffix: "accept", body: { deliveryRoute: "hotel" } };
    case "acceptPlatform": return { method: "POST", suffix: "accept", body: { deliveryRoute: "platform" } };
    case "reject": return { method: "POST", suffix: "reject", body: { reason: value } };
    case "ready": return { method: "PATCH", suffix: "status", body: { status: "prepared" } };
    case "confirmHotel": return { method: "POST", suffix: "hybrid-delivery", body: { command: { type: "confirm_hotel", commitmentReference: value } } };
    case "requestPlatform": return { method: "POST", suffix: "hybrid-delivery", body: { command: { type: "request_platform", reason: value } } };
    case "hotelPickup": return { method: "POST", suffix: "hybrid-delivery", body: { command: { type: "hotel_pickup", commitmentReference: value } } };
  }
}

export default function PartnerHybridOrderControls({ orderId, canAccept, partnerToken, intents }: {
  orderId: string;
  canAccept: boolean;
  partnerToken: string | null;
  intents: ReturnType<typeof createHybridIntentStore>;
}) {
  const { toast } = useToast();
  const orderPath = `/api/partner/orders/${encodeURIComponent(orderId)}`;
  const query = useQuery({
    queryKey: ["/api/partner/orders", orderId, "hybrid-delivery"],
    queryFn: async ({ signal }) => {
      const response = await api.get<PartnerHybridDetails>(`${orderPath}/hybrid-delivery`, { signal });
      return { view: response.data, receivedAt: performance.now() };
    },
    enabled: Boolean(partnerToken),
    retry: false,
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: (entry) => ["completed", "cancelled"].includes(entry.state.data?.view.route ?? "") ? false : 15_000,
  });
  const { refetch } = query;
  const [online, setOnline] = useState(() => navigator.onLine);
  const [syncing, setSyncing] = useState(false);
  const syncRequired = useRef(false);
  const pendingRequest = useRef<AbortController | null>(null);
  const [pendingAction, setPendingAction] = useState<Action | null>(null);
  const [message, setMessage] = useState("");
  const [inputAction, setInputAction] = useState<TextAction | null>(null);
  const [inputValue, setInputValue] = useState("");
  const [tick, setTick] = useState(() => performance.now());
  const refreshedDeadline = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    const lost = () => {
      syncRequired.current = true;
      setOnline(false);
    };
    const restore = () => {
      if (!navigator.onLine || document.hidden) return;
      setOnline(true);
      syncRequired.current = true;
      setSyncing(true);
      void refetch().then(() => {
        if (!active) return;
        syncRequired.current = false;
        setSyncing(false);
      });
    };
    window.addEventListener("offline", lost);
    window.addEventListener("online", restore);
    document.addEventListener("visibilitychange", restore);
    return () => {
      active = false;
      pendingRequest.current?.abort();
      window.removeEventListener("offline", lost);
      window.removeEventListener("online", restore);
      document.removeEventListener("visibilitychange", restore);
    };
  }, [refetch]);

  const queryFailure = query.isError ? hybridActionError(query.error) : null;
  const view = queryFailure?.status && [401, 403, 404].includes(queryFailure.status) ? undefined : query.data?.view;
  const deadline = view?.route === "hotel_pending" ? view.confirmationDeadline : null;
  useEffect(() => {
    if (!deadline) return;
    const timer = window.setInterval(() => setTick(performance.now()), 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);
  const remaining = deadline && query.data
    ? Date.parse(deadline) - Date.parse(query.data.view.serverNow) - Math.max(0, tick - query.data.receivedAt)
    : null;
  const elapsed = remaining !== null && Number.isFinite(remaining) && remaining <= 0;
  useEffect(() => {
    if (!deadline || !elapsed || refreshedDeadline.current === deadline) return;
    refreshedDeadline.current = deadline;
    void refetch();
  }, [deadline, elapsed, refetch]);

  async function act(action: Action, value = "") {
    if (!view?.allowedActions?.[action] || query.isError || query.isFetching || syncing || syncRequired.current ||
        pendingRequest.current || !navigator.onLine || !partnerToken || localStorage.getItem("partnerToken") !== partnerToken) return;
    if ((action === "acceptFood" || action === "acceptHotel" || action === "acceptPlatform") && !canAccept) return;
    if (action === "confirmHotel" && (elapsed || remaining === null || !Number.isFinite(remaining))) return;
    const request = deliveryRequest(action, value);
    const intentKey = `${orderId}:${action}`;
    const body = intents.begin(intentKey, { ...request.body, expectedRevision: view.expectedRevision });
    const abort = new AbortController();
    pendingRequest.current = abort;
    setPendingAction(action);
    setMessage("");
    try {
      await api.request({ method: request.method, url: `${orderPath}/${request.suffix}`, data: body, signal: abort.signal });
      intents.clear(intentKey);
      if (abort.signal.aborted || localStorage.getItem("partnerToken") !== partnerToken) return;
      setInputAction(null);
      toast({ title: "Order updated" });
    } catch (error) {
      if (abort.signal.aborted || localStorage.getItem("partnerToken") !== partnerToken) return;
      const failure = hybridActionError(error);
      if (!failure.ambiguous) {
        intents.clear(intentKey);
        setInputAction(null);
      }
      setMessage(failure.status === 409
        ? `${failure.message} Refreshing the order.`
        : failure.ambiguous ? "The outcome is uncertain. Refreshing the order before another attempt." : failure.message);
    } finally {
      if (!abort.signal.aborted && localStorage.getItem("partnerToken") === partnerToken) {
        await Promise.allSettled([
          refetch(),
          queryClient.invalidateQueries({ queryKey: ["/api/partner/orders"], exact: true }),
          queryClient.invalidateQueries({ queryKey: ["/api/partner/dashboard/metrics"] }),
          queryClient.invalidateQueries({ queryKey: ["/api/partner/income-report"] }),
        ]);
        setPendingAction(null);
      }
      if (pendingRequest.current === abort) pendingRequest.current = null;
    }
  }

  const unavailable = !online || query.isError || query.isFetching || syncing || pendingAction !== null;
  const actions = view?.allowedActions ?? {};
  function button(action: Action, options: { disabled?: boolean; value?: string; input?: TextAction } = {}) {
    if (!actions[action]) return null;
    return (
      <Button type="button" size="sm" variant={action === "reject" ? "destructive" : "outline"}
        className="h-auto min-h-8 whitespace-normal text-left"
        disabled={unavailable || options.disabled}
        onClick={() => {
          if (options.input) {
            setInputValue("");
            setInputAction(options.input);
          } else {
            void act(action, options.value);
          }
        }}>
        {action === "requestPlatform" && !view?.options.platformFallback ? "Report delivery issue" : actionLabels[action]}
      </Button>
    );
  }
  const countdown = remaining !== null && Number.isFinite(remaining) ? Math.max(0, Math.ceil(remaining / 1000)) : null;
  const shownDeadline = deadline && Number.isFinite(Date.parse(deadline))
    ? new Date(deadline).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <section aria-label="Managed delivery" className="min-w-0 w-full rounded-md border border-border bg-background p-3 text-xs md:w-[22rem] md:max-w-[52%]">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">Delivery arrangements</p>
        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={!online || query.isFetching || !!pendingAction}
          onClick={() => void refetch()}>Refresh</Button>
      </div>
      {!online && <p role="status" className="mt-2 text-muted-foreground">Offline. Reconnect to refresh this order before sending actions.</p>}
      {queryFailure && <p role="alert" className="mt-2 text-destructive">{queryFailure.message}</p>}
      {!view && !query.isError && <p className="mt-2 text-muted-foreground">Loading delivery details…</p>}
      {view && <>
        <div className="mt-2 flex flex-wrap gap-2">
          <Badge variant="secondary">{routeLabels[view.route] ?? "Getting delivery status"}</Badge>
          <Badge variant="outline">{view.prepared ? "Food ready" : view.foodAcceptedAt ? "Preparing food" : "Food awaiting acceptance"}</Badge>
        </div>
        <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5">
          <dt className="text-muted-foreground">Agreed food subtotal</dt>
          <dd className="text-right font-medium">{view.hotelSubtotalPaise == null ? "Unavailable" : asRupees(view.hotelSubtotalPaise)}</dd>
          {view.hotelSubtotalPaise != null && view.hotelMinimumPaise != null && view.hotelMinimumPaise > 0 && <>
            <dt className="text-muted-foreground">Hotel minimum</dt>
            <dd className="text-right font-medium">{asRupees(view.hotelMinimumPaise)}</dd>
            <dt className="text-muted-foreground">Minimum status</dt>
            <dd className="text-right">{view.hotelMinimumMet === true ? "Met" : view.hotelMinimumMet === false ? "Below minimum" : "Unavailable"}</dd>
          </>}
          {view.entitlement ? <>
            <dt className="text-muted-foreground">Hotel delivery compensation</dt>
            <dd className="text-right font-medium">{asRupees(view.entitlement.amountPaise)} · {view.entitlement.status}</dd>
            {view.entitlement.reversedPaise > 0 && <>
              <dt className="text-muted-foreground">Compensation reversed</dt>
              <dd className="text-right">{asRupees(view.entitlement.reversedPaise)}</dd>
            </>}
          </> : view.options.hotel && ["pending", "hotel_pending"].includes(view.route) && view.hotelCompensationPaise != null && <>
            <dt className="text-muted-foreground">If hotel delivers</dt>
            <dd className="text-right font-medium">{asRupees(view.hotelCompensationPaise)}</dd>
          </>}
        </dl>
        {shownDeadline && (
          <p className="mt-3 text-muted-foreground">Confirm by {shownDeadline} IST
            {countdown !== null && (elapsed ? " · Time elapsed, checking status" : ` · ${Math.floor(countdown / 60)}:${String(countdown % 60).padStart(2, "0")} remaining`)}
          </p>
        )}
        {view.route === "hotel_confirmed" && view.pickedUpAt && (
          <p className="mt-3 text-muted-foreground">Hotel pickup recorded. Admin reviews delivery evidence before completion.</p>
        )}
        {view.exceptionReason && <p role="status" className="mt-3">{exceptionLabels[view.exceptionReason] ?? "Delivery needs review. Contact support."}</p>}
        {view.deliveryBlocker && <p role="status" className="mt-3">{view.deliveryBlocker}</p>}
        {!canAccept && (actions.acceptFood || actions.acceptHotel || actions.acceptPlatform) && (
          <p className="mt-3 text-muted-foreground">Food acceptance opens at the start of the scheduled preparation window.</p>
        )}
        {!inputAction && (
          <div className="mt-3 flex flex-wrap gap-2">
            {button("acceptFood", { disabled: !canAccept })}
            {actions.acceptFood === undefined && <>
              {button("acceptHotel", { disabled: !canAccept })}
              {button("acceptPlatform", { disabled: !canAccept })}
            </>}
            {button("ready")}
            {button("confirmHotel", { input: "confirmHotel", disabled: countdown === null || elapsed })}
            {button("requestPlatform", { input: "requestPlatform" })}
            {button("hotelPickup", { value: view.commitmentReference ?? "", disabled: !view.commitmentReference })}
            {button("reject", { input: "reject" })}
          </div>
        )}
        {inputAction && actions[inputAction] && (
          <form className="mt-3 space-y-2" onSubmit={(event) => {
            event.preventDefault();
            if (inputValue.trim()) void act(inputAction, inputValue.trim());
          }}>
            <Label className="block text-xs">
              {inputs[inputAction]}
              <Input className="mt-1" autoFocus required maxLength={500} value={inputValue}
                onChange={(event) => setInputValue(event.target.value)} disabled={unavailable} />
            </Label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" disabled={unavailable || !inputValue.trim() ||
                (inputAction === "confirmHotel" && (elapsed || countdown === null))}>{inputAction === "requestPlatform" && !view.options.platformFallback
                  ? "Report delivery issue" : actionLabels[inputAction]}</Button>
              <Button type="button" variant="ghost" size="sm" disabled={!!pendingAction} onClick={() => setInputAction(null)}>Back</Button>
            </div>
          </form>
        )}
        {inputAction && !actions[inputAction] && <Button type="button" variant="ghost" size="sm" onClick={() => setInputAction(null)}>Back to order actions</Button>}
      </>}
      {pendingAction && <p role="status" className="mt-2 text-muted-foreground">Saving delivery action…</p>}
      {message && <p role="alert" className="mt-2 text-destructive">{message}</p>}
    </section>
  );
}
