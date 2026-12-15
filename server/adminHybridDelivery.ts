import { businessOn } from "./businessSwitchState";
import { randomUUID } from "node:crypto";
import type { Response } from "express";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@shared/db";
import { chefs, deliverySettings, hybridDeliveryPolicyRevisions, type Chef, type DeliverySetting } from "@shared/schema";
import { calculateDistance } from "@shared/deliveryUtils";
import { validCoordinates } from "@shared/addressLocation";
import { z } from "zod";
import { effectiveHybridPolicy, effectiveCustomerPricingPolicy, hotelSelfDeliveryCompensation, loadEffectiveHybridVendor } from "./hybridDeliveryPolicyResolver";
import { BillingError, checkOrdinaryDeliveryCoverage, configuredDeliveryPincodes, globalDeliveryCutoverRequested, ordinaryDeliveryPricing, priceDeliveryAtDistance } from "./billing";
import {
  allowsVendorDelivery,
  globalHybridPolicyCommand,
  HybridPolicyError,
  hybridPolicyCommand,
  invalidHybridPolicy,
  validateBusinessPolicy,
  validateHotelPayout,
  validateRevisionAccess,
  validateVendorPolicy,
  vendorHybridPolicyCommand,
  type HybridPolicy,
  type HybridPolicyCommand,
  type HybridPolicyReferences,
} from "@shared/hybridDeliveryPolicy";
import type { AdminTokenPayload } from "./adminAuth";
import { storage } from "./storage";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Revision = typeof hybridDeliveryPolicyRevisions.$inferSelect;
type GlobalKind = Exclude<HybridPolicy["kind"], "vendor">;

export function hybridDeliveryOn() {
  return businessOn("hybrid",process.env.ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED === "true");
}

export function hasHybridPolicy(body: unknown): body is { hybridPolicy: unknown } {
  return typeof body === "object" && body !== null && Object.prototype.hasOwnProperty.call(body, "hybridPolicy");
}

function ensureEnabled() {
  if (!hybridDeliveryOn()) throw new HybridPolicyError(404, "HYBRID_POLICY_DISABLED", "Hybrid Delivery configuration is disabled.");
}

export function sendHybridPolicyError(res: Response, error: unknown) {
  if (error instanceof HybridPolicyError) return res.status(error.status).json({ message: error.message, code: error.code });
  console.error("Hybrid Delivery settings operation failed:", error);
  return res.status(503).json({ message: "Hybrid Delivery settings are unavailable.", code: "HYBRID_POLICY_UNAVAILABLE" });
}

function fromRevision(revision: Revision): HybridPolicy {
  const { policyId, createdAt, effectiveAt, references, ...rest } = revision;
  return {
    ...rest,
    id: policyId,
    effectiveAt: effectiveAt?.toISOString() ?? null,
    createdAt: createdAt.toISOString(),
    ...(references ? { references } : {}),
  } as HybridPolicy;
}

async function loadPolicies(connection: Pick<typeof db, "select"> = db) {
  const rows = await connection.select().from(hybridDeliveryPolicyRevisions).orderBy(
    asc(hybridDeliveryPolicyRevisions.kind),
    asc(hybridDeliveryPolicyRevisions.key),
    desc(hybridDeliveryPolicyRevisions.version),
  );
  return rows.map(fromRevision);
}

