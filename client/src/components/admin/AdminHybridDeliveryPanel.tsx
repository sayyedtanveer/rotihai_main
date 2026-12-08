import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { hybridDeliveryReconciliation, HybridDeliveryEntitlement, HybridDeliveryRoute, HybridExecutionSnapshot } from "@shared/hybridDeliveryExecution";
import api from "@/lib/apiClient";
import { queryClient } from "@/lib/queryClient";
import { createHybridIntentStore, hybridActionError } from "@/lib/hybridDeliveryIntent";
import { savedMoney } from "@/lib/orderPresentation";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Reconciliation = ReturnType<typeof hybridDeliveryReconciliation>;
type FinancialAction = "record_vendor_paid" | "record_paid" | "review_cancelled_food" | "record_refund";
const financialLabels: Record<FinancialAction, string> = {
  record_vendor_paid: "Record hotel payment", record_paid: "Record rider payment",
  review_cancelled_food: "Review cancelled food", record_refund: "Record refund or reversal",
};
function readPaise(form: FormData, field: string) {
  const value = String(form.get(field) ?? "").trim();
  return /^\d{1,12}$/.test(value) ? Number(value) : 0;
}

type AdminHybridDetails = {
  route: HybridDeliveryRoute;
  canRecordSettlement?: boolean;
  customerPaymentStatus?: string;
  recordedExternalPaidPaise?: number | null;
  grossCustomerChargePaise?: number | null;
  grossContributionBeforeCostsPaise?: number | null;
  customerBill?: { payablePaise: number; walletCreditPaise: number; subtotalPaise: number; discountPaise: number; platformFeePaise: number } | null;
  expectedRevision: number;
  serverNow: string;
  prepared: boolean;
  foodAcceptedAt: string | null;
  pickedUpAt: string | null;
  confirmationDeadline: string | null;
  offerDeadline: string | null;
  assignmentRevision: number | null;
  exceptionReason: string | null;
  riderId: string | null;
  riderCandidates: string[];
  options: { platformFallback: boolean };
  cancellation: { reason: string; afterPickup: boolean } | null;
  hotelEvidence: { commitmentReference: string | null; pickedUpAt: string | null; completionReference: string | null; disputeReason: string | null };
  entitlement: HybridDeliveryEntitlement | null;
  snapshot: HybridExecutionSnapshot;
  reconciliation: Reconciliation;
  reconciliationHistory: {
    revision: number;
    type: string;
    createdAt: string;
    reference?: string | null;
    reason?: string | null;
    amountPaise?: number | null;
    reverseEntitlementPaise?: number | null;
    details?: { foodPaise?: number; deliveryPaise?: number; earnedPaise?: number; foodRefundPaise?: number; reverseFoodPaise?: number };
  }[];
};

const routeLabels: Record<HybridDeliveryRoute, string> = {
  pending: "Awaiting food acceptance",
  hotel_pending: "Hotel confirmation pending",
  hotel_confirmed: "Hotel delivery confirmed",
  platform_offer: "Open RotiHai rider offer",
  platform_assigned: "RotiHai rider assigned",
  exception: "Delivery exception",
  completed: "Delivery completed",
  cancelled: "Delivery cancelled",
};

const actionLabels = {
  ready: "Mark food ready",
  request_platform: "Request platform fallback",
  assign_rider: "Assign rider",
  retry_platform: "Retry platform offer",
  timeout: "Process hotel confirmation timeout",
  expire_offer: "Expire rider offer",
  complete_hotel: "Verify hotel delivery",
  dispute_hotel_evidence: "Dispute hotel evidence",
  cancel: "Cancel managed delivery",
};
type Action = keyof typeof actionLabels;
const noInput = new Set<Action>(["ready", "timeout", "expire_offer"]);

const dateTime = (value: string) => Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) + " IST"
  : "Not recorded";

