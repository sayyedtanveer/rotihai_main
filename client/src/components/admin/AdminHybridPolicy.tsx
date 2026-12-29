import { useEffect, useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { DeliverySetting } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { HybridPolicyFields } from "@/components/admin/HybridPolicyFields";
import { useToast } from "@/hooks/use-toast";
import api from "@/lib/apiClient";
import { queryClient } from "@/lib/queryClient";
import {
  buildPolicyVersion, formatPolicyMoney, hybridDeliveryQueryKey, hybridPolicyError, modeLabels,
  parsePolicyMoney, policyMetadata, useHybridDelivery,
  type DeliveryMode, type HybridDeliverySettings, type HybridPolicy, type PolicyConfig,
} from "@/lib/adminHybridDelivery";

type GlobalKind = Exclude<HybridPolicy["kind"], "vendor">;
type SlabOverride = { deliverySettingId: string; amount: string };

const details: Record<GlobalKind, { title: string; description: string; keyLabel?: string }> = {
  customerPricing: {
    title: "Customer delivery pricing policy",
    description: "Approve the schedule selection and ordinary-order waiver rules. The global schedule also requires the deployment flags.",
  },
  businessType: {
    title: "Business type delivery policy",
    description: "Choose which delivery options a category can offer. Each restaurant also needs its own approved setup. Home Chefs use RotiHai riders.",
    keyLabel: "Business type",
  },
  hotelPayout: {
    title: "Hotel delivery payout",
    description: "Set Hotel compensation independently from customer charges. Check the effective Hotel agreement for the at-or-above-minimum terms.",
    keyLabel: "Payout policy key",
  },
  riderFunding: {
    title: "Platform rider payout funding",
    description: "The rider slabs in this tab set contractual earnings. This policy records the approved funding and cap for a shortfall.",
  },
};

const deliveryModes = Object.keys(modeLabels) as DeliveryMode[];
const newKey = "__new__";

function PolicySwitch({ label, checked, onChange, disabled }: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return <div className="flex items-center justify-between gap-3">
    <Label htmlFor={id}>{label}</Label>
    <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
  </div>;
}

function PolicyInput({ label, value, onChange, type = "text", disabled }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "money";
  disabled?: boolean;
}) {
  const id = useId();
  return <div className="space-y-1">
    <Label htmlFor={id}>{label}</Label>
    <Input id={id} value={value} disabled={disabled} maxLength={type === "money" ? 18 : 160}
      inputMode={type === "money" ? "decimal" : "text"} onChange={(event) => onChange(event.target.value)} />
  </div>;
}

