import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { HybridAgreementSummary, deliveryDate, type AdminHybridAgreementView } from "@/components/HybridAgreementSummary";
import { hybridDeliveryQueryKey, hybridPolicyError } from "@/lib/adminHybridDelivery";

export function EffectiveHotelDelivery({ chefId, canApprove, policyKey }: { chefId: string; canApprove: boolean; policyKey: string }) {
  const client = useQueryClient();
  const path = `/api/admin/chefs/${encodeURIComponent(chefId)}/hybrid-delivery`;
  const queryKey = [...hybridDeliveryQueryKey, "effective-vendor", chefId, policyKey];
  const query = useQuery({
    queryKey,
    queryFn: async () => (await api.get<AdminHybridAgreementView>(path)).data,
    retry: false,
  });
  const [settlementTerms, setSettlementTerms] = useState("");
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);
  const mutation = useMutation({
    mutationFn: async (command: Record<string, unknown>) => (await api.post<AdminHybridAgreementView>(path, command)).data,
    onSuccess: data => {
      client.setQueryData(queryKey, data);
      setReason("");
      setSettlementTerms("");
      setChecked(false);
    },
    onError: () => { void query.refetch(); },
  });
  const view = query.data;
  const revisions = view && [
    ["Current effective approval", view.effectivePolicy],
    ["Latest draft", view.latestDraft],
    ["Upcoming approval", view.futureApproved],
  ] as const;
  return <section className="space-y-4 rounded-md border p-4" aria-label="Effective Hotel delivery">
    <div>
      <h3 className="font-semibold">Effective Hotel delivery</h3>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <a className="underline" href="/admin/delivery-settings">Delivery Settings</a>
        <a className="underline" href="/admin/onboarding-drafts?view=agreements">Agreements &amp; Approvals</a>
        <a className="underline" href="/admin/onboarding-drafts?view=partner-readiness">Onboarding</a>
      </div>
    </div>
    {query.isPending && <p role="status">Loading effective configuration…</p>}
    {query.isError && <p role="alert">{hybridPolicyError(query.error, "Could not load the effective configuration.")}</p>}
    {view && <>
      <dl className="grid gap-x-5 gap-y-2 text-sm sm:grid-cols-2">
        <div><dt className="text-muted-foreground">Business classification</dt><dd>{view.classification ?? "Unclassified"}</dd></div>
        <div><dt className="text-muted-foreground">Customer pricing</dt>
          <dd>{view.pricingVersion === 2 ? "V2 · Configured delivery fee" : "V1 · Legacy subtotal waivers"} · {view.runtime ? "Hybrid runtime requested and configured" : "Hybrid runtime inactive"}</dd></div>
        {revisions && revisions.map(([label, revision]) => <div key={label}><dt className="text-muted-foreground">{label}</dt>
          <dd>{revision ? `Version ${revision.version}${revision.effectiveAt ? " · " + deliveryDate(revision.effectiveAt) + " IST" : ""}` : "None"}</dd>
        </div>)}
      </dl>
      <HybridAgreementSummary view={view} />
      {canApprove && view.configurationEnabled && view.classification === "restaurant" && view.policyDigest && <>
        <div className="grid gap-2">
          <Label htmlFor="hotel-terms">Settlement terms for this policy</Label>
          <Textarea id="hotel-terms" maxLength={10000} value={settlementTerms} onChange={event => setSettlementTerms(event.target.value)} />
          <Label htmlFor="hotel-readiness-reason">Reason or operational review reference</Label>
          <Input id="hotel-readiness-reason" maxLength={500} value={reason} onChange={event => setReason(event.target.value)} />
          {view.agreement && <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={checked} onChange={event => setChecked(event.target.checked)} />
            I verified the Hotel can provide pickup, delivery and proof within its configured coverage.
          </label>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={mutation.isPending || reason.trim().length < 8 || settlementTerms.trim().length < 20}
            onClick={() => mutation.mutate({ action: "publish", policyDigest: view.policyDigest, settlementTerms, reason })}>
            Publish delivery agreement
          </Button>
          {view.agreement && <>
            <Button type="button" variant="outline" disabled={mutation.isPending || !view.canReview || !checked || reason.trim().length < 8 || view.readiness === "approved"}
              onClick={() => mutation.mutate({ action: "approve", agreementId: view.agreement!.id, expectedEventId: view.readinessEventId, operationalReview: true, reason })}>
              Approve delivery readiness
            </Button>
            <Button type="button" variant="outline" disabled={mutation.isPending || reason.trim().length < 8 || view.readiness !== "approved"}
              onClick={() => mutation.mutate({ action: "revoke", agreementId: view.agreement!.id, expectedEventId: view.readinessEventId, reason })}>
              Revoke readiness
            </Button>
          </>}
        </div>
      </>}
      {mutation.isError && <p role="alert">{hybridPolicyError(mutation.error, "The delivery configuration could not be updated.")}</p>}
    </>}
  </section>;
}
