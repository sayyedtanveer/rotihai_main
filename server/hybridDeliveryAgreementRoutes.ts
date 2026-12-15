import { businessOn } from "./businessSwitchState";
import { pilotRuntime } from "./hostedQaPolicy";
import { randomUUID } from "node:crypto";
import type { Express, Response } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@shared/db";
import { ordinaryDeliveryPricingVersion } from "@shared/deliveryUtils";
import { HybridDeliveryError } from "@shared/hybridDeliveryExecution";
import { requireAdmin, requireSuperAdmin, type AuthenticatedAdminRequest } from "./adminAuth";
import { hybridDeliveryOn } from "./adminHybridDelivery";
import { requirePartner, type AuthenticatedPartnerRequest } from "./partnerAuth";
import { digest } from "./onboardingPrivateData";
import { loadEffectiveHybridVendor, hybridRuntimeRequested } from "./hybridDeliveryPolicyResolver";
import { currentHybridAgreement, hybridAgreementSchemaReady, hybridPartnerStatus, hybridTermsDigest } from "./hybridDeliveryConsent";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const reason = z.string().trim().min(8).max(500);
const agreementId = z.string().uuid();
const revision = z.string().regex(/^[1-9][0-9]{0,19}$/).nullable();
const partnerCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("accept"), agreementId, digest: z.string().regex(/^[a-f0-9]{64}$/), accepted: z.literal(true) }).strict(),
  z.object({ action: z.literal("availability"), available: z.boolean(), expectedEventId: revision, reason }).strict(),
]);
const adminCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("publish"), policyDigest: z.string().regex(/^[a-f0-9]{64}$/),
    settlementTerms: z.string().trim().min(20).max(10000), reason }).strict(),
  z.object({ action: z.literal("approve"), agreementId, expectedEventId: revision, operationalReview: z.literal(true), reason }).strict(),
  z.object({ action: z.literal("revoke"), agreementId, expectedEventId: revision, reason }).strict(),
]);

function reject(status: number, code: string, message: string): never {
  throw new HybridDeliveryError(status, code, message);
}

function endpoint<Request>(handle: (req: Request, res: Response) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    res.set("Cache-Control", "private, no-store");
    try { await handle(req, res); }
    catch (error) {
      if (error instanceof HybridDeliveryError) return res.status(error.status).json({ code: error.code, message: error.message });
      console.error("Hotel delivery agreement operation failed", error instanceof Error ? error.name : "UnknownError");
      return res.status(503).json({ code: "HYBRID_AGREEMENT_UNAVAILABLE", message: "Delivery agreement is unavailable. Try again." });
    }
  };
}

async function ratesConfigured(tx: Tx, pincodes: string[], needsRider: boolean) {
  const { rows } = await tx.execute(sql`
    SELECT NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(${JSON.stringify(pincodes)}::jsonb) pin(pincode)
      WHERE NOT EXISTS (SELECT 1 FROM public.delivery_settings customer
        WHERE customer.is_active AND customer.price > 0 AND customer.max_distance >= customer.min_distance
          AND (customer.pincode IS NULL OR customer.pincode = pin.pincode))
      OR (${needsRider} AND NOT EXISTS (SELECT 1 FROM public.delivery_partner_payouts rider
        WHERE rider.is_active AND rider.payout_amount > 0 AND rider.max_distance >= rider.min_distance
          AND (rider.pincode IS NULL OR rider.pincode = pin.pincode)))
    ) AS ready`);
  return rows[0]?.ready === true;
}

