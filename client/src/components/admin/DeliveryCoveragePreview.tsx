import { useId, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import type { DeliverySetting } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import api from "@/lib/apiClient";
import { formatPolicyMoney, hybridPolicyError, parsePolicyMoney } from "@/lib/adminHybridDelivery";

type Pricing = { pricingVersion: 1 | 2; rateScope: "global" | "pincode_first"; policyRevision?: number };
export type GlobalPricingOverview = {
  pricing: Pricing;
  cutoverRequested: boolean;
  issues: string[];
  rates: DeliverySetting[];
  areas: { id: string; name: string; isActive: boolean; pincodes: string[]; legacyOverrides: string[] }[];
};
type Preview = { pricing: Pricing } & (
  | { serviceable: false; reason: string }
  | { serviceable: true; billingDistanceKm: number; rawDistanceKm: number; slab: string; feePaise: number; riderPayoutPaise: number | null }
);
type Kitchen = { id: string; name: string; isActive: boolean; latitude: number | null; longitude: number | null };
const selectStyle = "block w-full rounded-md border bg-background p-2 text-sm";

export function DeliveryAreaOverview({ overview }: { overview: GlobalPricingOverview }) {
  return <Card>
    <CardHeader>
      <CardTitle>Delivery Area Coverage</CardTitle>
      <CardDescription>Coverage comes from the existing Delivery Areas master.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-3">
      {overview.areas.length === 0 && <p className="text-sm text-muted-foreground">No Delivery Areas configured.</p>}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {overview.areas.map(area => <li key={area.id} className="rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <h3 className="font-medium">{area.name}</h3>
            <span className="text-muted-foreground">{area.isActive ? "Active" : "Inactive"}</span>
          </div>
          <p className="mt-1 text-muted-foreground">{area.pincodes.length} configured {area.pincodes.length === 1 ? "pincode" : "pincodes"}</p>
          {!area.pincodes.length ? <p className="mt-1 text-amber-800 dark:text-amber-200">Add a valid pincode in Delivery Areas.</p>
            : area.isActive && <p className="mt-1">{overview.pricing.rateScope === "global" ? "Uses Global Pricing"
              : area.legacyOverrides.length ? "Has legacy pincode overrides" : "Uses global rates where a slab matches"}</p>}
        </li>)}
      </ul>
      <Button asChild variant="outline"><Link href="/admin/delivery-areas">Manage Delivery Areas</Link></Button>
    </CardContent>
  </Card>;
}

export function DeliveryCoveragePreview({ overview }: { overview: GlobalPricingOverview }) {
  const id = useId();
  const [areaId, setAreaId] = useState("");
  const [pincode, setPincode] = useState("");
  const [chefId, setChefId] = useState("");
  const [mode, setMode] = useState("current");
  const [source, setSource] = useState("coordinates");
  const areas = overview.areas.filter(area => area.isActive);
  const area = areas.find(item => item.id === areaId);
  const kitchens = useQuery({
    queryKey: ["/api/admin", "chefs", "coverage-preview"],
    queryFn: async () => (await api.get<Kitchen[]>("/api/admin/chefs")).data.filter(kitchen =>
      kitchen.isActive && Number.isFinite(kitchen.latitude) && Number.isFinite(kitchen.longitude)),
  });
  const preview = useMutation({
    mutationFn: async (form: FormData) => {
      const subtotalPaise = parsePolicyMoney(String(form.get("subtotal") || "0"), "Food subtotal");
      const destination = source === "coordinates"
        ? { latitude: form.get("latitude"), longitude: form.get("longitude") }
        : { distance: form.get("distance") };
      const response = await api.get<Preview>("/api/admin/delivery-settings", {
        params: { view: "coverage-preview", areaId, pincode, chefId, mode, subtotalPaise, ...destination },
      });
      return response.data;
    },
  });
  const result = preview.data;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    preview.mutate(new FormData(event.currentTarget));
  }

  return <Card>
    <CardHeader>
      <CardTitle>Coverage Preview</CardTitle>
      <CardDescription>Check a delivery from an active kitchen’s saved pickup point. The proposed schedule previews Global Pricing with Delivery Fee V2.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-5">
      <form onSubmit={submit} onChange={() => preview.reset()} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor={id + "-area"}>Active delivery area</Label>
            <select id={id + "-area"} className={selectStyle} value={areaId} required onChange={event => { setAreaId(event.target.value); setPincode(""); }}>
              <option value="">Choose an area</option>
              {areas.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor={id + "-pincode"}>Delivery pincode</Label>
            <select id={id + "-pincode"} className={selectStyle} value={pincode} disabled={!area?.pincodes.length} required onChange={event => setPincode(event.target.value)}>
              <option value="">Choose a pincode</option>
              {area?.pincodes.map(value => <option key={value}>{value}</option>)}
            </select>
            {area && !area.pincodes.length && <p role="alert" className="text-sm text-amber-800 dark:text-amber-200">This area needs a valid pincode in Delivery Areas.</p>}
          </div>
          <div className="space-y-1">
            <Label htmlFor={id + "-chef"}>Pickup kitchen</Label>
            <select id={id + "-chef"} className={selectStyle} value={chefId} required onChange={event => setChefId(event.target.value)}>
              <option value="">{kitchens.isPending ? "Loading kitchens…" : "Choose a kitchen"}</option>
              {kitchens.data?.map(kitchen => <option key={kitchen.id} value={kitchen.id}>{kitchen.name}</option>)}
            </select>
            {kitchens.isError && <p role="alert" className="text-sm">Unable to load kitchens. <button type="button" className="underline" onClick={() => void kitchens.refetch()}>Retry</button></p>}
            {kitchens.data?.length === 0 && <p className="text-sm text-muted-foreground">An active kitchen needs pickup coordinates.</p>}
          </div>
          <div className="space-y-1">
            <Label htmlFor={id + "-mode"}>Pricing to preview</Label>
            <select id={id + "-mode"} className={selectStyle} value={mode} onChange={event => setMode(event.target.value)}>
              <option value="current">Current checkout pricing</option>
              <option value="global">Proposed global pricing</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor={id + "-source"}>Destination input</Label>
            <select id={id + "-source"} className={selectStyle} value={source} onChange={event => setSource(event.target.value)}>
              <option value="coordinates">Customer coordinates</option>
              <option value="distance">Test straight-line distance</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor={id + "-subtotal"}>Food subtotal (₹)</Label>
            <Input id={id + "-subtotal"} name="subtotal" type="number" min="0" step="0.01" defaultValue="0" />
          </div>
          {source === "coordinates" ? <>
            <div className="space-y-1">
              <Label htmlFor={id + "-latitude"}>Customer latitude</Label>
              <Input id={id + "-latitude"} name="latitude" type="number" min="-90" max="90" step="any" required />
            </div>
            <div className="space-y-1">
              <Label htmlFor={id + "-longitude"}>Customer longitude</Label>
              <Input id={id + "-longitude"} name="longitude" type="number" min="-180" max="180" step="any" required />
            </div>
          </> : <div className="space-y-1">
            <Label htmlFor={id + "-distance"}>Test straight-line distance (km)</Label>
            <Input id={id + "-distance"} name="distance" type="number" min="0" max="1000" step="any" required />
          </div>}
        </div>
        <Button type="submit" disabled={!pincode || !chefId || preview.isPending}>{preview.isPending ? "Checking…" : "Calculate preview"}</Button>
      </form>
      {preview.isError && <p role="alert" className="text-sm text-destructive">{hybridPolicyError(preview.error, "Unable to calculate delivery pricing.")}</p>}
      {result && <section aria-label="Coverage result" role="status" className="space-y-3 rounded-lg border bg-muted/40 p-4">
        <h3 className="font-semibold">{result.serviceable ? "Serviceable" : "Not serviceable"}</h3>
        {result.serviceable ? <>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div><dt className="text-muted-foreground">Chargeable distance</dt><dd>{result.billingDistanceKm.toFixed(2)} km</dd></div>
            <div><dt className="text-muted-foreground">Matched slab</dt><dd>{result.slab}</dd></div>
            <div><dt className="text-muted-foreground">Customer fee</dt><dd>₹{formatPolicyMoney(result.feePaise)}</dd></div>
            <div><dt className="text-muted-foreground">Configured Rider payout</dt><dd>{result.riderPayoutPaise === null ? "No matching configured rate" : "₹" + formatPolicyMoney(result.riderPayoutPaise)}</dd></div>
          </dl>
          <p className="text-sm text-muted-foreground">Hotel agreement, Rider eligibility and approved funding determine fulfillment and settlement.</p>
        </> : <p className="text-sm">{result.reason}</p>}
        <p className="text-sm text-muted-foreground">Delivery Fee V{result.pricing.pricingVersion} · {result.pricing.rateScope === "global" ? "Global schedule" : "Pincode overrides first"}{result.pricing.policyRevision && ` · Revision ${result.pricing.policyRevision}`}{mode === "global" && " · Proposed"}</p>
      </section>}
    </CardContent>
  </Card>;
}
