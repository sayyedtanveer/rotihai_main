import { independentChangeReview, retainsSignedParty } from "./profileChange";
import { configureQaOtp, qaTestContact, qaOtpAvailable, qaOtpExpiry } from "./qaInvitationOtp";
import { registerQaScanner, workerConfigured } from "./qaDocumentScanner";
import { DocumentError,validateInput } from "./documentProcessing";
import { enabled as r2Enabled,persistDocument,readDocument,storageUsage,sweep } from "./privateDocuments";
import { guide } from "@shared/operationsGuide";
import { managedChoices, onBusinessSetup, businessOn } from "./businessSwitchState";
import { accessRoles, currentNamedAccess, effectiveAccess } from "./adminAccessPolicy";
import { operationCapability } from "../shared/adminCapabilities";
import { applicantOnboardingTimeline } from "./onboardingNotifications";
import { requirePartner, type AuthenticatedPartnerRequest } from "./partnerAuth";
import { randomBytes, randomUUID } from "node:crypto";
import { Router } from "express";
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db, sql } from "@shared/db";
import { requireAdminOrManager, type AuthenticatedAdminRequest } from "./adminAuth";
import { digest, openEvidence, sealEvidence, validateEvidenceUpload } from "./onboardingPrivateData";
import { partnerBillingBlocker } from "./partnerTaxProfile";
import { ifscCode, intakeRules, needsGstProof, protectedProof, stepData } from "@shared/onboardingFields";
import { invalidateCache, invalidateCachePrefix } from "./cache";
import { disconnectDeliveryClient } from "./websocket";
import { applicationCookie, applicationOriginAllowed, providerReviewer, riderApplicationCookie, riderProviderReviewer, registerPartnerSelfOnboarding, selfOnboardingEnabled } from "./partnerSelfOnboarding";
import { registerPartnerCatalogDrafts } from "./partnerCatalogDrafts";
import { normalizeCustomerPhone, OtpError } from "./services/customerOtp";
import { agreementCancelled, agreementLifecycleInstalled, agreementScheduleInstalled, agreementWorkflowInstalled, lockAgreementSchedule, onboardingPilotEnabled } from "./onboardingAgreements";
import { eligibleLocalQaSubject, localQaDecisionBlocker, localQaEvidenceRequest, localQaIdentityPdf, localQaInstalled,
  localQaRequiredSteps, localQaState, missingLocalQaSteps } from "./localQaOnboarding";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Case = {
  id: string; chef_id: string | null; rider_id: string | null; rider_mode: string | null;
  requirements: string[]; state: string; approval_state: string; revision: number; approved_by: string | null;
};

class OnboardingError extends OtpError {}

const uuid = z.string().uuid();
const checksum = z.string().regex(/^[0-9a-f]{64}$/);
const evidenceMedia = z.enum(["application/pdf", "image/jpeg", "image/png"]);
const evidenceInput = z.object({ mediaType: evidenceMedia, content: z.string().max(6990508) }).strict();
const assistedSavedAction = "admin_assisted_step_saved";
const assistedOtpAction = "assisted_invite_phone_verified";
const assistedOtpReviewer = "assisted_phone_otp";

const isSelfRegistrationReview = (reviewer: unknown) => reviewer === providerReviewer || reviewer === riderProviderReviewer;
const reviewSchema = z.object({
  requirement: z.string().max(60), revision: z.number().int().positive(),
  outcome: z.enum(["verified", "correction_required", "mismatch", "rejected"]),
  provenance: z.enum(["official_record", "bank_statement", "signed_record", "operational_review"]),
  referenceDigest: checksum,
  automatic: z.literal(true).optional(),
  note: z.string().trim().min(1).max(1000).optional(),
  bankMatch: z.object({ account: z.string().regex(/^\d{6,24}$/), ifsc: ifscCode,
    beneficiary: z.string().trim().min(1).max(160) }).strict().optional(),
}).strict();

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new OnboardingError(400, "Review the application fields and try again.");
  return result.data;
}

function endpoint(work: (req: AuthenticatedAdminRequest, res: Response) => Promise<unknown>) {
  return async (req: AuthenticatedAdminRequest, res: Response) => {
    res.set("Cache-Control", "private, no-store");
    res.set("Referrer-Policy", "no-referrer");
    try { await work(req, res); }
    catch (error) {
      if(error instanceof DocumentError)return res.status(error.status).json({message:error.message});
      if (error instanceof OtpError) return res.status(error.status).json({ message: error.message });
      return res.status(503).json({ message: "Onboarding is temporarily unavailable." });
    }
  };
}