async function readState(tx: Tx, chefId: string, write = false) {
  // Match the lock order of policy writes, checkout enrollment, and operational state updates.
  if (write) {
    if (!hybridDeliveryOn()) reject(404, "HYBRID_CONFIGURATION_DISABLED", "Hybrid Delivery configuration is disabled.");
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('rh-admin-hybrid-delivery-v1', 0))`);
  } else {
    await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtextextended('rh-admin-hybrid-delivery-v1', 0))`);
  }
  const config = await loadEffectiveHybridVendor(tx, chefId, write ? "update" : "share");
  if (!config) reject(404, "HYBRID_VENDOR_NOT_FOUND", "Partner kitchen is unavailable.");
  const installed = await hybridAgreementSchemaReady(tx);
  if (write && (!installed || config.chef.chefType !== "restaurant")) {
    reject(409, "HYBRID_AGREEMENT_NOT_CONFIGURED", "This kitchen is not configured for restaurant delivery agreements.");
  }
  const policyDigest = config.terms ? hybridTermsDigest(config.terms) : null;
  const published = installed ? await currentHybridAgreement(tx, chefId) : undefined;
  const agreement = policyDigest && published?.hybrid_policy_digest === policyDigest ? published : undefined;
  const status = installed ? await hybridPartnerStatus(tx, chefId, agreement) : undefined;
  const pincodes = config.chef.servicePincodes ?? [];
  const coverage = config.chef.maxDeliveryDistanceKm > 0 && pincodes.length > 0;
  const ratesOk = config.terms && coverage ? await ratesConfigured(tx, pincodes, Boolean(config.terms.fallback)) : false;
  const independentPlatform = !config.vendor || config.vendor.config.mode === "platform_only" ||
    Boolean(config.business?.config.platformRiderEligible && config.business.config.allowedModes.includes("platform_only") &&
      coverage && (config.terms?.fallback && ratesOk || await ratesConfigured(tx, pincodes, true)));
  const signedFallback = Boolean(config.terms?.fallback && ratesOk && status?.identity.onboardingApproved &&
    status.acceptedAt && status.readiness === "approved");
  const blockers: string[] = [];
  if (config.chef.chefType !== "restaurant") blockers.push("platform_only_classification");
  else {
    if (!installed) blockers.push("agreement_schema_missing");
    if (!config.terms) blockers.push("effective_hotel_policy_missing");
    if (!config.chef.isActive) blockers.push("kitchen_inactive");
    if (status && !status.identity.onboardingApproved) blockers.push("onboarding_not_approved");
    if (status && !status.identity.partnerId) blockers.push("partner_account_missing");
    if (!coverage) blockers.push("service_coverage_missing");
    if (config.terms && coverage && !ratesOk) blockers.push("delivery_rates_missing");
    if (config.terms && !agreement) blockers.push(published ? "agreement_revision_changed" : "agreement_missing");
    if (agreement && !status?.acceptedAt) blockers.push("acceptance_missing");
    if (agreement && status?.readiness !== "approved") blockers.push("readiness_" + status?.readiness);
    if (agreement && !status?.available) blockers.push("self_delivery_paused");
  }
  return { config, agreement, installed, status, coverage, ratesOk, blockers, policyDigest, independentPlatform, signedFallback };
}
type ReadState = Awaited<ReturnType<typeof readState>>;

function policyRevision(policy: ReadState["config"]["history"][number] | undefined) {
  return policy ? { version: policy.version, status: policy.status, effectiveAt: policy.effectiveAt } : null;
}