function latestPolicies(policies: HybridPolicy[]) {
  const keys = new Set<string>();
  return policies.filter((record) => {
    const key = JSON.stringify([record.kind, record.key]);
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
}

export async function readHybridDeliverySettings(actor: AdminTokenPayload, history: boolean) {
  if (!["viewer", "manager", "super_admin"].includes(actor.role)) {
    throw new HybridPolicyError(403, "HYBRID_POLICY_FORBIDDEN", "This role cannot view delivery policies.");
  }
  const enabled = hybridDeliveryOn();
  const canApprove = enabled && actor.role === "super_admin";
  const canWrite = canApprove || enabled && actor.role === "manager";
  if (!enabled) return { enabled, canWrite, canApprove, policies: [] };
  const policies = await loadPolicies();
  const asOf = new Date();
  const categories = latestPolicies(policies).filter(row => row.kind === "businessType");
  const effectiveCategories = categories.flatMap(row => effectiveHybridPolicy(policies, "businessType", row.key, asOf) ?? []);
  const scheduledCategories = policies.filter(row => row.kind === "businessType" && row.status !== "draft" &&
    row.effectiveAt && new Date(row.effectiveAt) > asOf && !policies.some(newer =>
      newer.kind === row.kind && newer.key === row.key && newer.version > row.version && newer.status !== "draft" &&
      (newer.effectiveAt ?? newer.createdAt) <= row.effectiveAt!));
  return { enabled, canWrite, canApprove, scheduledCategories, asOf: asOf.toISOString(), effectiveCategories, policies: history ? policies : latestPolicies(policies) };
}

function globalSlabIssues(rates: DeliverySetting[]) {
  const global = rates.filter(rate => rate.isActive && !rate.pincode?.trim()).map(rate => ({
    name: rate.name, from: Math.round(Number(rate.minDistance) * 100), to: Math.round(Number(rate.maxDistance) * 100), price: rate.price,
  })).sort((a,b) => a.from - b.from || a.to - b.to);
  if (!global.length) return ["Add at least one active global distance slab."];
  const issues: string[] = [];
  if (global[0].from !== 0) issues.push("The first active global slab must start at 0.00 km.");
  for (const [index, rate] of global.entries()) {
    if (!rate.name?.trim() || !Number.isSafeInteger(rate.from) || !Number.isSafeInteger(rate.to) ||
      rate.from < 0 || rate.to < rate.from || !Number.isSafeInteger(rate.price) || rate.price <= 0) {
      issues.push(`Check distances and the positive customer fee for ${rate.name || "the unnamed rate"}.`);
    }
    const previous = global[index - 1];
    if (previous && (rate.from < previous.to || (rate.from === previous.to &&
      (rate.from === rate.to || previous.from === previous.to)))) issues.push(`Global slabs overlap at ${rate.name}.`);
    if (previous && rate.from > previous.to + 1) issues.push(`There is a gap before ${rate.name}.`);
  }
  return issues;
}

export async function readGlobalDeliveryPricing() {
  const [pricing, rates, areas] = await Promise.all([
    ordinaryDeliveryPricing(), storage.getDeliverySettings(true), storage.getAllDeliveryAreas({ strict: true }),
  ]);
  return {
    pricing, cutoverRequested: globalDeliveryCutoverRequested(), issues: globalSlabIssues(rates), rates,
    areas: areas.map(area => {
      const pincodes = [...new Set(configuredDeliveryPincodes(area.pincodes))];
      return { id: area.id, name: area.name, isActive: area.isActive, pincodes,
        legacyOverrides: pincodes.filter(pincode => rates.some(rate => rate.isActive && rate.pincode?.trim() === pincode)) };
    }),
  };
}

const previewNumber = z.string().trim().min(1).pipe(z.coerce.number().finite());
const coverageInput = z.object({ chefId: z.string().min(1).max(150), areaId: z.string().min(1).max(150),
  pincode: z.string().regex(/^\d{6}$/), mode: z.enum(["current", "global"]),
  distance: previewNumber.pipe(z.number().min(0).max(1000)).optional(),
  latitude: previewNumber.pipe(z.number().min(-90).max(90)).optional(),
  longitude: previewNumber.pipe(z.number().min(-180).max(180)).optional(),
  subtotalPaise: z.coerce.number().int().nonnegative().safe().default(0),
}).strict().refine(input => input.distance === undefined ? validCoordinates(input.latitude,input.longitude) :
  input.latitude === undefined && input.longitude === undefined);

export async function previewDeliveryCoverage(query: unknown) {
  const parsed = coverageInput.safeParse(query);
  if (!parsed.success) throw new BillingError(400,"INVALID_ADDRESS","Choose an area, six-digit pincode and kitchen, then enter coordinates or a test distance.");
  const { chefId, areaId, pincode, mode, distance, latitude, longitude, subtotalPaise } = parsed.data;
  const current = await ordinaryDeliveryPricing();
  const pricing = mode === "current" ? current : { pricingVersion: 2 as const, rateScope: "global" as const };
  const chef = await storage.getChefById(chefId);
  try {
    if (!chef || !validCoordinates(chef.latitude,chef.longitude)) throw new BillingError(400,"KITCHEN_UNAVAILABLE","The kitchen’s pickup coordinates are unavailable.");
    const raw = distance === undefined ? calculateDistance(latitude!,longitude!,chef.latitude,chef.longitude) : distance;
    const area = await checkOrdinaryDeliveryCoverage(chef,pincode,raw,db,areaId);
    const [rates,payment] = await Promise.all([storage.getDeliverySettings(),db.query.paymentSettings.findFirst()]);
    const { delivery, billingDistanceKm } = priceDeliveryAtDistance(raw,pincode,subtotalPaise,chef.freeDeliveryThreshold??0,
      rates.map(rate=>({...rate,minOrderAmount:rate.minOrderAmount??undefined})),payment,pricing);
    const payout = await storage.getDeliveryPartnerPayoutByPincodeAndDistance(pincode,billingDistanceKm,{strict:true});
    return { serviceable: true, pricing, area: area.name, rawDistanceKm: raw, billingDistanceKm, distanceSource: distance === undefined ? "coordinates" : "test_distance",
      slab: delivery.deliveryRangeName, feePaise: Math.round(delivery.deliveryFee*100), rate: delivery.appliedRate,
      riderPayoutPaise: payout ? payout.payoutAmount*100 : null, riderRate: payout?.name ?? null };
  } catch (error) {
    if (!(error instanceof BillingError)) throw error;
    return { serviceable: false, pricing, code: error.code, reason: error.message };
  }
}

const previewInput = z.object({ hotel: z.string().min(1).max(150), pincode: z.string().regex(/^\d{6}$/),
  distance: z.coerce.number().positive().max(1000), below: z.coerce.number().int().nonnegative().safe(),
  above: z.coerce.number().int().positive().safe() }).strict();

export async function readHybridDeliveryPreview(actor: AdminTokenPayload, query: unknown) {
  ensureEnabled();
  if (!["manager", "super_admin"].includes(actor.role)) {
    throw new HybridPolicyError(403, "HYBRID_POLICY_FORBIDDEN", "A Manager or Super Admin must open this preview.");
  }
  const input = previewInput.safeParse(query);
  if (!input.success) invalidHybridPolicy("Choose a Hotel, enter a six-digit delivery pincode and a positive distance, and check both subtotals.");
  const { hotel, pincode, distance, below, above } = input.data;
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtextextended('rh-admin-hybrid-delivery-v1', 0))`);
    const policy = await loadEffectiveHybridVendor(tx, hotel);
    const terms = policy?.terms;
    const minimumPaise = terms?.minimumPaise;
    if (!policy?.vendor || !terms || minimumPaise == null || terms.selfDeliveryRadiusKm == null) {
      throw new HybridPolicyError(409, "HYBRID_PREVIEW_REQUIRES_HOTEL_POLICY", "Approve an effective Hotel delivery policy and its commercial dependencies first.");
    }
    const pricing = await effectiveCustomerPricingPolicy(tx,policy.at);
    if (!pricing?.config.removeOrdinarySubtotalWaiver) {
      throw new HybridPolicyError(409, "HYBRID_PREVIEW_REQUIRES_PRICING", "Approve the Delivery Fee V2 policy before simulating its customer charge.");
    }
    if (below >= minimumPaise || above < minimumPaise) invalidHybridPolicy("Enter one subtotal below the Hotel minimum and one at or above it.");
    if (!policy.chef.servicePincodes?.includes(pincode) || distance > Math.min(policy.chef.maxDeliveryDistanceKm, terms.selfDeliveryRadiusKm)) {
      invalidHybridPolicy("The pincode and distance must fall within the Hotel's configured self-delivery coverage.");
    }
    const rateScope = pricing.config.rateScope ?? "pincode_first";
    if (rateScope === "global") await checkOrdinaryDeliveryCoverage(policy.chef,pincode,distance,tx);
    const payment = await tx.query.paymentSettings.findFirst();
    const slabs = (await tx.select().from(deliverySettings)).map(slab => ({ ...slab, minOrderAmount: slab.minOrderAmount ?? undefined }));
    const {delivery:result} = priceDeliveryAtDistance(distance,pincode,below,0,slabs,payment,{pricingVersion:2,rateScope});
    if (!result.appliedRate || result.pricingError) invalidHybridPolicy("A positive, non-overlapping customer delivery rate must match this pincode and distance.");
    const deliveryFeePaise = Math.round(result.deliveryFee * 100);
    return { pricingRevision: pricing.version, hotelRevision: terms.policy.version, minimumPaise, rate: result.appliedRate.name,
      rows: [below, above].map(subtotalPaise => {
        const hotelPayoutPaise = hotelSelfDeliveryCompensation({ subtotalPaise, minimumPaise,
          paidBelowMinimum: policy.vendor.config.allowPaidBelowMinimum, payout: terms.payout ?? undefined,
          customerRateId: result.appliedRate!.id, customerFeePaise: deliveryFeePaise });
        return { subtotalPaise, deliveryFeePaise, hotelPayoutPaise,
          differencePaise: hotelPayoutPaise === null ? null : deliveryFeePaise - hotelPayoutPaise };
      }),
    };
  });
}

function parseCommand(kind: "global" | "vendor", body: unknown, chefId?: string) {
  ensureEnabled();
  if (!hasHybridPolicy(body) || Object.keys(body).length !== 1) {
    invalidHybridPolicy("Save the hybrid policy separately from existing delivery and vendor settings.");
  }
  const parsed = kind === "global"
    ? globalHybridPolicyCommand.safeParse(body.hybridPolicy)
    : vendorHybridPolicyCommand.safeParse(body.hybridPolicy);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    invalidHybridPolicy(`${issue.path.join(".") || "hybridPolicy"}: ${issue.message}`);
  }
  if (kind === "global") return parsed.data as HybridPolicyCommand;
  const full = hybridPolicyCommand.safeParse({ ...parsed.data, kind: "vendor", key: chefId });
  if (!full.success) invalidHybridPolicy("The vendor identifier is invalid.");
  return full.data;
}

function currentPolicy<K extends HybridPolicy["kind"]>(policies: HybridPolicy[], kind: K, key: string) {
  return policies.find((policy): policy is Extract<HybridPolicy, { kind: K }> => policy.kind === kind && policy.key === key);
}

function dependency(
  policies: HybridPolicy[], kind: GlobalKind, key: string, command: HybridPolicyCommand,
) {
  const policy = policies.find((record) => record.kind === kind && record.key === key);
  if (!policy || policy.status === "disabled") {
    invalidHybridPolicy(`Select a configured ${kind} policy before saving this vendor policy.`);
  }
  if (command.status === "approved" && (
    policy.status !== "approved" || !policy.effectiveAt ||
    Date.parse(policy.effectiveAt) > Date.parse(command.effectiveAt!)
  )) {
    invalidHybridPolicy(`The ${kind} policy must be approved and effective by the vendor policy's effective date.`);
  }
  return policy;
}

