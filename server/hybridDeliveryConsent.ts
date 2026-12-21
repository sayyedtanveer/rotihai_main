import type { db } from "@shared/db";
import { sql } from "drizzle-orm";
import { digest } from "./onboardingPrivateData";
import type { HybridPolicy } from "@shared/hybridDeliveryPolicy";

export type HybridAgreementConnection = Pick<Parameters<Parameters<typeof db.transaction>[0]>[0], "execute">;
type Policy<K extends HybridPolicy["kind"]> = Extract<HybridPolicy, { kind: K }>;
const policyRef = (policy: HybridPolicy) => ({ id: policy.id, version: policy.version });

export function buildHybridTerms(vendor: Policy<"vendor">, business: Policy<"businessType">,
  payout: Policy<"hotelPayout"> | undefined, funding: Policy<"riderFunding"> | undefined) {
  return {
    chefId: vendor.key,
    policy: policyRef(vendor),
    business: policyRef(business),
    mode: vendor.config.mode,
    effectiveAt: vendor.effectiveAt,
    minimumPaise: vendor.config.minimumOrderPaise,
    aboveMinimumPaise: 0,
    payout: payout ? { policy: policyRef(payout), ...payout.config } : null,
    fallback: vendor.config.platformFallbackAllowed && funding ? {
      policy: policyRef(funding), ceilingPaise: vendor.config.fallbackPayoutCeilingPaise, ...funding.config,
    } : null,
    selfDeliveryRadiusKm: vendor.config.selfDeliveryRadiusKm,
    confirmationTimeoutMinutes: vendor.config.confirmationTimeoutMinutes,
  };
}
export type HybridTerms = ReturnType<typeof buildHybridTerms>;
export const hybridTermsDigest = (terms: HybridTerms) => digest(JSON.stringify(terms));

type Agreement = {
  id: string;
  version: number;
  terms: string;
  content_digest: string;
  effective_from: Date;
  hybrid_policy_digest: string;
  hybrid_terms: HybridTerms;
};

export async function hybridAgreementSchemaReady(connection: HybridAgreementConnection) {
  const { rows } = await connection.execute(sql`
    SELECT to_regclass('public.hybrid_delivery_partner_events') IS NOT NULL AS ready`);
  return rows[0]?.ready === true;
}

export async function currentHybridAgreement(connection: HybridAgreementConnection, chefId: string) {
  const { rows } = await connection.execute(sql`
    SELECT id, version, terms, content_digest, effective_from, hybrid_policy_digest, hybrid_terms
    FROM public.business_onboarding_agreement_versions
    WHERE kind = 'hybrid_delivery' AND hybrid_chef_id = ${chefId} AND effective_from <= clock_timestamp()
    ORDER BY version DESC LIMIT 1`);
  return rows[0] as Agreement | undefined;
}

export async function hybridPartnerIdentity(connection: HybridAgreementConnection, chefId: string) {
  const { rows } = await connection.execute(sql`
    SELECT chef.is_active AS active, chef.onboarding_required AS required,
      partner.id AS partner_id, c.id AS case_id, c.approval_state,
      (SELECT max(s.revision) FROM public.business_onboarding_submissions s
        WHERE s.case_id = c.id AND s.requirement = 'legal_identity' AND s.sealed_data->>'profileChange' IS NULL) AS identity_revision,
      (SELECT review.outcome FROM public.business_onboarding_reviews review
        WHERE review.case_id = c.id AND review.requirement = 'legal_identity'
          AND EXISTS (SELECT 1 FROM public.business_onboarding_submissions original
            WHERE original.case_id=c.id AND original.requirement=review.requirement AND original.revision=review.revision
              AND original.sealed_data->>'profileChange' IS NULL)
        ORDER BY review.revision DESC LIMIT 1) AS identity_outcome,
      (SELECT max(review.revision) FROM public.business_onboarding_reviews review
        WHERE review.case_id = c.id AND review.requirement = 'legal_identity'
          AND EXISTS (SELECT 1 FROM public.business_onboarding_submissions original
            WHERE original.case_id=c.id AND original.requirement=review.requirement AND original.revision=review.revision
              AND original.sealed_data->>'profileChange' IS NULL)) AS reviewed_revision
    FROM public.chefs chef
    LEFT JOIN public.partner_users partner ON partner.chef_id = chef.id
    LEFT JOIN LATERAL (
      SELECT id, approval_state FROM public.business_onboarding_cases
      WHERE chef_id = chef.id AND state <> 'rejected' ORDER BY created_at DESC LIMIT 1
    ) c ON true WHERE chef.id = ${chefId}`);
  const row = rows[0];
  const caseId = typeof row?.case_id === "string" && row.required ? row.case_id : null;
  const revision = caseId && typeof row.identity_revision === "number" ? row.identity_revision : null;
  return {
    active: row?.active === true,
    onboardingApproved: row?.required === false || (row?.approval_state === "active" && revision !== null &&
      row.identity_outcome === "verified" && revision === row.reviewed_revision),
    partnerId: typeof row?.partner_id === "string" ? row.partner_id : null,
    caseId,
    identityRevision: revision,
  };
}

