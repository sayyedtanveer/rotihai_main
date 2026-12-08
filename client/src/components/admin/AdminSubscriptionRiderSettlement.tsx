import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import api from "@/lib/apiClient";
import { createHybridIntentStore, hybridActionError } from "@/lib/hybridDeliveryIntent";
import { savedMoney } from "@/lib/orderPresentation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type View = {
  canRecord: boolean;
  enrollmentOpen: boolean;
  agreement: { payout_paise: number; funding_paise: string; funded_drops: number; effective_day: string; approval_reference: string } | null;
  drops: { id: string; riderId: string; earnedPaise: number; paidPaise: number; reversedPaise: number; outstandingPaise: number; recoverablePaise: number }[];
  events: { drop_id: string; operation_id: string; kind: string; reference: string | null; amount_paise: number }[];
};
type Action = "approve_agreement" | "record_paid" | "record_reversal";

export function AdminSubscriptionRiderSettlement({ id }: { id: string }) {
  const [expanded, setExpanded] = useState(false);
  const [action, setAction] = useState<Action>("approve_agreement");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [feedback, setFeedback] = useState("");
  const [intents] = useState(createHybridIntentStore);
  const route = "/api/admin/subscriptions/" + encodeURIComponent(id) + "/rider-reconciliation";
  const query = useQuery({
    queryKey: [route],
    queryFn: async ({ signal }) => (await api.get<View>(route, { signal })).data,
    enabled: expanded,
    retry: false,
  });
  const view = query.data;

  async function save(form: FormData) {
    if (!view?.canRecord || pending.current || query.isError || !navigator.onLine || form.get("reviewed") !== "on") return;
    const value = (name: string) => String(form.get(name) ?? "").trim();
    const reference = value("reference");
    const fields = action === "approve_agreement"
      ? { type: action, effectiveDate: value("effectiveDate"), payoutPaise: Number(value("payout")),
        fundedDrops: Number(value("drops")), fundingPaise: Number(value("funding")), reference, evidenceReviewed: true }
      : { type: action, dropId: value("dropId"), amountPaise: Number(value("amount")), reference, evidenceReviewed: true,
        ...(action === "record_reversal" ? { reason: value("reason") } : {}) };
    const key = action + ":" + value("dropId");
    const intent = intents.begin(key, fields);
    const body = action === "approve_agreement"
      ? Object.fromEntries(Object.entries(intent).filter(([field]) => field !== "operationId")) : intent;
    pending.current = true;
    setBusy(true);
    setFeedback("");
    try {
      await api.post(route, body);
      intents.clear(key);
      setFeedback("Recorded in subscription rider history.");
    } catch (error) {
      const result = hybridActionError(error);
      if (!result.ambiguous) intents.clear(key);
      setFeedback(result.ambiguous ? "Result uncertain. Refresh and retry the same reference." : result.message);
    } finally {
      await query.refetch();
      pending.current = false;
      setBusy(false);
    }
  }

  return <section className="space-y-3 border-t pt-3" aria-label="Subscription rider settlement">
    <Button type="button" variant="outline" size="sm" onClick={() => setExpanded(value => !value)} aria-expanded={expanded}>
      Rider settlement
    </Button>
    {expanded && <>
      {query.isPending && <p role="status">Loading rider settlement…</p>}
      {query.isError && <p role="alert">{hybridActionError(query.error).message}</p>}
      {view && <>
        {view.agreement
          ? <p className="text-sm">{savedMoney(view.agreement.payout_paise)} per covered drop · {view.agreement.funded_drops} funded drops ·
              {" "}{savedMoney(Number(view.agreement.funding_paise))} reserved · {view.agreement.effective_day} · {view.agreement.approval_reference}</p>
          : <p className="text-sm">No approved rider agreement.</p>}
        {view.drops.map(drop => <div className="border-b py-2 text-sm" key={drop.id}>
          <p className="break-all font-medium">{drop.id}</p>
          <p>Earned {savedMoney(drop.earnedPaise)} · Paid {savedMoney(drop.paidPaise)} · Reversed {savedMoney(drop.reversedPaise)}</p>
          <p>Outstanding {savedMoney(drop.outstandingPaise)} · Recovery {savedMoney(drop.recoverablePaise)}</p>
          {view.events.filter(event => event.drop_id === drop.id && event.reference).map(event =>
            <p key={event.operation_id} className="break-all">{event.reference} · {savedMoney(event.amount_paise)}</p>)}
        </div>)}
        {view.canRecord && ((!view.agreement && view.enrollmentOpen) || view.drops.length > 0) &&
          <form className="space-y-2" onSubmit={event => {
            event.preventDefault();
            void save(new FormData(event.currentTarget));
          }}>
            {view.agreement && <Label className="block">Action
              <select className="block w-full rounded-md border bg-background p-2" value={action === "approve_agreement" ? "" : action}
                onChange={event => setAction(event.target.value as Action)} required>
                <option value="" disabled>Choose an action</option>
                <option value="record_paid">Record verified rider payment</option>
                <option value="record_reversal">Record rider reversal</option>
              </select>
            </Label>}
            {!view.agreement ? <>
              <Label className="block">Effective date<Input name="effectiveDate" type="date" required /></Label>
              <Label className="block">Payout per drop (paise)<Input name="payout" type="number" min={1} step={1} required /></Label>
              <Label className="block">Funded drops<Input name="drops" type="number" min={1} step={1} required /></Label>
              <Label className="block">Included funding (paise)<Input name="funding" type="number" min={1} step={1} required /></Label>
            </> : <>
              <Label className="block">Delivery
                <select className="block w-full rounded-md border bg-background p-2" name="dropId" required>
                  {view.drops.map(drop => <option value={drop.id} key={drop.id}>{drop.id}</option>)}
                </select>
              </Label>
              <Label className="block">Amount (paise)<Input name="amount" type="number" min={1} step={1} required /></Label>
              {action === "record_reversal" && <Label className="block">Reason<Input name="reason" maxLength={500} required /></Label>}
            </>}
            <Label className="block">Verified reference<Input name="reference" minLength={8} maxLength={120} required /></Label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="reviewed" required />I verified the saved terms or financial evidence.</label>
            <Button type="submit" size="sm" disabled={busy || query.isFetching || !!view.agreement && action === "approve_agreement"}>
              {view.agreement ? "Record in ledger" : "Approve saved agreement"}
            </Button>
          </form>}
        {feedback && <p role="status">{feedback}</p>}
      </>}
    </>}
  </section>;
}

