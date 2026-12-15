import { hybridForNewOrders } from "./businessSwitchState";
import { pilotRuntime } from "./hostedQaPolicy";
import { effectiveHybridPolicy, matchesPolicy, onOrBefore, policyEffective } from "@shared/hybridDeliveryPolicy";
import { and, eq, or, sql } from "drizzle-orm";
import type { db } from "@shared/db";
import { chefs, hybridDeliveryPolicyRevisions, type DeliveryPartnerPayout } from "@shared/schema";
import { ordinaryDeliveryPricingVersion } from "@shared/deliveryUtils";
import {
  allowsVendorDelivery,
  HybridPolicyError,
  hybridPolicyCommand,
  validateBusinessPolicy,
  validateHotelPayout,
  validateVendorPolicy,
  type HybridPolicy,
} from "@shared/hybridDeliveryPolicy";
import type { HybridExecutionSnapshot } from "@shared/hybridDeliveryExecution";
import { hotelMinimumEligibility } from "./billing";
import { buildHybridTerms, currentHybridAgreement, hybridAgreementSchemaReady, hybridPartnerStatus, hybridTermsDigest } from "./hybridDeliveryConsent";
import { storage } from "./storage";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Revision = typeof hybridDeliveryPolicyRevisions.$inferSelect;
type ChefCoverage = { id: string; chefType: string | null; maxDeliveryDistanceKm: number; servicePincodes?: string[] | null };
type QuoteItem = { id: string; variantId?: string | null; quantity: number };
type HotelLine = {
  productId: string;
  variantId: string | null;
  quantity: number;
  source: "product" | "variant";
  agreedUnitPricePaise: number | null;
  agreedLinePricePaise: number | null;
};
type StoredQuote = {
  bill: { deliveryFeePaise: number; payablePaise: number };
  delivery?: { pricingVersion?: number; rate?: { id: string; price: number } };
  input: { chefId: string; pincode: string };
  items: QuoteItem[];
  distance: { rawDistanceKm: number; billingDistanceKm: number; multiplier: number };
  privatePricing?: {
    schemaVersion: number;
    businessType: string | null;
    hotelSubtotalPaise: number | null;
    lines: HotelLine[];
  };
};

export function hotelSelfDeliveryCompensation({ subtotalPaise, minimumPaise, paidBelowMinimum, payout,
  customerRateId, customerFeePaise }: {
  subtotalPaise: number | null; minimumPaise: number; paidBelowMinimum: boolean;
  payout: Extract<HybridPolicy, { kind: "hotelPayout" }>["config"] | undefined;
  customerRateId: string; customerFeePaise: number;
}) {
  const minimum = hotelMinimumEligibility(subtotalPaise, minimumPaise);
  if (minimum === "met") return 0;
  if (minimum !== "below_minimum" || !paidBelowMinimum || !payout) return null;
  const amount = payout.slabOverrides.find(option => option.deliverySettingId === customerRateId)?.amountPaise ?? payout.belowMinimumPaise;
  // A Rider funding agreement does not authorize a Hotel subsidy.
  return amount <= customerFeePaise ? amount : null;
}

export class HybridRuntimeError extends Error {
  constructor(readonly code: string, message: string, readonly status = 503) {
    super(message);
  }
}

export function hybridRuntimeRequested() {
  return hybridForNewOrders(process.env.ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED === "true");
}

function unavailable() {
  return new HybridRuntimeError("HYBRID_PREREQUISITES_UNAVAILABLE", "Delivery configuration is temporarily unavailable. Please try again.");
}

function unavailableRoute() {
  return new HybridRuntimeError("HYBRID_ROUTE_UNAVAILABLE", "No approved delivery route is available for this order. Please try another option.");
}

