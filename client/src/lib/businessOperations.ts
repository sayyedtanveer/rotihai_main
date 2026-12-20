export const operationsPath = "/admin/onboarding-drafts";
export const operationsTheme = "[--primary:24_77%_31%] [--primary-foreground:30_20%_98%] dark:[--primary:30_90%_72%] dark:[--primary-foreground:24_64%_12%]";

export const onboardingDecisionReasons: Record<string, string> = {
  identity: "Identity", business: "Business details", compliance: "Compliance",
  banking: "Banking", agreement: "Agreement", menu: "Menu", delivery: "Delivery",
  vehicle: "Vehicle", safety: "Safety", other: "Other",
};

export const operationsSections = [
  { id: "overview", label: "Dashboard", kind: "" },
  { id: "partners", label: "Partner Onboarding", kind: "partner" },
  { id: "riders", label: "Rider Onboarding", kind: "rider" },
  { id: "compliance", label: "Review Inbox", kind: "" },
  { id: "agreements", label: "Agreement Management", kind: "" },
  { id: "partner-readiness", label: "Partner Readiness", kind: "partner" },
  { id: "rider-readiness", label: "Rider Readiness", kind: "rider" },
] as const;

export type OperationsStatus = {
  queue: boolean; readiness: boolean; draftWrites: boolean; reviewWrites: boolean; retentionWrites: boolean;
  newSubjectWrites?: boolean; draftBlockers?: string[]; reviewBlockers?: string[]; grants?: string[];
  finance: boolean; gst: boolean; invoices: boolean; settlements: boolean;
};
