import { useQuery } from "@tanstack/react-query";
import api from "@/lib/apiClient";

import { effectiveHybridPolicy } from "@shared/hybridDeliveryPolicy";
import type { HybridPolicy as StoredPolicy, HybridPolicyStatus, hybridDeliveryModes } from "@shared/hybridDeliveryPolicy";

export type DeliveryMode = (typeof hybridDeliveryModes)[number];
export type PolicyStatus = HybridPolicyStatus;
export type HybridPolicy = StoredPolicy;
export type PolicyKind = HybridPolicy["kind"];
export type HybridPolicyOf<K extends PolicyKind> = Extract<HybridPolicy, { kind: K }>;
export type PolicyConfig = { [K in PolicyKind]: HybridPolicyOf<K>["config"] };
export type VendorConfig = PolicyConfig["vendor"];

export type HybridPolicyMetadata = { status: PolicyStatus; effectiveAt: string; reason: string };
export type HybridPolicyVersionInput = {
  expectedVersion: number;
  status: PolicyStatus;
  effectiveAt: string | null;
  reason: string;
};

export type HybridDeliverySettings = {
  enabled: boolean;
  canWrite: boolean;
  canApprove: boolean;
  asOf?: string;
  scheduledCategories?: HybridPolicy[];
  effectiveCategories?: HybridPolicyOf<"businessType">[];
  policies: HybridPolicy[];
};

export const modeLabels: Record<DeliveryMode, string> = {
  platform_only: "Platform only",
  hotel_only: "Hotel only",
  hybrid: "Hybrid",
};

export const hybridDeliveryQueryKey = ["/api/admin", "delivery-settings", "hybrid"] as const;

export function useHybridDelivery(enabled = true, history = false) {
  return useQuery({
    queryKey: [...hybridDeliveryQueryKey, history ? "history" : "latest"],
    queryFn: async () => {
      const { data } = await api.get<HybridDeliverySettings>("/api/admin/delivery-settings", {
        params: { view: "hybrid", ...(history && { history: true }) },
      });
      if (data.enabled && !data.effectiveCategories) {
        const revisions = history ? data.policies : (await api.get<HybridDeliverySettings>("/api/admin/delivery-settings", {
          params: { view: "hybrid", history: true },
        })).data.policies;
        const now = new Date();
        const categories = new Set(revisions.filter(row => row.kind === "businessType").map(row => row.key));
        return { ...data, asOf: now.toISOString(), effectiveCategories: Array.from(categories).flatMap(key =>
          effectiveHybridPolicy(revisions, "businessType", key, now) ?? []) };
      }
      return data;
    },
    enabled,
    retry: false,
  });
}

export function hybridPolicyError(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "response" in error) {
    const response = error.response as { data?: { message?: unknown } } | undefined;
    if (typeof response?.data?.message === "string") return response.data.message;
  }
  return error instanceof Error ? error.message : fallback;
}

export function parsePolicyMoney(value: string, label: string): number {
  const normalized = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    throw new Error(`${label} must be a non-negative amount with up to two decimal places.`);
  }
  const [rupees, fraction = ""] = normalized.split(".");
  const paise = Number(rupees) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(paise)) throw new Error(`${label} is too large.`);
  return paise;
}

export function formatPolicyMoney(paise: number | null): string {
  return paise === null ? "" : (paise / 100).toFixed(2);
}

export function policyMetadata(): HybridPolicyMetadata {
  return { status: "draft", effectiveAt: "", reason: "" };
}

export function buildPolicyVersion(
  form: HybridPolicyMetadata,
  current?: HybridPolicy | number,
): HybridPolicyVersionInput {
  const reason = form.reason.trim();
  if (!reason) throw new Error("Enter a reason for this version.");
  const date = form.effectiveAt ? new Date(form.effectiveAt) : null;
  if (date && !Number.isFinite(date.getTime())) throw new Error("Enter a valid effective date and time.");
  if (!date && form.status === "approved") throw new Error("Enter an effective date and time for approval.");
  return {
    expectedVersion: typeof current === "number" ? current : current?.version ?? 0,
    status: form.status,
    effectiveAt: date?.toISOString() ?? null,
    reason,
  };
}