function view(state: ReadState, admin: boolean) {
  const { config, agreement, status, blockers, installed, policyDigest } = state;
  const exposedTerms = admin ? config.terms : agreement?.hybrid_terms;
  const runtime = hybridRuntimeRequested() && pilotRuntime() &&
    process.env.ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED === "true";
  const pricingVersion = ordinaryDeliveryPricingVersion();
  const currentMode = config.chef.chefType === "restaurant" && !config.chef.isActive ? "unavailable"
    : !runtime || pricingVersion !== 2 ? "platform_only"
    : blockers.length ? (state.independentPlatform || state.signedFallback ? "platform_only" : "unavailable")
    : exposedTerms?.mode ?? "platform_only";
  return {
    classification: config.chef.chefType,
    configuredMode: config.chef.chefType === "restaurant" ? config.terms?.mode ?? "platform_only" : "platform_only",
    effectiveMode: currentMode,
    runtime, pricingVersion, installed, configurationEnabled: hybridDeliveryOn(),
    terms: exposedTerms ?? null,
    agreement: agreement ? { id: agreement.id, version: agreement.version, digest: agreement.content_digest,
      effectiveAt: agreement.effective_from, settlementTerms: agreement.terms, acceptedAt: status?.acceptedAt ?? null } : null,
    readiness: status?.readiness ?? "pending",
    available: status?.available ?? false,
    availabilityEventId: status?.availabilityEventId ?? null,
    blockers,
    ...(admin ? {
      policyDigest, readinessEventId: status?.readinessEventId ?? null,
      readinessActorId: status?.readinessActorId ?? null,
      latestDraft: policyRevision(config.history.find(policy => policy.status === "draft")),
      futureApproved: policyRevision(config.history.find(policy => policy.status === "approved" &&
        policy.effectiveAt && Date.parse(policy.effectiveAt) > config.at.getTime())),
      effectivePolicy: policyRevision(config.vendor),
      canReview: Boolean(agreement && status?.acceptedAt && status.identity.active && status.identity.onboardingApproved &&
        state.coverage && state.ratesOk),
    } : {}),
  };
}

function ownPartner(state: ReadState, partnerId: string) {
  if (process.env.NODE_ENV === "production" && (process.env.JWT_SECRET?.trim().length ?? 0) < 32) {
    reject(503, "HYBRID_PARTNER_AUTH_UNAVAILABLE", "Partner authentication is unavailable.");
  }
  if (state.status && state.status.identity.partnerId !== partnerId) reject(403, "HYBRID_AGREEMENT_FORBIDDEN", "This agreement belongs to another partner.");
}

async function recordPartnerAcceptance(tx: Tx, state: ReadState, partnerId: string, id: string, contentDigest: string) {
  const { agreement, status, config } = state;
  if (!agreement || agreement.id !== id || agreement.content_digest !== contentDigest) {
    reject(409, "HYBRID_AGREEMENT_CHANGED", "Review and accept the current agreement.");
  }
  if (!status?.identity.active || !status.identity.onboardingApproved) {
    reject(403, "HYBRID_ONBOARDING_REQUIRED", "An active kitchen and approved onboarding are required.");
  }
  if (status.acceptedAt) return;
  await tx.execute(sql`
    INSERT INTO public.hybrid_delivery_partner_events
      (chef_id, agreement_id, kind, actor_role, actor_id, case_id, identity_revision, content_digest, reason)
    VALUES (${config.chef.id}, ${id}, 'accepted', 'partner', ${partnerId}, ${status.identity.caseId},
      ${status.identity.identityRevision}, ${contentDigest}, 'Authenticated Partner acceptance')`);
}

