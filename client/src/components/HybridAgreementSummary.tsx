import type { HybridTerms } from "../../../server/hybridDeliveryConsent";

type Revision = { version: number; status: string; effectiveAt: string | null };
export type HybridAgreementView = {
  classification: string | null;
  configuredMode: string;
  effectiveMode: string;
  runtime: boolean;
  pricingVersion: number;
  configurationEnabled: boolean;
  terms: HybridTerms | null;
  agreement: { id: string; version: number; digest: string; effectiveAt: string; acceptedAt: string | null; settlementTerms: string } | null;
  readiness: string;
  available: boolean;
  availabilityEventId: string | null;
  blockers: string[];
};
export type AdminHybridAgreementView = HybridAgreementView & {
  policyDigest: string | null;
  canReview: boolean;
  readinessEventId: string | null;
  effectivePolicy: Revision | null;
  latestDraft: Revision | null;
  futureApproved: Revision | null;
};

const labels: Record<string, string> = {
  platform_only_classification: "This business type uses RotiHai delivery.",
  agreement_schema_missing: "Delivery agreement setup is incomplete.",
  effective_hotel_policy_missing: "No supported, effective Hotel policy with valid dependencies.",
  kitchen_inactive: "The kitchen account is inactive.",
  onboarding_not_approved: "Complete or restore required onboarding approval.",
  partner_account_missing: "Link the kitchen’s Partner account.",
  service_coverage_missing: "Configure the delivery radius and service pincodes.",
  delivery_rates_missing: "Configure positive customer rates and eligible Rider rates for the coverage area.",
  agreement_revision_changed: "Publish and accept terms for the revised policy.",
  agreement_missing: "Admin must publish the current agreement.",
  acceptance_missing: "Partner must read and accept the current agreement.",
  readiness_pending: "Admin must review and approve delivery readiness.",
  readiness_revoked: "Admin revoked self-delivery readiness.",
  self_delivery_paused: "Self-delivery is paused. Resume when ready.",
};
const modes: Record<string, string> = {
  platform_only: "Platform Only", hotel_only: "Hotel Self-Delivery", hybrid: "Hybrid", unavailable: "Unavailable",
};
const money = (paise: number) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 2,
}).format(paise / 100);
export const deliveryDate = (value: string) => new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

export function HybridAgreementSummary({ view }: { view: HybridAgreementView }) {
  const { agreement, terms } = view;
  const rows = [
    ["Effective delivery", modes[view.effectiveMode] ?? view.effectiveMode],
    ["Configured mode", modes[view.configuredMode] ?? view.configuredMode],
    ["Agreement", agreement ? `Version ${agreement.version} · ${agreement.acceptedAt ? "Accepted " + deliveryDate(agreement.acceptedAt) : "Acceptance needed"}` : "Awaiting publication"],
    ["Readiness", view.readiness === "approved" ? "Approved" : view.readiness === "revoked" ? "Revoked" : "Awaiting review"],
    ["Self-delivery availability", view.available ? "Available" : "Paused"],
    ...(terms ? [
      ["Agreed food minimum", terms.minimumPaise === null ? "Unavailable" : money(terms.minimumPaise)],
      ["Below minimum", terms.payout ? money(terms.payout.belowMinimumPaise) + " per verified delivery" : "Paid self-delivery unavailable"],
      ["At or above minimum", money(terms.aboveMinimumPaise) + " extra for self-delivery"],
      ["RotiHai Rider fallback", terms.fallback
        ? "Eligible when covered, funded and a Rider accepts" + (terms.fallback.ceilingPaise ? " · Rider ceiling " + money(terms.fallback.ceilingPaise) : "")
        : "Unavailable under these terms"],
    ] : []),
  ];
  return <>
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {rows.map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>)}
    </dl>
    {terms?.fallback && <p className="text-sm">Rider shortfall funding · {terms.fallback.sponsor.replaceAll("_", " ")} · up to {money(terms.fallback.maxShortfallPaise)}</p>}
    {!!terms?.payout?.slabOverrides.length && <div className="text-sm">
      <h4 className="font-medium">Below-minimum delivery slab exceptions</h4>
      <ul className="list-disc ps-5">
        {terms.payout.slabOverrides.map(slab => <li key={slab.deliverySettingId}>{slab.deliverySettingId} · {money(slab.amountPaise)}</li>)}
      </ul>
    </div>}
    {agreement && <div className="space-y-2 rounded-md border bg-muted/30 p-3 text-sm">
      <h4 className="font-medium">Settlement terms</h4>
      <p className="whitespace-pre-wrap break-words">{agreement.settlementTerms}</p>
      <p className="text-muted-foreground">Effective {deliveryDate(agreement.effectiveAt)} IST. Customer delivery charges are separate.</p>
    </div>}
    {!!view.blockers.length && <div className="text-sm">
      <h4 className="font-medium">Next actions and current blockers</h4>
      <ul className="list-disc ps-5">{view.blockers.map(code => <li key={code}>{labels[code] ?? code}</li>)}</ul>
    </div>}
  </>;
}
