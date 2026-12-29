import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { HybridPolicyFields } from "@/components/admin/HybridPolicyFields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import api from "@/lib/apiClient";
import {
  buildPolicyVersion,
  formatPolicyMoney,
  hybridDeliveryQueryKey,
  hybridPolicyError,

  parsePolicyMoney,
  policyMetadata,
  type DeliveryMode,
  type HybridPolicyOf,
  type VendorConfig,
} from "@/lib/adminHybridDelivery";
import { queryClient } from "@/lib/queryClient";

interface VendorDeliveryPolicyProps {
  chefId: string;
  maxDistance: number;
  allowedModes: DeliveryMode[];
  platformRiderEligible: boolean;
  payoutPolicies: HybridPolicyOf<"hotelPayout">[];
  current?: HybridPolicyOf<"vendor">;
  canWrite: boolean;
  canApprove: boolean;
  profileChanged: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}

function positiveNumber(value: string, label: string, whole = false) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || (whole && !Number.isSafeInteger(number))) {
    throw new Error(`${label} must be a positive ${whole ? "whole number" : "number"}.`);
  }
  return number;
}

export function VendorDeliveryPolicy({
  chefId,
  maxDistance,
  allowedModes,
  platformRiderEligible,
  payoutPolicies,
  current,
  canWrite,
  canApprove,
  profileChanged,
  onDirtyChange,
}: VendorDeliveryPolicyProps) {
  const { toast } = useToast();
  const saved = current?.config;
  const [mode, setMode] = useState<DeliveryMode>(saved?.mode ?? allowedModes[0] ?? "platform_only");
  const [minimum, setMinimum] = useState(formatPolicyMoney(saved?.minimumOrderPaise ?? null));
  const [paidBelowMinimum, setPaidBelowMinimum] = useState(saved?.allowPaidBelowMinimum ?? false);
  const [timeout, setTimeout] = useState(String(saved?.confirmationTimeoutMinutes ?? ""));
  const [radius, setRadius] = useState(String(saved?.selfDeliveryRadiusKm ?? ""));
  const [fallback, setFallback] = useState(saved?.platformFallbackAllowed ?? false);
  const [fallbackCeiling, setFallbackCeiling] = useState(formatPolicyMoney(saved?.fallbackPayoutCeilingPaise ?? null));
  const [payoutPolicyKey, setPayoutPolicyKey] = useState(saved?.hotelPayoutPolicyKey ?? "");
  const [metadata, setMetadata] = useState(() => policyMetadata());
  const [error, setError] = useState("");

  const hotelMode = mode !== "platform_only";
  const allowFallback = mode === "hybrid" && platformRiderEligible;
  const canRevise = canWrite && (canApprove || current?.status !== "approved");
  const disabled = !canRevise || profileChanged;
  const selectablePayouts = payoutPolicies.filter((policy) => (
    policy.status === "approved" || (metadata.status === "draft" && policy.status === "draft")
  ));

  const fingerprint = JSON.stringify([mode, minimum, paidBelowMinimum, timeout, radius, fallback, fallbackCeiling, payoutPolicyKey, metadata]);
  const [initialForm] = useState(fingerprint);

  const savePolicy = useMutation({
    mutationFn: async () => {
      const writePolicy = (config: VendorConfig) => api.patch(`/api/admin/chefs/${encodeURIComponent(chefId)}`, {
        hybridPolicy: { ...buildPolicyVersion(metadata, current), config },
      });
      if (metadata.status === "disabled" && saved) {
        await writePolicy(saved);
        return;
      }
      if (metadata.status !== "disabled" && !allowedModes.includes(mode)) {
        throw new Error("Select an allowed delivery mode.");
      }
      const configuredRadius = hotelMode ? positiveNumber(radius, "Self-delivery radius") : null;
      if (configuredRadius !== null && configuredRadius > maxDistance) {
        throw new Error(`Self-delivery radius cannot exceed the saved delivery distance of ${maxDistance} km.`);
      }
      const useHotelPayout = hotelMode && paidBelowMinimum;
      const useFallback = hotelMode && allowFallback && fallback;
      if (useHotelPayout && !selectablePayouts.some((policy) => policy.key === payoutPolicyKey)) {
        throw new Error("Select an available hotel payout policy for paid deliveries below the minimum.");
      }
      const minimumOrderPaise = hotelMode ? parsePolicyMoney(minimum, "Hotel minimum") : null;
      const fallbackPayoutCeilingPaise = useFallback ? parsePolicyMoney(fallbackCeiling, "Fallback payout ceiling") : null;
      if (minimumOrderPaise === 0 || fallbackPayoutCeilingPaise === 0) {
        throw new Error("Hotel minimum and any fallback payout ceiling must be greater than zero.");
      }
      const config: VendorConfig = {
        mode,
        selfDeliveryEnabled: hotelMode,
        minimumOrderPaise,
        allowPaidBelowMinimum: useHotelPayout,
        confirmationTimeoutMinutes: hotelMode
          ? positiveNumber(timeout, "Hotel rider confirmation timeout", true)
          : null,
        selfDeliveryRadiusKm: configuredRadius,
        platformFallbackAllowed: useFallback,
        fallbackPayoutCeilingPaise,
        hotelPayoutPolicyKey: useHotelPayout ? payoutPolicyKey : null,
      };
      await writePolicy(config);
    },
    onSuccess: async () => {
      toast({ title: "Delivery policy saved", description: metadata.status === "draft" ? "Draft saved for review." : "Check the effective policy and readiness below." });
      await queryClient.invalidateQueries({ queryKey: hybridDeliveryQueryKey });
    },
    onError: (cause) => setError(hybridPolicyError(cause, "Failed to save delivery policy")),
  });
  const dirty = initialForm !== fingerprint || savePolicy.isPending;
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [onDirtyChange, dirty]);
  const controlsDisabled = disabled || savePolicy.isPending;

  return (
    <section className="space-y-4 rounded-lg border p-4" aria-labelledby="edit-hybrid-delivery-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="edit-hybrid-delivery-title" className="text-sm font-semibold">Proposed delivery method</h3>
        <Badge variant="outline">{current ? `Version ${current.version} · ${current.status}` : "No saved policy"}</Badge>
      </div>
      {current && (
        <div className="space-y-1 text-sm text-muted-foreground">
          {current.effectiveAt && (
            <p>Effective <time dateTime={current.effectiveAt}>{new Date(current.effectiveAt).toLocaleString()}</time></p>
          )}
          <p>{current.reason}</p>
        </div>
      )}
      {profileChanged && <p className="text-sm text-muted-foreground">Save changes to Chef Type or Max Delivery Distance before editing this policy.</p>}
      {!canRevise && <p className="text-sm text-muted-foreground">
        {current?.status === "approved" ? "Approved policies require super admin authorization to revise." : "You have read-only access."}
      </p>}
      {current?.status === "approved" && metadata.status === "draft" && canApprove && (
        <p className="text-sm text-muted-foreground">A draft waits for review. The current effective policy continues to apply.</p>
      )}
      <fieldset disabled={controlsDisabled} className="space-y-4">
        <div className="space-y-2">
          <fieldset className="grid gap-2 sm:grid-cols-3">
            <legend className="mb-2 font-semibold">Who can deliver?</legend>
            {(["platform_only", "hotel_only", "hybrid"] as const).map(option => {
              const available = allowedModes.includes(option);
              return <label key={option} className="rounded-xl border p-3 text-sm has-[:checked]:border-orange-600 has-[:checked]:bg-orange-50 dark:has-[:checked]:bg-orange-950">
                <input type="radio" name={`delivery-mode-${chefId}`} checked={mode === option} disabled={!available || controlsDisabled}
                  onChange={() => setMode(option)} className="mr-2" />
                <strong>{{ platform_only: "RotiHai Rider Only", hotel_only: "Hotel Self-Delivery Only", hybrid: "Hybrid — Hotel + RotiHai Rider" }[option]}</strong>
                <span className="mt-1 block">{option === "platform_only" ? "RotiHai riders deliver." : option === "hotel_only" ? "The hotel delivers without rider fallback." : "The hotel can deliver. Rider fallback needs a separate approval."}</span>
                {!available && <span className="mt-2 block">Unavailable under the effective category policy.</span>}
              </label>;
            })}
          </fieldset>
          <a className="text-sm underline" href="/admin/delivery-settings?view=business&type=restaurant">View Restaurant category policy</a>
          {hotelMode && <p className="text-sm text-muted-foreground">Hotel delivery requires an effective agreement, Partner acceptance and approved delivery readiness. Selecting a method only edits this proposal.</p>}
        </div>
        {hotelMode && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-hybrid-minimum">Agreed food subtotal minimum (₹)</Label>
                <Input id="edit-hybrid-minimum" type="number" min="0.01" step="0.01" value={minimum} onChange={(event) => setMinimum(event.target.value)} />
                <p className="text-xs text-muted-foreground">Uses the hotel’s agreed item and variant prices.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-hybrid-timeout">Rider confirmation timeout (minutes)</Label>
                <Input id="edit-hybrid-timeout" type="number" min="1" step="1" value={timeout} onChange={(event) => setTimeout(event.target.value)} />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="edit-hybrid-radius">Hotel self-delivery radius (km)</Label>
                <Input id="edit-hybrid-radius" type="number" min="0.01" max={maxDistance} step="0.01" value={radius} onChange={(event) => setRadius(event.target.value)} />
                <p className="text-xs text-muted-foreground">The saved delivery distance is {maxDistance} km.</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Switch id="edit-hybrid-paid-below-minimum" checked={paidBelowMinimum} onCheckedChange={setPaidBelowMinimum} />
              <Label htmlFor="edit-hybrid-paid-below-minimum">Allow paid hotel delivery below minimum</Label>
            </div>
            {paidBelowMinimum && (
              <div className="space-y-2">
                <Label htmlFor="edit-hybrid-hotel-payout">Hotel payout policy</Label>
                <Select disabled={controlsDisabled} value={payoutPolicyKey} onValueChange={setPayoutPolicyKey}>
                  <SelectTrigger id="edit-hybrid-hotel-payout">
                    <SelectValue placeholder="Choose a payout policy" />
                  </SelectTrigger>
                  <SelectContent>
                    {payoutPolicyKey && !selectablePayouts.some((policy) => policy.key === payoutPolicyKey) && (
                      <SelectItem value={payoutPolicyKey} disabled>{payoutPolicyKey} (unavailable)</SelectItem>
                    )}
                    {selectablePayouts.map((policy) => <SelectItem key={policy.key} value={policy.key}>{policy.key} · v{policy.version}</SelectItem>)}
                  </SelectContent>
                </Select>
                {selectablePayouts.length === 0 && <p className="text-xs text-muted-foreground">Configure a hotel payout policy in Delivery Settings.</p>}
              </div>
            )}
            {allowFallback && (
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <Switch id="edit-hybrid-platform-fallback" checked={fallback} onCheckedChange={setFallback} />
                  <Label htmlFor="edit-hybrid-platform-fallback">Allow platform rider fallback</Label>
                </div>
                {fallback && (
                  <>
                    <Label htmlFor="edit-hybrid-fallback-ceiling">Fallback payout ceiling (₹)</Label>
                    <Input id="edit-hybrid-fallback-ceiling" type="number" min="0.01" step="0.01" value={fallbackCeiling} onChange={(event) => setFallbackCeiling(event.target.value)} />
                  </>
                )}
              </div>
            )}
          </>
        )}
        {canRevise && (
          <><p className="text-sm text-muted-foreground">Save a draft for review while preparing changes. For approval, the effective date sets when the new version may apply. In Reason for change, explain what changed and why.</p><HybridPolicyFields value={metadata} onChange={setMetadata} canApprove={canApprove} disabled={controlsDisabled} /></>
        )}
      </fieldset>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {canRevise && (
        <Button
          type="button"
          variant="outline"
          disabled={controlsDisabled || (metadata.status !== "disabled" && !allowedModes.includes(mode))}
          onClick={() => {
            setError("");
            savePolicy.mutate();
          }}
        >
          {savePolicy.isPending ? "Saving policy…" : "Save delivery policy"}
        </Button>
      )}
    </section>
  );
}