function PolicyEditor({ kind, selected, current, settings, slabs, onSaved, onDirtyChange }: {
  kind: GlobalKind;
  selected: string;
  current?: HybridPolicy;
  settings: HybridDeliverySettings;
  slabs: DeliverySetting[];
  onSaved: (key: string) => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { toast } = useToast();
  const id = useId();
  const [key, setKey] = useState(selected === newKey ? "" : selected);
  const [metadata, setMetadata] = useState(policyMetadata);
  const [expectedVersion] = useState(current?.version ?? 0);
  const [error, setError] = useState("");
  const [removeWaiver, setRemoveWaiver] = useState(current?.kind === "customerPricing" && current.config.removeOrdinarySubtotalWaiver);
  const [rateScope, setRateScope] = useState<NonNullable<PolicyConfig["customerPricing"]["rateScope"]>>(
    current?.kind === "customerPricing" ? current.config.rateScope ?? "pincode_first" : "pincode_first",
  );
  const [modes, setModes] = useState<DeliveryMode[]>(current?.kind === "businessType" ? current.config.allowedModes : ["platform_only"]);
  const [immediate, setImmediate] = useState(true);
  const selfDelivery = modes.some(mode => mode !== "platform_only");
  const platformRider = modes.some(mode => mode !== "hotel_only");
  const category = kind === "businessType";
  const effective = settings.effectiveCategories?.find(row => row.key === selected);
  const blocker = !category ? "" : !key.trim() ? "Choose a business category." :
    !modes.length ? "Select at least one delivery option." :
    key.trim() !== "restaurant" && selfDelivery ? "Only restaurants can use self-delivery." :
    !metadata.reason.trim() ? "Enter a reason for this change." :
    metadata.status !== "draft" && !immediate && !(Date.parse(metadata.effectiveAt) > Date.now()) ? "Choose a future date and time." : "";
  const [agreement, setAgreement] = useState(current?.kind === "hotelPayout" ? current.config.agreementRef
    : current?.kind === "riderFunding" ? current.config.fundingAgreementRef : "");
  const [belowMinimum, setBelowMinimum] = useState(current?.kind === "hotelPayout" ? formatPolicyMoney(current.config.belowMinimumPaise) : "");
  const [cap, setCap] = useState(current?.kind === "hotelPayout" ? formatPolicyMoney(current.config.maxPayoutPaise)
    : current?.kind === "riderFunding" ? formatPolicyMoney(current.config.maxShortfallPaise) : "");
  const [sponsor, setSponsor] = useState<PolicyConfig["riderFunding"]["sponsor"]>(
    current?.kind === "riderFunding" ? current.config.sponsor : "platform",
  );
  const [overrides, setOverrides] = useState<SlabOverride[]>(current?.kind === "hotelPayout"
    ? current.config.slabOverrides.map((override) => ({
      deliverySettingId: override.deliverySettingId, amount: formatPolicyMoney(override.amountPaise),
    })) : []);

  const fingerprint = JSON.stringify([key, metadata, removeWaiver, rateScope, modes, immediate, agreement, belowMinimum, cap, sponsor, overrides]);
  const [initialForm] = useState(fingerprint);

  const mutation = useMutation({
    mutationFn: async () => {
      const policyKey = key.trim();
      if (!policyKey) throw new Error(`Enter a ${details[kind].keyLabel?.toLowerCase() || "policy key"}.`);
      const version = buildPolicyVersion(category && metadata.status !== "draft" && immediate ? { ...metadata, effectiveAt: new Date().toISOString() } : metadata, expectedVersion);
      let config: PolicyConfig[GlobalKind];
      switch (kind) {
        case "customerPricing":
          config = { removeOrdinarySubtotalWaiver: removeWaiver, rateScope };
          break;
        case "businessType":
          config = policyKey === "home"
            ? { allowedModes: ["platform_only"], selfDeliveryEligible: false, platformRiderEligible: true }
            : { allowedModes: modes, selfDeliveryEligible: selfDelivery, platformRiderEligible: platformRider };
          break;
        case "hotelPayout":
          config = {
            agreementRef: agreement.trim(),
            belowMinimumPaise: parsePolicyMoney(belowMinimum, "Below-minimum compensation"),
            maxPayoutPaise: parsePolicyMoney(cap, "Maximum hotel payout"),
            slabOverrides: overrides.map(({ deliverySettingId, amount }) => ({
              deliverySettingId, amountPaise: parsePolicyMoney(amount, "Zone compensation"),
            })),
          };
          break;
        case "riderFunding":
          config = {
            sponsor,
            fundingAgreementRef: agreement.trim(),
            maxShortfallPaise: parsePolicyMoney(cap, "Maximum rider shortfall"),
          };
          break;
      }
      const { data } = await api.post<{ policy: HybridPolicy }>("/api/admin/delivery-settings", {
        hybridPolicy: { kind, key: policyKey, ...version, config },
      });
      return data.policy;
    },
    onSuccess: async (policy) => {
      await onSaved(policy.key);
      if (kind === "customerPricing") await queryClient.invalidateQueries({ queryKey: ["/api/admin", "delivery-settings"] });
      toast({ title: "Policy version saved" });
    },
    onError: (cause) => setError(hybridPolicyError(cause, "Unable to save the policy version.")),
  });

  const dirty = initialForm !== fingerprint || mutation.isPending;
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [onDirtyChange, dirty]);

  const readOnly = !settings.canWrite || (current?.status === "approved" && !settings.canApprove);
  const disabled = mutation.isPending || readOnly;
  const home = key.trim() === "home";
  const stale = (current?.version ?? 0) !== expectedVersion;
  const selectableSlabs = slabs.filter((slab) => slab.isActive && !overrides.some((item) => item.deliverySettingId === slab.id));

  return <div className="space-y-4">
    {category && <section className="rounded-2xl border border-orange-200 bg-orange-50 p-4 text-orange-950">
      <h3 className="font-semibold">Current effective category policy</h3>
      <p>{effective ? `Version ${effective.version} � ${effective.config.allowedModes.map(mode => modeLabels[mode]).join(" / ")}` : settings.effectiveCategories ? "No effective approved version" : "Effective policy unavailable from this server"}</p>
      {effective && <p className="text-sm">Effective {new Date(effective.effectiveAt!).toLocaleString()} � Approved by {effective.approvedBy}</p>}
      {settings.asOf && <small>Checked {new Date(settings.asOf).toLocaleString()}</small>}
    </section>}
    {category && settings.scheduledCategories?.filter(row => row.key === selected).map(row =>
      <section key={row.version} className="rounded-xl border p-4 text-sm">
        <h3 className="font-semibold">Scheduled {row.status === "disabled" ? "deactivation" : "policy"} � Version {row.version}</h3>
        <p>{new Date(row.effectiveAt!).toLocaleString()} � {row.approvedBy ?? row.updatedBy}</p>
        {row.kind === "businessType" && <p>{row.config.allowedModes.map(mode => modeLabels[mode]).join(" / ")}</p>}
      </section>)}
    {current && <p className="text-sm text-muted-foreground">
      Latest saved version {current.version} · {current.status}
      {current.effectiveAt && ` · Effective ${new Date(current.effectiveAt).toLocaleString()}`}
    </p>}
    {selected === newKey && details[kind].keyLabel && <PolicyInput label={details[kind].keyLabel}
      value={key} onChange={setKey} disabled={disabled} />}
    {kind === "customerPricing" && <>
      <PolicySwitch label="Remove ordinary-order subtotal waivers with Delivery Fee V2"
        checked={removeWaiver} onChange={setRemoveWaiver} disabled={disabled} />
      <div className="space-y-1">
        <Label htmlFor={id + "-scope"}>Customer rate selection</Label>
        <select id={id + "-scope"} value={rateScope} disabled={disabled}
          className="block w-full rounded-md border bg-background p-2 text-sm sm:max-w-md"
          onChange={event => setRateScope(event.target.value === "global" ? "global" : "pincode_first")}>
          <option value="pincode_first">Pincode overrides first</option>
          <option value="global">Global kilometre schedule</option>
        </select>
        {rateScope === "global" && !removeWaiver && <p className="text-sm text-muted-foreground">Enable waiver removal before approving the global schedule.</p>}
      </div>
    </>}
    {kind === "businessType" && <div className="grid gap-4 sm:grid-cols-2">
      <div className="rounded-xl bg-muted p-4 text-sm"><h3 className="mb-2 font-semibold">Example order � 3 km away</h3>
        {!home && !modes.length ? "Choose a delivery option to preview the order." : home || !selfDelivery ? "A RotiHai rider handles delivery when the order is serviceable." : "An eligible restaurant can deliver when its approved vendor policy, readiness and accepted Hybrid Delivery Agreement cover the order."}
        {modes.includes("hybrid") && <p className="mt-2">Rider fallback also requires the restaurant�s fallback permission and available rider coverage.</p>}
        <p className="mt-2">Customer charges, restaurant compensation and rider earnings use their own pricing settings.</p>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Delivery options this category may use</legend>
        {deliveryModes.map((mode) => <PolicySwitch key={mode} label={{ platform_only: "RotiHai rider", hotel_only: "Restaurant self-delivery", hybrid: "Hybrid delivery" }[mode]}
          checked={home ? mode === "platform_only" : modes.includes(mode)} disabled={disabled || home || (key.trim() !== "restaurant" && mode !== "platform_only")}
          onChange={(checked) => setModes((previous) => checked ? [...previous, mode] : previous.filter((item) => item !== mode))} />)}
      </fieldset>
    </div>}
    {kind === "hotelPayout" && <>
      <div className="grid gap-3 sm:grid-cols-2">
        <PolicyInput label="Commercial agreement reference" value={agreement} onChange={setAgreement} disabled={disabled} />
        <PolicyInput label="Below-minimum compensation (₹)" value={belowMinimum} onChange={setBelowMinimum} type="money" disabled={disabled} />
        <PolicyInput label="Maximum hotel payout (₹)" value={cap} onChange={setCap} type="money" disabled={disabled} />
      </div>
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Optional compensation by existing delivery slab</legend>
        {overrides.map((item) => {
          const slab = slabs.find((candidate) => candidate.id === item.deliverySettingId);
          return <div className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" key={item.deliverySettingId}>
            <PolicyInput label={`Compensation (₹) · ${slab ? `${slab.name} (${slab.pincode || "all pincodes"})` : item.deliverySettingId}`}
              value={item.amount} onChange={(amount) => setOverrides((all) => all.map((entry) =>
                entry.deliverySettingId === item.deliverySettingId ? { ...entry, amount } : entry))}
              type="money" disabled={disabled} />
            {!readOnly && <Button type="button" variant="outline" disabled={disabled}
              onClick={() => setOverrides((all) => all.filter((entry) => entry.deliverySettingId !== item.deliverySettingId))}>Remove</Button>}
          </div>;
        })}
        {!readOnly && selectableSlabs.length > 0 && <Select
          value="" disabled={disabled}
          onValueChange={(deliverySettingId) => setOverrides((all) => [...all, { deliverySettingId, amount: "" }])}
        >
          <SelectTrigger aria-label="Add compensation override for a slab"><SelectValue placeholder="Add slab override" /></SelectTrigger>
          <SelectContent>{selectableSlabs.map((slab) => <SelectItem key={slab.id} value={slab.id}>
            {slab.name} · {slab.minDistance}–{slab.maxDistance} km · {slab.pincode || "All pincodes"}
          </SelectItem>)}</SelectContent>
        </Select>}
      </fieldset>
    </>}
    {kind === "riderFunding" && <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1">
        <Label htmlFor={`${id}-sponsor`}>Shortfall sponsor</Label>
        <Select value={sponsor} onValueChange={(value: typeof sponsor) => setSponsor(value)} disabled={disabled}>
          <SelectTrigger id={`${id}-sponsor`}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="platform">RotiHai</SelectItem>
            <SelectItem value="hotel">Hotel</SelectItem>
            <SelectItem value="third_party">Third party</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <PolicyInput label="Maximum rider shortfall (₹)" value={cap} onChange={setCap} type="money" disabled={disabled} />
      <PolicyInput label="Funding agreement reference" value={agreement} onChange={setAgreement} disabled={disabled} />
    </div>}
    {readOnly ? <p className="text-sm text-muted-foreground">This policy is read-only for your role. A super admin can approve a version or replace an approved policy.</p> : <>
      {category && <p className="text-sm text-muted-foreground">A manager or super admin prepares a draft. A super admin reviews the options and change reason, then approves a new version. Its effective time controls when it applies.</p>}
      {category && metadata.status !== "draft" && <PolicySwitch label="Effective immediately" checked={immediate} onChange={setImmediate} disabled={disabled} />}
      <HybridPolicyFields hideDate={category && (metadata.status === "draft" || immediate)} value={metadata} onChange={setMetadata} canApprove={settings.canApprove} disabled={disabled} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {blocker && <p role="status" className="text-sm text-muted-foreground">{blocker}</p>}
      {stale && <p className="text-sm text-muted-foreground">A newer version was saved. Select Reload saved version to start again from it.</p>}
      <div className="sticky bottom-0 z-10 flex flex-wrap gap-2 border-t bg-card py-3">
        <Button type="button" onClick={() => { setError(""); mutation.mutate(); }} disabled={disabled || stale || Boolean(blocker)}>
          {mutation.isPending ? "Saving…" : "Save policy version"}
        </Button>
        <Button type="button" variant="outline" onClick={() => onSaved(selected)} disabled={mutation.isPending}>Reload saved version</Button>
      </div>
    </>}
  </div>;
}

