import { z } from "zod";

export const hybridDeliveryModes = ["platform_only", "hotel_only", "hybrid"] as const;
const mode = z.enum(hybridDeliveryModes);
const key = z.string().trim().min(1).max(150).regex(/^[A-Za-z0-9._-]+$/);
const businessTypeKey = z.string().trim().min(1).max(80).regex(/^[a-z][a-z0-9_-]*$/);
const reference = z.string().trim().min(1).max(200);
const paise = z.number().int().nonnegative().safe();
const positivePaise = paise.positive();

const revision = {
  expectedVersion: z.number().int().nonnegative().safe(),
  status: z.enum(["draft", "approved", "disabled"]),
  effectiveAt: z.string().datetime({ offset: true }).nullable(),
  reason: z.string().trim().min(1).max(500),
};

const businessType = z.object({
  kind: z.literal("businessType"),
  key: businessTypeKey,
  ...revision,
  config: z.object({
    allowedModes: z.array(mode).min(1).max(3),
    selfDeliveryEligible: z.boolean(),
    platformRiderEligible: z.boolean(),
  }).strict(),
}).strict();
const customerPricing = z.object({
  kind: z.literal("customerPricing"),
  key: z.literal("default"),
  ...revision,
  config: z.object({ removeOrdinarySubtotalWaiver: z.boolean(), rateScope: z.enum(["pincode_first", "global"]).optional() }).strict(),
}).strict();
const hotelPayout = z.object({
  kind: z.literal("hotelPayout"),
  agreementVerified: z.literal(true).optional(),
  key,
  ...revision,
  config: z.object({
    agreementRef: reference.or(z.literal("")),
    belowMinimumPaise: paise,
    maxPayoutPaise: paise,
    slabOverrides: z.array(z.object({
      deliverySettingId: key,
      amountPaise: paise,
    }).strict()).max(100),
  }).strict(),
}).strict();
const riderFunding = z.object({
  kind: z.literal("riderFunding"),
  agreementVerified: z.literal(true).optional(),
  key: z.literal("default"),
  ...revision,
  config: z.object({
    sponsor: z.enum(["platform", "hotel", "third_party"]),
    fundingAgreementRef: reference.or(z.literal("")),
    maxShortfallPaise: paise,
  }).strict(),
}).strict();
const vendor = z.object({
  kind: z.literal("vendor"),
  key: z.string().min(1).max(150),
  ...revision,
  config: z.object({
    mode,
    selfDeliveryEnabled: z.boolean(),
    minimumOrderPaise: positivePaise.nullable(),
    allowPaidBelowMinimum: z.boolean(),
    confirmationTimeoutMinutes: z.number().int().positive().safe().nullable(),
    selfDeliveryRadiusKm: z.number().finite().positive().nullable(),
    platformFallbackAllowed: z.boolean(),
    fallbackPayoutCeilingPaise: positivePaise.nullable(),
    hotelPayoutPolicyKey: key.nullable(),
  }).strict(),
}).strict();

export const globalHybridPolicyCommand = z.discriminatedUnion("kind", [businessType, customerPricing, hotelPayout, riderFunding]);
export const hybridPolicyCommand = z.discriminatedUnion("kind", [businessType, customerPricing, hotelPayout, riderFunding, vendor]);
export const vendorHybridPolicyCommand = vendor.omit({ kind: true, key: true }).strict();

export type HybridPolicyCommand = z.infer<typeof hybridPolicyCommand>;
type BusinessPolicy = z.infer<typeof businessType>;
type VendorConfig = z.infer<typeof vendor>["config"];

type Dependency = { id: string; version: number };
export type HybridPolicyReferences = {
  businessType?: Dependency;
  hotelPayout?: Dependency;
  riderFunding?: Dependency;
};

type PublishedPolicy<T extends HybridPolicyCommand = HybridPolicyCommand> =
  T extends HybridPolicyCommand ? Omit<T, "expectedVersion" | "agreementVerified"> & {
    id: string;
    version: number;
    updatedBy: string;
    approvedBy: string | null;
    createdAt: string;
    references?: HybridPolicyReferences;
  } : never;

export type HybridPolicy = PublishedPolicy;
export type HybridPolicyStatus = HybridPolicyCommand["status"];
export type HybridPolicyKind = HybridPolicyCommand["kind"];

export class HybridPolicyError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export function invalidHybridPolicy(message: string): never {
  throw new HybridPolicyError(400, "INVALID_HYBRID_POLICY", message);
}

export function validateRevisionAccess(
  actorRole: string,
  command: Pick<HybridPolicyCommand, "status" | "effectiveAt" | "expectedVersion">,
  previous: Pick<HybridPolicy, "version" | "status"> | undefined,
) {
  if (actorRole !== "manager" && actorRole !== "super_admin") {
    throw new HybridPolicyError(403, "HYBRID_POLICY_FORBIDDEN", "This role cannot write delivery policies.");
  }
  if (actorRole !== "super_admin" && (command.status !== "draft" || previous?.status === "approved")) {
    throw new HybridPolicyError(403, "HYBRID_POLICY_APPROVAL_REQUIRED", "A super admin must approve, disable or replace an approved policy.");
  }
  if ((previous?.version ?? 0) !== command.expectedVersion) {
    throw new HybridPolicyError(409, "HYBRID_POLICY_VERSION_CONFLICT", "This policy changed. Reload the delivery settings and try again.");
  }
  if (command.status === "approved" && !command.effectiveAt) {
    invalidHybridPolicy("An approved policy requires an effective date.");
  }
  if (command.status === "disabled" && !previous) {
    invalidHybridPolicy("Only an existing policy can be disabled.");
  }
}