async function lockPolicyConfiguration(tx: Transaction) {
  // All configuration writers share a lock, including guarded legacy profile changes.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('rh-admin-hybrid-delivery-v1', 0))`);
}

function reference(policy: HybridPolicy) {
  return { id: policy.id, version: policy.version };
}

async function validatePolicy(
  command: HybridPolicyCommand,
  current: HybridPolicy[],
  previous: HybridPolicy | undefined,
  tx: Transaction,
  history: HybridPolicy[],
): Promise<HybridPolicyReferences | undefined> {
  if (command.kind === "businessType") validateBusinessPolicy(command);
  if (command.kind === "customerPricing" && command.config.rateScope === "global" && command.status !== "disabled") {
    if (!command.config.removeOrdinarySubtotalWaiver) invalidHybridPolicy("Global pricing requires Delivery Fee V2 without subtotal waivers.");
    if (command.status === "approved") {
      await tx.execute(sql`LOCK TABLE delivery_settings IN SHARE MODE`);
      const issues = globalSlabIssues(await storage.getDeliverySettings(false, tx));
      if (issues.length) invalidHybridPolicy(issues[0]);
    }
  }
  if ((command.kind === "hotelPayout" || command.kind === "riderFunding") && command.status === "approved") {
    const reference = command.kind === "hotelPayout" ? command.config.agreementRef : command.config.fundingAgreementRef;
    if (/^LOCAL[-_]QA(?:[-_]|$)/i.test(reference)) invalidHybridPolicy("Local QA references can only be saved as drafts.");
    if (!reference || !command.agreementVerified) {
      invalidHybridPolicy("Enter a valid agreement reference and confirm that you verified the approved agreement before approval.");
    }
  }
  if (command.kind === "hotelPayout" && command.status !== "disabled") {
    validateHotelPayout(command.config);
    const ids = command.config.slabOverrides.map(({ deliverySettingId }) => deliverySettingId);
    if (ids.length) {
      const slabs = await tx.select({ id: deliverySettings.id }).from(deliverySettings).where(and(inArray(deliverySettings.id, ids), eq(deliverySettings.isActive, true)));
      if (slabs.length !== ids.length) invalidHybridPolicy("Each hotel override must reference an active customer delivery slab.");
    }
  }

  if (command.kind !== "vendor") {
    if (previous && command.kind !== "customerPricing") {
      const conflict = current.some((policy) => {
        if (policy.kind !== "vendor" || policy.status === "disabled" || policy.references?.[command.kind]?.id !== previous.id) return false;
        if (command.status === "disabled" || (policy.status === "approved" && command.status !== "approved")) return true;
        return command.kind === "businessType" && !allowsVendorDelivery(command.key, policy.config, command);
      });
      if (conflict) {
        throw new HybridPolicyError(409, "HYBRID_POLICY_IN_USE", "Revise or disable dependent vendor policies first.");
      }
    }
    return;
  }

  if (command.status === "disabled") return previous?.references;
  const [chef] = await tx.select({
    chefType: chefs.chefType,
    maxDeliveryDistanceKm: chefs.maxDeliveryDistanceKm,
  }).from(chefs).where(eq(chefs.id, command.key)).for("update");
  if (!chef) throw new HybridPolicyError(404, "HYBRID_VENDOR_NOT_FOUND", "Chef not found.");
  const known = chef.chefType === "home" || chef.chefType === "restaurant";
  const configured = chef.chefType ? effectiveHybridPolicy(history, "businessType", chef.chefType, new Date()) : undefined;
  if (!known && configured?.status !== "approved") {
    invalidHybridPolicy("Choose a valid vendor business type before saving a delivery policy. Unclassified vendors remain Platform Only.");
  }
  const business = configured;
  validateVendorPolicy(chef, command.config, business);
  const references: HybridPolicyReferences = {};
  if (business && chef.chefType) references.businessType = reference(dependency([business], "businessType", chef.chefType, command));
  if (command.config.hotelPayoutPolicyKey) {
    references.hotelPayout = reference(dependency(current, "hotelPayout", command.config.hotelPayoutPolicyKey, command));
  }
  if (command.config.platformFallbackAllowed) {
    references.riderFunding = reference(dependency(current, "riderFunding", "default", command));
  }
  return Object.keys(references).length ? references : undefined;
}