export function AdminHybridPolicy({ kind, settings, slabs = [], initialSelection, onDirtyChange }: {
  kind: GlobalKind;
  settings: HybridDeliverySettings;
  slabs?: DeliverySetting[];
  initialSelection?: string;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const id = useId();
  const config = details[kind];
  const keys = Array.from(new Set([
    ...(kind === "businessType" ? ["home", "restaurant"] : []),
    ...settings.policies.filter((policy) => policy.kind === kind).map((policy) => policy.key),
  ]));
  const [selected, setSelected] = useState(initialSelection ?? (config.keyLabel ? keys[0] ?? newKey : "default"));
  const [revision, setRevision] = useState(0);
  const [editorDirty, setEditorDirty] = useState(false);
  useEffect(() => {
    onDirtyChange?.(editorDirty);
    return () => onDirtyChange?.(false);
  }, [editorDirty, onDirtyChange]);
  const current = settings.policies.find((policy) => policy.kind === kind && policy.key === selected);
  async function reload(key: string) {
    await queryClient.invalidateQueries({ queryKey: hybridDeliveryQueryKey });
    setSelected(key);
    setRevision((value) => value + 1);
  }

  return <Card>
    <CardHeader>
      <CardTitle>{config.title}</CardTitle>
      <CardDescription>{config.description}</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      {config.keyLabel && (keys.length > 0 || settings.canWrite) && <div className="max-w-sm space-y-1">
        <Label htmlFor={id}>{config.keyLabel}</Label>
        <Select value={selected} onValueChange={key => { if (!editorDirty || window.confirm("Discard unsaved policy changes?")) setSelected(key); }}>
          <SelectTrigger id={id}><SelectValue /></SelectTrigger>
          <SelectContent>
            {keys.map((key) => <SelectItem key={key} value={key}>{key === "home" ? "Home Chef" : key === "restaurant" ? "Restaurant" : key}</SelectItem>)}
            {settings.canWrite && <SelectItem value={newKey}>New {config.keyLabel.toLowerCase()}</SelectItem>}
          </SelectContent>
        </Select>
      </div>}
      {current || settings.canWrite || kind === "businessType" ? <PolicyEditor key={`${selected}-${revision}`} kind={kind} selected={selected}
        current={current} settings={settings} slabs={slabs} onSaved={reload} onDirtyChange={setEditorDirty} /> : <p className="text-sm text-muted-foreground">No versions saved.</p>}
    </CardContent>
  </Card>;
}

export function AdminHybridPolicyHistory() {
  const [open, setOpen] = useState(false);
  const history = useHybridDelivery(open, true);
  return <Card>
    <CardHeader>
      <CardTitle>Delivery policy history</CardTitle>
      <CardDescription>Review version status, effective dates and approval details. These policies are for configuration review.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-3">
      <Button type="button" variant="outline" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {open ? "Hide policy history" : "Show policy history"}
      </Button>
      {open && history.isPending && <p className="text-sm text-muted-foreground">Loading policy history…</p>}
      {open && history.isError && <p role="alert" className="text-sm text-destructive">
        {hybridPolicyError(history.error, "Unable to load policy history.")}
      </p>}
      {open && history.data?.policies.length === 0 && <p className="text-sm text-muted-foreground">No versions saved.</p>}
      {open && history.data?.policies.map((policy) => <details key={`${policy.id}:${policy.version}`} className="rounded-md border p-3">
        <summary className="cursor-pointer break-words text-sm font-medium">
          {policy.kind === "vendor" ? "Vendor policy" : details[policy.kind].title} · {policy.key} · v{policy.version} · {policy.status}
        </summary>
        <div className="mt-2 space-y-1 text-sm">
          <p className="break-words">{policy.reason}</p>
          <p>Saved {new Date(policy.createdAt).toLocaleString()} by {policy.updatedBy}</p>
          {policy.effectiveAt && <p>Effective {new Date(policy.effectiveAt).toLocaleString()}</p>}
          {policy.approvedBy && <p>Approved by {policy.approvedBy}</p>}
          <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-2 text-xs">{JSON.stringify(policy.config, null, 2)}</pre>
        </div>
      </details>)}
    </CardContent>
  </Card>;
}