export function validateBusinessPolicy(command: Pick<BusinessPolicy, "key" | "config">) {
  const { allowedModes, selfDeliveryEligible, platformRiderEligible } = command.config;
  const uniqueModes = new Set(allowedModes);
  if (uniqueModes.size !== allowedModes.length) invalidHybridPolicy("Select each allowed mode once.");
  if (command.key === "home" && (
    selfDeliveryEligible || !platformRiderEligible || uniqueModes.size !== 1 || !uniqueModes.has("platform_only")
  )) invalidHybridPolicy("Home Chefs must remain Platform Only.");
  if (command.key !== "restaurant" && selfDeliveryEligible) {
    invalidHybridPolicy("Only the Restaurant business type supports managed self-delivery.");
  }
  if (allowedModes.some((value) => value !== "platform_only") !== selfDeliveryEligible) {
    invalidHybridPolicy("Select hotel-only or hybrid mode exactly when self-delivery is eligible.");
  }
  if (allowedModes.some((value) => value !== "hotel_only") !== platformRiderEligible) {
    invalidHybridPolicy("Select platform-only or hybrid mode exactly when platform riders are eligible.");
  }
}

export function validateHotelPayout(config: z.infer<typeof hotelPayout>["config"]) {
  const { belowMinimumPaise, maxPayoutPaise, slabOverrides } = config;
  if (belowMinimumPaise > maxPayoutPaise || slabOverrides.some(({ amountPaise }) => amountPaise > maxPayoutPaise)) {
    invalidHybridPolicy("Hotel delivery compensation must stay within the agreed payout limit.");
  }
  if (new Set(slabOverrides.map(({ deliverySettingId }) => deliverySettingId)).size !== slabOverrides.length) {
    invalidHybridPolicy("Select each existing customer slab at most once.");
  }
}

export function allowsVendorDelivery(
  chefType: string | null,
  config: VendorConfig,
  business: Pick<BusinessPolicy, "config"> | undefined,
): boolean {
  if (chefType === "home") return config.mode === "platform_only";
  if (config.mode === "platform_only") return business?.config.allowedModes.includes(config.mode) ?? true;
  return !!business?.config.allowedModes.includes(config.mode)
    && business.config.selfDeliveryEligible
    && (!config.platformFallbackAllowed || business.config.platformRiderEligible);
}

export function validateVendorPolicy(
  chef: { chefType: string | null; maxDeliveryDistanceKm: number },
  config: VendorConfig,
  business: Pick<BusinessPolicy, "config"> | undefined,
) {
  if (!allowsVendorDelivery(chef.chefType, config, business)) {
    invalidHybridPolicy("This vendor business type does not allow the selected delivery mode.");
  }
  if (config.mode === "platform_only") {
    if (config.selfDeliveryEnabled || config.minimumOrderPaise !== null || config.allowPaidBelowMinimum ||
        config.confirmationTimeoutMinutes !== null || config.selfDeliveryRadiusKm !== null ||
        config.platformFallbackAllowed || config.fallbackPayoutCeilingPaise !== null || config.hotelPayoutPolicyKey !== null) {
      invalidHybridPolicy("Platform Only cannot carry hotel settings or a hotel fallback.");
    }
    return;
  }
  if (!config.selfDeliveryEnabled || config.minimumOrderPaise === null ||
      config.confirmationTimeoutMinutes === null || config.selfDeliveryRadiusKm === null) {
    invalidHybridPolicy("Hotel delivery requires explicit enablement, an agreed minimum, a confirmation timeout and a radius.");
  }
  if (config.selfDeliveryRadiusKm > chef.maxDeliveryDistanceKm) {
    invalidHybridPolicy("The self-delivery radius cannot exceed the vendor's existing delivery area.");
  }
  if (config.platformFallbackAllowed && config.mode !== "hybrid") {
    invalidHybridPolicy("Platform rider fallback is only available in Hybrid mode.");
  }
  if (config.platformFallbackAllowed !== (config.fallbackPayoutCeilingPaise !== null)) {
    invalidHybridPolicy("Provide an approved rider payout ceiling only when fallback is allowed.");
  }
  if (config.allowPaidBelowMinimum !== (config.hotelPayoutPolicyKey !== null)) {
    invalidHybridPolicy("Paid below-minimum delivery requires an independent hotel payout policy.");
  }
}

export function onOrBefore(value: string | null, at: Date) {
  return value !== null && Date.parse(value) <= at.getTime();
}

export function policyEffective(revision: HybridPolicy, at: Date) {
  if (!onOrBefore(revision.createdAt, at)) return false;
  if (revision.status === "approved") {
    return !!revision.approvedBy && onOrBefore(revision.effectiveAt, at);
  }
  return revision.status === "disabled" && onOrBefore(revision.effectiveAt ?? revision.createdAt, at);
}

export function effectiveHybridPolicy<K extends HybridPolicy["kind"]>(
  policies: HybridPolicy[], kind: K, key: string, at: Date,
) {
  let selected: HybridPolicy | undefined;
  for (const row of policies) {
    if (row.kind !== kind || row.key !== key || !policyEffective(row, at)) continue;
    if (!selected || row.version > selected.version) selected = row;
  }
  return selected?.status === "approved" && matchesPolicy(selected, kind, key) ? selected : undefined;
}

export function matchesPolicy<K extends HybridPolicy["kind"]>(
  policy: HybridPolicy, kind: K, key: string,
): policy is Extract<HybridPolicy, { kind: K }> {
  return policy.kind === kind && policy.key === key;
}