export function registerHybridDeliveryAgreementRoutes(app: Express) {
  const path = "/api/partner/delivery-agreement";
  const adminPath = "/api/admin/chefs/:id/hybrid-delivery";
  app.get(path, requirePartner(), endpoint<AuthenticatedPartnerRequest>(async (req, res) => {
    const { chefId, partnerId } = req.partner!;
    const state = await db.transaction(tx => readState(tx, chefId));
    ownPartner(state, partnerId);
    res.json(view(state, false));
  }));
  app.post(path, requirePartner(), endpoint<AuthenticatedPartnerRequest>(async (req, res) => {
    if (!businessOn("agreements")) reject(409,"HYBRID_AGREEMENT_PAUSED","Agreement changes are paused.");
    const command = partnerCommand.safeParse(req.body);
    if (!command.success) reject(400, "HYBRID_AGREEMENT_FIELDS", "Review the delivery agreement fields.");
    const { chefId, partnerId } = req.partner!;
    const action = command.data;
    await db.transaction(async tx => {
      const state = await readState(tx, chefId, true);
      ownPartner(state, partnerId);
      if (action.action === "accept") return recordPartnerAcceptance(tx, state, partnerId, action.agreementId, action.digest);
      if (state.status?.availabilityEventId !== action.expectedEventId) {
        reject(409, "HYBRID_AVAILABILITY_CHANGED", "Delivery availability changed. Refresh and try again.");
      }
      if (action.available && (!state.status?.identity.active || !state.status.identity.onboardingApproved ||
        !state.status.acceptedAt || state.status.readiness !== "approved" || !state.coverage || !state.ratesOk)) {
        reject(409, "HYBRID_READINESS_REQUIRED", "Approval and a signed current agreement are required before resuming self-delivery.");
      }
      if (state.status?.available === action.available) return;
      await tx.execute(sql`INSERT INTO public.hybrid_delivery_partner_events (chef_id, kind, actor_role, actor_id, reason)
        VALUES (${chefId}, ${action.available ? "available" : "paused"}, 'partner', ${partnerId}, ${action.reason})`);
    });
    const state = await db.transaction(tx => readState(tx, chefId));
    ownPartner(state, partnerId);
    res.json(view(state, false));
  }));
  app.get(adminPath, requireAdmin(), endpoint<AuthenticatedAdminRequest>(async (req, res) => {
    const state = await db.transaction(tx => readState(tx, req.params.id));
    res.json(view(state, true));
  }));
  app.post(adminPath, requireSuperAdmin(), endpoint<AuthenticatedAdminRequest>(async (req, res) => {
    if (!businessOn("agreements")) reject(409,"HYBRID_AGREEMENT_PAUSED","Agreement changes are paused.");
    const command = adminCommand.safeParse(req.body);
    if (!command.success) reject(400, "HYBRID_AGREEMENT_FIELDS", "Review the approval fields and enter a reason.");
    const chefId = req.params.id;
    const adminId = req.admin!.adminId;
    const action = command.data;
    await db.transaction(async tx => {
      const state = await readState(tx, chefId, true);
      if (action.action === "publish") {
        const terms = state.config.terms;
        if (!terms || state.policyDigest !== action.policyDigest) {
          reject(409, "HYBRID_POLICY_CHANGED", "Refresh the actual effective policy before publishing terms.");
        }
        const contentDigest = digest(JSON.stringify({ policyDigest: action.policyDigest, settlementTerms: action.settlementTerms }));
        if (state.agreement?.content_digest === contentDigest) return;
        await tx.execute(sql`
          INSERT INTO public.business_onboarding_agreement_versions
            (id, kind, version, terms, content_digest, effective_from, approved_by,
             policy_reference, hybrid_chef_id, hybrid_policy_digest, hybrid_terms, hybrid_publication_reason)
          SELECT ${randomUUID()}, 'hybrid_delivery', coalesce(max(version), 0) + 1, ${action.settlementTerms},
            ${contentDigest}, clock_timestamp(), ${adminId}, ${terms.policy.id + ":" + terms.policy.version},
            ${chefId}, ${action.policyDigest}, ${JSON.stringify(terms)}::jsonb, ${action.reason}
          FROM public.business_onboarding_agreement_versions WHERE kind = 'hybrid_delivery'`);
        return;
      }
      if (!state.agreement || state.agreement.id !== action.agreementId || state.status?.readinessEventId !== action.expectedEventId) {
        reject(409, "HYBRID_READINESS_CHANGED", "Refresh the agreement and delivery readiness before recording a decision.");
      }
      if (action.action === "approve" && (!state.status?.acceptedAt || !state.config.chef.isActive ||
        !state.status.identity.onboardingApproved || !state.coverage || !state.ratesOk)) {
        reject(409, "HYBRID_READINESS_BLOCKED", "Readiness requires onboarding, acceptance, coverage and valid rates.");
      }
      const kind = action.action === "approve" ? "approved" : "revoked";
      if (state.status?.readiness === kind) return;
      await tx.execute(sql`INSERT INTO public.hybrid_delivery_partner_events
        (chef_id, agreement_id, kind, actor_role, actor_id, reason)
        VALUES (${chefId}, ${action.agreementId}, ${kind}, 'admin', ${adminId}, ${action.reason})`);
    });
    res.json(view(await db.transaction(tx => readState(tx, chefId)), true));
  }));
}
