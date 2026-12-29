import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EffectiveHotelDelivery } from "@/components/admin/EffectiveHotelDelivery";
import { VendorDeliveryPolicy } from "@/components/admin/VendorDeliveryPolicy";
import api from "@/lib/apiClient";
import { hybridPolicyError, parsePolicyMoney, type HybridDeliverySettings } from "@/lib/adminHybridDelivery";

type Preview = { hotelRevision: number; pricingRevision: number; minimumPaise: number; rate: string;
  rows: { subtotalPaise: number; deliveryFeePaise: number; hotelPayoutPaise: number | null; differencePaise: number | null }[] };
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const money = (paise: number | null) => paise === null ? "Unavailable" : rupees.format(paise / 100);

function DeliveryEstimate({ chefId }: { chefId: string }) {
  const [pincode, setPincode] = useState("");
  const [distance, setDistance] = useState("");
  const [below, setBelow] = useState("180");
  const [above, setAbove] = useState("220");
  const preview = useMutation({ mutationFn: async () => (await api.get<Preview>("/api/admin/delivery-settings", { params: {
    view: "hybrid-preview", hotel: chefId, pincode, distance,
    below: parsePolicyMoney(below, "Below-minimum subtotal"), above: parsePolicyMoney(above, "At-or-above subtotal"),
  } })).data });
  const fields = [
    { label: "Delivery pincode", value: pincode, onChange: setPincode, pattern: "[0-9]{6}", mode: "numeric" as const },
    { label: "Straight-line distance (km)", value: distance, onChange: setDistance, pattern: "[0-9]+([.][0-9]+)?", mode: "decimal" as const },
    { label: "Below-minimum subtotal (₹)", value: below, onChange: setBelow, pattern: "[0-9]+([.][0-9]{1,2})?", mode: "decimal" as const },
    { label: "At-or-above subtotal (₹)", value: above, onChange: setAbove, pattern: "[0-9]+([.][0-9]{1,2})?", mode: "decimal" as const },
  ];
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); preview.mutate(); }
  return <section className="space-y-4 rounded-xl border bg-card p-5" aria-labelledby="delivery-financial-preview">
    <h3 className="text-lg font-semibold" id="delivery-financial-preview">Financial preview</h3>
    <p className="text-sm text-muted-foreground">Model two subtotals using approved policies and an active delivery rate. This estimate creates no order or payout.</p>
    <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" onSubmit={submit}>
      {fields.map(field => <label className="grid gap-1 text-sm font-medium" key={field.label}>{field.label}
        <Input required value={field.value} pattern={field.pattern} inputMode={field.mode}
          onChange={event => { field.onChange(event.target.value); preview.reset(); }} /></label>)}
      <Button type="submit" disabled={preview.isPending} className="justify-self-start">{preview.isPending ? "Calculating…" : "Calculate preview"}</Button>
    </form>
    {preview.isError && <p role="alert" className="text-sm text-destructive">{hybridPolicyError(preview.error, "Preview unavailable.")}</p>}
    {preview.data && <>
      <p className="text-sm">Hotel minimum {money(preview.data.minimumPaise)} · Hotel version {preview.data.hotelRevision} · Pricing version {preview.data.pricingRevision} · {preview.data.rate}</p>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr className="border-b"><th scope="col" className="p-2">Food subtotal</th><th scope="col" className="p-2">Customer delivery fee</th>
          <th scope="col" className="p-2">Hotel payout</th><th scope="col" className="p-2">Difference before costs and taxes</th></tr></thead>
        <tbody>{preview.data.rows.map(row => <tr key={row.subtotalPaise} className="border-b">
          <th scope="row" className="p-2 font-medium">{money(row.subtotalPaise)}</th><td className="p-2">{money(row.deliveryFeePaise)}</td>
          <td className="p-2">{money(row.hotelPayoutPaise)}</td><td className="p-2">{money(row.differencePaise)}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}

export function HotelDeliverySetup({ settings, hotel, onHotel, onDirtyChange }: {
  settings: HybridDeliverySettings; hotel: string; onHotel: (id: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const hotels = useQuery({ queryKey: ["/api/admin/chefs"], retry: false,
    queryFn: async () => (await api.get<{ id: string; name: string; chefType: string; maxDeliveryDistanceKm: number; isActive: boolean }[]>("/api/admin/chefs")).data });
  const eligible = hotels.data?.filter(chef => chef.chefType === "restaurant") ?? [];
  const selected = eligible.find(chef => chef.id === hotel);
  const current = settings.policies.find(policy => policy.kind === "vendor" && policy.key === hotel);
  const business = settings.effectiveCategories?.find(policy => policy.key === "restaurant");
  return <div className="space-y-5">
    <section className="rounded-xl border bg-card p-5">
      <h2 className="text-xl font-semibold">Hotel delivery policies</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">Select the kitchen and set its food subtotal minimum, self-delivery radius and fallback terms. Review the effective agreement after saving the policy.</p>
      <label className="mt-4 grid max-w-md gap-1 text-sm font-medium">Hotel / Restaurant
        <select className="h-10 rounded-md border bg-background px-3" disabled={hotels.isPending} value={hotel} onChange={e => onHotel(e.target.value)}>
          <option value="">Choose a Hotel</option>
          {eligible.map(chef => <option key={chef.id} value={chef.id}>{chef.name}{chef.isActive ? "" : " (inactive)"}</option>)}
        </select>
      </label>
      {hotels.isError && <p role="alert" className="mt-2 text-sm">Hotel records could not be loaded. <button className="underline" onClick={() => void hotels.refetch()}>Retry</button></p>}
      {hotels.isSuccess && !eligible.length && <Link className="mt-2 inline-block text-sm underline" href="/admin/onboarding-drafts?view=partners&start=add">Add a Hotel application</Link>}
      {hotels.isSuccess && hotel && !selected && <p role="alert" className="mt-2 text-sm">Choose a Hotel / Restaurant record. Home Chefs use Platform only.</p>}
    </section>
    {selected && <>
      <EffectiveHotelDelivery key={hotel} chefId={hotel} canApprove={settings.canApprove} policyKey={`${current?.version ?? 0}:${business?.version ?? 0}`} />
      <VendorDeliveryPolicy
        key={`${hotel}:${current?.version ?? 0}:${business?.version ?? 0}`} chefId={hotel} maxDistance={selected.maxDeliveryDistanceKm}
        allowedModes={business?.config.allowedModes ?? ["platform_only"]} platformRiderEligible={business?.config.platformRiderEligible ?? false}
        payoutPolicies={settings.policies.filter(policy => policy.kind === "hotelPayout")}
        current={current?.kind === "vendor" ? current : undefined} canWrite={settings.canWrite} canApprove={settings.canApprove} profileChanged={false} onDirtyChange={onDirtyChange} />

      <DeliveryEstimate key={hotel} chefId={hotel} />
    </>}
  </div>;
}
