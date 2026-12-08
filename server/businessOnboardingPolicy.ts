import { z } from "zod";

const subjectId = z.string().trim().min(1).max(160);

export const draftInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("partner"), subjectId }).strict(),
  z.object({
    kind: z.literal("rider"),
    subjectId,
    mode: z.enum(["walking", "bicycle", "motor_vehicle"]),
  }).strict(),
]);

const newApplicant = {
  caseId: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/),
};

export const newDraftInput = z.discriminatedUnion("kind", [
  z.object({ ...newApplicant, kind: z.literal("partner"), categoryId: subjectId,
    businessType: z.string().trim().regex(/^[a-z][a-z0-9_-]{0,39}$/) }).strict(),
  z.object({ ...newApplicant, kind: z.literal("rider"), mode: z.enum(["walking", "bicycle", "motor_vehicle"]),
    initialPassword: z.string().min(12).max(64).refine(value => Buffer.byteLength(value) <= 72) }).strict(),
]);

export const draftCommand = z.object({
  action: z.enum(["submit", "start_review", "request_correction", "reject"]),
  revision: z.number().int().positive().max(2147483646),
  operationId: z.string().uuid(),
  reason: z.enum(["identity", "business", "compliance", "banking", "agreement", "menu",
    "delivery", "vehicle", "safety", "other"]).optional(),
}).strict().superRefine(({ action, reason }, context) => {
  const requiresReason = action === "request_correction" || action === "reject";
  if (requiresReason !== Boolean(reason)) {
    context.addIssue({ code: "custom", path: ["reason"],
      message: requiresReason ? "Select a reason for this decision." : "This action does not accept a reason." });
  }
});

type Draft = z.infer<typeof draftInput>;
export type DraftCommand = z.infer<typeof draftCommand>;
export type DraftState = "draft" | "submitted" | "under_review" | "needs_correction" | "rejected";

const transitions: Record<DraftState, Partial<Record<DraftCommand["action"], DraftState>>> = {
  draft: { submit: "submitted" },
  submitted: { start_review: "under_review" },
  under_review: { request_correction: "needs_correction", reject: "rejected" },
  needs_correction: { submit: "submitted" },
  rejected: {},
};

export function availableDraftActions(state: DraftState) {
  return Object.keys(transitions[state]);
}

export function nextDraftState(state: DraftState, action: DraftCommand["action"]) {
  return transitions[state][action];
}

const commonRequirements = ["legal_identity", "verified_mobile", "bank_beneficiary", "agreement"] as const;
export function onboardingRequirements(draft: Draft) {
  if (draft.kind === "partner") {
    return [...commonRequirements, "business_profile", "tax_profile", "confirmed_kitchen",
      "fssai_standing", "permissions_review", "food_safety", "menu_readiness", "delivery_configuration"];
  }

  const required = [...commonRequirements, "age_eligibility", "service_area", "emergency_contact",
    "rider_safety", "equipment_readiness", "tax_and_benefits_review"];
  if (draft.mode === "motor_vehicle") {
    required.push("driving_licence", "vehicle_registration", "vehicle_insurance", "pollution_certificate_review");
  }
  return required;
}
