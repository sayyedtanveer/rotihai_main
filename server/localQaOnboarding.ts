import type { Request } from "express";
import { db, sql } from "@shared/db";
import { directLoopbackOtpRequest } from "./services/sharedDevOtp";

type Executor = Pick<typeof db, "execute">;
type Subject = { id: string; chef_id: string | null; rider_id: string | null };
export type QaStep = { requirement: string; revision?: unknown; status: string; verifiedByOtp?: boolean };
const qaActions = ["local_qa_review", "local_qa_approve", "local_qa_activate"] as const;
export type QaAction = typeof qaActions[number];

export function localQaDecisionBlocker(req: Request) {
  if (process.env.NODE_ENV !== "development" || process.env.ROTIHAI_LOCAL_QA_MODE !== "acceptance") {
    return "QA decisions require the local API in acceptance mode.";
  }
  if (process.env.ROTIHAI_LOCAL_QA_EVIDENCE !== "true") {
    return "The local API is running with QA decisions disabled. Restart the authorized acceptance launcher with its private QA profile and --onboarding-qa-evidence.";
  }
  if (!directLoopbackOtpRequest(req)) {
    return "QA decisions require the direct local Kiro address. Open http://localhost:5174 without a remote proxy.";
  }
}

export function localQaEvidenceRequest(req: Request) {
  return localQaDecisionBlocker(req) === undefined;
}

export async function localQaInstalled(executor: Executor) {
  const { rows } = await executor.execute(sql`SELECT to_regclass('public.business_onboarding_local_qa') IS NOT NULL AS ready`);
  return rows[0]?.ready === true;
}

export async function localQaState(executor: Executor, caseId: string, currentAgreement?: unknown, anyAgreement = false) {
  if (!await localQaInstalled(executor)) return undefined;
  const { rows } = await executor.execute(sql`SELECT q.enrolled_at,e.action,e.actor_id,a.username AS actor,e.created_at,e.object_id AS reference,
      NOT EXISTS (SELECT 1 FROM public.business_onboarding_events correction
        WHERE correction.case_id=q.case_id AND correction.action='request_correction'
          AND CASE WHEN jsonb_typeof(e.object_id::jsonb->'caseRevision')='number'
            THEN correction.revision>(e.object_id::jsonb->>'caseRevision')::integer
            ELSE correction.created_at>=e.created_at END) AS current_round
    FROM public.business_onboarding_local_qa q
    LEFT JOIN public.business_onboarding_security_events e ON e.case_id=q.case_id
      AND e.action IN ('local_qa_review','local_qa_approve','local_qa_activate')
    LEFT JOIN public.admin_users a ON a.id=e.actor_id WHERE q.case_id=${caseId} ORDER BY e.id`);
  if (!rows.length) return undefined;
  const decided = rows.filter(row => row.action);
  const decisions = decided.map(row => ({
    action: row.action as QaAction, actor: String(row.actor ?? "Previously assigned Admin"),
    at: row.created_at, ...JSON.parse(String(row.reference)) as { reference: string; agreementId: string },
  }));
  const current = decisions.filter((decision, index) => decided[index].current_round && (anyAgreement || decision.agreementId === currentAgreement));
  const reviewerId = decided.find((row, index) => row.current_round && row.action === "local_qa_review" &&
    decisions[index].agreementId === currentAgreement)?.actor_id;
  const phase = current.at(-1)?.action;
  return { enrolledAt: rows[0].enrolled_at, decisions, phase: phase ?? "enrolled",
    next: qaActions[phase ? qaActions.indexOf(phase) + 1 : 0], reviewerId: typeof reviewerId === "string" ? reviewerId : undefined };
}

export async function eligibleLocalQaSubject(executor: Executor, record: Subject, lock = false) {
  const partner = Boolean(record.chef_id);
  const prefix = partner ? "ROTIHAI_PARTNER_OTP_" : "ROTIHAI_RIDER_OTP_";
  if (process.env[prefix + "PROVIDER"] !== "mock") return undefined;
  const phones = (process.env[prefix + "MOCK_PHONES"] ?? "").split(",");
  if (!phones.length || phones.some(phone => !/^90000000\d{2}$/.test(phone))) return undefined;
  const { rows } = await executor.execute(partner
    ? sql`SELECT name,phone,is_active FROM public.chefs WHERE id=${record.chef_id} ${lock ? sql`FOR UPDATE` : sql``}`
    : sql`SELECT name,phone,is_active FROM public.delivery_personnel WHERE id=${record.rider_id} ${lock ? sql`FOR UPDATE` : sql``}`);
  const person = rows[0];
  if (!person || person.is_active !== false || !phones.includes(String(person.phone).replace(/\D/g, "").slice(-10)) ||
      !/^QA E2E [\w -]{2,100}$/.test(String(person.name))) return undefined;
  return String(person.name);
}

export function localQaRequiredSteps(partner: boolean) {
  return ["legal_identity", "verified_mobile", "agreement", ...(partner
    ? ["business_profile", "confirmed_kitchen", "menu_readiness"]
    : ["service_area"])];
}

export function missingLocalQaSteps(steps: QaStep[], partner: boolean) {
  return localQaRequiredSteps(partner).filter(requirement => {
    const step = steps.find(candidate => candidate.requirement === requirement);
    if (!step) return true;
    if (requirement === "verified_mobile") return !step.verifiedByOtp;
    if (requirement === "agreement") return step.status !== "verified";
    return !step.revision || !["submitted", "verified"].includes(step.status);
  });
}

export function localQaIdentityPdf(caseId: string) {
  const body = [
    "BT /F1 16 Tf 54 745 Td (LOCAL QA / NOT PRODUCTION VERIFIED) Tj",
    "0 -30 Td (Synthetic RotiHai onboarding identity evidence.) Tj",
    "0 -30 Td (Case " + caseId + ") Tj",
    "0 -30 Td (This document records no government, bank, or regulatory verification.) Tj ET",
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + Buffer.byteLength(body) + " >>\nstream\n" + body + "\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += (index + 1) + " 0 obj\n" + object + "\nendobj\n";
    return offset;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += "xref\n0 6\n0000000000 65535 f \n";
  pdf += offsets.map(offset => String(offset).padStart(10, "0") + " 00000 n \n").join("");
  pdf += "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
  return Buffer.from(pdf);
}