async function assertHybridRuntimeReady(tx: Transaction) {
  if (process.env.ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED !== "true" ||
      !pilotRuntime()) throw unavailable();
  const { rows } = await tx.execute(sql`
    SELECT
      to_regclass('public.checkout_quotes') IS NOT NULL
      AND to_regclass('public.hybrid_delivery_policy_revisions') IS NOT NULL
      AND to_regclass('public.hybrid_delivery_executions') IS NOT NULL
      AND to_regclass('public.hybrid_delivery_events') IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.orders')
          AND tgname = 'protect_order_bill_trigger' AND tgenabled IN ('O', 'A')
      )
      AND EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.hybrid_delivery_policy_revisions')
          AND tgname = 'hybrid_policy_revisions_append_only' AND tgenabled IN ('O', 'A')
      )
      AND (
        SELECT count(*) FROM pg_trigger
        WHERE tgenabled IN ('O', 'A') AND (
          (tgrelid = to_regclass('public.orders') AND tgname IN ('hybrid_delivery_order_guard','hybrid_delivery_enrollment_guard'))
          OR (tgrelid = to_regclass('public.hybrid_delivery_executions') AND tgname = 'hybrid_delivery_execution_immutable')
          OR (tgrelid = to_regclass('public.hybrid_delivery_events') AND tgname = 'hybrid_delivery_event_immutable')
          OR (tgrelid = to_regclass('public.payout_transactions') AND tgname = 'hybrid_delivery_legacy_payout_guard')
        )
      ) = 5
      AND EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = to_regclass('public.delivery_personnel')
          AND attname = 'hybrid_service_pincodes' AND atttypid = 'text[]'::regtype AND NOT attisdropped
      )
      AND EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = to_regclass('public.hybrid_delivery_executions') AND contype = 'p'
      )
      AND EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = to_regclass('public.hybrid_delivery_events') AND contype = 'u'
          AND conname = 'hybrid_delivery_event_operation_uq'
      )
      AND EXISTS (
        SELECT 1 FROM pg_index
        WHERE indrelid = to_regclass('public.hybrid_delivery_events')
          AND indexrelid = to_regclass('public.hybrid_delivery_financial_reference_uq')
          AND indisunique AND indisvalid AND indpred IS NOT NULL
      ) AS ready
  `);
  if (rows[0]?.ready !== true) throw unavailable();
}

export { effectiveHybridPolicy } from "@shared/hybridDeliveryPolicy";
function pinnedDependency<K extends "businessType" | "hotelPayout" | "riderFunding">(
  history: HybridPolicy[], vendor: Extract<HybridPolicy, {kind: "vendor"}>, kind: K, key: string, at: Date,
) {
  const pin = vendor.references?.[kind];
  if (!pin || !vendor.effectiveAt) return;
  const pinned = history.find(row => row.id === pin.id && row.version === pin.version &&
    row.kind === kind && row.key === key);
  if ((pinned?.kind === "hotelPayout" && !pinned.config.agreementRef?.trim()) ||
      (pinned?.kind === "riderFunding" && !pinned.config.fundingAgreementRef?.trim())) return;
  if (!pinned || pinned.status !== "approved" || !policyEffective(pinned, at) ||
      !onOrBefore(pinned.effectiveAt, new Date(vendor.effectiveAt)) || !matchesPolicy(pinned, kind, key)) return;
  const revoked = history.some(row => row.kind === kind && row.key === key && row.version > pin.version
    && row.status === "disabled" && policyEffective(row, at));
  return revoked ? undefined : pinned;
}

export async function effectiveCustomerPricingPolicy(connection: Pick<typeof db, "select">, at = new Date()) {
  const policy = hybridDeliveryPolicyRevisions;
  const rows = await connection.select().from(policy).where(and(eq(policy.kind, "customerPricing"), eq(policy.key, "default")));
  return effectiveHybridPolicy(rows.map(fromRevision), "customerPricing", "default", at);
}

function fromRevision(revision: Revision): HybridPolicy {
  const config = hybridPolicyCommand.safeParse({
    kind: revision.kind, key: revision.key, expectedVersion: revision.version - 1,
    status: revision.status, effectiveAt: revision.effectiveAt?.toISOString() ?? null,
    reason: revision.reason, config: revision.config,
  });
  if (!config.success) throw unavailable();
  const { expectedVersion: _expectedVersion, ...policy } = config.data;
  return {
    ...policy,
    id: revision.policyId,
    version: revision.version,
    updatedBy: revision.updatedBy,
    approvedBy: revision.approvedBy,
    createdAt: revision.createdAt.toISOString(),
    ...(revision.references ? { references: revision.references } : {}),
  } as HybridPolicy;
}

function verifiedHotelSubtotal(quote: StoredQuote): number | null {
  const basis = quote.privatePricing;
  if (basis?.schemaVersion !== 1 || basis.businessType !== "restaurant" ||
      basis.hotelSubtotalPaise == null || !basis.lines.length || basis.lines.length !== quote.items.length) return null;
  let total = 0;
  for (const [index, line] of basis.lines.entries()) {
    const item = quote.items[index];
    const unitPaise = line.agreedUnitPricePaise;
    if (line.productId !== item.id || line.variantId !== (item.variantId ?? null) ||
        line.source !== (item.variantId ? "variant" : "product") ||
        !Number.isSafeInteger(item.quantity) || item.quantity < 1 || line.quantity !== item.quantity ||
        unitPaise === null || !Number.isSafeInteger(unitPaise) || unitPaise <= 0 ||
        line.agreedLinePricePaise !== unitPaise * item.quantity || !Number.isSafeInteger(line.agreedLinePricePaise)) return null;
    total += line.agreedLinePricePaise;
  }
  return Number.isSafeInteger(total) && total === basis.hotelSubtotalPaise ? total : null;
}