async function permit(tx: Tx, actor: string, permission: keyof typeof operationCapability, capability: string = operationCapability[permission]) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtextextended('rotihai.admin.access', 0))`);
  const access = await currentNamedAccess(tx, actor, capability);
  if (access === true) return;
  if (access === false) throw new OnboardingError(403, "Your assigned roles do not grant this onboarding action.");
  const result = await tx.execute(sql`SELECT 1 FROM public.business_operations_permissions
    WHERE admin_id=${actor} AND permission=${permission} FOR SHARE`);
  if (!result.rows.length) throw new OnboardingError(403, "This action requires a dedicated onboarding permission.");
}

async function getCase(tx: Tx, id: string, forUpdate: boolean) {
  const record = (await tx.execute(sql`SELECT id,chef_id,rider_id,rider_mode,requirements,state,approval_state,revision,approved_by
    FROM public.business_onboarding_cases WHERE id=${id}
    ${forUpdate ? sql`FOR UPDATE` : sql`FOR SHARE`}`)).rows[0] as unknown as Case | undefined;
  if (!record) throw new OnboardingError(404, "Application not found.");
  return record;
}

async function currentInvite(tx: Tx, req: Request) {
  const fromHeader = req.get("Authorization")?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  const rider = req.query.kind === "rider";
  const cookie = selfOnboardingEnabled(rider ? "rider" : "partner")
    ? req.cookies?.[rider ? riderApplicationCookie : applicationCookie] : undefined;
  if (!fromHeader && cookie && !applicationOriginAllowed(req)) {
    throw new OnboardingError(403, "Open the application from the RotiHai Partner website.");
  }
  const token = fromHeader ?? (/^[0-9a-f]{64}$/.test(cookie ?? "") ? cookie : undefined);
  if (!token) throw new OnboardingError(401, "A valid application invitation is required.");
  const tokenDigest = digest(token);
  const invite = (await tx.execute(sql`SELECT i.case_id,i.issued_by FROM public.business_onboarding_invites i
    JOIN public.business_onboarding_cases c ON i.case_id=c.id
    WHERE i.token_digest=${tokenDigest} AND i.revoked_at IS NULL AND i.expires_at>CURRENT_TIMESTAMP
      AND CASE WHEN ${Boolean(fromHeader)} THEN i.issued_by NOT LIKE 'partner:%' AND i.issued_by NOT LIKE 'handoff:%' AND i.issued_by NOT LIKE 'rider:%'
        WHEN ${rider} THEN c.rider_id IS NOT NULL AND i.issued_by='rider:'||c.rider_id
        ELSE EXISTS (SELECT 1 FROM public.partner_users p WHERE p.chef_id=c.chef_id AND i.issued_by='partner:'||p.id) END`)).rows[0];
  if (!invite) throw new OnboardingError(401, "This application invitation has expired or was revoked.");
  if (req.get("X-RotiHai-Application-Case") && req.get("X-RotiHai-Application-Case") !== invite.case_id) {
    throw new OnboardingError(409, "A different application is open in this browser. Reopen your application before saving.");
  }
  return { caseId: String(invite.case_id), tokenDigest, ownerSession: !fromHeader };
}

async function riderCoverageInstalled(tx: Tx) {
  return (await tx.execute(sql`SELECT EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid='public.delivery_personnel'::regclass AND attname='hybrid_service_pincodes' AND NOT attisdropped) AS ready`)).rows[0]?.ready === true;
}

const configuredAreaPincodes = sql`SELECT DISTINCT btrim(pin) AS code
  FROM unnest(d.pincodes) AS configured(pin) WHERE btrim(pin) ~ '^[0-9]{6}$'`;

async function riderServiceAreaSupported(tx: Tx, pincodes: string[]) {
  const { rows } = await tx.execute(sql`SELECT DISTINCT pin.code FROM public.delivery_areas d
    CROSS JOIN LATERAL (${configuredAreaPincodes}) pin WHERE d.is_active=true`);
  const supported = new Set(rows.map(row => row.code));
  return pincodes.every(code => supported.has(code));
}

async function assertRiderServiceArea(tx: Tx, pincodes: string[]) {
  if (!await riderServiceAreaSupported(tx, pincodes)) {
    throw new OnboardingError(409, "Choose PIN codes from currently active delivery areas.");
  }
}

async function logEvent(tx: Tx, id: string, action: string, actor: string, object?: string) {
  await tx.execute(sql`INSERT INTO public.business_onboarding_security_events(case_id,action,actor_id,object_id)
    VALUES (${id},${action},${actor},${object ?? null})`);
}

export async function hasAssistedIntake(tx: Tx, id: string) {
  const { rows } = await tx.execute(sql`SELECT 1 FROM public.business_onboarding_security_events
    WHERE case_id=${id} AND action=${assistedSavedAction} LIMIT 1`);
  return rows.length > 0;
}

async function assistedPreparers(tx: Tx, id: string) {
  const { rows } = await tx.execute(sql`SELECT DISTINCT actor_id FROM public.business_onboarding_security_events
    WHERE case_id=${id} AND action=${assistedSavedAction}`);
  return rows.map(row => String(row.actor_id));
}

async function requirePendingQaPartner(tx: Tx, record: Case) {
  editable(record);
  // Existing kitchens can already take orders while their first onboarding case is pending.
  // Never grant test verification for an approved, activated or suspended Partner.
  if (!qaOtpAvailable() || !record.chef_id || record.approval_state !== "pending" ||
      (await tx.execute(sql`SELECT 1 FROM public.business_onboarding_cases
        WHERE chef_id=${record.chef_id} AND approval_state <> 'pending' LIMIT 1 FOR SHARE`)).rows.length)
    throw new OnboardingError(409, "Test OTP requires a Partner with no previous onboarding approval.");
}

async function contactPhone(tx: Tx, record: Case) {
  const subject = (await tx.execute(record.chef_id
    ? sql`SELECT phone FROM public.chefs WHERE id=${record.chef_id} FOR SHARE`
    : sql`SELECT phone FROM public.delivery_personnel WHERE id=${record.rider_id} FOR SHARE`)).rows[0];
  try { return normalizeCustomerPhone(subject?.phone); }
  catch { return undefined; }
}

// A test-only contact is sealed in the submission and never becomes a chef account phone.
async function matchesContact(tx: Tx, record: Case, revision: number, mobile: string) {
  const saved = await contactPhone(tx, record);
  if (saved) return mobile === saved;
  if (!record.chef_id || !qaOtpAvailable()) return false;
  return Boolean((await tx.execute(sql`SELECT 1 FROM public.business_onboarding_security_events
    WHERE case_id=${record.id} AND action='qa_invitation_test_contact' AND object_id=${String(revision)} LIMIT 1`)).rows.length);
}

async function phoneVerifiedForIntake(tx: Tx, record: Case, invite: Awaited<ReturnType<typeof currentInvite>>) {
  const { rows } = await tx.execute(sql`SELECT s.revision,r.reviewer_id FROM public.business_onboarding_submissions s
    LEFT JOIN public.business_onboarding_reviews r USING(case_id,requirement,revision)
    WHERE s.case_id=${record.id} AND s.requirement='verified_mobile'
    ORDER BY s.revision DESC LIMIT 1`);
  const current = rows[0];
  if (!current || (invite.ownerSession ? !isSelfRegistrationReview(current.reviewer_id) :
      !isSelfRegistrationReview(current.reviewer_id) && current.reviewer_id !== assistedOtpReviewer)) return false;
  if (!invite.ownerSession) {
    const verified = await tx.execute(sql`SELECT 1 FROM public.business_onboarding_security_events
      WHERE case_id=${record.id} AND action=${assistedOtpAction} AND actor_id=${invite.tokenDigest}
        AND object_id=${String(current.revision)} LIMIT 1`);
    if (!verified.rows.length) return false;
  }
  const detail = await readSubmittedStep(tx, record.id, "verified_mobile", Number(current.revision));
  return Boolean(detail?.mobile && await matchesContact(tx, record, Number(current.revision), detail.mobile));
}

async function requireIntakeOtp(tx: Tx, record: Case, invite: Awaited<ReturnType<typeof currentInvite>>) {
  if (await hasAssistedIntake(tx, record.id) && !await phoneVerifiedForIntake(tx, record, invite)) {
    throw new OnboardingError(403, "Verify the applicant’s mobile number before proceeding.");
  }
}

// A detail revision may reference an earlier scanned file. Keep its original
// encryption context, retention record and scan state instead of copying bytes.
const submissionEvidenceJoin = sql`LEFT JOIN public.business_onboarding_evidence d
  ON d.case_id=s.case_id AND d.requirement=s.requirement
  AND d.revision=COALESCE((s.sealed_data->>'evidenceRevision')::integer,s.revision)`;

function requirePartnerDetails(key: string, details: unknown, hasProof: boolean) {
  if (key !== "legal_identity" && key !== "tax_profile") return;
  const result = intakeRules(key, true).safeParse(details);
  const section = key === "legal_identity" ? "Owner & contact" : "Documents & compliance";
  if (!result.success) throw new OnboardingError(400, section + " - " + result.error.issues[0].message);
  if (needsGstProof(key, details) && !hasProof)
    throw new OnboardingError(409, "Documents & compliance - attach the GST certificate and wait for scan clearance before verification.");
}

async function billingStatus(tx: Tx, record: Case) {
  const { profiles } = await import("./partnerFinance");
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const enforce=process.env.ROTIHAI_TAX_RESOLUTION==="enforce"&&["approved","pending"].includes(record.approval_state);
  const [profile]=await profiles(tx, day, String(record.chef_id),enforce);
  if(enforce&&profile?.view.version){
    const {coverageReport}=await import("./gstReadiness");
    const report=(await coverageReport(tx,day,[profile])).get(profile.view.chefId);
    if(!report||report.issues.length)return report?.issues[0]??"Finance review required";
  }
  return profile?.view.status??"Missing";
}

async function saveApplicationStep(tx: Tx, record: Case, requirement: string, data: unknown, actor: string,
  expectedRevision?: number, evidence?: { mediaType: string; bytes: Buffer }, keepEvidenceId?: string) {
  const { rows } = await tx.execute(sql`SELECT COALESCE(max(revision),0)+1 AS next
    FROM public.business_onboarding_submissions WHERE case_id=${record.id} AND requirement=${requirement}`);
  const revision = Number(rows[0].next);
  if (expectedRevision !== undefined && expectedRevision !== revision - 1) {
    throw new OnboardingError(409, "This step changed in another session. Reopen it to review the saved details.");
  }
  const context = [record.id, requirement, revision].join(":");
  let evidenceRevision: number | undefined;
  if (keepEvidenceId) {
    const current = (await tx.execute(sql`SELECT d.revision FROM public.business_onboarding_submissions s
      ${submissionEvidenceJoin}
      WHERE s.case_id=${record.id} AND s.requirement=${requirement} AND s.revision=${expectedRevision}
        AND d.id=${keepEvidenceId} AND d.state='clean' AND d.sealed_data IS NOT NULL FOR SHARE OF s`)).rows[0];
    if (!current) throw new OnboardingError(409, "The saved document changed or is not cleared. Reopen this section.");
    evidenceRevision = Number(current.revision);
  }
  if (record.chef_id) requirePartnerDetails(requirement, data, Boolean(evidence || evidenceRevision));
  const change = record.approval_state === "active";
  let agreementIdentity: number | undefined;
  if (change) {
    if (!expectedRevision || !record.requirements.includes(requirement) || ["verified_mobile","agreement"].includes(requirement))
      throw new OnboardingError(409, "Use the dedicated verification or agreement flow.");
    const latest = (await tx.execute(sql`SELECT r.outcome,s.sealed_data->>'agreementIdentity' AS original
      FROM public.business_onboarding_submissions s LEFT JOIN public.business_onboarding_reviews r USING(case_id,requirement,revision)
      WHERE s.case_id=${record.id} AND s.requirement=${requirement} AND s.revision=${expectedRevision}`)).rows[0];
    if (!latest?.outcome) throw new OnboardingError(409, "A change is already awaiting review.");
    if (requirement === "legal_identity") {
      agreementIdentity = Number(latest.original ?? expectedRevision);
      const signed = await readSubmittedStep(tx, record.id, requirement, agreementIdentity);
      const proposed = stepData.legal_identity.parse(data);
      if (!retainsSignedParty(signed,proposed))
        throw new OnboardingError(409, "Changing the signed legal party requires a new agreement. Keep the original identity.");
    }
  }
  const details = JSON.stringify({ ...(change ? {profileChange:true,agreementIdentity} : {}), ...sealEvidence(Buffer.from(JSON.stringify(data)), "step:" + context), evidenceRevision });
  await tx.execute(sql`INSERT INTO public.business_onboarding_submissions(case_id,requirement,revision,sealed_data,submitted_by)
    VALUES (${record.id},${requirement},${revision},${details}::jsonb,${actor})`);
  if(evidence && r2Enabled()){
    const expiry = requirement==="fssai_standing" ? (data as {expiryDate?:string}).expiryDate : undefined;
    await persistDocument(tx,record,requirement,revision,actor,evidence,expiry);
  } else if (evidence) {
    if(process.env.RH_DOC_PROVIDER && process.env.RH_DOC_PROVIDER!=="database")
      throw new DocumentError("Document storage configuration needs review.",503);
    const sealed = JSON.stringify(sealEvidence(evidence.bytes, "document:" + context));
    await tx.execute(sql`INSERT INTO public.business_onboarding_evidence
      (id,case_id,requirement,revision,media_type,content_digest,sealed_data)
      VALUES (${randomUUID()},${record.id},${requirement},${revision},${evidence.mediaType},${digest(evidence.bytes)},${sealed}::jsonb)`);
  }
  return revision;
}

function stepUpload(requirement: string, evidence?: z.infer<typeof evidenceInput>) {
  const bytes = evidence && validateEvidenceUpload(evidence.content, evidence.mediaType,requirement==="menu_readiness" && evidence.mediaType!=="application/pdf"?5242880:2097152);
  if (evidence && !bytes) throw new OnboardingError(400, "Upload a valid PDF, JPEG or PNG up to 2 MB, or a kitchen photo up to 5 MB. Crop blank margins or export a smaller copy.");
  if (protectedProof.has(requirement) && !bytes) throw new OnboardingError(400, "This step requires supporting evidence.");
  if(evidence && bytes) validateInput(requirement,{mediaType:evidence.mediaType,bytes});
  return evidence && bytes ? { mediaType: evidence.mediaType, bytes } : undefined;
}

async function readSubmittedStep(tx: Tx, id: string, requirement: string, revision: number) {
  const { rows } = await tx.execute(sql`SELECT sealed_data FROM public.business_onboarding_submissions
    WHERE case_id=${id} AND requirement=${requirement} AND revision=${revision}`);
  const sealed = rows[0]?.sealed_data as Parameters<typeof openEvidence>[0] | undefined;
  return sealed && JSON.parse(openEvidence(sealed, `step:${id}:${requirement}:${revision}`).toString("utf8"));
}

async function applyAddress(tx:Tx,current:Case,data:unknown) {
  const kitchen = stepData.confirmed_kitchen.parse(data);
  const address = kitchen.kitchenAddress;
  if (!await pickupArea(tx, address.pincode)) throw new OnboardingError(409, "The kitchen pincode needs an active delivery area before activation.");
  const label = [address.building, address.street, address.area, address.city, address.pincode].join(", ");
  await tx.execute(sql`UPDATE public.chefs SET address=${label},
    address_building=${address.building},address_street=${address.street},address_area=${address.area},
    address_city=${address.city},address_pincode=${address.pincode},
    latitude=${kitchen.latitude},longitude=${kitchen.longitude},
    service_pincodes=COALESCE(service_pincodes,ARRAY[${address.pincode}]::text[])
    WHERE id=${current.chef_id}`);
}
async function applyPreorder(tx:Tx,current:Case,operationsData:Awaited<ReturnType<typeof readSubmittedStep>>){
  if (operationsData?.preorder && Object.keys(operationsData.preorder).length) {
    const preorder = operationsData.preorder;
    await tx.execute(sql`INSERT INTO public.chef_preorder_settings
      (chef_id,lunch_enabled,dinner_enabled,lunch_min_notice_hours,dinner_min_notice_hours,next_day_preorder_opens_at)
      VALUES (${current.chef_id},${preorder.lunchEnabled ?? false},${preorder.dinnerEnabled ?? false},
        ${preorder.lunchMinNoticeHours ?? 24},${preorder.dinnerMinNoticeHours ?? 12},${preorder.nextDayPreorderOpensAt ?? "22:00"})
      ON CONFLICT (chef_id) DO UPDATE SET
        lunch_enabled=COALESCE(${preorder.lunchEnabled ?? null},chef_preorder_settings.lunch_enabled),
        dinner_enabled=COALESCE(${preorder.dinnerEnabled ?? null},chef_preorder_settings.dinner_enabled),
        lunch_min_notice_hours=COALESCE(${preorder.lunchMinNoticeHours ?? null},chef_preorder_settings.lunch_min_notice_hours),
        dinner_min_notice_hours=COALESCE(${preorder.dinnerMinNoticeHours ?? null},chef_preorder_settings.dinner_min_notice_hours),
        next_day_preorder_opens_at=COALESCE(${preorder.nextDayPreorderOpensAt ?? null},chef_preorder_settings.next_day_preorder_opens_at),
        updated_at=now()`);
  }
}

async function pickupArea(tx: Tx, pincode: string) {
  const result = await tx.execute(sql`SELECT id FROM public.delivery_areas
    WHERE is_active AND EXISTS (SELECT 1 FROM unnest(pincodes) pincode WHERE btrim(pincode)=${pincode})
    LIMIT 1 FOR SHARE`);
  return Boolean(result.rows.length);
}

// Bind a decision to the exact submitted revisions, document bytes, reviews and accepted terms.
// Only the combined fingerprint leaves this query. No decrypted fields or R2 reads are needed.
async function decisionFingerprint(tx: Tx, record: Case, readiness: Readiness) {
  const { rows } = await tx.execute(sql`SELECT DISTINCT ON (s.requirement)
    s.requirement, s.revision, d.id, d.content_digest, d.state, r.outcome, r.reviewer_id, r.reference_digest
    FROM public.business_onboarding_submissions s
    ${submissionEvidenceJoin}
    LEFT JOIN public.business_onboarding_reviews r ON r.case_id=s.case_id AND r.requirement=s.requirement AND r.revision=s.revision
    WHERE s.case_id=${record.id} ORDER BY s.requirement, s.revision DESC`);
  return digest(JSON.stringify(["onboarding-v1",record.id,record.revision,record.approval_state,
    readiness.agreement?.content_digest,readiness.acceptedAt,rows]));
}

export async function passport(tx: Tx, record: Case, showRequests = false) {
  const stepRecords = (await tx.execute(sql`
    SELECT DISTINCT ON (s.requirement) s.requirement,s.revision,r.outcome,r.reviewer_id,s.sealed_data->>'agreementIdentity' AS original_identity,a.username AS reviewer_name,
      d.id AS evidence_id,d.state AS evidence_state,d.media_type AS evidence_media
    FROM public.business_onboarding_submissions s
    LEFT JOIN public.business_onboarding_reviews r USING(case_id,requirement,revision)
    ${submissionEvidenceJoin}
    LEFT JOIN public.admin_users a ON a.id=r.reviewer_id
    WHERE s.case_id=${record.id}
      AND (${showRequests} OR s.sealed_data->>'profileChange' IS NULL OR r.outcome='verified')
      ORDER BY s.requirement,s.revision DESC`)).rows;
  const identity = stepRecords.find(step => step.requirement === "legal_identity");
  const identityRevision = identity?.original_identity ?? identity?.revision ?? null;
  const retainAcceptedVersion = ["active", "suspended"].includes(record.approval_state);
  const scheduleInstalled = await agreementScheduleInstalled(tx);
  const lifecycle = scheduleInstalled && await agreementLifecycleInstalled(tx);
  const { rows } = await tx.execute(sql`SELECT v.id,v.version,v.terms,v.content_digest,v.effective_from,v.policy_reference,a.accepted_at
    FROM public.business_onboarding_agreement_versions v
    LEFT JOIN public.business_onboarding_acceptances a ON a.agreement_id=v.id AND a.case_id=${record.id}
      AND a.content_digest=v.content_digest AND a.identity_revision=${identityRevision}
    WHERE v.kind=${record.chef_id ? "partner" : "rider"} AND v.effective_from<=statement_timestamp()
      AND (${!retainAcceptedVersion} OR a.accepted_at IS NOT NULL)
      ${scheduleInstalled && !retainAcceptedVersion ? sql`AND NOT ${agreementCancelled(sql`v.id`, lifecycle)}` : sql``}
    ORDER BY v.effective_from DESC LIMIT 1`);
  const { accepted_at: recordedAcceptance = null, ...terms } = rows[0] ?? {};
  const agreement = rows.length && digest(String(terms.terms)) === terms.content_digest ? terms : undefined;
  const acceptedAt = agreement ? recordedAcceptance : null;
  const assisted = await hasAssistedIntake(tx, record.id);
  const mobile = stepRecords.find(value => value.requirement === "verified_mobile");
  const recordedPhone = assisted && mobile?.revision
    ? (await readSubmittedStep(tx, record.id, "verified_mobile", Number(mobile.revision)))?.mobile : undefined;
  const verifiedContact = !assisted || Boolean(recordedPhone && await matchesContact(tx, record, Number(mobile?.revision), recordedPhone));
  const steps = record.requirements.map(requirement => {
    const step = stepRecords.find(value => value.requirement === requirement);
    let status = String(step?.outcome ?? (step ? "submitted" : "missing"));
    if (requirement === "agreement") status = acceptedAt ? "verified" : "missing";
    const verifiedByOtp = requirement === "verified_mobile" && verifiedContact &&
      (isSelfRegistrationReview(step?.reviewer_id) || step?.reviewer_id === assistedOtpReviewer);
    if (assisted && requirement === "verified_mobile" && !verifiedByOtp) status = "missing";
    if (protectedProof.has(requirement) && step?.evidence_state !== "clean" && status === "verified" && !verifiedByOtp) status = "missing";
    return {
      requirement, status, revision: step?.revision ?? null,
      evidenceId: step?.evidence_id ?? null, evidenceState: step?.evidence_state ?? null, reviewer: step?.reviewer_id ?? null,
      evidenceMedia: step?.evidence_media ?? null, reviewerName: step?.reviewer_name ?? null, verifiedByOtp,
    };
  });
  const qa = await localQaState(tx, record.id, agreement?.id);
  return { steps, agreement, acceptedAt, assisted, ready: !qa && steps.every(step => step.status === "verified"),
    ...(qa ? { localQa: { ...qa, missing: missingLocalQaSteps(steps, Boolean(record.chef_id)) } } : {}) };
}

type Readiness = Awaited<ReturnType<typeof passport>>;
type DecisionPermission = "review" | "approve";

export async function onboardingActivationBlockers(tx: Tx, record: Case, readiness: Readiness, knownBilling?: string) {
  if (readiness.localQa) return [];
  const activationBlockers: string[] = [];
  if (record.chef_id && readiness.ready && ["approved","pending"].includes(record.approval_state)) {
    const blocker = partnerBillingBlocker(record.approval_state, knownBilling ?? await billingStatus(tx, record));
    if (blocker) activationBlockers.push(blocker);
    if (record.approval_state === "pending") return activationBlockers;
  }
  if (record.chef_id && readiness.steps.some(step => step.verifiedByOtp) && record.approval_state !== "active") {
    const location = readiness.steps.find(step => step.requirement === "confirmed_kitchen");
    const kitchen = location?.revision && await readSubmittedStep(tx, record.id, "confirmed_kitchen", Number(location.revision));
    if (!kitchen?.locationSource) activationBlockers.push("Ask the applicant to confirm their exact pickup pin.");
    else if (!await pickupArea(tx, kitchen.kitchenAddress.pincode)) activationBlockers.push("This kitchen needs an active delivery area for its pickup PIN code.");
    if (readiness.steps.some(step => isSelfRegistrationReview(step.reviewer))) {
      const { rows } = await tx.execute(sql`SELECT id FROM public.products p
      WHERE p.chef_id=${record.chef_id} AND to_jsonb(p)->>'partner_catalog_state'='published'
      AND p.image IS NOT NULL LIMIT 1`);
      if (!rows.length) activationBlockers.push("Approve at least one submitted dish with a food photo.");
    }
  }
  if (record.rider_id && readiness.steps.some(step => step.verifiedByOtp) && record.approval_state !== "active") {
    const area = readiness.steps.find(step => step.requirement === "service_area");
    const details = area?.revision && await readSubmittedStep(tx, record.id, "service_area", Number(area.revision));
    if (!details || !await riderServiceAreaSupported(tx, stepData.service_area.parse(details).pincodes)) {
      activationBlockers.push("Ask the rider to choose PIN codes in currently active delivery areas.");
    }
    if (!await riderCoverageInstalled(tx)) activationBlockers.push("Install and verify the existing Hybrid delivery coverage schema.");
  }
  return activationBlockers;
}

export async function hasDecisionPermission(tx: Tx, actor: string, permission: DecisionPermission) {
  const named = await currentNamedAccess(tx, actor, operationCapability[permission]);
  if (named !== null) return named;
  return (await tx.execute(sql`SELECT 1 FROM public.business_operations_permissions
    WHERE admin_id=${actor} AND permission=${permission}`)).rows.length > 0;
}

export async function onboardingDecisionContext(tx: Tx, record: Case, readiness: Readiness, options: {
  actor: string; qaWritable: boolean; qaBlocker?: string; activationBlockers?: string[]; permissions?: { review: boolean; approve: boolean };
}) {
  const { actor, qaWritable, activationBlockers = [] } = options;
  const qa = readiness.localQa;
  const [reviewGrant, approvalGrant] = options.permissions ? [options.permissions.review, options.permissions.approve] :
    await Promise.all([hasDecisionPermission(tx, actor, "review"), hasDecisionPermission(tx, actor, "approve")]);
  const pending = record.approval_state === "pending";
  const underReview = pending && record.state === "under_review";
  const submitted = pending && record.state === "submitted";
  const approved = qa ? qa.phase === "local_qa_approve" : ["approved", "active", "suspended"].includes(record.approval_state);
  const completed = qa ? qa.phase === "local_qa_activate" : record.approval_state === "active";
  const closed = record.state === "rejected" || completed;
  const reviewComplete = qa ? qa.phase !== "enrolled" : readiness.ready && underReview || approved;
  const preparers = readiness.assisted ? await assistedPreparers(tx, record.id) : [];
  const reviewerIds = qa ? (qa.reviewerId ? [qa.reviewerId] : []) :
    [...new Set([...preparers,
      ...readiness.steps.filter(step => !step.verifiedByOtp && typeof step.reviewer === "string").map(step => String(step.reviewer))])];
  const permission = closed || (!underReview && !submitted && !approved) ? undefined :
    underReview && reviewComplete || approved ? "onboarding.approve" : "onboarding.review";
  const independent = underReview && reviewComplete && !approved && !closed;
  const runtimeWritable = onboardingPilotEnabled() && (!qa || qaWritable);
  const readyToDecide = qa ? qa.missing.length === 0 && Boolean(readiness.agreement) : readiness.ready;
  const checkerReady = independent && readyToDecide && (!record.chef_id || !activationBlockers.length);
  const activeReady = (qa ? approved : record.approval_state === "approved") && !closed && readyToDecide && (qa || activationBlockers.length === 0);
  const blockedByMaker = independent && (reviewerIds.includes(actor) || (qa && !qa.reviewerId));
  const canApprove = Boolean(runtimeWritable && approvalGrant && checkerReady && !blockedByMaker);
  const canReview = runtimeWritable && reviewGrant && (submitted || (underReview && !reviewComplete && (!qa || readyToDecide)));
  const canActivate = Boolean(runtimeWritable && approvalGrant && activeReady);
  const canRequestCorrection = runtimeWritable && (managedChoices() || process.env.ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED === "true") && reviewGrant && !completed &&
    (underReview || (!qa && record.approval_state === "suspended" && record.state === "under_review"));
  const canReject = runtimeWritable && (managedChoices() || process.env.ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED === "true") && reviewGrant && underReview && !completed;
  let blocker: string | undefined;
  if (!closed) {
    if (!runtimeWritable) blocker = qa && !qaWritable ?
      options.qaBlocker ?? "QA decisions require the authorized local acceptance environment." : "The onboarding pilot is read-only here.";
    else if (permission === "onboarding.approve" && !approvalGrant) blocker = "Your roles need the Onboarding approval permission.";
    else if (permission === "onboarding.review" && !reviewGrant) blocker = "Your roles need the Onboarding review permission.";
    else if (blockedByMaker) blocker = preparers.includes(actor)
      ? "You prepared this application. A different authorized Admin must approve it."
      : "You recorded this review. A different authorized Admin must approve it, including when the reviewer is a Super Admin.";
    else if (qa && !readyToDecide) blocker = readiness.agreement ? "The applicant must complete the remaining QA checklist and accept the current agreement." : "An effective agreement must be available before the applicant can finish QA.";
    else if (independent && record.chef_id && activationBlockers.length) blocker = activationBlockers[0];
    else if (approved && !qa && activationBlockers.length) blocker = activationBlockers[0];
    else if (approved && !readyToDecide) blocker = "The application must meet the current readiness requirements before activation.";
    else if (!underReview && !submitted && !approved) blocker = "The applicant needs to submit the application or address the requested corrections.";
  }
  const stages = [
    { key: "application", label: "Application", complete: underReview || submitted || approved || closed || record.state === "needs_correction", detail: "Applicant submits the required information and accepts the current terms." },
    { key: "review", label: qa ? "QA review" : "Compliance review", complete: reviewComplete || completed, detail: qa ? "Review the synthetic QA checklist." : "Review the current evidence and readiness requirements." },
    { key: "approval", label: "Independent approval", complete: approved || completed, detail: "A different Admin with Onboarding approval can record this decision." },
    { key: "completion", label: qa ? "QA acceptance" : "Operational activation", complete: completed, detail: qa ? "Complete acceptance testing. Ordering, dispatch and payouts stay disabled." : "Activate only when the current readiness checks pass." },
  ];
  const current = stages.findIndex(stage => !stage.complete);
  const nextStep = record.state === "rejected" ? "Application closed following rejection." :
    completed ? qa ? "QA complete. This application stays ineligible for ordering, dispatch and payouts." : "The account is operational." :
    approved ? qa ? "An authorised Admin can record QA acceptance completion. The account stays inactive." :
      "Check the current readiness requirements, then record operational activation." :
    independent ? qa ? "After independent approval, an authorised Admin can complete QA acceptance." :
      "After independent approval, check readiness for operational activation." :
    submitted ? "Start review to move this application into the approval journey." :
    record.state === "needs_correction" ? "The applicant must address the requested corrections and resubmit." :
    underReview ? "Finish the review before routing the application for independent approval." :
    "The applicant must complete the checklist and submit.";
  return { permission, blocker, nextStep, independent, completed, reviewerIds, canApprove, canReview, canActivate,
    canRequestCorrection, canReject,
    stages: stages.map((stage, index) => ({ key: stage.key, label: stage.label, detail: stage.detail,
      status: stage.complete ? "completed" : index === current && record.state !== "rejected" ? "current" : "upcoming" })) };
}

export async function eligibleDecisionAdmins(tx: Tx, permission: string, excludedIds: string[]) {
  const legacyPermission = permission === "onboarding.approve" ? "approve" : "review";
  const { rows } = await tx.execute(sql`SELECT a.id,a.username AS name,a.role::text,
    coalesce((to_jsonb(a)->>'access_managed')::boolean,false) AS managed,
    EXISTS (SELECT 1 FROM public.business_operations_permissions p
      WHERE p.admin_id=a.id AND p.permission=${legacyPermission}) AS legacy
    FROM public.admin_users a WHERE (to_jsonb(a)->>'access_disabled_at') IS NULL
      AND a.role::text IN ('super_admin','manager','managed') ORDER BY a.username`);
  const managed = rows.some(row => row.managed);
  const roles = managed ? await accessRoles(tx) : [];
  const assignments = managed ? (await tx.execute(sql`SELECT admin_id,role_id FROM public.admin_access_assignments`)).rows : [];
  const candidates = rows.flatMap(row => {
    if (excludedIds.includes(String(row.id))) return [];
    const grants = row.managed ? effectiveAccess(roles, assignments.filter(item => item.admin_id === row.id).map(item => String(item.role_id))) : {};
    const sources = grants[permission] ?? (row.role === "super_admin" ? ["Super Admin"] : !row.managed && row.legacy ? ["Named onboarding access"] : []);
    return sources.length ? [{ id: String(row.id), name: String(row.name), roles: sources }] : [];
  });
  return { eligibleAdmins: candidates, assignedAdmins: candidates.filter(candidate => candidate.roles.some(role => role !== "Super Admin")) };
}

function canAcceptAgreement(record: Case) {
  return ["pending", "approved"].includes(record.approval_state) &&
    ["draft", "needs_correction", "submitted", "under_review"].includes(record.state);
}

function editable(record: Case) {
  if (!["draft", "needs_correction"].includes(record.state) || record.approval_state === "active") {
    throw new OnboardingError(409, "This application is awaiting review. Ask the reviewer for a correction request.");
  }
}

async function validateRiderStep(tx: Tx, requirement: string, data: unknown) {
  if (requirement === "service_area") await assertRiderServiceArea(tx, stepData.service_area.parse(data).pincodes);
  if (requirement === "age_eligibility") {
    const { dateOfBirth } = stepData.age_eligibility.parse(data);
    const result = await tx.execute(sql`SELECT
      ${dateOfBirth}::date <= (CURRENT_DATE - interval '18 years') AS eligible`);
    if (result.rows[0]?.eligible !== true) throw new OnboardingError(400, "The Rider must be at least 18 years old.");
  }
}

async function currentRiderAreas(tx: Tx) {
  return (await tx.execute(sql`SELECT d.id,d.name,available.pincodes,d.latitude,d.longitude
    FROM public.delivery_areas d CROSS JOIN LATERAL (
      SELECT array_agg(pin.code ORDER BY pin.code) AS pincodes FROM (${configuredAreaPincodes}) pin
    ) available WHERE d.is_active=true AND cardinality(available.pincodes)>0 ORDER BY d.name,d.id`)).rows;
}

export function registerBusinessReadinessRoutes(app: Express) {
  registerQaScanner(app);
  const admin = "/api/admin/business-operations/onboarding";
  const applicant = "/api/business-operations/application";
  const manager = requireAdminOrManager();

  app.get(admin + "/storage/usage",manager,endpoint(async(req,res)=>{
    if(req.admin?.role!=="super_admin")throw new OnboardingError(403,"Super Admin access required.");
    if(!r2Enabled())return res.json({enabled:false});
    return res.json({enabled:true,...await db.transaction(tx=>storageUsage(tx))});
  }));
  if(r2Enabled())setInterval(()=>void sweep().catch(()=>console.warn("Private document cleanup pending.")),3600000).unref();

  app.get(admin + "/riders/summary", manager, endpoint(async (_req, res) => {
    const counts = await db.transaction(async tx => {
      const { rows } = await tx.execute(sql`SELECT id,chef_id,rider_id,rider_mode,requirements,state,approval_state,revision,approved_by
        FROM public.business_onboarding_cases WHERE rider_id IS NOT NULL`);
      const result = { newApplications: 0, incomplete: 0, pendingVerification: 0, corrections: 0,
        ready: 0, awaitingActivation: 0, active: 0, closed: 0 };
      for (const row of rows) {
        const record = row as Case;
        if (record.approval_state === "suspended" || record.state === "rejected") result.closed++;
        else if (record.approval_state === "active") result.active++;
        else if (record.approval_state === "approved") result.awaitingActivation++;
        else if (record.state === "draft") result.incomplete++;
        else if (record.state === "submitted") result.newApplications++;
        else if (record.state === "needs_correction") result.corrections++;
        else if (record.state === "under_review") {
          if ((await passport(tx, record)).ready) result.ready++;
          else result.pendingVerification++;
        }
      }
      return result;
    });
    return res.json(counts);
  }));

  if (process.env.ROTIHAI_HOSTED_QA === "true") {
    app.post(admin + "/:id/qa-invitation-otp", manager, endpoint(async (req, res) => {
      if (!qaOtpAvailable() || req.admin?.role !== "super_admin" || req.admin.managed || !req.is("application/json"))
        throw new OnboardingError(403, "QA Super Admin access and Partner sign-in codes are required.");
      const id = parse(uuid, req.params.id);
      const { enabled, testPhone } = parse(z.object({ enabled: z.boolean(), testPhone: z.string().regex(/^[6-9]\d{9}$/).optional() }).strict(), req.body);
      const actor = req.admin.adminId;
      const phone = await db.transaction(async tx => {
        await permit(tx, actor, "invite", "onboarding.create");
        const record = await getCase(tx, id, true);
        if (!record.chef_id || !await hasAssistedIntake(tx, id))
          throw new OnboardingError(409, "Select an assisted Partner test application.");
        const saved = await contactPhone(tx, record);
        if (enabled) {
          await requirePendingQaPartner(tx, record);
          if (!saved && !testPhone) throw new OnboardingError(409, "Enter a QA test number for this application.");
        }
        await logEvent(tx, id, enabled ? "qa_invitation_otp_on" : "qa_invitation_otp_off", actor);
        return saved ?? testPhone;
      });
      return res.json(configureQaOtp(id, enabled ? phone : undefined));
    }));
  }

  app.get(admin + "/:id/readiness", manager, endpoint(async (req, res) => {
    const result = await db.transaction(async tx => {
      const record = await getCase(tx, parse(uuid, req.params.id), false);
      const timeline = await tx.execute(sql`SELECT e.id::text,e.action,
        CASE WHEN e.action=${assistedOtpAction} THEN 'Applicant' ELSE e.actor_id END AS actor_id,a.username AS actor,e.created_at
        FROM public.business_onboarding_security_events e LEFT JOIN public.admin_users a ON a.id=e.actor_id
        WHERE e.case_id=${record.id} AND e.action <> 'review_note' ORDER BY e.id DESC LIMIT 50`);
      const readiness = await passport(tx, record, record.approval_state === "active");
      let billingProfile:string|undefined;
      if(record.chef_id&&record.state!=="rejected"){
        billingProfile = await billingStatus(tx, record);
      }
      const hasIntake = readiness.assisted;
      const intakeAccess = (await currentNamedAccess(tx, req.admin!.adminId, "onboarding.create")) ??
        (await tx.execute(sql`SELECT 1 FROM public.business_operations_permissions
          WHERE admin_id=${req.admin!.adminId} AND permission='invite'`)).rows.length > 0;
      const activationBlockers = await onboardingActivationBlockers(tx, record, readiness, billingProfile);
      const reviewNotes: Record<string, string> = {};
      const noteAccess = (await currentNamedAccess(tx, req.admin!.adminId, "onboarding.review")) ?? (await tx.execute(sql`SELECT 1 FROM public.business_operations_permissions
        WHERE admin_id=${req.admin!.adminId} AND permission IN ('review','approve') LIMIT 1`)).rows.length > 0;
      if (noteAccess && onboardingPilotEnabled()) {
        const notes = (await tx.execute(sql`SELECT object_id FROM public.business_onboarding_security_events
          WHERE case_id=${record.id} AND action='review_note'`)).rows;
        const current = new Set(readiness.steps.map(step => step.requirement + ":" + step.revision));
        for (const row of notes) {
          const { requirement, revision, sealed } = JSON.parse(String(row.object_id));
          const key = requirement + ":" + revision;
          if (current.has(key)) reviewNotes[requirement] = openEvidence(sealed, "review-note:" + record.id + ":" + key).toString("utf8");
        }
      }
      const qaWritable = localQaEvidenceRequest(req);
      const journey = await onboardingDecisionContext(tx, record, readiness,
        { actor: req.admin!.adminId, qaWritable, qaBlocker: localQaDecisionBlocker(req), activationBlockers });
      const roster = journey.permission ? await eligibleDecisionAdmins(tx, journey.permission, journey.independent ? journey.reviewerIds : []) : {};
      const reviewHistory = readiness.localQa ? readiness.localQa.decisions.map(decision => ({
        name: decision.actor, at: decision.at, decision: decision.action, reference: decision.reference,
      })) : (await tx.execute(sql`SELECT a.username AS name,r.created_at AS at,r.outcome AS decision,r.requirement
        FROM public.business_onboarding_reviews r LEFT JOIN public.admin_users a ON a.id=r.reviewer_id
        WHERE r.case_id=${record.id} AND a.id IS NOT NULL ORDER BY r.created_at DESC LIMIT 100`)).rows;
      const caseDecisions = (await tx.execute(sql`SELECT a.username AS name,e.created_at AS at,e.action AS decision,
        e.reason,e.operation_id::text AS reference
        FROM public.business_onboarding_events e JOIN public.admin_users a ON a.id=e.actor_id
        WHERE e.case_id=${record.id} AND e.action IN ('start_review','request_correction','reject') ORDER BY e.revision DESC LIMIT 25`)).rows;
      const approvals = (await tx.execute(sql`SELECT a.username AS name,e.created_at AS at,e.action AS decision,e.object_id AS reference
        FROM public.business_onboarding_security_events e JOIN public.admin_users a ON a.id=e.actor_id
        WHERE e.case_id=${record.id} AND e.action IN ('application_approved','application_active','application_suspended')
        ORDER BY e.id DESC LIMIT 25`)).rows;
      return { state: record.state, revision: record.revision, approvalState: record.approval_state, ...readiness,
        billingProfile,
        decisionFingerprint: readiness.ready ? await decisionFingerprint(tx, record, readiness) : undefined,
        guide: guide(Boolean(record.rider_id),readiness.steps,record.state,record.approval_state),
        ...(hasIntake && record.chef_id && intakeAccess && req.admin?.role === "super_admin" && !req.admin.managed && qaOtpAvailable()
          ? { qaOtpUntil: qaOtpExpiry(record.id), needsTestPhone: !await contactPhone(tx, record) } : {}),
        assistedIntake: { active: hasIntake, canRequestChange: intakeAccess && onboardingPilotEnabled() && !readiness.localQa && record.approval_state === "active", canEdit: intakeAccess && onboardingPilotEnabled() && !readiness.localQa &&
          ["draft", "needs_correction"].includes(record.state) && record.approval_state === "pending" &&
          (hasIntake || !readiness.acceptedAt) },
        activationBlockers, timeline: timeline.rows, reviewNotes,
        approvalJourney: { ...journey, ...roster,
          reviewers: [...reviewHistory, ...caseDecisions, ...approvals].sort((a, b) => Date.parse(String(b.at)) - Date.parse(String(a.at))) },
        ...(readiness.localQa ? { localQa: { ...readiness.localQa, writable: qaWritable } } : {}) };
    });
    return res.json(result);
  }));

  if (!onboardingPilotEnabled()) {
    if (process.env.ROTIHAI_HOSTED_QA==="true" && !managedChoices()) {
      const late=Router();
      app.use(late);
      onBusinessSetup(()=>{if(onboardingPilotEnabled()) installApplications(late as unknown as Express);});
    }
    return;
  }
  installApplications(app);
  function installApplications(app:Express) {
  for (const kind of ["partner", "rider"] as const) {
    async function intakeOtpTarget(tx: Tx, req: Request, lock = false, consumedTestPhone?: string) {
      const invite = await currentInvite(tx, req);
      const record = await getCase(tx, invite.caseId, lock);
      if (lock) await currentInvite(tx, req);
      if (invite.ownerSession || Boolean(record.rider_id) !== (kind === "rider") || !await hasAssistedIntake(tx, record.id)) {
        throw new OtpError(403, "Open the invitation for this applicant to verify their mobile number.");
      }
      const saved = await contactPhone(tx, record);
      const phone = saved ?? (kind === "partner" && qaOtpAvailable() ? consumedTestPhone ?? qaTestContact(record.id) : undefined);
      if (!phone) throw new OtpError(409, "Ask RotiHai to check the mobile number on this application.");
      return { record, phone, testOnly: !saved, caseId: record.id, scope: invite.tokenDigest };
    }
    async function ownerPhoneTarget(tx: Tx, req: Request, phone: string, lock = false) {
      const invite = await currentInvite(tx, req);
      const record = await getCase(tx, invite.caseId, lock);
      if (lock) await currentInvite(tx, req);
      if (!invite.ownerSession || Boolean(record.rider_id) !== (kind === "rider") || await hasAssistedIntake(tx, record.id)) {
        throw new OtpError(403, "Sign in to your own application to verify your mobile number.");
      }
      editable(record);
      const saved = await contactPhone(tx, record);
      if (saved && saved !== phone) throw new OtpError(409, "Use the mobile number already on your application.");
      return { record, phone, saved, scope: "owner-phone:" + invite.tokenDigest, actor: invite.tokenDigest };
    }

    registerPartnerSelfOnboarding(app, kind, {
      target: req => db.transaction(tx => intakeOtpTarget(tx, req)),
      verified: (req, phone, scope, test) => db.transaction(async tx => {
        const target = await intakeOtpTarget(tx, req, true, test ? phone : undefined);
        if (phone !== target.phone || scope !== target.scope) throw new OtpError(409, "Your application changed. Request a new code.");
        const { record } = target;
        if (test) {
          await requirePendingQaPartner(tx, record);
          await logEvent(tx, record.id, "qa_invitation_otp_used", "qa_test");
        }
        const latest = (await tx.execute(sql`SELECT s.revision,r.reviewer_id FROM public.business_onboarding_submissions s
          LEFT JOIN public.business_onboarding_reviews r USING(case_id,requirement,revision)
          WHERE s.case_id=${record.id} AND s.requirement='verified_mobile' ORDER BY s.revision DESC LIMIT 1`)).rows[0];
        const existingPhone = latest && (await readSubmittedStep(tx, record.id, "verified_mobile", Number(latest.revision)))?.mobile;
        let revision = Number(latest?.revision ?? 0);
        if ((latest?.reviewer_id !== assistedOtpReviewer && !isSelfRegistrationReview(latest?.reviewer_id)) || existingPhone !== phone) {
          editable(record);
          revision = await saveApplicationStep(tx, record, "verified_mobile", { mobile: phone }, scope);
          await tx.execute(sql`INSERT INTO public.business_onboarding_reviews
            (case_id,requirement,revision,outcome,provenance,reference_digest,reviewer_id)
            VALUES (${record.id},'verified_mobile',${revision},'verified','operational_review',${scope},${assistedOtpReviewer})`);
        }
        if (test && target.testOnly) await logEvent(tx, record.id, "qa_invitation_test_contact", "qa_test", String(revision));
        await logEvent(tx, record.id, assistedOtpAction, scope, String(revision));
      }),
    }, {
      target: (req, phone) => db.transaction(tx => ownerPhoneTarget(tx, req, phone)),
      verified: (req, phone, scope) => db.transaction(async tx => {
        const { record, saved, scope: expectedScope, actor } = await ownerPhoneTarget(tx, req, phone, true);
        if (scope !== expectedScope) throw new OtpError(409, "Your application changed. Request a new code.");
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"onboarding:" + kind + ":" + phone},0))`);
        const table = record.chef_id ? sql`public.chefs` : sql`public.delivery_personnel`;
        const subject = record.chef_id ?? record.rider_id;
        const duplicates = await tx.execute(sql`SELECT 1 FROM ${table} WHERE id<>${subject}
          AND regexp_replace(phone,'[^0-9]','','g') IN (${phone},${"91" + phone}) LIMIT 1`);
        if (duplicates.rows.length) throw new OtpError(409, "This number is already registered. Contact RotiHai for help.");
        if (!saved) {
          const updated = await tx.execute(sql`UPDATE ${table} SET phone=${phone} WHERE id=${subject} AND phone IS NULL RETURNING id`);
          if (!updated.rows.length) throw new OtpError(409, "Ask RotiHai to check the mobile number on this application.");
        }
        const latest = (await tx.execute(sql`SELECT s.revision,r.reviewer_id,r.outcome FROM public.business_onboarding_submissions s
          LEFT JOIN public.business_onboarding_reviews r USING(case_id,requirement,revision)
          WHERE s.case_id=${record.id} AND s.requirement='verified_mobile' ORDER BY s.revision DESC LIMIT 1`)).rows[0];
        if (latest?.outcome === "verified" && isSelfRegistrationReview(latest.reviewer_id) &&
            (await readSubmittedStep(tx, record.id, "verified_mobile", Number(latest.revision)))?.mobile === phone) return;
        const revision = await saveApplicationStep(tx, record, "verified_mobile", { mobile: phone }, actor);
        await tx.execute(sql`INSERT INTO public.business_onboarding_reviews
          (case_id,requirement,revision,outcome,provenance,reference_digest,reviewer_id)
          VALUES (${record.id},'verified_mobile',${revision},'verified','operational_review',${digest(req.body.challenge)},
            ${record.chef_id ? providerReviewer : riderProviderReviewer})`);
        await logEvent(tx, record.id, "self_service_phone_verified", actor, String(revision));
      }),
    });
  }

  app.put(admin + "/:id/assisted/steps/:requirement", manager, endpoint(async (req, res) => {
    const id = parse(uuid, req.params.id);
    const requirement = req.params.requirement;
    if (requirement === "verified_mobile" || requirement === "agreement") {
      throw new OnboardingError(403, "The applicant must verify their mobile number and accept the agreement.");
    }
    if (!Object.hasOwn(stepData, requirement)) throw new OnboardingError(404, "Application step not found.");
    const input = parse(z.object({
      profileChange:z.literal(true).optional(), authorized: z.literal(true), data: stepData[requirement], expectedRevision: z.number().int().nonnegative(),
      evidence: evidenceInput.optional(), keepEvidenceId: uuid.optional(),
    }).strict(), req.body);
    if (input.keepEvidenceId && input.evidence) throw new OnboardingError(400, "Choose either the saved document or its replacement.");
    const evidence = input.keepEvidenceId ? undefined : stepUpload(requirement, input.evidence);
    const actor = req.admin!.adminId;
    const revision = await db.transaction(async tx => {
      await permit(tx, actor, "invite", "onboarding.create");
      const record = await getCase(tx, id, true);
      const changing = record.approval_state === "active" && input.profileChange;
      if (!changing) editable(record);
      if (changing) await permit(tx,actor,"read_evidence");
      if ((!changing && record.approval_state !== "pending") || await localQaState(tx, id)) {
        throw new OnboardingError(409, "Assisted intake is unavailable for this application.");
      }
      if (!record.requirements.includes(requirement)) throw new OnboardingError(404, "Application step not found.");
      if (!changing && (requirement === "legal_identity" || !await hasAssistedIntake(tx, id))) {
        const accepted = await tx.execute(sql`SELECT 1 FROM public.business_onboarding_acceptances WHERE case_id=${id} LIMIT 1`);
        if (accepted.rows.length) throw new OnboardingError(409, "The applicant has already accepted terms. Ask them to make this correction in their application.");
      }
      if (record.rider_id) await validateRiderStep(tx, requirement, input.data);
      if (input.keepEvidenceId) await permit(tx, actor, "read_evidence");
      const number = await saveApplicationStep(tx, record, requirement, input.data, actor, input.expectedRevision, evidence, input.keepEvidenceId);
      await logEvent(tx, id, changing ? "profile_change_requested" : assistedSavedAction, actor, requirement + ":" + number);
      return number;
    });
    return res.json({ revision, status: evidence ? (r2Enabled() && workerConfigured() ? "clean" : "quarantined") : "submitted" });
  }));
  app.get(admin + "/:id/assisted/service-areas", manager, endpoint(async (req, res) => {
    const areas = await db.transaction(async tx => {
      await permit(tx, req.admin!.adminId, "invite", "onboarding.create");
      const record = await getCase(tx, parse(uuid, req.params.id), false);
      if (!record.rider_id) throw new OnboardingError(404, "Delivery areas are available for riders.");
      return currentRiderAreas(tx);
    });
    return res.json(areas);
  }));

  app.get(applicant + "/service-areas", endpoint(async (req, res) => {
    const areas = await db.transaction(async tx => {
      const invite = await currentInvite(tx, req);
      const record = await getCase(tx, invite.caseId, false);
      if (!record.rider_id) throw new OnboardingError(404, "Delivery areas are available for riders.");
      return currentRiderAreas(tx);
    });
    return res.json(areas);
  }));
  registerPartnerCatalogDrafts(app, async (tx, req, write) => {
    try {
      const invite = await currentInvite(tx, req);
      const record = await getCase(tx, invite.caseId, write);
      if (write) await currentInvite(tx, req);
      await requireIntakeOtp(tx, record, invite);
      if (!record.chef_id) throw new OtpError(404, "This application has no kitchen menu.");
      return {
        chefId: record.chef_id, caseId: record.id,
        editable: record.approval_state === "active" ? invite.ownerSession
          : ["draft", "needs_correction"].includes(record.state) && record.approval_state === "pending",
      };
    } catch (error) {
      if (error instanceof OnboardingError) throw new OtpError(error.status, error.message);
      throw error;
    }
  }, async (tx, adminId) => {
    try { await permit(tx, adminId, "approve"); }
    catch (error) {
      if (error instanceof OnboardingError) throw new OtpError(error.status, error.message);
      throw error;
    }
  });

  app.get("/api/partner/onboarding/readiness", requirePartner(), endpoint(async (req, res) => {
    const chefId = (req as AuthenticatedPartnerRequest).partner?.chefId;
    if (!chefId) throw new OnboardingError(401, "A Partner session is required.");
    const application = await db.transaction(async tx => {
      const latest = (await tx.execute(sql`SELECT id FROM public.business_onboarding_cases
        WHERE chef_id=${chefId} ORDER BY updated_at DESC,id DESC LIMIT 1`)).rows[0];
      if (!latest) return null;
      const record = await getCase(tx, String(latest.id), false);
      const { steps } = await passport(tx, record);
      return { state: record.state, approvalState: record.approval_state, steps: steps.map(({ requirement,status }) => ({ requirement,status })) };
    });
    return res.json({ application });
  }));

  app.post(admin + "/agreements", manager, endpoint(async (req, res) => {
    if(!businessOn("agreements")) throw new OnboardingError(409,"Agreement changes are paused.");
    const input = parse(z.object({ kind: z.enum(["partner","rider"]), version: z.number().int().positive(),
      terms: z.string().trim().min(40).max(20000), effectiveFrom: z.string().datetime({ offset: true }),
      policy: z.object({ id: uuid, version: z.number().int().positive() }).strict().optional(),
    }).strict(), req.body);
    const actor = req.admin!.adminId;
    const agreementId = randomUUID();
    await db.transaction(async tx => {
      await permit(tx, actor, "approve", "agreements.publish");
      await lockAgreementSchedule(tx, input.kind);
      if (await agreementWorkflowInstalled(tx)) {
        throw new OnboardingError(409, "Use the Agreements workspace to submit, approve and publish these terms.");
      }
      if (input.policy) {
        const approved = await tx.execute(sql`SELECT 1 FROM public.hybrid_delivery_policy_revisions
          WHERE policy_id=${input.policy.id} AND version=${input.policy.version} AND status='approved'
            AND effective_at<=${input.effectiveFrom}::timestamptz`);
        if (!approved.rows.length) throw new OnboardingError(409, "Use an approved Hybrid Delivery policy revision.");
      }
      const policyReference = input.policy ? input.policy.id + ":" + input.policy.version : null;
      const inserted = await tx.execute(sql`INSERT INTO public.business_onboarding_agreement_versions
        (id,kind,version,terms,content_digest,effective_from,approved_by,policy_reference)
        VALUES(${agreementId},${input.kind},${input.version},${input.terms},${digest(input.terms)},
          ${input.effectiveFrom},${actor},${policyReference}) ON CONFLICT DO NOTHING RETURNING id`);
      if (!inserted.rows.length) throw new OnboardingError(409, "This version or effective date already exists.");
    });
    return res.status(201).json({ id: agreementId, version: input.version });
  }));

  app.post(admin + "/:id/invite", manager, endpoint(async (req, res) => {
    const id = parse(uuid, req.params.id);
    const token = randomBytes(32).toString("hex");
    const actor = req.admin!.adminId;
    await db.transaction(async tx => {
      await permit(tx, actor, "invite");
      const record = await getCase(tx, id, true);
      editable(record);
      await tx.execute(sql`UPDATE public.business_onboarding_invites SET revoked_at=CURRENT_TIMESTAMP
        WHERE case_id=${id} AND revoked_at IS NULL AND issued_by NOT LIKE 'partner:%' AND issued_by NOT LIKE 'handoff:%' AND issued_by NOT LIKE 'rider:%'`);
      await tx.execute(sql`INSERT INTO public.business_onboarding_invites(token_digest,case_id,issued_by,expires_at)
        VALUES(${digest(token)},${id},${actor},CURRENT_TIMESTAMP+interval '48 hours')`);
      await logEvent(tx, id, "invite_issued", actor);
    });
    return res.status(201).json({ token, expiresInHours: 48 });
  }));

  app.get(applicant, endpoint(async (req, res) => {
    const data = await db.transaction(async tx => {
      const invite = await currentInvite(tx, req);
      const record = await getCase(tx, invite.caseId, false);
      const assisted = await hasAssistedIntake(tx, record.id);
      if (assisted && !await phoneVerifiedForIntake(tx, record, invite)) {
        return { caseId: record.id, kind: record.chef_id ? "partner" : "rider", state: record.state,
          approvalState: record.approval_state, ready: false, steps: [], acceptedAt: null, intakeOtpRequired: true };
      }
      const canRequestChange = invite.ownerSession && record.approval_state === "active" && !await localQaState(tx,record.id);
      const result = await passport(tx, record,canRequestChange);
      const correction = record.state === "needs_correction"
        ? (await tx.execute(sql`SELECT reason FROM public.business_onboarding_events
            WHERE case_id=${record.id} AND action='request_correction' ORDER BY revision DESC LIMIT 1`)).rows[0]?.reason
        : null;
      const kitchenStep = result.steps.find(step => step.requirement === "confirmed_kitchen");
      const kitchen = kitchenStep?.revision
        ? await readSubmittedStep(tx, record.id, "confirmed_kitchen", Number(kitchenStep.revision))
        : null;
      const supportedPickup = kitchen?.locationSource && kitchen?.kitchenAddress?.pincode
        ? await pickupArea(tx, kitchen.kitchenAddress.pincode) : null;
      const chef = record.chef_id
        ? (await tx.execute(sql`SELECT h.chef_type,h.name,p.email FROM public.chefs h
          LEFT JOIN public.partner_users p ON p.chef_id=h.id WHERE h.id=${record.chef_id}`)).rows[0] : null;
      const suggestedProfile = invite.ownerSession && chef?.name && chef?.email
        ? { publicName: chef.name, email: chef.email } : null;
      const menuSubmitted = record.chef_id && result.steps.some(step => isSelfRegistrationReview(step.reviewer))
        ? (await tx.execute(sql`SELECT EXISTS (SELECT 1 FROM public.products p WHERE p.chef_id=${record.chef_id}
          AND (to_jsonb(p)->>'partner_catalog_state'='published'
            OR to_jsonb(p)->'partner_catalog_pending'->>'state'='submitted'
            OR (${Boolean(result.localQa)} AND to_jsonb(p)->'partner_catalog_pending' ? 'photo'))) AS ready`)).rows[0]?.ready === true
        : null;
      const qaEnabled = invite.ownerSession && localQaEvidenceRequest(req) && await localQaInstalled(tx);
      const qaEligible = qaEnabled && !assisted &&
        result.steps.some(step => isSelfRegistrationReview(step.reviewer)) && Boolean(await eligibleLocalQaSubject(tx, record));
      return {
        canRequestChange, caseId: record.id, kind: record.chef_id ? "partner" : "rider", mode: record.rider_mode, state: record.state,
        approvalState: record.approval_state, ready: result.ready, agreement: result.agreement, businessType: chef?.chef_type,
        correction, timeline: await applicantOnboardingTimeline(tx, record.id), supportedPickup, menuSubmitted, suggestedProfile, assisted,
        canVerifyMobile: invite.ownerSession && !assisted && record.approval_state === "pending" &&
          ["draft", "needs_correction"].includes(record.state) && result.steps.some(step => step.requirement === "verified_mobile" && !step.verifiedByOtp),
        signedCopyAllowed:r2Enabled() && !result.localQa, acceptedAt: result.acceptedAt, canAcceptAgreement: canAcceptAgreement(record) && result.steps.some(step => step.requirement === "agreement"),
        localQa: result.localQa ? { enrolled: true, enabled: qaEligible, steps: localQaRequiredSteps(Boolean(record.chef_id)),
          missing: result.localQa.missing, phase: result.localQa.phase }
          : qaEligible ? { enabled: true, enrolled: false } : undefined,
        steps: result.steps.map(({ requirement, status, evidenceState, revision, verifiedByOtp }) =>
          ({ requirement, status, evidenceState, revision, verifiedByOtp })),
      };
    });
    return res.json(data);
  }));

  app.get(applicant + "/steps/:requirement", endpoint(async (req, res) => {
    const result = await db.transaction(async tx => {
      const invite = await currentInvite(tx, req);
      const record = await getCase(tx, invite.caseId, false);
      await requireIntakeOtp(tx, record, invite);
      const { steps } = await passport(tx, record, invite.ownerSession && record.approval_state === "active");
      const step = steps.find(value => value.requirement === req.params.requirement);
      if (!step) throw new OnboardingError(404, "Application step not found.");
      if (!step.revision) return { data: {}, masked: {} };
      const data = await readSubmittedStep(tx, record.id, step.requirement, Number(step.revision)) ?? {};
      const masked: Record<string, string> = {};
      for (const key of ["account", "pan", "gstin", "mobile", "number", "ifsc"]) {
        if (typeof data[key] === "string") {
          masked[key] = "•••• " + data[key].slice(-4);
          delete data[key];
        }
      }
      return { data, masked };
    });
    return res.json(result);
  }));

  app.put(applicant + "/steps/:requirement", endpoint(async (req, res) => {
    const requirement = req.params.requirement;
    if (!Object.hasOwn(stepData, requirement)) throw new OnboardingError(404, "Application step not found.");
    const input = parse(z.object({
      profileChange:z.literal(true).optional(), consent: z.literal(true), data: stepData[requirement],
      expectedRevision: z.number().int().nonnegative().optional(),
      evidence: evidenceInput.optional(),
    }).strict(), req.body);
    const evidence = stepUpload(requirement, input.evidence);

    const result = await db.transaction(async tx => {
      const invite = await currentInvite(tx, req);
      const record = await getCase(tx, invite.caseId, true);
      await currentInvite(tx, req);
      if (!(record.approval_state === "active" && invite.ownerSession && input.profileChange && !await localQaState(tx,record.id))) editable(record);
      await requireIntakeOtp(tx, record, invite);
      if (!record.requirements.includes(requirement)) throw new OnboardingError(404, "Application step not found.");
      if (await localQaState(tx, record.id) && (!localQaEvidenceRequest(req) || !invite.ownerSession || protectedProof.has(requirement))) {
        throw new OnboardingError(403, "This local QA case uses only its generated identity evidence and non-sensitive test steps.");
      }
      if (requirement === "verified_mobile" && (await tx.execute(sql`SELECT 1 FROM public.business_onboarding_reviews
        WHERE case_id=${record.id} AND requirement='verified_mobile' AND reviewer_id IN (${providerReviewer},${riderProviderReviewer},${assistedOtpReviewer})`)).rows.length) {
        throw new OnboardingError(409, "This number was already verified by OTP.");
      }
      if (record.rider_id && (invite.ownerSession || req.query.kind === "rider" || await hasAssistedIntake(tx, record.id))) {
        await validateRiderStep(tx, requirement, input.data);
      }
      const revision = await saveApplicationStep(tx, record, requirement, input.data, invite.tokenDigest, input.expectedRevision, evidence);
      await logEvent(tx, record.id, "applicant_step_saved_with_consent", invite.tokenDigest, requirement + ":" + revision);
      return { revision, status: evidence ? (r2Enabled() && workerConfigured() ? "clean" : "quarantined") : "submitted" };
    });
    return res.json(result);
  }));

  app.post(applicant + "/local-qa/identity", endpoint(async (req, res) => {
    if (r2Enabled() || !localQaEvidenceRequest(req)) throw new OnboardingError(404, "Local QA evidence is unavailable.");
    parse(z.object({ confirmed: z.literal(true) }).strict(), req.body);
    await db.transaction(async tx => {
      if (!await localQaInstalled(tx)) throw new OnboardingError(503, "Apply the reviewed local QA onboarding migration first.");
      const invite = await currentInvite(tx, req);
      if (!invite.ownerSession) throw new OnboardingError(403, "Sign in as the authorized synthetic applicant.");
      const record = await getCase(tx, invite.caseId, true);
      if (await hasAssistedIntake(tx, record.id)) throw new OnboardingError(403, "This assisted application uses reviewed applicant evidence.");
      await currentInvite(tx, req);
      const name = await eligibleLocalQaSubject(tx, record, true);
      if (!name) throw new OnboardingError(403, "Local QA evidence is limited to allowlisted numbers and clearly labeled QA applicants.");
      if (await localQaState(tx, record.id)) return;
      if (record.state !== "draft" || record.approval_state !== "pending" || !record.requirements.includes("legal_identity")) {
        throw new OnboardingError(409, "Local QA enrollment requires a pending application draft.");
      }
      const { rows } = await tx.execute(sql`SELECT EXISTS (SELECT 1 FROM public.business_onboarding_reviews WHERE case_id=${record.id}
          AND requirement='verified_mobile' AND reviewer_id=${record.chef_id ? providerReviewer : riderProviderReviewer} AND outcome='verified') AS verified,
        EXISTS (SELECT 1 FROM public.business_onboarding_submissions WHERE case_id=${record.id}
          AND requirement IN ('legal_identity','bank_beneficiary','fssai_standing','age_eligibility')) AS existing_private_data`);
      if (rows[0]?.verified !== true || rows[0]?.existing_private_data !== false) {
        throw new OnboardingError(409, "Use an OTP-verified test draft before submitting identity, regulatory, or bank documents.");
      }
      const context = `${record.id}:legal_identity:1`;
      const data = sealEvidence(Buffer.from(JSON.stringify({ legalName: name })), "step:" + context);
      const pdf = localQaIdentityPdf(record.id);
      const evidenceId = randomUUID();
      await tx.execute(sql`INSERT INTO public.business_onboarding_local_qa(case_id) VALUES (${record.id})`);
      await tx.execute(sql`INSERT INTO public.business_onboarding_submissions(case_id,requirement,revision,sealed_data,submitted_by)
        VALUES (${record.id},'legal_identity',1,${JSON.stringify(data)}::jsonb,${invite.tokenDigest})`);
      await tx.execute(sql`INSERT INTO public.business_onboarding_evidence (id,case_id,requirement,revision,media_type,content_digest,sealed_data)
        VALUES (${evidenceId},${record.id},'legal_identity',1,'application/pdf',${digest(pdf)},${JSON.stringify(sealEvidence(pdf, "document:" + context))}::jsonb)`);
      await logEvent(tx, record.id, "local_qa_identity_evidence_saved", invite.tokenDigest, evidenceId);
    });
    return res.json({ enrolled: true });
  }));

  app.post(applicant + "/agreement", endpoint(async (req, res) => {
    if(!businessOn("agreements")) throw new OnboardingError(409,"Agreement changes are paused.");
    const input = parse(z.object({ id: uuid, digest: checksum, accepted: z.literal(true), evidence:evidenceInput.optional(), identityRevision: z.number().int().positive().optional() }).strict(), req.body);
    await db.transaction(async tx => {
      const invite = await currentInvite(tx, req);
      const record = await getCase(tx, invite.caseId, true);
      await currentInvite(tx, req);
      await requireIntakeOtp(tx, record, invite);
      if (!canAcceptAgreement(record) || !record.requirements.includes("agreement")) {
        throw new OnboardingError(409, "This application is not open for agreement acceptance.");
      }
      await lockAgreementSchedule(tx, record.chef_id ? "partner" : "rider", true);
      const { agreement, steps, localQa } = await passport(tx, record);
      if (localQa && (!localQaEvidenceRequest(req) || !invite.ownerSession)) throw new OnboardingError(403, "Use the local QA application to accept these terms.");
      const identity = steps.find(step => step.requirement === "legal_identity");
      if (!identity?.revision) throw new OnboardingError(409, "Save your legal identity before accepting the terms.");
      if (input.identityRevision !== undefined && identity.revision !== input.identityRevision) {
        throw new OnboardingError(409, "Your legal identity changed. Review the terms and confirm again.");
      }
      if (!agreement || agreement.id !== input.id || agreement.content_digest !== input.digest) {
        throw new OnboardingError(409, "The agreement has changed. Review the current version.");
      }
      const saved = await tx.execute(sql`INSERT INTO public.business_onboarding_acceptances
        (case_id,agreement_id,content_digest,signer_invite,identity_revision,method,accepted_at)
        VALUES(${record.id},${input.id},${input.digest},${invite.tokenDigest},${identity.revision},'invited_electronic_acceptance',statement_timestamp())
        ON CONFLICT DO NOTHING RETURNING agreement_id`);
      if(input.evidence){
        if(!r2Enabled()||localQa||input.evidence.mediaType!=="application/pdf"||!saved.rows.length)
          throw new OnboardingError(409,"Attach a PDF only when accepting a new agreement.");
        const copy=stepUpload("agreement",input.evidence);
        await saveApplicationStep(tx,record,"agreement",{agreementId:input.id,digest:input.digest},invite.tokenDigest,undefined,copy);
        await logEvent(tx,record.id,"agreement_copy_uploaded",invite.tokenDigest,input.id);
      }
      if (saved.rows.length) await logEvent(tx, record.id, "agreement_accepted", invite.tokenDigest, input.id);
    });
    return res.json({ accepted: true });
  }));

  app.post(applicant + "/submit", endpoint(async (req, res) => {
    await db.transaction(async tx => {
      const invite = await currentInvite(tx, req);
      const record = await getCase(tx, invite.caseId, true);
      await currentInvite(tx, req);
      await requireIntakeOtp(tx, record, invite);
      if (record.state === "submitted") return;
      editable(record);
      const { steps, localQa, assisted } = await passport(tx, record);
      if (localQa && (!localQaEvidenceRequest(req) || !invite.ownerSession)) {
        throw new OnboardingError(403, "Use the local QA application to submit this test case.");
      }
      if (localQa ? localQa.missing.length : steps.some(step => assisted
        ? !["submitted", "verified"].includes(step.status) : step.status === "missing")) {
        throw new OnboardingError(409, "Complete every required step.");
      }
      if (record.chef_id && !localQa) {
        for (const key of ["legal_identity","tax_profile"]) {
          const entry = steps.find(step => step.requirement === key);
          const data = entry?.revision && await readSubmittedStep(tx, record.id, key, Number(entry.revision));
          requirePartnerDetails(key, data, Boolean(entry?.evidenceId));
        }
      }
      if (record.chef_id && steps.some(step => isSelfRegistrationReview(step.reviewer))) {
        const dishes = (await tx.execute(sql`SELECT id FROM public.products p WHERE p.chef_id=${record.chef_id}
          AND (to_jsonb(p)->>'partner_catalog_state'='published'
            OR to_jsonb(p)->'partner_catalog_pending'->>'state'='submitted'
            OR (${Boolean(localQa)} AND to_jsonb(p)->'partner_catalog_pending' ? 'photo')) LIMIT 1`)).rows;
        if (!dishes.length) throw new OnboardingError(409, "Send at least one dish for review before submitting.");
      }
      await tx.execute(sql`UPDATE public.business_onboarding_cases SET state='submitted',revision=revision+1,
        updated_at=CURRENT_TIMESTAMP WHERE id=${record.id}`);
      await tx.execute(sql`INSERT INTO public.business_onboarding_events
        (case_id,revision,action,from_state,to_state,actor_id,operation_id)
        VALUES(${record.id},${record.revision+1},'submit',${record.state},'submitted',${invite.tokenDigest},${randomUUID()})`);
      if (localQa) await logEvent(tx, record.id, "local_qa_application_submitted", invite.tokenDigest);
    });
    return res.json({ submitted: true });
  }));

  for (const permission of ["review", "approve"] as const) {
    app.post(admin + "/:id/local-qa/" + (permission === "review" ? "review" : "activation"), manager, endpoint(async (req, res) => {
      if (!localQaEvidenceRequest(req)) throw new OnboardingError(404, "Local QA decisions are unavailable.");
      const id = parse(uuid, req.params.id);
      const { action, reference } = parse(z.object({
        action: z.enum(["local_qa_review", "local_qa_approve", "local_qa_activate"]),
        reference: z.string().trim().min(3).max(180).optional(),
      }).strict(), req.body);
      const decisionReference = reference ?? "QA-" + randomUUID();
      if ((permission === "review") !== (action === "local_qa_review")) throw new OnboardingError(400, "Open the matching QA decision.");
      const actor = req.admin!.adminId;
      await db.transaction(async tx => {
        await permit(tx, actor, permission);
        const record = await getCase(tx, id, true);
        await lockAgreementSchedule(tx, record.chef_id ? "partner" : "rider", true);
        const { localQa, agreement } = await passport(tx, record);
        if (!localQa || !agreement || record.state !== "under_review" || record.approval_state !== "pending" || localQa.missing.length || localQa.next !== action) {
          throw new OnboardingError(409, "Complete the local application, then take the next QA decision in order.");
        }
        if (!await eligibleLocalQaSubject(tx, record, true)) throw new OnboardingError(409, "This account is outside the authorized synthetic QA scope.");
        if (action === "local_qa_approve" && (!localQa.reviewerId || localQa.reviewerId === actor)) {
          throw new OnboardingError(403, "A different authorized Admin must approve this QA review.");
        }
        await logEvent(tx, id, action, actor, JSON.stringify({ reference: decisionReference, agreementId: agreement.id, caseRevision: record.revision }));
      });
      return res.json({ action, localQa: true, reference: decisionReference });
    }));
  }

  app.get(admin + "/:id/steps/:requirement", manager, endpoint(async (req, res) => {
    const id = parse(uuid, req.params.id), requirement = req.params.requirement;
    const actor = req.admin!.adminId;
    const result = await db.transaction(async tx => {
      await permit(tx, actor, "read_evidence");
      const version = parse(z.coerce.number().int().positive().optional(),req.query.revision);
      const source = (await tx.execute(sql`SELECT revision,sealed_data FROM public.business_onboarding_submissions
        WHERE case_id=${id} AND requirement=${requirement} ${version ? sql`AND revision=${version}` : sql``} ORDER BY revision DESC LIMIT 1`)).rows[0];
      if (!source?.sealed_data) throw new OnboardingError(404, "This application step is unavailable.");
      const context = "step:" + [id, requirement, source.revision].join(":");
      const data = JSON.parse(openEvidence(source.sealed_data as Parameters<typeof openEvidence>[0], context).toString("utf8"));
      for (const key of ["account", "pan", "mobile"]) {
        if (typeof data[key] === "string") data[key] = "••••" + data[key].slice(-4);
      }
      await logEvent(tx, id, "step_read", actor, requirement + ":" + source.revision);
      return { data, revision: source.revision, submissionDigest: digest(JSON.stringify(source.sealed_data)) };
    });
    return res.json(result);
  }));

  app.get(admin + "/:id/evidence-history", manager, endpoint(async(req,res)=>{
    const id=parse(uuid,req.params.id),actor=req.admin!.adminId;
    return res.json(await db.transaction(async tx=>{
      await permit(tx,actor,"read_evidence");
      await getCase(tx,id,false);
      const history=await tx.execute(sql`SELECT e.id,e.requirement,e.revision,e.created_at,e.media_type,e.state,r.outcome
        FROM public.business_onboarding_evidence e LEFT JOIN public.business_onboarding_reviews r USING(case_id,requirement,revision)
        WHERE e.case_id=${id} ORDER BY e.created_at DESC LIMIT 200`);
      await logEvent(tx,id,"evidence_history_read",actor);
      return history.rows;
    }));
  }));
  app.get(admin + "/:id/evidence/:evidenceId", manager, endpoint(async (req, res) => {
    const id = parse(uuid, req.params.id), evidenceId = parse(uuid, req.params.evidenceId);
    const actor = req.admin!.adminId;
    const preview = req.query.preview === "1";
    const document = await db.transaction(async tx => {
      const result = await tx.execute(sql`SELECT requirement,revision,sealed_data,state,media_type,content_digest FROM public.business_onboarding_evidence
        WHERE id=${evidenceId} AND case_id=${id} FOR SHARE`);
      const file = result.rows[0];
      if (!file?.sealed_data || !["clean", "quarantined"].includes(String(file.state))) {
        throw new OnboardingError(404, "Evidence unavailable.");
      }
      if (preview && file.state !== "clean") {
        throw new OnboardingError(409, "Only cleared files can be previewed.");
      }
      const generated = localQaEvidenceRequest(req) && (await tx.execute(sql`SELECT 1 FROM public.business_onboarding_security_events
        WHERE case_id=${id} AND object_id=${evidenceId} AND action='local_qa_identity_evidence_saved'`)).rows.length > 0;
      await permit(tx, actor, file.state === "quarantined" && !generated ? "scan" : "read_evidence");
      await logEvent(tx, id, "evidence_read", actor, evidenceId);
      return { requirement: String(file.requirement), revision: Number(file.revision), media: String(file.media_type), bytes: await readDocument(file.sealed_data,
        "document:" + [id, file.requirement, file.revision].join(":"),String(file.content_digest)) };
    });
    res.set("X-Content-Type-Options", "nosniff");
    if (preview) return res.type(document.media).send(document.bytes);
    const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
    const extension = extensions[document.media];
    return res.attachment(document.requirement.replace(/[^a-z0-9_-]/gi, "-").replaceAll("_", "-") +
      "-r" + document.revision + "." + (extension ?? "bin"))
      .type(extension ? document.media : "application/octet-stream").send(document.bytes);
  }));

  app.post(admin + "/:id/retention", manager, endpoint(async (req, res) => {
    const id = parse(uuid, req.params.id);
    const input = parse(z.object({ reference: z.string().trim().regex(/^[A-Za-z0-9:_-]{6,100}$/) }).strict(), req.body);
    const policy = process.env.ROTIHAI_ONBOARDING_RETENTION_POLICY_REFERENCE;
    const days = Number(process.env.ROTIHAI_ONBOARDING_RETENTION_DAYS);
    if (!policy || !/^[A-Za-z0-9:_-]{6,100}$/.test(policy) || !Number.isInteger(days) || days <= 0 || days > 36500) {
      throw new OnboardingError(409, "An approved retention duration and policy reference are required.");
    }
    const actor = req.admin!.adminId;
    const result = await db.transaction(async tx => {
      await permit(tx, actor, "retention");
      const item = await getCase(tx, id, true);
      if (item.state !== "rejected" || item.approval_state !== "pending") {
        throw new OnboardingError(409, "Only finally rejected applications can be purged.");
      }
      const controls = (await tx.execute(sql`SELECT
        updated_at<=now()-(${days}::integer * interval '1 day') AS eligible,
        EXISTS(SELECT 1 FROM public.business_onboarding_retention_holds h WHERE h.case_id=${id}) AS held
        FROM public.business_onboarding_cases WHERE id=${id}`)).rows[0];
      if (!controls.eligible || controls.held) throw new OnboardingError(409, "The retention period or a legal hold prevents this purge.");
      if((await tx.execute(sql`SELECT 1 FROM public.business_onboarding_acceptances WHERE case_id=${id} LIMIT 1`)).rows.length)
        throw new OnboardingError(409,"An accepted agreement protects this history.");
      await tx.execute(sql`SELECT set_config('rotihai.retention','approved',true)`);
      const documents = await tx.execute(sql`UPDATE public.business_onboarding_evidence
        SET state='deleted',sealed_data=NULL WHERE case_id=${id} AND sealed_data IS NOT NULL RETURNING id`);
      const steps = await tx.execute(sql`UPDATE public.business_onboarding_submissions
        SET sealed_data=NULL,purged_at=now() WHERE case_id=${id} AND sealed_data IS NOT NULL RETURNING revision`);
      await tx.execute(sql`UPDATE public.business_onboarding_invites SET revoked_at=now() WHERE case_id=${id} AND revoked_at IS NULL`);
      if (documents.rows.length || steps.rows.length) await logEvent(tx, id, "retention_purged", actor, policy + ":" + input.reference);
      return { documents: documents.rows.length, submissions: steps.rows.length };
    });
    return res.json(result);
  }));

  app.post(admin + "/:id/evidence/:evidenceId/decision", manager, endpoint(async (req, res) => {
    const id = parse(uuid, req.params.id), evidenceId = parse(uuid, req.params.evidenceId);
    const input = parse(z.object({
      state: z.enum(["clean", "rejected", "deleted"]), scanReferenceDigest: checksum,
    }).strict(), req.body);
    const actor = req.admin!.adminId;
    await db.transaction(async tx => {
      await permit(tx, actor, input.state === "deleted" ? "approve" : "scan");
      const record = await getCase(tx, id, true);
      if (await localQaState(tx, id)) throw new OnboardingError(409, "Use the separate local QA review for this evidence.");
      if(input.state==="deleted" && (await tx.execute(sql`SELECT 1 FROM public.business_onboarding_evidence
          WHERE id=${evidenceId} AND case_id=${id} AND sealed_data->>'provider'='r2'`)).rows.length)
        throw new OnboardingError(409,"Use the reviewed application retention process.");
      if (input.state === "deleted" && record.approval_state === "active") {
        throw new OnboardingError(409, "Resolve the live approval before deleting its evidence.");
      }
      const changed = await tx.execute(sql`UPDATE public.business_onboarding_evidence SET state=${input.state},
        sealed_data=CASE WHEN ${input.state}='deleted' THEN NULL ELSE sealed_data END
        WHERE case_id=${id} AND id=${evidenceId}
          AND ((${input.state}='deleted' AND state<>'deleted') OR state='quarantined') RETURNING id`);
      if (!changed.rows.length) throw new OnboardingError(409, "Evidence was already resolved or is unavailable.");
      await logEvent(tx, id, "evidence_" + input.state, actor, evidenceId + ":" + input.scanReferenceDigest);
    });
    return res.json({ state: input.state });
  }));

  app.post(admin + "/:id/review", manager, endpoint(async (req, res) => {
    const id = parse(uuid, req.params.id), input = parse(reviewSchema, req.body);
    const actor = req.admin!.adminId;
    await db.transaction(async tx => {
      await permit(tx, actor, "review");
      const record = await getCase(tx, id, true);
      if (await localQaState(tx, id)) throw new OnboardingError(409, "This case can only receive local QA review decisions.");
      const change = record.approval_state === "active";
      const { steps } = await passport(tx, record, change);
      const step = steps.find(row => row.requirement === input.requirement);
      if (change) {
        await permit(tx,actor,"approve");
        await permit(tx,actor,"read_evidence");
        const proposal = (await tx.execute(sql`SELECT submitted_by FROM public.business_onboarding_submissions
          WHERE case_id=${id} AND requirement=${input.requirement} AND revision=${input.revision}
            AND sealed_data->>'profileChange'='true'`)).rows[0];
        if (!step || !independentChangeReview(proposal?.submitted_by,actor,step.status))
          throw new OnboardingError(403,"A different authorized approver must decide this open request.");
        if (input.outcome === "verified" && (!input.automatic || (step.evidenceId && step.evidenceState !== "clean")))
          throw new OnboardingError(409,"Review the latest details and preview cleared evidence before approval.");
      }
      if ((!change && (record.state !== "under_review" || record.approval_state !== "pending")) ||
          !step || step.revision !== input.revision) throw new OnboardingError(409, "Review the current submitted version.");
      if (input.automatic) {
        await permit(tx, actor, "read_evidence");
        const source = (await tx.execute(sql`SELECT s.sealed_data, d.content_digest, d.state
          FROM public.business_onboarding_submissions s
          ${submissionEvidenceJoin}
          WHERE s.case_id=${id} AND s.requirement=${input.requirement} AND s.revision=${input.revision}`)).rows[0];
        if (!source || (step.evidenceId ? source.state !== "clean" || input.referenceDigest !== source.content_digest
          : input.referenceDigest !== digest(JSON.stringify(source.sealed_data))))
          throw new OnboardingError(409, "The reference changed. Preview the latest submission again.");
      }
      if(input.outcome!=="verified" && !input.note?.trim())throw new OnboardingError(400,"Include a reason for the correction or rejection.");
      if (input.outcome === "verified" && protectedProof.has(input.requirement) && step.evidenceState !== "clean") {
        throw new OnboardingError(409, "Evidence must clear quarantine before verification.");
      }
      if (input.outcome === "verified" && ["legal_identity","fssai_standing","age_eligibility",
          "driving_licence","vehicle_registration","vehicle_insurance"].includes(input.requirement) && input.provenance !== "official_record") {
        throw new OnboardingError(400, "Review an authoritative official record for this requirement.");
      }
      if (record.chef_id && input.outcome === "verified" && ["legal_identity","tax_profile"].includes(input.requirement)) {
        const data = await readSubmittedStep(tx, id, input.requirement, input.revision);
        requirePartnerDetails(input.requirement, data, step.evidenceState === "clean");
      }
      if (input.requirement === "bank_beneficiary" && input.outcome === "verified") {
        const saved = await readSubmittedStep(tx, id, input.requirement, input.revision);
        const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
        if (!input.bankMatch || !saved || saved.account !== input.bankMatch.account || saved.ifsc !== input.bankMatch.ifsc ||
            normalize(saved.beneficiary) !== normalize(input.bankMatch.beneficiary)) {
          throw new OnboardingError(409, "Bank details do not match. Record a mismatch and request correction.");
        }
      }
      if (input.requirement === "verified_mobile" && input.outcome === "verified") {
        const subject = (await tx.execute(record.chef_id
          ? sql`SELECT phone FROM public.chefs WHERE id=${record.chef_id} FOR SHARE`
          : sql`SELECT phone FROM public.delivery_personnel WHERE id=${record.rider_id} FOR SHARE`)).rows[0];
        const phone = String(subject?.phone ?? "").replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
        const saved = await readSubmittedStep(tx, id, input.requirement, input.revision);
        if (/^[6-9]\d{9}$/.test(phone) && (!saved || saved.mobile !== phone)) {
          throw new OnboardingError(409, "The verified mobile does not match the account contact. Request a correction before approval.");
        }
      }
      if (input.requirement === "bank_beneficiary" && input.provenance !== "bank_statement") {
        throw new OnboardingError(400, "Review an authoritative bank record for the beneficiary.");
      }
      const saved = await tx.execute(sql`INSERT INTO public.business_onboarding_reviews
        (case_id,requirement,revision,outcome,provenance,reference_digest,reviewer_id)
        VALUES (${id},${input.requirement},${input.revision},${input.outcome},${input.provenance},${input.referenceDigest},${actor})
        ON CONFLICT DO NOTHING RETURNING revision`);
      if (!saved.rows.length) throw new OnboardingError(409, "A decision already exists for this revision.");
      if (change && input.outcome === "verified") {
        const data = await readSubmittedStep(tx,id,input.requirement,input.revision);
        if (record.rider_id) await validateRiderStep(tx,input.requirement,data);
        if (record.rider_id && input.requirement==="service_area") {
          if (!await riderCoverageInstalled(tx)) throw new OnboardingError(409,"Rider service area coverage is unavailable.");
          const pins=stepData.service_area.parse(data).pincodes;
          await tx.execute(sql`UPDATE public.delivery_personnel SET hybrid_service_pincodes=
            ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(pins)}::jsonb)) WHERE id=${record.rider_id}`);
        }
        if (record.chef_id) {
          if (input.requirement==="confirmed_kitchen") {
            if (!data?.locationSource) throw new OnboardingError(409,"Confirm the new pickup pin.");
            await applyAddress(tx,record,data);
          }
          if (input.requirement==="fssai_standing") {
            const licence=stepData.fssai_standing.parse(data);
            if (!licence.number || (licence.expiryDate && licence.expiryDate < new Date().toISOString().slice(0,10)))
              throw new OnboardingError(409,"Review the current licence number and expiry date.");
            await tx.execute(sql`UPDATE public.chefs SET fssai_number=${licence.number},fssai_verified=true WHERE id=${record.chef_id}`);
          }
          if (input.requirement==="menu_readiness") await applyPreorder(tx,record,data);
          if (input.requirement==="business_profile") {
            const business=stepData.business_profile.parse(data);
            await tx.execute(sql`UPDATE public.chefs SET name=${business.publicName},description=${business.description ?? ""} WHERE id=${record.chef_id}`);
          }
        }
        await logEvent(tx,id,"profile_change_approved",actor,input.requirement+":"+input.revision);
      }
      await logEvent(tx, id, "requirement_" + input.outcome, actor, input.requirement + ":" + input.revision);
      if (input.note) {
        const sealed = sealEvidence(Buffer.from(input.note), "review-note:" + id + ":" + input.requirement + ":" + input.revision);
        await logEvent(tx, id, "review_note", actor,
          JSON.stringify({ requirement: input.requirement, revision: input.revision, sealed }));
      }
    });
    if (input.outcome==="verified") {invalidateCache("chefs"); invalidateCachePrefix("pincode-"); invalidateCachePrefix("products");}
    return res.json({ outcome: input.outcome });
  }));

  app.post(admin + "/:id/activation", manager, endpoint(async (req, res) => {
    const id = parse(uuid, req.params.id);
    const input = parse(z.object({
      action: z.enum(["approve", "activate", "suspend"]), referenceDigest: checksum, automatic: z.literal(true).optional(),
    }).strict(), req.body);
    const actor = req.admin!.adminId;
    const record = await db.transaction(async tx => {
      await permit(tx, actor, "approve");
      const current = await getCase(tx, id, true);
      if (await localQaState(tx, id)) throw new OnboardingError(409, "This case can complete local QA only. Operational activation is prohibited.");
      await lockAgreementSchedule(tx, current.chef_id ? "partner" : "rider", true);
      const readiness = await passport(tx, current);
      const { steps, ready, assisted } = readiness;
      if (input.automatic && (input.action === "suspend" || input.referenceDigest !== await decisionFingerprint(tx, current, readiness)))
        throw new OnboardingError(409, "The application changed. Refresh and review the latest version.");
      if (input.action === "approve" && (current.state !== "under_review" || current.approval_state !== "pending" ||
          !ready || steps.some(step => step.reviewer === actor) || (assisted && (await assistedPreparers(tx, id)).includes(actor)))) {
        throw new OnboardingError(409, "A different authorized Admin must independently approve a fully verified application.");
      }
      if (input.action === "activate" && (current.approval_state !== "approved" || !ready)) {
        throw new OnboardingError(409, "Resolve all prerequisites before activating this application.");
      }
      if (input.action === "suspend" && !["active", "approved"].includes(current.approval_state)) {
        throw new OnboardingError(409, "Only an active or approved application can be suspended.");
      }
      if (current.chef_id && input.action !== "suspend") {
        const blocker = partnerBillingBlocker(current.approval_state, await billingStatus(tx, current));
        if (blocker) throw new OnboardingError(409, blocker);
      }
      const state = { approve: "approved", activate: "active", suspend: "suspended" }[input.action];
      if (input.action === "activate" && current.chef_id) {
        if (steps.some(item => isSelfRegistrationReview(item.reviewer))) {
          const published = (await tx.execute(sql`SELECT id FROM public.products p
            WHERE p.chef_id=${current.chef_id} AND to_jsonb(p)->>'partner_catalog_state'='published'
            AND p.image IS NOT NULL LIMIT 1 FOR SHARE`)).rows;
          if (!published.length) throw new OnboardingError(409, "Approve at least one dish with a photo before activation.");
        }
        const step = steps.find(item => item.requirement === "confirmed_kitchen");
        const data = step?.revision && await readSubmittedStep(tx, id, "confirmed_kitchen", Number(step.revision));
        if (data?.locationSource) {
          await applyAddress(tx,current,data);
          const fssaiStep = steps.find(item => item.requirement === "fssai_standing");
          const fssai = fssaiStep?.revision && await readSubmittedStep(tx, id, "fssai_standing", Number(fssaiStep.revision));
          if (fssai?.number) await tx.execute(sql`UPDATE public.chefs SET fssai_number=${fssai.number},
            fssai_verified=true,compliance_status='verified' WHERE id=${current.chef_id}`);
          const operations = steps.find(item => item.requirement === "menu_readiness");
          const operationsData = operations?.revision && await readSubmittedStep(tx, id, "menu_readiness", Number(operations.revision));
          await applyPreorder(tx,current,operationsData);
        } else if (steps.some(item => item.verifiedByOtp)) {
          throw new OnboardingError(409, "Confirm an exact kitchen pickup pin before activation.");
        }
      }
      await tx.execute(sql`UPDATE public.business_onboarding_cases SET approval_state=${state},
        approved_by=CASE WHEN ${state}='approved' THEN ${actor} ELSE approved_by END,
        approved_at=CASE WHEN ${state}='approved' THEN CURRENT_TIMESTAMP ELSE approved_at END,
        updated_at=CURRENT_TIMESTAMP WHERE id=${id}`);
      if (input.action !== "approve") {
        const active = input.action === "activate";
        if (current.chef_id) {
          await tx.execute(sql`UPDATE public.chefs SET onboarding_required=true,is_active=${active} WHERE id=${current.chef_id}`);
        } else {
          await tx.execute(sql`UPDATE public.delivery_personnel SET onboarding_required=true,is_active=${active},status='offline'
            WHERE id=${current.rider_id}`);
          const serviceArea = active && steps.find(step => step.requirement === "service_area");
          if (serviceArea && serviceArea.revision) {
            const coverageInstalled = await riderCoverageInstalled(tx);
            const selfRegistered = steps.some(step => step.verifiedByOtp);
            if (coverageInstalled || selfRegistered) {
              const verified = await readSubmittedStep(tx, id, "service_area", Number(serviceArea.revision));
              const servicePincodes = stepData.service_area.parse(verified).pincodes;
              if (selfRegistered) {
                if (!coverageInstalled) throw new OnboardingError(409, "Rider delivery area enforcement is unavailable.");
                await assertRiderServiceArea(tx, servicePincodes);
              }
              await tx.execute(sql`UPDATE public.delivery_personnel
                SET hybrid_service_pincodes=ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(servicePincodes)}::jsonb))
                WHERE id=${current.rider_id}`);
            }
          }
        }
      }
      await logEvent(tx, id, "application_" + state, actor, input.referenceDigest);
      return { ...current, approval_state: state };
    });
    if (record.chef_id) { invalidateCache("chefs"); invalidateCachePrefix("pincode-"); invalidateCachePrefix("products"); }
    if (record.rider_id && input.action === "suspend") disconnectDeliveryClient(record.rider_id);
    return res.json({ approvalState: record.approval_state, reference: input.referenceDigest });
  }));
}

}