async function savePolicy(command: HybridPolicyCommand, actor: AdminTokenPayload) {
  return db.transaction(async (tx) => {
    await lockPolicyConfiguration(tx);
    const history = await loadPolicies(tx);
    const current = latestPolicies(history);
    const previous = currentPolicy(current, command.kind, command.key);
    validateRevisionAccess(actor.role, command, previous);
    const references = await validatePolicy(command, current, previous, tx, history);
    const [record] = await tx.insert(hybridDeliveryPolicyRevisions).values({
      policyId: previous?.id ?? randomUUID(),
      kind: command.kind,
      key: command.key,
      version: command.expectedVersion + 1,
      status: command.status,
      effectiveAt: command.effectiveAt ? new Date(command.effectiveAt) : null,
      reason: command.reason,
      config: command.status === "disabled" && previous ? previous.config : command.config,
      updatedBy: actor.adminId,
      approvedBy: command.status === "approved" ? actor.adminId : null,
      references,
    }).returning();
    return fromRevision(record);
  });
}

export function writeGlobalHybridDeliverySettings(body: unknown, actor: AdminTokenPayload) {
  return savePolicy(parseCommand("global", body), actor);
}

export function writeVendorHybridDeliverySettings(chefId: string, body: unknown, actor: AdminTokenPayload) {
  return savePolicy(parseCommand("vendor", body, chefId), actor);
}