function validatePolicyConfig(validate: () => void) {
  try {
    validate();
    return true;
  } catch (error) {
    if (error instanceof HybridPolicyError) return false;
    throw error;
  }
}

export function resolveHybridExecutionSnapshot({
  chef, policies, quote, quoteId, riderRate, at,
}: {
  chef: ChefCoverage;
  policies: HybridPolicy[];
  quote: StoredQuote;
  quoteId: string;
  riderRate?: DeliveryPartnerPayout;
  at: Date;
}): HybridExecutionSnapshot | undefined {
  if (chef.chefType !== "restaurant") return;
  const business = effectiveHybridPolicy(policies, "businessType", chef.chefType, at);
  const vendor = effectiveHybridPolicy(policies, "vendor", chef.id, at);
  if (!business || !vendor || vendor.config.mode === "platform_only") return;
  if (!validatePolicyConfig(() => validateBusinessPolicy(business))) throw unavailableRoute();
  if (!allowsVendorDelivery(chef.chefType, vendor.config, business)) {
    if (business.config.platformRiderEligible && business.config.allowedModes.includes("platform_only")) return;
    throw unavailableRoute();
  }

  const pinnedBusiness = pinnedDependency(policies, vendor, "businessType", chef.chefType, at);
  if (!pinnedBusiness || !validatePolicyConfig(() => {
    validateBusinessPolicy(pinnedBusiness);
    validateVendorPolicy(chef, vendor.config, pinnedBusiness);
  })) throw unavailableRoute();
  const { mode, minimumOrderPaise, confirmationTimeoutMinutes, selfDeliveryRadiusKm, allowPaidBelowMinimum,
    hotelPayoutPolicyKey, platformFallbackAllowed, fallbackPayoutCeilingPaise } = vendor.config;
  const customerRate = quote.delivery?.rate;
  const customerFeePaise = quote.bill.deliveryFeePaise;
  const customerPayablePaise = quote.bill.payablePaise;
  const { rawDistanceKm, billingDistanceKm } = quote.distance;
  const pincode = quote.input.pincode;
  if (quote.delivery?.pricingVersion !== 2 || !customerRate?.id || !Number.isSafeInteger(customerFeePaise) ||
      customerFeePaise <= 0 || Math.round(customerRate.price * 100) !== customerFeePaise ||
      !Number.isSafeInteger(customerPayablePaise) || customerPayablePaise < 0 || !/^\d{6}$/.test(pincode) ||
      quote.input.chefId !== chef.id || !quoteId || !Number.isFinite(rawDistanceKm) || rawDistanceKm < 0 ||
      !Number.isFinite(billingDistanceKm) || billingDistanceKm < 0 ||
      !Number.isFinite(chef.maxDeliveryDistanceKm) || chef.maxDeliveryDistanceKm <= 0 ||
      minimumOrderPaise === null || confirmationTimeoutMinutes === null || selfDeliveryRadiusKm === null) throw unavailable();

  const inPincode = !chef.servicePincodes?.length || chef.servicePincodes.includes(pincode);
  // Public serviceability uses physical distance. The separate self-delivery radius is physical too.
  const inVendorCoverage = inPincode && rawDistanceKm <= chef.maxDeliveryDistanceKm;
  const hotelSubtotalPaise = verifiedHotelSubtotal(quote);
  const minimum = hotelMinimumEligibility(hotelSubtotalPaise, minimumOrderPaise);
  const payout = hotelPayoutPolicyKey ? pinnedDependency(policies, vendor, "hotelPayout", hotelPayoutPolicyKey, at) : undefined;
  const payoutConfigured = payout && validatePolicyConfig(() => validateHotelPayout(payout.config));
  const hotelCompensationPaise = inVendorCoverage && rawDistanceKm <= selfDeliveryRadiusKm
    ? hotelSelfDeliveryCompensation({ subtotalPaise: hotelSubtotalPaise, minimumPaise: minimumOrderPaise,
      paidBelowMinimum: allowPaidBelowMinimum, payout: payoutConfigured ? payout?.config : undefined,
      customerRateId: customerRate.id, customerFeePaise }) : null;

  const funding = platformFallbackAllowed ? pinnedDependency(policies, vendor, "riderFunding", "default", at) : undefined;
  const riderPayoutPaise = riderRate ? riderRate.payoutAmount * 100 : NaN;
  const shortfall = Math.max(0, riderPayoutPaise - customerFeePaise);
  const platformFallback = inVendorCoverage && mode === "hybrid" && platformFallbackAllowed && funding &&
    fallbackPayoutCeilingPaise !== null && Number.isSafeInteger(riderPayoutPaise) && riderPayoutPaise > 0 &&
    riderPayoutPaise <= fallbackPayoutCeilingPaise && shortfall <= funding.config.maxShortfallPaise
    ? { riderPayoutPaise, sponsor: funding.config.sponsor, maxShortfallPaise: funding.config.maxShortfallPaise,
      payoutCeilingPaise: fallbackPayoutCeilingPaise }
    : null;
  if (hotelCompensationPaise === null && platformFallback === null) throw unavailableRoute();

  return {
    version: 1, chefId: chef.id, quoteId, customerFeePaise, customerPayablePaise,
    hotelSubtotalPaise, hotelMinimumPaise: minimumOrderPaise, hotelCompensationPaise, confirmationTimeoutMinutes,
    mode, pincode, platformFallback,
    agreements: {
      vendor, businessType: pinnedBusiness,
      governingBusinessType: { id: business.id, version: business.version },
      hotelPayout: payoutConfigured ? payout : null, riderFunding: funding ?? null,
      coverage: { rawDistanceKm, maxDeliveryDistanceKm: chef.maxDeliveryDistanceKm, selfDeliveryRadiusKm },
    },
    hotelBasis: quote.privatePricing ?? null,
    customerRate: { ...customerRate, pricingVersion: 2, ...quote.distance },
    riderRate: platformFallback && riderRate ? {
      id: riderRate.id, minDistance: riderRate.minDistance, maxDistance: riderRate.maxDistance, pincode: riderRate.pincode,
      payoutPaise: riderPayoutPaise, updatedAt: riderRate.updatedAt,
    } : null,
  };
}

