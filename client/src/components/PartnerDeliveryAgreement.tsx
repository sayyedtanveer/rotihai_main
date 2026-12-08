import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { HybridAgreementSummary, type HybridAgreementView } from "@/components/HybridAgreementSummary";
import { hybridPolicyError } from "@/lib/adminHybridDelivery";

const path = "/api/partner/delivery-agreement";
export function PartnerDeliveryAgreement({ partnerId }: { partnerId: string }) {
  const client = useQueryClient();
  const key = [path, partnerId];
  const query = useQuery({
    queryKey: key, queryFn: async () => (await api.get<HybridAgreementView>(path)).data, retry: false,
  });
  const [readingDigest, setReadingDigest] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const mutation = useMutation({
    mutationFn: async (command: Record<string, unknown>) => (await api.post<HybridAgreementView>(path, command)).data,
    onSuccess: data => {
      client.setQueryData(key, data);
      setReadingDigest(null);
      setReason("");
    },
    onError: () => { void query.refetch(); },
  });
  const view = query.data;
  const agreement = view?.agreement;
  const canChangeAvailability = view && (view.available || (agreement?.acceptedAt && view.readiness === "approved"));
  return <section className="space-y-4 rounded-lg border bg-card p-4 sm:p-6" aria-label="My Delivery Agreement">
    <h2 className="text-lg font-semibold">My Delivery Agreement</h2>
    {query.isPending && <p role="status">Loading the current agreement…</p>}
    {query.isError && <><p role="alert">{hybridPolicyError(query.error, "The delivery agreement is unavailable.")}</p>
      <Button type="button" variant="outline" onClick={() => void query.refetch()}>Retry</Button></>}
    {view && <HybridAgreementSummary view={view} />}
    {view?.configurationEnabled && agreement && !agreement.acceptedAt && <>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={readingDigest === agreement.digest}
          onChange={event => setReadingDigest(event.target.checked ? agreement.digest : null)} />
        I have read and accept this version of the delivery terms.
      </label>
      <Button type="button" disabled={mutation.isPending || readingDigest !== agreement.digest} onClick={() =>
        mutation.mutate({ action: "accept", agreementId: agreement.id, digest: agreement.digest, accepted: true })}>
        Accept delivery agreement
      </Button>
    </>}
    {view?.configurationEnabled && canChangeAvailability && <div className="space-y-2 border-t pt-3">
      <Label htmlFor="hotel-availability-reason">Reason for changing self-delivery availability</Label>
      <Input id="hotel-availability-reason" maxLength={500} value={reason} onChange={event => setReason(event.target.value)} />
      <Button type="button" variant="outline" disabled={mutation.isPending || reason.trim().length < 8}
        onClick={() => mutation.mutate({ action: "availability", available: !view.available,
          expectedEventId: view.availabilityEventId, reason })}>
        {view.available ? "Pause self-delivery" : "Resume self-delivery"}
      </Button>
      <p className="text-sm text-muted-foreground">Kitchen timings and food preparation remain separate.</p>
    </div>}
    {mutation.isError && <p role="alert">{hybridPolicyError(mutation.error, "The delivery agreement could not be updated.")}</p>}
  </section>;
}