function validateChefTypeChange(type: unknown, policies: HybridPolicy[]) {
  if (type == null || type === "" || type === "home" || type === "restaurant") return;
  if (typeof type !== "string" || currentPolicy(policies, "businessType", type)?.status !== "approved") {
    invalidHybridPolicy("Choose an approved vendor business type.");
  }
}

export async function validateNewChefType(type: unknown) {
  if (!hybridDeliveryOn() || type == null || type === "" || type === "home" || type === "restaurant") return;
  validateChefTypeChange(type, latestPolicies(await loadPolicies()));
}

export async function updateChefWithHybridGuard(id: string, data: Partial<Chef>) {
  if (!hybridDeliveryOn() || (data.chefType === undefined && data.maxDeliveryDistanceKm === undefined)) {
    return storage.updateChef(id, data);
  }

  return db.transaction(async (tx) => {
    await lockPolicyConfiguration(tx);
    const [chef] = await tx.select({
      chefType: chefs.chefType,
      maxDeliveryDistanceKm: chefs.maxDeliveryDistanceKm,
    }).from(chefs).where(eq(chefs.id, id)).for("update");
    if (!chef) return;
    const changedType = data.chefType !== undefined && (data.chefType || null) !== chef.chefType;
    const changedRadius = data.maxDeliveryDistanceKm !== undefined && data.maxDeliveryDistanceKm !== chef.maxDeliveryDistanceKm;
    if (changedType || changedRadius) {
      const policies = latestPolicies(await loadPolicies(tx));
      const policy = currentPolicy(policies, "vendor", id);
      const hotelConfig = policy?.status !== "disabled" && policy?.config.mode !== "platform_only" ? policy?.config : undefined;
      if (changedType) {
        validateChefTypeChange(data.chefType, policies);
        if (hotelConfig) {
          throw new HybridPolicyError(409, "HYBRID_POLICY_IN_USE", "Disable the vendor delivery policy before changing its business type.");
        }
      }
      if (changedRadius && hotelConfig?.selfDeliveryRadiusKm != null && data.maxDeliveryDistanceKm! < hotelConfig.selfDeliveryRadiusKm) {
        throw new HybridPolicyError(409, "HYBRID_POLICY_IN_USE", "Revise the vendor self-delivery radius before narrowing its existing delivery area.");
      }
    }
    return storage.updateChef(id, data, tx);
  });
}