const vendorColumns = {
  id: chefs.id, chefType: chefs.chefType, maxDeliveryDistanceKm: chefs.maxDeliveryDistanceKm,
  servicePincodes: chefs.servicePincodes, isActive: chefs.isActive,
};

export async function loadEffectiveHybridVendor(tx: Transaction, chefId: string, lock: "share" | "update" = "share") {
  const [chef] = await tx.select(vendorColumns).from(chefs).where(eq(chefs.id, chefId)).for(lock);
  if (!chef) return;
  const at = new Date();
  const policy = hybridDeliveryPolicyRevisions;
  const initial = (await tx.select().from(policy).where(or(
    and(eq(policy.kind, "vendor"), eq(policy.key, chef.id)),
    and(eq(policy.kind, "businessType"), eq(policy.key, chef.chefType ?? "")),
  ))).map(fromRevision);
  const vendor = effectiveHybridPolicy(initial, "vendor", chef.id, at);
  const business = effectiveHybridPolicy(initial, "businessType", chef.chefType ?? "", at);
  const history = initial.filter(policy => policy.kind === "vendor").sort((a, b) => b.version - a.version);
  const payoutKey = vendor?.config.hotelPayoutPolicyKey;
  const fallback = vendor?.config.mode === "hybrid" && vendor.config.platformFallbackAllowed;
  const dependencyRows = payoutKey || fallback ? await tx.select().from(policy).where(or(
    payoutKey ? and(eq(policy.kind, "hotelPayout"), eq(policy.key, payoutKey)) : undefined,
    fallback ? and(eq(policy.kind, "riderFunding"), eq(policy.key, "default")) : undefined,
  )) : [];
  const policies = [...initial, ...dependencyRows.map(fromRevision)];
  if (!vendor || vendor.config.mode === "platform_only" || !business || chef.chefType !== "restaurant" ||
    !allowsVendorDelivery(chef.chefType, vendor.config, business)) {
    return { chef, at, business, vendor, history, policies, terms: undefined };
  }
  const pinnedBusiness = pinnedDependency(policies, vendor, "businessType", chef.chefType, at);
  const payout = payoutKey ? pinnedDependency(policies, vendor, "hotelPayout", payoutKey, at) : undefined;
  const funding = fallback ? pinnedDependency(policies, vendor, "riderFunding", "default", at) : undefined;
  const dependenciesValid = Boolean(pinnedBusiness && (!payoutKey || payout) && (!fallback || funding) &&
    validatePolicyConfig(() => {
      validateBusinessPolicy(business);
      validateBusinessPolicy(pinnedBusiness!);
      validateVendorPolicy(chef, vendor.config, pinnedBusiness!);
      if (payout) validateHotelPayout(payout.config);
    }));
  const terms = pinnedBusiness && dependenciesValid ? buildHybridTerms(vendor, pinnedBusiness, payout, funding) : undefined;
  return { chef, at, business, vendor, history, policies, terms };
}