export async function hybridPartnerStatus(connection: HybridAgreementConnection, chefId: string, agreement?: Agreement) {
  const identity = await hybridPartnerIdentity(connection, chefId);
  const agreementId = agreement?.id ?? null;
  const { rows } = await connection.execute(sql`
    SELECT id::text, kind, actor_id, created_at FROM (
      SELECT DISTINCT ON (CASE WHEN kind IN ('approved','revoked') THEN 'readiness'
        WHEN kind IN ('available','paused') THEN 'availability' ELSE kind END)
        id, kind, actor_id, created_at
      FROM public.hybrid_delivery_partner_events
      WHERE chef_id = ${chefId} AND (
        kind IN ('available','paused') OR
        (agreement_id = ${agreementId} AND (
          kind IN ('approved','revoked') OR (kind = 'accepted'
          AND actor_id = ${identity.partnerId} AND content_digest = ${agreement?.content_digest ?? null}
          AND case_id IS NOT DISTINCT FROM ${identity.caseId}::uuid
          AND identity_revision IS NOT DISTINCT FROM ${identity.identityRevision}::integer)))
      )
      ORDER BY CASE WHEN kind IN ('approved','revoked') THEN 'readiness'
        WHEN kind IN ('available','paused') THEN 'availability' ELSE kind END, id DESC
    ) events`);
  const acceptance = rows.find(row => row.kind === "accepted");
  const readiness = rows.find(row => row.kind === "approved" || row.kind === "revoked");
  const availability = rows.find(row => row.kind === "available" || row.kind === "paused");
  return {
    identity,
    acceptedAt: acceptance?.created_at as Date | undefined,
    acceptanceEventId: acceptance?.id as string | undefined,
    readiness: (readiness?.kind ?? "pending") as "approved" | "revoked" | "pending",
    readinessEventId: (readiness?.id ?? null) as string | null,
    readinessActorId: (readiness?.actor_id ?? null) as string | null,
    available: availability?.kind === "available",
    availabilityEventId: (availability?.id ?? null) as string | null,
  };
}

export const hotelBlockerMessage = {
  HYBRID_AGREEMENT_REQUIRED: "The hotel has no verified agreement for this delivery.",
  HYBRID_PARTNER_SUSPENDED: "The kitchen is suspended or its onboarding approval is no longer valid.",
  HYBRID_READINESS_REQUIRED: "Hotel delivery readiness is not approved.",
  HYBRID_SELF_DELIVERY_PAUSED: "The hotel has temporarily paused self-delivery.",
};

export type FrozenHybridConsent = { agreementId: string; digest: string; acceptanceEventId: string; readinessEventId: string };

export async function frozenHotelBlocker(connection: HybridAgreementConnection, chefId: string,
  consent: FrozenHybridConsent | undefined) {
  if (!consent || !await hybridAgreementSchemaReady(connection)) return "HYBRID_AGREEMENT_REQUIRED";
  const { rows } = await connection.execute(sql`
    SELECT id, version, terms, content_digest, effective_from, hybrid_policy_digest, hybrid_terms
    FROM public.business_onboarding_agreement_versions
    WHERE id = ${consent.agreementId} AND kind = 'hybrid_delivery' AND hybrid_chef_id = ${chefId}
      AND content_digest = ${consent.digest}`);
  const agreement = rows[0] as Agreement | undefined;
  if (!agreement) return "HYBRID_AGREEMENT_REQUIRED";
  const status = await hybridPartnerStatus(connection, chefId, agreement);
  if (!status.identity.active || !status.identity.onboardingApproved) return "HYBRID_PARTNER_SUSPENDED";
  if (!status.acceptedAt) return "HYBRID_AGREEMENT_REQUIRED";
  if (status.readiness !== "approved") return "HYBRID_READINESS_REQUIRED";
  if (!status.available) return "HYBRID_SELF_DELIVERY_PAUSED";
}