function Details({ fields }: { fields: [string, string][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {fields.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-wrap justify-between gap-x-3 border-b py-1 sm:contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-all font-medium sm:text-right">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AdminHybridDeliveryPanel({ orderId, riderName, intents }: {
  orderId: string;
  riderName: (id: string) => string | null;
  intents: ReturnType<typeof createHybridIntentStore>;
}) {
  const { toast } = useToast();
  const [financialAction, setFinancialAction] = useState<FinancialAction | "">("");
  const [token] = useState(() => localStorage.getItem("adminToken"));
  const root = `/api/admin/orders/${encodeURIComponent(orderId)}`;
  const query = useQuery({
    queryKey: ["/api/admin", "orders", orderId, "hybrid-delivery"],
    queryFn: async ({ signal }) => {
      const response = await api.get<AdminHybridDetails>(`${root}/hybrid-delivery`, { signal });
      return { view: response.data, receivedAt: performance.now() };
    },
    retry: false,
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: 15_000,
  });
  const { refetch } = query;
  const queryError = query.isError ? hybridActionError(query.error) : null;
  const view = queryError ? undefined : query.data?.view;
  const [action, setAction] = useState<Action | null>(null);
  const [text, setText] = useState("");
  const [rider, setRider] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [online, setOnline] = useState(() => navigator.onLine);
  const currentRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const offline = () => setOnline(false);
    const onlineAgain = () => { void refetch(); setOnline(true); };
    window.addEventListener("offline", offline);
    window.addEventListener("online", onlineAgain);
    return () => {
      currentRequest.current?.abort();
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", onlineAgain);
    };
  }, [refetch]);

  const deadline = view?.route === "hotel_pending" ? view.confirmationDeadline : view?.route === "platform_offer" ? view.offerDeadline : null;
  const remaining = deadline && view && query.data
    ? Date.parse(deadline) - Date.parse(view.serverNow) - (performance.now() - query.data.receivedAt)
    : null;
  useEffect(() => {
    if (remaining == null || !Number.isFinite(remaining) || remaining <= 0) return;
    const timer = window.setTimeout(() => void refetch(), remaining + 100);
    return () => window.clearTimeout(timer);
  }, [remaining, refetch]);

  const expired = remaining !== null && Number.isFinite(remaining) && remaining <= 0;
  const activeOffer = remaining !== null && Number.isFinite(remaining) && remaining > 0;
  const finished = view?.route === "completed" || view?.route === "cancelled";
  const hotelLane = view?.route === "hotel_pending" || view?.route === "hotel_confirmed";
  const hasHotelPickup = view?.route === "hotel_confirmed" && Boolean(view.hotelEvidence?.commitmentReference && view.hotelEvidence?.pickedUpAt);
  const riders = view?.riderCandidates?.filter((id) => id !== view.riderId) ?? [];
  const allowed: Record<Action, boolean> = {
    ready: Boolean(view?.foodAcceptedAt && !view.prepared && !view.pickedUpAt && !finished),
    request_platform: Boolean(hotelLane && !view?.pickedUpAt && view?.options.platformFallback),
    assign_rider: riders.length > 0 && ((view?.route === "platform_offer" && activeOffer) ||
      (view?.route === "platform_assigned" && !view.pickedUpAt)),
    retry_platform: Boolean(view?.route === "exception" && view.foodAcceptedAt && !view.pickedUpAt && view.options.platformFallback),
    timeout: view?.route === "hotel_pending" && expired,
    expire_offer: view?.route === "platform_offer" && expired,
    complete_hotel: hasHotelPickup,
    dispute_hotel_evidence: hasHotelPickup,
    cancel: Boolean(view && !finished),
  };
  const unavailable = !view || !online || query.isError || query.isFetching || saving;
  const label = (name: Action) => name === "assign_rider" && view?.riderId ? "Reassign rider" : actionLabels[name];

  function choose(value: Action) {
    setAction(value);
    setText("");
    setRider("");
    setReviewed(false);
    setMessage("");
  }

  async function submit() {
    if (!action || !view || unavailable || !allowed[action] || currentRequest.current ||
        !token || localStorage.getItem("adminToken") !== token || !navigator.onLine) return;
    const value = text.trim();
    if (!noInput.has(action) && !value) return;
    if (action === "assign_rider" && !riders.includes(rider)) return;
    if (action === "complete_hotel" && !reviewed) return;
    const data = action === "assign_rider" ? { deliveryPersonId: rider, reason: value } :
      { command: noInput.has(action) ? { type: action } :
        action === "complete_hotel" ? { type: action, evidenceReference: value, evidenceReviewed: true } : { type: action, reason: value } };
    const key = `${orderId}:${action}`;
    const body = intents.begin(key, { ...data, expectedRevision: view.expectedRevision });
    const abort = new AbortController();
    currentRequest.current = abort;
    setSaving(true);
    setMessage("");
    try {
      await api.post(`${root}/${action === "assign_rider" ? "assign" : "hybrid-delivery"}`, body, { signal: abort.signal });
      intents.clear(key);
      if (abort.signal.aborted || localStorage.getItem("adminToken") !== token) return;
      setAction(null);
      toast({ title: "Delivery action recorded" });
    } catch (error) {
      if (abort.signal.aborted || localStorage.getItem("adminToken") !== token) return;
      const failure = hybridActionError(error);
      if (!failure.ambiguous) {
        intents.clear(key);
        setAction(null);
      }
      setMessage(failure.status === 409 ? `${failure.message} Refreshing the order.`
        : failure.ambiguous ? "The result is uncertain. Refreshing before another attempt." : failure.message);
    } finally {
      if (!abort.signal.aborted && localStorage.getItem("adminToken") === token) {
        await Promise.allSettled([
          refetch(),
          queryClient.invalidateQueries({ queryKey: ["/api/admin", "orders"], exact: true }),
          queryClient.invalidateQueries({ queryKey: ["/api/admin/dashboard/metrics"] }),
        ]);
        setSaving(false);
      }
      if (currentRequest.current === abort) currentRequest.current = null;
    }
  }

  async function submitFinancial(form: FormData) {
    if (!view?.canRecordSettlement || !financialAction || unavailable || currentRequest.current ||
        !token || localStorage.getItem("adminToken") !== token || form.get("reviewed") !== "on") return;
    const reference = String(form.get("reference") ?? "").trim();
    const reason = String(form.get("reason") ?? "").trim();
    const evidenceReviewed = true;
    const command = financialAction === "record_vendor_paid"
      ? { type: financialAction, reference, evidenceReviewed, foodPaise: readPaise(form, "food"), deliveryPaise: readPaise(form, "delivery") }
      : financialAction === "review_cancelled_food"
        ? { type: financialAction, reference, evidenceReviewed, earnedPaise: readPaise(form, "food"), reason }
        : financialAction === "record_refund"
          ? { type: financialAction, reference, reason, evidenceReviewed, amountPaise: readPaise(form, "deliveryRefund"),
            foodRefundPaise: readPaise(form, "foodRefund"), reverseEntitlementPaise: readPaise(form, "delivery"),
            reverseFoodPaise: readPaise(form, "food") }
          : { type: financialAction, reference };
    const key = orderId + ":finance:" + financialAction;
    const body = intents.begin(key, { expectedRevision: view.expectedRevision, command });
    const abort = new AbortController();
    currentRequest.current = abort;
    setSaving(true);
    setMessage("");
    try {
      await api.post(root + "/hybrid-delivery/reconciliation", body, { signal: abort.signal });
      intents.clear(key);
      if (!abort.signal.aborted) setFinancialAction("");
    } catch (error) {
      if (abort.signal.aborted) return;
      const failure = hybridActionError(error);
      if (!failure.ambiguous) intents.clear(key);
      setMessage(failure.ambiguous ? "Result uncertain. Refresh and retry the same evidence." : failure.message);
    } finally {
      if (!abort.signal.aborted) {
        await refetch();
        setSaving(false);
      }
      if (currentRequest.current === abort) currentRequest.current = null;
    }
  }

  const evidence = view?.hotelEvidence;
  const ledger = view?.reconciliation;
  return (
    <section aria-label="Managed delivery operations" className="min-w-0 space-y-4 rounded-md border p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">Managed delivery</h4>
        <Button type="button" size="sm" variant="outline" disabled={!online || query.isFetching || saving} onClick={() => void refetch()}>Refresh</Button>
      </div>
      {!online && <p role="status" className="text-muted-foreground">Offline. Reconnect to update delivery.</p>}
      {queryError && <p role="alert" className="text-destructive">{queryError.message}</p>}
      {!view && !queryError && <p role="status" className="text-muted-foreground">Loading delivery details…</p>}
      {view && <>
        <div className="flex flex-wrap gap-2">
          <Badge variant="secondary">{routeLabels[view.route]}</Badge>
          <Badge variant="outline">{view.prepared ? "Food ready" : view.foodAcceptedAt ? "Preparing food" : "Awaiting kitchen"}</Badge>
        </div>
        <Details fields={[
          ["Approved delivery mode", view.snapshot.mode === "hybrid" ? "Hybrid" : "Hotel self-delivery"],
          ["Delivery revision", String(view.expectedRevision)],
          ["Rider", view.riderId ? riderName(view.riderId) ?? view.riderId : "Unassigned"],
          ["Assignment revision", view.assignmentRevision == null ? "Not assigned" : String(view.assignmentRevision)],
          ...(view.confirmationDeadline ? [["Hotel confirmation deadline", dateTime(view.confirmationDeadline)] as [string, string]] : []),
          ...(view.offerDeadline ? [["Rider offer deadline", dateTime(view.offerDeadline)] as [string, string]] : []),
        ]} />
        {view.exceptionReason && <p role="status">Delivery exception · {view.exceptionReason.replaceAll("_", " ")}</p>}
        {view.cancellation && <p>Cancellation · {view.cancellation.reason}{view.cancellation.afterPickup ? " · After pickup" : ""}</p>}

        {ledger && <div className="space-y-2 border-t pt-3">
          <h5 className="font-semibold">Saved delivery financials</h5>
          <Details fields={[
            ["Customer billed delivery fee", savedMoney(ledger.customerFeePaise)],
            ["Agreed hotel food subtotal", savedMoney(ledger.agreedHotelFoodPaise ?? undefined)],
            ["Saved hotel minimum", savedMoney(view.snapshot.hotelMinimumPaise ?? undefined)],
            ["Saved hotel delivery compensation", savedMoney(view.snapshot.hotelCompensationPaise ?? undefined)],
            ["Earned hotel delivery compensation", savedMoney(ledger.hotelDeliveryPaise)],
            ["Rider earnings", savedMoney(ledger.riderDeliveryPaise)],
            ["Gross retained delivery amount", savedMoney(ledger.grossDeliveryBalancePaise)],
            ["Authorized funding shortfall", savedMoney(ledger.authorizedRiderShortfallPaise)],
            ...(ledger.fundingSponsor ? [["Funding sponsor", ledger.fundingSponsor.replaceAll("_", " ")] as [string, string]] : []),
            ["Entitlement status", view.entitlement?.status ?? "None"],
            ["Pending entitlement", savedMoney(ledger.pendingEntitlementPaise)],
            ["Payable entitlement", savedMoney(ledger.payableEntitlementPaise)],
            ["Recorded paid", savedMoney(ledger.recordedPaidPaise)],
            ["Reversed entitlement", savedMoney(ledger.reversedEntitlementPaise)],
            ["Recorded delivery refunds", savedMoney(ledger.refundedDeliveryPaise)],
            ...(ledger.hotelFood ? [
              ["Hotel food payable", savedMoney(ledger.hotelFood.effectivePaise ?? undefined)],
              ["Total hotel payable", savedMoney(ledger.vendorPayablePaise ?? undefined)],
              ["Hotel paid", savedMoney(ledger.vendorPaidPaise)],
              ["Hotel outstanding", savedMoney(ledger.vendorOutstandingPaise ?? undefined)],
              ["Rider paid", savedMoney(ledger.riderPaidPaise)],
              ["Rider outstanding", savedMoney(ledger.riderOutstandingPaise)],
              ["Recorded food refunds", savedMoney(ledger.refundedFoodPaise)],
              ["Paid amount requiring recovery", savedMoney(ledger.paidRecoveryPaise)],
              ["Settlement", ledger.settlementStatus.replaceAll("_", " ")],
            ] as [string, string][] : []),
            ...(view.customerBill ? [
              ["Customer payment status", view.customerPaymentStatus ?? "Unknown"],
              ["Customer selling food subtotal", savedMoney(view.customerBill.subtotalPaise)],
              ["Customer discount", savedMoney(view.customerBill.discountPaise)],
              ["Customer platform fee", savedMoney(view.customerBill.platformFeePaise)],
              ["Wallet tender", savedMoney(view.customerBill.walletCreditPaise)],
              ["Saved external payable", savedMoney(view.customerBill.payablePaise)],
              ["External amount marked paid", savedMoney(view.recordedExternalPaidPaise ?? undefined)],
              ["Customer charge with wallet tender", savedMoney(view.grossCustomerChargePaise ?? undefined)],
              ["Gross contribution before costs and taxes", savedMoney(view.grossContributionBeforeCostsPaise ?? undefined)],
            ] as [string, string][] : []),
          ]} />
        </div>}

        {view.canRecordSettlement && ledger?.hotelFood && (finished || ledger.settlementStatus === "review_required") && (
          <div className="space-y-2 border-t pt-3">
            <h5 className="font-semibold">Record verified settlement</h5>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(financialLabels) as FinancialAction[]).filter(name => name === "record_refund"
                || (name === "record_paid" && ledger.riderOutstandingPaise > 0)
                || (name === "record_vendor_paid" && ((ledger.vendorOutstandingPaise ?? 0) > 0 ||
                  (view.entitlement?.route === "hotel" && ledger.payableEntitlementPaise > 0)))
                || (name === "review_cancelled_food" && view.route === "cancelled" && ledger.hotelFood.earnedPaise == null && ledger.agreedHotelFoodPaise != null))
                .map(name => <Button type="button" size="sm" variant="outline" key={name} disabled={unavailable}
                  onClick={() => { setFinancialAction(name); setMessage(""); }}>{financialLabels[name]}</Button>)}
            </div>
            {financialAction && <form key={financialAction} className="grid gap-2 sm:grid-cols-2" onSubmit={event => {
              event.preventDefault();
              void submitFinancial(new FormData(event.currentTarget));
            }}>
              <Label className="space-y-1">Verified reference<Input name="reference" required minLength={8} maxLength={120} /></Label>
              {financialAction !== "record_paid" && <Label className="space-y-1">
                {financialAction === "record_refund" ? "Food reversal (paise)" : "Hotel food (paise)"}
                <Input name="food" inputMode="numeric" pattern="[0-9]{1,12}" defaultValue="0" required />
              </Label>}
              {["record_vendor_paid", "record_refund"].includes(financialAction) && <Label className="space-y-1">
                {financialAction === "record_refund" ? "Delivery reversal (paise)" : "Hotel delivery (paise)"}
                <Input name="delivery" inputMode="numeric" pattern="[0-9]{1,12}" defaultValue="0" required />
              </Label>}
              {financialAction === "record_refund" && <>
                <Label className="space-y-1">Customer food refund (paise)<Input name="foodRefund" inputMode="numeric" pattern="[0-9]{1,12}" defaultValue="0" required /></Label>
                <Label className="space-y-1">Customer delivery refund (paise)<Input name="deliveryRefund" inputMode="numeric" pattern="[0-9]{1,12}" defaultValue="0" required /></Label>
              </>}
              {["record_refund", "review_cancelled_food"].includes(financialAction) && <Label className="space-y-1">
                Reason<Input name="reason" required maxLength={500} />
              </Label>}
              <label className="flex items-center gap-2 sm:col-span-2">
                <input type="checkbox" name="reviewed" required /> I verified the external evidence and allocation.
              </label>
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" size="sm" disabled={unavailable}>Record in ledger</Button>
                <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setFinancialAction("")}>Back</Button>
              </div>
            </form>}
          </div>
        )}
        {(hotelLane || evidence?.commitmentReference || evidence?.completionReference || evidence?.disputeReason) && <div className="space-y-2 border-t pt-3">
          <h5 className="font-semibold">Hotel delivery evidence</h5>
          <Details fields={[
            ["Hotel commitment reference", evidence?.commitmentReference ?? "Not recorded"],
            ["Hotel pickup", evidence?.pickedUpAt ? dateTime(evidence.pickedUpAt) : "Not recorded"],
            ["Verified delivery proof reference", evidence?.completionReference ?? "Not recorded"],
            ["Evidence status", evidence?.completionReference ? "Verified by Admin" : evidence?.disputeReason ? "Disputed" :
              evidence?.pickedUpAt ? "Awaiting Admin review" : "Awaiting pickup"],
          ]} />
          {evidence?.disputeReason && <p>Dispute reason · {evidence.disputeReason}</p>}
        </div>}

        <div className="space-y-2 border-t pt-3">
          <h5 className="font-semibold">Reconciliation history</h5>
          {view.reconciliationHistory?.length ? (
            <ul className="space-y-2">
              {view.reconciliationHistory.map((entry) => (
                <li key={entry.revision} className="break-words border-b pb-2">
                  <p className="font-medium">{entry.type.replaceAll("_", " ")} · {dateTime(entry.createdAt)}</p>
                  {entry.reference && <p>Reference · {entry.reference}</p>}
                  {entry.reason && <p>{entry.reason}</p>}
                  {entry.amountPaise != null && <p>Amount · {savedMoney(entry.amountPaise)}</p>}
                  {entry.reverseEntitlementPaise != null && <p>Delivery reversal · {savedMoney(entry.reverseEntitlementPaise)}</p>}
                  {entry.details?.foodPaise != null && <p>Food payment · {savedMoney(entry.details.foodPaise)}</p>}
                  {entry.details?.deliveryPaise != null && <p>Delivery payment · {savedMoney(entry.details.deliveryPaise)}</p>}
                  {entry.details?.earnedPaise != null && <p>Food obligation · {savedMoney(entry.details.earnedPaise)}</p>}
                  {entry.details?.foodRefundPaise != null && <p>Food refund · {savedMoney(entry.details.foodRefundPaise)}</p>}
                  {entry.details?.reverseFoodPaise != null && <p>Food reversal · {savedMoney(entry.details.reverseFoodPaise)}</p>}
                </li>
              ))}
            </ul>
          ) : <p className="text-muted-foreground">No reconciliation entries recorded.</p>}
        </div>

        {!action && <div className="flex flex-wrap gap-2">
          {(Object.keys(actionLabels) as Action[]).filter((name) => allowed[name]).map((name) => (
            <Button key={name} type="button" size="sm" variant={name === "cancel" ? "destructive" : "outline"} disabled={unavailable}
              className="h-auto whitespace-normal" onClick={() => choose(name)}>{label(name)}</Button>
          ))}
        </div>}
        {action && <form className="space-y-2 border-t pt-3" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          {allowed[action] ? <>
            {noInput.has(action) && <p>Record this delivery action for the current revision.</p>}
            {action === "assign_rider" && <div className="space-y-1">
              <Label htmlFor={`assign-rider-${orderId}`}>Eligible rider</Label>
              <Select value={rider} onValueChange={setRider} disabled={unavailable}>
                <SelectTrigger id={`assign-rider-${orderId}`}><SelectValue placeholder="Choose rider" /></SelectTrigger>
                <SelectContent>{riders.map((id) => <SelectItem value={id} key={id}>{riderName(id) ?? id}</SelectItem>)}</SelectContent>
              </Select>
            </div>}
            {!noInput.has(action) && <Label className="block space-y-1">
              <span>{action === "complete_hotel" ? "Verified proof reference" : action === "dispute_hotel_evidence" ? "Dispute reason" : "Reason"}</span>
              <Input autoFocus required maxLength={500} value={text} onChange={(event) => setText(event.target.value)} disabled={unavailable} />
            </Label>}
            {action === "complete_hotel" && <>
              <p className="text-muted-foreground">Check the proof against its source before recording delivery completion.</p>
              <Label className="flex items-center gap-2">
                <input type="checkbox" required checked={reviewed} disabled={unavailable} onChange={(event) => setReviewed(event.target.checked)} />
                I reviewed and verified the delivery evidence.
              </Label>
            </>}
            <Button type="submit" size="sm" variant={action === "cancel" ? "destructive" : "default"}
              disabled={unavailable || (!noInput.has(action) && !text.trim()) ||
                (action === "assign_rider" && !riders.includes(rider)) || (action === "complete_hotel" && !reviewed)}>
              {label(action)}
            </Button>
          </> : <p role="status">This action is unavailable for the current delivery state.</p>}
          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setAction(null)}>Back</Button>
        </form>}
      </>}
      {saving && <p role="status">Saving delivery action…</p>}
      {message && <p role="alert" className="text-destructive">{message}</p>}
    </section>
  );
}