export async function resolveHybridForOrder(tx: Transaction, quoteId: string, quote: StoredQuote,
  onPlatformAlternative?: (reason: string) => void) {
  if (!hybridRuntimeRequested()) return;
  if (ordinaryDeliveryPricingVersion() !== 2 || quote.delivery?.pricingVersion !== 2) throw unavailable();

  const [chef] = await tx.select(vendorColumns).from(chefs).where(eq(chefs.id, quote.input.chefId));
  if (!chef || chef.chefType !== "restaurant") return;
  await assertHybridRuntimeReady(tx);
  await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtextextended('rh-admin-hybrid-delivery-v1', 0))`);
  // Take the same locks as Admin policy and Agreement updates before enrolling.
  const config = await loadEffectiveHybridVendor(tx, chef.id);
  if (!config || config.chef.chefType !== "restaurant" || !config.vendor || config.vendor.config.mode === "platform_only") return;
  const { at, policies, vendor, business, terms } = config;
  const pincode = quote.input.pincode;
  const fallback = vendor.config.mode === "hybrid" && vendor.config.platformFallbackAllowed;
  const independentPlatform = business?.config.platformRiderEligible && business.config.allowedModes.includes("platform_only") &&
    (!config.chef.servicePincodes?.length || config.chef.servicePincodes.includes(pincode)) &&
    quote.distance.rawDistanceKm <= config.chef.maxDeliveryDistanceKm;
  const riderRate = fallback || independentPlatform ? await storage.getDeliveryPartnerPayoutByPincodeAndDistance(
    pincode, quote.distance.billingDistanceKm, { connection: tx, strict: true },
  ) : undefined;
  function otherwisePlatform(code: string, message: string): undefined {
    if (config?.chef.isActive && independentPlatform && riderRate && riderRate.payoutAmount > 0) {
      onPlatformAlternative?.(code);
      return undefined;
    }
    throw new HybridRuntimeError(code, message, 409);
  }
  if (!terms) return otherwisePlatform("HYBRID_POLICY_UNAVAILABLE", "The hotel delivery policy is incomplete.");
  if (!await hybridAgreementSchemaReady(tx)) throw unavailable();
  const agreement = await currentHybridAgreement(tx, chef.id);
  if (!agreement || agreement.hybrid_policy_digest !== hybridTermsDigest(terms)) {
    return otherwisePlatform("HYBRID_AGREEMENT_REQUIRED", "The hotel has no signed agreement for the current delivery terms.");
  }
  const status = await hybridPartnerStatus(tx, chef.id, agreement);
  if (!status.identity.active || !status.identity.onboardingApproved) {
    throw new HybridRuntimeError("HYBRID_PARTNER_SUSPENDED", "The kitchen is not approved to take new orders.", 409);
  }
  if (!status.acceptanceEventId) return otherwisePlatform("HYBRID_AGREEMENT_REQUIRED", "The hotel must accept its current delivery agreement.");
  if (status.readiness !== "approved" || !status.readinessEventId) {
    return otherwisePlatform("HYBRID_READINESS_REQUIRED", "The hotel's delivery readiness is not approved.");
  }
  const snapshot = resolveHybridExecutionSnapshot({ chef: config.chef, policies, quote, quoteId, riderRate, at });
  if (!snapshot) return;
  if (!status.available && !snapshot.platformFallback) {
    return otherwisePlatform("HYBRID_SELF_DELIVERY_PAUSED", "The hotel has paused self-delivery and no approved fallback is available.");
  }
  return {
    ...snapshot,
    hotelCompensationPaise: status.available ? snapshot.hotelCompensationPaise : null,
    consent: { agreementId: agreement.id, digest: agreement.content_digest, acceptanceEventId: status.acceptanceEventId,
      readinessEventId: status.readinessEventId },
  };
}
